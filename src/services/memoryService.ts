import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';

export type MemoryCategory =
  | 'identity'
  | 'preference'
  | 'fact'
  | 'instruction'
  | 'context'
  | 'episodic';

export type MemoryLayer = 'short_term' | 'long_term' | 'episodic' | 'preference';

export interface UserMemoryItem {
  memoryId: string;
  userId: string;
  content: string;
  category: MemoryCategory;
  importance?: number;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface MemoryOperation {
  action: 'add' | 'update' | 'delete';
  id?: string;
  content?: string;
  category?: MemoryCategory;
  importance?: number;
}

export interface ShortTermTurnInput {
  sender: 'user' | 'kevin';
  text: string;
  image?: string;
}

export interface ShortTermContextWindow {
  historyTurns: Array<{ sender: 'user' | 'kevin'; text: string; image?: string }>;
  summaryText: string;
  condensedCount: number;
  recentCount: number;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const ALLOWED_CATEGORIES: MemoryCategory[] = [
  'identity',
  'preference',
  'fact',
  'instruction',
  'context',
  'episodic',
];
const MAX_MEMORIES_PER_USER = 60;
const MAX_MEMORY_CONTENT_LEN = 600;
const MIN_EXTRACTION_INTERVAL_MS = 3500;
export const AI_MEMORY_ENABLED_STORAGE_KEY = 'kevin_ai_memory_enabled';

export function isAiMemoryEnabled(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(AI_MEMORY_ENABLED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setAiMemoryEnabledLocal(enabled: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(AI_MEMORY_ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota errors
  }
}

const MEMORIES_CACHE_TTL_MS = 120_000;
const cachedMemoriesByUid = new Map<string, UserMemoryItem[]>();
const lastFetchedAtByUid = new Map<string, number>();
const pendingExtractionByUid = new Map<string, Promise<void>>();
const lastExtractionAttemptAtByUid = new Map<string, number>();

export function mapCategoryToMemoryLayer(category: MemoryCategory): Exclude<MemoryLayer, 'short_term'> {
  switch (category) {
    case 'preference':
    case 'instruction':
      return 'preference';
    case 'episodic':
    case 'context':
      return 'episodic';
    case 'identity':
    case 'fact':
    default:
      return 'long_term';
  }
}

export function defaultImportanceForCategory(category: MemoryCategory): number {
  switch (category) {
    case 'identity':
    case 'instruction':
      return 8;
    case 'preference':
    case 'episodic':
      return 7;
    case 'fact':
      return 6;
    case 'context':
    default:
      return 5;
  }
}

function normalizeImportance(raw: unknown, fallbackCategory: MemoryCategory): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.min(10, Math.max(1, Math.round(raw)));
  }
  return defaultImportanceForCategory(fallbackCategory);
}

function normalizeCategory(raw: unknown): MemoryCategory {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (ALLOWED_CATEGORIES.includes(lower as MemoryCategory)) {
      return lower as MemoryCategory;
    }
    if (lower === 'long_term' || lower === 'long-term' || lower === 'profile') {
      return 'fact';
    }
    if (lower === 'episode' || lower === 'milestone' || lower === 'event') {
      return 'episodic';
    }
  }
  return 'fact';
}

function normalizeMemoryContent(raw: unknown): string {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_MEMORY_CONTENT_LEN);
}

function createSafeMemoryId(): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `mem_${Date.now()}_${rand}`;
}

function toEpochMs(val: unknown): number | undefined {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    try {
      return (val as { toMillis: () => number }).toMillis();
    } catch {
      return undefined;
    }
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return undefined;
}

const SENSITIVE_SECRET_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z\-_]{20,}/,
  /\bsk-(?:proj-|live-|test-)?[0-9A-Za-z\-_]{16,}/i,
  /\b(?:ghp|gho|ghu|ghs|xoxb|xoxp|xoxa)-[0-9A-Za-z\-_]{12,}/i,
  /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/i,
  /\beyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\b/,
  /\b(?:my\s+)?(?:password|passcode|pin\s+code|secret\s+key|api\s*key|auth\s*token|access\s*token|otp|verification\s*code|cvv|card\s*number)\s*(?:is|:|=|ni)\s*[^\s]{3,}/i,
  /\b(?:ijambo\s+ry['’]?ibanga|kode\s+y['’]?ibanga|umubare\s+w['’]?ibanga)\s*(?:ni|:|=)\s*[^\s]{2,}/i,
  /\b(?:\d{4}[-\s]?){3}\d{4}\b/,
];

export function containsSensitiveSecret(text: string): boolean {
  const value = String(text || '').trim();
  if (!value) return false;
  return SENSITIVE_SECRET_PATTERNS.some((re) => re.test(value));
}

export function isLowValueMemoryContent(text: string): boolean {
  const clean = normalizeMemoryContent(text);
  if (clean.length < 4) return true;
  if (containsSensitiveSecret(clean)) return true;
  const lower = clean.toLowerCase();
  if (
    /^(?:hi|hello|hey|muraho|mwaramutse|mwiriwe|amakuru|bite|yego|oya|ok|okay|thanks|thank you|urakoze|murakoze)[.!?]*$/i.test(
      lower
    )
  ) {
    return true;
  }
  if (clean.endsWith('?') && !/\b(remember|ibuka|prefer|favorite|like|love)\b/i.test(lower)) {
    return true;
  }
  return false;
}

export function getCachedUserMemories(uid: string): UserMemoryItem[] {
  if (!uid) return [];
  return cachedMemoriesByUid.get(uid) || [];
}

export function clearMemoryServiceCache(uid?: string): void {
  if (uid) {
    cachedMemoriesByUid.delete(uid);
    lastFetchedAtByUid.delete(uid);
    lastExtractionAttemptAtByUid.delete(uid);
  } else {
    cachedMemoriesByUid.clear();
    lastFetchedAtByUid.clear();
    lastExtractionAttemptAtByUid.clear();
  }
}

// --- A. SHORT-TERM MEMORY (Conversation Context & Compaction) ---

function compactTurnSnippet(text: string, maxLen = 140): string {
  const cleaned = String(text || '')
    .replace(/```[\s\S]*?```/g, ' [code snippet] ')
    .replace(/\[Attached file:[^\]]+\][\s\S]*/gi, ' [attached document]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

export function buildShortTermConversationWindow(
  rawHistory: ShortTermTurnInput[],
  maxRecentTurns = 14
): ShortTermContextWindow {
  const cleaned = (Array.isArray(rawHistory) ? rawHistory : []).filter((msg) => {
    const t = String(msg?.text || '').trim();
    if (!t && !msg?.image) return false;
    if (
      msg.sender === 'kevin' &&
      (t.startsWith('⚠️') ||
        t.startsWith('🔑 Nta Gemini API Key') ||
        t.startsWith('Mbabarira, habaye ikibazo'))
    ) {
      return false;
    }
    return true;
  });

  if (cleaned.length === 0) {
    return { historyTurns: [], summaryText: '', condensedCount: 0, recentCount: 0 };
  }

  if (cleaned.length <= maxRecentTurns) {
    const recentHighlights = cleaned
      .filter((t) => t.sender === 'user')
      .slice(-4)
      .map((t) => compactTurnSnippet(t.text, 100))
      .filter(Boolean);
    return {
      historyTurns: cleaned,
      summaryText:
        recentHighlights.length > 0
          ? `Ibiri kuganirwaho muri iki kiganiro (${cleaned.length} ubutumwa):\n${recentHighlights
              .map((h) => `• ${h}`)
              .join('\n')}`
          : '',
      condensedCount: 0,
      recentCount: cleaned.length,
    };
  }

  const splitIdx = cleaned.length - maxRecentTurns;
  const olderTurns = cleaned.slice(0, splitIdx);
  const recentTurns = cleaned.slice(splitIdx);

  // Condense older turns into compact topic continuity bullets (newest of older + key earlier anchors)
  const selectedOlder: ShortTermTurnInput[] = [];
  if (olderTurns.length <= 10) {
    selectedOlder.push(...olderTurns);
  } else {
    selectedOlder.push(...olderTurns.slice(0, 3), ...olderTurns.slice(-7));
  }

  const condensedLines: string[] = [];
  for (const t of selectedOlder) {
    const snippet = compactTurnSnippet(t.text, t.sender === 'user' ? 130 : 110);
    if (!snippet) continue;
    condensedLines.push(`- ${t.sender === 'user' ? 'User' : 'IZI AI'}: ${snippet}`);
  }

  const summaryBlock = [
    `[SHORT-TERM CONVERSATION CONTEXT — Earlier in this active chat (${olderTurns.length} earlier turns condensed for continuity)]:`,
    ...condensedLines.slice(0, 10),
    'Use this short-term context whenever the user refers back to earlier topics, "continue", "that project", or "what we discussed earlier".',
  ].join('\n');

  const syntheticSummaryTurn: ShortTermTurnInput = {
    sender: 'user',
    text: summaryBlock,
  };

  return {
    historyTurns: [syntheticSummaryTurn, ...recentTurns],
    summaryText: [
      `Ibice byabanje muri iki kiganiro (${olderTurns.length} ubutumwa bwashyizwe mu ncamake + ${recentTurns.length} buheruka):`,
      ...condensedLines.slice(-6),
    ].join('\n'),
    condensedCount: olderTurns.length,
    recentCount: recentTurns.length,
  };
}

// --- Relevance & Deduplication Utilities ---

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'what', 'when', 'where', 'which', 'how',
  'who', 'are', 'was', 'were', 'you', 'your', 'have', 'has', 'can', 'could', 'would', 'should',
  'about', 'into', 'they', 'them', 'then', 'than', 'just', 'like', 'more', 'please', 'help',
  'tell', 'make', 'give', 'want', 'need', 'does', 'did', 'will', 'not', 'but',
  'kandi', 'niba', 'muri', 'kuri', 'iki', 'ikihe', 'ryari', 'nde', 'ninde', 'gute', 'kuki',
  'yawe', 'yanyu', 'yanjye', 'njye', 'wowe', 'ubwo', 'uko', 'icyo', 'ibyo', 'ari', 'niyo',
  'nshaka', 'mbwira', 'mfasha', 'sobanura', 'ngo', 'kugira', 'cyangwa', 'maze', 'nawe', 'neza',
  'cyane', 'hano', 'hari', 'uburyo', 'kandi', 'kuko', 'kubera', 'nyamuneka', 'user', 'iziai',
]);

function extractContentTokens(text: string): string[] {
  const raw = String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  return Array.from(new Set(raw));
}

export function computeTokenSimilarity(a: string, b: string): number {
  const normA = a.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const normB = b.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if ((normA.length >= 14 && normB.includes(normA)) || (normB.length >= 14 && normA.includes(normB))) {
    const ratio = Math.min(normA.length, normB.length) / Math.max(normA.length, normB.length);
    if (ratio >= 0.72) return 0.9;
  }

  const tokensA = new Set(extractContentTokens(normA));
  const tokensB = new Set(extractContentTokens(normB));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function selectRelevantMemoriesForQuery(
  memories: UserMemoryItem[],
  queryText = '',
  recentContextText = '',
  maxItems = 18
): UserMemoryItem[] {
  if (!Array.isArray(memories) || memories.length === 0) return [];

  const cleanQuery = String(queryText || '').trim();
  const cleanRecent = String(recentContextText || '').trim();
  if (!cleanQuery && !cleanRecent) {
    return [...memories]
      .sort((a, b) => {
        const impDiff = normalizeImportance(b.importance, b.category) - normalizeImportance(a.importance, a.category);
        if (impDiff !== 0) return impDiff;
        return (b.updatedAtMs || b.createdAtMs || 0) - (a.updatedAtMs || a.createdAtMs || 0);
      })
      .slice(0, maxItems);
  }

  const lowerQuery = cleanQuery.toLowerCase();
  const isMemorySelfInquiry =
    /\b(who am i|what do you know about me|what do you remember|my memories|my profile|about me|remember about)\b/i.test(
      lowerQuery
    ) ||
    /(?:uzi\s+iki\s+kuri\s+njye|wibuka\s+iki|ndi\s+nde|umwirondoro\s+wanjye|amakuru\s+yanjye|ibyo\s+unzikaho|ibyo\s+wibuka)/i.test(
      lowerQuery
    );

  if (isMemorySelfInquiry) {
    return [...memories]
      .sort((a, b) => {
        const impDiff = normalizeImportance(b.importance, b.category) - normalizeImportance(a.importance, a.category);
        if (impDiff !== 0) return impDiff;
        return (b.updatedAtMs || b.createdAtMs || 0) - (a.updatedAtMs || a.createdAtMs || 0);
      })
      .slice(0, 32);
  }

  const isContinuationQuery =
    /\b(continue|that project|previous|earlier|last time|resume|finish|unfinished|where did we stop)\b/i.test(
      lowerQuery
    ) ||
    /(?:komeza|wa\s+mushinga|ibyo\s+twavugaga|ibyo\s+twakoze|ahejo|ubushize|tugeze\s+he|twari\s+tugeze)/i.test(
      lowerQuery
    );

  const queryTokens = extractContentTokens(cleanQuery);
  const recentTokens = extractContentTokens(cleanRecent);
  const now = Date.now();

  const scored = memories.map((m) => {
    const memTokens = extractContentTokens(m.content);
    const importance = normalizeImportance(m.importance, m.category);
    const layer = mapCategoryToMemoryLayer(m.category);
    let overlapScore = 0;

    for (const qt of queryTokens) {
      for (const mt of memTokens) {
        if (qt === mt) {
          overlapScore += 16;
          break;
        }
        if (qt.length >= 4 && mt.length >= 4 && (mt.startsWith(qt) || qt.startsWith(mt))) {
          overlapScore += 9;
          break;
        }
      }
    }

    for (const rt of recentTokens) {
      if (memTokens.includes(rt)) {
        overlapScore += 6;
      }
    }

    const isCorePreference =
      m.category === 'instruction' || m.category === 'identity' || m.category === 'preference';

    let layerBonus = 0;
    if (isContinuationQuery && (layer === 'episodic' || m.category === 'fact')) {
      layerBonus += 14;
    }
    if (m.category === 'instruction') layerBonus += 10;
    else if (m.category === 'identity' && importance >= 7) layerBonus += 8;
    else if (m.category === 'preference' && importance >= 7) layerBonus += 6;

    const ageMs = now - (m.updatedAtMs || m.createdAtMs || 0);
    const recencyBonus = ageMs < 7 * 86_400_000 ? 4 : ageMs < 30 * 86_400_000 ? 2 : 0;

    const totalScore = overlapScore + layerBonus + importance * 1.15 + recencyBonus;
    const isRelevant =
      overlapScore > 0 ||
      isCorePreference ||
      (isContinuationQuery && layer === 'episodic');

    return { item: m, totalScore, overlapScore, isCorePreference, isRelevant };
  });

  scored.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    return (b.item.updatedAtMs || b.item.createdAtMs || 0) - (a.item.updatedAtMs || a.item.createdAtMs || 0);
  });

  // Always keep core personalization compactly (<= 7 items), plus top query-relevant items up to maxItems
  const coreSelected: UserMemoryItem[] = [];
  const topicSelected: UserMemoryItem[] = [];
  const selectedIds = new Set<string>();

  for (const entry of scored) {
    if (!entry.isRelevant && coreSelected.length + topicSelected.length >= 6) continue;
    if (entry.overlapScore > 0 || (isContinuationQuery && mapCategoryToMemoryLayer(entry.item.category) === 'episodic')) {
      if (!selectedIds.has(entry.item.memoryId)) {
        topicSelected.push(entry.item);
        selectedIds.add(entry.item.memoryId);
      }
    } else if (entry.isCorePreference && coreSelected.length < 7) {
      if (!selectedIds.has(entry.item.memoryId)) {
        coreSelected.push(entry.item);
        selectedIds.add(entry.item.memoryId);
      }
    }
  }

  return [...topicSelected, ...coreSelected].slice(0, maxItems);
}

// --- Firestore CRUD ---

export async function fetchUserMemoriesFromCloud(
  uid: string,
  options?: { forceRefresh?: boolean }
): Promise<UserMemoryItem[]> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return [];

  const cachedAt = lastFetchedAtByUid.get(uid) || 0;
  const cachedItems = cachedMemoriesByUid.get(uid);
  if (!options?.forceRefresh && cachedItems && Date.now() - cachedAt < MEMORIES_CACHE_TTL_MS) {
    return cachedItems;
  }

  const pending = pendingExtractionByUid.get(uid);
  if (pending && !cachedItems) {
    await Promise.race([
      pending.catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 600)),
    ]);
  }

  const path = `users/${uid}/memories`;
  let snap;
  try {
    const q = query(collection(db, 'users', uid, 'memories'), where('userId', '==', uid));
    snap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  const items: UserMemoryItem[] = [];
  snap.forEach((docSnap) => {
    const data = docSnap.data() as Record<string, unknown>;
    const content = normalizeMemoryContent(data.content);
    if (!content) return;
    const category = normalizeCategory(data.category);
    items.push({
      memoryId: VALID_ID_REGEX.test(String(data.memoryId || docSnap.id))
        ? String(data.memoryId || docSnap.id)
        : docSnap.id,
      userId: String(data.userId || uid),
      content,
      category,
      importance: normalizeImportance(data.importance, category),
      createdAtMs: toEpochMs(data.createdAt),
      updatedAtMs: toEpochMs(data.updatedAt),
    });
  });

  items.sort((a, b) => (b.updatedAtMs || b.createdAtMs || 0) - (a.updatedAtMs || a.createdAtMs || 0));
  const bounded = items.slice(0, MAX_MEMORIES_PER_USER);
  cachedMemoriesByUid.set(uid, bounded);
  lastFetchedAtByUid.set(uid, Date.now());
  return bounded;
}

export function formatMemoriesForSystemPrompt(
  memories: UserMemoryItem[],
  queryText = '',
  recentContextText = ''
): string {
  if (!Array.isArray(memories) || memories.length === 0) return '';
  const selected = selectRelevantMemoriesForQuery(memories, queryText, recentContextText, 18);
  if (selected.length === 0) return '';

  const longTermLines: string[] = [];
  const episodicLines: string[] = [];
  const preferenceLines: string[] = [];

  for (const m of selected) {
    const layer = mapCategoryToMemoryLayer(m.category);
    const dateTag = m.updatedAtMs || m.createdAtMs
      ? ` (${new Date(m.updatedAtMs || m.createdAtMs || Date.now()).toISOString().slice(0, 10)})`
      : '';
    if (layer === 'preference') {
      preferenceLines.push(`- [${m.category}] ${m.content}`);
    } else if (layer === 'episodic') {
      episodicLines.push(`- [${m.category}${dateTag}] ${m.content}`);
    } else {
      longTermLines.push(`- [${m.category}] ${m.content}`);
    }
  }

  const blocks: string[] = ['[AI PERSISTENT MEMORY ABOUT THIS USER]:'];
  if (longTermLines.length > 0) {
    blocks.push(`LONG-TERM MEMORY (User Profile, Background & Skills):\n${longTermLines.join('\n')}`);
  }
  if (episodicLines.length > 0) {
    blocks.push(`EPISODIC MEMORY (Past Projects, Decisions & Milestones):\n${episodicLines.join('\n')}`);
  }
  if (preferenceLines.length > 0) {
    blocks.push(`PREFERENCE MEMORY (Communication Style, Language & Personalization):\n${preferenceLines.join('\n')}`);
  }

  blocks.push(
    'MEMORY USAGE RULES:',
    '- Naturally apply relevant long-term facts, past project milestones, and communication preferences above across sessions.',
    '- Current explicit instructions in this conversation ALWAYS take priority over older stored preferences if they conflict.',
    '- Never recite stored memories robotically unless the user asks what you remember about them.'
  );

  return blocks.join('\n\n');
}

export async function addUserMemoryInCloud(
  uid: string,
  content: string,
  category: MemoryCategory = 'fact',
  importance?: number
): Promise<UserMemoryItem | null> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return null;
  const cleanContent = normalizeMemoryContent(content);
  if (!cleanContent || isLowValueMemoryContent(cleanContent)) return null;

  const memoryId = createSafeMemoryId();
  const safeCategory = normalizeCategory(category);
  const safeImportance = normalizeImportance(importance, safeCategory);
  const path = `users/${uid}/memories/${memoryId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'memories', memoryId), {
      memoryId,
      userId: uid,
      content: cleanContent,
      category: safeCategory,
      importance: safeImportance,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  const created: UserMemoryItem = {
    memoryId,
    userId: uid,
    content: cleanContent,
    category: safeCategory,
    importance: safeImportance,
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
  const prev = cachedMemoriesByUid.get(uid) || [];
  cachedMemoriesByUid.set(
    uid,
    [created, ...prev.filter((m) => m.memoryId !== memoryId)].slice(0, MAX_MEMORIES_PER_USER)
  );
  return created;
}

export async function updateUserMemoryInCloud(
  uid: string,
  memoryId: string,
  content: string,
  category?: MemoryCategory,
  importance?: number
): Promise<boolean> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !memoryId || !VALID_ID_REGEX.test(memoryId)) return false;
  const cleanContent = normalizeMemoryContent(content);
  if (!cleanContent || containsSensitiveSecret(cleanContent)) return false;

  const prevList = cachedMemoriesByUid.get(uid) || [];
  const existing = prevList.find((m) => m.memoryId === memoryId);
  const safeCategory = normalizeCategory(category || existing?.category);
  const safeImportance = normalizeImportance(
    importance ?? existing?.importance,
    safeCategory
  );
  const path = `users/${uid}/memories/${memoryId}`;

  try {
    await updateDoc(doc(db, 'users', uid, 'memories', memoryId), {
      content: cleanContent,
      category: safeCategory,
      importance: safeImportance,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  cachedMemoriesByUid.set(
    uid,
    prevList.map((m) =>
      m.memoryId === memoryId
        ? {
            ...m,
            content: cleanContent,
            category: safeCategory,
            importance: safeImportance,
            updatedAtMs: Date.now(),
          }
        : m
    )
  );
  return true;
}

export async function deleteUserMemoryInCloud(uid: string, memoryId: string): Promise<boolean> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !memoryId || !VALID_ID_REGEX.test(memoryId)) return false;
  const path = `users/${uid}/memories/${memoryId}`;

  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', memoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  const prev = cachedMemoriesByUid.get(uid) || [];
  cachedMemoriesByUid.set(uid, prev.filter((m) => m.memoryId !== memoryId));
  return true;
}

// --- Intelligent Pre-Filtering & Extraction ---

const EXPLICIT_MEMORY_OR_PROFILE_SIGNAL_RE =
  /(?:\b(?:remember|save\s+(?:this|that)\s+to\s+memory|don'?t\s+forget|forget\s+(?:about|that)|update\s+(?:my|the)|my\s+name\s+is|call\s+me|i\s+am\s+(?:a|an|studying|working|building|learning|from|living|based)|i\s+work\s+(?:as|at|in)|i\s+live\s+in|my\s+favorite|i\s+prefer|always\s+(?:reply|answer|explain|use|speak)|step\s+by\s+step|beginner|advanced|we\s+decided|finished\s+(?:building|fixing)|my\s+goal\s+is|long[\s-]*term\s+goal)\b|ibuka|ntukibagirwe|ibagirwa|siba\s+(?:iyo|iyi|memory)|izina\s+ryanjye|nyita|nkorera|nkora\s+nka|niga|ndimo\s+kwiga|mfite\s+umushinga|turimo\s+kubaka|twemeje|nkunda|mfite\s+intego|buri\s+gihe\s+(?:ujye|nsubize|ukoreshe)|intambwe\s+ku\s+ntambwe)/i;

const TRIVIAL_GREETING_OR_ACK_RE =
  /^(?:muraho|mwaramutse|mwiriwe|ijoro\s+ryiza|amakuru(?:\s+(?:ki|yawe|yanyu|meza|gute))?|bite(?:\s+se)?|yego|oya|ntacyo|urakoze|murakoze|wakoze|mwakoze|sa+wa|ok|okay|sure|fine|cool|nice|great|got\s+it|hi|hello|hey|thanks|thank\s+you|good\s+(?:morning|afternoon|evening|night)|bye|goodbye|bonjour|salut|merci|habari|mambo|asante)$/;

const PURE_LOOKUP_OR_DEVICE_RE =
  /^(?:(?:what|who|when|where|how|why|which|is|are|can|could|does|do)\s+(?:is|are|was|were|did|the|a|an|you|it)\b|(?:hamagara|terefona|fungura|curanga|shakisha|sobanura|vuga\s+muri|iteganyagihe|amanota\s+ya|umukino\s+wa))/i;

export function shouldEvaluateTurnForMemory(
  userMessage: string,
  assistantReply = ''
): boolean {
  const cleanUser = String(userMessage || '').trim();
  const cleanReply = String(assistantReply || '').trim();
  if (!cleanUser && !cleanReply) return false;
  if (containsSensitiveSecret(cleanUser)) return false;

  const normalized = cleanUser
    .toLowerCase()
    .replace(/[?!.,'":;()\[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return false;
  if (TRIVIAL_GREETING_OR_ACK_RE.test(normalized)) return false;

  const hasExplicitSignal = EXPLICIT_MEMORY_OR_PROFILE_SIGNAL_RE.test(cleanUser);
  if (hasExplicitSignal) return true;

  // Voice note messages carry transcribed text inside assistant context occasionally
  if (cleanUser === '[Voice Note]' && cleanReply.length >= 60) return true;

  // Skip short trivial messages and pure one-off factual/device lookups without personal cues
  if (normalized.length < 18) return false;

  const firstPersonCue =
    /\b(i|i'm|i've|my|mine|we|our|me)\b/i.test(cleanUser) ||
    /\b(njye|jye|nanjye|ndimo|ndi|mfite|nkora|niga|nkunda|nshaka|twebwe|twakoze|turimo)\b/i.test(
      cleanUser
    );

  if (!firstPersonCue && (cleanUser.endsWith('?') || PURE_LOOKUP_OR_DEVICE_RE.test(normalized))) {
    return false;
  }

  return firstPersonCue || cleanUser.length >= 90;
}

function parseMemoryOperationsFromJsonText(rawText: string): MemoryOperation[] {
  if (!rawText) return [];
  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned) as { operations?: unknown[] };
    const list = Array.isArray(parsed?.operations) ? parsed.operations : [];
    const results: MemoryOperation[] = [];
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const action = obj.action;
      if (action !== 'add' && action !== 'update' && action !== 'delete') continue;
      const id =
        typeof obj.id === 'string' && VALID_ID_REGEX.test(obj.id.trim()) ? obj.id.trim() : undefined;
      const content = normalizeMemoryContent(obj.content);
      const category = normalizeCategory(obj.category);
      const importance = normalizeImportance(obj.importance, category);

      if ((action === 'add' || action === 'update') && (!content || isLowValueMemoryContent(content))) {
        continue;
      }

      if (action === 'add') {
        results.push({ action, content, category, importance });
      } else if (action === 'update' && id) {
        results.push({ action, id, content, category, importance });
      } else if (action === 'delete' && id) {
        results.push({ action, id });
      }
    }
    return results.slice(0, 6);
  } catch {
    return [];
  }
}

async function extractOperationsViaBackend(
  endpointUrl: string,
  userMessage: string,
  assistantReply: string,
  recentContext: string,
  existingMemories: UserMemoryItem[],
  customApiKeys: string[]
): Promise<MemoryOperation[] | null> {
  const attemptFetch = async (): Promise<{ ok: boolean; status: number; ops: MemoryOperation[] } | null> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(new Error('Memory extract timed out')), 10000);
      const res = await fetch(endpointUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userMessage,
          assistantReply,
          recentContext,
          existingMemories: existingMemories.map((m) => ({
            id: m.memoryId,
            category: m.category,
            importance: normalizeImportance(m.importance, m.category),
            content: m.content,
          })),
          customApiKeys,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) return { ok: false, status: res.status, ops: [] };
      const json = (await res.json().catch(() => null)) as { operations?: unknown[] } | null;
      if (!json || !Array.isArray(json.operations)) return { ok: true, status: 200, ops: [] };
      return {
        ok: true,
        status: 200,
        ops: parseMemoryOperationsFromJsonText(JSON.stringify({ operations: json.operations })),
      };
    } catch {
      return null;
    }
  };

  const first = await attemptFetch();
  if (first && first.ok) return first.ops;

  // Bounded retry once for transient failure (network / 503 / 429) without delaying chat
  if (!first || first.status >= 500 || first.status === 429) {
    await new Promise((resolve) => setTimeout(resolve, 650 + Math.floor(Math.random() * 350)));
    const retry = await attemptFetch();
    if (retry && retry.ok) return retry.ops;
  }

  return null;
}

export function scheduleSilentMemoryExtraction(params: {
  uid: string;
  userMessage: string;
  assistantReply: string;
  recentContext?: string;
  existingMemories: UserMemoryItem[];
  extractEndpointUrl: string;
  customApiKeys: string[];
  isApk: boolean;
  initialDelayMs?: number;
}): void {
  const {
    uid,
    userMessage,
    assistantReply,
    recentContext = '',
    existingMemories,
    extractEndpointUrl,
    customApiKeys,
    initialDelayMs = 1200,
  } = params;

  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!isAiMemoryEnabled()) return;

  const trimmedUserMsg = String(userMessage || '').trim();
  const trimmedReply = String(assistantReply || '').trim();
  if (!shouldEvaluateTurnForMemory(trimmedUserMsg, trimmedReply)) return;

  const now = Date.now();
  const lastAt = lastExtractionAttemptAtByUid.get(uid) || 0;
  const isExplicit = EXPLICIT_MEMORY_OR_PROFILE_SIGNAL_RE.test(trimmedUserMsg);
  if (!isExplicit && now - lastAt < MIN_EXTRACTION_INTERVAL_MS) {
    return;
  }
  lastExtractionAttemptAtByUid.set(uid, now);

  const work = (async () => {
    try {
      // Stagger background memory call strictly after main chat reply completes (~1.2s–1.4s)
      if (initialDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, initialDelayMs));
      }
      const operations = await extractOperationsViaBackend(
        extractEndpointUrl,
        trimmedUserMsg,
        trimmedReply,
        recentContext,
        existingMemories,
        customApiKeys
      );

      if (!operations || operations.length === 0) return;
      await applyMemoryOperations(uid, existingMemories, operations);
    } catch (err) {
      console.warn('Silent AI memory extraction warning:', err);
    }
  })();

  pendingExtractionByUid.set(uid, work);
  void work.finally(() => {
    if (pendingExtractionByUid.get(uid) === work) {
      pendingExtractionByUid.delete(uid);
    }
  });
}

function selectMemoryToEvict(items: UserMemoryItem[]): UserMemoryItem | undefined {
  if (!items || items.length === 0) return undefined;
  return [...items].sort((a, b) => {
    const scoreA = normalizeImportance(a.importance, a.category) * 1e12 + (a.updatedAtMs || a.createdAtMs || 0);
    const scoreB = normalizeImportance(b.importance, b.category) * 1e12 + (b.updatedAtMs || b.createdAtMs || 0);
    return scoreA - scoreB;
  })[0];
}

async function applyMemoryOperations(
  uid: string,
  existingMemories: UserMemoryItem[],
  operations: MemoryOperation[]
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !Array.isArray(operations) || operations.length === 0) return;

  const workingList = [...existingMemories];
  const existingIds = new Set(workingList.map((m) => m.memoryId));
  const tasks: Promise<unknown>[] = [];

  for (const op of operations) {
    if (op.action === 'delete' && op.id && existingIds.has(op.id)) {
      tasks.push(deleteUserMemoryInCloud(uid, op.id));
      const idx = workingList.findIndex((m) => m.memoryId === op.id);
      if (idx >= 0) workingList.splice(idx, 1);
      existingIds.delete(op.id);
    } else if (op.action === 'update' && op.id && op.content && existingIds.has(op.id)) {
      if (isLowValueMemoryContent(op.content)) continue;
      tasks.push(updateUserMemoryInCloud(uid, op.id, op.content, op.category, op.importance));
      const idx = workingList.findIndex((m) => m.memoryId === op.id);
      if (idx >= 0) {
        workingList[idx] = {
          ...workingList[idx],
          content: op.content,
          category: op.category || workingList[idx].category,
          importance: op.importance ?? workingList[idx].importance,
          updatedAtMs: Date.now(),
        };
      }
    } else if (op.action === 'add' && op.content) {
      if (isLowValueMemoryContent(op.content)) continue;

      // Multi-layer semantic/fuzzy deduplication check
      const duplicateMatch = workingList.find((m) => computeTokenSimilarity(m.content, op.content!) >= 0.78);
      if (duplicateMatch) {
        // If new wording adds substantive length and matches same layer, update cleanly instead of creating duplicate
        if (
          op.content.length > duplicateMatch.content.length + 12 &&
          mapCategoryToMemoryLayer(normalizeCategory(op.category)) === mapCategoryToMemoryLayer(duplicateMatch.category)
        ) {
          tasks.push(
            updateUserMemoryInCloud(
              uid,
              duplicateMatch.memoryId,
              op.content,
              op.category || duplicateMatch.category,
              Math.max(
                normalizeImportance(op.importance, duplicateMatch.category),
                normalizeImportance(duplicateMatch.importance, duplicateMatch.category)
              )
            )
          );
          duplicateMatch.content = op.content;
        }
        continue;
      }

      if (workingList.length >= MAX_MEMORIES_PER_USER) {
        const victim = selectMemoryToEvict(workingList);
        if (victim) {
          tasks.push(deleteUserMemoryInCloud(uid, victim.memoryId));
          const vIdx = workingList.findIndex((m) => m.memoryId === victim.memoryId);
          if (vIdx >= 0) workingList.splice(vIdx, 1);
          existingIds.delete(victim.memoryId);
        }
      }

      const cat = normalizeCategory(op.category);
      const imp = normalizeImportance(op.importance, cat);
      tasks.push(addUserMemoryInCloud(uid, op.content, cat, imp));
      workingList.unshift({
        memoryId: `pending_${workingList.length}_${Date.now()}`,
        userId: uid,
        content: op.content,
        category: cat,
        importance: imp,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      });
    }
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

function buildFallbackMarkdownSummary(memories: UserMemoryItem[]): string {
  if (!memories || memories.length === 0) return '';
  const grouped: Record<Exclude<MemoryLayer, 'short_term'>, string[]> = {
    long_term: [],
    episodic: [],
    preference: [],
  };
  for (const m of memories) {
    const layer = mapCategoryToMemoryLayer(m.category);
    grouped[layer].push(`- ${m.content}`);
  }
  const sections: string[] = [];
  if (grouped.long_term.length > 0) {
    sections.push(`### Umwirondoro & Ubumenyi (Long-Term Memory)\n${grouped.long_term.join('\n')}`);
  }
  if (grouped.episodic.length > 0) {
    sections.push(`### Imishinga, Ibyemezo & Amateka (Episodic Memory)\n${grouped.episodic.join('\n')}`);
  }
  if (grouped.preference.length > 0) {
    sections.push(`### Ibyo Ukunda & Amabwiriza (Preference Memory)\n${grouped.preference.join('\n')}`);
  }
  return sections.join('\n\n');
}

export async function generateMemorySummary(params: {
  memories: UserMemoryItem[];
  userName?: string;
  summaryEndpointUrl: string;
  customApiKeys: string[];
  isApk: boolean;
}): Promise<string> {
  const { memories, userName, summaryEndpointUrl, customApiKeys } = params;
  if (!Array.isArray(memories) || memories.length === 0) return '';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Memory summary timed out')), 11000);
    const res = await fetch(summaryEndpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userName,
        memories: memories.map((m) => ({
          id: m.memoryId,
          category: m.category,
          importance: normalizeImportance(m.importance, m.category),
          content: m.content,
        })),
        customApiKeys,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json().catch(() => null)) as { summary?: string } | null;
      if (json?.summary && json.summary.trim()) {
        return json.summary.trim();
      }
    }
  } catch {
    // fallback below
  }

  return buildFallbackMarkdownSummary(memories);
}

export async function askOrUpdateUserMemories(params: {
  uid: string;
  prompt: string;
  existingMemories: UserMemoryItem[];
  userName?: string;
  endpointUrl: string;
  customApiKeys: string[];
  isApk: boolean;
}): Promise<{ reply: string; updatedMemories: UserMemoryItem[]; didMutate: boolean }> {
  const { uid, prompt, existingMemories, userName, endpointUrl, customApiKeys } = params;
  const cleanPrompt = prompt.trim();
  if (!uid || !VALID_ID_REGEX.test(uid) || !cleanPrompt) {
    return { reply: '', updatedMemories: existingMemories, didMutate: false };
  }

  if (containsSensitiveSecret(cleanPrompt)) {
    return {
      reply:
        'Kubera umutekano wawe, ntabwo mbika amakuru y’ibanga nka passwords, PIN, OTP, cyangwa API keys muri Memory.',
      updatedMemories: existingMemories,
      didMutate: false,
    };
  }

  const parseAskOrUpdateJson = (rawText: string): { reply: string; operations: MemoryOperation[] } | null => {
    if (!rawText) return null;
    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    try {
      const parsed = JSON.parse(cleaned) as { reply?: unknown; operations?: unknown[] };
      const reply =
        typeof parsed?.reply === 'string' && parsed.reply.trim()
          ? parsed.reply.trim()
          : 'Byakozwe neza.';
      const ops = parseMemoryOperationsFromJsonText(JSON.stringify({ operations: parsed?.operations || [] }));
      return { reply, operations: ops };
    } catch {
      return null;
    }
  };

  let result: { reply: string; operations: MemoryOperation[] } | null = null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Memory update timed out')), 12000);
    const res = await fetch(endpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: cleanPrompt,
        userName,
        memories: existingMemories.map((m) => ({
          id: m.memoryId,
          category: m.category,
          importance: normalizeImportance(m.importance, m.category),
          content: m.content,
        })),
        customApiKeys,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json().catch(() => null)) as { reply?: string; operations?: unknown[] } | null;
      if (json) {
        result = parseAskOrUpdateJson(JSON.stringify(json));
      }
    }
  } catch {
    // handled below
  }

  if (!result) {
    throw new Error('Ntibishobotse gusubiza cyangwa kuvugurura memory muri aka kanya.');
  }

  const didMutate = result.operations.length > 0;
  if (didMutate) {
    await applyMemoryOperations(uid, existingMemories, result.operations);
  }
  const updatedMemories = didMutate ? await fetchUserMemoriesFromCloud(uid) : existingMemories;
  return {
    reply: result.reply,
    updatedMemories,
    didMutate,
  };
}

export function subscribeToUserMemoriesInCloud(
  uid: string,
  onUpdate: (memories: UserMemoryItem[]) => void
): () => void {
  if (!uid || !VALID_ID_REGEX.test(uid)) return () => {};

  const path = `users/${uid}/memories`;
  const q = query(collection(db, 'users', uid, 'memories'), where('userId', '==', uid));
  let lastSig: string | null = null;

  return onSnapshot(
    q,
    (snap) => {
      if (snap.metadata.hasPendingWrites) return;

      const items: UserMemoryItem[] = [];
      snap.forEach((docSnap) => {
        const data = docSnap.data() as Record<string, unknown>;
        const content = normalizeMemoryContent(data.content);
        if (!content) return;
        const category = normalizeCategory(data.category);
        items.push({
          memoryId: VALID_ID_REGEX.test(String(data.memoryId || docSnap.id))
            ? String(data.memoryId || docSnap.id)
            : docSnap.id,
          userId: String(data.userId || uid),
          content,
          category,
          importance: normalizeImportance(data.importance, category),
          createdAtMs: toEpochMs(data.createdAt),
          updatedAtMs: toEpochMs(data.updatedAt),
        });
      });

      items.sort((a, b) => (b.updatedAtMs || b.createdAtMs || 0) - (a.updatedAtMs || a.createdAtMs || 0));
      const bounded = items.slice(0, MAX_MEMORIES_PER_USER);
      const sig = JSON.stringify(
        bounded.map((m) => ({
          id: m.memoryId,
          category: m.category,
          importance: m.importance,
          content: m.content,
        }))
      );
      cachedMemoriesByUid.set(uid, bounded);
      lastFetchedAtByUid.set(uid, Date.now());
      if (sig === lastSig) return;
      lastSig = sig;
      onUpdate(bounded);
    },
    (error) => {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrappedErr) {
        console.warn('Memories real-time listener error:', wrappedErr);
      }
    }
  );
}
