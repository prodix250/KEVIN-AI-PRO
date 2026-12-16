import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  GoogleAuthProvider,
  PopupRedirectResolver,
  reauthenticateWithPopup,
  signInWithCredential,
  signInWithPopup,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db, handleFirestoreError, OperationType } from './firebaseClient';
import { requestNativeGoogleOAuthToken, SafePopupRedirectResolver } from './gmailService';
import { toSafeFirestoreId } from './cloudSyncService';
import {
  extractReadableTextFromOle2Bytes,
  extractStructuredDocumentFromFile,
  inferMimeTypeFromFileName,
  validateDocumentFile,
  validatePdfHeader,
} from './fileExtractionService';
import {
  type AttachmentItem,
  cleanBase64,
  getGeminiApiKeysArray,
  getUserCustomApiKey,
  isCapacitorApkRuntime,
  resolveApiEndpoint,
} from './geminiService';
import {
  GOOGLE_DRIVE_COMBINED_SCOPES,
  IZI_AI_DRIVE_ROOT_FOLDER,
  clearInMemoryDriveStorageAuth,
  getInMemoryDriveGrantedScopes,
  getInMemoryDriveStorageToken,
  hasDriveFileWriteScope,
  setInMemoryDriveStorageAuth,
} from './googleDriveStorageService';
import {
  type LibraryStorageProvider,
  type StorageLocationDescriptor,
  deleteLibraryFileFromStorage,
  detectStorageProvider,
  downloadLibraryFileBlob,
  getLibraryFileDownloadUrl,
  uploadLibraryFileToPrimaryStorage,
} from './storageProviderService';
import { clearUserChunksCache } from './libraryRetrievalService';

export { hasDriveFileWriteScope };
export type { LibraryStorageProvider, StorageLocationDescriptor };

export type LibraryItemKind = 'image' | 'document' | 'folder';
export type LibraryItemSource =
  | 'chat_upload'
  | 'ai_generated'
  | 'local_upload'
  | 'google_drive'
  | 'google_photos';
export type LibraryFilterTab = 'all' | 'images' | 'folders';
export type LibraryIndexingStatus =
  | 'unindexed'
  | 'pending'
  | 'processing'
  | 'indexed'
  | 'failed';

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
  subject?: string;
  topics?: string[];
  indexingStatus?: LibraryIndexingStatus;
  chunkCount?: number;
  storagePath?: string;
  storageProvider?: LibraryStorageProvider;
  storageBucket?: string;
  isAppOwnedDriveFile?: boolean;
  summary?: string;
  processingStartedAtMs?: number;
  indexedAtMs?: number;
  lastProcessingError?: string;
  previewText?: string;
  hasFullText?: boolean;
  hasBinaryFile?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LibraryChunkRecord {
  chunkId: string;
  itemId: string;
  userId: string;
  chunkIndex: number;
  subject: string;
  title: string;
  fileName: string;
  pageOrSection: string;
  mimeType: string;
  content: string;
  keywords: string[];
  topics?: string[];
  tokenCount?: number;
  embedding?: number[];
  createdAtMs: number;
  updatedAtMs: number;
}

export interface LibraryMetadataPageResult {
  items: LibraryItem[];
  nextCursor: QueryDocumentSnapshot | null;
  hasMore: boolean;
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
  rawBlob?: Blob;
  textContent?: string;
  externalUrl?: string;
  cloudFileId?: string;
  subject?: string;
  topics?: string[];
  indexingStatus?: LibraryIndexingStatus;
  chunkCount?: number;
  storagePath?: string;
  storageProvider?: LibraryStorageProvider;
  storageBucket?: string;
  isAppOwnedDriveFile?: boolean;
  driveAccessToken?: string | null;
  onUploadProgress?: (percent: number) => void;
  skipBinaryStorageUpload?: boolean;
  summary?: string;
  markProcessingStarted?: boolean;
  markIndexed?: boolean;
  lastProcessingError?: string;
  clearProcessingError?: boolean;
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
  parentId?: string;
  shortcutTargetId?: string;
  shortcutTargetMimeType?: string;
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
const VALID_INDEXING_STATUSES = new Set<LibraryIndexingStatus>([
  'unindexed',
  'pending',
  'processing',
  'indexed',
  'failed',
]);
const MAX_IMAGE_DATA_URL_CHARS = 280_000;
const MAX_FILE_DATA_URL_CHARS = 335_000;
const INLINE_FILE_FALLBACK_MAX_BYTES = 120 * 1024;
const MAX_STORAGE_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_TEXT_CONTENT_CHARS = 140_000;
const MAX_EXTERNAL_URL_CHARS = 1_900;
const MAX_SUMMARY_CHARS = 1_900;
const DEFAULT_LIBRARY_PAGE_SIZE = 30;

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
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (cleaned) return cleaned;
  if (kind === 'image') return 'Images';
  if (kind === 'document') return 'Documents';
  return 'General';
}

function toSafeStorageFileName(rawName: string): string {
  const base = String(rawName || 'file')
    .replace(/[/\\]+/g, '_')
    .replace(/[^a-zA-Z0-9._ -]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 140);
  if (!base || base === '.' || base === '..') return 'library_file';
  return base;
}

function normalizeTopics(raw?: string[]): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = Array.from(
    new Set(
      raw
        .map((t) => String(t || '').trim().slice(0, 75))
        .filter((t) => t.length > 0)
    )
  ).slice(0, 25);
  return cleaned.length > 0 ? cleaned : undefined;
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

function toOptionalTimestampMs(val: unknown): number | undefined {
  if (val === null || val === undefined) return undefined;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof (val as any).toMillis === 'function') {
    try {
      const ms = Number((val as any).toMillis());
      return Number.isFinite(ms) ? ms : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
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
  const indexingStatus: LibraryIndexingStatus | undefined =
    typeof data.indexingStatus === 'string' && VALID_INDEXING_STATUSES.has(data.indexingStatus as LibraryIndexingStatus)
      ? (data.indexingStatus as LibraryIndexingStatus)
      : undefined;
  const textContent = typeof data.textContent === 'string' && data.textContent ? data.textContent : undefined;
  const fileDataUrl = typeof data.fileDataUrl === 'string' && data.fileDataUrl ? data.fileDataUrl : undefined;
  const imageUrl = typeof data.imageUrl === 'string' && data.imageUrl ? data.imageUrl : undefined;
  const storagePath = typeof data.storagePath === 'string' && data.storagePath ? data.storagePath : undefined;
  const rawProvider =
    data.storageProvider === 'google_drive' ||
    data.storageProvider === 'firebase' ||
    data.storageProvider === 'supabase'
      ? (data.storageProvider as LibraryStorageProvider)
      : undefined;
  const storageProvider =
    rawProvider ?? detectStorageProvider(uid, { storagePath }) ?? undefined;
  const storageBucket =
    typeof data.storageBucket === 'string' && data.storageBucket
      ? data.storageBucket
      : storageProvider === 'google_drive'
        ? (source === 'google_drive' ? 'google_drive' : IZI_AI_DRIVE_ROOT_FOLDER)
        : undefined;
  const isAppOwnedDriveFile =
    typeof data.isAppOwnedDriveFile === 'boolean'
      ? data.isAppOwnedDriveFile
      : storageProvider === 'google_drive'
        ? source !== 'google_drive'
        : undefined;
  const summary = typeof data.summary === 'string' && data.summary ? data.summary : undefined;
  const previewText = summary || (textContent ? textContent.trim().slice(0, 260) : undefined);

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
    imageUrl,
    fileDataUrl,
    textContent,
    externalUrl: typeof data.externalUrl === 'string' && data.externalUrl ? data.externalUrl : undefined,
    cloudFileId: typeof data.cloudFileId === 'string' && data.cloudFileId ? data.cloudFileId : undefined,
    subject: typeof data.subject === 'string' && data.subject ? data.subject : undefined,
    topics: Array.isArray(data.topics)
      ? data.topics.filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
      : undefined,
    indexingStatus,
    chunkCount: typeof data.chunkCount === 'number' && Number.isFinite(data.chunkCount) ? data.chunkCount : undefined,
    storagePath,
    storageProvider,
    storageBucket,
    isAppOwnedDriveFile,
    summary,
    processingStartedAtMs: toOptionalTimestampMs(data.processingStartedAt),
    indexedAtMs: toOptionalTimestampMs(data.indexedAt),
    lastProcessingError:
      typeof data.lastProcessingError === 'string' && data.lastProcessingError
        ? data.lastProcessingError
        : undefined,
    previewText,
    hasFullText: Boolean(textContent && textContent.trim().length > 0),
    hasBinaryFile: Boolean(storagePath || fileDataUrl || imageUrl),
    createdAtMs: toTimestampMs(data.createdAt),
    updatedAtMs: toTimestampMs(data.updatedAt),
  };
}

export function toLibraryMetadataItem(item: LibraryItem): LibraryItem {
  const previewText =
    item.previewText ||
    item.summary ||
    (item.textContent ? item.textContent.trim().slice(0, 260) : undefined);
  return {
    itemId: item.itemId,
    userId: item.userId,
    title: item.title,
    fileName: item.fileName,
    kind: item.kind,
    mimeType: item.mimeType,
    sizeLabel: item.sizeLabel,
    folderName: item.folderName,
    source: item.source,
    imageUrl: item.imageUrl,
    externalUrl: item.externalUrl,
    cloudFileId: item.cloudFileId,
    subject: item.subject,
    topics: item.topics,
    indexingStatus: item.indexingStatus,
    chunkCount: item.chunkCount,
    storagePath: item.storagePath,
    storageProvider: item.storageProvider,
    storageBucket: item.storageBucket,
    isAppOwnedDriveFile: item.isAppOwnedDriveFile,
    summary: item.summary,
    processingStartedAtMs: item.processingStartedAtMs,
    indexedAtMs: item.indexedAtMs,
    lastProcessingError: item.lastProcessingError,
    previewText,
    hasFullText: Boolean(item.hasFullText ?? (item.textContent && item.textContent.trim().length > 0)),
    hasBinaryFile: Boolean(item.hasBinaryFile ?? (item.storagePath || item.fileDataUrl || item.imageUrl)),
    createdAtMs: item.createdAtMs,
    updatedAtMs: item.updatedAtMs,
  };
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const match = dataUrl.match(/^data:([^;,]+)?(?:;charset=[^;,]+)?(;base64)?,(.*)$/s);
    if (!match) return null;
    const mimeType = match[1] || 'application/octet-stream';
    const isBase64 = Boolean(match[2]);
    const payload = match[3] || '';
    if (!isBase64) {
      return new Blob([decodeURIComponent(payload)], { type: mimeType });
    }
    const binaryStr = atob(payload);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  } catch {
    return null;
  }
}

export async function uploadLibraryFileToStorage(
  uid: string,
  itemId: string,
  blob: Blob,
  fileName: string,
  mimeType?: string,
  options?: {
    driveAccessToken?: string | null;
    onProgress?: (percent: number) => void;
    timeoutMs?: number;
  }
): Promise<{
  storagePath: string;
  storageProvider: LibraryStorageProvider;
  storageBucket: string;
  cloudFileId?: string;
  externalUrl?: string;
} | null> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return null;
  if (!itemId || !VALID_ID_REGEX.test(itemId)) return null;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return null;
  if (!blob || blob.size <= 0 || blob.size > MAX_STORAGE_UPLOAD_BYTES) return null;

  const uploaded = await uploadLibraryFileToPrimaryStorage(uid, itemId, blob, fileName, mimeType, {
    driveAccessToken: options?.driveAccessToken,
    onProgress: options?.onProgress,
    timeoutMs: options?.timeoutMs,
  });
  return {
    storagePath: uploaded.storagePath,
    storageProvider: uploaded.storageProvider,
    storageBucket: uploaded.storageBucket,
    cloudFileId: uploaded.cloudFileId,
    externalUrl: uploaded.externalUrl,
  };
}

export async function getLibraryStorageDownloadUrl(
  uid: string,
  itemOrPath: StorageLocationDescriptor | LibraryItem | string | undefined,
  expiresInSeconds = 120
): Promise<string | null> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !itemOrPath) return null;
  return getLibraryFileDownloadUrl(uid, itemOrPath, expiresInSeconds);
}

export async function downloadLibraryStorageFileBlob(
  uid: string,
  itemOrPath: StorageLocationDescriptor | LibraryItem | string | undefined,
  options?: { driveAccessToken?: string | null }
): Promise<Blob | null> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !itemOrPath) return null;
  return downloadLibraryFileBlob(uid, itemOrPath, options);
}

export async function deleteLibraryStorageFile(
  uid: string,
  itemOrPath: StorageLocationDescriptor | LibraryItem | string | undefined,
  options?: { driveAccessToken?: string | null }
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !itemOrPath) return;
  await deleteLibraryFileFromStorage(uid, itemOrPath, options);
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

  const loadImageElement = (src: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = src;
    });

  let objectUrl: string | null = null;
  try {
    let img: HTMLImageElement;
    if (typeof sourceDataUrlOrBlob === 'string') {
      const imgSrc = sourceDataUrlOrBlob.startsWith('data:')
        ? sourceDataUrlOrBlob
        : `data:image/jpeg;base64,${sourceDataUrlOrBlob}`;
      img = await loadImageElement(imgSrc);
    } else {
      objectUrl = URL.createObjectURL(sourceDataUrlOrBlob);
      try {
        img = await loadImageElement(objectUrl);
      } catch {
        const dataUrlFallback = await blobToDataUrl(sourceDataUrlOrBlob);
        img = await loadImageElement(dataUrlFallback);
      }
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const maxDims = [1024, 800, 640, 480, 360, 240];
    const qualities = [0.78, 0.64, 0.5, 0.38, 0.28];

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

export async function fetchUserLibraryMetadataPage(
  uid: string,
  options?: {
    pageSize?: number;
    cursor?: QueryDocumentSnapshot | null;
  }
): Promise<LibraryMetadataPageResult> {
  if (!uid || !VALID_ID_REGEX.test(uid)) {
    return { items: [], nextCursor: null, hasMore: false };
  }
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  const pageSize = Math.min(80, Math.max(5, options?.pageSize ?? DEFAULT_LIBRARY_PAGE_SIZE));
  const path = `users/${uid}/library`;
  try {
    const colRef = collection(db, 'users', uid, 'library');
    const q = options?.cursor
      ? query(colRef, where('userId', '==', uid), startAfter(options.cursor), limit(pageSize + 1))
      : query(colRef, where('userId', '==', uid), limit(pageSize + 1));
    const snap = await getDocs(q);
    const docs = snap.docs;
    const hasMore = docs.length > pageSize;
    const pageDocs = hasMore ? docs.slice(0, pageSize) : docs;
    const items: LibraryItem[] = [];
    for (const d of pageDocs) {
      const parsed = fromFirestoreDoc(d.id, uid, d.data() as Record<string, any>);
      if (parsed) {
        items.push(toLibraryMetadataItem(parsed));
      }
    }
    items.sort((a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs));
    const nextCursor = hasMore && pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
    if (!options?.cursor) {
      cachedLibraryByUid.set(uid, items);
    } else {
      const existing = cachedLibraryByUid.get(uid) || [];
      const mergedMap = new Map<string, LibraryItem>();
      for (const item of existing) mergedMap.set(item.itemId, item);
      for (const item of items) mergedMap.set(item.itemId, item);
      const merged = Array.from(mergedMap.values()).sort(
        (a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs)
      );
      cachedLibraryByUid.set(uid, merged);
    }
    return { items, nextCursor, hasMore };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchUserLibraryFromCloud(
  uid: string,
  pageSize = DEFAULT_LIBRARY_PAGE_SIZE
): Promise<LibraryItem[]> {
  const page = await fetchUserLibraryMetadataPage(uid, { pageSize });
  return page.items;
}

export async function fetchLibraryItemFullContent(
  uid: string,
  itemId: string
): Promise<(LibraryItem & { storageDownloadUrl?: string }) | null> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return null;
  if (!itemId || !VALID_ID_REGEX.test(itemId)) return null;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return null;

  const path = `users/${uid}/library/${itemId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'library', itemId));
    if (!snap.exists()) return null;
    const fullItem = fromFirestoreDoc(snap.id, uid, snap.data() as Record<string, any>);
    if (!fullItem) return null;
    const storageDownloadUrl = fullItem.storagePath
      ? (await getLibraryStorageDownloadUrl(uid, fullItem)) || undefined
      : undefined;
    return {
      ...fullItem,
      storageDownloadUrl,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchLibraryChunksForItem(
  uid: string,
  itemId: string,
  maxChunks = 200
): Promise<LibraryChunkRecord[]> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return [];
  if (!itemId || !VALID_ID_REGEX.test(itemId)) return [];
  if (!auth.currentUser || auth.currentUser.uid !== uid) return [];

  const path = `users/${uid}/libraryChunks`;
  try {
    const q = query(
      collection(db, 'users', uid, 'libraryChunks'),
      where('userId', '==', uid),
      where('itemId', '==', itemId),
      limit(Math.min(500, Math.max(1, maxChunks)))
    );
    const snap = await getDocs(q);
    const chunks: LibraryChunkRecord[] = [];
    snap.forEach((d) => {
      const data = d.data() as Record<string, any>;
      if (!data || typeof data.content !== 'string') return;
      chunks.push({
        chunkId: typeof data.chunkId === 'string' ? data.chunkId : d.id,
        itemId: String(data.itemId || itemId),
        userId: String(data.userId || uid),
        chunkIndex: typeof data.chunkIndex === 'number' ? data.chunkIndex : 0,
        subject: String(data.subject || 'General'),
        title: String(data.title || ''),
        fileName: String(data.fileName || ''),
        pageOrSection: String(data.pageOrSection || ''),
        mimeType: String(data.mimeType || 'text/plain'),
        content: data.content,
        keywords: Array.isArray(data.keywords)
          ? data.keywords.filter((k: unknown): k is string => typeof k === 'string')
          : [],
        topics: Array.isArray(data.topics)
          ? data.topics.filter((t: unknown): t is string => typeof t === 'string')
          : undefined,
        tokenCount: typeof data.tokenCount === 'number' ? data.tokenCount : undefined,
        embedding: Array.isArray(data.embedding)
          ? data.embedding.filter((n: unknown): n is number => typeof n === 'number')
          : undefined,
        createdAtMs: toTimestampMs(data.createdAt),
        updatedAtMs: toTimestampMs(data.updatedAt),
      });
    });
    chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
    return chunks;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteLibraryChunksForItem(uid: string, itemId: string): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!itemId || !VALID_ID_REGEX.test(itemId)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;

  try {
    const q = query(
      collection(db, 'users', uid, 'libraryChunks'),
      where('userId', '==', uid),
      where('itemId', '==', itemId),
      limit(450)
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    clearUserChunksCache(uid);
  } catch (err) {
    console.warn('Library chunks cleanup warning:', err);
  }
}

export function subscribeToUserLibraryInCloud(
  uid: string,
  onUpdate: (items: LibraryItem[]) => void,
  maxSnapshotItems = 40
): () => void {
  if (!uid || !VALID_ID_REGEX.test(uid)) return () => undefined;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return () => undefined;

  const path = `users/${uid}/library`;
  const q = query(
    collection(db, 'users', uid, 'library'),
    where('userId', '==', uid),
    limit(Math.min(100, Math.max(10, maxSnapshotItems)))
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: LibraryItem[] = [];
      snap.forEach((d) => {
        const parsed = fromFirestoreDoc(d.id, uid, d.data() as Record<string, any>);
        if (parsed) {
          items.push(toLibraryMetadataItem(parsed));
        }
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
  await auth.authStateReady().catch(() => undefined);
  if (!uid || !VALID_ID_REGEX.test(uid)) {
    throw new Error('Banza winjire muri konti yawe kugira ngo dosiye ibikwe muri Library.');
  }
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error('Session ya konti yawe ntabwo irafunguka neza. Ongera winjire muri konti ubone kubika muri Library.');
  }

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

  const safeFileName = (String(input.fileName || input.title || 'file').trim() || 'file').slice(0, 180);
  const safeTitle = (String(input.title || safeFileName).trim() || safeFileName).slice(0, 180);
  const safeFolder = normalizeFolderName(input.folderName, kind);
  const safeMime = (String(input.mimeType || 'application/octet-stream').trim() || 'application/octet-stream').slice(0, 120);
  const safeSize = (String(input.sizeLabel || 'File').trim() || 'File').slice(0, 30);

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

  const safeCloudFileId =
    typeof input.cloudFileId === 'string' && input.cloudFileId.trim().length > 0
      ? input.cloudFileId.trim().slice(0, 250)
      : undefined;

  let resolvedStoragePath: string | undefined =
    typeof input.storagePath === 'string' && input.storagePath.trim().length > 0
      ? input.storagePath.trim().slice(0, 490)
      : undefined;
  let resolvedStorageProvider: LibraryStorageProvider | undefined = input.storageProvider;
  let resolvedStorageBucket: string | undefined =
    typeof input.storageBucket === 'string' && input.storageBucket.trim().length > 0
      ? input.storageBucket.trim().slice(0, 140)
      : undefined;
  let resolvedIsAppOwnedDriveFile: boolean | undefined = input.isAppOwnedDriveFile;
  let uploadedDriveExternalUrl: string | undefined;
  let uploadedDriveCloudFileId: string | undefined;
  let newlyUploadedDescriptor: StorageLocationDescriptor | null = null;

  if (source === 'google_drive' && safeCloudFileId) {
    resolvedStorageProvider = resolvedStorageProvider || 'google_drive';
    resolvedStorageBucket = resolvedStorageBucket || 'google_drive';
    resolvedStoragePath = resolvedStoragePath || safeCloudFileId;
    resolvedIsAppOwnedDriveFile = resolvedIsAppOwnedDriveFile ?? false;
  } else {
    let blobForStorage: Blob | null = input.rawBlob ?? null;
    if (
      !blobForStorage &&
      !input.skipBinaryStorageUpload &&
      kind !== 'folder' &&
      typeof input.fileDataUrl === 'string' &&
      input.fileDataUrl.startsWith('data:') &&
      input.fileDataUrl.length > MAX_FILE_DATA_URL_CHARS
    ) {
      blobForStorage = dataUrlToBlob(input.fileDataUrl);
    }

    if (
      !resolvedStoragePath &&
      !input.skipBinaryStorageUpload &&
      kind !== 'folder' &&
      blobForStorage &&
      blobForStorage.size > 0 &&
      (Boolean(input.rawBlob) || blobForStorage.size > INLINE_FILE_FALLBACK_MAX_BYTES)
    ) {
      const explicitOrInMemoryToken = input.driveAccessToken || getInMemoryDriveStorageToken();
      const shouldUploadToDrive =
        source === 'local_upload' ||
        Boolean(input.driveAccessToken) ||
        Boolean(explicitOrInMemoryToken && hasDriveFileWriteScope());

      if (shouldUploadToDrive) {
        const uploaded = await uploadLibraryFileToPrimaryStorage(
          uid,
          itemId,
          blobForStorage,
          safeFileName,
          safeMime,
          {
            driveAccessToken: input.driveAccessToken,
            onProgress: input.onUploadProgress,
          }
        );
        resolvedStoragePath = uploaded.storagePath;
        resolvedStorageProvider = uploaded.storageProvider;
        resolvedStorageBucket = uploaded.storageBucket;
        resolvedIsAppOwnedDriveFile = uploaded.storageProvider === 'google_drive';
        uploadedDriveCloudFileId = uploaded.cloudFileId;
        uploadedDriveExternalUrl = uploaded.externalUrl;
        newlyUploadedDescriptor = {
          storagePath: uploaded.storagePath,
          storageProvider: uploaded.storageProvider,
          storageBucket: uploaded.storageBucket,
          cloudFileId: uploaded.cloudFileId,
          externalUrl: uploaded.externalUrl,
          source,
          isAppOwnedDriveFile: resolvedIsAppOwnedDriveFile,
        };
      }
    }
  }

  if (resolvedStoragePath && !resolvedStorageProvider) {
    resolvedStorageProvider = detectStorageProvider(uid, { storagePath: resolvedStoragePath }) ?? undefined;
  }
  if (resolvedStorageProvider === 'google_drive' && !resolvedStorageBucket) {
    resolvedStorageBucket = source === 'google_drive' ? 'google_drive' : IZI_AI_DRIVE_ROOT_FOLDER;
  }

  // Only keep compact fileDataUrl in Firestore when no external Storage binary exists or for small inline docs
  const safeFileDataUrl =
    (!resolvedStoragePath || resolvedStorageProvider === 'google_drive') &&
    typeof input.fileDataUrl === 'string' &&
    input.fileDataUrl.trim().length > 0 &&
    input.fileDataUrl.trim().length <= MAX_FILE_DATA_URL_CHARS
      ? input.fileDataUrl.trim()
      : undefined;

  const safeTextContent =
    typeof input.textContent === 'string' && input.textContent.trim().length > 0
      ? input.textContent.trim().slice(0, 120_000)
      : undefined;

  const safeExternalUrl =
    typeof input.externalUrl === 'string' && input.externalUrl.trim().length > 0
      ? input.externalUrl.trim().slice(0, MAX_EXTERNAL_URL_CHARS)
      : uploadedDriveExternalUrl
        ? uploadedDriveExternalUrl.slice(0, MAX_EXTERNAL_URL_CHARS)
        : undefined;

  const finalCloudFileId =
    safeCloudFileId ||
    (uploadedDriveCloudFileId ? uploadedDriveCloudFileId.slice(0, 250) : undefined);

  const safeSubject =
    typeof input.subject === 'string' && input.subject.trim().length > 0
      ? input.subject.trim().slice(0, 100)
      : undefined;

  const safeTopics = normalizeTopics(input.topics);

  const safeIndexingStatus: LibraryIndexingStatus | undefined =
    input.indexingStatus && VALID_INDEXING_STATUSES.has(input.indexingStatus)
      ? input.indexingStatus
      : kind === 'folder'
        ? undefined
        : 'unindexed';

  const safeChunkCount =
    typeof input.chunkCount === 'number' && Number.isFinite(input.chunkCount) && input.chunkCount >= 0
      ? Math.floor(input.chunkCount)
      : undefined;

  const safeSummary =
    typeof input.summary === 'string' && input.summary.trim().length > 0
      ? input.summary.trim().slice(0, MAX_SUMMARY_CHARS)
      : safeTextContent
        ? safeTextContent.replace(/\s+/g, ' ').trim().slice(0, 260)
        : undefined;

  const safeLastError =
    typeof input.lastProcessingError === 'string' && input.lastProcessingError.trim().length > 0
      ? input.lastProcessingError.trim().slice(0, 380)
      : undefined;

  let existingSnap;
  try {
    existingSnap = await getDoc(ref);
  } catch (error) {
    if (newlyUploadedDescriptor) {
      await deleteLibraryFileFromStorage(uid, newlyUploadedDescriptor, {
        driveAccessToken: input.driveAccessToken,
      }).catch(() => undefined);
    }
    handleFirestoreError(error, OperationType.GET, path);
  }

  const existingData = existingSnap.exists() ? (existingSnap.data() as Record<string, any>) : null;
  if (!resolvedStoragePath && existingData?.storagePath && typeof existingData.storagePath === 'string') {
    resolvedStoragePath = existingData.storagePath;
  }
  if (!resolvedStorageProvider && typeof existingData?.storageProvider === 'string') {
    resolvedStorageProvider = existingData.storageProvider as LibraryStorageProvider;
  }
  if (!resolvedStorageBucket && typeof existingData?.storageBucket === 'string') {
    resolvedStorageBucket = existingData.storageBucket;
  }
  if (resolvedIsAppOwnedDriveFile === undefined && typeof existingData?.isAppOwnedDriveFile === 'boolean') {
    resolvedIsAppOwnedDriveFile = existingData.isAppOwnedDriveFile;
  }

  if (existingSnap.exists()) {
    const updatePayload: Record<string, unknown> = {
      title: safeTitle,
      fileName: safeFileName,
      sizeLabel: safeSize,
      folderName: safeFolder,
      updatedAt: serverTimestamp(),
    };
    if (safeImageUrl !== undefined) updatePayload.imageUrl = safeImageUrl;
    if (safeFileDataUrl !== undefined) updatePayload.fileDataUrl = safeFileDataUrl;
    if (safeTextContent !== undefined) updatePayload.textContent = safeTextContent;
    if (safeExternalUrl !== undefined) updatePayload.externalUrl = safeExternalUrl;
    if (finalCloudFileId !== undefined) updatePayload.cloudFileId = finalCloudFileId;
    if (safeSubject !== undefined) updatePayload.subject = safeSubject;
    if (safeTopics !== undefined) updatePayload.topics = safeTopics;
    if (input.indexingStatus !== undefined) updatePayload.indexingStatus = input.indexingStatus;
    if (safeChunkCount !== undefined) updatePayload.chunkCount = safeChunkCount;
    if (resolvedStoragePath !== undefined) updatePayload.storagePath = resolvedStoragePath;
    if (resolvedStorageProvider !== undefined) updatePayload.storageProvider = resolvedStorageProvider;
    if (resolvedStorageBucket !== undefined) updatePayload.storageBucket = resolvedStorageBucket;
    if (safeSummary !== undefined) updatePayload.summary = safeSummary;
    if (input.markProcessingStarted) updatePayload.processingStartedAt = serverTimestamp();
    if (input.markIndexed) updatePayload.indexedAt = serverTimestamp();
    if (input.clearProcessingError && existingData && 'lastProcessingError' in existingData) {
      updatePayload.lastProcessingError = deleteField();
    } else if (safeLastError !== undefined) {
      updatePayload.lastProcessingError = safeLastError;
    }

    try {
      await updateDoc(ref, updatePayload);
    } catch (error) {
      if (newlyUploadedDescriptor) {
        await deleteLibraryFileFromStorage(uid, newlyUploadedDescriptor, {
          driveAccessToken: input.driveAccessToken,
        }).catch(() => undefined);
      }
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
    if (finalCloudFileId !== undefined) createPayload.cloudFileId = finalCloudFileId;
    if (safeSubject !== undefined) createPayload.subject = safeSubject;
    if (safeTopics !== undefined) createPayload.topics = safeTopics;
    if (safeIndexingStatus !== undefined) createPayload.indexingStatus = safeIndexingStatus;
    if (safeChunkCount !== undefined) createPayload.chunkCount = safeChunkCount;
    if (resolvedStoragePath !== undefined) createPayload.storagePath = resolvedStoragePath;
    if (resolvedStorageProvider !== undefined) createPayload.storageProvider = resolvedStorageProvider;
    if (resolvedStorageBucket !== undefined) createPayload.storageBucket = resolvedStorageBucket;
    if (safeSummary !== undefined) createPayload.summary = safeSummary;
    if (input.markProcessingStarted) createPayload.processingStartedAt = serverTimestamp();
    if (input.markIndexed) createPayload.indexedAt = serverTimestamp();
    if (safeLastError !== undefined) createPayload.lastProcessingError = safeLastError;

    try {
      await setDoc(ref, createPayload);
    } catch (error) {
      if (newlyUploadedDescriptor) {
        await deleteLibraryFileFromStorage(uid, newlyUploadedDescriptor, {
          driveAccessToken: input.driveAccessToken,
        }).catch(() => undefined);
      }
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const now = Date.now();
  const savedItem = toLibraryMetadataItem({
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
    externalUrl: safeExternalUrl ?? (typeof existingData?.externalUrl === 'string' ? existingData.externalUrl : undefined),
    cloudFileId: finalCloudFileId ?? (typeof existingData?.cloudFileId === 'string' ? existingData.cloudFileId : undefined),
    subject: safeSubject ?? (typeof existingData?.subject === 'string' ? existingData.subject : undefined),
    topics: safeTopics,
    indexingStatus:
      input.indexingStatus ??
      safeIndexingStatus ??
      (typeof existingData?.indexingStatus === 'string'
        ? (existingData.indexingStatus as LibraryIndexingStatus)
        : undefined),
    chunkCount: safeChunkCount ?? (typeof existingData?.chunkCount === 'number' ? existingData.chunkCount : undefined),
    storagePath: resolvedStoragePath,
    storageProvider: resolvedStorageProvider,
    storageBucket: resolvedStorageBucket,
    isAppOwnedDriveFile: resolvedIsAppOwnedDriveFile,
    summary: safeSummary ?? (typeof existingData?.summary === 'string' ? existingData.summary : undefined),
    processingStartedAtMs: input.markProcessingStarted ? now : toOptionalTimestampMs(existingData?.processingStartedAt),
    indexedAtMs: input.markIndexed ? now : toOptionalTimestampMs(existingData?.indexedAt),
    lastProcessingError: input.clearProcessingError ? undefined : safeLastError,
    hasFullText: Boolean(safeTextContent || existingData?.textContent),
    hasBinaryFile: Boolean(resolvedStoragePath || safeFileDataUrl || safeImageUrl),
    createdAtMs: existingData ? toTimestampMs(existingData.createdAt) : now,
    updatedAtMs: now,
  });

  const prevCached = cachedLibraryByUid.get(uid) || [];
  const nextCached = [savedItem, ...prevCached.filter((i) => i.itemId !== itemId)];
  cachedLibraryByUid.set(uid, nextCached);
  return savedItem;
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
  const docRef = doc(db, 'users', uid, 'library', itemId);
  try {
    const existingSnap = await getDoc(docRef).catch(() => null);
    const existingData = existingSnap?.exists() ? (existingSnap.data() as Record<string, any>) : null;
    const storagePath =
      existingData && typeof existingData.storagePath === 'string'
        ? existingData.storagePath
        : undefined;

    if (storagePath) {
      await deleteLibraryStorageFile(uid, {
        storagePath,
        storageProvider: existingData?.storageProvider,
        storageBucket: existingData?.storageBucket,
        cloudFileId: existingData?.cloudFileId,
        externalUrl: existingData?.externalUrl,
        mimeType: existingData?.mimeType,
        source: existingData?.source,
        isAppOwnedDriveFile: existingData?.isAppOwnedDriveFile,
      }).catch((storageErr) => {
        console.warn('Library remote file delete warning (continuing metadata cleanup):', storageErr);
      });
    }
    await deleteLibraryChunksForItem(uid, itemId);
    await deleteDoc(docRef);

    const prevCached = cachedLibraryByUid.get(uid) || [];
    cachedLibraryByUid.set(uid, prevCached.filter((i) => i.itemId !== itemId));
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

export interface RemoteExtractionResult {
  textContent: string;
  error?: string;
  pageCount?: number;
  model?: string;
}

export async function extractLibraryFileContentDetailedViaApi(params: {
  base64: string;
  mimeType: string;
  fileName: string;
  timeoutMs?: number;
  preferOcr?: boolean;
}): Promise<RemoteExtractionResult> {
  const cleaned = cleanBase64(params.base64);
  if (!cleaned) {
    return { textContent: '', error: `No file payload found for "${params.fileName}".` };
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutHandle =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), params.timeoutMs ?? 25000)
      : undefined;
  try {
    const customApiKey = getUserCustomApiKey();
    const customApiKeys = getGeminiApiKeysArray();

    const endpoint = resolveApiEndpoint('/api/library/extract');
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller?.signal,
      body: JSON.stringify({
        base64: cleaned,
        mimeType: params.mimeType,
        fileName: params.fileName,
        preferOcr: params.preferOcr,
        customApiKey,
        customApiKeys,
      }),
    });
    const data = (await res.json().catch(() => null)) as {
      textContent?: string;
      error?: string;
      pageCount?: number;
      model?: string;
    } | null;
    if (!res.ok) {
      return {
        textContent: '',
        error: data?.error || `Extraction server error (${res.status}) for "${params.fileName}".`,
      };
    }
    const textContent =
      typeof data?.textContent === 'string'
        ? data.textContent.trim().slice(0, MAX_TEXT_CONTENT_CHARS)
        : '';
    if (!textContent) {
      return {
        textContent: '',
        error: `No readable text could be extracted from "${params.fileName}".`,
      };
    }
    return {
      textContent,
      pageCount: typeof data?.pageCount === 'number' ? data.pageCount : undefined,
      model: typeof data?.model === 'string' ? data.model : undefined,
    };
  } catch (err: any) {
    const msg =
      err?.name === 'AbortError'
        ? `Extraction timed out for "${params.fileName}".`
        : err instanceof Error
          ? err.message
          : 'Extraction request failed.';
    return { textContent: '', error: msg };
  } finally {
    if (timeoutHandle !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(timeoutHandle);
    }
  }
}

export async function extractLibraryFileContentViaApi(params: {
  base64: string;
  mimeType: string;
  fileName: string;
  timeoutMs?: number;
}): Promise<string> {
  const res = await extractLibraryFileContentDetailedViaApi(params);
  return res.textContent;
}

export interface ImportLocalFileOptions {
  driveAccessToken?: string | null;
  onEnriched?: (item: LibraryItem) => void;
  onUploadProgress?: (percent: number) => void;
}

export async function importLocalFileToLibraryItem(
  uid: string,
  file: File,
  folderName?: string,
  optionsOrOnEnriched?: ((item: LibraryItem) => void) | ImportLocalFileOptions
): Promise<LibraryItem | null> {
  if (!uid || !file) return null;
  const options: ImportLocalFileOptions =
    typeof optionsOrOnEnriched === 'function'
      ? { onEnriched: optionsOrOnEnriched }
      : (optionsOrOnEnriched || {});
  const { driveAccessToken, onEnriched, onUploadProgress } = options;

  const rawName = (file.name || '').trim() || `file_${Date.now()}`;
  const validation = validateDocumentFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || `Unsupported or invalid file "${rawName}".`);
  }

  const mime = validation.mimeType;
  const isImage = validation.category === 'image';
  const isPdf = validation.category === 'pdf';
  const sizeLabel = formatBytesLabel(file.size);

  if (isImage) {
    const compressedUrl = await compressImageDataUrlForLibrary(file, MAX_IMAGE_DATA_URL_CHARS);
    if (!compressedUrl) {
      throw new Error(`Ntibishobotse gutunganya ifoto "${rawName}". Gerageza indi foto.`);
    }
    const savedImage = await upsertLibraryItemInCloud(uid, {
      title: rawName,
      fileName: rawName,
      kind: 'image',
      mimeType: mime,
      sizeLabel,
      folderName: folderName || 'Images',
      source: 'local_upload',
      imageUrl: compressedUrl,
      rawBlob: file,
      driveAccessToken,
      onUploadProgress,
      indexingStatus: 'processing',
      markProcessingStarted: true,
    });

    if (savedImage) {
      void extractLibraryFileContentDetailedViaApi({
        base64: compressedUrl,
        mimeType: 'image/jpeg',
        fileName: rawName,
        timeoutMs: 25000,
      })
        .then(async (ocrRes) => {
          if (ocrRes.textContent) {
            const updated = await upsertLibraryItemInCloud(uid, {
              itemId: savedImage.itemId,
              title: savedImage.title,
              fileName: savedImage.fileName,
              kind: 'image',
              mimeType: savedImage.mimeType,
              sizeLabel: savedImage.sizeLabel,
              folderName: savedImage.folderName,
              source: 'local_upload',
              imageUrl: compressedUrl,
              storagePath: savedImage.storagePath,
              storageProvider: savedImage.storageProvider,
              storageBucket: savedImage.storageBucket,
              cloudFileId: savedImage.cloudFileId,
              externalUrl: savedImage.externalUrl,
              isAppOwnedDriveFile: savedImage.isAppOwnedDriveFile,
              textContent: ocrRes.textContent,
              indexingStatus: 'pending',
              clearProcessingError: true,
            }).catch(() => null);
            if (updated) onEnriched?.(updated);
          } else if (ocrRes.error) {
            const failed = await upsertLibraryItemInCloud(uid, {
              itemId: savedImage.itemId,
              title: savedImage.title,
              fileName: savedImage.fileName,
              kind: 'image',
              mimeType: savedImage.mimeType,
              sizeLabel: savedImage.sizeLabel,
              folderName: savedImage.folderName,
              source: 'local_upload',
              imageUrl: compressedUrl,
              storagePath: savedImage.storagePath,
              storageProvider: savedImage.storageProvider,
              storageBucket: savedImage.storageBucket,
              cloudFileId: savedImage.cloudFileId,
              externalUrl: savedImage.externalUrl,
              isAppOwnedDriveFile: savedImage.isAppOwnedDriveFile,
              indexingStatus: 'failed',
              lastProcessingError: ocrRes.error,
            }).catch(() => null);
            if (failed) onEnriched?.(failed);
          }
        })
        .catch(() => undefined);
    }

    return savedImage;
  }

  const rawDataUrl = file.size <= MAX_FILE_DATA_URL_CHARS ? await blobToDataUrl(file) : '';
  if (isPdf) {
    await validatePdfHeader(file, rawName);
    const savedPdf = await upsertLibraryItemInCloud(uid, {
      title: rawName,
      fileName: rawName,
      kind: 'document',
      mimeType: 'application/pdf',
      sizeLabel,
      folderName: folderName || 'Documents',
      source: 'local_upload',
      rawBlob: file,
      driveAccessToken,
      onUploadProgress,
      fileDataUrl: rawDataUrl && rawDataUrl.length <= MAX_FILE_DATA_URL_CHARS ? rawDataUrl : undefined,
      textContent:
        !rawDataUrl || rawDataUrl.length > MAX_FILE_DATA_URL_CHARS
          ? `[Document: ${rawName}]\n[Format: PDF Document (${sizeLabel})]`
          : undefined,
      indexingStatus: file.size <= 24 * 1024 * 1024 ? 'processing' : 'failed',
      markProcessingStarted: file.size <= 24 * 1024 * 1024,
      lastProcessingError:
        file.size > 24 * 1024 * 1024
          ? 'PDF exceeds 24 MB extraction payload limit; original file saved in Google Drive.'
          : undefined,
    });

    if (savedPdf && file.size <= 24 * 1024 * 1024) {
      const pdfDataUrl = rawDataUrl || (await blobToDataUrl(file));
      void extractLibraryFileContentDetailedViaApi({
        base64: pdfDataUrl,
        mimeType: 'application/pdf',
        fileName: rawName,
        timeoutMs: 30000,
      })
        .then(async (pdfRes) => {
          if (pdfRes.textContent) {
            const updated = await upsertLibraryItemInCloud(uid, {
              itemId: savedPdf.itemId,
              title: savedPdf.title,
              fileName: savedPdf.fileName,
              kind: 'document',
              mimeType: savedPdf.mimeType,
              sizeLabel: savedPdf.sizeLabel,
              folderName: savedPdf.folderName,
              source: 'local_upload',
              storagePath: savedPdf.storagePath,
              storageProvider: savedPdf.storageProvider,
              storageBucket: savedPdf.storageBucket,
              cloudFileId: savedPdf.cloudFileId,
              externalUrl: savedPdf.externalUrl,
              isAppOwnedDriveFile: savedPdf.isAppOwnedDriveFile,
              fileDataUrl: savedPdf.fileDataUrl,
              textContent: pdfRes.textContent,
              indexingStatus: 'pending',
              clearProcessingError: true,
            }).catch(() => null);
            if (updated) onEnriched?.(updated);
          } else {
            const failed = await upsertLibraryItemInCloud(uid, {
              itemId: savedPdf.itemId,
              title: savedPdf.title,
              fileName: savedPdf.fileName,
              kind: 'document',
              mimeType: savedPdf.mimeType,
              sizeLabel: savedPdf.sizeLabel,
              folderName: savedPdf.folderName,
              source: 'local_upload',
              storagePath: savedPdf.storagePath,
              storageProvider: savedPdf.storageProvider,
              storageBucket: savedPdf.storageBucket,
              cloudFileId: savedPdf.cloudFileId,
              externalUrl: savedPdf.externalUrl,
              isAppOwnedDriveFile: savedPdf.isAppOwnedDriveFile,
              fileDataUrl: savedPdf.fileDataUrl,
              indexingStatus: 'failed',
              lastProcessingError: pdfRes.error || 'PDF text extraction failed.',
            }).catch(() => null);
            if (failed) onEnriched?.(failed);
          }
        })
        .catch(() => undefined);
    }

    return savedPdf;
  }

  // Office (XLSX, XLS, PPTX, DOCX, DOC), SQL, Code, GIS, Structured Text
  const extracted = await extractStructuredDocumentFromFile(file);
  return upsertLibraryItemInCloud(uid, {
    title: rawName,
    fileName: rawName,
    kind: 'document',
    mimeType: extracted.mimeType || mime,
    sizeLabel,
    folderName: folderName || (extracted.category === 'gis' ? 'GIS' : 'Documents'),
    source: 'local_upload',
    rawBlob: file,
    driveAccessToken,
    onUploadProgress,
    fileDataUrl: rawDataUrl && rawDataUrl.length <= MAX_FILE_DATA_URL_CHARS ? rawDataUrl : undefined,
    textContent: extracted.structuredText.slice(0, MAX_TEXT_CONTENT_CHARS),
    summary: extracted.summary,
    subject: extracted.suggestedSubject,
    topics: extracted.suggestedTopics,
    indexingStatus: 'pending',
    lastProcessingError: extracted.warnings?.[0],
  });
}

export async function importLocalFileToFirestoreOnlyFallback(
  uid: string,
  file: File,
  folderName?: string
): Promise<LibraryItem | null> {
  if (!uid || !file) return null;
  const rawName = (file.name || '').trim() || `file_${Date.now()}`;
  const validation = validateDocumentFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || `Unsupported or invalid file "${rawName}".`);
  }

  const mime = validation.mimeType;
  const isImage = validation.category === 'image';
  const isPdf = validation.category === 'pdf';
  const sizeLabel = formatBytesLabel(file.size);

  if (isImage) {
    const compressedUrl = await compressImageDataUrlForLibrary(file, MAX_IMAGE_DATA_URL_CHARS);
    if (!compressedUrl) {
      throw new Error(`Ntibishobotse gutunganya ifoto "${rawName}". Gerageza indi foto.`);
    }
    const ocrRes = await extractLibraryFileContentDetailedViaApi({
      base64: compressedUrl,
      mimeType: 'image/jpeg',
      fileName: rawName,
      timeoutMs: 25000,
    }).catch(() => ({ textContent: '', error: undefined }));

    return upsertLibraryItemInCloud(uid, {
      title: rawName,
      fileName: rawName,
      kind: 'image',
      mimeType: mime,
      sizeLabel,
      folderName: folderName || 'Images',
      source: 'local_upload',
      imageUrl: compressedUrl,
      textContent: ocrRes.textContent || undefined,
      indexingStatus: ocrRes.textContent ? 'pending' : 'unindexed',
      lastProcessingError: ocrRes.error,
      skipBinaryStorageUpload: true,
    });
  }

  const rawDataUrl = file.size <= MAX_FILE_DATA_URL_CHARS ? await blobToDataUrl(file) : '';
  if (isPdf) {
    await validatePdfHeader(file, rawName);
    let extractedText = '';
    let extractionError: string | undefined;
    if (file.size <= 24 * 1024 * 1024) {
      const pdfDataUrl = rawDataUrl || (await blobToDataUrl(file));
      const pdfRes = await extractLibraryFileContentDetailedViaApi({
        base64: pdfDataUrl,
        mimeType: 'application/pdf',
        fileName: rawName,
        timeoutMs: 30000,
      }).catch(() => ({ textContent: '', error: 'PDF extraction failed.' }));
      extractedText = pdfRes.textContent;
      extractionError = pdfRes.error;
    } else {
      extractionError = 'PDF exceeds 24 MB extraction payload limit.';
    }

    return upsertLibraryItemInCloud(uid, {
      title: rawName,
      fileName: rawName,
      kind: 'document',
      mimeType: 'application/pdf',
      sizeLabel,
      folderName: folderName || 'Documents',
      source: 'local_upload',
      fileDataUrl: rawDataUrl && rawDataUrl.length <= MAX_FILE_DATA_URL_CHARS ? rawDataUrl : undefined,
      textContent:
        extractedText || `[Document: ${rawName}]\n[Format: PDF Document (${sizeLabel})]`,
      indexingStatus: extractedText ? 'pending' : 'failed',
      lastProcessingError: extractedText ? undefined : extractionError,
      skipBinaryStorageUpload: true,
    });
  }

  const extracted = await extractStructuredDocumentFromFile(file);
  return upsertLibraryItemInCloud(uid, {
    title: rawName,
    fileName: rawName,
    kind: 'document',
    mimeType: extracted.mimeType || mime,
    sizeLabel,
    folderName: folderName || (extracted.category === 'gis' ? 'GIS' : 'Documents'),
    source: 'local_upload',
    fileDataUrl: rawDataUrl && rawDataUrl.length <= MAX_FILE_DATA_URL_CHARS ? rawDataUrl : undefined,
    textContent: extracted.structuredText.slice(0, MAX_TEXT_CONTENT_CHARS),
    summary: extracted.summary,
    subject: extracted.suggestedSubject,
    topics: extracted.suggestedTopics,
    indexingStatus: 'pending',
    lastProcessingError: extracted.warnings?.[0],
    skipBinaryStorageUpload: true,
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

const GOOGLE_DRIVE_SCOPE = GOOGLE_DRIVE_COMBINED_SCOPES;
const GOOGLE_PHOTOS_SCOPE = 'https://www.googleapis.com/auth/photoslibrary.readonly';

async function verifyRequestedGoogleScope(accessToken: string, scope: string): Promise<string[] | undefined> {
  try {
    const infoRes = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!infoRes.ok) return undefined;
    const info = (await infoRes.json()) as { scope?: string };
    const grantedScopesStr = String(info?.scope || '');
    const grantedList = grantedScopesStr.split(/\s+/).map((s) => s.trim()).filter(Boolean);
    if (
      scope.includes('drive') &&
      grantedScopesStr &&
      !grantedScopesStr.includes('https://www.googleapis.com/auth/drive')
    ) {
      throw new Error(
        'Ntabwo wemereye Izi AI uburenganzira bwo kureba Google Drive. Kuri Google popup emeza akadirishya ka Drive hanyuma wongere.'
      );
    }
    if (
      scope.includes('drive.file') &&
      grantedList.length > 0 &&
      !grantedList.includes('https://www.googleapis.com/auth/drive.file') &&
      !grantedList.includes('https://www.googleapis.com/auth/drive')
    ) {
      throw new Error('DRIVE_SCOPE_INSUFFICIENT');
    }
    if (
      scope.includes('photoslibrary') &&
      grantedScopesStr &&
      !grantedScopesStr.includes('https://www.googleapis.com/auth/photoslibrary')
    ) {
      throw new Error(
        'Ntabwo wemereye Izi AI uburenganzira bwo kureba Google Photos. Kuri Google emeza akadirishya ka Photos hanyuma wongere.'
      );
    }
    return grantedList.length > 0 ? grantedList : undefined;
  } catch (scopeCheckErr: any) {
    if (
      scopeCheckErr instanceof Error &&
      (scopeCheckErr.message === 'DRIVE_SCOPE_INSUFFICIENT' ||
        scopeCheckErr.message.includes('Google Drive') ||
        scopeCheckErr.message.includes('Google Photos'))
    ) {
      throw scopeCheckErr;
    }
    return undefined;
  }
}

export async function requestGoogleCloudAccessToken(
  scope: string,
  options?: { loginHintEmail?: string; forceAccountSelect?: boolean }
): Promise<string> {
  const nativeBridge = typeof window !== 'undefined' ? (window as any).KevinAgentBridge : null;
  if (isCapacitorApkRuntime() && typeof nativeBridge?.startGmailAuth === 'function') {
    try {
      const requestedScopes = scope.split(/\s+/).filter(Boolean);
      const nativeAuth = await requestNativeGoogleOAuthToken(requestedScopes, {
        loginHint: options?.loginHintEmail || auth.currentUser?.email || undefined,
        forceAccountSelect: options?.forceAccountSelect,
      });
      const granted = await verifyRequestedGoogleScope(nativeAuth.accessToken, scope);
      if (scope.includes('drive')) {
        setInMemoryDriveStorageAuth(nativeAuth.accessToken, { grantedScopes: granted });
      }
      if (!auth.currentUser && nativeAuth.idToken) {
        await signInWithCredential(
          auth,
          GoogleAuthProvider.credential(nativeAuth.idToken, nativeAuth.accessToken)
        ).catch(() => undefined);
      }
      return nativeAuth.accessToken;
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
        throw new Error('Guhuza Google byahagaritswe.');
      }
      throw new Error(err?.message || 'Byanze guhuza na Google.');
    }
  }

  const provider = new GoogleAuthProvider();
  for (const s of scope.split(/\s+/).filter(Boolean)) {
    provider.addScope(s);
  }

  const currentUser = auth.currentUser;
  const userEmail = options?.loginHintEmail || currentUser?.email || undefined;
  provider.setCustomParameters({
    prompt: options?.forceAccountSelect ? 'select_account consent' : (userEmail ? 'consent' : 'consent select_account'),
    include_granted_scopes: 'true',
    ...(userEmail && !options?.forceAccountSelect ? { login_hint: userEmail } : {}),
  });

  const resolver = SafePopupRedirectResolver as unknown as PopupRedirectResolver;

  try {
    let result: any = null;
    const isGoogleLinked = currentUser?.providerData?.some((p) => p.providerId === 'google.com');

    if (currentUser && isGoogleLinked && !options?.forceAccountSelect) {
      try {
        result = await reauthenticateWithPopup(currentUser, provider, resolver);
      } catch (reauthErr: any) {
        if (reauthErr?.code === 'auth/popup-closed-by-user' || reauthErr?.code === 'auth/cancelled-popup-request') {
          throw reauthErr;
        }
        result = await signInWithPopup(auth, provider, resolver);
      }
    } else if (currentUser && !isGoogleLinked) {
      // Email/password signed-in users: request OAuth token via preloaded GIS synchronously on click
      // (without awaiting script load so the browser never blocks the popup), falling back to Firebase popup.
      if ((window as any).google?.accounts?.oauth2?.initTokenClient) {
        const gisToken = await requestInteractiveGisToken(scope, userEmail, options?.forceAccountSelect).catch(() => null);
        if (gisToken) {
          const granted = await verifyRequestedGoogleScope(gisToken, scope);
          if (scope.includes('drive')) {
            setInMemoryDriveStorageAuth(gisToken, { grantedScopes: granted });
          }
          return gisToken;
        }
      }
      result = await signInWithPopup(auth, provider, resolver);
    } else {
      result = await signInWithPopup(auth, provider, resolver);
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Nta Google OAuth access token yabonetse.');
    }

    const granted = await verifyRequestedGoogleScope(credential.accessToken, scope);
    if (scope.includes('drive')) {
      setInMemoryDriveStorageAuth(credential.accessToken, { grantedScopes: granted });
    }

    return credential.accessToken;
  } catch (err: any) {
    if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
      throw new Error('Guhuza Google byahagaritswe.');
    }
    if (err?.code === 'auth/popup-blocked') {
      throw new Error('Browser yabujije popup ya Google. Nyamuneka emerera popups kuri iyi paji maze wongere ukande.');
    }
    throw new Error(err?.message || 'Byanze guhuza na Google.');
  }
}

async function requestInteractiveGisToken(
  scope: string,
  loginHintEmail?: string,
  forceAccountSelect?: boolean
): Promise<string | null> {
  if (typeof window === 'undefined' || isCapacitorApkRuntime()) return null;
  const clientId = String((firebaseConfig as any).oAuthClientId || '').trim();
  if (!clientId) return null;
  const oauth2 = (window as any).google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) return null;

  return new Promise<string | null>((resolve, reject) => {
    let settled = false;
    const finish = (token: string | null, err?: Error) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(token);
    };
    const timer = setTimeout(() => finish(null), 60_000);
    try {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope,
        ...(loginHintEmail && !forceAccountSelect ? { hint: loginHintEmail } : {}),
        prompt: forceAccountSelect ? 'select_account consent' : 'consent',
        callback: (resp: any) => {
          clearTimeout(timer);
          if (resp && !resp.error && typeof resp.access_token === 'string' && resp.access_token) {
            if (scope.includes('drive') && typeof resp.scope === 'string') {
              setInMemoryDriveStorageAuth(resp.access_token, {
                grantedScopes: resp.scope.split(/\s+/).filter(Boolean),
              });
            }
            finish(resp.access_token);
          } else {
            finish(null);
          }
        },
        error_callback: (errResp: any) => {
          clearTimeout(timer);
          if (errResp?.type === 'popup_closed') {
            finish(null, new Error('Guhuza Google byahagaritswe.'));
          } else {
            finish(null);
          }
        },
      });
      client.requestAccessToken({ prompt: forceAccountSelect ? 'select_account consent' : 'consent' });
    } catch {
      clearTimeout(timer);
      finish(null);
    }
  });
}

export interface DriveFolderBreadcrumb {
  id: string;
  name: string;
}

export interface GoogleDriveAccountProfile {
  emailAddress?: string;
  displayName?: string;
}

export async function fetchGoogleDriveAccountProfile(
  accessToken: string
): Promise<GoogleDriveAccountProfile | null> {
  if (!accessToken) return null;
  try {
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: GoogleDriveAccountProfile };
    return data?.user || null;
  } catch {
    return null;
  }
}

export async function listGoogleDriveFiles(
  accessToken: string,
  options?: string | { searchTerm?: string; parentFolderId?: string; pageSize?: number }
): Promise<GoogleDriveRemoteFile[]> {
  const searchTerm = typeof options === 'string' ? options.trim() : (options?.searchTerm || '').trim();
  const parentFolderId = typeof options === 'object' && options?.parentFolderId ? options.parentFolderId.trim() : '';
  const pageSize = typeof options === 'object' && options?.pageSize ? Math.min(100, Math.max(10, options.pageSize)) : 100;

  let q = 'trashed = false';
  if (searchTerm) {
    const safeTerm = searchTerm.replace(/'/g, "\\'");
    q += ` and name contains '${safeTerm}'`;
  } else if (parentFolderId === 'all') {
    q = 'trashed = false';
  } else if (parentFolderId === 'shared') {
    q = 'sharedWithMe = true and trashed = false';
  } else if (parentFolderId && parentFolderId !== 'root') {
    q += ` and '${parentFolderId}' in parents`;
  } else {
    q += " and 'root' in parents";
  }

  const url =
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}` +
    `&pageSize=${pageSize}` +
    `&includeItemsFromAllDrives=true&supportsAllDrives=true&corpora=user` +
    `&orderBy=${encodeURIComponent('folder,modifiedTime desc')}` +
    `&fields=${encodeURIComponent('files(id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink,parents,shortcutDetails(targetId,targetMimeType))')}`;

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
    if (res.status === 401 || msg.toLowerCase().includes('invalid credentials')) {
      throw new Error('DRIVE_TOKEN_EXPIRED');
    }
    if (
      res.status === 403 &&
      (msg.includes('insufficient') || msg.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT'))
    ) {
      throw new Error('DRIVE_SCOPE_INSUFFICIENT');
    }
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
      shortcutDetails?: {
        targetId?: string;
        targetMimeType?: string;
      };
    }>;
  };

  const parsedList = (data.files || []).map((f) => {
    const effectiveMime =
      f.mimeType === 'application/vnd.google-apps.shortcut' && f.shortcutDetails?.targetMimeType
        ? f.shortcutDetails.targetMimeType
        : f.mimeType;
    const isFolder = effectiveMime === 'application/vnd.google-apps.folder';
    let sizeLabel = 'File';
    if (isFolder) sizeLabel = 'Folder';
    else if (effectiveMime === 'application/vnd.google-apps.document') sizeLabel = 'Google Doc';
    else if (effectiveMime === 'application/vnd.google-apps.spreadsheet') sizeLabel = 'Google Sheet';
    else if (effectiveMime === 'application/vnd.google-apps.presentation') sizeLabel = 'Google Slides';
    else sizeLabel = formatBytesLabel(f.size);

    return {
      id: f.shortcutDetails?.targetId || f.id,
      name: f.name,
      mimeType: effectiveMime,
      isFolder,
      sizeBytes: f.size ? Number(f.size) : undefined,
      sizeLabel,
      modifiedTime: f.modifiedTime,
      webViewLink: f.webViewLink,
      thumbnailLink: f.thumbnailLink,
      parents: f.parents,
      parentId: Array.isArray(f.parents) && f.parents[0] ? f.parents[0] : undefined,
      shortcutTargetId: f.shortcutDetails?.targetId,
      shortcutTargetMimeType: f.shortcutDetails?.targetMimeType,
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
  folderName = 'Google Drive',
  options?: {
    skipExtractionBlock?: boolean;
    onEnriched?: (item: LibraryItem) => void;
    onChildSaved?: (item: LibraryItem) => void;
    onUploadProgress?: (percent: number) => void;
  }
): Promise<LibraryItem | null> {
  const skipExtractionBlock = options?.skipExtractionBlock !== false;

  if (driveFile.isFolder) {
    options?.onUploadProgress?.(50);
    const folderItem = await createLibraryFolderInCloud(uid, driveFile.name);
    options?.onUploadProgress?.(100);
    // Import child files inside this Drive folder asynchronously so Bika responds immediately
    void (async () => {
      try {
        const childFiles = await listGoogleDriveFiles(accessToken, {
          parentFolderId: driveFile.id,
          pageSize: 20,
        });
        const nonFolders = childFiles.filter((c) => !c.isFolder).slice(0, 15);
        for (const child of nonFolders) {
          const savedChild = await importGoogleDriveFileToLibrary(
            uid,
            accessToken,
            child,
            driveFile.name,
            {
              skipExtractionBlock: true,
              onEnriched: options?.onEnriched,
            }
          ).catch(() => null);
          if (savedChild) {
            options?.onChildSaved?.(savedChild);
          }
        }
      } catch {
        // Ignore background child fetch errors so folder creation itself still succeeds
      }
    })();
    return folderItem;
  }

  options?.onUploadProgress?.(15);
  const resolvedDriveFile = await resolveGoogleDriveTargetFile(accessToken, driveFile);
  const isGoogleDoc = resolvedDriveFile.mimeType === 'application/vnd.google-apps.document';
  const isGoogleSheet = resolvedDriveFile.mimeType === 'application/vnd.google-apps.spreadsheet';
  const isGoogleSlide = resolvedDriveFile.mimeType === 'application/vnd.google-apps.presentation';
  const isImage = resolvedDriveFile.mimeType.startsWith('image/');
  const isPdf =
    resolvedDriveFile.mimeType === 'application/pdf' ||
    resolvedDriveFile.name.toLowerCase().endsWith('.pdf');

  // 1. Google Workspace formats (Docs, Sheets, Slides) export
  if (isGoogleDoc || isGoogleSheet || isGoogleSlide) {
    options?.onUploadProgress?.(45);
    const exportMime = isGoogleSheet ? 'text/csv' : 'text/plain';
    const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(resolvedDriveFile.id)}/export?mimeType=${encodeURIComponent(exportMime)}`;
    const res = await fetch(exportUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      if (res.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
      throw new Error(`Byanze gusoma dosiye ya Google Workspace (${res.status}).`);
    }
    const text = (await res.text()).slice(0, MAX_TEXT_CONTENT_CHARS);
    const ext = isGoogleSheet ? 'csv' : 'txt';
    options?.onUploadProgress?.(90);
    const savedWorkspace = await upsertLibraryItemInCloud(uid, {
      title: resolvedDriveFile.name,
      fileName: `${resolvedDriveFile.name}.${ext}`,
      kind: 'document',
      mimeType: exportMime,
      sizeLabel: formatBytesLabel(text.length),
      folderName,
      source: 'google_drive',
      textContent: text || `Google Drive file: ${resolvedDriveFile.name}`,
      externalUrl: resolvedDriveFile.webViewLink,
      cloudFileId: resolvedDriveFile.id,
      storagePath: resolvedDriveFile.id,
      storageProvider: 'google_drive',
      storageBucket: 'google_drive',
      isAppOwnedDriveFile: false,
      indexingStatus: 'pending',
    });
    options?.onUploadProgress?.(100);
    return savedWorkspace;
  }

  // 2. Binary download
  options?.onUploadProgress?.(35);
  const downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(resolvedDriveFile.id)}?alt=media&supportsAllDrives=true`;
  const res = await fetch(downloadUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    if (res.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
    throw new Error(`Byanze gukurura dosiye muri Google Drive (${res.status}).`);
  }
  const blob = await res.blob();
  options?.onUploadProgress?.(65);

  // 3. Binary & text documents + Office/SQL/Code/GIS/Image/PDF from Google Drive
  const resolvedMime = inferMimeTypeFromFileName(resolvedDriveFile.name, resolvedDriveFile.mimeType);
  const fileObj = new File([blob], resolvedDriveFile.name, { type: resolvedMime });

  // 4. Image
  if (isImage) {
    const compressedUrl = await compressImageDataUrlForLibrary(blob, MAX_IMAGE_DATA_URL_CHARS);
    let extractedOcr = '';
    let ocrError: string | undefined;
    if (!skipExtractionBlock && compressedUrl) {
      const ocrRes = await extractLibraryFileContentDetailedViaApi({
        base64: compressedUrl,
        mimeType: 'image/jpeg',
        fileName: resolvedDriveFile.name,
        timeoutMs: 25000,
      });
      extractedOcr = ocrRes.textContent;
      ocrError = ocrRes.error;
    }
    options?.onUploadProgress?.(90);
    const savedImg = await upsertLibraryItemInCloud(uid, {
      title: resolvedDriveFile.name,
      fileName: resolvedDriveFile.name,
      kind: 'image',
      mimeType: resolvedMime || 'image/jpeg',
      sizeLabel: formatBytesLabel(blob.size),
      folderName,
      source: 'google_drive',
      imageUrl: compressedUrl,
      textContent: extractedOcr || undefined,
      indexingStatus: extractedOcr ? 'pending' : ocrError ? 'failed' : skipExtractionBlock ? 'processing' : 'unindexed',
      markProcessingStarted: skipExtractionBlock && Boolean(compressedUrl),
      lastProcessingError: ocrError,
      externalUrl: resolvedDriveFile.webViewLink,
      cloudFileId: resolvedDriveFile.id,
      storagePath: resolvedDriveFile.id,
      storageProvider: 'google_drive',
      storageBucket: 'google_drive',
      isAppOwnedDriveFile: false,
    });
    options?.onUploadProgress?.(100);
    if (skipExtractionBlock && savedImg && compressedUrl) {
      void extractLibraryFileContentDetailedViaApi({
        base64: compressedUrl,
        mimeType: 'image/jpeg',
        fileName: resolvedDriveFile.name,
        timeoutMs: 25000,
      })
        .then(async (bgRes) => {
          const updated = await upsertLibraryItemInCloud(uid, {
            itemId: savedImg.itemId,
            title: savedImg.title,
            fileName: savedImg.fileName,
            kind: 'image',
            mimeType: savedImg.mimeType,
            sizeLabel: savedImg.sizeLabel,
            folderName: savedImg.folderName,
            source: 'google_drive',
            imageUrl: compressedUrl,
            storagePath: savedImg.storagePath,
            storageProvider: savedImg.storageProvider,
            storageBucket: savedImg.storageBucket,
            isAppOwnedDriveFile: false,
            textContent: bgRes.textContent || undefined,
            indexingStatus: bgRes.textContent ? 'pending' : 'failed',
            clearProcessingError: Boolean(bgRes.textContent),
            lastProcessingError: bgRes.textContent ? undefined : bgRes.error || 'Image OCR failed.',
            externalUrl: resolvedDriveFile.webViewLink,
            cloudFileId: resolvedDriveFile.id,
          }).catch(() => null);
          if (updated) options?.onEnriched?.(updated);
        })
        .catch(() => undefined);
    }
    return savedImg;
  }

  // 5. PDF & general multi-format documents (Office, SQL, Code, GIS, Text)
  const rawDataUrl = blob.size <= MAX_FILE_DATA_URL_CHARS ? await blobToDataUrl(blob) : '';
  let extractedText = '';
  let extractedSummary: string | undefined;
  let extractedSubject: string | undefined;
  let extractedTopics: string[] | undefined;
  let extractionError: string | undefined;

  if (isPdf) {
    if (!skipExtractionBlock && blob.size <= 24 * 1024 * 1024) {
      const pdfDataUrl = rawDataUrl || (await blobToDataUrl(blob));
      const pdfRes = await extractLibraryFileContentDetailedViaApi({
        base64: pdfDataUrl,
        mimeType: 'application/pdf',
        fileName: resolvedDriveFile.name,
        timeoutMs: 25000,
      });
      extractedText = pdfRes.textContent;
      extractionError = pdfRes.error;
    }
  } else {
    try {
      const structured = await extractStructuredDocumentFromFile(fileObj);
      extractedText = structured.structuredText.slice(0, MAX_TEXT_CONTENT_CHARS);
      extractedSummary = structured.summary;
      extractedSubject = structured.suggestedSubject;
      extractedTopics = structured.suggestedTopics;
      extractionError = structured.warnings?.[0];
    } catch (err) {
      extractionError = err instanceof Error ? err.message : `Failed to parse "${resolvedDriveFile.name}".`;
    }
  }

  const initialStatus: LibraryIndexingStatus = isPdf
    ? extractedText
      ? 'pending'
      : extractionError
        ? 'failed'
        : skipExtractionBlock && blob.size <= 24 * 1024 * 1024
          ? 'processing'
          : 'unindexed'
    : extractedText
      ? 'pending'
      : 'failed';

  options?.onUploadProgress?.(90);
  const savedDoc = await upsertLibraryItemInCloud(uid, {
    title: resolvedDriveFile.name,
    fileName: resolvedDriveFile.name,
    kind: 'document',
    mimeType: resolvedMime || 'application/pdf',
    sizeLabel: formatBytesLabel(blob.size),
    folderName,
    source: 'google_drive',
    fileDataUrl: rawDataUrl && rawDataUrl.length <= MAX_FILE_DATA_URL_CHARS ? rawDataUrl : undefined,
    textContent:
      extractedText ||
      (isPdf
        ? `[Document: ${resolvedDriveFile.name}]\n[Format: Google Drive PDF (${formatBytesLabel(blob.size)})]`
        : undefined),
    summary: extractedSummary,
    subject: extractedSubject,
    topics: extractedTopics,
    indexingStatus: initialStatus,
    markProcessingStarted: initialStatus === 'processing',
    lastProcessingError: extractionError,
    externalUrl: resolvedDriveFile.webViewLink,
    cloudFileId: resolvedDriveFile.id,
    storagePath: resolvedDriveFile.id,
    storageProvider: 'google_drive',
    storageBucket: 'google_drive',
    isAppOwnedDriveFile: false,
  });
  options?.onUploadProgress?.(100);

  if (skipExtractionBlock && isPdf && savedDoc && blob.size <= 24 * 1024 * 1024) {
    void (async () => {
      const pdfDataUrl = rawDataUrl || (await blobToDataUrl(blob));
      return extractLibraryFileContentDetailedViaApi({
        base64: pdfDataUrl,
        mimeType: 'application/pdf',
        fileName: resolvedDriveFile.name,
        timeoutMs: 30000,
      });
    })()
      .then(async (bgRes) => {
        const updated = await upsertLibraryItemInCloud(uid, {
          itemId: savedDoc.itemId,
          title: savedDoc.title,
          fileName: savedDoc.fileName,
          kind: 'document',
          mimeType: savedDoc.mimeType,
          sizeLabel: savedDoc.sizeLabel,
          folderName: savedDoc.folderName,
          source: 'google_drive',
          storagePath: savedDoc.storagePath,
          storageProvider: savedDoc.storageProvider,
          storageBucket: savedDoc.storageBucket,
          isAppOwnedDriveFile: false,
          fileDataUrl: savedDoc.fileDataUrl,
          textContent: bgRes.textContent || undefined,
          indexingStatus: bgRes.textContent ? 'pending' : 'failed',
          clearProcessingError: Boolean(bgRes.textContent),
          lastProcessingError: bgRes.textContent ? undefined : bgRes.error || 'PDF extraction failed.',
          externalUrl: resolvedDriveFile.webViewLink,
          cloudFileId: resolvedDriveFile.id,
        }).catch(() => null);
        if (updated) options?.onEnriched?.(updated);
      })
      .catch(() => undefined);
  }

  return savedDoc;
}

export async function importGoogleDriveFileToFirestoreOnlyFallback(
  uid: string,
  accessToken: string,
  driveFile: GoogleDriveRemoteFile,
  folderName = 'Google Drive'
): Promise<LibraryItem | null> {
  const imported = await importGoogleDriveFileToLibrary(uid, accessToken, driveFile, folderName, {
    skipExtractionBlock: true,
  }).catch(() => null);
  if (imported) return imported;

  return upsertLibraryItemInCloud(uid, {
    title: driveFile.name,
    fileName: driveFile.name,
    kind: driveFile.mimeType.startsWith('image/') ? 'image' : 'document',
    mimeType: driveFile.mimeType || 'application/octet-stream',
    sizeLabel: driveFile.sizeLabel || 'File',
    folderName,
    source: 'google_drive',
    textContent: `[Google Drive File: ${driveFile.name}]${driveFile.webViewLink ? `\n[Link: ${driveFile.webViewLink}]` : ''}`,
    externalUrl: driveFile.webViewLink,
    cloudFileId: driveFile.id,
    storagePath: driveFile.id,
    storageProvider: 'google_drive',
    storageBucket: 'google_drive',
    isAppOwnedDriveFile: false,
    indexingStatus: 'pending',
    skipBinaryStorageUpload: true,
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
  folderName = 'Google Photos',
  options?: {
    skipExtractionBlock?: boolean;
    onEnriched?: (item: LibraryItem) => void;
  }
): Promise<LibraryItem | null> {
  const skipExtractionBlock = options?.skipExtractionBlock !== false;
  const fetchUrl = `${photo.baseUrl}=w1280-h1280`;
  const res = await fetch(fetchUrl);
  if (!res.ok) {
    throw new Error(`Byanze gukurura ifoto muri Google Photos (${res.status}).`);
  }
  const blob = await res.blob();
  const compressedUrl = await compressImageDataUrlForLibrary(blob, MAX_IMAGE_DATA_URL_CHARS);
  let extractedOcr = '';
  let ocrError: string | undefined;
  if (!skipExtractionBlock && compressedUrl) {
    const ocrRes = await extractLibraryFileContentDetailedViaApi({
      base64: compressedUrl,
      mimeType: 'image/jpeg',
      fileName: photo.filename,
      timeoutMs: 25000,
    });
    extractedOcr = ocrRes.textContent;
    ocrError = ocrRes.error;
  }
  const savedPhoto = await upsertLibraryItemInCloud(uid, {
    title: photo.filename,
    fileName: photo.filename,
    kind: 'image',
    mimeType: photo.mimeType || 'image/jpeg',
    sizeLabel: formatBytesLabel(blob.size),
    folderName,
    source: 'google_photos',
    imageUrl: compressedUrl,
    rawBlob: blob,
    textContent: extractedOcr || undefined,
    indexingStatus: extractedOcr ? 'pending' : ocrError ? 'failed' : skipExtractionBlock ? 'processing' : 'unindexed',
    markProcessingStarted: skipExtractionBlock && Boolean(compressedUrl),
    lastProcessingError: ocrError,
    externalUrl: photo.productUrl,
    cloudFileId: photo.id,
  });

  if (skipExtractionBlock && savedPhoto && compressedUrl) {
    void extractLibraryFileContentDetailedViaApi({
      base64: compressedUrl,
      mimeType: 'image/jpeg',
      fileName: photo.filename,
      timeoutMs: 25000,
    })
      .then(async (bgRes) => {
        const updated = await upsertLibraryItemInCloud(uid, {
          itemId: savedPhoto.itemId,
          title: savedPhoto.title,
          fileName: savedPhoto.fileName,
          kind: 'image',
          mimeType: savedPhoto.mimeType,
          sizeLabel: savedPhoto.sizeLabel,
          folderName: savedPhoto.folderName,
          source: 'google_photos',
          imageUrl: compressedUrl,
          storagePath: savedPhoto.storagePath,
          textContent: bgRes.textContent || undefined,
          indexingStatus: bgRes.textContent ? 'pending' : 'failed',
          clearProcessingError: Boolean(bgRes.textContent),
          lastProcessingError: bgRes.textContent ? undefined : bgRes.error || 'Google Photo OCR failed.',
          externalUrl: photo.productUrl,
          cloudFileId: photo.id,
        }).catch(() => null);
        if (updated) options?.onEnriched?.(updated);
      })
      .catch(() => undefined);
  }

  return savedPhoto;
}

let memoryCachedDriveToken: string | null = null;
let memoryCachedDriveFiles: GoogleDriveRemoteFile[] = [];
let memoryCachedDriveAccountEmail: string | null = null;
const memoryCachedDriveFileTexts = new Map<string, string>();
let gisClientLoadPromise: Promise<boolean> | null = null;

function ensureGoogleIdentityScriptLoaded(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  const win = window as any;
  if (win.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve(true);
  }
  if (gisClientLoadPromise) return gisClientLoadPromise;
  gisClientLoadPromise = new Promise<boolean>((resolve) => {
    try {
      const existing = document.querySelector('script[src*="accounts.google.com/gsi/client"]');
      if (existing) {
        const start = Date.now();
        const check = () => {
          if ((window as any).google?.accounts?.oauth2?.initTokenClient) {
            resolve(true);
          } else if (Date.now() - start > 2000) {
            resolve(false);
          } else {
            setTimeout(check, 60);
          }
        };
        check();
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      const timer = setTimeout(() => resolve(false), 2200);
      script.onload = () => {
        clearTimeout(timer);
        resolve(Boolean((window as any).google?.accounts?.oauth2?.initTokenClient));
      };
      script.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
      document.head.appendChild(script);
    } catch {
      resolve(false);
    }
  });
  return gisClientLoadPromise;
}

export async function trySilentGoogleDriveToken(_loginHintEmail?: string): Promise<string | null> {
  if (typeof window === 'undefined' || isCapacitorApkRuntime()) return memoryCachedDriveToken;
  const uid = auth.currentUser?.uid || '';
  if (memoryCachedDriveToken) {
    setInMemoryDriveStorageAuth(memoryCachedDriveToken);
    return memoryCachedDriveToken;
  }
  if (uid) {
    const existingSession = readSessionOAuthToken(uid, 'drive');
    if (existingSession?.token) {
      memoryCachedDriveToken = existingSession.token;
      setInMemoryDriveStorageAuth(existingSession.token, {
        expiresAtMs: existingSession.expiresAt,
        grantedScopes: existingSession.grantedScopes,
      });
      return existingSession.token;
    }
  }
  // Never call GIS requestAccessToken({ prompt: '' }) outside a user gesture:
  // GIS opens a popup window that browsers block automatically on startup/async flows.
  return null;
}

export function getCachedGoogleDriveToken(): string | null {
  return memoryCachedDriveToken;
}

export function getCachedGoogleDriveFiles(): GoogleDriveRemoteFile[] {
  return memoryCachedDriveFiles;
}

export function getCachedGoogleDriveAccountEmail(): string | null {
  return memoryCachedDriveAccountEmail;
}

export function setCachedGoogleDriveData(
  token?: string | null,
  files?: GoogleDriveRemoteFile[],
  accountEmail?: string | null
): void {
  if (token !== undefined) {
    memoryCachedDriveToken = token;
    if (token) {
      setInMemoryDriveStorageAuth(token);
    } else {
      clearInMemoryDriveStorageAuth();
    }
  }
  if (files !== undefined) memoryCachedDriveFiles = files;
  if (accountEmail !== undefined) memoryCachedDriveAccountEmail = accountEmail;
}

interface PersistedDriveIntegrationRecord {
  connected: boolean;
  accountEmail?: string;
  accountName?: string;
  tokenExpiresAt?: number;
  lastFolderId?: string;
  lastFolderName?: string;
  cachedItems?: GoogleDriveRemoteFile[];
}

function getDriveLocalCacheKey(uid: string): string {
  return `izi_ai_drive_state_${uid}`;
}

function getOAuthSessionTokenKey(uid: string, provider: 'drive' | 'photos'): string {
  return `izi_ai_${provider}_session_${uid}`;
}

function writeSessionOAuthToken(
  uid: string,
  provider: 'drive' | 'photos',
  token: string | null,
  expiresAt?: number,
  grantedScopes?: string[]
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const key = getOAuthSessionTokenKey(uid, provider);
    if (!token) {
      window.sessionStorage.removeItem(key);
      return;
    }
    window.sessionStorage.setItem(
      key,
      JSON.stringify({
        token,
        expiresAt: expiresAt || Date.now() + 55 * 60 * 1000,
        ...(Array.isArray(grantedScopes) && grantedScopes.length > 0 ? { grantedScopes } : {}),
      })
    );
  } catch {
    // ignore sessionStorage restrictions
  }
}

function readSessionOAuthToken(
  uid: string,
  provider: 'drive' | 'photos'
): { token: string; expiresAt?: number; grantedScopes?: string[] } | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.sessionStorage.getItem(getOAuthSessionTokenKey(uid, provider));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string; expiresAt?: number; grantedScopes?: unknown };
    if (!parsed?.token || typeof parsed.token !== 'string') return null;
    if (typeof parsed.expiresAt === 'number' && parsed.expiresAt <= Date.now()) {
      window.sessionStorage.removeItem(getOAuthSessionTokenKey(uid, provider));
      return null;
    }
    const grantedScopes = Array.isArray(parsed.grantedScopes)
      ? parsed.grantedScopes.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : undefined;
    return { token: parsed.token, expiresAt: parsed.expiresAt, grantedScopes };
  } catch {
    return null;
  }
}

function sanitizeCachedDriveItemsForFirestore(files: GoogleDriveRemoteFile[]): Array<Record<string, unknown>> {
  return (files || []).slice(0, 100).map((f) => {
    const entry: Record<string, unknown> = {
      id: String(f.id || '').slice(0, 250),
      name: String(f.name || 'Untitled').slice(0, 195),
      mimeType: String(f.mimeType || 'application/octet-stream').slice(0, 120),
      isFolder: Boolean(f.isFolder),
      sizeLabel: String(f.sizeLabel || 'File').slice(0, 30),
    };
    const pid = f.parentId || (Array.isArray(f.parents) && f.parents[0] ? f.parents[0] : '');
    if (pid) entry.parentId = String(pid).slice(0, 250);
    if (f.webViewLink) entry.webViewLink = String(f.webViewLink).slice(0, 490);
    return entry;
  });
}

function writeDriveStateToLocalCache(uid: string, state: PersistedDriveIntegrationRecord): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    // Never persist private OAuth access tokens to localStorage
    const sanitizedState: PersistedDriveIntegrationRecord = {
      connected: Boolean(state.connected),
      accountEmail: state.accountEmail,
      accountName: state.accountName,
      tokenExpiresAt: state.tokenExpiresAt,
      lastFolderId: state.lastFolderId,
      lastFolderName: state.lastFolderName,
      cachedItems: state.cachedItems,
    };
    localStorage.setItem(getDriveLocalCacheKey(uid), JSON.stringify(sanitizedState));
  } catch {
    // ignore quota errors
  }
}

function readDriveStateFromLocalCache(uid: string): PersistedDriveIntegrationRecord | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = localStorage.getItem(getDriveLocalCacheKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, any>;
    if (!parsed || typeof parsed !== 'object') return null;
    const cleanRecord: PersistedDriveIntegrationRecord = {
      connected: Boolean(parsed.connected),
      accountEmail: typeof parsed.accountEmail === 'string' ? parsed.accountEmail : undefined,
      accountName: typeof parsed.accountName === 'string' ? parsed.accountName : undefined,
      tokenExpiresAt: typeof parsed.tokenExpiresAt === 'number' ? parsed.tokenExpiresAt : undefined,
      lastFolderId: typeof parsed.lastFolderId === 'string' ? parsed.lastFolderId : undefined,
      lastFolderName: typeof parsed.lastFolderName === 'string' ? parsed.lastFolderName : undefined,
      cachedItems: Array.isArray(parsed.cachedItems) ? parsed.cachedItems : undefined,
    };
    if ('accessToken' in parsed) {
      writeDriveStateToLocalCache(uid, cleanRecord);
    }
    return cleanRecord;
  } catch {
    return null;
  }
}

export async function fetchUserDriveIntegrationFromCloud(
  uid: string
): Promise<PersistedDriveIntegrationRecord | null> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return null;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return null;

  const path = `users/${uid}/integrations/googleDrive`;
  const ref = doc(db, 'users', uid, 'integrations', 'googleDrive');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, any>;

    // Scrub any legacy OAuth accessToken previously persisted in Firestore
    if ('accessToken' in data) {
      void updateDoc(ref, {
        accessToken: deleteField(),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }

    const cachedItems: GoogleDriveRemoteFile[] = Array.isArray(data.cachedItems)
      ? data.cachedItems
          .filter((item: any) => item && typeof item.id === 'string' && typeof item.name === 'string')
          .map((item: any) => ({
            id: String(item.id),
            name: String(item.name),
            mimeType: String(item.mimeType || 'application/octet-stream'),
            isFolder: Boolean(item.isFolder),
            sizeLabel: String(item.sizeLabel || (item.isFolder ? 'Folder' : 'File')),
            webViewLink: typeof item.webViewLink === 'string' ? item.webViewLink : undefined,
            parentId: typeof item.parentId === 'string' ? item.parentId : undefined,
            parents: typeof item.parentId === 'string' ? [item.parentId] : undefined,
          }))
      : [];
    const record: PersistedDriveIntegrationRecord = {
      connected: Boolean(data.connected),
      accountEmail: typeof data.accountEmail === 'string' && data.accountEmail ? data.accountEmail : undefined,
      accountName: typeof data.accountName === 'string' && data.accountName ? data.accountName : undefined,
      tokenExpiresAt: typeof data.tokenExpiresAt === 'number' ? data.tokenExpiresAt : undefined,
      lastFolderId: typeof data.lastFolderId === 'string' && data.lastFolderId ? data.lastFolderId : undefined,
      lastFolderName: typeof data.lastFolderName === 'string' && data.lastFolderName ? data.lastFolderName : undefined,
      cachedItems,
    };
    writeDriveStateToLocalCache(uid, record);
    return record;
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.GET, path);
    } catch {
      console.warn('Drive integration load warning:', err);
    }
    return readDriveStateFromLocalCache(uid);
  }
}

export async function saveUserDriveIntegrationToCloud(
  uid: string,
  state: PersistedDriveIntegrationRecord
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid)) return;
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;

  writeDriveStateToLocalCache(uid, state);

  const path = `users/${uid}/integrations/googleDrive`;
  const ref = doc(db, 'users', uid, 'integrations', 'googleDrive');
  const sanitizedItems = state.cachedItems ? sanitizeCachedDriveItemsForFirestore(state.cachedItems) : [];

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, any>;
      const updatePayload: Record<string, unknown> = {
        connected: Boolean(state.connected),
        accountEmail: String(state.accountEmail || '').slice(0, 160),
        accountName: String(state.accountName || '').slice(0, 120),
        tokenExpiresAt: typeof state.tokenExpiresAt === 'number' && state.tokenExpiresAt >= 0 ? state.tokenExpiresAt : 0,
        lastFolderId: String(state.lastFolderId || 'root').slice(0, 250),
        lastFolderName: String(state.lastFolderName || 'My Drive').slice(0, 155),
        cachedItems: sanitizedItems,
        updatedAt: serverTimestamp(),
      };
      if ('accessToken' in existingData) {
        updatePayload.accessToken = deleteField();
      }
      await updateDoc(ref, updatePayload);
    } else {
      const createPayload: Record<string, unknown> = {
        integrationId: 'googleDrive',
        userId: uid,
        provider: 'google_drive',
        connected: Boolean(state.connected),
        accountEmail: String(state.accountEmail || '').slice(0, 160),
        accountName: String(state.accountName || '').slice(0, 120),
        tokenExpiresAt: typeof state.tokenExpiresAt === 'number' && state.tokenExpiresAt >= 0 ? state.tokenExpiresAt : 0,
        lastFolderId: String(state.lastFolderId || 'root').slice(0, 250),
        lastFolderName: String(state.lastFolderName || 'My Drive').slice(0, 155),
        cachedItems: sanitizedItems,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, createPayload);
    }
  } catch (err) {
    try {
      handleFirestoreError(err, OperationType.UPDATE, path);
    } catch {
      console.warn('Drive integration save warning:', err);
    }
  }
}

async function fetchDriveFileMetadataById(
  accessToken: string,
  fileId: string
): Promise<GoogleDriveRemoteFile | null> {
  const url =
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}` +
    `?supportsAllDrives=true&fields=${encodeURIComponent('id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink,parents,shortcutDetails(targetId,targetMimeType)')}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (res.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
  if (!res.ok) return null;
  const f = (await res.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    modifiedTime?: string;
    webViewLink?: string;
    thumbnailLink?: string;
    parents?: string[];
    shortcutDetails?: { targetId?: string; targetMimeType?: string };
  };
  if (f.mimeType === 'application/vnd.google-apps.shortcut' && f.shortcutDetails?.targetId) {
    const resolvedTarget = await fetchDriveFileMetadataById(accessToken, f.shortcutDetails.targetId).catch(() => null);
    if (resolvedTarget) return resolvedTarget;
  }
  const isFolder = f.mimeType === 'application/vnd.google-apps.folder';
  return {
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    isFolder,
    sizeBytes: f.size ? Number(f.size) : undefined,
    sizeLabel: isFolder
      ? 'Folder'
      : f.mimeType === 'application/vnd.google-apps.document'
        ? 'Google Doc'
        : f.mimeType === 'application/vnd.google-apps.spreadsheet'
          ? 'Google Sheet'
          : f.mimeType === 'application/vnd.google-apps.presentation'
            ? 'Google Slides'
            : formatBytesLabel(f.size),
    modifiedTime: f.modifiedTime,
    webViewLink: f.webViewLink,
    thumbnailLink: f.thumbnailLink,
    parents: f.parents,
    parentId: Array.isArray(f.parents) && f.parents[0] ? f.parents[0] : undefined,
  };
}

async function resolveGoogleDriveTargetFile(
  accessToken: string,
  driveFile: GoogleDriveRemoteFile
): Promise<GoogleDriveRemoteFile> {
  if (driveFile.mimeType === 'application/vnd.google-apps.shortcut') {
    const targetId = driveFile.shortcutTargetId || driveFile.id;
    const resolved = await fetchDriveFileMetadataById(accessToken, targetId).catch((err) => {
      if (err?.message === 'DRIVE_TOKEN_EXPIRED') throw err;
      return null;
    });
    if (resolved) return resolved;
  }
  return driveFile;
}

async function tryDecodePlainUtf8Blob(blob: Blob): Promise<string> {
  if (!blob || blob.size === 0) return '';
  try {
    const slice = blob.size > 6 * 1024 * 1024 ? blob.slice(0, 6 * 1024 * 1024) : blob;
    const buf = await slice.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le', { fatal: false }).decode(bytes.subarray(2)).trim().slice(0, MAX_TEXT_CONTENT_CHARS);
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be', { fatal: false }).decode(bytes.subarray(2)).trim().slice(0, MAX_TEXT_CONTENT_CHARS);
    }
    const probeLen = Math.min(bytes.length, 4096);
    let controlCount = 0;
    for (let i = 0; i < probeLen; i++) {
      if (bytes[i] === 0) return '';
      if (bytes[i] < 32 && bytes[i] !== 9 && bytes[i] !== 10 && bytes[i] !== 13) controlCount++;
    }
    if (controlCount / Math.max(1, probeLen) > 0.15) return '';
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes).trim();
    return decoded ? decoded.slice(0, MAX_TEXT_CONTENT_CHARS) : '';
  } catch {
    return '';
  }
}

const GEMINI_SUPPORTED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const GEMINI_SUPPORTED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/mpeg',
  'video/3gpp',
  'video/x-flv',
  'video/mpg',
]);

function inferAudioOrVideoMimeFromExt(fileName: string, rawMime: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.ogg') || lower.endsWith('.opus')) return 'audio/ogg';
  if (lower.endsWith('.flac')) return 'audio/flac';
  if (lower.endsWith('.amr')) return 'audio/amr';
  if (lower.endsWith('.3gp') && !rawMime.startsWith('video/')) return 'audio/3gpp';
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return rawMime.startsWith('audio/') ? 'audio/webm' : 'video/webm';
  if (lower.endsWith('.mpeg') || lower.endsWith('.mpg')) return 'video/mpeg';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  return rawMime;
}

async function sniffDriveBlobType(
  blob: Blob,
  fileName: string,
  driveMimeType: string
): Promise<{ resolvedMime: string; effectiveName: string }> {
  const baseMime = inferAudioOrVideoMimeFromExt(
    fileName,
    inferMimeTypeFromFileName(fileName, driveMimeType)
  ).toLowerCase();

  try {
    const headBuf = await blob.slice(0, 2048).arrayBuffer();
    const bytes = new Uint8Array(headBuf);
    const ascii = new TextDecoder('ascii', { fatal: false }).decode(bytes);

    if (ascii.includes('%PDF-')) {
      const effectiveName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
      return { resolvedMime: 'application/pdf', effectiveName };
    }
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return { resolvedMime: 'image/png', effectiveName: fileName };
    }
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return { resolvedMime: 'image/jpeg', effectiveName: fileName };
    }
    if (ascii.startsWith('GIF87a') || ascii.startsWith('GIF89a')) {
      return { resolvedMime: 'image/gif', effectiveName: fileName };
    }
    if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') {
      return { resolvedMime: 'image/webp', effectiveName: fileName };
    }
    if (ascii.trimStart().startsWith('<svg') || ascii.includes('<svg ')) {
      const effectiveName = fileName.toLowerCase().endsWith('.svg') ? fileName : `${fileName}.svg`;
      return { resolvedMime: 'image/svg+xml', effectiveName };
    }
    if (
      (baseMime.includes('colaboratory') || baseMime.includes('ipynb') || fileName.toLowerCase().endsWith('.ipynb')) ||
      (!fileName.includes('.') && ascii.trimStart().startsWith('{') && (ascii.includes('"nbformat"') || ascii.includes('"cells"')))
    ) {
      const effectiveName = fileName.toLowerCase().endsWith('.ipynb') ? fileName : `${fileName}.ipynb`;
      return { resolvedMime: 'application/x-ipynb+json', effectiveName };
    }
  } catch {
    // Ignore sniff read failure
  }

  return { resolvedMime: baseMime, effectiveName: fileName };
}

export async function fetchGoogleDriveFileText(
  fileId: string,
  mimeType: string,
  fileName: string,
  token?: string,
  modifiedTime?: string
): Promise<string> {
  const cacheKey = `${fileId}:${modifiedTime || ''}`;
  const cachedText = memoryCachedDriveFileTexts.get(cacheKey);
  if (cachedText) return cachedText;

  const activeToken = token || memoryCachedDriveToken;
  if (!activeToken) return '';

  let targetId = fileId;
  let targetMime = mimeType;
  let targetName = fileName;

  if (targetMime === 'application/vnd.google-apps.shortcut') {
    const resolved = await fetchDriveFileMetadataById(activeToken, targetId).catch((err) => {
      if (err?.message === 'DRIVE_TOKEN_EXPIRED') throw err;
      return null;
    });
    if (resolved) {
      targetId = resolved.id;
      targetMime = resolved.mimeType;
      targetName = resolved.name;
    }
  }

  const isDoc = targetMime === 'application/vnd.google-apps.document';
  const isSheet = targetMime === 'application/vnd.google-apps.spreadsheet';
  const isSlide = targetMime === 'application/vnd.google-apps.presentation';
  const isDrawing = targetMime === 'application/vnd.google-apps.drawing';
  const isAppsScript = targetMime === 'application/vnd.google-apps.script';
  const isJam = targetMime === 'application/vnd.google-apps.jam';

  try {
    let extracted = '';
    if (isDoc || isSheet || isSlide) {
      const exportMime = isSheet ? 'text/csv' : 'text/plain';
      const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetId)}/export?mimeType=${encodeURIComponent(exportMime)}`;
      const res = await fetch(exportUrl, { headers: { Authorization: `Bearer ${activeToken}` } });
      if (res.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
      if (res.ok) {
        extracted = (await res.text()).trim().slice(0, MAX_TEXT_CONTENT_CHARS);
      }
      // If Google Slides or Doc has embedded diagrams/images (sparse text), export as PDF and run OCR/unpdf extraction
      if ((isSlide || isDoc) && extracted.length < 40) {
        const pdfExportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetId)}/export?mimeType=${encodeURIComponent('application/pdf')}`;
        const pdfRes = await fetch(pdfExportUrl, { headers: { Authorization: `Bearer ${activeToken}` } });
        if (pdfRes.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
        if (pdfRes.ok) {
          const pdfBlob = await pdfRes.blob();
          if (pdfBlob.size > 0 && pdfBlob.size <= 24 * 1024 * 1024) {
            const pdfDataUrl = await blobToDataUrl(pdfBlob);
            const ocrText = await extractLibraryFileContentViaApi({
              base64: pdfDataUrl,
              mimeType: 'application/pdf',
              fileName: `${targetName}.pdf`,
              timeoutMs: 25000,
            }).catch(() => '');
            if (ocrText && ocrText.length > extracted.length) {
              extracted = ocrText;
            }
          }
        }
      }
    } else if (isDrawing || isJam) {
      const exportMime = isDrawing ? 'image/png' : 'application/pdf';
      const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetId)}/export?mimeType=${encodeURIComponent(exportMime)}`;
      const res = await fetch(exportUrl, { headers: { Authorization: `Bearer ${activeToken}` } });
      if (res.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0 && blob.size <= 24 * 1024 * 1024) {
          const dataUrl = isDrawing
            ? (await compressImageDataUrlForLibrary(blob, MAX_IMAGE_DATA_URL_CHARS)) || (await blobToDataUrl(blob))
            : await blobToDataUrl(blob);
          extracted = await extractLibraryFileContentViaApi({
            base64: dataUrl,
            mimeType: isDrawing ? 'image/jpeg' : 'application/pdf',
            fileName: targetName,
            timeoutMs: 25000,
          }).catch(() => '');
        }
      }
    } else if (isAppsScript) {
      const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetId)}/export?mimeType=${encodeURIComponent('application/vnd.google-apps.script+json')}`;
      const res = await fetch(exportUrl, { headers: { Authorization: `Bearer ${activeToken}` } });
      if (res.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
      if (res.ok) {
        extracted = (await res.text()).trim().slice(0, MAX_TEXT_CONTENT_CHARS);
      }
    } else if (targetMime.startsWith('application/vnd.google-apps.') && !targetMime.includes('colaboratory')) {
      // Other Google Workspace native files (Forms, Maps, Sites, etc.)
      const textTry = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetId)}/export?mimeType=text/plain`,
        { headers: { Authorization: `Bearer ${activeToken}` } }
      ).catch(() => null);
      if (textTry?.ok) {
        extracted = (await textTry.text()).trim().slice(0, MAX_TEXT_CONTENT_CHARS);
      }
    } else {
      const downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetId)}?alt=media&supportsAllDrives=true`;
      const res = await fetch(downloadUrl, { headers: { Authorization: `Bearer ${activeToken}` } });
      if (res.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
      if (!res.ok) return '';
      const blob = await res.blob();
      const { resolvedMime, effectiveName } = await sniffDriveBlobType(blob, targetName, targetMime);
      if (resolvedMime === 'application/pdf') {
        if (blob.size > 24 * 1024 * 1024) return '';
        const rawDataUrl = await blobToDataUrl(blob);
        extracted = await extractLibraryFileContentViaApi({
          base64: rawDataUrl,
          mimeType: 'application/pdf',
          fileName: effectiveName,
        });
      } else if (resolvedMime.startsWith('image/') && resolvedMime !== 'image/svg+xml') {
        const compressedUrl = await compressImageDataUrlForLibrary(blob, MAX_IMAGE_DATA_URL_CHARS);
        if (compressedUrl) {
          extracted = await extractLibraryFileContentViaApi({
            base64: compressedUrl,
            mimeType: 'image/jpeg',
            fileName: effectiveName,
          });
        }
      } else {
        const fileObj = new File([blob], effectiveName, { type: resolvedMime });
        const structured = await extractStructuredDocumentFromFile(fileObj).catch(() => null);
        extracted = structured ? structured.structuredText.slice(0, MAX_TEXT_CONTENT_CHARS) : '';
        if (!extracted) {
          extracted = await tryDecodePlainUtf8Blob(blob);
        }
      }
    }
    if (extracted && memoryCachedDriveFileTexts.size < 40) {
      memoryCachedDriveFileTexts.set(cacheKey, extracted);
    }
    return extracted;
  } catch (err: any) {
    if (err?.message === 'DRIVE_TOKEN_EXPIRED') throw err;
    return '';
  }
}

export async function prepareGoogleDriveFileAttachment(
  accessToken: string,
  rawDriveFile: GoogleDriveRemoteFile
): Promise<AttachmentItem> {
  if (!accessToken) {
    throw new Error('DRIVE_TOKEN_EXPIRED');
  }

  const driveFile = await resolveGoogleDriveTargetFile(accessToken, rawDriveFile);

  if (driveFile.isFolder) {
    const folderItems = await listGoogleDriveFiles(accessToken, {
      parentFolderId: driveFile.id,
      pageSize: 30,
    });
    const fileItems = folderItems.filter((item) => !item.isFolder);
    const listing = folderItems
      .map((f, i) => `${i + 1}. ${f.name} (${f.isFolder ? 'Folder' : f.sizeLabel})`)
      .join('\n');
    const extractedChunks: string[] = [];
    for (const child of fileItems.slice(0, 6)) {
      const txt = await fetchGoogleDriveFileText(child.id, child.mimeType, child.name, accessToken, child.modifiedTime).catch((e) => {
        if (e?.message === 'DRIVE_TOKEN_EXPIRED') throw e;
        return '';
      });
      if (txt) {
        extractedChunks.push(`=== File: ${child.name} ===\n${txt.slice(0, 14000)}`);
      }
    }
    return {
      mimeType: 'text/plain',
      name: `Folder_${driveFile.name}.txt`,
      size: `${folderItems.length} items`,
      textContent: [
        `Google Drive Folder "${driveFile.name}" (${folderItems.length} items):`,
        listing || '(Empty folder)',
        extractedChunks.length > 0 ? `\nExtracted File Contents:\n${extractedChunks.join('\n\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }

  const isDoc = driveFile.mimeType === 'application/vnd.google-apps.document';
  const isSheet = driveFile.mimeType === 'application/vnd.google-apps.spreadsheet';
  const isSlide = driveFile.mimeType === 'application/vnd.google-apps.presentation';
  const isDrawing = driveFile.mimeType === 'application/vnd.google-apps.drawing';
  const isAppsScript = driveFile.mimeType === 'application/vnd.google-apps.script';
  const isJam = driveFile.mimeType === 'application/vnd.google-apps.jam';

  if (isDoc || isSheet || isSlide) {
    const exportMime = isSheet ? 'text/csv' : 'text/plain';
    const ext = isSheet ? 'csv' : 'txt';
    const exportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}/export?mimeType=${encodeURIComponent(exportMime)}`;
    const res = await fetch(exportUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (res.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');

    let text = res.ok ? (await res.text()).trim().slice(0, MAX_TEXT_CONTENT_CHARS) : '';

    // For Google Slides / Docs with images, diagrams, or failed plain-text export, export full PDF so Gemini sees everything
    if ((isSlide || isDoc) && (!res.ok || text.length < 60)) {
      const pdfExportUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}/export?mimeType=${encodeURIComponent('application/pdf')}`;
      const pdfRes = await fetch(pdfExportUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
      if (pdfRes.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
      if (pdfRes.ok) {
        const pdfBlob = await pdfRes.blob();
        if (pdfBlob.size > 0 && pdfBlob.size <= 24 * 1024 * 1024) {
          const pdfDataUrl = await blobToDataUrl(pdfBlob);
          if (text && memoryCachedDriveFileTexts.size < 40) {
            memoryCachedDriveFileTexts.set(`${driveFile.id}:${driveFile.modifiedTime || ''}`, text);
          }
          const pdfOutName = driveFile.name.toLowerCase().endsWith('.pdf') ? driveFile.name : `${driveFile.name}.pdf`;
          return {
            base64: pdfDataUrl,
            mimeType: 'application/pdf',
            name: pdfOutName,
            size: formatBytesLabel(pdfBlob.size),
            ...(text ? { textContent: text } : {}),
          };
        }
      }
    }

    if (!res.ok) {
      throw new Error(`Unable to export "${driveFile.name}" from Google Drive (${res.status}).`);
    }
    if (text && memoryCachedDriveFileTexts.size < 40) {
      memoryCachedDriveFileTexts.set(`${driveFile.id}:${driveFile.modifiedTime || ''}`, text);
    }
    const outName = driveFile.name.toLowerCase().endsWith(`.${ext}`) ? driveFile.name : `${driveFile.name}.${ext}`;
    return {
      mimeType: exportMime,
      name: outName,
      size: formatBytesLabel(text.length),
      textContent: text || `Google Workspace file "${driveFile.name}" appears to have no readable text.`,
    };
  }

  if (isDrawing) {
    const pngUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}/export?mimeType=image%2Fpng`;
    const pngRes = await fetch(pngUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (pngRes.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
    if (pngRes.ok) {
      const pngBlob = await pngRes.blob();
      const compressedUrl = await compressImageDataUrlForLibrary(pngBlob, MAX_IMAGE_DATA_URL_CHARS);
      return {
        base64: compressedUrl || (await blobToDataUrl(pngBlob)),
        mimeType: compressedUrl ? 'image/jpeg' : 'image/png',
        name: driveFile.name,
        size: formatBytesLabel(pngBlob.size),
      };
    }
  }

  if (isAppsScript) {
    const scriptUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}/export?mimeType=${encodeURIComponent('application/vnd.google-apps.script+json')}`;
    const scriptRes = await fetch(scriptUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (scriptRes.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
    if (scriptRes.ok) {
      const scriptText = (await scriptRes.text()).trim().slice(0, MAX_TEXT_CONTENT_CHARS);
      return {
        mimeType: 'application/json',
        name: `${driveFile.name}.json`,
        size: formatBytesLabel(scriptText.length),
        textContent: `[Google Apps Script: ${driveFile.name}]\n\n${scriptText}`,
      };
    }
  }

  if (isJam) {
    const jamUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}/export?mimeType=application%2Fpdf`;
    const jamRes = await fetch(jamUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (jamRes.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');
    if (jamRes.ok) {
      const jamBlob = await jamRes.blob();
      if (jamBlob.size > 0 && jamBlob.size <= 24 * 1024 * 1024) {
        return {
          base64: await blobToDataUrl(jamBlob),
          mimeType: 'application/pdf',
          name: `${driveFile.name}.pdf`,
          size: formatBytesLabel(jamBlob.size),
        };
      }
    }
  }

  const downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}?alt=media&supportsAllDrives=true`;
  const res = await fetch(downloadUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (res.status === 401) throw new Error('DRIVE_TOKEN_EXPIRED');

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const needsExportFallback =
      driveFile.mimeType.startsWith('application/vnd.google-apps.') ||
      /Use Export|fileNotDownloadable|Only files with binary content/i.test(errText);

    if (needsExportFallback) {
      const pdfTry = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}/export?mimeType=application%2Fpdf`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      ).catch(() => null);
      if (pdfTry?.ok) {
        const pdfBlob = await pdfTry.blob();
        if (pdfBlob.size > 0 && pdfBlob.size <= 24 * 1024 * 1024) {
          return {
            base64: await blobToDataUrl(pdfBlob),
            mimeType: 'application/pdf',
            name: driveFile.name.toLowerCase().endsWith('.pdf') ? driveFile.name : `${driveFile.name}.pdf`,
            size: formatBytesLabel(pdfBlob.size),
          };
        }
      }
      const txtTry = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFile.id)}/export?mimeType=text%2Fplain`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      ).catch(() => null);
      if (txtTry?.ok) {
        const txtBody = (await txtTry.text()).trim().slice(0, MAX_TEXT_CONTENT_CHARS);
        if (txtBody) {
          return {
            mimeType: 'text/plain',
            name: `${driveFile.name}.txt`,
            size: formatBytesLabel(txtBody.length),
            textContent: txtBody,
          };
        }
      }
      return {
        mimeType: 'text/plain',
        name: `${driveFile.name}.txt`,
        size: driveFile.sizeLabel || 'Google Workspace File',
        textContent: [
          `[Google Workspace File: ${driveFile.name}]`,
          `[Type: ${driveFile.mimeType}]`,
          driveFile.webViewLink ? `[Link: ${driveFile.webViewLink}]` : '',
          `Note: Google Drive does not permit direct binary download or text export for this Workspace item type (${driveFile.mimeType}).`,
        ]
          .filter(Boolean)
          .join('\n'),
      };
    }

    throw new Error(`Unable to download "${driveFile.name}" from Google Drive (${res.status}).`);
  }

  const blob = await res.blob();
  const { resolvedMime, effectiveName } = await sniffDriveBlobType(
    blob,
    driveFile.name,
    driveFile.mimeType
  );
  const sizeStr = formatBytesLabel(blob.size || driveFile.sizeBytes);

  if (resolvedMime.startsWith('image/') && resolvedMime !== 'image/svg+xml') {
    const compressedUrl = await compressImageDataUrlForLibrary(blob, MAX_IMAGE_DATA_URL_CHARS);
    if (compressedUrl) {
      return {
        base64: compressedUrl,
        mimeType: 'image/jpeg',
        name: driveFile.name,
        size: sizeStr,
      };
    }
    if (GEMINI_SUPPORTED_IMAGE_MIMES.has(resolvedMime) && blob.size <= 16 * 1024 * 1024) {
      return {
        base64: await blobToDataUrl(blob),
        mimeType: resolvedMime,
        name: driveFile.name,
        size: sizeStr,
      };
    }
    return {
      mimeType: 'text/plain',
      name: `${driveFile.name}.txt`,
      size: sizeStr,
      textContent: `[Image File: ${driveFile.name}]\n[Format: ${resolvedMime}]\n[Size: ${sizeStr}]${driveFile.webViewLink ? `\n[Link: ${driveFile.webViewLink}]` : ''}\nNote: This specialized image format could not be converted to JPEG in the browser.`,
    };
  }

  if (resolvedMime === 'application/pdf') {
    if (blob.size > 24 * 1024 * 1024) {
      throw new Error(`"${driveFile.name}" is larger than 24 MB. Please pick a smaller PDF.`);
    }
    const pdfDataUrl = await blobToDataUrl(blob);
    return {
      base64: pdfDataUrl,
      mimeType: 'application/pdf',
      name: driveFile.name,
      size: sizeStr,
    };
  }

  if (resolvedMime.startsWith('audio/')) {
    if (blob.size <= 20 * 1024 * 1024) {
      const audioDataUrl = await blobToDataUrl(blob);
      return {
        base64: audioDataUrl,
        mimeType: resolvedMime,
        name: driveFile.name,
        size: sizeStr,
        blob,
      };
    }
    return {
      mimeType: 'text/plain',
      name: `${driveFile.name}.txt`,
      size: sizeStr,
      textContent: `[Audio File: ${driveFile.name}]\n[Format: ${resolvedMime}]\n[Size: ${sizeStr}]${driveFile.webViewLink ? `\n[Link: ${driveFile.webViewLink}]` : ''}\nNote: Audio file is larger than 20 MB inline limit.`,
    };
  }

  if (resolvedMime.startsWith('video/')) {
    if (blob.size <= 18 * 1024 * 1024 && GEMINI_SUPPORTED_VIDEO_MIMES.has(resolvedMime)) {
      const videoDataUrl = await blobToDataUrl(blob);
      return {
        base64: videoDataUrl,
        mimeType: resolvedMime,
        name: driveFile.name,
        size: sizeStr,
        textContent: `[Attached Video: ${driveFile.name} (${sizeStr}, ${resolvedMime})]`,
      };
    }
    return {
      mimeType: 'text/plain',
      name: `${driveFile.name}.txt`,
      size: sizeStr,
      textContent: `[Video File: ${driveFile.name}]\n[Format: ${resolvedMime}]\n[Size: ${sizeStr}]${driveFile.webViewLink ? `\n[Link: ${driveFile.webViewLink}]` : ''}\nNote: Video is larger than 18 MB or uses container "${resolvedMime}" which cannot be streamed inline.`,
    };
  }

  const fileObj = new File([blob], effectiveName, { type: resolvedMime });
  let extractionErr: string | null = null;
  const structured = await extractStructuredDocumentFromFile(fileObj).catch((err) => {
    extractionErr = err instanceof Error ? err.message : null;
    return null;
  });
  let extractedText = structured?.structuredText ? structured.structuredText.slice(0, MAX_TEXT_CONTENT_CHARS) : '';

  if (!extractedText) {
    extractedText = await tryDecodePlainUtf8Blob(blob);
  }

  if (!extractedText) {
    // Reject only actual system executables / disk images or empty/oversized errors
    if (extractionErr && /empty|too large|executable or disk-image/i.test(extractionErr)) {
      throw new Error(extractionErr);
    }
    // Extract readable UTF-16LE / ASCII text runs from any other binary document/container
    try {
      const sampleBuf = await blob.slice(0, Math.min(blob.size, 6 * 1024 * 1024)).arrayBuffer();
      const readableRuns = extractReadableTextFromOle2Bytes(new Uint8Array(sampleBuf));
      if (readableRuns.length > 0) {
        extractedText = `[Document: ${driveFile.name}]\n[Format: ${resolvedMime} (${sizeStr})]\n\n${readableRuns.join('\n').slice(0, MAX_TEXT_CONTENT_CHARS)}`;
      }
    } catch {
      // Ignore fallback scan failure
    }
  }

  if (!extractedText) {
    extractedText = [
      `[Attached File: ${driveFile.name}]`,
      `[Format: ${resolvedMime || 'application/octet-stream'}]`,
      `[Size: ${sizeStr}]`,
      driveFile.webViewLink ? `[Google Drive Link: ${driveFile.webViewLink}]` : '',
      `Note: This binary file did not contain plain extractable text in the browser.`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  if (memoryCachedDriveFileTexts.size < 40) {
    memoryCachedDriveFileTexts.set(`${driveFile.id}:${driveFile.modifiedTime || ''}`, extractedText);
  }
  const docDataUrl = blob.size <= 16 * 1024 * 1024 ? await blobToDataUrl(blob) : undefined;
  return {
    base64: docDataUrl,
    mimeType: resolvedMime === 'image/svg+xml' ? 'text/plain' : (resolvedMime || 'text/plain'),
    name: driveFile.name,
    size: sizeStr,
    textContent: extractedText,
  };
}

export interface ExtractedDriveUrlRef {
  url: string;
  fileId: string;
  isFolderLink: boolean;
}

export function extractGoogleDriveUrlsFromText(text: string): ExtractedDriveUrlRef[] {
  const input = String(text || '');
  if (!input.includes('drive.google.com') && !input.includes('docs.google.com')) {
    return [];
  }
  const results: ExtractedDriveUrlRef[] = [];
  const seenIds = new Set<string>();
  const urlRx = /https?:\/\/(?:drive|docs)\.google\.com\/[^\s<>"')]+/gi;
  let match: RegExpExecArray | null;
  while ((match = urlRx.exec(input)) !== null) {
    const rawUrl = match[0].replace(/[.,;!?]+$/, '');
    const folderMatch = rawUrl.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
    const dMatch = rawUrl.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
    const idParamMatch = rawUrl.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
    const fileId = folderMatch?.[1] || dMatch?.[1] || idParamMatch?.[1] || '';
    if (fileId && !seenIds.has(fileId)) {
      seenIds.add(fileId);
      results.push({
        url: rawUrl,
        fileId,
        isFolderLink: Boolean(folderMatch),
      });
    }
  }
  return results;
}

export async function fetchGoogleDriveLinksContext(
  accessToken: string | null,
  userQuery: string
): Promise<{
  attachments: AttachmentItem[];
  matchedRefs: ExtractedDriveUrlRef[];
  tokenExpired: boolean;
  refreshedToken?: string | null;
}> {
  const matchedRefs = extractGoogleDriveUrlsFromText(userQuery);
  if (matchedRefs.length === 0) {
    return { attachments: [], matchedRefs: [], tokenExpired: false };
  }

  let activeToken = accessToken;
  let refreshedToken: string | null = null;
  let tokenExpired = false;

  if (!activeToken) {
    const silent = await trySilentGoogleDriveToken().catch(() => null);
    if (silent) {
      activeToken = silent;
      refreshedToken = silent;
    }
  }

  if (!activeToken) {
    return { attachments: [], matchedRefs, tokenExpired: true };
  }

  const attachments: AttachmentItem[] = [];
  for (const ref of matchedRefs.slice(0, 4)) {
    try {
      const meta = await fetchDriveFileMetadataById(activeToken, ref.fileId);
      if (!meta) continue;
      const att = await prepareGoogleDriveFileAttachment(activeToken, meta);
      attachments.push(att);
    } catch (err: any) {
      if (err?.message === 'DRIVE_TOKEN_EXPIRED') {
        memoryCachedDriveToken = null;
        const uid = auth.currentUser?.uid;
        if (uid) writeSessionOAuthToken(uid, 'drive', null);
        const silent = await trySilentGoogleDriveToken().catch(() => null);
        if (silent) {
          activeToken = silent;
          refreshedToken = silent;
          try {
            const meta = await fetchDriveFileMetadataById(silent, ref.fileId);
            if (meta) {
              const att = await prepareGoogleDriveFileAttachment(silent, meta);
              attachments.push(att);
              continue;
            }
          } catch (retryErr: any) {
            if (retryErr?.message === 'DRIVE_TOKEN_EXPIRED') tokenExpired = true;
          }
        } else {
          tokenExpired = true;
        }
      }
    }
  }

  return { attachments, matchedRefs, tokenExpired, refreshedToken };
}

export async function searchAllGoogleDriveForAi(
  accessToken: string | null,
  userQuery: string,
  cachedFilesFallback: GoogleDriveRemoteFile[] = []
): Promise<{
  allFiles: GoogleDriveRemoteFile[];
  directorySummary: string;
  extractedDocs: Array<{ file: GoogleDriveRemoteFile; textContent: string }>;
  tokenExpired: boolean;
  refreshedToken?: string | null;
}> {
  let activeToken = accessToken;
  let allFiles = cachedFilesFallback;
  let tokenExpired = false;
  let refreshedToken: string | null = null;

  if (!activeToken) {
    const silent = await trySilentGoogleDriveToken().catch(() => null);
    if (silent) {
      activeToken = silent;
      refreshedToken = silent;
    }
  }

  if (activeToken) {
    try {
      allFiles = await listGoogleDriveFiles(activeToken, { parentFolderId: 'all', pageSize: 100 });
      if (allFiles.length > 0) {
        memoryCachedDriveFiles = allFiles;
      }
    } catch (err: any) {
      if (err?.message === 'DRIVE_TOKEN_EXPIRED') {
        memoryCachedDriveToken = null;
        const uid = auth.currentUser?.uid;
        if (uid) writeSessionOAuthToken(uid, 'drive', null);
        const silent = await trySilentGoogleDriveToken().catch(() => null);
        if (silent) {
          activeToken = silent;
          refreshedToken = silent;
          try {
            allFiles = await listGoogleDriveFiles(silent, { parentFolderId: 'all', pageSize: 100 });
            if (allFiles.length > 0) memoryCachedDriveFiles = allFiles;
          } catch {
            tokenExpired = true;
          }
        } else {
          tokenExpired = true;
        }
      }
    }
  }

  const folders = allFiles.filter((f) => f.isFolder);
  const docs = allFiles.filter((f) => !f.isFolder);
  const directorySummary = allFiles.length > 0
    ? [
        `Google Drive Index (${folders.length} folders, ${docs.length} files):`,
        folders.length > 0 ? `Folders: ${folders.slice(0, 35).map((f) => f.name).join(', ')}` : 'Folders: none',
        docs.length > 0
          ? `Files:\n${docs.slice(0, 70).map((f, i) => `${i + 1}. ${f.name} (${f.sizeLabel})`).join('\n')}`
          : 'Files: none',
      ].join('\n')
    : '';

  const lowerQ = userQuery.toLowerCase();
  const stopWords = new Set([
    'drive', 'google', 'muri', 'kureba', 'reba', 'isome', 'soma', 'please', 'yamu', 'yanjye',
    'dosiye', 'files', 'file', 'folder', 'folders', 'amafolder', 'amadocument', 'pdf', 'docs', 'doc',
    'ibiri', 'biri', 'mfasha', 'mbwira', 'uko', 'iki', 'iyi', 'izo', 'hose', 'yose', 'library',
    'notes', 'zirimo', 'nkubaze', 'ikibazo', 'wabasha', 'cya', 'rya', 'za', 'bya', 'kuri',
    'powerpoint', 'slides', 'slide', 'presentation', 'document', 'documents', 'spreadsheet', 'excel',
    'word', 'project', 'umushinga', 'ushaka', 'niba', 'ari', 'link', 'links', 'kubona', 'vuye',
    'zivuye', 'neza', 'cyane', 'byose',
  ]);
  const queryTokens = lowerQ
    .replace(/[^a-z0-9\s._-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  const readableDocs = docs.filter((f) => {
    const nameL = f.name.toLowerCase();
    return (
      f.mimeType === 'application/vnd.google-apps.document' ||
      f.mimeType === 'application/vnd.google-apps.spreadsheet' ||
      f.mimeType === 'application/vnd.google-apps.presentation' ||
      f.mimeType === 'application/vnd.google-apps.script' ||
      f.mimeType === 'application/pdf' ||
      f.mimeType.includes('colaboratory') ||
      f.mimeType.startsWith('text/') ||
      /\.(pdf|docx?|docm|dotx|xlsx?|xlsm|xlsb|pptx?|pptm|ppsx|odt|ods|odp|rtf|epub|ipynb|sql|cs|py|jsx?|tsx?|java|cpp|c|h|php|rb|go|rs|kt|swift|dart|sh|bat|ps1|html?|css|scss|vue|svg|json|xml|ya?ml|toml|ini|conf|env|log|md|txt|csv|tsv|geojson|kml|kmz|gpx|gml|prj|dbf|shp|zip)$/i.test(nameL)
    );
  });

  // Search Drive remotely with up to 3 content tokens (and inspect matching folders)
  if (activeToken && !tokenExpired && queryTokens.length > 0) {
    const searchCandidates = [...new Set(queryTokens)]
      .filter((t) => t.length >= 3)
      .sort((a, b) => b.length - a.length)
      .slice(0, 3);
    for (const tok of searchCandidates) {
      try {
        const searched = await listGoogleDriveFiles(activeToken, { searchTerm: tok, pageSize: 20 });
        for (const sf of searched) {
          if (sf.isFolder) {
            if (!folders.some((fl) => fl.id === sf.id)) folders.push(sf);
          } else if (!readableDocs.some((r) => r.id === sf.id)) {
            readableDocs.unshift(sf);
          }
        }
      } catch {
        // ignore secondary search failure
      }
    }

    // If query matches any Folder name (e.g. "Drill 9"), also pull child files inside that folder
    const matchingFolder = folders.find((fl) => {
      const fn = fl.name.toLowerCase();
      return queryTokens.some((tok) => fn.includes(tok));
    });
    if (matchingFolder) {
      try {
        const childFiles = await listGoogleDriveFiles(activeToken, {
          parentFolderId: matchingFolder.id,
          pageSize: 20,
        });
        for (const cf of childFiles) {
          if (!cf.isFolder && !readableDocs.some((r) => r.id === cf.id)) {
            readableDocs.unshift(cf);
          }
        }
      } catch {
        // ignore folder child read failure
      }
    }
  }

  const scored = readableDocs
    .map((file) => {
      const fname = file.name.toLowerCase();
      const score = queryTokens.reduce((acc, tok) => (fname.includes(tok) ? acc + 10 : acc), 0);
      return { file, score };
    })
    .sort((a, b) => b.score - a.score);

  const targets = (scored[0]?.score > 0
    ? scored.filter((s) => s.score > 0).slice(0, 6)
    : scored.slice(0, 4)
  ).map((s) => s.file);

  const extractedDocs: Array<{ file: GoogleDriveRemoteFile; textContent: string }> = [];
  if (activeToken && !tokenExpired && targets.length > 0) {
    const results = await Promise.all(
      targets.map(async (target) => {
        try {
          const textContent = await fetchGoogleDriveFileText(
            target.id,
            target.mimeType,
            target.name,
            activeToken!,
            target.modifiedTime
          );
          return textContent ? { file: target, textContent: textContent.slice(0, 24_000) } : null;
        } catch (err: any) {
          if (err?.message === 'DRIVE_TOKEN_EXPIRED') {
            tokenExpired = true;
          }
          return null;
        }
      })
    );
    for (const item of results) {
      if (item) extractedDocs.push(item);
    }
  } else if (targets.length > 0) {
    for (const target of targets) {
      const cached = memoryCachedDriveFileTexts.get(`${target.id}:${target.modifiedTime || ''}`);
      if (cached) {
        extractedDocs.push({ file: target, textContent: cached.slice(0, 24_000) });
      }
    }
  }

  return { allFiles, directorySummary, extractedDocs, tokenExpired, refreshedToken };
}

export function useGoogleCloudLibraryIntegration(authUid?: string | null) {
  const [driveToken, setDriveToken] = useState<string | null>(() => memoryCachedDriveToken);
  const [photosToken, setPhotosToken] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<GoogleDriveRemoteFile[]>(() => memoryCachedDriveFiles);
  const [photosItems, setPhotosItems] = useState<GooglePhotosRemoteItem[]>([]);
  const [driveAccountEmail, setDriveAccountEmail] = useState<string | null>(() => memoryCachedDriveAccountEmail);
  const [driveAccountName, setDriveAccountName] = useState<string | null>(null);
  const [isDriveConnected, setIsDriveConnected] = useState<boolean>(false);
  const [driveNeedsReauth, setDriveNeedsReauth] = useState<boolean>(false);
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [isConnectingPhotos, setIsConnectingPhotos] = useState(false);
  const [cloudStatusMessage, setCloudStatusMessage] = useState<string | null>(null);
  const [driveApiDisabledUrl, setDriveApiDisabledUrl] = useState<string | null>(null);
  const [driveFolderStack, setDriveFolderStack] = useState<DriveFolderBreadcrumb[]>([
    { id: 'root', name: 'My Drive' },
  ]);
  const activeSessionRef = useRef(0);
  const currentUidRef = useRef<string | null>(authUid || null);
  currentUidRef.current = authUid || null;

  const currentDriveFolder = driveFolderStack[driveFolderStack.length - 1] || { id: 'root', name: 'My Drive' };

  const persistDriveState = useCallback(
    (patch: Partial<PersistedDriveIntegrationRecord>) => {
      const uid = currentUidRef.current;
      if (!uid) return;
      const existingLocal = readDriveStateFromLocalCache(uid);
      const next: PersistedDriveIntegrationRecord = {
        connected: patch.connected ?? existingLocal?.connected ?? true,
        accountEmail: patch.accountEmail !== undefined ? patch.accountEmail : existingLocal?.accountEmail,
        accountName: patch.accountName !== undefined ? patch.accountName : existingLocal?.accountName,
        tokenExpiresAt: patch.tokenExpiresAt !== undefined ? patch.tokenExpiresAt : existingLocal?.tokenExpiresAt,
        lastFolderId: patch.lastFolderId !== undefined ? patch.lastFolderId : existingLocal?.lastFolderId,
        lastFolderName: patch.lastFolderName !== undefined ? patch.lastFolderName : existingLocal?.lastFolderName,
        cachedItems: patch.cachedItems !== undefined ? patch.cachedItems : existingLocal?.cachedItems,
      };
      void saveUserDriveIntegrationToCloud(uid, next);
    },
    []
  );

  const resetCloudSession = useCallback(() => {
    // Only clears active in-memory/sessionStorage OAuth state on signout/switch; Firestore metadata stays intact per userId!
    const uid = currentUidRef.current;
    activeSessionRef.current += 1;
    memoryCachedDriveToken = null;
    clearInMemoryDriveStorageAuth();
    memoryCachedDriveFiles = [];
    memoryCachedDriveAccountEmail = null;
    memoryCachedDriveFileTexts.clear();
    if (typeof window !== 'undefined') {
      localStorage.removeItem('izi_ai_drive_token');
      if (uid) {
        writeSessionOAuthToken(uid, 'drive', null);
        writeSessionOAuthToken(uid, 'photos', null);
      }
    }
    setDriveToken(null);
    setPhotosToken(null);
    setDriveFiles([]);
    setPhotosItems([]);
    setDriveAccountEmail(null);
    setDriveAccountName(null);
    setIsDriveConnected(false);
    setDriveNeedsReauth(false);
    setCloudStatusMessage(null);
    setDriveApiDisabledUrl(null);
    setDriveFolderStack([{ id: 'root', name: 'My Drive' }]);
  }, []);

  const loadFilesWithAutoFallback = useCallback(
    async (
      token: string,
      opts: { searchTerm?: string; parentFolderId: string; folderName?: string }
    ): Promise<{ files: GoogleDriveRemoteFile[]; resolvedFolderId: string; resolvedFolderName: string }> => {
      let files = await listGoogleDriveFiles(token, {
        searchTerm: opts.searchTerm,
        parentFolderId: opts.parentFolderId,
        pageSize: 100,
      });
      let resolvedFolderId = opts.parentFolderId;
      let resolvedFolderName = opts.folderName || (opts.parentFolderId === 'all' ? 'Drive Yose' : 'My Drive');

      // If root My Drive returns empty, automatically check All Drive (shared / synced / nested folders)
      if (!opts.searchTerm && opts.parentFolderId === 'root' && files.length === 0) {
        const allFiles = await listGoogleDriveFiles(token, { parentFolderId: 'all', pageSize: 100 });
        if (allFiles.length > 0) {
          files = allFiles;
          resolvedFolderId = 'all';
          resolvedFolderName = 'Drive Yose (All)';
        }
      }
      return { files, resolvedFolderId, resolvedFolderName };
    },
    []
  );

  // Automatically hydrate persisted Google Drive metadata & folders from Firestore while keeping OAuth tokens strictly in memory/sessionStorage
  useEffect(() => {
    const uid = authUid || null;
    if (!uid) {
      resetCloudSession();
      return;
    }

    let cancelled = false;
    const reqSession = ++activeSessionRef.current;

    // Quietly preload GIS script for non-Google-linked accounts so interactive click never awaits script load.
    if (
      typeof window !== 'undefined' &&
      !isCapacitorApkRuntime() &&
      auth.currentUser &&
      !auth.currentUser.providerData?.some((p) => p.providerId === 'google.com')
    ) {
      void ensureGoogleIdentityScriptLoaded();
    }

    const sessionDrive = readSessionOAuthToken(uid, 'drive');
    const sessionPhotos = readSessionOAuthToken(uid, 'photos');
    if (sessionPhotos?.token) {
      setPhotosToken(sessionPhotos.token);
    }

    // 1. Instant local metadata cache hydrate for zero-flicker UX (never stores accessToken in localStorage)
    const localCached = readDriveStateFromLocalCache(uid);
    if (localCached?.connected) {
      setIsDriveConnected(true);
      if (localCached.accountEmail) {
        memoryCachedDriveAccountEmail = localCached.accountEmail;
        setDriveAccountEmail(localCached.accountEmail);
      }
      if (localCached.accountName) setDriveAccountName(localCached.accountName);
      if (Array.isArray(localCached.cachedItems) && localCached.cachedItems.length > 0) {
        memoryCachedDriveFiles = localCached.cachedItems;
        setDriveFiles(localCached.cachedItems);
      }
      if (sessionDrive?.token) {
        memoryCachedDriveToken = sessionDrive.token;
        setInMemoryDriveStorageAuth(sessionDrive.token, {
          expiresAtMs: sessionDrive.expiresAt,
          grantedScopes: sessionDrive.grantedScopes,
        });
        setDriveToken(sessionDrive.token);
        setDriveNeedsReauth(false);
      } else {
        setDriveNeedsReauth(true);
      }
      if (localCached.lastFolderId === 'all') {
        setDriveFolderStack([{ id: 'all', name: localCached.lastFolderName || 'Drive Yose (All)' }]);
      }
    } else if (sessionDrive?.token) {
      memoryCachedDriveToken = sessionDrive.token;
      setInMemoryDriveStorageAuth(sessionDrive.token, {
        expiresAtMs: sessionDrive.expiresAt,
        grantedScopes: sessionDrive.grantedScopes,
      });
      setDriveToken(sessionDrive.token);
      setIsDriveConnected(true);
      setDriveNeedsReauth(false);
    }

    // 2. Authoritative Firestore metadata hydrate & quiet live refresh when session token is present
    void (async () => {
      const cloudState = await fetchUserDriveIntegrationFromCloud(uid);
      if (cancelled || reqSession !== activeSessionRef.current) return;

      if (typeof window !== 'undefined' && localStorage.getItem('izi_ai_drive_token')) {
        localStorage.removeItem('izi_ai_drive_token');
      }

      if (!cloudState || !cloudState.connected) {
        return;
      }

      setIsDriveConnected(true);
      if (cloudState.accountEmail) {
        memoryCachedDriveAccountEmail = cloudState.accountEmail;
        setDriveAccountEmail(cloudState.accountEmail);
      }
      if (cloudState.accountName) setDriveAccountName(cloudState.accountName);
      if (Array.isArray(cloudState.cachedItems) && cloudState.cachedItems.length > 0) {
        memoryCachedDriveFiles = cloudState.cachedItems;
        setDriveFiles(cloudState.cachedItems);
      }
      if (cloudState.lastFolderId === 'all') {
        setDriveFolderStack([{ id: 'all', name: cloudState.lastFolderName || 'Drive Yose (All)' }]);
      } else {
        setDriveFolderStack([{ id: 'root', name: 'My Drive' }]);
      }

      let liveSessionToken = readSessionOAuthToken(uid, 'drive')?.token || memoryCachedDriveToken;
      if (!liveSessionToken && cloudState.connected) {
        liveSessionToken = await trySilentGoogleDriveToken(cloudState.accountEmail);
        if (cancelled || reqSession !== activeSessionRef.current) return;
      }
      if (liveSessionToken) {
        memoryCachedDriveToken = liveSessionToken;
        setInMemoryDriveStorageAuth(liveSessionToken, {
          expiresAtMs: readSessionOAuthToken(uid, 'drive')?.expiresAt,
          grantedScopes: readSessionOAuthToken(uid, 'drive')?.grantedScopes,
        });
        setDriveToken(liveSessionToken);
        try {
          const targetId = cloudState.lastFolderId || 'root';
          const { files, resolvedFolderId, resolvedFolderName } = await loadFilesWithAutoFallback(
            liveSessionToken,
            { parentFolderId: targetId, folderName: cloudState.lastFolderName }
          );
          if (cancelled || reqSession !== activeSessionRef.current) return;
          memoryCachedDriveFiles = files;
          setDriveFiles(files);
          setDriveNeedsReauth(false);
          if (resolvedFolderId === 'all') {
            setDriveFolderStack([{ id: 'all', name: resolvedFolderName }]);
          }
          const profile = !cloudState.accountEmail
            ? await fetchGoogleDriveAccountProfile(liveSessionToken)
            : null;
          if (profile?.emailAddress) {
            memoryCachedDriveAccountEmail = profile.emailAddress;
            setDriveAccountEmail(profile.emailAddress);
          }
          if (profile?.displayName) setDriveAccountName(profile.displayName);

          persistDriveState({
            connected: true,
            accountEmail: profile?.emailAddress || cloudState.accountEmail,
            accountName: profile?.displayName || cloudState.accountName,
            tokenExpiresAt: readSessionOAuthToken(uid, 'drive')?.expiresAt || Date.now() + 55 * 60 * 1000,
            lastFolderId: resolvedFolderId,
            lastFolderName: resolvedFolderName,
            cachedItems: files,
          });
        } catch (err: any) {
          if (cancelled || reqSession !== activeSessionRef.current) return;
          if (err?.message === 'DRIVE_TOKEN_EXPIRED' || err?.message === 'DRIVE_SCOPE_INSUFFICIENT') {
            memoryCachedDriveToken = null;
            clearInMemoryDriveStorageAuth();
            writeSessionOAuthToken(uid, 'drive', null);
            setDriveToken(null);
            setDriveNeedsReauth(true);
            setCloudStatusMessage(
              `Konti ya Google Drive${cloudState.accountEmail ? ` (${cloudState.accountEmail})` : ''} irahujwe. Kanda "Reconnect Drive" wongere ufungure session nshya ya Google.`
            );
          }
        }
      } else {
        setDriveNeedsReauth(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authUid, loadFilesWithAutoFallback, persistDriveState, resetCloudSession]);

  const connectGoogleDrive = useCallback(
    async (targetFolderId?: string, opts?: { forceAccountSelect?: boolean; forcePopup?: boolean }): Promise<string | null> => {
      const reqSession = activeSessionRef.current;
      const uid = currentUidRef.current;
      setIsConnectingDrive(true);
      setCloudStatusMessage(null);
      setDriveApiDisabledUrl(null);
      try {
        const mustReauth = Boolean(opts?.forcePopup || opts?.forceAccountSelect || driveNeedsReauth || !driveToken);
        const token = !mustReauth && driveToken
          ? driveToken
          : await requestGoogleCloudAccessToken(GOOGLE_DRIVE_SCOPE, {
              loginHintEmail: driveAccountEmail || undefined,
              forceAccountSelect: opts?.forceAccountSelect,
            });
        if (reqSession !== activeSessionRef.current) return null;

        const expiresAt = Date.now() + 55 * 60 * 1000;
        memoryCachedDriveToken = token;
        const grantedScopes = getInMemoryDriveGrantedScopes();
        setInMemoryDriveStorageAuth(token, {
          expiresAtMs: expiresAt,
          grantedScopes: grantedScopes.length > 0 ? grantedScopes : undefined,
        });
        if (uid) {
          writeSessionOAuthToken(
            uid,
            'drive',
            token,
            expiresAt,
            grantedScopes.length > 0 ? grantedScopes : undefined
          );
        }
        setDriveToken(token);
        setIsDriveConnected(true);
        setDriveNeedsReauth(false);

        const profile = await fetchGoogleDriveAccountProfile(token);
        if (reqSession !== activeSessionRef.current) return null;
        const resolvedEmail = profile?.emailAddress || driveAccountEmail || auth.currentUser?.email || undefined;
        const resolvedName = profile?.displayName || driveAccountName || undefined;
        if (resolvedEmail) {
          memoryCachedDriveAccountEmail = resolvedEmail;
          setDriveAccountEmail(resolvedEmail);
        }
        if (resolvedName) setDriveAccountName(resolvedName);

        const requestedFolderId = targetFolderId || driveFolderStack[driveFolderStack.length - 1]?.id || 'root';
        const { files, resolvedFolderId, resolvedFolderName } = await loadFilesWithAutoFallback(token, {
          parentFolderId: requestedFolderId,
        });
        if (reqSession !== activeSessionRef.current) return null;

        memoryCachedDriveFiles = files;
        setDriveFiles(files);
        setDriveApiDisabledUrl(null);
        if (resolvedFolderId === 'all') {
          setDriveFolderStack([{ id: 'all', name: resolvedFolderName }]);
        } else if (resolvedFolderId === 'root') {
          setDriveFolderStack([{ id: 'root', name: 'My Drive' }]);
        }

        persistDriveState({
          connected: true,
          accountEmail: resolvedEmail,
          accountName: resolvedName,
          tokenExpiresAt: expiresAt,
          lastFolderId: resolvedFolderId,
          lastFolderName: resolvedFolderName,
          cachedItems: files,
        });

        if (files.length === 0) {
          setCloudStatusMessage('Google Drive ihujwe, ariko nta dosiye cyangwa folder bibonetse muri iyi konti.');
        }
        return token;
      } catch (err: any) {
        if (reqSession !== activeSessionRef.current) return null;
        const msg = err?.message || String(err || '');
        if (msg === 'DRIVE_TOKEN_EXPIRED' || msg === 'DRIVE_SCOPE_INSUFFICIENT') {
          memoryCachedDriveToken = null;
          clearInMemoryDriveStorageAuth();
          if (uid) writeSessionOAuthToken(uid, 'drive', null);
          setDriveToken(null);
          setDriveNeedsReauth(true);
          setCloudStatusMessage(
            'Uruhushya rwa Google Drive rwacyuye igihe cyangwa ntirwemejwe. Kanda "Authorize / Reconnect Drive" wongere wemeze.'
          );
        } else if (msg.startsWith('DRIVE_API_DISABLED:')) {
          const url = msg.replace('DRIVE_API_DISABLED:', '').trim();
          setDriveApiDisabledUrl(url);
          setCloudStatusMessage(
            'Google Drive API ntabwo irafungurwa muri Google Cloud ya project yawe (879633979254). Kanda kuri buto yo hasi uyifungure (Enable) mu masegonda abiri gusa.'
          );
        } else {
          if (!isDriveConnected) setDriveToken(null);
          setCloudStatusMessage(
            err instanceof Error ? err.message : 'Ntibishobotse guhuza Google Drive muri aka kanya.'
          );
        }
        return null;
      } finally {
        setIsConnectingDrive(false);
      }
    },
    [driveToken, driveNeedsReauth, driveAccountEmail, driveAccountName, driveFolderStack, isDriveConnected, loadFilesWithAutoFallback, persistDriveState]
  );

  const disconnectGoogleDrive = useCallback(async () => {
    const uid = currentUidRef.current;
    memoryCachedDriveToken = null;
    clearInMemoryDriveStorageAuth();
    memoryCachedDriveFiles = [];
    memoryCachedDriveAccountEmail = null;
    memoryCachedDriveFileTexts.clear();
    if (typeof window !== 'undefined' && uid) {
      localStorage.removeItem(getDriveLocalCacheKey(uid));
      writeSessionOAuthToken(uid, 'drive', null);
    }
    setDriveToken(null);
    setDriveFiles([]);
    setDriveAccountEmail(null);
    setDriveAccountName(null);
    setIsDriveConnected(false);
    setDriveNeedsReauth(false);
    setCloudStatusMessage(null);
    setDriveApiDisabledUrl(null);
    setDriveFolderStack([{ id: 'root', name: 'My Drive' }]);
    if (uid) {
      await saveUserDriveIntegrationToCloud(uid, {
        connected: false,
        accountEmail: '',
        accountName: '',
        tokenExpiresAt: 0,
        lastFolderId: 'root',
        lastFolderName: 'My Drive',
        cachedItems: [],
      });
    }
  }, []);

  const openDriveFolder = useCallback(
    async (folder: GoogleDriveRemoteFile | { id: string; name: string }) => {
      if (!driveToken) {
        await connectGoogleDrive(folder.id, { forcePopup: true });
        return;
      }
      setIsConnectingDrive(true);
      setCloudStatusMessage(null);
      setDriveApiDisabledUrl(null);
      try {
        const nextStack =
          folder.id === 'root' || folder.id === 'all'
            ? [{ id: folder.id, name: folder.name }]
            : [...driveFolderStack, { id: folder.id, name: folder.name }];
        const files = await listGoogleDriveFiles(driveToken, { parentFolderId: folder.id, pageSize: 100 });
        setDriveFolderStack(nextStack);
        setDriveFiles(files);
        memoryCachedDriveFiles = files;
        persistDriveState({
          lastFolderId: folder.id,
          lastFolderName: folder.name,
          ...(folder.id === 'root' || folder.id === 'all' ? { cachedItems: files } : {}),
        });
        if (files.length === 0) {
          setCloudStatusMessage(`Folder "${folder.name}" iracyari ubusa.`);
        }
      } catch (err: any) {
        const msg = err?.message || String(err || '');
        if (msg === 'DRIVE_TOKEN_EXPIRED' || msg === 'DRIVE_SCOPE_INSUFFICIENT') {
          memoryCachedDriveToken = null;
          clearInMemoryDriveStorageAuth();
          if (currentUidRef.current) writeSessionOAuthToken(currentUidRef.current, 'drive', null);
          setDriveToken(null);
          setDriveNeedsReauth(true);
          setCloudStatusMessage('Session ya Google Drive yarangiye. Kanda "Reconnect Drive" wongere ufungure.');
        } else if (msg.startsWith('DRIVE_API_DISABLED:')) {
          setDriveApiDisabledUrl(msg.replace('DRIVE_API_DISABLED:', '').trim());
        } else {
          setCloudStatusMessage(msg || 'Kwinjira muri folder byanze.');
        }
      } finally {
        setIsConnectingDrive(false);
      }
    },
    [driveToken, driveFolderStack, connectGoogleDrive, persistDriveState]
  );

  const navigateDriveFolder = useCallback(
    async (index: number) => {
      if (index < 0 || index >= driveFolderStack.length) return;
      const target = driveFolderStack[index];
      if (!driveToken) {
        await connectGoogleDrive(target.id, { forcePopup: true });
        return;
      }
      const nextStack = driveFolderStack.slice(0, index + 1);
      setIsConnectingDrive(true);
      setCloudStatusMessage(null);
      setDriveApiDisabledUrl(null);
      try {
        const files = await listGoogleDriveFiles(driveToken, { parentFolderId: target.id, pageSize: 100 });
        setDriveFolderStack(nextStack);
        setDriveFiles(files);
        memoryCachedDriveFiles = files;
        persistDriveState({
          lastFolderId: target.id,
          lastFolderName: target.name,
        });
      } catch (err: any) {
        const msg = err?.message || String(err || '');
        if (msg === 'DRIVE_TOKEN_EXPIRED' || msg === 'DRIVE_SCOPE_INSUFFICIENT') {
          memoryCachedDriveToken = null;
          clearInMemoryDriveStorageAuth();
          if (currentUidRef.current) writeSessionOAuthToken(currentUidRef.current, 'drive', null);
          setDriveToken(null);
          setDriveNeedsReauth(true);
          setCloudStatusMessage('Session ya Google Drive yarangiye. Kanda "Reconnect Drive" wongere ufungure.');
        } else if (msg.startsWith('DRIVE_API_DISABLED:')) {
          setDriveApiDisabledUrl(msg.replace('DRIVE_API_DISABLED:', '').trim());
        } else {
          setCloudStatusMessage(msg || 'Guhindura folder byanze.');
        }
      } finally {
        setIsConnectingDrive(false);
      }
    },
    [driveToken, driveFolderStack, connectGoogleDrive, persistDriveState]
  );

  const switchDriveScopeMode = useCallback(
    async (mode: 'root' | 'all' | 'shared') => {
      const label = mode === 'all' ? 'Drive Yose (All)' : mode === 'shared' ? 'Shared with me' : 'My Drive';
      if (!driveToken) {
        setDriveFolderStack([{ id: mode, name: label }]);
        await connectGoogleDrive(mode, { forcePopup: true });
        return;
      }
      setIsConnectingDrive(true);
      setCloudStatusMessage(null);
      setDriveApiDisabledUrl(null);
      try {
        const files = await listGoogleDriveFiles(driveToken, { parentFolderId: mode, pageSize: 100 });
        setDriveFolderStack([{ id: mode, name: label }]);
        setDriveFiles(files);
        memoryCachedDriveFiles = files;
        persistDriveState({
          lastFolderId: mode,
          lastFolderName: label,
          cachedItems: files,
        });
        if (files.length === 0) {
          setCloudStatusMessage(`Nta kintu kibonetse muri "${label}". Gerageza kanda "Drive Yose (All)".`);
        }
      } catch (err: any) {
        const msg = err?.message || String(err || '');
        if (msg === 'DRIVE_TOKEN_EXPIRED' || msg === 'DRIVE_SCOPE_INSUFFICIENT') {
          memoryCachedDriveToken = null;
          clearInMemoryDriveStorageAuth();
          if (currentUidRef.current) writeSessionOAuthToken(currentUidRef.current, 'drive', null);
          setDriveToken(null);
          setDriveNeedsReauth(true);
          setCloudStatusMessage('Session ya Google Drive yarangiye. Kanda "Reconnect Drive" wongere ufungure.');
        } else {
          setCloudStatusMessage(msg || 'Byanze guhindura igice cya Drive.');
        }
      } finally {
        setIsConnectingDrive(false);
      }
    },
    [driveToken, connectGoogleDrive, persistDriveState]
  );

  const refreshGoogleDrive = useCallback(
    async (queryText = '', folderIdOverride?: string) => {
      if (!driveToken) {
        await connectGoogleDrive(folderIdOverride, { forcePopup: true });
        return;
      }
      setIsConnectingDrive(true);
      setCloudStatusMessage(null);
      setDriveApiDisabledUrl(null);
      try {
        const folderId = folderIdOverride ?? (driveFolderStack[driveFolderStack.length - 1]?.id || 'root');
        if (queryText.trim()) {
          const files = await listGoogleDriveFiles(driveToken, { searchTerm: queryText.trim(), pageSize: 100 });
          setDriveFiles(files);
          memoryCachedDriveFiles = files;
        } else {
          const { files, resolvedFolderId, resolvedFolderName } = await loadFilesWithAutoFallback(driveToken, {
            parentFolderId: folderId,
          });
          setDriveFiles(files);
          memoryCachedDriveFiles = files;
          if (resolvedFolderId !== folderId) {
            setDriveFolderStack([{ id: resolvedFolderId, name: resolvedFolderName }]);
          }
          persistDriveState({
            lastFolderId: resolvedFolderId,
            lastFolderName: resolvedFolderName,
            cachedItems: files,
          });
        }
      } catch (err: any) {
        const msg = err?.message || String(err || '');
        if (msg === 'DRIVE_TOKEN_EXPIRED' || msg === 'DRIVE_SCOPE_INSUFFICIENT') {
          memoryCachedDriveToken = null;
          clearInMemoryDriveStorageAuth();
          if (currentUidRef.current) writeSessionOAuthToken(currentUidRef.current, 'drive', null);
          setDriveToken(null);
          setDriveNeedsReauth(true);
          setCloudStatusMessage('Session ya Google Drive yarangiye. Kanda "Reconnect Drive" wongere wemeze.');
        } else if (msg.startsWith('DRIVE_API_DISABLED:')) {
          setDriveApiDisabledUrl(msg.replace('DRIVE_API_DISABLED:', '').trim());
        } else {
          setCloudStatusMessage(msg || 'Drive refresh failed.');
        }
      } finally {
        setIsConnectingDrive(false);
      }
    },
    [driveToken, driveFolderStack, connectGoogleDrive, loadFilesWithAutoFallback, persistDriveState]
  );

  const connectGooglePhotos = useCallback(async () => {
    const reqSession = activeSessionRef.current;
    const uid = currentUidRef.current;
    setIsConnectingPhotos(true);
    setCloudStatusMessage(null);
    try {
      const token = photosToken || (await requestGoogleCloudAccessToken(GOOGLE_PHOTOS_SCOPE));
      if (reqSession !== activeSessionRef.current) return;
      if (uid) writeSessionOAuthToken(uid, 'photos', token, Date.now() + 55 * 60 * 1000);
      setPhotosToken(token);
      const items = await listGooglePhotosMediaItems(token);
      if (reqSession !== activeSessionRef.current) return;
      setPhotosItems(items);
      if (items.length === 0) {
        setCloudStatusMessage('Google Photos ihujwe, ariko nta mafoto yabonetse.');
      }
    } catch (err) {
      if (reqSession !== activeSessionRef.current) return;
      if (uid) writeSessionOAuthToken(uid, 'photos', null);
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
    driveAccountEmail,
    driveAccountName,
    isDriveConnected,
    driveNeedsReauth,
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
    switchDriveScopeMode,
    connectGoogleDrive,
    disconnectGoogleDrive,
    refreshGoogleDrive,
    connectGooglePhotos,
    resetCloudSession,
  };
}
