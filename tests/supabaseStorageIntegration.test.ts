import assert from 'node:assert/strict';
import {
  __setStorageProviderTestHooks,
  deleteLibraryFileFromStorage,
  detectStorageProvider,
  downloadLibraryFileBlob,
  getLibraryFileDownloadUrl,
} from '../src/services/storageProviderService';

async function runLegacyDeactivationChecks(): Promise<void> {
  __setStorageProviderTestHooks({ uid: 'user_legacy_1' });

  const legacyDescriptor = {
    storageProvider: 'supabase' as const,
    storagePath: 'user_legacy_1/item_old_1/notes.pdf',
  };

  assert.equal(detectStorageProvider('user_legacy_1', legacyDescriptor), 'supabase');
  assert.equal(await getLibraryFileDownloadUrl('user_legacy_1', legacyDescriptor), null);
  assert.equal(await downloadLibraryFileBlob('user_legacy_1', legacyDescriptor), null);

  // Deleting a legacy Supabase metadata record must succeed cleanly without attempting Supabase network requests
  await deleteLibraryFileFromStorage('user_legacy_1', legacyDescriptor);

  __setStorageProviderTestHooks(null);
  console.log('PASS [UNIT] Legacy Supabase storage references are cleanly inactive and non-fatal');
  process.exit(0);
}

void runLegacyDeactivationChecks().catch((err) => {
  console.error(err);
  process.exit(1);
});
