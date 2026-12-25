import type {
  IntakeFormOption,
  IntakeFormQuestion,
  IntakeFormSession,
  McqLanguage,
} from '../types/mcq';
import {
  KINYARWANDA_QUALITY_DIRECTIVE,
  getGeminiApiKeysArray,
  resolveApiEndpoint,
} from './geminiService';
import { detectMcqLanguage } from './mcqService';

export const INTAKE_FORM_STORAGE_KEY = 'izi_ai_intake_forms_v1';
const MAX_STORED_FORMS = 80;

// -----------------------------------------------------------------------------
// Marker stripping (safety net in case a model emits [[FORM:...]] inline)
// -----------------------------------------------------------------------------
export function stripFormMarkers(text: string): string {
  if (!text) return '';
  return text
    .replace(/\[\[FORM:[\s\S]*?\]\]/gi, '')
    .replace(/\[\[\/FORM\]\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// -----------------------------------------------------------------------------
// LocalStorage persistence (100% Firestore-safe — zero firestore.rules edits)
// -----------------------------------------------------------------------------
function readFormsMap(): Record<string, IntakeFormSession> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(INTAKE_FORM_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, IntakeFormSession>) : {};
  } catch {
    return {};
  }
}

function writeFormsMap(map: Record<string, IntakeFormSession>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map);
    if (entries.length > MAX_STORED_FORMS) {
      entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
      const trimmed: Record<string, IntakeFormSession> = {};
      for (const [k, v] of entries.slice(0, MAX_STORED_FORMS)) {
        trimmed[k] = v;
      }
      window.localStorage.setItem(INTAKE_FORM_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(INTAKE_FORM_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function loadIntakeFormFromStorage(messageId: string): IntakeFormSession | null {
  if (!messageId) return null;
  const map = readFormsMap();
  return map[messageId] || null;
}

export function saveIntakeFormToStorage(messageId: string, form: IntakeFormSession): void {
  if (!messageId || !form) return;
  const map = readFormsMap();
  map[messageId] = { ...form, updatedAt: Date.now() };
  writeFormsMap(map);
}

export function removeIntakeFormsFromStorage(messageIds: string[]): void {
  if (!Array.isArray(messageIds) || messageIds.length === 0) return;
  const map = readFormsMap();
  let changed = false;
  for (const id of messageIds) {
    if (id in map) {
      delete map[id];
      changed = true;
    }
  }
  if (changed) writeFormsMap(map);
}

// -----------------------------------------------------------------------------
// Localized UI labels & helpers
// -----------------------------------------------------------------------------
export function getIntakeFormUiStrings(language: McqLanguage) {
  if (language === 'rw') {
    return {
      defaultTitle: 'Reka menye aho duhera',
      subtitle: 'Hitamo ibisubizo bihuye nawe kugira ngo ngufashe neza.',
      defaultSubmit: 'Tangira amasomo yanjye 🚀',
      defaultPlanSubmit: 'Komeza 🚀',
      submittedBadge: 'Byoherejwe',
      submittedNote: 'Ibisubizo byawe byakiriwe — isomo ryateguwe rihuye na byo.',
    };
  }
  if (language === 'fr') {
    return {
      defaultTitle: 'Faisons le point pour bien commencer',
      subtitle: 'Sélectionnez les options qui correspondent le mieux à votre profil.',
      defaultSubmit: 'Commencer mes leçons 🚀',
      defaultPlanSubmit: 'Continuer 🚀',
      submittedBadge: 'Envoyé',
      submittedNote: 'Vos préférences sont enregistrées — la suite est adaptée à votre choix.',
    };
  }
  return {
    defaultTitle: 'Help me tailor your starting point',
    subtitle: 'Pick the options that fit you best so I can personalize the next step.',
    defaultSubmit: 'Start my lessons 🚀',
    defaultPlanSubmit: 'Continue 🚀',
    submittedBadge: 'Submitted',
    submittedNote: 'Choices saved — your tailored response follows below.',
  };
}

function inferFormTopicAndIntent(
  sourceText: string,
  language: McqLanguage
): { topic: string; intentType: 'learn' | 'plan' } {
  const raw = (sourceText || '').trim();
  const lower = raw.toLowerCase();

  const isPlan =
    /\b(business\s*plan|umushinga|porogaramu|startup|project|projet|website|urubuga|app|application|routine|schedule|budget|career\s*plan|marketing\s*plan|content\s*plan|meal\s*plan|workout\s*plan|fitness\s*plan|gahunda|gutegura|plan)\b/i.test(
      lower
    ) && !/\b(kwiga|learn|apprendre|teach|nyigisha|study)\b/i.test(lower);

  const knownTopics: Array<[RegExp, string]> = [
    [/\b(forex|fx)\b/i, 'Forex'],
    [/\b(trading|trade|mt5|metatrader)\b/i, 'Trading'],
    [/\b(crypto|bitcoin|ethereum|web3)\b/i, 'Crypto'],
    [/\b(gold|xau\/?usd|zahabu)\b/i, 'Gold (XAU/USD)'],
    [/\b(python)\b/i, 'Python'],
    [/\b(javascript|js|typescript|ts)\b/i, 'JavaScript'],
    [/\b(react)\b/i, 'React'],
    [/\b(web\s*dev|website|urubuga)\b/i, 'Web Development'],
    [/\b(mobile\s*app|android|ios)\b/i, 'Mobile Apps'],
    [/\b(programming|coding|code|porogaramu)\b/i, 'Programming'],
    [/\b(business\s*plan)\b/i, 'Business Plan'],
    [/\b(business|ubucuruzi|startup|entreprise)\b/i, 'Business'],
    [/\b(marketing)\b/i, 'Marketing'],
    [/\b(ui\/?ux|design)\b/i, 'Design'],
    [/\b(excel)\b/i, 'Excel'],
    [/\b(data\s*science)\b/i, 'Data Science'],
    [/\b(investing|ishoramari|stocks)\b/i, 'Investing'],
    [/\b(english|icyongereza)\b/i, 'English'],
    [/\b(french|igifaransa)\b/i, 'French'],
    [/\b(kinyarwanda)\b/i, 'Kinyarwanda'],
    [/\b(video\s*editing|video)\b/i, 'Video Editing'],
    [/\b(photography|photo)\b/i, 'Photography'],
    [/\b(guitar)\b/i, 'Guitar'],
    [/\b(piano)\b/i, 'Piano'],
    [/\b(chess)\b/i, 'Chess'],
    [/\b(ai|artificial\s*intelligence)\b/i, 'AI'],
  ];

  for (const [pattern, label] of knownTopics) {
    if (pattern.test(lower)) {
      return { topic: label, intentType: isPlan ? 'plan' : 'learn' };
    }
  }

  // Extract trailing phrase after common starters
  const stripped = raw
    .replace(
      /^(ndashaka\s+kwiga|nshaka\s+kwiga|ndifuza\s+kwiga|mfasha\s+kwiga|nyigisha|ndashaka\s+gukora|nshaka\s+gukora|mfasha\s+gutegura|i\s+want\s+to\s+learn|i'd\s+like\s+to\s+learn|help\s+me\s+learn|teach\s+me|i\s+want\s+to\s+(build|create|start|plan)|help\s+me\s+(plan|build|start|create)|je\s+veux\s+apprendre|aide[- ]moi\s+[àa]\s+apprendre|je\s+veux\s+(cr[eé]er|faire|lancer|pr[eé]parer))\s+/i,
      ''
    )
    .replace(/[?.!]+$/g, '')
    .trim();

  if (stripped && stripped.length >= 2 && stripped.length <= 36) {
    return {
      topic: stripped.charAt(0).toUpperCase() + stripped.slice(1),
      intentType: isPlan ? 'plan' : 'learn',
    };
  }

  return {
    topic: language === 'rw' ? 'iyi ngingo' : language === 'fr' ? 'ce sujet' : 'this topic',
    intentType: isPlan ? 'plan' : 'learn',
  };
}

export function compactIntakeQuestionKey(question: string, language: McqLanguage): string {
  const q = (question || '').toLowerCase();

  const matches: Array<[RegExp, Record<McqLanguage, string>]> = [
    [/\b(urwego|level|experience|niveau|ubumenyi|stage|rwego)\b/i, { rw: 'Urwego', en: 'Level', fr: 'Niveau' }],
    [/\b(isoko|soko|market|march[eé]|pair|pairs|asset)\b/i, { rw: 'Isoko', en: 'Market', fr: 'Marché' }],
    [/\b(intego|goal|objective|objectif|aim|why|impamvu)\b/i, { rw: 'Intego', en: 'Goal', fr: 'Objectif' }],
    [/\b(igikoresho|device|tool|appareil|mudasobwa|telefoni|laptop|phone)\b/i, { rw: 'Igikoresho', en: 'Device', fr: 'Appareil' }],
    [/\b(igihe|umwanya|time|daily|temps|hours|minutes|amasaha|iminota|schedule)\b/i, { rw: 'Igihe', en: 'Time', fr: 'Temps' }],
    [/\b(uburyo|style|prefer|format|m[eé]thode|approach|pace)\b/i, { rw: 'Uburyo', en: 'Style', fr: 'Style' }],
    [/\b(ubwoko|type|kind|sector|category|cat[eé]gorie|ubucuruzi)\b/i, { rw: 'Ubwoko', en: 'Type', fr: 'Type' }],
    [/\b(amafaranga|budget|capital|ingengo|igishoro|funding)\b/i, { rw: 'Igishoro', en: 'Budget', fr: 'Budget' }],
    [/\b(ururimi|language|langue)\b/i, { rw: 'Ururimi', en: 'Language', fr: 'Langue' }],
    [/\b(icyiciro|phase|stade|step)\b/i, { rw: 'Icyiciro', en: 'Stage', fr: 'Étape' }],
  ];

  for (const [regex, labels] of matches) {
    if (regex.test(q)) return labels[language];
  }

  // Fallback: compress question into 1-2 clean words
  const cleaned = (question || '')
    .replace(/^\d+[\.)]\s*/, '')
    .replace(
      /^(ni\s+(ikihe|uruhe|irihe|ubuhe|iyihe|uwihe|iki)|wifuza|ubasha|uzakoresha|what\s+(is|are|do|does|would|will|kind\s+of)|which|how\s+(much|do|would)|quel(le)?s?\s+(est|sont))\s+/i,
      ''
    )
    .replace(/\b(your|you|wawe|yawe|muri|ubu|kuri|votre|vos|actuel(le)?)\b/gi, '')
    .replace(/[?:.,!()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleaned.split(' ').filter(Boolean).slice(0, 2);
  if (words.length === 0) {
    return language === 'rw' ? 'Amahitamo' : language === 'fr' ? 'Choix' : 'Choice';
  }
  const result = words.join(' ');
  return result.charAt(0).toUpperCase() + result.slice(1);
}

export function compactIntakeOptionValue(label: string): string {
  const raw = (label || '').trim();
  const lower = raw.toLowerCase();

  // Well-known compact values so summaries stay crisp like "beginner", "forex", "both", "professional"
  if (/\b(complete\s+beginner|from\s+zero|from\s+scratch|starting\s+from\s+zero|ndatangira\s+ku\s+busa|ntacyo\s+nzi|d[eé]butant\s+complet|z[eé]ro)\b/i.test(lower)) {
    return 'beginner';
  }
  if (/\b(few\s+basic|some\s+basic|basic\s+terms|ubumenyi\s+buke|ibintu\s+bike|quelques\s+(notions|bases))\b/i.test(lower)) {
    return 'basics';
  }
  if (/\b(demo\s+account|compte\s+d[eé]mo|practiced\s+on\s+a\s+demo|nigeze\s+gukora\s+demo)\b/i.test(lower)) {
    return 'demo';
  }
  if (/\b(already\s+trade|want\s+to\s+improve|already\s+familiar|nsanzwe\s+ncuruza|nsanzwe\s+mbizi|deeper\s+mastery|je\s+trade\s+d[eé]j[àa]|approfondir)\b/i.test(lower)) {
    return 'intermediate';
  }
  if (/\b(professional|full[-\s]?time|umwuga|professionnel)\b/i.test(lower)) {
    return 'professional';
  }
  if (/\b(both|byombi|les\s+deux|phone\s+and\s+laptop|telefoni\s+na\s+mudasobwa)\b/i.test(lower)) {
    return 'both';
  }
  if (/\b(phone\s+only|telefoni\s+gusa|t[eé]l[eé]phone\s+uniquement|mobile\s+only)\b/i.test(lower)) {
    return 'phone';
  }
  if (/\b(laptop|desktop|mudasobwa|ordinateur)\b/i.test(lower) && !/\b(both|byombi|les\s+deux|phone|telefoni)\b/i.test(lower)) {
    return 'laptop';
  }
  if (/\b(forex|eur\/?usd|devises|amafaranga)\b/i.test(lower)) {
    return 'forex';
  }
  if (/\b(gold|xau\/?usd|zahabu|\bor\b)\b/i.test(lower)) {
    return 'gold';
  }
  if (/\b(crypto|bitcoin|ethereum)\b/i.test(lower)) {
    return 'crypto';
  }
  if (/\b(not\s+sure|sinzi\s+neza|je\s+ne\s+sais\s+pas|help\s+me\s+choose|recommend)\b/i.test(lower)) {
    return 'flexible';
  }

  // General clean compaction: remove parenthetical hints, em-dash tails, and trim concisely
  const concise = raw
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s*[—–]\s*.*$/, '')
    .replace(/[.!]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (concise.length <= 28) return concise;
  return concise.split(' ').slice(0, 4).join(' ').replace(/[,:;]+$/, '');
}

export function buildIntakeFormSubmissionSummary(form: IntakeFormSession): string {
  const { topic, intentType } = form.topic
    ? { topic: form.topic, intentType: form.intentType || 'learn' }
    : inferFormTopicAndIntent(`${form.title} ${form.questions.map((q) => q.question).join(' ')}`, form.language);

  const pairs: string[] = [];
  for (const q of form.questions) {
    const selectedId = form.selectedOptionIds[q.id] || q.defaultOptionId || q.options[0]?.id;
    const selectedOpt = q.options.find((o) => o.id === selectedId) || q.options[0];
    if (!selectedOpt) continue;
    const key = compactIntakeQuestionKey(q.question, form.language);
    const val = compactIntakeOptionValue(selectedOpt.label);
    if (!val) continue;
    pairs.push(`${key}: ${val}`);
  }

  const joinedPairs = pairs.join('. ');

  if (form.language === 'rw') {
    const intro = intentType === 'plan' ? `Ndashaka gutegura ${topic}` : `Ndashaka kwiga ${topic}`;
    const outro =
      intentType === 'plan'
        ? 'Tangira kunyobora intambwe ku yindi.'
        : 'Tangira kunyigisha intambwe ku yindi.';
    return joinedPairs ? `${intro}. ${joinedPairs}. ${outro}` : `${intro}. ${outro}`;
  }

  if (form.language === 'fr') {
    const intro = intentType === 'plan' ? `Je veux préparer ${topic}` : `Je veux apprendre ${topic}`;
    const outro =
      intentType === 'plan'
        ? 'Commence à me guider étape par étape.'
        : 'Commence à m’enseigner étape par étape.';
    return joinedPairs ? `${intro}. ${joinedPairs}. ${outro}` : `${intro}. ${outro}`;
  }

  const intro = intentType === 'plan' ? `I want to build ${topic}` : `I want to learn ${topic}`;
  const outro =
    intentType === 'plan'
      ? 'Start guiding me step by step.'
      : 'Start teaching me step by step.';
  return joinedPairs ? `${intro}. ${joinedPairs}. ${outro}` : `${intro}. ${outro}`;
}

// -----------------------------------------------------------------------------
// Smart trigger detector: Onboarding / Planning Form vs. Knowledge Quiz (MCQ)
// -----------------------------------------------------------------------------
export interface IntakeFormTriggerParams {
  userMessage: string;
  assistantText: string;
  isRegularChat: boolean;
  isDedicatedChannel: boolean;
  isMt5Context: boolean;
  receivedModelAction: boolean;
  isDocumentCommand: boolean;
  isExplicitMcq: boolean;
  isTutorContinuation?: boolean;
  isIntakeSubmission?: boolean;
  hasRecentSubmittedIntakeForm?: boolean;
  enabled: boolean;
}

export function shouldTriggerIntakeForm(params: IntakeFormTriggerParams): boolean {
  if (!params.enabled) return false;
  if (!params.isRegularChat || params.isDedicatedChannel) return false;
  if (params.isMt5Context || params.receivedModelAction) return false;
  if (params.isDocumentCommand || params.isExplicitMcq) return false;
  if (params.isTutorContinuation || params.isIntakeSubmission) return false;
  if (params.hasRecentSubmittedIntakeForm) return false;

  const user = (params.userMessage || '').trim();
  const assistant = (params.assistantText || '').trim();
  if (!user || user.length < 6) return false;
  if (!assistant || assistant.length < 25) return false;

  // Skip error replies
  if (/^(sorry,?\s*i\s*encountered|error:|⚠️|❌|habaye ikosa|imashini|rate limit)/i.test(assistant)) {
    return false;
  }

  // Skip very long, already-detailed specs where the user already specified level, budget, timeline, etc.
  if (user.length > 260) return false;

  const lower = user.toLowerCase();

  // Simple greetings / acknowledgments never trigger a form
  if (/^(hi|hello|hey|yo|mwaramutse|mwiriwe|muraho|bite|amakuru|salut|bonjour|bonsoir|ok|okay|sawa|yego|oya|thanks|thank you|murakoze|merci|komeza|continue|continuer|bikomeze)[\s!?.]*$/i.test(lower)) {
    return false;
  }

  // Single-concept definitional / explanation questions should teach + show McqQuizCard, NOT an intake form!
  const isPureConceptDefinition =
    /\b(ni\s+iki|sobanura|bisobanura\s+iki|what\s+is\s+(a|an|the)?\s*[\w-]{2,25}\??$|explain\s+[\w\s-]{2,35}$|how\s+does\s+[\w\s-]{2,35}\s+work|qu'est[- ]ce\s+que|explique(?:-moi)?)\b/i.test(lower) &&
    !/\b(ndashaka\s+kwiga|nshaka\s+kwiga|mfasha\s+kwiga|nyigisha|i\s+want\s+to\s+learn|help\s+me\s+learn|je\s+veux\s+apprendre|aide[- ]moi\s+[àa]\s+apprendre|business\s+plan|study\s+plan|workout\s+plan|umushinga)\b/i.test(lower);
  if (isPureConceptDefinition) return false;

  // Broad learning / onboarding / project-planning triggers (RW / EN / FR)
  const rwBroadIntent =
    /\b(ndashaka\s+kwiga|nshaka\s+kwiga|ndifuza\s+kwiga|mfasha\s+kwiga|nshaka\s+gutangira\s+kwiga|ndashaka\s+gutangira|ntangira\s+nte|mpereye\s+he|nabyiga\s+nte|ngire\s+nte\s+ngo\s+ntangire|nyigisha\s+(trading|forex|crypto|programming|coding|python|javascript|web|design|marketing|english|icyongereza|igifaransa|business|ubucuruzi|ai|excel|video|photography|photo|investing|ishoramari|mt5)|ndashaka\s+gukora\s+(business\s*plan|umushinga|porogaramu|app|website|urubuga|plan|gahunda|strategi|igishushanyo|imishinga)|nshaka\s+gukora\s+(business\s*plan|umushinga|porogaramu|app|website|plan|gahunda)|mfasha\s+(gutegura|gukora|gutangira)\s+(business\s*plan|umushinga|gahunda|plan|ubucuruzi|app|website|porogaramu|amasomo|kwiga))\b/i.test(lower);

  const enBroadIntent =
    /\b(i\s+want\s+to\s+learn|i'd\s+like\s+to\s+learn|i\s+wanna\s+learn|help\s+me\s+learn|teach\s+me\s+(how\s+to\s+)?(trading|forex|crypto|programming|coding|python|javascript|web\s*dev|design|marketing|english|french|kinyarwanda|excel|business|ai|investing|stocks|guitar|piano|chess|photography|video\s*editing|ui\/?ux|data\s*science|mt5|from\s+scratch)|i\s+want\s+to\s+(build|create|start|launch|write|make|plan)\s+(a|an|my)?\s*(business\s*plan|project|startup|app|website|study\s*plan|learning\s*plan|workout\s*plan|fitness\s*plan|budget|meal\s*plan|career\s*plan|content\s*plan|marketing\s*plan|course)|help\s+me\s+(plan|build|start|launch|create|design)\s+(a|an|my)?\s*(business|project|startup|plan|routine|schedule|app|website|portfolio|course|career)|how\s+(do|can|should)\s+i\s+(get\s+started|start\s+learning|begin)\s*(with|in|learning)?)\b/i.test(lower);

  const frBroadIntent =
    /\b(je\s+veux\s+apprendre|j'aimerais\s+apprendre|aide[- ]moi\s+[àa]\s+apprendre|apprends[- ]moi\s+(le|la|l'|les|[àa])\s*\w+|je\s+veux\s+(cr[eé]er|faire|lancer|pr[eé]parer|construire)\s+(un|une|mon|ma)\s*(business\s*plan|projet|plan|site|app|application|programme|routine|entreprise|strat[eé]gie)|aide[- ]moi\s+[àa]\s+(planifier|cr[eé]er|lancer|pr[eé]parer)\s+(un|une|mon|ma)|comment\s+(d[eé]buter|commencer)\s+([àa]|en|dans|avec)?)\b/i.test(lower);

  return rwBroadIntent || enBroadIntent || frBroadIntent;
}

// -----------------------------------------------------------------------------
// Robust JSON extraction
// -----------------------------------------------------------------------------
function extractJsonObject(raw: string): any | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {}
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {}
  }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(raw.slice(start, end + 1));
    } catch {}
  }
  return null;
}

// -----------------------------------------------------------------------------
// High-quality localized fallback intake forms (zero broken Kinyarwanda!)
// -----------------------------------------------------------------------------
function buildFallbackIntakeForm(userMessage: string, language: McqLanguage): IntakeFormSession {
  const lower = (userMessage || '').toLowerCase();
  const isTrading = /\b(trading|forex|crypto|mt5|gold|xau|eurusd|stocks|ishoramari|investing)\b/i.test(lower);
  const isCoding = /\b(programming|coding|code|python|javascript|web|app|website|porogaramu|urubuga|software|react|java)\b/i.test(lower);
  const isBusiness = /\b(business|ubucuruzi|umushinga|startup|marketing|plan|entreprise|projet)\b/i.test(lower);
  const now = Date.now();
  const strings = getIntakeFormUiStrings(language);

  const mkQ = (id: string, question: string, labels: string[]): IntakeFormQuestion => {
    const options: IntakeFormOption[] = labels.map((label, idx) => ({
      id: `opt_${idx + 1}`,
      label,
    }));
    return {
      id,
      question,
      options,
      defaultOptionId: options[0]?.id,
    };
  };

  let title = strings.defaultTitle;
  let submitLabel = isBusiness || (!isTrading && !isCoding) ? strings.defaultPlanSubmit : strings.defaultSubmit;
  let questions: IntakeFormQuestion[] = [];

  if (isTrading) {
    if (language === 'rw') {
      title = 'Reka menye aho duhera';
      submitLabel = 'Tangira amasomo yanjye 🚀';
      questions = [
        mkQ('q1', 'Urwego urimo ubu muri trading ni uruhe?', [
          'Ndatangira ku busa (ntacyo nzi na mba)',
          'Mfite ubumenyi buke (nzi amagambo y’ibanze)',
          'Nigeze gukora demo account',
          'Nsanzwe ncuruza ariko ndashaka kongera ubumenyi',
        ]),
        mkQ('q2', 'Ni irihe soko wifuza kwibandaho mbere?', [
          'Forex (nk’amafaranga ya EUR/USD)',
          'Zahabu (XAU/USD)',
          'Crypto (Bitcoin, Ethereum)',
          'Sinzi neza — mfasha guhitamo',
        ]),
        mkQ('q3', 'Ni ikihe gikoresho wifuza gukoresha mu kwiga?', [
          'Telefoni gusa',
          'Mudasobwa (laptop)',
          'Telefoni na mudasobwa byombi',
        ]),
        mkQ('q4', 'Ubasha kubona igihe kingana iki ku munsi?', [
          'Iminota 15–30 ku munsi',
          'Isaha 1 ku munsi',
          'Amasaha 2 cyangwa arenga',
        ]),
      ];
    } else if (language === 'fr') {
      title = 'Définissons votre point de départ';
      submitLabel = 'Commencer mes leçons 🚀';
      questions = [
        mkQ('q1', 'Quel est votre niveau actuel en trading ?', [
          'Débutant complet',
          'J’ai quelques notions de base',
          'J’ai déjà testé un compte démo',
          'Je trade déjà et je veux progresser',
        ]),
        mkQ('q2', 'Quel marché vous intéresse le plus ?', [
          'Forex (paires de devises comme EUR/USD)',
          'Or (XAU/USD)',
          'Crypto (Bitcoin, Ethereum)',
          'Je ne sais pas encore — conseille-moi',
        ]),
        mkQ('q3', 'Quel appareil allez-vous utiliser ?', [
          'Téléphone uniquement',
          'Ordinateur portable',
          'Les deux',
        ]),
        mkQ('q4', 'Combien de temps pouvez-vous y consacrer par jour ?', [
          '15 à 30 minutes',
          '1 heure',
          '2 heures ou plus',
        ]),
      ];
    } else {
      title = 'Let’s find your starting point';
      submitLabel = 'Start my lessons 🚀';
      questions = [
        mkQ('q1', 'What is your current trading experience?', [
          'Complete beginner (starting from zero)',
          'I know a few basic terms',
          'I have practiced on a demo account',
          'I already trade and want to improve',
        ]),
        mkQ('q2', 'Which market interests you most?', [
          'Forex (currency pairs like EUR/USD)',
          'Gold (XAU/USD)',
          'Crypto (Bitcoin, Ethereum)',
          'Not sure yet — help me choose',
        ]),
        mkQ('q3', 'What device will you learn and chart on?', [
          'Phone only',
          'Laptop / Desktop',
          'Both phone and laptop',
        ]),
        mkQ('q4', 'How much time can you practice daily?', [
          '15–30 minutes a day',
          'About 1 hour a day',
          '2+ hours a day',
        ]),
      ];
    }
  } else if (isCoding) {
    if (language === 'rw') {
      title = 'Reka menye aho duhera';
      submitLabel = 'Tangira amasomo yanjye 🚀';
      questions = [
        mkQ('q1', 'Urwego urimo ubu muri programming ni uruhe?', [
          'Ndatangira ku busa (ntacyo nzi na mba)',
          'Nzi ibintu bike by’ibanze',
          'Nigeze kwandika code nke',
        ]),
        mkQ('q2', 'Ni iki wifuza kubanza kumenya gukora?', [
          'Urubuga (Website)',
          'Porogaramu ya telefoni (Mobile App)',
          'Python / Data / AI',
          'Sinzi neza — mfasha guhitamo',
        ]),
        mkQ('q3', 'Uzakoresha iki mu kwiga?', [
          'Mudasobwa (laptop)',
          'Telefoni gusa',
          'Byombi',
        ]),
        mkQ('q4', 'Ni umwanya ungana iki ubona ku munsi?', [
          'Iminota 30 ku munsi',
          'Isaha 1 ku munsi',
          'Amasaha 2 cyangwa arenga',
        ]),
      ];
    } else if (language === 'fr') {
      title = 'Définissons votre parcours';
      submitLabel = 'Commencer mes leçons 🚀';
      questions = [
        mkQ('q1', 'Quel est votre niveau en programmation ?', [
          'Débutant complet',
          'Quelques bases',
          'J’ai déjà écrit un peu de code',
        ]),
        mkQ('q2', 'Que souhaitez-vous créer en priorité ?', [
          'Un site web',
          'Une application mobile',
          'Python / Data / IA',
          'Je ne sais pas encore',
        ]),
        mkQ('q3', 'Quel appareil utiliserez-vous ?', [
          'Ordinateur portable',
          'Téléphone uniquement',
          'Les deux',
        ]),
      ];
    } else {
      title = 'Let’s pick your coding path';
      submitLabel = 'Start my lessons 🚀';
      questions = [
        mkQ('q1', 'What is your current coding level?', [
          'Complete beginner',
          'I know a few basics',
          'I have built small scripts before',
        ]),
        mkQ('q2', 'What do you want to build first?', [
          'Websites',
          'Mobile apps',
          'Python / Automation / AI',
          'Not sure yet — recommend one',
        ]),
        mkQ('q3', 'What device will you use?', [
          'Laptop / Desktop',
          'Phone only',
          'Both',
        ]),
        mkQ('q4', 'How much time do you have each day?', [
          '30 minutes',
          '1 hour',
          '2+ hours',
        ]),
      ];
    }
  } else if (isBusiness) {
    if (language === 'rw') {
      title = 'Reka dufate iby’ibanze by’umushinga';
      submitLabel = 'Komeza 🚀';
      questions = [
        mkQ('q1', 'Umushinga wawe uri ku ruhe rwego ubu?', [
          'Ni igitekerezo gishya gusa',
          'Ndi mu myiteguro yo gutangira',
          'Nsanzwe naratangiye ariko ndashaka gukura',
        ]),
        mkQ('q2', 'Ubwoko bw’ubucuruzi urimo ni ubuhe?', [
          'Serivisi (Services)',
          'Kugurisha ibicuruzwa (Retail / Shop)',
          'Ikoranabuhanga / Online business',
          'Ubuhinzi / Ubworozi / Ibindi',
        ]),
        mkQ('q3', 'Intego nyamukuru yawe kuri iyi gahunda ni iyihe?', [
          'Gutangira buhoro buhoro',
          'Kubona abashoramari cyangwa inguzanyo',
          'Kongera abakiriya n’inyungu',
        ]),
      ];
    } else if (language === 'fr') {
      title = 'Précisons votre projet';
      submitLabel = 'Continuer 🚀';
      questions = [
        mkQ('q1', 'Où en est votre projet actuellement ?', [
          'Encore au stade d’idée',
          'En préparation pour le lancement',
          'Déjà lancé et je veux grandir',
        ]),
        mkQ('q2', 'Quel type d’activité envisagez-vous ?', [
          'Services',
          'Commerce / Boutique',
          'Digital / Business en ligne',
          'Agriculture / Autre secteur',
        ]),
        mkQ('q3', 'Quel est votre objectif principal ?', [
          'Lancer un plan simple et réaliste',
          'Convaincre des investisseurs ou une banque',
          'Attirer plus de clients',
        ]),
      ];
    } else {
      title = 'Quick details about your plan';
      submitLabel = 'Continue 🚀';
      questions = [
        mkQ('q1', 'What stage is your business or project in?', [
          'Just an idea right now',
          'Preparing to launch soon',
          'Already running and want to grow',
        ]),
        mkQ('q2', 'What type of business is it?', [
          'Services',
          'Physical products / Retail',
          'Online / Tech business',
          'Agriculture / Other',
        ]),
        mkQ('q3', 'What is your main goal for this plan?', [
          'Clear step-by-step launch roadmap',
          'Pitch investors or apply for funding',
          'Get more customers and revenue',
        ]),
      ];
    }
  } else {
    if (language === 'rw') {
      title = 'Reka menye aho duhera';
      submitLabel = 'Komeza 🚀';
      questions = [
        mkQ('q1', 'Urwego urimo ubu kuri iyi ngingo ni uruhe?', [
          'Ndatangira ku busa',
          'Mfite ubumenyi buke',
          'Nsanzwe mbizi ariko ndashaka kunonosora',
        ]),
        mkQ('q2', 'Wifuza ko tubigishanya dute?', [
          'Mu byiciro bigufi byoroshye',
          'N’ingero nyinshi z’ubuzima busanzwe',
          'Mu buryo bwihuse bwimbitse',
        ]),
        mkQ('q3', 'Ni umwanya ungana iki ubona ku munsi?', [
          'Iminota 15–30',
          'Isaha 1',
          'Amasaha arenga 1',
        ]),
      ];
    } else if (language === 'fr') {
      title = 'Définissons votre point de départ';
      submitLabel = 'Continuer 🚀';
      questions = [
        mkQ('q1', 'Quel est votre niveau actuel sur ce sujet ?', [
          'Débutant complet',
          'J’ai quelques bases',
          'Je connais déjà bien et je veux approfondir',
        ]),
        mkQ('q2', 'Comment préférez-vous apprendre ?', [
          'Étapes courtes et simples',
          'Beaucoup d’exemples concrets',
          'Approche rapide et approfondie',
        ]),
        mkQ('q3', 'Combien de temps par jour pouvez-vous y consacrer ?', [
          '15–30 minutes',
          '1 heure',
          'Plus d’une heure',
        ]),
      ];
    } else {
      title = 'Let’s find your starting point';
      submitLabel = 'Continue 🚀';
      questions = [
        mkQ('q1', 'What is your current level with this topic?', [
          'Complete beginner',
          'I know a few basics',
          'Already familiar — want deeper mastery',
        ]),
        mkQ('q2', 'How would you like to proceed?', [
          'Short, simple step-by-step lessons',
          'Lots of real-world examples',
          'Fast-paced and detailed',
        ]),
        mkQ('q3', 'How much time do you have each day?', [
          '15–30 minutes',
          'About 1 hour',
          'More than 1 hour',
        ]),
      ];
    }
  }

  const selectedOptionIds: Record<string, string> = {};
  for (const q of questions) {
    if (q.defaultOptionId) selectedOptionIds[q.id] = q.defaultOptionId;
  }

  const { topic, intentType } = inferFormTopicAndIntent(userMessage, language);

  return {
    id: `form_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    submitLabel,
    language,
    topic,
    intentType,
    questions,
    selectedOptionIds,
    submitted: false,
    createdAt: now,
    updatedAt: now,
  };
}

// -----------------------------------------------------------------------------
// Model-generated Intake / Clarification Form Card (via /api/mcq/generate)
// -----------------------------------------------------------------------------
export async function generateIntakeForm(params: {
  userMessage: string;
  assistantText: string;
  preferredLanguage?: McqLanguage;
  abortSignal?: AbortSignal;
}): Promise<IntakeFormSession | null> {
  const language: McqLanguage =
    params.preferredLanguage || detectMcqLanguage(params.userMessage, 'en');
  const langLabel =
    language === 'rw' ? 'Kinyarwanda' : language === 'fr' ? 'French' : 'English';
  const strings = getIntakeFormUiStrings(language);
  const fallback = buildFallbackIntakeForm(params.userMessage, language);

  const systemInstruction = [
    'You generate a crisp ChatGPT-style Interactive Intake / Clarification Form Card for Izi AI.',
    'This is NOT a graded quiz! There are NO right or wrong answers — these are friendly preference/onboarding radio choices so Izi AI can personalize the user’s very first lesson or plan.',
    `Reply STRICTLY in ${langLabel}.`,
    language === 'rw' ? KINYARWANDA_QUALITY_DIRECTIVE : '',
    language === 'rw'
      ? 'Examples of clean, natural Rwandan Kinyarwanda: title="Reka menye aho duhera", submitLabel="Tangira amasomo yanjye 🚀", question="Urwego urimo ubu ni uruhe?", option="Ndatangira ku busa", "Mfite ubumenyi buke", "Mudasobwa (laptop)", "Telefoni gusa". Keep technical English terms cleanly in parentheses when natural (e.g. Forex, Gold (XAU/USD), Python). NEVER invent or misspell Kinyarwanda words.'
      : '',
    'Rules:',
    '- Generate 2 to 5 numbered questions that directly clarify the user’s specific request (level, specific goal/sub-topic, device/tools, timeline/budget, or preferred style).',
    '- Each question MUST have 2 to 6 concise, realistic radio-button choices (first-person user voice where natural).',
    '- Do NOT include correctOptionIds, grading, explanations, or A/B/C prefixes.',
    '- Provide a warm, contextual `title` (3–6 words) and ONE contextual `submitLabel` (2–5 words, e.g. "Tangira amasomo yanjye 🚀" / "Start my lessons 🚀" / "Commencer mes leçons 🚀" or "Komeza 🚀" / "Continue 🚀").',
    'Return STRICT JSON ONLY in this exact schema:',
    '{"kind":"intake_form","title":"...","submitLabel":"...","questions":[{"question":"...","options":["...","...","..."]}]}',
  ]
    .filter(Boolean)
    .join('\n');

  const userText = [
    `USER REQUEST: ${params.userMessage.slice(0, 500)}`,
    `ASSISTANT OPENING REPLY: ${params.assistantText.slice(0, 800)}`,
  ].join('\n\n');

  try {
    const endpoint = resolveApiEndpoint('/api/mcq/generate');
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: params.abortSignal,
      body: JSON.stringify({
        systemInstruction,
        userText,
        binaryAttachments: [],
        customApiKeys: getGeminiApiKeysArray(),
        meta: { language, kind: 'intake_form' },
      }),
    });

    if (!response.ok || params.abortSignal?.aborted) {
      return params.abortSignal?.aborted ? null : fallback;
    }

    const data = await response.json().catch(() => null);
    const rawCandidate = data?.rawText || data?.quiz || data;
    const parsed = typeof rawCandidate === 'string' ? extractJsonObject(rawCandidate) : rawCandidate;

    const rawQuestions: any[] = Array.isArray(parsed?.questions) ? parsed.questions : [];
    const normalizedQuestions: IntakeFormQuestion[] = [];

    for (let i = 0; i < rawQuestions.length && normalizedQuestions.length < 5; i++) {
      const rq = rawQuestions[i];
      const qText = String(rq?.question || rq?.prompt || rq?.title || '')
        .replace(/^\d+[\.)]\s*/, '')
        .trim()
        .slice(0, 180);
      if (!qText || qText.length < 4) continue;

      const rawOpts: any[] = Array.isArray(rq?.options) ? rq.options : [];
      const seen = new Set<string>();
      const opts: IntakeFormOption[] = [];
      for (const ro of rawOpts) {
        const label = (typeof ro === 'string' ? ro : String(ro?.label || ro?.text || ''))
          .replace(/^[A-Fa-f\d][.)]\s*/, '')
          .replace(/^[-*•]\s*/, '')
          .trim()
          .slice(0, 96);
        if (!label || label.length < 1) continue;
        const key = label.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        opts.push({ id: `opt_${opts.length + 1}`, label });
        if (opts.length >= 6) break;
      }

      if (opts.length < 2) continue;
      normalizedQuestions.push({
        id: `q_${normalizedQuestions.length + 1}`,
        question: qText,
        options: opts,
        defaultOptionId: opts[0].id,
      });
    }

    if (normalizedQuestions.length < 2) {
      return fallback;
    }

    const now = Date.now();
    const title = String(parsed?.title || '').trim().slice(0, 80) || strings.defaultTitle;
    const submitLabel = String(parsed?.submitLabel || '').trim().slice(0, 48) || strings.defaultSubmit;
    const selectedOptionIds: Record<string, string> = {};
    for (const q of normalizedQuestions) {
      if (q.defaultOptionId) selectedOptionIds[q.id] = q.defaultOptionId;
    }

    const { topic, intentType } = inferFormTopicAndIntent(params.userMessage, language);

    return {
      id: `form_${now}_${Math.random().toString(36).slice(2, 7)}`,
      title,
      submitLabel,
      language,
      topic,
      intentType,
      questions: normalizedQuestions,
      selectedOptionIds,
      submitted: false,
      createdAt: now,
      updatedAt: now,
    };
  } catch {
    return params.abortSignal?.aborted ? null : fallback;
  }
}
