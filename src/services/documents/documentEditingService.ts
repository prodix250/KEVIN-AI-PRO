import { generateDocumentFile, type GeneratedBinaryResult } from './documentGenerationService';
import type { DocumentOutputFormat, ReadDocumentResult, StructuredDocumentSpec } from './documentTypes';

export function buildEditingPromptForSource(input: {
  source: ReadDocumentResult;
  userRequest: string;
  targetFormat: DocumentOutputFormat;
  language: 'rw' | 'en' | 'fr';
}): string {
  const langLabel = input.language === 'rw' ? 'Kinyarwanda' : input.language === 'fr' ? 'French' : 'English';
  return [
    `You are an expert document editor. Edit the source document below according to the user's request.`,
    `User edit request: "${input.userRequest}"`,
    `Target output format: ${input.targetFormat.toUpperCase()}`,
    `Language: preserve the document's language unless the user explicitly asks to translate (user message language: ${langLabel}).`,
    `CRITICAL EDITING RULES:`,
    `1. Preserve ALL unrelated content, facts, numbers, and sections from the original document verbatim.`,
    `2. Apply ONLY the requested edits (grammar fixes, added conclusion, renamed title, added table, improved formatting, etc.).`,
    `3. List every modification clearly in "changeSummary".`,
    `4. Never silently fabricate missing facts.`,
    `\n=== ORIGINAL DOCUMENT: ${input.source.fileName} (${input.source.countLabel}) ===`,
    input.source.fullText.slice(0, 95_000),
  ].join('\n');
}

export async function finalizeEditedDocument(input: {
  source: ReadDocumentResult;
  editedSpec: StructuredDocumentSpec;
  targetFormat: DocumentOutputFormat;
}): Promise<GeneratedBinaryResult> {
  const limitations = [...(input.editedSpec.limitationNotes || [])];
  if (input.source.format === 'pdf') {
    limitations.push(
      'PDF editing was performed via text/structure reconstruction into a new PDF/DOCX file rather than in-place binary glyph patching; original visual layout may differ slightly. Your original uploaded file remains untouched.'
    );
  } else {
    limitations.push('Edited copy saved as a new file without overwriting your original uploaded document.');
  }

  const finalSpec: StructuredDocumentSpec = {
    ...input.editedSpec,
    limitationNotes: Array.from(new Set(limitations)),
  };

  const baseName = input.source.fileName.replace(/\.[a-z0-9]+$/i, '');
  return generateDocumentFile(finalSpec, input.targetFormat, `${baseName}_edited`);
}
