import { resolveApiEndpoint } from './geminiService';
import { isSafeInlineImageUrl } from './inlineImageService';

export interface VisualAnswerImage {
  id: string;
  url: string;
  previewUrl: string;
  caption: string;
  title: string;
  sourcePageUrl: string;
  query: string;
  sectionHint?: string;
}

const VISUAL_REF_PREFIX = 'visual-ref:';

export function formatVisualRefTitle(img: Pick<VisualAnswerImage, 'title' | 'sourcePageUrl' | 'previewUrl'>): string {
  const safeTitle = String(img.title || 'Wikimedia Commons').replace(/[|"\\\r\n]+/g, ' ').trim().slice(0, 80);
  const safeSource = /^https:\/\//i.test(img.sourcePageUrl || '') ? img.sourcePageUrl : '';
  const safePreview = /^https:\/\//i.test(img.previewUrl || '') ? img.previewUrl : '';
  return `${VISUAL_REF_PREFIX}${safeTitle}|${safeSource}|${safePreview}`;
}

export function parseVisualRefTitle(rawTitle?: string): {
  isVisualRef: boolean;
  sourceTitle: string;
  sourcePageUrl: string;
  previewUrl: string;
} | null {
  if (!rawTitle || !rawTitle.startsWith(VISUAL_REF_PREFIX)) return null;
  const payload = rawTitle.slice(VISUAL_REF_PREFIX.length);
  const [sourceTitle = 'Wikimedia', sourcePageUrl = '', previewUrl = ''] = payload.split('|');
  const validSource = /^https:\/\//i.test(sourcePageUrl) ? sourcePageUrl : '';
  const validPreview = /^https:\/\//i.test(previewUrl) ? previewUrl : '';
  return {
    isVisualRef: true,
    sourceTitle: sourceTitle.trim() || 'Wikimedia',
    sourcePageUrl: validSource,
    previewUrl: validPreview,
  };
}

const NON_VISUAL_CHAT_PATTERNS = [
  /^\s*(?:hi|hello|hey|yo|sup|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you|thanks?|thank\s+you|ok|okay|yes|no|sure|alright|bye|goodbye|murakoze|bite|amakuru|waramutse|wiriwe|yego|oya|sawa|bonjour|salut|merci|oui|non)[!.?\s]*$/i,
  /\b(?:write|debug|fix|refactor|implement|compile|convert)\s+(?:a\s+|an\s+|the\s+|this\s+|my\s+)?(?:(?:python|javascript|typescript|java|c\+\+|c#|go|rust|php|ruby|sql|html|css|bash|shell|react|node)\s+)?(?:function|code|script|program|class|component|snippet|regex|query|bug|error|json|typescript|javascript|python)\b/i,
  /\b(?:mt5|metatrader|eurusd|xauusd|gbpusd|usdjpy|gbpjpy|audusd|usdchf|nzdusd|usdcad|balance|equity|lot\s*size|take\s*profit|stop\s*loss|auto[- ]?agent|nyisuzumire)\b/i,
  /\b(?:create|generate|make|export|build|save)\s+(?:me\s+|us\s+)?(?:a\s+|an\s+)?(?:pdf|docx|word\s+(?:file|document)|pptx|powerpoint|excel|xlsx|spreadsheet)\b/i,
  /\b(?:generate|create|draw|sketch|paint|render|illustrate|shushanya|kora\s+ifoto|mpa\s+ifoto)\s+(?:an?\s+|the\s+)?(?:image|images|photo|picture|illustration|drawing|artwork|wallpaper|logo|ifoto|igishushanyo)\b/i,
  /\b(?:translate|rewrite|proofread|paraphrase|summarize\s+my\s+email|reply\s+to\s+this\s+message|calculate|solve\s+for\s+x)\b/i,
  /\b(?:mcqs?|multiple[- ]choice|qcm|quiz\s+me|give\s+me\s+\d+\s+questions?)\b/i,
];

const VISUAL_TOPIC_KEYWORDS =
  /\b(?:hardware|motherboard|mainboard|keyboard|keypad|mouse|monitor|printer|scanner|peripheral|cpu(?:\s+socket)?|processor|ram(?:\s+slots?)?|dimm|pcie|pci[- ]?express|expansion\s+slots?|storage\s+connectors?|sata|m\.2|nvme|chipset|bios|vrm|memory|gpu|hard\s*drive|ssd|power\s*supply|computer\s+(?:architecture|parts|components|hardware)|network(?:ing|s)?|topology|router|switch|firewall|osi\s+model|tcp\/ip|lan|wan|fiber\s*optic|client[- ]server|database(?:\s+(?:architecture|schema|model|design|system|management))?|relational\s+(?:model|database)|er\s+diagram|b[- ]?tree|sql\s+(?:joins?|architecture)|digestive\s+system|respiratory\s+system|circulatory\s+system|nervous\s+system|skeletal\s+system|muscular\s+system|immune\s+system|reproductive\s+system|endocrine\s+system|excretory\s+system|organ|anatomy|heart|brain|lung|liver|kidney|stomach|intestine|cell|mitosis|meiosis|dna|rna|photosynthesis|ecosystem|food\s+chain|solar\s+system|planet|galaxy|volcano|earthquake|tectonic|water\s+cycle|cloud\s+types|atom|molecule|periodic\s+table|circuit|transistor|transformer|engine|turbine|internal\s+combustion|airplane|helicopter|satellite|bridge|pyramid|architecture|continent|map\s+of|flag\s+of|human\s+body|blood\s+circulation|neuron|eye\s+anatomy|ear\s+anatomy|tooth\s+anatomy|plant\s+cell|animal\s+cell|operating\s+system|microprocessor|cache\s+memory|storage\s+device|ethernet|ip\s+address|dns|http|ssl|tls|vpn|cloud\s+computing|kubernetes|docker|compiler|binary\s+tree|linked\s+list|hash\s+table|igifu|urwungano|ibice\s+bya|umubiri|umutima|ubwonko|ibihaha|impyiko|umwijima|isanzure|imibumbe|mudasobwa|imiyoboro|syst[èe]me\s+digestif|mat[ée]riel\s+informatique|r[ée]seau|topologie|base\s+de\s+donn[ée]es|anatomie)\b/i;

const EXPLANATION_INTENT_PATTERN =
  /\b(?:what\s+is|what\s+are|explain|describe|how\s+does|how\s+do|overview\s+of|structure\s+of|parts\s+of|components\s+of|types\s+of|layers\s+of|stages\s+of|architecture\s+of|diagram\s+of|show\s+me\s+how|teach\s+me\s+about|tell\s+me\s+about|difference\s+between|guide\s+to|introduction\s+to|ni\s+iki|sobanura|ibice\s+bya|ubwoko\s+bwa|bikorwa\s+bite|qu['’]?est[- ]ce|explique|comment\s+fonctionne|les\s+parties|l['’]architecture)\b/i;

const MULTILINGUAL_TOPIC_MAP: Array<[RegExp, string]> = [
  [/\b(?:igifu|urwungano\s+ngogozi|igogora|syst[èe]me\s+digestif)\b/i, 'Human digestive system'],
  [/\b(?:umutima|c[œo]ur|syst[èe]me\s+circulatoire)\b/i, 'Circulatory system'],
  [/\b(?:ibihaha|syst[èe]me\s+respiratoire|poumons)\b/i, 'Respiratory system'],
  [/\b(?:ubwonko|cerveau|syst[èe]me\s+nerveux)\b/i, 'Nervous system'],
  [/\b(?:impyiko|rein|syst[èe]me\s+urinaire)\b/i, 'Kidney'],
  [/\b(?:umwijima|foie)\b/i, 'Liver'],
  [/\b(?:ibice\s+bya\s+mudasobwa|mat[ée]riel\s+informatique)\b/i, 'Computer hardware'],
  [/\b(?:imiyoboro\s+ya\s+mudasobwa|topologie\s+r[ée]seau|r[ée]seau\s+informatique)\b/i, 'Computer network'],
  [/\b(?:base\s+de\s+donn[ée]es|architecture\s+de\s+base\s+de\s+donn[ée]es)\b/i, 'Database'],
  [/\b(?:isanzure|imibumbe|syst[èe]me\s+solaire)\b/i, 'Solar System'],
  [/\b(?:fotosinteze|photosynth[èe]se)\b/i, 'Photosynthesis'],
];

const CURATED_SUBTOPIC_EXPANSIONS: Array<[RegExp, string[]]> = [
  [/\bcomputer\s+hardware\b|\bparts\s+of\s+a?\s*computer\b|\bcomponents\s+of\s+a?\s*computer\b/i, ['Computer hardware', 'Motherboard', 'Central processing unit']],
  [/\b(?:computer\s+)?keyboard\b|\bparts\s+of\s+a?\s*(?:computer\s+)?keyboard\b/i, ['Function key', 'Numeric keypad', 'Keyboard layout']],
  [/\bmotherboard\b|\bmainboard\b/i, ['CPU socket', 'DIMM', 'PCI Express', 'SATA']],
  [/\b(?:network\s+topology|computer\s+network(?:ing|s)?|\bnetworking\b)\b/i, ['Network topology', 'Computer network', 'Router (computing)']],
  [/\b(?:database\s+(?:architecture|design|management|system)|dbms|\bdatabase\b)\b/i, ['Database', 'Relational model', 'Database schema']],
  [/\b(?:human\s+)?digestive\s+system\b|\bdigestion\b/i, ['Human digestive system', 'Stomach', 'Small intestine']],
  [/\bosi\s+model\b/i, ['OSI model', 'Computer network']],
  [/\brespiratory\s+system\b/i, ['Respiratory system', 'Lung']],
  [/\bcirculatory\s+system\b|\bhuman\s+heart\b/i, ['Circulatory system', 'Heart']],
  [/\bnervous\s+system\b|\bhuman\s+brain\b/i, ['Nervous system', 'Human brain']],
  [/\bsolar\s+system\b/i, ['Solar System', 'Planet']],
  [/\bwater\s+cycle\b/i, ['Water cycle', 'Cloud']],
  [/\boperating\s+system\b/i, ['Operating system', 'Kernel (operating system)']],
];

const DISALLOWED_IMAGE_URL_PATTERN = /(?:\.tiff?|\.pdf|\.webm|\.ogv|\.ogg|\.midi?|\.wav|\.mp3)(?:$|[?#])|\.(?:ogv|webm|pdf|tiff?)\//i;
const DISALLOWED_FILE_TITLE_PATTERN =
  /\b(?:logo|icon|symbol|commons-logo|wiki|ambox|padlock|lock-|edit-|question_book|disambig|stub|flag_of|coat_of_arms|signature|headquarters|booth|portrait|bust_of|statue|memorial|stamp|coin|medal|poster|screenshot_of_wikipedia|wikidata|wiktionary|arrow|check_mark|x_mark|green_pog|red_pog|blue_pog|speaker|sound|loudspeaker|gnome-|crystal_clear|nuvola|tango)\b/i;

const PREFERRED_DIAGRAM_PATTERN =
  /\b(?:diagram|topology|architecture|anatomy|structure|system|schema|model|flowchart|chart|circuit|cross[- ]section|illustration|components|layer|process|cycle|layout|hardware|motherboard|cpu|processor|router|switch|server|database|relational|digestive|stomach|intestine|organ|cell|dna|solar|planet|volcano|engine|network)\b/i;

const EXPLICIT_REAL_VISUAL_ASK_RE =
  /\b(?:amashusho\s+nyayo|amafoto\s+nyayo|mu\s+mashusho|igishushanyo|real\s+images?|actual\s+images?|with\s+(?:real\s+)?(?:images?|diagrams?|photos?|pictures?)|include\s+(?:real\s+)?(?:images?|diagrams?)|diagrams?)\b/i;

export function shouldIncludeVisualAnswers(params: {
  userMessage: string;
  assistantMarkdown: string;
  hasAttachments?: boolean;
  isDedicatedChannel?: boolean;
  isMt5Context?: boolean;
}): boolean {
  const userText = String(params.userMessage || '').trim();
  const aiText = String(params.assistantMarkdown || '').trim();

  const hasExplicitVisualAsk = EXPLICIT_REAL_VISUAL_ASK_RE.test(userText);
  if (params.isDedicatedChannel || params.isMt5Context || params.hasAttachments) return false;
  if (!userText || userText.length < 6) return false;
  if (aiText.length < (hasExplicitVisualAsk ? 80 : 180)) return false;
  // Don't double-insert if the reply already contains embedded images or inline [[IMG:...]] / [IMG:...] markers
  if (/!\[[^\]]*\]\(https?:\/\//i.test(aiText) || /\[{1,2}IMG:\s*[^\]|\n]{2,}[^\n]*\]{1,2}/i.test(aiText)) return false;
  // Skip error / quota messages
  if (/^(?:⚠️|error|sorry,?\s+i\s+(?:could\s+not|cannot)|mbabarira|ntibyakunze|impossible\s+de)/i.test(aiText)) {
    return false;
  }

  for (const pat of NON_VISUAL_CHAT_PATTERNS) {
    if (pat.test(userText)) return false;
  }

  // Must match a concrete visual/educational subject OR explicit real-image/diagram request
  const combined = `${userText}\n${aiText.slice(0, 1200)}`;
  const hasVisualTopic = VISUAL_TOPIC_KEYWORDS.test(combined);
  if (!hasVisualTopic && !hasExplicitVisualAsk) return false;

  const hasExplanationIntent =
    EXPLANATION_INTENT_PATTERN.test(userText) ||
    hasExplicitVisualAsk ||
    userText.split(/\s+/).length >= 3 ||
    VISUAL_TOPIC_KEYWORDS.test(userText);
  const hasStructuredSections = (aiText.match(/(?:^|\n)#{1,3}\s+\S+|(?:^|\n)\*\*[^*\n]{3,60}\*\*/g) || []).length >= 2;
  const hasStructuredList = (aiText.match(/(?:^|\n)\s*(?:[-*+]|\d+[.)])\s+\*\*[^*\n]{2,60}/g) || []).length >= 2;
  return hasExplanationIntent || hasStructuredSections || hasStructuredList;
}

function cleanQueryCandidate(raw: string): string {
  return String(raw || '')
    .replace(/[#*`_~[\]()]/g, ' ')
    .replace(/^\d+[.):\-]\s*/, '')
    .replace(/^(?:the|a|an|overview\s+of|introduction\s+to|understanding|parts\s+of|types\s+of|components\s+of|how\s+(?:the\s+|a\s+)?|main\s+|key\s+|major\s+|common\s+|basic\s+|step\s+\d+[:\s]*)/i, '')
    .replace(/\s+(?:n['’]?\s*(?:amashusho|amafoto)(?:\s+nyayo)?|mu\s+mashusho|with\s+(?:real\s+)?(?:images?|diagrams?|photos?|pictures?)|using\s+diagrams?|including\s+(?:real\s+)?(?:images?|diagrams?)|amashusho\s+nyayo).*$/i, '')
    .replace(/\s+(?:work|works|overview|introduction|summary|explained|guide|basics|examples?|conclusion|in\s+detail|step\s+by\s+step|please|and\s+functions?|functions?)$/i, '')
    .replace(/[?!.:,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

const SKIP_HEADING_PATTERN =
  /^(?:introduction|overview|summary|conclusion|key\s+takeaways?|final\s+thoughts?|tips?|notes?|faq|examples?|benefits?|advantages?|disadvantages?|pros|cons|importance|why\s+it\s+matters|quiz|practice|next\s+steps?|references?|sources?|how\s+it\s+works|function|functions|role|purpose|definition|what\s+is\s+it|wrap[- ]?up|tl;dr|incamake|umwanzuro|intego|akamaro|inshamake|r[ée]sum[ée])$/i;

const VISUAL_SECTION_HINTS: Record<string, string> = {
  'CPU socket': 'CPU socket processor',
  DIMM: 'RAM slots memory DIMM',
  'PCI Express': 'PCIe PCI Express expansion slots',
  SATA: 'storage connectors SATA M.2 NVMe',
  'M.2': 'M.2 NVMe storage connector slot',
};

export interface VisualQuerySpec {
  query: string;
  sectionHint?: string;
  preferHardwarePhoto?: boolean;
}

const PREFER_HARDWARE_PHOTO_RE = /\b(?:slot|slots|socket|connector|connectors|port|ports|header|dimm|pcie|pci\s*express|sata|m\.2)\b/i;

export function extractVisualQueries(userMessage: string, assistantMarkdown: string): VisualQuerySpec[] {
  const results: VisualQuerySpec[] = [];
  const seen = new Set<string>();

  const pushUnique = (query: string, sectionHint?: string, preferHardwarePhoto?: boolean) => {
    const cleaned = cleanQueryCandidate(query);
    if (cleaned.length < 2) return;
    if (SKIP_HEADING_PATTERN.test(cleaned)) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    results.push({
      query: cleaned,
      sectionHint: sectionHint || VISUAL_SECTION_HINTS[cleaned],
      ...(preferHardwarePhoto ? { preferHardwarePhoto: true } : {}),
    });
  };

  // 1. Check multilingual topic mappings first (for Kinyarwanda / French visual queries)
  for (const [pat, englishTopic] of MULTILINGUAL_TOPIC_MAP) {
    if (pat.test(userMessage)) {
      pushUnique(englishTopic);
    }
  }

  // 1b. Dedicated motherboard component matching: retrieve real photos for CPU, RAM/DIMM slots, PCIe slots, and storage connectors (SATA/M.2)
  const combinedPromptAndBody = `${userMessage}\n${assistantMarkdown}`;
  if (/\b(?:motherboard|mainboard)\b/i.test(userMessage)) {
    const componentMatches: Array<{ re: RegExp; query: string; hint: string }> = [
      { re: /\b(?:cpu|processor|socket)\b/i, query: 'CPU socket', hint: 'CPU socket processor' },
      { re: /\b(?:ram|dimm|memory)\b/i, query: 'DIMM', hint: 'RAM slots memory DIMM' },
      { re: /\b(?:pcie|pci[- ]?express|expansion\s+slots?)\b/i, query: 'PCI Express', hint: 'PCIe PCI Express expansion slots' },
      { re: /\b(?:m\.2|nvme)\b/i, query: 'M.2', hint: 'storage connectors M.2 NVMe slot' },
      { re: /\b(?:storage|sata|hard\s*drive|ssd)\b/i, query: 'SATA', hint: 'storage connectors SATA ports' },
    ];
    for (const c of componentMatches) {
      if (c.re.test(combinedPromptAndBody)) {
        if (c.query === 'SATA' && results.some((r) => r.query === 'M.2')) continue;
        pushUnique(c.query, c.hint, true);
      }
      if (results.length >= 4) return results.slice(0, 4);
    }
    if (results.length === 0) {
      pushUnique('Motherboard', 'motherboard overview', false);
      pushUnique('CPU socket', 'CPU socket processor', true);
      pushUnique('DIMM', 'RAM slots memory DIMM', true);
      pushUnique('PCI Express', 'PCIe PCI Express expansion slots', true);
      return results.slice(0, 4);
    }
    if (results.length >= 2) return results.slice(0, 4);
  }

  // 2. Check curated multi-part topic expansions for best educational diagrams
  // Prefer patterns matching the user's actual prompt before scanning the top of the assistant reply.
  const userAndTop = `${userMessage}\n${assistantMarkdown.slice(0, 350)}`;
  const matchedExpansion =
    CURATED_SUBTOPIC_EXPANSIONS.find(([pat]) => pat.test(userMessage)) ||
    (results.length === 0 ? CURATED_SUBTOPIC_EXPANSIONS.find(([pat]) => pat.test(userAndTop)) : undefined);
  if (matchedExpansion) {
    for (const t of matchedExpansion[1]) {
      pushUnique(t, VISUAL_SECTION_HINTS[t] || t, PREFER_HARDWARE_PHOTO_RE.test(t) && t !== 'Motherboard');
    }
    if (results.length >= 3) return results.slice(0, 4);
  }

  // 3. Extract primary topic directly from user prompt
  const topicMatch = userMessage.match(
    /(?:explain|describe|what\s+(?:is|are)|how\s+does|how\s+do|teach\s+me\s+about|tell\s+me\s+about|parts\s+of|components\s+of|structure\s+of|layers\s+of|architecture\s+of|types\s+of|diagram\s+of|overview\s+of|sobanura|ni\s+iki|explique)\s+(?:the\s+|a\s+|an\s+)?([^?.!;\n]{3,70})/i
  );
  if (topicMatch?.[1]) {
    pushUnique(topicMatch[1]);
  }

  // 4. Extract meaningful sub-section headings from the AI answer itself
  const headingMatches = Array.from(
    assistantMarkdown.matchAll(/(?:^|\n)(?:##{1,3}\s+([^\n]{3,65})|\*\*(\d+[.)]\s*)?([^*\n:]{3,55})(?::)?\*\*)/g)
  );
  for (const m of headingMatches) {
    const rawHeading = (m[1] || m[3] || '').trim();
    const cleaned = cleanQueryCandidate(rawHeading);
    if (!cleaned || SKIP_HEADING_PATTERN.test(cleaned)) continue;
    // Only use concise noun-phrase headings (2-4 words or known visual keywords)
    if (cleaned.split(/\s+/).length <= 4 || VISUAL_TOPIC_KEYWORDS.test(cleaned)) {
      pushUnique(cleaned, rawHeading, PREFER_HARDWARE_PHOTO_RE.test(cleaned));
    }
    if (results.length >= 4) break;
  }

  // Fallback: direct user prompt cleaned if still empty
  if (results.length === 0 && VISUAL_TOPIC_KEYWORDS.test(userMessage)) {
    const kw = userMessage.match(VISUAL_TOPIC_KEYWORDS)?.[0];
    if (kw) pushUnique(kw);
  }

  return results.slice(0, 4);
}

function cleanWikiCaption(raw: string, fallbackTitle: string): string {
  const stripped = String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[\d+\]/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length >= 6) {
    return stripped.length > 135 ? `${stripped.slice(0, 132).trim()}...` : stripped;
  }
  return String(fallbackTitle || '')
    .replace(/^File:/i, '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
}

export function isSafeWikimediaImageUrl(url: string): boolean {
  if (!url || !/^https:\/\//i.test(url)) return false;
  if (DISALLOWED_IMAGE_URL_PATTERN.test(url)) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'upload.wikimedia.org' || host === 'thumb.wikimedia.org';
  } catch {
    return false;
  }
}

/**
 * Direct CORS-enabled Wikipedia REST fallback used only when the app's Express backend
 * is unreachable (e.g., standalone APK offline from dev host). Uses fixed allowlisted
 * en.wikipedia.org endpoints only.
 */
export async function fetchImagesDirectlyFromWikipedia(
  queries: VisualQuerySpec[],
  maxImages: number,
  signal?: AbortSignal
): Promise<VisualAnswerImage[]> {
  if (!queries || queries.length === 0 || signal?.aborted) return [];

  type CandidateItem = { score: number; img: VisualAnswerImage; fileKey: string };

  const fetchCandidatesForQuery = async (
    rawItem: VisualQuerySpec,
    queryIdx: number
  ): Promise<CandidateItem[]> => {
    const candidates: CandidateItem[] = [];
    if (signal?.aborted) return candidates;
    const rawQuery = String(rawItem.query || '').trim();
    const lowerQ = rawQuery.toLowerCase();
    const mappedQuery = /^(?:ram|memory)\s+slots?$/i.test(lowerQ) || /^dimm(?:\s+slots?)?$/i.test(lowerQ)
      ? 'DIMM'
      : /^pci(?:e|\s*express)?\s*(?:expansion\s*)?slots?$/i.test(lowerQ) || /^expansion\s+slots?$/i.test(lowerQ)
        ? 'PCI Express'
        : /^(?:storage|sata)\s*(?:connectors?|ports?|interfaces?)?$/i.test(lowerQ)
          ? 'SATA'
          : /^m\.2(?:\s+(?:slots?|connectors?))?$/i.test(lowerQ)
            ? 'M.2'
            : /^cpu(?:\s+socket)?$/i.test(lowerQ)
              ? 'CPU socket'
              : rawQuery;
    const preferHardwarePhoto = Boolean(
      rawItem.preferHardwarePhoto || (PREFER_HARDWARE_PHOTO_RE.test(rawQuery) && !/^motherboard$/i.test(rawQuery))
    );

    try {
      const searchUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&format=json&origin=*&limit=3&namespace=0&search=${encodeURIComponent(mappedQuery)}`;
      const searchRes = await fetch(searchUrl, { signal });
      if (!searchRes.ok) return candidates;
      const searchData = await searchRes.json();
      const titles: string[] = Array.isArray(searchData?.[1]) ? searchData[1].slice(0, 3) : [];

      const qTokens = mappedQuery
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 2 && !['the', 'and', 'for', 'with', 'of', 'in', 'to', 'a', 'an', 'slots', 'slot', 'types', 'parts', 'components'].includes(t));

      for (const pageTitle of titles) {
        if (signal?.aborted) break;
        if (/disambiguation/i.test(pageTitle)) continue;
        if (qTokens.length > 0) {
          const titleWords = pageTitle.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
          const hasExactWordMatch = qTokens.some((tok) =>
            titleWords.some((w) => w === tok || (tok.length >= 4 && w.startsWith(tok)) || (tok === 'ram' && w === 'memory'))
          );
          if (!hasExactWordMatch) continue;
        }
        const mediaUrl = `https://en.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(pageTitle.replace(/ /g, '_'))}`;
        const mediaRes = await fetch(mediaUrl, { signal });
        if (!mediaRes.ok) continue;
        const mediaData = await mediaRes.json();
        const items: any[] = Array.isArray(mediaData?.items) ? mediaData.items : [];

        for (const entry of items) {
          if (entry?.type !== 'image' || !Array.isArray(entry?.srcset) || entry.srcset.length === 0) continue;
          const fileTitle = String(entry.title || '');
          const fileKey = fileTitle.toLowerCase();
          if (!fileTitle || DISALLOWED_FILE_TITLE_PATTERN.test(fileTitle)) continue;

          const srcsetSorted = [...entry.srcset]
            .map((s: any) => ({
              src: String(s?.src || '').startsWith('//') ? `https:${s.src}` : String(s?.src || ''),
              scale: parseFloat(String(s?.scale || '1').replace(/[^0-9.]/g, '')) || 1,
            }))
            .filter((s) => isSafeWikimediaImageUrl(s.src))
            .sort((a, b) => a.scale - b.scale);

          if (srcsetSorted.length === 0) continue;
          const thumbUrl = srcsetSorted[Math.min(1, srcsetSorted.length - 1)].src;
          const previewUrl = srcsetSorted[srcsetSorted.length - 1].src;

          const caption = cleanWikiCaption(entry?.caption?.text, fileTitle);
          const hay = `${fileTitle} ${caption}`.toLowerCase();
          let score = 0;
          if (preferHardwarePhoto) {
            if (/\b(?:slots?|socket|connectors?|ports?)\b/.test(hay)) score += 9;
            if (/\bmotherboard\b/.test(hay)) score += 7;
            if (/\.(?:jpe?g|png)$/i.test(fileTitle)) score += 4;
            if (/\b(?:software\s+architecture|topology|terminology|vs_|powering_of)\b/.test(hay)) score -= 8;
            if (/\b(?:cable|hard\s+disk\s+drive|solid-state\s+drive|adapter|switch|usb)\b/.test(hay) && !/\b(?:motherboard|slots?|socket|connectors?)\b/.test(hay)) score -= 5;
          } else {
            if (PREFERRED_DIAGRAM_PATTERN.test(hay)) score += 6;
            if (/\.svg/i.test(fileTitle)) score += 4;
          }
          for (const w of mappedQuery.toLowerCase().split(/\s+/).filter((t) => t.length >= 2)) {
            if (hay.includes(w)) score += 3;
          }
          if (entry?.caption?.text) score += 2;
          if (entry?.section_id === 0) score += 2;

          if (score >= 2) {
            candidates.push({
              score,
              fileKey,
              img: {
                id: `vis_${queryIdx}_${Date.now()}_${candidates.length}`,
                url: thumbUrl,
                previewUrl,
                caption,
                title: pageTitle,
                sourcePageUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(pageTitle.replace(/ /g, '_'))}`,
                query: rawQuery,
                sectionHint: rawItem.sectionHint,
              },
            });
          }
        }
        if (candidates.length > 0) break;
      }
    } catch {
      // Fail silently per query
    }

    return candidates.sort((a, b) => b.score - a.score);
  };

  const settled = await Promise.allSettled(
    queries.slice(0, 6).map((qItem, idx) => fetchCandidatesForQuery(qItem, idx))
  );

  const results: VisualAnswerImage[] = [];
  const usedUrls = new Set<string>();
  const usedFiles = new Set<string>();

  for (const outcome of settled) {
    if (results.length >= maxImages) break;
    if (outcome.status !== 'fulfilled') continue;
    for (const cand of outcome.value) {
      if (usedUrls.has(cand.img.url) || usedFiles.has(cand.fileKey)) continue;
      usedUrls.add(cand.img.url);
      usedFiles.add(cand.fileKey);
      results.push(cand.img);
      break;
    }
  }

  return results;
}

export async function fetchRelevantAnswerImages(
  queries: VisualQuerySpec[],
  maxImages: number = 4,
  timeoutMs: number = 4500,
  externalSignal?: AbortSignal
): Promise<VisualAnswerImage[]> {
  if (!queries || queries.length === 0 || externalSignal?.aborted) return [];
  const boundedQueries = queries.slice(0, 6);
  const endpoint = resolveApiEndpoint('/api/images/search');
  const isSameOriginEndpoint = endpoint.startsWith('/');
  const backendTimeoutMs = isSameOriginEndpoint
    ? Math.min(4500, Math.max(2000, timeoutMs))
    : Math.min(2400, Math.max(1200, timeoutMs));

  const apiController = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const onExternalAbortApi = () => apiController?.abort();
  if (externalSignal && apiController) {
    externalSignal.addEventListener('abort', onExternalAbortApi, { once: true });
  }
  const apiTimer = apiController ? setTimeout(() => apiController.abort(), backendTimeoutMs) : null;

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries: boundedQueries, maxImages }),
      signal: apiController?.signal,
    });
    const contentType = resp.headers.get('content-type') || '';
    if (resp.ok && contentType.toLowerCase().includes('application/json')) {
      const data = await resp.json();
      const raw: VisualAnswerImage[] = Array.isArray(data?.images) ? data.images : [];
      const safe = raw.filter((img) => img && isSafeInlineImageUrl(img.url));
      if (safe.length > 0) {
        console.info('[InlineIMG] fallback /api/images/search resolved:', safe.map((img) => ({ query: img.query, url: img.url })));
        return safe.slice(0, maxImages);
      }
    }
  } catch (err) {
    console.warn('[InlineIMG] fallback /api/images/search failed, trying direct Wikipedia:', err instanceof Error ? err.message : String(err));
  } finally {
    if (apiTimer) clearTimeout(apiTimer);
    if (externalSignal && apiController) {
      externalSignal.removeEventListener('abort', onExternalAbortApi);
    }
  }

  if (externalSignal?.aborted) return [];

  // Dedicated fresh AbortController so a 404/slow backend endpoint never cancels direct Wikipedia retrieval
  const wikiController = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const onExternalAbortWiki = () => wikiController?.abort();
  if (externalSignal && wikiController) {
    externalSignal.addEventListener('abort', onExternalAbortWiki, { once: true });
  }
  const wikiTimer = wikiController
    ? setTimeout(() => wikiController.abort(), Math.max(4500, timeoutMs))
    : null;

  try {
    const directImgs = await fetchImagesDirectlyFromWikipedia(boundedQueries, maxImages, wikiController?.signal);
    if (directImgs.length > 0) {
      console.info('[InlineIMG] fallback direct Wikipedia resolved:', directImgs.map((img) => ({ query: img.query, url: img.url })));
    } else {
      console.warn('[InlineIMG] fallback direct Wikipedia returned 0 images for queries:', boundedQueries.map((q) => q.query));
    }
    return directImgs;
  } catch (err) {
    console.warn('[InlineIMG] fallback direct Wikipedia error:', err instanceof Error ? err.message : String(err));
    return [];
  } finally {
    if (wikiTimer) clearTimeout(wikiTimer);
    if (externalSignal && wikiController) {
      externalSignal.removeEventListener('abort', onExternalAbortWiki);
    }
  }
}

/**
 * Separates consecutive single-newline section headings or bold-titled component list items
 * outside code fences so component images weave right under each matching section.
 */
function normalizeVisualSectionBlocks(text: string): string[] {
  const lines = text.split('\n');
  const normalizedLines: string[] = [];
  let inCodeFence = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      normalizedLines.push(line);
      continue;
    }

    if (!inCodeFence && idx > 0) {
      const prevTrimmed = (normalizedLines[normalizedLines.length - 1] || '').trim();
      const isSectionHeading = /^#{1,4}\s+\S/.test(trimmed);
      const isTitledListItem = /^(?:[-*+]|\d+[.)])\s+(?:\*\*[^*\n]{2,65}\*\*|#{1,4}\s+)/.test(trimmed);
      if (prevTrimmed !== '' && (isSectionHeading || isTitledListItem)) {
        normalizedLines.push('');
      }
    }
    normalizedLines.push(line);
  }

  return normalizedLines.join('\n').split(/\n{2,}/);
}

/**
 * Weaves real verified reference images naturally between matching explanation sections
 * inside standard Markdown without mutating or deleting any explanation text.
 */
export function insertImagesIntoMarkdown(
  markdown: string,
  images: VisualAnswerImage[]
): string {
  const text = String(markdown || '').trim();
  if (!text || !images || images.length === 0) return markdown;

  // Split into natural content blocks (including separated bullet/numbered component items)
  const blocks = normalizeVisualSectionBlocks(text);
  const usedBlockIndices = new Set<number>();
  const insertions = new Map<number, string[]>();

  const toMarkdownFigure = (img: VisualAnswerImage): string => {
    const safeAlt = String(img.caption || img.query || 'Visual reference')
      .replace(/[\[\]\n\r]+/g, ' ')
      .trim()
      .slice(0, 130);
    const metaTitle = formatVisualRefTitle(img);
    return `![${safeAlt}](${img.url} "${metaTitle}")`;
  };

  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const keywords = `${img.sectionHint || ''} ${img.query || ''} ${img.title || ''}`
      .toLowerCase()
      .split(/[^a-z0-9.]+/)
      .filter((w) => w.length >= 2 && !['the', 'and', 'for', 'with', 'system', 'computing', 'slots', 'slot', 'ports', 'port'].includes(w));

    let targetIdx = -1;

    // Match every image against its best section first (including CPU, RAM/DIMM, PCIe, SATA/M.2)
    let bestScore = 0;
    for (let b = 0; b < blocks.length; b++) {
      if (usedBlockIndices.has(b)) continue;
      // Skip code blocks so we never inject an image right inside a fence
      if (/^```/.test(blocks[b].trim())) continue;
      // Avoid placing immediately after a bare heading with no body
      if (/^#{1,4}\s+/.test(blocks[b].trim()) && blocks[b].trim().split('\n').length === 1) continue;

      const blockTrim = blocks[b].trim();
      const blockLines = blockTrim.split('\n');
      const ownHeading = /^#{1,4}\s+/.test(blockLines[0]) ? blockLines[0].toLowerCase() : '';
      const boldLead = !ownHeading && /^\*\*[^*\n]{2,60}\*\*/.test(blockLines[0]) ? blockLines[0].toLowerCase() : '';
      const prevTrim = b > 0 ? blocks[b - 1].trim() : '';
      const prevHeading =
        prevTrim && /^#{1,4}\s+/.test(prevTrim) && prevTrim.split('\n').length === 1
          ? prevTrim.toLowerCase()
          : '';
      const headingText = ownHeading || boldLead || prevHeading;
      const blockLower = `${headingText}\n${blocks[b].toLowerCase()}`;
      let score = 0;
      for (const kw of keywords) {
        const kwRe = new RegExp(`(?:^|[^a-z0-9])${kw.replace(/\./g, '\\.')}(?:$|[^a-z0-9])`, 'i');
        if (kwRe.test(blockLower)) score += 3;
        if (headingText && kwRe.test(headingText)) score += 5;
      }
      // Prefer placing an overview image after the intro paragraph (b === 0) rather than inside a specific subsection
      if (i === 0 && b === 0 && score > 0 && !ownHeading && !boldLead) {
        score += 2;
      }
      if (score > bestScore) {
        bestScore = score;
        targetIdx = b;
      }
    }

    // For an overview first image that didn't clearly match a later subsection, place right after intro paragraph
    if (targetIdx === -1 && i === 0 && blocks.length >= 2) {
      targetIdx = /^#{1,4}\s+/.test(blocks[0]) && blocks[0].split('\n').length === 1 && blocks.length > 1 ? 1 : 0;
    }

    // Spread remaining unmatched images evenly across available non-heading paragraphs
    if (targetIdx === -1) {
      const candidates: number[] = [];
      for (let b = 0; b < blocks.length; b++) {
        if (usedBlockIndices.has(b)) continue;
        if (/^```/.test(blocks[b].trim())) continue;
        if (/^#{1,4}\s+/.test(blocks[b].trim()) && blocks[b].trim().split('\n').length === 1) continue;
        candidates.push(b);
      }
      if (candidates.length > 0) {
        const pickPos = Math.min(
          candidates.length - 1,
          Math.floor((i * candidates.length) / Math.max(1, images.length))
        );
        targetIdx = candidates[pickPos];
      } else {
        targetIdx = blocks.length - 1;
      }
    }

    usedBlockIndices.add(targetIdx);
    const list = insertions.get(targetIdx) || [];
    list.push(toMarkdownFigure(img));
    insertions.set(targetIdx, list);
  }

  const out: string[] = [];
  for (let b = 0; b < blocks.length; b++) {
    out.push(blocks[b]);
    const imgsHere = insertions.get(b);
    if (imgsHere && imgsHere.length > 0) {
      out.push(...imgsHere);
    }
  }
  return out.join('\n\n');
}
