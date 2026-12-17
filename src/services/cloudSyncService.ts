import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  DocumentReference,
} from 'firebase/firestore';
import { updateProfile } from 'firebase/auth';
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

export async function fetchUserSettingsFromCloud(uid: string): Promise<UserCloudSettings | null> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return null;
  ensureCacheForUid(uid);

  const path = `userSettings/${uid}`;
  const ref = doc(db, 'userSettings', uid);
  let snap;
  try {
    snap = await getDocFromServer(ref);
  } catch (serverErr) {
    const code = String((serverErr as { code?: string })?.code || '').toLowerCase();
    if (code === 'permission-denied') {
      handleFirestoreError(serverErr, OperationType.GET, path);
    }
    try {
      snap = await getDoc(ref);
    } catch (cacheErr) {
      handleFirestoreError(isOfflineFirestoreReadError(serverErr) ? cacheErr : serverErr, OperationType.GET, path);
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

  knownSettingsDocUid = uid;
  lastSyncedSettingsSig = hasPersistedFontSizes ? JSON.stringify(normalized) : null;
  return normalized;
}

export async function saveUserSettingsToCloud(
  uid: string,
  settings: Partial<UserCloudSettings> & {
    permissions?: AgentPermissions;
    favorites?: FavoritesState;
  },
  options?: { force?: boolean }
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) {
    throw new Error('INVALID_AUTH_UID');
  }
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('AUTH_REQUIRED');
  }
  ensureCacheForUid(uid);

  const ref = doc(db, 'userSettings', uid);
  const path = `userSettings/${uid}`;

  let existingData: Partial<UserCloudSettings> = {};
  try {
    const existingSnap = await getDoc(ref).catch(async () => await getDocFromServer(ref)).catch(() => null);
    if (existingSnap && existingSnap.exists()) {
      existingData = existingSnap.data() as Partial<UserCloudSettings>;
      knownSettingsDocUid = uid;
    }
  } catch {}

  const mergedInput: Partial<UserCloudSettings> = {
    ...existingData,
    ...settings,
    autoSend: settings.permissions?.autoSend ?? settings.autoSend ?? existingData.autoSend,
    autoCall: settings.permissions?.autoCall ?? settings.autoCall ?? existingData.autoCall,
    autoPlayYouTube: settings.permissions?.autoPlayYouTube ?? settings.autoPlayYouTube ?? existingData.autoPlayYouTube,
    whatsappAutoReply: settings.permissions?.whatsappAutoReply ?? settings.whatsappAutoReply ?? existingData.whatsappAutoReply,
    whatsappAutoReplyPausedUntil: settings.permissions?.whatsappAutoReplyPausedUntil ?? settings.whatsappAutoReplyPausedUntil ?? existingData.whatsappAutoReplyPausedUntil,
    whatsappReplyStyle: settings.permissions?.whatsappReplyStyle ?? settings.permissions?.whatsappReplyStyle ?? existingData.whatsappReplyStyle,
    favoriteMatches: settings.favorites?.matches ?? settings.favoriteMatches ?? existingData.favoriteMatches,
    favoriteTeams: settings.favorites?.teams ?? settings.favoriteTeams ?? existingData.favoriteTeams,
    favoriteLeagues: settings.favorites?.leagues ?? settings.favoriteLeagues ?? existingData.favoriteLeagues,
    displayName: settings.displayName ?? existingData.displayName,
    customInstructions: settings.customInstructions ?? existingData.customInstructions,
    newsCustomInstructions: settings.newsCustomInstructions ?? existingData.newsCustomInstructions,
    theme: settings.theme ?? existingData.theme,
    selectedModel: settings.selectedModel ?? existingData.selectedModel,
    aiMemoryEnabled: settings.aiMemoryEnabled ?? existingData.aiMemoryEnabled,
    newsEnabled: settings.newsEnabled ?? existingData.newsEnabled,
    fastAnswers: settings.fastAnswers ?? existingData.fastAnswers,
    personalizedSuggestions: settings.personalizedSuggestions ?? existingData.personalizedSuggestions,
    webSearchEnabled: settings.webSearchEnabled ?? existingData.webSearchEnabled,
    voiceAudioOutput: settings.voiceAudioOutput ?? existingData.voiceAudioOutput,
    referenceRecordHistory: settings.referenceRecordHistory ?? existingData.referenceRecordHistory,
    uiFontSize: settings.uiFontSize ?? existingData.uiFontSize,
    codeFontSize: settings.codeFontSize ?? existingData.codeFontSize,
    separateLightDarkModes: settings.separateLightDarkModes ?? existingData.separateLightDarkModes,
    appearanceContrast: settings.appearanceContrast ?? existingData.appearanceContrast,
    accentColor: settings.accentColor ?? existingData.accentColor,
    customAccentHex: settings.customAccentHex ?? existingData.customAccentHex,
    lightAccentColor: settings.lightAccentColor ?? existingData.lightAccentColor,
    darkAccentColor: settings.darkAccentColor ?? existingData.darkAccentColor,
    lightCustomAccentHex: settings.lightCustomAccentHex ?? existingData.lightCustomAccentHex,
    darkCustomAccentHex: settings.darkCustomAccentHex ?? existingData.darkCustomAccentHex,
    lightFontStyle: settings.lightFontStyle ?? existingData.lightFontStyle,
    darkFontStyle: settings.darkFontStyle ?? existingData.darkFontStyle,
    forexMonitorEnabled: false,
    forexIntervalMinutes: settings.forexIntervalMinutes ?? existingData.forexIntervalMinutes,
    forexWatchedPairs: settings.forexWatchedPairs ?? existingData.forexWatchedPairs,
    forexLanguage: settings.forexLanguage ?? existingData.forexLanguage,
    forexSeenHashes: settings.forexSeenHashes ?? existingData.forexSeenHashes,
  };

  const normalized = normalizeCloudSettings(mergedInput);

  const nextSig = JSON.stringify(normalized);
  if (
    !options?.force &&
    lastSyncedSettingsSig === nextSig &&
    knownSettingsDocUid === uid &&
    !hasPendingSettingsSync(uid)
  ) {
    return;
  }

  const prevQueued = latestQueuedSettingsWriteByUid.get(uid);
  const myVersion = ++settingsWriteVersionSeq;
  latestQueuedSettingsWriteByUid.set(uid, {
    version: myVersion,
    normalized,
    sig: nextSig,
    force: Boolean(options?.force) || Boolean(prevQueued?.force),
  });
  activePendingSettingsWritesByUid.set(uid, (activePendingSettingsWritesByUid.get(uid) || 0) + 1);

  const runWrite = async (): Promise<void> => {
    try {
      const latestQueued = latestQueuedSettingsWriteByUid.get(uid);
      if (latestQueued && latestQueued.version > myVersion) {
        // Coalesce: a newer settings payload for this user is already queued right behind us.
        return;
      }

      if (!auth.currentUser || auth.currentUser.uid !== uid) {
        throw new Error('AUTH_REQUIRED');
      }
      ensureCacheForUid(uid);

      const targetNormalized = latestQueued ? latestQueued.normalized : normalized;
      const targetSig = latestQueued ? latestQueued.sig : nextSig;
      const shouldForce = Boolean(options?.force) || Boolean(latestQueued?.force);

      if (!shouldForce && lastSyncedSettingsSig === targetSig && knownSettingsDocUid === uid) {
        return;
      }

      const ref = doc(db, 'userSettings', uid);
      const path = `userSettings/${uid}`;

      const readExistingSnapshot = async () => {
        try {
          return await getDocFromServer(ref);
        } catch (serverErr) {
          const code = String((serverErr as { code?: string })?.code || '').toLowerCase();
          if (code === 'permission-denied') throw serverErr;
          return await getDoc(ref);
        }
      };

      if (knownSettingsDocUid !== uid) {
        try {
          const existingSnap = await readExistingSnapshot();
          if (existingSnap.exists()) {
            knownSettingsDocUid = uid;
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.GET, path);
        }
      }

      const createDoc = async () => {
        await setDoc(ref, {
          userId: uid,
          ...targetNormalized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownSettingsDocUid = uid;
        lastSyncedSettingsSig = targetSig;
      };

      const setCanonicalDoc = async () => {
        let preservedCreatedAt: unknown = serverTimestamp();
        try {
          const snap = await readExistingSnapshot();
          if (snap.exists()) {
            const rawCreatedAt = (snap.data() as Record<string, unknown> | undefined)?.createdAt;
            if (
              rawCreatedAt &&
              typeof rawCreatedAt === 'object' &&
              typeof (rawCreatedAt as { toMillis?: unknown }).toMillis === 'function'
            ) {
              preservedCreatedAt = rawCreatedAt;
            }
          }
        } catch {
          // If reading fails, serverTimestamp() is used when creating/backfilling createdAt.
        }
        await setDoc(ref, {
          userId: uid,
          ...targetNormalized,
          createdAt: preservedCreatedAt,
          updatedAt: serverTimestamp(),
        });
        knownSettingsDocUid = uid;
        lastSyncedSettingsSig = targetSig;
      };

      const updateExistingDoc = async () => {
        await updateDoc(ref, {
          ...targetNormalized,
          updatedAt: serverTimestamp(),
        });
        knownSettingsDocUid = uid;
        lastSyncedSettingsSig = targetSig;
      };

      if (knownSettingsDocUid === uid) {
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
            errCode === 'permission-denied' ||
            errCode === 'invalid-argument' ||
            errCode === 'failed-precondition' ||
            errMsg.includes('Missing or insufficient permissions')
          ) {
            try {
              await setCanonicalDoc();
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
          const errMsg = String(error?.message || '');
          if (
            errCode === 'already-exists' ||
            errCode === 'permission-denied' ||
            errMsg.includes('Missing or insufficient permissions')
          ) {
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
      if (latestQueuedSettingsWriteByUid.get(uid)?.version === myVersion) {
        latestQueuedSettingsWriteByUid.delete(uid);
      }
      const remaining = Math.max(0, (activePendingSettingsWritesByUid.get(uid) || 1) - 1);
      if (remaining === 0) {
        activePendingSettingsWritesByUid.delete(uid);
      } else {
        activePendingSettingsWritesByUid.set(uid, remaining);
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
  ensureCacheForUid(uid);

  const path = `userApiKeys/${uid}`;
  const ref = doc(db, 'userApiKeys', uid);
  let snap;
  try {
    snap = await getDocFromServer(ref);
  } catch (serverErr) {
    if (isOfflineFirestoreReadError(serverErr)) {
      try {
        snap = await getDoc(ref);
      } catch (cacheErr) {
        handleFirestoreError(cacheErr, OperationType.GET, path);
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
  knownApiKeysDocUid = uid;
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

function buildMessageCloudFields(msg: CloudChatMessage, orderIndex: number) {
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

  return {
    sender,
    text,
    timestamp,
    orderIndex: Math.max(0, orderIndex),
    status,
    optionalFields,
  };
}

export async function fetchUserChatsFromCloud(uid: string): Promise<CloudChatSession[]> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return [];
  ensureCacheForUid(uid);

  const chatsQ = query(collection(db, 'chats'), where('userId', '==', uid));
  let chatsSnap;
  try {
    chatsSnap = await getDocs(chatsQ);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'chats');
  }

  const sessions = await Promise.all(
    chatsSnap.docs.map(async (chatDoc): Promise<CloudChatSession> => {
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

      const msgsPath = `chats/${chatIdStr}/messages`;
      const msgsQ = query(collection(db, 'chats', chatIdStr, 'messages'), where('userId', '==', uid));
      let msgsSnap;
      try {
        msgsSnap = await getDocs(msgsQ);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, msgsPath);
      }

      const sortedMsgDocs = [...msgsSnap.docs].sort((a, b) => {
        const orderA = Number((a.data() as any)?.orderIndex ?? 0);
        const orderB = Number((b.data() as any)?.orderIndex ?? 0);
        return orderA - orderB;
      });

      const messages: CloudChatMessage[] = sortedMsgDocs.map((mDoc, idx) => {
        const m = mDoc.data() as Record<string, any>;
        const msgId = String(m.messageId || mDoc.id);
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

        const built = buildMessageCloudFields(restoredMsg, Number(m.orderIndex ?? idx));
        syncedMessageSignatures.set(
          `${chatIdStr}/${toSafeFirestoreId(msgId)}`,
          JSON.stringify(built)
        );
        return restoredMsg;
      });

      return {
        id: sessionId,
        title,
        messages,
        timestamp,
        ...(isNewsChannel ? { isNewsChannel: true } : {}),
        ...(isForexChannel ? { isForexChannel: true } : {}),
        ...(isPinned ? { isPinned: true, pinnedAt } : {}),
      };
    })
  );

  return sessions.sort((a, b) => (b.timestamp || b.id) - (a.timestamp || a.id));
}

interface PendingBatchOp {
  type: 'set' | 'update' | 'delete';
  ref: DocumentReference;
  data?: Record<string, unknown>;
  onSuccess?: () => void;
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
      handleFirestoreError(error, opType, path);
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

    if (!isKnownChat) {
      ops.push({
        type: 'set',
        ref: chatRef,
        data: {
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
        },
        onSuccess: () => syncedChatSignatures.set(chatIdStr, chatSig),
      });
    } else if (syncedChatSignatures.get(chatIdStr) !== chatSig) {
      ops.push({
        type: 'update',
        ref: chatRef,
        data: {
          title: safeTitle,
          timestamp: safeTimestamp,
          isNewsChannel,
          ...(isForexChannel ? { isForexChannel: true } : {}),
          isPinned,
          pinnedAt: safePinnedAt,
          updatedAt: serverTimestamp(),
        },
        onSuccess: () => syncedChatSignatures.set(chatIdStr, chatSig),
      });
    }

    for (let idx = 0; idx < session.messages.length; idx++) {
      const msg = session.messages[idx];
      const msgIdStr = toSafeFirestoreId(msg.id);
      const cacheKey = `${chatIdStr}/${msgIdStr}`;
      const built = buildMessageCloudFields(msg, idx);
      const msgSig = JSON.stringify(built);

      if (syncedMessageSignatures.get(cacheKey) === msgSig) {
        continue;
      }

      const msgRef = doc(db, 'chats', chatIdStr, 'messages', msgIdStr);
      const isKnownMsg = syncedMessageSignatures.has(cacheKey);

      if (!isKnownMsg) {
        ops.push({
          type: 'set',
          ref: msgRef,
          data: {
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
          },
          onSuccess: () => syncedMessageSignatures.set(cacheKey, msgSig),
        });
      } else {
        ops.push({
          type: 'update',
          ref: msgRef,
          data: {
            text: built.text,
            status: built.status,
            timestamp: built.timestamp,
            orderIndex: built.orderIndex,
            ...built.optionalFields,
            updatedAt: serverTimestamp(),
          },
          onSuccess: () => syncedMessageSignatures.set(cacheKey, msgSig),
        });
      }
    }
  }

    if (ops.length > 0) {
      if (capturedEpoch !== getChatClearEpoch(uid)) return;
      await commitBatchedOps(ops, OperationType.WRITE, 'chats');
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

    return archivedTrash;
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
        try {
          chatsSnap = await getDocs(collection(db, 'chats'));
        } catch (fallbackErr) {
          handleFirestoreError(fallbackErr, OperationType.LIST, 'chats');
        }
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
      const nextSig = JSON.stringify(normalized);
      if (knownSettingsDocUid === uid && lastSyncedSettingsSig === nextSig) {
        return;
      }
      knownSettingsDocUid = uid;
      lastSyncedSettingsSig = hasPersistedFontSizes ? nextSig : null;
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

  const chatsQ = query(collection(db, 'chats'), where('userId', '==', uid));
  let isInitialSnapshot = true;

  return onSnapshot(
    chatsQ,
    (snap) => {
      if (isInitialSnapshot) {
        isInitialSnapshot = false;
        return;
      }
      if (snap.metadata.hasPendingWrites) return;
      if (snap.docChanges().length === 0) return;

      const hasDiff =
        snap.docs.length !== syncedChatSignatures.size ||
        snap.docs.some((chatDoc) => {
          const cData = chatDoc.data() as {
            title?: string;
            timestamp?: number;
            isNewsChannel?: boolean;
            isForexChannel?: boolean;
            isPinned?: boolean;
            pinnedAt?: number;
          };
          const title = String(cData.title || 'New Chat').slice(0, 200);
          const timestamp = Math.max(0, Number(cData.timestamp || chatDoc.id) || 0);
          const isNewsChannel = Boolean(cData.isNewsChannel);
          const isForexChannel = Boolean(cData.isForexChannel);
          const isPinned = Boolean(cData.isPinned);
          const pinnedAt = isPinned ? Math.max(0, Number(cData.pinnedAt || 0)) : 0;
          const sig = JSON.stringify({ title, timestamp, isNewsChannel, isForexChannel, isPinned, pinnedAt });
          return syncedChatSignatures.get(chatDoc.id) !== sig;
        });

      if (hasDiff) {
        onRemoteChange();
      }
    },
    (error) => {
      if (!auth.currentUser || auth.currentUser.uid !== uid) return;
      try {
        handleFirestoreError(error, OperationType.LIST, 'chats');
      } catch (wrappedErr) {
        console.warn('Chats real-time listener error:', wrappedErr);
      }
    }
  );
}

