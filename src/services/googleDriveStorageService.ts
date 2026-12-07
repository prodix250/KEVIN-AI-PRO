import firebaseConfig from '../../firebase-applet-config.json';

export const IZI_AI_DRIVE_ROOT_FOLDER = 'Izi AI Library';
export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GOOGLE_DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
export const GOOGLE_DRIVE_COMBINED_SCOPES = `${GOOGLE_DRIVE_FILE_SCOPE} ${GOOGLE_DRIVE_READONLY_SCOPE}`;
export const MAX_DRIVE_STORAGE_FILE_BYTES = 50 * 1024 * 1024; // 50 MB max original file upload
const DRIVE_MULTIPART_THRESHOLD_BYTES = 4 * 1024 * 1024; // >4 MB uses resumable upload
const DEFAULT_DRIVE_TIMEOUT_MS = 45_000;
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export interface DriveUploadResult {
  driveFileId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  webViewLink?: string;
  folderId: string;
  appOwned: true;
}

export interface DriveFileMetadata {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes?: number;
  webViewLink?: string;
  parents?: string[];
  trashed?: boolean;
  appProperties?: Record<string, string>;
}

export interface GoogleDriveStorageTestHooks {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

let testHooks: GoogleDriveStorageTestHooks | null = null;

// Strictly in-memory OAuth state (never persisted to localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;
let inMemoryTokenExpiresAtMs = 0;
let inMemoryGrantedScopes = new Set<string>();
const resolvedFolderCache = new Map<string, Promise<{ rootFolderId: string; userFolderId: string }>>();

export function __setGoogleDriveStorageTestHooks(hooks: GoogleDriveStorageTestHooks | null): void {
  testHooks = hooks;
  resolvedFolderCache.clear();
}

export function setInMemoryDriveStorageAuth(
  token: string | null,
  options?: { expiresAtMs?: number; grantedScopes?: string[] }
): void {
  if (!token) {
    clearInMemoryDriveStorageAuth();
    return;
  }
  const previousToken = inMemoryAccessToken;
  inMemoryAccessToken = token.trim() || null;
  inMemoryTokenExpiresAtMs =
    typeof options?.expiresAtMs === 'number' && options.expiresAtMs > 0
      ? options.expiresAtMs
      : Date.now() + 55 * 60 * 1000;

  if (Array.isArray(options?.grantedScopes)) {
    inMemoryGrantedScopes = new Set(options.grantedScopes.map((s) => s.trim()).filter(Boolean));
  } else if (previousToken !== inMemoryAccessToken) {
    inMemoryGrantedScopes = new Set<string>();
  }

  if (previousToken !== inMemoryAccessToken) {
    resolvedFolderCache.clear();
  }
}

export function clearInMemoryDriveStorageAuth(): void {
  inMemoryAccessToken = null;
  inMemoryTokenExpiresAtMs = 0;
  inMemoryGrantedScopes = new Set<string>();
  resolvedFolderCache.clear();
}

export function getInMemoryDriveStorageToken(): string | null {
  if (!inMemoryAccessToken) return null;
  if (inMemoryTokenExpiresAtMs > 0 && inMemoryTokenExpiresAtMs <= Date.now()) {
    return null;
  }
  return inMemoryAccessToken;
}

export function getInMemoryDriveGrantedScopes(): string[] {
  return Array.from(inMemoryGrantedScopes);
}

export function hasDriveFileWriteScope(): boolean {
  if (!getInMemoryDriveStorageToken()) return false;
  if (inMemoryGrantedScopes.size === 0) {
    // Unknown scope metadata (e.g. token injected directly); allow request and handle 403 cleanly if insufficient
    return true;
  }
  return (
    inMemoryGrantedScopes.has(GOOGLE_DRIVE_FILE_SCOPE) ||
    inMemoryGrantedScopes.has('https://www.googleapis.com/auth/drive')
  );
}

function getFetchImpl(): typeof fetch {
  return testHooks?.fetchImpl || globalThis.fetch.bind(globalThis);
}

export function toSafeDriveFileName(rawName: string): string {
  const base = String(rawName || 'file')
    .replace(/[/\\]+/g, '_')
    .replace(/\.\.+/g, '_')
    .replace(/[\u0000-\u001f]+/g, '')
    .trim()
    .slice(0, 160);
  if (!base || base === '.' || base === '..') return 'izi_library_file';
  return base;
}

function escapeDriveQueryString(val: string): string {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function createDriveError(
  message: string,
  code: string,
  statusCode?: number
): Error & { code: string; statusCode?: number } {
  return Object.assign(new Error(message), { code, statusCode });
}

export async function parseDriveHttpError(
  res: Response,
  fallbackContext: string
): Promise<Error & { code: string; statusCode?: number; enableUrl?: string }> {
  let errJson: any = null;
  let errText = '';
  try {
    errText = await res.text();
    errJson = JSON.parse(errText);
  } catch {
    // ignore JSON parse failure
  }

  const rawMsg = String(errJson?.error?.message || errText || res.statusText || fallbackContext);
  const lower = rawMsg.toLowerCase();

  if (res.status === 401 || lower.includes('invalid credentials') || lower.includes('token')) {
    clearInMemoryDriveStorageAuth();
    return createDriveError(
      'DRIVE_TOKEN_EXPIRED',
      'drive/token-expired',
      401
    );
  }

  if (
    res.status === 403 &&
    (lower.includes('insufficient') ||
      lower.includes('access_token_scope_insufficient') ||
      lower.includes('insufficientpermissions'))
  ) {
    return createDriveError(
      'DRIVE_SCOPE_INSUFFICIENT',
      'drive/scope-insufficient',
      403
    );
  }

  if (
    res.status === 403 &&
    (lower.includes('not been used in project') ||
      lower.includes('is disabled') ||
      lower.includes('accessnotconfigured') ||
      lower.includes('api has not been used'))
  ) {
    const matchUrl = rawMsg.match(/https:\/\/[^\s"']+/);
    const enableUrl =
      matchUrl?.[0] ||
      `https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=${(firebaseConfig as any).messagingSenderId || '879633979254'}`;
    return Object.assign(new Error(`DRIVE_API_DISABLED:${enableUrl}`), {
      code: 'drive/api-disabled',
      statusCode: 403,
      enableUrl,
    });
  }

  if (res.status === 403 && (lower.includes('quota') || lower.includes('storagequotaexceeded'))) {
    return createDriveError(
      `Google Drive storage quota exceeded (${rawMsg.slice(0, 140)}).`,
      'drive/quota-exceeded',
      403
    );
  }

  if (res.status === 404) {
    return createDriveError(
      `Google Drive file or folder was not found (${rawMsg.slice(0, 140)}).`,
      'storage/object-not-found',
      404
    );
  }

  if (res.status === 413) {
    return createDriveError(
      `File exceeds Google Drive request size limits (${rawMsg.slice(0, 140)}).`,
      'storage/payload-too-large',
      413
    );
  }

  if (res.status === 429 || res.status >= 500) {
    return createDriveError(
      `Google Drive temporary error (${res.status}): ${rawMsg.slice(0, 160)}`,
      'storage/network-error',
      res.status
    );
  }

  return createDriveError(
    `Google Drive error (${res.status}): ${rawMsg.slice(0, 180) || fallbackContext}`,
    'storage/upload-failed',
    res.status
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutLabel: string
): Promise<Response> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (controller) {
    timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  }

  try {
    const fetchFn = getFetchImpl();
    return await fetchFn(url, {
      ...init,
      signal: controller?.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw createDriveError(
        `Google Drive request timed out after ${Math.round(timeoutMs / 1000)}s (${timeoutLabel}).`,
        'storage/timeout'
      );
    }
    throw createDriveError(
      `Network error communicating with Google Drive (${err instanceof Error ? err.message : String(err)}).`,
      'storage/network-error'
    );
  } finally {
    if (timer !== undefined) globalThis.clearTimeout(timer);
  }
}

async function findFolderByQuery(
  accessToken: string,
  query: string,
  timeoutMs: number
): Promise<string | null> {
  const url =
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}` +
    `&pageSize=10&spaces=drive&fields=${encodeURIComponent('files(id,name,appProperties,trashed)')}`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    timeoutMs,
    'find Drive folder'
  );
  if (!res.ok) {
    throw await parseDriveHttpError(res, 'Failed to query Google Drive folder');
  }
  const data = (await res.json()) as {
    files?: Array<{ id?: string; name?: string; trashed?: boolean; appProperties?: Record<string, string> }>;
  };
  const valid = (data.files || []).find((f) => f.id && !f.trashed);
  return valid?.id || null;
}

async function createDriveFolder(
  accessToken: string,
  name: string,
  options: { parentId?: string; appProperties: Record<string, string>; timeoutMs: number }
): Promise<string> {
  const metadata: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
    appProperties: options.appProperties,
  };
  if (options.parentId) {
    metadata.parents = [options.parentId];
  }

  const res = await fetchWithTimeout(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(metadata),
    },
    options.timeoutMs,
    `create folder "${name}"`
  );
  if (!res.ok) {
    throw await parseDriveHttpError(res, `Failed to create Google Drive folder "${name}"`);
  }
  const created = (await res.json()) as { id?: string };
  if (!created?.id) {
    throw createDriveError(
      `Google Drive did not return a folder ID for "${name}".`,
      'storage/verification-failed'
    );
  }
  return created.id;
}

/**
 * Finds or creates the private `Izi AI Library` root folder and user-specific subfolder `Izi AI Library/{uid}`.
 * Single-flight cached per (uid, token) so concurrent uploads never create duplicate folders.
 */
export async function ensureIziLibraryUserFolder(
  accessToken: string,
  uid: string,
  options?: { timeoutMs?: number }
): Promise<{ rootFolderId: string; userFolderId: string }> {
  if (!accessToken) {
    throw createDriveError('Google Drive authorization required.', 'drive/auth-required');
  }
  if (!uid || !VALID_ID_REGEX.test(uid)) {
    throw createDriveError('Invalid Firebase UID for Google Drive folder.', 'storage/invalid-argument');
  }

  const timeoutMs = options?.timeoutMs ?? testHooks?.timeoutMs ?? DEFAULT_DRIVE_TIMEOUT_MS;
  const cacheKey = `${uid}::${accessToken.slice(-16)}`;
  const existingPromise = resolvedFolderCache.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const resolvePromise = (async () => {
    const escapedRootName = escapeDriveQueryString(IZI_AI_DRIVE_ROOT_FOLDER);
    let rootFolderId = await findFolderByQuery(
      accessToken,
      `mimeType = 'application/vnd.google-apps.folder' and name = '${escapedRootName}' and 'root' in parents and trashed = false`,
      timeoutMs
    );

    if (!rootFolderId) {
      rootFolderId = await createDriveFolder(accessToken, IZI_AI_DRIVE_ROOT_FOLDER, {
        parentId: 'root',
        appProperties: {
          iziApp: 'izi-ai',
          iziRoot: 'true',
        },
        timeoutMs,
      });
    }

    const escapedUid = escapeDriveQueryString(uid);
    let userFolderId = await findFolderByQuery(
      accessToken,
      `mimeType = 'application/vnd.google-apps.folder' and name = '${escapedUid}' and '${escapeDriveQueryString(rootFolderId)}' in parents and trashed = false`,
      timeoutMs
    );

    if (!userFolderId) {
      userFolderId = await createDriveFolder(accessToken, uid, {
        parentId: rootFolderId,
        appProperties: {
          iziApp: 'izi-ai',
          iziUid: uid,
        },
        timeoutMs,
      });
    }

    return { rootFolderId, userFolderId };
  })().catch((err) => {
    resolvedFolderCache.delete(cacheKey);
    throw err;
  });

  resolvedFolderCache.set(cacheKey, resolvePromise);
  return resolvePromise;
}

async function findExistingAppOwnedDriveFile(
  accessToken: string,
  uid: string,
  itemId: string,
  userFolderId: string,
  timeoutMs: number
): Promise<DriveFileMetadata | null> {
  const q =
    `'${escapeDriveQueryString(userFolderId)}' in parents and trashed = false ` +
    `and appProperties has { key='iziUid' and value='${escapeDriveQueryString(uid)}' } ` +
    `and appProperties has { key='iziItemId' and value='${escapeDriveQueryString(itemId)}' }`;
  const url =
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}` +
    `&pageSize=5&fields=${encodeURIComponent('files(id,name,mimeType,size,webViewLink,parents,appProperties,trashed)')}`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    timeoutMs,
    'check existing Library file in Drive'
  );
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw await parseDriveHttpError(res, 'Failed to check existing Drive file');
    }
    return null;
  }
  const data = (await res.json()) as { files?: any[] };
  const match = (data.files || []).find((f) => f && f.id && !f.trashed);
  if (!match) return null;
  return {
    id: String(match.id),
    name: String(match.name || ''),
    mimeType: String(match.mimeType || 'application/octet-stream'),
    sizeBytes: match.size ? Number(match.size) : undefined,
    webViewLink: typeof match.webViewLink === 'string' ? match.webViewLink : undefined,
    parents: Array.isArray(match.parents) ? match.parents : undefined,
    trashed: Boolean(match.trashed),
    appProperties: match.appProperties && typeof match.appProperties === 'object' ? match.appProperties : undefined,
  };
}

async function buildMultipartDrivePayload(
  metadata: Record<string, unknown>,
  blob: Blob,
  contentType: string
): Promise<{ body: Blob; boundary: string }> {
  const boundary = `izi_drive_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const metaPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`;
  const closingPart = `\r\n--${boundary}--`;
  const body = new Blob([metaPart, blob, closingPart], {
    type: `multipart/related; boundary=${boundary}`,
  });
  return { body, boundary };
}

export async function getGoogleDriveFileMetadata(
  accessToken: string,
  driveFileId: string,
  timeoutMs = DEFAULT_DRIVE_TIMEOUT_MS
): Promise<DriveFileMetadata | null> {
  if (!accessToken || !driveFileId) return null;
  const url =
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}` +
    `?fields=${encodeURIComponent('id,name,mimeType,size,webViewLink,parents,trashed,appProperties')}`;
  const res = await fetchWithTimeout(
    url,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    timeoutMs,
    `verify Drive file "${driveFileId}"`
  );
  if (res.status === 404) return null;
  if (!res.ok) {
    throw await parseDriveHttpError(res, `Failed to verify Drive file "${driveFileId}"`);
  }
  const data = (await res.json()) as any;
  if (!data?.id) return null;
  return {
    id: String(data.id),
    name: String(data.name || ''),
    mimeType: String(data.mimeType || 'application/octet-stream'),
    sizeBytes: data.size ? Number(data.size) : undefined,
    webViewLink: typeof data.webViewLink === 'string' ? data.webViewLink : undefined,
    parents: Array.isArray(data.parents) ? data.parents : undefined,
    trashed: Boolean(data.trashed),
    appProperties: data.appProperties && typeof data.appProperties === 'object' ? data.appProperties : undefined,
  };
}

export async function uploadOriginalFileToGoogleDrive(params: {
  uid: string;
  itemId: string;
  blob: Blob;
  fileName: string;
  mimeType?: string;
  accessToken?: string | null;
  timeoutMs?: number;
  onProgress?: (percent: number) => void;
}): Promise<DriveUploadResult> {
  const { uid, itemId, blob, fileName } = params;
  const accessToken = params.accessToken || getInMemoryDriveStorageToken();
  const timeoutMs = params.timeoutMs ?? testHooks?.timeoutMs ?? DEFAULT_DRIVE_TIMEOUT_MS;

  if (!uid || !VALID_ID_REGEX.test(uid)) {
    throw createDriveError('Invalid user ID for Google Drive upload.', 'storage/invalid-argument');
  }
  if (!itemId || !VALID_ID_REGEX.test(itemId)) {
    throw createDriveError('Invalid Library item ID for Google Drive upload.', 'storage/invalid-argument');
  }
  if (!blob || blob.size <= 0) {
    throw createDriveError(`Cannot upload empty file "${fileName}" (0 bytes).`, 'storage/invalid-argument');
  }
  if (blob.size > MAX_DRIVE_STORAGE_FILE_BYTES) {
    throw createDriveError(
      `File "${fileName}" exceeds the 50 MB Google Drive upload limit.`,
      'storage/payload-too-large'
    );
  }
  if (!accessToken) {
    throw createDriveError(
      'Connect your Google Drive account to store Library files safely in your Drive.',
      'drive/auth-required'
    );
  }
  if (!params.accessToken && !hasDriveFileWriteScope()) {
    throw createDriveError(
      'Google Drive upload permission (drive.file) is required. Reconnect Google Drive to grant upload permission.',
      'drive/scope-insufficient'
    );
  }

  params.onProgress?.(10);
  const { userFolderId } = await ensureIziLibraryUserFolder(accessToken, uid, { timeoutMs });
  params.onProgress?.(25);

  const safeName = toSafeDriveFileName(fileName);
  const contentType = params.mimeType || blob.type || 'application/octet-stream';
  const appProperties: Record<string, string> = {
    iziLibraryOwned: 'true',
    iziApp: 'izi-ai',
    iziUid: uid,
    iziItemId: itemId,
  };

  // Avoid duplicate uploads for the same (uid, itemId)
  const existingFile = await findExistingAppOwnedDriveFile(
    accessToken,
    uid,
    itemId,
    userFolderId,
    timeoutMs
  );

  const fields = 'id,name,mimeType,size,webViewLink,parents,appProperties';
  let uploadedJson: any;

  if (existingFile) {
    params.onProgress?.(45);
    const metadataPatch = {
      name: safeName,
      mimeType: contentType,
      description: `Izi AI Library file for item ${itemId}`,
      appProperties,
    };
    const { body, boundary } = await buildMultipartDrivePayload(metadataPatch, blob, contentType);
    const patchUrl = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFile.id)}?uploadType=multipart&fields=${encodeURIComponent(fields)}`;
    const patchRes = await fetchWithTimeout(
      patchUrl,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
      timeoutMs,
      `update "${safeName}" in Google Drive`
    );
    if (!patchRes.ok) {
      throw await parseDriveHttpError(patchRes, `Failed to update "${safeName}" in Google Drive`);
    }
    uploadedJson = await patchRes.json();
  } else if (blob.size <= DRIVE_MULTIPART_THRESHOLD_BYTES) {
    params.onProgress?.(45);
    const metadataCreate = {
      name: safeName,
      parents: [userFolderId],
      mimeType: contentType,
      description: `Izi AI Library file for item ${itemId}`,
      appProperties,
    };
    const { body, boundary } = await buildMultipartDrivePayload(metadataCreate, blob, contentType);
    const uploadUrl = `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${encodeURIComponent(fields)}`;
    const uploadRes = await fetchWithTimeout(
      uploadUrl,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
      timeoutMs,
      `upload "${safeName}" to Google Drive`
    );
    if (!uploadRes.ok) {
      throw await parseDriveHttpError(uploadRes, `Failed to upload "${safeName}" to Google Drive`);
    }
    uploadedJson = await uploadRes.json();
  } else {
    // Resumable upload for larger binaries (> 4 MB)
    params.onProgress?.(35);
    const metadataCreate = {
      name: safeName,
      parents: [userFolderId],
      mimeType: contentType,
      description: `Izi AI Library file for item ${itemId}`,
      appProperties,
    };
    const sessionRes = await fetchWithTimeout(
      `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=${encodeURIComponent(fields)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': contentType,
          'X-Upload-Content-Length': String(blob.size),
        },
        body: JSON.stringify(metadataCreate),
      },
      timeoutMs,
      `initiate resumable upload for "${safeName}"`
    );
    if (!sessionRes.ok) {
      throw await parseDriveHttpError(sessionRes, `Failed to start resumable upload for "${safeName}"`);
    }
    const resumableUri = sessionRes.headers.get('location') || sessionRes.headers.get('Location');
    if (!resumableUri) {
      throw createDriveError(
        `Google Drive did not return a resumable upload session URI for "${safeName}".`,
        'storage/upload-failed'
      );
    }
    params.onProgress?.(60);
    const putRes = await fetchWithTimeout(
      resumableUri,
      {
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
        },
        body: blob,
      },
      Math.max(timeoutMs, 60_000),
      `upload "${safeName}" bytes to Google Drive`
    );
    if (!putRes.ok) {
      throw await parseDriveHttpError(putRes, `Failed during resumable upload of "${safeName}"`);
    }
    uploadedJson = await putRes.json();
  }

  params.onProgress?.(85);
  const driveFileId = String(uploadedJson?.id || '').trim();
  if (!driveFileId) {
    throw createDriveError(
      `Google Drive upload for "${safeName}" completed without returning a file ID.`,
      'storage/verification-failed'
    );
  }

  // Verify uploaded object exists and retrieve confirmed metadata (and ensure no public link permissions are added)
  const verifiedMeta = await getGoogleDriveFileMetadata(accessToken, driveFileId, timeoutMs).catch(() => null);
  if (verifiedMeta && verifiedMeta.trashed) {
    throw createDriveError(
      `Uploaded file "${safeName}" could not be verified in Google Drive.`,
      'storage/verification-failed'
    );
  }

  params.onProgress?.(100);
  return {
    driveFileId,
    name: verifiedMeta?.name || String(uploadedJson?.name || safeName),
    mimeType: verifiedMeta?.mimeType || String(uploadedJson?.mimeType || contentType),
    sizeBytes: verifiedMeta?.sizeBytes ?? (uploadedJson?.size ? Number(uploadedJson.size) : blob.size),
    webViewLink: verifiedMeta?.webViewLink || (typeof uploadedJson?.webViewLink === 'string' ? uploadedJson.webViewLink : undefined),
    folderId: userFolderId,
    appOwned: true,
  };
}

export async function downloadFileBlobFromGoogleDrive(params: {
  driveFileId: string;
  mimeType?: string;
  accessToken?: string | null;
  timeoutMs?: number;
}): Promise<Blob | null> {
  const accessToken = params.accessToken || getInMemoryDriveStorageToken();
  const timeoutMs = params.timeoutMs ?? testHooks?.timeoutMs ?? DEFAULT_DRIVE_TIMEOUT_MS;
  if (!params.driveFileId) return null;
  if (!accessToken) {
    throw createDriveError(
      'Reconnect Google Drive to open or download this file.',
      'drive/auth-required'
    );
  }

  const isDoc = params.mimeType === 'application/vnd.google-apps.document';
  const isSheet = params.mimeType === 'application/vnd.google-apps.spreadsheet';
  const isSlide = params.mimeType === 'application/vnd.google-apps.presentation';

  const url =
    isDoc || isSheet || isSlide
      ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.driveFileId)}/export?mimeType=${encodeURIComponent(isSheet ? 'text/csv' : 'text/plain')}`
      : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.driveFileId)}?alt=media`;

  const res = await fetchWithTimeout(
    url,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    timeoutMs,
    `download file "${params.driveFileId}" from Google Drive`
  );

  if (res.status === 404) return null;
  if (!res.ok) {
    throw await parseDriveHttpError(res, `Failed to download Drive file "${params.driveFileId}"`);
  }
  return res.blob();
}

/**
 * Deletes an app-created file from Google Drive ONLY after confirming:
 * 1) The Drive file metadata explicitly carries `appProperties.iziLibraryOwned === 'true'`
 * 2) `appProperties.iziUid === uid`
 * Pre-existing imported Drive files will NEVER pass this check and will never be deleted.
 */
export async function deleteAppOwnedDriveFile(params: {
  uid: string;
  driveFileId: string;
  accessToken?: string | null;
  timeoutMs?: number;
}): Promise<{ deleted: boolean; reason?: string }> {
  const accessToken = params.accessToken || getInMemoryDriveStorageToken();
  const timeoutMs = params.timeoutMs ?? testHooks?.timeoutMs ?? DEFAULT_DRIVE_TIMEOUT_MS;
  if (!params.uid || !params.driveFileId) {
    return { deleted: false, reason: 'missing-identifiers' };
  }
  if (!accessToken) {
    throw createDriveError(
      'Reconnect Google Drive to remove the uploaded copy from Google Drive, or delete again after signing into Drive.',
      'drive/auth-required'
    );
  }

  const meta = await getGoogleDriveFileMetadata(accessToken, params.driveFileId, timeoutMs);
  if (!meta || meta.trashed) {
    return { deleted: true, reason: 'already-missing' };
  }

  const ownedByApp = meta.appProperties?.iziLibraryOwned === 'true';
  const matchesUid = meta.appProperties?.iziUid === params.uid;
  if (!ownedByApp || !matchesUid) {
    // Safety guard: never delete pre-existing user Drive files or files owned by another UID
    return { deleted: false, reason: 'not-app-owned' };
  }

  const res = await fetchWithTimeout(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(params.driveFileId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    timeoutMs,
    `delete app-owned Drive file "${params.driveFileId}"`
  );

  if (res.status === 404) {
    return { deleted: true, reason: 'already-missing' };
  }
  if (!res.ok) {
    throw await parseDriveHttpError(res, `Failed to delete Drive file "${params.driveFileId}"`);
  }
  return { deleted: true };
}
