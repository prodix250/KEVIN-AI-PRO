import assert from 'node:assert/strict';
import {
  __setGoogleDriveStorageTestHooks,
  clearInMemoryDriveStorageAuth,
  deleteAppOwnedDriveFile,
  downloadFileBlobFromGoogleDrive,
  ensureIziLibraryUserFolder,
  getInMemoryDriveStorageToken,
  hasDriveFileWriteScope,
  IZI_AI_DRIVE_ROOT_FOLDER,
  MAX_DRIVE_STORAGE_FILE_BYTES,
  setInMemoryDriveStorageAuth,
  toSafeDriveFileName,
  uploadOriginalFileToGoogleDrive,
} from '../src/services/googleDriveStorageService';
import {
  __setStorageProviderTestHooks,
  assertUserOwnedStoragePath,
  deleteLibraryFileFromStorage,
  detectStorageProvider,
  downloadLibraryFileBlob,
  getLibraryFileDownloadUrl,
  uploadLibraryFileToPrimaryStorage,
} from '../src/services/storageProviderService';
import { validateDocumentFile } from '../src/services/fileExtractionService';
import { toLibraryMetadataItem, type LibraryItem } from '../src/services/libraryService';
import {
  chunkDocumentContent,
  classifyDocumentSubjectLocally,
} from '../src/services/libraryIndexingService';

type TestFn = () => Promise<void> | void;

const tests: Array<{ name: string; mode: 'UNIT' | 'MOCKED'; fn: TestFn }> = [];

function registerTest(name: string, mode: 'UNIT' | 'MOCKED', fn: TestFn): void {
  tests.push({ name, mode, fn });
}

interface MockDriveEntry {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  trashed: boolean;
  appProperties: Record<string, string>;
  bodyText: string;
  size: number;
  webViewLink: string;
}

function createMockDriveServer() {
  const files = new Map<string, MockDriveEntry>();
  const requestLog: Array<{ method: string; url: string }> = [];
  let seq = 1;
  let forceNextStatus: { status: number; message: string; urlPattern?: string } | null = null;
  let simulateTimeoutOnUpload = false;

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method || 'GET').toUpperCase();
    requestLog.push({ method, url });

    // Refuse public permission calls if ever attempted
    if (url.includes('/permissions')) {
      return new Response(JSON.stringify({ error: { message: 'Public permissions forbidden' } }), { status: 400 });
    }

    if (forceNextStatus && (!forceNextStatus.urlPattern || url.includes(forceNextStatus.urlPattern))) {
      const { status, message } = forceNextStatus;
      forceNextStatus = null;
      return new Response(JSON.stringify({ error: { message } }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (simulateTimeoutOnUpload && url.includes('/upload/drive/v3/files')) {
      simulateTimeoutOnUpload = false;
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }

    // 1. Folder or file search query
    if (method === 'GET' && url.startsWith('https://www.googleapis.com/drive/v3/files?q=')) {
      const parsed = new URL(url);
      const q = parsed.searchParams.get('q') || '';
      const matched = Array.from(files.values()).filter((entry) => {
        if (entry.trashed) return false;
        if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
          if (entry.mimeType !== 'application/vnd.google-apps.folder') return false;
          const nameMatch = q.match(/name = '([^']+)'/);
          if (nameMatch && entry.name !== nameMatch[1]) return false;
          const parentMatch = q.match(/'([^']+)' in parents/);
          if (parentMatch && !entry.parents.includes(parentMatch[1])) return false;
          return true;
        }
        const parentMatch = q.match(/'([^']+)' in parents/);
        if (parentMatch && !entry.parents.includes(parentMatch[1])) return false;
        const uidMatch = q.match(/key='iziUid' and value='([^']+)'/);
        if (uidMatch && entry.appProperties.iziUid !== uidMatch[1]) return false;
        const itemMatch = q.match(/key='iziItemId' and value='([^']+)'/);
        if (itemMatch && entry.appProperties.iziItemId !== itemMatch[1]) return false;
        return true;
      });
      return new Response(JSON.stringify({ files: matched }), { status: 200 });
    }

    // 2. Folder creation
    if (method === 'POST' && url.startsWith('https://www.googleapis.com/drive/v3/files?fields=')) {
      const bodyJson = JSON.parse(String(init?.body || '{}'));
      const id = `drive_folder_${seq++}`;
      const entry: MockDriveEntry = {
        id,
        name: bodyJson.name,
        mimeType: bodyJson.mimeType,
        parents: bodyJson.parents || ['root'],
        trashed: false,
        appProperties: bodyJson.appProperties || {},
        bodyText: '',
        size: 0,
        webViewLink: `https://drive.google.com/drive/folders/${id}`,
      };
      files.set(id, entry);
      return new Response(JSON.stringify({ id: entry.id, name: entry.name }), { status: 200 });
    }

    // 3. Multipart upload create
    if (method === 'POST' && url.includes('/upload/drive/v3/files?uploadType=multipart')) {
      const rawText = await (init?.body as Blob).text();
      const jsonMatch = rawText.match(/Content-Type: application\/json; charset=UTF-8\r\n\r\n([\s\S]*?)\r\n--izi_drive_/);
      const meta = jsonMatch ? JSON.parse(jsonMatch[1]) : {};
      const parts = rawText.split(/\r\n\r\n/);
      const fileBodyRaw = (parts[2] || '').split(/\r\n--izi_drive_/)[0] || '';
      const id = `drive_file_${seq++}`;
      const entry: MockDriveEntry = {
        id,
        name: meta.name || 'uploaded.bin',
        mimeType: meta.mimeType || 'application/octet-stream',
        parents: meta.parents || ['root'],
        trashed: false,
        appProperties: meta.appProperties || {},
        bodyText: fileBodyRaw,
        size: Buffer.byteLength(fileBodyRaw, 'utf8'),
        webViewLink: `https://drive.google.com/file/d/${id}/view`,
      };
      files.set(id, entry);
      return new Response(JSON.stringify(entry), { status: 200 });
    }

    // 4. Multipart PATCH update existing app-owned file
    if (method === 'PATCH' && url.includes('/upload/drive/v3/files/')) {
      const idMatch = url.match(/\/upload\/drive\/v3\/files\/([^?]+)/);
      const targetId = idMatch ? decodeURIComponent(idMatch[1]) : '';
      const existing = files.get(targetId);
      if (!existing) return new Response('{}', { status: 404 });
      const rawText = await (init?.body as Blob).text();
      const jsonMatch = rawText.match(/Content-Type: application\/json; charset=UTF-8\r\n\r\n([\s\S]*?)\r\n--izi_drive_/);
      const meta = jsonMatch ? JSON.parse(jsonMatch[1]) : {};
      const parts = rawText.split(/\r\n\r\n/);
      const fileBodyRaw = (parts[2] || '').split(/\r\n--izi_drive_/)[0] || '';
      existing.name = meta.name || existing.name;
      existing.mimeType = meta.mimeType || existing.mimeType;
      existing.appProperties = meta.appProperties || existing.appProperties;
      existing.bodyText = fileBodyRaw;
      existing.size = Buffer.byteLength(fileBodyRaw, 'utf8');
      return new Response(JSON.stringify(existing), { status: 200 });
    }

    // 5. Resumable upload initiate
    if (method === 'POST' && url.includes('/upload/drive/v3/files?uploadType=resumable')) {
      const meta = JSON.parse(String(init?.body || '{}'));
      const id = `drive_resumable_${seq++}`;
      const sessionUri = `https://www.googleapis.com/upload/mock-resumable-session/${id}`;
      files.set(id, {
        id,
        name: meta.name || 'large.bin',
        mimeType: meta.mimeType || 'application/octet-stream',
        parents: meta.parents || ['root'],
        trashed: false,
        appProperties: meta.appProperties || {},
        bodyText: '',
        size: 0,
        webViewLink: `https://drive.google.com/file/d/${id}/view`,
      });
      return new Response(null, {
        status: 200,
        headers: { Location: sessionUri },
      });
    }

    // 6. Resumable PUT bytes
    if (method === 'PUT' && url.startsWith('https://www.googleapis.com/upload/mock-resumable-session/')) {
      const id = decodeURIComponent(url.split('/').pop() || '');
      const entry = files.get(id);
      if (!entry) return new Response('{}', { status: 404 });
      const blob = init?.body as Blob;
      entry.size = blob.size;
      entry.bodyText = `[resumable:${blob.size}bytes]`;
      return new Response(JSON.stringify(entry), { status: 200 });
    }

    // 7. Download media or export
    if (method === 'GET' && url.includes('/export?')) {
      const idMatch = url.match(/\/files\/([^/]+)\/export/);
      const id = idMatch ? decodeURIComponent(idMatch[1]) : '';
      const entry = files.get(id);
      if (!entry) return new Response('{}', { status: 404 });
      return new Response(entry.bodyText || 'Exported Google Workspace text', { status: 200 });
    }
    if (method === 'GET' && url.includes('?alt=media')) {
      const idMatch = url.match(/\/files\/([^?]+)/);
      const id = idMatch ? decodeURIComponent(idMatch[1]) : '';
      const entry = files.get(id);
      if (!entry) return new Response('{}', { status: 404 });
      return new Response(entry.bodyText, { status: 200 });
    }

    // 8. Metadata GET
    if (method === 'GET' && url.startsWith('https://www.googleapis.com/drive/v3/files/')) {
      const idMatch = url.match(/\/files\/([^?]+)/);
      const id = idMatch ? decodeURIComponent(idMatch[1]) : '';
      const entry = files.get(id);
      if (!entry) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(entry), { status: 200 });
    }

    // 9. DELETE file
    if (method === 'DELETE' && url.startsWith('https://www.googleapis.com/drive/v3/files/')) {
      const idMatch = url.match(/\/files\/([^?]+)/);
      const id = idMatch ? decodeURIComponent(idMatch[1]) : '';
      if (!files.has(id)) return new Response('{}', { status: 404 });
      files.delete(id);
      return new Response(null, { status: 204 });
    }

    return new Response(`Unhandled mock request: ${method} ${url}`, { status: 500 });
  }) as typeof fetch;

  return {
    files,
    requestLog,
    fetchImpl,
    setNextError(status: number, message: string, urlPattern?: string) {
      forceNextStatus = { status, message, urlPattern };
    },
    triggerUploadTimeout() {
      simulateTimeoutOnUpload = true;
    },
  };
}

registerTest('1. Dedicated "Izi AI Library/{uid}" folder creation is single-flight and reused across uploads', 'MOCKED', async () => {
  const mock = createMockDriveServer();
  __setGoogleDriveStorageTestHooks({ fetchImpl: mock.fetchImpl });

  const [first, second] = await Promise.all([
    ensureIziLibraryUserFolder('mock_drive_token_1234', 'user_alpha_1'),
    ensureIziLibraryUserFolder('mock_drive_token_1234', 'user_alpha_1'),
  ]);

  assert.equal(first.rootFolderId, second.rootFolderId);
  assert.equal(first.userFolderId, second.userFolderId);

  const folders = Array.from(mock.files.values()).filter(
    (f) => f.mimeType === 'application/vnd.google-apps.folder'
  );
  assert.equal(folders.length, 2, 'Should create root "Izi AI Library" + single user subfolder');
  assert.equal(folders[0].name, IZI_AI_DRIVE_ROOT_FOLDER);
  assert.equal(folders[1].name, 'user_alpha_1');

  const third = await ensureIziLibraryUserFolder('mock_drive_token_1234', 'user_alpha_1');
  assert.equal(third.userFolderId, first.userFolderId);
  assert.equal(
    Array.from(mock.files.values()).filter((f) => f.mimeType === 'application/vnd.google-apps.folder').length,
    2
  );

  __setGoogleDriveStorageTestHooks(null);
});

registerTest('2. Multipart upload keeps files private, sets appProperties, verifies metadata, downloads, and replaces duplicates cleanly', 'MOCKED', async () => {
  const mock = createMockDriveServer();
  __setGoogleDriveStorageTestHooks({ fetchImpl: mock.fetchImpl });
  __setStorageProviderTestHooks({ uid: 'user_abc_123', driveAccessToken: 'mock_drive_token_abc' });

  const progressEvents: number[] = [];
  const blobV1 = new Blob(['%PDF-1.4 SELECT * FROM students;'], { type: 'application/pdf' });
  const uploadedV1 = await uploadLibraryFileToPrimaryStorage(
    'user_abc_123',
    'item_chap4_sql',
    blobV1,
    'Chap4_SQL.pdf',
    'application/pdf',
    { onProgress: (pct) => progressEvents.push(pct) }
  );

  assert.equal(uploadedV1.storageProvider, 'google_drive');
  assert.equal(uploadedV1.storageBucket, IZI_AI_DRIVE_ROOT_FOLDER);
  assert.equal(uploadedV1.storagePath, uploadedV1.cloudFileId);
  assert.equal(progressEvents.at(-1), 100);
  assert.equal(
    mock.requestLog.some((r) => r.url.includes('/permissions')),
    false,
    'Must never make uploaded files publicly accessible'
  );

  const storedEntry = mock.files.get(uploadedV1.storagePath)!;
  assert.equal(storedEntry.appProperties.iziLibraryOwned, 'true');
  assert.equal(storedEntry.appProperties.iziUid, 'user_abc_123');
  assert.equal(storedEntry.appProperties.iziItemId, 'item_chap4_sql');

  // Retrying same (uid, itemId) patches existing Drive file instead of duplicating
  const blobV2 = new Blob(['%PDF-1.4 SELECT * FROM enrollments;'], { type: 'application/pdf' });
  const uploadedV2 = await uploadLibraryFileToPrimaryStorage(
    'user_abc_123',
    'item_chap4_sql',
    blobV2,
    'Chap4_SQL.pdf',
    'application/pdf'
  );
  assert.equal(uploadedV2.storagePath, uploadedV1.storagePath);
  const nonFolders = Array.from(mock.files.values()).filter(
    (f) => f.mimeType !== 'application/vnd.google-apps.folder'
  );
  assert.equal(nonFolders.length, 1);

  const downloadUrl = await getLibraryFileDownloadUrl('user_abc_123', uploadedV2);
  assert.ok(downloadUrl && downloadUrl.includes(uploadedV2.storagePath));

  const downloadedBlob = await downloadLibraryFileBlob('user_abc_123', uploadedV2);
  assert.ok(downloadedBlob);
  assert.equal(await downloadedBlob.text(), '%PDF-1.4 SELECT * FROM enrollments;');

  __setStorageProviderTestHooks(null);
  __setGoogleDriveStorageTestHooks(null);
});

registerTest('3. Files larger than 4 MB use resumable Google Drive upload session + PUT', 'MOCKED', async () => {
  const mock = createMockDriveServer();
  __setGoogleDriveStorageTestHooks({ fetchImpl: mock.fetchImpl });

  const fiveMb = new Blob([new Uint8Array(5 * 1024 * 1024)], { type: 'application/pdf' });
  const res = await uploadOriginalFileToGoogleDrive({
    uid: 'user_large_1',
    itemId: 'item_big_pdf',
    blob: fiveMb,
    fileName: 'BigThesis.pdf',
    mimeType: 'application/pdf',
    accessToken: 'mock_drive_token_large',
  });

  assert.ok(res.driveFileId.startsWith('drive_resumable_'));
  assert.equal(res.sizeBytes, 5 * 1024 * 1024);
  assert.equal(
    mock.requestLog.some((r) => r.method === 'POST' && r.url.includes('uploadType=resumable')),
    true
  );
  assert.equal(
    mock.requestLog.some((r) => r.method === 'PUT' && r.url.includes('mock-resumable-session')),
    true
  );

  __setGoogleDriveStorageTestHooks(null);
});

registerTest('4. Safe deletion deletes app-owned files ONLY and refuses pre-existing imported Drive files', 'MOCKED', async () => {
  const mock = createMockDriveServer();
  __setGoogleDriveStorageTestHooks({ fetchImpl: mock.fetchImpl });
  __setStorageProviderTestHooks({ uid: 'user_del_1', driveAccessToken: 'mock_drive_token_del' });

  // App-uploaded file -> deleted
  const appUploaded = await uploadLibraryFileToPrimaryStorage(
    'user_del_1',
    'item_app_owned',
    new Blob(['owned file'], { type: 'text/plain' }),
    'notes.txt',
    'text/plain'
  );
  assert.equal(mock.files.has(appUploaded.storagePath), true);

  await deleteLibraryFileFromStorage('user_del_1', {
    storageProvider: 'google_drive',
    storagePath: appUploaded.storagePath,
    source: 'local_upload',
    isAppOwnedDriveFile: true,
  });
  assert.equal(mock.files.has(appUploaded.storagePath), false);

  // Pre-existing user Drive file -> MUST NOT be deleted even if deleteAppOwnedDriveFile is called directly
  mock.files.set('drive_user_existing_99', {
    id: 'drive_user_existing_99',
    name: 'PersonalContract.pdf',
    mimeType: 'application/pdf',
    parents: ['root'],
    trashed: false,
    appProperties: {},
    bodyText: 'private',
    size: 7,
    webViewLink: 'https://drive.google.com/file/d/drive_user_existing_99/view',
  });

  const directCheck = await deleteAppOwnedDriveFile({
    uid: 'user_del_1',
    driveFileId: 'drive_user_existing_99',
    accessToken: 'mock_drive_token_del',
  });
  assert.equal(directCheck.deleted, false);
  assert.equal(directCheck.reason, 'not-app-owned');
  assert.equal(mock.files.has('drive_user_existing_99'), true);

  // Imported Drive item descriptor with source === 'google_drive' skips deletion completely
  await deleteLibraryFileFromStorage('user_del_1', {
    storageProvider: 'google_drive',
    storagePath: 'drive_user_existing_99',
    source: 'google_drive',
  });
  assert.equal(mock.files.has('drive_user_existing_99'), true);

  // Pre-existing user file owned by another uid is also protected
  mock.files.set('drive_other_uid_file', {
    id: 'drive_other_uid_file',
    name: 'OtherUser.txt',
    mimeType: 'text/plain',
    parents: ['root'],
    trashed: false,
    appProperties: { iziLibraryOwned: 'true', iziUid: 'other_user_999' },
    bodyText: 'secret',
    size: 6,
    webViewLink: 'https://drive.google.com/file/d/drive_other_uid_file/view',
  });
  const otherUidRes = await deleteAppOwnedDriveFile({
    uid: 'user_del_1',
    driveFileId: 'drive_other_uid_file',
    accessToken: 'mock_drive_token_del',
  });
  assert.equal(otherUidRes.deleted, false);
  assert.equal(otherUidRes.reason, 'not-app-owned');

  __setStorageProviderTestHooks(null);
  __setGoogleDriveStorageTestHooks(null);
});

registerTest('5. Auth errors (401/403), missing write scope, timeouts, 0 B, and >50 MB errors surface cleanly', 'MOCKED', async () => {
  const mock = createMockDriveServer();
  __setGoogleDriveStorageTestHooks({ fetchImpl: mock.fetchImpl });

  // Unauthenticated upload rejects cleanly
  clearInMemoryDriveStorageAuth();
  await assert.rejects(
    () =>
      uploadOriginalFileToGoogleDrive({
        uid: 'user_err_1',
        itemId: 'item_no_auth',
        blob: new Blob(['abc'], { type: 'text/plain' }),
        fileName: 'a.txt',
      }),
    (err: any) => err?.code === 'drive/auth-required'
  );

  // In-memory token with readonly-only scope rejects before upload
  setInMemoryDriveStorageAuth('readonly_tok_12345', {
    grantedScopes: ['https://www.googleapis.com/auth/drive.readonly'],
  });
  assert.equal(hasDriveFileWriteScope(), false);
  await assert.rejects(
    () =>
      uploadOriginalFileToGoogleDrive({
        uid: 'user_err_1',
        itemId: 'item_readonly',
        blob: new Blob(['abc'], { type: 'text/plain' }),
        fileName: 'a.txt',
      }),
    (err: any) => err?.code === 'drive/scope-insufficient'
  );

  // 401 token-expired clears in-memory Drive token
  setInMemoryDriveStorageAuth('expiring_tok_12345', {
    grantedScopes: ['https://www.googleapis.com/auth/drive.file'],
  });
  mock.setNextError(401, 'Invalid Credentials');
  await assert.rejects(
    () =>
      uploadOriginalFileToGoogleDrive({
        uid: 'user_err_1',
        itemId: 'item_401',
        blob: new Blob(['abc'], { type: 'text/plain' }),
        fileName: 'a.txt',
      }),
    (err: any) => err?.code === 'drive/token-expired'
  );
  assert.equal(getInMemoryDriveStorageToken(), null);

  // 403 disabled API error returns drive/api-disabled
  mock.setNextError(403, 'Google Drive API has not been used in project 879633979254 before or it is disabled.');
  await assert.rejects(
    () =>
      uploadOriginalFileToGoogleDrive({
        uid: 'user_err_1',
        itemId: 'item_403_api',
        blob: new Blob(['abc'], { type: 'text/plain' }),
        fileName: 'a.txt',
        accessToken: 'tok_403_api',
      }),
    (err: any) => err?.code === 'drive/api-disabled'
  );

  // Bounded upload timeout maps cleanly to storage/timeout
  mock.triggerUploadTimeout();
  await assert.rejects(
    () =>
      uploadOriginalFileToGoogleDrive({
        uid: 'user_err_1',
        itemId: 'item_timeout',
        blob: new Blob(['abc'], { type: 'text/plain' }),
        fileName: 'timeout.txt',
        accessToken: 'tok_timeout_1234',
      }),
    (err: any) => err?.code === 'storage/timeout'
  );

  // Empty & oversize rejection
  await assert.rejects(
    () =>
      uploadOriginalFileToGoogleDrive({
        uid: 'user_err_1',
        itemId: 'item_empty',
        blob: new Blob([], { type: 'text/plain' }),
        fileName: 'empty.txt',
        accessToken: 'tok_ok',
      }),
    (err: any) => err?.code === 'storage/invalid-argument'
  );
  const fakeHuge = { size: MAX_DRIVE_STORAGE_FILE_BYTES + 1024, type: 'application/pdf' } as Blob;
  await assert.rejects(
    () =>
      uploadOriginalFileToGoogleDrive({
        uid: 'user_err_1',
        itemId: 'item_huge',
        blob: fakeHuge,
        fileName: 'huge.pdf',
        accessToken: 'tok_ok',
      }),
    (err: any) => err?.code === 'storage/payload-too-large'
  );

  clearInMemoryDriveStorageAuth();
  __setGoogleDriveStorageTestHooks(null);
});

registerTest('6. Path isolation & backward compatibility for legacy firebase and inactive supabase descriptors', 'MOCKED', async () => {
  assert.equal(toSafeDriveFileName('../../Chap4/SQL.pdf'), '____Chap4_SQL.pdf');
  assert.equal(detectStorageProvider('user_1', { storagePath: '1AbCdEfGhIjKlMnOpQrStUvWxYz' }), 'google_drive');
  assert.equal(detectStorageProvider('user_1', 'users/user_1/library/item_1/legacy.pdf'), 'firebase');
  assert.equal(detectStorageProvider('user_1', 'user_1/item_1/old.pdf'), 'supabase');

  assertUserOwnedStoragePath('user_1', '1AbCdEfGhIjKlMnOpQrStUvWxYz', 'google_drive');
  assertUserOwnedStoragePath('user_1', 'users/user_1/library/item_1/legacy.pdf', 'firebase');
  assert.throws(
    () => assertUserOwnedStoragePath('user_1', 'users/other_2/library/item_1/legacy.pdf', 'firebase'),
    (err: any) => err?.code === 'storage/unauthorized'
  );

  // Legacy Supabase records stay non-fatal on download/delete even without any Supabase config
  __setStorageProviderTestHooks({ uid: 'user_1' });
  const legacyBlob = await downloadLibraryFileBlob('user_1', {
    storageProvider: 'supabase',
    storagePath: 'user_1/item_old/notes.pdf',
  });
  assert.equal(legacyBlob, null);
  await deleteLibraryFileFromStorage('user_1', {
    storageProvider: 'supabase',
    storagePath: 'user_1/item_old/notes.pdf',
  });

  // Google Workspace export download compatibility works cleanly
  const mock = createMockDriveServer();
  mock.files.set('gdoc_export_1', {
    id: 'gdoc_export_1',
    name: 'Syllabus',
    mimeType: 'application/vnd.google-apps.document',
    parents: ['root'],
    trashed: false,
    appProperties: {},
    bodyText: 'Week 1: Relational Algebra',
    size: 25,
    webViewLink: 'https://docs.google.com/document/d/gdoc_export_1',
  });
  __setGoogleDriveStorageTestHooks({ fetchImpl: mock.fetchImpl });
  const exported = await downloadFileBlobFromGoogleDrive({
    driveFileId: 'gdoc_export_1',
    mimeType: 'application/vnd.google-apps.document',
    accessToken: 'tok_export',
  });
  assert.ok(exported);
  assert.equal(await exported.text(), 'Week 1: Relational Algebra');

  __setStorageProviderTestHooks(null);
  __setGoogleDriveStorageTestHooks(null);
});

registerTest('7. Multi-format document validation, Library metadata, classification, and chunking work with google_drive records', 'UNIT', () => {
  const exeCheck = validateDocumentFile({
    name: 'malware.exe',
    size: 1024,
    type: 'application/x-msdownload',
  } as File);
  assert.equal(exeCheck.valid, false);

  for (const sample of [
    { name: 'Chap4_SQL.pdf', size: 20480, type: 'application/pdf' },
    { name: 'Lecture.docx', size: 15000, type: '' },
    { name: 'Budget.xlsx', size: 12000, type: '' },
    { name: 'Map.geojson', size: 8192, type: '' },
    { name: 'Diagram.png', size: 40960, type: 'image/png' },
  ]) {
    assert.equal(validateDocumentFile(sample as File).valid, true);
  }

  const sampleItem: LibraryItem = {
    itemId: 'item_drive_sql_1',
    userId: 'user_abc_123',
    title: 'Chap4_SQL.pdf',
    fileName: 'Chap4_SQL.pdf',
    kind: 'document',
    mimeType: 'application/pdf',
    sizeLabel: '1.2 MB',
    folderName: 'Documents',
    source: 'local_upload',
    storageProvider: 'google_drive',
    storageBucket: IZI_AI_DRIVE_ROOT_FOLDER,
    storagePath: '1DriveFileIdExample123456',
    cloudFileId: '1DriveFileIdExample123456',
    textContent: '[Page 1] CREATE TABLE students (id INT PRIMARY KEY); SELECT * FROM students;',
    indexingStatus: 'pending',
    createdAtMs: Date.now(),
    updatedAtMs: Date.now(),
  };

  const metadata = toLibraryMetadataItem(sampleItem);
  assert.equal(metadata.storageProvider, 'google_drive');
  assert.equal(metadata.storageBucket, IZI_AI_DRIVE_ROOT_FOLDER);
  assert.equal(metadata.hasBinaryFile, true);
  assert.equal(metadata.hasFullText, true);

  const classification = classifyDocumentSubjectLocally(
    sampleItem.title,
    sampleItem.fileName,
    sampleItem.textContent
  );
  assert.equal(classification.subject, 'SQL Database');

  const chunks = chunkDocumentContent(sampleItem);
  assert.ok(chunks.length >= 1);
  assert.equal(chunks[0].pageOrSection, 'Page 1');
});

async function runAll(): Promise<void> {
  let passed = 0;
  let failed = 0;

  console.log(`\nRunning ${tests.length} Izi AI Google Drive Library Storage integration & unit tests...\n`);

  for (const t of tests) {
    try {
      await t.fn();
      passed++;
      console.log(`PASS [${t.mode}] ${t.name}`);
    } catch (err) {
      failed++;
      console.error(`FAIL [${t.mode}] ${t.name}:`, err);
    }
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed (total ${tests.length})\n`);
  process.exit(failed > 0 ? 1 : 0);
}

void runAll();
