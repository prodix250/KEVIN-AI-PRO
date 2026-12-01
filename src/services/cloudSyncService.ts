import {
  collection,
  doc,
  getDoc,
  getDocs,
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

export type SelectedModelId = 'Kevin pro' | 'Prodix pro' | 'Kevin 1.3 Lite';

export interface UserCloudSettings {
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
  isPinned?: boolean;
  pinnedAt?: number;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const ALLOWED_MODELS: SelectedModelId[] = ['Kevin pro', 'Prodix pro', 'Kevin 1.3 Lite'];
const MAX_BATCH_OPS = 400;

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

export function resetCloudSyncCache(): void {
  activeCacheUid = null;
  knownSettingsDocUid = null;
  lastSyncedSettingsSig = null;
  knownApiKeysDocUid = null;
  lastSyncedApiKeysSig = null;
  syncedChatSignatures.clear();
  syncedMessageSignatures.clear();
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
  let snap;
  try {
    snap = await getDoc(doc(db, 'userSettings', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (!snap.exists()) {
    knownSettingsDocUid = null;
    lastSyncedSettingsSig = null;
    return null;
  }

  const normalized = normalizeCloudSettings(snap.data() as Partial<UserCloudSettings>);
  knownSettingsDocUid = uid;
  lastSyncedSettingsSig = JSON.stringify(normalized);
  return normalized;
}

export async function saveUserSettingsToCloud(
  uid: string,
  settings: Partial<UserCloudSettings> & {
    permissions?: AgentPermissions;
    favorites?: FavoritesState;
  }
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  ensureCacheForUid(uid);

  const normalized = normalizeCloudSettings({
    displayName: settings.displayName,
    customInstructions: settings.customInstructions,
    newsCustomInstructions: settings.newsCustomInstructions,
    theme: settings.theme,
    selectedModel: settings.selectedModel,
    autoSend: settings.permissions?.autoSend ?? settings.autoSend,
    autoCall: settings.permissions?.autoCall ?? settings.autoCall,
    autoPlayYouTube: settings.permissions?.autoPlayYouTube ?? settings.autoPlayYouTube,
    whatsappAutoReply: settings.permissions?.whatsappAutoReply ?? settings.whatsappAutoReply,
    whatsappAutoReplyPausedUntil:
      settings.permissions?.whatsappAutoReplyPausedUntil ?? settings.whatsappAutoReplyPausedUntil,
    whatsappReplyStyle: settings.permissions?.whatsappReplyStyle ?? settings.whatsappReplyStyle,
    favoriteMatches: settings.favorites?.matches ?? settings.favoriteMatches,
    favoriteTeams: settings.favorites?.teams ?? settings.favoriteTeams,
    favoriteLeagues: settings.favorites?.leagues ?? settings.favoriteLeagues,
    aiMemoryEnabled: settings.aiMemoryEnabled,
    newsEnabled: settings.newsEnabled,
    fastAnswers: settings.fastAnswers,
    personalizedSuggestions: settings.personalizedSuggestions,
    webSearchEnabled: settings.webSearchEnabled,
    voiceAudioOutput: settings.voiceAudioOutput,
    referenceRecordHistory: settings.referenceRecordHistory,
  });

  const nextSig = JSON.stringify(normalized);
  if (lastSyncedSettingsSig === nextSig && knownSettingsDocUid === uid) {
    return;
  }

  const ref = doc(db, 'userSettings', uid);
  const path = `userSettings/${uid}`;

  if (knownSettingsDocUid !== uid) {
    try {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        knownSettingsDocUid = uid;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  if (knownSettingsDocUid === uid) {
    try {
      await updateDoc(ref, {
        ...normalized,
        updatedAt: serverTimestamp(),
      });
      lastSyncedSettingsSig = nextSig;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  } else {
    try {
      await setDoc(ref, {
        userId: uid,
        ...normalized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      knownSettingsDocUid = uid;
      lastSyncedSettingsSig = nextSig;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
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
  };
}

export function hasAnyApiKeys(pool: Partial<GeminiKeysPool> | null | undefined): boolean {
  if (!pool) return false;
  return Boolean(
    String(pool.primary || '').trim() ||
    String(pool.backup1 || '').trim() ||
    String(pool.backup2 || '').trim() ||
    String(pool.backup3 || '').trim() ||
    String(pool.backup4 || '').trim()
  );
}

export async function fetchUserApiKeysFromCloud(uid: string): Promise<GeminiKeysPool | null> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return null;
  ensureCacheForUid(uid);

  const path = `userApiKeys/${uid}`;
  let snap;
  try {
    snap = await getDoc(doc(db, 'userApiKeys', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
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
  pool: Partial<GeminiKeysPool>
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
  if (lastSyncedApiKeysSig === nextSig && knownApiKeysDocUid === uid) {
    return;
  }

  const ref = doc(db, 'userApiKeys', uid);
  const path = `userApiKeys/${uid}`;

  if (knownApiKeysDocUid !== uid) {
    try {
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        knownApiKeysDocUid = uid;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  if (knownApiKeysDocUid === uid) {
    try {
      await updateDoc(ref, {
        ...normalized,
        updatedAt: serverTimestamp(),
      });
      lastSyncedApiKeysSig = nextSig;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  } else {
    try {
      await setDoc(ref, {
        userId: uid,
        ...normalized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      knownApiKeysDocUid = uid;
      lastSyncedApiKeysSig = nextSig;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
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
        isPinned?: boolean;
        pinnedAt?: number;
      };
      const chatIdStr = chatDoc.id;
      const numericId = Number(cData.chatId || chatIdStr);
      const sessionId = Number.isFinite(numericId) && numericId > 0 ? numericId : Date.now();
      const title = String(cData.title || 'New Chat');
      const timestamp = Number(cData.timestamp || sessionId);
      const isNewsChannel = Boolean(cData.isNewsChannel);
      const isPinned = Boolean(cData.isPinned);
      const pinnedAt = isPinned ? Math.max(0, Number(cData.pinnedAt || 0)) : 0;

      syncedChatSignatures.set(
        chatIdStr,
        JSON.stringify({ title: title.slice(0, 200), timestamp: Math.max(0, timestamp), isNewsChannel, isPinned, pinnedAt })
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

export async function syncChatSessionsToCloud(
  uid: string,
  sessions: CloudChatSession[]
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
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
    const isPinned = Boolean(session.isPinned);
    const safePinnedAt = isPinned ? Math.max(0, Number(session.pinnedAt) || safeTimestamp) : 0;
    const chatSig = JSON.stringify({
      title: safeTitle,
      timestamp: safeTimestamp,
      isNewsChannel,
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
    await commitBatchedOps(ops, OperationType.WRITE, 'chats');
  }
}

export async function deleteChatSessionFromCloud(uid: string, chatId: string | number): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;

  const chatIdStr = toSafeFirestoreId(chatId);
  const msgsQ = query(collection(db, 'chats', chatIdStr, 'messages'), where('userId', '==', uid));
  let msgsSnap;
  try {
    msgsSnap = await getDocs(msgsQ);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `chats/${chatIdStr}/messages`);
  }

  const ops: PendingBatchOp[] = [];
  for (const mDoc of msgsSnap.docs) {
    ops.push({
      type: 'delete',
      ref: mDoc.ref,
      onSuccess: () => syncedMessageSignatures.delete(`${chatIdStr}/${mDoc.id}`),
    });
  }
  ops.push({
    type: 'delete',
    ref: doc(db, 'chats', chatIdStr),
    onSuccess: () => syncedChatSignatures.delete(chatIdStr),
  });

  await commitBatchedOps(ops, OperationType.DELETE, `chats/${chatIdStr}`);
}

export async function clearAllUserChatsInCloud(uid: string): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;

  const chatsQ = query(collection(db, 'chats'), where('userId', '==', uid));
  let chatsSnap;
  try {
    chatsSnap = await getDocs(chatsQ);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'chats');
  }

  const ops: PendingBatchOp[] = [];
  for (const cDoc of chatsSnap.docs) {
    const cData = cDoc.data() as { isNewsChannel?: boolean };
    if (cData.isNewsChannel) continue;

    const chatIdStr = cDoc.id;
    const msgsQ = query(collection(db, 'chats', chatIdStr, 'messages'), where('userId', '==', uid));
    let msgsSnap;
    try {
      msgsSnap = await getDocs(msgsQ);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `chats/${chatIdStr}/messages`);
    }
    for (const mDoc of msgsSnap.docs) {
      ops.push({
        type: 'delete',
        ref: mDoc.ref,
        onSuccess: () => syncedMessageSignatures.delete(`${chatIdStr}/${mDoc.id}`),
      });
    }
    ops.push({
      type: 'delete',
      ref: cDoc.ref,
      onSuccess: () => syncedChatSignatures.delete(chatIdStr),
    });
  }

  if (ops.length > 0) {
    await commitBatchedOps(ops, OperationType.DELETE, 'chats');
  }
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
      const normalized = normalizeCloudSettings(snap.data() as Partial<UserCloudSettings>);
      const nextSig = JSON.stringify(normalized);
      if (knownSettingsDocUid === uid && lastSyncedSettingsSig === nextSig) {
        return;
      }
      knownSettingsDocUid = uid;
      lastSyncedSettingsSig = nextSig;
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
            isPinned?: boolean;
            pinnedAt?: number;
          };
          const title = String(cData.title || 'New Chat').slice(0, 200);
          const timestamp = Math.max(0, Number(cData.timestamp || chatDoc.id) || 0);
          const isNewsChannel = Boolean(cData.isNewsChannel);
          const isPinned = Boolean(cData.isPinned);
          const pinnedAt = isPinned ? Math.max(0, Number(cData.pinnedAt || 0)) : 0;
          const sig = JSON.stringify({ title, timestamp, isNewsChannel, isPinned, pinnedAt });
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

