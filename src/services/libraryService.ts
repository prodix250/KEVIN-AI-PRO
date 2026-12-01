import { useCallback, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  GoogleAuthProvider,
  PopupRedirectResolver,
  reauthenticateWithPopup,
  signInWithPopup,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';
import { SafePopupRedirectResolver } from './gmailService';
import { toSafeFirestoreId } from './cloudSyncService';
import { extractTextFromFile } from './documentService';
import {
  cleanBase64,
  getGeminiApiKeysArray,
  getUserCustomApiKey,
  resolveApiEndpoint,
} from './geminiService';

export type LibraryItemKind = 'image' | 'document' | 'folder';
export type LibraryItemSource =
  | 'chat_upload'
  | 'ai_generated'
  | 'local_upload'
  | 'google_drive'
  | 'google_photos';
export type LibraryFilterTab = 'all' | 'images' | 'folders';

export interface LibraryItem {
  itemId: string;
  userId: string;
  title: string;
  fileName: string;
  kind: LibraryItemKind;
  mimeType: string;
  sizeLabel: string;
  folderName: string;
  source: LibraryItemSource;
  imageUrl?: string;
  fileDataUrl?: string;
  textContent?: string;
  externalUrl?: string;
  cloudFileId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UpsertLibraryItemInput {
  itemId?: string;
  title: string;
  fileName: string;
  kind: LibraryItemKind;
  mimeType: string;
  sizeLabel?: string;
  folderName?: string;
  source: LibraryItemSource;
  imageUrl?: string;
  fileDataUrl?: string;
  textContent?: string;
  externalUrl?: string;
  cloudFileId?: string;
}

export interface GoogleDriveRemoteFile {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  sizeBytes?: number;
  sizeLabel: string;
  modifiedTime?: string;
  webViewLink?: string;
  thumbnailLink?: string;
  parents?: string[];
}

export interface GooglePhotosRemoteItem {
  id: string;
  filename: string;
  mimeType: string;
  baseUrl: string;
  productUrl?: string;
  creationTime?: string;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const MAX_IMAGE_DATA_URL_CHARS = 280_000;
const MAX_FILE_DATA_URL_CHARS = 16_000_000;
const MAX_TEXT_CONTENT_CHARS = 140_000;
const MAX_EXTERNAL_URL_CHARS = 1_900;

const cachedLibraryByUid = new Map<string, LibraryItem[]>();
const backfilledChatSessionsByUid = new Set<string>();

export function resetLibraryServiceCache(): void {
  cachedLibraryByUid.clear();
  backfilledChatSessionsByUid.clear();
}

export function getCachedUserLibrary(uid: string): LibraryItem[] {
  return cachedLibraryByUid.get(uid) || [];
}

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function formatBytesLabel(bytes?: number | string): string {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return 'File';
  if (num < 1024) return `${Math.round(num)} B`;
  if (num < 1024 * 1024) return `${Math.max(1, Math.round(num / 1024))} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

function normalizeFolderName(raw?: string, kind?: LibraryItemKind): string {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 64);
  if (cleaned) return cleaned;
  if (kind === 'image') return 'Images';
  if (kind === 'document') return 'Documents';
  return 'General';
}

function toTimestampMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof (val as any).toMillis === 'function') {
    try {
      return Number((val as any).toMillis()) || Date.now();
    } catch {
      return Date.now();
    }
  }
  return Date.now();
}

function fromFirestoreDoc(docId: string, uid: string, data: Record<string, any>): LibraryItem | null {
  if (!data || typeof data !== 'object') return null;
  const kind: LibraryItemKind =
    data.kind === 'image' || data.kind === 'document' || data.kind === 'folder'
      ? data.kind
      : 'document';
  const source: LibraryItemSource =
    data.source === 'chat_upload' ||
    data.source === 'ai_generated' ||
    data.source === 'local_upload' ||
    data.source === 'google_drive' ||
    data.source === 'google_photos'
      ? data.source
      : 'local_upload';
  return {
    itemId: typeof data.itemId === 'string' && VALID_ID_REGEX.test(data.itemId) ? data.itemId : docId,
    userId: typeof data.userId === 'string' ? data.userId : uid,
    title: String(data.title || data.fileName || 'Untitled').slice(0, 200),
    fileName: String(data.fileName || data.title || 'file').slice(0, 200),
    kind,
    mimeType: String(data.mimeType || 'application/octet-stream').slice(0, 128),
    sizeLabel: String(data.sizeLabel || 'File').slice(0, 32),
    folderName: normalizeFolderName(data.folderName, kind),
    source,
    imageUrl: typeof data.imageUrl === 'string' && data.imageUrl ? data.imageUrl : undefined,
    fileDataUrl: typeof data.fileDataUrl === 'string' && data.fileDataUrl ? data.fileDataUrl : undefined,
    textContent: typeof data.textContent === 'string' && data.textContent ? data.textContent : undefined,
    externalUrl: typeof data.externalUrl === 'string' && data.externalUrl ? data.externalUrl : undefined,
    cloudFileId: typeof data.cloudFileId === 'string' && data.cloudFileId ? data.cloudFileId : undefined,
    createdAtMs: toTimestampMs(data.createdAt),
    updatedAtMs: toTimestampMs(data.updatedAt),
  };
}

export async function compressImageDataUrlForLibrary(
  sourceDataUrlOrBlob: string | Blob,
  maxBytesLen = MAX_IMAGE_DATA_URL_CHARS
): Promise<string | undefined> {
  if (typeof sourceDataUrlOrBlob === 'string') {
    const trimmed = sourceDataUrlOrBlob.trim();
    if (!trimmed) return undefined;
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed.slice(0, MAX_EXTERNAL_URL_CHARS);
    }
    if (/^data:image\//i.test(trimmed) && trimmed.length <= maxBytesLen) {
      return trimmed;
    }
  }

  if (typeof document === 'undefined') return undefined;

  let objectUrl: string | null = null;
  try {
    let imgSrc = '';
    if (typeof sourceDataUrlOrBlob === 'string') {
      imgSrc = sourceDataUrlOrBlob.startsWith('data:')
        ? sourceDataUrlOrBlob
        : `data:image/jpeg;base64,${sourceDataUrlOrBlob}`;
    } else {
      objectUrl = URL.createObjectURL(sourceDataUrlOrBlob);
      imgSrc = objectUrl;
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = imgSrc;
    });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const maxDims = [1024, 800, 640, 480];
    const qualities = [0.78, 0.64, 0.5, 0.38];

    for (const maxDim of maxDims) {
      let width = img.naturalWidth || img.width || 640;
      let height = img.naturalHeight || img.height || 640;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
      }
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const q of qualities) {
        const out = canvas.toDataURL('image/jpeg', q);
        if (out.length <= maxBytesLen) {
          return out;
        }
      }
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export async function fetchUserLibraryFromCloud(uid: string): Promise<LibraryItem[]> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return [];
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];

  const path = `users/${uid}/library`;
  try {
    const q = query(collection(db, 'users', uid, 'library'), where('userId', '==', uid));
    const snap = await getDocs(q);
    const items: LibraryItem[] = [];
    snap.forEach((d) => {
      const parsed = fromFirestoreDoc(d.id, uid, d.data() as Record<string, any>);
      if (parsed) items.push(parsed);
    });
    items.sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
    cachedLibraryByUid.set(uid, items);
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeToUserLibraryInCloud(
  uid: string,
  onUpdate: (items: LibraryItem[]) => void
): () => void {
  if (!uid || !VALID_ID_REGEX.test(uid)) return () => undefined;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return () => undefined;

  const path = `users/${uid}/library`;
  const q = query(collection(db, 'users', uid, 'library'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items: LibraryItem[] = [];
      snap.forEach((d) => {
        const parsed = fromFirestoreDoc(d.id, uid, d.data() as Record<string, any>);
        if (parsed) items.push(parsed);
      });
      items.sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
      cachedLibraryByUid.set(uid, items);
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        console.warn('Library cloud subscription warning:', err);
      }
    }
  );
}

export async function upsertLibraryItemInCloud(
  uid: string,
  input: UpsertLibraryItemInput
): Promise<LibraryItem | null> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return null;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return null;

  const kind: LibraryItemKind =
    input.kind === 'image' || input.kind === 'document' || input.kind === 'folder'
      ? input.kind
      : 'document';
  const source: LibraryItemSource =
    input.source === 'chat_upload' ||
    input.source === 'ai_generated' ||
    input.source === 'local_upload' ||
    input.source === 'google_drive' ||
    input.source === 'google_photos'
      ? input.source
      : 'local_upload';

  const safeFileName = (String(input.fileName || input.title || 'file').trim() || 'file').slice(0, 200);
  const safeTitle = (String(input.title || safeFileName).trim() || safeFileName).slice(0, 200);
  const safeFolder = normalizeFolderName(input.folderName, kind);
  const safeMime = (String(input.mimeType || 'application/octet-stream').trim() || 'application/octet-stream').slice(0, 128);
  const safeSize = (String(input.sizeLabel || 'File').trim() || 'File').slice(0, 32);

  const rawItemId = input.itemId
    || (input.cloudFileId
      ? `lib_cloud_${stableHash(`${source}_${input.cloudFileId}`)}`
      : `lib_${stableHash(`${kind}_${safeFileName}_${safeSize}_${(input.textContent || input.imageUrl || '').slice(0, 120)}`)}`);
  const itemId = toSafeFirestoreId(rawItemId);
  const path = `users/${uid}/library/${itemId}`;
  const ref = doc(db, 'users', uid, 'library', itemId);

  let safeImageUrl: string | undefined;
  if (input.imageUrl) {
    safeImageUrl = await compressImageDataUrlForLibrary(input.imageUrl, MAX_IMAGE_DATA_URL_CHARS);
  }

  const safeFileDataUrl =
    typeof input.fileDataUrl === 'string' &&
    input.fileDataUrl.trim().length > 0 &&
    input.fileDataUrl.trim().length <= MAX_FILE_DATA_URL_CHARS
      ? input.fileDataUrl.trim()
      : undefined;

  const safeTextContent =
    typeof input.textContent === 'string' && input.textContent.trim().length > 0
      ? input.textContent.trim().slice(0, MAX_TEXT_CONTENT_CHARS)
      : undefined;

  const safeExternalUrl =
    typeof input.externalUrl === 'string' && input.externalUrl.trim().length > 0
      ? input.externalUrl.trim().slice(0, MAX_EXTERNAL_URL_CHARS)
      : undefined;

  const safeCloudFileId =
    typeof input.cloudFileId === 'string' && input.cloudFileId.trim().length > 0
      ? input.cloudFileId.trim().slice(0, 250)
      : undefined;

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (existingSnap.exists()) {
    const updatePayload: Record<string, unknown> = {
      title: safeTitle,
      fileName: safeFileName,
      folderName: safeFolder,
      updatedAt: serverTimestamp(),
    };
    if (safeImageUrl !== undefined) updatePayload.imageUrl = safeImageUrl;
    if (safeFileDataUrl !== undefined) updatePayload.fileDataUrl = safeFileDataUrl;
    if (safeTextContent !== undefined) updatePayload.textContent = safeTextContent;
    if (safeExternalUrl !== undefined) updatePayload.externalUrl = safeExternalUrl;

    try {
      await updateDoc(ref, updatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  } else {
    const createPayload: Record<string, unknown> = {
      itemId,
      userId: uid,
      title: safeTitle,
      fileName: safeFileName,
      kind,
      mimeType: safeMime,
      sizeLabel: safeSize,
      folderName: safeFolder,
      source,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (safeImageUrl !== undefined) createPayload.imageUrl = safeImageUrl;
    if (safeFileDataUrl !== undefined) createPayload.fileDataUrl = safeFileDataUrl;
    if (safeTextContent !== undefined) createPayload.textContent = safeTextContent;
    if (safeExternalUrl !== undefined) createPayload.externalUrl = safeExternalUrl;
    if (safeCloudFileId !== undefined) createPayload.cloudFileId = safeCloudFileId;

    try {
      await setDoc(ref, createPayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const now = Date.now();
  return {
    itemId,
    userId: uid,
    title: safeTitle,
    fileName: safeFileName,
    kind,
    mimeType: safeMime,
    sizeLabel: safeSize,
    folderName: safeFolder,
    source,
    imageUrl: safeImageUrl,
    fileDataUrl: safeFileDataUrl,
    textContent: safeTextContent,
    externalUrl: safeExternalUrl,
    cloudFileId: safeCloudFileId,
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export async function createLibraryFolderInCloud(uid: string, folderName: string): Promise<LibraryItem | null> {
  const cleanFolder = normalizeFolderName(folderName, 'folder');
  const folderItemId = toSafeFirestoreId(`lib_folder_${cleanFolder.toLowerCase().replace(/\s+/g, '_')}`);
  return upsertLibraryItemInCloud(uid, {
    itemId: folderItemId,
    title: cleanFolder,
    fileName: cleanFolder,
    kind: 'folder',
    mimeType: 'inode/directory',
    sizeLabel: 'Folder',
    folderName: cleanFolder,
    source: 'local_upload',
  });
}

export async function updateLibraryItemFolderInCloud(
  uid: string,
  itemId: string,
  folderName: string,
  newTitle?: string
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!itemId || !VALID_ID_REGEX.test(itemId)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;

  const cleanFolder = normalizeFolderName(folderName);
  const path = `users/${uid}/library/${itemId}`;
  const updatePayload: Record<string, unknown> = {
    folderName: cleanFolder,
    updatedAt: serverTimestamp(),
  };
  if (typeof newTitle === 'string' && newTitle.trim()) {
    updatePayload.title = newTitle.trim().slice(0, 200);
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'library', itemId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteLibraryItemInCloud(uid: string, itemId: string): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!itemId || !VALID_ID_REGEX.test(itemId)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;

  const path = `users/${uid}/library/${itemId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'library', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read file as data URL.'));
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file.'));
    reader.readAsDataURL(blob);
  });
}

export async function extractLibraryFileContentViaApi(params: {
  base64: string;
  mimeType: string;
  fileName: string;
}): Promise<string> {
  const cleaned = cleanBase64(params.base64);
  if (!cleaned) return '';
  try {
    const endpoint = resolveApiEndpoint('/api/library/extract');
    const customApiKey = getUserCustomApiKey();
    const customApiKeys = getGeminiApiKeysArray();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        base64: cleaned,
        mimeType: params.mimeType,
        fileName: params.fileName,
        customApiKey,
        customApiKeys,
      }),
    });
    if (!res.ok) return '';
    const data = (await res.json()) as { textContent?: string };
    return typeof data?.textContent === 'string' ? data.textContent.trim().slice(0, MAX_TEXT_CONTENT_CHARS) : '';
  } catch {
    return '';
  }
}

export async function importLocalFileToLibraryItem(
  uid: string,
  file: File,
  folderName?: string
): Promise<LibraryItem | null> {
  if (!uid || !file) return null;
  const lowerName = file.name.toLowerCase();
  const mime = file.type || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'text/plain');
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(lowerName);
  const isPdf = mime === 'application/pdf' || lowerName.endsWith('.pdf');
  const sizeLabel = formatBytesLabel(file.size);

  if (isImage) {
    const compressedUrl = await compressImageDataUrlForLibrary(file, MAX_IMAGE_DATA_URL_CHARS);
    let extractedOcr = '';
    if (compressedUrl) {
      extractedOcr = await extractLibraryFileContentViaApi({
        base64: compressedUrl,
        mimeType: 'image/jpeg',
        fileName: file.name,
      });
    }
    return upsertLibraryItemInCloud(uid, {
      title: file.name,
      fileName: file.name,
      kind: 'image',
      mimeType: mime,
      sizeLabel,
      folderName: folderName || 'Images',
      source: 'local_upload',
      imageUrl: compressedUrl,
      textContent: extractedOcr || undefined,
    });
  }

  const rawDataUrl = await blobToDataUrl(file);
  let extractedText = '';
  if (isPdf) {
    // Only send PDFs up to 18MB raw for server Gemini extraction
    if (file.size <= 18 * 1024 * 1024) {
      extractedText = await extractLibraryFileContentViaApi({
        base64: rawDataUrl,
        mimeType: 'application/pdf',
        fileName: file.name,
      });
    }
  } else {
    extractedText = (await extractTextFromFile(file)).trim().slice(0, MAX_TEXT_CONTENT_CHARS);
  }

  return upsertLibraryItemInCloud(uid, {
    title: file.name,
    fileName: file.name,
    kind: 'document',
    mimeType: mime,
    sizeLabel,
    folderName: folderName || 'Documents',
    source: 'local_upload',
    fileDataUrl: rawDataUrl.length <= MAX_FILE_DATA_URL_CHARS ? rawDataUrl : undefined,
    textContent: extractedText || undefined,
  });
}

export interface ChatSessionLikeForLibrary {
  id: number;
  title?: string;
  isNewsChannel?: boolean;
  messages: Array<{
    id: string;
    sender: string;
    text: string;
    image?: string;
    document?: {
      type?: string;
      name?: string;
      size?: string;
      title?: string;
      content?: string;
      format?: string;
    };
  }>;
}

export async function backfillLibraryFromChatSessions(
  uid: string,
  sessions: ChatSessionLikeForLibrary[]
): Promise<number> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return 0;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return 0;
  if (backfilledChatSessionsByUid.has(uid)) return 0;
  backfilledChatSessionsByUid.add(uid);

  const existing = await fetchUserLibraryFromCloud(uid).catch(() => getCachedUserLibrary(uid));
  const existingIds = new Set(existing.map((i) => i.itemId));
  let added = 0;

  for (const session of sessions) {
    if (!session || session.isNewsChannel) continue;
    for (const msg of session.messages || []) {
      if (added >= 20) break;
      if (msg.image && (msg.image.startsWith('data:image/') || msg.image.startsWith('http'))) {
        const itemId = toSafeFirestoreId(`lib_msg_img_${stableHash(`${session.id}_${msg.id}`)}`);
        if (!existingIds.has(itemId)) {
          existingIds.add(itemId);
          const cleanTitle = msg.text
            ? msg.text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/[*#🎨_]/g, '').trim().slice(0, 80) || 'Saved Image'
            : 'Saved Image';
          const saved = await upsertLibraryItemInCloud(uid, {
            itemId,
            title: cleanTitle,
            fileName: `${cleanTitle.replace(/[^a-zA-Z0-9_-]+/g, '_')}.jpg`.slice(0, 120),
            kind: 'image',
            mimeType: 'image/jpeg',
            sizeLabel: 'Image',
            folderName: msg.sender === 'kevin' ? 'AI Generated' : 'Images',
            source: msg.sender === 'kevin' ? 'ai_generated' : 'chat_upload',
            imageUrl: msg.image,
          }).catch(() => null);
          if (saved) added++;
        }
      }
      if (msg.document?.name) {
        const itemId = toSafeFirestoreId(`lib_msg_doc_${stableHash(`${session.id}_${msg.id}_${msg.document.name}`)}`);
        if (!existingIds.has(itemId)) {
          existingIds.add(itemId);
          const docName = msg.document.name;
          const mimeType =
            msg.document.type === 'pdf' || docName.toLowerCase().endsWith('.pdf')
              ? 'application/pdf'
              : msg.document.type === 'docx'
                ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                : 'text/plain';
          const saved = await upsertLibraryItemInCloud(uid, {
            itemId,
            title: msg.document.title || docName,
            fileName: docName,
            kind: 'document',
            mimeType,
            sizeLabel: msg.document.size || 'Document',
            folderName: msg.sender === 'kevin' ? 'AI Reports' : 'Documents',
            source: msg.sender === 'kevin' ? 'ai_generated' : 'chat_upload',
            textContent: msg.document.content ? msg.document.content.slice(0, MAX_TEXT_CONTENT_CHARS) : undefined,
          }).catch(() => null);
          if (saved) added++;
        }
      }
    }
    if (added >= 20) break;
  }

  return added;
}

// --- Google Drive & Google Photos OAuth Flow with SafePopupRedirectResolver ---

const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const GOOGLE_PHOTOS_SCOPE = 'https://www.googleapis.com/auth/photoslibrary.readonly';

export async function requestGoogleCloudAccessToken(scope: string): Promise<string> {
  const provider = new GoogleAuthProvider();
  provider.addScope(scope);

  const currentUser = auth.currentUser;
  const userEmail = currentUser?.email || undefined;
  provider.setCustomParameters({
    prompt: 'consent select_account',
    include_granted_scopes: 'true',
    ...(userEmail ? { login_hint: userEmail } : {}),
  });

  const resolver = SafePopupRedirectResolver as unknown as PopupRedirectResolver;

  try {
    let result: any = null;
    const isGoogleLinked = currentUser?.providerData?.some((p) => p.providerId === 'google.com');

    if (currentUser && isGoogleLinked) {
      try {
        result = await reauthenticateWithPopup(currentUser, provider, resolver);
      } catch (reauthErr: any) {
        if (reauthErr?.code === 'auth/popup-closed-by-user' || reauthErr?.code === 'auth/cancelled-popup-request') {
          throw reauthErr;
        }
        result = await signInWithPopup(auth, provider, resolver);
      }
    } else {
      result = await signInWithPopup(auth, provider, resolver);
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Nta Google OAuth access token yabonetse.');
    }
    return credential.accessToken;
  } catch (err: any) {
    if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
      throw new Error('Guhuza Google byahagaritswe.');
    }
    throw new Error(err?.message || 'Byanze guhuza na Google.');
  }
}

export interface DriveFolderBreadcrumb {
  id: string;
  name: string;
}

export async function listGoogleDriveFiles(
  accessToken: string,
  options?: string | { searchTerm?: string; parentFolderId?: string }
): Promise<GoogleDriveRemoteFile[]> {
  const searchTerm = typeof options === 'string' ? options.trim() : (options?.searchTerm || '').trim();
  const parentFolderId = typeof options === 'object' && options?.parentFolderId ? options.parentFolderId.trim() : '';

  let query = 'trashed = false';
  if (searchTerm) {
    const safeTerm = searchTerm.replace(/'/g, "\\'");
    query += ` and name contains '${safeTerm}'`;
  } else if (parentFolderId && parentFolderId !== 'all') {
    query += ` and '${parentFolderId}' in parents`;
  } else if (!parentFolderId || parentFolderId === 'root') {
    query += " and 'root' in parents";
  }

  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&pageSize=75&orderBy=modifiedTime%20desc&fields=${encodeURIComponent('files(id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink,parents)')}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    let errJson: any = null;
    let errText = '';
    try {
      errText = await res.text();
      errJson = JSON.parse(errText);
    } catch {}
    const msg = String(errJson?.error?.message || errText || res.statusText || '');
    if (
      res.status === 403 &&
      (msg.includes('not been used in project') ||
        msg.includes('is disabled') ||
        msg.includes('accessNotConfigured') ||
        msg.includes('API has not been used'))
    ) {
      const matchUrl = msg.match(/https:\/\/[^\s"']+/);
      const enableUrl =
        matchUrl?.[0] ||
        `https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=${(firebaseConfig as any).messagingSenderId || '879633979254'}`;
      const apiErr: any = new Error(`DRIVE_API_DISABLED:${enableUrl}`);
      (apiErr as any).enableUrl = enableUrl;
      throw apiErr;
    }
    throw new Error(`Google Drive error (${res.status}): ${msg.slice(0, 200) || 'Check Drive API permissions.'}`);
  }

  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime?: string;
      webViewLink?: string;
      thumbnailLink?: string;
      parents?: string[];
    }>;
  };

  const parsedList = (data.files || []).map((f) => {
    const isFolder = f.mimeType === 'application/vnd.google-apps.folder';
    let sizeLabel = 'File';
    if (isFolder) sizeLabel = 'Folder';
    else if (f.mimeType === 'application/vnd.google-apps.document') sizeLabel = 'Google Doc';
    else if (f.mimeType === 'application/vnd.google-apps.spreadsheet') sizeLabel = 'Google Sheet';
    else if (f.mimeType === 'application/vnd.google-apps.presentation') sizeLabel = 'Google Slides';
    else sizeLabel = formatBytesLabel(f.size);

    return {
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      isFolder,
      sizeBytes: f.size ? Number(f.size) : undefined,
      sizeLabel,
      modifiedTime: f.modifiedTime,
      webViewLink: f.webViewLink,
      thumbnailLink: f.thumbnailLink,
      parents: f.parents,
    };
  });

  // Sort folders first, then files alphabetically
  parsedList.sort((a, b) => {
    if (a.isFolder && !b.isFolder) return -1;
    if (!a.isFolder && b.isFolder) return 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
  });

  return parsedList;
}

export async function importGoogleDriveFileToLibrary(
  uid: string,
  accessToken: string,
  driveFile: GoogleDriveRemoteFile,
  folderName = 'Google Drive'
): Promise<LibraryItem | null> {
  if (driveFile.isFolder) {
    return createLibraryFolderInCloud(uid, driveFile.name);
  }

  const isGoogleDoc = driveFile.mimeType === 'application/vnd.google-apps.document';
  const isGoogleSheet = driveFile.mimeType === 'application/vnd.google-apps.spreadsheet';
  const isGoogleSlide = driveFile.mimeType === 'application/vnd.google-apps.presentation';
  const isImage = driveFile.mimeType.startsWith('image/');
  const isPdf = driveFile.mimeType === 'application/pdf' || driveFile.name.toLowerCase().endsWith('.pdf');

  // 1. Google Workspace formats (Docs, Sheets, Slides) export
  if (isGoogleDoc || isGoogleSheet || isGoogleSlide) {
    const exportMime = isGoogleSheet ? 'text/csv' : 'text/plain';
    const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}/export?mimeType=${encodeURIComponent(exportMime)}`;
    const res = await fetch(exportUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new Error(`Byanze gusoma dosiye ya Google Workspace (${res.status}).`);
    }
    const text = (await res.text()).slice(0, MAX_TEXT_CONTENT_CHARS);
    const ext = isGoogleSheet ? 'csv' : 'txt';
    return upsertLibraryItemInCloud(uid, {
      title: driveFile.name,
      fileName: `${driveFile.name}.${ext}`,
      kind: 'document',
      mimeType: exportMime,
      sizeLabel: formatBytesLabel(text.length),
      folderName,
      source: 'google_drive',
      textContent: text,
      externalUrl: driveFile.webViewLink,
      cloudFileId: driveFile.id,
    });
  }

  // 2. Binary download
  const downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}?alt=media`;
  const res = await fetch(downloadUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Byanze gukurura dosiye muri Google Drive (${res.status}).`);
  }
  const blob = await res.blob();

  // 3. Plain text / code / CSV / markdown directly
  const isPlainText =
    driveFile.mimeType.startsWith('text/') ||
    driveFile.mimeType === 'application/json' ||
    /\.(txt|md|csv|json|py|js|ts|html|css|yaml|yml|xml|log)$/i.test(driveFile.name);
  if (isPlainText) {
    const text = (await blob.text()).slice(0, MAX_TEXT_CONTENT_CHARS);
    return upsertLibraryItemInCloud(uid, {
      title: driveFile.name,
      fileName: driveFile.name,
      kind: 'document',
      mimeType: driveFile.mimeType || 'text/plain',
      sizeLabel: formatBytesLabel(blob.size),
      folderName,
      source: 'google_drive',
      textContent: text,
      externalUrl: driveFile.webViewLink,
      cloudFileId: driveFile.id,
    });
  }

  // 4. Image
  if (isImage) {
    const compressedUrl = await compressImageDataUrlForLibrary(blob, MAX_IMAGE_DATA_URL_CHARS);
    const extractedOcr = compressedUrl
      ? await extractLibraryFileContentViaApi({
          base64: compressedUrl,
          mimeType: 'image/jpeg',
          fileName: driveFile.name,
        })
      : '';
    return upsertLibraryItemInCloud(uid, {
      title: driveFile.name,
      fileName: driveFile.name,
      kind: 'image',
      mimeType: driveFile.mimeType || 'image/jpeg',
      sizeLabel: formatBytesLabel(blob.size),
      folderName,
      source: 'google_drive',
      imageUrl: compressedUrl,
      textContent: extractedOcr || undefined,
      externalUrl: driveFile.webViewLink,
      cloudFileId: driveFile.id,
    });
  }

  // 5. PDF & general documents
  const fileObj = new File([blob], driveFile.name, { type: driveFile.mimeType || 'application/pdf' });
  const rawDataUrl = await blobToDataUrl(blob);
  let extractedText = '';
  if (isPdf) {
    if (blob.size <= 18 * 1024 * 1024) {
      extractedText = await extractLibraryFileContentViaApi({
        base64: rawDataUrl,
        mimeType: 'application/pdf',
        fileName: driveFile.name,
      });
    }
  } else {
    extractedText = (await extractTextFromFile(fileObj)).trim().slice(0, MAX_TEXT_CONTENT_CHARS);
  }

  return upsertLibraryItemInCloud(uid, {
    title: driveFile.name,
    fileName: driveFile.name,
    kind: 'document',
    mimeType: driveFile.mimeType || 'application/pdf',
    sizeLabel: formatBytesLabel(blob.size),
    folderName,
    source: 'google_drive',
    fileDataUrl: rawDataUrl,
    textContent: extractedText || undefined,
    externalUrl: driveFile.webViewLink,
    cloudFileId: driveFile.id,
  });
}

export async function listGooglePhotosMediaItems(
  accessToken: string
): Promise<GooglePhotosRemoteItem[]> {
  const url = 'https://photoslibrary.googleapis.com/v1/mediaItems?pageSize=24';
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Photos error (${res.status}): ${errText.slice(0, 180) || 'Check Photos Library API permissions.'}`);
  }
  const data = (await res.json()) as {
    mediaItems?: Array<{
      id: string;
      filename?: string;
      mimeType?: string;
      baseUrl?: string;
      productUrl?: string;
      mediaMetadata?: { creationTime?: string };
    }>;
  };
  return (data.mediaItems || [])
    .filter((m) => m.baseUrl && (!m.mimeType || m.mimeType.startsWith('image/')))
    .map((m) => ({
      id: m.id,
      filename: m.filename || `photo_${m.id.slice(0, 8)}.jpg`,
      mimeType: m.mimeType || 'image/jpeg',
      baseUrl: m.baseUrl!,
      productUrl: m.productUrl,
      creationTime: m.mediaMetadata?.creationTime,
    }));
}

export async function importGooglePhotoToLibrary(
  uid: string,
  photo: GooglePhotosRemoteItem,
  folderName = 'Google Photos'
): Promise<LibraryItem | null> {
  const fetchUrl = `${photo.baseUrl}=w1280-h1280`;
  const res = await fetch(fetchUrl);
  if (!res.ok) {
    throw new Error(`Byanze gukurura ifoto muri Google Photos (${res.status}).`);
  }
  const blob = await res.blob();
  const compressedUrl = await compressImageDataUrlForLibrary(blob, MAX_IMAGE_DATA_URL_CHARS);
  const extractedOcr = compressedUrl
    ? await extractLibraryFileContentViaApi({
        base64: compressedUrl,
        mimeType: 'image/jpeg',
        fileName: photo.filename,
      })
    : '';
  return upsertLibraryItemInCloud(uid, {
    title: photo.filename,
    fileName: photo.filename,
    kind: 'image',
    mimeType: photo.mimeType || 'image/jpeg',
    sizeLabel: formatBytesLabel(blob.size),
    folderName,
    source: 'google_photos',
    imageUrl: compressedUrl,
    textContent: extractedOcr || undefined,
    externalUrl: photo.productUrl,
    cloudFileId: photo.id,
  });
}

let memoryCachedDriveToken: string | null = null;
let memoryCachedDriveFiles: GoogleDriveRemoteFile[] = [];

export function getCachedGoogleDriveToken(): string | null {
  return memoryCachedDriveToken;
}

export function getCachedGoogleDriveFiles(): GoogleDriveRemoteFile[] {
  return memoryCachedDriveFiles;
}

export function setCachedGoogleDriveData(token?: string | null, files?: GoogleDriveRemoteFile[]): void {
  if (token !== undefined) memoryCachedDriveToken = token;
  if (files !== undefined) memoryCachedDriveFiles = files;
}

export async function fetchGoogleDriveFileText(
  fileId: string,
  mimeType: string,
  fileName: string,
  token?: string
): Promise<string> {
  const activeToken = token || memoryCachedDriveToken;
  if (!activeToken) return '';
  const isDoc = mimeType === 'application/vnd.google-apps.document';
  const isSheet = mimeType === 'application/vnd.google-apps.spreadsheet';
  const isSlide = mimeType === 'application/vnd.google-apps.presentation';

  try {
    if (isDoc || isSheet || isSlide) {
      const exportMime = isSheet ? 'text/csv' : 'text/plain';
      const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(exportMime)}`;
      const res = await fetch(exportUrl, { headers: { Authorization: `Bearer ${activeToken}` } });
      if (!res.ok) return '';
      return (await res.text()).slice(0, MAX_TEXT_CONTENT_CHARS);
    }

    const downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
    const res = await fetch(downloadUrl, { headers: { Authorization: `Bearer ${activeToken}` } });
    if (!res.ok) return '';
    const blob = await res.blob();
    if (mimeType.startsWith('text/') || /\.(txt|md|csv|json|py|js|ts|html|css|yaml|yml)$/i.test(fileName)) {
      return (await blob.text()).slice(0, MAX_TEXT_CONTENT_CHARS);
    }
    if (mimeType === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf')) {
      const rawDataUrl = await blobToDataUrl(blob);
      return await extractLibraryFileContentViaApi({
        base64: rawDataUrl,
        mimeType: 'application/pdf',
        fileName,
      });
    }
    return '';
  } catch {
    return '';
  }
}

export function useGoogleCloudLibraryIntegration() {
  // Persistent Google Drive session storage across page reloads & logouts
  const [driveToken, setDriveToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return memoryCachedDriveToken;
    return localStorage.getItem('izi_ai_drive_token') || memoryCachedDriveToken;
  });
  const [photosToken, setPhotosToken] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<GoogleDriveRemoteFile[]>(() => memoryCachedDriveFiles);
  const [photosItems, setPhotosItems] = useState<GooglePhotosRemoteItem[]>([]);
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [isConnectingPhotos, setIsConnectingPhotos] = useState(false);
  const [cloudStatusMessage, setCloudStatusMessage] = useState<string | null>(null);
  const [driveApiDisabledUrl, setDriveApiDisabledUrl] = useState<string | null>(null);
  const [driveFolderStack, setDriveFolderStack] = useState<DriveFolderBreadcrumb[]>([
    { id: 'root', name: 'My Drive' },
  ]);
  const activeSessionRef = useRef(0);

  const currentDriveFolder = driveFolderStack[driveFolderStack.length - 1] || { id: 'root', name: 'My Drive' };

  const resetCloudSession = useCallback(() => {
    activeSessionRef.current += 1;
    memoryCachedDriveToken = null;
    memoryCachedDriveFiles = [];
    if (typeof window !== 'undefined') {
      localStorage.removeItem('izi_ai_drive_token');
    }
    setDriveToken(null);
    setPhotosToken(null);
    setDriveFiles([]);
    setPhotosItems([]);
    setCloudStatusMessage(null);
    setDriveApiDisabledUrl(null);
    setDriveFolderStack([{ id: 'root', name: 'My Drive' }]);
  }, []);

  const connectGoogleDrive = useCallback(
    async (targetFolderId?: string) => {
      const reqSession = activeSessionRef.current;
      setIsConnectingDrive(true);
      setCloudStatusMessage(null);
      setDriveApiDisabledUrl(null);
      try {
        const token = driveToken || memoryCachedDriveToken || (await requestGoogleCloudAccessToken(GOOGLE_DRIVE_SCOPE));
        if (reqSession !== activeSessionRef.current) return;
        memoryCachedDriveToken = token;
        if (typeof window !== 'undefined') {
          localStorage.setItem('izi_ai_drive_token', token);
        }
        setDriveToken(token);
        const folderId = targetFolderId || driveFolderStack[driveFolderStack.length - 1]?.id || 'root';
        const files = await listGoogleDriveFiles(token, { parentFolderId: folderId });
        if (reqSession !== activeSessionRef.current) return;
        memoryCachedDriveFiles = files;
        setDriveFiles(files);
        setDriveApiDisabledUrl(null);
        if (files.length === 0) {
          setCloudStatusMessage('Google Drive ihujwe, ariko nta dosiye cyangwa folder bibonetse muri aka gace.');
        }
      } catch (err: any) {
        if (reqSession !== activeSessionRef.current) return;
        const msg = err?.message || String(err || '');
        if (msg.startsWith('DRIVE_API_DISABLED:')) {
          const url = msg.replace('DRIVE_API_DISABLED:', '').trim();
          setDriveApiDisabledUrl(url);
          setCloudStatusMessage(
            'Google Drive API ntabwo irafungurwa muri Google Cloud ya project yawe (879633979254). Kanda kuri buto yo hasi uyifungure (Enable) mu masegonda abiri gusa.'
          );
        } else {
          setDriveToken(null);
          setCloudStatusMessage(
            err instanceof Error ? err.message : 'Ntibishobotse guhuza Google Drive muri aka kanya.'
          );
        }
      } finally {
        setIsConnectingDrive(false);
      }
    },
    [driveToken, driveFolderStack]
  );

  const openDriveFolder = useCallback(
    async (folder: GoogleDriveRemoteFile | { id: string; name: string }) => {
      if (!driveToken) return;
      setIsConnectingDrive(true);
      setCloudStatusMessage(null);
      setDriveApiDisabledUrl(null);
      try {
        const nextStack = [...driveFolderStack, { id: folder.id, name: folder.name }];
        const files = await listGoogleDriveFiles(driveToken, { parentFolderId: folder.id });
        setDriveFolderStack(nextStack);
        setDriveFiles(files);
        if (files.length === 0) {
          setCloudStatusMessage(`Folder "${folder.name}" iracyari ubusa.`);
        }
      } catch (err: any) {
        const msg = err?.message || String(err || '');
        if (msg.startsWith('DRIVE_API_DISABLED:')) {
          setDriveApiDisabledUrl(msg.replace('DRIVE_API_DISABLED:', '').trim());
        } else {
          setCloudStatusMessage(msg || 'Kwinjira muri folder byanze.');
        }
      } finally {
        setIsConnectingDrive(false);
      }
    },
    [driveToken, driveFolderStack]
  );

  const navigateDriveFolder = useCallback(
    async (index: number) => {
      if (!driveToken || index < 0 || index >= driveFolderStack.length) return;
      const target = driveFolderStack[index];
      const nextStack = driveFolderStack.slice(0, index + 1);
      setIsConnectingDrive(true);
      setCloudStatusMessage(null);
      setDriveApiDisabledUrl(null);
      try {
        const files = await listGoogleDriveFiles(driveToken, { parentFolderId: target.id });
        setDriveFolderStack(nextStack);
        setDriveFiles(files);
      } catch (err: any) {
        const msg = err?.message || String(err || '');
        if (msg.startsWith('DRIVE_API_DISABLED:')) {
          setDriveApiDisabledUrl(msg.replace('DRIVE_API_DISABLED:', '').trim());
        } else {
          setCloudStatusMessage(msg || 'Guhindura folder byanze.');
        }
      } finally {
        setIsConnectingDrive(false);
      }
    },
    [driveToken, driveFolderStack]
  );

  const refreshGoogleDrive = useCallback(
    async (queryText = '', folderIdOverride?: string) => {
      if (!driveToken) return;
      setIsConnectingDrive(true);
      setCloudStatusMessage(null);
      setDriveApiDisabledUrl(null);
      try {
        const folderId = folderIdOverride ?? (driveFolderStack[driveFolderStack.length - 1]?.id || 'root');
        const files = await listGoogleDriveFiles(
          driveToken,
          queryText.trim() ? { searchTerm: queryText.trim() } : { parentFolderId: folderId }
        );
        setDriveFiles(files);
      } catch (err: any) {
        const msg = err?.message || String(err || '');
        if (msg.startsWith('DRIVE_API_DISABLED:')) {
          setDriveApiDisabledUrl(msg.replace('DRIVE_API_DISABLED:', '').trim());
        } else {
          setCloudStatusMessage(msg || 'Drive refresh failed.');
        }
      } finally {
        setIsConnectingDrive(false);
      }
    },
    [driveToken, driveFolderStack]
  );

  const connectGooglePhotos = useCallback(async () => {
    const reqSession = activeSessionRef.current;
    setIsConnectingPhotos(true);
    setCloudStatusMessage(null);
    try {
      const token = photosToken || (await requestGoogleCloudAccessToken(GOOGLE_PHOTOS_SCOPE));
      if (reqSession !== activeSessionRef.current) return;
      setPhotosToken(token);
      const items = await listGooglePhotosMediaItems(token);
      if (reqSession !== activeSessionRef.current) return;
      setPhotosItems(items);
      if (items.length === 0) {
        setCloudStatusMessage('Google Photos ihujwe, ariko nta mafoto yabonetse.');
      }
    } catch (err) {
      if (reqSession !== activeSessionRef.current) return;
      setPhotosToken(null);
      setCloudStatusMessage(
        err instanceof Error
          ? err.message
          : 'Ntibishobotse guhuza Google Photos muri aka kanya.'
      );
    } finally {
      setIsConnectingPhotos(false);
    }
  }, [photosToken]);

  return {
    driveToken,
    photosToken,
    driveFiles,
    photosItems,
    isConnectingDrive,
    isConnectingPhotos,
    cloudStatusMessage,
    setCloudStatusMessage,
    driveApiDisabledUrl,
    setDriveApiDisabledUrl,
    driveFolderStack,
    currentDriveFolder,
    openDriveFolder,
    navigateDriveFolder,
    connectGoogleDrive,
    refreshGoogleDrive,
    connectGooglePhotos,
    resetCloudSession,
  };
}
