import { GoogleGenAI, Type } from '@google/genai';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import * as XLSX from 'xlsx';
import { resolveApiEndpoint } from '../geminiService';
import { registerClientGeneratedDocument } from './documentDownloadService';
import {
  getActiveFirebaseIdToken,
  persistGeneratedDocumentDurably,
  persistGeneratedDocumentMetadataOnlyToCloud,
} from './durableDocumentClientService';
import { generateDocumentFile } from './documentGenerationService';
import {
  applyDeterministicIntentGuardrails,
  classifyDocumentIntent,
  shouldInvokeSemanticIntentClassifier,
} from './documentIntentService';
import {
  cleanDocumentFallbackTitle,
  sanitizeSpecAgainstLeakage,
} from './documentSanitizationService';
import { getDocumentTemplate, selectTemplateForRequest } from './documentTemplates';
import type {
  DocumentIntentAttachmentInfo,
  DocumentIntentClassification,
  DocumentIntentContextMessage,
  DocumentLengthPreference,
  DocumentOutputFormat,
  DocumentSection,
  DocumentTable,
  DocumentTemplateId,
  GeneratedDocumentArtifact,
  PresentationSlide,
  SpreadsheetSheet,
  StructuredDocumentSpec,
} from './documentTypes';

export interface ClientFallbackAttachmentInput {
  name: string;
  mimeType?: string;
  base64?: string;
  textContent?: string;
}

export interface ClientDocumentFallbackInput {
  message: string;
  intentInfo: DocumentIntentClassification;
  previousAssistantContent?: string;
  attachments?: ClientFallbackAttachmentInput[];
  customApiKeys?: string[];
  enableAiFallback?: boolean;
  ownerUid?: string | null;
  chatId?: string | null;
  messageId?: string | null;
}

export interface ClientDocumentFallbackResult {
  artifact: GeneratedDocumentArtifact;
  message: string;
  usedAi: boolean;
}

function createLocalDocumentId(): string {
  const bytes = new Uint8Array(12);
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
      return `doc_${Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')}`;
    }
  } catch {
    // Fallback below
  }
  let hex = '';
  while (hex.length < 24) {
    hex += Math.floor(Math.random() * 16).toString(16);
  }
  return `doc_${hex.slice(0, 24)}`;
}

function decodeBase64ToUint8Array(raw: string): Uint8Array | null {
  try {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;
    const commaIdx = trimmed.indexOf(',');
    const b64 = (trimmed.startsWith('data:') && commaIdx >= 0 ? trimmed.slice(commaIdx + 1) : trimmed).trim();
    if (!b64) return null;

    if (typeof atob === 'function') {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    return null;
  } catch {
    return null;
  }
}

function stripInlineMarkdown(text: string): string {
  return String(text || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeXmlEntities(xml: string): string {
  return String(xml || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function isMarkdownTableSeparator(line: string): boolean {
  const clean = line.trim().replace(/^\|/, '').replace(/\|$/, '').trim();
  if (!clean || !clean.includes('-')) return false;
  return clean.split('|').every((cell) => /^:?-{2,}:?$/.test(cell.trim()));
}

function parseMarkdownTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => stripInlineMarkdown(c));
}

export function buildSpecFromMarkdownContent(input: {
  markdown: string;
  fallbackTitle: string;
  language: 'rw' | 'en' | 'fr';
  templateId: DocumentTemplateId;
  targetFormat: DocumentOutputFormat;
  lengthPreference?: DocumentLengthPreference;
  requestedCoverPage?: boolean;
  requestedToc?: boolean;
}): StructuredDocumentSpec {
  const rawLines = String(input.markdown || '')
    .replace(/\r\n/g, '\n')
    .split('\n');

  let docTitle = input.fallbackTitle;
  const sections: DocumentSection[] = [];
  let current: DocumentSection = {
    heading: input.fallbackTitle,
    level: 1,
    paragraphs: [],
    bullets: [],
    numbered: [],
    tables: [],
  };
  let seenExplicitTitleHeading = false;

  const flushSection = () => {
    const hasContent =
      (current.paragraphs && current.paragraphs.length > 0) ||
      (current.bullets && current.bullets.length > 0) ||
      (current.numbered && current.numbered.length > 0) ||
      Boolean(current.callout) ||
      (current.tables && current.tables.length > 0);
    if (hasContent) {
      sections.push({
        heading: current.heading,
        level: current.level || 1,
        paragraphs: current.paragraphs?.length ? current.paragraphs : undefined,
        bullets: current.bullets?.length ? current.bullets : undefined,
        numbered: current.numbered?.length ? current.numbered : undefined,
        callout: current.callout,
        tables: current.tables?.length ? current.tables : undefined,
      });
    }
  };

  let paragraphBuffer: string[] = [];
  const flushParagraph = () => {
    if (paragraphBuffer.length > 0) {
      const joined = stripInlineMarkdown(paragraphBuffer.join(' '));
      if (joined) {
        current.paragraphs = current.paragraphs || [];
        current.paragraphs.push(joined);
      }
      paragraphBuffer = [];
    }
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      continue;
    }

    // Horizontal rules
    if (/^[-*_]{3,}$/.test(trimmed)) {
      flushParagraph();
      continue;
    }

    // Code fence blocks
    if (trimmed.startsWith('```')) {
      flushParagraph();
      const codeLines: string[] = [];
      i += 1;
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        codeLines.push(rawLines[i]);
        i += 1;
      }
      const codeText = codeLines.join('\n').trim();
      if (codeText) {
        current.paragraphs = current.paragraphs || [];
        current.paragraphs.push(codeText);
      }
      continue;
    }

    // Markdown pipe tables
    if (
      trimmed.includes('|') &&
      i + 1 < rawLines.length &&
      isMarkdownTableSeparator(rawLines[i + 1])
    ) {
      flushParagraph();
      const headers = parseMarkdownTableRow(trimmed).filter(Boolean);
      i += 2; // Skip separator row
      const rows: string[][] = [];
      while (i < rawLines.length && rawLines[i].trim().includes('|')) {
        const rowCells = parseMarkdownTableRow(rawLines[i]);
        if (rowCells.some((c) => c.length > 0)) {
          rows.push(headers.map((_, idx) => rowCells[idx] ?? ''));
        }
        i += 1;
      }
      i -= 1;
      if (headers.length > 0) {
        current.tables = current.tables || [];
        current.tables.push({ headers, rows } satisfies DocumentTable);
      }
      continue;
    }

    // Markdown Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushParagraph();
      const lvl = Math.min(3, headingMatch[1].length) as 1 | 2 | 3;
      const headingText = stripInlineMarkdown(headingMatch[2]);
      if (lvl === 1 && !seenExplicitTitleHeading && sections.length === 0 && headingText.length >= 3) {
        seenExplicitTitleHeading = true;
        docTitle = headingText.slice(0, 96);
        current = {
          heading: headingText,
          level: 1,
          paragraphs: [],
          bullets: [],
          numbered: [],
          tables: [],
        };
      } else {
        flushSection();
        current = {
          heading: headingText || input.fallbackTitle,
          level: lvl,
          paragraphs: [],
          bullets: [],
          numbered: [],
          tables: [],
        };
      }
      continue;
    }

    // Standalone bold line as subheading (when short)
    const boldLineMatch = trimmed.match(/^\*\*([^*]{3,75})\*\*:?$/);
    if (boldLineMatch) {
      flushParagraph();
      flushSection();
      current = {
        heading: stripInlineMarkdown(boldLineMatch[1]),
        level: 2,
        paragraphs: [],
        bullets: [],
        numbered: [],
        tables: [],
      };
      continue;
    }

    // Blockquotes
    if (trimmed.startsWith('>')) {
      flushParagraph();
      const quoteText = stripInlineMarkdown(trimmed.replace(/^>+\s*/, ''));
      if (quoteText) {
        current.callout = current.callout ? `${current.callout} ${quoteText}` : quoteText;
      }
      continue;
    }

    // Bullet lists
    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      flushParagraph();
      const item = stripInlineMarkdown(bulletMatch[1]);
      if (item) {
        current.bullets = current.bullets || [];
        current.bullets.push(item);
      }
      continue;
    }

    // Numbered lists
    const numberedMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (numberedMatch) {
      flushParagraph();
      const item = stripInlineMarkdown(numberedMatch[1]);
      if (item) {
        current.numbered = current.numbered || [];
        current.numbered.push(item);
      }
      continue;
    }

    paragraphBuffer.push(trimmed);
  }

  flushParagraph();
  flushSection();

  const finalSections: DocumentSection[] =
    sections.length > 0
      ? sections
      : [
          {
            heading: docTitle,
            level: 1,
            paragraphs: [stripInlineMarkdown(input.markdown).slice(0, 12000) || docTitle],
          },
        ];

  const firstParagraph = finalSections[0]?.paragraphs?.[0];
  const executiveSummary =
    finalSections.length >= 2 && firstParagraph && firstParagraph.length >= 35
      ? firstParagraph.slice(0, 320)
      : undefined;

  const slides: PresentationSlide[] | undefined =
    input.targetFormat === 'pptx'
      ? finalSections.slice(0, 18).map((sec) => {
          const bullets = [
            ...(sec.bullets || []),
            ...(sec.numbered || []),
            ...(sec.paragraphs || []).map((p) => p.slice(0, 200)),
          ]
            .filter(Boolean)
            .slice(0, 6);
          return {
            title: sec.heading,
            layout: sec.tables?.length ? 'table' : 'bullets',
            bullets: bullets.length > 0 ? bullets : [sec.heading],
            table: sec.tables?.[0],
            speakerNotes: (sec.paragraphs || []).join('\n\n') || undefined,
          };
        })
      : undefined;

  const sheets: SpreadsheetSheet[] | undefined =
    input.targetFormat === 'xlsx'
      ? (() => {
          const tableSheets: SpreadsheetSheet[] = [];
          for (const sec of finalSections) {
            for (const tbl of sec.tables || []) {
              tableSheets.push({
                name: (tbl.caption || sec.heading || `Sheet ${tableSheets.length + 1}`).slice(0, 31),
                title: tbl.caption || sec.heading,
                headers: tbl.headers,
                rows: tbl.rows.map((row) =>
                  row.map((cell) => {
                    const numeric = Number(String(cell).replace(/[$,%\s]/g, ''));
                    return String(cell).trim() !== '' &&
                      Number.isFinite(numeric) &&
                      /^[-+]?\$?\d[\d,]*(\.\d+)?%?$/.test(String(cell).trim())
                      ? numeric
                      : cell;
                  })
                ),
                includeTotalsRow: true,
              });
            }
          }
          if (tableSheets.length > 0) return tableSheets;
          return [
            {
              name: 'Summary',
              title: docTitle,
              headers: [
                input.language === 'rw' ? 'Igice' : input.language === 'fr' ? 'Section' : 'Section',
                input.language === 'rw' ? 'Ibirimo' : input.language === 'fr' ? 'Contenu' : 'Content',
              ],
              rows: finalSections.flatMap((sec) => {
                const items = [...(sec.paragraphs || []), ...(sec.bullets || []), ...(sec.numbered || [])];
                return items.length > 0 ? items.map((item) => [sec.heading, item]) : [[sec.heading, '']];
              }),
            },
          ];
        })()
      : undefined;

  return {
    title: docTitle,
    language: input.language,
    date: new Date().toISOString().split('T')[0],
    templateId: input.templateId,
    executiveSummary,
    lengthPreference: input.lengthPreference,
    includeCoverPage: input.targetFormat === 'txt' || input.targetFormat === 'md' ? false : input.requestedCoverPage,
    includeTableOfContents: input.targetFormat === 'txt' || input.targetFormat === 'md' ? false : input.requestedToc,
    sections: finalSections,
    slides,
    sheets,
  };
}

async function extractAttachmentTextClientSide(att: ClientFallbackAttachmentInput): Promise<{
  fileName: string;
  text: string;
  tables: DocumentTable[];
  sheets: SpreadsheetSheet[];
  warning?: string;
}> {
  const fileName = String(att.name || 'document').trim();
  const lowerName = fileName.toLowerCase();

  if (att.textContent && att.textContent.trim()) {
    return {
      fileName,
      text: att.textContent.trim().slice(0, 60_000),
      tables: [],
      sheets: [],
    };
  }

  const bytes = att.base64 ? decodeBase64ToUint8Array(att.base64) : null;
  if (!bytes || bytes.byteLength === 0) {
    return {
      fileName,
      text: '',
      tables: [],
      sheets: [],
      warning: `Attachment "${fileName}" did not contain readable bytes offline.`,
    };
  }

  if (
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.md') ||
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.json') ||
    (att.mimeType || '').startsWith('text/')
  ) {
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
    if (lowerName.endsWith('.csv') && decoded) {
      const wb = XLSX.read(decoded, { type: 'string' });
      const firstSheetName = wb.SheetNames[0];
      const aoa = firstSheetName
        ? XLSX.utils.sheet_to_json<Array<string | number | boolean | null>>(wb.Sheets[firstSheetName], {
            header: 1,
            blankrows: false,
          })
        : [];
      const headers = (aoa[0] || []).map((c) => String(c ?? ''));
      const rows = aoa.slice(1);
      return {
        fileName,
        text: decoded.slice(0, 60_000),
        tables: headers.length > 0 ? [{ caption: fileName, headers, rows: rows.map((r) => r.map((c) => String(c ?? ''))) }] : [],
        sheets: headers.length > 0 ? [{ name: fileName.slice(0, 28), headers, rows, includeTotalsRow: true }] : [],
      };
    }
    return { fileName, text: decoded.slice(0, 60_000), tables: [], sheets: [] };
  }

  if (lowerName.endsWith('.docx')) {
    try {
      const zip = await JSZip.loadAsync(bytes);
      const docXml = await zip.file('word/document.xml')?.async('string');
      if (docXml) {
        const paragraphs = Array.from(docXml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi))
          .map((m) =>
            decodeXmlEntities(
              Array.from(m[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi))
                .map((t) => t[1])
                .join('')
            ).trim()
          )
          .filter(Boolean);
        return {
          fileName,
          text: paragraphs.join('\n\n').slice(0, 60_000),
          tables: [],
          sheets: [],
        };
      }
    } catch {
      // Fallback warning below
    }
  }

  if (lowerName.endsWith('.pptx')) {
    try {
      const zip = await JSZip.loadAsync(bytes);
      const slidePaths = Object.keys(zip.files)
        .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
        .sort();
      const slideTexts: string[] = [];
      for (let i = 0; i < slidePaths.length; i++) {
        const xml = (await zip.file(slidePaths[i])?.async('string')) || '';
        const runs = Array.from(xml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gi))
          .map((t) => decodeXmlEntities(t[1]).trim())
          .filter(Boolean);
        if (runs.length > 0) {
          slideTexts.push(`## Slide ${i + 1}\n${runs.join('\n')}`);
        }
      }
      return {
        fileName,
        text: slideTexts.join('\n\n').slice(0, 60_000),
        tables: [],
        sheets: [],
      };
    } catch {
      // Fallback warning below
    }
  }

  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
    try {
      const wb = XLSX.read(bytes, { type: 'array' });
      const sheets: SpreadsheetSheet[] = [];
      const tables: DocumentTable[] = [];
      const textParts: string[] = [];

      for (const name of wb.SheetNames) {
        const ws = wb.Sheets[name];
        if (!ws) continue;
        const aoa = XLSX.utils.sheet_to_json<Array<string | number | boolean | null>>(ws, {
          header: 1,
          blankrows: false,
        });
        if (aoa.length === 0) continue;
        const headers = (aoa[0] || []).map((c, idx) => String(c ?? `Col ${idx + 1}`));
        const rows = aoa.slice(1);
        sheets.push({ name: name.slice(0, 28), title: name, headers, rows, includeTotalsRow: true });
        tables.push({
          caption: name,
          headers,
          rows: rows.slice(0, 60).map((r) => headers.map((_, idx) => String(r[idx] ?? ''))),
        });
        textParts.push(`## ${name}\n${aoa.slice(0, 40).map((r) => r.join(' | ')).join('\n')}`);
      }
      return {
        fileName,
        text: textParts.join('\n\n').slice(0, 60_000),
        tables,
        sheets,
      };
    } catch {
      // Fallback warning below
    }
  }

  if (lowerName.endsWith('.pdf')) {
    try {
      const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const pages = pdfDoc.getPageCount();
      return {
        fileName,
        text: `Source PDF "${fileName}" (${pages} pages).`,
        tables: [],
        sheets: [],
        warning: `Full PDF text extraction requires server processing; generated from PDF metadata (${pages} pages).`,
      };
    } catch {
      // Ignore parse failure
    }
  }

  return {
    fileName,
    text: '',
    tables: [],
    sheets: [],
    warning: `Could not extract text locally from "${fileName}".`,
  };
}

function buildLocalStandaloneSpec(input: {
  message: string;
  targetFormat: DocumentOutputFormat;
  language: 'rw' | 'en' | 'fr';
  templateId: DocumentTemplateId;
  lengthPreference?: DocumentLengthPreference;
  requestedCoverPage?: boolean;
  requestedToc?: boolean;
}): StructuredDocumentSpec {
  const title = cleanDocumentFallbackTitle(input.message, input.language);
  const template = getDocumentTemplate(input.templateId);
  const isRw = input.language === 'rw';
  const isFr = input.language === 'fr';
  const cleanPrompt = String(input.message || '').trim();

  const sections: DocumentSection[] = isRw
    ? [
        {
          heading: '1. Incamake n\'Intego y\'Inyandiko',
          level: 1,
          paragraphs: [
            `Iyi nyandiko yateguwe mu buryo bw'umwuga kuri "${title}".`,
            `Icyifuzo shingiro cyakiriwe: ${cleanPrompt}`,
          ],
          callout: `Ubwoko bwa dosiye: ${input.targetFormat.toUpperCase()} · Icyitegererezo: ${template.name}`,
        },
        {
          heading: '2. Ingingo z\'Ingenzi zikubiyemo',
          level: 1,
          bullets: [
            `Isesengura n'imikorere irebana na: ${title}`,
            'Imiterere isobanutse kandi itunganyije ku buryo bworoshye kuyisoma no kuyikoresha',
            'Ibyiciro by\'ingenzi byateguwe hakurikijwe icyifuzo cyatanzwe',
          ],
        },
        {
          heading: '3. Gahunda y\'Ishyirwa mu Bikorwa',
          level: 1,
          numbered: [
            'Gusesengura ibikenewe by\'ibanze n\'intego nyamukuru',
            'Gutegura ibikorwa n\'uburyo bwo kugera ku ntego mu gihe gikwiye',
            'Gukurikirana no gusuzuma ibyagezweho hifashishijwe iyi nyandiko',
          ],
        },
      ]
    : isFr
      ? [
          {
            heading: '1. Aperçu et Objectif du Document',
            level: 1,
            paragraphs: [
              `Ce document a été préparé dans un format structuré concernant : "${title}".`,
              `Demande de référence : ${cleanPrompt}`,
            ],
            callout: `Format : ${input.targetFormat.toUpperCase()} · Modèle : ${template.name}`,
          },
          {
            heading: '2. Points Clés',
            level: 1,
            bullets: [
              `Structure claire et professionnelle dédiée au sujet : ${title}`,
              'Organisation logique facilitant la lecture, le partage et l’archivage',
              'Sections préparées conformément à votre demande',
            ],
          },
          {
            heading: '3. Prochaines Étapes',
            level: 1,
            numbered: [
              'Relire et adapter les sections selon vos besoins spécifiques',
              'Partager ou exporter le fichier validé avec votre équipe',
              'Mettre à jour les détails complémentaires si nécessaire',
            ],
          },
        ]
      : [
          {
            heading: '1. Overview & Purpose',
            level: 1,
            paragraphs: [
              `This document was generated in a clean, structured ${input.targetFormat.toUpperCase()} layout for "${title}".`,
              `Request scope: ${cleanPrompt}`,
            ],
            callout: `Format: ${input.targetFormat.toUpperCase()} · Template: ${template.name}`,
          },
          {
            heading: '2. Key Scope & Structure',
            level: 1,
            bullets: [
              `Focused coverage of "${title}" organized for clear reading and sharing`,
              'Structured headings, executive framing, and action items',
              'Ready for distribution, review, or further expansion',
            ],
          },
          {
            heading: '3. Action Plan & Next Steps',
            level: 1,
            numbered: [
              'Review each section and refine any domain-specific figures or dates',
              'Verify formatting and table alignment prior to stakeholder distribution',
              'Store or share this validated file cleanly across web and mobile devices',
            ],
          },
        ];

  const slides: PresentationSlide[] | undefined =
    input.targetFormat === 'pptx'
      ? sections.map((sec) => ({
          title: sec.heading,
          layout: 'bullets',
          bullets: [...(sec.paragraphs || []), ...(sec.bullets || []), ...(sec.numbered || [])].slice(0, 6),
        }))
      : undefined;

  const sheets: SpreadsheetSheet[] | undefined =
    input.targetFormat === 'xlsx'
      ? [
          {
            name: 'Summary',
            title,
            headers: isRw ? ['Igice', 'Ibisobanuro'] : isFr ? ['Section', 'Détails'] : ['Section', 'Details'],
            rows: sections.flatMap((sec) => {
              const items = [...(sec.paragraphs || []), ...(sec.bullets || []), ...(sec.numbered || [])];
              return items.map((item) => [sec.heading, item]);
            }),
          },
        ]
      : undefined;

  return {
    title,
    language: input.language,
    date: new Date().toISOString().split('T')[0],
    templateId: input.templateId,
    executiveSummary: sections[0].paragraphs?.[0],
    lengthPreference: input.lengthPreference,
    includeCoverPage: input.targetFormat === 'txt' || input.targetFormat === 'md' ? false : input.requestedCoverPage,
    includeTableOfContents: input.targetFormat === 'txt' || input.targetFormat === 'md' ? false : input.requestedToc,
    sections,
    slides,
    sheets,
  };
}

async function tryClientAiStructuredSpec(input: {
  message: string;
  targetFormat: DocumentOutputFormat;
  language: 'rw' | 'en' | 'fr';
  templateId: DocumentTemplateId;
  lengthPreference?: DocumentLengthPreference;
  requestedCoverPage?: boolean;
  requestedToc?: boolean;
  sourceText?: string;
  customApiKeys: string[];
}): Promise<StructuredDocumentSpec | null> {
  if (input.customApiKeys.length === 0) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  const langName = input.language === 'rw' ? 'Kinyarwanda' : input.language === 'fr' ? 'French' : 'English';
  const prompt = [
    `Generate ONE clean JSON object for a ${input.targetFormat.toUpperCase()} document strictly in ${langName}.`,
    'Never include system instructions, internal tags, or invented personal/creator details.',
    `User request: ${input.message}`,
    input.sourceText ? `\nSource material:\n${input.sourceText.slice(0, 24_000)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const key = input.customApiKeys[0];
  try {
    const ai = new GoogleGenAI({
      apiKey: key,
      httpOptions: { apiVersion: 'v1beta' },
    });
    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subtitle: { type: Type.STRING },
              executiveSummary: { type: Type.STRING },
              sections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    heading: { type: Type.STRING },
                    paragraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
                    bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                    numbered: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['heading'],
                },
              },
            },
            required: ['title', 'sections'],
          },
          temperature: 0.3,
        },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Client AI doc timeout')), 12_000)),
    ]);

    const rawText = response.text?.trim() || '';
    if (!rawText) return null;
    const parsed = JSON.parse(rawText) as {
      title?: string;
      subtitle?: string;
      executiveSummary?: string;
      sections?: Array<{
        heading?: string;
        paragraphs?: string[];
        bullets?: string[];
        numbered?: string[];
      }>;
    };

    const validSections: DocumentSection[] = Array.isArray(parsed.sections)
      ? parsed.sections
          .map((s) => ({
            heading: String(s?.heading || '').trim() || cleanDocumentFallbackTitle(input.message, input.language),
            level: 1 as const,
            paragraphs: Array.isArray(s?.paragraphs) ? s.paragraphs.map((p) => String(p).trim()).filter(Boolean) : undefined,
            bullets: Array.isArray(s?.bullets) ? s.bullets.map((b) => String(b).trim()).filter(Boolean) : undefined,
            numbered: Array.isArray(s?.numbered) ? s.numbered.map((n) => String(n).trim()).filter(Boolean) : undefined,
          }))
          .filter((s) => (s.paragraphs && s.paragraphs.length > 0) || (s.bullets && s.bullets.length > 0) || (s.numbered && s.numbered.length > 0))
      : [];

    if (validSections.length === 0) return null;

    const title = String(parsed.title || '').trim() || cleanDocumentFallbackTitle(input.message, input.language);

    const slides: PresentationSlide[] | undefined =
      input.targetFormat === 'pptx'
        ? validSections.slice(0, 18).map((sec) => ({
            title: sec.heading,
            layout: 'bullets',
            bullets: [
              ...(sec.bullets || []),
              ...(sec.numbered || []),
              ...(sec.paragraphs || []).map((p) => p.slice(0, 200)),
            ]
              .filter(Boolean)
              .slice(0, 6),
          }))
        : undefined;

    const sheets: SpreadsheetSheet[] | undefined =
      input.targetFormat === 'xlsx'
        ? [
            {
              name: 'Summary',
              title,
              headers: ['Section', 'Content'],
              rows: validSections.flatMap((sec) => {
                const items = [...(sec.paragraphs || []), ...(sec.bullets || []), ...(sec.numbered || [])];
                return items.map((item) => [sec.heading, item]);
              }),
            },
          ]
        : undefined;

    return {
      title,
      subtitle: parsed.subtitle ? String(parsed.subtitle).trim() : undefined,
      executiveSummary: parsed.executiveSummary ? String(parsed.executiveSummary).trim() : undefined,
      date: new Date().toISOString().split('T')[0],
      language: input.language,
      templateId: input.templateId,
      lengthPreference: input.lengthPreference,
      includeCoverPage: input.targetFormat === 'txt' || input.targetFormat === 'md' ? false : input.requestedCoverPage,
      includeTableOfContents: input.targetFormat === 'txt' || input.targetFormat === 'md' ? false : input.requestedToc,
      sections: validSections,
      slides,
      sheets,
    };
  } catch {
    return null;
  }
}

function buildClientCompletionMessage(
  artifact: GeneratedDocumentArtifact,
  language: 'rw' | 'en' | 'fr'
): string {
  const fmt = artifact.format.toUpperCase();
  const count = artifact.pageOrSlideOrSheetCount ?? artifact.validation?.pageOrSlideOrSheetCount;
  if (language === 'rw') {
    const unit = fmt === 'PPTX' ? 'amaslayidi' : fmt === 'XLSX' ? 'amashiti' : 'amapaji';
    return `Dosiye yawe **${artifact.fileName}** yakozwe neza (${fmt}, ${artifact.sizeLabel}${count ? `, ${count} ${unit}` : ''}). Kanda **Download** hasi uyibike.`;
  }
  if (language === 'fr') {
    const unit = fmt === 'PPTX' ? 'diapositives' : fmt === 'XLSX' ? 'feuilles' : 'pages';
    return `Votre document **${artifact.fileName}** est prêt (${fmt}, ${artifact.sizeLabel}${count ? `, ${count} ${unit}` : ''}). Cliquez sur **Download** ci-dessous pour le télécharger.`;
  }
  const unit = fmt === 'PPTX' ? 'slides' : fmt === 'XLSX' ? 'sheets' : 'pages';
  return `Your ${fmt} document **${artifact.fileName}** is ready (${artifact.sizeLabel}${count ? `, ${count} ${unit}` : ''}). Use **Preview** or **Download** below.`;
}

export async function generateDocumentClientFallback(
  input: ClientDocumentFallbackInput
): Promise<ClientDocumentFallbackResult> {
  const targetFormat: DocumentOutputFormat = input.intentInfo.targetFormat || 'pdf';
  const language = input.intentInfo.requestedLanguage || 'en';
  const contextForTemplate = input.intentInfo.exportsPreviousResponse
    ? [input.intentInfo.resolvedTopic || '', (input.previousAssistantContent || '').slice(0, 1200)]
        .filter(Boolean)
        .join(' ')
    : input.intentInfo.resolvedTopic || '';
  const template = input.intentInfo.templateId
    ? getDocumentTemplate(input.intentInfo.templateId)
    : selectTemplateForRequest(input.message, targetFormat, contextForTemplate);

  const fallbackTitle =
    input.intentInfo.resolvedTopic ||
    cleanDocumentFallbackTitle(input.message, language);
  let spec: StructuredDocumentSpec | null = null;
  let usedAi = false;
  const sourceFiles: string[] = [];
  const warnings: string[] = [];

  // 1) Exporting previous assistant response ("give me this in PDF", etc.)
  if (input.intentInfo.exportsPreviousResponse && input.previousAssistantContent?.trim()) {
    spec = buildSpecFromMarkdownContent({
      markdown: input.previousAssistantContent.trim(),
      fallbackTitle,
      language,
      templateId: template.id,
      targetFormat,
      lengthPreference: input.intentInfo.lengthPreference,
      requestedCoverPage: input.intentInfo.requestedCoverPage,
      requestedToc: input.intentInfo.requestedToc,
    });
  } else if (input.intentInfo.usesUploadedSources && input.attachments && input.attachments.length > 0) {
    // 2) Source attachments (convert / edit / create from source)
    const extracted = await Promise.all(input.attachments.map(extractAttachmentTextClientSide));
    const combinedParts: string[] = [];
    const collectedSheets: SpreadsheetSheet[] = [];
    for (const item of extracted) {
      sourceFiles.push(item.fileName);
      if (item.warning) warnings.push(item.warning);
      if (item.text) combinedParts.push(`# ${item.fileName}\n${item.text}`);
      collectedSheets.push(...item.sheets);
    }

    const combinedText = combinedParts.join('\n\n').trim();
    if (
      input.enableAiFallback !== false &&
      (input.intentInfo.intent === 'CREATE_FROM_SOURCE_DOCUMENT' || input.intentInfo.intent === 'EDIT_DOCUMENT') &&
      combinedText &&
      input.customApiKeys &&
      input.customApiKeys.length > 0
    ) {
      const aiSpec = await tryClientAiStructuredSpec({
        message: input.message,
        targetFormat,
        language,
        templateId: template.id,
        lengthPreference: input.intentInfo.lengthPreference,
        requestedCoverPage: input.intentInfo.requestedCoverPage,
        requestedToc: input.intentInfo.requestedToc,
        sourceText: combinedText,
        customApiKeys: input.customApiKeys,
      });
      if (aiSpec) {
        spec = aiSpec;
        usedAi = true;
      }
    }

    if (!spec) {
      spec = buildSpecFromMarkdownContent({
        markdown: combinedText || `# ${fallbackTitle}\n\n${input.message}`,
        fallbackTitle,
        language,
        templateId: template.id,
        targetFormat,
        lengthPreference: input.intentInfo.lengthPreference,
        requestedCoverPage: input.intentInfo.requestedCoverPage,
        requestedToc: input.intentInfo.requestedToc,
      });
      if (targetFormat === 'xlsx' && collectedSheets.length > 0) {
        spec.sheets = collectedSheets;
      }
    }
  } else {
    // 3) Standalone CREATE_DOCUMENT
    if (
      input.enableAiFallback !== false &&
      input.customApiKeys &&
      input.customApiKeys.length > 0
    ) {
      const aiSpec = await tryClientAiStructuredSpec({
        message: input.message,
        targetFormat,
        language,
        templateId: template.id,
        lengthPreference: input.intentInfo.lengthPreference,
        requestedCoverPage: input.intentInfo.requestedCoverPage,
        requestedToc: input.intentInfo.requestedToc,
        customApiKeys: input.customApiKeys,
      });
      if (aiSpec) {
        spec = aiSpec;
        usedAi = true;
      }
    }

    if (!spec) {
      spec = buildLocalStandaloneSpec({
        message: input.message,
        targetFormat,
        language,
        templateId: template.id,
        lengthPreference: input.intentInfo.lengthPreference,
        requestedCoverPage: input.intentInfo.requestedCoverPage,
        requestedToc: input.intentInfo.requestedToc,
      });
    }
  }

  const sanitizedSpec = sanitizeSpecAgainstLeakage(spec, input.message);
  if (sourceFiles.length > 0) {
    sanitizedSpec.references = Array.from(
      new Set([
        ...(sanitizedSpec.references || []),
        ...sourceFiles.map((f) => `Source document: ${f}`),
      ])
    );
  }
  if (warnings.length > 0) {
    sanitizedSpec.limitationNotes = Array.from(new Set([...(sanitizedSpec.limitationNotes || []), ...warnings]));
  }

  const binaryResult = await generateDocumentFile(sanitizedSpec, targetFormat, sanitizedSpec.title);
  if (!binaryResult.buffer || binaryResult.buffer.byteLength === 0 || !binaryResult.validation.valid) {
    throw new Error(
      `Client-side ${targetFormat.toUpperCase()} validation failed: ${
        binaryResult.validation.errors.join(' ') || 'Empty output.'
      }`
    );
  }

  const localId = createLocalDocumentId();
  registerClientGeneratedDocument({
    id: localId,
    bytes: binaryResult.buffer,
    fileName: binaryResult.fileName,
    mimeType: binaryResult.mimeType,
  });

  const nowMs = Date.now();
  const baseArtifact: GeneratedDocumentArtifact = {
    id: localId,
    downloadToken: 'client-local',
    fileName: binaryResult.fileName,
    format: binaryResult.format,
    mimeType: binaryResult.mimeType,
    sizeBytes: binaryResult.sizeBytes,
    sizeLabel: binaryResult.sizeLabel,
    previewUrl: `/api/documents/${localId}/preview`,
    downloadUrl: `/api/documents/${localId}/download`,
    title: sanitizedSpec.title,
    subtitle: sanitizedSpec.subtitle,
    templateId: template.id,
    templateName: template.name,
    operation: input.intentInfo.intent,
    language,
    pageOrSlideOrSheetCount: binaryResult.validation.pageOrSlideOrSheetCount,
    validation: binaryResult.validation,
    previewSummary: binaryResult.previewSummary,
    outline: binaryResult.outline,
    warnings:
      warnings.length > 0
        ? Array.from(new Set([...binaryResult.validation.warnings, ...warnings]))
        : binaryResult.validation.warnings,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: null,
    sourceFiles: sourceFiles.length > 0 ? sourceFiles : undefined,
    storageProvider: 'indexeddb',
  };

  const artifact = await persistGeneratedDocumentDurably({
    artifact: baseArtifact,
    bytes: binaryResult.buffer,
    ownerUid: input.ownerUid ?? null,
    chatId: input.chatId ?? null,
    messageId: input.messageId ?? null,
  });

  return {
    artifact,
    message: buildClientCompletionMessage(artifact, language),
    usedAi,
  };
}

export interface ResolveDocumentIntentInput {
  message: string;
  attachments?: DocumentIntentAttachmentInfo[];
  previousDocumentNames?: string[];
  recentMessages?: DocumentIntentContextMessage[];
  hasPreviousAssistantResponse?: boolean;
  conversationLanguageHint?: 'rw' | 'en' | 'fr';
  customApiKeys?: string[];
  endpointUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export async function resolveDocumentIntentWithFallback(
  input: ResolveDocumentIntentInput
): Promise<DocumentIntentClassification> {
  const intentInput = {
    message: input.message,
    attachments: input.attachments || [],
    previousDocumentNames: input.previousDocumentNames || [],
    recentMessages: input.recentMessages || [],
    hasPreviousAssistantResponse: input.hasPreviousAssistantResponse,
    conversationLanguageHint: input.conversationLanguageHint || 'en',
  };
  const baseline = classifyDocumentIntent(intentInput);

  if (!shouldInvokeSemanticIntentClassifier(intentInput, baseline)) {
    return applyDeterministicIntentGuardrails(
      { ...baseline, classificationSource: 'deterministic' },
      intentInput,
      baseline
    );
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return applyDeterministicIntentGuardrails(
      { ...baseline, classificationSource: 'deterministic_fallback' },
      intentInput,
      baseline
    );
  }

  const fetchFn = input.fetchImpl || fetch;
  const endpoint = input.endpointUrl || resolveApiEndpoint('/api/documents/intent');
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof globalThis.setTimeout === 'function'
      ? globalThis.setTimeout(() => controller.abort(), input.timeoutMs ?? 6500)
      : null;

  try {
    const resp = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      ...(controller ? { signal: controller.signal } : {}),
      body: JSON.stringify({
        message: input.message,
        attachments: (input.attachments || []).map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          extension: a.extension,
          sizeBytes: a.sizeBytes,
        })),
        previousDocumentNames: input.previousDocumentNames || [],
        recentMessages: (input.recentMessages || []).slice(-4),
        hasPreviousAssistantResponse: Boolean(input.hasPreviousAssistantResponse),
        languageHint: input.conversationLanguageHint || 'en',
        customApiKeys: input.customApiKeys || [],
      }),
    });

    if (resp.ok) {
      const data = (await resp.json()) as Partial<DocumentIntentClassification> | null;
      if (data && typeof data.intent === 'string') {
        return applyDeterministicIntentGuardrails(data, intentInput, baseline);
      }
    }
  } catch (err) {
    console.warn('Semantic document intent endpoint unreachable, using deterministic guardrails:', err);
  } finally {
    if (timer !== null && typeof globalThis.clearTimeout === 'function') {
      globalThis.clearTimeout(timer);
    }
  }

  return applyDeterministicIntentGuardrails(
    { ...baseline, classificationSource: 'deterministic_fallback' },
    intentInput,
    baseline
  );
}

export interface RequestDocumentGenerationInput {
  message: string;
  intentInfo: DocumentIntentClassification;
  attachments?: ClientFallbackAttachmentInput[];
  previousDocumentNames?: string[];
  recentMessages?: DocumentIntentContextMessage[];
  previousAssistantContent?: string;
  ownerUid?: string | null;
  chatId?: string | null;
  messageId?: string | null;
  authToken?: string | null;
  customApiKeys?: string[];
  endpointUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  enableClientFallback?: boolean;
}

export interface RequestDocumentGenerationResult {
  artifact: GeneratedDocumentArtifact;
  message: string;
  source: 'backend' | 'client_fallback';
}

export async function requestDocumentGeneration(
  input: RequestDocumentGenerationInput
): Promise<RequestDocumentGenerationResult> {
  const fetchFn = input.fetchImpl || fetch;
  const endpoint = input.endpointUrl || resolveApiEndpoint('/api/documents/process');
  const serializedAttachments = input.intentInfo.usesUploadedSources
    ? (input.attachments || []).map((att) => ({
        name: att.name || 'document',
        mimeType: att.mimeType,
        base64: att.base64,
        textContent: att.textContent,
      }))
    : [];

  let nonRetryableUserError: string | null = null;

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && typeof globalThis.setTimeout === 'function'
        ? globalThis.setTimeout(() => controller.abort(), input.timeoutMs ?? 35_000)
        : null;

    try {
      const idToken = input.enableClientFallback === false
        ? input.authToken || null
        : await getActiveFirebaseIdToken(input.authToken);
      const reqHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) {
        reqHeaders.Authorization = `Bearer ${idToken}`;
      }
      const resp = await fetchFn(endpoint, {
        method: 'POST',
        headers: reqHeaders,
        ...(controller ? { signal: controller.signal } : {}),
        body: JSON.stringify({
          message: input.message,
          attachments: serializedAttachments,
          previousDocumentNames: input.previousDocumentNames || [],
          recentMessages: (input.recentMessages || []).slice(-4),
          hasPreviousAssistantResponse: Boolean((input.previousAssistantContent || '').trim()),
          previousAssistantContent: input.previousAssistantContent || '',
          preverifiedIntent:
            input.intentInfo.classificationSource === 'hybrid_llm' ? input.intentInfo : undefined,
          languageHint: input.intentInfo.requestedLanguage,
          ownerUid: input.ownerUid ?? null,
          chatId: input.chatId ?? null,
          messageId: input.messageId ?? null,
          customApiKeys: input.customApiKeys || [],
          overrideFormat: input.intentInfo.targetFormat,
        }),
      });

      const rawBody = await resp.text();
      let data: Record<string, any> = {};
      try {
        data = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        data = {};
      }

      if (
        resp.ok &&
        data?.success === true &&
        data?.shouldGenerateFile === true &&
        data?.artifact?.id &&
        typeof data?.artifact?.downloadUrl === 'string' &&
        data.artifact.downloadUrl.length > 0 &&
        Number(data?.artifact?.sizeBytes) > 0 &&
        data?.artifact?.validation?.valid === true
      ) {
        let artifact = data.artifact as GeneratedDocumentArtifact;
        // Replicate original server-generated bytes into durable cloud storage + IndexedDB
        // so artifacts survive ephemeral container restarts, redeploys, refreshes, and new sessions.
        if (input.enableClientFallback !== false && typeof window !== 'undefined') {
          let mirroredWithBytes = false;
          try {
            const dlHeaders: Record<string, string> = {};
            if (idToken) dlHeaders.Authorization = `Bearer ${idToken}`;
            if (input.ownerUid) dlHeaders['x-user-uid'] = input.ownerUid;
            if (artifact.downloadToken) dlHeaders['x-document-token'] = artifact.downloadToken;
            const dlRes = await fetchFn(resolveApiEndpoint(artifact.downloadUrl), {
              method: 'GET',
              headers: dlHeaders,
            });
            if (dlRes.ok) {
              const bytes = new Uint8Array(await dlRes.arrayBuffer());
              if (bytes.byteLength > 0) {
                registerClientGeneratedDocument({
                  id: artifact.id,
                  bytes,
                  fileName: artifact.fileName,
                  mimeType: artifact.mimeType,
                });
                artifact = await persistGeneratedDocumentDurably({
                  artifact,
                  bytes,
                  ownerUid: input.ownerUid ?? artifact.ownerUid ?? null,
                  chatId: input.chatId ?? artifact.chatId ?? null,
                  messageId: input.messageId ?? artifact.messageId ?? null,
                });
                mirroredWithBytes = true;
              }
            }
          } catch (persistErr) {
            console.warn('[DurableDocs] Cloud mirror warning after generation:', persistErr);
          }
          if (!mirroredWithBytes) {
            await persistGeneratedDocumentMetadataOnlyToCloud({
              artifact,
              ownerUid: input.ownerUid ?? artifact.ownerUid ?? null,
              chatId: input.chatId ?? artifact.chatId ?? null,
              messageId: input.messageId ?? artifact.messageId ?? null,
            }).catch(() => undefined);
          }
        }
        const msg =
          typeof data.message === 'string' && data.message.trim()
            ? data.message
            : buildClientCompletionMessage(artifact, input.intentInfo.requestedLanguage);
        return {
          artifact,
          message: msg,
          source: 'backend',
        };
      }

      if (
        resp.status === 400 &&
        data?.error &&
        input.intentInfo.exportsPreviousResponse &&
        !(input.previousAssistantContent || '').trim()
      ) {
        nonRetryableUserError = String(data.error);
      } else if (input.enableClientFallback === false) {
        throw new Error(data?.error || `Document API failed (HTTP ${resp.status}).`);
      }
    } finally {
      if (timer !== null && typeof globalThis.clearTimeout === 'function') {
        globalThis.clearTimeout(timer);
      }
    }
  } catch (err) {
    if (input.enableClientFallback === false) {
      throw err instanceof Error ? err : new Error('Document API request failed.');
    }
    console.warn('Server document endpoint unreachable, activating client-side generator fallback:', err);
  }

  if (nonRetryableUserError) {
    throw new Error(nonRetryableUserError);
  }

  const fallback = await generateDocumentClientFallback({
    message: input.message,
    intentInfo: input.intentInfo,
    previousAssistantContent: input.previousAssistantContent,
    attachments: serializedAttachments,
    customApiKeys: input.customApiKeys,
    enableAiFallback: true,
    ownerUid: input.ownerUid ?? null,
    chatId: input.chatId ?? null,
    messageId: input.messageId ?? null,
  });

  return {
    artifact: fallback.artifact,
    message: fallback.message,
    source: 'client_fallback',
  };
}

export interface RequestMultiFormatDocumentGenerationResult {
  artifacts: GeneratedDocumentArtifact[];
  message: string;
  failedFormats: Array<{ format: string; error: string }>;
  source: 'backend' | 'client_fallback' | 'mixed';
}

export async function requestMultiFormatDocumentGeneration(
  input: RequestDocumentGenerationInput
): Promise<RequestMultiFormatDocumentGenerationResult> {
  const requestedList =
    Array.isArray(input.intentInfo.targetFormats) && input.intentInfo.targetFormats.length > 1
      ? Array.from(new Set(input.intentInfo.targetFormats))
      : input.intentInfo.targetFormat
        ? [input.intentInfo.targetFormat]
        : ['pdf' as const];

  if (requestedList.length === 1) {
    const single = await requestDocumentGeneration({
      ...input,
      intentInfo: { ...input.intentInfo, targetFormat: requestedList[0] },
    });
    return {
      artifacts: [single.artifact],
      message: single.message,
      failedFormats: [],
      source: single.source,
    };
  }

  const artifacts: GeneratedDocumentArtifact[] = [];
  const failedFormats: Array<{ format: string; error: string }> = [];
  const sources = new Set<'backend' | 'client_fallback'>();

  for (const fmt of requestedList) {
    try {
      const res = await requestDocumentGeneration({
        ...input,
        intentInfo: {
          ...input.intentInfo,
          targetFormat: fmt,
          targetFormats: undefined,
        },
      });
      artifacts.push(res.artifact);
      sources.add(res.source);
    } catch (err) {
      failedFormats.push({
        format: fmt.toUpperCase(),
        error: err instanceof Error ? err.message : `Failed to generate ${fmt.toUpperCase()}.`,
      });
    }
  }

  if (artifacts.length === 0) {
    const detail = failedFormats.map((f) => `${f.format}: ${f.error}`).join(' | ');
    throw new Error(detail || 'Could not generate the requested document files.');
  }

  const lang = input.intentInfo.requestedLanguage;
  const namesList = artifacts.map((a) => `**${a.fileName}**`).join(', ');
  let message = '';
  if (lang === 'rw') {
    message = `Dosiye ${artifacts.length} zakozwe neza kandi zagenzuwe: ${namesList}.`;
    if (failedFormats.length > 0) {
      message += `\n\n*Icyitonderwa: Ntibyakunze gukora ${failedFormats.map((f) => f.format).join(', ')}.*`;
    }
  } else if (lang === 'fr') {
    message = `${artifacts.length} fichiers ont été générés et validés avec succès : ${namesList}.`;
    if (failedFormats.length > 0) {
      message += `\n\n*Remarque : Impossible de générer ${failedFormats.map((f) => f.format).join(', ')}.*`;
    }
  } else {
    message = `Created and validated ${artifacts.length} files: ${namesList}.`;
    if (failedFormats.length > 0) {
      message += `\n\n*Note: Could not generate ${failedFormats.map((f) => f.format).join(', ')} (${failedFormats.map((f) => f.error).join('; ')}).*`;
    }
  }

  const source: RequestMultiFormatDocumentGenerationResult['source'] =
    sources.size > 1 ? 'mixed' : sources.has('backend') ? 'backend' : 'client_fallback';

  return {
    artifacts,
    message,
    failedFormats,
    source,
  };
}
