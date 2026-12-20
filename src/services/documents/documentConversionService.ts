import { generateDocumentFile, type GeneratedBinaryResult } from './documentGenerationService';
import { selectTemplateForRequest } from './documentTemplates';
import type {
  DocumentOutputFormat,
  DocumentSection,
  PresentationSlide,
  ReadDocumentResult,
  SpreadsheetSheet,
  StructuredDocumentSpec,
} from './documentTypes';

export function buildSpecFromReadDocument(
  source: ReadDocumentResult,
  targetFormat: DocumentOutputFormat,
  language: string = 'en'
): StructuredDocumentSpec {
  const baseTitle = source.fileName.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim() || 'Converted Document';
  const template = selectTemplateForRequest(baseTitle, targetFormat, source.fullText.slice(0, 1400));

  const sections: DocumentSection[] = source.sections.map((sec) => {
    const rawLines = sec.text
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    const paragraphs: string[] = [];
    const bullets: string[] = [];
    for (const line of rawLines) {
      if (line.startsWith('|') && line.endsWith('|')) continue; // tables attached cleanly below
      if (/^[-*•]\s+/.test(line)) {
        bullets.push(line.replace(/^[-*•]\s+/, '').trim());
      } else {
        paragraphs.push(line.replace(/^#{1,3}\s+/, ''));
      }
    }
    return {
      heading: sec.heading || sec.label,
      level: 1,
      paragraphs: paragraphs.length > 0 ? paragraphs : undefined,
      bullets: bullets.length > 0 ? bullets : undefined,
      tables: sec.tables,
      callout: sec.speakerNotes ? `Speaker Notes: ${sec.speakerNotes}` : undefined,
    };
  });

  const slides: PresentationSlide[] | undefined =
    targetFormat === 'pptx'
      ? source.sections.slice(0, 24).map((sec) => ({
          title: sec.heading || sec.label,
          layout: sec.tables?.length ? 'table' : 'bullets',
          bullets: sec.text
            .split(/\n+/)
            .map((l) => l.replace(/^[-*•]\s+/, '').trim())
            .filter((l) => l && !l.startsWith('|'))
            .slice(0, 6),
          table: sec.tables?.[0],
          speakerNotes: sec.speakerNotes,
        }))
      : undefined;

  const sheets: SpreadsheetSheet[] | undefined =
    targetFormat === 'xlsx'
      ? (() => {
          const tableSheets: SpreadsheetSheet[] = [];
          for (const sec of source.sections) {
            for (const tbl of sec.tables || []) {
              tableSheets.push({
                name: (tbl.caption || sec.heading || sec.label).slice(0, 31),
                title: tbl.caption || sec.heading || sec.label,
                headers: tbl.headers,
                rows: tbl.rows,
                includeTotalsRow: true,
              });
            }
          }
          if (tableSheets.length > 0) return tableSheets;
          return [
            {
              name: 'Converted Content',
              title: baseTitle,
              headers: ['Section', 'Extracted Text'],
              rows: source.sections.map((s) => [s.label, s.text.slice(0, 3000)]),
            },
          ];
        })()
      : undefined;

  const limitationNotes: string[] = [
    `Converted from ${source.format.toUpperCase()} (${source.fileName}) to ${targetFormat.toUpperCase()} using structural content extraction.`,
  ];
  if (source.requiresOcr) {
    limitationNotes.push('Source PDF appeared scanned/image-only; visual pages could not be converted without OCR.');
  }
  if (source.format === 'pdf' && targetFormat === 'docx') {
    limitationNotes.push('Exact PDF visual coordinates, custom embedded fonts, and complex multi-column drawings may be simplified into editable Word layout.');
  }
  if (source.format === 'pptx' && targetFormat === 'pdf') {
    limitationNotes.push('Slide transitions, animations, and embedded video/audio are not carried into PDF.');
  }
  if (source.warnings.length > 0) {
    limitationNotes.push(...source.warnings);
  }

  return {
    title: baseTitle,
    subtitle: `Converted from ${source.fileName}`,
    language,
    templateId: template.id,
    includeCoverPage: targetFormat === 'txt' || targetFormat === 'md' ? false : undefined,
    includeTableOfContents: targetFormat === 'txt' || targetFormat === 'md' ? false : undefined,
    sections: sections.length > 0 ? sections : [{ heading: baseTitle, paragraphs: [source.fullText] }],
    slides,
    sheets,
    limitationNotes,
  };
}

export async function convertDocumentFile(input: {
  source: ReadDocumentResult;
  targetFormat: DocumentOutputFormat;
  language?: string;
}): Promise<GeneratedBinaryResult> {
  if (!input.source.success) {
    throw new Error(input.source.error || 'Cannot convert an unreadable source document.');
  }
  const spec = buildSpecFromReadDocument(input.source, input.targetFormat, input.language || 'en');
  const desiredBase = input.source.fileName.replace(/\.[a-z0-9]+$/i, '');
  return generateDocumentFile(spec, input.targetFormat, `${desiredBase}_converted`);
}
