import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import * as XLSX from 'xlsx';
import type {
  DocumentLayoutMetrics,
  DocumentOutputFormat,
  DocumentValidationReport,
  StructuredDocumentSpec,
} from './documentTypes';

const MIN_VALID_BYTES = 16;
const MAX_GENERATED_BYTES = 45 * 1024 * 1024; // 45 MB safety ceiling

function stripXmlTags(xml: string): string {
  return String(xml || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForMatch(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeExpectedSpecChars(spec?: StructuredDocumentSpec): number {
  if (!spec) return 0;
  let total = (spec.title || '').length + (spec.subtitle || '').length + (spec.executiveSummary || '').length;
  for (const s of spec.sections || []) {
    total += (s.heading || '').length;
    for (const p of s.paragraphs || []) total += p.length;
    for (const b of s.bullets || []) total += b.length;
    for (const n of s.numbered || []) total += n.length;
    if (s.callout) total += s.callout.length;
    for (const t of s.tables || []) {
      total += (t.caption || '').length;
      for (const h of t.headers || []) total += String(h || '').length;
      for (const r of t.rows || []) for (const c of r) total += String(c || '').length;
    }
  }
  for (const ref of spec.references || []) total += ref.length;
  return total;
}

interface PdfJsTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
}

/**
 * Performs real page-by-page PDF layout & content inspection in Node
 * using pdfjs-dist/legacy/build/pdf.mjs without polluting browser bundles.
 */
async function inspectPdfLayoutInNode(
  bytes: Uint8Array,
  expectedSpec?: StructuredDocumentSpec,
  hasCoverPage?: boolean
): Promise<{
  metrics: DocumentLayoutMetrics;
  extractedChars: number;
  errors: string[];
  warnings: string[];
} | null> {
  const isNode =
    typeof process !== 'undefined' &&
    Boolean(process.versions && process.versions.node) &&
    typeof window === 'undefined';
  if (!isNode) return null;

  try {
    const legacySpec = 'pdfjs-dist/legacy/build/pdf.mjs';
    const pdfjs = (await import(/* @vite-ignore */ legacySpec)) as {
      getDocument: (src: { data: Uint8Array; verbosity?: number }) => {
        destroy?: () => Promise<void>;
        promise: Promise<{
          numPages: number;
          getPage: (n: number) => Promise<{
            getViewport: (opts: { scale: number }) => { width: number; height: number };
            getTextContent: () => Promise<{ items: PdfJsTextItemLike[] }>;
          }>;
          destroy?: () => Promise<void>;
        }>;
      };
    };

    const dataCopy = new Uint8Array(bytes.byteLength);
    dataCopy.set(bytes);
    const loadingTask = pdfjs.getDocument({ data: dataCopy, verbosity: 0 });
    const doc = await loadingTask.promise;

    const blankPages: number[] = [];
    const sparsePages: number[] = [];
    const overflowPages: number[] = [];
    const orphanHeadingPages: number[] = [];
    const pageTextLengths: number[] = [];
    const pageFillRatios: number[] = [];
    const pageFullTexts: string[] = [];
    let pageNumberMismatch = false;

    const normalizedSectionHeadings = (expectedSpec?.sections || [])
      .map((s) => ({ raw: s.heading, norm: normalizeForMatch(s.heading) }))
      .filter((h) => h.norm.length >= 3);

    try {
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const items = content.items.filter((it) => typeof it.str === 'string' && it.str.trim().length > 0);

        const joined = items.map((it) => it.str || '').join(' ').replace(/\s+/g, ' ').trim();
        pageFullTexts.push(joined);
        pageTextLengths.push(joined.length);

        if (joined.length === 0) {
          blankPages.push(p);
          pageFillRatios.push(0);
          continue;
        }

        // Separate running header/footer chrome from main body items
        const bodyItems: Array<{ str: string; x: number; y: number; right: number; h: number }> = [];
        let hasPageOverflow = false;

        for (const it of items) {
          const tx = Array.isArray(it.transform) ? it.transform : [1, 0, 0, 1, 0, 0];
          const x = Number(tx[4]) || 0;
          const y = Number(tx[5]) || 0;
          const w = Number(it.width) || 0;
          const h = Math.abs(Number(it.height) || Number(tx[3]) || 10);
          const right = x + w;

          // Flag text rendered past physical page boundary (tolerance 4pt)
          if (x < -4 || right > vp.width + 6 || y < -4 || y > vp.height + 6) {
            hasPageOverflow = true;
          }

          // Ignore chrome area (top 38pt and bottom 38pt) when checking body vertical fill / orphans
          if (y > 38 && y < vp.height - 38) {
            bodyItems.push({ str: (it.str || '').trim(), x, y, right, h });
          }
        }

        if (hasPageOverflow) {
          overflowPages.push(p);
        }

        if (bodyItems.length === 0) {
          // Only header/footer chrome on this page -> effectively blank body page
          blankPages.push(p);
          pageFillRatios.push(0);
          continue;
        }

        const maxY = Math.max(...bodyItems.map((b) => b.y + b.h));
        const minY = Math.min(...bodyItems.map((b) => b.y));
        const usableH = Math.max(200, vp.height - 104);
        const spanH = Math.max(0, maxY - minY);
        const fillRatio = Math.min(1, Number((spanH / usableH).toFixed(3)));
        pageFillRatios.push(fillRatio);

        // Verify "Page X of Y" label matches actual doc.numPages if present
        const pageOfMatch = joined.match(/\bPage\s+(\d+)\s+of\s+(\d+)\b/i);
        if (pageOfMatch) {
          const statedPage = Number(pageOfMatch[1]);
          const statedTotal = Number(pageOfMatch[2]);
          if (statedPage !== p || statedTotal !== doc.numPages) {
            pageNumberMismatch = true;
          }
        }

        // Detect sparse non-final, non-cover, non-TOC interior pages
        const isCover = Boolean(hasCoverPage && p === 1);
        const isToc =
          /\b(?:table of contents|ibirimo|table des matieres)\b/i.test(joined) &&
          p <= 2;
        const isFinalPage = p === doc.numPages;
        if (!isCover && !isToc && !isFinalPage && fillRatio < 0.28 && joined.length < 240) {
          sparsePages.push(p);
        }

        // Detect stranded/isolated heading at bottom of non-final page
        if (!isCover && !isToc && !isFinalPage && normalizedSectionHeadings.length > 0) {
          const bottomItems = bodyItems
            .filter((b) => b.y < 115)
            .sort((a, b) => a.y - b.y);
          if (bottomItems.length > 0) {
            const lowestY = bottomItems[0].y;
            const lowestLineText = normalizeForMatch(
              bodyItems
                .filter((b) => Math.abs(b.y - lowestY) <= 6)
                .map((b) => b.str)
                .join(' ')
            );
            const strippedNum = lowestLineText.replace(/^\d+(?:\.\d+)*\s+/, '');
            const matchesHeading = normalizedSectionHeadings.some(
              (h) => strippedNum === h.norm || (h.norm.length >= 8 && strippedNum.startsWith(h.norm))
            );
            if (matchesHeading) {
              orphanHeadingPages.push(p);
            }
          }
        }
      }
    } finally {
      if (typeof doc.destroy === 'function') {
        await doc.destroy().catch(() => undefined);
      } else if (typeof loadingTask.destroy === 'function') {
        await loadingTask.destroy().catch(() => undefined);
      }
    }

    const fullDocText = pageFullTexts.join(' ');
    const normFull = normalizeForMatch(fullDocText);
    const missingSections: string[] = [];
    for (const h of normalizedSectionHeadings) {
      if (!normFull.includes(h.norm)) {
        missingSections.push(h.raw);
      }
    }

    const expectedChars = computeExpectedSpecChars(expectedSpec);
    const contentCoverageRatio =
      expectedChars > 0
        ? Math.min(1.5, Number((fullDocText.length / Math.max(1, expectedChars)).toFixed(3)))
        : undefined;

    const errors: string[] = [];
    const warnings: string[] = [];

    if (blankPages.length > 0) {
      errors.push(`Generated PDF contains blank page(s): ${blankPages.join(', ')}.`);
    }
    if (overflowPages.length > 0) {
      warnings.push(`Text boundary overflow detected on page(s): ${overflowPages.join(', ')}.`);
    }
    if (sparsePages.length > 0) {
      warnings.push(`Unexpectedly sparse interior page(s): ${sparsePages.join(', ')}.`);
    }
    if (orphanHeadingPages.length > 0) {
      warnings.push(`Heading(s) appear isolated near page bottom on page(s): ${orphanHeadingPages.join(', ')}.`);
    }
    if (pageNumberMismatch) {
      warnings.push('Page numbering mismatch detected in PDF footer.');
    }
    if (missingSections.length > 0) {
      warnings.push(`Expected section heading(s) not detected in PDF text: ${missingSections.slice(0, 5).join(', ')}.`);
    }

    return {
      metrics: {
        templateId: expectedSpec?.templateId,
        blankPages,
        sparsePages,
        overflowPages,
        orphanHeadingPages,
        missingSections,
        pageNumberMismatch,
        contentCoverageRatio,
        pageTextLengths,
        pageFillRatios,
      },
      extractedChars: fullDocText.length,
      errors,
      warnings,
    };
  } catch {
    return null;
  }
}

export async function validateGeneratedDocument(
  buffer: Buffer | Uint8Array,
  format: DocumentOutputFormat,
  fileName: string,
  expectedSpec?: StructuredDocumentSpec,
  options?: { hasCoverPage?: boolean }
): Promise<DocumentValidationReport> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!bytes || bytes.byteLength === 0) {
    return {
      valid: false,
      format,
      fileSizeBytes: 0,
      errors: [`Generated file "${fileName}" is empty (0 bytes).`],
      warnings,
    };
  }

  if (bytes.byteLength < MIN_VALID_BYTES && format !== 'txt' && format !== 'md') {
    errors.push(`Generated file "${fileName}" is unexpectedly small (${bytes.byteLength} bytes).`);
  }

  if (bytes.byteLength > MAX_GENERATED_BYTES) {
    errors.push(`Generated file "${fileName}" exceeds maximum allowed size (${bytes.byteLength} bytes).`);
  }

  let count: number | undefined;
  let previewChars: number | undefined;
  let layoutMetrics: DocumentLayoutMetrics | undefined;

  try {
    if (format === 'pdf') {
      const head = new TextDecoder('ascii', { fatal: false }).decode(bytes.subarray(0, 16));
      if (!head.includes('%PDF-')) {
        errors.push('PDF header (%PDF-) is missing.');
      } else {
        const pdf = await PDFDocument.load(bytes, { ignoreEncryption: false });
        count = pdf.getPageCount();
        if (count < 1) {
          errors.push('Generated PDF contains 0 pages.');
        } else {
          const layoutReport = await inspectPdfLayoutInNode(
            bytes,
            expectedSpec,
            options?.hasCoverPage ?? expectedSpec?.includeCoverPage
          );
          if (layoutReport) {
            previewChars = layoutReport.extractedChars;
            layoutMetrics = layoutReport.metrics;
            errors.push(...layoutReport.errors);
            warnings.push(...layoutReport.warnings);
          }
        }
      }
    } else if (format === 'docx') {
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        errors.push('DOCX file is not a valid ZIP/OOXML container.');
      } else {
        const zip = await JSZip.loadAsync(bytes);
        if (!zip.file('[Content_Types].xml')) {
          errors.push('DOCX missing [Content_Types].xml.');
        }
        const docXml = await zip.file('word/document.xml')?.async('string');
        if (!docXml) {
          errors.push('DOCX missing word/document.xml.');
        } else {
          const text = stripXmlTags(docXml);
          previewChars = text.length;
          if (text.length === 0) {
            errors.push('DOCX body text is empty.');
          }
          const pageBreaks = (docXml.match(/w:br[^>]*w:type="page"/gi) || []).length;
          count = Math.max(1, pageBreaks + 1);
        }
      }
    } else if (format === 'pptx') {
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        errors.push('PPTX file is not a valid ZIP/OOXML container.');
      } else {
        const zip = await JSZip.loadAsync(bytes);
        if (!zip.file('[Content_Types].xml')) {
          errors.push('PPTX missing [Content_Types].xml.');
        }
        const slides = Object.keys(zip.files).filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p));
        count = slides.length;
        if (slides.length === 0) {
          errors.push('PPTX contains no slides.');
        } else {
          let totalChars = 0;
          for (const slidePath of slides) {
            const sXml = (await zip.file(slidePath)?.async('string')) || '';
            totalChars += stripXmlTags(sXml).length;
          }
          previewChars = totalChars;
          if (totalChars === 0) {
            warnings.push('PPTX slides contain no readable text.');
          }
        }
      }
    } else if (format === 'xlsx') {
      if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
        errors.push('XLSX file is not a valid ZIP/OOXML container.');
      } else {
        const wb = XLSX.read(bytes, { type: 'array' });
        count = wb.SheetNames.length;
        if (count === 0) {
          errors.push('XLSX workbook contains no worksheets.');
        } else {
          let populatedCells = 0;
          for (const sheetName of wb.SheetNames) {
            const sheet = wb.Sheets[sheetName];
            if (!sheet) continue;
            const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, blankrows: false });
            for (const row of rows) {
              if (Array.isArray(row)) {
                populatedCells += row.filter((c) => c !== null && c !== undefined && String(c).trim() !== '').length;
              }
            }
          }
          previewChars = populatedCells;
          if (populatedCells === 0) {
            errors.push('XLSX workbook contains no populated cells.');
          }
        }
      }
    } else if (format === 'txt' || format === 'md') {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      previewChars = text.trim().length;
      if (previewChars === 0) {
        errors.push(`${format.toUpperCase()} document is empty.`);
      }
      count = Math.max(1, text.split(/\r?\n/).length);
    }
  } catch (err) {
    errors.push(
      `Validation failed for ${format.toUpperCase()} "${fileName}": ${
        err instanceof Error ? err.message : 'Unable to parse generated document.'
      }`
    );
  }

  return {
    valid: errors.length === 0,
    format,
    fileSizeBytes: bytes.byteLength,
    pageOrSlideOrSheetCount: count,
    extractedPreviewChars: previewChars,
    ...(layoutMetrics ? { layoutMetrics } : {}),
    errors,
    warnings,
  };
}
