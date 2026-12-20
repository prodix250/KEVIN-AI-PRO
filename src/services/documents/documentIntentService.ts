import type {
  DocumentIntent,
  DocumentIntentAttachmentInfo,
  DocumentIntentClassification,
  DocumentIntentContextMessage,
  DocumentLengthPreference,
  DocumentOperationCategory,
  DocumentOutputFormat,
  DocumentTemplateId,
} from './documentTypes';
import { isValidTemplateId, selectTemplateForRequest } from './documentTemplates';

export interface ClassifyDocumentIntentInput {
  message: string;
  attachments?: DocumentIntentAttachmentInfo[];
  previousDocumentNames?: string[];
  conversationLanguageHint?: 'rw' | 'en' | 'fr';
  recentMessages?: DocumentIntentContextMessage[];
  hasPreviousAssistantResponse?: boolean;
  previousAssistantContent?: string;
}

const DOC_EXTENSIONS_TO_FORMAT: Record<string, DocumentOutputFormat> = {
  '.pdf': 'pdf',
  '.docx': 'docx',
  '.doc': 'docx',
  '.odt': 'docx',
  '.rtf': 'docx',
  '.pptx': 'pptx',
  '.ppt': 'pptx',
  '.odp': 'pptx',
  '.xlsx': 'xlsx',
  '.xls': 'xlsx',
  '.csv': 'xlsx',
  '.ods': 'xlsx',
  '.txt': 'txt',
  '.md': 'md',
};

function getExt(name: string): string {
  const clean = String(name || '').trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx > 0 ? clean.slice(idx) : '';
}

export function detectFormatFromAttachment(
  att: DocumentIntentAttachmentInfo
): DocumentOutputFormat | undefined {
  const ext = att.extension ? att.extension.toLowerCase() : getExt(att.name);
  if (ext && DOC_EXTENSIONS_TO_FORMAT[ext]) return DOC_EXTENSIONS_TO_FORMAT[ext];
  const mime = String(att.mimeType || '').toLowerCase();
  if (mime === 'application/pdf') return 'pdf';
  if (mime.includes('wordprocessingml') || mime === 'application/msword') return 'docx';
  if (mime.includes('presentationml') || mime === 'application/vnd.ms-powerpoint') return 'pptx';
  if (mime.includes('spreadsheetml') || mime === 'application/vnd.ms-excel' || mime === 'text/csv') return 'xlsx';
  if (mime.startsWith('text/markdown')) return 'md';
  if (mime.startsWith('text/plain')) return 'txt';
  return undefined;
}

export function isDocumentAttachment(att: DocumentIntentAttachmentInfo): boolean {
  return Boolean(detectFormatFromAttachment(att));
}

export function detectRequestedLanguage(
  message: string,
  fallback: 'rw' | 'en' | 'fr' = 'en'
): 'rw' | 'en' | 'fr' {
  const text = String(message || '').trim();
  if (!text) return fallback;
  if (/\b(?:in\s+kinyarwanda|mu\s+kinyarwanda|mu\s+rurimi\s+rw['’]?ikinyarwanda)\b/i.test(text)) {
    return 'rw';
  }
  if (/\b(?:in\s+english|mu\s+cyongereza|en\s+anglais)\b/i.test(text)) {
    return 'en';
  }
  if (/\b(?:in\s+french|mu\s+gifaransa|en\s+fran[çc]ais)\b/i.test(text)) {
    return 'fr';
  }

  // Score natural-language markers rather than first-match-wins so mixed/short titles pick the true language
  let rwScore = 0;
  let frScore = 0;
  let enScore = 0;

  if (/\b(?:nkorera|ntegurira|mpindurira|hindura|binkorere|mpereza|kora|soma|sobanura|vugurura|kosora|incamake|dosiye|raporo|inyandiko|ibaruwa|ibibazo|ibisubizo|ukoresheje|ndifuza|ndashaka|ndabishaka|mpa|bika|komeza|twandikire|bishyire|shyira|umushinga|imishinga|ingengo|imari|y'imari|amafaranga|ubuhinzi|ubuzima|uburezi|isomo|amabwiriza|kuri\s+iyi|iyi\s+dosiye|uru\s+rupapuro|muri\s+pdf|mu\s+gifaransa|mu\s+cyongereza|mu\s+buryo\s+bwa)\b/i.test(text)) {
    rwScore += 3;
  }
  if (/\b(?:y'|n'|cy'|ry'|by'|ya|wa|kuri|ku|mu|muri|na|iyi|izi|uru|ibi|ibyo|uko|nka)\b/i.test(text)) {
    rwScore += 1;
  }

  if (/\b(?:cr[ée]er?|cr[ée]e[\s-]*moi|g[ée]n[èe]re|convertis?|convertir|r[ée]sume|modifie|corrige|fais[\s-]*moi|fais|donne[\s-]*moi|je\s+veux|j'ai\s+besoin|exporter?|document|rapport|pr[ée]sentation|tableau|fichier|utiliser?|[àa]\s+partir\s+de|en\s+pdf|en\s+word|en\s+excel|en\s+powerpoint|sur\s+le|sur\s+la|sur\s+l')\b/i.test(text)) {
    frScore += 3;
  }
  if (/\b(?:le|la|les|des|une|un|pour|avec|dans|sur|de\s+la|du)\b/i.test(text)) {
    frScore += 1;
  }

  if (/\b(?:create|make|generate|build|draft|produce|prepare|write|export|save|put|turn|give\s+me|send\s+me|i\s+need|i\s+want|read|summarize|summarise|explain|analyze|analyse|extract|edit|convert|report|document|presentation|spreadsheet|workbook|slides|slide\s*deck|file|please|proposal|minutes|letter|resume|notes)\b/i.test(text)) {
    enScore += 3;
  }
  if (/\b(?:about|from|into|with|for|the|this|that|your|last|answer|response|my|of|and|in)\b/i.test(text)) {
    enScore += 1;
  }

  if (rwScore > enScore && rwScore > frScore) return 'rw';
  if (frScore > enScore && frScore > rwScore) return 'fr';
  if (enScore > 0) return 'en';
  return fallback;
}

export function detectExplicitTargetFormat(message: string): DocumentOutputFormat | undefined {
  const lower = String(message || '').toLowerCase();

  // 1. Check explicit target after conversion/export preposition: "to PDF", "into Word", "as a PDF", "on PDF", "mu buryo bwa PDF", "en PPTX"
  const conversionTarget = lower.match(
    /\b(?:to|into|as|in|on|mu\s+buryo\s+bwa|mu\s+bwoko\s+bwa|muri|mu|en|vers)\s+(?:a\s+|an\s+|the\s+|un\s+|une\s+|new\s+|editable\s+|professional\s+|detailed\s+|full\s+|complete\s+|downloadable\s+|simple\s+|one[\s-]page\s+|short\s+|brief\s+|modern\s+|minimal(?:ist)?\s+)*(pdf|docx|word(?:\s+document|\s+doc|\s+file)?|pptx?|powerpoint(?:\s+presentation|\s+deck)?|presentation|slide\s*deck|slides?|xlsx?|excel(?:\s+spreadsheet|\s+workbook|\s+file)?|spreadsheet|workbook|markdown(?:\s+file|\s+document)?|\.md\b|md\s+file|txt|plain\s+text|text\s+file)(?:\s+format|\s+file)?\b/i
  );
  if (conversionTarget?.[1]) {
    return normalizeFormatToken(conversionTarget[1]);
  }

  // 2. Check explicit target after creation/request verb: "create a professional PowerPoint", "i need a pdf", "give me an excel sheet", "kora pdf"
  const afterCreateVerb = lower.match(
    /\b(?:create|make|generate|build|draft|produce|prepare|write|give\s+me|send\s+me|i\s+want|i\s+need|export|save|nkorera|ntegurira|nkorerera|binkorere|mpereza|ndifuza|ndashaka|kora|mpa|cr[ée]er?|cr[ée]e[\s-]*moi|g[ée]n[èe]re|fais[\s-]*moi|fais|donne[\s-]*moi|je\s+veux|j'ai\s+besoin\s+d')\s+(?:me\s+|us\s+)?(?:a\s+|an\s+|the\s+|un\s+|une\s+|new\s+|editable\s+|professional\s+|detailed\s+|full\s+|complete\s+|modern\s+|clean\s+|downloadable\s+|formatted\s+)*(pdf|docx|word(?:\s+document|\s+doc|\s+file|\s+report)?|pptx?|powerpoint(?:\s+presentation|\s+deck)?|presentation|slide\s*deck|slides?|xlsx?|excel(?:\s+spreadsheet|\s+workbook|\s+file|\s+sheet)?|spreadsheet|workbook|markdown(?:\s+file|\s+document)?|\.md\b|md\s+file|plain\s+text|\.txt|txt\s+file)\b/i
  );
  if (afterCreateVerb?.[1]) {
    return normalizeFormatToken(afterCreateVerb[1]);
  }

  // 3. Fallback: strip source phrase ("this PDF", "iyi PDF", "ce PDF") then check remaining format mention
  const withoutSourceRef = lower.replace(
    /\b(?:this|these|the\s+uploaded|uploaded|from\s+this|using\s+this|use\s+this|in\s+this|iyi|izi|uru|ce|cette|ces)\s+(?:pdf|docx?|word|pptx?|powerpoint|xlsx?|excel|markdown|md|txt)(?:\s+(?:file|document))?\b/gi,
    ' '
  );
  const fallbackMatch = withoutSourceRef.match(
    /\b(pdf|docx|word(?:\s+document|\s+doc|\s+file|\s+report)?|pptx?|powerpoint(?:\s+presentation|\s+deck)?|presentation|slide\s*deck|slides|xlsx?|excel(?:\s+spreadsheet|\s+workbook|\s+file|\s+sheet)?|spreadsheet|workbook|markdown(?:\s+file|\s+document)?|\.md\b|md\s+file|plain\s+text|\.txt|txt\s+file)\b/i
  );
  if (fallbackMatch?.[1]) {
    return normalizeFormatToken(fallbackMatch[1]);
  }

  return undefined;
}

/**
 * Extracts all explicitly requested target output formats in order (deduplicated),
 * e.g. "Give me the answers in PDF and Word" -> ['pdf', 'docx'].
 */
export function detectExplicitTargetFormats(message: string): DocumentOutputFormat[] {
  const lower = String(message || '').toLowerCase();
  if (!lower.trim()) return [];

  // Strip references to uploaded/source documents so "convert this PDF to Word and PPTX" yields ['docx', 'pptx']
  const cleaned = lower.replace(
    /\b(?:this|these|the\s+uploaded|uploaded|from\s+(?:this|the)|using\s+(?:this|the)|use\s+(?:this|the)|attached|iyi|izi|uru|ce|cette|ces)\s+(?:pdf|docx?|word|pptx?|powerpoint|xlsx?|excel|markdown|md|txt)(?:\s+(?:file|document))?\b/gi,
    ' '
  );

  const tokenRe =
    /(?:^|[\s,;/(&+])(pdf|docx|word(?:\s+document|\s+doc|\s+file|\s+report)?|pptx?|powerpoint(?:\s+presentation|\s+deck)?|presentation|slide\s*deck|slides|xlsx?|excel(?:\s+spreadsheet|\s+workbook|\s+file|\s+sheet)?|spreadsheet|workbook|markdown(?:\s+file|\s+document)?|\.md|md\s+file|plain\s+text|\.txt|txt\s+file|txt)(?=$|[\s,;/).!?&+])/gi;

  const found: DocumentOutputFormat[] = [];
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(cleaned)) !== null) {
    const norm = normalizeFormatToken(match[1]);
    if (norm && !found.includes(norm)) {
      found.push(norm);
    }
  }
  return found;
}

function normalizeFormatToken(token: string): DocumentOutputFormat | undefined {
  const t = token.toLowerCase().trim();
  if (t.includes('pdf')) return 'pdf';
  if (t.includes('docx') || t.includes('word')) return 'docx';
  if (t.includes('pptx') || t.includes('ppt') || t.includes('powerpoint') || t.includes('presentation') || t.includes('slide')) return 'pptx';
  if (t.includes('xlsx') || t.includes('xls') || t.includes('excel') || t.includes('spreadsheet') || t.includes('workbook')) return 'xlsx';
  if (t.includes('markdown') || t === '.md' || t.startsWith('md ')) return 'md';
  if (t.includes('txt') || t.includes('plain text') || t.includes('text file')) return 'txt';
  return undefined;
}

export function buildClarification(lang: 'rw' | 'en' | 'fr'): string {
  if (lang === 'rw') {
    return 'Wifuza ko nkora iki kuri iyi dosiye: kuyisoma, kuyisobanura, gukora incamake, kuyikosora, kuyihindura mu bundi bwoko (nka PDF/DOCX/PPTX), cyangwa kuyikoresha nkora inyandiko nshya?';
  }
  if (lang === 'fr') {
    return 'Que souhaitez-vous que je fasse avec ce document : le lire, l’analyser, le résumer, le modifier, le convertir (PDF/DOCX/PPTX) ou l’utiliser pour créer un nouveau document ?';
  }
  return 'Would you like me to read it, analyze it, summarize it, edit it, convert it to another format, or use it to create a new document?';
}

export function getOperationCategoryForIntent(intent: DocumentIntent): DocumentOperationCategory {
  switch (intent) {
    case 'CREATE_DOCUMENT':
    case 'CREATE_FROM_SOURCE_DOCUMENT':
      return 'CREATE';
    case 'EDIT_DOCUMENT':
    case 'CONVERT_DOCUMENT':
      return 'EDIT_CONVERT';
    case 'READ_DOCUMENT':
    case 'ANALYZE_DOCUMENT':
    case 'SUMMARIZE_DOCUMENT':
    case 'EXTRACT_INFORMATION':
      return 'READ_ANALYZE';
    case 'AMBIGUOUS_DOCUMENT_REQUEST':
      return 'AMBIGUOUS';
    case 'NONE':
    default:
      return 'NORMAL_CHAT';
  }
}

export function hasExplicitNegativeFileConstraint(message: string): boolean {
  const lower = String(message || '').toLowerCase();
  if (!lower.trim()) return false;
  return /\b(?:don'?t|do\s+not|never|no\s+need\s+to|without|skip|avoid)\s+(?:creat(?:e|ing)|generat(?:e|ing)|mak(?:e|ing)|build(?:ing)?|export(?:ing)?|produc(?:e|ing)|return(?:ing)?|send(?:ing)?)\s+(?:a\s+|an\s+|any\s+|another\s+|new\s+)?(?:file|document|doc|pdf|docx|word|pptx|powerpoint|excel|xlsx|sheet|slides|deck|download)\b|\b(?:just|only)\s+(?:reply|answer|explain|respond|summarize|write)\s+(?:here|in\s+(?:the\s+)?chat|as\s+(?:plain\s+)?text)\b|\b(?:in\s+chat\s+only|chat\s+only|no\s+file\s+needed|no\s+download\s+needed)\b|\b(?:ntukore|ntugakore|ntuzakore|ntushake\s+gukora|udakoze)\s+(?:dosiye|inyandiko|pdf|docx|word|pptx|excel|file)\b|\b(?:subiza|sobanura|vuga)\s+(?:hano\s+gusa|mu\s+magambo\s+gusa)\b|\b(?:ne\s+(?:cr[ée]e|g[ée]n[èe]re|fais)\s+pas\s+de\s+(?:fichier|document|pdf|word|powerpoint|excel)|pas\s+de\s+(?:fichier|t[ée]l[ée]chargement)|sans\s+cr[ée]er\s+de\s+(?:fichier|document)|r[ée]ponds?\s+(?:ici\s+)?uniquement\s+dans\s+le\s+chat)\b/i.test(
    lower
  );
}

function hasExplicitLanguageOverride(message: string): 'rw' | 'en' | 'fr' | null {
  const text = String(message || '').trim();
  if (!text) return null;
  if (/\b(?:in\s+kinyarwanda|mu\s+kinyarwanda|mu\s+rurimi\s+rw['’]?ikinyarwanda)\b/i.test(text)) return 'rw';
  if (/\b(?:in\s+english|mu\s+cyongereza|en\s+anglais)\b/i.test(text)) return 'en';
  if (/\b(?:in\s+french|mu\s+gifaransa|en\s+fran[çc]ais)\b/i.test(text)) return 'fr';
  return null;
}

export function detectLengthPreference(message: string): DocumentLengthPreference | undefined {
  const lower = String(message || '').toLowerCase();
  if (/\b(?:one[\s-]page|1[\s-]page|single[\s-]page|fit\s+on\s+one\s+page|paji\s+imwe|une\s+page|1\s+page)\b/i.test(lower)) {
    return 'one_page';
  }
  if (/\b(?:short|brief|concise|compact|quick|simple\s+short|summary\s+only|ngufi|incamake\s+ngufi|court|bref)\b/i.test(lower)) {
    return 'short';
  }
  if (/\b(?:detailed|comprehensive|in[\s-]depth|thorough|extensive|complete|full[\s-]length|long|multi[\s-]page|irambuye|d[ée]taill[ée]|complet|approfondi)\b/i.test(lower)) {
    return 'detailed';
  }
  return undefined;
}

function detectExplicitChromePreferences(message: string): {
  requestedCoverPage?: boolean;
  requestedToc?: boolean;
} {
  const lower = String(message || '').toLowerCase();
  let requestedCoverPage: boolean | undefined;
  let requestedToc: boolean | undefined;

  if (/\b(?:no|without|skip|omit|don'?t\s+include|nta)\s+(?:a\s+)?(?:cover\s*page|title\s*page|front\s*page|page\s+de\s+garde)\b/i.test(lower)) {
    requestedCoverPage = false;
  } else if (/\b(?:with|include|add|create)\s+(?:a\s+)?(?:cover\s*page|title\s*page|page\s+de\s+garde)\b/i.test(lower)) {
    requestedCoverPage = true;
  }

  if (/\b(?:no|without|skip|omit|don'?t\s+include|nta)\s+(?:a\s+)?(?:table\s+of\s+contents|toc|index|ibirimo|table\s+des\s+mati[èe]res)\b/i.test(lower)) {
    requestedToc = false;
  } else if (/\b(?:with|include|add)\s+(?:a\s+)?(?:table\s+of\s+contents|toc|ibirimo|table\s+des\s+mati[èe]res)\b/i.test(lower)) {
    requestedToc = true;
  }

  return { requestedCoverPage, requestedToc };
}

function buildContextTextForTemplate(input: ClassifyDocumentIntentInput): string {
  const parts: string[] = [];
  if (input.previousAssistantContent && input.previousAssistantContent.trim()) {
    parts.push(input.previousAssistantContent.trim().slice(0, 1400));
  }
  if (Array.isArray(input.recentMessages) && input.recentMessages.length > 0) {
    const tail = input.recentMessages.slice(-3);
    for (const m of tail) {
      if (m?.text) parts.push(m.text.slice(0, 500));
    }
  }
  return parts.join(' ').trim();
}

const VALID_DOCUMENT_INTENTS: ReadonlySet<DocumentIntent> = new Set<DocumentIntent>([
  'READ_DOCUMENT',
  'ANALYZE_DOCUMENT',
  'SUMMARIZE_DOCUMENT',
  'EXTRACT_INFORMATION',
  'CREATE_DOCUMENT',
  'EDIT_DOCUMENT',
  'CONVERT_DOCUMENT',
  'CREATE_FROM_SOURCE_DOCUMENT',
  'AMBIGUOUS_DOCUMENT_REQUEST',
  'NONE',
]);

const VALID_OUTPUT_FORMATS: ReadonlySet<DocumentOutputFormat> = new Set<DocumentOutputFormat>([
  'pdf',
  'docx',
  'pptx',
  'xlsx',
  'txt',
  'md',
]);

export function classifyDocumentIntent(
  input: ClassifyDocumentIntentInput
): DocumentIntentClassification {
  const rawMessage = String(input.message || '').trim();
  const lower = rawMessage.toLowerCase();
  const attachments = (input.attachments || []).filter(isDocumentAttachment);
  const hasDocAttachments = attachments.length > 0;
  const hasPreviousDocs = (input.previousDocumentNames || []).length > 0;
  const hasRecentDocInHistory = (input.recentMessages || []).some(
    (m) => Boolean(m.documentName || m.generatedFormat)
  );
  const hasAnyDocContext = hasDocAttachments || hasPreviousDocs;
  const primarySourceFormat = hasDocAttachments ? detectFormatFromAttachment(attachments[0]) : undefined;
  const lang = detectRequestedLanguage(rawMessage, input.conversationLanguageHint || 'en');

  // Guard: TradingView chart analysis prompts are handled by the Vision chart analyzer, never document engine
  if (rawMessage.includes('[TRADINGVIEW CHART ANALYSIS]')) {
    return {
      intent: 'NONE',
      operationCategory: 'NORMAL_CHAT',
      confidence: 1,
      requestedLanguage: lang,
      usesUploadedSources: false,
      shouldGenerateFile: false,
      classificationSource: 'deterministic',
      reason: 'TradingView Vision chart analysis turn.',
    };
  }

  // Empty message with uploaded document -> ask clearly (never create!)
  if (!rawMessage && hasDocAttachments) {
    return {
      intent: 'AMBIGUOUS_DOCUMENT_REQUEST',
      operationCategory: 'AMBIGUOUS',
      confidence: 0.9,
      sourceFormat: primarySourceFormat,
      requestedLanguage: lang,
      usesUploadedSources: true,
      shouldGenerateFile: false,
      clarificationQuestion: buildClarification(lang),
      classificationSource: 'deterministic',
      reason: 'Document attached without explicit instructions.',
    };
  }

  // Guard: User explicitly told us NOT to generate a file
  if (hasExplicitNegativeFileConstraint(rawMessage)) {
    const intent: DocumentIntent = hasDocAttachments
      ? /\b(?:summarize|summarise|summary|incamake|r[ée]sum[ée])\b/i.test(lower)
        ? 'SUMMARIZE_DOCUMENT'
        : /\b(?:extract|list\s+all|kura|extrai)\b/i.test(lower)
          ? 'EXTRACT_INFORMATION'
          : /\b(?:read|soma|lire)\b/i.test(lower)
            ? 'READ_DOCUMENT'
            : 'ANALYZE_DOCUMENT'
      : 'NONE';
    return {
      intent,
      operationCategory: getOperationCategoryForIntent(intent),
      confidence: 0.96,
      sourceFormat: primarySourceFormat,
      requestedLanguage: lang,
      usesUploadedSources: hasDocAttachments,
      shouldGenerateFile: false,
      classificationSource: 'deterministic',
      reason: 'User explicitly requested no file creation.',
    };
  }

  const isAmbiguousPhrase =
    /^(?:work\s+on|handle|do\s+something\s+with|process|deal\s+with|look\s+at\s+this|check\s+this|kora\s+kuri|rebera\s+iyi|fasha\s+kuri|travaille\s+sur|traite|g[èe]re)\s+(?:this|the|my|iyi|uru|ce|cette|mon|ma)?\s*(?:document|doc|file|pdf|docx|pptx|xlsx|dosiye|inyandiko|fichier|rapport|presentation)?[\s.!?]*$/i.test(
      rawMessage
    );
  if (isAmbiguousPhrase && (hasAnyDocContext || hasRecentDocInHistory)) {
    return {
      intent: 'AMBIGUOUS_DOCUMENT_REQUEST',
      operationCategory: 'AMBIGUOUS',
      confidence: 0.9,
      sourceFormat: primarySourceFormat,
      requestedLanguage: lang,
      usesUploadedSources: hasDocAttachments || hasPreviousDocs,
      shouldGenerateFile: false,
      clarificationQuestion: buildClarification(lang),
      classificationSource: 'deterministic',
      reason: 'Generic instruction with document context — asking user to clarify before modifying or creating.',
    };
  }

  // Guard: Informational questions about what a file format is / how to open or do it manually (NEVER generate a file!)
  const isInformationalFormatQuestion =
    !hasDocAttachments &&
    /^(?:what\s+(?:is|are)|how\s+(?:do|can|to)\s+(?:i\s+)?(?:open|view|read|unzip|print|edit|save|convert|export|create|make)|why\s+(?:is|does|won't|can't)|difference\s+between|explain\s+(?:what|the\s+difference)|define|ni\s+iki|bisobanura\s+iki|qu'est-ce\s+que|comment\s+ouvrir)\b/i.test(
      lower
    ) &&
    !/\b(?:give\s+me|send\s+me|i\s+need|i\s+want|create\s+(?:a|an)\s+|generate\s+(?:a|an)\s+|make\s+me|nkorera|ntegurira|kora|mpa|mpereza)\b/i.test(
      lower
    );
  if (isInformationalFormatQuestion) {
    return {
      intent: 'NONE',
      operationCategory: 'NORMAL_CHAT',
      confidence: 0.95,
      requestedLanguage: lang,
      usesUploadedSources: false,
      shouldGenerateFile: false,
      classificationSource: 'deterministic',
      reason: 'Informational question about document formats — regular chat answer only.',
    };
  }

  const hasExplicitConvertVerb =
    /\b(?:convert|turn\s+(?:this|it|that|the\s+\w+)\s+into|transform(?:e[r]?)?\s+(?:this|it|that|ceci|cela)\s+(?:into|en)|export(?:er)?(?:\s+(?:this|it|that|ceci|cela))?\s+(?:as|to|into|on|en|vers|comme)|change\s+(?:this|it|the\s+format)\s+(?:to|into)|save(?:\s+(?:this|it|that))?\s+(?:as|on|in)|download(?:\s+(?:this|it|that))?\s+(?:as|in|on)|put\s+(?:this|it|that|these\s+\w+)\s+(?:in|into|on)|format\s+(?:this|it|that)\s+(?:as|in|into|on)|output\s+(?:this|it|that)\s+(?:as|in|into|on)|package\s+(?:this|it|that|your\s+\w+)\s+(?:as|in|into|on)|(?:give|send|provide|deliver)\s+(?:me\s+|us\s+)?(?:this|it|that|these\s+\w+)\s+(?:in|as|into|on)|i\s+(?:want|need)\s+(?:this|it|that)\s+(?:in|as|into|on)|mpindurira|bimpindurire|bishyire\s+(?:muri|mu\s+bwoko\s+bwa)|bikore\s+muri|shyira\s+(?:ibi|iyo|iyi)\s+muri|mpa\s+(?:ibi|ibyo|iyi)\s+(?:muri|mu)|hindura\s+(?:iyi|uru|iki|dosiye|pdf|docx|word|ppt|pptx|excel|xlsx)|convertis?|convertir|mets[\s-]+(?:ceci|cela|ça)\s+en|donne[\s-]*moi\s+(?:ceci|cela|ça)\s+en|je\s+veux\s+(?:ceci|cela|ça)\s+en)\b/i.test(
      lower
    );

  const hasExplicitEditVerb =
    /\b(?:correct|fix|proofread|revise|update|modify|edit|rewrite\s+(?:this|the)|add\s+(?:a|an|the)?\s*(?:conclusion|table|section|page|summary|header|footer|intro|introduction)\s+to|remove\s+(?:section|page|paragraph)|change\s+the\s+title\s+of|improve\s+the\s+formatting\s+of|kosora|vugurura|hindura\s+umutwe|ongeramo|corrige|modifier?|am[ée]liore\s+la\s+mise\s+en\s+forme)\b/i.test(
      lower
    );

  const hasExplicitCreateVerb =
    /\b(?:create|generate|make\s+(?:me\s+)?(?:a|an|it|this)?|build\s+(?:me\s+)?(?:a|an|this)?|draft\s+(?:me\s+)?(?:a|an)?|produce\s+(?:me\s+)?(?:a|an)?|prepare\s+(?:me\s+)?(?:a|an)?|put\s+together|package(?:\s+this|\s+that|\s+it|\s+your)?|compile(?:\s+into)?|write\s+(?:me\s+)?(?:a|an)?\s*(?:professional\s+|full\s+|complete\s+|detailed\s+|short\s+|concise\s+|simple\s+|one[\s-]page\s+|academic\s+|formal\s+)?(?:report|pdf|docx|word|pptx|powerpoint|presentation|deck|spreadsheet|excel|workbook|proposal|cv|resume|letter|minutes|documentation|handout|study\s+notes|revision\s+notes|research\s+paper|business\s+plan|assignment|guide)|give\s+me\s+(?:a|an|the|it|this|that)|send\s+(?:me\s+)?(?:a|an|the|this|that|it)|provide\s+(?:me\s+)?(?:a|an|the|this|that)|deliver\s+(?:a|an|the|this|that)|i\s+(?:need|want)\s+(?:a|an|the|this|that)|download(?:\s+(?:this|that|it))?\s+(?:as|in|on)|format(?:\s+(?:this|that|it))?\s+(?:as|in|on)|output(?:\s+(?:this|that|it))?\s+(?:as|in|on)|export(?:\s+this|\s+that|\s+it)?\s+(?:as|to|into|on)|save(?:\s+this|\s+that|\s+it)?\s+(?:as|on|in)|put(?:\s+this|\s+that|\s+it|\s+these\s+\w+)?\s+(?:in|into|on)|turn(?:\s+this|\s+that|\s+it|\s+your\s+\w+\s+\w+)?\s+into|combine\s+these\s+(?:documents|files)|merge\s+these\s+(?:documents|files)|nkorera|ntegurira|nkorerera|binkorere|mpereza|ndifuza|ndashaka|ndabishaka|kora\s+(?:pdf|docx|word|pptx|powerpoint|excel|xlsx|raporo|inyandiko|ibaruwa|umushinga|incamake|file|dosiye|presentation|slides?)|nkora\s+(?:pdf|docx|word|pptx|powerpoint|excel|xlsx)|mpa\s+(?:ibi|ibyo|pdf|docx|word|pptx|powerpoint|excel|xlsx|raporo|inyandiko|ibaruwa|dosiye)|cr[ée]er?|cr[ée]e[\s-]*moi|g[ée]n[èe]re|pr[ée]par(?:e|er)[\s-]*(?:moi)?|r[ée]dige[\s-]*moi|fais[\s-]*moi|fais\s+(?:un|une|en\s+un)|donne[\s-]*moi\s+(?:un|une|ceci|cela)|je\s+veux\s+(?:un|une|ceci|cela)|j'ai\s+besoin\s+d')\b/i.test(
      lower
    );

  const referencesPreviousResponse =
    !hasDocAttachments &&
    /\b(?:this|that|it|(?:these|the)\s+(?:answers|notes|points|items|results|summary|list|explanation)|your\s+(?:last|previous)\s+(?:answer|response|message|reply|summary|notes|explanation|text)|what\s+you\s+(?:just\s+)?(?:wrote|said|generated|explained|gave)|above|the\s+above|earlier\s+message|version\s+of\s+this|ibi(?:\s+umaze)?|ibyo(?:\s+umaze)?|igisubizo\s+cyawe|ubutumwa\s+buheruka|ceci|cela|ce\s+que\s+tu\s+viens|ta\s+derni[èe]re\s+r[ée]ponse|la\s+r[ée]ponse\s+pr[ée]c[ée]dente)\b/i.test(
      lower
    );

  const referencesUploadedSource =
    /\b(?:this\s+(?:pdf|doc|docx|word|ppt|pptx|powerpoint|xls|xlsx|excel|spreadsheet|file|document|presentation|slide|report|notes)|these\s+(?:documents|files|notes|pdfs)|uploaded\s+(?:pdf|doc|docx|file|document|files)|from\s+(?:this|the|these)\s+(?:pdf|doc|docx|file|document|files|notes|material)|using\s+(?:this|the|these)\s+(?:pdf|doc|docx|file|document|files|notes)|use\s+(?:this|the|these)\s+(?:pdf|doc|docx|file|document|files|notes)|based\s+on\s+(?:this|the|these)|iyi\s+(?:dosiye|pdf|docx|word|pptx|excel|xlsx|nyandiko|raporo)|izi\s+(?:dosiye|nyandiko)|ukoresheje\s+(?:iyi|izi|uru)|uvuye\s+muri\s+(?:iyi|izi)|ce\s+(?:pdf|document|fichier|rapport)|ces\s+(?:documents|fichiers)|[àa]\s+partir\s+de\s+(?:ce|ces|cette))\b/i.test(
      lower
    );

  const hasReadVerb =
    /\b(?:read|open|show\s+what(?:'s|\s+is)\s+in|what\s+does\s+this\s+say|tell\s+me\s+what\s+is\s+in|soma|nsomere|mbona\s+iki\s+muri|lire|lis|qu'est-ce\s+qui\s+est\s+dans)\b/i.test(
      lower
    );
  const hasSummarizeVerb =
    /\b(?:summarize|summarise|summary|tldr|tl;dr|key\s+points|main\s+points|overview|incamake|nsomeye\s+incamake|r[ée]sume|r[ée]sum[ée]|synth[èe]se)\b/i.test(
      lower
    );
  const hasExtractVerb =
    /\b(?:extract|list\s+all|find\s+all|pull\s+out|grab\s+all|get\s+all\s+(?:questions|tables|dates|names|numbers|facts|references|items)|kura(?:mo)?|shakamo|toranyamo|extrais?|extraire|liste\s+toutes?)\b/i.test(
      lower
    );
  const hasAnalyzeVerb =
    /\b(?:analyze|analyse|explain|interpret|review|compare|evaluate|critique|audit|check|verify|answer\s+(?:from|based\s+on)|sesengura|sobanura|nsobanurira|gereranya|analyse|explique|compare|[ée]value)\b/i.test(
      lower
    );

  const explicitTargetFormat = detectExplicitTargetFormat(rawMessage);
  const explicitTargetFormats = detectExplicitTargetFormats(rawMessage);
  const multiFormatField = explicitTargetFormats.length > 1 ? { targetFormats: explicitTargetFormats } : {};
  const mentionsFileFormatExplicitly = Boolean(explicitTargetFormat || explicitTargetFormats.length > 0);
  const mentionsDocumentArtifactNoun =
    /\b(?:document|doc|inyandiko|dosiye|fichier|report|raporo|rapport|proposal|umushinga|proposition|presentation|powerpoint|slide\s*deck|slides|deck|spreadsheet|excel|workbook|markdown|cv|resume|curriculum\s*vitae|meeting\s+minutes|minutes\s+of|professional\s+letter|cover\s+letter|ibaruwa|handout|study\s+notes|revision\s+notes|technical\s+doc(?:umentation)?|research\s+paper|editable\s+word(?:\s+document)?|pdf\s+document|word\s+document)\b/i.test(
      lower
    );

  // 1) Explicit CONVERSION (only when a document source exists and target format differs or convert verb used)
  if (hasExplicitConvertVerb && hasAnyDocContext && explicitTargetFormat && !referencesPreviousResponse) {
    const isCreativeRestructure =
      /\b(?:use\s+(?:this|these)|using\s+(?:this|these)|turn\s+.+\s+into\s+(?:study\s+notes|revision\s+notes|a\s+presentation|slides|a\s+report)|create\s+(?:a|an)\s+(?:new|professional)?\s*(?:powerpoint|presentation|report|study\s+notes|revision\s+notes|guide)|ukoresheje|kora\s+(?:powerpoint|raporo|incamake))\b/i.test(
        lower
      );
    if (!isCreativeRestructure) {
      return {
        intent: 'CONVERT_DOCUMENT',
        operationCategory: 'EDIT_CONVERT',
        confidence: 0.94,
        sourceFormat: primarySourceFormat,
        targetFormat: explicitTargetFormat,
        ...multiFormatField,
        templateId: selectTemplateForRequest(rawMessage, explicitTargetFormat).id,
        requestedLanguage: lang,
        usesUploadedSources: true,
        shouldGenerateFile: true,
        classificationSource: 'deterministic',
        reason: `Explicit conversion requested to ${explicitTargetFormat.toUpperCase()}.`,
      };
    }
  }

  // 2) Explicit CREATE_FROM_SOURCE_DOCUMENT
  if (
    hasAnyDocContext &&
    (hasExplicitCreateVerb || /\b(?:turn\s+this|combine\s+these|merge\s+these|use\s+(?:this|these)|using\s+(?:this|these)|based\s+on\s+this|koresha\s+(?:iyi|izi)|ukoresheje)\b/i.test(lower)) &&
    (referencesUploadedSource || hasDocAttachments) &&
    (explicitTargetFormat || mentionsDocumentArtifactNoun || /\b(?:combine|merge|turn\s+.+\s+into\s+(?:study\s+notes|revision\s+notes|questions))\b/i.test(lower))
  ) {
    const independentTopicCreate =
      /\b(?:create|generate|make|build|draft|write|give\s+me|send\s+me|i\s+need|i\s+want|nkorera|ntegurira|kora|mpa|cr[ée]e)\s+(?:me\s+)?(?:a\s+|an\s+)?(?:new\s+|professional\s+|detailed\s+|full\s+)?(?:pdf|docx|word|pptx|powerpoint|excel|xlsx|report|presentation|document|proposal|cv|resume|letter|raporo|inyandiko)\s+(?:about|on|for|regarding|kuri|ku\s+bijyanye|sur)\b/i.test(
        lower
      ) && !referencesUploadedSource;

    if (independentTopicCreate) {
      const targetFmt: DocumentOutputFormat = explicitTargetFormat || (/(?:presentation|slides|powerpoint|deck)/i.test(lower) ? 'pptx' : /(?:excel|spreadsheet|workbook)/i.test(lower) ? 'xlsx' : 'pdf');
      return {
        intent: 'CREATE_DOCUMENT',
        operationCategory: 'CREATE',
        confidence: 0.93,
        targetFormat: targetFmt,
        templateId: selectTemplateForRequest(rawMessage, targetFmt).id,
        requestedLanguage: lang,
        usesUploadedSources: false,
        shouldGenerateFile: true,
        classificationSource: 'deterministic',
        reason: 'Independent document creation requested despite an attached file (source not referenced).',
      };
    }

    const wantsOutputFile =
      Boolean(explicitTargetFormat) ||
      /\b(?:as\s+a?\s*(?:pdf|docx|word|pptx|powerpoint|xlsx|excel|txt|file|document)|give\s+me\s+(?:a|the)\s+(?:file|pdf|docx|word|pptx|excel|download)|downloadable|combine\s+these|merge\s+these|create\s+(?:a|an)\s+(?:professional\s+|new\s+)?(?:report|presentation|deck|powerpoint|word|docx|pdf|excel|xlsx|study\s+notes|revision\s+notes)|nkorera\s+(?:raporo|pdf|docx|word|pptx|powerpoint|excel|inyandiko)|kora\s+(?:raporo|pdf|docx|word|pptx|powerpoint|excel))\b/i.test(
        lower
      );

    if (wantsOutputFile) {
      const targetFmt: DocumentOutputFormat =
        explicitTargetFormat ||
        (/(?:presentation|slides|powerpoint|deck)/i.test(lower)
          ? 'pptx'
          : /(?:excel|spreadsheet|workbook|table\s+file|budget)/i.test(lower)
            ? 'xlsx'
            : /(?:editable|word|docx|revision\s+notes|study\s+notes)/i.test(lower)
              ? 'docx'
              : 'pdf');
      return {
        intent: 'CREATE_FROM_SOURCE_DOCUMENT',
        operationCategory: 'CREATE',
        confidence: 0.92,
        sourceFormat: primarySourceFormat,
        targetFormat: targetFmt,
        templateId: selectTemplateForRequest(rawMessage, targetFmt).id,
        requestedLanguage: lang,
        usesUploadedSources: true,
        shouldGenerateFile: true,
        classificationSource: 'deterministic',
        reason: `Creating new ${targetFmt.toUpperCase()} document from uploaded source document(s).`,
      };
    }
  }

  // 3) Explicit EDIT_DOCUMENT (must reference existing doc or have doc attached, NEVER silently overwrite!)
  if (hasExplicitEditVerb && hasAnyDocContext && (referencesUploadedSource || hasDocAttachments)) {
    const targetFmt: DocumentOutputFormat = explicitTargetFormat || primarySourceFormat || 'docx';
    return {
      intent: 'EDIT_DOCUMENT',
      operationCategory: 'EDIT_CONVERT',
      confidence: 0.9,
      sourceFormat: primarySourceFormat,
      targetFormat: targetFmt,
      templateId: selectTemplateForRequest(rawMessage, targetFmt).id,
      requestedLanguage: lang,
      usesUploadedSources: true,
      shouldGenerateFile: true,
      classificationSource: 'deterministic',
      reason: `Editing existing document into a new validated ${targetFmt.toUpperCase()} file.`,
    };
  }

  // 4) Standalone CREATE_DOCUMENT or explicit export of the previous assistant response
  const isDirectShortFormatRequest =
    !hasDocAttachments &&
    explicitTargetFormat &&
    /^(?:pdf|docx|word|pptx?|powerpoint|xlsx?|excel)\s+(?:about|on|for|of|ya|y'|kuri|sur)\b/i.test(lower);

  const implicitPreviousExport =
    !hasDocAttachments &&
    /^(?:please\s+)?(?:convert|export|save|download|turn|format|output|put|package|bikore|bishyire)\s+(?:to|into|as|in|muri|mu)\s+(?:a\s+|an\s+)?(?:pdf|docx|word|pptx?|powerpoint|xlsx?|excel|markdown|md|txt)(?:\s+file|\s+format)?[\s.!?]*$/i.test(
      lower
    );

  const hasExplicitFormatDeliveryPhrase =
    !hasDocAttachments &&
    !isInformationalFormatQuestion &&
    Boolean(explicitTargetFormat) &&
    /\b(?:in|into|as|to|on|muri|mu\s+buryo\s+bwa|en|vers)\s+(?:a\s+|an\s+|the\s+|un\s+|une\s+|new\s+|editable\s+|downloadable\s+|formatted\s+)?(?:pdf|docx|word(?:\s+document|\s+doc|\s+file)?|pptx?|powerpoint(?:\s+presentation|\s+deck)?|xlsx?|excel(?:\s+spreadsheet|\s+workbook|\s+file)?|markdown|md|txt|plain\s+text|text\s+file)(?:\s+format|\s+file)?(?:\s*(?:,|and|&|na|et)\s*(?:a\s+|an\s+)?(?:pdf|docx|word(?:\s+document|\s+doc|\s+file)?|pptx?|powerpoint(?:\s+presentation|\s+deck)?|xlsx?|excel(?:\s+spreadsheet|\s+workbook|\s+file)?|markdown|md|txt|plain\s+text|text\s+file))*[\s.!?]*$/i.test(
      lower
    ) &&
    !/^(?:is|was|are|were|does|did|can\s+(?:a|an|this)|why|what|when|where|who)\b/i.test(lower);

  const lengthPreference = detectLengthPreference(rawMessage);
  const chromePrefs = detectExplicitChromePreferences(rawMessage);
  const contextTextForTpl = buildContextTextForTemplate(input);

  if (
    (hasExplicitCreateVerb || hasExplicitConvertVerb || isDirectShortFormatRequest || hasExplicitFormatDeliveryPhrase) &&
    (mentionsFileFormatExplicitly || mentionsDocumentArtifactNoun)
  ) {
    const isNonDocumentMedia = /\b(?:image|photo|picture|logo|song|music|video|ifoto|igishushanyo|indirimbo|code\s+snippet|function\s+in|react\s+component|sql\s+query)\b/i.test(
      lower
    );
    const isUnitConversion = !mentionsFileFormatExplicitly && !mentionsDocumentArtifactNoun;
    if (!isUnitConversion && (!isNonDocumentMedia || mentionsFileFormatExplicitly)) {
      const targetFmt: DocumentOutputFormat =
        explicitTargetFormat ||
        (/(?:presentation|slides|powerpoint|deck)/i.test(lower)
          ? 'pptx'
          : /(?:excel|spreadsheet|workbook|financial\s+sheet|budget\s+sheet)/i.test(lower)
            ? 'xlsx'
            : /(?:word|letter|ibaruwa|minutes|inama|cv|resume|editable)/i.test(lower)
              ? 'docx'
              : 'pdf');
      const isExportPrev = Boolean(referencesPreviousResponse || implicitPreviousExport);
      const selectedTpl = selectTemplateForRequest(
        rawMessage,
        targetFmt,
        isExportPrev ? contextTextForTpl : undefined
      );
      return {
        intent: 'CREATE_DOCUMENT',
        operationCategory: 'CREATE',
        confidence: 0.91,
        targetFormat: targetFmt,
        ...multiFormatField,
        templateId: selectedTpl.id,
        ...(lengthPreference ? { lengthPreference } : {}),
        ...(typeof chromePrefs.requestedCoverPage === 'boolean' ? { requestedCoverPage: chromePrefs.requestedCoverPage } : {}),
        ...(typeof chromePrefs.requestedToc === 'boolean' ? { requestedToc: chromePrefs.requestedToc } : {}),
        requestedLanguage: lang,
        usesUploadedSources: false,
        shouldGenerateFile: true,
        exportsPreviousResponse: isExportPrev || undefined,
        classificationSource: 'deterministic',
        reason: isExportPrev
          ? `Exporting previous assistant response into a new ${targetFmt.toUpperCase()} document.`
          : `Standalone generation of a new ${targetFmt.toUpperCase()} document.`,
      };
    }
  }

  // 5) Reading / Analyzing / Summarizing / Extracting (STRICT: NEVER generate a file!)
  if (hasAnyDocContext) {
    if (hasExtractVerb) {
      return {
        intent: 'EXTRACT_INFORMATION',
        operationCategory: 'READ_ANALYZE',
        confidence: 0.9,
        sourceFormat: primarySourceFormat,
        requestedLanguage: lang,
        usesUploadedSources: true,
        shouldGenerateFile: false,
        classificationSource: 'deterministic',
        reason: 'Information extraction requested from uploaded document (no file generation).',
      };
    }
    if (hasSummarizeVerb) {
      return {
        intent: 'SUMMARIZE_DOCUMENT',
        operationCategory: 'READ_ANALYZE',
        confidence: 0.91,
        sourceFormat: primarySourceFormat,
        requestedLanguage: lang,
        usesUploadedSources: true,
        shouldGenerateFile: false,
        classificationSource: 'deterministic',
        reason: 'Summary requested in chat only (no file generation).',
      };
    }
    if (hasReadVerb) {
      return {
        intent: 'READ_DOCUMENT',
        operationCategory: 'READ_ANALYZE',
        confidence: 0.9,
        sourceFormat: primarySourceFormat,
        requestedLanguage: lang,
        usesUploadedSources: true,
        shouldGenerateFile: false,
        classificationSource: 'deterministic',
        reason: 'Direct document reading requested (no file generation).',
      };
    }
    if (hasAnalyzeVerb || hasDocAttachments) {
      return {
        intent: 'ANALYZE_DOCUMENT',
        operationCategory: 'READ_ANALYZE',
        confidence: hasAnalyzeVerb ? 0.88 : 0.72,
        sourceFormat: primarySourceFormat,
        requestedLanguage: lang,
        usesUploadedSources: true,
        shouldGenerateFile: false,
        classificationSource: 'deterministic',
        reason: 'Document analysis / Q&A requested in chat (no file generation).',
      };
    }
  }

  return {
    intent: 'NONE',
    operationCategory: 'NORMAL_CHAT',
    confidence: 0.9,
    requestedLanguage: lang,
    usesUploadedSources: false,
    shouldGenerateFile: false,
    classificationSource: 'deterministic',
    reason: 'Regular conversational request without document operation.',
  };
}

/**
 * Decides whether a message warrants invoking the semantic LLM intent classifier.
 * Pure casual chat (greetings, coding Q&A, trivia, no attachments, no prior doc context,
 * and no file/export/deliverable concepts) runs at 0ms without blocking on an extra LLM hop.
 */
export function shouldInvokeSemanticIntentClassifier(
  input: ClassifyDocumentIntentInput,
  baseline?: DocumentIntentClassification
): boolean {
  const rawMessage = String(input.message || '').trim();
  const base = baseline || classifyDocumentIntent(input);

  if (rawMessage.includes('[TRADINGVIEW CHART ANALYSIS]')) return false;
  const docAttachments = (input.attachments || []).filter(isDocumentAttachment);
  if (!rawMessage && docAttachments.length > 0) return false;
  if (!rawMessage) return false;
  if (hasExplicitNegativeFileConstraint(rawMessage)) return false;

  // Always invoke semantic LLM understanding when document attachments or recent document history exist
  if (docAttachments.length > 0) return true;
  if ((input.previousDocumentNames || []).length > 0) return true;
  if ((input.recentMessages || []).some((m) => Boolean(m.documentName || m.generatedFormat))) return true;
  if (base.intent !== 'NONE') return true;

  const lower = rawMessage.toLowerCase();

  // Semantic domain cues (formats, artifacts, packaging/printing/exporting/editing/converting across EN/RW/FR/SW)
  const hasDocumentSemanticCue =
    /\b(?:pdf|docx?|word|pptx?|powerpoint|xlsx?|xls|excel|csv|txt|markdown|\.md|spreadsheet|workbook|slide\s*deck|slides?|deck|presentation|document|file|report|proposal|letter|resume|cv|minutes|handout|brochure|leaflet|manual|guidebook|whitepaper|memo|notes|outline|printable|download(?:able)?|export(?:er)?|package|pack\s+(?:this|that|it)|deliverable|copy|version|convert(?:is|ir)?|transform(?:er)?|edit(?:er)?|revise|proofread|modify|modifier|summarize|summarise|summary|extract(?:ion)?|attached|attachment|uploaded|dosiye|inyandiko|raporo|ibaruwa|umushinga|incamake|bika|hindura|kosora|vugurura|mpindurira|bimpindurire|bishyire|bikore|soma|nsomere|sesengura|sobanura|nkorera|ntegurira|mpereza|fichier|rapport|pr[ée]sentation|diapo|tableau|tableur|feuille|t[ée]l[ée]charger|imprimer|r[ée]sum[ée]|corriger|faili|ripoti|nyaraka)\b/i.test(
      lower
    );
  if (hasDocumentSemanticCue) return true;

  // Deictic packaging/formatting cue when a prior assistant message exists (e.g. "turn that into something printable", "give me that in French Word")
  const hasPrevAssistant =
    Boolean(input.hasPreviousAssistantResponse) ||
    (input.recentMessages || []).some((m) => m.sender === 'assistant' && m.text.trim().length > 0);
  if (
    hasPrevAssistant &&
    /\b(?:this|that|it|above|last|previous|answer|response|reply|ibi|ibyo|ceci|cela|r[ée]ponse)\b/i.test(lower) &&
    /\b(?:turn|make|put|save|print|keep|format|share|send|give|deliver|compile|pack|write|prepare|translate|bikore|bishyire|mpa|mets|donne|fais)\b/i.test(
      lower
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Deterministic safety guardrails applied on top of semantic LLM classification.
 * Enforces operation invariants, uploaded-file separation, negative constraints, and valid enums.
 */
export function applyDeterministicIntentGuardrails(
  candidate: Partial<DocumentIntentClassification> & { resolvedTopic?: string; classificationSource?: DocumentIntentClassification['classificationSource'] },
  input: ClassifyDocumentIntentInput,
  baseline?: DocumentIntentClassification
): DocumentIntentClassification {
  const base = baseline || classifyDocumentIntent(input);
  const rawMessage = String(input.message || '').trim();
  const attachments = (input.attachments || []).filter(isDocumentAttachment);
  const hasDocAttachments = attachments.length > 0;
  const primarySourceFormat = hasDocAttachments ? detectFormatFromAttachment(attachments[0]) : undefined;

  if (rawMessage.includes('[TRADINGVIEW CHART ANALYSIS]')) {
    return { ...base, operationCategory: 'NORMAL_CHAT', shouldGenerateFile: false };
  }
  if (!rawMessage && hasDocAttachments) {
    return { ...base, operationCategory: 'AMBIGUOUS', shouldGenerateFile: false };
  }
  if (hasExplicitNegativeFileConstraint(rawMessage)) {
    const safeIntent: DocumentIntent = hasDocAttachments
      ? base.intent !== 'NONE' && !base.shouldGenerateFile
        ? base.intent
        : 'ANALYZE_DOCUMENT'
      : 'NONE';
    return {
      intent: safeIntent,
      operationCategory: getOperationCategoryForIntent(safeIntent),
      confidence: Math.max(0.95, Number(candidate.confidence) || 0.95),
      sourceFormat: primarySourceFormat,
      requestedLanguage: base.requestedLanguage,
      usesUploadedSources: hasDocAttachments,
      shouldGenerateFile: false,
      classificationSource: candidate.classificationSource || base.classificationSource || 'deterministic',
      reason: 'Deterministic guardrail honored explicit instruction not to generate a file.',
    };
  }

  // Validate intent enum
  let intent: DocumentIntent =
    candidate.intent && VALID_DOCUMENT_INTENTS.has(candidate.intent)
      ? candidate.intent
      : base.intent;

  // Validate language (respect explicit user override such as "in French" / "in English" / "in Kinyarwanda")
  const langOverride = hasExplicitLanguageOverride(rawMessage);
  const requestedLanguage: 'rw' | 'en' | 'fr' = langOverride
    ? langOverride
    : candidate.requestedLanguage === 'rw' ||
        candidate.requestedLanguage === 'en' ||
        candidate.requestedLanguage === 'fr'
      ? candidate.requestedLanguage
      : base.requestedLanguage;

  // Guard: If no document attachments exist on the current request, convert/edit/create-from-source
  // cannot blindly run without attachments — check whether this is actually exporting previous assistant response
  const hasPrevAssistant =
    Boolean(input.hasPreviousAssistantResponse) ||
    (input.recentMessages || []).some((m) => m.sender === 'assistant' && m.text.trim().length > 0);

  let usesUploadedSources = Boolean(candidate.usesUploadedSources);
  let exportsPreviousResponse = Boolean(candidate.exportsPreviousResponse);

  if (!hasDocAttachments && (intent === 'CONVERT_DOCUMENT' || intent === 'CREATE_FROM_SOURCE_DOCUMENT' || intent === 'EDIT_DOCUMENT')) {
    if (exportsPreviousResponse || hasPrevAssistant) {
      intent = 'CREATE_DOCUMENT';
      exportsPreviousResponse = true;
      usesUploadedSources = false;
    } else if ((input.previousDocumentNames || []).length === 0) {
      // No document uploaded at all
      usesUploadedSources = false;
      if (intent === 'CONVERT_DOCUMENT') {
        intent = base.intent === 'CREATE_DOCUMENT' ? 'CREATE_DOCUMENT' : 'NONE';
      }
    }
  }

  if (hasDocAttachments) {
    if (
      intent === 'READ_DOCUMENT' ||
      intent === 'ANALYZE_DOCUMENT' ||
      intent === 'SUMMARIZE_DOCUMENT' ||
      intent === 'EXTRACT_INFORMATION' ||
      intent === 'CONVERT_DOCUMENT' ||
      intent === 'EDIT_DOCUMENT' ||
      intent === 'CREATE_FROM_SOURCE_DOCUMENT'
    ) {
      usesUploadedSources = true;
      exportsPreviousResponse = false;
    } else if (intent === 'CREATE_DOCUMENT' && !usesUploadedSources) {
      exportsPreviousResponse = false;
    }
  }

  // Informational format question guardrail ("What is a PDF?", "How do I open a DOCX?", "Why won't Excel open?")
  if (base.intent === 'NONE' && base.confidence >= 0.94 && !hasDocAttachments) {
    intent = 'NONE';
  }

  const isFileCreatingIntent =
    intent === 'CREATE_DOCUMENT' ||
    intent === 'CREATE_FROM_SOURCE_DOCUMENT' ||
    intent === 'EDIT_DOCUMENT' ||
    intent === 'CONVERT_DOCUMENT';

  let shouldGenerateFile = isFileCreatingIntent && candidate.shouldGenerateFile !== false;
  if (!isFileCreatingIntent) {
    shouldGenerateFile = false;
  }

  let targetFormat: DocumentOutputFormat | undefined;
  if (shouldGenerateFile) {
    const rawFmt = candidate.targetFormat;
    const explicitFmt = detectExplicitTargetFormat(rawMessage);
    if (rawFmt && VALID_OUTPUT_FORMATS.has(rawFmt)) {
      targetFormat = rawFmt;
    } else if (explicitFmt) {
      targetFormat = explicitFmt;
    } else if (base.targetFormat) {
      targetFormat = base.targetFormat;
    } else if (intent === 'EDIT_DOCUMENT' && primarySourceFormat) {
      targetFormat = primarySourceFormat;
    } else {
      targetFormat = 'pdf';
    }
  }

  // Never trigger file creation if attachment exists and baseline + semantic didn't detect any file generation intent
  let targetFormats: DocumentOutputFormat[] | undefined;
  if (!shouldGenerateFile) {
    targetFormat = undefined;
  } else {
    const merged: DocumentOutputFormat[] = [];
    const addUnique = (fmt: unknown) => {
      if (typeof fmt === 'string' && VALID_OUTPUT_FORMATS.has(fmt as DocumentOutputFormat)) {
        const typed = fmt as DocumentOutputFormat;
        if (!merged.includes(typed)) merged.push(typed);
      }
    };
    if (Array.isArray(candidate.targetFormats)) {
      for (const f of candidate.targetFormats) addUnique(f);
    }
    for (const f of detectExplicitTargetFormats(rawMessage)) {
      addUnique(f);
    }
    if (Array.isArray(base.targetFormats)) {
      for (const f of base.targetFormats) addUnique(f);
    }
    if (targetFormat) addUnique(targetFormat);
    if (merged.length > 1) {
      targetFormats = merged;
      targetFormat = merged[0];
    }
  }

  const operationCategory = getOperationCategoryForIntent(intent);
  const resolvedTopic =
    typeof candidate.resolvedTopic === 'string' && candidate.resolvedTopic.trim()
      ? candidate.resolvedTopic.trim().slice(0, 120)
      : undefined;

  const contextForTpl = [
    resolvedTopic || '',
    exportsPreviousResponse ? buildContextTextForTemplate(input) : '',
  ]
    .filter(Boolean)
    .join(' ');

  const candidateTemplateId: DocumentTemplateId | undefined = isValidTemplateId(candidate.templateId)
    ? candidate.templateId
    : undefined;

  const explicitPromptTpl =
    shouldGenerateFile && targetFormat
      ? selectTemplateForRequest(rawMessage, targetFormat)
      : undefined;

  // Prefer explicit non-default template from prompt, else validated LLM semantic template, else context-derived template
  const templateId =
    shouldGenerateFile && targetFormat
      ? candidateTemplateId ||
        (explicitPromptTpl && explicitPromptTpl.id !== 'general_document'
          ? explicitPromptTpl.id
          : selectTemplateForRequest(rawMessage, targetFormat, contextForTpl).id)
      : undefined;

  const lengthPreference: DocumentLengthPreference | undefined =
    detectLengthPreference(rawMessage) ||
    (candidate.lengthPreference === 'one_page' ||
    candidate.lengthPreference === 'short' ||
    candidate.lengthPreference === 'standard' ||
    candidate.lengthPreference === 'detailed'
      ? candidate.lengthPreference
      : base.lengthPreference);

  const chromePrefs = detectExplicitChromePreferences(rawMessage);
  const requestedCoverPage =
    typeof chromePrefs.requestedCoverPage === 'boolean'
      ? chromePrefs.requestedCoverPage
      : typeof candidate.requestedCoverPage === 'boolean'
        ? candidate.requestedCoverPage
        : base.requestedCoverPage;
  const requestedToc =
    typeof chromePrefs.requestedToc === 'boolean'
      ? chromePrefs.requestedToc
      : typeof candidate.requestedToc === 'boolean'
        ? candidate.requestedToc
        : base.requestedToc;

  const clarificationQuestion =
    intent === 'AMBIGUOUS_DOCUMENT_REQUEST'
      ? (typeof candidate.clarificationQuestion === 'string' && candidate.clarificationQuestion.trim()
          ? candidate.clarificationQuestion.trim()
          : buildClarification(requestedLanguage))
      : undefined;

  const rawConfidence = Number(candidate.confidence);
  const confidence = Number.isFinite(rawConfidence)
    ? Math.max(0.05, Math.min(1, rawConfidence))
    : base.confidence;

  return {
    intent,
    operationCategory,
    confidence,
    ...(targetFormat ? { targetFormat } : {}),
    ...(targetFormats && targetFormats.length > 1 ? { targetFormats } : {}),
    ...(primarySourceFormat ? { sourceFormat: primarySourceFormat } : {}),
    ...(templateId ? { templateId } : {}),
    ...(lengthPreference ? { lengthPreference } : {}),
    ...(typeof requestedCoverPage === 'boolean' ? { requestedCoverPage } : {}),
    ...(typeof requestedToc === 'boolean' ? { requestedToc } : {}),
    requestedLanguage,
    usesUploadedSources,
    shouldGenerateFile,
    ...(exportsPreviousResponse && shouldGenerateFile ? { exportsPreviousResponse: true } : {}),
    ...(clarificationQuestion ? { clarificationQuestion } : {}),
    ...(resolvedTopic ? { resolvedTopic } : {}),
    classificationSource: candidate.classificationSource || 'deterministic',
    reason:
      typeof candidate.reason === 'string' && candidate.reason.trim()
        ? candidate.reason.trim()
        : base.reason,
  };
}

