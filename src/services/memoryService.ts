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

export type MemoryCategory = 'identity' | 'preference' | 'fact' | 'instruction' | 'context';

export interface UserMemoryItem {
  memoryId: string;
  userId: string;
  content: string;
  category: MemoryCategory;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface MemoryOperation {
  action: 'add' | 'update' | 'delete';
  id?: string;
  content?: string;
  category?: MemoryCategory;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const ALLOWED_CATEGORIES: MemoryCategory[] = ['identity', 'preference', 'fact', 'instruction', 'context'];
const MAX_MEMORIES_PER_USER = 60;
const MAX_MEMORY_CONTENT_LEN = 600;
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

const cachedMemoriesByUid = new Map<string, UserMemoryItem[]>();
const pendingExtractionByUid = new Map<string, Promise<void>>();

function normalizeCategory(raw: unknown): MemoryCategory {
  if (typeof raw === 'string' && ALLOWED_CATEGORIES.includes(raw as MemoryCategory)) {
    return raw as MemoryCategory;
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

export function getCachedUserMemories(uid: string): UserMemoryItem[] {
  if (!uid) return [];
  return cachedMemoriesByUid.get(uid) || [];
}

export function clearMemoryServiceCache(uid?: string): void {
  if (uid) {
    cachedMemoriesByUid.delete(uid);
  } else {
    cachedMemoriesByUid.clear();
  }
}

export async function fetchUserMemoriesFromCloud(uid: string): Promise<UserMemoryItem[]> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return [];

  // Wait briefly if a background memory save from the previous turn is still finishing
  const pending = pendingExtractionByUid.get(uid);
  if (pending) {
    await Promise.race([
      pending.catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, 1500)),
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
    items.push({
      memoryId: VALID_ID_REGEX.test(String(data.memoryId || docSnap.id))
        ? String(data.memoryId || docSnap.id)
        : docSnap.id,
      userId: String(data.userId || uid),
      content,
      category: normalizeCategory(data.category),
      createdAtMs: toEpochMs(data.createdAt),
      updatedAtMs: toEpochMs(data.updatedAt),
    });
  });

  items.sort((a, b) => (b.updatedAtMs || b.createdAtMs || 0) - (a.updatedAtMs || a.createdAtMs || 0));
  const bounded = items.slice(0, MAX_MEMORIES_PER_USER);
  cachedMemoriesByUid.set(uid, bounded);
  return bounded;
}

export function formatMemoriesForSystemPrompt(memories: UserMemoryItem[]): string {
  if (!Array.isArray(memories) || memories.length === 0) return '';
  const lines = memories
    .slice(0, MAX_MEMORIES_PER_USER)
    .map((m) => `- [${m.category}] ${m.content}`);

  return [
    '[AI PERSISTENT MEMORY ABOUT THIS USER]:',
    `Ibyo wamenye kuri uyu mukoresha kugeza ubu ni ibi:\n${lines.join('\n')}`,
    'MEMORY USAGE RULES:',
    '- Always remember and naturally apply the facts, preferences, and instructions listed above across all conversations as knowledge you already know about this user.',
    '- Never say you do not know or forgot information that is already present in this memory list.',
    '- Do not recite this entire list robotically unless the user asks what you know or remember about them.',
  ].join('\n');
}

export async function addUserMemoryInCloud(
  uid: string,
  content: string,
  category: MemoryCategory = 'fact'
): Promise<UserMemoryItem | null> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return null;
  const cleanContent = normalizeMemoryContent(content);
  if (!cleanContent) return null;

  const memoryId = createSafeMemoryId();
  const safeCategory = normalizeCategory(category);
  const path = `users/${uid}/memories/${memoryId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'memories', memoryId), {
      memoryId,
      userId: uid,
      content: cleanContent,
      category: safeCategory,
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
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };
  const prev = cachedMemoriesByUid.get(uid) || [];
  cachedMemoriesByUid.set(uid, [created, ...prev.filter((m) => m.memoryId !== memoryId)].slice(0, MAX_MEMORIES_PER_USER));
  return created;
}

export async function updateUserMemoryInCloud(
  uid: string,
  memoryId: string,
  content: string,
  category?: MemoryCategory
): Promise<boolean> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !memoryId || !VALID_ID_REGEX.test(memoryId)) return false;
  const cleanContent = normalizeMemoryContent(content);
  if (!cleanContent) return false;

  const prevList = cachedMemoriesByUid.get(uid) || [];
  const existing = prevList.find((m) => m.memoryId === memoryId);
  const safeCategory = normalizeCategory(category || existing?.category);
  const path = `users/${uid}/memories/${memoryId}`;

  try {
    await updateDoc(doc(db, 'users', uid, 'memories', memoryId), {
      content: cleanContent,
      category: safeCategory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  cachedMemoriesByUid.set(
    uid,
    prevList.map((m) =>
      m.memoryId === memoryId
        ? { ...m, content: cleanContent, category: safeCategory, updatedAtMs: Date.now() }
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

function isTrivialNonMemoryMessage(text: string): boolean {
  const cleaned = text
    .toLowerCase()
    .replace(/[?!.,'":;()\[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return true;
  if (
    /^(?:muraho|mwaramutse|mwiriwe|ijoro ryiza|amakuru(?:\s+(?:ki|yawe|yanyu|meza|gute))?|bite(?:\s+se)?|yego|oya|ntacyo|urakoze|murakoze|wakoze|mwakoze|ok|okay|sure|fine|cool|nice|hi|hello|hey|thanks|thank you|good morning|good afternoon|good evening|good night|bonjour|salut|merci|habari|mambo|asante)$/.test(
      cleaned
    )
  ) {
    return true;
  }
  return false;
}

const MEMORY_EXTRACTION_SYSTEM_PROMPT = `You are a silent AI Memory Manager for a personal assistant app (like ChatGPT Memory).
Analyze the user's latest message (and the assistant reply for context, especially if the user sent a voice note) alongside the user's EXISTING MEMORIES.

Your job is to return ONLY durable, meaningful, personal facts worth remembering across future conversations:
- identity: user's name, profession, field of study, age/birthday, city/country, family/relationships, languages spoken.
- preference: favorite football teams, music tastes, food, hobbies, communication preferences, preferred tools/models.
- fact: important ongoing projects, goals, devices, schedules, skills, possessions, health/dietary notes.
- instruction: recurring rules the user wants the assistant to always follow (e.g., "Always reply briefly", "Explain coding step by step in Kinyarwanda").
- context: significant medium-term context (e.g., "Preparing for university final exams this month").

STRICT RULES:
1. DO NOT save temporary one-off queries, greetings, live score questions ("who plays today?"), general knowledge questions, passwords, OTP codes, or generic small talk.
2. Write each memory concisely in clear, natural Kinyarwanda or English matching the user's language (third-person or direct fact, e.g., "Izina rye ni Kevin.", "Akunda ikipe ya Arsenal.", "Aba i Kigali.", "Ashaka gusubizwa mu magambo make kandi asobanutse.").
3. Avoid duplicates: if an existing memory already captures the exact same fact, return no operation (empty array).
4. If the user updates or corrects an existing fact (e.g., moved to a new city, changed favorite team, changed name/role), emit an "update" operation using that existing memory's exact "id".
5. If the user explicitly asks you to forget/delete something in existing memories, emit a "delete" operation using that existing memory's exact "id".
6. Output valid JSON strictly matching: { "operations": [ { "action": "add" | "update" | "delete", "id": "...", "category": "identity" | "preference" | "fact" | "instruction" | "context", "content": "..." } ] }. If nothing should change, return { "operations": [] }.`;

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
      const id = typeof obj.id === 'string' && VALID_ID_REGEX.test(obj.id.trim()) ? obj.id.trim() : undefined;
      const content = normalizeMemoryContent(obj.content);
      const category = normalizeCategory(obj.category);
      if (action === 'add' && content) {
        results.push({ action, content, category });
      } else if (action === 'update' && id && content) {
        results.push({ action, id, content, category });
      } else if (action === 'delete' && id) {
        results.push({ action, id });
      }
    }
    return results.slice(0, 6);
  } catch {
    return [];
  }
}

async function extractOperationsDirectGemini(
  promptPayload: string,
  apiKeys: string[]
): Promise<MemoryOperation[]> {
  if (!Array.isArray(apiKeys) || apiKeys.length === 0) return [];
  const models = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
  for (const modelName of models) {
    for (const key of apiKeys) {
      if (!key) continue;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        const body: Record<string, unknown> = {
          systemInstruction: { parts: [{ text: MEMORY_EXTRACTION_SYSTEM_PROMPT }] },
          contents: [{ role: 'user', parts: [{ text: promptPayload }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            ...(modelName === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: 'LOW' } }
              : modelName === 'gemini-3.1-flash-lite'
                ? { thinkingConfig: { thinkingLevel: 'MINIMAL' } }
                : {}),
          },
        };
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal,
          }
        );
        clearTimeout(timer);
        if (!res.ok) continue;
        const json = (await res.json().catch(() => null)) as any;
        const text = json?.candidates?.[0]?.content?.parts
          ?.map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
          .join('') || '';
        return parseMemoryOperationsFromJsonText(text);
      } catch {
        // try next key/model silently
      }
    }
  }
  return [];
}

async function extractOperationsViaBackend(
  endpointUrl: string,
  userMessage: string,
  assistantReply: string,
  existingMemories: UserMemoryItem[],
  customApiKeys: string[]
): Promise<MemoryOperation[] | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(endpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userMessage,
        assistantReply,
        existingMemories: existingMemories.map((m) => ({
          id: m.memoryId,
          category: m.category,
          content: m.content,
        })),
        customApiKeys,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { operations?: unknown[] } | null;
    if (!json || !Array.isArray(json.operations)) return [];
    return parseMemoryOperationsFromJsonText(JSON.stringify({ operations: json.operations }));
  } catch {
    return null;
  }
}

export function scheduleSilentMemoryExtraction(params: {
  uid: string;
  userMessage: string;
  assistantReply: string;
  existingMemories: UserMemoryItem[];
  extractEndpointUrl: string;
  customApiKeys: string[];
  isApk: boolean;
}): void {
  const {
    uid,
    userMessage,
    assistantReply,
    existingMemories,
    extractEndpointUrl,
    customApiKeys,
    isApk,
  } = params;

  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  const trimmedUserMsg = String(userMessage || '').trim();
  const trimmedReply = String(assistantReply || '').trim();
  if (!trimmedUserMsg && !trimmedReply) return;
  if (isTrivialNonMemoryMessage(trimmedUserMsg) && trimmedReply.length < 180) return;

  const work = (async () => {
    try {
      const existingSummary = existingMemories.length > 0
        ? existingMemories.map((m) => `{ "id": "${m.memoryId}", "category": "${m.category}", "content": ${JSON.stringify(m.content)} }`).join('\n')
        : '(none)';

      const promptPayload = [
        `EXISTING MEMORIES:\n${existingSummary}`,
        `USER MESSAGE:\n${trimmedUserMsg.slice(0, 2000)}`,
        trimmedReply ? `ASSISTANT REPLY (context only):\n${trimmedReply.slice(0, 1200)}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      let operations: MemoryOperation[] | null = null;
      if (isApk && customApiKeys.length > 0) {
        operations = await extractOperationsDirectGemini(promptPayload, customApiKeys);
      } else {
        operations = await extractOperationsViaBackend(
          extractEndpointUrl,
          trimmedUserMsg,
          trimmedReply,
          existingMemories,
          customApiKeys
        );
        if (operations === null && customApiKeys.length > 0) {
          operations = await extractOperationsDirectGemini(promptPayload, customApiKeys);
        }
      }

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

async function applyMemoryOperations(
  uid: string,
  existingMemories: UserMemoryItem[],
  operations: MemoryOperation[]
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !Array.isArray(operations) || operations.length === 0) return;

  const existingIds = new Set(existingMemories.map((m) => m.memoryId));
  const normalizedExistingContents = new Set(
    existingMemories.map((m) => m.content.toLowerCase().replace(/\s+/g, ' ').trim())
  );

  let currentCount = existingMemories.length;
  const tasks: Promise<unknown>[] = [];

  for (const op of operations) {
    if (op.action === 'delete' && op.id && existingIds.has(op.id)) {
      tasks.push(deleteUserMemoryInCloud(uid, op.id));
      currentCount = Math.max(0, currentCount - 1);
    } else if (op.action === 'update' && op.id && op.content && existingIds.has(op.id)) {
      tasks.push(updateUserMemoryInCloud(uid, op.id, op.content, op.category));
    } else if (op.action === 'add' && op.content) {
      const norm = op.content.toLowerCase().replace(/\s+/g, ' ').trim();
      if (normalizedExistingContents.has(norm)) continue;
      if (currentCount >= MAX_MEMORIES_PER_USER) {
        const oldest = existingMemories[existingMemories.length - 1];
        if (oldest) {
          tasks.push(deleteUserMemoryInCloud(uid, oldest.memoryId));
          currentCount = Math.max(0, currentCount - 1);
        }
      }
      normalizedExistingContents.add(norm);
      currentCount += 1;
      tasks.push(addUserMemoryInCloud(uid, op.content, op.category));
    }
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

function buildFallbackMarkdownSummary(memories: UserMemoryItem[]): string {
  if (!memories || memories.length === 0) return '';
  const labels: Record<MemoryCategory, string> = {
    identity: 'Umwirondoro (Identity)',
    preference: 'Ibyo ukunda (Preferences)',
    fact: 'Amakuru y’ingenzi (Facts)',
    instruction: 'Amabwiriza (Instructions)',
    context: 'Imiterere (Context)',
  };
  const grouped = new Map<MemoryCategory, string[]>();
  for (const m of memories) {
    const list = grouped.get(m.category) || [];
    list.push(`- ${m.content}`);
    grouped.set(m.category, list);
  }
  const sections: string[] = [];
  for (const cat of ALLOWED_CATEGORIES) {
    const list = grouped.get(cat);
    if (list && list.length > 0) {
      sections.push(`### ${labels[cat]}\n${list.join('\n')}`);
    }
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
  const { memories, userName, summaryEndpointUrl, customApiKeys, isApk } = params;
  if (!Array.isArray(memories) || memories.length === 0) return '';

  const memoryLines = memories
    .slice(0, MAX_MEMORIES_PER_USER)
    .map((m) => `- [${m.category}] ${m.content}`)
    .join('\n');

  const callDirectSummary = async (): Promise<string | null> => {
    if (!Array.isArray(customApiKeys) || customApiKeys.length === 0) return null;
    const summaryPrompt = `You are generating a clean, warm, ChatGPT-style "Memory summary" for user "${userName?.trim() || 'the user'}".
Organize ALL known facts below into clear, readable sections with concise bullet points (use the primary language used in the memories, e.g. Kinyarwanda or English). Include ONLY facts from the list below; never invent details. Format in clean Markdown.

STORED MEMORIES:
${memoryLines}`;
    const models = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
    for (const modelName of models) {
      for (const key of customApiKeys) {
        if (!key) continue;
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 10000);
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(key)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: summaryPrompt }] }],
                generationConfig: {
                  ...(modelName === 'gemini-4-hydrogen'
                    ? { thinkingConfig: { thinkingLevel: 'LOW' } }
                    : modelName === 'gemini-3.1-flash-lite'
                      ? { thinkingConfig: { thinkingLevel: 'MINIMAL' } }
                      : {}),
                },
              }),
              signal: controller.signal,
            }
          );
          clearTimeout(timer);
          if (!res.ok) continue;
          const json = (await res.json().catch(() => null)) as any;
          const text = json?.candidates?.[0]?.content?.parts
            ?.map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
            .join('')
            .trim();
          if (text) return text;
        } catch {
          // try next key/model
        }
      }
    }
    return null;
  };

  if (isApk && customApiKeys.length > 0) {
    const direct = await callDirectSummary();
    if (direct) return direct;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 11000);
    const res = await fetch(summaryEndpointUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userName,
        memories: memories.map((m) => ({ id: m.memoryId, category: m.category, content: m.content })),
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

  if (!isApk && customApiKeys.length > 0) {
    const direct = await callDirectSummary();
    if (direct) return direct;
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
  const { uid, prompt, existingMemories, userName, endpointUrl, customApiKeys, isApk } = params;
  const cleanPrompt = prompt.trim();
  if (!uid || !VALID_ID_REGEX.test(uid) || !cleanPrompt) {
    return { reply: '', updatedMemories: existingMemories, didMutate: false };
  }

  const existingSummary = existingMemories.length > 0
    ? existingMemories
        .map((m) => `{ "id": "${m.memoryId}", "category": "${m.category}", "content": ${JSON.stringify(m.content)} }`)
        .join('\n')
    : '(none)';

  const parseAskOrUpdateJson = (rawText: string): { reply: string; operations: MemoryOperation[] } | null => {
    if (!rawText) return null;
    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    try {
      const parsed = JSON.parse(cleaned) as { reply?: unknown; operations?: unknown[] };
      const reply = typeof parsed?.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : 'Byakozwe neza.';
      const ops = parseMemoryOperationsFromJsonText(JSON.stringify({ operations: parsed?.operations || [] }));
      return { reply, operations: ops };
    } catch {
      return null;
    }
  };

  const callDirectAskOrUpdate = async (): Promise<{ reply: string; operations: MemoryOperation[] } | null> => {
    if (!Array.isArray(customApiKeys) || customApiKeys.length === 0) return null;
    const sysPrompt = `You are the AI Memory Assistant inside the "Memory summary" panel for user "${userName?.trim() || 'the user'}".
The user can either ASK a question about what you remember about them OR ask you to ADD, UPDATE, or DELETE/FORGET memories.
Return valid JSON: { "reply": "Warm, concise answer or confirmation in the EXACT language of the user's request", "operations": [{ "action": "add" | "update" | "delete", "id": "...", "category": "identity" | "preference" | "fact" | "instruction" | "context", "content": "..." }] }.`;
    const models = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
    for (const modelName of models) {
      for (const key of customApiKeys) {
        if (!key) continue;
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 11000);
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(key)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: sysPrompt }] },
                contents: [{ role: 'user', parts: [{ text: `EXISTING MEMORIES:\n${existingSummary}\n\nUSER INPUT:\n${cleanPrompt.slice(0, 2000)}` }] }],
                generationConfig: {
                  responseMimeType: 'application/json',
                  ...(modelName === 'gemini-4-hydrogen'
                    ? { thinkingConfig: { thinkingLevel: 'LOW' } }
                    : modelName === 'gemini-3.1-flash-lite'
                      ? { thinkingConfig: { thinkingLevel: 'MINIMAL' } }
                      : {}),
                },
              }),
              signal: controller.signal,
            }
          );
          clearTimeout(timer);
          if (!res.ok) continue;
          const json = (await res.json().catch(() => null)) as any;
          const text = json?.candidates?.[0]?.content?.parts
            ?.map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
            .join('') || '';
          const parsed = parseAskOrUpdateJson(text);
          if (parsed) return parsed;
        } catch {
          // try next key/model
        }
      }
    }
    return null;
  };

  let result: { reply: string; operations: MemoryOperation[] } | null = null;
  if (isApk && customApiKeys.length > 0) {
    result = await callDirectAskOrUpdate();
  }

  if (!result) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(endpointUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: cleanPrompt,
          userName,
          memories: existingMemories.map((m) => ({ id: m.memoryId, category: m.category, content: m.content })),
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
      // fallback below
    }
  }

  if (!result && !isApk && customApiKeys.length > 0) {
    result = await callDirectAskOrUpdate();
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
        items.push({
          memoryId: VALID_ID_REGEX.test(String(data.memoryId || docSnap.id))
            ? String(data.memoryId || docSnap.id)
            : docSnap.id,
          userId: String(data.userId || uid),
          content,
          category: normalizeCategory(data.category),
          createdAtMs: toEpochMs(data.createdAt),
          updatedAtMs: toEpochMs(data.updatedAt),
        });
      });

      items.sort((a, b) => (b.updatedAtMs || b.createdAtMs || 0) - (a.updatedAtMs || a.createdAtMs || 0));
      const bounded = items.slice(0, MAX_MEMORIES_PER_USER);
      const sig = JSON.stringify(
        bounded.map((m) => ({ id: m.memoryId, category: m.category, content: m.content }))
      );
      cachedMemoriesByUid.set(uid, bounded);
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

