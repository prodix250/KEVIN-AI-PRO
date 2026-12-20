import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  DocumentOutputFormat,
  DocumentStorageProvider,
  GeneratedDocumentArtifact,
} from './documentTypes';

const INDEX_FILE_NAME = 'index.json';
const DOC_ID_REGEX = /^doc_[a-f0-9]{24}$/;

export interface StoredDocRecord {
  id: string;
  diskFile: string;
  fileName: string;
  mimeType: string;
  format: DocumentOutputFormat;
  sizeBytes: number;
  sizeLabel: string;
  sha256: string;
  title: string;
  templateId: string;
  templateName: string;
  operation: string;
  language: string;
  pageOrSlideOrSheetCount?: number;
  valid: boolean;
  previewSummary: string;
  outline: string[];
  downloadTokenHash: string;
  ownerUid: string | null;
  chatId: string | null;
  messageId: string | null;
  storageProvider: DocumentStorageProvider;
  storagePath: string;
  createdAtMs: number;
  createdAt: string;
}

const records = new Map<string, StoredDocRecord>();
let loadedForDir: string | null = null;

export function getDocumentStorageDir(): string {
  const configured = process.env.DOCUMENT_STORAGE_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'data', 'generated-documents');
}

export function getDocumentStorageInfo(): {
  storageDir: string;
  usingCustomPersistentDir: boolean;
  storedCount: number;
  autoExpirationEnabled: false;
} {
  const storageDir = getDocumentStorageDir();
  ensureLoaded(storageDir);
  return {
    storageDir,
    usingCustomPersistentDir: Boolean(process.env.DOCUMENT_STORAGE_DIR?.trim()),
    storedCount: records.size,
    autoExpirationEnabled: false,
  };
}

function ensureBaseDir(baseDir: string): void {
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true, mode: 0o700 });
  }
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function computeSha256(bytes: Buffer): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function resolveConfinedPath(baseDir: string, fileNameOnDisk: string): string {
  const safeBase = path.basename(fileNameOnDisk);
  const resolved = path.resolve(baseDir, safeBase);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Blocked unsafe file path resolution.');
  }
  return resolved;
}

function atomicWriteFile(filePath: string, data: Buffer | string): void {
  const dir = path.dirname(filePath);
  ensureBaseDir(dir);
  const tmpPath = path.join(dir, `.tmp.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}`);
  fs.writeFileSync(tmpPath, data, { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function writeCatalogIndex(baseDir: string): void {
  const indexPath = resolveConfinedPath(baseDir, INDEX_FILE_NAME);
  const entries = Array.from(records.values()).sort((a, b) => a.createdAtMs - b.createdAtMs);
  atomicWriteFile(indexPath, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), records: entries }, null, 2));
}

function writeSidecarMeta(baseDir: string, rec: StoredDocRecord): void {
  const metaPath = resolveConfinedPath(baseDir, `${rec.id}.meta.json`);
  atomicWriteFile(metaPath, JSON.stringify(rec, null, 2));
}

function isValidStoredRecord(raw: unknown): raw is StoredDocRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    DOC_ID_REGEX.test(r.id) &&
    typeof r.diskFile === 'string' &&
    r.diskFile.length > 0 &&
    typeof r.fileName === 'string' &&
    r.fileName.length > 0 &&
    typeof r.mimeType === 'string' &&
    typeof r.format === 'string' &&
    typeof r.downloadTokenHash === 'string' &&
    r.downloadTokenHash.length === 64
  );
}

function loadCatalogFromDisk(baseDir: string): void {
  ensureBaseDir(baseDir);
  records.clear();

  // 1) Load primary index catalog
  const indexPath = resolveConfinedPath(baseDir, INDEX_FILE_NAME);
  if (fs.existsSync(indexPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as { records?: unknown[] };
      if (Array.isArray(parsed?.records)) {
        for (const item of parsed.records) {
          if (isValidStoredRecord(item)) {
            records.set(item.id, item);
          }
        }
      }
    } catch {
      // Recover from sidecar manifests below
    }
  }

  // 2) Recover any sidecar *.meta.json records missing from index.json (crash recovery)
  let recoveredAny = false;
  try {
    const entries = fs.readdirSync(baseDir);
    for (const entry of entries) {
      if (!/^doc_[a-f0-9]{24}\.meta\.json$/.test(entry)) continue;
      const id = entry.slice(0, -'.meta.json'.length);
      if (records.has(id)) continue;
      try {
        const parsed = JSON.parse(
          fs.readFileSync(resolveConfinedPath(baseDir, entry), 'utf-8')
        ) as unknown;
        if (isValidStoredRecord(parsed)) {
          records.set(parsed.id, parsed);
          recoveredAny = true;
        }
      } catch {
        // Ignore corrupted sidecar
      }
    }
  } catch {
    // Ignore readdir failure
  }

  loadedForDir = baseDir;
  if (recoveredAny) {
    try {
      writeCatalogIndex(baseDir);
    } catch {
      // Non-fatal
    }
  }
}

function ensureLoaded(baseDir: string): void {
  if (loadedForDir !== baseDir) {
    loadCatalogFromDisk(baseDir);
  }
}

function tryLoadRecordFromSidecar(baseDir: string, safeId: string): StoredDocRecord | undefined {
  const metaPath = resolveConfinedPath(baseDir, `${safeId}.meta.json`);
  if (!fs.existsSync(metaPath)) return undefined;
  try {
    const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as unknown;
    if (isValidStoredRecord(parsed)) {
      records.set(parsed.id, parsed);
      return parsed;
    }
  } catch {
    // ignore
  }
  return undefined;
}

/**
 * Resets only the in-memory index cache (simulating a full server restart).
 * Never deletes any files or metadata on disk.
 */
export function __resetDocumentStoreCacheForTests(): void {
  records.clear();
  loadedForDir = null;
}

/**
 * Kept as a safe no-op for backward compatibility:
 * generated documents no longer expire automatically.
 */
export function cleanupExpiredDocuments(): void {
  // Intentionally disabled: documents persist permanently until explicitly deleted by the user.
}

function verifyAccess(input: {
  rec: StoredDocRecord;
  token?: string | null;
  verifiedUid?: string | null;
  requestUid?: string | null;
}): { ok: true } | { ok: false; status: number; error: string } {
  const { rec, token, verifiedUid, requestUid } = input;

  // 1) Strongest path: verified Firebase ID token matching document owner
  if (verifiedUid) {
    if (rec.ownerUid) {
      if (rec.ownerUid === verifiedUid) {
        return { ok: true };
      }
      return { ok: false, status: 403, error: 'You do not have permission to access this document.' };
    }
    // Unowned legacy/anonymous document: still require valid artifact token
  }

  // 2) Token path (direct artifact links, non-signed-in sessions, and backwards compatibility)
  const providedToken = String(token || '').trim();
  if (!providedToken) {
    return {
      ok: false,
      status: 401,
      error: rec.ownerUid
        ? 'Authentication required to access this document.'
        : 'Missing document authorization token.',
    };
  }

  const providedHash = Buffer.from(hashToken(providedToken), 'hex');
  const expectedHash = Buffer.from(rec.downloadTokenHash, 'hex');
  if (providedHash.length !== expectedHash.length || !crypto.timingSafeEqual(providedHash, expectedHash)) {
    return { ok: false, status: 403, error: 'Invalid document authorization token.' };
  }

  if (rec.ownerUid && requestUid && rec.ownerUid !== requestUid) {
    return { ok: false, status: 403, error: 'You do not have permission to access this document.' };
  }

  return { ok: true };
}

export function saveGeneratedDocumentFile(input: {
  id?: string;
  buffer: Buffer | Uint8Array;
  artifactBase: Omit<
    GeneratedDocumentArtifact,
    'id' | 'downloadToken' | 'downloadUrl' | 'previewUrl' | 'createdAt' | 'expiresAt'
  >;
  ownerUid?: string | null;
  chatId?: string | null;
  messageId?: string | null;
}): GeneratedDocumentArtifact {
  const baseDir = getDocumentStorageDir();
  ensureLoaded(baseDir);

  const id =
    input.id && DOC_ID_REGEX.test(input.id)
      ? input.id
      : `doc_${crypto.randomBytes(12).toString('hex')}`;
  const downloadToken = crypto.randomBytes(24).toString('base64url');
  const diskFile = `${id}.${input.artifactBase.format}`;
  const filePath = resolveConfinedPath(baseDir, diskFile);
  const bytes = Buffer.from(input.buffer);
  const sha256 = computeSha256(bytes);

  atomicWriteFile(filePath, bytes);

  const nowMs = Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const ownerUid = input.ownerUid ? String(input.ownerUid).trim() || null : null;
  const chatId = input.chatId ? String(input.chatId).trim().slice(0, 128) || null : null;
  const messageId = input.messageId ? String(input.messageId).trim().slice(0, 128) || null : null;

  const rec: StoredDocRecord = {
    id,
    diskFile,
    fileName: input.artifactBase.fileName,
    mimeType: input.artifactBase.mimeType,
    format: input.artifactBase.format,
    sizeBytes: bytes.byteLength,
    sizeLabel: input.artifactBase.sizeLabel,
    sha256,
    title: input.artifactBase.title,
    templateId: input.artifactBase.templateId,
    templateName: input.artifactBase.templateName,
    operation: input.artifactBase.operation,
    language: input.artifactBase.language,
    pageOrSlideOrSheetCount:
      input.artifactBase.pageOrSlideOrSheetCount ??
      input.artifactBase.validation?.pageOrSlideOrSheetCount,
    valid: Boolean(input.artifactBase.validation?.valid),
    previewSummary: String(input.artifactBase.previewSummary || '').slice(0, 1000),
    outline: Array.isArray(input.artifactBase.outline) ? input.artifactBase.outline.slice(0, 30) : [],
    downloadTokenHash: hashToken(downloadToken),
    ownerUid,
    chatId,
    messageId,
    storageProvider: 'server_disk',
    storagePath: diskFile,
    createdAtMs: nowMs,
    createdAt,
  };

  records.set(id, rec);
  writeSidecarMeta(baseDir, rec);
  writeCatalogIndex(baseDir);

  return {
    ...input.artifactBase,
    id,
    downloadToken,
    previewUrl: `/api/documents/${id}/preview`,
    downloadUrl: `/api/documents/${id}/download`,
    storageProvider: 'server_disk',
    storagePath: diskFile,
    sha256,
    ownerUid,
    chatId,
    messageId,
    createdAt,
    expiresAt: null,
  };
}

export function getStoredDocumentMetadata(input: {
  id: string;
  token?: string | null;
  verifiedUid?: string | null;
  requestUid?: string | null;
}):
  | { ok: true; metadata: Omit<StoredDocRecord, 'downloadTokenHash'> & { fileExists: boolean } }
  | { ok: false; status: number; error: string } {
  const safeId = String(input.id || '').trim();
  if (!DOC_ID_REGEX.test(safeId)) {
    return { ok: false, status: 400, error: 'Invalid document identifier.' };
  }

  const baseDir = getDocumentStorageDir();
  ensureLoaded(baseDir);
  const rec = records.get(safeId) || tryLoadRecordFromSidecar(baseDir, safeId);
  if (!rec) {
    return { ok: false, status: 404, error: 'Document not found in persistent storage.' };
  }

  const access = verifyAccess({
    rec,
    token: input.token,
    verifiedUid: input.verifiedUid,
    requestUid: input.requestUid,
  });
  if (access.ok === false) {
    return access;
  }

  const filePath = resolveConfinedPath(baseDir, rec.diskFile);
  const { downloadTokenHash: _omit, ...publicMeta } = rec;
  return {
    ok: true,
    metadata: {
      ...publicMeta,
      fileExists: fs.existsSync(filePath),
    },
  };
}

export function retrieveStoredDocumentForDownload(input: {
  id: string;
  token?: string | null;
  verifiedUid?: string | null;
  requestUid?: string | null;
}):
  | {
      ok: true;
      buffer: Buffer;
      fileName: string;
      mimeType: string;
      sha256: string;
      sizeBytes: number;
      ownerUid: string | null;
      chatId: string | null;
      messageId: string | null;
    }
  | { ok: false; status: number; error: string } {
  const safeId = String(input.id || '').trim();
  if (!DOC_ID_REGEX.test(safeId)) {
    return { ok: false, status: 400, error: 'Invalid document identifier.' };
  }

  const baseDir = getDocumentStorageDir();
  ensureLoaded(baseDir);
  const rec = records.get(safeId) || tryLoadRecordFromSidecar(baseDir, safeId);
  if (!rec) {
    return { ok: false, status: 404, error: 'Document not found in persistent storage.' };
  }

  const access = verifyAccess({
    rec,
    token: input.token,
    verifiedUid: input.verifiedUid,
    requestUid: input.requestUid,
  });
  if (access.ok === false) {
    return access;
  }

  const filePath = resolveConfinedPath(baseDir, rec.diskFile);
  if (!fs.existsSync(filePath)) {
    return {
      ok: false,
      status: 404,
      error: 'The original stored document file could not be found on disk.',
    };
  }

  const buffer = fs.readFileSync(filePath);
  if (buffer.byteLength === 0) {
    return {
      ok: false,
      status: 500,
      error: 'The stored document file is empty or corrupted.',
    };
  }

  return {
    ok: true,
    buffer,
    fileName: rec.fileName,
    mimeType: rec.mimeType,
    sha256: rec.sha256,
    sizeBytes: buffer.byteLength,
    ownerUid: rec.ownerUid,
    chatId: rec.chatId,
    messageId: rec.messageId,
  };
}

export function deleteStoredDocument(input: {
  id: string;
  token?: string | null;
  verifiedUid?: string | null;
  requestUid?: string | null;
}): { ok: true; deletedId: string } | { ok: false; status: number; error: string } {
  const safeId = String(input.id || '').trim();
  if (!DOC_ID_REGEX.test(safeId)) {
    return { ok: false, status: 400, error: 'Invalid document identifier.' };
  }

  const baseDir = getDocumentStorageDir();
  ensureLoaded(baseDir);
  const rec = records.get(safeId) || tryLoadRecordFromSidecar(baseDir, safeId);
  if (!rec) {
    return { ok: false, status: 404, error: 'Document not found in persistent storage.' };
  }

  const access = verifyAccess({
    rec,
    token: input.token,
    verifiedUid: input.verifiedUid,
    requestUid: input.requestUid,
  });
  if (access.ok === false) {
    return access;
  }

  const filePath = resolveConfinedPath(baseDir, rec.diskFile);
  const metaPath = resolveConfinedPath(baseDir, `${safeId}.meta.json`);
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore
  }
  try {
    if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
  } catch {
    // ignore
  }

  records.delete(safeId);
  writeCatalogIndex(baseDir);
  return { ok: true, deletedId: safeId };
}
