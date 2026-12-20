import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import PptxGenJS from 'pptxgenjs';
import * as XLSX from 'xlsx';
import {
  getDocumentTemplate,
  resolveSmartChromeDecisions,
  type DocumentDesignTemplate,
} from './documentTemplates';
import {
  formatBytesLabel,
  getMimeTypeForFormat,
  sanitizeFileName,
  type DocumentOutputFormat,
  type DocumentTable,
  type DocumentValidationReport,
  type PresentationSlide,
  type SpreadsheetSheet,
  type StructuredDocumentSpec,
} from './documentTypes';
import { validateGeneratedDocument } from './documentValidationService';

export interface GeneratedBinaryResult {
  buffer: Uint8Array;
  fileName: string;
  format: DocumentOutputFormat;
  mimeType: string;
  sizeBytes: number;
  sizeLabel: string;
  validation: DocumentValidationReport;
  outline: string[];
  previewSummary: string;
}

type RgbColor = ReturnType<typeof rgb>;

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return [r / 255, g / 255, b / 255];
}

function colorFromHex(hex: string): RgbColor {
  const [r, g, b] = hexToRgbTuple(hex);
  return rgb(r, g, b);
}

function sanitizeWinAnsi(raw: string): string {
  return String(raw || '')
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u25AA|\u25A0|\u25C6|\u25CF/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, '  ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeWinAnsiMultiline(raw: string): string[] {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => sanitizeWinAnsi(line));
}

function countSpecWords(spec: StructuredDocumentSpec): number {
  const parts: string[] = [
    spec.title || '',
    spec.subtitle || '',
    spec.executiveSummary || '',
  ];
  for (const sec of spec.sections || []) {
    parts.push(sec.heading || '');
    if (sec.callout) parts.push(sec.callout);
    parts.push(...(sec.paragraphs || []));
    parts.push(...(sec.bullets || []));
    parts.push(...(sec.numbered || []));
    for (const tbl of sec.tables || []) {
      if (tbl.caption) parts.push(tbl.caption);
      parts.push(...(tbl.headers || []));
      for (const row of tbl.rows || []) parts.push(...row.map((c) => String(c ?? '')));
    }
  }
  for (const r of spec.references || []) parts.push(r);
  const text = parts.join(' ').trim();
  if (!text) return 0;
  return text.split(/\s+/).filter(Boolean).length;
}

function wrapTextToWidth(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = sanitizeWinAnsi(text);
  if (!clean) return [''];
  const safeMaxW = Math.max(24, maxWidth);
  if (font.widthOfTextAtSize(clean, size) <= safeMaxW) return [clean];

  const spaceWidth = font.widthOfTextAtSize(' ', size);
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  let currentWidth = 0;

  for (const word of words) {
    const wordWidth = font.widthOfTextAtSize(word, size);
    const nextWidth = current ? currentWidth + spaceWidth + wordWidth : wordWidth;
    if (nextWidth <= safeMaxW) {
      current = current ? `${current} ${word}` : word;
      currentWidth = nextWidth;
    } else {
      if (current) lines.push(current);
      if (wordWidth > safeMaxW) {
        let slice = '';
        let sliceWidth = 0;
        for (const ch of word) {
          const chWidth = font.widthOfTextAtSize(ch, size);
          if (sliceWidth + chWidth > safeMaxW && slice) {
            lines.push(slice);
            slice = ch;
            sliceWidth = chWidth;
          } else {
            slice += ch;
            sliceWidth += chWidth;
          }
        }
        current = slice;
        currentWidth = sliceWidth;
      } else {
        current = word;
        currentWidth = wordWidth;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  mono?: boolean;
}

interface WrappedRichWord {
  text: string;
  font: PDFFont;
  size: number;
  width: number;
  isCode?: boolean;
  leadingSpace?: boolean;
}

function parseInlineMarkdownRuns(raw: string): InlineRun[] {
  const input = String(raw || '');
  if (!input.includes('*') && !input.includes('`') && !input.includes('__')) {
    return [{ text: input }];
  }

  const runs: InlineRun[] = [];
  const regex = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|(?<!\*)\*[^*\n]+\*(?!\*)|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(input)) !== null) {
    if (match.index > lastIdx) {
      runs.push({ text: input.slice(lastIdx, match.index) });
    }
    const token = match[0];
    if (token.startsWith('***') && token.endsWith('***')) {
      runs.push({ text: token.slice(3, -3), bold: true, italic: true });
    } else if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      runs.push({ text: token.slice(2, -2), bold: true });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      runs.push({ text: token.slice(1, -1), mono: true });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      runs.push({ text: token.slice(1, -1), italic: true });
    } else {
      runs.push({ text: token });
    }
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < input.length) {
    runs.push({ text: input.slice(lastIdx) });
  }
  return runs.length > 0 ? runs : [{ text: input }];
}

function wrapRichParagraph(
  raw: string,
  fonts: { regular: PDFFont; bold: PDFFont; italic: PDFFont; boldItalic: PDFFont; mono: PDFFont },
  baseSize: number,
  maxWidth: number
): WrappedRichWord[][] {
  const safeMaxW = Math.max(48, maxWidth);
  const lines: WrappedRichWord[][] = [];
  const rawParagraphLines = String(raw || '').replace(/\r\n/g, '\n').split('\n');

  for (const paraLine of rawParagraphLines) {
    const trimmed = paraLine.trim();
    if (!trimmed) {
      lines.push([]);
      continue;
    }

    const runs = parseInlineMarkdownRuns(trimmed);
    const tokens: WrappedRichWord[] = [];

    let prevRunEndedWithSpace = false;
    for (const run of runs) {
      const clean = sanitizeWinAnsi(run.text);
      if (!clean) continue;
      const font = run.mono
        ? fonts.mono
        : run.bold && run.italic
          ? fonts.boldItalic
          : run.bold
            ? fonts.bold
            : run.italic
              ? fonts.italic
              : fonts.regular;
      const size = run.mono ? Math.max(7.2, baseSize * 0.89) : baseSize;
      const words = clean.split(' ').filter(Boolean);
      const startsWithSpace = /^\s/.test(run.text);
      const endsWithSpace = /\s$/.test(run.text);

      words.forEach((word, wIdx) => {
        const needsLeadingSpace =
          tokens.length > 0 && (wIdx > 0 || startsWithSpace || prevRunEndedWithSpace);
        tokens.push({
          text: word,
          font,
          size,
          width: font.widthOfTextAtSize(word, size),
          isCode: run.mono,
          leadingSpace: needsLeadingSpace,
        });
      });
      if (words.length > 0) {
        prevRunEndedWithSpace = endsWithSpace;
      } else if (startsWithSpace || endsWithSpace) {
        prevRunEndedWithSpace = true;
      }
    }

    if (tokens.length === 0) {
      continue;
    }

    let currentLine: WrappedRichWord[] = [];
    let currentWidth = 0;

    for (const tok of tokens) {
      const spaceW = tok.leadingSpace && currentLine.length > 0
        ? tok.font.widthOfTextAtSize(' ', tok.size)
        : 0;
      if (currentLine.length === 0 || currentWidth + spaceW + tok.width <= safeMaxW) {
        currentLine.push({
          ...tok,
          leadingSpace: currentLine.length > 0 && tok.leadingSpace,
        });
        currentWidth += spaceW + tok.width;
      } else {
        lines.push(currentLine);
        if (tok.width > safeMaxW) {
          // Break unusually long token (e.g. URL/identifier) cleanly
          let chunk = '';
          let chunkW = 0;
          for (const ch of tok.text) {
            const cw = tok.font.widthOfTextAtSize(ch, tok.size);
            if (chunk && chunkW + cw > safeMaxW) {
              lines.push([{ ...tok, text: chunk, width: chunkW, leadingSpace: false }]);
              chunk = ch;
              chunkW = cw;
            } else {
              chunk += ch;
              chunkW += cw;
            }
          }
          currentLine = chunk ? [{ ...tok, text: chunk, width: chunkW, leadingSpace: false }] : [];
          currentWidth = chunkW;
        } else {
          currentLine = [{ ...tok, leadingSpace: false }];
          currentWidth = tok.width;
        }
      }
    }

    if (currentLine.length > 0) {
      lines.push(currentLine);
    }
  }

  return lines;
}

function isNumericCellValue(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return false;
  return /^[-+]?(?:[$€£]|RWF|USD|EUR|FRw)?\s?\d{1,3}(?:,\d{3})*(?:\.\d+)?%?(?:\s?(?:RWF|USD|EUR|FRw|%|x|X|M|B|K))?$/.test(s)
    || /^[-+]?\d+(?:\.\d+)?%?$/.test(s);
}

function computeSmartColumnWidths(
  headers: string[],
  rows: string[][],
  colCount: number,
  contentWidth: number,
  headerFont: PDFFont,
  bodyFont: PDFFont,
  fontSize: number,
  cellPad: number
): number[] {
  if (colCount <= 1) return [contentWidth];

  const sampleRows = rows.slice(0, 40);
  const desired: number[] = [];

  for (let c = 0; c < colCount; c++) {
    const hdr = sanitizeWinAnsi(headers[c] || '');
    const hdrW = headerFont.widthOfTextAtSize(hdr, fontSize) + cellPad * 2 + 6;
    const lengths = sampleRows.map((r) => {
      const val = sanitizeWinAnsi(r[c] || '');
      // Cap single-cell outlier influence so one huge paragraph doesn't starve all others
      const capped = val.length > 90 ? val.slice(0, 90) : val;
      return bodyFont.widthOfTextAtSize(capped, fontSize) + cellPad * 2 + 4;
    });
    lengths.sort((a, b) => a - b);
    const p80 = lengths.length > 0 ? lengths[Math.floor((lengths.length - 1) * 0.8)] : hdrW;
    const maxW = lengths.length > 0 ? lengths[lengths.length - 1] : hdrW;
    // Blend p80 & max mildly for balanced readable columns
    const rawDesired = Math.max(hdrW, Math.min(maxW, p80 * 0.82 + maxW * 0.18));
    desired.push(Math.max(38, rawDesired));
  }

  const totalDesired = desired.reduce((a, b) => a + b, 0);
  if (totalDesired <= contentWidth) {
    // Expand proportionally to cleanly fill contentWidth
    const scale = contentWidth / Math.max(1, totalDesired);
    return desired.map((w) => w * scale);
  }

  // Soft square-root compression prevents short ID/% columns from starving text columns
  const minColW = Math.max(34, Math.min(62, contentWidth / (colCount * 2.2)));
  const compressed = desired.map((w) => Math.max(minColW, Math.pow(w, 0.72)));
  const compSum = compressed.reduce((a, b) => a + b, 0);
  let widths = compressed.map((w) => (w / Math.max(1, compSum)) * contentWidth);

  // Second pass: enforce minColW floor strictly without exceeding contentWidth
  let deficit = 0;
  let surplusTotal = 0;
  for (let i = 0; i < widths.length; i++) {
    if (widths[i] < minColW) {
      deficit += minColW - widths[i];
      widths[i] = minColW;
    } else {
      surplusTotal += widths[i] - minColW;
    }
  }
  if (deficit > 0 && surplusTotal > 0) {
    widths = widths.map((w) =>
      w > minColW ? w - ((w - minColW) / surplusTotal) * deficit : w
    );
  }

  return widths;
}

function getBulletGlyph(style: DocumentDesignTemplate['bulletStyle']): string {
  switch (style) {
    case 'dash':
      return '-';
    case 'square':
      return '[]'; // Drawn geometrically instead of glyph when possible
    case 'diamond':
      return '*';
    default:
      return '*';
  }
}

function resolveDocLabels(lang: string) {
  if (lang === 'rw') {
    return {
      toc: 'IBIRIMO',
      summary: 'INCAMAKE',
      author: 'Umwanditsi',
      organization: 'Ikigo',
      date: 'Itariki',
      changes: 'IMPINDUKA ZAKOZWE',
      references: 'ISOKO / REFERENCES',
      limitations: 'ICYITONDERWA',
      pageLabel: (p: number, t: number) => `Page ${p} of ${t}`,
    };
  }
  if (lang === 'fr') {
    return {
      toc: 'TABLE DES MATIERES',
      summary: 'RESUME EXECUTIF',
      author: 'Auteur',
      organization: 'Organisation',
      date: 'Date',
      changes: 'RESUME DES MODIFICATIONS',
      references: 'REFERENCES',
      limitations: 'NOTES ET LIMITES',
      pageLabel: (p: number, t: number) => `Page ${p} of ${t}`,
    };
  }
  return {
    toc: 'TABLE OF CONTENTS',
    summary: 'EXECUTIVE SUMMARY',
    author: 'Author',
    organization: 'Organization',
    date: 'Date',
    changes: 'SUMMARY OF CHANGES',
    references: 'REFERENCES',
    limitations: 'NOTES & LIMITATIONS',
    pageLabel: (p: number, t: number) => `Page ${p} of ${t}`,
  };
}

// ============================================================================
// 1. PDF GENERATOR (Dynamic Measurement + Distinct Template Architecture)
// ============================================================================
async function generatePdfBuffer(spec: StructuredDocumentSpec): Promise<{
  bytes: Uint8Array;
  hasCoverPage: boolean;
}> {
  const template = getDocumentTemplate(spec.templateId);
  const pdf = await PDFDocument.create();
  pdf.setTitle(sanitizeWinAnsi(spec.title));
  if (spec.author && spec.author.trim()) {
    pdf.setAuthor(sanitizeWinAnsi(spec.author));
  }
  if (spec.subtitle && spec.subtitle.trim()) {
    pdf.setSubject(sanitizeWinAnsi(spec.subtitle));
  }

  // Embed font pairing suited to template
  const useSerifBody =
    template.fontPairing === 'classic_serif' ||
    template.fontPairing === 'editorial_serif' ||
    template.fontPairing === 'serif';
  const useSerifHeadings =
    template.fontPairing === 'classic_serif' ||
    template.fontPairing === 'editorial_serif' ||
    template.fontPairing === 'serif';

  const helvReg = await pdf.embedFont(StandardFonts.Helvetica);
  const helvBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const helvObl = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const helvBoldObl = await pdf.embedFont(StandardFonts.HelveticaBoldOblique);
  const timesReg = useSerifBody || useSerifHeadings ? await pdf.embedFont(StandardFonts.TimesRoman) : helvReg;
  const timesBold = useSerifBody || useSerifHeadings ? await pdf.embedFont(StandardFonts.TimesRomanBold) : helvBold;
  const timesItal = useSerifBody ? await pdf.embedFont(StandardFonts.TimesRomanItalic) : helvObl;
  const timesBoldItal = useSerifBody ? await pdf.embedFont(StandardFonts.TimesRomanBoldItalic) : helvBoldObl;
  const monoFont = await pdf.embedFont(StandardFonts.Courier);

  const fontBody = useSerifBody ? timesReg : helvReg;
  const fontBodyBold = useSerifBody ? timesBold : helvBold;
  const fontBodyItalic = useSerifBody ? timesItal : helvObl;
  const fontBodyBoldItalic = useSerifBody ? timesBoldItal : helvBoldObl;
  const fontHeadingBold = useSerifHeadings ? timesBold : helvBold;
  const fontHeadingReg = useSerifHeadings ? timesReg : helvReg;

  const richFonts = {
    regular: fontBody,
    bold: fontBodyBold,
    italic: fontBodyItalic,
    boldItalic: fontBodyBoldItalic,
    mono: monoFont,
  };

  // A4 dimensions (pt)
  const pageWidth = 595.28;
  const pageHeight = 841.89;

  // Smart chrome decisions based on real content length & template policy
  const wordCount = countSpecWords(spec);
  const chrome = resolveSmartChromeDecisions({
    template,
    sectionCount: spec.sections.length,
    wordCount,
    lengthPreference: spec.lengthPreference,
    explicitCoverPage: spec.includeCoverPage,
    explicitToc: spec.includeTableOfContents,
    format: 'pdf',
  });
  const coverEnabled = chrome.includeCoverPage && template.coverStyle !== 'none';
  const tocEnabled = chrome.includeTableOfContents && spec.sections.length >= 2;

  // Gentle layout compaction ONLY for explicit one-page requests (never drops content!)
  const isOnePageMode = spec.lengthPreference === 'one_page';
  const marginTop = isOnePageMode ? Math.max(36, template.margins.top - 10) : template.margins.top;
  const marginRight = isOnePageMode ? Math.max(36, template.margins.right - 8) : template.margins.right;
  const marginBottom = isOnePageMode ? Math.max(36, template.margins.bottom - 10) : template.margins.bottom;
  const marginLeft = isOnePageMode ? Math.max(36, template.margins.left - 8) : template.margins.left;
  const contentWidth = pageWidth - marginLeft - marginRight;

  const bodySize = isOnePageMode ? Math.max(8.7, template.fontSizeBody - 0.8) : template.fontSizeBody;
  const lineSpacing = isOnePageMode ? Math.max(1.24, template.lineSpacing - 0.1) : template.lineSpacing;
  const bodyLineH = bodySize * lineSpacing;
  const paraGap = isOnePageMode ? Math.max(3.5, template.paragraphSpacingPt - 2) : template.paragraphSpacingPt;
  const secGap = isOnePageMode ? Math.max(7, template.sectionSpacingPt - 4) : template.sectionSpacingPt;

  const headerReserved = template.headerStyle === 'none' ? 0 : 18;
  const footerReserved = 20;
  const bottomLimitY = marginBottom + footerReserved;
  const docDate = spec.date || new Date().toISOString().split('T')[0];
  const labels = resolveDocLabels(spec.language);

  const primary = colorFromHex(template.primaryColor);
  const accent = colorFromHex(template.accentColor);
  const darkText = colorFromHex(template.darkTextColor);
  const mutedText = colorFromHex(template.mutedTextColor);
  const softBg = colorFromHex(template.softBgColor);
  const borderCol = colorFromHex(template.borderColor);
  const white = rgb(1, 1, 1);

  const drawCenteredText = (
    page: PDFPage,
    text: string,
    centerX: number,
    yPos: number,
    font: PDFFont,
    size: number,
    color: RgbColor
  ) => {
    const clean = sanitizeWinAnsi(text);
    const w = font.widthOfTextAtSize(clean, size);
    page.drawText(clean, { x: centerX - w / 2, y: yPos, size, font, color });
  };

  // ------------------------------------------------------------------
  // COVER PAGE RENDERER (genuinely distinct per template coverStyle!)
  // ------------------------------------------------------------------
  const drawCoverPage = () => {
    const cover = pdf.addPage([pageWidth, pageHeight]);
    const cStyle = template.coverStyle;
    const metaRows = [
      spec.author ? `${labels.author}: ${sanitizeWinAnsi(spec.author)}` : '',
      spec.organization ? `${labels.organization}: ${sanitizeWinAnsi(spec.organization)}` : '',
      `${labels.date}: ${sanitizeWinAnsi(docDate)}`,
    ].filter(Boolean);

    if (cStyle === 'academic_title') {
      // Formal centered serif academic title page (zero heavy color blocks)
      const cx = pageWidth / 2;
      cover.drawLine({
        start: { x: marginLeft + 40, y: pageHeight - 108 },
        end: { x: pageWidth - marginRight - 40, y: pageHeight - 108 },
        thickness: 1.5,
        color: primary,
      });
      cover.drawLine({
        start: { x: marginLeft + 40, y: pageHeight - 112 },
        end: { x: pageWidth - marginRight - 40, y: pageHeight - 112 },
        thickness: 0.5,
        color: accent,
      });
      if (spec.organization) {
        drawCenteredText(cover, spec.organization.toUpperCase(), cx, pageHeight - 146, fontBodyBold, 10, mutedText);
      } else {
        drawCenteredText(cover, template.name.toUpperCase(), cx, pageHeight - 146, fontBodyBold, 9.5, mutedText);
      }

      const tLines = wrapTextToWidth(spec.title, fontHeadingBold, 24, contentWidth - 40);
      let ty = pageHeight - 235;
      for (const line of tLines.slice(0, 4)) {
        drawCenteredText(cover, line, cx, ty, fontHeadingBold, 24, primary);
        ty -= 32;
      }

      if (spec.subtitle) {
        ty -= 6;
        const sLines = wrapTextToWidth(spec.subtitle, fontBodyItalic, 12.5, contentWidth - 60);
        for (const line of sLines.slice(0, 3)) {
          drawCenteredText(cover, line, cx, ty, fontBodyItalic, 12.5, mutedText);
          ty -= 18;
        }
      }

      cover.drawLine({
        start: { x: cx - 55, y: ty - 14 },
        end: { x: cx + 55, y: ty - 14 },
        thickness: 1,
        color: accent,
      });

      if (spec.executiveSummary) {
        const sumLines = wrapTextToWidth(spec.executiveSummary, fontBody, 9.8, contentWidth - 80).slice(0, 8);
        let ey = Math.min(ty - 62, 410);
        drawCenteredText(cover, 'ABSTRACT', cx, ey, fontBodyBold, 8.8, primary);
        ey -= 16;
        for (const line of sumLines) {
          cover.drawText(line, { x: marginLeft + 40, y: ey, size: 9.8, font: fontBody, color: darkText });
          ey -= 14.5;
        }
      }

      let my = 158;
      for (const row of metaRows) {
        drawCenteredText(cover, row, cx, my, fontBody, 10.2, darkText);
        my -= 18;
      }
      cover.drawLine({
        start: { x: marginLeft + 40, y: 112 },
        end: { x: pageWidth - marginRight - 40, y: 112 },
        thickness: 0.8,
        color: borderCol,
      });
      return;
    }

    if (cStyle === 'institutional_framed') {
      // Double-bordered formal institutional cover
      cover.drawRectangle({
        x: 34,
        y: 34,
        width: pageWidth - 68,
        height: pageHeight - 68,
        borderColor: primary,
        borderWidth: 1.5,
      });
      cover.drawRectangle({
        x: 40,
        y: 40,
        width: pageWidth - 80,
        height: pageHeight - 80,
        borderColor: borderCol,
        borderWidth: 0.6,
      });

      const cx = pageWidth / 2;
      drawCenteredText(cover, template.name.toUpperCase(), cx, pageHeight - 115, fontBodyBold, 9.2, accent);
      cover.drawLine({
        start: { x: cx - 70, y: pageHeight - 127 },
        end: { x: cx + 70, y: pageHeight - 127 },
        thickness: 0.9,
        color: accent,
      });

      const tLines = wrapTextToWidth(spec.title, fontHeadingBold, 23, contentWidth - 40);
      let ty = pageHeight - 230;
      for (const line of tLines.slice(0, 4)) {
        drawCenteredText(cover, line, cx, ty, fontHeadingBold, 23, primary);
        ty -= 30;
      }
      if (spec.subtitle) {
        const sLines = wrapTextToWidth(spec.subtitle, fontBodyItalic, 12, contentWidth - 60);
        ty -= 8;
        for (const line of sLines.slice(0, 3)) {
          drawCenteredText(cover, line, cx, ty, fontBodyItalic, 12, mutedText);
          ty -= 17;
        }
      }
      if (spec.executiveSummary) {
        const sumLines = wrapTextToWidth(spec.executiveSummary, fontBody, 9.7, contentWidth - 68).slice(0, 8);
        const boxH = sumLines.length * 14.5 + 32;
        const boxY = Math.max(225, ty - boxH - 42);
        cover.drawRectangle({
          x: marginLeft + 18,
          y: boxY,
          width: contentWidth - 36,
          height: boxH,
          color: softBg,
          borderColor: borderCol,
          borderWidth: 0.8,
        });
        let sy = boxY + boxH - 22;
        for (const line of sumLines) {
          cover.drawText(line, { x: marginLeft + 34, y: sy, size: 9.7, font: fontBody, color: darkText });
          sy -= 14.5;
        }
      }
      let my = 126;
      for (const row of metaRows) {
        drawCenteredText(cover, row, cx, my, fontBody, 9.8, darkText);
        my -= 16;
      }
      return;
    }

    if (cStyle === 'technical_grid') {
      // Crisp engineering spec sheet cover (thin top bar + structured metadata grid)
      cover.drawRectangle({ x: 0, y: pageHeight - 10, width: pageWidth, height: 10, color: primary });
      cover.drawRectangle({ x: 0, y: pageHeight - 14, width: pageWidth, height: 4, color: accent });

      cover.drawText(sanitizeWinAnsi(template.name.toUpperCase()), {
        x: marginLeft,
        y: pageHeight - 78,
        size: 9,
        font: monoFont,
        color: accent,
      });

      const tLines = wrapTextToWidth(spec.title, fontHeadingBold, 26, contentWidth);
      let ty = pageHeight - 120;
      for (const line of tLines.slice(0, 4)) {
        cover.drawText(line, { x: marginLeft, y: ty, size: 26, font: fontHeadingBold, color: primary });
        ty -= 33;
      }
      if (spec.subtitle) {
        const sLines = wrapTextToWidth(spec.subtitle, fontBody, 12, contentWidth);
        ty -= 4;
        for (const line of sLines.slice(0, 3)) {
          cover.drawText(line, { x: marginLeft, y: ty, size: 12, font: fontBody, color: mutedText });
          ty -= 17;
        }
      }
      cover.drawLine({
        start: { x: marginLeft, y: ty - 14 },
        end: { x: pageWidth - marginRight, y: ty - 14 },
        thickness: 1.2,
        color: primary,
      });

      // Metadata grid table
      const gridY = ty - 38;
      const gridItems: Array<[string, string]> = [
        ['DOCUMENT TYPE', template.name],
        ['DATE', docDate],
        ['SECTIONS', String(spec.sections.length)],
        ...(spec.author ? [['AUTHOR', sanitizeWinAnsi(spec.author)] as [string, string]] : []),
        ...(spec.organization ? [['ORGANIZATION', sanitizeWinAnsi(spec.organization)] as [string, string]] : []),
      ];
      let gy = gridY;
      gridItems.forEach(([k, v], idx) => {
        const rowY = gy - idx * 24;
        cover.drawRectangle({
          x: marginLeft,
          y: rowY - 18,
          width: 145,
          height: 22,
          color: softBg,
          borderColor: borderCol,
          borderWidth: 0.6,
        });
        cover.drawRectangle({
          x: marginLeft + 145,
          y: rowY - 18,
          width: contentWidth - 145,
          height: 22,
          color: white,
          borderColor: borderCol,
          borderWidth: 0.6,
        });
        cover.drawText(k, { x: marginLeft + 8, y: rowY - 10, size: 8, font: monoFont, color: mutedText });
        cover.drawText(v, { x: marginLeft + 153, y: rowY - 10, size: 8.8, font: fontBodyBold, color: darkText });
      });

      if (spec.executiveSummary) {
        const sumLines = wrapTextToWidth(spec.executiveSummary, fontBody, 9.8, contentWidth - 28).slice(0, 8);
        const boxH = sumLines.length * 14.5 + 34;
        const boxY = Math.max(92, gy - gridItems.length * 24 - boxH - 28);
        cover.drawRectangle({
          x: marginLeft,
          y: boxY,
          width: contentWidth,
          height: boxH,
          color: softBg,
          borderColor: borderCol,
          borderWidth: 0.7,
        });
        cover.drawRectangle({ x: marginLeft, y: boxY, width: 3, height: boxH, color: accent });
        cover.drawText('SCOPE & SUMMARY', { x: marginLeft + 14, y: boxY + boxH - 18, size: 8, font: monoFont, color: accent });
        let sy = boxY + boxH - 34;
        for (const line of sumLines) {
          cover.drawText(line, { x: marginLeft + 14, y: sy, size: 9.8, font: fontBody, color: darkText });
          sy -= 14.5;
        }
      }
      return;
    }

    if (cStyle === 'corporate_left_bar') {
      // Modern architectural side strip — clean white body, structured left bar
      cover.drawRectangle({ x: 0, y: 0, width: 22, height: pageHeight, color: primary });
      cover.drawRectangle({ x: 22, y: 0, width: 4, height: pageHeight, color: accent });

      const x0 = Math.max(marginLeft, 64);
      const w0 = pageWidth - marginRight - x0;

      cover.drawText(sanitizeWinAnsi(template.name.toUpperCase()), {
        x: x0,
        y: pageHeight - 150,
        size: 9.5,
        font: fontBodyBold,
        color: accent,
      });
      const tLines = wrapTextToWidth(spec.title, fontHeadingBold, 28, w0);
      let ty = pageHeight - 196;
      for (const line of tLines.slice(0, 4)) {
        cover.drawText(line, { x: x0, y: ty, size: 28, font: fontHeadingBold, color: primary });
        ty -= 35;
      }
      cover.drawLine({
        start: { x: x0, y: ty - 4 },
        end: { x: x0 + 72, y: ty - 4 },
        thickness: 2.5,
        color: accent,
      });
      if (spec.subtitle) {
        const sLines = wrapTextToWidth(spec.subtitle, fontBody, 12.5, w0);
        ty -= 28;
        for (const line of sLines.slice(0, 3)) {
          cover.drawText(line, { x: x0, y: ty, size: 12.5, font: fontBody, color: mutedText });
          ty -= 18;
        }
      }
      if (spec.executiveSummary) {
        const sumLines = wrapTextToWidth(spec.executiveSummary, fontBody, 10, w0 - 20).slice(0, 9);
        const boxH = sumLines.length * 15 + 32;
        const boxY = Math.max(195, Math.min(340, ty - boxH - 42));
        cover.drawRectangle({ x: x0, y: boxY, width: w0, height: boxH, color: softBg });
        cover.drawText(labels.summary, { x: x0 + 14, y: boxY + boxH - 18, size: 8, font: fontBodyBold, color: primary });
        let sy = boxY + boxH - 34;
        for (const line of sumLines) {
          cover.drawText(line, { x: x0 + 14, y: sy, size: 10, font: fontBody, color: darkText });
          sy -= 15;
        }
      }
      cover.drawLine({ start: { x: x0, y: 122 }, end: { x: x0 + w0, y: 122 }, thickness: 0.7, color: borderCol });
      let my = 100;
      for (const row of metaRows) {
        cover.drawText(row, { x: x0, y: my, size: 9.5, font: fontBody, color: mutedText });
        my -= 15;
      }
      return;
    }

    if (cStyle === 'financial_summary') {
      // Precision financial cover with ledger double-rule & snapshot box
      cover.drawLine({ start: { x: marginLeft, y: pageHeight - 62 }, end: { x: pageWidth - marginRight, y: pageHeight - 62 }, thickness: 2, color: primary });
      cover.drawLine({ start: { x: marginLeft, y: pageHeight - 66 }, end: { x: pageWidth - marginRight, y: pageHeight - 66 }, thickness: 0.6, color: accent });

      cover.drawText(sanitizeWinAnsi(template.name.toUpperCase()), {
        x: marginLeft,
        y: pageHeight - 108,
        size: 9,
        font: fontBodyBold,
        color: accent,
      });
      const tLines = wrapTextToWidth(spec.title, fontHeadingBold, 26, contentWidth);
      let ty = pageHeight - 150;
      for (const line of tLines.slice(0, 4)) {
        cover.drawText(line, { x: marginLeft, y: ty, size: 26, font: fontHeadingBold, color: primary });
        ty -= 33;
      }
      if (spec.subtitle) {
        const sLines = wrapTextToWidth(spec.subtitle, fontBody, 12, contentWidth);
        for (const line of sLines.slice(0, 3)) {
          cover.drawText(line, { x: marginLeft, y: ty - 4, size: 12, font: fontBody, color: mutedText });
          ty -= 17;
        }
      }

      if (spec.executiveSummary) {
        const sumLines = wrapTextToWidth(spec.executiveSummary, fontBody, 9.8, contentWidth - 28).slice(0, 8);
        const boxH = sumLines.length * 14.5 + 34;
        const boxY = Math.max(210, ty - boxH - 48);
        cover.drawRectangle({
          x: marginLeft,
          y: boxY,
          width: contentWidth,
          height: boxH,
          color: softBg,
          borderColor: borderCol,
          borderWidth: 0.8,
        });
        cover.drawText('EXECUTIVE OVERVIEW', { x: marginLeft + 14, y: boxY + boxH - 18, size: 8, font: fontBodyBold, color: primary });
        let sy = boxY + boxH - 34;
        for (const line of sumLines) {
          cover.drawText(line, { x: marginLeft + 14, y: sy, size: 9.8, font: fontBody, color: darkText });
          sy -= 14.5;
        }
      }

      // Summary metadata strip at bottom
      const stripY = 128;
      cover.drawLine({ start: { x: marginLeft, y: stripY }, end: { x: pageWidth - marginRight, y: stripY }, thickness: 1, color: primary });
      const cellW = contentWidth / Math.max(1, metaRows.length);
      metaRows.forEach((row, idx) => {
        cover.drawText(row, { x: marginLeft + idx * cellW, y: stripY - 20, size: 9, font: fontBody, color: mutedText });
      });
      cover.drawLine({ start: { x: marginLeft, y: stripY - 32 }, end: { x: pageWidth - marginRight, y: stripY - 32 }, thickness: 0.6, color: borderCol });
      return;
    }

    if (cStyle === 'minimal_typographic') {
      // Pure typographic cover — zero colored blocks, refined whitespace
      cover.drawLine({ start: { x: marginLeft, y: pageHeight - 170 }, end: { x: marginLeft + 48, y: pageHeight - 170 }, thickness: 2, color: primary });
      cover.drawText(sanitizeWinAnsi(template.name.toUpperCase()), {
        x: marginLeft,
        y: pageHeight - 154,
        size: 8.5,
        font: fontBodyBold,
        color: mutedText,
      });
      const tLines = wrapTextToWidth(spec.title, fontHeadingBold, 28, contentWidth);
      let ty = pageHeight - 216;
      for (const line of tLines.slice(0, 4)) {
        cover.drawText(line, { x: marginLeft, y: ty, size: 28, font: fontHeadingBold, color: primary });
        ty -= 35;
      }
      if (spec.subtitle) {
        const sLines = wrapTextToWidth(spec.subtitle, fontBody, 12.5, contentWidth);
        ty -= 6;
        for (const line of sLines.slice(0, 3)) {
          cover.drawText(line, { x: marginLeft, y: ty, size: 12.5, font: fontBody, color: mutedText });
          ty -= 18;
        }
      }
      if (spec.executiveSummary) {
        const sumLines = wrapTextToWidth(spec.executiveSummary, fontBody, 10, contentWidth - 40).slice(0, 8);
        let sy = Math.min(ty - 46, 360);
        for (const line of sumLines) {
          cover.drawText(line, { x: marginLeft, y: sy, size: 10, font: fontBody, color: darkText });
          sy -= 15.5;
        }
      }
      let my = 112;
      for (const row of metaRows) {
        cover.drawText(row, { x: marginLeft, y: my, size: 9.2, font: fontBody, color: mutedText });
        my -= 15;
      }
      return;
    }

    // Default: 'executive_split' — clean white upper, refined accent bar, balanced summary
    cover.drawRectangle({ x: marginLeft, y: pageHeight - 140, width: 6, height: 84, color: accent });
    cover.drawText(sanitizeWinAnsi(template.name.toUpperCase()), {
      x: marginLeft + 20,
      y: pageHeight - 72,
      size: 9.2,
      font: fontBodyBold,
      color: accent,
    });
    const tLines = wrapTextToWidth(spec.title, fontHeadingBold, 27, contentWidth - 24);
    let ty = pageHeight - 104;
    for (const line of tLines.slice(0, 4)) {
      cover.drawText(line, { x: marginLeft + 20, y: ty, size: 27, font: fontHeadingBold, color: primary });
      ty -= 34;
    }
    if (spec.subtitle) {
      const sLines = wrapTextToWidth(spec.subtitle, fontBody, 12.5, contentWidth - 24);
      ty -= 12;
      for (const line of sLines.slice(0, 3)) {
        cover.drawText(line, { x: marginLeft + 20, y: ty, size: 12.5, font: fontBody, color: mutedText });
        ty -= 18;
      }
    }
    cover.drawLine({
      start: { x: marginLeft, y: Math.min(ty - 20, pageHeight - 280) },
      end: { x: pageWidth - marginRight, y: Math.min(ty - 20, pageHeight - 280) },
      thickness: 0.8,
      color: borderCol,
    });
    if (spec.executiveSummary) {
      const sumLines = wrapTextToWidth(spec.executiveSummary, fontBody, 10, contentWidth - 36).slice(0, 9);
      const boxH = sumLines.length * 15 + 36;
      const boxY = Math.max(190, Math.min(340, ty - boxH - 48));
      cover.drawRectangle({
        x: marginLeft,
        y: boxY,
        width: contentWidth,
        height: boxH,
        color: softBg,
        borderColor: borderCol,
        borderWidth: 0.7,
      });
      cover.drawRectangle({ x: marginLeft, y: boxY, width: 3.5, height: boxH, color: accent });
      cover.drawText(labels.summary, { x: marginLeft + 16, y: boxY + boxH - 20, size: 8.2, font: fontBodyBold, color: accent });
      let sy = boxY + boxH - 36;
      for (const line of sumLines) {
        cover.drawText(line, { x: marginLeft + 16, y: sy, size: 10, font: fontBody, color: darkText });
        sy -= 15;
      }
    }
    cover.drawLine({ start: { x: marginLeft, y: 120 }, end: { x: pageWidth - marginRight, y: 120 }, thickness: 0.8, color: borderCol });
    let my = 99;
    for (const row of metaRows) {
      cover.drawText(row, { x: marginLeft, y: my, size: 9.5, font: fontBody, color: mutedText });
      my -= 15;
    }
  };

  if (coverEnabled) {
    drawCoverPage();
  }

  // Track content pages & content presence to guarantee zero blank pages
  interface ContentPageState {
    page: PDFPage;
    pageNumber1Based: number;
    isFirstContentPage: boolean;
    hasContent: boolean;
  }

  const contentPages: ContentPageState[] = [];
  let pageState: ContentPageState;
  let y = 0;

  const createContentPage = (): ContentPageState => {
    const pg = pdf.addPage([pageWidth, pageHeight]);
    const isFirstContent = contentPages.length === 0;
    const state: ContentPageState = {
      page: pg,
      pageNumber1Based: pdf.getPageCount(),
      isFirstContentPage: isFirstContent,
      hasContent: false,
    };
    contentPages.push(state);
    const hasHeader =
      template.headerStyle !== 'none' &&
      (coverEnabled || !isFirstContent || template.showRunningHeaderOnFirstPage);
    y = pageHeight - marginTop - (hasHeader ? headerReserved : 0);
    return state;
  };

  const getCurrentPageTopY = (): number => {
    const hasHeader =
      template.headerStyle !== 'none' &&
      (coverEnabled || !pageState.isFirstContentPage || template.showRunningHeaderOnFirstPage);
    return pageHeight - marginTop - (hasHeader ? headerReserved : 0);
  };

  const isAtFreshTop = (): boolean => !pageState.hasContent || Math.abs(y - getCurrentPageTopY()) < 6;

  pageState = createContentPage();

  const newPage = () => {
    // Prevent emitting an empty blank page if nothing was drawn yet on the current page
    if (!pageState.hasContent) return;
    pageState = createContentPage();
  };

  const ensureSpace = (neededHeight: number) => {
    if (!isAtFreshTop() && y - neededHeight < bottomLimitY) {
      newPage();
    }
  };

  const drawRichLine = (
    words: WrappedRichWord[],
    startX: number,
    baselineY: number,
    color: RgbColor
  ) => {
    // Coalesce consecutive same-style runs into a single drawText call for smaller PDFs & cleaner selection
    const segments: Array<{
      text: string;
      font: PDFFont;
      size: number;
      isCode?: boolean;
      leadingSpace?: boolean;
    }> = [];

    for (const w of words) {
      const prev = segments[segments.length - 1];
      if (
        prev &&
        prev.font === w.font &&
        prev.size === w.size &&
        Boolean(prev.isCode) === Boolean(w.isCode)
      ) {
        prev.text += (w.leadingSpace ? ' ' : '') + w.text;
      } else {
        segments.push({
          text: w.text,
          font: w.font,
          size: w.size,
          isCode: w.isCode,
          leadingSpace: w.leadingSpace,
        });
      }
    }

    let cx = startX;
    for (const seg of segments) {
      if (seg.leadingSpace) {
        cx += seg.font.widthOfTextAtSize(' ', seg.size);
      }
      const segW = seg.font.widthOfTextAtSize(seg.text, seg.size);
      if (seg.isCode) {
        pageState.page.drawRectangle({
          x: cx - 1.5,
          y: baselineY - 2,
          width: segW + 3,
          height: seg.size + 3,
          color: softBg,
        });
      }
      pageState.page.drawText(seg.text, {
        x: cx,
        y: baselineY,
        size: seg.size,
        font: seg.font,
        color,
      });
      cx += segW;
    }
    pageState.hasContent = true;
  };

  /**
   * Draws a paragraph with true widow & orphan protection (never strands a single line).
   */
  const drawRichParagraph = (
    text: string,
    opts: {
      size?: number;
      color?: RgbColor;
      lineHeight?: number;
      indent?: number;
      spaceAfter?: number;
      marker?: { type: 'bullet' | 'number'; label: string };
    } = {}
  ) => {
    const size = opts.size ?? bodySize;
    const lh = opts.lineHeight ?? size * lineSpacing;
    const indent = opts.indent ?? 0;
    const color = opts.color ?? darkText;
    const maxW = Math.max(60, contentWidth - indent);
    const wrappedLines = wrapRichParagraph(text, richFonts, size, maxW);
    if (wrappedLines.length === 0) return;

    const totalH = wrappedLines.length * lh;
    const remaining = y - bottomLimitY;

    // Short paragraph (<= 5 lines): keep intact if possible
    if (wrappedLines.length <= 5 && totalH > remaining && !isAtFreshTop()) {
      newPage();
    } else if (wrappedLines.length > 5 && remaining < lh * 2.2 && !isAtFreshTop()) {
      // Avoid leaving a single orphan line at the bottom of a page
      newPage();
    }

    let i = 0;
    while (i < wrappedLines.length) {
      const lineWords = wrappedLines[i];
      const remNow = y - bottomLimitY;
      const linesLeft = wrappedLines.length - i;

      // Avoid leaving a single widow line on the next page when splitting a long paragraph
      if (linesLeft === 2 && remNow >= lh && remNow < lh * 2 && !isAtFreshTop()) {
        newPage();
      } else if (remNow < lh && !isAtFreshTop()) {
        newPage();
      }

      if (i === 0 && opts.marker) {
        if (opts.marker.type === 'bullet') {
          const markerX = marginLeft + Math.max(2, indent - 10);
          if (template.bulletStyle === 'square') {
            pageState.page.drawRectangle({
              x: markerX,
              y: y - size * 0.68,
              width: 3.6,
              height: 3.6,
              color: accent,
            });
          } else if (template.bulletStyle === 'dash') {
            pageState.page.drawLine({
              start: { x: markerX, y: y - size * 0.5 },
              end: { x: markerX + 5.5, y: y - size * 0.5 },
              thickness: 1.1,
              color: accent,
            });
          } else if (template.bulletStyle === 'diamond') {
            pageState.page.drawRectangle({
              x: markerX + 1.5,
              y: y - size * 0.62,
              width: 3.5,
              height: 3.5,
              color: accent,
            });
          } else {
            pageState.page.drawCircle({
              x: markerX + 2,
              y: y - size * 0.48,
              size: 1.9,
              color: accent,
            });
          }
        } else {
          pageState.page.drawText(opts.marker.label, {
            x: marginLeft + Math.max(0, indent - 16),
            y: y - size,
            size: size * 0.94,
            font: fontBodyBold,
            color: accent,
          });
        }
      }

      if (lineWords.length > 0) {
        drawRichLine(lineWords, marginLeft + indent, y - size, color);
      }
      y -= lh;
      i += 1;
    }

    y -= opts.spaceAfter ?? paraGap;
  };

  /**
   * Draws a simple plain line-wrapped block (for headings, callouts, labels, references).
   */
  const drawPlainBlock = (
    text: string,
    opts: {
      font?: PDFFont;
      size?: number;
      color?: RgbColor;
      lineHeight?: number;
      indent?: number;
      spaceAfter?: number;
      align?: 'left' | 'center';
    } = {}
  ) => {
    const f = opts.font || fontBody;
    const size = opts.size || bodySize;
    const color = opts.color || darkText;
    const lh = opts.lineHeight || size * lineSpacing;
    const indent = opts.indent || 0;
    const maxW = Math.max(60, contentWidth - indent);
    const lines = sanitizeWinAnsiMultiline(text).flatMap((l) => wrapTextToWidth(l, f, size, maxW));

    for (const line of lines) {
      ensureSpace(lh);
      const xPos =
        opts.align === 'center'
          ? marginLeft + indent + (maxW - f.widthOfTextAtSize(line, size)) / 2
          : marginLeft + indent;
      pageState.page.drawText(line, { x: xPos, y: y - size, size, font: f, color });
      pageState.hasContent = true;
      y -= lh;
    }
    y -= opts.spaceAfter ?? 0;
  };

  /**
   * Content-proportional table engine with:
   * - smart column widths
   * - numeric right-alignment
   * - repeating headers across page breaks
   * - safe slicing for oversized rows (zero clipping)
   * - distinct template table styles
   */
  const drawTable = (tbl: DocumentTable) => {
    const colCount = Math.max(tbl.headers.length, ...tbl.rows.map((r) => r.length), 1);
    const cellPadX = 6;
    const cellPadY = 4.5;
    const fontSize = colCount >= 6 ? 7.8 : colCount >= 5 ? 8.2 : 8.7;
    const lineH = fontSize * 1.32;

    const colWidths = computeSmartColumnWidths(
      tbl.headers,
      tbl.rows,
      colCount,
      contentWidth,
      fontBodyBold,
      fontBody,
      fontSize,
      cellPadX
    );

    // Precompute right alignment per column from data rows
    const rightAlignedCols = Array.from({ length: colCount }, (_, c) => {
      const vals = tbl.rows.map((r) => String(r[c] ?? '').trim()).filter(Boolean);
      if (vals.length === 0) return false;
      const numericHits = vals.filter(isNumericCellValue).length;
      return numericHits / vals.length >= 0.7;
    });

    const wrapCells = (cells: string[], font: PDFFont): string[][] =>
      Array.from({ length: colCount }, (_, c) =>
        wrapTextToWidth(cells[c] || '', font, fontSize, Math.max(18, colWidths[c] - cellPadX * 2))
      );

    const drawStyledRowSlice = (
      sliceLines: string[][],
      isHeader: boolean,
      isStriped: boolean,
      isLastRow: boolean,
      drawTopBorder: boolean
    ) => {
      const maxLines = Math.max(...sliceLines.map((c) => c.length), 1);
      const rowH = Math.max(18, maxLines * lineH + cellPadY * 2);
      const rowBottom = y - rowH;
      const tStyle = template.tableStyle;

      // Background fill by table style
      let fillCol: RgbColor | undefined;
      if (isHeader) {
        if (tStyle === 'header_tinted') fillCol = softBg;
        else if (tStyle === 'horizontal_rules') fillCol = undefined;
        else fillCol = primary;
      } else if (isStriped && (tStyle === 'striped_minimal' || tStyle === 'grid_clean' || tStyle === 'header_tinted')) {
        fillCol = softBg;
      }

      if (fillCol) {
        pageState.page.drawRectangle({
          x: marginLeft,
          y: rowBottom,
          width: contentWidth,
          height: rowH,
          color: fillCol,
        });
      }

      // Borders by table style
      if (tStyle === 'grid_clean') {
        pageState.page.drawRectangle({
          x: marginLeft,
          y: rowBottom,
          width: contentWidth,
          height: rowH,
          borderColor: borderCol,
          borderWidth: 0.55,
        });
        let vx = marginLeft;
        for (let c = 0; c < colCount - 1; c++) {
          vx += colWidths[c];
          pageState.page.drawLine({
            start: { x: vx, y: rowBottom },
            end: { x: vx, y },
            thickness: 0.45,
            color: borderCol,
          });
        }
      } else if (tStyle === 'horizontal_rules') {
        if (isHeader && drawTopBorder) {
          pageState.page.drawLine({
            start: { x: marginLeft, y },
            end: { x: pageWidth - marginRight, y },
            thickness: 1.2,
            color: primary,
          });
        }
        pageState.page.drawLine({
          start: { x: marginLeft, y: rowBottom },
          end: { x: pageWidth - marginRight, y: rowBottom },
          thickness: isHeader ? 0.9 : isLastRow ? 1.1 : 0.45,
          color: isHeader || isLastRow ? primary : borderCol,
        });
      } else if (tStyle === 'financial_lined') {
        pageState.page.drawLine({
          start: { x: marginLeft, y: rowBottom },
          end: { x: pageWidth - marginRight, y: rowBottom },
          thickness: isHeader ? 1.1 : isLastRow ? 1.3 : 0.45,
          color: isHeader || isLastRow ? primary : borderCol,
        });
        if (isLastRow) {
          pageState.page.drawLine({
            start: { x: marginLeft, y: rowBottom - 2 },
            end: { x: pageWidth - marginRight, y: rowBottom - 2 },
            thickness: 0.6,
            color: primary,
          });
        }
      } else {
        // striped_minimal / header_tinted
        pageState.page.drawLine({
          start: { x: marginLeft, y: rowBottom },
          end: { x: pageWidth - marginRight, y: rowBottom },
          thickness: isHeader ? 0.9 : 0.45,
          color: isHeader ? accent : borderCol,
        });
      }

      const textCol =
        isHeader && tStyle !== 'header_tinted' && tStyle !== 'horizontal_rules'
          ? white
          : isHeader
            ? primary
            : darkText;
      const font = isHeader ? fontBodyBold : fontBody;

      let cx = marginLeft;
      for (let c = 0; c < colCount; c++) {
        const cw = colWidths[c];
        const alignRight = rightAlignedCols[c];
        let ly = y - cellPadY - fontSize;
        for (const wLine of sliceLines[c]) {
          const tx = alignRight
            ? cx + cw - cellPadX - font.widthOfTextAtSize(wLine, fontSize)
            : cx + cellPadX;
          pageState.page.drawText(wLine, { x: tx, y: ly, size: fontSize, font, color: textCol });
          ly -= lineH;
        }
        cx += cw;
      }

      pageState.hasContent = true;
      y = rowBottom;
    };

    const headerWrapped = wrapCells(tbl.headers, fontBodyBold);
    const headerH = Math.max(20, Math.max(...headerWrapped.map((c) => c.length), 1) * lineH + cellPadY * 2);
    const firstRowH = tbl.rows[0]
      ? Math.max(18, Math.max(...wrapCells(tbl.rows[0], fontBody).map((c) => c.length), 1) * lineH + cellPadY * 2)
      : 0;
    const captionH = tbl.caption ? 16 : 0;

    // Keep caption + header + first data row together whenever possible
    const initialNeeded = captionH + headerH + Math.min(firstRowH, 120);
    if (y - initialNeeded < bottomLimitY && !isAtFreshTop()) {
      newPage();
    }

    if (tbl.caption) {
      drawPlainBlock(tbl.caption, {
        font: fontBodyBold,
        size: 8.8,
        color: mutedText,
        spaceAfter: 3,
      });
    }

    drawStyledRowSlice(headerWrapped, true, false, false, true);

    tbl.rows.forEach((row, rIdx) => {
      const wrapped = wrapCells(row, fontBody);
      const maxLines = Math.max(...wrapped.map((c) => c.length), 1);
      const fullRowH = Math.max(18, maxLines * lineH + cellPadY * 2);
      const isLast = rIdx === tbl.rows.length - 1;
      const isStriped = rIdx % 2 === 1;

      if (y - fullRowH >= bottomLimitY) {
        drawStyledRowSlice(wrapped, false, isStriped, isLast, false);
        return;
      }

      // If row fits on a fresh page, move it intact and repeat table header
      const freshPageUsable = pageHeight - marginTop - headerReserved - bottomLimitY;
      if (fullRowH + headerH <= freshPageUsable) {
        newPage();
        drawStyledRowSlice(headerWrapped, true, false, false, true);
        drawStyledRowSlice(wrapped, false, isStriped, isLast, false);
        return;
      }

      // Otherwise split oversized row safely across pages with repeating headers
      let lineCursor = 0;
      while (lineCursor < maxLines) {
        const availableH = y - bottomLimitY - cellPadY * 2;
        let maxFitLines = Math.floor(availableH / lineH);
        if (maxFitLines < 1) {
          newPage();
          drawStyledRowSlice(headerWrapped, true, false, false, true);
          maxFitLines = Math.max(1, Math.floor((y - bottomLimitY - cellPadY * 2) / lineH));
        }
        const end = Math.min(maxLines, lineCursor + maxFitLines);
        const slice = wrapped.map((colLines) => colLines.slice(lineCursor, end));
        drawStyledRowSlice(slice, false, isStriped, isLast && end === maxLines, false);
        lineCursor = end;
      }
    });

    y -= 10;
  };

  // ------------------------------------------------------------------
  // IN-FLOW TITLE BLOCK (when no dedicated cover page is rendered)
  // ------------------------------------------------------------------
  const drawInFlowTitleBlock = () => {
    const isLetter = template.id === 'professional_letter';
    const isResume = template.id === 'resume_cv';
    const isAcademic =
      template.id === 'research_paper' ||
      template.id === 'academic_assignment' ||
      template.id === 'academic_report';

    if (isLetter) {
      // Crisp letterhead: sender/org if provided, date, title as subject
      if (spec.organization) {
        drawPlainBlock(spec.organization.toUpperCase(), {
          font: fontHeadingBold,
          size: 10.5,
          color: primary,
          spaceAfter: 2,
        });
      }
      drawPlainBlock(docDate, {
        font: fontBody,
        size: 9.8,
        color: mutedText,
        spaceAfter: 14,
      });
      drawPlainBlock(spec.title, {
        font: fontHeadingBold,
        size: template.fontSizeH1,
        color: primary,
        spaceAfter: 8,
      });
      pageState.page.drawLine({
        start: { x: marginLeft, y: y + 2 },
        end: { x: pageWidth - marginRight, y: y + 2 },
        thickness: 0.6,
        color: borderCol,
      });
      y -= 12;
      return;
    }

    if (isAcademic) {
      drawPlainBlock(template.name.toUpperCase(), {
        font: fontBodyBold,
        size: 8.2,
        color: mutedText,
        align: 'center',
        spaceAfter: 4,
      });
      drawPlainBlock(spec.title, {
        font: fontHeadingBold,
        size: template.fontSizeH1 + 3.5,
        color: primary,
        align: 'center',
        lineHeight: (template.fontSizeH1 + 3.5) * 1.24,
        spaceAfter: 4,
      });
      if (spec.subtitle) {
        drawPlainBlock(spec.subtitle, {
          font: fontBodyItalic,
          size: 10.8,
          color: mutedText,
          align: 'center',
          spaceAfter: 4,
        });
      }
      const metaLine = [spec.author, spec.organization, docDate].filter(Boolean).join('  |  ');
      if (metaLine) {
        drawPlainBlock(metaLine, {
          font: fontBody,
          size: 9,
          color: mutedText,
          align: 'center',
          spaceAfter: 6,
        });
      }
      pageState.page.drawLine({
        start: { x: marginLeft, y: y + 1 },
        end: { x: pageWidth - marginRight, y: y + 1 },
        thickness: 0.8,
        color: primary,
      });
      y -= 10;
      if (spec.executiveSummary) {
        const sumLabel = template.id === 'research_paper' ? 'ABSTRACT' : labels.summary;
        const sLines = wrapTextToWidth(spec.executiveSummary, fontBody, 9.4, contentWidth - 28);
        const boxH = sLines.length * 13 + 22;
        ensureSpace(boxH + 8);
        pageState.page.drawRectangle({
          x: marginLeft,
          y: y - boxH,
          width: contentWidth,
          height: boxH,
          color: softBg,
          borderColor: borderCol,
          borderWidth: 0.5,
        });
        pageState.page.drawText(sumLabel, {
          x: marginLeft + 14,
          y: y - 13,
          size: 7.8,
          font: fontBodyBold,
          color: primary,
        });
        let sy = y - 26;
        for (const l of sLines) {
          pageState.page.drawText(l, { x: marginLeft + 14, y: sy, size: 9.4, font: fontBody, color: darkText });
          sy -= 13;
        }
        pageState.hasContent = true;
        y -= boxH + 12;
      }
      return;
    }

    if (isResume) {
      drawPlainBlock(spec.title, {
        font: fontHeadingBold,
        size: 19,
        color: primary,
        spaceAfter: 2,
      });
      if (spec.subtitle) {
        drawPlainBlock(spec.subtitle, { font: fontBody, size: 10, color: accent, spaceAfter: 3 });
      }
      const meta = [spec.author, spec.organization, docDate].filter(Boolean).join('  ·  ');
      if (meta) {
        drawPlainBlock(meta, { font: fontBody, size: 8.6, color: mutedText, spaceAfter: 5 });
      }
      pageState.page.drawLine({
        start: { x: marginLeft, y: y + 1 },
        end: { x: pageWidth - marginRight, y: y + 1 },
        thickness: 1.2,
        color: primary,
      });
      y -= 10;
      return;
    }

    // Standard / Minimal / Business / Technical / Minutes / Study Notes in-flow title
    const showEyebrow = template.id !== 'modern_minimalist' && template.id !== 'general_document';
    if (showEyebrow) {
      drawPlainBlock(template.name.toUpperCase(), {
        font: template.fontPairing === 'technical' ? monoFont : fontBodyBold,
        size: 7.8,
        color: accent,
        spaceAfter: 2,
      });
    }
    const titleSize = isOnePageMode ? template.fontSizeH1 + 1.5 : template.fontSizeH1 + 4;
    drawPlainBlock(spec.title, {
      font: fontHeadingBold,
      size: titleSize,
      color: primary,
      lineHeight: titleSize * 1.18,
      spaceAfter: 3,
    });
    if (spec.subtitle) {
      drawPlainBlock(spec.subtitle, {
        font: fontBodyItalic,
        size: isOnePageMode ? 9.6 : 10.6,
        color: mutedText,
        spaceAfter: 4,
      });
    }
    const metaParts = [spec.author, spec.organization, docDate].filter(Boolean);
    if (metaParts.length > 0 && template.id !== 'modern_minimalist') {
      drawPlainBlock(metaParts.join('  |  '), {
        font: fontBody,
        size: 8.4,
        color: mutedText,
        spaceAfter: 5,
      });
    }
    pageState.page.drawLine({
      start: { x: marginLeft, y: y + 1 },
      end: { x: pageWidth - marginRight, y: y + 1 },
      thickness: template.id === 'modern_minimalist' ? 0.6 : 1.1,
      color: template.id === 'modern_minimalist' ? borderCol : accent,
    });
    y -= isOnePageMode ? 9 : 12;

    if (spec.executiveSummary && !isOnePageMode) {
      const sLines = wrapTextToWidth(spec.executiveSummary, fontBody, 9.5, contentWidth - 26);
      const boxH = sLines.length * 13.5 + 16;
      if (y - boxH >= bottomLimitY) {
        pageState.page.drawRectangle({
          x: marginLeft,
          y: y - boxH,
          width: contentWidth,
          height: boxH,
          color: softBg,
        });
        pageState.page.drawRectangle({
          x: marginLeft,
          y: y - boxH,
          width: 2.8,
          height: boxH,
          color: accent,
        });
        let sy = y - 16;
        for (const l of sLines) {
          pageState.page.drawText(l, { x: marginLeft + 12, y: sy, size: 9.5, font: fontBody, color: darkText });
          sy -= 13.5;
        }
        pageState.hasContent = true;
        y -= boxH + 10;
      }
    }
  };

  if (!coverEnabled) {
    drawInFlowTitleBlock();
  }

  // ------------------------------------------------------------------
  // TABLE OF CONTENTS (two-pass real page number stamping!)
  // ------------------------------------------------------------------
  interface TocEntryRef {
    page: PDFPage;
    yBaseline: number;
    sectionIdx: number;
  }
  const tocRefs: TocEntryRef[] = [];

  if (tocEnabled) {
    drawPlainBlock(labels.toc, {
      font: fontHeadingBold,
      size: template.fontSizeH1 - 1,
      color: primary,
      spaceAfter: 6,
    });
    pageState.page.drawLine({
      start: { x: marginLeft, y: y + 2 },
      end: { x: pageWidth - marginRight, y: y + 2 },
      thickness: 0.9,
      color: accent,
    });
    y -= 10;

    spec.sections.forEach((sec, idx) => {
      ensureSpace(18);
      const numPrefix = template.autoNumberSections ? `${idx + 1}.  ` : '';
      const rawTitle = sanitizeWinAnsi(`${numPrefix}${sec.heading}`);
      const maxTitleW = contentWidth - 42;
      let displayTitle = rawTitle;
      while (fontBody.widthOfTextAtSize(displayTitle, 9.8) > maxTitleW && displayTitle.length > 6) {
        displayTitle = `${displayTitle.slice(0, -4)}...`;
      }
      const baselineY = y - 9.8;
      pageState.page.drawText(displayTitle, {
        x: marginLeft + 6,
        y: baselineY,
        size: 9.8,
        font: (sec.level || 1) === 1 ? fontBodyBold : fontBody,
        color: darkText,
      });
      tocRefs.push({
        page: pageState.page,
        yBaseline: baselineY,
        sectionIdx: idx,
      });
      pageState.hasContent = true;
      y -= 17;
    });

    // Only force page break after TOC when it occupies most of the page or document is long
    const remainingAfterToc = y - bottomLimitY;
    if (spec.sections.length >= 6 || remainingAfterToc < 260) {
      newPage();
    } else {
      y -= 14;
      pageState.page.drawLine({
        start: { x: marginLeft, y: y + 4 },
        end: { x: pageWidth - marginRight, y: y + 4 },
        thickness: 0.5,
        color: borderCol,
      });
      y -= 10;
    }
  }

  // ------------------------------------------------------------------
  // SECTION HEADING RENDERER (distinct per template.headingStyle!)
  // ------------------------------------------------------------------
  const sectionStartPages: number[] = [];

  const estimateFirstBodyHeight = (sec: StructuredDocumentSpec['sections'][number]): number => {
    if (sec.paragraphs && sec.paragraphs[0]) {
      const lines = wrapRichParagraph(sec.paragraphs[0], richFonts, bodySize, contentWidth);
      return Math.min(lines.length, 3) * bodyLineH + 4;
    }
    if (sec.bullets && sec.bullets[0]) {
      return bodyLineH * Math.min(2, sec.bullets.length) + 4;
    }
    if (sec.numbered && sec.numbered[0]) {
      return bodyLineH * Math.min(2, sec.numbered.length) + 4;
    }
    if (sec.tables && sec.tables[0] && sec.tables[0].headers.length > 0) {
      return 62; // Caption + header + 1 row
    }
    if (sec.callout) {
      const cLines = wrapTextToWidth(sec.callout, fontBodyItalic, 9.4, contentWidth - 26);
      return Math.min(90, cLines.length * 13 + 20);
    }
    return 24;
  };

  let majorSecCounter = 0;
  let subSecCounter = 0;

  for (let sIdx = 0; sIdx < spec.sections.length; sIdx++) {
    const sec = spec.sections[sIdx];
    if (sec.pageBreakBefore && sIdx > 0 && !isAtFreshTop()) {
      newPage();
    }

    const level = sec.level || 1;
    let displayHeading = sanitizeWinAnsi(sec.heading);
    const alreadyNumbered = /^\d+(?:\.\d+)*[.)]?\s+/.test(displayHeading);
    if (template.autoNumberSections && !alreadyNumbered) {
      if (level === 1) {
        majorSecCounter += 1;
        subSecCounter = 0;
        displayHeading = `${majorSecCounter}. ${displayHeading}`;
      } else if (level === 2 && majorSecCounter > 0) {
        subSecCounter += 1;
        displayHeading = `${majorSecCounter}.${subSecCounter} ${displayHeading}`;
      }
    }

    const hSize =
      level === 1
        ? isOnePageMode
          ? Math.max(11.5, template.fontSizeH1 - 2)
          : template.fontSizeH1
        : level === 2
          ? isOnePageMode
            ? Math.max(10.2, template.fontSizeH2 - 1)
            : template.fontSizeH2
          : template.fontSizeH3;

    const hFont = level === 1 ? fontHeadingBold : fontBodyBold;
    const hText =
      template.headingStyle === 'uppercase_tracked' && level === 1
        ? displayHeading.toUpperCase()
        : displayHeading;
    const hLines = wrapTextToWidth(hText, hFont, hSize, contentWidth - 14);
    const hBlockH = hLines.length * (hSize * 1.24) + (level === 1 ? 12 : 7);

    // True keep-with-next: keep heading together with its following content block!
    const followH = estimateFirstBodyHeight(sec);
    const spaceBefore = sIdx > 0 && !sec.pageBreakBefore && !isAtFreshTop() ? (level === 1 ? secGap : secGap * 0.65) : 0;

    if (!isAtFreshTop() && y - (spaceBefore + hBlockH + followH) < bottomLimitY) {
      newPage();
    } else if (spaceBefore > 0) {
      y -= spaceBefore;
    }

    sectionStartPages[sIdx] = pageState.pageNumber1Based;

    // Render heading according to template.headingStyle
    const style = level === 1 ? template.headingStyle : 'bold_clean';

    if (style === 'subtle_band') {
      const bandH = hLines.length * (hSize * 1.25) + 10;
      pageState.page.drawRectangle({
        x: marginLeft,
        y: y - bandH,
        width: contentWidth,
        height: bandH,
        color: softBg,
      });
      pageState.page.drawRectangle({
        x: marginLeft,
        y: y - bandH,
        width: 3,
        height: bandH,
        color: accent,
      });
      let hy = y - 5 - hSize;
      for (const hl of hLines) {
        pageState.page.drawText(hl, { x: marginLeft + 10, y: hy, size: hSize, font: hFont, color: primary });
        hy -= hSize * 1.25;
      }
      pageState.hasContent = true;
      y -= bandH + 7;
    } else if (style === 'left_bar') {
      const barH = hLines.length * (hSize * 1.24) + 2;
      pageState.page.drawRectangle({
        x: marginLeft,
        y: y - barH,
        width: 3,
        height: barH,
        color: accent,
      });
      let hy = y - hSize;
      for (const hl of hLines) {
        pageState.page.drawText(hl, { x: marginLeft + 10, y: hy, size: hSize, font: hFont, color: primary });
        hy -= hSize * 1.24;
      }
      pageState.hasContent = true;
      y -= barH + 7;
    } else if (style === 'double_rule') {
      let hy = y - hSize;
      for (const hl of hLines) {
        pageState.page.drawText(hl, { x: marginLeft, y: hy, size: hSize, font: hFont, color: primary });
        hy -= hSize * 1.22;
      }
      const lineY = hy + hSize * 0.85;
      pageState.page.drawLine({ start: { x: marginLeft, y: lineY }, end: { x: pageWidth - marginRight, y: lineY }, thickness: 1, color: primary });
      pageState.page.drawLine({ start: { x: marginLeft, y: lineY - 2.6 }, end: { x: pageWidth - marginRight, y: lineY - 2.6 }, thickness: 0.45, color: accent });
      pageState.hasContent = true;
      y = lineY - 10;
    } else if (style === 'uppercase_tracked' || style === 'numbered_classic') {
      let hy = y - hSize;
      for (const hl of hLines) {
        pageState.page.drawText(hl, { x: marginLeft, y: hy, size: hSize, font: hFont, color: primary });
        hy -= hSize * 1.22;
      }
      const lineY = hy + hSize * 0.85;
      pageState.page.drawLine({
        start: { x: marginLeft, y: lineY },
        end: { x: pageWidth - marginRight, y: lineY },
        thickness: 0.65,
        color: borderCol,
      });
      pageState.hasContent = true;
      y = lineY - 8;
    } else if (style === 'underline_accent') {
      let hy = y - hSize;
      for (const hl of hLines) {
        pageState.page.drawText(hl, { x: marginLeft, y: hy, size: hSize, font: hFont, color: primary });
        hy -= hSize * 1.22;
      }
      const lineY = hy + hSize * 0.85;
      pageState.page.drawLine({
        start: { x: marginLeft, y: lineY },
        end: { x: marginLeft + Math.min(contentWidth, 84), y: lineY },
        thickness: 1.5,
        color: accent,
      });
      pageState.hasContent = true;
      y = lineY - 8;
    } else {
      // 'bold_clean'
      let hy = y - hSize;
      for (const hl of hLines) {
        pageState.page.drawText(hl, {
          x: marginLeft,
          y: hy,
          size: hSize,
          font: hFont,
          color: level === 1 ? primary : level === 2 ? darkText : mutedText,
        });
        hy -= hSize * 1.24;
      }
      pageState.hasContent = true;
      y = hy + hSize * 0.8 - 4;
    }

    // Paragraphs
    for (const para of sec.paragraphs || []) {
      if (para && para.trim()) {
        drawRichParagraph(para, { spaceAfter: paraGap });
      }
    }

    // Bullets
    if (sec.bullets && sec.bullets.length > 0) {
      for (const bullet of sec.bullets) {
        if (bullet && bullet.trim()) {
          drawRichParagraph(bullet, {
            indent: 14,
            spaceAfter: Math.max(2.5, paraGap * 0.52),
            marker: { type: 'bullet', label: getBulletGlyph(template.bulletStyle) },
          });
        }
      }
      y -= 3;
    }

    // Numbered items
    if (sec.numbered && sec.numbered.length > 0) {
      sec.numbered.forEach((item, nIdx) => {
        if (item && item.trim()) {
          drawRichParagraph(item, {
            indent: 18,
            spaceAfter: Math.max(2.5, paraGap * 0.52),
            marker: { type: 'number', label: `${nIdx + 1}.` },
          });
        }
      });
      y -= 3;
    }

    // Tables
    for (const tbl of sec.tables || []) {
      if (tbl.headers.length > 0) {
        drawTable(tbl);
      }
    }

    // Callout / key takeaway box (placed naturally after intro prose, lists, and tables)
    if (sec.callout && sec.callout.trim()) {
      const cSize = Math.max(8.8, bodySize - 0.5);
      const cLh = cSize * 1.38;
      const cLines = wrapTextToWidth(sec.callout, fontBodyItalic, cSize, contentWidth - 28);
      const boxH = cLines.length * cLh + 14;
      ensureSpace(boxH + 6);
      pageState.page.drawRectangle({
        x: marginLeft,
        y: y - boxH,
        width: contentWidth,
        height: boxH,
        color: softBg,
        borderColor: borderCol,
        borderWidth: 0.5,
      });
      pageState.page.drawRectangle({
        x: marginLeft,
        y: y - boxH,
        width: 2.8,
        height: boxH,
        color: accent,
      });
      let cy = y - 7 - cSize;
      for (const cl of cLines) {
        pageState.page.drawText(cl, { x: marginLeft + 12, y: cy, size: cSize, font: fontBodyItalic, color: darkText });
        cy -= cLh;
      }
      pageState.hasContent = true;
      y -= boxH + 8;
    }
  }

  // Summary of changes (for edited docs)
  if (spec.changeSummary && spec.changeSummary.length > 0) {
    ensureSpace(50);
    y -= 6;
    drawPlainBlock(labels.changes, { font: fontHeadingBold, size: template.fontSizeH2, color: primary, spaceAfter: 5 });
    for (const c of spec.changeSummary) {
      drawRichParagraph(c, {
        indent: 14,
        size: Math.max(8.6, bodySize - 0.5),
        spaceAfter: 3,
        marker: { type: 'bullet', label: '-' },
      });
    }
  }

  // References (true keep-with-next so REFERENCES heading is never stranded at bottom)
  if (spec.references && spec.references.length > 0) {
    const refSize = Math.max(8.2, bodySize - 1.1);
    const refLh = refSize * lineSpacing;
    const refHeadingSize = template.fontSizeH2 - 0.5;
    const firstRefLines = wrapRichParagraph(spec.references[0], richFonts, refSize, Math.max(60, contentWidth - 18));
    const neededRefsH = 14 + refHeadingSize * lineSpacing + 4 + Math.max(1, firstRefLines.length) * refLh + 4;
    ensureSpace(neededRefsH);
    if (!isAtFreshTop()) {
      y -= 6;
      pageState.page.drawLine({
        start: { x: marginLeft, y: y + 4 },
        end: { x: pageWidth - marginRight, y: y + 4 },
        thickness: 0.6,
        color: borderCol,
      });
      y -= 4;
    }
    drawPlainBlock(labels.references, { font: fontHeadingBold, size: refHeadingSize, color: primary, spaceAfter: 4 });
    spec.references.forEach((ref, rIdx) => {
      drawRichParagraph(ref, {
        size: Math.max(8.2, bodySize - 1.1),
        color: mutedText,
        indent: 18,
        spaceAfter: 2.5,
        marker: { type: 'number', label: `[${rIdx + 1}]` },
      });
    });
  }

  // Limitation notes
  if (spec.limitationNotes && spec.limitationNotes.length > 0) {
    ensureSpace(36);
    y -= 4;
    drawPlainBlock(labels.limitations, { font: fontBodyBold, size: 8.6, color: mutedText, spaceAfter: 3 });
    for (const n of spec.limitationNotes) {
      drawRichParagraph(n, {
        size: 8.2,
        color: mutedText,
        indent: 12,
        spaceAfter: 2,
        marker: { type: 'bullet', label: '-' },
      });
    }
  }

  // Two-pass TOC page number fill with clean dotted leaders
  for (const ref of tocRefs) {
    const targetPageNum = sectionStartPages[ref.sectionIdx] || 1;
    const pStr = String(targetPageNum);
    const pW = fontBodyBold.widthOfTextAtSize(pStr, 9.8);
    ref.page.drawText(pStr, {
      x: pageWidth - marginRight - pW - 4,
      y: ref.yBaseline,
      size: 9.8,
      font: fontBodyBold,
      color: primary,
    });
  }

  // ------------------------------------------------------------------
  // STAMP DISTINCT RUNNING HEADERS & FOOTERS (O(n))
  // ------------------------------------------------------------------
  const totalPages = pdf.getPageCount();
  const shortTitle = sanitizeWinAnsi(spec.title).slice(0, 62);

  for (const st of contentPages) {
    const pg = st.page;
    const pNum = st.pageNumber1Based;
    const showHeader =
      template.headerStyle !== 'none' &&
      (coverEnabled || !st.isFirstContentPage || template.showRunningHeaderOnFirstPage);

    if (showHeader) {
      if (template.headerStyle === 'subtle_band') {
        pg.drawRectangle({ x: 0, y: pageHeight - 28, width: pageWidth, height: 28, color: softBg });
        pg.drawText(shortTitle, { x: marginLeft, y: pageHeight - 18, size: 8, font: fontBodyBold, color: primary });
        pg.drawText(docDate, {
          x: pageWidth - marginRight - fontBody.widthOfTextAtSize(docDate, 7.8),
          y: pageHeight - 18,
          size: 7.8,
          font: fontBody,
          color: mutedText,
        });
      } else if (template.headerStyle === 'accent_tab') {
        pg.drawRectangle({ x: marginLeft, y: pageHeight - 24, width: 16, height: 2.5, color: accent });
        pg.drawText(shortTitle, { x: marginLeft + 22, y: pageHeight - 26, size: 7.8, font: fontBody, color: mutedText });
        pg.drawLine({ start: { x: marginLeft, y: pageHeight - 31 }, end: { x: pageWidth - marginRight, y: pageHeight - 31 }, thickness: 0.45, color: borderCol });
      } else if (template.headerStyle === 'double_rule') {
        pg.drawText(shortTitle, { x: marginLeft, y: pageHeight - 24, size: 7.8, font: fontBodyBold, color: primary });
        const metaR = sanitizeWinAnsi(template.name);
        pg.drawText(metaR, { x: pageWidth - marginRight - fontBody.widthOfTextAtSize(metaR, 7.6), y: pageHeight - 24, size: 7.6, font: fontBody, color: mutedText });
        pg.drawLine({ start: { x: marginLeft, y: pageHeight - 29 }, end: { x: pageWidth - marginRight, y: pageHeight - 29 }, thickness: 0.9, color: primary });
        pg.drawLine({ start: { x: marginLeft, y: pageHeight - 31.2 }, end: { x: pageWidth - marginRight, y: pageHeight - 31.2 }, thickness: 0.4, color: accent });
      } else if (template.headerStyle === 'split_meta') {
        pg.drawText(shortTitle, { x: marginLeft, y: pageHeight - 24, size: 7.8, font: fontBody, color: mutedText });
        const metaR = sanitizeWinAnsi(template.name.toUpperCase());
        pg.drawText(metaR, { x: pageWidth - marginRight - fontBodyBold.widthOfTextAtSize(metaR, 7.2), y: pageHeight - 24, size: 7.2, font: fontBodyBold, color: accent });
        pg.drawLine({ start: { x: marginLeft, y: pageHeight - 30 }, end: { x: pageWidth - marginRight, y: pageHeight - 30 }, thickness: 0.5, color: borderCol });
      } else if (template.headerStyle === 'running_caps') {
        const caps = shortTitle.toUpperCase();
        pg.drawText(caps, { x: marginLeft, y: pageHeight - 24, size: 7.2, font: fontHeadingReg, color: mutedText });
        pg.drawLine({ start: { x: marginLeft, y: pageHeight - 29 }, end: { x: pageWidth - marginRight, y: pageHeight - 29 }, thickness: 0.45, color: borderCol });
      } else {
        // thin_rule
        pg.drawText(shortTitle, { x: marginLeft, y: pageHeight - 24, size: 7.8, font: fontBody, color: mutedText });
        pg.drawLine({ start: { x: marginLeft, y: pageHeight - 30 }, end: { x: pageWidth - marginRight, y: pageHeight - 30 }, thickness: 0.45, color: borderCol });
      }
    }

    // Distinct Footer Styles
    const pageStr = labels.pageLabel(pNum, totalPages);
    const fStyle = template.footerStyle;
    const footerY = 22;

    if (fStyle === 'center_numbered') {
      pg.drawLine({ start: { x: marginLeft, y: 34 }, end: { x: pageWidth - marginRight, y: 34 }, thickness: 0.45, color: borderCol });
      drawCenteredText(pg, pageStr, pageWidth / 2, footerY, fontBody, 8, mutedText);
    } else if (fStyle === 'minimal_dot') {
      const label = totalPages > 1 ? `${pNum} / ${totalPages}` : '';
      if (label) {
        drawCenteredText(pg, label, pageWidth / 2, footerY, fontBody, 8, mutedText);
      }
    } else if (fStyle === 'simple_right') {
      pg.drawText(pageStr, {
        x: pageWidth - marginRight - fontBody.widthOfTextAtSize(pageStr, 8),
        y: footerY,
        size: 8,
        font: fontBody,
        color: mutedText,
      });
    } else if (fStyle === 'formal_double') {
      pg.drawLine({ start: { x: marginLeft, y: 35 }, end: { x: pageWidth - marginRight, y: 35 }, thickness: 0.9, color: primary });
      pg.drawLine({ start: { x: marginLeft, y: 33 }, end: { x: pageWidth - marginRight, y: 33 }, thickness: 0.4, color: accent });
      pg.drawText(docDate, { x: marginLeft, y: footerY, size: 7.8, font: fontBody, color: mutedText });
      pg.drawText(pageStr, {
        x: pageWidth - marginRight - fontBodyBold.widthOfTextAtSize(pageStr, 7.8),
        y: footerY,
        size: 7.8,
        font: fontBodyBold,
        color: primary,
      });
    } else {
      // split_rule
      pg.drawLine({ start: { x: marginLeft, y: 34 }, end: { x: pageWidth - marginRight, y: 34 }, thickness: 0.45, color: borderCol });
      if (shortTitle) {
        pg.drawText(shortTitle, { x: marginLeft, y: footerY, size: 7.6, font: fontBody, color: mutedText });
      }
      pg.drawText(pageStr, {
        x: pageWidth - marginRight - fontBodyBold.widthOfTextAtSize(pageStr, 7.8),
        y: footerY,
        size: 7.8,
        font: fontBodyBold,
        color: mutedText,
      });
    }
  }

  const saved = await pdf.save();
  return {
    bytes: saved instanceof Uint8Array ? saved : new Uint8Array(saved),
    hasCoverPage: coverEnabled,
  };
}

// ============================================================================
// 2. DOCX GENERATOR (docx — honors template font pairing, smart cover/TOC, keepNext)
// ============================================================================
async function generateDocxBuffer(spec: StructuredDocumentSpec): Promise<Uint8Array> {
  const template = getDocumentTemplate(spec.templateId);
  const wordCount = countSpecWords(spec);
  const chrome = resolveSmartChromeDecisions({
    template,
    sectionCount: spec.sections.length,
    wordCount,
    lengthPreference: spec.lengthPreference,
    explicitCoverPage: spec.includeCoverPage,
    explicitToc: spec.includeTableOfContents,
    format: 'docx',
  });
  const coverEnabled = chrome.includeCoverPage;
  const tocEnabled = chrome.includeTableOfContents && spec.sections.length >= 2;
  const docDate = spec.date || new Date().toISOString().split('T')[0];
  const fontFam = template.docxFontFamily || 'Calibri';

  const children: Array<Paragraph | Table> = [];

  if (coverEnabled) {
    children.push(
      new Paragraph({
        spacing: { before: 1200, after: 180 },
        children: [
          new TextRun({ text: template.name.toUpperCase(), bold: true, color: template.accentColor, size: 19, font: fontFam }),
        ],
      }),
      new Paragraph({
        spacing: { before: 200, after: 200 },
        border: { bottom: { color: template.accentColor, space: 12, style: BorderStyle.SINGLE, size: 14 } },
        children: [new TextRun({ text: spec.title, bold: true, color: template.primaryColor, size: 50, font: fontFam })],
      })
    );
    if (spec.subtitle) {
      children.push(
        new Paragraph({
          spacing: { after: 360 },
          children: [new TextRun({ text: spec.subtitle, italics: true, color: template.mutedTextColor, size: 24, font: fontFam })],
        })
      );
    }
    if (spec.executiveSummary) {
      children.push(
        new Paragraph({
          spacing: { before: 320, after: 360 },
          shading: { type: ShadingType.CLEAR, fill: template.softBgColor },
          indent: { left: 220, right: 220 },
          children: [
            new TextRun({ text: 'Summary: ', bold: true, color: template.primaryColor, size: 21, font: fontFam }),
            new TextRun({ text: spec.executiveSummary, color: template.darkTextColor, size: 20, font: fontFam }),
          ],
        })
      );
    }
    children.push(
      ...(spec.author
        ? [
            new Paragraph({
              spacing: { before: 1600, after: 80 },
              children: [
                new TextRun({ text: `Author: ${spec.author}`, bold: true, color: template.mutedTextColor, size: 20, font: fontFam }),
              ],
            }),
          ]
        : [new Paragraph({ spacing: { before: 1600, after: 80 }, children: [] })]),
      ...(spec.organization
        ? [new Paragraph({ children: [new TextRun({ text: `Organization: ${spec.organization}`, color: template.mutedTextColor, size: 20, font: fontFam })] })]
        : []),
      new Paragraph({ children: [new TextRun({ text: `Date: ${docDate}`, color: template.mutedTextColor, size: 20, font: fontFam })] }),
      new Paragraph({ children: [new PageBreak()] })
    );
  } else {
    children.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        spacing: { after: 100 },
        border: { bottom: { color: template.accentColor, space: 6, style: BorderStyle.SINGLE, size: 10 } },
        children: [new TextRun({ text: spec.title, bold: true, color: template.primaryColor, size: 40, font: fontFam })],
      })
    );
    if (spec.subtitle) {
      children.push(
        new Paragraph({
          spacing: { after: 180 },
          children: [new TextRun({ text: spec.subtitle, italics: true, color: template.mutedTextColor, size: 22, font: fontFam })],
        })
      );
    }
  }

  if (tocEnabled) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        spacing: { before: 120, after: 140 },
        children: [
          new TextRun({
            text: spec.language === 'rw' ? 'IBIRIMO' : spec.language === 'fr' ? 'Table des matières' : 'Table of Contents',
            bold: true,
            color: template.primaryColor,
            size: 28,
            font: fontFam,
          }),
        ],
      })
    );
    spec.sections.forEach((sec, idx) => {
      children.push(
        new Paragraph({
          spacing: { after: 70 },
          indent: { left: 260 },
          children: [new TextRun({ text: `${idx + 1}. ${sec.heading}`, color: template.darkTextColor, size: 20, font: fontFam })],
        })
      );
    });
    if (spec.sections.length >= 6) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
  }

  let majorNum = 0;
  for (let i = 0; i < spec.sections.length; i++) {
    const sec = spec.sections[i];
    if (sec.pageBreakBefore && i > 0) {
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
    const lvl = sec.level || 1;
    let headingText = sec.heading;
    if (template.autoNumberSections && lvl === 1 && !/^\d+[.)]?\s+/.test(headingText)) {
      majorNum += 1;
      headingText = `${majorNum}. ${headingText}`;
    }

    children.push(
      new Paragraph({
        heading: lvl === 1 ? HeadingLevel.HEADING_1 : lvl === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
        keepNext: true,
        spacing: { before: lvl === 1 ? 240 : 160, after: 95 },
        children: [
          new TextRun({
            text: headingText,
            bold: true,
            color: lvl === 1 ? template.primaryColor : template.accentColor,
            size: lvl === 1 ? 28 : lvl === 2 ? 24 : 21,
            font: fontFam,
          }),
        ],
      })
    );

    if (sec.callout) {
      children.push(
        new Paragraph({
          spacing: { before: 70, after: 120 },
          shading: { type: ShadingType.CLEAR, fill: template.softBgColor },
          border: { left: { color: template.accentColor, size: 16, space: 10, style: BorderStyle.SINGLE } },
          indent: { left: 200, right: 160 },
          children: [new TextRun({ text: sec.callout, italics: true, color: template.darkTextColor, size: 20, font: fontFam })],
        })
      );
    }

    for (const para of sec.paragraphs || []) {
      if (para && para.trim()) {
        const runs = parseInlineMarkdownRuns(para).map(
          (r) =>
            new TextRun({
              text: r.text,
              bold: r.bold,
              italics: r.italic,
              color: template.darkTextColor,
              size: 20,
              font: r.mono ? 'Consolas' : fontFam,
            })
        );
        children.push(
          new Paragraph({
            spacing: { after: 110, line: 280 },
            alignment: AlignmentType.LEFT,
            children: runs,
          })
        );
      }
    }

    for (const bullet of sec.bullets || []) {
      if (bullet && bullet.trim()) {
        const runs = parseInlineMarkdownRuns(bullet).map(
          (r) =>
            new TextRun({
              text: r.text,
              bold: r.bold,
              italics: r.italic,
              color: template.darkTextColor,
              size: 20,
              font: r.mono ? 'Consolas' : fontFam,
            })
        );
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 60 },
            children: runs,
          })
        );
      }
    }

    if (sec.numbered && sec.numbered.length > 0) {
      sec.numbered.forEach((item, idx) => {
        if (item && item.trim()) {
          children.push(
            new Paragraph({
              spacing: { after: 60 },
              indent: { left: 320 },
              children: [
                new TextRun({ text: `${idx + 1}. `, bold: true, color: template.accentColor, size: 20, font: fontFam }),
                new TextRun({ text: item, color: template.darkTextColor, size: 20, font: fontFam }),
              ],
            })
          );
        }
      });
    }

    for (const tbl of sec.tables || []) {
      if (tbl.headers.length === 0) continue;
      if (tbl.caption) {
        children.push(
          new Paragraph({
            keepNext: true,
            spacing: { before: 100, after: 55 },
            children: [new TextRun({ text: tbl.caption, bold: true, color: template.mutedTextColor, size: 18, font: fontFam })],
          })
        );
      }
      const headerRow = new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: tbl.headers.map(
          (h) =>
            new TableCell({
              shading: { type: ShadingType.CLEAR, fill: template.primaryColor },
              margins: { top: 75, bottom: 75, left: 95, right: 95 },
              children: [new Paragraph({ children: [new TextRun({ text: String(h || ''), bold: true, color: 'FFFFFF', size: 18, font: fontFam })] })],
            })
        ),
      });
      const bodyRows = tbl.rows.map(
        (row, rIdx) =>
          new TableRow({
            cantSplit: true,
            children: tbl.headers.map(
              (_, cIdx) =>
                new TableCell({
                  shading: rIdx % 2 === 1 ? { type: ShadingType.CLEAR, fill: template.softBgColor } : undefined,
                  margins: { top: 60, bottom: 60, left: 95, right: 95 },
                  children: [new Paragraph({ children: [new TextRun({ text: String(row[cIdx] ?? ''), color: template.darkTextColor, size: 18, font: fontFam })] })],
                })
            ),
          })
      );
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [headerRow, ...bodyRows],
        }),
        new Paragraph({ spacing: { after: 100 }, children: [] })
      );
    }
  }

  if (spec.changeSummary && spec.changeSummary.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        keepNext: true,
        spacing: { before: 200, after: 90 },
        children: [new TextRun({ text: 'Summary of Changes', bold: true, color: template.primaryColor, size: 23, font: fontFam })],
      })
    );
    spec.changeSummary.forEach((c) => {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 55 },
          children: [new TextRun({ text: c, color: template.darkTextColor, size: 19, font: fontFam })],
        })
      );
    });
  }

  if (spec.references && spec.references.length > 0) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        keepNext: true,
        spacing: { before: 200, after: 90 },
        children: [new TextRun({ text: 'References', bold: true, color: template.primaryColor, size: 23, font: fontFam })],
      })
    );
    spec.references.forEach((r, idx) => {
      children.push(
        new Paragraph({
          spacing: { after: 50 },
          children: [new TextRun({ text: `[${idx + 1}] ${r}`, color: template.mutedTextColor, size: 18, font: fontFam })],
        })
      );
    });
  }

  if (spec.limitationNotes && spec.limitationNotes.length > 0) {
    children.push(
      new Paragraph({
        spacing: { before: 160, after: 55 },
        children: [new TextRun({ text: 'Notes & Limitations', bold: true, color: template.mutedTextColor, size: 17, font: fontFam })],
      })
    );
    spec.limitationNotes.forEach((n) => {
      children.push(
        new Paragraph({
          spacing: { after: 35 },
          children: [new TextRun({ text: `* ${n}`, italics: true, color: template.mutedTextColor, size: 17, font: fontFam })],
        })
      );
    });
  }

  const twip = (pt: number) => Math.round(pt * 20);
  const wordDoc = new Document({
    title: spec.title,
    ...(spec.author ? { creator: spec.author } : {}),
    description: spec.subtitle || spec.executiveSummary || spec.title,
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: twip(template.margins.top),
              right: twip(template.margins.right),
              bottom: twip(template.margins.bottom),
              left: twip(template.margins.left),
            },
          },
        },
        headers: {
          default: new Header({
            children:
              template.headerStyle === 'none'
                ? []
                : [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [new TextRun({ text: spec.title, color: template.mutedTextColor, size: 15, font: fontFam })],
                    }),
                  ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: 'Page ', color: template.mutedTextColor, size: 16, font: fontFam }),
                  new TextRun({ children: [PageNumber.CURRENT], color: template.mutedTextColor, size: 16, font: fontFam }),
                  new TextRun({ text: ' of ', color: template.mutedTextColor, size: 16, font: fontFam }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], color: template.mutedTextColor, size: 16, font: fontFam }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const ab = await Packer.toArrayBuffer(wordDoc);
  return new Uint8Array(ab);
}

// ============================================================================
// 3. PPTX GENERATOR (pptxgenjs)
// ============================================================================
function deriveSlidesFromSections(spec: StructuredDocumentSpec): PresentationSlide[] {
  const slides: PresentationSlide[] = [];
  for (const sec of spec.sections.slice(0, 18)) {
    const bulletItems = [
      ...(sec.bullets || []),
      ...(sec.numbered || []),
      ...(sec.paragraphs || []).flatMap((p) =>
        p.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 10).slice(0, 4)
      ),
    ]
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);

    slides.push({
      title: sec.heading,
      layout: sec.tables && sec.tables.length > 0 ? 'table' : 'bullets',
      bullets: bulletItems.length > 0 ? bulletItems : [sec.heading],
      table: sec.tables?.[0],
      speakerNotes: (sec.paragraphs || []).join('\n\n') || undefined,
    });
  }
  return slides;
}

async function generatePptxBuffer(spec: StructuredDocumentSpec): Promise<Uint8Array> {
  const template = getDocumentTemplate(spec.templateId);
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
  pptx.title = spec.title;
  if (spec.author && spec.author.trim()) {
    pptx.author = spec.author;
  }
  pptx.subject = spec.subtitle || spec.title;

  const contentSlides = spec.slides && spec.slides.length > 0 ? spec.slides : deriveSlidesFromSections(spec);
  const docDate = spec.date || new Date().toISOString().split('T')[0];

  const titleSlide = pptx.addSlide();
  titleSlide.background = { color: template.primaryColor };
  titleSlide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.24, h: 7.5, fill: { color: template.accentColor } });
  titleSlide.addText(template.name.toUpperCase(), {
    x: 0.85,
    y: 1.5,
    w: 11,
    h: 0.4,
    fontSize: 12,
    bold: true,
    color: 'CBD5E1',
    fontFace: 'Calibri',
  });
  titleSlide.addText(spec.title, {
    x: 0.85,
    y: 2.05,
    w: 11.4,
    h: 1.8,
    fontSize: 36,
    bold: true,
    color: 'FFFFFF',
    fontFace: 'Calibri',
    valign: 'top',
  });
  if (spec.subtitle) {
    titleSlide.addText(spec.subtitle, {
      x: 0.85,
      y: 4.0,
      w: 10.6,
      h: 0.9,
      fontSize: 18,
      color: 'E2E8F0',
      fontFace: 'Calibri',
    });
  }
  const titleMetaText = spec.author ? `${spec.author}  |  ${docDate}` : docDate;
  titleSlide.addText(titleMetaText, {
    x: 0.85,
    y: 6.3,
    w: 9,
    h: 0.4,
    fontSize: 12,
    color: 'CBD5E1',
    fontFace: 'Calibri',
  });
  if (spec.executiveSummary) {
    titleSlide.addNotes(spec.executiveSummary);
  }

  let slideNumber = 1;
  for (const s of contentSlides) {
    slideNumber += 1;
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.333, h: 0.1, fill: { color: template.accentColor } });
    slide.addText(s.title || `Slide ${slideNumber}`, {
      x: 0.65,
      y: 0.35,
      w: 12.0,
      h: 0.72,
      fontSize: 25,
      bold: true,
      color: template.primaryColor,
      fontFace: 'Calibri',
    });
    slide.addShape(pptx.ShapeType.line, {
      x: 0.65,
      y: 1.12,
      w: 12.0,
      h: 0,
      line: { color: template.borderColor, width: 1.2 },
    });

    if (s.chart && s.chart.series.length > 0) {
      const chartType =
        s.chart.type === 'line'
          ? pptx.ChartType.line
          : s.chart.type === 'pie'
            ? pptx.ChartType.pie
            : pptx.ChartType.bar;
      slide.addChart(chartType, s.chart.series, {
        x: 0.7,
        y: 1.45,
        w: 11.8,
        h: 5.1,
        showLegend: true,
        title: s.chart.title || s.title,
        showTitle: Boolean(s.chart.title),
        chartColors: [template.accentColor, template.primaryColor, '0EA5E9', 'F59E0B'],
      });
    } else if (s.table && s.table.headers.length > 0) {
      const rowsData: PptxGenJS.TableRow[] = [
        s.table.headers.map((h) => ({
          text: String(h || ''),
          options: { bold: true, color: 'FFFFFF', fill: { color: template.primaryColor }, fontSize: 12, fontFace: 'Calibri' },
        })),
        ...s.table.rows.slice(0, 8).map((row, rIdx) =>
          s.table!.headers.map((_, cIdx) => ({
            text: String(row[cIdx] ?? ''),
            options: {
              color: template.darkTextColor,
              fill: { color: rIdx % 2 === 1 ? template.softBgColor : 'FFFFFF' },
              fontSize: 11,
              fontFace: 'Calibri',
            },
          }))
        ),
      ];
      slide.addTable(rowsData, {
        x: 0.65,
        y: 1.5,
        w: 12.0,
        border: { pt: 0.75, color: template.borderColor },
        margin: [6, 8, 6, 8],
      });
    } else if (s.layout === 'two_column' && s.rightBullets && s.rightBullets.length > 0) {
      const leftText = (s.bullets || []).slice(0, 6).map((b) => ({ text: b, options: { bullet: true, breakLine: true } }));
      const rightText = s.rightBullets.slice(0, 6).map((b) => ({ text: b, options: { bullet: true, breakLine: true } }));
      slide.addText(leftText, { x: 0.65, y: 1.55, w: 5.7, h: 4.9, fontSize: 16, color: template.darkTextColor, fontFace: 'Calibri', valign: 'top', paraSpaceAfter: 10 });
      slide.addShape(pptx.ShapeType.line, { x: 6.66, y: 1.55, w: 0, h: 4.7, line: { color: template.borderColor, width: 1 } });
      slide.addText(rightText, { x: 6.95, y: 1.55, w: 5.7, h: 4.9, fontSize: 16, color: template.darkTextColor, fontFace: 'Calibri', valign: 'top', paraSpaceAfter: 10 });
    } else {
      const bullets = (s.bullets || []).slice(0, 7).map((b) => ({
        text: b.slice(0, 220),
        options: { bullet: { indent: 18 }, breakLine: true },
      }));
      if (bullets.length > 0) {
        slide.addText(bullets, {
          x: 0.75,
          y: 1.55,
          w: 11.8,
          h: 5.0,
          fontSize: 17,
          color: template.darkTextColor,
          fontFace: 'Calibri',
          valign: 'top',
          paraSpaceAfter: 12,
        });
      }
    }

    if (s.speakerNotes) {
      slide.addNotes(s.speakerNotes);
    }

    slide.addText(spec.title, {
      x: 0.65,
      y: 6.95,
      w: 8.5,
      h: 0.35,
      fontSize: 9.5,
      color: template.mutedTextColor,
      fontFace: 'Calibri',
    });
    slide.addText(`${slideNumber}`, {
      x: 11.9,
      y: 6.95,
      w: 0.75,
      h: 0.35,
      fontSize: 9.5,
      bold: true,
      align: 'right',
      color: template.mutedTextColor,
      fontFace: 'Calibri',
    });
  }

  const output = (await pptx.write({ outputType: 'uint8array' })) as Uint8Array;
  return output instanceof Uint8Array ? output : new Uint8Array(output);
}

// ============================================================================
// 4. XLSX GENERATOR (xlsx with real formulas + auto column widths)
// ============================================================================
function deriveSheetsFromSpec(spec: StructuredDocumentSpec): SpreadsheetSheet[] {
  const sheets: SpreadsheetSheet[] = [];
  for (const sec of spec.sections) {
    for (const tbl of sec.tables || []) {
      if (tbl.headers.length > 0) {
        sheets.push({
          name: (tbl.caption || sec.heading || `Sheet ${sheets.length + 1}`).slice(0, 31),
          title: tbl.caption || sec.heading,
          headers: tbl.headers,
          rows: tbl.rows.map((r) =>
            r.map((cell) => {
              const num = Number(String(cell).replace(/[$,%\s]/g, ''));
              return String(cell).trim() !== '' && Number.isFinite(num) && /^[-+]?\$?\d[\d,]*(\.\d+)?%?$/.test(String(cell).trim())
                ? num
                : cell;
            })
          ),
          includeTotalsRow: true,
        });
      }
    }
  }
  if (sheets.length === 0) {
    sheets.push({
      name: 'Summary',
      title: spec.title,
      headers: ['Section', 'Content'],
      rows: spec.sections.flatMap((sec) => {
        const items = [...(sec.paragraphs || []), ...(sec.bullets || [])];
        return items.length > 0 ? items.map((item) => [sec.heading, item]) : [[sec.heading, '']];
      }),
    });
  }
  return sheets;
}

function sanitizeSheetName(name: string, index: number, used: Set<string>): string {
  const base = String(name || `Sheet ${index + 1}`)
    .replace(/[:\\/?*\[\]]/g, ' ')
    .trim()
    .slice(0, 28) || `Sheet ${index + 1}`;
  let candidate = base;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base.slice(0, 25)}_${counter++}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function generateXlsxBuffer(spec: StructuredDocumentSpec): Uint8Array {
  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: spec.title,
    ...(spec.author ? { Author: spec.author } : {}),
    Subject: spec.subtitle || spec.title,
    CreatedDate: new Date(),
  };

  const sheets = spec.sheets && spec.sheets.length > 0 ? spec.sheets : deriveSheetsFromSpec(spec);
  const usedNames = new Set<string>();

  if (sheets.length > 1) {
    const overviewData: Array<Array<string | number>> = [
      [spec.title],
      [spec.subtitle || 'Workbook Overview'],
      [],
      ['Sheet Name', 'Title', 'Rows Count', 'Columns Count'],
      ...sheets.map((s) => [s.name, s.title || s.name, s.rows.length, s.headers.length]),
    ];
    const ovWs = XLSX.utils.aoa_to_sheet(overviewData);
    ovWs['!cols'] = [{ wch: 24 }, { wch: 34 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ovWs, sanitizeSheetName('Overview', 0, usedNames));
  }

  sheets.forEach((sheet, idx) => {
    const aoa: Array<Array<string | number | boolean | null>> = [];
    let headerRowOffset = 0;
    if (sheet.title) {
      aoa.push([sheet.title]);
      aoa.push([]);
      headerRowOffset = 2;
    }
    aoa.push(sheet.headers);
    const dataStartRow1Based = headerRowOffset + 2;
    for (const row of sheet.rows) {
      aoa.push(row);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);

    if (sheet.includeTotalsRow && sheet.rows.length > 0) {
      const totalsRowIndex = headerRowOffset + 1 + sheet.rows.length;
      const totalsEndRow1Based = dataStartRow1Based + sheet.rows.length - 1;
      let addedAnyTotal = false;

      sheet.headers.forEach((_, cIdx) => {
        const numericCount = sheet.rows.filter((r) => typeof r[cIdx] === 'number' && Number.isFinite(r[cIdx])).length;
        const colLetter = XLSX.utils.encode_col(cIdx);
        if (cIdx === 0 && numericCount === 0) {
          ws[XLSX.utils.encode_cell({ r: totalsRowIndex, c: cIdx })] = { t: 's', v: 'TOTAL' };
        } else if (numericCount >= Math.max(1, Math.floor(sheet.rows.length * 0.5))) {
          const sumValue = sheet.rows.reduce((acc, r) => {
            const val = r[cIdx];
            return typeof val === 'number' && Number.isFinite(val) ? acc + val : acc;
          }, 0);
          ws[XLSX.utils.encode_cell({ r: totalsRowIndex, c: cIdx })] = {
            t: 'n',
            v: Number(sumValue.toFixed(6)),
            f: `SUM(${colLetter}${dataStartRow1Based}:${colLetter}${totalsEndRow1Based})`,
          };
          addedAnyTotal = true;
        }
      });

      if (addedAnyTotal) {
        const refRange = XLSX.utils.decode_range(ws['!ref'] || 'A1');
        refRange.e.r = Math.max(refRange.e.r, totalsRowIndex);
        ws['!ref'] = XLSX.utils.encode_range(refRange);
      }
    }

    for (const fc of sheet.formulas || []) {
      const cleanFormula = fc.formula.replace(/^=/, '');
      ws[fc.cell] = {
        t: 'n',
        f: cleanFormula,
        ...(fc.numberFormat ? { z: fc.numberFormat } : {}),
      };
    }

    if (sheet.numberFormats) {
      const refRange = XLSX.utils.decode_range(ws['!ref'] || 'A1');
      for (const [colIdxStr, fmt] of Object.entries(sheet.numberFormats)) {
        const c = Number(colIdxStr);
        if (!Number.isFinite(c)) continue;
        for (let r = dataStartRow1Based - 1; r <= refRange.e.r; r++) {
          const addr = XLSX.utils.encode_cell({ r, c });
          if (ws[addr] && ws[addr].t === 'n') {
            ws[addr].z = fmt;
          }
        }
      }
    }

    ws['!cols'] = sheet.headers.map((header, cIdx) => {
      if (sheet.columnWidths?.[cIdx]) return { wch: sheet.columnWidths[cIdx] };
      const maxLen = Math.max(
        String(header || '').length + 2,
        ...sheet.rows.slice(0, 100).map((r) => String(r[cIdx] ?? '').length + 2),
        12
      );
      return { wch: Math.min(46, maxLen) };
    });

    const endCol = XLSX.utils.encode_col(Math.max(0, sheet.headers.length - 1));
    const endRow = dataStartRow1Based + sheet.rows.length - 1;
    ws['!autofilter'] = { ref: `A${headerRowOffset + 1}:${endCol}${Math.max(headerRowOffset + 1, endRow)}` };

    XLSX.utils.book_append_sheet(wb, ws, sanitizeSheetName(sheet.name, idx, usedNames));
  });

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer | number[];
  return new Uint8Array(out);
}

// ============================================================================
// 5. TXT GENERATOR
// ============================================================================
function generateTxtBuffer(spec: StructuredDocumentSpec): Uint8Array {
  const docDate = spec.date || new Date().toISOString().split('T')[0];
  const lines: string[] = [
    spec.title.toUpperCase(),
    spec.subtitle || '',
    spec.author ? `${spec.author} | ${docDate}` : docDate,
    '='.repeat(64),
    '',
  ];
  if (spec.executiveSummary) {
    lines.push('EXECUTIVE SUMMARY', spec.executiveSummary, '');
  }
  for (const sec of spec.sections) {
    lines.push('', sec.heading, '-'.repeat(Math.min(48, sec.heading.length)));
    if (sec.callout) lines.push(`> ${sec.callout}`, '');
    for (const p of sec.paragraphs || []) lines.push(p, '');
    for (const b of sec.bullets || []) lines.push(`* ${b}`);
    if (sec.numbered?.length) sec.numbered.forEach((n, i) => lines.push(`${i + 1}. ${n}`));
    for (const tbl of sec.tables || []) {
      lines.push('', tbl.headers.join(' | '));
      tbl.rows.forEach((r) => lines.push(r.join(' | ')));
      lines.push('');
    }
  }
  if (spec.references?.length) {
    lines.push('', 'REFERENCES');
    spec.references.forEach((r, i) => lines.push(`[${i + 1}] ${r}`));
  }
  if (spec.limitationNotes?.length) {
    lines.push('', 'NOTES & LIMITATIONS');
    spec.limitationNotes.forEach((n) => lines.push(`* ${n}`));
  }
  return new TextEncoder().encode(lines.filter((l) => l !== undefined).join('\n'));
}

// ============================================================================
// 6. MARKDOWN (.md) GENERATOR
// ============================================================================
function escapeMarkdownCell(raw: string): string {
  return String(raw ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function generateMarkdownBuffer(spec: StructuredDocumentSpec): Uint8Array {
  const docDate = spec.date || new Date().toISOString().split('T')[0];
  const lines: string[] = [`# ${spec.title}`, ''];
  if (spec.subtitle) {
    lines.push(`*${spec.subtitle}*`, '');
  }
  const metaParts: string[] = [];
  if (spec.author) metaParts.push(`**Author:** ${spec.author}`);
  if (spec.organization) metaParts.push(`**Organization:** ${spec.organization}`);
  metaParts.push(`**Date:** ${docDate}`);
  lines.push(metaParts.join(' · '), '', '---', '');

  if (spec.executiveSummary) {
    lines.push('## Executive Summary', '', spec.executiveSummary, '');
  }

  for (const sec of spec.sections) {
    const levelPrefix = sec.level === 3 ? '###' : sec.level === 2 ? '##' : '##';
    lines.push(`${levelPrefix} ${sec.heading}`, '');
    for (const p of sec.paragraphs || []) {
      lines.push(p, '');
    }
    if (sec.bullets?.length) {
      for (const b of sec.bullets) {
        lines.push(`- ${b}`);
      }
      lines.push('');
    }
    if (sec.numbered?.length) {
      sec.numbered.forEach((n, i) => {
        lines.push(`${i + 1}. ${n}`);
      });
      lines.push('');
    }
    for (const tbl of sec.tables || []) {
      if (tbl.caption) lines.push(`**${tbl.caption}**`, '');
      if (tbl.headers.length > 0) {
        lines.push(`| ${tbl.headers.map(escapeMarkdownCell).join(' | ')} |`);
        lines.push(`| ${tbl.headers.map(() => '---').join(' | ')} |`);
        for (const row of tbl.rows) {
          const padded = tbl.headers.map((_, idx) => escapeMarkdownCell(row[idx] ?? ''));
          lines.push(`| ${padded.join(' | ')} |`);
        }
        lines.push('');
      }
    }
    if (sec.callout) {
      lines.push(`> ${sec.callout.replace(/\r?\n/g, '\n> ')}`, '');
    }
  }

  if (spec.references?.length) {
    lines.push('## References', '');
    spec.references.forEach((r, i) => {
      lines.push(`${i + 1}. ${r}`);
    });
    lines.push('');
  }

  if (spec.limitationNotes?.length) {
    lines.push('## Notes & Limitations', '');
    spec.limitationNotes.forEach((n) => {
      lines.push(`- ${n}`);
    });
    lines.push('');
  }

  if (spec.changeSummary?.length) {
    lines.push('## Change Summary', '');
    spec.changeSummary.forEach((c) => {
      lines.push(`- ${c}`);
    });
    lines.push('');
  }

  return new TextEncoder().encode(lines.join('\n').trim() + '\n');
}

export async function generateDocumentFile(
  spec: StructuredDocumentSpec,
  format: DocumentOutputFormat,
  desiredFileName?: string
): Promise<GeneratedBinaryResult> {
  const fileName = sanitizeFileName(desiredFileName || spec.title, format);
  let buffer: Uint8Array;
  let pdfHasCoverPage: boolean | undefined;

  switch (format) {
    case 'pdf': {
      const pdfRes = await generatePdfBuffer(spec);
      buffer = pdfRes.bytes;
      pdfHasCoverPage = pdfRes.hasCoverPage;
      break;
    }
    case 'docx':
      buffer = await generateDocxBuffer(spec);
      break;
    case 'pptx':
      buffer = await generatePptxBuffer(spec);
      break;
    case 'xlsx':
      buffer = generateXlsxBuffer(spec);
      break;
    case 'txt':
      buffer = generateTxtBuffer(spec);
      break;
    case 'md':
      buffer = generateMarkdownBuffer(spec);
      break;
  }

  const validation = await validateGeneratedDocument(
    buffer,
    format,
    fileName,
    spec,
    pdfHasCoverPage !== undefined ? { hasCoverPage: pdfHasCoverPage } : undefined
  );
  if (!validation.valid) {
    throw new Error(`Document validation failed: ${validation.errors.join(' ')}`);
  }

  const outline =
    format === 'pptx' && spec.slides?.length
      ? spec.slides.map((s, i) => `Slide ${i + 2}: ${s.title}`).slice(0, 15)
      : format === 'xlsx' && spec.sheets?.length
        ? spec.sheets.map((s) => `Sheet: ${s.name}`).slice(0, 15)
        : spec.sections.map((s) => s.heading).slice(0, 15);

  const previewSummary =
    spec.executiveSummary ||
    spec.sections[0]?.paragraphs?.[0]?.slice(0, 220) ||
    `${spec.title} (${format.toUpperCase()})`;

  return {
    buffer,
    fileName,
    format,
    mimeType: getMimeTypeForFormat(format),
    sizeBytes: buffer.byteLength,
    sizeLabel: formatBytesLabel(buffer.byteLength),
    validation,
    outline,
    previewSummary,
  };
}
