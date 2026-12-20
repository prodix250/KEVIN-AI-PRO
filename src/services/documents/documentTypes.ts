export type DocumentIntent =
  | 'READ_DOCUMENT'
  | 'ANALYZE_DOCUMENT'
  | 'SUMMARIZE_DOCUMENT'
  | 'EXTRACT_INFORMATION'
  | 'CREATE_DOCUMENT'
  | 'EDIT_DOCUMENT'
  | 'CONVERT_DOCUMENT'
  | 'CREATE_FROM_SOURCE_DOCUMENT'
  | 'AMBIGUOUS_DOCUMENT_REQUEST'
  | 'NONE';

export type DocumentOutputFormat = 'pdf' | 'docx' | 'pptx' | 'xlsx' | 'txt' | 'md';

export type DocumentTemplateId =
  | 'academic_assignment'
  | 'academic_report'
  | 'business_report'
  | 'research_paper'
  | 'technical_documentation'
  | 'project_proposal'
  | 'business_plan'
  | 'meeting_minutes'
  | 'professional_letter'
  | 'study_notes'
  | 'modern_minimalist'
  | 'corporate_report'
  | 'financial_report'
  | 'formal_institutional'
  | 'educational_guide'
  | 'general_document'
  | 'resume_cv'
  | 'business_presentation'
  | 'educational_presentation'
  | 'financial_spreadsheet';

export type DocumentLengthPreference = 'one_page' | 'short' | 'standard' | 'detailed';

export interface DocumentTable {
  caption?: string;
  headers: string[];
  rows: string[][];
}

export interface DocumentSection {
  heading: string;
  level?: 1 | 2 | 3;
  paragraphs?: string[];
  bullets?: string[];
  numbered?: string[];
  callout?: string;
  tables?: DocumentTable[];
  pageBreakBefore?: boolean;
}

export interface PresentationChartSeries {
  name: string;
  labels: string[];
  values: number[];
}

export interface PresentationSlide {
  title: string;
  subtitle?: string;
  layout?: 'title' | 'bullets' | 'two_column' | 'table' | 'chart' | 'summary';
  bullets?: string[];
  rightBullets?: string[];
  table?: DocumentTable;
  chart?: {
    type: 'bar' | 'line' | 'pie';
    title?: string;
    series: PresentationChartSeries[];
  };
  speakerNotes?: string;
}

export interface SpreadsheetFormulaCell {
  cell: string; // e.g. "B10"
  formula: string; // e.g. "=SUM(B2:B9)"
  numberFormat?: string;
}

export interface SpreadsheetSheet {
  name: string;
  title?: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null>>;
  columnWidths?: number[];
  formulas?: SpreadsheetFormulaCell[];
  numberFormats?: Record<number, string>; // column index -> Excel format e.g. "$#,##0.00"
  includeTotalsRow?: boolean;
}

export interface StructuredDocumentSpec {
  title: string;
  subtitle?: string;
  author?: string;
  organization?: string;
  date?: string;
  language: string;
  templateId: DocumentTemplateId;
  executiveSummary?: string;
  lengthPreference?: DocumentLengthPreference;
  includeCoverPage?: boolean;
  includeTableOfContents?: boolean;
  sections: DocumentSection[];
  slides?: PresentationSlide[];
  sheets?: SpreadsheetSheet[];
  references?: string[];
  limitationNotes?: string[];
  changeSummary?: string[];
}

export type DocumentOperationCategory =
  | 'CREATE'
  | 'READ_ANALYZE'
  | 'EDIT_CONVERT'
  | 'NORMAL_CHAT'
  | 'AMBIGUOUS';

export interface DocumentIntentContextMessage {
  sender: 'user' | 'assistant';
  text: string;
  documentName?: string;
  generatedFormat?: DocumentOutputFormat;
}

export interface DocumentIntentAttachmentInfo {
  name: string;
  mimeType?: string;
  extension?: string;
  sizeBytes?: number;
}

export interface DocumentIntentClassification {
  intent: DocumentIntent;
  operationCategory?: DocumentOperationCategory;
  confidence: number;
  targetFormat?: DocumentOutputFormat;
  targetFormats?: DocumentOutputFormat[];
  sourceFormat?: DocumentOutputFormat;
  templateId?: DocumentTemplateId;
  lengthPreference?: DocumentLengthPreference;
  requestedCoverPage?: boolean;
  requestedToc?: boolean;
  stylePreference?: string;
  requestedLanguage: 'rw' | 'en' | 'fr';
  usesUploadedSources: boolean;
  shouldGenerateFile: boolean;
  exportsPreviousResponse?: boolean;
  clarificationQuestion?: string;
  resolvedTopic?: string;
  classificationSource?: 'deterministic' | 'hybrid_llm' | 'deterministic_fallback';
  reason: string;
}

export interface DocumentLayoutMetrics {
  templateId?: DocumentTemplateId;
  blankPages: number[];
  sparsePages: number[];
  overflowPages: number[];
  orphanHeadingPages: number[];
  missingSections: string[];
  pageNumberMismatch: boolean;
  contentCoverageRatio?: number;
  pageTextLengths: number[];
  pageFillRatios: number[];
}

export interface DocumentValidationReport {
  valid: boolean;
  format: DocumentOutputFormat;
  fileSizeBytes: number;
  pageOrSlideOrSheetCount?: number;
  extractedPreviewChars?: number;
  layoutMetrics?: DocumentLayoutMetrics;
  errors: string[];
  warnings: string[];
}

export type DocumentStorageProvider =
  | 'server_disk'
  | 'firebase_storage'
  | 'firestore_chunks'
  | 'indexeddb';

export interface GeneratedDocumentArtifact {
  id: string;
  downloadToken: string;
  fileName: string;
  format: DocumentOutputFormat;
  mimeType: string;
  sizeBytes: number;
  sizeLabel: string;
  downloadUrl: string;
  previewUrl?: string;
  title: string;
  subtitle?: string;
  templateId: DocumentTemplateId;
  templateName: string;
  operation: DocumentIntent;
  language: string;
  pageOrSlideOrSheetCount?: number;
  validation: DocumentValidationReport;
  previewSummary: string;
  outline: string[];
  changeSummary?: string[];
  warnings?: string[];
  createdAt: string;
  expiresAt?: string | null;
  sourceFiles?: string[];
  storageProvider?: DocumentStorageProvider;
  storagePath?: string;
  sha256?: string;
  ownerUid?: string | null;
  chatId?: string | null;
  messageId?: string | null;
}

export function getGeneratedDocumentUnitLabel(
  format: DocumentOutputFormat,
  count?: number
): string {
  const plural = count !== 1;
  switch (format) {
    case 'pptx':
      return plural ? 'slides' : 'slide';
    case 'xlsx':
      return plural ? 'sheets' : 'sheet';
    case 'txt':
    case 'md':
      return plural ? 'lines' : 'line';
    default:
      return plural ? 'pages' : 'page';
  }
}

export function getMessageGeneratedDocuments(msg: {
  generatedDocument?: GeneratedDocumentArtifact;
  generatedDocuments?: GeneratedDocumentArtifact[];
}): GeneratedDocumentArtifact[] {
  const merged: GeneratedDocumentArtifact[] = [];
  const seen = new Set<string>();
  const add = (item?: GeneratedDocumentArtifact) => {
    if (!item || typeof item !== 'object' || !item.id || !item.fileName) return;
    if (seen.has(item.id)) return;
    seen.add(item.id);
    merged.push(item);
  };
  if (Array.isArray(msg.generatedDocuments)) {
    for (const item of msg.generatedDocuments) add(item);
  }
  add(msg.generatedDocument);
  return merged;
}

export interface ReadDocumentSection {
  label: string; // e.g. "Page 1", "Slide 2", "Sheet: Revenue", "Section: Intro"
  heading?: string;
  text: string;
  tables?: DocumentTable[];
  speakerNotes?: string;
  formulas?: Array<{ cell: string; formula: string; value: string }>;
}

export interface ReadDocumentResult {
  success: boolean;
  fileName: string;
  extension: string;
  format: DocumentOutputFormat | 'other';
  mimeType: string;
  sizeBytes: number;
  countLabel: string; // e.g. "12 pages"
  pageOrSlideOrSheetCount: number;
  fullText: string;
  sections: ReadDocumentSection[];
  headersAndFooters?: string[];
  isScannedOrImageOnly?: boolean;
  isPasswordProtected?: boolean;
  requiresOcr?: boolean;
  warnings: string[];
  error?: string;
}

export function formatBytesLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getMimeTypeForFormat(format: DocumentOutputFormat): string {
  switch (format) {
    case 'pdf':
      return 'application/pdf';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'pptx':
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'txt':
      return 'text/plain; charset=utf-8';
    case 'md':
      return 'text/markdown; charset=utf-8';
  }
}

export function sanitizeFileName(raw: string, format: DocumentOutputFormat): string {
  const base = String(raw || 'Izi_AI_Document')
    .replace(/\.[a-z0-9]{1,8}$/i, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 64);
  return `${base || 'Izi_AI_Document'}.${format}`;
}
