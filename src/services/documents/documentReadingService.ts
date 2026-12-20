import JSZip from 'jszip';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import * as XLSX from 'xlsx';
import type {
  DocumentOutputFormat,
  DocumentTable,
  ReadDocumentResult,
  ReadDocumentSection,
} from './documentTypes';

const MAX_READ_BYTES = 45 * 1024 * 1024;
const MAX_READ_CHARS = 140_000;
const MAX_XLSX_SHEETS = 25;
const MAX_XLSX_ROWS = 400;
const MAX_PPTX_SLIDES = 150;

const BLOCKED_EXTENSIONS = new Set(['.exe', '.dll', '.so', '.dmg', '.iso', '.msi', '.bat', '.cmd', '.sh', '.vbs', '.scr']);

function getExt(fileName: string): string {
  const clean = String(fileName || '').trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx > 0 ? clean.slice(idx) : '';
}

function decodeEntities(raw: string): string {
  return String(raw || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&');
}

function stripTags(xml: string): string {
  return decodeEntities(String(xml || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function getAllTagMatches(xml: string, localTag: string): string[] {
  const rx = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${localTag}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${localTag}>`, 'gi');
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = rx.exec(xml)) !== null) {
    out.push(match[0]);
  }
  return out;
}

function formatTableAsMarkdown(table: DocumentTable): string {
  const cols = Math.max(table.headers.length, ...table.rows.map((r) => r.length), 1);
  const headers = Array.from({ length: cols }, (_, i) => (table.headers[i] || `Col ${i + 1}`).replace(/\|/g, '\\|'));
  const lines = [
    table.caption ? `**${table.caption}**` : '',
    `| ${headers.join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...table.rows.slice(0, 120).map((row) => {
      const cells = Array.from({ length: cols }, (_, i) =>
        String(row[i] ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim()
      );
      return `| ${cells.join(' | ')} |`;
    }),
  ].filter(Boolean);
  return lines.join('\n');
}

function hasPdfMagic(bytes: Uint8Array): boolean {
  const head = new TextDecoder('ascii', { fatal: false }).decode(bytes.subarray(0, Math.min(bytes.length, 1024)));
  return head.includes('%PDF-');
}

function hasZipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function isBinaryBuffer(bytes: Uint8Array): boolean {
  if (bytes.length >= 2) {
    if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
      return false;
    }
  }
  const sample = Math.min(bytes.length, 4096);
  if (sample === 0) return false;
  let ctrl = 0;
  for (let i = 0; i < sample; i++) {
    if (bytes[i] === 0) return true;
    if (bytes[i] < 32 && bytes[i] !== 9 && bytes[i] !== 10 && bytes[i] !== 13) ctrl++;
  }
  return ctrl / sample > 0.15;
}

function clampText(text: string): string {
  const clean = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (clean.length <= MAX_READ_CHARS) return clean;
  return clean.slice(0, MAX_READ_CHARS) + '\n\n[Content clamped at 140,000 characters for safe processing]';
}

function errorResult(
  fileName: string,
  ext: string,
  mimeType: string,
  sizeBytes: number,
  error: string,
  extras?: Partial<ReadDocumentResult>
): ReadDocumentResult {
  return {
    success: false,
    fileName,
    extension: ext,
    format: 'other',
    mimeType,
    sizeBytes,
    countLabel: '0 items',
    pageOrSlideOrSheetCount: 0,
    fullText: '',
    sections: [],
    warnings: [],
    error,
    ...extras,
  };
}

async function readPdfBuffer(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string
): Promise<ReadDocumentResult> {
  if (!hasPdfMagic(bytes)) {
    return errorResult(
      fileName,
      '.pdf',
      mimeType,
      bytes.byteLength,
      `Invalid or corrupted PDF "${fileName}" (missing %PDF- signature).`
    );
  }

  const warnings: string[] = [];
  let pageTexts: string[] = [];
  let totalPages = 0;

  try {
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    totalPages = pdf.numPages || 0;
    const extracted = await extractText(pdf, { mergePages: false });
    pageTexts = Array.isArray(extracted.text) ? extracted.text : [String(extracted.text || '')];
    if (!totalPages) totalPages = pageTexts.length;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/password|encrypt/i.test(msg)) {
      return errorResult(
        fileName,
        '.pdf',
        mimeType,
        bytes.byteLength,
        `PDF "${fileName}" is password-protected and cannot be read without removing the password.`,
        { format: 'pdf', isPasswordProtected: true }
      );
    }
    return errorResult(
      fileName,
      '.pdf',
      mimeType,
      bytes.byteLength,
      `Failed to read PDF "${fileName}": ${msg || 'Corrupted or unsupported PDF structure.'}`,
      { format: 'pdf' }
    );
  }

  const sections: ReadDocumentSection[] = [];
  let totalReadableChars = 0;
  for (let i = 0; i < pageTexts.length; i++) {
    const rawPage = String(pageTexts[i] || '').trim();
    totalReadableChars += rawPage.length;
    sections.push({
      label: `Page ${i + 1}`,
      text: rawPage || '(No selectable text on this page — may be scanned or visual)',
    });
  }

  const avgCharsPerPage = totalPages > 0 ? totalReadableChars / totalPages : 0;
  const isScanned = totalPages > 0 && (totalReadableChars < 40 || avgCharsPerPage < 25);
  if (isScanned) {
    warnings.push(
      `PDF "${fileName}" appears to be scanned or image-based (${totalReadableChars} selectable chars across ${totalPages} page(s)). OCR is required for full text extraction.`
    );
  }

  const fullText = clampText(
    [
      `[Document: ${fileName}]`,
      `[Format: PDF]`,
      `[Pages: ${totalPages}]`,
      '',
      ...sections.map((s) => `--- ${s.label} ---\n${s.text}`),
    ].join('\n')
  );

  return {
    success: true,
    fileName,
    extension: '.pdf',
    format: 'pdf',
    mimeType: 'application/pdf',
    sizeBytes: bytes.byteLength,
    countLabel: `${totalPages} page${totalPages === 1 ? '' : 's'}`,
    pageOrSlideOrSheetCount: totalPages,
    fullText,
    sections,
    isScannedOrImageOnly: isScanned,
    requiresOcr: isScanned,
    warnings,
  };
}

function extractHtmlTables(html: string): DocumentTable[] {
  const tables: DocumentTable[] = [];
  const tableRx = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tableRx.exec(html)) !== null) {
    const rows: string[][] = [];
    const trRx = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rm: RegExpExecArray | null;
    while ((rm = trRx.exec(tm[1])) !== null) {
      const cells: string[] = [];
      const cellRx = /<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi;
      let cm: RegExpExecArray | null;
      while ((cm = cellRx.exec(rm[1])) !== null) {
        cells.push(stripTags(cm[1]));
      }
      if (cells.some(Boolean)) rows.push(cells);
    }
    if (rows.length > 0) {
      tables.push({ headers: rows[0], rows: rows.slice(1) });
    }
  }
  return tables;
}

function htmlToDocSections(html: string): { sections: ReadDocumentSection[]; fullBody: string } {
  const tables = extractHtmlTables(html);
  let work = String(html || '').replace(/\r\n/g, '\n');

  let tableIdx = 0;
  work = work.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, () => {
    const tbl = tables[tableIdx++];
    return tbl ? `\n\n${formatTableAsMarkdown(tbl)}\n\n` : '\n';
  });

  work = work.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl: string, inner: string) => {
    const title = stripTags(inner);
    if (!title) return '\n';
    return `\n\n${'#'.repeat(Math.min(3, Math.max(1, Number(lvl) || 1)))} ${title}\n`;
  });

  work = work.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_, inner: string) => {
    let n = 1;
    return '\n' + inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (__, li: string) => `${n++}. ${stripTags(li)}\n`) + '\n';
  });

  work = work.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, li: string) => `- ${stripTags(li)}\n`);
  work = work
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const cleaned = decodeEntities(work)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Split by headings into logical sections
  const sections: ReadDocumentSection[] = [];
  const parts = cleaned.split(/\n(?=#{1,3}\s+)/);
  let currentTableCursor = 0;
  for (let i = 0; i < parts.length; i++) {
    const chunk = parts[i].trim();
    if (!chunk) continue;
    const headingMatch = chunk.match(/^#{1,3}\s+(.+)\n?([\s\S]*)$/);
    if (headingMatch) {
      const heading = headingMatch[1].trim();
      const body = (headingMatch[2] || '').trim();
      sections.push({
        label: `Section ${sections.length + 1}: ${heading}`,
        heading,
        text: body || heading,
        tables: currentTableCursor < tables.length && body.includes('| --- |') ? [tables[currentTableCursor++]] : undefined,
      });
    } else {
      sections.push({
        label: `Section ${sections.length + 1}`,
        text: chunk,
        tables: currentTableCursor < tables.length && chunk.includes('| --- |') ? [tables[currentTableCursor++]] : undefined,
      });
    }
  }

  return { sections, fullBody: cleaned };
}

async function readDocxBuffer(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string
): Promise<ReadDocumentResult> {
  if (!hasZipMagic(bytes)) {
    return errorResult(
      fileName,
      '.docx',
      mimeType,
      bytes.byteLength,
      `Invalid or corrupted DOCX "${fileName}" (not a valid OOXML ZIP container).`,
      { format: 'docx' }
    );
  }

  const warnings: string[] = [];
  const headersAndFooters: string[] = [];

  try {
    const zip = await JSZip.loadAsync(bytes);
    if (!zip.file('word/document.xml')) {
      return errorResult(
        fileName,
        '.docx',
        mimeType,
        bytes.byteLength,
        `Corrupted DOCX "${fileName}": missing word/document.xml.`,
        { format: 'docx' }
      );
    }

    // Security notice for macro-enabled files (never execute!)
    if (zip.file('word/vbaProject.bin')) {
      warnings.push('Macro content detected inside Word archive; macros were ignored safely and never executed.');
    }

    // Extract headers & footers
    const hfFiles = Object.keys(zip.files)
      .filter((p) => /^word\/(?:header|footer)\d*\.xml$/i.test(p))
      .sort();
    for (const hf of hfFiles.slice(0, 6)) {
      const xml = (await zip.file(hf)?.async('string').catch(() => '')) || '';
      const txt = stripTags(xml);
      if (txt) headersAndFooters.push(`${hf.split('/').pop()}: ${txt}`);
    }
  } catch (err) {
    return errorResult(
      fileName,
      '.docx',
      mimeType,
      bytes.byteLength,
      `Failed to inspect DOCX "${fileName}": ${err instanceof Error ? err.message : 'Corrupted archive.'}`,
      { format: 'docx' }
    );
  }

  try {
    const nodeBuffer = Buffer.from(bytes);
    const htmlRes = await mammoth.convertToHtml({ buffer: nodeBuffer });
    const { sections, fullBody } = htmlToDocSections(htmlRes.value || '');
    let text = fullBody;
    if (!text) {
      const raw = await mammoth.extractRawText({ buffer: nodeBuffer });
      text = String(raw.value || '').trim();
    }
    if (!text) {
      return errorResult(
        fileName,
        '.docx',
        mimeType,
        bytes.byteLength,
        `No readable text found inside DOCX "${fileName}".`,
        { format: 'docx' }
      );
    }

    const finalSections = sections.length > 0 ? sections : [{ label: 'Document Body', text }];
    const fullText = clampText(
      [
        `[Document: ${fileName}]`,
        `[Format: Microsoft Word (DOCX)]`,
        `[Sections: ${finalSections.length}]`,
        headersAndFooters.length > 0 ? `[Headers/Footers: ${headersAndFooters.join(' | ')}]` : '',
        '',
        text,
      ]
        .filter(Boolean)
        .join('\n')
    );

    return {
      success: true,
      fileName,
      extension: '.docx',
      format: 'docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: bytes.byteLength,
      countLabel: `${finalSections.length} section${finalSections.length === 1 ? '' : 's'}`,
      pageOrSlideOrSheetCount: finalSections.length,
      fullText,
      sections: finalSections,
      headersAndFooters: headersAndFooters.length > 0 ? headersAndFooters : undefined,
      warnings,
    };
  } catch (err) {
    return errorResult(
      fileName,
      '.docx',
      mimeType,
      bytes.byteLength,
      `Failed to parse DOCX "${fileName}": ${err instanceof Error ? err.message : 'Corrupted document.'}`,
      { format: 'docx' }
    );
  }
}

function parsePptxParagraph(pXml: string): string {
  const tokens: string[] = [];
  const rx = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(pXml)) !== null) {
    if (m[0].toLowerCase().startsWith('<a:br')) tokens.push(' ');
    else tokens.push(decodeEntities(m[1] || ''));
  }
  return tokens.join('').replace(/\s+/g, ' ').trim();
}

async function readPptxBuffer(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string
): Promise<ReadDocumentResult> {
  if (!hasZipMagic(bytes)) {
    return errorResult(
      fileName,
      '.pptx',
      mimeType,
      bytes.byteLength,
      `Invalid or corrupted PPTX "${fileName}" (missing ZIP/OOXML signature).`,
      { format: 'pptx' }
    );
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (err) {
    return errorResult(
      fileName,
      '.pptx',
      mimeType,
      bytes.byteLength,
      `Corrupted PPTX archive "${fileName}": ${err instanceof Error ? err.message : 'Unable to unzip.'}`,
      { format: 'pptx' }
    );
  }

  const warnings: string[] = [];
  if (zip.file('ppt/vbaProject.bin')) {
    warnings.push('Macro content detected in PPTX; ignored safely and never executed.');
  }

  const slideEntries = Object.keys(zip.files)
    .map((p) => {
      const m = p.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return m ? { path: p, num: Number(m[1]) } : null;
    })
    .filter((item): item is { path: string; num: number } => Boolean(item))
    .sort((a, b) => a.num - b.num);

  if (slideEntries.length === 0) {
    return errorResult(
      fileName,
      '.pptx',
      mimeType,
      bytes.byteLength,
      `PPTX "${fileName}" contains no readable slides.`,
      { format: 'pptx' }
    );
  }

  const sections: ReadDocumentSection[] = [];
  for (const slide of slideEntries.slice(0, MAX_PPTX_SLIDES)) {
    const xml = (await zip.file(slide.path)?.async('string').catch(() => '')) || '';
    let slideTitle = '';
    const bullets: string[] = [];
    for (const sp of getAllTagMatches(xml, 'sp')) {
      const isTitle = /<p:ph\b[^>]*\btype="(?:title|ctrTitle)"/i.test(sp);
      const paras = getAllTagMatches(sp, 'p').map(parsePptxParagraph).filter(Boolean);
      if (paras.length === 0) continue;
      if (isTitle && !slideTitle) {
        slideTitle = paras.join(' ');
      } else {
        bullets.push(...paras.map((t) => `- ${t}`));
      }
    }

    const tables: DocumentTable[] = [];
    for (const tblXml of getAllTagMatches(xml, 'tbl')) {
      const rows = getAllTagMatches(tblXml, 'tr')
        .map((tr) =>
          getAllTagMatches(tr, 'tc').map((tc) =>
            getAllTagMatches(tc, 'p').map(parsePptxParagraph).filter(Boolean).join(' / ')
          )
        )
        .filter((r) => r.some(Boolean));
      if (rows.length > 0) {
        tables.push({ headers: rows[0], rows: rows.slice(1) });
      }
    }

    let speakerNotes = '';
    const relXml = (await zip.file(`ppt/slides/_rels/slide${slide.num}.xml.rels`)?.async('string').catch(() => '')) || '';
    const notesMatch = relXml.match(/Target="([^"]*notesSlides\/notesSlide\d+\.xml)"/i);
    if (notesMatch?.[1]) {
      const notesPath = notesMatch[1].replace(/^\.\.\//, 'ppt/');
      const notesXml = (await zip.file(notesPath)?.async('string').catch(() => '')) || '';
      if (notesXml) {
        speakerNotes = getAllTagMatches(notesXml, 'p')
          .map(parsePptxParagraph)
          .filter((t) => t && !/^\d+$/.test(t))
          .join('\n');
      }
    }

    const parts = [
      slideTitle ? `Title: ${slideTitle}` : '',
      ...bullets,
      ...tables.map((t) => formatTableAsMarkdown(t)),
      speakerNotes ? `Speaker Notes: ${speakerNotes}` : '',
    ].filter(Boolean);

    sections.push({
      label: `Slide ${slide.num}`,
      heading: slideTitle || `Slide ${slide.num}`,
      text: parts.join('\n') || '(Visual / empty slide)',
      tables: tables.length > 0 ? tables : undefined,
      speakerNotes: speakerNotes || undefined,
    });
  }

  const fullText = clampText(
    [
      `[Document: ${fileName}]`,
      `[Format: Microsoft PowerPoint (PPTX)]`,
      `[Total Slides: ${slideEntries.length}]`,
      '',
      ...sections.map((s) => `--- ${s.label} ---\n${s.text}`),
    ].join('\n\n')
  );

  return {
    success: true,
    fileName,
    extension: '.pptx',
    format: 'pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    sizeBytes: bytes.byteLength,
    countLabel: `${slideEntries.length} slide${slideEntries.length === 1 ? '' : 's'}`,
    pageOrSlideOrSheetCount: slideEntries.length,
    fullText,
    sections,
    warnings,
  };
}

function readXlsxBuffer(
  bytes: Uint8Array,
  fileName: string,
  ext: string,
  mimeType: string
): ReadDocumentResult {
  if (ext === '.xlsx' && !hasZipMagic(bytes)) {
    return errorResult(
      fileName,
      ext,
      mimeType,
      bytes.byteLength,
      `Corrupted XLSX spreadsheet "${fileName}" (missing ZIP/OOXML signature).`,
      { format: 'xlsx' }
    );
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, {
      type: 'array',
      cellDates: true,
      cellFormula: true,
      sheetRows: MAX_XLSX_ROWS + 10,
    });
  } catch (err) {
    return errorResult(
      fileName,
      ext,
      mimeType,
      bytes.byteLength,
      `Failed to parse spreadsheet "${fileName}": ${err instanceof Error ? err.message : 'Corrupted workbook.'}`,
      { format: 'xlsx' }
    );
  }

  const sheetNames = (workbook.SheetNames || []).slice(0, MAX_XLSX_SHEETS);
  if (sheetNames.length === 0) {
    return errorResult(fileName, ext, mimeType, bytes.byteLength, `Spreadsheet "${fileName}" contains no sheets.`, {
      format: 'xlsx',
    });
  }

  const warnings: string[] = [];
  if ((workbook.SheetNames || []).length > MAX_XLSX_SHEETS) {
    warnings.push(`Processed first ${MAX_XLSX_SHEETS} of ${workbook.SheetNames.length} worksheets.`);
  }

  const sections: ReadDocumentSection[] = [];
  for (const sheetName of sheetNames) {
    const ws = workbook.Sheets[sheetName];
    if (!ws) continue;

    // Collect formulas with calculated values
    const formulas: Array<{ cell: string; formula: string; value: string }> = [];
    for (const addr of Object.keys(ws)) {
      if (addr.startsWith('!')) continue;
      const cell = ws[addr];
      if (cell && typeof cell === 'object' && cell.f) {
        formulas.push({
          cell: addr,
          formula: `=${cell.f}`,
          value: cell.v !== undefined ? String(cell.v) : '',
        });
      }
    }

    const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    const rows = rawMatrix
      .map((r) =>
        Array.isArray(r)
          ? r.map((v) => (v instanceof Date ? v.toISOString().split('T')[0] : String(v ?? '').trim()))
          : []
      )
      .filter((r) => r.some(Boolean));

    if (rows.length === 0) {
      sections.push({ label: `Sheet: ${sheetName}`, heading: sheetName, text: '(Empty worksheet)' });
      continue;
    }

    const table: DocumentTable = {
      caption: sheetName,
      headers: rows[0],
      rows: rows.slice(1, MAX_XLSX_ROWS),
    };
    const formulaText =
      formulas.length > 0
        ? `\n\nFormulas:\n${formulas
            .slice(0, 40)
            .map((f) => `- ${f.cell}: \`${f.formula}\` (value: ${f.value})`)
            .join('\n')}`
        : '';

    sections.push({
      label: `Sheet: ${sheetName}`,
      heading: sheetName,
      text: `${formatTableAsMarkdown(table)}${formulaText}`,
      tables: [table],
      formulas: formulas.length > 0 ? formulas.slice(0, 40) : undefined,
    });
  }

  const fullText = clampText(
    [
      `[Document: ${fileName}]`,
      `[Format: Excel Spreadsheet (${ext.replace('.', '').toUpperCase()})]`,
      `[Worksheets: ${workbook.SheetNames.length}]`,
      '',
      ...sections.map((s) => `--- ${s.label} ---\n${s.text}`),
    ].join('\n\n')
  );

  return {
    success: true,
    fileName,
    extension: ext,
    format: 'xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    sizeBytes: bytes.byteLength,
    countLabel: `${workbook.SheetNames.length} sheet${workbook.SheetNames.length === 1 ? '' : 's'}`,
    pageOrSlideOrSheetCount: workbook.SheetNames.length,
    fullText,
    sections,
    warnings,
  };
}

function readPlainTextBuffer(
  bytes: Uint8Array,
  fileName: string,
  ext: string,
  mimeType: string
): ReadDocumentResult {
  if (isBinaryBuffer(bytes)) {
    return errorResult(
      fileName,
      ext,
      mimeType,
      bytes.byteLength,
      `File "${fileName}" appears to contain binary bytes rather than readable text.`,
      { format: 'txt' }
    );
  }
  const text =
    bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe
      ? new TextDecoder('utf-16le').decode(bytes.subarray(2))
      : bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff
        ? new TextDecoder('utf-16be').decode(bytes.subarray(2))
        : new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const clean = text.trim();
  if (!clean) {
    return errorResult(fileName, ext, mimeType, bytes.byteLength, `Text file "${fileName}" is empty.`, {
      format: 'txt',
    });
  }
  const lineCount = clean.split(/\r?\n/).length;
  return {
    success: true,
    fileName,
    extension: ext || '.txt',
    format: 'txt',
    mimeType: 'text/plain; charset=utf-8',
    sizeBytes: bytes.byteLength,
    countLabel: `${lineCount} line${lineCount === 1 ? '' : 's'}`,
    pageOrSlideOrSheetCount: Math.max(1, Math.ceil(lineCount / 45)),
    fullText: clampText(`[Document: ${fileName}]\n[Format: Plain Text]\n\n${clean}`),
    sections: [{ label: 'Document Text', text: clampText(clean) }],
    warnings: [],
  };
}

export async function readDocumentBufferServer(input: {
  buffer: Buffer | Uint8Array;
  fileName: string;
  mimeType?: string;
}): Promise<ReadDocumentResult> {
  const fileName = String(input.fileName || 'document').trim();
  const ext = getExt(fileName);
  const mimeType = String(input.mimeType || 'application/octet-stream').toLowerCase();
  const bytes = input.buffer instanceof Uint8Array ? input.buffer : new Uint8Array(input.buffer);

  if (!bytes || bytes.byteLength === 0) {
    return errorResult(fileName, ext, mimeType, 0, `File "${fileName}" is empty (0 bytes).`);
  }
  if (bytes.byteLength > MAX_READ_BYTES) {
    return errorResult(
      fileName,
      ext,
      mimeType,
      bytes.byteLength,
      `File "${fileName}" exceeds the 45 MB safe reading limit.`
    );
  }
  if (BLOCKED_EXTENSIONS.has(ext)) {
    return errorResult(
      fileName,
      ext,
      mimeType,
      bytes.byteLength,
      `Executable or script file "${fileName}" is blocked for security reasons.`
    );
  }

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    return readPdfBuffer(bytes, fileName, mimeType);
  }
  if (ext === '.docx' || mimeType.includes('wordprocessingml')) {
    return readDocxBuffer(bytes, fileName, mimeType);
  }
  if (ext === '.pptx' || mimeType.includes('presentationml')) {
    return readPptxBuffer(bytes, fileName, mimeType);
  }
  if (
    ext === '.xlsx' ||
    ext === '.xls' ||
    ext === '.csv' ||
    mimeType.includes('spreadsheetml') ||
    mimeType === 'application/vnd.ms-excel' ||
    mimeType === 'text/csv'
  ) {
    return readXlsxBuffer(bytes, fileName, ext || '.xlsx', mimeType);
  }
  if (['.txt', '.md', '.json', '.xml', '.yaml', '.yml', '.log', '.sql', '.ts', '.js', '.py', '.html', '.css'].includes(ext) || mimeType.startsWith('text/')) {
    return readPlainTextBuffer(bytes, fileName, ext || '.txt', mimeType);
  }

  return errorResult(
    fileName,
    ext || '(unknown)',
    mimeType,
    bytes.byteLength,
    `Unsupported document format "${ext || mimeType}". Supported formats: PDF, DOCX, PPTX, XLSX/CSV, TXT, and MD.`
  );
}

export function detectOutputFormatFromMimeOrName(fileName: string, mimeType = ''): DocumentOutputFormat | null {
  const ext = getExt(fileName);
  const mime = String(mimeType || '').toLowerCase();
  if (ext === '.pdf' || mime === 'application/pdf') return 'pdf';
  if (ext === '.docx' || mime.includes('wordprocessingml')) return 'docx';
  if (ext === '.pptx' || mime.includes('presentationml')) return 'pptx';
  if (ext === '.xlsx' || ext === '.xls' || ext === '.csv' || mime.includes('spreadsheetml')) return 'xlsx';
  if (ext === '.md' || mime.startsWith('text/markdown')) return 'md';
  if (ext === '.txt' || mime.startsWith('text/plain')) return 'txt';
  return null;
}
