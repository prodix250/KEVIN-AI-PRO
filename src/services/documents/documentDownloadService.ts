import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { resolveApiEndpoint } from '../geminiService';
import {
  getMimeTypeForFormat,
  type GeneratedDocumentArtifact,
} from './documentTypes';
import {
  deleteDurableGeneratedDocument,
  getActiveFirebaseIdToken,
  retrieveDurableDocumentBytes,
  saveDocumentToIndexedDb,
} from './durableDocumentClientService';

interface DocumentFilePluginInterface {
  saveToDownloads(options: {
    fileName: string;
    mimeType: string;
    base64Data: string;
  }): Promise<{
    uri: string;
    displayName: string;
    location: string;
    mimeType: string;
    sizeBytes: number;
  }>;
  openDocument(options: {
    uri: string;
    mimeType: string;
    fileName?: string;
  }): Promise<{ opened: boolean }>;
  shareDocument(options: {
    uri: string;
    mimeType: string;
    fileName?: string;
    title?: string;
  }): Promise<{ shared: boolean }>;
  verifySavedFile(options: { uri: string }): Promise<{ exists: boolean }>;
}

const DocumentFileNative = registerPlugin<DocumentFilePluginInterface>('DocumentFile');
const CapacitorShareFallback = registerPlugin<{
  share(options: { title?: string; text?: string; url?: string; dialogTitle?: string }): Promise<{ activityType?: string }>;
}>('Share');

export interface SavedDeviceFileInfo {
  uri: string;
  fileName: string;
  location: string;
  mimeType: string;
  savedAt: string;
}

const SAVED_FILES_STORAGE_KEY = 'izi_saved_device_files_v1';

function readSavedFilesMap(): Record<string, SavedDeviceFileInfo> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(SAVED_FILES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SavedDeviceFileInfo>) : {};
  } catch {
    return {};
  }
}

function writeSavedFileRecord(artifactId: string, info: SavedDeviceFileInfo): void {
  if (typeof window === 'undefined' || !window.localStorage || !artifactId) return;
  try {
    const map = readSavedFilesMap();
    map[artifactId] = info;
    // Keep bounded to the most recent 150 saved references
    const keys = Object.keys(map);
    if (keys.length > 150) {
      const sorted = keys.sort((a, b) => (map[a]?.savedAt || '').localeCompare(map[b]?.savedAt || ''));
      for (const oldKey of sorted.slice(0, keys.length - 150)) {
        delete map[oldKey];
      }
    }
    window.localStorage.setItem(SAVED_FILES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getSavedDeviceFileInfo(artifactId: string): SavedDeviceFileInfo | null {
  if (!artifactId) return null;
  const info = readSavedFilesMap()[artifactId];
  return info && info.uri ? info : null;
}

export function removeSavedDeviceFileInfo(artifactId: string): void {
  if (typeof window === 'undefined' || !window.localStorage || !artifactId) return;
  try {
    const map = readSavedFilesMap();
    if (artifactId in map) {
      delete map[artifactId];
      window.localStorage.setItem(SAVED_FILES_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }
}

export function stripMimeCharset(mimeType: string): string {
  return String(mimeType || 'application/octet-stream')
    .split(';')[0]
    .trim()
    .toLowerCase() || 'application/octet-stream';
}

export function resolveArtifactMimeType(artifact: Pick<GeneratedDocumentArtifact, 'format' | 'mimeType'>): string {
  const fromFormat = getMimeTypeForFormat(artifact.format);
  if (fromFormat) return fromFormat;
  return artifact.mimeType || 'application/octet-stream';
}

/**
 * Produces a safe, cross-platform filename for Downloads / Documents on Android & Web.
 * Preserves readable words and extension while removing forbidden path/filesystem chars.
 */
export function sanitizeDownloadFileName(rawName: string, fallbackExt = 'pdf'): string {
  const cleaned = String(rawName || '')
    .trim()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_-]+$/g, '');

  if (!cleaned) {
    return `Izi_AI_Document.${fallbackExt}`;
  }

  const hasExt = /\.[a-z0-9]{1,8}$/i.test(cleaned);
  const fullRaw = hasExt ? cleaned : `${cleaned}.${fallbackExt}`;
  const lastDot = fullRaw.lastIndexOf('.');
  const rawStem = fullRaw.slice(0, lastDot).replace(/[_-]+$/g, '') || 'Izi_AI_Document';
  const rawExt = fullRaw.slice(lastDot);
  const full = `${rawStem}${rawExt}`;
  if (full.length <= 120) return full;

  const stem = rawStem.slice(0, Math.max(1, 120 - rawExt.length)).replace(/[_-]+$/g, '');
  return `${stem}${rawExt}`;
}

export function makeUniqueFileName(desiredName: string, existingNames: Iterable<string>): string {
  const safe = sanitizeDownloadFileName(desiredName);
  const existingLower = new Set<string>();
  for (const name of existingNames) {
    existingLower.add(String(name || '').toLowerCase());
  }
  if (!existingLower.has(safe.toLowerCase())) {
    return safe;
  }
  const dotIdx = safe.lastIndexOf('.');
  const stem = dotIdx > 0 ? safe.slice(0, dotIdx) : safe;
  const ext = dotIdx > 0 ? safe.slice(dotIdx) : '';
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `${stem}_(${i})${ext}`;
    if (!existingLower.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
  return `${stem}_${Date.now()}${ext}`;
}

interface ClientStoredDocument {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  createdAtMs: number;
}

const MAX_HOT_CACHE_DOCS = 25;
const clientDocumentStore = new Map<string, ClientStoredDocument>();

export function registerClientGeneratedDocument(input: {
  id: string;
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
}): string {
  if (clientDocumentStore.size >= MAX_HOT_CACHE_DOCS) {
    const oldest = Array.from(clientDocumentStore.entries())
      .sort((a, b) => a[1].createdAtMs - b[1].createdAtMs)
      .slice(0, clientDocumentStore.size - MAX_HOT_CACHE_DOCS + 1);
    for (const [oldId] of oldest) {
      clientDocumentStore.delete(oldId);
    }
  }
  clientDocumentStore.set(input.id, {
    bytes: input.bytes,
    fileName: input.fileName,
    mimeType: input.mimeType,
    createdAtMs: Date.now(),
  });
  return `/api/documents/${input.id}/download`;
}

export function getClientGeneratedDocument(id: string): ClientStoredDocument | undefined {
  return clientDocumentStore.get(id);
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function verifySavedDeviceFile(artifactId: string): Promise<boolean> {
  const info = getSavedDeviceFileInfo(artifactId);
  if (!info || !Capacitor.isNativePlatform()) return false;
  try {
    const res = await DocumentFileNative.verifySavedFile({ uri: info.uri });
    if (!res.exists) {
      removeSavedDeviceFileInfo(artifactId);
    }
    return Boolean(res.exists);
  } catch {
    return false;
  }
}

async function saveBytesToDeviceOrBrowser(
  artifactId: string,
  bytes: Uint8Array,
  rawFileName: string,
  rawMimeType: string,
  formatExt: string
): Promise<{
  success: boolean;
  path?: string;
  uri?: string;
  location?: string;
  displayName?: string;
  error?: string;
}> {
  if (!bytes || bytes.byteLength === 0) {
    return { success: false, error: 'Generated file was empty.' };
  }

  const safeName = sanitizeDownloadFileName(rawFileName, formatExt);
  const cleanMime = stripMimeCharset(rawMimeType);

  if (Capacitor.isNativePlatform()) {
    const base64Data = uint8ArrayToBase64(bytes);

    // 1) Primary Android path: scoped-storage MediaStore.Downloads/Izi AI (no storage permission needed on Android 10+)
    try {
      const nativeSaved = await DocumentFileNative.saveToDownloads({
        fileName: safeName,
        mimeType: cleanMime,
        base64Data,
      });
      if (nativeSaved?.uri) {
        writeSavedFileRecord(artifactId, {
          uri: nativeSaved.uri,
          fileName: nativeSaved.displayName || safeName,
          location: nativeSaved.location || `Downloads/Izi AI/${safeName}`,
          mimeType: nativeSaved.mimeType || cleanMime,
          savedAt: new Date().toISOString(),
        });
        return {
          success: true,
          uri: nativeSaved.uri,
          path: nativeSaved.uri,
          location: nativeSaved.location,
          displayName: nativeSaved.displayName,
        };
      }
    } catch (nativeErr) {
      console.warn('[DocumentDownload] Native MediaStore save unavailable, falling back to Filesystem:', nativeErr);
    }

    // 2) Fallback for older APK builds: Capacitor Filesystem Directory.Documents (persistent, outside cache)
    try {
      let existingNames: string[] = [];
      try {
        const listing = await Filesystem.readdir({
          path: 'Izi_AI',
          directory: Directory.Documents,
        });
        existingNames = listing.files.map((f) => f.name);
      } catch {
        existingNames = [];
      }
      const uniqueName = makeUniqueFileName(safeName, existingNames);
      const written = await Filesystem.writeFile({
        path: `Izi_AI/${uniqueName}`,
        data: base64Data,
        directory: Directory.Documents,
        recursive: true,
      });
      const location = `Documents/Izi_AI/${uniqueName}`;
      writeSavedFileRecord(artifactId, {
        uri: written.uri,
        fileName: uniqueName,
        location,
        mimeType: cleanMime,
        savedAt: new Date().toISOString(),
      });
      return {
        success: true,
        uri: written.uri,
        path: written.uri,
        location,
        displayName: uniqueName,
      };
    } catch (fsErr) {
      return {
        success: false,
        error:
          fsErr instanceof Error
            ? `Could not save file to device storage: ${fsErr.message}`
            : 'Could not save file to device storage.',
      };
    }
  }

  // Web browser download
  const copy = cloneBytes(bytes);
  const blob = new Blob([copy.buffer as ArrayBuffer], { type: rawMimeType || cleanMime });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = safeName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
  return {
    success: true,
    location: `Downloads/${safeName}`,
    displayName: safeName,
  };
}

export type FetchDocumentBytesResult =
  | {
      ok: true;
      bytes: Uint8Array;
      mimeType: string;
      fileName: string;
      source: 'local' | 'remote' | 'firebase_storage' | 'firestore_chunks' | 'indexeddb';
    }
  | {
      ok: false;
      error: string;
      status?: number;
      expired?: boolean;
    };

function cloneBytes(bytes: Uint8Array): Uint8Array {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function buildServerCandidateUrls(
  artifact: GeneratedDocumentArtifact,
  mode: 'preview' | 'download'
): string[] {
  const urls: string[] = [];
  const token =
    artifact.downloadToken && artifact.downloadToken !== 'client-local'
      ? artifact.downloadToken
      : '';
  const appendUnique = (u: string | undefined | null) => {
    const clean = String(u || '').trim();
    if (!clean || clean.startsWith('local-doc://')) return;
    if (!urls.includes(clean)) urls.push(clean);
  };

  if (artifact.id && /^doc_[a-f0-9]{24}$/.test(artifact.id)) {
    const base =
      mode === 'preview'
        ? artifact.previewUrl || `/api/documents/${artifact.id}/preview`
        : `/api/documents/${artifact.id}/download`;
    appendUnique(token && !base.includes('token=') ? `${base}?token=${encodeURIComponent(token)}` : base);
  }

  if (artifact.downloadUrl && !artifact.downloadUrl.startsWith('local-doc://')) {
    const raw = artifact.downloadUrl;
    appendUnique(token && !raw.includes('token=') ? `${raw}?token=${encodeURIComponent(token)}` : raw);
  }

  return urls;
}

export async function fetchGeneratedDocumentBytes(
  artifact: GeneratedDocumentArtifact,
  authToken?: string | null,
  userUid?: string | null,
  mode: 'preview' | 'download' = 'preview'
): Promise<FetchDocumentBytesResult> {
  const docId = String(artifact?.id || '').trim();
  const rawUrl = String(artifact?.downloadUrl || '').trim();
  const localDocId = rawUrl.startsWith('local-doc://')
    ? rawUrl.slice('local-doc://'.length).trim()
    : docId;

  // 1) Try permanent authenticated server endpoints first (always serves original stored file)
  const serverUrls = buildServerCandidateUrls(artifact, mode);
  let lastHttpStatus: number | undefined;
  let lastHttpError: string | null = null;

  if (serverUrls.length > 0) {
    const idToken = await getActiveFirebaseIdToken(authToken);
    const headers: Record<string, string> = {};
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    if (userUid && userUid.trim()) {
      headers['x-user-uid'] = userUid.trim();
    }
    if (artifact.downloadToken && artifact.downloadToken !== 'client-local') {
      headers['x-document-token'] = artifact.downloadToken;
    }

    for (const candidateUrl of serverUrls) {
      try {
        const endpoint = resolveApiEndpoint(candidateUrl);
        const response = await fetch(endpoint, { method: 'GET', headers });
        if (response.ok) {
          const arrayBuffer = await response.arrayBuffer();
          const bytes = new Uint8Array(arrayBuffer);
          if (bytes.byteLength > 0) {
            const mimeType =
              response.headers.get('content-type') ||
              resolveArtifactMimeType(artifact);
            if (docId) {
              registerClientGeneratedDocument({
                id: docId,
                bytes: cloneBytes(bytes),
                fileName: artifact.fileName,
                mimeType,
              });
              void saveDocumentToIndexedDb({
                id: docId,
                bytes: cloneBytes(bytes),
                fileName: artifact.fileName,
                mimeType,
                sha256: artifact.sha256 || '',
                ownerUid: userUid || artifact.ownerUid || null,
                chatId: artifact.chatId || null,
                messageId: artifact.messageId || null,
                createdAt: artifact.createdAt || new Date().toISOString(),
              });
            }
            return {
              ok: true,
              bytes,
              mimeType,
              fileName: artifact.fileName,
              source: 'remote',
            };
          }
        } else {
          lastHttpStatus = response.status;
          const errBody = await response.json().catch(() => ({} as { error?: string }));
          lastHttpError = errBody.error || null;
          if (response.status === 403) {
            return {
              ok: false,
              status: 403,
              expired: false,
              error: lastHttpError || 'You do not have permission to access this document.',
            };
          }
        }
      } catch (networkErr) {
        lastHttpError =
          networkErr instanceof Error ? networkErr.message : 'Unable to reach document server.';
      }
    }
  }

  // 2) Durable cloud storage (Firebase Storage / Firestore chunks) & IndexedDB fallback
  const durableRes = await retrieveDurableDocumentBytes(artifact, userUid);
  if (durableRes.ok === true) {
    if (docId) {
      registerClientGeneratedDocument({
        id: docId,
        bytes: cloneBytes(durableRes.bytes),
        fileName: durableRes.fileName,
        mimeType: durableRes.mimeType,
      });
    }
    return {
      ok: true,
      bytes: durableRes.bytes,
      mimeType: durableRes.mimeType,
      fileName: durableRes.fileName,
      source: durableRes.source,
    };
  }

  // 3) Hot in-memory cache last-resort only
  const cachedLocal = localDocId ? clientDocumentStore.get(localDocId) : undefined;
  if (cachedLocal && cachedLocal.bytes.byteLength > 0) {
    return {
      ok: true,
      bytes: cloneBytes(cachedLocal.bytes),
      mimeType: cachedLocal.mimeType || resolveArtifactMimeType(artifact),
      fileName: cachedLocal.fileName || artifact.fileName,
      source: 'local',
    };
  }

  const missing =
    lastHttpStatus === 404 ||
    lastHttpStatus === 410 ||
    rawUrl.startsWith('local-doc://') ||
    !rawUrl;
  return {
    ok: false,
    status: lastHttpStatus,
    expired: missing,
    error:
      lastHttpError ||
      (missing
        ? 'The original stored document file could not be found in persistent storage. It may have been deleted or created before durable storage was enabled.'
        : 'Unable to retrieve document right now. Please check your connection and try again.'),
  };
}

export async function downloadGeneratedDocument(
  artifact: GeneratedDocumentArtifact,
  authToken?: string | null,
  userUid?: string | null
): Promise<{
  success: boolean;
  path?: string;
  uri?: string;
  location?: string;
  displayName?: string;
  error?: string;
}> {
  try {
    const fetched = await fetchGeneratedDocumentBytes(artifact, authToken, userUid, 'download');
    if (fetched.ok === false) {
      return { success: false, error: fetched.error };
    }
    return await saveBytesToDeviceOrBrowser(
      artifact.id,
      fetched.bytes,
      fetched.fileName || artifact.fileName,
      fetched.mimeType || resolveArtifactMimeType(artifact),
      artifact.format
    );
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Unable to download document.',
    };
  }
}

async function ensureNativeSavedFile(
  artifact: GeneratedDocumentArtifact,
  authToken?: string | null,
  userUid?: string | null
): Promise<{ ok: true; info: SavedDeviceFileInfo } | { ok: false; error: string }> {
  const existing = getSavedDeviceFileInfo(artifact.id);
  if (existing) {
    try {
      const check = await DocumentFileNative.verifySavedFile({ uri: existing.uri });
      if (check.exists) {
        return { ok: true, info: existing };
      }
      removeSavedDeviceFileInfo(artifact.id);
    } catch {
      // Older APK build without native plugin: trust URI from Filesystem fallback
      return { ok: true, info: existing };
    }
  }

  const saved = await downloadGeneratedDocument(artifact, authToken, userUid);
  if (!saved.success || !saved.uri) {
    return { ok: false, error: saved.error || 'Could not save document on device before opening.' };
  }
  return {
    ok: true,
    info: {
      uri: saved.uri,
      fileName: saved.displayName || artifact.fileName,
      location: saved.location || artifact.fileName,
      mimeType: stripMimeCharset(resolveArtifactMimeType(artifact)),
      savedAt: new Date().toISOString(),
    },
  };
}

/**
 * Opens a generated document using the phone's native viewer app on Android APK,
 * or opens the built-in preview viewer on Web (no popup/window.open blocking).
 */
export async function openGeneratedDocument(
  artifact: GeneratedDocumentArtifact,
  authToken?: string | null,
  userUid?: string | null,
  onWebPreview?: () => void
): Promise<{ success: boolean; error?: string; usedPreviewFallback?: boolean }> {
  if (!Capacitor.isNativePlatform()) {
    if (onWebPreview) {
      onWebPreview();
      return { success: true, usedPreviewFallback: true };
    }
    return { success: false, error: 'Use Preview to inspect this document in the browser.' };
  }

  const ensured = await ensureNativeSavedFile(artifact, authToken, userUid);
  if (ensured.ok === false) {
    return { success: false, error: ensured.error };
  }

  try {
    await DocumentFileNative.openDocument({
      uri: ensured.info.uri,
      mimeType: ensured.info.mimeType,
      fileName: ensured.info.fileName,
    });
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : 'No app on this device could open this file. Try downloading or sharing it.',
    };
  }
}

/**
 * Shares a generated document via the native Android share sheet on APK (MediaStore / FileProvider URI)
 * or via the Web Share API with files on supported browsers.
 */
export async function shareGeneratedDocument(
  artifact: GeneratedDocumentArtifact,
  authToken?: string | null,
  userUid?: string | null
): Promise<{ success: boolean; message?: string; error?: string; fallbackCopied?: boolean }> {
  if (Capacitor.isNativePlatform()) {
    const ensured = await ensureNativeSavedFile(artifact, authToken, userUid);
    if (ensured.ok === false) {
      return { success: false, error: ensured.error };
    }
    try {
      await DocumentFileNative.shareDocument({
        uri: ensured.info.uri,
        mimeType: ensured.info.mimeType,
        fileName: ensured.info.fileName,
        title: `Share ${ensured.info.fileName}`,
      });
      return { success: true };
    } catch {
      // Fallback to @capacitor/share with a cache copy if custom plugin isn't compiled in yet
      try {
        const fetched = await fetchGeneratedDocumentBytes(artifact, authToken, userUid, 'download');
        if (fetched.ok === false) return { success: false, error: fetched.error };
        const safeName = sanitizeDownloadFileName(fetched.fileName || artifact.fileName, artifact.format);
        const cacheWrite = await Filesystem.writeFile({
          path: safeName,
          data: uint8ArrayToBase64(fetched.bytes),
          directory: Directory.Cache,
          recursive: true,
        });
        await CapacitorShareFallback.share({
          title: safeName,
          text: artifact.title || safeName,
          url: cacheWrite.uri,
          dialogTitle: `Share ${safeName}`,
        });
        return { success: true };
      } catch (fallbackErr) {
        return {
          success: false,
          error:
            fallbackErr instanceof Error
              ? fallbackErr.message
              : 'Could not open share sheet on this device.',
        };
      }
    }
  }

  // Web Share API (files support on mobile browsers, Edge, Safari, Chrome)
  const fetched = await fetchGeneratedDocumentBytes(artifact, authToken, userUid, 'download');
  if (fetched.ok === false) {
    return { success: false, error: fetched.error };
  }

  const safeName = sanitizeDownloadFileName(fetched.fileName || artifact.fileName, artifact.format);
  const cleanMime = stripMimeCharset(fetched.mimeType || resolveArtifactMimeType(artifact));
  const copy = cloneBytes(fetched.bytes);

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([copy.buffer as ArrayBuffer], safeName, { type: cleanMime });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: artifact.title || safeName,
          files: [file],
        });
        return { success: true };
      }
    } catch (shareErr) {
      const errName = (shareErr as { name?: string })?.name;
      if (errName === 'AbortError') {
        return { success: true };
      }
    }
  }

  // Graceful fallback on browsers without file Web Share: save download and tell user honestly
  const dl = await saveBytesToDeviceOrBrowser(artifact.id, fetched.bytes, safeName, cleanMime, artifact.format);
  if (dl.success) {
    return {
      success: true,
      message: `Sharing files directly isn't supported in this browser — saved ${safeName} instead.`,
      fallbackCopied: false,
    };
  }
  return {
    success: false,
    error: dl.error || 'Sharing is not supported in this browser.',
  };
}

export async function deleteGeneratedDocumentPermanently(
  artifact: GeneratedDocumentArtifact,
  authToken?: string | null,
  userUid?: string | null
): Promise<{ success: boolean; error?: string }> {
  const docId = String(artifact?.id || '').trim();
  if (!docId) return { success: false, error: 'Missing document identifier.' };

  clientDocumentStore.delete(docId);
  removeSavedDeviceFileInfo(docId);
  await deleteDurableGeneratedDocument(artifact, userUid);

  if (/^doc_[a-f0-9]{24}$/.test(docId)) {
    try {
      const idToken = await getActiveFirebaseIdToken(authToken);
      const headers: Record<string, string> = {};
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      if (userUid && userUid.trim()) headers['x-user-uid'] = userUid.trim();
      if (artifact.downloadToken && artifact.downloadToken !== 'client-local') {
        headers['x-document-token'] = artifact.downloadToken;
      }
      const resp = await fetch(resolveApiEndpoint(`/api/documents/${docId}`), {
        method: 'DELETE',
        headers,
      });
      if (!resp.ok && resp.status !== 404) {
        const body = await resp.json().catch(() => ({} as { error?: string }));
        return { success: false, error: body.error || `Delete failed (HTTP ${resp.status}).` };
      }
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Unable to remove file from server.',
      };
    }
  }

  return { success: true };
}
