import {
  deleteObject,
  getDownloadURL,
  ref as storageRef,
} from 'firebase/storage';
import { auth, storage } from './firebaseClient';
import {
  deleteAppOwnedDriveFile,
  downloadFileBlobFromGoogleDrive,
  getGoogleDriveFileMetadata,
  getInMemoryDriveStorageToken,
  IZI_AI_DRIVE_ROOT_FOLDER,
  MAX_DRIVE_STORAGE_FILE_BYTES,
  toSafeDriveFileName,
  uploadOriginalFileToGoogleDrive,
} from './googleDriveStorageService';

export type LibraryStorageProvider = 'google_drive' | 'firebase' | 'supabase';

export interface StorageLocationDescriptor {
  storagePath?: string;
  storageProvider?: LibraryStorageProvider;
  storageBucket?: string;
  cloudFileId?: string;
  externalUrl?: string;
  mimeType?: string;
  source?: string;
  isAppOwnedDriveFile?: boolean;
}

export interface StorageUploadResult {
  storageProvider: LibraryStorageProvider;
  storageBucket: string;
  storagePath: string;
  signedUrl: string;
  cloudFileId?: string;
  externalUrl?: string;
}

export const MAX_STORAGE_FILE_BYTES = MAX_DRIVE_STORAGE_FILE_BYTES; // 50 MB limit
const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{8,256}$/;
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

interface StorageProviderTestHooks {
  uid?: string;
  driveAccessToken?: string | null;
}

let testHooks: StorageProviderTestHooks | null = null;

export function __setStorageProviderTestHooks(hooks: StorageProviderTestHooks | null): void {
  testHooks = hooks;
}

export function toSafeStorageFileName(rawName: string): string {
  return toSafeDriveFileName(rawName)
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 140) || 'library_file';
}

export function detectStorageProvider(
  uid: string,
  descriptor: StorageLocationDescriptor | string | undefined
): LibraryStorageProvider | null {
  if (!descriptor) return null;
  if (typeof descriptor === 'string') {
    const trimmed = descriptor.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith(`users/${uid}/library/`)) return 'firebase';
    if (trimmed.startsWith(`${uid}/`)) return 'supabase';
    if (DRIVE_ID_REGEX.test(trimmed)) return 'google_drive';
    return null;
  }
  if (
    descriptor.storageProvider === 'google_drive' ||
    descriptor.storageProvider === 'firebase' ||
    descriptor.storageProvider === 'supabase'
  ) {
    return descriptor.storageProvider;
  }
  const path = String(descriptor.storagePath || '').trim();
  if (!path) return null;
  if (path.startsWith(`users/${uid}/library/`)) return 'firebase';
  if (path.startsWith(`${uid}/`)) return 'supabase';
  if (DRIVE_ID_REGEX.test(path)) return 'google_drive';
  return null;
}

export function assertUserOwnedStoragePath(
  uid: string,
  storagePath: string,
  provider: LibraryStorageProvider
): void {
  if (!uid || !VALID_ID_REGEX.test(uid)) {
    const err: Error & { code?: string } = new Error('Invalid user ID.');
    err.code = 'storage/unauthorized';
    throw err;
  }
  const normalized = String(storagePath || '').trim();
  if (!normalized || normalized.includes('..') || normalized.startsWith('/')) {
    const err: Error & { code?: string } = new Error('Invalid storage path.');
    err.code = 'storage/unauthorized';
    throw err;
  }
  if (provider === 'google_drive') {
    if (!DRIVE_ID_REGEX.test(normalized)) {
      const err: Error & { code?: string } = new Error('Invalid Google Drive file identifier.');
      err.code = 'storage/invalid-argument';
      throw err;
    }
    return;
  }
  if (provider === 'supabase') {
    const parts = normalized.split('/').filter(Boolean);
    if (parts.length < 3 || parts[0] !== uid) {
      const err: Error & { code?: string } = new Error(
        'Access denied: legacy storage object path does not belong to the signed-in user.'
      );
      err.code = 'storage/unauthorized';
      throw err;
    }
    return;
  }
  if (!normalized.startsWith(`users/${uid}/library/`)) {
    const err: Error & { code?: string } = new Error(
      'Access denied: Firebase storage path does not belong to the signed-in user.'
    );
    err.code = 'storage/unauthorized';
    throw err;
  }
}

async function assertSignedInMatchingUser(uid: string): Promise<void> {
  if (testHooks?.uid) {
    if (testHooks.uid !== uid) {
      const err: Error & { code?: string } = new Error(
        'Authenticated user does not match Library owner UID.'
      );
      err.code = 'auth/unauthenticated';
      throw err;
    }
    return;
  }

  await auth.authStateReady().catch(() => undefined);
  if (!auth.currentUser || auth.currentUser.uid !== uid) {
    const err: Error & { code?: string } = new Error(
      'Banza winjire muri konti yawe kugira ngo ubike cyangwa ufungure amadosiye.'
    );
    err.code = 'auth/unauthenticated';
    throw err;
  }
}

function resolveDriveToken(explicitToken?: string | null): string | null {
  if (explicitToken) return explicitToken;
  if (testHooks && 'driveAccessToken' in testHooks) {
    return testHooks.driveAccessToken || null;
  }
  return getInMemoryDriveStorageToken();
}

export async function uploadLibraryFileToPrimaryStorage(
  uid: string,
  itemId: string,
  blob: Blob,
  fileName: string,
  mimeType?: string,
  options?: {
    operationId?: string;
    onProgress?: (percent: number) => void;
    timeoutMs?: number;
    driveAccessToken?: string | null;
  }
): Promise<StorageUploadResult> {
  const opId = options?.operationId || `gdrive_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (!uid || !VALID_ID_REGEX.test(uid)) {
    throw Object.assign(new Error('Invalid user ID for Google Drive upload.'), { code: 'storage/invalid-argument' });
  }
  if (!itemId || !VALID_ID_REGEX.test(itemId)) {
    throw Object.assign(new Error('Invalid item ID for Google Drive upload.'), { code: 'storage/invalid-argument' });
  }
  await assertSignedInMatchingUser(uid);

  const driveAccessToken = resolveDriveToken(options?.driveAccessToken);

  console.info(
    `[LibrarySave][${opId}] Google Drive upload start: folder="${IZI_AI_DRIVE_ROOT_FOLDER}/${uid}", file="${fileName}", size=${blob?.size || 0}`
  );

  const uploaded = await uploadOriginalFileToGoogleDrive({
    uid,
    itemId,
    blob,
    fileName,
    mimeType,
    accessToken: driveAccessToken,
    timeoutMs: options?.timeoutMs,
    onProgress: options?.onProgress,
  });

  console.info(
    `[LibrarySave][${opId}] Google Drive upload verified: driveFileId="${uploaded.driveFileId}", name="${uploaded.name}"`
  );

  return {
    storageProvider: 'google_drive',
    storageBucket: IZI_AI_DRIVE_ROOT_FOLDER,
    storagePath: uploaded.driveFileId,
    signedUrl: uploaded.webViewLink || '',
    cloudFileId: uploaded.driveFileId,
    externalUrl: uploaded.webViewLink,
  };
}

export async function getLibraryFileDownloadUrl(
  uid: string,
  descriptor: StorageLocationDescriptor | string | undefined,
  _expiresInSeconds = 120
): Promise<string | null> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !descriptor) return null;

  const storagePath =
    typeof descriptor === 'string'
      ? descriptor.trim()
      : String(descriptor.storagePath || '').trim();
  if (!storagePath) return null;

  const provider = detectStorageProvider(uid, descriptor);
  if (!provider) return null;

  assertUserOwnedStoragePath(uid, storagePath, provider);
  await assertSignedInMatchingUser(uid);

  if (provider === 'firebase') {
    try {
      return await getDownloadURL(storageRef(storage, storagePath));
    } catch (err) {
      console.warn('[LibraryStorage] Legacy Firebase Storage download URL warning:', err);
      return null;
    }
  }

  if (provider === 'google_drive') {
    if (typeof descriptor !== 'string' && descriptor.externalUrl) {
      return descriptor.externalUrl;
    }
    const token = resolveDriveToken();
    if (!token) return null;
    try {
      const meta = await getGoogleDriveFileMetadata(token, storagePath);
      return meta?.webViewLink || null;
    } catch {
      return null;
    }
  }

  // Legacy Supabase storage is inactive; allow Firestore inline/text fallback cleanly
  return null;
}

export async function downloadLibraryFileBlob(
  uid: string,
  descriptor: StorageLocationDescriptor | string | undefined,
  options?: { driveAccessToken?: string | null }
): Promise<Blob | null> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !descriptor) return null;

  const storagePath =
    typeof descriptor === 'string'
      ? descriptor.trim()
      : String(descriptor.storagePath || '').trim();
  if (!storagePath) return null;

  const provider = detectStorageProvider(uid, descriptor);
  if (!provider) return null;

  assertUserOwnedStoragePath(uid, storagePath, provider);
  await assertSignedInMatchingUser(uid);

  if (provider === 'google_drive') {
    const token = resolveDriveToken(options?.driveAccessToken);
    const mimeType = typeof descriptor !== 'string' ? descriptor.mimeType : undefined;
    return downloadFileBlobFromGoogleDrive({
      driveFileId: storagePath,
      mimeType,
      accessToken: token,
    });
  }

  if (provider === 'firebase') {
    const url = await getLibraryFileDownloadUrl(uid, descriptor);
    if (!url) return null;
    const res = await fetch(url);
    if (!res.ok) return null;
    return res.blob();
  }

  // Legacy Supabase storage is inactive; return null so callers fall back to stored preview/text safely
  return null;
}

export async function deleteLibraryFileFromStorage(
  uid: string,
  descriptor: StorageLocationDescriptor | string | undefined,
  options?: { driveAccessToken?: string | null }
): Promise<void> {
  if (!uid || !VALID_ID_REGEX.test(uid) || !descriptor) return;

  const storagePath =
    typeof descriptor === 'string'
      ? descriptor.trim()
      : String(descriptor.storagePath || '').trim();
  if (!storagePath) return;

  const provider = detectStorageProvider(uid, descriptor);
  if (!provider) return;

  assertUserOwnedStoragePath(uid, storagePath, provider);
  await assertSignedInMatchingUser(uid);

  if (provider === 'google_drive') {
    // Never delete pre-existing imported Drive files (`source === 'google_drive'`) or non-app-owned files
    if (
      typeof descriptor !== 'string' &&
      (descriptor.source === 'google_drive' || descriptor.isAppOwnedDriveFile === false)
    ) {
      return;
    }
    const token = resolveDriveToken(options?.driveAccessToken);
    if (!token) {
      // Allow deleting Library metadata cleanly even if Google Drive session is currently disconnected;
      // the Drive file itself remains untouched unless the user authorizes Drive removal.
      console.warn(
        `[LibraryStorage] Google Drive token unavailable; skipping remote Drive delete for "${storagePath}".`
      );
      return;
    }
    await deleteAppOwnedDriveFile({
      uid,
      driveFileId: storagePath,
      accessToken: token,
    });
    return;
  }

  if (provider === 'firebase') {
    try {
      await deleteObject(storageRef(storage, storagePath));
    } catch (err: any) {
      if (err?.code === 'storage/object-not-found') return;
      throw err;
    }
    return;
  }

  // Legacy Supabase Storage is disabled; skip remote deletion cleanly
}
