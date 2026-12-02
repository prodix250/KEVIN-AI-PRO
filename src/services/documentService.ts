import { jsPDF } from "jspdf";
import "jspdf-autotable";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import JSZip from "jszip";

export type DocumentFormatCategory =
  | "pdf"
  | "office_word"
  | "office_excel"
  | "office_powerpoint"
  | "database_sql"
  | "programming_code"
  | "structured_data"
  | "gis"
  | "image"
  | "text";

export interface StructuredExtractionResult {
  success: boolean;
  fileName: string;
  extension: string;
  mimeType: string;
  category: DocumentFormatCategory;
  structuredText: string;
  summary: string;
  suggestedSubject?: string;
  suggestedTopics?: string[];
  pageOrSlideCount?: number;
  warnings?: string[];
  error?: string;
  requiresRemoteOcr?: boolean;
}

export interface DocumentValidationResult {
  valid: boolean;
  extension: string;
  mimeType: string;
  category: DocumentFormatCategory;
  error?: string;
}

export const MAX_LIBRARY_FILE_BYTES = 50 * 1024 * 1024; // 50 MB (matches storage.rules)
export const MAX_TEXT_PARSE_BYTES = 15 * 1024 * 1024; // 15 MB text read guard
export const MAX_EXTRACTED_CHARS = 120_000;
const MAX_XLSX_SHEETS = 20;
const MAX_XLSX_ROWS_PER_SHEET = 350;
const MAX_PPTX_SLIDES = 150;
const MAX_GIS_FEATURES_SAMPLE = 200;
const MAX_DBF_ROWS_SAMPLE = 250;

export const IMAGE_EXTENSIONS = [
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".bmp",
  ".heic",
  ".heif",
] as const;

export const OFFICE_EXTENSIONS = [
  ".pdf",
  ".docx",
  ".doc",
  ".xlsx",
  ".xls",
  ".pptx",
] as const;

export const CODE_AND_DB_EXTENSIONS = [
  ".sql",
  ".cs",
  ".py",
  ".js",
  ".ts",
  ".jsx",
  ".tsx",
  ".java",
  ".cpp",
  ".c",
  ".html",
  ".css",
  ".json",
  ".xml",
  ".yaml",
  ".yml",
  ".md",
  ".txt",
  ".csv",
] as const;

export const GIS_EXTENSIONS = [
  ".geojson",
  ".kml",
  ".kmz",
  ".gpx",
  ".gml",
  ".prj",
  ".dbf",
  ".shp",
  ".zip",
] as const;

export const SUPPORTED_DOCUMENT_EXTENSIONS: readonly string[] = [
  ...IMAGE_EXTENSIONS,
  ...OFFICE_EXTENSIONS,
  ...CODE_AND_DB_EXTENSIONS,
  ...GIS_EXTENSIONS,
];

export const LIBRARY_FILE_ACCEPT_STRING = [
  "image/*",
  "application/pdf",
  ...OFFICE_EXTENSIONS,
  ...CODE_AND_DB_EXTENSIONS,
  ...GIS_EXTENSIONS,
].join(",");

export const CHAT_DOC_AUDIO_ACCEPT_STRING = [
  ...OFFICE_EXTENSIONS,
  ...CODE_AND_DB_EXTENSIONS,
  ...GIS_EXTENSIONS,
  ".mp3",
  ".wav",
  ".m4a",
  ".ogg",
  ".webm",
  ".aac",
  "audio/*",
].join(",");

export const SUPPORTED_FORMATS_SUMMARY =
  "PDF, DOCX, XLSX/XLS, PPTX, SQL, C#/Py/JS/TS/Java/C++/HTML/CSS/JSON/XML/YAML/MD/TXT/CSV, GIS (GeoJSON, KML, KMZ, GPX, GML, PRJ, DBF, SHP/ZIP), Images (OCR)";

const UNSUPPORTED_BINARY_MIMES = new Set([
  "application/x-msdownload",
  "application/x-executable",
  "application/x-dosexec",
  "application/vnd.microsoft.portable-executable",
  "application/x-mach-binary",
  "application/x-elf",
  "application/x-iso9660-image",
]);

function getExtension(fileName: string): string {
  const clean = String(fileName || "").trim().toLowerCase();
  const dotIdx = clean.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === clean.length - 1) return "";
  return clean.slice(dotIdx);
}

export function classifyDocumentCategory(fileName: string, mimeType = ""): DocumentFormatCategory {
  const ext = getExtension(fileName);
  const lowerMime = String(mimeType || "").toLowerCase();

  if (lowerMime.startsWith("image/") || (IMAGE_EXTENSIONS as readonly string[]).includes(ext)) {
    return "image";
  }
  if (ext === ".pdf" || lowerMime === "application/pdf") return "pdf";
  if (ext === ".docx" || ext === ".doc" || lowerMime.includes("wordprocessingml") || lowerMime === "application/msword") {
    return "office_word";
  }
  if (ext === ".xlsx" || ext === ".xls" || lowerMime.includes("spreadsheetml") || lowerMime === "application/vnd.ms-excel") {
    return "office_excel";
  }
  if (ext === ".pptx" || lowerMime.includes("presentationml")) {
    return "office_powerpoint";
  }
  if (ext === ".sql" || lowerMime.includes("sql")) return "database_sql";
  if ([".geojson", ".kml", ".kmz", ".gpx", ".gml", ".prj", ".dbf", ".shp"].includes(ext) || lowerMime.includes("geo+json") || lowerMime.includes("kml") || lowerMime.includes("kmz") || lowerMime.includes("gpx")) {
    return "gis";
  }
  if (ext === ".zip") return "gis";
  if ([".cs", ".py", ".js", ".ts", ".jsx", ".tsx", ".java", ".cpp", ".c", ".html", ".css"].includes(ext)) {
    return "programming_code";
  }
  if ([".json", ".xml", ".yaml", ".yml", ".csv"].includes(ext)) {
    return "structured_data";
  }
  return "text";
}

export function inferMimeTypeFromFileName(fileName: string, rawMime = ""): string {
  const cleanRaw = String(rawMime || "").trim();
  if (cleanRaw && cleanRaw !== "application/octet-stream") return cleanRaw;

  const ext = getExtension(fileName);
  switch (ext) {
    case ".pdf": return "application/pdf";
    case ".docx": return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case ".doc": return "application/msword";
    case ".xlsx": return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    case ".xls": return "application/vnd.ms-excel";
    case ".pptx": return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
    case ".sql": return "application/sql";
    case ".cs": return "text/x-csharp";
    case ".py": return "text/x-python";
    case ".js":
    case ".jsx": return "text/javascript";
    case ".ts":
    case ".tsx": return "text/typescript";
    case ".java": return "text/x-java-source";
    case ".cpp": return "text/x-c++src";
    case ".c": return "text/x-csrc";
    case ".html": return "text/html";
    case ".css": return "text/css";
    case ".json": return "application/json";
    case ".xml": return "application/xml";
    case ".yaml":
    case ".yml": return "application/yaml";
    case ".md": return "text/markdown";
    case ".csv": return "text/csv";
    case ".txt": return "text/plain";
    case ".geojson": return "application/geo+json";
    case ".kml": return "application/vnd.google-earth.kml+xml";
    case ".kmz": return "application/vnd.google-earth.kmz";
    case ".gpx": return "application/gpx+xml";
    case ".gml": return "application/gml+xml";
    case ".prj": return "text/plain";
    case ".dbf": return "application/x-dbf";
    case ".shp": return "application/x-shapefile";
    case ".zip": return "application/zip";
    case ".png": return "image/png";
    case ".jpg":
    case ".jpeg": return "image/jpeg";
    case ".webp": return "image/webp";
    case ".gif": return "image/gif";
    case ".bmp": return "image/bmp";
    default: return cleanRaw || "application/octet-stream";
  }
}

export function validateDocumentFile(file: {
  name: string;
  size: number;
  type?: string;
}): DocumentValidationResult {
  const fileName = String(file?.name || "").trim();
  const ext = getExtension(fileName);
  const rawMime = String(file?.type || "").trim().toLowerCase();
  const mimeType = inferMimeTypeFromFileName(fileName, rawMime);
  const category = classifyDocumentCategory(fileName, mimeType);

  if (!fileName) {
    return {
      valid: false,
      extension: ext,
      mimeType,
      category,
      error: "File name is missing or invalid.",
    };
  }

  if (typeof file.size !== "number" || file.size <= 0) {
    return {
      valid: false,
      extension: ext,
      mimeType,
      category,
      error: `File "${fileName}" is empty (0 bytes).`,
    };
  }

  if (file.size > MAX_LIBRARY_FILE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return {
      valid: false,
      extension: ext,
      mimeType,
      category,
      error: `File "${fileName}" is too large (${mb} MB). Maximum allowed size is 50 MB.`,
    };
  }

  if (UNSUPPORTED_BINARY_MIMES.has(rawMime)) {
    return {
      valid: false,
      extension: ext,
      mimeType,
      category,
      error: `Unsupported executable or binary format "${fileName}".`,
    };
  }

  const isSupportedExt = SUPPORTED_DOCUMENT_EXTENSIONS.includes(ext);
  const isImageMime = rawMime.startsWith("image/");
  const isTextMime = rawMime.startsWith("text/");
  const isOfficeOrPdfMime =
    rawMime === "application/pdf" ||
    rawMime.includes("wordprocessingml") ||
    rawMime.includes("spreadsheetml") ||
    rawMime.includes("presentationml") ||
    rawMime === "application/msword" ||
    rawMime === "application/vnd.ms-excel";

  if (!isSupportedExt && !isImageMime && !isTextMime && !isOfficeOrPdfMime) {
    return {
      valid: false,
      extension: ext || "(none)",
      mimeType,
      category,
      error: `Unsupported file format "${ext || fileName}". Supported: ${SUPPORTED_FORMATS_SUMMARY}.`,
    };
  }

  if (ext === ".ppt") {
    return {
      valid: false,
      extension: ext,
      mimeType,
      category: "office_powerpoint",
      error: `Legacy binary .ppt ("${fileName}") is not supported directly. Please save/export it as .pptx or .pdf.`,
    };
  }

  return {
    valid: true,
    extension: ext,
    mimeType,
    category,
  };
}

function clampExtractedText(text: string): { text: string; truncated: boolean } {
  const normalized = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (normalized.length <= MAX_EXTRACTED_CHARS) {
    return { text: normalized, truncated: false };
  }
  const suffix = "\n\n[Truncated safely at 120,000 characters limit to protect performance]";
  return {
    text: normalized.slice(0, MAX_EXTRACTED_CHARS - suffix.length) + suffix,
    truncated: true,
  };
}

function buildSummaryFromStructuredText(text: string, fallback = ""): string {
  const clean = String(text || fallback)
    .replace(/\s+/g, " ")
    .trim();
  return clean.slice(0, 260);
}

function isLikelyBinaryBytes(bytes: Uint8Array): boolean {
  const checkLen = Math.min(bytes.length, 4096);
  if (checkLen === 0) return false;
  let controlCount = 0;
  for (let i = 0; i < checkLen; i++) {
    const b = bytes[i];
    if (b === 0) return true;
    if (b < 32 && b !== 9 && b !== 10 && b !== 13) {
      controlCount++;
    }
  }
  return controlCount / checkLen > 0.15;
}

function readUtf8Safe(bytes: Uint8Array, label = "Text file"): string {
  if (isLikelyBinaryBytes(bytes)) {
    throw new Error(`${label} appears to contain unreadable binary bytes rather than valid text.`);
  }
  const slice = bytes.byteLength > MAX_TEXT_PARSE_BYTES ? bytes.subarray(0, MAX_TEXT_PARSE_BYTES) : bytes;
  return new TextDecoder("utf-8", { fatal: false }).decode(slice);
}

function hasZipSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function hasPdfSignature(bytes: Uint8Array): boolean {
  const len = Math.min(bytes.length, 1024);
  const header = new TextDecoder("ascii", { fatal: false }).decode(bytes.subarray(0, len));
  return header.includes("%PDF-");
}

function hasOle2Signature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

export async function validatePdfHeader(file: File | Blob, fileName = "document.pdf"): Promise<void> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  if (!hasPdfSignature(head)) {
    throw new Error(`Invalid or corrupted PDF file "${fileName}" (missing %PDF- signature).`);
  }
}

function decodeXmlEntities(raw: string): string {
  return String(raw || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&amp;/g, "&");
}

function stripTagsClean(xml: string): string {
  return decodeXmlEntities(String(xml || "").replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function getAllXmlTagMatches(xml: string, localTagName: string): string[] {
  const escaped = localTagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rx = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${escaped}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${escaped}>`, "gi");
  const results: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = rx.exec(xml)) !== null) {
    results.push(match[0]);
  }
  return results;
}

function getFirstXmlTagInner(xml: string, localTagName: string): string {
  const escaped = localTagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rx = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${escaped}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${escaped}>`, "i");
  const m = rx.exec(xml);
  return m ? decodeXmlEntities(m[1]).trim() : "";
}

function formatMarkdownTable(headers: string[], rows: string[][], maxRows = 300): string {
  const cleanHeaders = headers.map((h, i) => {
    const c = String(h ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
    return c || `Column_${i + 1}`;
  });
  const colCount = Math.max(
    cleanHeaders.length,
    ...rows.slice(0, maxRows).map((r) => r.length),
    1
  );
  const normalizedHeaders = Array.from({ length: colCount }, (_, i) => cleanHeaders[i] || `Column_${i + 1}`);
  const headerLine = `| ${normalizedHeaders.join(" | ")} |`;
  const sepLine = `| ${normalizedHeaders.map(() => "---").join(" | ")} |`;
  const bodyLines = rows.slice(0, maxRows).map((row) => {
    const cells = Array.from({ length: colCount }, (_, i) =>
      String(row[i] ?? "")
        .replace(/\|/g, "\\|")
        .replace(/\r?\n/g, " ")
        .trim()
    );
    return `| ${cells.join(" | ")} |`;
  });
  return [headerLine, sepLine, ...bodyLines].join("\n");
}

// ============================================================================
// 1. OFFICE EXTRACTORS: XLSX / XLS, PPTX, DOCX / DOC
// ============================================================================

function formatCellVal(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return "";
    return val.toISOString().split("T")[0];
  }
  return String(val).replace(/\s+/g, " ").trim();
}

export function extractXlsxBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  ext: string
): StructuredExtractionResult {
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) {
    throw new Error(`Spreadsheet "${fileName}" is empty.`);
  }
  if (ext === ".xlsx" && !hasZipSignature(bytes)) {
    throw new Error(`Corrupted XLSX spreadsheet "${fileName}" (invalid ZIP/OOXML signature).`);
  }
  if (ext === ".xls" && !hasOle2Signature(bytes) && isLikelyBinaryBytes(bytes) === false) {
    // Allow SpreadsheetML / CSV saved with .xls extension cleanly too
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, {
      type: "array",
      cellDates: true,
      sheetRows: MAX_XLSX_ROWS_PER_SHEET + 20,
    });
  } catch (err) {
    throw new Error(
      `Failed to parse spreadsheet "${fileName}": ${err instanceof Error ? err.message : "Corrupted workbook."}`
    );
  }

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error(`Spreadsheet "${fileName}" contains no readable sheets.`);
  }

  const warnings: string[] = [];
  const totalSheets = workbook.SheetNames.length;
  const targetSheets = workbook.SheetNames.slice(0, MAX_XLSX_SHEETS);
  if (totalSheets > MAX_XLSX_SHEETS) {
    warnings.push(`Processed first ${MAX_XLSX_SHEETS} of ${totalSheets} sheets.`);
  }

  const lines: string[] = [
    `[Document: ${fileName}]`,
    `[Format: Excel Spreadsheet (${ext.replace(".", "").toUpperCase()})]`,
    `[Sheets Count: ${totalSheets}]`,
    "",
  ];

  const sheetTopics: string[] = [];
  for (const sheetName of targetSheets) {
    sheetTopics.push(sheetName);
    const ws = workbook.Sheets[sheetName];
    if (!ws) continue;

    const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: "",
      blankrows: false,
    });

    const nonEmptyRows = rawMatrix
      .map((row) => (Array.isArray(row) ? row.map(formatCellVal) : []))
      .filter((row) => row.some((cell) => cell.length > 0));

    lines.push(`[Sheet: ${sheetName}]`);
    if (nonEmptyRows.length === 0) {
      lines.push("(Empty sheet)\n");
      continue;
    }

    // Detect header row (first row with >= 2 non-empty cells, or row 0)
    let headerIdx = nonEmptyRows.findIndex((r) => r.filter(Boolean).length >= 2);
    if (headerIdx < 0) headerIdx = 0;

    if (headerIdx > 0) {
      const preRows = nonEmptyRows.slice(0, headerIdx).map((r) => r.filter(Boolean).join(" | "));
      lines.push(`[Sheet Header Notes: ${preRows.join(" ; ")}]`);
    }

    const headerRow = nonEmptyRows[headerIdx];
    const maxCols = Math.max(
      headerRow.length,
      ...nonEmptyRows.slice(headerIdx + 1, headerIdx + 1 + MAX_XLSX_ROWS_PER_SHEET).map((r) => r.length),
      1
    );
    const columns = Array.from({ length: maxCols }, (_, i) => headerRow[i] || `Column_${i + 1}`);
    const dataRows = nonEmptyRows.slice(headerIdx + 1);

    lines.push(`[Columns: ${columns.join(", ")}]`);
    lines.push(`[Rows: ${dataRows.length}]`);

    if (dataRows.length > 0) {
      lines.push(formatMarkdownTable(columns, dataRows, MAX_XLSX_ROWS_PER_SHEET));
      if (dataRows.length > MAX_XLSX_ROWS_PER_SHEET) {
        lines.push(`[Note: Showing first ${MAX_XLSX_ROWS_PER_SHEET} of ${dataRows.length} rows in sheet "${sheetName}"]`);
      }
    } else {
      lines.push(`| ${columns.join(" | ")} |`);
    }
    lines.push("");
  }

  const clamped = clampExtractedText(lines.join("\n"));
  if (clamped.truncated) warnings.push("Spreadsheet text output clamped at safe limit.");

  return {
    success: true,
    fileName,
    extension: ext,
    mimeType: inferMimeTypeFromFileName(fileName),
    category: "office_excel",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `Excel ${fileName}: ${totalSheets} sheet(s) (${targetSheets.join(", ")}). ${clamped.text.slice(0, 180)}`
    ),
    suggestedTopics: sheetTopics.slice(0, 10),
    pageOrSlideCount: totalSheets,
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}

function parsePptxParagraphText(pXml: string): { text: string; indentLevel: number } {
  const lvlMatch = pXml.match(/<a:pPr\b[^>]*\blvl="(\d+)"/i);
  const indentLevel = lvlMatch ? Math.min(4, Number(lvlMatch[1]) || 0) : 0;

  const textRuns: string[] = [];
  // Capture <a:t> and <a:br/> in order
  const tokenRx = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/?>/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRx.exec(pXml)) !== null) {
    if (m[0].toLowerCase().startsWith("<a:br")) {
      textRuns.push(" ");
    } else {
      textRuns.push(decodeXmlEntities(m[1] || ""));
    }
  }
  return {
    text: textRuns.join("").replace(/\s+/g, " ").trim(),
    indentLevel,
  };
}

export async function extractPptxBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<StructuredExtractionResult> {
  const bytes = new Uint8Array(buffer);
  if (!hasZipSignature(bytes)) {
    throw new Error(`Corrupted PPTX file "${fileName}" (invalid OOXML ZIP archive).`);
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (err) {
    throw new Error(
      `Corrupted PPTX archive "${fileName}": ${err instanceof Error ? err.message : "Unable to unzip."}`
    );
  }

  const slideEntries = Object.keys(zip.files)
    .map((path) => {
      const m = path.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return m ? { path, num: Number(m[1]) } : null;
    })
    .filter((entry): entry is { path: string; num: number } => Boolean(entry))
    .sort((a, b) => a.num - b.num);

  if (slideEntries.length === 0) {
    throw new Error(`Invalid PPTX "${fileName}": no slides found inside ppt/slides/.`);
  }

  const warnings: string[] = [];
  const totalSlides = slideEntries.length;
  const targetSlides = slideEntries.slice(0, MAX_PPTX_SLIDES);
  if (totalSlides > MAX_PPTX_SLIDES) {
    warnings.push(`Processed first ${MAX_PPTX_SLIDES} of ${totalSlides} slides.`);
  }

  const lines: string[] = [
    `[Document: ${fileName}]`,
    `[Format: PowerPoint Presentation (PPTX)]`,
    `[Total Slides: ${totalSlides}]`,
    "",
  ];
  const slideTitles: string[] = [];

  for (const slide of targetSlides) {
    const slideXml = await zip.file(slide.path)?.async("string").catch(() => "");
    if (!slideXml) continue;

    lines.push(`[Slide ${slide.num}]`);

    // Extract Title placeholder (<p:sp> with <p:ph type="title" or "ctrTitle">)
    let slideTitle = "";
    const shapes = getAllXmlTagMatches(slideXml, "sp");
    const bodyLines: string[] = [];

    for (const sp of shapes) {
      const isTitlePh = /<p:ph\b[^>]*\btype="(?:title|ctrTitle)"/i.test(sp);
      const paras = getAllXmlTagMatches(sp, "p")
        .map(parsePptxParagraphText)
        .filter((p) => p.text.length > 0);
      if (paras.length === 0) continue;

      if (isTitlePh && !slideTitle) {
        slideTitle = paras.map((p) => p.text).join(" ").trim();
      } else {
        for (const p of paras) {
          const prefix = p.indentLevel > 0 ? `${"  ".repeat(p.indentLevel)}- ` : "- ";
          bodyLines.push(`${prefix}${p.text}`);
        }
      }
    }

    if (slideTitle) {
      slideTitles.push(slideTitle);
      lines.push(`[Slide Title: ${slideTitle}]`);
    }
    if (bodyLines.length > 0) {
      lines.push(...bodyLines);
    }

    // Extract tables (<a:tbl>)
    const tables = getAllXmlTagMatches(slideXml, "tbl");
    for (let tIdx = 0; tIdx < tables.length; tIdx++) {
      const tblXml = tables[tIdx];
      const trs = getAllXmlTagMatches(tblXml, "tr");
      const matrix: string[][] = [];
      for (const tr of trs) {
        const tcs = getAllXmlTagMatches(tr, "tc");
        const rowCells = tcs.map((tc) =>
          getAllXmlTagMatches(tc, "p")
            .map((p) => parsePptxParagraphText(p).text)
            .filter(Boolean)
            .join(" / ")
        );
        if (rowCells.some((c) => c.length > 0)) {
          matrix.push(rowCells);
        }
      }
      if (matrix.length > 0) {
        lines.push(`[Table ${tIdx + 1}]`);
        lines.push(formatMarkdownTable(matrix[0], matrix.slice(1), 100));
      }
    }

    // Extract linked speaker notes if available
    const relPath = `ppt/slides/_rels/slide${slide.num}.xml.rels`;
    const relXml = await zip.file(relPath)?.async("string").catch(() => "");
    if (relXml) {
      const notesMatch = relXml.match(/Target="([^"]*notesSlides\/notesSlide\d+\.xml)"/i);
      if (notesMatch?.[1]) {
        const normalizedNotesPath = notesMatch[1].replace(/^\.\.\//, "ppt/");
        const notesXml = await zip.file(normalizedNotesPath)?.async("string").catch(() => "");
        if (notesXml) {
          const notesLines = getAllXmlTagMatches(notesXml, "p")
            .map((p) => parsePptxParagraphText(p).text)
            .filter((t) => t.length > 0 && !/^\d+$/.test(t));
          if (notesLines.length > 0) {
            lines.push(`[Speaker Notes]`);
            lines.push(notesLines.join("\n"));
          }
        }
      }
    }

    lines.push("");
  }

  const clamped = clampExtractedText(lines.join("\n"));
  if (clamped.truncated) warnings.push("Presentation text output clamped at safe limit.");

  return {
    success: true,
    fileName,
    extension: ".pptx",
    mimeType: inferMimeTypeFromFileName(fileName),
    category: "office_powerpoint",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `PowerPoint ${fileName}: ${totalSlides} slide(s)${slideTitles.length > 0 ? ` — ${slideTitles.slice(0, 4).join(", ")}` : ""}`
    ),
    suggestedTopics: slideTitles.slice(0, 12),
    pageOrSlideCount: totalSlides,
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}

function htmlToStructuredDocumentText(html: string): { text: string; headings: string[] } {
  const headings: string[] = [];
  let work = String(html || "").replace(/\r\n/g, "\n");

  // Convert HTML tables first so their cell contents stay aligned
  work = work.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_, tableInner: string) => {
    const rows: string[][] = [];
    const trRx = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let trMatch: RegExpExecArray | null;
    while ((trMatch = trRx.exec(tableInner)) !== null) {
      const rowCells: string[] = [];
      const cellRx = /<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRx.exec(trMatch[1])) !== null) {
        rowCells.push(stripTagsClean(cellMatch[1]));
      }
      if (rowCells.some((c) => c.length > 0)) {
        rows.push(rowCells);
      }
    }
    if (rows.length === 0) return "\n";
    return `\n\n[Table]\n${formatMarkdownTable(rows[0], rows.slice(1), 250)}\n\n`;
  });

  // Headings -> [Section: Heading] + Markdown #
  work = work.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, levelStr: string, inner: string) => {
    const title = stripTagsClean(inner);
    if (!title) return "\n";
    headings.push(title);
    const level = Math.min(6, Math.max(1, Number(levelStr) || 1));
    return `\n\n[Section: ${title}]\n${"#".repeat(level)} ${title}\n`;
  });

  // Ordered lists -> numbered items
  work = work.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_, inner: string) => {
    let idx = 1;
    return (
      "\n" +
      inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (__, liInner: string) => {
        const clean = stripTagsClean(liInner);
        return clean ? `${idx++}. ${clean}\n` : "";
      }) +
      "\n"
    );
  });

  // Unordered list items -> bullets
  work = work.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, inner: string) => {
    const clean = stripTagsClean(inner);
    return clean ? `- ${clean}\n` : "";
  });

  // Paragraphs / line breaks
  work = work
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(?:ul|p|div|section|article|blockquote|strong|em|b|i|u|span|a|sup|sub)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ");

  const decoded = decodeXmlEntities(work)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { text: decoded, headings };
}

export async function extractDocxBuffer(
  buffer: ArrayBuffer,
  fileName: string,
  ext: string
): Promise<StructuredExtractionResult> {
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) {
    throw new Error(`Word document "${fileName}" is empty.`);
  }

  // Handle .doc (could be HTML/WordML/RTF generated by Word/exports, or legacy OLE2 binary)
  if (ext === ".doc") {
    if (!hasOle2Signature(bytes)) {
      const textPreview = readUtf8Safe(bytes, `Word file "${fileName}"`);
      if (/<html/i.test(textPreview) || /<body/i.test(textPreview)) {
        const { text, headings } = htmlToStructuredDocumentText(textPreview);
        const clamped = clampExtractedText(`[Document: ${fileName}]\n[Format: Word HTML Document (.doc)]\n\n${text}`);
        return {
          success: true,
          fileName,
          extension: ext,
          mimeType: inferMimeTypeFromFileName(fileName),
          category: "office_word",
          structuredText: clamped.text,
          summary: buildSummaryFromStructuredText(text, fileName),
          suggestedTopics: headings.slice(0, 10),
        };
      }
      if (textPreview.trimStart().startsWith("{\\rtf")) {
        const strippedRtf = textPreview
          .replace(/\\par[d]?/g, "\n")
          .replace(/\\[a-zA-Z]+-?\d*\s?/g, "")
          .replace(/[{}]/g, "")
          .replace(/\n{3,}/g, "\n\n")
          .trim();
        const clamped = clampExtractedText(`[Document: ${fileName}]\n[Format: Rich Text Document (.doc)]\n\n${strippedRtf}`);
        return {
          success: true,
          fileName,
          extension: ext,
          mimeType: inferMimeTypeFromFileName(fileName),
          category: "office_word",
          structuredText: clamped.text,
          summary: buildSummaryFromStructuredText(strippedRtf, fileName),
        };
      }
      const clamped = clampExtractedText(`[Document: ${fileName}]\n[Format: Word Document (.doc)]\n\n${textPreview}`);
      return {
        success: true,
        fileName,
        extension: ext,
        mimeType: inferMimeTypeFromFileName(fileName),
        category: "office_word",
        structuredText: clamped.text,
        summary: buildSummaryFromStructuredText(textPreview, fileName),
      };
    }
    throw new Error(
      `Legacy binary .doc ("${fileName}") uses proprietary OLE2 binary format. Please convert/save it as .docx or .pdf for structured extraction.`
    );
  }

  // Validate OOXML ZIP signature for .docx
  if (!hasZipSignature(bytes)) {
    throw new Error(`Corrupted DOCX file "${fileName}" (invalid OOXML ZIP header).`);
  }

  try {
    const htmlRes = await mammoth.convertToHtml({ arrayBuffer: buffer });
    const { text: structuredHtmlText, headings } = htmlToStructuredDocumentText(htmlRes.value || "");
    let bodyText = structuredHtmlText;
    if (!bodyText) {
      const rawRes = await mammoth.extractRawText({ arrayBuffer: buffer });
      bodyText = String(rawRes.value || "").trim();
    }
    if (!bodyText) {
      throw new Error(`No readable text found inside DOCX "${fileName}".`);
    }

    const warnings = (htmlRes.messages || [])
      .filter((m) => m.type === "warning" || m.type === "error")
      .slice(0, 5)
      .map((m) => m.message);

    const output = [`[Document: ${fileName}]`, `[Format: Word Document (DOCX)]`, "", bodyText].join("\n");
    const clamped = clampExtractedText(output);

    return {
      success: true,
      fileName,
      extension: ".docx",
      mimeType: inferMimeTypeFromFileName(fileName),
      category: "office_word",
      structuredText: clamped.text,
      summary: buildSummaryFromStructuredText(bodyText, fileName),
      suggestedTopics: headings.slice(0, 12),
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  } catch (err) {
    throw new Error(
      `Corrupted or unreadable DOCX "${fileName}": ${err instanceof Error ? err.message : "Extraction failed."}`
    );
  }
}

// ============================================================================
// 2. DATABASE (.sql) & PROGRAMMING / CONFIG FILES
// ============================================================================

function splitSqlStatementsPreservingComments(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1] || "";

    if (inLineComment) {
      current += ch;
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      current += ch;
      if (ch === "*" && next === "/") {
        current += "/";
        i++;
        inBlockComment = false;
      }
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === "-" && next === "-") {
        inLineComment = true;
        current += ch;
        continue;
      }
      if (ch === "/" && next === "*") {
        inBlockComment = true;
        current += ch;
        continue;
      }
    }

    if (ch === "'" && !inDouble) {
      if (inSingle && next === "'") {
        current += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
      current += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      current += ch;
      continue;
    }

    if (ch === ";" && !inSingle && !inDouble) {
      current += ch;
      if (current.trim()) statements.push(current.trim());
      current = "";
      continue;
    }

    current += ch;
  }

  if (current.trim()) {
    statements.push(current.trim());
  }
  return statements;
}

export function extractSqlText(rawSql: string, fileName: string): StructuredExtractionResult {
  const sql = String(rawSql || "").replace(/\r\n/g, "\n").trim();
  if (!sql) {
    throw new Error(`SQL file "${fileName}" is empty.`);
  }

  const statements = splitSqlStatementsPreservingComments(sql);
  const tables: string[] = [];
  const relationships: string[] = [];
  const blockTexts: string[] = [];

  for (const stmt of statements) {
    // Strip leading comments only for classifying the SQL statement type (never discard comments!)
    const codeOnly = stmt
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/--[^\n]*/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    let blockLabel = "SQL Block";
    const createTableMatch = codeOnly.match(/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"\[\]\w.]+)/i);
    if (createTableMatch) {
      const tbl = createTableMatch[1].replace(/[`"\[\]]/g, "");
      if (!tables.includes(tbl)) tables.push(tbl);
      blockLabel = `SQL Block: CREATE TABLE ${tbl}`;

      const fkRx = /FOREIGN\s+KEY\s*\(([^)]+)\)\s*REFERENCES\s+([`"\[\]\w.]+)\s*\(([^)]+)\)/gi;
      let fkMatch: RegExpExecArray | null;
      while ((fkMatch = fkRx.exec(stmt)) !== null) {
        relationships.push(`${tbl}(${fkMatch[1].trim()}) -> ${fkMatch[2].replace(/[`"\[\]]/g, "")}(${fkMatch[3].trim()})`);
      }
    } else if (/^ALTER\s+TABLE\b/i.test(codeOnly)) {
      const tblMatch = codeOnly.match(/^ALTER\s+TABLE\s+([`"\[\]\w.]+)/i);
      const tbl = tblMatch ? tblMatch[1].replace(/[`"\[\]]/g, "") : "";
      blockLabel = `SQL Block: ALTER TABLE ${tbl}`.trim();
      const fkMatch = codeOnly.match(/FOREIGN\s+KEY\s*\(([^)]+)\)\s*REFERENCES\s+([`"\[\]\w.]+)\s*\(([^)]+)\)/i);
      if (fkMatch && tbl) {
        relationships.push(`${tbl}(${fkMatch[1].trim()}) -> ${fkMatch[2].replace(/[`"\[\]]/g, "")}(${fkMatch[3].trim()})`);
      }
    } else if (/^CREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(codeOnly)) {
      blockLabel = "SQL Block: CREATE INDEX";
    } else if (/^CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\b/i.test(codeOnly)) {
      blockLabel = "SQL Block: CREATE VIEW";
    } else if (/^INSERT\s+INTO\b/i.test(codeOnly)) {
      const tblMatch = codeOnly.match(/^INSERT\s+INTO\s+([`"\[\]\w.]+)/i);
      blockLabel = `SQL Block: INSERT ${tblMatch ? tblMatch[1].replace(/[`"\[\]]/g, "") : ""}`.trim();
    } else if (/^(?:WITH\b[\s\S]*\b)?SELECT\b/i.test(codeOnly)) {
      blockLabel = /\bJOIN\b/i.test(codeOnly) ? "SQL Block: SELECT JOIN Query" : "SQL Block: SELECT Query";
    } else if (/^UPDATE\b/i.test(codeOnly)) {
      blockLabel = "SQL Block: UPDATE Statement";
    } else if (/^DELETE\b/i.test(codeOnly)) {
      blockLabel = "SQL Block: DELETE Statement";
    } else if (!codeOnly) {
      blockLabel = "SQL Comments";
    }

    blockTexts.push(`[${blockLabel}]\n${stmt}`);
  }

  const header: string[] = [
    `[Document: ${fileName}]`,
    `[Format: SQL Database Script]`,
    `[SQL Statements: ${statements.length}]`,
  ];
  if (tables.length > 0) header.push(`[Tables: ${tables.join(", ")}]`);
  if (relationships.length > 0) header.push(`[Foreign Keys: ${relationships.join(" ; ")}]`);

  const output = [...header, "", ...blockTexts].join("\n\n");
  const clamped = clampExtractedText(output);

  return {
    success: true,
    fileName,
    extension: ".sql",
    mimeType: "application/sql",
    category: "database_sql",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `SQL Script ${fileName}: ${statements.length} block(s)${tables.length > 0 ? `, tables: ${tables.join(", ")}` : ""}`
    ),
    suggestedSubject: "SQL Database",
    suggestedTopics: tables.slice(0, 15),
  };
}

const LANGUAGE_LABELS: Record<string, { label: string; subject: string }> = {
  ".cs": { label: "C#", subject: "C# Programming" },
  ".py": { label: "Python", subject: "Python Programming" },
  ".js": { label: "JavaScript", subject: "JavaScript" },
  ".jsx": { label: "React JSX", subject: "JavaScript / React" },
  ".ts": { label: "TypeScript", subject: "TypeScript" },
  ".tsx": { label: "React TSX", subject: "TypeScript / React" },
  ".java": { label: "Java", subject: "Java Programming" },
  ".cpp": { label: "C++", subject: "C++ Programming" },
  ".c": { label: "C", subject: "C Programming" },
  ".html": { label: "HTML", subject: "Web Development (HTML)" },
  ".css": { label: "CSS", subject: "Web Development (CSS)" },
};

export function extractProgrammingCodeText(
  rawCode: string,
  fileName: string,
  ext: string
): StructuredExtractionResult {
  const code = String(rawCode || "").replace(/\r\n/g, "\n");
  if (!code.trim()) {
    throw new Error(`Source file "${fileName}" is empty.`);
  }

  const langMeta = LANGUAGE_LABELS[ext] || { label: ext.replace(".", "").toUpperCase(), subject: "Programming" };
  const classes: string[] = [];
  const methods: string[] = [];
  const namespaces: string[] = [];

  const pushUnique = (arr: string[], val: string, max = 30) => {
    const clean = val.trim();
    if (clean && !arr.includes(clean) && arr.length < max) arr.push(clean);
  };

  for (const line of code.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (ext === ".cs" || ext === ".java") {
      const nsM = trimmed.match(/^(?:namespace|package)\s+([\w.]+)/);
      if (nsM) pushUnique(namespaces, nsM[1]);
      const clsM = trimmed.match(/^(?:public|private|protected|internal|abstract|sealed|static|partial|\s)*(?:class|interface|struct|record|enum)\s+(\w+)/);
      if (clsM) pushUnique(classes, clsM[1]);
      const mthM = trimmed.match(/^(?:public|private|protected|internal|static|virtual|override|async|sealed|abstract|\s)+[\w<>\[\],?\s]+\s+(\w+)\s*\([^)]*\)/);
      if (mthM && !["if", "for", "while", "switch", "catch", "using", "lock"].includes(mthM[1])) {
        pushUnique(methods, mthM[1]);
      }
      const propM = trimmed.match(/^(?:public|private|protected|internal|static|virtual|required|\s)+[\w<>\[\],?\s]+\s+(\w+)\s*\{\s*get\s*;/);
      if (propM) pushUnique(methods, `prop:${propM[1]}`);
    } else if (ext === ".py") {
      const clsM = trimmed.match(/^class\s+(\w+)/);
      if (clsM) pushUnique(classes, clsM[1]);
      const fnM = trimmed.match(/^(?:async\s+)?def\s+(\w+)\s*\(/);
      if (fnM) pushUnique(methods, fnM[1]);
    } else if ([".js", ".jsx", ".ts", ".tsx"].includes(ext)) {
      const clsM = trimmed.match(/^(?:export\s+(?:default\s+)?)?(?:abstract\s+)?(?:class|interface|type|enum)\s+(\w+)/);
      if (clsM) pushUnique(classes, clsM[1]);
      const fnM = trimmed.match(/^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+(\w+)\s*\(|^(?:export\s+)?(?:const|let)\s+(\w+)\s*=\s*(?:async\s+)?\(/);
      if (fnM) pushUnique(methods, fnM[1] || fnM[2]);
    } else if (ext === ".c" || ext === ".cpp") {
      const clsM = trimmed.match(/^(?:class|struct|namespace|enum)\s+(\w+)/);
      if (clsM) pushUnique(classes, clsM[1]);
      const fnM = trimmed.match(/^(?:[\w:*&<>]+\s+)+(\w+)\s*\([^;]*\)\s*(?:const\s*)?\{?$/);
      if (fnM && !["if", "for", "while", "switch", "return"].includes(fnM[1])) {
        pushUnique(methods, fnM[1]);
      }
    }
  }

  const lines: string[] = [
    `[Document: ${fileName}]`,
    `[Language: ${langMeta.label}]`,
  ];
  if (namespaces.length > 0) lines.push(`[Namespaces/Packages: ${namespaces.join(", ")}]`);
  if (classes.length > 0) lines.push(`[Classes/Types: ${classes.join(", ")}]`);
  if (methods.length > 0) lines.push(`[Methods/Functions/Properties: ${methods.join(", ")}]`);

  const fenceTag = ext.replace(".", "");
  lines.push("");
  lines.push(`[Code Block: ${fileName}]`);
  lines.push(`\`\`\`${fenceTag}`);
  lines.push(code);
  lines.push("```");

  const clamped = clampExtractedText(lines.join("\n"));
  const topics = [...classes, ...methods].slice(0, 12);

  return {
    success: true,
    fileName,
    extension: ext,
    mimeType: inferMimeTypeFromFileName(fileName),
    category: "programming_code",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `${langMeta.label} file ${fileName}${classes.length ? ` — Types: ${classes.join(", ")}` : ""}${methods.length ? ` — Functions: ${methods.slice(0, 5).join(", ")}` : ""}`
    ),
    suggestedSubject: langMeta.subject,
    suggestedTopics: topics.length > 0 ? topics : undefined,
  };
}

// ============================================================================
// 3. STRUCTURED DATA & TEXT (.json, .csv, .xml, .yaml, .md, .txt)
// ============================================================================

export function extractStructuredTextOrData(
  rawText: string,
  fileName: string,
  ext: string
): StructuredExtractionResult {
  const clean = String(rawText || "").replace(/\r\n/g, "\n");
  if (!clean.trim()) {
    throw new Error(`File "${fileName}" is empty.`);
  }

  if (ext === ".json") {
    let parsed: any;
    try {
      parsed = JSON.parse(clean);
    } catch (err) {
      throw new Error(
        `Invalid JSON in "${fileName}": ${err instanceof Error ? err.message : "Syntax error."}`
      );
    }
    // Auto-route GeoJSON stored with .json extension
    if (
      parsed &&
      typeof parsed === "object" &&
      ["FeatureCollection", "Feature", "GeometryCollection", "Point", "MultiPoint", "LineString", "MultiLineString", "Polygon", "MultiPolygon"].includes(
        String(parsed.type || "")
      )
    ) {
      return extractGeoJsonObject(parsed, fileName, ext);
    }

    const keys = Array.isArray(parsed)
      ? `Array(${parsed.length} items)`
      : parsed && typeof parsed === "object"
        ? `Keys: ${Object.keys(parsed).slice(0, 20).join(", ")}`
        : typeof parsed;
    const formattedJson = JSON.stringify(parsed, null, 2);
    const clamped = clampExtractedText(
      `[Document: ${fileName}]\n[Format: JSON Data]\n[Structure: ${keys}]\n\n[JSON Content]\n\`\`\`json\n${formattedJson}\n\`\`\``
    );
    return {
      success: true,
      fileName,
      extension: ext,
      mimeType: "application/json",
      category: "structured_data",
      structuredText: clamped.text,
      summary: buildSummaryFromStructuredText(`JSON ${fileName} (${keys})`),
    };
  }

  if (ext === ".csv") {
    const wb = XLSX.read(clean, { type: "string", raw: false });
    const firstSheetName = wb.SheetNames[0];
    const ws = firstSheetName ? wb.Sheets[firstSheetName] : undefined;
    const matrix = ws
      ? XLSX.utils
          .sheet_to_json<unknown[]>(ws, { header: 1, defval: "", blankrows: false })
          .map((row) => (Array.isArray(row) ? row.map(formatCellVal) : []))
          .filter((row) => row.some(Boolean))
      : [];

    if (matrix.length > 0) {
      const columns = matrix[0];
      const rows = matrix.slice(1);
      const output = [
        `[Document: ${fileName}]`,
        `[Format: CSV Table]`,
        `[Columns: ${columns.join(", ")}]`,
        `[Rows: ${rows.length}]`,
        "",
        formatMarkdownTable(columns, rows, MAX_XLSX_ROWS_PER_SHEET),
      ].join("\n");
      const clamped = clampExtractedText(output);
      return {
        success: true,
        fileName,
        extension: ext,
        mimeType: "text/csv",
        category: "structured_data",
        structuredText: clamped.text,
        summary: buildSummaryFromStructuredText(
          `CSV ${fileName}: ${rows.length} rows, columns: ${columns.join(", ")}`
        ),
        suggestedTopics: columns.slice(0, 10),
      };
    }
  }

  if (ext === ".xml") {
    const rootMatch = clean.match(/<([a-zA-Z0-9_:-]+)\b/);
    const rootTag = rootMatch?.[1] || "xml";
    const clamped = clampExtractedText(
      `[Document: ${fileName}]\n[Format: XML Document]\n[Root Element: ${rootTag}]\n\n\`\`\`xml\n${clean.trim()}\n\`\`\``
    );
    return {
      success: true,
      fileName,
      extension: ext,
      mimeType: "application/xml",
      category: "structured_data",
      structuredText: clamped.text,
      summary: buildSummaryFromStructuredText(`XML ${fileName} (root <${rootTag}>)`),
    };
  }

  if (ext === ".yaml" || ext === ".yml") {
    const topKeys = clean
      .split("\n")
      .map((l) => l.match(/^([a-zA-Z0-9_.-]+)\s*:/)?.[1])
      .filter((k): k is string => Boolean(k))
      .slice(0, 20);
    const clamped = clampExtractedText(
      `[Document: ${fileName}]\n[Format: YAML Configuration]\n${topKeys.length ? `[Top Keys: ${topKeys.join(", ")}]\n` : ""}\n\`\`\`yaml\n${clean.trim()}\n\`\`\``
    );
    return {
      success: true,
      fileName,
      extension: ext,
      mimeType: "application/yaml",
      category: "structured_data",
      structuredText: clamped.text,
      summary: buildSummaryFromStructuredText(
        `YAML ${fileName}${topKeys.length ? `: ${topKeys.join(", ")}` : ""}`
      ),
      suggestedTopics: topKeys.slice(0, 10),
    };
  }

  // .md or .txt — annotate headings with [Section: ...] cleanly
  const headings: string[] = [];
  const annotatedLines = clean.split("\n").map((line) => {
    const mdHeading = line.match(/^(#{1,6})\s+(.+)$/);
    if (mdHeading) {
      const hTitle = mdHeading[2].trim();
      headings.push(hTitle);
      return `[Section: ${hTitle}]\n${line}`;
    }
    return line;
  });

  const clamped = clampExtractedText(
    `[Document: ${fileName}]\n[Format: ${ext === ".md" ? "Markdown Document" : "Text Document"}]\n\n${annotatedLines.join("\n")}`
  );
  return {
    success: true,
    fileName,
    extension: ext,
    mimeType: inferMimeTypeFromFileName(fileName),
    category: "text",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(clean, fileName),
    suggestedTopics: headings.slice(0, 10),
  };
}

// ============================================================================
// 4. GIS EXTRACTORS (GeoJSON, KML, KMZ, GPX, GML, PRJ, DBF, SHP, SHP-ZIP)
// ============================================================================

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function expandBBox(box: BBox | null, x: number, y: number): BBox {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return box || { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  if (!box) return { minX: x, minY: y, maxX: x, maxY: y };
  return {
    minX: Math.min(box.minX, x),
    minY: Math.min(box.minY, y),
    maxX: Math.max(box.maxX, x),
    maxY: Math.max(box.maxY, y),
  };
}

function collectGeoJsonCoordinates(coords: unknown, acc: { count: number; first?: number[]; box: BBox | null }): void {
  if (!Array.isArray(coords)) return;
  if (coords.length >= 2 && typeof coords[0] === "number" && typeof coords[1] === "number") {
    acc.count += 1;
    if (!acc.first) acc.first = [coords[0], coords[1]];
    acc.box = expandBBox(acc.box, coords[0], coords[1]);
    return;
  }
  for (const child of coords) {
    collectGeoJsonCoordinates(child, acc);
  }
}

export function extractGeoJsonObject(
  parsed: any,
  fileName: string,
  ext = ".geojson"
): StructuredExtractionResult {
  if (!parsed || typeof parsed !== "object" || !parsed.type) {
    throw new Error(`Invalid GeoJSON "${fileName}": missing root "type" field.`);
  }

  let features: any[] = [];
  if (parsed.type === "FeatureCollection") {
    features = Array.isArray(parsed.features) ? parsed.features : [];
  } else if (parsed.type === "Feature") {
    features = [parsed];
  } else if (parsed.type === "GeometryCollection") {
    const geoms = Array.isArray(parsed.geometries) ? parsed.geometries : [];
    features = geoms.map((g: any) => ({ type: "Feature", properties: {}, geometry: g }));
  } else {
    features = [{ type: "Feature", properties: {}, geometry: parsed }];
  }

  const layerName =
    (typeof parsed.name === "string" && parsed.name.trim()) ||
    fileName.replace(/\.(geojson|json)$/i, "");
  const crsName =
    parsed?.crs?.properties?.name ||
    parsed?.crs?.type ||
    "WGS 84 (EPSG:4326)";

  const geomTypeCounts = new Map<string, number>();
  const fieldSet = new Set<string>();
  const overallAcc = { count: 0, box: null as BBox | null };
  const featureLines: string[] = [];

  for (let i = 0; i < features.length; i++) {
    const f = features[i];
    const geom = f?.geometry;
    const geomType = String(geom?.type || "Unknown");
    geomTypeCounts.set(geomType, (geomTypeCounts.get(geomType) || 0) + 1);

    const props = f?.properties && typeof f.properties === "object" ? f.properties : {};
    for (const key of Object.keys(props)) {
      fieldSet.add(key);
    }

    const fAcc = { count: 0, first: undefined as number[] | undefined, box: null as BBox | null };
    if (geom?.type === "GeometryCollection" && Array.isArray(geom.geometries)) {
      for (const sub of geom.geometries) {
        collectGeoJsonCoordinates(sub?.coordinates, fAcc);
      }
    } else if (geom?.coordinates) {
      collectGeoJsonCoordinates(geom.coordinates, fAcc);
    }
    if (fAcc.box) {
      overallAcc.box = expandBBox(overallAcc.box, fAcc.box.minX, fAcc.box.minY);
      overallAcc.box = expandBBox(overallAcc.box, fAcc.box.maxX, fAcc.box.maxY);
    }

    if (i < MAX_GIS_FEATURES_SAMPLE) {
      const propPreview = Object.keys(props).length > 0 ? JSON.stringify(props) : "{}";
      const coordPreview = fAcc.first
        ? `(${fAcc.count} vertex/vertices, first: [${fAcc.first[0].toFixed(5)}, ${fAcc.first[1].toFixed(5)}])`
        : "";
      featureLines.push(
        `[Layer: ${layerName}]\n[Feature Type: ${geomType}]\nFeature #${i + 1}: Properties: ${propPreview} | Geometry: ${geomType} ${coordPreview}`.trim()
      );
    }
  }

  const geomSummary = Array.from(geomTypeCounts.entries())
    .map(([t, c]) => `${t} (${c})`)
    .join(", ");
  const fields = Array.from(fieldSet);
  const bboxText = Array.isArray(parsed.bbox)
    ? parsed.bbox.join(", ")
    : overallAcc.box
      ? `${overallAcc.box.minX.toFixed(5)}, ${overallAcc.box.minY.toFixed(5)}, ${overallAcc.box.maxX.toFixed(5)}, ${overallAcc.box.maxY.toFixed(5)}`
      : "N/A";

  const lines = [
    `[Document: ${fileName}]`,
    `[Format: GeoJSON]`,
    `[Layer: ${layerName}]`,
    `[CRS: ${crsName}]`,
    `[Feature Types: ${geomSummary || "None"}]`,
    `[Total Features: ${features.length}]`,
    `[Attribute Fields: ${fields.length > 0 ? fields.join(", ") : "None"}]`,
    `[Bounding Box: ${bboxText}]`,
    "",
    ...featureLines,
  ];
  if (features.length > MAX_GIS_FEATURES_SAMPLE) {
    lines.push(`[Note: Showing first ${MAX_GIS_FEATURES_SAMPLE} of ${features.length} features]`);
  }

  const clamped = clampExtractedText(lines.join("\n"));
  return {
    success: true,
    fileName,
    extension: ext,
    mimeType: "application/geo+json",
    category: "gis",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `GeoJSON Layer "${layerName}": ${features.length} feature(s) [${geomSummary}], Fields: ${fields.join(", ")}`
    ),
    suggestedSubject: "GIS",
    suggestedTopics: [layerName, ...fields.slice(0, 8)],
  };
}

export function extractKmlText(rawXml: string, fileName: string, ext = ".kml"): StructuredExtractionResult {
  const xml = String(rawXml || "").trim();
  if (!xml || !/<kml\b/i.test(xml)) {
    throw new Error(`Invalid KML document "${fileName}": missing <kml> root element.`);
  }

  const docName = getFirstXmlTagInner(xml, "Document").match(/<name\b[^>]*>([\s\S]*?)<\/name>/i)?.[1]
    ? decodeXmlEntities(getFirstXmlTagInner(xml, "Document").match(/<name\b[^>]*>([\s\S]*?)<\/name>/i)![1]).trim()
    : getFirstXmlTagInner(xml, "name") || fileName.replace(/\.(kml|kmz)$/i, "");

  const folders = getAllXmlTagMatches(xml, "Folder");
  const folderNames = folders
    .map((f) => getFirstXmlTagInner(f, "name"))
    .filter(Boolean);

  const placemarks = getAllXmlTagMatches(xml, "Placemark");
  const geomCounts = new Map<string, number>();
  const fieldSet = new Set<string>();
  const featureLines: string[] = [];

  for (let i = 0; i < placemarks.length; i++) {
    const pm = placemarks[i];
    const name = getFirstXmlTagInner(pm, "name") || `Placemark_${i + 1}`;
    const desc = stripTagsClean(getFirstXmlTagInner(pm, "description")).slice(0, 240);

    const detectedType = /<Polygon\b/i.test(pm)
      ? "Polygon"
      : /<LineString\b/i.test(pm)
        ? "LineString"
        : /<Point\b/i.test(pm)
          ? "Point"
          : /<MultiGeometry\b/i.test(pm)
            ? "MultiGeometry"
            : "Unknown";
    geomCounts.set(detectedType, (geomCounts.get(detectedType) || 0) + 1);

    const props: Record<string, string> = {};
    const dataRx = /<(?:Data|SimpleData)\b[^>]*\bname="([^"]+)"[^>]*>([\s\S]*?)<\/(?:Data|SimpleData)>/gi;
    let dm: RegExpExecArray | null;
    while ((dm = dataRx.exec(pm)) !== null) {
      const key = decodeXmlEntities(dm[1]).trim();
      const val = dm[0].toLowerCase().startsWith("<data")
        ? stripTagsClean(getFirstXmlTagInner(dm[2], "value") || dm[2])
        : stripTagsClean(dm[2]);
      if (key) {
        fieldSet.add(key);
        props[key] = val;
      }
    }

    const coordsRaw = getFirstXmlTagInner(pm, "coordinates");
    const firstCoord = coordsRaw ? coordsRaw.trim().split(/\s+/)[0] : "";

    if (i < MAX_GIS_FEATURES_SAMPLE) {
      featureLines.push(
        `[Feature Type: ${detectedType}] ${name}${desc ? ` — ${desc}` : ""}${Object.keys(props).length ? ` | Properties: ${JSON.stringify(props)}` : ""}${firstCoord ? ` | Coord: ${firstCoord}` : ""}`
      );
    }
  }

  const lines = [
    `[Document: ${fileName}]`,
    `[Format: KML (Keyhole Markup Language)]`,
    `[CRS: WGS 84 (EPSG:4326) (KML Standard)]`,
    `[Layer: ${docName}]`,
    ...(folderNames.length > 0 ? [`[Folders: ${Array.from(new Set(folderNames)).join(", ")}]`] : []),
    `[Feature Types: ${Array.from(geomCounts.entries()).map(([k, v]) => `${k} (${v})`).join(", ") || "None"}]`,
    `[Total Placemarks: ${placemarks.length}]`,
    `[Attribute Fields: ${fieldSet.size > 0 ? Array.from(fieldSet).join(", ") : "name, description"}]`,
    "",
    ...featureLines,
  ];
  if (placemarks.length > MAX_GIS_FEATURES_SAMPLE) {
    lines.push(`[Note: Showing first ${MAX_GIS_FEATURES_SAMPLE} of ${placemarks.length} placemarks]`);
  }

  const clamped = clampExtractedText(lines.join("\n"));
  return {
    success: true,
    fileName,
    extension: ext,
    mimeType: inferMimeTypeFromFileName(fileName),
    category: "gis",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `KML Layer "${docName}": ${placemarks.length} placemark(s)`
    ),
    suggestedSubject: "GIS",
    suggestedTopics: [docName, ...folderNames.slice(0, 6)],
  };
}

export async function extractKmzBuffer(buffer: ArrayBuffer, fileName: string): Promise<StructuredExtractionResult> {
  const bytes = new Uint8Array(buffer);
  if (!hasZipSignature(bytes)) {
    throw new Error(`Corrupted KMZ archive "${fileName}" (invalid ZIP signature).`);
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (err) {
    throw new Error(`Unable to read KMZ "${fileName}": ${err instanceof Error ? err.message : "Corrupted ZIP."}`);
  }

  const kmlPaths = Object.keys(zip.files).filter((p) => /\.kml$/i.test(p) && !zip.files[p].dir);
  if (kmlPaths.length === 0) {
    throw new Error(`Invalid KMZ "${fileName}": no .kml file found inside archive.`);
  }

  // Prefer doc.kml first
  kmlPaths.sort((a, b) => (a.toLowerCase().endsWith("doc.kml") ? -1 : b.toLowerCase().endsWith("doc.kml") ? 1 : a.localeCompare(b)));
  const combinedParts: string[] = [
    `[Document: ${fileName}]`,
    `[Format: KMZ Compressed KML (${kmlPaths.length} KML layer(s))]`,
    "",
  ];
  for (const kmlPath of kmlPaths.slice(0, 10)) {
    const kmlText = await zip.file(kmlPath)?.async("string").catch(() => "");
    if (!kmlText) continue;
    const parsed = extractKmlText(kmlText, kmlPath, ".kml");
    combinedParts.push(parsed.structuredText);
    combinedParts.push("");
  }

  const clamped = clampExtractedText(combinedParts.join("\n"));
  return {
    success: true,
    fileName,
    extension: ".kmz",
    mimeType: "application/vnd.google-earth.kmz",
    category: "gis",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(`KMZ ${fileName}: ${kmlPaths.length} KML file(s)`),
    suggestedSubject: "GIS",
  };
}

export function extractGpxText(rawXml: string, fileName: string): StructuredExtractionResult {
  const xml = String(rawXml || "").trim();
  if (!xml || !/<gpx\b/i.test(xml)) {
    throw new Error(`Invalid GPX file "${fileName}": missing <gpx> root element.`);
  }

  const metaXml = getFirstXmlTagInner(xml, "metadata");
  const layerName = getFirstXmlTagInner(metaXml || xml, "name") || fileName.replace(/\.gpx$/i, "");
  const waypoints = getAllXmlTagMatches(xml, "wpt");
  const routes = getAllXmlTagMatches(xml, "rte");
  const tracks = getAllXmlTagMatches(xml, "trk");

  let box: BBox | null = null;
  const featureLines: string[] = [];

  for (let i = 0; i < waypoints.length; i++) {
    const wpt = waypoints[i];
    const lat = Number(wpt.match(/\blat="([^"]+)"/i)?.[1]);
    const lon = Number(wpt.match(/\blon="([^"]+)"/i)?.[1]);
    box = expandBBox(box, lon, lat);
    if (i < 80) {
      const name = getFirstXmlTagInner(wpt, "name") || `Waypoint_${i + 1}`;
      const ele = getFirstXmlTagInner(wpt, "ele");
      const desc = stripTagsClean(getFirstXmlTagInner(wpt, "desc"));
      featureLines.push(
        `[Feature Type: Point (Waypoint)] ${name} (lat=${lat}, lon=${lon}${ele ? `, ele=${ele}m` : ""})${desc ? ` — ${desc}` : ""}`
      );
    }
  }

  for (let i = 0; i < routes.length; i++) {
    const rte = routes[i];
    const name = getFirstXmlTagInner(rte, "name") || `Route_${i + 1}`;
    const rtePts = getAllXmlTagMatches(rte, "rtept");
    for (const pt of rtePts) {
      const lat = Number(pt.match(/\blat="([^"]+)"/i)?.[1]);
      const lon = Number(pt.match(/\blon="([^"]+)"/i)?.[1]);
      box = expandBBox(box, lon, lat);
    }
    featureLines.push(`[Feature Type: LineString (Route)] ${name} (${rtePts.length} route points)`);
  }

  for (let i = 0; i < tracks.length; i++) {
    const trk = tracks[i];
    const name = getFirstXmlTagInner(trk, "name") || `Track_${i + 1}`;
    const trkSegs = getAllXmlTagMatches(trk, "trkseg");
    const trkPts = getAllXmlTagMatches(trk, "trkpt");
    for (const pt of trkPts) {
      const lat = Number(pt.match(/\blat="([^"]+)"/i)?.[1]);
      const lon = Number(pt.match(/\blon="([^"]+)"/i)?.[1]);
      box = expandBBox(box, lon, lat);
    }
    featureLines.push(
      `[Feature Type: MultiLineString (Track)] ${name} (${trkSegs.length} segment(s), ${trkPts.length} track points)`
    );
  }

  const lines = [
    `[Document: ${fileName}]`,
    `[Format: GPX (GPS Exchange Format)]`,
    `[CRS: WGS 84 (EPSG:4326) (GPX Standard)]`,
    `[Layer: ${layerName}]`,
    `[Summary: ${waypoints.length} waypoints, ${routes.length} routes, ${tracks.length} tracks]`,
    ...(box ? [`[Bounding Box: ${box.minX.toFixed(5)}, ${box.minY.toFixed(5)}, ${box.maxX.toFixed(5)}, ${box.maxY.toFixed(5)}]`] : []),
    "",
    ...featureLines,
  ];
  const clamped = clampExtractedText(lines.join("\n"));
  return {
    success: true,
    fileName,
    extension: ".gpx",
    mimeType: "application/gpx+xml",
    category: "gis",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `GPX "${layerName}": ${waypoints.length} waypoints, ${routes.length} routes, ${tracks.length} tracks`
    ),
    suggestedSubject: "GIS",
    suggestedTopics: [layerName, "GPX", "GPS"],
  };
}

export function extractGmlText(rawXml: string, fileName: string): StructuredExtractionResult {
  const xml = String(rawXml || "").trim();
  if (!xml || !/<(?:[a-zA-Z0-9_-]+:)?(?:FeatureCollection|featureMember|featureMembers|Point|Polygon|LineString)\b/i.test(xml)) {
    throw new Error(`Invalid GML document "${fileName}": no GML feature collection or geometry elements found.`);
  }

  const srsMatch = xml.match(/\bsrsName="([^"]+)"/i);
  const crs = srsMatch?.[1] || "Not explicitly declared in GML";

  const members = [
    ...getAllXmlTagMatches(xml, "featureMember"),
    ...getAllXmlTagMatches(xml, "member"),
  ];
  const layerCounts = new Map<string, number>();
  const fieldSet = new Set<string>();
  const featureLines: string[] = [];

  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const innerTagMatch = m.match(/<(?:[a-zA-Z0-9_-]+:)?(?:featureMember|member)\b[^>]*>\s*<([a-zA-Z0-9_:-]+)\b/i);
    const layer = innerTagMatch?.[1]?.split(":").pop() || "GMLFeature";
    layerCounts.set(layer, (layerCounts.get(layer) || 0) + 1);

    const geomType = /<[^>]*Polygon\b/i.test(m)
      ? "Polygon"
      : /<[^>]*MultiSurface\b/i.test(m)
        ? "MultiSurface"
        : /<[^>]*LineString\b/i.test(m)
          ? "LineString"
          : /<[^>]*MultiCurve\b/i.test(m)
            ? "MultiCurve"
            : /<[^>]*Point\b/i.test(m)
              ? "Point"
              : "Geometry";

    const props: Record<string, string> = {};
    const leafRx = /<([a-zA-Z0-9_:-]+)\b[^>]*>([^<]{1,200})<\/\1>/g;
    let lm: RegExpExecArray | null;
    while ((lm = leafRx.exec(m)) !== null) {
      const propName = lm[1].split(":").pop() || lm[1];
      if (/^(pos|posList|coordinates|lowerCorner|upperCorner)$/i.test(propName)) continue;
      fieldSet.add(propName);
      props[propName] = decodeXmlEntities(lm[2]).trim();
    }

    if (i < MAX_GIS_FEATURES_SAMPLE) {
      featureLines.push(
        `[Layer: ${layer}] [Feature Type: ${geomType}] Feature #${i + 1}: ${JSON.stringify(props)}`
      );
    }
  }

  const lines = [
    `[Document: ${fileName}]`,
    `[Format: GML (Geography Markup Language)]`,
    `[CRS: ${crs}]`,
    `[Layers: ${Array.from(layerCounts.entries()).map(([k, v]) => `${k} (${v})`).join(", ") || fileName}]`,
    `[Total Features: ${members.length}]`,
    `[Attribute Fields: ${fieldSet.size > 0 ? Array.from(fieldSet).join(", ") : "None"}]`,
    "",
    ...featureLines,
  ];
  const clamped = clampExtractedText(lines.join("\n"));
  return {
    success: true,
    fileName,
    extension: ".gml",
    mimeType: "application/gml+xml",
    category: "gis",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `GML ${fileName}: ${members.length} feature(s), CRS: ${crs}`
    ),
    suggestedSubject: "GIS",
    suggestedTopics: [...Array.from(layerCounts.keys()).slice(0, 6), ...Array.from(fieldSet).slice(0, 6)],
  };
}

export function extractPrjText(rawWkt: string, fileName: string): StructuredExtractionResult {
  const wkt = String(rawWkt || "").trim();
  if (!wkt || !/(?:PROJCS|GEOGCS|GEOCCS|VERTCS|LOCAL_CS|PROJCRS|GEOGCRS)\s*\[/i.test(wkt)) {
    throw new Error(`Invalid PRJ coordinate system file "${fileName}": WKT projection definition not found.`);
  }

  const crsKind = wkt.match(/^\s*(PROJCS|GEOGCS|GEOCCS|VERTCS|LOCAL_CS|PROJCRS|GEOGCRS)\[/i)?.[1]?.toUpperCase() || "CRS";
  const crsName = wkt.match(/^\s*(?:PROJCS|GEOGCS|GEOCCS|VERTCS|LOCAL_CS|PROJCRS|GEOGCRS)\[\s*"([^"]+)"/i)?.[1] || "Unknown CRS";
  const datum = wkt.match(/DATUM\[\s*"([^"]+)"/i)?.[1];
  const spheroid = wkt.match(/SPHEROID\[\s*"([^"]+)"/i)?.[1];
  const projection = wkt.match(/PROJECTION\[\s*"([^"]+)"/i)?.[1];
  const unit = wkt.match(/UNIT\[\s*"([^"]+)"\s*,\s*([^\]\s]+)/i);
  const authorityMatches = [...wkt.matchAll(/AUTHORITY\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\]/gi)];
  const authority = authorityMatches.length > 0 ? authorityMatches[authorityMatches.length - 1] : null;

  const lines = [
    `[Document: ${fileName}]`,
    `[Format: Projection / CRS Definition (.prj)]`,
    `[CRS Type: ${crsKind}]`,
    `[CRS Name: ${crsName}]`,
    ...(authority ? [`[Authority Code: ${authority[1]}:${authority[2]}]`] : []),
    ...(datum ? [`[Datum: ${datum}]`] : []),
    ...(spheroid ? [`[Spheroid: ${spheroid}]`] : []),
    ...(projection ? [`[Projection Method: ${projection}]`] : []),
    ...(unit ? [`[Unit: ${unit[1]} (${unit[2]})]`] : []),
    "",
    `[WKT Definition]`,
    wkt,
  ];

  const clamped = clampExtractedText(lines.join("\n"));
  return {
    success: true,
    fileName,
    extension: ".prj",
    mimeType: "text/plain",
    category: "gis",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `CRS Projection ${crsName}${authority ? ` (${authority[1]}:${authority[2]})` : ""}`
    ),
    suggestedSubject: "GIS",
    suggestedTopics: [crsName, datum, projection].filter((v): v is string => Boolean(v)),
  };
}

interface DbfFieldDescriptor {
  name: string;
  type: string;
  length: number;
  decimalCount: number;
}

interface ParsedDbfResult {
  recordCount: number;
  lastUpdated: string;
  fields: DbfFieldDescriptor[];
  rows: string[][];
}

function parseDbfBytes(bytes: Uint8Array, fileName: string, encoding = "utf-8"): ParsedDbfResult {
  if (bytes.byteLength < 33) {
    throw new Error(`Corrupted DBF file "${fileName}" (header shorter than 33 bytes).`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const recordCount = view.getUint32(4, true);
  const headerLength = view.getUint16(8, true);
  const recordLength = view.getUint16(10, true);
  const year = 1900 + bytes[1];
  const month = String(bytes[2] || 1).padStart(2, "0");
  const day = String(bytes[3] || 1).padStart(2, "0");

  if (headerLength < 33 || headerLength > bytes.byteLength || recordLength < 1) {
    throw new Error(`Corrupted DBF file "${fileName}" (invalid header/record length).`);
  }

  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(encoding, { fatal: false });
  } catch {
    decoder = new TextDecoder("utf-8", { fatal: false });
  }

  const fields: DbfFieldDescriptor[] = [];
  let offset = 32;
  while (offset + 32 <= headerLength) {
    if (bytes[offset] === 0x0d) break;
    const rawName = decoder.decode(bytes.subarray(offset, offset + 11)).replace(/\0[\s\S]*$/, "").trim();
    const fieldType = String.fromCharCode(bytes[offset + 11] || 67);
    const fieldLen = bytes[offset + 16];
    const decimalCount = bytes[offset + 17];
    if (rawName && fieldLen > 0) {
      fields.push({
        name: rawName,
        type: fieldType,
        length: fieldLen,
        decimalCount,
      });
    }
    offset += 32;
  }

  if (fields.length === 0) {
    throw new Error(`DBF file "${fileName}" contains no valid attribute field descriptors.`);
  }

  const rows: string[][] = [];
  const maxScan = Math.min(recordCount, MAX_DBF_ROWS_SAMPLE);
  for (let r = 0; r < maxScan; r++) {
    const recStart = headerLength + r * recordLength;
    if (recStart + recordLength > bytes.byteLength) break;
    if (bytes[recStart] === 0x2a) continue; // deleted record marker '*'
    let colOffset = recStart + 1;
    const rowVals: string[] = [];
    for (const f of fields) {
      const endOffset = Math.min(colOffset + f.length, bytes.byteLength);
      const val = decoder.decode(bytes.subarray(colOffset, endOffset)).replace(/\0/g, "").trim();
      rowVals.push(val);
      colOffset += f.length;
    }
    rows.push(rowVals);
  }

  return {
    recordCount,
    lastUpdated: `${year}-${month}-${day}`,
    fields,
    rows,
  };
}

export function extractDbfBuffer(buffer: ArrayBuffer, fileName: string): StructuredExtractionResult {
  const bytes = new Uint8Array(buffer);
  const parsed = parseDbfBytes(bytes, fileName);
  const fieldNames = parsed.fields.map((f) => `${f.name} (${f.type})`);

  const lines = [
    `[Document: ${fileName}]`,
    `[Format: dBase Attribute Table (.dbf)]`,
    `[Last Updated: ${parsed.lastUpdated}]`,
    `[Total Records: ${parsed.recordCount}]`,
    `[Attribute Fields: ${fieldNames.join(", ")}]`,
    "",
    formatMarkdownTable(
      parsed.fields.map((f) => f.name),
      parsed.rows,
      MAX_DBF_ROWS_SAMPLE
    ),
  ];
  if (parsed.recordCount > MAX_DBF_ROWS_SAMPLE) {
    lines.push(`[Note: Showing first ${MAX_DBF_ROWS_SAMPLE} of ${parsed.recordCount} records]`);
  }

  const clamped = clampExtractedText(lines.join("\n"));
  return {
    success: true,
    fileName,
    extension: ".dbf",
    mimeType: "application/x-dbf",
    category: "gis",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `DBF Table ${fileName}: ${parsed.recordCount} record(s), fields: ${parsed.fields.map((f) => f.name).join(", ")}`
    ),
    suggestedSubject: "GIS",
    suggestedTopics: parsed.fields.map((f) => f.name).slice(0, 12),
  };
}

const ESRI_SHAPE_TYPES: Record<number, string> = {
  0: "Null Shape",
  1: "Point",
  3: "PolyLine",
  5: "Polygon",
  8: "MultiPoint",
  11: "PointZ",
  13: "PolyLineZ",
  15: "PolygonZ",
  18: "MultiPointZ",
  21: "PointM",
  23: "PolyLineM",
  25: "PolygonM",
  28: "MultiPointM",
  31: "MultiPatch",
};

interface ParsedShpFeatureSample {
  recordNumber: number;
  shapeTypeName: string;
  numParts?: number;
  numPoints?: number;
  sampleCoords?: string;
}

interface ParsedShpResult {
  shapeTypeName: string;
  totalFeatures: number;
  bbox: { xmin: number; ymin: number; xmax: number; ymax: number };
  samples: ParsedShpFeatureSample[];
}

function parseShpBytes(bytes: Uint8Array, fileName: string): ParsedShpResult {
  if (bytes.byteLength < 100) {
    throw new Error(`Corrupted SHP file "${fileName}" (shorter than 100-byte ESRI header).`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fileCode = view.getInt32(0, false); // Big-endian magic 9994
  if (fileCode !== 9994) {
    throw new Error(`Invalid ESRI Shapefile "${fileName}" (bad magic file code ${fileCode}; expected 9994).`);
  }

  const shapeTypeCode = view.getInt32(32, true);
  const shapeTypeName = ESRI_SHAPE_TYPES[shapeTypeCode] || `ShapeType(${shapeTypeCode})`;
  const xmin = view.getFloat64(36, true);
  const ymin = view.getFloat64(44, true);
  const xmax = view.getFloat64(52, true);
  const ymax = view.getFloat64(60, true);

  let pos = 100;
  let totalFeatures = 0;
  const samples: ParsedShpFeatureSample[] = [];

  while (pos + 8 <= bytes.byteLength) {
    const recNum = view.getInt32(pos, false);
    const contentWords = view.getInt32(pos + 4, false);
    const contentBytes = contentWords * 2;
    const recDataStart = pos + 8;
    if (contentWords < 2 || recDataStart + contentBytes > bytes.byteLength) {
      break;
    }

    totalFeatures++;
    if (samples.length < MAX_GIS_FEATURES_SAMPLE && contentBytes >= 4) {
      const recShapeType = view.getInt32(recDataStart, true);
      const recTypeName = ESRI_SHAPE_TYPES[recShapeType] || shapeTypeName;

      if ((recShapeType === 1 || recShapeType === 11 || recShapeType === 21) && contentBytes >= 20) {
        const x = view.getFloat64(recDataStart + 4, true);
        const y = view.getFloat64(recDataStart + 12, true);
        samples.push({
          recordNumber: recNum,
          shapeTypeName: recTypeName,
          numPoints: 1,
          sampleCoords: `[${x.toFixed(5)}, ${y.toFixed(5)}]`,
        });
      } else if ((recShapeType === 3 || recShapeType === 5 || recShapeType === 13 || recShapeType === 15 || recShapeType === 23 || recShapeType === 25) && contentBytes >= 44) {
        const rXmin = view.getFloat64(recDataStart + 4, true);
        const rYmin = view.getFloat64(recDataStart + 12, true);
        const rXmax = view.getFloat64(recDataStart + 20, true);
        const rYmax = view.getFloat64(recDataStart + 28, true);
        const numParts = view.getInt32(recDataStart + 36, true);
        const numPoints = view.getInt32(recDataStart + 40, true);
        samples.push({
          recordNumber: recNum,
          shapeTypeName: recTypeName,
          numParts,
          numPoints,
          sampleCoords: `bbox=[${rXmin.toFixed(4)}, ${rYmin.toFixed(4)}, ${rXmax.toFixed(4)}, ${rYmax.toFixed(4)}]`,
        });
      } else {
        samples.push({
          recordNumber: recNum,
          shapeTypeName: recTypeName,
        });
      }
    }

    pos = recDataStart + contentBytes;
  }

  return {
    shapeTypeName,
    totalFeatures,
    bbox: { xmin, ymin, xmax, ymax },
    samples,
  };
}

export function extractShpBuffer(buffer: ArrayBuffer, fileName: string): StructuredExtractionResult {
  const parsed = parseShpBytes(new Uint8Array(buffer), fileName);
  const layerName = fileName.replace(/\.shp$/i, "");

  const lines = [
    `[Document: ${fileName}]`,
    `[Format: ESRI Shapefile Geometry (.shp)]`,
    `[Layer: ${layerName}]`,
    `[Feature Type: ${parsed.shapeTypeName}]`,
    `[Total Features: ${parsed.totalFeatures}]`,
    `[Bounding Box: ${parsed.bbox.xmin.toFixed(5)}, ${parsed.bbox.ymin.toFixed(5)}, ${parsed.bbox.xmax.toFixed(5)}, ${parsed.bbox.ymax.toFixed(5)}]`,
    `[Note: Standalone .shp binary parsed safely. Upload a .zip bundle with .shp + .shx + .dbf + .prj together to also include attribute tables and CRS.]`,
    "",
    ...parsed.samples.map(
      (s) =>
        `[Feature Type: ${s.shapeTypeName}] Feature #${s.recordNumber}${s.numParts !== undefined ? ` (parts=${s.numParts}, vertices=${s.numPoints})` : ""} ${s.sampleCoords || ""}`.trim()
    ),
  ];

  const clamped = clampExtractedText(lines.join("\n"));
  return {
    success: true,
    fileName,
    extension: ".shp",
    mimeType: "application/x-shapefile",
    category: "gis",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      `Shapefile Layer "${layerName}": ${parsed.totalFeatures} ${parsed.shapeTypeName} feature(s)`
    ),
    suggestedSubject: "GIS",
    suggestedTopics: [layerName, parsed.shapeTypeName],
  };
}

export async function extractZipArchiveBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<StructuredExtractionResult> {
  const bytes = new Uint8Array(buffer);
  if (!hasZipSignature(bytes)) {
    throw new Error(`Corrupted ZIP archive "${fileName}" (invalid ZIP signature).`);
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (err) {
    throw new Error(`Unable to read ZIP archive "${fileName}": ${err instanceof Error ? err.message : "Corrupted ZIP."}`);
  }

  const allEntries = Object.keys(zip.files).filter(
    (name) => !zip.files[name].dir && !name.startsWith("__MACOSX/")
  );
  if (allEntries.length === 0) {
    throw new Error(`ZIP archive "${fileName}" contains no files.`);
  }

  // Group potential Shapefile layers by path stem (directory/layername)
  const shpGroups = new Map<
    string,
    { shp?: string; shx?: string; dbf?: string; prj?: string; cpg?: string; layerName: string }
  >();
  const otherEntries: string[] = [];

  for (const entryPath of allEntries) {
    const m = entryPath.match(/^(.*)\.(shp|shx|dbf|prj|cpg)$/i);
    if (m) {
      const stem = m[1];
      const extKey = m[2].toLowerCase() as "shp" | "shx" | "dbf" | "prj" | "cpg";
      const existing = shpGroups.get(stem) || {
        layerName: stem.split("/").pop() || stem,
      };
      existing[extKey] = entryPath;
      shpGroups.set(stem, existing);
    } else {
      otherEntries.push(entryPath);
    }
  }

  const sections: string[] = [`[Document: ${fileName}]`];
  const warnings: string[] = [];
  const topics: string[] = [];
  let hasShapefile = false;

  for (const [, grp] of shpGroups) {
    if (!grp.shp && !grp.dbf) continue;
    hasShapefile = true;
    topics.push(grp.layerName);

    const presentComponents = [grp.shp, grp.shx, grp.dbf, grp.prj, grp.cpg]
      .filter((p): p is string => Boolean(p))
      .map((p) => p.split("/").pop() || p);

    if (grp.shp && (!grp.shx || !grp.dbf)) {
      const missing: string[] = [];
      if (!grp.shx) missing.push(".shx");
      if (!grp.dbf) missing.push(".dbf");
      warnings.push(`Layer "${grp.layerName}" is missing optional/companion ${missing.join(", ")} file(s).`);
    }

    const shpData = grp.shp
      ? parseShpBytes(new Uint8Array(await zip.file(grp.shp)!.async("arraybuffer")), grp.shp)
      : null;

    let encoding = "utf-8";
    if (grp.cpg) {
      const cpgTxt = (await zip.file(grp.cpg)?.async("string").catch(() => ""))?.trim();
      if (cpgTxt) encoding = cpgTxt;
    }

    const dbfData = grp.dbf
      ? parseDbfBytes(new Uint8Array(await zip.file(grp.dbf)!.async("arraybuffer")), grp.dbf, encoding)
      : null;

    const prjResult = grp.prj
      ? (() => {
          return zip.file(grp.prj!)!.async("string").then((txt) => {
            try {
              return extractPrjText(txt, grp.prj!);
            } catch {
              return null;
            }
          });
        })()
      : Promise.resolve(null);
    const parsedPrj = await prjResult;

    sections.push(`[Format: ESRI Shapefile Bundle (ZIP)]`);
    sections.push(`[Layer: ${grp.layerName}]`);
    sections.push(`[Bundle Components: ${presentComponents.join(", ")}]`);
    if (parsedPrj) {
      const crsLine = parsedPrj.structuredText.match(/\[CRS Name:\s*([^\]]+)\]/)?.[1];
      const authLine = parsedPrj.structuredText.match(/\[Authority Code:\s*([^\]]+)\]/)?.[1];
      sections.push(`[CRS: ${crsLine || "Declared"}${authLine ? ` (${authLine})` : ""}]`);
    } else {
      sections.push(`[CRS: Not specified (.prj missing)]`);
    }
    if (shpData) {
      sections.push(`[Feature Type: ${shpData.shapeTypeName}]`);
      sections.push(`[Total Features: ${shpData.totalFeatures}]`);
      sections.push(
        `[Bounding Box: ${shpData.bbox.xmin.toFixed(5)}, ${shpData.bbox.ymin.toFixed(5)}, ${shpData.bbox.xmax.toFixed(5)}, ${shpData.bbox.ymax.toFixed(5)}]`
      );
    }
    if (dbfData) {
      sections.push(
        `[Attribute Fields: ${dbfData.fields.map((f) => `${f.name} (${f.type})`).join(", ")}]`
      );
      if (dbfData.rows.length > 0) {
        sections.push(`[Attribute Table Sample]`);
        sections.push(
          formatMarkdownTable(
            dbfData.fields.map((f) => f.name),
            dbfData.rows,
            120
          )
        );
      }
    }
    if (shpData && shpData.samples.length > 0) {
      sections.push(`[Features]`);
      const maxCombine = Math.min(shpData.samples.length, 100);
      for (let i = 0; i < maxCombine; i++) {
        const s = shpData.samples[i];
        const attrMap: Record<string, string> = {};
        if (dbfData && dbfData.rows[i]) {
          dbfData.fields.forEach((f, fIdx) => {
            attrMap[f.name] = dbfData.rows[i][fIdx] || "";
          });
        }
        sections.push(
          `[Layer: ${grp.layerName}] [Feature Type: ${s.shapeTypeName}] #${s.recordNumber}${Object.keys(attrMap).length ? ` Properties: ${JSON.stringify(attrMap)}` : ""} | ${s.sampleCoords || ""}`.trim()
        );
      }
    }
    sections.push("");
  }

  // Also parse any supported non-shapefile files inside the ZIP (GeoJSON, KML, GPX, GML, CSV, etc.)
  const supportedInZip = otherEntries.filter((p) => {
    const e = getExtension(p);
    return e && e !== ".zip" && SUPPORTED_DOCUMENT_EXTENSIONS.includes(e) && !(IMAGE_EXTENSIONS as readonly string[]).includes(e) && e !== ".pdf";
  });

  for (const entryPath of supportedInZip.slice(0, 8)) {
    const entryBuf = await zip.file(entryPath)!.async("arraybuffer");
    const subFile = new File([entryBuf], entryPath.split("/").pop() || entryPath, {
      type: inferMimeTypeFromFileName(entryPath),
    });
    try {
      const subRes = await extractStructuredDocumentFromFile(subFile);
      sections.push(subRes.structuredText);
      sections.push("");
      topics.push(subFile.name);
    } catch (err) {
      warnings.push(
        `Skipped "${entryPath}": ${err instanceof Error ? err.message : "Unreadable entry."}`
      );
    }
  }

  if (!hasShapefile && supportedInZip.length === 0) {
    throw new Error(
      `ZIP archive "${fileName}" does not contain a Shapefile bundle (.shp/.shx/.dbf/.prj) or supported text/GIS/Office documents.`
    );
  }

  const clamped = clampExtractedText(sections.join("\n"));
  return {
    success: true,
    fileName,
    extension: ".zip",
    mimeType: "application/zip",
    category: hasShapefile ? "gis" : "structured_data",
    structuredText: clamped.text,
    summary: buildSummaryFromStructuredText(
      hasShapefile
        ? `Shapefile Bundle ${fileName}: layer(s) ${topics.join(", ")}`
        : `ZIP Archive ${fileName}: ${supportedInZip.length} extracted file(s)`
    ),
    suggestedSubject: hasShapefile ? "GIS" : undefined,
    suggestedTopics: topics.slice(0, 12),
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}

// ============================================================================
// UNIFIED EXTRACTION ENTRY POINT
// ============================================================================

export async function extractStructuredDocumentFromFile(
  file: File
): Promise<StructuredExtractionResult> {
  const validation = validateDocumentFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || `Invalid or unsupported file "${file.name}".`);
  }

  const { extension: ext, mimeType, category } = validation;
  const fileName = file.name.trim() || "Document";

  if (category === "image") {
    return {
      success: true,
      fileName,
      extension: ext,
      mimeType,
      category: "image",
      structuredText: "",
      summary: `Image: ${fileName}`,
      requiresRemoteOcr: true,
    };
  }

  if (category === "pdf") {
    await validatePdfHeader(file, fileName);
    return {
      success: true,
      fileName,
      extension: ".pdf",
      mimeType: "application/pdf",
      category: "pdf",
      structuredText: "",
      summary: `PDF Document: ${fileName}`,
      requiresRemoteOcr: true,
    };
  }

  // Binary Office & Binary GIS containers
  if (ext === ".xlsx" || ext === ".xls") {
    const buffer = await file.arrayBuffer();
    return extractXlsxBuffer(buffer, fileName, ext);
  }
  if (ext === ".pptx") {
    const buffer = await file.arrayBuffer();
    return extractPptxBuffer(buffer, fileName);
  }
  if (ext === ".docx" || ext === ".doc") {
    const buffer = await file.arrayBuffer();
    return extractDocxBuffer(buffer, fileName, ext);
  }
  if (ext === ".kmz") {
    const buffer = await file.arrayBuffer();
    return extractKmzBuffer(buffer, fileName);
  }
  if (ext === ".dbf") {
    const buffer = await file.arrayBuffer();
    return extractDbfBuffer(buffer, fileName);
  }
  if (ext === ".shp") {
    const buffer = await file.arrayBuffer();
    return extractShpBuffer(buffer, fileName);
  }
  if (ext === ".zip") {
    const buffer = await file.arrayBuffer();
    return extractZipArchiveBuffer(buffer, fileName);
  }

  // Text-based DB, Programming, GIS XML/JSON, Markdown, CSV
  const readSlice = file.size > MAX_TEXT_PARSE_BYTES ? file.slice(0, MAX_TEXT_PARSE_BYTES) : file;
  const rawBytes = new Uint8Array(await readSlice.arrayBuffer());
  const rawText = readUtf8Safe(rawBytes, `File "${fileName}"`);

  if (ext === ".sql") {
    return extractSqlText(rawText, fileName);
  }
  if (category === "programming_code") {
    return extractProgrammingCodeText(rawText, fileName, ext);
  }
  if (ext === ".geojson") {
    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      throw new Error(
        `Invalid GeoJSON syntax in "${fileName}": ${err instanceof Error ? err.message : "Parse error."}`
      );
    }
    return extractGeoJsonObject(parsed, fileName, ".geojson");
  }
  if (ext === ".kml") {
    return extractKmlText(rawText, fileName, ".kml");
  }
  if (ext === ".gpx") {
    return extractGpxText(rawText, fileName);
  }
  if (ext === ".gml") {
    return extractGmlText(rawText, fileName);
  }
  if (ext === ".prj") {
    return extractPrjText(rawText, fileName);
  }

  return extractStructuredTextOrData(rawText, fileName, ext || ".txt");
}

export async function extractTextFromFile(file: File): Promise<string> {
  const result = await extractStructuredDocumentFromFile(file);
  return result.structuredText;
}

// ============================================================================
// EXISTING DOCUMENT GENERATION HELPERS (PRESERVED INTACT)
// ============================================================================

export async function generateDocument(title: string, content: string, format: 'pdf' | 'docx' | 'txt'): Promise<string> {
  if (format === 'pdf') {
    return generatePdfBlobUrl(title, content);
  } else if (format === 'docx') {
    return generateDocxBlobUrl(title, content);
  } else {
    const cleanTxt = cleanMarkdownForTxt(content);
    const blob = new Blob([cleanTxt], { type: 'text/plain;charset=utf-8' });
    return URL.createObjectURL(blob);
  }
}

export function cleanMarkdownForTxt(text: string): string {
  if (!text) return "";
  return text
    .replace(/```[\s\S]*?```/g, (match) => {
      const raw = match.replace(/```[a-z]*\n?/g, '').replace(/```/g, '');
      return cleanCodeSnippet(raw);
    })
    .replace(/`([^`]+)`/g, '$1')
    .replace(/#{1,6}\s+/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim();
}

/**
 * Rigorously sanitizes text for jsPDF WinAnsi (Helvetica) rendering to eliminate corrupted characters
 */
export function sanitizeTextForPdf(text: string): string {
  if (!text) return "";
  return text
    .replace(/[‘’`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')
    .replace(/[\u2600-\u27BF\u1F300-\u1F9FF\u1F600-\u1F64F\u1F680-\u1F6FF]/g, '')
    .replace(/[^\x00-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Rigorously cleans code snippets from any leaked HTML inline styles, spans, or color tags
 */
export function cleanCodeSnippet(code: string): string {
  if (!code) return "";
  return code
    .replace(/<[^>]*>/g, '')
    .replace(/style="[^"]*"/gi, '')
    .replace(/color:\s*#[a-fA-F0-9]+;?/gi, '')
    .replace(/font-weight:\s*bold;?/gi, '')
    .replace(/font-style:\s*italic;?/gi, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function highlightCodeToHtml(code: string): string {
  if (!code) return "";
  const lines = code.split('\n');
  
  return lines.map(line => {
    const matchSpaces = line.match(/^ */);
    const spacesCount = matchSpaces ? matchSpaces[0].length : 0;
    const spacesHtml = '&nbsp;'.repeat(spacesCount);
    const trimmed = line.trim();
    if (!trimmed) return '<br/>';

    const safeText = trimmed
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    if (safeText.startsWith('//') || safeText.startsWith('/*')) {
      return spacesHtml + `<span style="color: #6a9955; font-style: italic;">${safeText}</span>`;
    }

    const highlighted = safeText
      .replace(/(&quot;[^&]*&quot;|"[^"]*"|'[^']*')/g, '<span style="color: #ce9178;">$1</span>')
      .replace(/\b(int|double|float|char|void|return|using|namespace|if|else|for|while|include|define|class|struct|const|static|public|private|new|this|true|false)\b/g, '<span style="color: #569cd6; font-weight: bold;">$1</span>')
      .replace(/\b(cout|cin|main|endl|printf|scanf|std|string|vector|console|log)\b/g, '<span style="color: #4ec9b0;">$1</span>')
      .replace(/\b(\d+)\b/g, '<span style="color: #b5cea8;">$1</span>');

    return spacesHtml + highlighted;
  }).join('<br/>');
}

function parseMarkdownBlocks(content: string) {
  const blocks: Array<{ type: 'text' | 'code' | 'table'; content: string; language?: string; tableData?: { headers: string[]; rows: string[][] } }> = [];
  
  const lines = content.split('\n');
  let i = 0;
  let currentText: string[] = [];

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim().startsWith('```')) {
      if (currentText.length > 0) {
        blocks.push({ type: 'text', content: currentText.join('\n') });
        currentText = [];
      }
      const lang = line.trim().replace('```', '');
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      const rawCode = codeLines.join('\n');
      const cleanedCode = cleanCodeSnippet(rawCode);
      blocks.push({ type: 'code', content: cleanedCode, language: lang || 'text' });
      i++;
      continue;
    }

    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      if (currentText.length > 0) {
        blocks.push({ type: 'text', content: currentText.join('\n') });
        currentText = [];
      }
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        tableLines.push(lines[i]);
        i++;
      }

      if (tableLines.length >= 2) {
        const parseRow = (rowStr: string) => 
          rowStr.split('|').map(c => c.trim()).filter((_, idx, arr) => idx > 0 && idx < arr.length - 1);
        
        const headers = parseRow(tableLines[0]);
        let startIndex = 1;
        if (tableLines[1].includes('---')) {
          startIndex = 2;
        }
        const rows: string[][] = [];
        for (let r = startIndex; r < tableLines.length; r++) {
          rows.push(parseRow(tableLines[r]));
        }
        blocks.push({ type: 'table', content: '', tableData: { headers, rows } });
      }
      continue;
    }

    currentText.push(line);
    i++;
  }

  if (currentText.length > 0) {
    blocks.push({ type: 'text', content: currentText.join('\n') });
  }

  return blocks;
}

export function generatePdfBlobUrl(title: string, content: string): string {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  
  let cursorY = 20;
  const pageWidth = 210;
  const margin = 14;
  const usableWidth = pageWidth - (margin * 2);

  const safeTitle = sanitizeTextForPdf(title || "Professional Document");
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text(safeTitle, margin, cursorY);
  cursorY += 8;

  doc.setDrawColor(0, 86, 179);
  doc.setLineWidth(0.6);
  doc.line(margin, cursorY, pageWidth - margin, cursorY);
  cursorY += 10;

  const blocks = parseMarkdownBlocks(content);

  for (const block of blocks) {
    if (cursorY > 265) {
      doc.addPage();
      cursorY = 20;
    }

    if (block.type === 'text') {
      const textLines = block.content.split('\n');
      for (const rawLine of textLines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          cursorY += 3;
          continue;
        }

        if (cursorY > 275) {
          doc.addPage();
          cursorY = 20;
        }

        const isHeading1 = trimmed.startsWith('# ');
        const isHeading2 = trimmed.startsWith('## ');
        const isHeading3 = trimmed.startsWith('### ');
        const isBullet = trimmed.startsWith('* ') || trimmed.startsWith('- ');
        const isHr = trimmed === '---' || trimmed === '___';

        if (isHr) {
          doc.setDrawColor(203, 213, 225);
          doc.setLineWidth(0.4);
          doc.line(margin, cursorY + 2, margin + usableWidth, cursorY + 2);
          cursorY += 8;
          continue;
        }

        let cleanLine = trimmed;
        if (isHeading1) cleanLine = trimmed.replace(/^#\s+/, '');
        else if (isHeading2) cleanLine = trimmed.replace(/^##\s+/, '');
        else if (isHeading3) cleanLine = trimmed.replace(/^###\s+/, '');
        else if (isBullet) cleanLine = '• ' + trimmed.replace(/^[\*\-]\s+/, '');

        cleanLine = cleanLine
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/\*([^*]+)\*/g, '$1')
          .replace(/`([^`]+)`/g, '$1');

        cleanLine = sanitizeTextForPdf(cleanLine);
        if (!cleanLine) continue;

        if (isHeading1) {
          doc.setFont("helvetica", "bold");
          doc.setFontSize(14);
          doc.setTextColor(0, 86, 179);
          cursorY += 3;
        } else if (isHeading2) {
          doc.setFont("helvetica", "bold");
          doc.setFontSize(12);
          doc.setTextColor(15, 23, 42);
          cursorY += 2;
        } else if (isHeading3) {
          doc.setFont("helvetica", "bold");
          doc.setFontSize(11);
          doc.setTextColor(51, 65, 85);
          cursorY += 1;
        } else {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(10.5);
          doc.setTextColor(51, 65, 85);
        }

        const indent = isBullet ? margin + 6 : margin;
        const lineWidth = isBullet ? usableWidth - 6 : usableWidth;

        const splitLines = doc.splitTextToSize(cleanLine, lineWidth);
        for (const l of splitLines) {
          if (cursorY > 275) {
            doc.addPage();
            cursorY = 20;
          }
          doc.text(l, indent, cursorY);
          cursorY += 5.5;
        }

        if (isHeading1 || isHeading2 || isHeading3) {
          cursorY += 3;
        }
      }
      cursorY += 4;
    } else if (block.type === 'code') {
      const rawCode = cleanCodeSnippet(block.content);
      const codeLines = rawCode.split('\n');
      const boxHeight = Math.max(15, (codeLines.length * 5) + 12);

      if (cursorY + boxHeight > 275) {
        doc.addPage();
        cursorY = 20;
      }

      doc.setFillColor(30, 30, 30);
      doc.roundedRect(margin, cursorY, usableWidth, boxHeight, 2, 2, 'F');

      doc.setFont("courier", "bold");
      doc.setFontSize(8);
      doc.setTextColor(133, 133, 133);
      doc.text((block.language || 'code').toUpperCase(), margin + 4, cursorY + 5);

      doc.setFont("courier", "normal");
      doc.setFontSize(9);
      doc.setTextColor(212, 212, 212);

      let codeY = cursorY + 11;
      for (const cline of codeLines) {
        const safeCode = sanitizeTextForPdf(cline);
        if (codeY < cursorY + boxHeight - 3) {
          doc.text(safeCode.substring(0, 100), margin + 4, codeY);
        }
        codeY += 5;
      }

      cursorY += boxHeight + 8;
    } else if (block.type === 'table' && block.tableData) {
      if (cursorY > 230) {
        doc.addPage();
        cursorY = 20;
      }

      const safeHeaders = block.tableData.headers.map(h => sanitizeTextForPdf(h));
      const safeRows = block.tableData.rows.map(row => row.map(cell => sanitizeTextForPdf(cell)));

      (doc as any).autoTable({
        startY: cursorY,
        head: [safeHeaders],
        body: safeRows,
        theme: 'grid',
        headStyles: {
          fillColor: [0, 86, 179],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 10,
        },
        bodyStyles: {
          textColor: [51, 65, 85],
          fontSize: 9.5,
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        margin: { left: margin, right: margin },
      });

      cursorY = (doc as any).lastAutoTable.finalY + 10;
    }
  }

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`Generated by Izi AI Assistant • Page ${i} of ${pageCount}`, margin, 290);
  }

  const pdfOutput = doc.output('blob');
  return URL.createObjectURL(pdfOutput);
}

export function generateDocxBlobUrl(title: string, content: string): string {
  const blocks = parseMarkdownBlocks(content);
  let formattedHtml = '';

  for (const block of blocks) {
    if (block.type === 'text') {
      const textLines = block.content.split('\n');
      for (const rawLine of textLines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          formattedHtml += '<br/>';
          continue;
        }

        const isHeading1 = trimmed.startsWith('# ');
        const isHeading2 = trimmed.startsWith('## ');
        const isHeading3 = trimmed.startsWith('### ');
        const isBullet = trimmed.startsWith('* ') || trimmed.startsWith('- ');
        const isHr = trimmed === '---' || trimmed === '___';

        if (isHr) {
          formattedHtml += '<hr style="border: none; border-top: 1px solid #cbd5e1; margin: 16px 0;"/>';
          continue;
        }

        let cleanLine = trimmed;
        if (isHeading1) cleanLine = trimmed.replace(/^#\s+/, '');
        else if (isHeading2) cleanLine = trimmed.replace(/^##\s+/, '');
        else if (isHeading3) cleanLine = trimmed.replace(/^###\s+/, '');
        else if (isBullet) cleanLine = trimmed.replace(/^[\*\-]\s+/, '');

        cleanLine = cleanLine
          .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
          .replace(/\*([^*]+)\*/g, '<em>$1</em>')
          .replace(/`([^`]+)`/g, '<code style="background: #f1f5f9; padding: 2px 4px; border-radius: 4px; font-family: monospace;">$1</code>');

        if (isHeading1) {
          formattedHtml += `<h1 style="color: #0056b3; font-size: 20px; margin-top: 20px; margin-bottom: 10px; font-weight: bold; border-bottom: 2px solid #0056b3; padding-bottom: 4px;">${cleanLine}</h1>`;
        } else if (isHeading2) {
          formattedHtml += `<h2 style="color: #0f172a; font-size: 16px; margin-top: 18px; margin-bottom: 8px; font-weight: bold;">${cleanLine}</h2>`;
        } else if (isHeading3) {
          formattedHtml += `<h3 style="color: #334155; font-size: 14px; margin-top: 14px; margin-bottom: 6px; font-weight: bold;">${cleanLine}</h3>`;
        } else if (isBullet) {
          formattedHtml += `<li style="margin-left: 20px; margin-bottom: 4px; font-size: 14px;">${cleanLine}</li>`;
        } else {
          formattedHtml += `<p style="margin-bottom: 10px; font-size: 14px; line-height: 1.6;">${cleanLine}</p>`;
        }
      }
    } else if (block.type === 'code') {
      const rawCode = cleanCodeSnippet(block.content);
      const highlightedHtml = highlightCodeToHtml(rawCode);

      formattedHtml += `
        <div style="background: #1e1e1e; color: #d4d4d4; padding: 14px 16px; font-family: 'Consolas', 'Courier New', monospace; font-size: 13px; border-radius: 6px; margin: 16px 0; border: 1px solid #333333; line-height: 1.5; white-space: pre-wrap;">
          <div style="font-size: 10px; color: #858585; text-transform: uppercase; margin-bottom: 8px; letter-spacing: 0.5px; border-bottom: 1px solid #333333; padding-bottom: 4px; font-weight: bold;">${block.language || 'code'}</div>
          <div>${highlightedHtml}</div>
        </div>
      `;
    } else if (block.type === 'table' && block.tableData) {
      const { headers, rows } = block.tableData;
      let tableHtml = `<table><thead><tr>`;
      for (const h of headers) {
        tableHtml += `<th>${h}</th>`;
      }
      tableHtml += `</tr></thead><tbody>`;
      for (const row of rows) {
        tableHtml += `<tr>`;
        for (const cell of row) {
          tableHtml += `<td>${cell}</td>`;
        }
        tableHtml += `</tr>`;
      }
      tableHtml += `</tbody></table>`;
      formattedHtml += tableHtml;
    }
  }

  const htmlContent = `
    <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
    <head><meta charset="utf-8"><title>${title}</title><style>
      body { font-family: 'Calibri', Arial, sans-serif; line-height: 1.6; color: #334155; margin: 40px; }
      h1 { color: #0056b3; border-bottom: 2px solid #0056b3; padding-bottom: 8px; font-size: 24px; margin-bottom: 20px; }
      h2 { color: #0f172a; font-size: 18px; margin-top: 18px; margin-bottom: 8px; font-weight: bold; }
      h3 { color: #334155; font-size: 15px; margin-top: 14px; margin-bottom: 6px; font-weight: bold; }
      p { margin-bottom: 12px; font-size: 14px; }
      ul, li { margin-bottom: 4px; font-size: 14px; }
      table { width: 100%; border-collapse: collapse; margin: 16px 0; }
      th, td { border: 1px solid #cbd5e1; padding: 8px 12px; font-size: 13px; text-align: left; }
      th { background-color: #0056b3; color: #ffffff; font-weight: bold; }
      tr:nth-child(even) { background-color: #f8fafc; }
      .footer { margin-top: 40px; font-size: 10px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 10px; }
    </style></head>
    <body>
      <h1>${title || "Professional Document"}</h1>
      <div>${formattedHtml}</div>
      <div class="footer">Generated by Izi AI Assistant</div>
    </body>
    </html>
  `;
  const blob = new Blob(['\ufeff' + htmlContent], {
    type: 'application/msword'
  });
  return URL.createObjectURL(blob);
}
