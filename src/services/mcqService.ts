import {
  MCQ_OPTION_IDS,
  type McqAnswerRecord,
  type McqConversationMessage,
  type McqDifficulty,
  type McqIntentResult,
  type McqLanguage,
  type McqMode,
  type McqOption,
  type McqOptionId,
  type McqPastedQuestion,
  type McqQuestion,
  type McqQuizSession,
  type McqScoreSummary,
  type McqSourceAttachment,
} from '../types/mcq';
import {
  getGeminiApiKeysArray,
  resolveApiEndpoint,
} from './geminiService';

export const MCQ_STORAGE_KEY = 'izi_ai_mcq_quizzes_v1';
const MAX_STORED_QUIZZES = 80;
const DEFAULT_QUESTION_COUNT = 5;
const MAX_QUESTIONS_PER_BATCH = 25;

// ---------------------------------------------------------------------------
// Language & Difficulty Helpers
// ---------------------------------------------------------------------------

export function detectMcqLanguage(
  rawText: string,
  fallback: McqLanguage = 'en'
): McqLanguage {
  const text = String(rawText || '').trim();
  if (!text) return fallback;

  // Explicit language requests take highest priority
  if (/\b(?:in\s+kinyarwanda|mu\s+kinyarwanda|ikinyarwanda|en\s+kinyarwanda)\b/i.test(text)) {
    return 'rw';
  }
  if (/\b(?:in\s+french|mu\s+gifaransa|igifaransa|en\s+fran[çc]ais)\b/i.test(text)) {
    return 'fr';
  }
  if (/\b(?:in\s+english|mu\s+cyongereza|icyongereza|en\s+anglais)\b/i.test(text)) {
    return 'en';
  }

  // Kinyarwanda vocabulary markers
  if (
    /\b(?:mpa|mpereza|mbaza|nsuzuma|nsuzume|nyibaze|ikizamini|ibibazo|ibisubizo|guhitamo|subiza|subiramo|sobanura|byoroshye|bikomeze|kuri|bya|mu|ya|yego|oya|sawa|tangira|kimwe\s+kimwe|ibyo\s+natsinzwe|ibyo\s+nishe|ibindi|nanone)\b/i.test(
      text
    )
  ) {
    return 'rw';
  }

  // French vocabulary markers (distinctly French — avoid English cognates like "question"/"questions"/"quiz")
  if (
    /\b(?:fais(?:-moi)?|donne(?:-moi)?|pr[ée]pare(?:-moi)?|pose(?:-moi)?|teste(?:-moi)?|examen|r[ée]ponse|r[ée]ponses|qcm|difficile|facile|interm[ée]diaire|d[ée]butant|avanc[ée]|explique|une\s+autre|une\s+par\s+une|erreurs|fran[çc]ais|sur\s+le|sur\s+la|sur\s+les|choix\s+multiples?)\b/i.test(
      text
    )
  ) {
    return 'fr';
  }

  // English markers
  if (/\b(?:give|quiz|test|exam|examination|multiple|choice|mcq|mcqs|questions|practice|harder|easier|explain|another|more|wrong|review|one\s+by\s+one|yes|sure|okay)\b/i.test(text)) {
    return 'en';
  }

  return fallback;
}

function extractDifficulty(rawText: string): McqDifficulty | undefined {
  const lower = rawText.toLowerCase();
  if (
    /\b(?:beginner|easy|basic|simple|intro|starter|facile|d[ée]butant|simple|byoroshye|iby['’]?ibanze|cyoroshye|gito)\b/i.test(
      lower
    )
  ) {
    return 'beginner';
  }
  if (
    /\b(?:advanced|hard|harder|expert|difficult|tough|challenging|senior|avanc[ée]|difficile|complexe|bikomeze|bikomeye|cyane|urwego\s+rwo\s+hejuru)\b/i.test(
      lower
    )
  ) {
    return 'advanced';
  }
  if (
    /\b(?:intermediate|medium|moderate|standard|interm[ée]diaire|moyen|rwagati|rusanzwe)\b/i.test(
      lower
    )
  ) {
    return 'intermediate';
  }
  return undefined;
}

function stepDifficulty(current: McqDifficulty, direction: 'harder' | 'easier'): McqDifficulty {
  const order: McqDifficulty[] = ['beginner', 'intermediate', 'advanced'];
  const idx = order.indexOf(current);
  if (direction === 'harder') return order[Math.min(order.length - 1, idx + 1)];
  return order[Math.max(0, idx - 1)];
}

const NUMBER_WORD_MAP: Record<string, number> = {
  one: 1, a: 1, an: 1, single: 1, another: 1,
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20,
  kimwe: 1, rimwe: 1, bibiri: 2, bitatu: 3, bine: 4, bitanu: 5, gatanu: 5, bitandatu: 6, icumi: 10, makumyabiri: 20,
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, dix: 10, quinze: 15, vingt: 20,
};

function extractRequestedCount(rawText: string, defaultCount: number): number {
  // Explicit digits near quiz/question words or standalone count like "10 MCQs" / "give me 20 more"
  const digitPatterns = [
    /\b(\d{1,2})\s*(?:more\s+|other\s+|new\s+|additional\s+)?(?:mcqs?|questions?|qs|qcm|ibibazo|quiz\s+questions?|multiple[- ]choice|items?|exercises?)\b/i,
    /\b(?:ibibazo|questions?|mcqs?|qcm|imyitozo)\s+(\d{1,2})\b/i,
    /\b(?:give|prepare|make|create|generate|ask|send|add|mpa|mpereza|mbaza|fais|donne|pr[ée]pare)\s+(?:me\s+|us\s+)?(\d{1,2})\b/i,
    /\b(\d{1,2})\s+(?:more|ibindi|de\s+plus|suppl[ée]mentaires?)\b/i,
    /\b(?:of|avec|bya)\s+(\d{1,2})\s+(?:questions?|mcqs?|qcm|ibibazo)\b/i,
  ];
  for (const pat of digitPatterns) {
    const match = rawText.match(pat);
    if (match?.[1]) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n >= 1) {
        return Math.min(MAX_QUESTIONS_PER_BATCH, n);
      }
    }
  }

  // Word numbers before question keywords
  const wordMatch = rawText.match(
    /\b(one|another|single|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|kimwe|rimwe|bibiri|bitatu|bine|bitanu|gatanu|bitandatu|icumi|makumyabiri|un|une|deux|trois|quatre|cinq|dix|quinze|vingt)\s+(?:more\s+|other\s+|harder\s+|easier\s+|new\s+)?(?:questions?|mcqs?|qcm|ibibazo|question|ibindi)\b/i
  );
  if (wordMatch?.[1]) {
    const val = NUMBER_WORD_MAP[wordMatch[1].toLowerCase()];
    if (val) return Math.min(MAX_QUESTIONS_PER_BATCH, val);
  }

  return defaultCount;
}

function extractTopicFromPrompt(rawText: string): string | undefined {
  let cleaned = String(rawText || '').trim();
  // Remove explicit trailing language/mode modifiers
  cleaned = cleaned
    .replace(/\b(?:in\s+(?:english|kinyarwanda|french)|mu\s+(?:cyongereza|kinyarwanda|gifaransa)|en\s+(?:fran[çc]ais|anglais|kinyarwanda))\b/gi, '')
    .replace(/\b(?:one\s+by\s+one|one\s+question\s+at\s+a\s+time|kimwe\s+kimwe|une\s+par\s+une)\b/gi, '')
    .replace(/\b(?:beginner|intermediate|advanced|easy|hard|harder|easier|basic|medium|difficult|facile|difficile|d[ée]butant|avanc[ée]|byoroshye|bikomeze|bikomeye)\s*(?:level|difficulty)?\b/gi, '')
    .trim();

  const patterns = [
    /\b(?:about|on|regarding|covering|from|sur|kuri|ku\s+bijyanye\s+na|ku)\s+([^?.!;\n]{2,80})/i,
    /\b(?:test\s+my\s+(?:understanding|knowledge)\s+of|practice|practicing|revise|study)\s+([^?.!;\n]{2,80})/i,
    /\b(?:give\s+me\s+(?:an?|some|\d+)?\s*)?([A-Za-z0-9#+./\- ]{2,50}?)\s+(?:mcq|mcqs|quiz|test|exam|examination|qcm|practice\s+questions?)\b/i,
  ];
  for (const pat of patterns) {
    const m = cleaned.match(pat);
    const candidate = m?.[1]
      ?.replace(/^(?:the|this|my|a|an|le|la|les|ce|cette|iyi|iki|ibyo|what\s+you\s+just|some|\d+|more|multiple[- ]choice|questions?|mcqs?|quiz|test|exam|examination|qcm|ibibazo)\s+/gi, '')
      ?.replace(/\s+(?:multiple[- ]choice|questions?|mcqs?|quiz|test|exam|examination|qcm|please|plz|thanks|rwose|murakoze)$/gi, '')
      ?.trim();
    if (
      candidate &&
      candidate.length >= 2 &&
      !/^(?:this\s+document|this\s+pdf|document|pdf|file|it|that|this|me|us|what\s+you|you\s+just|taught|above|lesson|topic|ibyo\s+wanyigishije|iyi\s+dosiye)$/i.test(
        candidate
      )
    ) {
      return candidate.slice(0, 80);
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Intelligent Natural-Language MCQ Intent Detection
// ---------------------------------------------------------------------------

export function assistantOfferedQuiz(text: string | undefined | null): boolean {
  if (!text) return false;
  return /\b(?:quiz|multiple[- ]choice|mcqs?|practice\s+questions?|test\s+your\s+(?:understanding|knowledge)|mini[- ]?exam|qcm|ibibazo\s+(?:by['’]?(?:imyitozo|isuzuma)|bya\s+mcq)|ngusuzume|naguha\s+ibibazo|nkubaze\s+ibibazo|tugire\s+quiz|veut\s+tu\s+un\s+quiz|souhaites[- ]tu\s+un\s+(?:quiz|qcm))\b/i.test(
    text
  ) && /[?？]|would\s+you\s+like|want\s+me\s+to|urashaka|wifuza|tu\s+veux|voulez[- ]vous|shall\s+we|let['’]?s/i.test(text);
}

const EXPLICIT_DOC_EXPORT_PATTERN =
  /\b(?:create|generate|make|export|build|prepare|write|save|convert(?:\s+\S+)?\s+to)\s+(?:me\s+|us\s+)?(?:a\s+|an\s+)?(?:pdf|docx|word\s+(?:file|document)|pptx|powerpoint|presentation|excel|xlsx|spreadsheet)\b|\b(?:as|into|to)\s+(?:a\s+)?(?:pdf|docx|word\s+(?:file|doc|document)|pptx|powerpoint|excel|xlsx)\b/i;

export function containsMultipleChoiceOptions(rawText: string): boolean {
  const text = String(rawText || '').trim();
  if (!text) return false;
  const hasA = /(?:^|[\n\r]|[.?!;]\s+)\s*\(?A\)?[.):\-]\s+\S+/im.test(text);
  const hasB = /(?:^|[\n\r]|\s+)\(?B\)?[.):\-]\s+\S+/im.test(text);
  const hasC = /(?:^|[\n\r]|\s+)\(?C\)?[.):\-]\s+\S+/im.test(text);
  const hasD = /(?:^|[\n\r]|\s+)\(?D\)?[.):\-]\s+\S+/im.test(text);
  return hasA && hasB && hasC && hasD;
}

export function parsePastedMcqQuestion(rawText: string): McqPastedQuestion | null {
  const text = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text || !containsMultipleChoiceOptions(text)) return null;

  // Prefer line-by-line extraction first (most common pasted format)
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const optionLineRegex = /^\(?([A-Da-d])\)?[.):\-]\s*(.+)$/;
  const extracted = new Map<McqOptionId, string>();
  const questionLines: string[] = [];
  let seenFirstOption = false;

  for (const line of lines) {
    const m = line.match(optionLineRegex);
    if (m) {
      const id = m[1].toUpperCase() as McqOptionId;
      const body = m[2].trim();
      if (body && !extracted.has(id)) {
        seenFirstOption = true;
        extracted.set(id, body);
        continue;
      }
    }
    if (!seenFirstOption) {
      questionLines.push(line);
    }
  }

  // Fallback: inline single-line format ("Question? A. opt1 B. opt2 C. opt3 D. opt4")
  if (extracted.size < 4) {
    const inlineMatch = text.match(
      /^([\s\S]+?)\s+\(?A\)?[.):\-]\s+([\s\S]+?)\s+\(?B\)?[.):\-]\s+([\s\S]+?)\s+\(?C\)?[.):\-]\s+([\s\S]+?)\s+\(?D\)?[.):\-]\s+([\s\S]+?)$/i
    );
    if (inlineMatch) {
      const stem = inlineMatch[1].trim();
      const opts: McqOption[] = [
        { id: 'A', text: inlineMatch[2].trim() },
        { id: 'B', text: inlineMatch[3].trim() },
        { id: 'C', text: inlineMatch[4].trim() },
        { id: 'D', text: inlineMatch[5].trim() },
      ];
      if (stem.length >= 5 && opts.every((o) => o.text.length > 0)) {
        return { question: stem, options: opts };
      }
    }
    return null;
  }

  const question = questionLines
    .join(' ')
    .replace(/^\d+[.):\-]\s*/, '')
    .trim();

  const options: McqOption[] = [];
  for (const id of MCQ_OPTION_IDS) {
    const val = extracted.get(id);
    if (!val) return null;
    options.push({ id, text: val });
  }

  if (question.length < 5) return null;
  const distinct = new Set(options.map((o) => o.text.toLowerCase()));
  if (distinct.size < 4) return null;

  return { question, options };
}

export function detectMcqIntent(params: {
  message: string;
  hasActiveQuiz: boolean;
  activeQuiz?: McqQuizSession | null;
  hasAttachments?: boolean;
  previousAssistantMessage?: string;
  preferredLanguage?: McqLanguage;
}): McqIntentResult {
  const raw = String(params.message || '').trim();
  const lower = raw.toLowerCase();
  const fallbackLang = params.preferredLanguage || params.activeQuiz?.language || 'en';
  const detectedLang = detectMcqLanguage(raw, fallbackLang);

  const none: McqIntentResult = {
    isMcqRequest: false,
    action: 'none',
    questionCount: DEFAULT_QUESTION_COUNT,
    language: detectedLang,
    usesDocumentOrContext: false,
    confidence: 0,
    reason: 'normal_conversation',
  };

  if (!raw || raw.length < 2) return none;

  // Safeguard 1: Explicit document-export requests ("Create a PDF containing 10 MCQs...")
  // must ALWAYS route to the existing document-generation engine, never interactive quiz cards.
  if (EXPLICIT_DOC_EXPORT_PATTERN.test(raw)) {
    return {
      ...none,
      reason: 'explicit_document_export',
    };
  }

  // Safeguard 2: Detect pasted A/B/C/D multiple-choice questions (TEST 1).
  // Must run BEFORE any generic keyword/image guards so words like "images" inside option C
  // can never suppress or hijack a pasted quiz question.
  const pastedQuestion = parsePastedMcqQuestion(raw);
  if (pastedQuestion) {
    return {
      isMcqRequest: true,
      action: 'evaluate_pasted_question',
      questionCount: 1,
      difficulty: extractDifficulty(raw) || 'intermediate',
      language: detectedLang,
      mode: 'one_by_one',
      allowMultiple: false,
      topic: extractTopicFromPrompt(pastedQuestion.question),
      pastedQuestion,
      usesDocumentOrContext: false,
      confidence: 0.98,
      reason: 'pasted_mcq_question',
    };
  }

  // Hard negative guards for unrelated requests (MT5, image gen, doc creation, weather/news)
  if (
    /\b(?:mt5|metatrader|eurusd|xauusd|gbpusd|usdjpy|balance|equity|auto[- ]?agent|draw\s+an?\s+image|generate\s+(?:an?\s+)?image|create\s+(?:a\s+)?(?:pdf|docx|word|pptx|powerpoint|excel|xlsx)|convert\s+to\s+(?:pdf|docx|pptx|xlsx)|nyisuzumire)\b/i.test(
      lower
    ) &&
    !/\b(?:mcq|mcqs|quiz|multiple[- ]choice|qcm|exam|examination|ibibazo\s+bya\s+quiz|ibibazo\s+bya\s+mcq)\b/i.test(lower)
  ) {
    return none;
  }

  const wantsMultipleAnswers = /\b(?:multiple\s+correct|more\s+than\s+one\s+correct|select\s+all|multi[- ]select|plusieurs\s+bonnes\s+r[ée]ponses|ibisubizo\s+byinshi\s+by['’]?ukuri)\b/i.test(
    lower
  );
  const wantsOneByOne = /\b(?:one\s+by\s+one|one\s+question\s+at\s+a\s+time|ask\s+(?:me\s+)?one\s+at\s+a\s+time|kimwe\s+kimwe|ikibazo\s+kimwe\s+ku\s+kindi|une\s+par\s+une|une\s+question\s+[àa]\s+la\s+fois)\b/i.test(
    lower
  );
  const explicitDifficulty = extractDifficulty(raw);
  const usesContextOrDoc = Boolean(
    params.hasAttachments ||
      /\b(?:this\s+(?:document|pdf|file|text|chapter|lesson|slide|presentation|note|notes)|uploaded\s+(?:document|pdf|file)|attached\s+(?:document|pdf|file)|what\s+you\s+just\s+(?:taught|explained|said)|based\s+on\s+(?:the|this|what|my|our)|from\s+(?:the|this|my)\s+(?:pdf|doc|document|file|notes|lesson)|iyi\s+(?:dosiye|pdf|nyandiko)|ibyo\s+(?:wanyigishije|wansobanuriye|twize)|ce\s+(?:document|pdf|cours|texte)|ce\s+que\s+tu\s+viens)\b/i.test(
        lower
      )
  );

  // 1. Follow-up commands when an active quiz exists in the conversation
  if (params.hasActiveQuiz && params.activeQuiz) {
    // Explain that answer
    if (
      /\b(?:explain\s+(?:that|this|the|my|last|previous|correct)?\s*(?:answer|question|option|choice)?|why\s+(?:is|was)\s+[a-d]\s+(?:right|correct|wrong)|sobanura\s+(?:icyo|iki|igisubizo|ikibazo|neza)|kuki\s+[a-d]\s+ari|explique\s+(?:cette|la|ma)\s+r[ée]ponse)\b/i.test(
        lower
      )
    ) {
      return {
        isMcqRequest: true,
        action: 'explain_last',
        questionCount: 1,
        language: detectedLang,
        usesDocumentOrContext: true,
        confidence: 0.92,
        reason: 'followup_explain_answer',
      };
    }

    // Repeat/retry wrong questions
    if (
      /\b(?:(?:repeat|retry|redo|review|retest|practice)\s+(?:the\s+)?(?:questions?\s+)?(?:i\s+)?(?:got\s+wrong|missed|incorrect|failed)|wrong\s+answers?|incorrect\s+questions?|subiramo\s+(?:ibyo\s+)?(?:natsinzwe|nishe|naburanye|bitagenze\s+neza)|r[ée]p[èe]te\s+(?:les\s+)?(?:questions?\s+)?(?:rat[ée]es|fausses|incorrectes)|reprendre\s+mes\s+erreurs)\b/i.test(
        lower
      )
    ) {
      return {
        isMcqRequest: true,
        action: 'retry_wrong',
        questionCount: 0,
        language: detectedLang,
        usesDocumentOrContext: false,
        confidence: 0.95,
        reason: 'followup_retry_wrong',
      };
    }

    // Make it harder / make the next question harder (check before more_questions!)
    if (
      /\b(?:make\s+(?:it|them|the\s+(?:quiz|questions?|next\s+question|next\s+one))\s+(?:harder|tougher|more\s+difficult|more\s+challenging|advanced)|harder\s+(?:quiz|questions?|ones?|mcqs?|next\s+question)|too\s+easy|increase\s+difficulty|bikomeze|komeza\s+urwego|ibikomeye\s+kurushaho|biroroshye\s+cyane|plus\s+difficile|augmente\s+la\s+difficult[ée])\b/i.test(
        lower
      )
    ) {
      const isNextOne = /\bnext\s+(?:question|one)\b/i.test(lower);
      return {
        isMcqRequest: true,
        action: 'harder',
        questionCount: extractRequestedCount(
          raw,
          isNextOne ? 1 : params.activeQuiz.questions.length || DEFAULT_QUESTION_COUNT
        ),
        difficulty: stepDifficulty(params.activeQuiz.difficulty, 'harder'),
        language: detectedLang,
        mode: wantsOneByOne || isNextOne ? 'one_by_one' : params.activeQuiz.mode,
        allowMultiple: wantsMultipleAnswers || params.activeQuiz.allowMultiple,
        topic: extractTopicFromPrompt(raw) || params.activeQuiz.topic,
        usesDocumentOrContext: usesContextOrDoc,
        confidence: 0.93,
        reason: 'followup_harder',
      };
    }

    // Make it easier / make the next question easier (check before more_questions!)
    if (
      /\b(?:make\s+(?:it|them|the\s+(?:quiz|questions?|next\s+question|next\s+one))\s+(?:easier|simpler|more\s+basic)|easier\s+(?:quiz|questions?|ones?|mcqs?|next\s+question)|too\s+hard|lower\s+difficulty|byoroshye|oroshya\s+urwego|ibiroroshye|birakomeye\s+cyane|plus\s+facile|baisse\s+la\s+difficult[ée])\b/i.test(
        lower
      )
    ) {
      const isNextOne = /\bnext\s+(?:question|one)\b/i.test(lower);
      return {
        isMcqRequest: true,
        action: 'easier',
        questionCount: extractRequestedCount(
          raw,
          isNextOne ? 1 : params.activeQuiz.questions.length || DEFAULT_QUESTION_COUNT
        ),
        difficulty: stepDifficulty(params.activeQuiz.difficulty, 'easier'),
        language: detectedLang,
        mode: wantsOneByOne || isNextOne ? 'one_by_one' : params.activeQuiz.mode,
        allowMultiple: wantsMultipleAnswers || params.activeQuiz.allowMultiple,
        topic: extractTopicFromPrompt(raw) || params.activeQuiz.topic,
        usesDocumentOrContext: usesContextOrDoc,
        confidence: 0.92,
        reason: 'followup_easier',
      };
    }

    // Give me another / N more questions / continue with another question
    if (
      /\b(?:(?:give|ask|send|add|generate|prepare)\s+(?:me\s+)?(?:another|\d+\s+more|more|one\s+more|some\s+more)|continue\s+(?:with\s+)?(?:another|the\s+next|more)?\s*(?:questions?|mcqs?)?|next\s+question|another\s+(?:one|question|mcq)|one\s+more(?:\s+question)?|more\s+(?:questions?|mcqs?)|\d+\s+more\b|mpa\s+(?:ikindi|ibindi|nanone)|ikindi\s+kibazo|ibindi\s+bibazo|une\s+autre(?:\s+question)?|encore\s+(?:des|\d+|une)\s*(?:questions?)?|plus\s+de\s+questions?)\b/i.test(
        lower
      )
    ) {
      const hasAnother = /\b(?:another|one\s+more|next\s+question|ikindi\s+kibazo|une\s+autre)\b/i.test(lower);
      const count = extractRequestedCount(raw, hasAnother ? 1 : DEFAULT_QUESTION_COUNT);
      return {
        isMcqRequest: true,
        action: 'more_questions',
        questionCount: count,
        difficulty: explicitDifficulty || params.activeQuiz.difficulty,
        language: detectedLang,
        mode: wantsOneByOne ? 'one_by_one' : params.activeQuiz.mode,
        allowMultiple: wantsMultipleAnswers || params.activeQuiz.allowMultiple,
        topic: extractTopicFromPrompt(raw) || params.activeQuiz.topic,
        usesDocumentOrContext: usesContextOrDoc,
        confidence: 0.93,
        reason: 'followup_more_questions',
      };
    }

    // Switch to one-by-one mode
    if (wantsOneByOne && !/\b(?:about|on|sur|kuri|html|sql|python|network|exam|document|pdf)\b/i.test(lower)) {
      return {
        isMcqRequest: true,
        action: 'one_by_one',
        questionCount: 1,
        difficulty: explicitDifficulty || params.activeQuiz.difficulty,
        language: detectedLang,
        mode: 'one_by_one',
        topic: params.activeQuiz.topic,
        usesDocumentOrContext: false,
        confidence: 0.9,
        reason: 'followup_one_by_one',
      };
    }
  }

  // 2. Conversational acceptance when Izi AI just offered a quiz
  if (
    assistantOfferedQuiz(params.previousAssistantMessage) &&
    /^(?:yes|yeah|yep|sure|ok|okay|alright|go\s+ahead|please|do\s+it|let['’]?s\s+(?:do\s+it|go|start|practice)|start|yego|sawa|ngaho|tangira|nibyo|oui|d['’]?accord|ok\s+vas[- ]?y|allons[- ]?y|commence)(?:[\s,]+(?:please|go\s+ahead|start|let['’]?s\s+(?:go|start|do\s+it)|thanks|rwose|tangira|ngaho|s['’]?il\s+(?:te|vous)\s+pla[îi]t|vas[- ]?y|merci))?[!.?\s]*$/i.test(
      raw
    )
  ) {
    return {
      isMcqRequest: true,
      action: 'new_quiz',
      questionCount: DEFAULT_QUESTION_COUNT,
      difficulty: explicitDifficulty || 'intermediate',
      language: detectedLang,
      mode: 'batch',
      usesDocumentOrContext: true,
      confidence: 0.9,
      reason: 'accepted_quiz_suggestion',
    };
  }

  // 3. Explicit MCQ / Quiz / Test / Exam requests (EN / RW / FR)
  const explicitQuizPatterns = [
    /\b(?:mcqs?|multiple[- ]choice(?:\s+(?:questions?|tests?|exams?|quiz(?:zes)?))?|qcm|quiz(?:zes)?)\b/i,
    /\b(?:give|prepare|make|create|generate|write|build|set|ask)\s+(?:me\s+|us\s+)?(?:\d+\s+|some\s+|a\s+|an\s+)?(?:(?:hard|harder|difficult|easy|easier|beginner|intermediate|advanced|short|quick|full|challenging|practice|mock|sample|it|python|sql|html|css|js|javascript|network(?:ing)?|database|science|math|history|biology|english|french|kinyarwanda|multiple[- ]choice)\s+){0,4}(?:questions?|test|tests|exam|exams|examination|examinations|assessment|practice\s+test)\b/i,
    /\b(?:test|check|assess|evaluate)\s+my\s+(?:understanding|knowledge|skills?|level|grasp)\b/i,
    /\b(?:let['’]?s|let\s+me|i\s+want\s+to|help\s+me|can\s+we|can\s+i)\s+practice\b/i,
    /\bquiz\s+(?:me|us)\b/i,
    /\bask\s+me\s+(?:(?:some|\d+|a\s+few|more|another)\s+)?questions?\b/i,
    /\b(?:give|ask)\s+(?:me\s+)?questions?\s+based\s+on\s+(?:this|the|that|what|my|our)\b/i,
    /\b(?:ask|give)\s+(?:me\s+)?(?:questions?\s+)?one\s+(?:by\s+one|at\s+a\s+time)\b/i,
    // Kinyarwanda
    /\b(?:mpa|mpereza|tegura|kora|mbaza|nyibaze)\s+(?:\d+\s+|ibindi\s+|bimwe\s+)?(?:ibibazo|ikizamini|isuzuma|imyitozo|quiz|mcq|mcqs)\b/i,
    /\b(?:nsuzuma|nsuzume|gerageza)\s+(?:ubumenyi|imyumvire|niba\s+nasobanukiwe)\b/i,
    /\b(?:mbaza\s+ibibazo|nyibaze\s+ibibazo|ibibazo\s+byo\s+guhitamo|ibibazo\s+bya\s+mcq|ikizamini\s+cya)\b/i,
    // French
    /\b(?:fais|donne|pr[ée]pare|cr[ée]e|g[ée]n[èe]re|pose)(?:-moi)?\s+(?:un|une|des|\d+|quelques)\s+(?:quiz|qcm|test|examen|questions?(?:\s+[àa]\s+choix\s+multiples?)?|exercices?)\b/i,
    /\b(?:teste|v[ée]rifie|[ée]value)\s+(?:ma\s+compr[ée]hension|mes\s+connaissances|mon\s+niveau)\b/i,
    /\bquestions?\s+[àa]\s+choix\s+multiples?\b/i,
  ];

  const matchedExplicit = explicitQuizPatterns.some((pat) => pat.test(raw));
  if (!matchedExplicit) {
    return none;
  }

  // Avoid false positives on purely explanatory questions like "What is a quiz?" or "What is MCQ?"
  if (/^(?:what\s+is|explain|define|how\s+does|ni\s+iki|sobanura|qu['’]?est[- ]ce\s+que)\s+(?:a\s+|an\s+|the\s+|un\s+|une\s+)?(?:mcq|quiz|test|exam|examination|multiple[- ]choice|qcm)\b/i.test(raw)) {
    return none;
  }

  const defaultCount = wantsOneByOne && !/\d+/.test(raw) ? 1 : DEFAULT_QUESTION_COUNT;
  const questionCount = extractRequestedCount(raw, defaultCount);
  const topic = extractTopicFromPrompt(raw);

  return {
    isMcqRequest: true,
    action: 'new_quiz',
    questionCount,
    difficulty: explicitDifficulty || 'intermediate',
    language: detectedLang,
    mode: wantsOneByOne ? 'one_by_one' : 'batch',
    allowMultiple: wantsMultipleAnswers,
    topic,
    usesDocumentOrContext: usesContextOrDoc || !topic,
    confidence: 0.94,
    reason: 'explicit_mcq_request',
  };
}

// ---------------------------------------------------------------------------
// Validation & Normalization (No fragile regexes over prose)
// ---------------------------------------------------------------------------

function normalizeQuestionFingerprint(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractJsonObjectFromRaw(raw: string): any {
  const trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('Empty AI quiz response.');

  // Try direct parse first
  try {
    return JSON.parse(trimmed);
  } catch {}

  // Try fenced JSON block
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {}
  }

  // Extract outermost JSON object braces
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
  }

  throw new Error('Response did not contain valid JSON quiz data.');
}

export function validateAndNormalizeMcqQuiz(
  rawPayload: unknown,
  meta: {
    id?: string;
    topic?: string;
    language?: McqLanguage;
    difficulty?: McqDifficulty;
    mode?: McqMode;
    allowMultiple?: boolean;
    sourceSummary?: string;
    excludeQuestions?: string[];
  } = {}
): McqQuizSession {
  const parsed =
    typeof rawPayload === 'string' ? extractJsonObjectFromRaw(rawPayload) : rawPayload;

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Malformed quiz payload: expected an object.');
  }

  const obj = parsed as Record<string, any>;
  const rawQuestions = Array.isArray(obj.questions) ? obj.questions : [];
  if (rawQuestions.length === 0) {
    throw new Error('Malformed quiz payload: no questions returned.');
  }

  const allowMultiple = Boolean(meta.allowMultiple);
  const fallbackDifficulty: McqDifficulty =
    meta.difficulty === 'beginner' || meta.difficulty === 'intermediate' || meta.difficulty === 'advanced'
      ? meta.difficulty
      : obj.difficulty === 'beginner' || obj.difficulty === 'intermediate' || obj.difficulty === 'advanced'
        ? obj.difficulty
        : 'intermediate';

  const fallbackLanguage: McqLanguage =
    meta.language === 'en' || meta.language === 'rw' || meta.language === 'fr'
      ? meta.language
      : obj.language === 'en' || obj.language === 'rw' || obj.language === 'fr'
        ? obj.language
        : 'en';

  const fallbackTopic = String(meta.topic || obj.topic || 'General Knowledge').trim().slice(0, 120);
  const seenFingerprints = new Set<string>(
    (meta.excludeQuestions || []).map(normalizeQuestionFingerprint).filter(Boolean)
  );

  const normalizedQuestions: McqQuestion[] = [];
  const quizId = meta.id || `mcq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  for (let i = 0; i < rawQuestions.length; i++) {
    const rq = rawQuestions[i];
    if (!rq || typeof rq !== 'object') continue;

    const questionText = String(rq.question || '').trim();
    if (questionText.length < 5) continue;

    const fp = normalizeQuestionFingerprint(questionText);
    if (!fp || seenFingerprints.has(fp)) continue;

    // Validate 4 distinct options mapped cleanly to A, B, C, D
    const rawOpts = Array.isArray(rq.options) ? rq.options : [];
    const options: McqOption[] = [];
    const seenOptionText = new Set<string>();

    if (rawOpts.length >= 4) {
      for (let oi = 0; oi < rawOpts.length && options.length < 4; oi++) {
        const ro = rawOpts[oi];
        let optText = '';
        if (typeof ro === 'string') {
          optText = ro.replace(/^[A-D][).:\-]\s*/i, '').trim();
        } else if (ro && typeof ro === 'object') {
          optText = String(ro.text || ro.label || ro.value || '').trim();
        }
        if (!optText) continue;
        const optNorm = optText.toLowerCase();
        if (seenOptionText.has(optNorm)) continue;
        seenOptionText.add(optNorm);
        options.push({ id: MCQ_OPTION_IDS[options.length], text: optText });
      }
    } else if (rq.options && typeof rq.options === 'object' && !Array.isArray(rq.options)) {
      for (const oid of MCQ_OPTION_IDS) {
        const optText = String(rq.options[oid] || '').trim();
        if (optText && !seenOptionText.has(optText.toLowerCase())) {
          seenOptionText.add(optText.toLowerCase());
          options.push({ id: oid, text: optText });
        }
      }
    }

    if (options.length !== 4) continue;

    // Validate correct answer IDs strictly
    const rawCorrect = Array.isArray(rq.correctOptionIds)
      ? rq.correctOptionIds
      : Array.isArray(rq.correctAnswers)
        ? rq.correctAnswers
        : rq.correctOptionId
          ? [rq.correctOptionId]
          : rq.correctAnswer
            ? [rq.correctAnswer]
            : [];

    const validCorrectIds: McqOptionId[] = [];
    for (const c of rawCorrect) {
      const normalized = String(c || '').trim().toUpperCase().replace(/[^A-D]/g, '');
      if (
        (normalized === 'A' || normalized === 'B' || normalized === 'C' || normalized === 'D') &&
        !validCorrectIds.includes(normalized)
      ) {
        validCorrectIds.push(normalized);
      }
    }

    if (validCorrectIds.length === 0) continue;
    const finalCorrectIds = allowMultiple ? validCorrectIds : [validCorrectIds[0]];

    const explanation = String(rq.explanation || '').trim();
    if (!explanation) continue;

    const wrongExplanations: Partial<Record<McqOptionId, string>> = {};
    if (rq.wrongOptionExplanations && typeof rq.wrongOptionExplanations === 'object') {
      for (const oid of MCQ_OPTION_IDS) {
        if (finalCorrectIds.includes(oid)) continue;
        const val = String(rq.wrongOptionExplanations[oid] || '').trim();
        if (val) wrongExplanations[oid] = val;
      }
    }

    const qDiff: McqDifficulty =
      rq.difficulty === 'beginner' || rq.difficulty === 'intermediate' || rq.difficulty === 'advanced'
        ? rq.difficulty
        : fallbackDifficulty;

    seenFingerprints.add(fp);
    normalizedQuestions.push({
      id: `${quizId}_q${normalizedQuestions.length + 1}`,
      question: questionText,
      options,
      correctOptionIds: finalCorrectIds,
      allowMultiple: allowMultiple && finalCorrectIds.length > 1,
      explanation,
      ...(Object.keys(wrongExplanations).length > 0 ? { wrongOptionExplanations: wrongExplanations } : {}),
      topic: String(rq.topic || fallbackTopic).trim().slice(0, 80) || fallbackTopic,
      difficulty: qDiff,
    });
  }

  if (normalizedQuestions.length === 0) {
    throw new Error('Quiz validation failed: no valid 4-option questions could be extracted.');
  }

  const now = Date.now();
  const title =
    String(obj.title || '').trim().slice(0, 120) ||
    (fallbackLanguage === 'rw'
      ? `Ikizamini: ${fallbackTopic}`
      : fallbackLanguage === 'fr'
        ? `Quiz : ${fallbackTopic}`
        : `${fallbackTopic} Quiz`);

  return {
    id: quizId,
    title,
    topic: fallbackTopic,
    language: fallbackLanguage,
    difficulty: fallbackDifficulty,
    mode: meta.mode || 'batch',
    allowMultiple,
    ...(meta.sourceSummary ? { sourceSummary: meta.sourceSummary } : {}),
    questions: normalizedQuestions,
    currentIndex: 0,
    answers: {},
    completed: false,
    showReview: false,
    createdAt: now,
    updatedAt: now,
    attemptNumber: 1,
  };
}

// ---------------------------------------------------------------------------
// Scoring, Review, Restart & Retry Wrong Helpers
// ---------------------------------------------------------------------------

export function evaluateMcqSelection(
  question: McqQuestion,
  selectedOptionIds: McqOptionId[]
): boolean {
  const uniqueSelected = Array.from(new Set(selectedOptionIds)).sort();
  const uniqueCorrect = Array.from(new Set(question.correctOptionIds)).sort();
  if (uniqueSelected.length === 0 || uniqueSelected.length !== uniqueCorrect.length) {
    return false;
  }
  return uniqueSelected.every((val, idx) => val === uniqueCorrect[idx]);
}

/**
 * Idempotently records a user's answer for a question.
 * If the question has already been answered, returns the original quiz unchanged
 * so duplicate taps/events can never rescore a question twice.
 */
export function submitMcqAnswer(
  quiz: McqQuizSession,
  questionId: string,
  selectedOptionIds: McqOptionId[],
  now: number = Date.now()
): McqQuizSession {
  if (!quiz || !questionId || quiz.answers[questionId]) {
    return quiz;
  }
  const question = quiz.questions.find((q) => q.id === questionId);
  if (!question) return quiz;

  const uniqueSelected = Array.from(new Set(selectedOptionIds)).filter((id): id is McqOptionId =>
    MCQ_OPTION_IDS.includes(id)
  );
  if (uniqueSelected.length === 0) return quiz;

  const isCorrect = evaluateMcqSelection(question, uniqueSelected);
  return {
    ...quiz,
    answers: {
      ...quiz.answers,
      [questionId]: {
        selectedOptionIds: uniqueSelected,
        isCorrect,
        submittedAt: now,
      },
    },
    updatedAt: now,
  };
}

export function computeMcqScoreSummary(quiz: McqQuizSession): McqScoreSummary {
  const total = quiz.questions.length;
  let answered = 0;
  let correct = 0;
  let incorrect = 0;
  const weakMap = new Map<string, number>();

  for (const q of quiz.questions) {
    const rec = quiz.answers[q.id];
    if (!rec) continue;
    answered += 1;
    if (rec.isCorrect) {
      correct += 1;
    } else {
      incorrect += 1;
      const t = (q.topic || quiz.topic || 'General').trim();
      weakMap.set(t, (weakMap.get(t) || 0) + 1);
    }
  }

  const unanswered = Math.max(0, total - answered);
  const percentage = total > 0 ? Math.round((correct / total) * 100) : 0;
  const weakTopics = Array.from(weakMap.entries())
    .map(([topic, missed]) => ({ topic, missed }))
    .sort((a, b) => b.missed - a.missed);

  return {
    total,
    answered,
    correct,
    incorrect,
    unanswered,
    percentage,
    weakTopics,
  };
}

export function buildRestartQuiz(quiz: McqQuizSession): McqQuizSession {
  return {
    ...quiz,
    currentIndex: 0,
    answers: {},
    completed: false,
    showReview: false,
    updatedAt: Date.now(),
    attemptNumber: (quiz.attemptNumber || 1) + 1,
  };
}

export function buildRetryWrongQuiz(quiz: McqQuizSession): McqQuizSession | null {
  const wrongQuestions = quiz.questions.filter((q) => {
    const rec = quiz.answers[q.id];
    return rec && !rec.isCorrect;
  });
  if (wrongQuestions.length === 0) return null;
  const newId = `mcq_retry_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const now = Date.now();
  return {
    ...quiz,
    id: newId,
    title:
      quiz.language === 'rw'
        ? `Subiramo ibyo wibeshye: ${quiz.topic}`
        : quiz.language === 'fr'
          ? `Révision des erreurs : ${quiz.topic}`
          : `Review Missed Questions: ${quiz.topic}`,
    questions: wrongQuestions.map((q, idx) => ({
      ...q,
      id: `${newId}_q${idx + 1}`,
    })),
    currentIndex: 0,
    answers: {},
    completed: false,
    showReview: false,
    createdAt: now,
    updatedAt: now,
    attemptNumber: 1,
  };
}

export function buildMcqFallbackText(quiz: McqQuizSession): string {
  const diffLabel =
    quiz.difficulty === 'beginner'
      ? quiz.language === 'rw' ? 'Urwego rw’ibanze' : quiz.language === 'fr' ? 'Débutant' : 'Beginner'
      : quiz.difficulty === 'advanced'
        ? quiz.language === 'rw' ? 'Urwego rwo hejuru' : quiz.language === 'fr' ? 'Avancé' : 'Advanced'
        : quiz.language === 'rw' ? 'Urwego rwo hagati' : quiz.language === 'fr' ? 'Intermédiaire' : 'Intermediate';

  if (quiz.language === 'rw') {
    return `📝 **${quiz.title}** (${quiz.questions.length} ibibazo • ${diffLabel})`;
  }
  if (quiz.language === 'fr') {
    return `📝 **${quiz.title}** (${quiz.questions.length} questions • ${diffLabel})`;
  }
  return `📝 **${quiz.title}** (${quiz.questions.length} questions • ${diffLabel})`;
}

export function buildExplainAnswerPrompt(quiz: McqQuizSession): string {
  const answeredIds = Object.keys(quiz.answers);
  const currentQ = quiz.questions[quiz.currentIndex];
  const mostRecentAnswered = [...quiz.questions]
    .filter((q) => quiz.answers[q.id])
    .sort((a, b) => (quiz.answers[b.id]?.submittedAt || 0) - (quiz.answers[a.id]?.submittedAt || 0));
  let targetQ =
    quiz.completed
      ? mostRecentAnswered.find((q) => !quiz.answers[q.id].isCorrect) || mostRecentAnswered[0]
      : currentQ && quiz.answers[currentQ.id]
        ? currentQ
        : undefined;
  if (!targetQ && answeredIds.length > 0) {
    targetQ = mostRecentAnswered[0];
  }
  if (!targetQ) {
    targetQ = currentQ || quiz.questions[0];
  }
  const ans = targetQ ? quiz.answers[targetQ.id] : undefined;
  const correctList = targetQ
    ? targetQ.correctOptionIds.map((id) => `${id}) ${targetQ!.options.find((o) => o.id === id)?.text || ''}`).join(', ')
    : '';
  const chosenList = ans && targetQ
    ? ans.selectedOptionIds.map((id) => `${id}) ${targetQ!.options.find((o) => o.id === id)?.text || ''}`).join(', ')
    : '';

  if (quiz.language === 'rw') {
    return `Mpa ibisobanuro birambuye kuri iki kibazo cya MCQ:\n\nIkibazo: ${targetQ?.question}\nIgisubizo cy'ukuri: ${correctList}${chosenList ? `\nIcyo nahisemo: ${chosenList}` : ''}\n\nSobanura neza impamvu igisubizo cy'ukuri ari cyo, kandi umpe urugero rworoshye rufasha kubyumva neza.`;
  }
  if (quiz.language === 'fr') {
    return `Explique-moi en détail cette question à choix multiples :\n\nQuestion : ${targetQ?.question}\nBonne réponse : ${correctList}${chosenList ? `\nMa réponse : ${chosenList}` : ''}\n\nExplique clairement pourquoi la bonne réponse est correcte avec un exemple concret.`;
  }
  return `Please explain this multiple-choice question in more detail:\n\nQuestion: ${targetQ?.question}\nCorrect answer: ${correctList}${chosenList ? `\nMy answer: ${chosenList}` : ''}\n\nExplain clearly why the correct answer is right, why distractors are wrong, and give a simple practical example.`;
}

export function buildFurtherExplanationsPrompt(quiz: McqQuizSession): string {
  const summary = computeMcqScoreSummary(quiz);
  const missedQuestions = quiz.questions.filter((q) => quiz.answers[q.id] && !quiz.answers[q.id].isCorrect);
  if (missedQuestions.length === 0) {
    return buildExplainAnswerPrompt(quiz);
  }
  const bullets = missedQuestions
    .slice(0, 6)
    .map((q) => {
      const correctText = q.correctOptionIds
        .map((id) => `${id}) ${q.options.find((o) => o.id === id)?.text || ''}`)
        .join(', ');
      return `- ${q.question} (Correct: ${correctText}; Concept: ${q.topic})`;
    })
    .join('\n');

  if (quiz.language === 'rw') {
    return `Narushije amanota ${summary.correct}/${summary.total} (${summary.percentage}%) kuri "${quiz.title}". Nyamuneka nsobanurira birambuye ibitekerezo bijyanye n'ibibazo nibeshye:\n${bullets}`;
  }
  if (quiz.language === 'fr') {
    return `J'ai obtenu ${summary.correct}/${summary.total} (${summary.percentage}%) au quiz « ${quiz.title} ». Peux-tu m'expliquer plus en détail les concepts que j'ai manqués :\n${bullets}`;
  }
  return `I scored ${summary.correct}/${summary.total} (${summary.percentage}%) on "${quiz.title}". Please explain the concepts behind the questions I missed so I can master them:\n${bullets}`;
}

// ---------------------------------------------------------------------------
// Local Storage Persistence (Zero Firestore Rule Changes)
// ---------------------------------------------------------------------------

type StoredMcqMap = Record<string, McqQuizSession>;

function loadMcqMap(): StoredMcqMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MCQ_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as StoredMcqMap;
  } catch {
    return {};
  }
}

function saveMcqMap(map: StoredMcqMap): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map).sort(
      (a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0)
    );
    const trimmed = Object.fromEntries(entries.slice(0, MAX_STORED_QUIZZES));
    window.localStorage.setItem(MCQ_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {}
}

export function saveMcqQuizToStorage(messageId: string, quiz: McqQuizSession): void {
  if (!messageId || !quiz) return;
  const map = loadMcqMap();
  map[messageId] = { ...quiz, updatedAt: Date.now() };
  saveMcqMap(map);
}

export function loadMcqQuizFromStorage(messageId: string): McqQuizSession | null {
  if (!messageId) return null;
  const map = loadMcqMap();
  const q = map[messageId];
  if (!q || !Array.isArray(q.questions) || q.questions.length === 0) return null;
  return q;
}

export function getMcqRecordMap(): StoredMcqMap {
  return loadMcqMap();
}

export function removeMcqQuizzesFromStorage(messageIds: string[]): void {
  if (!messageIds.length) return;
  const map = loadMcqMap();
  let changed = false;
  for (const id of messageIds) {
    if (id in map) {
      delete map[id];
      changed = true;
    }
  }
  if (changed) saveMcqMap(map);
}

// ---------------------------------------------------------------------------
// Localized UI Copy (EN / RW / FR)
// ---------------------------------------------------------------------------

export function getMcqUiStrings(language: McqLanguage) {
  if (language === 'rw') {
    return {
      questionLabel: (cur: number, total: number) => `Ikibazo ${cur} / ${total}`,
      beginner: 'Ibanze',
      intermediate: 'Hagati',
      advanced: 'Hejuru',
      oneByOneBadge: 'Kimwe kimwe',
      multiSelectHint: 'Hitamo ibisubizo byose by’ukuri',
      submitAnswer: 'Emeza Igisubizo',
      correctTitle: 'Wabikoze neza!',
      incorrectTitle: 'Igisubizo si cyo',
      correctAnswerIs: 'Igisubizo cy’ukuri ni',
      whyWrongLabel: 'Impamvu icyo wahisemo atari cyo:',
      explanationLabel: 'Ibisobanuro:',
      nextQuestion: 'Ikibazo Gikurikira',
      seeResults: 'Reba Amanota',
      resultsTitle: 'Incamake y’Amanota',
      totalLabel: 'Byose',
      correctLabel: 'By’ukuri',
      incorrectLabel: 'Byibeshye',
      unansweredLabel: 'Bitasubijwe',
      weakTopicsTitle: 'Ibice ukeneye kwibandaho',
      allMasteredNote: 'Watsinze ibibazo byose! Komereza aho.',
      retryQuiz: 'Subiramo Quiz',
      reviewWrong: 'Reba Ibyo Wibeshye',
      reviewAll: 'Reba Ibibazo Byose',
      newQuiz: 'Quiz Nshya',
      furtherExplanations: 'Saba Ibisobanuro Birambuye',
      backToResults: 'Subira ku Manota',
      yourAnswer: 'Icyo wahisemo',
      harderBtn: 'Bikomeze',
      moreBtn: '+5 Ibindi',
      answeredProgress: (done: number, total: number) => `${done}/${total} byasubijwe`,
      attemptLabel: (n: number) => `Inshuro ya ${n}`,
      noWrongToReview: 'Nta kibazo na kimwe wibeshye!',
    };
  }
  if (language === 'fr') {
    return {
      questionLabel: (cur: number, total: number) => `Question ${cur} / ${total}`,
      beginner: 'Débutant',
      intermediate: 'Intermédiaire',
      advanced: 'Avancé',
      oneByOneBadge: 'Une par une',
      multiSelectHint: 'Sélectionnez toutes les bonnes réponses',
      submitAnswer: 'Valider la réponse',
      correctTitle: 'Bonne réponse !',
      incorrectTitle: 'Réponse incorrecte',
      correctAnswerIs: 'La bonne réponse est',
      whyWrongLabel: 'Pourquoi votre choix est incorrect :',
      explanationLabel: 'Explication :',
      nextQuestion: 'Question suivante',
      seeResults: 'Voir les résultats',
      resultsTitle: 'Résumé des résultats',
      totalLabel: 'Total',
      correctLabel: 'Correctes',
      incorrectLabel: 'Incorrectes',
      unansweredLabel: 'Sans réponse',
      weakTopicsTitle: 'Notions à renforcer',
      allMasteredNote: 'Score parfait ! Bravo.',
      retryQuiz: 'Recommencer',
      reviewWrong: 'Revoir les erreurs',
      reviewAll: 'Revoir tout',
      newQuiz: 'Nouveau quiz',
      furtherExplanations: 'Demander plus d’explications',
      backToResults: 'Retour aux résultats',
      yourAnswer: 'Votre réponse',
      harderBtn: 'Plus difficile',
      moreBtn: '+5 questions',
      answeredProgress: (done: number, total: number) => `${done}/${total} répondues`,
      attemptLabel: (n: number) => `Tentative ${n}`,
      noWrongToReview: 'Aucune erreur à revoir !',
    };
  }
  return {
    questionLabel: (cur: number, total: number) => `Question ${cur} / ${total}`,
    beginner: 'Beginner',
    intermediate: 'Intermediate',
    advanced: 'Advanced',
    oneByOneBadge: 'One by one',
    multiSelectHint: 'Select all correct answers',
    submitAnswer: 'Submit Answer',
    correctTitle: 'Correct!',
    incorrectTitle: 'Not quite right',
    correctAnswerIs: 'Correct answer:',
    whyWrongLabel: 'Why your choice is incorrect:',
    explanationLabel: 'Explanation:',
    nextQuestion: 'Next Question',
    seeResults: 'See Results',
    resultsTitle: 'Quiz Results',
    totalLabel: 'Total',
    correctLabel: 'Correct',
    incorrectLabel: 'Incorrect',
    unansweredLabel: 'Unanswered',
    weakTopicsTitle: 'Topics to Improve',
    allMasteredNote: 'Perfect score! You mastered every question.',
    retryQuiz: 'Retry Quiz',
    reviewWrong: 'Review Incorrect Answers',
    reviewAll: 'Review All Answers',
    newQuiz: 'New Quiz',
    furtherExplanations: 'Request Further Explanations',
    backToResults: 'Back to Results',
    yourAnswer: 'Your answer',
    harderBtn: 'Harder Quiz',
    moreBtn: '+5 More',
    answeredProgress: (done: number, total: number) => `${done}/${total} answered`,
    attemptLabel: (n: number) => `Attempt ${n}`,
    noWrongToReview: 'No incorrect answers to review!',
  };
}

// ---------------------------------------------------------------------------
// AI Quiz Generation (Client SDK + Server Fallback)
// ---------------------------------------------------------------------------

function buildMcqPrompt(params: {
  userMessage: string;
  topic?: string;
  questionCount: number;
  difficulty: McqDifficulty;
  language: McqLanguage;
  allowMultiple?: boolean;
  recentMessages?: McqConversationMessage[];
  attachments?: McqSourceAttachment[];
  excludeQuestions?: string[];
}): { systemInstruction: string; userText: string } {
  const langName =
    params.language === 'rw'
      ? 'Kinyarwanda (keep standard technical terms like HTML, SQL, CSS, API, Python, tag, function, primary key accurate in English where appropriate)'
      : params.language === 'fr'
        ? 'French (keep standard technical terms accurate)'
        : 'English';

  const systemInstruction = [
    'You are an expert educator and exam designer for Izi AI.',
    `Generate EXACTLY ${params.questionCount} high-quality, factually accurate multiple-choice question(s) in ${langName}.`,
    `Difficulty level: ${params.difficulty}.`,
    params.allowMultiple
      ? 'Multiple correct answers are allowed when appropriate.'
      : 'Each question MUST have EXACTLY ONE correct answer.',
    'Each question MUST have EXACTLY 4 realistic, distinct options labeled A, B, C, and D. Avoid silly or obvious distractors.',
    'Avoid duplicate questions or rephrased repeats.',
    'Include a clear, educational explanation of why the correct answer is right, AND concise wrongOptionExplanations for the incorrect options.',
    'Include a short, specific concept/topic tag (2-4 words) for each question so weak areas can be tracked.',
    'Respond with STRICT JSON ONLY matching this schema (no markdown commentary outside JSON):',
    '{"title":"string","topic":"string","language":"en|rw|fr","difficulty":"beginner|intermediate|advanced","questions":[{"question":"string","options":[{"id":"A","text":"string"},{"id":"B","text":"string"},{"id":"C","text":"string"},{"id":"D","text":"string"}],"correctOptionIds":["A"],"explanation":"string","wrongOptionExplanations":{"B":"string","C":"string","D":"string"},"topic":"string","difficulty":"beginner|intermediate|advanced"}]}',
  ].join('\n');

  const parts: string[] = [`USER REQUEST: ${params.userMessage}`];
  if (params.topic) parts.push(`TARGET TOPIC: ${params.topic}`);

  const docTexts = (params.attachments || [])
    .filter((a) => typeof a.textContent === 'string' && a.textContent.trim().length > 0)
    .map((a) => `[SOURCE DOCUMENT: ${a.name || 'document'}]\n${a.textContent!.slice(0, 14_000)}`);
  if (docTexts.length > 0) {
    parts.push(`BASE THE QUESTIONS STRICTLY ON THESE SOURCE MATERIALS:\n${docTexts.join('\n\n')}`);
  }

  const recent = (params.recentMessages || []).slice(-8);
  if (recent.length > 0) {
    const transcript = recent
      .map((m) => `${m.sender === 'user' ? 'User' : 'Assistant'}: ${String(m.text || '').slice(0, 1500)}`)
      .join('\n\n');
    parts.push(`RECENT CONVERSATION CONTEXT (use this if user refers to what was just taught):\n${transcript}`);
  }

  if (params.excludeQuestions && params.excludeQuestions.length > 0) {
    parts.push(
      `DO NOT REPEAT OR CLOSELY REPHRASE ANY OF THESE EXISTING QUESTIONS:\n${params.excludeQuestions
        .slice(-25)
        .map((q, i) => `${i + 1}. ${q}`)
        .join('\n')}`
    );
  }

  return { systemInstruction, userText: parts.join('\n\n') };
}

export interface GenerateMcqQuizParams {
  userMessage: string;
  topic?: string;
  questionCount: number;
  difficulty: McqDifficulty;
  language: McqLanguage;
  mode: McqMode;
  allowMultiple?: boolean;
  recentMessages?: McqConversationMessage[];
  attachments?: McqSourceAttachment[];
  excludeQuestions?: string[];
  sourceSummary?: string;
  abortSignal?: AbortSignal;
}

export async function generateMcqQuiz(params: GenerateMcqQuizParams): Promise<McqQuizSession> {
  const safeCount = Math.max(1, Math.min(MAX_QUESTIONS_PER_BATCH, params.questionCount || DEFAULT_QUESTION_COUNT));
  const { systemInstruction, userText } = buildMcqPrompt({
    ...params,
    questionCount: safeCount,
  });

  const binaryParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
  for (const att of params.attachments || []) {
    if (att.base64 && att.mimeType && !att.textContent) {
      const cleanMime = att.mimeType.trim().toLowerCase();
      if (cleanMime === 'application/pdf' || cleanMime.startsWith('image/')) {
        const cleanData = att.base64.replace(/^data:[^;]+;base64,/, '').trim();
        if (cleanData) {
          binaryParts.push({ inlineData: { mimeType: cleanMime, data: cleanData } });
        }
      }
    }
  }

  const keysToTry = getGeminiApiKeysArray();
  const meta = {
    topic: params.topic,
    language: params.language,
    difficulty: params.difficulty,
    mode: params.mode,
    allowMultiple: params.allowMultiple,
    sourceSummary: params.sourceSummary,
    excludeQuestions: params.excludeQuestions,
  };

  // Run all Gemini MCQ generation on the server (/api/mcq/generate) using process.env.GEMINI_API_KEY
  const endpoint = resolveApiEndpoint('/api/mcq/generate');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.abortSignal,
    body: JSON.stringify({
      systemInstruction,
      userText,
      binaryAttachments: binaryParts.map((b) => b.inlineData),
      customApiKeys: keysToTry,
      meta,
    }),
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    const errMsg = errBody?.error || `HTTP ${response.status}`;
    if (params.language === 'rw') {
      throw new Error(`Ntibyakunze gutegura ibibazo bya MCQ (${errMsg}). Ongera ugerageze.`);
    }
    if (params.language === 'fr') {
      throw new Error(`Impossible de générer le quiz (${errMsg}). Veuillez réessayer.`);
    }
    throw new Error(`Could not generate the quiz (${errMsg}). Please try again.`);
  }

  const data = await response.json();
  return validateAndNormalizeMcqQuiz(data?.quiz || data?.rawText || data, meta);
}

export interface EvaluatePastedMcqParams {
  pasted: McqPastedQuestion;
  language: McqLanguage;
  difficulty?: McqDifficulty;
  topic?: string;
  abortSignal?: AbortSignal;
}

/**
 * Turns a user-pasted A/B/C/D question into an interactive 1-question quiz card
 * WITHOUT altering the user's question or option text and WITHOUT triggering image generation.
 */
export async function evaluatePastedMcqQuestion(
  params: EvaluatePastedMcqParams
): Promise<McqQuizSession> {
  const { pasted, language } = params;
  const langLabel =
    language === 'rw' ? 'Kinyarwanda' : language === 'fr' ? 'French' : 'English';

  const systemInstruction = [
    'You are Izi AI, an accurate academic assessment assistant.',
    'The user pasted a multiple-choice question with options A, B, C, and D.',
    'Identify the single factually correct option letter (A, B, C, or D) and write clear educational explanations.',
    `Write all explanations, title, and topic in ${langLabel}.`,
    'Respond with STRICT JSON ONLY (no markdown prose outside JSON).',
    'Required schema:',
    '{',
    '  "title": "Short quiz title",',
    '  "topic": "Short topic name",',
    '  "difficulty": "beginner" | "intermediate" | "advanced",',
    '  "language": "en" | "rw" | "fr",',
    '  "questions": [{',
    '    "question": "<copy exact question text>",',
    '    "options": [',
    '      { "id": "A", "text": "<copy option A>" },',
    '      { "id": "B", "text": "<copy option B>" },',
    '      { "id": "C", "text": "<copy option C>" },',
    '      { "id": "D", "text": "<copy option D>" }',
    '    ],',
    '    "correctOptionIds": ["B"],',
    '    "explanation": "Concise, accurate explanation of why the correct option is right.",',
    '    "wrongOptionExplanations": { "A": "Why A is incorrect", "C": "Why C is incorrect", "D": "Why D is incorrect" },',
    '    "topic": "Short topic",',
    '    "difficulty": "beginner" | "intermediate" | "advanced"',
    '  }]',
    '}',
  ].join('\n');

  const userText = [
    'Evaluate this exact pasted multiple-choice question:',
    pasted.question,
    ...pasted.options.map((o) => `${o.id}. ${o.text}`),
  ].join('\n');

  const meta = {
    topic: params.topic,
    language,
    difficulty: params.difficulty || 'intermediate',
    mode: 'one_by_one' as McqMode,
    allowMultiple: false,
  };

  const keysToTry = getGeminiApiKeysArray();

  const finalizeVerbatim = (raw: unknown): McqQuizSession => {
    const normalized = validateAndNormalizeMcqQuiz(raw, meta);
    const first = normalized.questions[0];
    return {
      ...normalized,
      mode: 'one_by_one',
      questions: [
        {
          ...first,
          // Always preserve the user's exact pasted question and options verbatim
          question: pasted.question,
          options: pasted.options.map((o) => ({ id: o.id, text: o.text })),
          allowMultiple: false,
        },
      ],
    };
  };

  // Run pasted-question evaluation on the server (/api/mcq/generate) using process.env.GEMINI_API_KEY
  const endpoint = resolveApiEndpoint('/api/mcq/generate');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.abortSignal,
    body: JSON.stringify({
      systemInstruction,
      userText,
      binaryAttachments: [],
      customApiKeys: keysToTry,
      meta,
    }),
  });

  if (!response.ok) {
    const errBody = await response.json().catch(() => ({}));
    const errMsg = errBody?.error || `HTTP ${response.status}`;
    if (language === 'rw') {
      throw new Error(`Ntibyakunze gusuzuma ikibazo watanze (${errMsg}). Ongera ugerageze.`);
    }
    if (language === 'fr') {
      throw new Error(`Impossible d'évaluer la question collée (${errMsg}). Veuillez réessayer.`);
    }
    throw new Error(`Could not evaluate the pasted question (${errMsg}). Please try again.`);
  }

  const data = await response.json();
  return finalizeVerbatim(data?.quiz || data?.rawText || data);
}

// Re-export helper type for convenience
export type { McqAnswerRecord };
