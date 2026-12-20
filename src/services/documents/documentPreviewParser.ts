import JSZip from 'jszip';
import * as XLSX from 'xlsx';

export interface PreviewTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

export type DocxPreviewBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string; runs: PreviewTextRun[] }
  | { type: 'paragraph'; text: string; runs: PreviewTextRun[] }
  | { type: 'bullet'; text: string; runs: PreviewTextRun[] }
  | { type: 'table'; rows: string[][] };

export interface DocxPreviewData {
  blocks: DocxPreviewBlock[];
  wordCount: number;
  pages: DocxPreviewBlock[][];
}

export interface PptxPreviewSlide {
  slideNumber: number;
  title: string;
  bodyLines: string[];
  tables: string[][][];
  speakerNotes: string;
}

export interface PptxPreviewData {
  slides: PptxPreviewSlide[];
}

export interface XlsxPreviewSheet {
  name: string;
  headers: string[];
  rows: string[][];
  totalRows: number;
  totalCols: number;
}

export interface XlsxPreviewData {
  sheets: XlsxPreviewSheet[];
}

export interface TxtPreviewData {
  text: string;
  lines: string[];
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function extractMatchingBlocks(xml: string, tagName: string): string[] {
  const results: string[] = [];
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const openRe = new RegExp(`<${escaped}(?:\\s[^>]*)?>`, 'g');
  const tokenRe = new RegExp(`<(/?)${escaped}(?:\\s[^>]*)?(/?)>`, 'g');

  let match: RegExpExecArray | null;
  while ((match = openRe.exec(xml)) !== null) {
    if (match[0].endsWith('/>')) continue;
    const start = match.index;
    tokenRe.lastIndex = match.index + match[0].length;
    let depth = 1;
    let innerMatch: RegExpExecArray | null;
    while ((innerMatch = tokenRe.exec(xml)) !== null) {
      if (innerMatch[2] === '/') continue; // self-closing
      if (innerMatch[1] === '/') {
        depth -= 1;
        if (depth === 0) {
          results.push(xml.slice(start, innerMatch.index + innerMatch[0].length));
          openRe.lastIndex = innerMatch.index + innerMatch[0].length;
          break;
        }
      } else {
        depth += 1;
      }
    }
  }
  return results;
}

function extractPlainTextFromXml(xml: string, textTag: string): string {
  const escaped = textTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, 'g');
  const parts: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    parts.push(decodeXmlEntities(m[1]));
  }
  return parts.join('');
}

function parseWordParagraphRuns(pXml: string): PreviewTextRun[] {
  const runs = extractMatchingBlocks(pXml, 'w:r');
  if (runs.length === 0) {
    const plain = extractPlainTextFromXml(pXml, 'w:t');
    return plain ? [{ text: plain }] : [];
  }

  const parsed: PreviewTextRun[] = [];
  for (const rXml of runs) {
    const rPrBlocks = extractMatchingBlocks(rXml, 'w:rPr');
    const rPr = rPrBlocks[0] || '';
    const isBold = /<w:b(?:\s+w:val="(?:true|1|on)")?\s*\/?>/i.test(rPr) && !/<w:b\s+w:val="(?:false|0|off)"/i.test(rPr);
    const isItalic = /<w:i(?:\s+w:val="(?:true|1|on)")?\s*\/?>/i.test(rPr) && !/<w:i\s+w:val="(?:false|0|off)"/i.test(rPr);

    // Preserve line breaks inside runs
    const normalized = rXml.replace(/<w:br(?:\s[^>]*)?\/>/g, '<w:t>\n</w:t>').replace(/<w:tab(?:\s[^>]*)?\/>/g, '<w:t>\t</w:t>');
    const text = extractPlainTextFromXml(normalized, 'w:t');
    if (!text) continue;

    const prev = parsed[parsed.length - 1];
    if (prev && Boolean(prev.bold) === isBold && Boolean(prev.italic) === isItalic) {
      prev.text += text;
    } else {
      parsed.push({
        text,
        ...(isBold ? { bold: true } : {}),
        ...(isItalic ? { italic: true } : {}),
      });
    }
  }
  return parsed;
}

function parseWordParagraphBlock(pXml: string): DocxPreviewBlock | null {
  const runs = parseWordParagraphRuns(pXml);
  const text = runs.map((r) => r.text).join('').trim();
  if (!text) return null;

  const pPr = extractMatchingBlocks(pXml, 'w:pPr')[0] || '';
  const styleMatch = /<w:pStyle\s+[^>]*w:val="([^"]+)"/i.exec(pPr);
  const styleVal = (styleMatch?.[1] || '').toLowerCase();

  if (styleVal.includes('heading1') || styleVal === 'title') {
    return { type: 'heading', level: 1, text, runs };
  }
  if (styleVal.includes('heading2') || styleVal === 'subtitle') {
    return { type: 'heading', level: 2, text, runs };
  }
  if (styleVal.includes('heading3') || styleVal.includes('heading4')) {
    return { type: 'heading', level: 3, text, runs };
  }
  if (styleVal.includes('list') || styleVal.includes('bullet') || /<w:numPr[\s>]/i.test(pPr)) {
    return { type: 'bullet', text, runs };
  }

  return { type: 'paragraph', text, runs };
}

function parseWordTableBlock(tblXml: string): DocxPreviewBlock | null {
  const trBlocks = extractMatchingBlocks(tblXml, 'w:tr');
  const rows: string[][] = [];
  for (const trXml of trBlocks) {
    const tcBlocks = extractMatchingBlocks(trXml, 'w:tc');
    const row: string[] = [];
    for (const tcXml of tcBlocks) {
      const pTexts = extractMatchingBlocks(tcXml, 'w:p')
        .map((p) => extractPlainTextFromXml(p, 'w:t').trim())
        .filter(Boolean);
      row.push(pTexts.join('\n'));
    }
    if (row.some((cell) => cell.length > 0)) {
      rows.push(row);
    }
  }
  return rows.length > 0 ? { type: 'table', rows } : null;
}

function extractTopLevelWordBlocks(bodyXml: string): DocxPreviewBlock[] {
  const blocks: DocxPreviewBlock[] = [];
  const tokenRe = /<(\/?)(w:p|w:tbl)(?:\s[^>]*)?(\/?)>/g;

  let m: RegExpExecArray | null;
  let depth = 0;
  let currentTag: 'w:p' | 'w:tbl' | null = null;
  let startIdx = -1;

  while ((m = tokenRe.exec(bodyXml)) !== null) {
    const isClosing = m[1] === '/';
    const tag = m[2] as 'w:p' | 'w:tbl';
    const isSelfClosing = m[3] === '/';

    if (isSelfClosing) continue;

    if (!isClosing) {
      if (depth === 0) {
        currentTag = tag;
        startIdx = m.index;
      }
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0 && currentTag && startIdx >= 0) {
        const chunk = bodyXml.slice(startIdx, m.index + m[0].length);
        const block =
          currentTag === 'w:tbl' ? parseWordTableBlock(chunk) : parseWordParagraphBlock(chunk);
        if (block) blocks.push(block);
        currentTag = null;
        startIdx = -1;
      }
    }
  }

  return blocks;
}

function paginateDocxBlocks(blocks: DocxPreviewBlock[]): DocxPreviewBlock[][] {
  if (blocks.length === 0) return [];
  const pages: DocxPreviewBlock[][] = [];
  let current: DocxPreviewBlock[] = [];
  let weight = 0;
  const MAX_WEIGHT_PER_PAGE = 2600;

  for (const block of blocks) {
    const blockWeight =
      block.type === 'table'
        ? Math.min(1800, 180 + block.rows.length * 140)
        : block.type === 'heading'
          ? Math.max(180, block.text.length * 1.4)
          : Math.max(90, block.text.length * 1.05);

    if (current.length > 0 && weight + blockWeight > MAX_WEIGHT_PER_PAGE) {
      pages.push(current);
      current = [];
      weight = 0;
    }
    current.push(block);
    weight += blockWeight;
  }

  if (current.length > 0) {
    pages.push(current);
  }
  return pages;
}

export async function parseDocxBytesForPreview(bytes: Uint8Array): Promise<DocxPreviewData> {
  const zip = await JSZip.loadAsync(bytes);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid DOCX archive: missing word/document.xml.');
  }
  const xml = await docFile.async('string');
  const bodyMatch = extractMatchingBlocks(xml, 'w:body')[0] || xml;
  const blocks = extractTopLevelWordBlocks(bodyMatch);
  const wordCount = blocks.reduce((sum, b) => {
    if (b.type === 'table') {
      return (
        sum +
        b.rows.reduce(
          (rSum, row) => rSum + row.reduce((cSum, cell) => cSum + cell.split(/\s+/).filter(Boolean).length, 0),
          0
        )
      );
    }
    return sum + b.text.split(/\s+/).filter(Boolean).length;
  }, 0);

  return {
    blocks,
    wordCount,
    pages: paginateDocxBlocks(blocks),
  };
}

function parseDrawingParagraphs(xml: string): string[] {
  return extractMatchingBlocks(xml, 'a:p')
    .map((pXml) => extractPlainTextFromXml(pXml, 'a:t').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function parsePptxTables(slideXml: string): string[][][] {
  return extractMatchingBlocks(slideXml, 'a:tbl')
    .map((tblXml) => {
      const rows: string[][] = [];
      for (const trXml of extractMatchingBlocks(tblXml, 'a:tr')) {
        const row = extractMatchingBlocks(trXml, 'a:tc').map((tcXml) =>
          parseDrawingParagraphs(tcXml).join(' ').trim()
        );
        if (row.some((c) => c.length > 0)) rows.push(row);
      }
      return rows;
    })
    .filter((tbl) => tbl.length > 0);
}

export async function parsePptxBytesForPreview(bytes: Uint8Array): Promise<PptxPreviewData> {
  const zip = await JSZip.loadAsync(bytes);
  const slideEntries = Object.keys(zip.files)
    .map((path) => {
      const m = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(path);
      return m ? { path, num: Number.parseInt(m[1], 10) } : null;
    })
    .filter((e): e is { path: string; num: number } => Boolean(e))
    .sort((a, b) => a.num - b.num);

  if (slideEntries.length === 0) {
    throw new Error('Invalid PPTX archive: no slides found.');
  }

  const slides: PptxPreviewSlide[] = [];
  for (const entry of slideEntries) {
    const slideXml = await zip.file(entry.path)!.async('string');
    const shapes = extractMatchingBlocks(slideXml, 'p:sp');
    const tables = parsePptxTables(slideXml);

    let title = '';
    const bodyLines: string[] = [];

    for (const spXml of shapes) {
      const lines = parseDrawingParagraphs(spXml);
      if (lines.length === 0) continue;
      const isTitlePlaceholder = /<p:ph[^>]*type="(?:title|ctrTitle)"/i.test(spXml);
      if (!title && (isTitlePlaceholder || shapes.indexOf(spXml) === 0)) {
        title = lines[0];
        bodyLines.push(...lines.slice(1));
      } else {
        bodyLines.push(...lines);
      }
    }

    if (!title && bodyLines.length > 0) {
      title = bodyLines.shift() || `Slide ${entry.num}`;
    }

    let speakerNotes = '';
    const notesPath = `ppt/notesSlides/notesSlide${entry.num}.xml`;
    const notesFile = zip.file(notesPath);
    if (notesFile) {
      const notesXml = await notesFile.async('string');
      speakerNotes = parseDrawingParagraphs(notesXml)
        .filter((line) => line !== String(entry.num))
        .join('\n')
        .trim();
    }

    slides.push({
      slideNumber: entry.num,
      title: title || `Slide ${entry.num}`,
      bodyLines,
      tables,
      speakerNotes,
    });
  }

  return { slides };
}

export function parseXlsxBytesForPreview(bytes: Uint8Array): XlsxPreviewData {
  const wb = XLSX.read(bytes, { type: 'array' });
  const MAX_PREVIEW_ROWS = 250;
  const MAX_PREVIEW_COLS = 30;

  const sheets: XlsxPreviewSheet[] = wb.SheetNames.map((name) => {
    const ws = wb.Sheets[name];
    const matrix = XLSX.utils.sheet_to_json<Array<string | number | boolean | null>>(ws, {
      header: 1,
      defval: '',
      raw: false,
    });

    const totalRows = matrix.length;
    const totalCols = matrix.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
    const boundedCols = Math.min(Math.max(totalCols, 1), MAX_PREVIEW_COLS);

    const headerRow = Array.isArray(matrix[0]) ? matrix[0] : [];
    const headers = Array.from({ length: boundedCols }, (_, colIdx) =>
      String(headerRow[colIdx] ?? '').trim() || XLSX.utils.encode_col(colIdx)
    );

    const rows = matrix.slice(1, MAX_PREVIEW_ROWS + 1).map((rawRow) =>
      Array.from({ length: boundedCols }, (_, colIdx) => String(rawRow?.[colIdx] ?? ''))
    );

    return {
      name,
      headers,
      rows,
      totalRows,
      totalCols,
    };
  });

  if (sheets.length === 0) {
    throw new Error('Spreadsheet contains no worksheets.');
  }

  return { sheets };
}

export function parseTxtBytesForPreview(bytes: Uint8Array): TxtPreviewData {
  const text = new TextDecoder('utf-8').decode(bytes);
  return {
    text,
    lines: text.split(/\r?\n/),
  };
}

export function isDocumentHttpExpiredStatus(status: number | undefined): boolean {
  return status === 404 || status === 410;
}
