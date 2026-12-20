import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  deleteObject,
  getBytes,
  ref as storageRef,
  uploadBytes,
} from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from '../firebaseClient';
import type {
  DocumentStorageProvider,
  GeneratedDocumentArtifact,
} from './documentTypes';

const IDB_NAME = 'izi_ai_generated_docs_v1';
const IDB_STORE = 'files';
const IDB_VERSION = 1;
const BASE64_CHUNK_SIZE = 400_000; // ~300 KB raw bytes per Firestore chunk (< 1 MiB doc limit)
const MAX_FIRESTORE_CHUNK_BYTES = 12 * 1024 * 1024; // 12 MB safety ceiling
const DOC_ID_SAFE_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;
const FIREBASE_STORAGE_UPLOAD_TIMEOUT_MS = 5000;

export interface DurableLocalDocumentRecord {
  id: string;
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  sha256: string;
  ownerUid: string | null;
  chatId: string | null;
  messageId: string | null;
  createdAt: string;
}

export function uint8ArrayToBase64Pure(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  if (typeof btoa === 'function') {
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function base64ToUint8ArrayPure(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  const buf = Buffer.from(base64, 'base64');
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

export function splitBytesIntoBase64Chunks(
  bytes: Uint8Array,
  chunkCharLimit = BASE64_CHUNK_SIZE
): string[] {
  const b64 = uint8ArrayToBase64Pure(bytes);
  if (!b64) return [];
  const chunks: string[] = [];
  for (let i = 0; i < b64.length; i += chunkCharLimit) {
    chunks.push(b64.slice(i, i + chunkCharLimit));
  }
  return chunks;
}

export function reassembleBase64Chunks(chunks: string[]): Uint8Array {
  const joined = chunks.join('');
  if (!joined) return new Uint8Array(0);
  return base64ToUint8ArrayPure(joined);
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  try {
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer as ArrayBuffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below
  }
  return '';
}

function toSafeFileName(raw: string): string {
  return (
    String(raw || 'document')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 140) || 'document'
  );
}

function openIndexedDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const dbInst = req.result;
        if (!dbInst.objectStoreNames.contains(IDB_STORE)) {
          dbInst.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveDocumentToIndexedDb(record: DurableLocalDocumentRecord): Promise<boolean> {
  const idb = await openIndexedDb();
  if (!idb) return false;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const copy = new Uint8Array(record.bytes.byteLength);
      copy.set(record.bytes);
      store.put({
        ...record,
        bytes: copy,
      });
      tx.oncomplete = () => {
        idb.close();
        resolve(true);
      };
      tx.onerror = () => {
        idb.close();
        resolve(false);
      };
    } catch {
      try {
        idb.close();
      } catch {
        // ignore
      }
      resolve(false);
    }
  });
}

export async function getDocumentFromIndexedDb(id: string): Promise<DurableLocalDocumentRecord | null> {
  const idb = await openIndexedDb();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(id);
      req.onsuccess = () => {
        idb.close();
        const result = req.result as DurableLocalDocumentRecord | undefined;
        if (!result || !result.bytes) {
          resolve(null);
          return;
        }
        const raw = result.bytes instanceof Uint8Array ? result.bytes : new Uint8Array(result.bytes as ArrayBuffer);
        if (raw.byteLength === 0) {
          resolve(null);
          return;
        }
        resolve({ ...result, bytes: raw });
      };
      req.onerror = () => {
        idb.close();
        resolve(null);
      };
    } catch {
      try {
        idb.close();
      } catch {
        // ignore
      }
      resolve(null);
    }
  });
}

export async function deleteDocumentFromIndexedDb(id: string): Promise<void> {
  const idb = await openIndexedDb();
  if (!idb) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => {
        idb.close();
        resolve();
      };
      tx.onerror = () => {
        idb.close();
        resolve();
      };
    } catch {
      try {
        idb.close();
      } catch {
        // ignore
      }
      resolve();
    }
  });
}

export async function getActiveFirebaseIdToken(explicitToken?: string | null): Promise<string | null> {
  if (explicitToken && explicitToken.trim()) return explicitToken.trim();
  try {
    await auth.authStateReady().catch(() => undefined);
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken();
    }
  } catch {
    // ignore
  }
  return null;
}

function getAuthenticatedUid(explicitUid?: string | null): string | null {
  const current = auth.currentUser?.uid || null;
  if (current && (!explicitUid || explicitUid === current)) {
    return current;
  }
  return null;
}

function logFirestorePermissionIfAny(error: unknown, opType: OperationType, path: string): void {
  try {
    handleFirestoreError(error, opType, path);
  } catch (wrapped) {
    console.warn(`[DurableDocs] Firestore warning at ${path}:`, wrapped);
  }
}

export function buildGeneratedDocumentRecordPayload(input: {
  artifact: GeneratedDocumentArtifact;
  docId: string;
  userId: string;
  sizeBytes: number;
  sha256: string;
  storageProvider: DocumentStorageProvider;
  storagePath: string;
  chunkCount: number;
  chatId?: string | null;
  messageId?: string | null;
}): Record<string, unknown> {
  const { artifact, docId, userId } = input;
  const count = artifact.pageOrSlideOrSheetCount ?? artifact.validation?.pageOrSlideOrSheetCount;
  const payload: Record<string, unknown> = {
    docId,
    userId,
    fileName: String(artifact.fileName || 'document.pdf').slice(0, 240),
    format: ['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'md'].includes(artifact.format)
      ? artifact.format
      : 'pdf',
    mimeType: String(artifact.mimeType || 'application/octet-stream').slice(0, 128),
    sizeBytes: Math.max(0, Math.round(Number(input.sizeBytes) || 0)),
    sizeLabel: String(artifact.sizeLabel || '').slice(0, 32),
    title: String(artifact.title || artifact.fileName || 'Document').slice(0, 240),
    templateId: String(artifact.templateId || 'business_report').slice(0, 64),
    templateName: String(artifact.templateName || 'Standard').slice(0, 120),
    operation: String(artifact.operation || 'CREATE_DOCUMENT').slice(0, 64),
    language: String(artifact.language || 'en').slice(0, 16),
    valid: Boolean(artifact.validation?.valid),
    previewSummary: String(artifact.previewSummary || '').slice(0, 1000),
    sha256: String(input.sha256 || '').slice(0, 128),
    storageProvider: input.storageProvider,
    storagePath: String(input.storagePath || '').slice(0, 500),
    previewUrl: `/api/documents/${docId}/preview`,
    downloadUrl: `/api/documents/${docId}/download`,
    downloadToken: String(artifact.downloadToken || '').slice(0, 256),
    chunkCount: Math.max(0, Math.min(60, Math.round(Number(input.chunkCount) || 0))),
  };
  if (input.chatId) payload.chatId = String(input.chatId).slice(0, 128);
  if (input.messageId) payload.messageId = String(input.messageId).slice(0, 128);
  if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
    payload.pageOrSlideOrSheetCount = Math.round(count);
  }
  if (Array.isArray(artifact.outline) && artifact.outline.length > 0) {
    payload.outline = artifact.outline
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, 30)
      .map((item) => item.trim().slice(0, 240));
  }
  return payload;
}

async function upsertGeneratedDocMetadataRecord(input: {
  signedInUid: string;
  safeId: string;
  artifact: GeneratedDocumentArtifact;
  sizeBytes: number;
  sha256: string;
  storageProvider: DocumentStorageProvider;
  storagePath: string;
  chunkCount: number;
  chatId?: string | null;
  messageId?: string | null;
}): Promise<void> {
  const { signedInUid, safeId } = input;
  const metaPath = `users/${signedInUid}/generatedDocuments/${safeId}`;
  const metaRef = doc(db, 'users', signedInUid, 'generatedDocuments', safeId);

  let existingSnap = null;
  try {
    existingSnap = await getDoc(metaRef);
  } catch {
    existingSnap = null;
  }

  if (existingSnap?.exists()) {
    const updatePayload: Record<string, unknown> = {
      storageProvider: input.storageProvider,
      storagePath: String(input.storagePath || '').slice(0, 500),
      chunkCount: Math.max(0, Math.min(60, Math.round(Number(input.chunkCount) || 0))),
      updatedAt: serverTimestamp(),
    };
    if (input.chatId) updatePayload.chatId = String(input.chatId).slice(0, 128);
    if (input.messageId) updatePayload.messageId = String(input.messageId).slice(0, 128);
    try {
      await updateDoc(metaRef, updatePayload);
    } catch (err) {
      logFirestorePermissionIfAny(err, OperationType.UPDATE, metaPath);
    }
    return;
  }

  const metaPayload = buildGeneratedDocumentRecordPayload({
    artifact: input.artifact,
    docId: safeId,
    userId: signedInUid,
    sizeBytes: input.sizeBytes,
    sha256: input.sha256,
    storageProvider: input.storageProvider,
    storagePath: input.storagePath,
    chunkCount: input.chunkCount,
    chatId: input.chatId,
    messageId: input.messageId,
  });

  try {
    await setDoc(metaRef, {
      ...metaPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    logFirestorePermissionIfAny(err, OperationType.CREATE, metaPath);
  }
}

export async function persistGeneratedDocumentMetadataOnlyToCloud(input: {
  artifact: GeneratedDocumentArtifact;
  ownerUid?: string | null;
  chatId?: string | null;
  messageId?: string | null;
}): Promise<void> {
  const { artifact } = input;
  const ownerUid = input.ownerUid ?? artifact.ownerUid ?? auth.currentUser?.uid ?? null;
  const signedInUid = getAuthenticatedUid(ownerUid);
  const safeId = DOC_ID_SAFE_REGEX.test(artifact.id) ? artifact.id : `doc_${Date.now().toString(16)}`;
  if (!signedInUid || !DOC_ID_SAFE_REGEX.test(signedInUid) || !DOC_ID_SAFE_REGEX.test(safeId)) {
    return;
  }
  await upsertGeneratedDocMetadataRecord({
    signedInUid,
    safeId,
    artifact,
    sizeBytes: Math.max(0, Number(artifact.sizeBytes) || 0),
    sha256: String(artifact.sha256 || ''),
    storageProvider: artifact.storageProvider || 'server_disk',
    storagePath: artifact.storagePath || toSafeFileName(artifact.fileName),
    chunkCount: 0,
    chatId: input.chatId ?? artifact.chatId ?? null,
    messageId: input.messageId ?? artifact.messageId ?? null,
  });
}

export async function fetchUserGeneratedDocumentsFromCloud(
  uid: string
): Promise<GeneratedDocumentArtifact[]> {
  const signedInUid = getAuthenticatedUid(uid);
  if (!signedInUid || !DOC_ID_SAFE_REGEX.test(signedInUid)) return [];

  const path = `users/${signedInUid}/generatedDocuments`;
  try {
    const q = query(
      collection(db, 'users', signedInUid, 'generatedDocuments'),
      where('userId', '==', signedInUid),
      limit(200)
    );
    const snap = await getDocs(q);
    const results: GeneratedDocumentArtifact[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      const docId = typeof data.docId === 'string' && data.docId.trim() ? data.docId.trim() : d.id;
      const fileName = typeof data.fileName === 'string' ? data.fileName.trim() : '';
      if (!docId || !fileName) continue;
      const format = (['pdf', 'docx', 'pptx', 'xlsx', 'txt', 'md'].includes(String(data.format))
        ? String(data.format)
        : 'pdf') as GeneratedDocumentArtifact['format'];
      const sizeBytes = Math.max(0, Number(data.sizeBytes) || 0);
      const count =
        typeof data.pageOrSlideOrSheetCount === 'number' && Number.isFinite(data.pageOrSlideOrSheetCount)
          ? Math.max(0, Math.round(data.pageOrSlideOrSheetCount))
          : undefined;
      const createdAtTs = data.createdAt as { toDate?: () => Date } | undefined;
      const createdAt =
        createdAtTs && typeof createdAtTs.toDate === 'function'
          ? createdAtTs.toDate().toISOString()
          : typeof data.createdAt === 'string'
            ? data.createdAt
            : new Date().toISOString();

      results.push({
        id: docId,
        downloadToken: String(data.downloadToken || ''),
        fileName,
        format,
        mimeType: String(data.mimeType || 'application/octet-stream'),
        sizeBytes,
        sizeLabel: String(data.sizeLabel || ''),
        downloadUrl: String(data.downloadUrl || `/api/documents/${docId}/download`),
        previewUrl: String(data.previewUrl || `/api/documents/${docId}/preview`),
        title: String(data.title || fileName),
        templateId: String(data.templateId || 'business_report') as GeneratedDocumentArtifact['templateId'],
        templateName: String(data.templateName || 'Standard'),
        operation: String(data.operation || 'CREATE_DOCUMENT') as GeneratedDocumentArtifact['operation'],
        language: String(data.language || 'en'),
        ...(count !== undefined ? { pageOrSlideOrSheetCount: count } : {}),
        validation: {
          valid: Boolean(data.valid),
          format,
          fileSizeBytes: sizeBytes,
          ...(count !== undefined ? { pageOrSlideOrSheetCount: count } : {}),
          errors: [],
          warnings: [],
        },
        previewSummary: String(data.previewSummary || ''),
        outline: Array.isArray(data.outline)
          ? data.outline.filter((x): x is string => typeof x === 'string')
          : [],
        createdAt,
        expiresAt: null,
        ...(typeof data.storageProvider === 'string' && data.storageProvider
          ? { storageProvider: data.storageProvider as DocumentStorageProvider }
          : {}),
        ...(typeof data.storagePath === 'string' && data.storagePath ? { storagePath: data.storagePath } : {}),
        ...(typeof data.sha256 === 'string' && data.sha256 ? { sha256: data.sha256 } : {}),
        ownerUid: signedInUid,
        ...(typeof data.chatId === 'string' && data.chatId ? { chatId: data.chatId } : {}),
        ...(typeof data.messageId === 'string' && data.messageId ? { messageId: data.messageId } : {}),
      });
    }
    return results;
  } catch (err) {
    logFirestorePermissionIfAny(err, OperationType.LIST, path);
    return [];
  }
}

async function uploadToFirebaseStorageWithTimeout(
  targetPath: string,
  bytes: Uint8Array,
  metadata: {
    contentType: string;
    customMetadata: Record<string, string>;
  }
): Promise<void> {
  const fileRef = storageRef(storage, targetPath);
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      uploadBytes(fileRef, bytes, metadata),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error('FIREBASE_STORAGE_UPLOAD_TIMEOUT')),
          FIREBASE_STORAGE_UPLOAD_TIMEOUT_MS
        );
      }),
    ]);
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

export async function persistGeneratedDocumentDurably(input: {
  artifact: GeneratedDocumentArtifact;
  bytes: Uint8Array;
  ownerUid?: string | null;
  chatId?: string | null;
  messageId?: string | null;
}): Promise<GeneratedDocumentArtifact> {
  const { artifact, bytes } = input;
  const sha256 = artifact.sha256 || (await computeSha256Hex(bytes));
  const ownerUid = input.ownerUid ?? artifact.ownerUid ?? auth.currentUser?.uid ?? null;
  const chatId = input.chatId ?? artifact.chatId ?? null;
  const messageId = input.messageId ?? artifact.messageId ?? null;
  const safeId = DOC_ID_SAFE_REGEX.test(artifact.id) ? artifact.id : `doc_${Date.now().toString(16)}`;
  const safeFile = toSafeFileName(artifact.fileName);

  // 1) Always persist durably on this device via IndexedDB (survives refresh & browser restart)
  await saveDocumentToIndexedDb({
    id: safeId,
    bytes,
    fileName: artifact.fileName,
    mimeType: artifact.mimeType,
    sha256,
    ownerUid,
    chatId,
    messageId,
    createdAt: artifact.createdAt || new Date().toISOString(),
  });

  let finalProvider: DocumentStorageProvider = artifact.storageProvider || 'indexeddb';
  let finalStoragePath = artifact.storagePath || safeFile;

  // 2) When signed in with Firebase Auth, persist durably to the cloud (survives container restarts & new devices!)
  const signedInUid = getAuthenticatedUid(ownerUid);
  if (signedInUid && DOC_ID_SAFE_REGEX.test(signedInUid) && DOC_ID_SAFE_REGEX.test(safeId)) {
    const metaRef = doc(db, 'users', signedInUid, 'generatedDocuments', safeId);
    let existingMetaData: Record<string, unknown> | null = null;
    try {
      const existingSnap = await getDoc(metaRef);
      if (existingSnap.exists()) {
        existingMetaData = existingSnap.data() as Record<string, unknown>;
      }
    } catch {
      existingMetaData = null;
    }

    let cloudUploaded = false;
    let chunkCount = Number(existingMetaData?.chunkCount || 0);

    if (
      existingMetaData &&
      (existingMetaData.storageProvider === 'firebase_storage' ||
        (existingMetaData.storageProvider === 'firestore_chunks' && chunkCount > 0))
    ) {
      finalProvider = existingMetaData.storageProvider as DocumentStorageProvider;
      finalStoragePath = String(existingMetaData.storagePath || finalStoragePath);
      cloudUploaded = true;
    }

    // 2a) Primary cloud binary store: Firebase Storage (with timeout so it never stalls 15s)
    if (!cloudUploaded) {
      try {
        const targetPath = `users/${signedInUid}/generatedDocuments/${safeId}/${safeFile}`;
        await uploadToFirebaseStorageWithTimeout(targetPath, bytes, {
          contentType: artifact.mimeType || 'application/octet-stream',
          customMetadata: {
            docId: safeId,
            ownerUid: signedInUid,
            sha256,
            fileName: artifact.fileName.slice(0, 180),
          },
        });
        finalProvider = 'firebase_storage';
        finalStoragePath = targetPath;
        cloudUploaded = true;
      } catch (storageErr) {
        console.warn('[DurableDocs] Firebase Storage unavailable, falling back to Firestore chunks:', storageErr);
      }
    }

    // 2b) Durable cloud fallback: chunked Firestore subcollection
    if (!cloudUploaded && bytes.byteLength <= MAX_FIRESTORE_CHUNK_BYTES) {
      try {
        const chunks = splitBytesIntoBase64Chunks(bytes);
        if (chunks.length > 0 && chunks.length <= 60) {
          for (let idx = 0; idx < chunks.length; idx++) {
            const chunkRef = doc(
              db,
              'users',
              signedInUid,
              'generatedDocuments',
              safeId,
              'chunks',
              String(idx)
            );
            // Chunks have `allow update: if false` in rules; skip if already exists
            const existingChunk = await getDoc(chunkRef).catch(() => null);
            if (!existingChunk?.exists()) {
              await setDoc(chunkRef, {
                chunkId: String(idx),
                docId: safeId,
                userId: signedInUid,
                chunkIndex: idx,
                data: chunks[idx],
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          }
          chunkCount = chunks.length;
          finalProvider = 'firestore_chunks';
          finalStoragePath = `users/${signedInUid}/generatedDocuments/${safeId}/chunks`;
          cloudUploaded = true;
        }
      } catch (chunkErr) {
        logFirestorePermissionIfAny(
          chunkErr,
          OperationType.CREATE,
          `users/${signedInUid}/generatedDocuments/${safeId}/chunks`
        );
      }
    }

    // 2c) Persist permanent metadata record in Firestore: /users/{uid}/generatedDocuments/{docId}
    await upsertGeneratedDocMetadataRecord({
      signedInUid,
      safeId,
      artifact,
      sizeBytes: bytes.byteLength,
      sha256,
      storageProvider: finalProvider,
      storagePath: finalStoragePath,
      chunkCount,
      chatId,
      messageId,
    });
  }

  return {
    ...artifact,
    id: safeId,
    previewUrl: artifact.previewUrl && !artifact.downloadUrl.startsWith('local-doc://')
      ? artifact.previewUrl
      : `/api/documents/${safeId}/preview`,
    downloadUrl: artifact.downloadUrl && !artifact.downloadUrl.startsWith('local-doc://')
      ? artifact.downloadUrl
      : `/api/documents/${safeId}/download`,
    storageProvider: finalProvider,
    storagePath: finalStoragePath,
    sha256,
    ownerUid,
    chatId,
    messageId,
    expiresAt: null,
  };
}

export async function retrieveDurableDocumentBytes(
  artifact: GeneratedDocumentArtifact,
  explicitUid?: string | null
): Promise<{
  ok: true;
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
  source: 'firebase_storage' | 'firestore_chunks' | 'indexeddb';
} | { ok: false; error?: string }> {
  const safeId = String(artifact?.id || '').trim();
  if (!safeId) return { ok: false };

  // 1) Try durable cloud storage when signed in
  const signedInUid = getAuthenticatedUid(explicitUid ?? artifact.ownerUid ?? null);
  if (signedInUid && DOC_ID_SAFE_REGEX.test(signedInUid) && DOC_ID_SAFE_REGEX.test(safeId)) {
    try {
      const metaSnap = await getDoc(doc(db, 'users', signedInUid, 'generatedDocuments', safeId));
      if (metaSnap.exists()) {
        const meta = metaSnap.data() as Record<string, unknown>;
        const provider = String(meta.storageProvider || artifact.storageProvider || '');
        const storagePath = String(meta.storagePath || artifact.storagePath || '');
        const mimeType = String(meta.mimeType || artifact.mimeType || 'application/octet-stream');
        const fileName = String(meta.fileName || artifact.fileName);

        if (provider === 'firebase_storage' && storagePath.startsWith(`users/${signedInUid}/generatedDocuments/`)) {
          try {
            const rawBuf = await getBytes(storageRef(storage, storagePath));
            const bytes = new Uint8Array(rawBuf);
            if (bytes.byteLength > 0) {
              await saveDocumentToIndexedDb({
                id: safeId,
                bytes,
                fileName,
                mimeType,
                sha256: String(meta.sha256 || ''),
                ownerUid: signedInUid,
                chatId: typeof meta.chatId === 'string' ? meta.chatId : null,
                messageId: typeof meta.messageId === 'string' ? meta.messageId : null,
                createdAt: artifact.createdAt || new Date().toISOString(),
              });
              return { ok: true, bytes, mimeType, fileName, source: 'firebase_storage' };
            }
          } catch (err) {
            console.warn('[DurableDocs] Firebase Storage read failed:', err);
          }
        }

        if (provider === 'firestore_chunks' || Number(meta.chunkCount || 0) > 0) {
          try {
            const chunksQ = query(
              collection(db, 'users', signedInUid, 'generatedDocuments', safeId, 'chunks'),
              orderBy('chunkIndex', 'asc')
            );
            const snap = await getDocs(chunksQ);
            if (!snap.empty) {
              const sorted = [...snap.docs].sort(
                (a, b) => Number(a.data().chunkIndex ?? 0) - Number(b.data().chunkIndex ?? 0)
              );
              const bytes = reassembleBase64Chunks(sorted.map((d) => String(d.data().data || '')));
              if (bytes.byteLength > 0) {
                await saveDocumentToIndexedDb({
                  id: safeId,
                  bytes,
                  fileName,
                  mimeType,
                  sha256: String(meta.sha256 || ''),
                  ownerUid: signedInUid,
                  chatId: typeof meta.chatId === 'string' ? meta.chatId : null,
                  messageId: typeof meta.messageId === 'string' ? meta.messageId : null,
                  createdAt: artifact.createdAt || new Date().toISOString(),
                });
                return { ok: true, bytes, mimeType, fileName, source: 'firestore_chunks' };
              }
            }
          } catch (err) {
            console.warn('[DurableDocs] Firestore chunk read failed:', err);
          }
        }
      }
    } catch (err) {
      console.warn('[DurableDocs] Cloud metadata lookup warning:', err);
    }

    // Also try direct Firebase Storage path if artifact already declared it
    if (
      artifact.storageProvider === 'firebase_storage' &&
      artifact.storagePath?.startsWith(`users/${signedInUid}/generatedDocuments/`)
    ) {
      try {
        const rawBuf = await getBytes(storageRef(storage, artifact.storagePath));
        const bytes = new Uint8Array(rawBuf);
        if (bytes.byteLength > 0) {
          return {
            ok: true,
            bytes,
            mimeType: artifact.mimeType || 'application/octet-stream',
            fileName: artifact.fileName,
            source: 'firebase_storage',
          };
        }
      } catch {
        // fall through to IndexedDB
      }
    }
  }

  // 2) Try durable local IndexedDB (survives page refresh & browser restart!)
  const localRec = await getDocumentFromIndexedDb(safeId);
  if (localRec && localRec.bytes.byteLength > 0) {
    return {
      ok: true,
      bytes: localRec.bytes,
      mimeType: localRec.mimeType || artifact.mimeType || 'application/octet-stream',
      fileName: localRec.fileName || artifact.fileName,
      source: 'indexeddb',
    };
  }

  return { ok: false };
}

export async function deleteDurableGeneratedDocument(
  artifact: GeneratedDocumentArtifact,
  explicitUid?: string | null
): Promise<void> {
  const safeId = String(artifact?.id || '').trim();
  if (!safeId) return;

  await deleteDocumentFromIndexedDb(safeId);

  const signedInUid = getAuthenticatedUid(explicitUid ?? artifact.ownerUid ?? null);
  if (!signedInUid || !DOC_ID_SAFE_REGEX.test(signedInUid) || !DOC_ID_SAFE_REGEX.test(safeId)) {
    return;
  }

  try {
    const metaRef = doc(db, 'users', signedInUid, 'generatedDocuments', safeId);
    const metaSnap = await getDoc(metaRef);
    const storagePath = metaSnap.exists()
      ? String(metaSnap.data().storagePath || artifact.storagePath || '')
      : String(artifact.storagePath || '');

    if (storagePath.startsWith(`users/${signedInUid}/generatedDocuments/`) && !storagePath.endsWith('/chunks')) {
      try {
        await deleteObject(storageRef(storage, storagePath));
      } catch {
        // ignore missing object
      }
    }

    try {
      const chunksSnap = await getDocs(
        collection(db, 'users', signedInUid, 'generatedDocuments', safeId, 'chunks')
      );
      for (const cDoc of chunksSnap.docs) {
        await deleteDoc(cDoc.ref);
      }
    } catch {
      // ignore
    }

    if (metaSnap.exists()) {
      await deleteDoc(metaRef);
    }
  } catch (err) {
    console.warn('[DurableDocs] Cloud delete warning:', err);
  }
}
