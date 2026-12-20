import type { DocumentIntent, ReadDocumentResult } from './documentTypes';

export interface DocumentAnalysisContext {
  promptBlock: string;
  sourceFiles: string[];
  warnings: string[];
  hasScannedPdf: boolean;
  totalChars: number;
}

export function buildDocumentAnalysisContext(
  documents: ReadDocumentResult[],
  intent: DocumentIntent,
  requestedLanguage: 'rw' | 'en' | 'fr'
): DocumentAnalysisContext {
  const successful = documents.filter((d) => d.success);
  const failed = documents.filter((d) => !d.success);
  const warnings: string[] = [];
  let hasScannedPdf = false;

  const langRule =
    requestedLanguage === 'rw'
      ? 'Respond in clear Kinyarwanda (keep exact source quotes/numbers accurate).'
      : requestedLanguage === 'fr'
        ? 'Respond in clear French (keep exact source quotes/numbers accurate).'
        : 'Respond in clear English (keep exact source quotes/numbers accurate).';

  const modeInstruction = (() => {
    switch (intent) {
      case 'READ_DOCUMENT':
        return 'TASK: Read and present the actual contents accurately with page/slide/sheet citations. Do NOT create or suggest downloading a new file.';
      case 'SUMMARIZE_DOCUMENT':
        return 'TASK: Provide a concise, structured summary in chat citing page/slide/sheet numbers where facts appear. Do NOT create a new downloadable file.';
      case 'EXTRACT_INFORMATION':
        return 'TASK: Extract the exact requested items (questions, tables, dates, names, numbers, references) verbatim where appropriate, labeled by page/slide/sheet. Do NOT invent missing entries or create a new file.';
      case 'ANALYZE_DOCUMENT':
      default:
        return 'TASK: Analyze and explain the document accurately based strictly on its extracted contents. Clearly distinguish facts from the document vs. your additional commentary. Do NOT create a new file unless explicitly asked.';
    }
  })();

  const sections: string[] = [
    `[DOCUMENT INTELLIGENCE — ${intent}]`,
    modeInstruction,
    langRule,
    'STRICT GROUNDING RULES:',
    '- Answer ONLY using facts extracted from the source document(s) below.',
    '- Cite page numbers (`Page X`), slide numbers (`Slide X`), worksheet names (`Sheet: X`), or sections whenever possible.',
    '- If requested information is NOT present in the source document, state that honestly — NEVER fabricate facts or pretend they came from the document.',
  ];

  let totalChars = 0;
  for (const doc of successful) {
    if (doc.requiresOcr) hasScannedPdf = true;
    warnings.push(...doc.warnings);
    const trimmedText = doc.fullText.slice(0, Math.floor(110_000 / Math.max(1, successful.length)));
    totalChars += trimmedText.length;
    sections.push(
      `\n=== SOURCE FILE: ${doc.fileName} (${doc.format.toUpperCase()} · ${doc.countLabel}) ===`,
      doc.warnings.length > 0 ? `[Extraction Warnings: ${doc.warnings.join(' | ')}]` : '',
      trimmedText
    );
  }

  for (const bad of failed) {
    warnings.push(`${bad.fileName}: ${bad.error || 'Failed to read.'}`);
    sections.push(`\n=== UNREADABLE SOURCE FILE: ${bad.fileName} ===\nError: ${bad.error || 'Unable to parse.'}`);
  }

  return {
    promptBlock: sections.filter(Boolean).join('\n'),
    sourceFiles: successful.map((d) => d.fileName),
    warnings,
    hasScannedPdf,
    totalChars,
  };
}
