import type { StructuredDocumentSpec } from './documentTypes';

const INTERNAL_PROMPT_LEAK_PATTERNS: RegExp[] = [
  /KEVIN_CORE_SYSTEM_INSTRUCTION/i,
  /KEVIN_AGENT_TOOLS_INSTRUCTION/i,
  /DOCUMENT\s+ARCHITECT/i,
  /DEVELOPER\s+INSTRUCTIONS?/i,
  /SYSTEM\s+PROMPT/i,
  /\[STRICT\s+(?:REGULAR\s+CHAT|CONTEXT|ISOLATION|GROUNDING)/i,
  /\[DOCUMENT\s+INTELLIGENCE/i,
  /\[VERIFIED\s+DATE-CHECKED/i,
  /\[MANDATORY\s+LIVE\s+GOOGLE\s+SEARCH/i,
  /\[REAL-TIME\s+RWANDA\s+CALENDAR/i,
  /<\/?(?:SOURCE_DOCUMENT_DATA|USER_DOCUMENT_REQUEST|PREVIOUS_ASSISTANT_CONTENT)>/i,
  /UKORA\s+GAKE\s+BIKAGENDA\s+CYANE/i,
];

const CREATOR_PROFILE_LEAK_PATTERNS: RegExp[] = [
  /Uwumukiza\s+Kevin/i,
  /Gahengeri\s+Sector/i,
  /Nyina\s+wa\s+Jambo\s+Ruhita/i,
  /GS\s+Appagie/i,
  /ES\s+Kabarondo/i,
  /twin\s+sister\s+named\s+Aline/i,
  /Helve\s+and\s+Kelly/i,
  /sibling\s+named\s+Barame/i,
  /October\s+28,\s*2003/i,
];

export const AI_IDENTITY_AUTHOR_PATTERN =
  /^(?:izi\s*ai(?:\s+document\s+(?:intelligence|converter|architect))?|kevin\s*ai|ai\s+assistant|assistant|google\s+gemini|gemini)$/i;

export function cleanDocumentFallbackTitle(rawMessage: string, language: 'rw' | 'en' | 'fr'): string {
  const cleaned = String(rawMessage || '')
    .trim()
    .replace(
      /^(?:please\s+)?(?:can\s+you\s+|could\s+you\s+)?(?:create|generate|make|build|draft|produce|prepare|write|give\s+me|send\s+me|i\s+need|i\s+want|export|save|nkorera|ntegurira|nkorerera|binkorere|mpereza|ndifuza|ndashaka|kora|mpa|cr[ée]e[\s-]*moi|cr[ée]er|g[ée]n[èe]re|fais[\s-]*moi|donne[\s-]*moi|je\s+veux)\s+(?:me\s+)?(?:a\s+|an\s+|the\s+|un\s+|une\s+)?(?:new\s+|professional\s+|detailed\s+|full\s+|complete\s+|short\s+|concise\s+)?(?:pdf|docx|word(?:\s+document|\s+doc|\s+file|\s+report)?|pptx?|powerpoint(?:\s+presentation|\s+deck)?|presentation|slide\s*deck|slides?|xlsx?|excel(?:\s+spreadsheet|\s+workbook|\s+file)?|spreadsheet|workbook|document|file|report|raporo|inyandiko|dosiye)?\s*(?:about|on|for|regarding|with|of|kuri|ku\s+bijyanye|ya|y'|sur|de)?\s*/i,
      ''
    )
    .replace(
      /\s+(?:in|as|into|to|muri|mu\s+buryo\s+bwa|en)\s+(?:a\s+|an\s+)?(?:pdf|docx|word|pptx?|powerpoint|xlsx?|excel|txt)(?:\s+format|\s+file)?[\s.!?]*$/i,
      ''
    )
    .replace(/[.!?]+$/, '')
    .trim();

  if (cleaned.length >= 3) {
    const capped = cleaned.slice(0, 72).trim();
    return capped.charAt(0).toUpperCase() + capped.slice(1);
  }
  return language === 'rw' ? 'Inyandiko' : language === 'fr' ? 'Document' : 'Document';
}

function userExplicitlyAskedForCreatorOrSystem(userRequest: string): {
  allowCreator: boolean;
  allowSystem: boolean;
} {
  const text = String(userRequest || '');
  return {
    allowCreator:
      /\b(?:uwumukiza|kevin\b|izi\s*ai\s+(?:creator|founder|developer|biography|profile)|who\s+(?:created|made|built)\s+you|gahengeri|kabarondo|appagie|barame|helve)\b/i.test(
        text
      ),
    allowSystem: /\b(?:system\s+prompt|developer\s+instruction|internal\s+prompt)\b/i.test(text),
  };
}

function stripLeakageText(text: string, allowCreator: boolean, allowSystem: boolean): string {
  const cleaned = String(text || '')
    .replace(/\[\[IMG:[^\]]*\]\]/gi, '')
    .trim();
  if (!cleaned) return '';
  if (!allowSystem && INTERNAL_PROMPT_LEAK_PATTERNS.some((re) => re.test(cleaned))) {
    return '';
  }
  if (!allowCreator && CREATOR_PROFILE_LEAK_PATTERNS.some((re) => re.test(cleaned))) {
    return '';
  }
  return cleaned;
}

export function sanitizeSpecAgainstLeakage(
  spec: StructuredDocumentSpec,
  userRequest: string
): StructuredDocumentSpec {
  const { allowCreator, allowSystem } = userExplicitlyAskedForCreatorOrSystem(userRequest);
  const cleanStr = (s?: string) => {
    if (!s) return undefined;
    const stripped = stripLeakageText(s, allowCreator, allowSystem);
    return stripped || undefined;
  };
  const cleanArr = (arr?: string[]) =>
    arr ? arr.map((item) => stripLeakageText(item, allowCreator, allowSystem)).filter(Boolean) : undefined;

  const safeAuthor =
    spec.author && !AI_IDENTITY_AUTHOR_PATTERN.test(spec.author.trim())
      ? cleanStr(spec.author)
      : allowCreator
        ? cleanStr(spec.author)
        : undefined;

  const safeLang: 'rw' | 'en' | 'fr' =
    spec.language === 'rw' || spec.language === 'fr' ? spec.language : 'en';
  const safeTitle = cleanStr(spec.title) || cleanDocumentFallbackTitle(userRequest, safeLang);

  const safeSections = spec.sections
    .map((sec) => {
      const heading = cleanStr(sec.heading);
      const paragraphs = cleanArr(sec.paragraphs) || [];
      const bullets = cleanArr(sec.bullets) || [];
      const numbered = cleanArr(sec.numbered) || [];
      const callout = cleanStr(sec.callout);
      const tables = sec.tables
        ?.map((t) => ({
          caption: cleanStr(t.caption),
          headers: t.headers.map((h) => stripLeakageText(h, allowCreator, allowSystem)).filter(Boolean),
          rows: t.rows.map((row) =>
            row.map((cell) => stripLeakageText(String(cell ?? ''), allowCreator, allowSystem))
          ),
        }))
        .filter((t) => t.headers.length > 0);
      const hasBody =
        paragraphs.length > 0 ||
        bullets.length > 0 ||
        numbered.length > 0 ||
        Boolean(callout) ||
        Boolean(tables && tables.length > 0);
      if (!heading && !hasBody) return null;
      return {
        ...sec,
        heading: heading || safeTitle,
        paragraphs: paragraphs.length > 0 ? paragraphs : undefined,
        bullets: bullets.length > 0 ? bullets : undefined,
        numbered: numbered.length > 0 ? numbered : undefined,
        callout,
        tables: tables && tables.length > 0 ? tables : undefined,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const safeSlides = spec.slides
    ?.map((sl) => ({
      ...sl,
      title: cleanStr(sl.title) || safeTitle,
      subtitle: cleanStr(sl.subtitle),
      bullets: cleanArr(sl.bullets),
      rightBullets: cleanArr(sl.rightBullets),
      speakerNotes: cleanStr(sl.speakerNotes),
    }))
    .filter((sl) => sl.title || (sl.bullets && sl.bullets.length > 0) || sl.table || sl.chart);

  const safeSheets = spec.sheets?.map((sh) => ({
    ...sh,
    name: cleanStr(sh.name) || 'Sheet',
    title: cleanStr(sh.title),
    headers: sh.headers.map((h) => stripLeakageText(h, allowCreator, allowSystem) || h),
    rows: sh.rows.map((row) =>
      row.map((cell) =>
        typeof cell === 'string' ? stripLeakageText(cell, allowCreator, allowSystem) : cell
      )
    ),
  }));

  return {
    ...spec,
    title: safeTitle,
    subtitle: cleanStr(spec.subtitle),
    author: safeAuthor,
    organization: cleanStr(spec.organization),
    executiveSummary: cleanStr(spec.executiveSummary),
    sections: safeSections.length > 0 ? safeSections : [{ heading: safeTitle, level: 1, paragraphs: [] }],
    slides: safeSlides && safeSlides.length > 0 ? safeSlides : undefined,
    sheets: safeSheets && safeSheets.length > 0 ? safeSheets : undefined,
    references: cleanArr(spec.references),
    limitationNotes: cleanArr(spec.limitationNotes),
    changeSummary: cleanArr(spec.changeSummary),
  };
}
