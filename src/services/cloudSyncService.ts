import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  DocumentReference,
} from 'firebase/firestore';
import { updateProfile, type User } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';
import type { AgentPermissions, GeminiKeysPool, GroundingSource } from './geminiService';
import type { FavoritesState } from './footballNotificationService';
import { clearMemoryServiceCache } from './memoryService';
import {
  DEFAULT_FOREX_MONITOR_SETTINGS,
  type ForexMonitorSettings,
  clampForexIntervalMinutes,
  normalizeForexLanguage,
  normalizeForexWatchedPairs,
  sanitizeForexSeenHashes,
} from './forexUpdatesConfig';
import {
  getMessageGeneratedDocuments,
  type GeneratedDocumentArtifact,
} from './documents/documentTypes';
import { fetchUserGeneratedDocumentsFromCloud } from './documents/durableDocumentClientService';

export type SelectedModelId = 'Kevin pro' | 'Prodix pro' | 'Kevin 1.3 Lite';

export type AppearanceAccentColor =
  | 'default'
  | 'blue'
  | 'green'
  | 'yellow'
  | 'pink'
  | 'orange'
  | 'purple'
  | 'white'
  | 'custom';
export type AppearanceFontStyle = 'sans' | 'serif' | 'mono' | 'rounded';

export interface AppearanceSettings {
  uiFontSize: number;
  codeFontSize: number;
  separateLightDarkModes: boolean;
  appearanceContrast: number;
  accentColor: AppearanceAccentColor;
  customAccentHex: string;
  lightAccentColor: AppearanceAccentColor;
  darkAccentColor: AppearanceAccentColor;
  lightCustomAccentHex: string;
  darkCustomAccentHex: string;
  lightFontStyle: AppearanceFontStyle;
  darkFontStyle: AppearanceFontStyle;
}

export const DEFAULT_APPEARANCE_SETTINGS: AppearanceSettings = {
  uiFontSize: 13,
  codeFontSize: 12,
  separateLightDarkModes: false,
  appearanceContrast: 71,
  accentColor: 'default',
  customAccentHex: '#3b82f6',
  lightAccentColor: 'default',
  darkAccentColor: 'default',
  lightCustomAccentHex: '#3b82f6',
  darkCustomAccentHex: '#3b82f6',
  lightFontStyle: 'sans',
  darkFontStyle: 'sans',
};

export interface Mt5AgentCloudConfig {
  symbols: string[];
  timeframe: string;
  lotSize: number;
  maxDailyLossUsd: number;
  breakEvenPips: number;
  trailingStopPips: number;
  maxOpenTrades?: number;
  minConfidence?: number;
}

export function normalizeMt5AgentCloudConfig(
  input: Partial<Mt5AgentCloudConfig> | null | undefined
): Mt5AgentCloudConfig | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const parsedSymbols = Array.isArray(input.symbols)
    ? input.symbols
        .map((s) => String(s).trim().toUpperCase().slice(0, 32))
        .filter(Boolean)
        .slice(0, 20)
    : [];
  const rawLot = Number(input.lotSize);
  const rawLoss = Number(input.maxDailyLossUsd);
  const rawBe = Number(input.breakEvenPips);
  const rawTs = Number(input.trailingStopPips);
  const rawMaxOpen = input.maxOpenTrades !== undefined ? Number(input.maxOpenTrades) : NaN;
  const rawMinConf = input.minConfidence !== undefined ? Number(input.minConfidence) : NaN;
  return {
    symbols: parsedSymbols.length > 0 ? parsedSymbols : ['EURUSD', 'XAUUSD'],
    timeframe: String(input.timeframe || 'H1').trim().toUpperCase().slice(0, 16) || 'H1',
    lotSize: Number.isFinite(rawLot) ? Math.min(100, Math.max(0.01, Number(rawLot.toFixed(2)))) : 0.01,
    maxDailyLossUsd: Number.isFinite(rawLoss) ? Math.max(1, rawLoss) : 20,
    breakEvenPips: Number.isFinite(rawBe) ? Math.max(0, rawBe) : 15,
    trailingStopPips: Number.isFinite(rawTs) ? Math.max(0, rawTs) : 20,
    ...(Number.isFinite(rawMaxOpen)
      ? { maxOpenTrades: Math.min(50, Math.max(1, Math.round(rawMaxOpen))) }
      : {}),
    ...(Number.isFinite(rawMinConf)
      ? { minConfidence: Math.min(100, Math.max(0, rawMinConf)) }
      : {}),
  };
}

export interface UserCloudSettings extends AppearanceSettings, ForexMonitorSettings {
  displayName: string;
  customInstructions: string;
  newsCustomInstructions: string;
  theme: 'light' | 'dark';
  selectedModel: SelectedModelId;
  autoSend: boolean;
  autoCall: boolean;
  autoPlayYouTube: boolean;
  whatsappAutoReply: boolean;
  whatsappAutoReplyPausedUntil: number;
  whatsappReplyStyle: string;
  favoriteMatches: string[];
  favoriteTeams: string[];
  favoriteLeagues: string[];
  aiMemoryEnabled: boolean;
  newsEnabled: boolean;
  fastAnswers: boolean;
  personalizedSuggestions: boolean;
  webSearchEnabled: boolean;
  voiceAudioOutput: boolean;
  referenceRecordHistory: boolean;
  mt5AgentConfig?: Mt5AgentCloudConfig;
}

export interface CloudChatMessage {
  id: string;
  text: string;
  sender: 'user' | 'kevin';
  timestamp: string;
  image?: string;
  document?: {
    type: 'pdf' | 'docx' | 'pptx' | 'txt' | 'image' | 'doc';
    name: string;
    url?: string;
    size: string;
    thumbnail?: string;
    title?: string;
    content?: string;
    format?: 'pdf' | 'docx' | 'txt';
  };
  status?: 'sent' | 'delivered' | 'read';
  sources?: GroundingSource[];
  generatedDocument?: GeneratedDocumentArtifact;
  generatedDocuments?: GeneratedDocumentArtifact[];
  orderIndex?: number;
}

export interface CloudChatSession {
  id: number;
  title: string;
  messages: CloudChatMessage[];
  timestamp: number;
  isNewsChannel?: boolean;
  isForexChannel?: boolean;
  isPinned?: boolean;
  pinnedAt?: number;
  messagesLoaded?: boolean;
  hasMoreOlderMessages?: boolean;
  oldestOrderIndex?: number;
  highestOrderIndex?: number;
}

export const MAX_CHATS_METADATA_LIMIT = 25;
export const DEFAULT_MESSAGES_PAGE_SIZE = 30;
const CHANNEL_CLEAR_BARRIER_PREFIX = 'izi_ai_channel_clear_barrier_v1_';

interface LoadedChatMeta {
  loaded: boolean;
  hasMore: boolean;
  oldestOrderIndex: number | null;
  highestOrderIndex: number;
  loadedAtMs: number;
  chatTimestamp: number;
}

const loadedChatMetaMap = new Map<string, LoadedChatMeta>();
let chatTimestampIndexUnavailable = false;
let messageOrderIndexUnavailable = false;

export function getChannelClearedBarrierMs(uid: string | null | undefined, chatId: string | number): number {
  if (typeof window === 'undefined' || !uid) return 0;
  try {
    const safeChatId = toSafeFirestoreId(chatId);
    const raw = Number(window.localStorage.getItem(`${CHANNEL_CLEAR_BARRIER_PREFIX}${uid}_${safeChatId}`) || 0);
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

export function setChannelClearedBarrierMs(
  uid: string | null | undefined,
  chatId: string | number,
  timestampMs: number
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const safeChatId = toSafeFirestoreId(chatId);
    const safe = Math.max(0, Math.floor(timestampMs || Date.now()));
    window.localStorage.setItem(`${CHANNEL_CLEAR_BARRIER_PREFIX}${uid}_${safeChatId}`, String(safe));
  } catch {}
}

export function markChatMessagesCacheInvalidated(chatId: string | number): void {
  loadedChatMetaMap.delete(toSafeFirestoreId(chatId));
}

export const CHAT_TRASH_RETENTION_DAYS = 15;
export const CHAT_TRASH_RETENTION_MS = CHAT_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface CloudChatTrashSession {
  trashId: string;
  originalChatId: string;
  title: string;
  originalTimestamp: number;
  isPinned: boolean;
  pinnedAt: number;
  messageCount: number;
  previewText: string;
  deletedAtMs: number;
  expiresAtMs: number;
  messages?: CloudChatMessage[];
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const ALLOWED_MODELS: SelectedModelId[] = ['Kevin pro', 'Prodix pro', 'Kevin 1.3 Lite'];
const ALLOWED_ACCENT_COLORS: AppearanceAccentColor[] = [
  'default',
  'blue',
  'green',
  'yellow',
  'pink',
  'orange',
  'purple',
  'white',
  'custom',
];
const LEGACY_ACCENT_ALIASES: Record<string, AppearanceAccentColor> = {
  emerald: 'default',
  violet: 'purple',
  amber: 'yellow',
  rose: 'pink',
};
const ALLOWED_FONT_STYLES: AppearanceFontStyle[] = ['sans', 'serif', 'mono', 'rounded'];
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const MAX_BATCH_OPS = 400;

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function normalizeAccentColor(value: unknown, fallback: AppearanceAccentColor): AppearanceAccentColor {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().toLowerCase();
  if (ALLOWED_ACCENT_COLORS.includes(trimmed as AppearanceAccentColor)) {
    return trimmed as AppearanceAccentColor;
  }
  if (trimmed in LEGACY_ACCENT_ALIASES) {
    return LEGACY_ACCENT_ALIASES[trimmed];
  }
  return fallback;
}

export function sanitizeHexColor(value: unknown, fallback = '#3b82f6'): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  const normalized = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (HEX_COLOR_REGEX.test(normalized)) {
    return normalized.toLowerCase();
  }
  return fallback;
}

export function normalizeAppearanceSettings(input: Partial<AppearanceSettings>): AppearanceSettings {
  const accentColor = normalizeAccentColor(input.accentColor, DEFAULT_APPEARANCE_SETTINGS.accentColor);
  const customAccentHex = sanitizeHexColor(input.customAccentHex, DEFAULT_APPEARANCE_SETTINGS.customAccentHex);
  const lightAccentColor = normalizeAccentColor(input.lightAccentColor, DEFAULT_APPEARANCE_SETTINGS.lightAccentColor);
  const darkAccentColor = normalizeAccentColor(input.darkAccentColor, DEFAULT_APPEARANCE_SETTINGS.darkAccentColor);
  const lightCustomAccentHex = sanitizeHexColor(
    input.lightCustomAccentHex ?? input.customAccentHex,
    DEFAULT_APPEARANCE_SETTINGS.lightCustomAccentHex
  );
  const darkCustomAccentHex = sanitizeHexColor(
    input.darkCustomAccentHex ?? input.customAccentHex,
    DEFAULT_APPEARANCE_SETTINGS.darkCustomAccentHex
  );
  const lightFontStyle = ALLOWED_FONT_STYLES.includes(input.lightFontStyle as AppearanceFontStyle)
    ? (input.lightFontStyle as AppearanceFontStyle)
    : DEFAULT_APPEARANCE_SETTINGS.lightFontStyle;
  const darkFontStyle = ALLOWED_FONT_STYLES.includes(input.darkFontStyle as AppearanceFontStyle)
    ? (input.darkFontStyle as AppearanceFontStyle)
    : DEFAULT_APPEARANCE_SETTINGS.darkFontStyle;

  return {
    uiFontSize: clampInt(input.uiFontSize, 11, 20, DEFAULT_APPEARANCE_SETTINGS.uiFontSize),
    codeFontSize: clampInt(input.codeFontSize, 10, 20, DEFAULT_APPEARANCE_SETTINGS.codeFontSize),
    separateLightDarkModes: input.separateLightDarkModes === true,
    appearanceContrast: clampInt(input.appearanceContrast, 0, 100, DEFAULT_APPEARANCE_SETTINGS.appearanceContrast),
    accentColor,
    customAccentHex,
    lightAccentColor,
    darkAccentColor,
    lightCustomAccentHex,
    darkCustomAccentHex,
    lightFontStyle,
    darkFontStyle,
  };
}

export function toSafeFirestoreId(raw: string | number): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned && VALID_ID_REGEX.test(cleaned) ? cleaned : `id_${Date.now()}`;
}

function sanitizeFavoritesList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim().slice(0, 128))
    .slice(0, 100);
}

export function normalizeCloudSettings(input: Partial<UserCloudSettings>): UserCloudSettings {
  const model = ALLOWED_MODELS.includes(input.selectedModel as SelectedModelId)
    ? (input.selectedModel as SelectedModelId)
    : 'Kevin pro';
  const appearance = normalizeAppearanceSettings(input);
  return {
    displayName: String(input.displayName || '').trim().slice(0, 100),
    customInstructions: String(input.customInstructions || '').slice(0, 4000),
    newsCustomInstructions: String(input.newsCustomInstructions || '').slice(0, 4000),
    theme: input.theme === 'dark' ? 'dark' : 'light',
    selectedModel: model,
    autoSend: input.autoSend !== false,
    autoCall: input.autoCall !== false,
    autoPlayYouTube: input.autoPlayYouTube !== false,
    whatsappAutoReply: Boolean(input.whatsappAutoReply),
    whatsappAutoReplyPausedUntil: Math.max(0, Number(input.whatsappAutoReplyPausedUntil) || 0),
    whatsappReplyStyle: String(input.whatsappReplyStyle || '').slice(0, 500),
    favoriteMatches: sanitizeFavoritesList(input.favoriteMatches),
    favoriteTeams: sanitizeFavoritesList(input.favoriteTeams),
    favoriteLeagues: sanitizeFavoritesList(input.favoriteLeagues),
    aiMemoryEnabled: input.aiMemoryEnabled === true,
    newsEnabled: input.newsEnabled === true,
    fastAnswers: input.fastAnswers === true,
    personalizedSuggestions: input.personalizedSuggestions !== false,
    webSearchEnabled: input.webSearchEnabled !== false,
    voiceAudioOutput: input.voiceAudioOutput === true,
    referenceRecordHistory: input.referenceRecordHistory !== false,
    ...appearance,
    forexMonitorEnabled: false,
    forexIntervalMinutes: clampForexIntervalMinutes(input.forexIntervalMinutes),
    forexWatchedPairs: normalizeForexWatchedPairs(input.forexWatchedPairs),
    forexLanguage: normalizeForexLanguage(input.forexLanguage),
    forexSeenHashes: sanitizeForexSeenHashes(input.forexSeenHashes),
    ...((() => {
      const normalizedAgent = normalizeMt5AgentCloudConfig(input.mt5AgentConfig);
      return normalizedAgent ? { mt5AgentConfig: normalizedAgent } : {};
    })()),
  };
}

// Track known Firestore documents for current session so updates use updateDoc (preserving createdAt)
let activeCacheUid: string | null = null;
let knownSettingsDocUid: string | null = null;
let lastSyncedSettingsSig: string | null = null;
let knownApiKeysDocUid: string | null = null;
let lastSyncedApiKeysSig: string | null = null;
const syncedChatSignatures = new Map<string, string>();
const syncedMessageSignatures = new Map<string, string>();
let settingsWriteChain: Promise<void> = Promise.resolve();
let settingsWriteVersionSeq = 0;
const latestQueuedSettingsWriteByUid = new Map<
  string,
  { version: number; normalized: UserCloudSettings; sig: string; force: boolean }
>();
const activePendingSettingsWritesByUid = new Map<string, number>();
let apiKeysWriteChain: Promise<void> = Promise.resolve();
const activePendingApiKeysWritesByUid = new Map<string, number>();
const chatMutationChainByUid = new Map<string, Promise<void>>();
const chatClearEpochByUid = new Map<string, number>();

export interface PendingCloudSyncSnapshot {
  pendingChats: Record<string, true>;
  pendingMessages: Record<string, true>;
  updatedAt: number;
}

const PENDING_CLOUD_SYNC_PREFIX = 'izi_pending_cloud_sync_v1_';

function readPendingSyncStorage(uid: string): PendingCloudSyncSnapshot {
  const empty: PendingCloudSyncSnapshot = { pendingChats: {}, pendingMessages: {}, updatedAt: 0 };
  if (!uid || typeof window === 'undefined' || !window.localStorage) return empty;
  try {
    const raw = window.localStorage.getItem(`${PENDING_CLOUD_SYNC_PREFIX}${uid}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PendingCloudSyncSnapshot>;
    return {
      pendingChats: parsed.pendingChats && typeof parsed.pendingChats === 'object' ? { ...parsed.pendingChats } : {},
      pendingMessages:
        parsed.pendingMessages && typeof parsed.pendingMessages === 'object' ? { ...parsed.pendingMessages } : {},
      updatedAt: Number(parsed.updatedAt || 0),
    };
  } catch {
    return empty;
  }
}

function writePendingSyncStorage(uid: string, snapshot: PendingCloudSyncSnapshot): void {
  if (!uid || typeof window === 'undefined' || !window.localStorage) return;
  try {
    const hasChats = Object.keys(snapshot.pendingChats).length > 0;
    const hasMsgs = Object.keys(snapshot.pendingMessages).length > 0;
    if (!hasChats && !hasMsgs) {
      window.localStorage.removeItem(`${PENDING_CLOUD_SYNC_PREFIX}${uid}`);
      return;
    }
    window.localStorage.setItem(`${PENDING_CLOUD_SYNC_PREFIX}${uid}`, JSON.stringify(snapshot));
  } catch {
    // Ignore localStorage quota/private mode errors
  }
}

export function getPendingCloudSyncSnapshot(uid: string | null | undefined): PendingCloudSyncSnapshot {
  if (!uid) return { pendingChats: {}, pendingMessages: {}, updatedAt: 0 };
  return readPendingSyncStorage(uid);
}

export function markChatMessagesPendingCloudSync(
  uid: string | null | undefined,
  chatId: string | number | null | undefined,
  messageIds: Array<string | number>
): void {
  if (!uid || chatId === null || chatId === undefined) return;
  const chatIdStr = toSafeFirestoreId(chatId);
  const current = readPendingSyncStorage(uid);
  current.pendingChats[chatIdStr] = true;
  for (const msgId of messageIds) {
    if (msgId === null || msgId === undefined || String(msgId).trim() === '') continue;
    const msgIdStr = toSafeFirestoreId(msgId);
    current.pendingMessages[`${chatIdStr}/${msgIdStr}`] = true;
  }
  current.updatedAt = Date.now();
  writePendingSyncStorage(uid, current);
}

export function unmarkChatMessagesPendingCloudSync(
  uid: string | null | undefined,
  chatId: string | number | null | undefined,
  messageIds: Array<string | number>
): void {
  if (!uid || chatId === null || chatId === undefined) return;
  const chatIdStr = toSafeFirestoreId(chatId);
  const current = readPendingSyncStorage(uid);
  let changed = false;
  for (const msgId of messageIds) {
    const key = `${chatIdStr}/${toSafeFirestoreId(msgId)}`;
    if (current.pendingMessages[key]) {
      delete current.pendingMessages[key];
      changed = true;
    }
  }
  if (changed) {
    current.updatedAt = Date.now();
    writePendingSyncStorage(uid, current);
  }
}

export function clearPendingCloudSyncEntries(
  uid: string | null | undefined,
  options?: { chatIds?: string[]; messageKeys?: string[]; clearAll?: boolean }
): void {
  if (!uid) return;
  if (options?.clearAll) {
    writePendingSyncStorage(uid, { pendingChats: {}, pendingMessages: {}, updatedAt: Date.now() });
    return;
  }
  const current = readPendingSyncStorage(uid);
  let changed = false;
  for (const msgKey of options?.messageKeys || []) {
    if (current.pendingMessages[msgKey]) {
      delete current.pendingMessages[msgKey];
      changed = true;
    }
  }
  for (const chatIdStr of options?.chatIds || []) {
    const stillHasPendingMsgs = Object.keys(current.pendingMessages).some((k) =>
      k.startsWith(`${chatIdStr}/`)
    );
    if (!stillHasPendingMsgs && current.pendingChats[chatIdStr]) {
      delete current.pendingChats[chatIdStr];
      changed = true;
    }
  }
  if (changed) {
    current.updatedAt = Date.now();
    writePendingSyncStorage(uid, current);
  }
}

function getChatClearEpoch(uid: string): number {
  return chatClearEpochByUid.get(uid) || 0;
}

export function bumpChatSyncEpoch(uid: string | null | undefined): number {
  if (!uid) return 0;
  const next = getChatClearEpoch(uid) + 1;
  chatClearEpochByUid.set(uid, next);
  return next;
}

function enqueueChatMutation<T>(uid: string, taskFn: () => Promise<T>): Promise<T> {
  const previous = chatMutationChainByUid.get(uid) || Promise.resolve();
  const nextTask = previous.then(taskFn, taskFn);
  const settledTail = nextTask.then(
    () => undefined,
    () => undefined
  );
  chatMutationChainByUid.set(uid, settledTail);
  void settledTail.finally(() => {
    if (chatMutationChainByUid.get(uid) === settledTail) {
      chatMutationChainByUid.delete(uid);
    }
  });
  return nextTask;
}

export function hasPendingSettingsSync(uid: string | null | undefined): boolean {
  if (!uid) return false;
  return (activePendingSettingsWritesByUid.get(uid) || 0) > 0;
}

export function hasPendingApiKeysSync(uid: string | null | undefined): boolean {
  if (!uid) return false;
  return (activePendingApiKeysWritesByUid.get(uid) || 0) > 0;
}

export function resetCloudSyncCache(): void {
  activeCacheUid = null;
  knownSettingsDocUid = null;
  lastSyncedSettingsSig = null;
  knownApiKeysDocUid = null;
  lastSyncedApiKeysSig = null;
  syncedChatSignatures.clear();
  syncedMessageSignatures.clear();
  loadedChatMetaMap.clear();
  latestQueuedSettingsWriteByUid.clear();
  activePendingSettingsWritesByUid.clear();
  activePendingApiKeysWritesByUid.clear();
  chatClearEpochByUid.clear();
  clearMemoryServiceCache();
}

function ensureCacheForUid(uid: string): void {
  if (activeCacheUid !== uid) {
    resetCloudSyncCache();
    activeCacheUid = uid;
  }
}

async function ensureAuthenticatedSettingsUser(
  expectedUid?: string | null,
  options?: { waitMs?: number; retryDelayMs?: number }
): Promise<User> {
  const normalizedExpectedUid = typeof expectedUid === 'string' ? expectedUid.trim() : '';
  if (normalizedExpectedUid && !VALID_ID_REGEX.test(normalizedExpectedUid)) {
    throw new Error('INVALID_AUTH_UID');
  }

  // Wait for Firebase Auth persistence hydration to complete before reading auth.currentUser
  const authReadyFn = (auth as { authStateReady?: () => Promise<void> }).authStateReady;
  if (typeof authReadyFn === 'function') {
    try {
      await authReadyFn.call(auth);
    } catch {
      // Fall through to currentUser retry polling
    }
  }

  const waitMs = Math.max(0, options?.waitMs ?? 1500);
  const retryDelayMs = Math.max(50, options?.retryDelayMs ?? 150);
  const deadline = Date.now() + waitMs;

  let activeUser = auth.currentUser;
  while ((!activeUser || !activeUser.uid) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    activeUser = auth.currentUser;
  }

  if (!activeUser || !activeUser.uid) {
    throw new Error('AUTH_REQUIRED');
  }
  if (!VALID_ID_REGEX.test(activeUser.uid)) {
    throw new Error('INVALID_AUTH_UID');
  }
  if (normalizedExpectedUid && activeUser.uid !== normalizedExpectedUid) {
    throw new Error('AUTH_UID_MISMATCH');
  }

  return activeUser;
}

function isAuthPermissionError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  const msg = String((error as { message?: string })?.message || '').toLowerCase();
  return (
    code === 'permission-denied' ||
    code === 'unauthenticated' ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('unauthenticated')
  );
}

export async function fetchUserSettingsFromCloud(uid: string): Promise<UserCloudSettings | null> {
  let verifiedUser: User;
  try {
    verifiedUser = await ensureAuthenticatedSettingsUser(uid, { waitMs: 4000 });
  } catch (authErr) {
    const code = String((authErr as { code?: string })?.code || '');
    const message = authErr instanceof Error ? authErr.message : String(authErr);
    console.error('[Theme/Settings Sync] fetchUserSettingsFromCloud auth failed:', { uid, code, message });
    throw authErr;
  }
  const verifiedUid = verifiedUser.uid;
  ensureCacheForUid(verifiedUid);

  const path = `userSettings/${verifiedUid}`;
  const ref = doc(db, 'userSettings', verifiedUid);
  let snap;
  try {
    await verifiedUser.getIdToken().catch(() => undefined);
    snap = await getDocFromServer(ref);
  } catch (serverErr) {
    if (isAuthPermissionError(serverErr)) {
      try {
        await verifiedUser.getIdToken(true);
        snap = await getDocFromServer(ref);
      } catch (retryErr) {
        if (isAuthPermissionError(retryErr)) {
          handleFirestoreError(retryErr, OperationType.GET, path);
        }
        try {
          snap = await getDoc(ref);
        } catch (cacheErr) {
          handleFirestoreError(isOfflineFirestoreReadError(retryErr) ? cacheErr : retryErr, OperationType.GET, path);
        }
      }
    } else {
      try {
        snap = await getDoc(ref);
      } catch (cacheErr) {
        handleFirestoreError(isOfflineFirestoreReadError(serverErr) ? cacheErr : serverErr, OperationType.GET, path);
      }
    }
  }

  if (!snap.exists()) {
    knownSettingsDocUid = null;
    lastSyncedSettingsSig = null;
    return null;
  }

  const rawData = snap.data() as Partial<UserCloudSettings>;
  const normalized = normalizeCloudSettings(rawData);
  const hasPersistedFontSizes =
    typeof rawData.uiFontSize === 'number' &&
    Number.isFinite(rawData.uiFontSize) &&
    typeof rawData.codeFontSize === 'number' &&
    Number.isFinite(rawData.codeFontSize);
  const hasPersistedTheme = rawData.theme === 'light' || rawData.theme === 'dark';

  knownSettingsDocUid = verifiedUid;
  lastSyncedSettingsSig = hasPersistedFontSizes && hasPersistedTheme ? JSON.stringify(normalized) : null;
  return normalized;
}

export async function saveUserThemeToCloud(
  uid: string,
  nextTheme: 'light' | 'dark',
  fallbackDefaults?: Partial<UserCloudSettings> & {
    permissions?: AgentPermissions;
    favorites?: FavoritesState;
  }
): Promise<void> {
  const safeTheme: 'light' | 'dark' = nextTheme === 'dark' ? 'dark' : 'light';
  let initialUser: User;
  try {
    initialUser = await ensureAuthenticatedSettingsUser(uid, { waitMs: 4000 });
  } catch (authErr) {
    const code = String((authErr as { code?: string })?.code || '');
    const message = authErr instanceof Error ? authErr.message : String(authErr);
    console.error('[Theme Sync] Auth not ready when saving theme:', { uid, theme: safeTheme, code, message });
    throw authErr;
  }
  const verifiedUid = initialUser.uid;
  ensureCacheForUid(verifiedUid);

  activePendingSettingsWritesByUid.set(
    verifiedUid,
    (activePendingSettingsWritesByUid.get(verifiedUid) || 0) + 1
  );

  const runThemeWrite = async (): Promise<void> => {
    const path = `userSettings/${verifiedUid}`;
    try {
      const activeUser = await ensureAuthenticatedSettingsUser(verifiedUid, { waitMs: 2000 });
      const activeUid = activeUser.uid;
      ensureCacheForUid(activeUid);
      await activeUser.getIdToken().catch(() => undefined);

      const ref = doc(db, 'userSettings', activeUid);
      let didForceTokenRefresh = false;

      const refreshTokenOnce = async (): Promise<boolean> => {
        if (didForceTokenRefresh) return false;
        didForceTokenRefresh = true;
        try {
          await activeUser.getIdToken(true);
          return true;
        } catch {
          return false;
        }
      };

      const buildFullPayload = (base?: Record<string, unknown> | null) => {
        const mergedDefaults: Partial<UserCloudSettings> = {
          ...(fallbackDefaults || {}),
          ...(fallbackDefaults?.permissions
            ? {
                autoSend: fallbackDefaults.permissions.autoSend,
                autoCall: fallbackDefaults.permissions.autoCall,
                autoPlayYouTube: fallbackDefaults.permissions.autoPlayYouTube,
                whatsappAutoReply: fallbackDefaults.permissions.whatsappAutoReply,
                whatsappAutoReplyPausedUntil: fallbackDefaults.permissions.whatsappAutoReplyPausedUntil,
                whatsappReplyStyle: fallbackDefaults.permissions.whatsappReplyStyle,
              }
            : {}),
          ...(fallbackDefaults?.favorites
            ? {
                favoriteMatches: fallbackDefaults.favorites.matches,
                favoriteTeams: fallbackDefaults.favorites.teams,
                favoriteLeagues: fallbackDefaults.favorites.leagues,
              }
            : {}),
          ...(base ? (base as Partial<UserCloudSettings>) : {}),
          theme: safeTheme,
        };
        return normalizeCloudSettings(mergedDefaults);
      };

      const extractValidTimestamp = (rawData: Record<string, unknown> | null | undefined): unknown | null => {
        const rawCreatedAt = rawData?.createdAt;
        if (
          rawCreatedAt &&
          typeof rawCreatedAt === 'object' &&
          typeof (rawCreatedAt as { toMillis?: unknown }).toMillis === 'function'
        ) {
          return rawCreatedAt;
        }
        return null;
      };

      const writeThemeCreate = async () => {
        const payload = buildFullPayload(null);
        await setDoc(ref, {
          userId: activeUid,
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownSettingsDocUid = activeUid;
        lastSyncedSettingsSig = null;
      };

      const writeThemeHeal = async () => {
        let serverData: Record<string, unknown> | null = null;
        try {
          const snap = await getDocFromServer(ref);
          if (snap.exists()) {
            serverData = (snap.data() as Record<string, unknown>) || null;
          }
        } catch {
          try {
            const snap = await getDoc(ref);
            if (snap.exists()) {
              serverData = (snap.data() as Record<string, unknown>) || null;
            }
          } catch {
            serverData = null;
          }
        }
        const payload = buildFullPayload(serverData);
        await setDoc(ref, {
          userId: activeUid,
          ...payload,
          createdAt: extractValidTimestamp(serverData) ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownSettingsDocUid = activeUid;
        lastSyncedSettingsSig = null;
      };

      // Always prefer partial updateDoc when doc exists so no other userSettings fields can be wiped.
      try {
        await updateDoc(ref, {
          theme: safeTheme,
          updatedAt: serverTimestamp(),
        });
        knownSettingsDocUid = activeUid;
        lastSyncedSettingsSig = null;
      } catch (updateErr: any) {
        const errCode = String(updateErr?.code || '').toLowerCase();
        const errMsg = String(updateErr?.message || '');
        if (errCode === 'not-found' || errMsg.includes('No document to update')) {
          try {
            await writeThemeCreate();
          } catch (createErr: any) {
            if (String(createErr?.code || '').toLowerCase() === 'already-exists') {
              await writeThemeHeal();
            } else {
              throw createErr;
            }
          }
        } else if (isAuthPermissionError(updateErr) || errCode === 'invalid-argument' || errCode === 'failed-precondition') {
          if (isAuthPermissionError(updateErr) && (await refreshTokenOnce())) {
            try {
              await updateDoc(ref, {
                theme: safeTheme,
                updatedAt: serverTimestamp(),
              });
              knownSettingsDocUid = activeUid;
              lastSyncedSettingsSig = null;
              return;
            } catch {
              // Fall through to canonical self-heal write preserving server fields
            }
          }
          await writeThemeHeal();
        } else {
          throw updateErr;
        }
      }
    } catch (error: any) {
      const code = String(error?.code || '');
      const message = error instanceof Error ? error.message : String(error);
      console.error('[Theme Sync] Failed to save theme to Firestore:', {
        uid: verifiedUid,
        path,
        theme: safeTheme,
        code,
        message,
      });
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      const remaining = Math.max(0, (activePendingSettingsWritesByUid.get(verifiedUid) || 1) - 1);
      if (remaining === 0) {
        activePendingSettingsWritesByUid.delete(verifiedUid);
      } else {
        activePendingSettingsWritesByUid.set(verifiedUid, remaining);
      }
    }
  };

  const task = settingsWriteChain.then(runThemeWrite, runThemeWrite);
  settingsWriteChain = task.catch(() => undefined);
  await task;
}

export async function saveUserSettingsToCloud(
  uid: string,
  settings: Partial<UserCloudSettings> & {
    permissions?: AgentPermissions;
    favorites?: FavoritesState;
  },
  options?: { force?: boolean }
): Promise<void> {
  const initialUser = await ensureAuthenticatedSettingsUser(uid, { waitMs: 1800 });
  const verifiedUid = initialUser.uid;
  ensureCacheForUid(verifiedUid);

  const partialInput: Partial<UserCloudSettings> = {
    ...settings,
    ...(settings.permissions
      ? {
          autoSend: settings.permissions.autoSend,
          autoCall: settings.permissions.autoCall,
          autoPlayYouTube: settings.permissions.autoPlayYouTube,
          whatsappAutoReply: settings.permissions.whatsappAutoReply,
          whatsappAutoReplyPausedUntil: settings.permissions.whatsappAutoReplyPausedUntil,
          whatsappReplyStyle: settings.permissions.whatsappReplyStyle,
        }
      : {}),
    ...(settings.favorites
      ? {
          favoriteMatches: settings.favorites.matches,
          favoriteTeams: settings.favorites.teams,
          favoriteLeagues: settings.favorites.leagues,
        }
      : {}),
  };

  const preNormalized = normalizeCloudSettings(partialInput);
  const preSig = JSON.stringify(preNormalized);
  if (
    !options?.force &&
    lastSyncedSettingsSig === preSig &&
    knownSettingsDocUid === verifiedUid &&
    !hasPendingSettingsSync(verifiedUid)
  ) {
    return;
  }

  const prevQueued = latestQueuedSettingsWriteByUid.get(verifiedUid);
  const myVersion = ++settingsWriteVersionSeq;
  latestQueuedSettingsWriteByUid.set(verifiedUid, {
    version: myVersion,
    normalized: preNormalized,
    sig: preSig,
    force: Boolean(options?.force) || Boolean(prevQueued?.force),
  });
  activePendingSettingsWritesByUid.set(
    verifiedUid,
    (activePendingSettingsWritesByUid.get(verifiedUid) || 0) + 1
  );

  const runWrite = async (): Promise<void> => {
    try {
      const latestQueued = latestQueuedSettingsWriteByUid.get(verifiedUid);
      if (latestQueued && latestQueued.version > myVersion) {
        // Coalesce: a newer settings payload for this user is already queued right behind us.
        return;
      }

      const activeUser = await ensureAuthenticatedSettingsUser(verifiedUid, { waitMs: 1200 });
      const activeUid = activeUser.uid;
      ensureCacheForUid(activeUid);
      await activeUser.getIdToken().catch(() => undefined);

      const targetNormalized = latestQueued ? latestQueued.normalized : preNormalized;
      const targetSig = latestQueued ? latestQueued.sig : preSig;
      const shouldForce = Boolean(options?.force) || Boolean(latestQueued?.force);

      if (!shouldForce && lastSyncedSettingsSig === targetSig && knownSettingsDocUid === activeUid) {
        return;
      }

      const ref = doc(db, 'userSettings', activeUid);
      const path = `userSettings/${activeUid}`;
      let didForceTokenRefresh = false;

      const refreshTokenOnce = async (): Promise<boolean> => {
        if (didForceTokenRefresh) return false;
        didForceTokenRefresh = true;
        try {
          await activeUser.getIdToken(true);
          return true;
        } catch {
          return false;
        }
      };

      const readExistingSnapshot = async () => {
        try {
          return await getDocFromServer(ref);
        } catch (serverErr) {
          if (isAuthPermissionError(serverErr)) {
            if (await refreshTokenOnce()) {
              return await getDocFromServer(ref);
            }
            throw serverErr;
          }
          return await getDoc(ref);
        }
      };

      let knownSnapData: Record<string, unknown> | null = null;
      if (knownSettingsDocUid !== activeUid) {
        try {
          const existingSnap = await readExistingSnapshot();
          if (existingSnap.exists()) {
            knownSettingsDocUid = activeUid;
            knownSnapData = (existingSnap.data() as Record<string, unknown>) || null;
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.GET, path);
        }
      }

      const extractValidTimestamp = (rawData: Record<string, unknown> | null | undefined): unknown | null => {
        const rawCreatedAt = rawData?.createdAt;
        if (
          rawCreatedAt &&
          typeof rawCreatedAt === 'object' &&
          typeof (rawCreatedAt as { toMillis?: unknown }).toMillis === 'function'
        ) {
          return rawCreatedAt;
        }
        return null;
      };

      const createDoc = async () => {
        await setDoc(ref, {
          userId: activeUid,
          ...targetNormalized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownSettingsDocUid = activeUid;
        lastSyncedSettingsSig = targetSig;
      };

      const setCanonicalDoc = async (cachedData?: Record<string, unknown> | null) => {
        let serverData: Record<string, unknown> | null = cachedData ?? null;
        if (!serverData || !extractValidTimestamp(serverData)) {
          const snap = await readExistingSnapshot();
          if (snap.exists()) {
            serverData = (snap.data() as Record<string, unknown>) || null;
          } else {
            serverData = null;
          }
        }
        const preservedCreatedAt = extractValidTimestamp(serverData) ?? serverTimestamp();
        await setDoc(ref, {
          userId: activeUid,
          ...targetNormalized,
          createdAt: preservedCreatedAt,
          updatedAt: serverTimestamp(),
        });
        knownSettingsDocUid = activeUid;
        lastSyncedSettingsSig = targetSig;
      };

      const updateExistingDoc = async () => {
        await updateDoc(ref, {
          ...targetNormalized,
          updatedAt: serverTimestamp(),
        });
        knownSettingsDocUid = activeUid;
        lastSyncedSettingsSig = targetSig;
      };

      if (knownSettingsDocUid === activeUid) {
        try {
          await updateExistingDoc();
        } catch (error: any) {
          const errCode = String(error?.code || '').toLowerCase();
          const errMsg = String(error?.message || '');
          if (errCode === 'not-found' || errMsg.includes('No document to update')) {
            try {
              await createDoc();
            } catch (createErr) {
              handleFirestoreError(createErr, OperationType.CREATE, path);
            }
          } else if (
            isAuthPermissionError(error) ||
            errCode === 'invalid-argument' ||
            errCode === 'failed-precondition'
          ) {
            if (isAuthPermissionError(error) && (await refreshTokenOnce())) {
              try {
                await updateExistingDoc();
                return;
              } catch {
                // Fall through to canonical overwrite below
              }
            }
            try {
              await setCanonicalDoc(knownSnapData);
            } catch (healErr) {
              handleFirestoreError(healErr, OperationType.UPDATE, path);
            }
          } else {
            handleFirestoreError(error, OperationType.UPDATE, path);
          }
        }
      } else {
        try {
          await createDoc();
        } catch (error: any) {
          const errCode = String(error?.code || '').toLowerCase();
          if (errCode === 'already-exists' || isAuthPermissionError(error)) {
            if (isAuthPermissionError(error)) {
              await refreshTokenOnce();
            }
            try {
              await setCanonicalDoc();
              return;
            } catch (healErr) {
              handleFirestoreError(healErr, OperationType.UPDATE, path);
            }
          }
          handleFirestoreError(error, OperationType.CREATE, path);
        }
      }
    } finally {
      if (latestQueuedSettingsWriteByUid.get(verifiedUid)?.version === myVersion) {
        latestQueuedSettingsWriteByUid.delete(verifiedUid);
      }
      const remaining = Math.max(0, (activePendingSettingsWritesByUid.get(verifiedUid) || 1) - 1);
      if (remaining === 0) {
        activePendingSettingsWritesByUid.delete(verifiedUid);
      } else {
        activePendingSettingsWritesByUid.set(verifiedUid, remaining);
      }
    }
  };

  const task = settingsWriteChain.then(runWrite, runWrite);
  settingsWriteChain = task.catch(() => undefined);
  await task;
}

export async function updateCloudUserDisplayName(uid: string, displayName: string): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;

  const safeName = (displayName || '').trim().slice(0, 100);
  if (!safeName) return;

  await updateProfile(auth.currentUser, { displayName: safeName }).catch(() => undefined);

  const profileRef = doc(db, 'users', uid);
  try {
    const profileSnap = await getDoc(profileRef);
    if (profileSnap.exists()) {
      await updateDoc(profileRef, {
        displayName: safeName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export function normalizeCloudApiKeysPool(pool: Partial<GeminiKeysPool>): GeminiKeysPool {
  return {
    primary: String(pool.primary || '').trim().slice(0, 256),
    backup1: String(pool.backup1 || '').trim().slice(0, 256),
    backup2: String(pool.backup2 || '').trim().slice(0, 256),
    backup3: String(pool.backup3 || '').trim().slice(0, 256),
    backup4: String(pool.backup4 || '').trim().slice(0, 256),
    backup5: String(pool.backup5 || '').trim().slice(0, 256),
    backup6: String(pool.backup6 || '').trim().slice(0, 256),
    backup7: String(pool.backup7 || '').trim().slice(0, 256),
    backup8: String(pool.backup8 || '').trim().slice(0, 256),
    backup9: String(pool.backup9 || '').trim().slice(0, 256),
  };
}

export function hasAnyApiKeys(pool: Partial<GeminiKeysPool> | null | undefined): boolean {
  if (!pool) return false;
  return Boolean(
    String(pool.primary || '').trim() ||
    String(pool.backup1 || '').trim() ||
    String(pool.backup2 || '').trim() ||
    String(pool.backup3 || '').trim() ||
    String(pool.backup4 || '').trim() ||
    String(pool.backup5 || '').trim() ||
    String(pool.backup6 || '').trim() ||
    String(pool.backup7 || '').trim() ||
    String(pool.backup8 || '').trim() ||
    String(pool.backup9 || '').trim()
  );
}

function isOfflineFirestoreReadError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  const msg = String((error as { message?: string })?.message || '').toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('offline') ||
    msg.includes('failed to get document because the client is offline') ||
    msg.includes('network')
  );
}

export async function fetchUserApiKeysFromCloud(uid: string): Promise<GeminiKeysPool | null> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return null;
  let verifiedUser: User;
  try {
    verifiedUser = await ensureAuthenticatedSettingsUser(uid, { waitMs: 4000 });
  } catch (authErr) {
    const code = String((authErr as { code?: string })?.code || '');
    const message = authErr instanceof Error ? authErr.message : String(authErr);
    console.error('[API Keys Sync] fetchUserApiKeysFromCloud auth not ready:', { uid, code, message });
    throw authErr;
  }
  const verifiedUid = verifiedUser.uid;
  ensureCacheForUid(verifiedUid);

  const path = `userApiKeys/${verifiedUid}`;
  const ref = doc(db, 'userApiKeys', verifiedUid);
  const withTimeout = <T,>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const timeoutErr = new Error(label);
        (timeoutErr as { code?: string }).code = 'deadline-exceeded';
        reject(timeoutErr);
      }, timeoutMs);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });

  let snap;
  try {
    await withTimeout(verifiedUser.getIdToken().catch(() => undefined), 3500, 'ID token fetch timed out');
    snap = await withTimeout(getDocFromServer(ref), 8000, 'userApiKeys server read timed out');
  } catch (serverErr) {
    if (isAuthPermissionError(serverErr)) {
      try {
        await withTimeout(verifiedUser.getIdToken(true), 3500, 'ID token refresh timed out');
        snap = await withTimeout(getDocFromServer(ref), 8000, 'userApiKeys server retry timed out');
      } catch (retryErr) {
        if (isAuthPermissionError(retryErr)) {
          handleFirestoreError(retryErr, OperationType.GET, path);
        }
        try {
          snap = await withTimeout(getDoc(ref), 5000, 'userApiKeys cache read timed out');
        } catch (cacheErr) {
          handleFirestoreError(isOfflineFirestoreReadError(retryErr) ? cacheErr : retryErr, OperationType.GET, path);
        }
      }
    } else if (
      isOfflineFirestoreReadError(serverErr) ||
      String((serverErr as { code?: string })?.code || '').toLowerCase() === 'deadline-exceeded'
    ) {
      try {
        snap = await withTimeout(getDoc(ref), 5000, 'userApiKeys cache read timed out');
      } catch (cacheErr) {
        handleFirestoreError(serverErr, OperationType.GET, path);
      }
    } else {
      handleFirestoreError(serverErr, OperationType.GET, path);
    }
  }

  if (!snap.exists()) {
    knownApiKeysDocUid = null;
    lastSyncedApiKeysSig = null;
    return null;
  }

  const normalized = normalizeCloudApiKeysPool(snap.data() as Partial<GeminiKeysPool>);
  knownApiKeysDocUid = verifiedUid;
  lastSyncedApiKeysSig = JSON.stringify(normalized);
  return normalized;
}

export async function saveUserApiKeysToCloud(
  uid: string,
  pool: Partial<GeminiKeysPool>,
  options?: { force?: boolean }
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) {
    throw new Error('INVALID_AUTH_UID');
  }
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('AUTH_REQUIRED');
  }
  ensureCacheForUid(uid);

  const normalized = normalizeCloudApiKeysPool(pool);
  const nextSig = JSON.stringify(normalized);
  if (
    !options?.force &&
    lastSyncedApiKeysSig === nextSig &&
    knownApiKeysDocUid === uid &&
    !hasPendingApiKeysSync(uid)
  ) {
    return;
  }

  activePendingApiKeysWritesByUid.set(uid, (activePendingApiKeysWritesByUid.get(uid) || 0) + 1);

  const runWrite = async (): Promise<void> => {
    try {
      if (!auth.currentUser || auth.currentUser.uid !== uid) {
        throw new Error('AUTH_REQUIRED');
      }
      ensureCacheForUid(uid);

      if (!options?.force && lastSyncedApiKeysSig === nextSig && knownApiKeysDocUid === uid) {
        return;
      }

      const ref = doc(db, 'userApiKeys', uid);
      const path = `userApiKeys/${uid}`;

      if (knownApiKeysDocUid !== uid) {
        try {
          const existingSnap = await getDocFromServer(ref).catch((serverErr) => {
            if (isOfflineFirestoreReadError(serverErr)) {
              return getDoc(ref);
            }
            throw serverErr;
          });
          if (existingSnap.exists()) {
            knownApiKeysDocUid = uid;
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.GET, path);
        }
      }

      const createDoc = async () => {
        await setDoc(ref, {
          userId: uid,
          ...normalized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownApiKeysDocUid = uid;
        lastSyncedApiKeysSig = nextSig;
      };

      const updateExistingDoc = async () => {
        await updateDoc(ref, {
          ...normalized,
          updatedAt: serverTimestamp(),
        });
        knownApiKeysDocUid = uid;
        lastSyncedApiKeysSig = nextSig;
      };

      if (knownApiKeysDocUid === uid) {
        try {
          await updateExistingDoc();
        } catch (error: any) {
          const errCode = String(error?.code || '');
          const errMsg = String(error?.message || '');
          if (errCode === 'not-found' || errMsg.includes('No document to update')) {
            try {
              await createDoc();
            } catch (createErr) {
              handleFirestoreError(createErr, OperationType.CREATE, path);
            }
          } else {
            handleFirestoreError(error, OperationType.UPDATE, path);
          }
        }
      } else {
        try {
          await createDoc();
        } catch (error: any) {
          const errCode = String(error?.code || '');
          const errMsg = String(error?.message || '');
          if (
            errCode === 'already-exists' ||
            errCode === 'permission-denied' ||
            errMsg.includes('Missing or insufficient permissions')
          ) {
            try {
              const serverSnap = await getDocFromServer(ref);
              if (serverSnap.exists()) {
                knownApiKeysDocUid = uid;
                await updateExistingDoc();
                return;
              }
            } catch {
              // Fall through to report original CREATE error
            }
          }
          handleFirestoreError(error, OperationType.CREATE, path);
        }
      }
    } finally {
      const remaining = Math.max(0, (activePendingApiKeysWritesByUid.get(uid) || 1) - 1);
      if (remaining === 0) {
        activePendingApiKeysWritesByUid.delete(uid);
      } else {
        activePendingApiKeysWritesByUid.set(uid, remaining);
      }
    }
  };

  const task = apiKeysWriteChain.then(runWrite, runWrite);
  apiKeysWriteChain = task.catch(() => undefined);
  await task;
}

export function serializeGeneratedArtifactForCloud(
  artifact: GeneratedDocumentArtifact
): Record<string, unknown> | null {
  if (!artifact || !artifact.id || !artifact.fileName) return null;
  const format = ['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'md'].includes(artifact.format)
    ? artifact.format
    : 'pdf';
  const count = artifact.pageOrSlideOrSheetCount ?? artifact.validation?.pageOrSlideOrSheetCount;
  const entry: Record<string, unknown> = {
    id: String(artifact.id).slice(0, 128),
    downloadToken: String(artifact.downloadToken || '').slice(0, 256),
    fileName: String(artifact.fileName).slice(0, 240),
    format,
    mimeType: String(artifact.mimeType || 'application/octet-stream').slice(0, 128),
    sizeBytes: Math.max(0, Math.round(Number(artifact.sizeBytes) || 0)),
    sizeLabel: String(artifact.sizeLabel || '').slice(0, 32),
    downloadUrl: String(artifact.downloadUrl || '').slice(0, 1000),
    title: String(artifact.title || artifact.fileName).slice(0, 240),
    templateId: String(artifact.templateId || 'business_report').slice(0, 64),
    templateName: String(artifact.templateName || 'Standard').slice(0, 120),
    operation: String(artifact.operation || 'CREATE_DOCUMENT').slice(0, 64),
    language: String(artifact.language || 'en').slice(0, 16),
    valid: Boolean(artifact.validation?.valid),
    previewSummary: String(artifact.previewSummary || '').slice(0, 1000),
    createdAt: String(artifact.createdAt || new Date().toISOString()).slice(0, 64),
  };
  if (artifact.previewUrl) entry.previewUrl = String(artifact.previewUrl).slice(0, 1000);
  if (artifact.storageProvider) entry.storageProvider = artifact.storageProvider;
  if (artifact.storagePath) entry.storagePath = String(artifact.storagePath).slice(0, 500);
  if (artifact.sha256) entry.sha256 = String(artifact.sha256).slice(0, 128);
  if (artifact.ownerUid) entry.ownerUid = String(artifact.ownerUid).slice(0, 128);
  if (artifact.chatId) entry.chatId = String(artifact.chatId).slice(0, 128);
  if (artifact.messageId) entry.messageId = String(artifact.messageId).slice(0, 128);
  if (artifact.expiresAt) entry.expiresAt = String(artifact.expiresAt).slice(0, 64);
  if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
    entry.pageOrSlideOrSheetCount = Math.round(count);
  }
  if (Array.isArray(artifact.outline) && artifact.outline.length > 0) {
    entry.outline = artifact.outline
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 30)
      .map((item) => item.trim().slice(0, 240));
  }
  return entry;
}

export function restoreGeneratedDocumentsFromCloud(raw: unknown): GeneratedDocumentArtifact[] {
  if (!Array.isArray(raw)) return [];
  const restored: GeneratedDocumentArtifact[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Record<string, unknown>;
    const id = typeof d.id === 'string' ? d.id.trim() : '';
    const fileName = typeof d.fileName === 'string' ? d.fileName.trim() : '';
    if (!id || !fileName) continue;
    const format = (['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'md'].includes(String(d.format))
      ? String(d.format)
      : 'pdf') as GeneratedDocumentArtifact['format'];
    const sizeBytes = Math.max(0, Number(d.sizeBytes) || 0);
    const count =
      typeof d.pageOrSlideOrSheetCount === 'number' && Number.isFinite(d.pageOrSlideOrSheetCount)
        ? Math.max(0, Math.round(d.pageOrSlideOrSheetCount))
        : undefined;
    const valid = Boolean(d.valid);
    restored.push({
      id,
      downloadToken: String(d.downloadToken || ''),
      fileName,
      format,
      mimeType: String(d.mimeType || 'application/octet-stream'),
      sizeBytes,
      sizeLabel: String(d.sizeLabel || ''),
      downloadUrl: String(d.downloadUrl || ''),
      ...(typeof d.previewUrl === 'string' && d.previewUrl ? { previewUrl: d.previewUrl } : {}),
      title: String(d.title || fileName),
      templateId: String(d.templateId || 'business_report') as GeneratedDocumentArtifact['templateId'],
      templateName: String(d.templateName || 'Standard'),
      operation: String(d.operation || 'CREATE_DOCUMENT') as GeneratedDocumentArtifact['operation'],
      language: String(d.language || 'en'),
      ...(count !== undefined ? { pageOrSlideOrSheetCount: count } : {}),
      validation: {
        valid,
        format,
        fileSizeBytes: sizeBytes,
        ...(count !== undefined ? { pageOrSlideOrSheetCount: count } : {}),
        errors: [],
        warnings: [],
      },
      previewSummary: String(d.previewSummary || ''),
      outline: Array.isArray(d.outline)
        ? d.outline.filter((x): x is string => typeof x === 'string')
        : [],
      createdAt: String(d.createdAt || ''),
      expiresAt: typeof d.expiresAt === 'string' && d.expiresAt ? d.expiresAt : null,
      ...(typeof d.storageProvider === 'string' && d.storageProvider
        ? { storageProvider: d.storageProvider as GeneratedDocumentArtifact['storageProvider'] }
        : {}),
      ...(typeof d.storagePath === 'string' && d.storagePath ? { storagePath: d.storagePath } : {}),
      ...(typeof d.sha256 === 'string' && d.sha256 ? { sha256: d.sha256 } : {}),
      ...(typeof d.ownerUid === 'string' && d.ownerUid ? { ownerUid: d.ownerUid } : {}),
      ...(typeof d.chatId === 'string' && d.chatId ? { chatId: d.chatId } : {}),
      ...(typeof d.messageId === 'string' && d.messageId ? { messageId: d.messageId } : {}),
    });
  }
  return restored;
}

export function mergeGeneratedArtifacts(
  primary: GeneratedDocumentArtifact[] | undefined,
  secondary: GeneratedDocumentArtifact[] | undefined
): GeneratedDocumentArtifact[] {
  const byId = new Map<string, GeneratedDocumentArtifact>();
  const addOrMerge = (item: GeneratedDocumentArtifact | undefined) => {
    if (!item || !item.id) return;
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      return;
    }
    byId.set(item.id, {
      ...item,
      ...prev,
      downloadToken: prev.downloadToken || item.downloadToken,
      downloadUrl: prev.downloadUrl || item.downloadUrl,
      previewUrl: prev.previewUrl || item.previewUrl,
      storageProvider: prev.storageProvider || item.storageProvider,
      storagePath: prev.storagePath || item.storagePath,
      sha256: prev.sha256 || item.sha256,
      ownerUid: prev.ownerUid || item.ownerUid,
      chatId: prev.chatId || item.chatId,
      messageId: prev.messageId || item.messageId,
      pageOrSlideOrSheetCount: prev.pageOrSlideOrSheetCount ?? item.pageOrSlideOrSheetCount,
      outline: prev.outline && prev.outline.length > 0 ? prev.outline : item.outline,
      previewSummary: prev.previewSummary || item.previewSummary,
    });
  };
  for (const item of primary || []) addOrMerge(item);
  for (const item of secondary || []) addOrMerge(item);
  return Array.from(byId.values()).slice(0, 10);
}

export function buildMessageCloudFields(msg: CloudChatMessage, orderIndex: number) {
  const sender: 'user' | 'kevin' = msg.sender === 'user' ? 'user' : 'kevin';
  const status: 'sent' | 'delivered' | 'read' =
    msg.status === 'sent' || msg.status === 'delivered' ? msg.status : 'read';
  const text = String(msg.text || '').slice(0, 50000);
  const timestamp = String(msg.timestamp || '').slice(0, 64);

  const optionalFields: Record<string, unknown> = {};
  if (
    typeof msg.image === 'string' &&
    msg.image.trim() &&
    !msg.image.startsWith('data:') &&
    !msg.image.startsWith('blob:')
  ) {
    optionalFields.imageUrl = msg.image.trim().slice(0, 2000);
  }

  if (msg.document && msg.document.name) {
    optionalFields.docName = String(msg.document.name).slice(0, 200);
    if (msg.document.type) optionalFields.docType = String(msg.document.type).slice(0, 32);
    if (msg.document.size) optionalFields.docSize = String(msg.document.size).slice(0, 32);
    if (msg.document.title) optionalFields.docTitle = String(msg.document.title).slice(0, 200);
    if (msg.document.format) optionalFields.docFormat = String(msg.document.format).slice(0, 16);
  }

  if (Array.isArray(msg.sources) && msg.sources.length > 0) {
    const validSources = msg.sources.filter((s) => s && typeof s.url === 'string' && s.url.trim()).slice(0, 25);
    if (validSources.length > 0) {
      optionalFields.sourceUrls = validSources.map((s) => s.url.trim().slice(0, 1000));
      optionalFields.sourceTitles = validSources.map((s) =>
        String(s.title || s.url).trim().slice(0, 300)
      );
    }
  }

  const artifacts = getMessageGeneratedDocuments(msg)
    .slice(0, 10)
    .map(serializeGeneratedArtifactForCloud)
    .filter((a): a is Record<string, unknown> => Boolean(a));
  if (artifacts.length > 0) {
    optionalFields.generatedDocuments = artifacts;
  }

  return {
    sender,
    text,
    timestamp,
    orderIndex: Math.max(0, orderIndex),
    status,
    optionalFields,
  };
}

function isMissingIndexError(err: unknown): boolean {
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || '').toLowerCase();
  return code === 'failed-precondition' || msg.includes('requires an index');
}

function hydrateMessageDocWithRegistry(
  chatIdStr: string,
  mDocId: string,
  m: Record<string, any>,
  fallbackOrderIndex: number,
  registryDocsByChatAndMsg?: Map<string, GeneratedDocumentArtifact[]>,
  registryDocsByMsgOnly?: Map<string, GeneratedDocumentArtifact[]>
): CloudChatMessage {
  const msgId = String(m.messageId || mDocId);
  const safeMsgId = toSafeFirestoreId(msgId);
  const sender: 'user' | 'kevin' = m.sender === 'user' ? 'user' : 'kevin';
  const status: 'sent' | 'delivered' | 'read' =
    m.status === 'sent' || m.status === 'delivered' ? m.status : 'read';
  const rawOrder = Number(m.orderIndex);
  const orderIndex = Number.isFinite(rawOrder) && rawOrder >= 0 ? Math.floor(rawOrder) : fallbackOrderIndex;

  const restoredMsg: CloudChatMessage = {
    id: msgId,
    text: String(m.text || ''),
    sender,
    timestamp: String(m.timestamp || ''),
    status,
    orderIndex,
  };

  if (typeof m.imageUrl === 'string' && m.imageUrl) {
    restoredMsg.image = m.imageUrl;
  }
  if (typeof m.docName === 'string' && m.docName) {
    restoredMsg.document = {
      type: (m.docType as any) || 'pdf',
      name: m.docName,
      size: String(m.docSize || ''),
      title: typeof m.docTitle === 'string' ? m.docTitle : undefined,
      format: (m.docFormat as any) || undefined,
    };
  }
  if (Array.isArray(m.sourceUrls) && m.sourceUrls.length > 0) {
    const titles = Array.isArray(m.sourceTitles) ? m.sourceTitles : [];
    restoredMsg.sources = m.sourceUrls.map((url: string, sIdx: number) => ({
      url: String(url),
      title: String(titles[sIdx] || url),
    }));
  }
  const docsOnMessage = restoreGeneratedDocumentsFromCloud(m.generatedDocuments);
  if (docsOnMessage.length > 0) {
    restoredMsg.generatedDocument = docsOnMessage[0];
    restoredMsg.generatedDocuments = docsOnMessage;
  }

  const built = buildMessageCloudFields(restoredMsg, orderIndex);
  syncedMessageSignatures.set(`${chatIdStr}/${safeMsgId}`, JSON.stringify(built));

  if (registryDocsByChatAndMsg || registryDocsByMsgOnly) {
    const registryMatches = [
      ...(registryDocsByChatAndMsg?.get(`${chatIdStr}/${safeMsgId}`) || []),
      ...(registryDocsByMsgOnly?.get(safeMsgId) || []),
    ];
    if (registryMatches.length > 0) {
      const mergedDocs = mergeGeneratedArtifacts(docsOnMessage, registryMatches);
      if (mergedDocs.length > 0) {
        restoredMsg.generatedDocument = mergedDocs[0];
        restoredMsg.generatedDocuments = mergedDocs;
      }
    }
  }

  return restoredMsg;
}

export async function fetchUserChatsFromCloud(
  uid: string,
  options?: { limitCount?: number }
): Promise<CloudChatSession[]> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return [];
  ensureCacheForUid(uid);

  const safeLimit = Math.min(50, Math.max(10, Math.floor(options?.limitCount || MAX_CHATS_METADATA_LIMIT)));
  let chatsSnap;
  if (!chatTimestampIndexUnavailable) {
    try {
      const orderedQ = query(
        collection(db, 'chats'),
        where('userId', '==', uid),
        orderBy('timestamp', 'desc'),
        limit(safeLimit)
      );
      chatsSnap = await getDocs(orderedQ);
    } catch (error) {
      if (isMissingIndexError(error)) {
        chatTimestampIndexUnavailable = true;
      } else {
        handleFirestoreError(error, OperationType.LIST, 'chats');
      }
    }
  }

  if (!chatsSnap) {
    const fallbackQ = query(collection(db, 'chats'), where('userId', '==', uid), limit(safeLimit));
    try {
      chatsSnap = await getDocs(fallbackQ);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'chats');
    }
  }

  const sessions: CloudChatSession[] = chatsSnap.docs.map((chatDoc): CloudChatSession => {
    const cData = chatDoc.data() as {
      chatId?: string;
      title?: string;
      timestamp?: number;
      isNewsChannel?: boolean;
      isForexChannel?: boolean;
      isPinned?: boolean;
      pinnedAt?: number;
    };
    const chatIdStr = chatDoc.id;
    const numericId = Number(cData.chatId || chatIdStr);
    const sessionId = Number.isFinite(numericId) && numericId > 0 ? numericId : Date.now();
    const title = String(cData.title || 'New Chat');
    const timestamp = Number(cData.timestamp || sessionId);
    const isNewsChannel = Boolean(cData.isNewsChannel);
    const isForexChannel = Boolean(cData.isForexChannel);
    const isPinned = Boolean(cData.isPinned);
    const pinnedAt = isPinned ? Math.max(0, Number(cData.pinnedAt || 0)) : 0;

    syncedChatSignatures.set(
      chatIdStr,
      JSON.stringify({
        title: title.slice(0, 200),
        timestamp: Math.max(0, timestamp),
        isNewsChannel,
        isForexChannel,
        isPinned,
        pinnedAt,
      })
    );

    const barrierMs = getChannelClearedBarrierMs(uid, chatIdStr);
    const isClearedChannel = barrierMs > 0 && timestamp <= barrierMs;
    if (isClearedChannel) {
      loadedChatMetaMap.set(chatIdStr, {
        loaded: true,
        hasMore: false,
        oldestOrderIndex: null,
        highestOrderIndex: -1,
        loadedAtMs: Date.now(),
        chatTimestamp: timestamp,
      });
    }

    // Metadata-only on boot/refresh: messages are lazy-loaded when the user opens a specific chat
    return {
      id: sessionId,
      title,
      messages: [],
      timestamp,
      messagesLoaded: isClearedChannel ? true : false,
      hasMoreOlderMessages: false,
      ...(isNewsChannel ? { isNewsChannel: true } : {}),
      ...(isForexChannel ? { isForexChannel: true } : {}),
      ...(isPinned ? { isPinned: true, pinnedAt } : {}),
    };
  });

  return sessions.sort((a, b) => (b.timestamp || b.id) - (a.timestamp || a.id));
}

export interface FetchChatMessagesResult {
  messages: CloudChatMessage[];
  hasMore: boolean;
  oldestOrderIndex: number | null;
  highestOrderIndex: number;
  fromCache: boolean;
}

export async function fetchChatMessagesFromCloud(
  uid: string,
  chatId: string | number,
  options?: {
    limitCount?: number;
    beforeOrderIndex?: number | null;
    forceRefresh?: boolean;
    chatTimestamp?: number;
    includeGeneratedDocsRegistry?: boolean;
  }
): Promise<FetchChatMessagesResult> {
  if (!uid || !VALID_ID_REGEX.test(uid)) {
    return { messages: [], hasMore: false, oldestOrderIndex: null, highestOrderIndex: -1, fromCache: true };
  }
  ensureCacheForUid(uid);

  const chatIdStr = toSafeFirestoreId(chatId);
  const limitCount = Math.min(60, Math.max(10, Math.floor(options?.limitCount || DEFAULT_MESSAGES_PAGE_SIZE)));
  const isPaginatingOlder =
    typeof options?.beforeOrderIndex === 'number' && Number.isFinite(options.beforeOrderIndex);
  const remoteTs = Math.max(0, Number(options?.chatTimestamp || 0));

  // Respect permanent clear barrier for News/Forex channels so refreshes do ZERO extra reads
  const barrierMs = getChannelClearedBarrierMs(uid, chatIdStr);
  if (barrierMs > 0 && remoteTs > 0 && remoteTs <= barrierMs && !isPaginatingOlder) {
    loadedChatMetaMap.set(chatIdStr, {
      loaded: true,
      hasMore: false,
      oldestOrderIndex: null,
      highestOrderIndex: -1,
      loadedAtMs: Date.now(),
      chatTimestamp: remoteTs,
    });
    return { messages: [], hasMore: false, oldestOrderIndex: null, highestOrderIndex: -1, fromCache: true };
  }

  const cachedMeta = loadedChatMetaMap.get(chatIdStr);
  if (
    !isPaginatingOlder &&
    !options?.forceRefresh &&
    cachedMeta?.loaded &&
    (remoteTs === 0 || remoteTs <= cachedMeta.chatTimestamp)
  ) {
    return {
      messages: [],
      hasMore: cachedMeta.hasMore,
      oldestOrderIndex: cachedMeta.oldestOrderIndex,
      highestOrderIndex: cachedMeta.highestOrderIndex,
      fromCache: true,
    };
  }

  const msgsPath = `chats/${chatIdStr}/messages`;
  let docsRaw: Array<{ id: string; data: () => Record<string, any> }> = [];
  let hasMore = false;

  if (!messageOrderIndexUnavailable) {
    try {
      const qConstraints: any[] = [
        where('userId', '==', uid),
        orderBy('orderIndex', 'desc'),
      ];
      if (isPaginatingOlder) {
        qConstraints.push(startAfter(Math.floor(options!.beforeOrderIndex!)));
      }
      qConstraints.push(limit(limitCount + 1));
      const msgsQ = query(collection(db, 'chats', chatIdStr, 'messages'), ...qConstraints);
      const snap = await getDocs(msgsQ);
      hasMore = snap.docs.length > limitCount;
      docsRaw = (hasMore ? snap.docs.slice(0, limitCount) : snap.docs) as any;
    } catch (error) {
      if (isMissingIndexError(error)) {
        messageOrderIndexUnavailable = true;
      } else {
        handleFirestoreError(error, OperationType.LIST, msgsPath);
      }
    }
  }

  if (messageOrderIndexUnavailable) {
    try {
      // Bounded fallback when composite index (userId + orderIndex desc) isn't created yet
      const fallbackQ = query(collection(db, 'chats', chatIdStr, 'messages'), where('userId', '==', uid), limit(150));
      const snap = await getDocs(fallbackQ);
      const sortedAll = [...snap.docs].sort((a, b) => {
        const orderA = Number((a.data() as any)?.orderIndex ?? 0);
        const orderB = Number((b.data() as any)?.orderIndex ?? 0);
        return orderA - orderB;
      });
      const filtered = isPaginatingOlder
        ? sortedAll.filter((d) => Number((d.data() as any)?.orderIndex ?? 0) < options!.beforeOrderIndex!)
        : sortedAll;
      hasMore = filtered.length > limitCount;
      docsRaw = (hasMore ? filtered.slice(filtered.length - limitCount) : filtered) as any;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, msgsPath);
    }
  }

  let registryDocsByChatAndMsg: Map<string, GeneratedDocumentArtifact[]> | undefined;
  let registryDocsByMsgOnly: Map<string, GeneratedDocumentArtifact[]> | undefined;
  if (options?.includeGeneratedDocsRegistry) {
    const userGeneratedDocs = await fetchUserGeneratedDocumentsFromCloud(uid).catch(
      () => [] as GeneratedDocumentArtifact[]
    );
    registryDocsByChatAndMsg = new Map();
    registryDocsByMsgOnly = new Map();
    for (const genDoc of userGeneratedDocs) {
      const safeMsgId = genDoc.messageId ? toSafeFirestoreId(genDoc.messageId) : '';
      const safeChatId = genDoc.chatId ? toSafeFirestoreId(genDoc.chatId) : '';
      if (safeChatId && safeMsgId) {
        const key = `${safeChatId}/${safeMsgId}`;
        registryDocsByChatAndMsg.set(key, [...(registryDocsByChatAndMsg.get(key) || []), genDoc]);
      } else if (safeMsgId) {
        registryDocsByMsgOnly.set(safeMsgId, [...(registryDocsByMsgOnly.get(safeMsgId) || []), genDoc]);
      }
    }
  }

  // Sort chronologically ascending by orderIndex for UI display
  const sortedAsc = [...docsRaw].sort((a, b) => {
    const orderA = Number((a.data() as any)?.orderIndex ?? 0);
    const orderB = Number((b.data() as any)?.orderIndex ?? 0);
    return orderA - orderB;
  });

  const messages: CloudChatMessage[] = sortedAsc.map((mDoc, idx) =>
    hydrateMessageDocWithRegistry(
      chatIdStr,
      mDoc.id,
      mDoc.data() as Record<string, any>,
      idx,
      registryDocsByChatAndMsg,
      registryDocsByMsgOnly
    )
  );

  const oldestOrderIndex =
    messages.length > 0
      ? messages.reduce((min, m) => Math.min(min, Number(m.orderIndex ?? 0)), Number(messages[0].orderIndex ?? 0))
      : cachedMeta?.oldestOrderIndex ?? null;
  const highestOrderIndex = Math.max(
    cachedMeta?.highestOrderIndex ?? -1,
    messages.reduce((max, m) => Math.max(max, Number(m.orderIndex ?? 0)), -1)
  );

  loadedChatMetaMap.set(chatIdStr, {
    loaded: true,
    hasMore,
    oldestOrderIndex,
    highestOrderIndex,
    loadedAtMs: Date.now(),
    chatTimestamp: Math.max(remoteTs, cachedMeta?.chatTimestamp || 0),
  });

  return {
    messages,
    hasMore,
    oldestOrderIndex,
    highestOrderIndex,
    fromCache: false,
  };
}

export function mergeCloudAndLocalChatSessions(
  uid: string,
  cloudChats: CloudChatSession[],
  localSessions: CloudChatSession[],
  options?: {
    includeUnsyncedLocalSessions?: boolean;
    pendingOverride?: PendingCloudSyncSnapshot;
  }
): { mergedSessions: CloudChatSession[]; hasPendingLocalChanges: boolean } {
  const pending = options?.pendingOverride || getPendingCloudSyncSnapshot(uid);
  const includeUnsynced = Boolean(options?.includeUnsyncedLocalSessions);
  const localByChatId = new Map<string, CloudChatSession>();
  for (const local of localSessions) {
    localByChatId.set(toSafeFirestoreId(local.id), local);
  }

  let hasPendingLocalChanges = false;
  const mergedSessions: CloudChatSession[] = [];
  const handledChatIds = new Set<string>();

  for (const cloudChat of cloudChats) {
    const chatIdStr = toSafeFirestoreId(cloudChat.id);
    handledChatIds.add(chatIdStr);
    const localChat = localByChatId.get(chatIdStr);
    if (!localChat) {
      mergedSessions.push(cloudChat);
      continue;
    }

    const barrierMs = getChannelClearedBarrierMs(uid, chatIdStr);
    const isClearedByBarrier = barrierMs > 0 && (cloudChat.timestamp || 0) <= barrierMs;

    // If cloud chat is metadata-only (messages not fetched on boot/refresh), keep cached local messages intact
    // unless a permanent clear barrier explicitly wiped this channel.
    if (cloudChat.messagesLoaded === false) {
      const preservedLocalMessages = isClearedByBarrier
        ? []
        : Array.isArray(localChat.messages)
          ? localChat.messages
          : [];
      const isChatPending = Boolean(pending.pendingChats[chatIdStr]);
      const useLocalTitle =
        isChatPending &&
        localChat.title &&
        localChat.title !== 'New Chat' &&
        cloudChat.title === 'New Chat';

      mergedSessions.push({
        ...cloudChat,
        title: useLocalTitle ? localChat.title : cloudChat.title,
        timestamp: Math.max(cloudChat.timestamp || 0, isChatPending ? localChat.timestamp || 0 : 0),
        messages: preservedLocalMessages,
        messagesLoaded: isClearedByBarrier ? true : Boolean(localChat.messagesLoaded),
        hasMoreOlderMessages: Boolean(localChat.hasMoreOlderMessages),
        oldestOrderIndex: localChat.oldestOrderIndex,
        highestOrderIndex: localChat.highestOrderIndex,
      });
      continue;
    }

    const localMsgs = Array.isArray(localChat.messages) ? localChat.messages : [];
    const localMsgById = new Map<string, CloudChatMessage>();
    for (const lm of localMsgs) {
      localMsgById.set(toSafeFirestoreId(lm.id), lm);
    }

    const seenMsgIds = new Set<string>();
    const mergedMessages: CloudChatMessage[] = cloudChat.messages.map((cloudMsg) => {
      const msgIdStr = toSafeFirestoreId(cloudMsg.id);
      seenMsgIds.add(msgIdStr);
      const localMsg = localMsgById.get(msgIdStr);
      if (!localMsg) return cloudMsg;

      const cloudDocs = getMessageGeneratedDocuments(cloudMsg);
      const localDocs = getMessageGeneratedDocuments(localMsg);
      const isMsgPending = Boolean(pending.pendingMessages[`${chatIdStr}/${msgIdStr}`]);
      const combinedDocs = mergeGeneratedArtifacts(
        isMsgPending ? localDocs : cloudDocs,
        isMsgPending ? cloudDocs : localDocs
      );

      if (isMsgPending && localMsg.text && localMsg.text !== cloudMsg.text) {
        hasPendingLocalChanges = true;
      } else if (combinedDocs.length > cloudDocs.length) {
        hasPendingLocalChanges = true;
      }

      const preferredText = isMsgPending && localMsg.text ? localMsg.text : cloudMsg.text;
      const mergedMsg: CloudChatMessage = {
        ...cloudMsg,
        text: preferredText,
      };
      if (combinedDocs.length > 0) {
        mergedMsg.generatedDocument = combinedDocs[0];
        mergedMsg.generatedDocuments = combinedDocs;
      }
      return mergedMsg;
    });

    for (const localMsg of localMsgs) {
      const msgIdStr = toSafeFirestoreId(localMsg.id);
      if (seenMsgIds.has(msgIdStr)) continue;
      const isMsgPending = Boolean(pending.pendingMessages[`${chatIdStr}/${msgIdStr}`]);
      if (!isClearedByBarrier && (isMsgPending || includeUnsynced)) {
        mergedMessages.push(localMsg);
        seenMsgIds.add(msgIdStr);
        hasPendingLocalChanges = true;
      }
    }

    const isChatPending = Boolean(pending.pendingChats[chatIdStr]);
    const useLocalTitle =
      isChatPending &&
      localChat.title &&
      localChat.title !== 'New Chat' &&
      cloudChat.title === 'New Chat';

    mergedSessions.push({
      ...cloudChat,
      title: useLocalTitle ? localChat.title : cloudChat.title,
      timestamp: Math.max(cloudChat.timestamp || 0, isChatPending ? localChat.timestamp || 0 : 0),
      messages: mergedMessages,
      messagesLoaded: true,
      hasMoreOlderMessages: Boolean(cloudChat.hasMoreOlderMessages ?? localChat.hasMoreOlderMessages),
      oldestOrderIndex: cloudChat.oldestOrderIndex ?? localChat.oldestOrderIndex,
      highestOrderIndex: Math.max(
        cloudChat.highestOrderIndex ?? -1,
        localChat.highestOrderIndex ?? -1
      ),
    });
  }

  for (const localChat of localSessions) {
    const chatIdStr = toSafeFirestoreId(localChat.id);
    if (handledChatIds.has(chatIdStr)) continue;
    const isChatPending = Boolean(pending.pendingChats[chatIdStr]);
    const hasPendingMsg = (localChat.messages || []).some((m) =>
      Boolean(pending.pendingMessages[`${chatIdStr}/${toSafeFirestoreId(m.id)}`])
    );

    if (
      (localChat.messages.length === 0 && !localChat.isPinned) ||
      isChatPending ||
      hasPendingMsg ||
      (includeUnsynced && localChat.messages.length > 0)
    ) {
      mergedSessions.push(localChat);
      if (localChat.messages.length > 0 || localChat.isPinned) {
        hasPendingLocalChanges = true;
      }
    }
  }

  mergedSessions.sort((a, b) => (b.timestamp || b.id) - (a.timestamp || a.id));
  return { mergedSessions, hasPendingLocalChanges };
}

interface PendingBatchOp {
  type: 'set' | 'update' | 'delete';
  ref: DocumentReference;
  data?: Record<string, unknown>;
  createData?: Record<string, unknown>;
  updateData?: Record<string, unknown>;
  isParentChat?: boolean;
  onSuccess?: () => void;
}

async function resolveAndCommitSingleWriteOp(op: PendingBatchOp): Promise<void> {
  if (op.type === 'delete') {
    await deleteDoc(op.ref);
    op.onSuccess?.();
    return;
  }

  const executePrimary = async () => {
    if (op.type === 'set' && op.data) {
      await setDoc(op.ref, op.data);
    } else if (op.type === 'update' && op.data) {
      await updateDoc(op.ref, op.data);
    }
  };

  try {
    await executePrimary();
    op.onSuccess?.();
  } catch (err: any) {
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || '').toLowerCase();
    const isConflict =
      code === 'permission-denied' ||
      code === 'already-exists' ||
      code === 'not-found' ||
      msg.includes('no document to update') ||
      msg.includes('missing or insufficient permissions');
    if (!isConflict || (!op.updateData && !op.createData)) {
      throw err;
    }

    const snap = await getDocFromServer(op.ref).catch(() => getDoc(op.ref));
    if (snap.exists() && op.updateData) {
      await updateDoc(op.ref, op.updateData);
      op.onSuccess?.();
      return;
    }
    if (!snap.exists() && op.createData) {
      await setDoc(op.ref, op.createData);
      op.onSuccess?.();
      return;
    }
    throw err;
  }
}

async function commitBatchedOps(ops: PendingBatchOp[], opType: OperationType, path: string): Promise<void> {
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of chunk) {
      if (op.type === 'set' && op.data) {
        batch.set(op.ref, op.data);
      } else if (op.type === 'update' && op.data) {
        batch.update(op.ref, op.data);
      } else if (op.type === 'delete') {
        batch.delete(op.ref);
      }
    }
    try {
      await batch.commit();
      for (const op of chunk) {
        op.onSuccess?.();
      }
    } catch (error) {
      const parentOps = chunk.filter((op) => op.isParentChat);
      const otherOps = chunk.filter((op) => !op.isParentChat);
      let firstError: unknown = null;
      let anySucceeded = false;

      for (const op of parentOps) {
        try {
          await resolveAndCommitSingleWriteOp(op);
          anySucceeded = true;
        } catch (singleErr) {
          if (!firstError) firstError = singleErr;
        }
      }

      const settled = await Promise.allSettled(
        otherOps.map((op) => resolveAndCommitSingleWriteOp(op))
      );
      for (const res of settled) {
        if (res.status === 'fulfilled') {
          anySucceeded = true;
        } else if (!firstError) {
          firstError = res.reason;
        }
      }

      if (firstError && !anySucceeded) {
        handleFirestoreError(firstError || error, opType, path);
      } else if (firstError) {
        console.warn(`Partial resilient commit warning at ${path}:`, firstError);
      }
    }
  }
}

async function commitDeletesResilient(
  ops: PendingBatchOp[],
  opType: OperationType,
  path: string
): Promise<void> {
  let firstError: unknown = null;
  let anySucceeded = false;

  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.delete(op.ref);
    }
    try {
      await batch.commit();
      anySucceeded = true;
      for (const op of chunk) {
        op.onSuccess?.();
      }
    } catch {
      // Fallback to individual deletes so a single already-missing or problematic doc never blocks clearing the rest
      const results = await Promise.allSettled(
        chunk.map(async (op) => {
          try {
            await deleteDoc(op.ref);
            op.onSuccess?.();
          } catch (singleErr: any) {
            const code = String(singleErr?.code || '').toLowerCase();
            if (code === 'not-found') {
              op.onSuccess?.();
              return;
            }
            throw singleErr;
          }
        })
      );
      for (const res of results) {
        if (res.status === 'fulfilled') {
          anySucceeded = true;
        } else if (!firstError) {
          firstError = res.reason;
        }
      }
    }
  }

  if (firstError && !anySucceeded) {
    handleFirestoreError(firstError, opType, path);
  } else if (firstError) {
    console.warn(`Partial delete warning at ${path}:`, firstError);
  }
}

function buildOpsForChatSessions(
  uid: string,
  sessions: CloudChatSession[],
  committedChatIds: string[],
  committedMsgKeys: string[]
): PendingBatchOp[] {
  const ops: PendingBatchOp[] = [];

  for (const session of sessions) {
    const chatIdStr = toSafeFirestoreId(session.id);
    const isKnownChat = syncedChatSignatures.has(chatIdStr);

    // Avoid storing untouched empty "New Chat" drafts in Firestore until the user sends a message
    if (!isKnownChat && session.messages.length === 0 && !session.isPinned) {
      continue;
    }

    const safeTitle = String(session.title || 'New Chat').slice(0, 200);
    const safeTimestamp = Math.max(0, Number(session.timestamp || session.id) || Date.now());
    const isNewsChannel = Boolean(session.isNewsChannel);
    const isForexChannel = Boolean(session.isForexChannel);
    const isPinned = Boolean(session.isPinned);
    const safePinnedAt = isPinned ? Math.max(0, Number(session.pinnedAt) || safeTimestamp) : 0;
    const chatSig = JSON.stringify({
      title: safeTitle,
      timestamp: safeTimestamp,
      isNewsChannel,
      isForexChannel,
      isPinned,
      pinnedAt: safePinnedAt,
    });
    const chatRef = doc(db, 'chats', chatIdStr);
    const chatCreateData: Record<string, unknown> = {
      chatId: chatIdStr,
      userId: uid,
      title: safeTitle,
      timestamp: safeTimestamp,
      isNewsChannel,
      ...(isForexChannel ? { isForexChannel: true } : {}),
      isPinned,
      pinnedAt: safePinnedAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const chatUpdateData: Record<string, unknown> = {
      title: safeTitle,
      timestamp: safeTimestamp,
      isNewsChannel,
      ...(isForexChannel ? { isForexChannel: true } : {}),
      isPinned,
      pinnedAt: safePinnedAt,
      updatedAt: serverTimestamp(),
    };

    if (!isKnownChat) {
      ops.push({
        type: 'set',
        ref: chatRef,
        data: chatCreateData,
        createData: chatCreateData,
        updateData: chatUpdateData,
        isParentChat: true,
        onSuccess: () => {
          syncedChatSignatures.set(chatIdStr, chatSig);
          committedChatIds.push(chatIdStr);
        },
      });
    } else if (syncedChatSignatures.get(chatIdStr) !== chatSig) {
      ops.push({
        type: 'update',
        ref: chatRef,
        data: chatUpdateData,
        createData: chatCreateData,
        updateData: chatUpdateData,
        isParentChat: true,
        onSuccess: () => {
          syncedChatSignatures.set(chatIdStr, chatSig);
          committedChatIds.push(chatIdStr);
        },
      });
    }

    // Never overwrite/re-index messages for a metadata-only session whose messages haven't been loaded yet
    if (session.messagesLoaded === false) {
      continue;
    }

    let nextOrderCursor = Math.max(
      session.highestOrderIndex ?? -1,
      session.messages.reduce((max, m) => Math.max(max, typeof m.orderIndex === 'number' ? m.orderIndex : -1), -1),
      loadedChatMetaMap.get(chatIdStr)?.highestOrderIndex ?? -1
    );

    for (let idx = 0; idx < session.messages.length; idx++) {
      const msg = session.messages[idx];
      const msgIdStr = toSafeFirestoreId(msg.id);
      const cacheKey = `${chatIdStr}/${msgIdStr}`;
      const effectiveOrderIndex =
        typeof msg.orderIndex === 'number' && Number.isFinite(msg.orderIndex) && msg.orderIndex >= 0
          ? Math.floor(msg.orderIndex)
          : session.hasMoreOlderMessages
            ? ++nextOrderCursor
            : idx;
      const built = buildMessageCloudFields(msg, effectiveOrderIndex);
      const msgSig = JSON.stringify(built);

      if (syncedMessageSignatures.get(cacheKey) === msgSig) {
        committedMsgKeys.push(cacheKey);
        committedChatIds.push(chatIdStr);
        continue;
      }

      const msgRef = doc(db, 'chats', chatIdStr, 'messages', msgIdStr);
      const isKnownMsg = syncedMessageSignatures.has(cacheKey);
      const msgCreateData: Record<string, unknown> = {
        messageId: msgIdStr,
        chatId: chatIdStr,
        userId: uid,
        sender: built.sender,
        text: built.text,
        timestamp: built.timestamp,
        orderIndex: built.orderIndex,
        status: built.status,
        ...built.optionalFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const msgUpdateData: Record<string, unknown> = {
        text: built.text,
        status: built.status,
        timestamp: built.timestamp,
        orderIndex: built.orderIndex,
        ...built.optionalFields,
        updatedAt: serverTimestamp(),
      };

      if (!isKnownMsg) {
        ops.push({
          type: 'set',
          ref: msgRef,
          data: msgCreateData,
          createData: msgCreateData,
          updateData: msgUpdateData,
          onSuccess: () => {
            syncedMessageSignatures.set(cacheKey, msgSig);
            committedMsgKeys.push(cacheKey);
            committedChatIds.push(chatIdStr);
          },
        });
      } else {
        ops.push({
          type: 'update',
          ref: msgRef,
          data: msgUpdateData,
          createData: msgCreateData,
          updateData: msgUpdateData,
          onSuccess: () => {
            syncedMessageSignatures.set(cacheKey, msgSig);
            committedMsgKeys.push(cacheKey);
            committedChatIds.push(chatIdStr);
          },
        });
      }
    }
  }

  return ops;
}

export async function syncChatSessionsToCloud(
  uid: string,
  sessions: CloudChatSession[]
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const capturedEpoch = getChatClearEpoch(uid);

  const nonSystemSessions = sessions.filter((s) => !s.isNewsChannel && !s.isForexChannel);
  const hasAnyActiveMessages = nonSystemSessions.some((s) => Array.isArray(s.messages) && s.messages.length > 0);
  if (nonSystemSessions.length <= 1 && !hasAnyActiveMessages) {
    return;
  }

  await enqueueChatMutation(uid, async () => {
    if (!auth.currentUser || auth.currentUser.uid !== uid) return;
    if (capturedEpoch !== getChatClearEpoch(uid)) return;
    ensureCacheForUid(uid);

    const committedChatIds: string[] = [];
    const committedMsgKeys: string[] = [];
    const ops = buildOpsForChatSessions(uid, sessions, committedChatIds, committedMsgKeys);

    if (ops.length > 0) {
      if (capturedEpoch !== getChatClearEpoch(uid)) return;
      await commitBatchedOps(ops, OperationType.WRITE, 'chats');
    }
    if (committedChatIds.length > 0 || committedMsgKeys.length > 0) {
      clearPendingCloudSyncEntries(uid, {
        chatIds: Array.from(new Set(committedChatIds)),
        messageKeys: Array.from(new Set(committedMsgKeys)),
      });
    }
  });
}

export async function syncSingleChatSessionToCloudNow(
  uid: string,
  session: CloudChatSession
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  if (!session || (session.messages.length === 0 && !session.isPinned)) return;
  const capturedEpoch = getChatClearEpoch(uid);

  await enqueueChatMutation(uid, async () => {
    if (!auth.currentUser || auth.currentUser.uid !== uid) return;
    if (capturedEpoch !== getChatClearEpoch(uid)) return;
    ensureCacheForUid(uid);

    const committedChatIds: string[] = [];
    const committedMsgKeys: string[] = [];
    const ops = buildOpsForChatSessions(uid, [session], committedChatIds, committedMsgKeys);

    if (ops.length > 0) {
      if (capturedEpoch !== getChatClearEpoch(uid)) return;
      await commitBatchedOps(ops, OperationType.WRITE, `chats/${toSafeFirestoreId(session.id)}`);
    }
    if (committedChatIds.length > 0 || committedMsgKeys.length > 0) {
      clearPendingCloudSyncEntries(uid, {
        chatIds: Array.from(new Set(committedChatIds)),
        messageKeys: Array.from(new Set(committedMsgKeys)),
      });
    }
  });
}

function mapCloudMessageDoc(
  mDocId: string,
  m: Record<string, any>
): CloudChatMessage {
  const msgId = String(m.messageId || mDocId);
  const sender: 'user' | 'kevin' = m.sender === 'user' ? 'user' : 'kevin';
  const status: 'sent' | 'delivered' | 'read' =
    m.status === 'sent' || m.status === 'delivered' ? m.status : 'read';

  const restoredMsg: CloudChatMessage = {
    id: msgId,
    text: String(m.text || ''),
    sender,
    timestamp: String(m.timestamp || ''),
    status,
  };

  if (typeof m.imageUrl === 'string' && m.imageUrl) {
    restoredMsg.image = m.imageUrl;
  }
  if (typeof m.docName === 'string' && m.docName) {
    restoredMsg.document = {
      type: (m.docType as any) || 'pdf',
      name: m.docName,
      size: String(m.docSize || ''),
      title: typeof m.docTitle === 'string' ? m.docTitle : undefined,
      format: (m.docFormat as any) || undefined,
    };
  }
  if (Array.isArray(m.sourceUrls) && m.sourceUrls.length > 0) {
    const titles = Array.isArray(m.sourceTitles) ? m.sourceTitles : [];
    restoredMsg.sources = m.sourceUrls.map((url: string, sIdx: number) => ({
      url: String(url),
      title: String(titles[sIdx] || url),
    }));
  }
  const restoredDocs = restoreGeneratedDocumentsFromCloud(m.generatedDocuments);
  if (restoredDocs.length > 0) {
    restoredMsg.generatedDocument = restoredDocs[0];
    restoredMsg.generatedDocuments = restoredDocs;
  }

  return restoredMsg;
}

export async function archiveChatSessionsToTrashInCloud(
  uid: string,
  sessionsToArchive: CloudChatSession[]
): Promise<CloudChatTrashSession[]> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return [];
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];
  ensureCacheForUid(uid);

  const nonEmptySessions = sessionsToArchive.filter(
    (s) => !s.isNewsChannel && !s.isForexChannel && Array.isArray(s.messages) && s.messages.length > 0
  );
  if (nonEmptySessions.length === 0) return [];

  const baseNow = Date.now();
  const parentOps: PendingBatchOp[] = [];
  const messageOps: PendingBatchOp[] = [];
  const createdTrashSummaries: CloudChatTrashSession[] = [];

  nonEmptySessions.forEach((session, sIdx) => {
    const deletedAtMs = baseNow + sIdx;
    const expiresAtMs = deletedAtMs + CHAT_TRASH_RETENTION_MS;
    const originalChatId = toSafeFirestoreId(session.id);
    const trashId = toSafeFirestoreId(`trash_${originalChatId}_${deletedAtMs}_${sIdx}`);
    const safeTitle = String(session.title || 'Chat').trim().slice(0, 200) || 'Chat';
    const originalTimestamp = Math.max(0, Number(session.timestamp || session.id) || deletedAtMs);
    const isPinned = Boolean(session.isPinned);
    const pinnedAt = isPinned ? Math.max(0, Number(session.pinnedAt) || originalTimestamp) : 0;

    const lastMsgWithText = [...session.messages]
      .reverse()
      .find((m) => typeof m.text === 'string' && m.text.trim().length > 0);
    const previewText = String(lastMsgWithText?.text || session.messages[0]?.text || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 290);

    const trashRef = doc(db, 'users', uid, 'chatTrash', trashId);
    parentOps.push({
      type: 'set',
      ref: trashRef,
      data: {
        trashId,
        originalChatId,
        userId: uid,
        title: safeTitle,
        originalTimestamp,
        isPinned,
        pinnedAt,
        messageCount: session.messages.length,
        previewText,
        deletedAtMs,
        expiresAtMs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });

    const usedMsgIds = new Set<string>();
    session.messages.forEach((msg, mIdx) => {
      let msgIdStr = toSafeFirestoreId(msg.id || `msg_${mIdx}`);
      if (usedMsgIds.has(msgIdStr)) {
        msgIdStr = toSafeFirestoreId(`${msgIdStr}_${mIdx}`);
      }
      usedMsgIds.add(msgIdStr);

      const built = buildMessageCloudFields(msg, mIdx);
      const msgRef = doc(db, 'users', uid, 'chatTrash', trashId, 'messages', msgIdStr);
      messageOps.push({
        type: 'set',
        ref: msgRef,
        data: {
          messageId: msgIdStr,
          trashId,
          userId: uid,
          sender: built.sender,
          text: built.text,
          timestamp: built.timestamp,
          orderIndex: built.orderIndex,
          status: built.status,
          ...built.optionalFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    });

    createdTrashSummaries.push({
      trashId,
      originalChatId,
      title: safeTitle,
      originalTimestamp,
      isPinned,
      pinnedAt,
      messageCount: session.messages.length,
      previewText,
      deletedAtMs,
      expiresAtMs,
    });
  });

  if (parentOps.length > 0) {
    await commitBatchedOps(parentOps, OperationType.CREATE, `users/${uid}/chatTrash`);
  }
  if (messageOps.length > 0) {
    await commitBatchedOps(messageOps, OperationType.CREATE, `users/${uid}/chatTrash/messages`);
  }

  return createdTrashSummaries;
}

export async function permanentlyDeleteTrashItemsFromCloud(
  uid: string,
  trashIds: string[]
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const cleanIds = Array.from(
    new Set(trashIds.map((id) => toSafeFirestoreId(id)).filter((id) => Boolean(id)))
  );
  if (cleanIds.length === 0) return;

  const msgDeleteOps: PendingBatchOp[] = [];
  const parentDeleteOps: PendingBatchOp[] = [];

  const msgSnaps = await Promise.all(
    cleanIds.map(async (trashId) => {
      const msgsPath = `users/${uid}/chatTrash/${trashId}/messages`;
      const msgsQ = query(collection(db, 'users', uid, 'chatTrash', trashId, 'messages'), where('userId', '==', uid));
      try {
        const snap = await getDocs(msgsQ);
        return { trashId, docs: snap.docs };
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, msgsPath);
      }
    })
  );

  for (const { trashId, docs } of msgSnaps) {
    for (const mDoc of docs) {
      msgDeleteOps.push({
        type: 'delete',
        ref: mDoc.ref,
      });
    }
    parentDeleteOps.push({
      type: 'delete',
      ref: doc(db, 'users', uid, 'chatTrash', trashId),
    });
  }

  // Delete child message docs BEFORE parent trash docs (rules call get() on parent trash doc)
  if (msgDeleteOps.length > 0) {
    await commitDeletesResilient(msgDeleteOps, OperationType.DELETE, `users/${uid}/chatTrash/messages`);
  }
  if (parentDeleteOps.length > 0) {
    await commitDeletesResilient(parentDeleteOps, OperationType.DELETE, `users/${uid}/chatTrash`);
  }
}

export async function fetchUserChatTrashFromCloud(uid: string): Promise<CloudChatTrashSession[]> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return [];
  ensureCacheForUid(uid);

  const trashQ = query(
    collection(db, 'users', uid, 'chatTrash'),
    where('userId', '==', uid),
    limit(150)
  );
  let trashSnap;
  try {
    trashSnap = await getDocs(trashQ);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/chatTrash`);
  }

  const now = Date.now();
  const expiredIds: string[] = [];
  const activeItems: CloudChatTrashSession[] = [];

  for (const tDoc of trashSnap.docs) {
    const d = tDoc.data() as Record<string, any>;
    const deletedAtMs = Math.max(0, Number(d.deletedAtMs || 0));
    const expiresAtMs = Math.max(deletedAtMs, Number(d.expiresAtMs || deletedAtMs + CHAT_TRASH_RETENTION_MS));
    if (expiresAtMs <= now) {
      expiredIds.push(tDoc.id);
      continue;
    }
    activeItems.push({
      trashId: String(d.trashId || tDoc.id),
      originalChatId: String(d.originalChatId || ''),
      title: String(d.title || 'Chat'),
      originalTimestamp: Math.max(0, Number(d.originalTimestamp || 0)),
      isPinned: Boolean(d.isPinned),
      pinnedAt: Math.max(0, Number(d.pinnedAt || 0)),
      messageCount: Math.max(0, Number(d.messageCount || 0)),
      previewText: String(d.previewText || ''),
      deletedAtMs,
      expiresAtMs,
    });
  }

  if (expiredIds.length > 0) {
    void permanentlyDeleteTrashItemsFromCloud(uid, expiredIds).catch((err) => {
      console.warn('Auto-purge expired chat trash warning:', err);
    });
  }

  return activeItems.sort((a, b) => b.deletedAtMs - a.deletedAtMs);
}

export function subscribeToUserChatTrashInCloud(
  uid: string,
  onUpdate: (items: CloudChatTrashSession[]) => void
): () => void {
  if (!uid || !VALID_ID_REGEX.test(uid)) return () => {};
  ensureCacheForUid(uid);

  const path = `users/${uid}/chatTrash`;
  const trashQ = query(collection(db, 'users', uid, 'chatTrash'), where('userId', '==', uid), limit(150));

  return onSnapshot(
    trashQ,
    (snap) => {
      const now = Date.now();
      const items: CloudChatTrashSession[] = [];
      for (const tDoc of snap.docs) {
        const d = tDoc.data() as Record<string, any>;
        const deletedAtMs = Math.max(0, Number(d.deletedAtMs || 0));
        const expiresAtMs = Math.max(deletedAtMs, Number(d.expiresAtMs || deletedAtMs + CHAT_TRASH_RETENTION_MS));
        if (expiresAtMs <= now) continue;
        items.push({
          trashId: String(d.trashId || tDoc.id),
          originalChatId: String(d.originalChatId || ''),
          title: String(d.title || 'Chat'),
          originalTimestamp: Math.max(0, Number(d.originalTimestamp || 0)),
          isPinned: Boolean(d.isPinned),
          pinnedAt: Math.max(0, Number(d.pinnedAt || 0)),
          messageCount: Math.max(0, Number(d.messageCount || 0)),
          previewText: String(d.previewText || ''),
          deletedAtMs,
          expiresAtMs,
        });
      }
      onUpdate(items.sort((a, b) => b.deletedAtMs - a.deletedAtMs));
    },
    (error) => {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrappedErr) {
        console.warn('Chat trash listener error:', wrappedErr);
      }
    }
  );
}

export async function emptyUserChatTrashInCloud(uid: string): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;

  const trashQ = query(collection(db, 'users', uid, 'chatTrash'), where('userId', '==', uid));
  let trashSnap;
  try {
    trashSnap = await getDocs(trashQ);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/chatTrash`);
  }

  const trashIds = trashSnap.docs.map((d) => d.id);
  if (trashIds.length > 0) {
    await permanentlyDeleteTrashItemsFromCloud(uid, trashIds);
  }
}

export async function restoreChatFromTrashInCloud(
  uid: string,
  trashId: string
): Promise<CloudChatSession | null> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return null;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return null;
  ensureCacheForUid(uid);

  const safeTrashId = toSafeFirestoreId(trashId);
  const trashRef = doc(db, 'users', uid, 'chatTrash', safeTrashId);
  let trashSnap;
  try {
    trashSnap = await getDoc(trashRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}/chatTrash/${safeTrashId}`);
  }
  if (!trashSnap.exists()) return null;

  const tData = trashSnap.data() as Record<string, any>;
  const msgsQ = query(
    collection(db, 'users', uid, 'chatTrash', safeTrashId, 'messages'),
    where('userId', '==', uid)
  );
  let msgsSnap;
  try {
    msgsSnap = await getDocs(msgsQ);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}/chatTrash/${safeTrashId}/messages`);
  }

  const sortedMsgDocs = [...msgsSnap.docs].sort((a, b) => {
    const orderA = Number((a.data() as any)?.orderIndex ?? 0);
    const orderB = Number((b.data() as any)?.orderIndex ?? 0);
    return orderA - orderB;
  });

  const restoredMessages: CloudChatMessage[] = sortedMsgDocs.map((mDoc) =>
    mapCloudMessageDoc(mDoc.id, mDoc.data() as Record<string, any>)
  );

  // Use original numeric chat ID if still free in /chats, otherwise assign a fresh numeric ID
  const rawNumericOriginal = Number(tData.originalChatId);
  let restoredNumericId =
    Number.isFinite(rawNumericOriginal) && rawNumericOriginal > 0
      ? rawNumericOriginal
      : Date.now();
  let restoredChatIdStr = toSafeFirestoreId(restoredNumericId);

  try {
    const existingChatSnap = await getDoc(doc(db, 'chats', restoredChatIdStr));
    if (existingChatSnap.exists()) {
      restoredNumericId = Date.now();
      restoredChatIdStr = toSafeFirestoreId(restoredNumericId);
    }
  } catch {
    restoredNumericId = Date.now();
    restoredChatIdStr = toSafeFirestoreId(restoredNumericId);
  }

  const restoredSession: CloudChatSession = {
    id: restoredNumericId,
    title: String(tData.title || 'Chat').slice(0, 200),
    messages: restoredMessages,
    timestamp: Math.max(0, Number(tData.originalTimestamp || restoredNumericId) || Date.now()),
    ...(tData.isPinned ? { isPinned: true, pinnedAt: Math.max(0, Number(tData.pinnedAt || 0)) } : {}),
  };

  await syncChatSessionsToCloud(uid, [restoredSession]);
  await permanentlyDeleteTrashItemsFromCloud(uid, [safeTrashId]);

  return restoredSession;
}

export async function deleteChatSessionFromCloud(
  uid: string,
  chatId: string | number,
  options?: { sessionSnapshot?: CloudChatSession; moveToTrash?: boolean }
): Promise<CloudChatTrashSession[]> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return [];
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];

  return enqueueChatMutation(uid, async () => {
    if (!auth.currentUser || auth.currentUser.uid !== uid) return [];
    ensureCacheForUid(uid);

    const chatIdStr = toSafeFirestoreId(chatId);
    const chatRef = doc(db, 'chats', chatIdStr);

    let chatSnap;
    try {
      chatSnap = await getDoc(chatRef);
    } catch {
      chatSnap = null;
    }

    let msgsDocs: Array<{ id: string; ref: DocumentReference; data: () => Record<string, any> }> = [];
    const msgsQ = query(collection(db, 'chats', chatIdStr, 'messages'), where('userId', '==', uid));
    try {
      const msgsSnap = await getDocs(msgsQ);
      msgsDocs = msgsSnap.docs as any;
    } catch (error) {
      if (chatSnap?.exists()) {
        handleFirestoreError(error, OperationType.LIST, `chats/${chatIdStr}/messages`);
      }
    }

    let archivedTrash: CloudChatTrashSession[] = [];
    if (options?.moveToTrash !== false) {
      const cloudMsgs: CloudChatMessage[] = [...msgsDocs]
        .sort((a, b) => Number(a.data()?.orderIndex ?? 0) - Number(b.data()?.orderIndex ?? 0))
        .map((mDoc) => mapCloudMessageDoc(mDoc.id, mDoc.data()));

      const snapSession = options?.sessionSnapshot;
      const candidateMessages =
        snapSession && snapSession.messages.length >= cloudMsgs.length ? snapSession.messages : cloudMsgs;

      if (candidateMessages.length > 0 && !snapSession?.isNewsChannel && !snapSession?.isForexChannel) {
        const cData = (chatSnap?.exists() ? chatSnap.data() : {}) as Record<string, any>;
        if (!cData.isNewsChannel && !cData.isForexChannel) {
          const archiveSession: CloudChatSession = {
            id: snapSession?.id ?? (Number(chatId) || Date.now()),
            title: snapSession?.title || String(cData.title || 'Chat'),
            messages: candidateMessages,
            timestamp: snapSession?.timestamp || Number(cData.timestamp || Date.now()),
            isPinned: snapSession?.isPinned ?? Boolean(cData.isPinned),
            pinnedAt: snapSession?.pinnedAt ?? Number(cData.pinnedAt || 0),
          };
          archivedTrash = await archiveChatSessionsToTrashInCloud(uid, [archiveSession]);
        }
      }
    }

    if (msgsDocs.length > 0) {
      const msgOps: PendingBatchOp[] = msgsDocs.map((mDoc) => ({
        type: 'delete',
        ref: mDoc.ref,
        onSuccess: () => syncedMessageSignatures.delete(`${chatIdStr}/${mDoc.id}`),
      }));
      await commitDeletesResilient(msgOps, OperationType.DELETE, `chats/${chatIdStr}/messages`);
    }

    if (chatSnap?.exists()) {
      await commitDeletesResilient(
        [
          {
            type: 'delete',
            ref: chatRef,
            onSuccess: () => syncedChatSignatures.delete(chatIdStr),
          },
        ],
        OperationType.DELETE,
        `chats/${chatIdStr}`
      );
    } else {
      syncedChatSignatures.delete(chatIdStr);
    }

    for (const key of Array.from(syncedMessageSignatures.keys())) {
      if (key.startsWith(`${chatIdStr}/`)) {
        syncedMessageSignatures.delete(key);
      }
    }
    const pendingSnap = readPendingSyncStorage(uid);
    const keysToClear = Object.keys(pendingSnap.pendingMessages).filter((k) =>
      k.startsWith(`${chatIdStr}/`)
    );
    clearPendingCloudSyncEntries(uid, {
      chatIds: [chatIdStr],
      messageKeys: keysToClear,
    });

    return archivedTrash;
  });
}

export async function permanentlyClearChannelInCloud(
  uid: string,
  channelId: string | number,
  options?: { title?: string; isNewsChannel?: boolean; isForexChannel?: boolean }
): Promise<{ deletedCount: number; clearedAtMs: number }> {
  const clearedAtMs = Date.now();
  setChannelClearedBarrierMs(uid, channelId, clearedAtMs);

  if (!uid || !VALID_ID_REGEX.test(uid)) return { deletedCount: 0, clearedAtMs };
  if (!auth.currentUser || auth.currentUser.uid !== uid) return { deletedCount: 0, clearedAtMs };

  return enqueueChatMutation(uid, async () => {
    if (!auth.currentUser || auth.currentUser.uid !== uid) return { deletedCount: 0, clearedAtMs };
    ensureCacheForUid(uid);

    const chatIdStr = toSafeFirestoreId(channelId);
    const chatRef = doc(db, 'chats', chatIdStr);
    const msgsCol = collection(db, 'chats', chatIdStr, 'messages');

    // Step 1: Delete ALL message docs under chats/{channelId}/messages in chunked batches (<= 400)
    // BEFORE updating the parent chats/{channelId} doc so firestore.rules ownership get() passes cleanly.
    let deletedCount = 0;
    const MAX_LOOP_ITERATIONS = 50; // Safety ceiling: up to 20,000 messages
    for (let iter = 0; iter < MAX_LOOP_ITERATIONS; iter++) {
      const batchQ = query(msgsCol, where('userId', '==', uid), limit(MAX_BATCH_OPS));
      let snap;
      try {
        snap = await getDocs(batchQ);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `chats/${chatIdStr}/messages`);
      }
      if (!snap || snap.empty) break;

      const msgOps: PendingBatchOp[] = snap.docs.map((mDoc) => ({
        type: 'delete',
        ref: mDoc.ref,
        onSuccess: () => syncedMessageSignatures.delete(`${chatIdStr}/${mDoc.id}`),
      }));
      await commitDeletesResilient(msgOps, OperationType.DELETE, `chats/${chatIdStr}/messages`);
      deletedCount += snap.docs.length;
      if (snap.docs.length < MAX_BATCH_OPS) break;
    }

    // Step 2: Update parent channel doc (keep channel record in Firestore with fresh cleared timestamp)
    const safeTitle = String(options?.title || (options?.isNewsChannel ? 'Amakuru ya Izi AI' : 'Forex Market Updates')).slice(0, 200);
    const isNewsChannel = Boolean(options?.isNewsChannel);
    const isForexChannel = Boolean(options?.isForexChannel);
    try {
      const chatSnap = await getDoc(chatRef);
      if (chatSnap.exists()) {
        const updatePayload: Record<string, unknown> = {
          title: safeTitle,
          timestamp: clearedAtMs,
          isNewsChannel,
          ...(isForexChannel ? { isForexChannel: true } : {}),
          isPinned: false,
          pinnedAt: 0,
          updatedAt: serverTimestamp(),
        };
        await updateDoc(chatRef, updatePayload);
        syncedChatSignatures.set(
          chatIdStr,
          JSON.stringify({
            title: safeTitle,
            timestamp: clearedAtMs,
            isNewsChannel,
            isForexChannel,
            isPinned: false,
            pinnedAt: 0,
          })
        );
      } else {
        syncedChatSignatures.delete(chatIdStr);
      }
    } catch (err) {
      console.warn(`Channel parent doc update warning after clear (${chatIdStr}):`, err);
    }

    // Step 3: Clear local caches, signatures, pending entries & record clear barrier
    for (const key of Array.from(syncedMessageSignatures.keys())) {
      if (key.startsWith(`${chatIdStr}/`)) {
        syncedMessageSignatures.delete(key);
      }
    }
    const pendingSnap = readPendingSyncStorage(uid);
    const keysToClear = Object.keys(pendingSnap.pendingMessages).filter((k) =>
      k.startsWith(`${chatIdStr}/`)
    );
    clearPendingCloudSyncEntries(uid, {
      chatIds: [chatIdStr],
      messageKeys: keysToClear,
    });
    setChannelClearedBarrierMs(uid, chatIdStr, clearedAtMs);
    loadedChatMetaMap.set(chatIdStr, {
      loaded: true,
      hasMore: false,
      oldestOrderIndex: null,
      highestOrderIndex: -1,
      loadedAtMs: Date.now(),
      chatTimestamp: clearedAtMs,
    });

    return { deletedCount, clearedAtMs };
  });
}

export async function clearAllUserChatsInCloud(
  uid: string,
  options?: { localSessions?: CloudChatSession[]; moveToTrash?: boolean; clearTrashToo?: boolean }
): Promise<CloudChatTrashSession[]> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return [];
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];

  bumpChatSyncEpoch(uid);

  return enqueueChatMutation(uid, async () => {
    const clearPromise = (async () => {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return [];
      ensureCacheForUid(uid);

      const SYSTEM_CHANNEL_IDS = new Set(['1000000001', '1000000002']);

      const chatsQuery = query(collection(db, 'chats'), where('userId', '==', uid));
      let chatsSnap;
      try {
        chatsSnap = await getDocs(chatsQuery);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, 'chats');
      }

      const nonSystemChatMap = new Map<
        string,
        { ref: DocumentReference; data: Record<string, any> | null }
      >();

      for (const cDoc of chatsSnap.docs) {
        const cData = cDoc.data() as { isNewsChannel?: boolean; isForexChannel?: boolean; userId?: string };
        if (cData.isNewsChannel || cData.isForexChannel || SYSTEM_CHANNEL_IDS.has(cDoc.id)) {
          continue;
        }
        if (cData.userId && cData.userId !== uid) continue;
        nonSystemChatMap.set(cDoc.id, { ref: cDoc.ref, data: cData as Record<string, any> });
      }

      for (const local of options?.localSessions || []) {
        if (local.isNewsChannel || local.isForexChannel) continue;
        const chatIdStr = toSafeFirestoreId(local.id);
        if (SYSTEM_CHANNEL_IDS.has(chatIdStr) || nonSystemChatMap.has(chatIdStr)) continue;
        const ref = doc(db, 'chats', chatIdStr);
        try {
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const cData = snap.data() as Record<string, any>;
            if (!cData.isNewsChannel && !cData.isForexChannel && (!cData.userId || cData.userId === uid)) {
              nonSystemChatMap.set(chatIdStr, { ref, data: cData });
            }
          }
        } catch {
          // ignore
        }
      }

      const entries = Array.from(nonSystemChatMap.entries());
      const allMsgDeleteOps: PendingBatchOp[] = [];
      const chatDeleteOps: PendingBatchOp[] = [];

      // Process in safe chunks of 10 chats to avoid memory or Firestore batch limits
      const CHUNK_SIZE = 10;
      for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
        const chatChunk = entries.slice(i, i + CHUNK_SIZE);
        const chunkResults = await Promise.all(
          chatChunk.map(async ([chatIdStr, entry]) => {
            const msgsQ = query(collection(db, 'chats', chatIdStr, 'messages'), where('userId', '==', uid));
            let msgDocs: any[] = [];
            try {
              const msgsSnap = await getDocs(msgsQ);
              msgDocs = msgsSnap.docs;
            } catch (err) {
              console.warn(`Unable to list messages for chat ${chatIdStr} during clear:`, err);
            }
            return { ref: entry.ref, chatIdStr, msgDocs };
          })
        );

        for (const { ref, chatIdStr, msgDocs } of chunkResults) {
          for (const mDoc of msgDocs) {
            allMsgDeleteOps.push({
              type: 'delete',
              ref: mDoc.ref,
              onSuccess: () => syncedMessageSignatures.delete(`${chatIdStr}/${mDoc.id}`),
            });
          }
          chatDeleteOps.push({
            type: 'delete',
            ref,
            onSuccess: () => syncedChatSignatures.delete(chatIdStr),
          });
        }
      }

      if (allMsgDeleteOps.length > 0) {
        await commitDeletesResilient(allMsgDeleteOps, OperationType.DELETE, 'chats/messages');
      }
      if (chatDeleteOps.length > 0) {
        await commitDeletesResilient(chatDeleteOps, OperationType.DELETE, 'chats');
      }

      for (const chatIdStr of Array.from(syncedChatSignatures.keys())) {
        if (!SYSTEM_CHANNEL_IDS.has(chatIdStr)) {
          syncedChatSignatures.delete(chatIdStr);
        }
      }
      for (const key of Array.from(syncedMessageSignatures.keys())) {
        const chatIdPrefix = key.split('/')[0];
        if (!SYSTEM_CHANNEL_IDS.has(chatIdPrefix)) {
          syncedMessageSignatures.delete(key);
        }
      }
      clearPendingCloudSyncEntries(uid, { clearAll: true });

      return [];
    })();

    const timeoutPromise = new Promise<any>((_, reject) =>
      setTimeout(() => reject(new Error('CLEAR_TIMEOUT')), 10000)
    );

    try {
      return await Promise.race([clearPromise, timeoutPromise]);
    } catch (err) {
      console.warn('Clear all chats timed out or failed, forcing local state reset:', err);
      return [];
    }
  });
}

export function subscribeToUserSettingsInCloud(
  uid: string,
  onUpdate: (settings: UserCloudSettings) => void
): () => void {
  if (!uid || !VALID_ID_REGEX.test(uid)) return () => {};
  ensureCacheForUid(uid);

  const path = `userSettings/${uid}`;
  const ref = doc(db, 'userSettings', uid);

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      if (snap.metadata.fromCache && knownSettingsDocUid !== uid) return;
      if (hasPendingSettingsSync(uid)) return;
      const rawData = snap.data() as Partial<UserCloudSettings>;
      const normalized = normalizeCloudSettings(rawData);
      const hasPersistedFontSizes =
        typeof rawData.uiFontSize === 'number' &&
        Number.isFinite(rawData.uiFontSize) &&
        typeof rawData.codeFontSize === 'number' &&
        Number.isFinite(rawData.codeFontSize);
      const hasPersistedTheme = rawData.theme === 'light' || rawData.theme === 'dark';
      const nextSig = JSON.stringify(normalized);
      if (knownSettingsDocUid === uid && lastSyncedSettingsSig === nextSig) {
        return;
      }
      knownSettingsDocUid = uid;
      lastSyncedSettingsSig = hasPersistedFontSizes && hasPersistedTheme ? nextSig : null;
      onUpdate(normalized);
    },
    (error) => {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrappedErr) {
        console.warn('Settings real-time listener error:', wrappedErr);
      }
    }
  );
}

export function subscribeToUserApiKeysInCloud(
  uid: string,
  onUpdate: (pool: GeminiKeysPool) => void
): () => void {
  if (!uid || !VALID_ID_REGEX.test(uid)) return () => {};
  ensureCacheForUid(uid);

  const path = `userApiKeys/${uid}`;
  const ref = doc(db, 'userApiKeys', uid);

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      if (hasPendingApiKeysSync(uid)) return;
      const normalized = normalizeCloudApiKeysPool(snap.data() as Partial<GeminiKeysPool>);
      const nextSig = JSON.stringify(normalized);
      if (knownApiKeysDocUid === uid && lastSyncedApiKeysSig === nextSig) {
        return;
      }
      knownApiKeysDocUid = uid;
      lastSyncedApiKeysSig = nextSig;
      onUpdate(normalized);
    },
    (error) => {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrappedErr) {
        console.warn('API keys real-time listener error:', wrappedErr);
      }
    }
  );
}

export function subscribeToUserChatsInCloud(
  uid: string,
  onRemoteChange: () => void
): () => void {
  if (!uid || !VALID_ID_REGEX.test(uid)) return () => {};
  ensureCacheForUid(uid);

  const chatsQ = !chatTimestampIndexUnavailable
    ? query(
        collection(db, 'chats'),
        where('userId', '==', uid),
        orderBy('timestamp', 'desc'),
        limit(MAX_CHATS_METADATA_LIMIT)
      )
    : query(collection(db, 'chats'), where('userId', '==', uid), limit(MAX_CHATS_METADATA_LIMIT));
  let isInitialSnapshot = true;

  return onSnapshot(
    chatsQ,
    (snap) => {
      if (isInitialSnapshot) {
        isInitialSnapshot = false;
        return;
      }
      if (snap.metadata.hasPendingWrites) return;
      const changes = snap.docChanges();
      if (changes.length === 0) return;

      const hasDiff = changes.some((change) => {
        if (change.type === 'removed') {
          return syncedChatSignatures.has(change.doc.id);
        }
        const cData = change.doc.data() as {
          title?: string;
          timestamp?: number;
          isNewsChannel?: boolean;
          isForexChannel?: boolean;
          isPinned?: boolean;
          pinnedAt?: number;
        };
        const title = String(cData.title || 'New Chat').slice(0, 200);
        const timestamp = Math.max(0, Number(cData.timestamp || change.doc.id) || 0);
        const isNewsChannel = Boolean(cData.isNewsChannel);
        const isForexChannel = Boolean(cData.isForexChannel);
        const isPinned = Boolean(cData.isPinned);
        const pinnedAt = isPinned ? Math.max(0, Number(cData.pinnedAt || 0)) : 0;
        const sig = JSON.stringify({ title, timestamp, isNewsChannel, isForexChannel, isPinned, pinnedAt });
        return syncedChatSignatures.get(change.doc.id) !== sig;
      });

      if (hasDiff) {
        onRemoteChange();
      }
    },
    (error) => {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      if (isMissingIndexError(error)) {
        chatTimestampIndexUnavailable = true;
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, 'chats');
      } catch (wrappedErr) {
        console.warn('Chats real-time listener error:', wrappedErr);
      }
    }
  );
}

