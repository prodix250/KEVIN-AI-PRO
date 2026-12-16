import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Cloud,
  Download,
  ExternalLink,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
  ArrowLeft,
  Paperclip,
  ChevronRight,
  AlertTriangle,
  Check,
  FileSpreadsheet,
  FileCode,
} from 'lucide-react';
import type {
  GoogleDriveRemoteFile,
  GooglePhotosRemoteItem,
  LibraryFilterTab,
  LibraryItem,
} from '../services/libraryService';
import {
  downloadLibraryStorageFileBlob,
  fetchLibraryItemFullContent,
  getLibraryStorageDownloadUrl,
  hasDriveFileWriteScope,
  importGoogleDriveFileToFirestoreOnlyFallback,
  importGoogleDriveFileToLibrary,
  importGooglePhotoToLibrary,
  importLocalFileToFirestoreOnlyFallback,
  importLocalFileToLibraryItem,
  useGoogleCloudLibraryIntegration,
} from '../services/libraryService';
import {
  processLibraryItemIndexing,
  runLibraryBackfillIndexing,
} from '../services/libraryIndexingService';
import { LIBRARY_FILE_ACCEPT_STRING } from '../services/fileExtractionService';

interface LibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  authUid: string | null;
  items: LibraryItem[];
  isLoading: boolean;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void | Promise<void>;
  onCreateFolder: (folderName: string) => Promise<void>;
  onMoveItemToFolder: (itemId: string, folderName: string) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onLibraryItemSaved?: (item: LibraryItem) => void;
  onAnalyzeItem: (item: LibraryItem, mode: 'analyze' | 'attach') => void;
  onAnalyzeDriveFolder?: (folderName: string, files: GoogleDriveRemoteFile[]) => void;
  onPreviewImage: (imageUrl: string) => void;
  onToast: (message: string) => void;
  cloudIntegration: ReturnType<typeof useGoogleCloudLibraryIntegration>;
}

function formatSourceLabel(source: LibraryItem['source']): string {
  switch (source) {
    case 'ai_generated':
      return 'AI Generated';
    case 'chat_upload':
      return 'Chat';
    case 'google_drive':
      return 'Google Drive';
    case 'google_photos':
      return 'Google Photos';
    default:
      return 'Local File';
  }
}

export default function LibraryModal({
  isOpen,
  onClose,
  authUid,
  items,
  isLoading,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  onCreateFolder,
  onMoveItemToFolder,
  onDeleteItem,
  onLibraryItemSaved,
  onAnalyzeItem,
  onAnalyzeDriveFolder,
  onPreviewImage,
  onToast,
  cloudIntegration,
}: LibraryModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<LibraryFilterTab>('all');
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [newFolderInput, setNewFolderInput] = useState('');
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [isImportingLocal, setIsImportingLocal] = useState(false);
  const [importingCloudId, setImportingCloudId] = useState<string | null>(null);
  const [activeCloudPanel, setActiveCloudPanel] = useState<'none' | 'drive' | 'photos'>('none');
  const [driveSearch, setDriveSearch] = useState('');
  const [recentlySavedNotice, setRecentlySavedNotice] = useState<{
    label: string;
    isFolder?: boolean;
    folderName?: string;
  } | null>(null);
  const [saveErrorBanner, setSaveErrorBanner] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ fileName: string; percent: number } | null>(null);
  const [failedUploadRetryState, setFailedUploadRetryState] = useState<{
    message: string;
    errorCode?: string;
    pendingLocalFiles: File[];
    pendingDriveFile?: GoogleDriveRemoteFile;
    targetFolder?: string;
  } | null>(null);
  const [isSavingFirestoreFallback, setIsSavingFirestoreFallback] = useState(false);
  const [isIndexingAll, setIsIndexingAll] = useState(false);
  const [indexingItemIds, setIndexingItemIds] = useState<Set<string>>(new Set());
  const [pendingDeleteItem, setPendingDeleteItem] = useState<LibraryItem | null>(null);
  const [isDeletingItem, setIsDeletingItem] = useState(false);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleIndexAll = async () => {
    if (!authUid) {
      onToast('Banza winjire muri konti yawe kugira ngo ushyire mu nkoranya (Index) amadosiye yawe.');
      return;
    }
    setIsIndexingAll(true);
    try {
      const res = await runLibraryBackfillIndexing(authUid, items, (done, total) => {
        onToast(`Indexing progress: ${done}/${total}...`);
      });
      onToast(`✨ Indexing irarangiye: Amadosiye ${res.indexedCount} yashyizwe mu nkoranya (${res.failedCount} yanze).`);
    } catch (err: any) {
      onToast(err?.message || 'Indexing backfill byanze.');
    } finally {
      setIsIndexingAll(false);
    }
  };

  const handleIndexSingleItem = async (item: LibraryItem) => {
    if (!authUid) return;
    setIndexingItemIds((prev) => new Set(prev).add(item.itemId));
    try {
      const res = await processLibraryItemIndexing(authUid, item);
      if (res) {
        onLibraryItemSaved?.(res);
        onToast(`✨ "${item.title}" yashyizwe mu nkoranya (Indexed) neza!`);
      } else {
        onToast(`⚠️ Indexing byanze kuri "${item.title}".`);
      }
    } catch (err: any) {
      onToast(err?.message || 'Indexing failed.');
    } finally {
      setIndexingItemIds((prev) => {
        const next = new Set(prev);
        next.delete(item.itemId);
        return next;
      });
    }
  };

  // Auto-load Drive files when opening Library or Drive panel with a connected session
  useEffect(() => {
    if (!isOpen) return;
    if (
      activeCloudPanel === 'drive' &&
      cloudIntegration.driveToken &&
      cloudIntegration.driveFiles.length === 0 &&
      !cloudIntegration.isConnectingDrive &&
      !cloudIntegration.driveNeedsReauth
    ) {
      void cloudIntegration.refreshGoogleDrive(driveSearch);
    }
  }, [
    isOpen,
    activeCloudPanel,
    cloudIntegration.driveToken,
    cloudIntegration.driveFiles.length,
    cloudIntegration.isConnectingDrive,
    cloudIntegration.driveNeedsReauth,
  ]);

  const driveFolders = useMemo(
    () => cloudIntegration.driveFiles.filter((f) => f.isFolder),
    [cloudIntegration.driveFiles]
  );

  const driveFilesOnly = useMemo(
    () => cloudIntegration.driveFiles.filter((f) => !f.isFolder),
    [cloudIntegration.driveFiles]
  );

  const nonFolderItems = useMemo(
    () => items.filter((item) => item.kind !== 'folder'),
    [items]
  );

  const imageCount = useMemo(
    () => nonFolderItems.filter((item) => item.kind === 'image').length,
    [nonFolderItems]
  );

  const folderGroups = useMemo(() => {
    const map = new Map<string, LibraryItem[]>();
    for (const item of items) {
      const fname = (item.folderName || 'General').trim() || 'General';
      if (!map.has(fname)) {
        map.set(fname, []);
      }
      if (item.kind !== 'folder') {
        map.get(fname)!.push(item);
      }
    }
    return Array.from(map.entries())
      .map(([name, folderItems]) => ({
        name,
        items: folderItems,
        imagePreview: folderItems.find((i) => i.kind === 'image' && i.imageUrl)?.imageUrl,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items]);

  const allFolderNames = useMemo(
    () => Array.from(new Set(['General', 'Images', 'Documents', ...folderGroups.map((f) => f.name)])),
    [folderGroups]
  );

  const savedCloudFileIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.cloudFileId) set.add(item.cloudFileId);
    }
    return set;
  }, [items]);

  const savedFolderNameSet = useMemo(
    () => new Set(folderGroups.map((f) => f.name.toLowerCase())),
    [folderGroups]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return nonFolderItems.filter((item) => {
      if (activeFilter === 'images' && item.kind !== 'image') return false;
      if (activeFilter === 'folders' && activeFolder && item.folderName !== activeFolder) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        item.folderName.toLowerCase().includes(q) ||
        (item.subject ? item.subject.toLowerCase().includes(q) : false) ||
        (item.summary ? item.summary.toLowerCase().includes(q) : false) ||
        (item.previewText ? item.previewText.toLowerCase().includes(q) : false) ||
        (item.textContent ? item.textContent.toLowerCase().includes(q) : false)
      );
    });
  }, [nonFolderItems, activeFilter, activeFolder, searchQuery]);

  const filteredFolders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return folderGroups;
    return folderGroups.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.items.some((i) => i.title.toLowerCase().includes(q) || i.fileName.toLowerCase().includes(q))
    );
  }, [folderGroups, searchQuery]);

  const handleLocalFilesChosen = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(event.target.files || []);
    event.target.value = '';
    if (fileList.length === 0) return;

    if (!authUid) {
      const msg = 'Nyamuneka banza winjire muri konti yawe (Login) kugira ngo amadosiye abikwe muri Library yawe.';
      setSaveErrorBanner(msg);
      onToast(msg);
      return;
    }

    let activeDriveToken =
      cloudIntegration.driveToken && !cloudIntegration.driveNeedsReauth && hasDriveFileWriteScope()
        ? cloudIntegration.driveToken
        : null;

    setSaveErrorBanner(null);
    setFailedUploadRetryState(null);
    setIsImportingLocal(true);
    let savedCount = 0;
    let onlyImages = true;
    const failedErrors: string[] = [];
    const retryableFiles: File[] = [];
    let firstErrorCode = '';
    let firstErrorMessage = '';
    const targetFolder = activeFilter === 'folders' && activeFolder ? activeFolder : undefined;

    try {
      if (!activeDriveToken) {
        activeDriveToken = await cloudIntegration.connectGoogleDrive(undefined, { forcePopup: true });
      }

      if (!activeDriveToken) {
        const authMsg =
          cloudIntegration.cloudStatusMessage ||
          'Kugira ngo dosiye zibikwe mu mutekano muri Google Drive yawe (folder "Izi AI Library"), banza wemeze Google Drive maze ukande "Connect Google Drive & Retry".';
        setFailedUploadRetryState({
          message: authMsg,
          errorCode: 'drive/auth-required',
          pendingLocalFiles: fileList,
          targetFolder,
        });
        setSaveErrorBanner(authMsg);
        onToast(authMsg);
        return;
      }

      for (const file of fileList) {
        try {
          setUploadProgress({ fileName: file.name, percent: 5 });
          const saved = await importLocalFileToLibraryItem(
            authUid,
            file,
            targetFolder,
            {
              driveAccessToken: activeDriveToken,
              onEnriched: (enriched) => onLibraryItemSaved?.(enriched),
              onUploadProgress: (percent) => setUploadProgress({ fileName: file.name, percent }),
            }
          );
          if (saved) {
            onLibraryItemSaved?.(saved);
            if (saved.kind !== 'image') onlyImages = false;
            savedCount++;
          } else {
            failedErrors.push(`"${file.name}": Ntibishobotse kubika dosiye muri Library.`);
            retryableFiles.push(file);
          }
        } catch (fileErr: any) {
          const rawMsg = fileErr instanceof Error ? fileErr.message : 'Byanze kubika dosiye muri Library.';
          const errCode =
            String(fileErr?.code || '') ||
            (rawMsg === 'DRIVE_TOKEN_EXPIRED'
              ? 'drive/token-expired'
              : rawMsg === 'DRIVE_SCOPE_INSUFFICIENT'
                ? 'drive/scope-insufficient'
                : '');
          const detail =
            errCode === 'drive/token-expired' || rawMsg === 'DRIVE_TOKEN_EXPIRED'
              ? 'Session ya Google Drive yarangiye. Kanda "Connect Google Drive & Retry" wongere wemeze.'
              : errCode === 'drive/scope-insufficient' || rawMsg === 'DRIVE_SCOPE_INSUFFICIENT'
                ? 'Uruhushya rwo kubika muri Google Drive (drive.file) ntirwemejwe. Kanda "Connect Google Drive & Retry" wongere wemeze.'
                : rawMsg;
          retryableFiles.push(file);
          if (!firstErrorCode && errCode) firstErrorCode = errCode;
          if (!firstErrorMessage) firstErrorMessage = detail;
          failedErrors.push(`"${file.name}": ${detail}`);
        }
      }

      if (retryableFiles.length > 0) {
        setFailedUploadRetryState({
          message: firstErrorMessage || failedErrors[0],
          errorCode: firstErrorCode || undefined,
          pendingLocalFiles: retryableFiles,
          targetFolder,
        });
      }

      if (savedCount > 0) {
        setActiveCloudPanel('none');
        setSearchQuery('');
        if (!(activeFilter === 'folders' && activeFolder)) {
          setActiveFilter(onlyImages && activeFilter === 'images' ? 'images' : 'all');
        }
        setRecentlySavedNotice({
          label: savedCount === 1 ? fileList[0].name : `${savedCount} files`,
          folderName: targetFolder,
        });
      }

      if (failedErrors.length > 0) {
        const errSummary = failedErrors.join(' | ');
        setSaveErrorBanner(errSummary);
        onToast(
          savedCount > 0
            ? `⚠️ Amadosiye ${savedCount} yabitswe, ariko ${failedErrors.length} yanze: ${failedErrors[0]}`
            : `⚠️ ${failedErrors[0]}`
        );
      } else if (savedCount > 0) {
        onToast(`📁 Amadosiye ${savedCount} yabitswe muri Google Drive & Library yawe!`);
      }
    } catch (err) {
      const errCode = String((err as any)?.code || '');
      const msg = err instanceof Error ? err.message : 'Byanze kubika dosiye muri Library.';
      setFailedUploadRetryState({
        message: msg,
        errorCode: errCode || undefined,
        pendingLocalFiles: fileList,
        targetFolder,
      });
      setSaveErrorBanner(msg);
      onToast(msg);
    } finally {
      setUploadProgress(null);
      setIsImportingLocal(false);
    }
  };

  const handleConnectDriveClick = async () => {
    setActiveCloudPanel('drive');
    if (!cloudIntegration.driveToken || cloudIntegration.driveNeedsReauth) {
      await cloudIntegration.connectGoogleDrive(undefined, { forcePopup: true });
    } else if (cloudIntegration.driveFiles.length === 0) {
      await cloudIntegration.refreshGoogleDrive(driveSearch);
    }
  };

  const handleConnectPhotosClick = async () => {
    setActiveCloudPanel('photos');
    if (!cloudIntegration.photosToken) {
      await cloudIntegration.connectGooglePhotos();
    }
  };

  const handleImportDriveFile = async (
    file: GoogleDriveRemoteFile,
    analyzeRightAway = false
  ) => {
    if (!authUid) {
      const msg = 'Banza winjire muri konti kugira ngo ubike amadosiye muri Library.';
      setSaveErrorBanner(msg);
      onToast(msg);
      return;
    }
    if (!cloudIntegration.driveToken) {
      await cloudIntegration.connectGoogleDrive(undefined, { forcePopup: true });
      return;
    }
    setSaveErrorBanner(null);
    setFailedUploadRetryState(null);
    setImportingCloudId(file.id);
    const folderLabel = cloudIntegration.currentDriveFolder?.name;
    const isGenericRoot =
      !folderLabel ||
      folderLabel === 'My Drive' ||
      folderLabel === 'Drive Yose (All)' ||
      folderLabel === 'Shared with me';
    const targetFolder =
      activeFilter === 'folders' && activeFolder
        ? activeFolder
        : !isGenericRoot
          ? folderLabel
          : 'Google Drive';
    try {
      setUploadProgress({ fileName: file.name, percent: 5 });
      const saved = await importGoogleDriveFileToLibrary(
        authUid,
        cloudIntegration.driveToken,
        file,
        targetFolder,
        {
          skipExtractionBlock: !analyzeRightAway,
          onEnriched: (enriched) => onLibraryItemSaved?.(enriched),
          onChildSaved: (child) => onLibraryItemSaved?.(child),
          onUploadProgress: (percent) => setUploadProgress({ fileName: file.name, percent }),
        }
      );
      if (!saved) {
        const msg = `Ntibishobotse kubika "${file.name}" muri Library. Genzura ko winjiye muri konti yawe.`;
        setSaveErrorBanner(msg);
        onToast(msg);
        return;
      }
      onLibraryItemSaved?.(saved);
      setRecentlySavedNotice({
        label: file.name,
        isFolder: file.isFolder,
        folderName: file.isFolder ? file.name : saved.folderName,
      });
      if (file.isFolder) {
        onToast(`📁 Folder "${file.name}" yabitswe muri Library -> Folders!`);
      } else {
        onToast(`✅ "${file.name}" yabitswe muri Library (${saved.folderName}).`);
      }
      if (analyzeRightAway && !file.isFolder) {
        onAnalyzeItem(saved, 'analyze');
      }
    } catch (err: any) {
      if (err?.message === 'DRIVE_TOKEN_EXPIRED') {
        const msg = 'Session ya Google Drive yarangiye. Kanda "Reconnect Drive" wongere ufungure.';
        setSaveErrorBanner(msg);
        onToast(msg);
        await cloudIntegration.connectGoogleDrive(undefined, { forcePopup: true });
      } else {
        const errCode = String(err?.code || '');
        const msg = err instanceof Error ? err.message : 'Byanze gukurura dosiye muri Google Drive.';
        setFailedUploadRetryState({
          message: msg,
          errorCode: errCode || undefined,
          pendingLocalFiles: [],
          pendingDriveFile: file,
          targetFolder,
        });
        setSaveErrorBanner(`"${file.name}": ${msg}`);
        onToast(`⚠️ "${file.name}": ${msg}`);
      }
    } finally {
      setUploadProgress(null);
      setImportingCloudId(null);
    }
  };

  const handleSaveFirestoreFallback = async () => {
    if (!authUid || !failedUploadRetryState) return;
    setIsSavingFirestoreFallback(true);
    setSaveErrorBanner(null);

    try {
      const { pendingLocalFiles, pendingDriveFile, targetFolder } = failedUploadRetryState;
      let savedCount = 0;
      const errors: string[] = [];

      for (const localFile of pendingLocalFiles) {
        try {
          const saved = await importLocalFileToFirestoreOnlyFallback(
            authUid,
            localFile,
            targetFolder
          );
          if (saved) {
            onLibraryItemSaved?.(saved);
            savedCount++;
            void processLibraryItemIndexing(authUid, saved)
              .then((indexed) => {
                if (indexed) onLibraryItemSaved?.(indexed);
              })
              .catch(() => undefined);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Byanze kubika muri Firestore.';
          errors.push(`"${localFile.name}": ${msg}`);
        }
      }

      if (pendingDriveFile) {
        if (!cloudIntegration.driveToken) {
          errors.push(`"${pendingDriveFile.name}": Banza wongere uhuze Google Drive.`);
        } else {
          try {
            const saved = await importGoogleDriveFileToFirestoreOnlyFallback(
              authUid,
              cloudIntegration.driveToken,
              pendingDriveFile,
              targetFolder || 'Google Drive'
            );
            if (saved) {
              onLibraryItemSaved?.(saved);
              savedCount++;
              void processLibraryItemIndexing(authUid, saved)
                .then((indexed) => {
                  if (indexed) onLibraryItemSaved?.(indexed);
                })
                .catch(() => undefined);
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Byanze kubika muri Firestore.';
            errors.push(`"${pendingDriveFile.name}": ${msg}`);
          }
        }
      }

      if (savedCount > 0) {
        const label =
          pendingDriveFile?.name ||
          (pendingLocalFiles.length === 1 ? pendingLocalFiles[0].name : `${savedCount} files`);
        setActiveCloudPanel('none');
        setSearchQuery('');
        setRecentlySavedNotice({ label, folderName: targetFolder });
        onToast(`✅ Inyandiko (${label}) yabitswe muri Firestore kandi irimo gushyirwa mu nkoranya ya AI!`);
      }

      if (errors.length > 0) {
        setSaveErrorBanner(errors.join(' | '));
        onToast(`⚠️ ${errors[0]}`);
      } else {
        setFailedUploadRetryState(null);
      }
    } finally {
      setIsSavingFirestoreFallback(false);
    }
  };

  const handleRetryFailedUpload = async (explicitDriveToken?: string | null) => {
    if (!authUid || !failedUploadRetryState) return;
    const { pendingLocalFiles, pendingDriveFile, targetFolder } = failedUploadRetryState;
    if (pendingDriveFile) {
      await handleImportDriveFile(pendingDriveFile, false);
      return;
    }
    if (pendingLocalFiles.length === 0) return;

    let activeDriveToken =
      explicitDriveToken ??
      (cloudIntegration.driveToken && !cloudIntegration.driveNeedsReauth && hasDriveFileWriteScope()
        ? cloudIntegration.driveToken
        : null);

    setSaveErrorBanner(null);
    setFailedUploadRetryState(null);
    setIsImportingLocal(true);
    let savedCount = 0;
    const failedErrors: string[] = [];
    const stillFailedFiles: File[] = [];
    let firstErrorCode = '';
    let firstErrorMessage = '';

    try {
      if (!activeDriveToken) {
        activeDriveToken = await cloudIntegration.connectGoogleDrive(undefined, { forcePopup: true });
      }
      if (!activeDriveToken) {
        const authMsg =
          cloudIntegration.cloudStatusMessage ||
          'Banza wemeze Google Drive maze ukande "Connect Google Drive & Retry".';
        setFailedUploadRetryState({
          message: authMsg,
          errorCode: 'drive/auth-required',
          pendingLocalFiles,
          targetFolder,
        });
        setSaveErrorBanner(authMsg);
        onToast(authMsg);
        return;
      }

      for (const file of pendingLocalFiles) {
        try {
          setUploadProgress({ fileName: file.name, percent: 5 });
          const saved = await importLocalFileToLibraryItem(
            authUid,
            file,
            targetFolder,
            {
              driveAccessToken: activeDriveToken,
              onEnriched: (enriched) => onLibraryItemSaved?.(enriched),
              onUploadProgress: (percent) => setUploadProgress({ fileName: file.name, percent }),
            }
          );
          if (saved) {
            onLibraryItemSaved?.(saved);
            savedCount++;
          }
        } catch (err: any) {
          const rawMsg = err instanceof Error ? err.message : 'Byanze kubika dosiye.';
          const errCode =
            String(err?.code || '') ||
            (rawMsg === 'DRIVE_TOKEN_EXPIRED'
              ? 'drive/token-expired'
              : rawMsg === 'DRIVE_SCOPE_INSUFFICIENT'
                ? 'drive/scope-insufficient'
                : '');
          const detail =
            errCode === 'drive/token-expired' || rawMsg === 'DRIVE_TOKEN_EXPIRED'
              ? 'Session ya Google Drive yarangiye. Kanda "Connect Google Drive & Retry" wongere wemeze.'
              : rawMsg;
          stillFailedFiles.push(file);
          if (!firstErrorCode && errCode) firstErrorCode = errCode;
          if (!firstErrorMessage) firstErrorMessage = detail;
          failedErrors.push(`"${file.name}": ${detail}`);
        }
      }

      if (stillFailedFiles.length > 0) {
        setFailedUploadRetryState({
          message: firstErrorMessage || failedErrors[0],
          errorCode: firstErrorCode || undefined,
          pendingLocalFiles: stillFailedFiles,
          targetFolder,
        });
      }
      if (savedCount > 0) {
        setActiveCloudPanel('none');
        setSearchQuery('');
        setRecentlySavedNotice({
          label: savedCount === 1 ? pendingLocalFiles[0].name : `${savedCount} files`,
          folderName: targetFolder,
        });
        onToast(`📁 Amadosiye ${savedCount} yabitswe muri Google Drive & Library yawe!`);
      }
      if (failedErrors.length > 0) {
        setSaveErrorBanner(failedErrors.join(' | '));
        onToast(`⚠️ ${failedErrors[0]}`);
      }
    } finally {
      setUploadProgress(null);
      setIsImportingLocal(false);
    }
  };

  const handleConnectDriveAndRetry = async () => {
    const token = await cloudIntegration.connectGoogleDrive(undefined, { forcePopup: true });
    if (token) {
      await handleRetryFailedUpload(token);
    } else if (cloudIntegration.cloudStatusMessage) {
      setSaveErrorBanner(cloudIntegration.cloudStatusMessage);
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!pendingDeleteItem) return;
    setIsDeletingItem(true);
    try {
      await onDeleteItem(pendingDeleteItem.itemId);
      setPendingDeleteItem(null);
    } finally {
      setIsDeletingItem(false);
    }
  };

  const handleImportPhotoItem = async (
    photo: GooglePhotosRemoteItem,
    analyzeRightAway = false
  ) => {
    if (!authUid) {
      const msg = 'Banza winjire muri konti kugira ngo ubike amafoto muri Library.';
      setSaveErrorBanner(msg);
      onToast(msg);
      return;
    }
    setSaveErrorBanner(null);
    setImportingCloudId(photo.id);
    try {
      const saved = await importGooglePhotoToLibrary(
        authUid,
        photo,
        activeFilter === 'folders' && activeFolder ? activeFolder : 'Google Photos',
        {
          skipExtractionBlock: !analyzeRightAway,
          onEnriched: (enriched) => onLibraryItemSaved?.(enriched),
        }
      );
      if (!saved) {
        const msg = 'Byanze kubika ifoto muri Library. Genzura ko winjiye muri konti yawe.';
        setSaveErrorBanner(msg);
        onToast(msg);
        return;
      }
      onLibraryItemSaved?.(saved);
      setRecentlySavedNotice({
        label: photo.filename,
        folderName: saved.folderName,
      });
      onToast(`✅ "${photo.filename}" yabitswe muri Library.`);
      if (analyzeRightAway) {
        onAnalyzeItem(saved, 'analyze');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Byanze kubika ifoto ya Google Photos.';
      setSaveErrorBanner(`"${photo.filename}": ${msg}`);
      onToast(msg);
    } finally {
      setImportingCloudId(null);
    }
  };

  const handleCreateNewFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFolderInput.trim();
    if (!cleaned) return;
    await onCreateFolder(cleaned);
    setNewFolderInput('');
    setShowNewFolderInput(false);
    setActiveFilter('folders');
    setActiveFolder(cleaned);
  };

  const handleDownloadLibraryItem = async (item: LibraryItem) => {
    try {
      if (authUid && item.storagePath) {
        let storageErrCode = '';
        const blob = await downloadLibraryStorageFileBlob(authUid, item).catch((err: any) => {
          storageErrCode = String(err?.code || '');
          return null;
        });
        if (blob) {
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = item.fileName || item.title || 'izi_ai_file';
          link.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 1500);
          return;
        }
        const signedUrl = await getLibraryStorageDownloadUrl(authUid, item).catch(() => null);
        if (signedUrl) {
          const link = document.createElement('a');
          link.href = signedUrl;
          link.download = item.fileName || item.title || 'izi_ai_file';
          link.rel = 'noopener noreferrer';
          link.click();
          return;
        }
        if (
          item.storageProvider === 'google_drive' &&
          (storageErrCode === 'drive/auth-required' ||
            storageErrCode === 'drive/token-expired' ||
            storageErrCode === 'drive/scope-insufficient')
        ) {
          onToast('Banza ukande "Connect Google Drive" kugira ngo ugere kuri iyi dosiye iri muri Drive yawe.');
          return;
        }
      }

      let resolvedItem: LibraryItem = item;
      if (!item.imageUrl && !item.fileDataUrl && !item.textContent && authUid) {
        const fullItem = await fetchLibraryItemFullContent(authUid, item.itemId).catch(() => null);
        if (fullItem) {
          if (fullItem.storageDownloadUrl) {
            const link = document.createElement('a');
            link.href = fullItem.storageDownloadUrl;
            link.download = fullItem.fileName || fullItem.title || 'izi_ai_file';
            link.rel = 'noopener noreferrer';
            link.click();
            return;
          }
          resolvedItem = fullItem;
        }
      }

      if (resolvedItem.imageUrl) {
        const link = document.createElement('a');
        link.href = resolvedItem.imageUrl;
        link.download = resolvedItem.fileName || 'izi_ai_image.jpg';
        link.click();
        return;
      }
      if (resolvedItem.fileDataUrl) {
        const link = document.createElement('a');
        link.href = resolvedItem.fileDataUrl;
        link.download = resolvedItem.fileName || 'izi_ai_document.pdf';
        link.click();
        return;
      }
      if (resolvedItem.textContent) {
        const blob = new Blob([resolvedItem.textContent], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = resolvedItem.fileName.endsWith('.txt') ? resolvedItem.fileName : `${resolvedItem.fileName}.txt`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      onToast('Dosiye ntibashije kuboneka yo gukurura (download).');
    } catch {
      onToast('Byanze gukurura dosiye muri Library.');
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 12 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl h-[90vh] max-h-[820px] bg-[#fbfbfb] dark:bg-[#111b21] border border-gray-200 dark:border-[#2a3942] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 sm:px-6 py-4 border-b border-gray-200 dark:border-[#222e35] flex items-center justify-between gap-3 bg-white dark:bg-[#202c33]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#075E54] to-[#00a884] text-white flex items-center justify-center shrink-0 shadow-xs">
                  <FolderOpen size={20} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white truncate">
                    Library
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-[#8696a0] truncate">
                    {nonFolderItems.length} items · {imageCount} images · {folderGroups.length} folders
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close library"
                className="p-2 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#2a3942] transition-colors cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>

            {/* Search, Filter Tabs & Integrations Bar */}
            <div className="px-4 sm:px-6 py-3.5 border-b border-gray-200 dark:border-[#222e35] bg-white/80 dark:bg-[#182229] space-y-3">
              <div className="flex flex-col sm:flex-row gap-2.5">
                {/* Search input */}
                <div className="relative flex-1">
                  <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 dark:text-[#8696a0]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search library (PDF, images, folders, text)..."
                    className="w-full bg-gray-100 dark:bg-[#202c33] text-gray-900 dark:text-[#e9edef] pl-9 pr-8 py-2.5 rounded-xl text-xs sm:text-sm border border-transparent focus:border-[#075E54] dark:focus:border-[#00a884] focus:outline-none placeholder-gray-400 dark:placeholder-[#8696a0]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* Filter tabs: All, Images, Folders */}
                <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-[#202c33] border border-gray-200/70 dark:border-[#2a3942] shrink-0 self-start sm:self-auto">
                  {(
                    [
                      { id: 'all', label: 'All', count: nonFolderItems.length },
                      { id: 'images', label: 'Images', count: imageCount },
                      { id: 'folders', label: 'Folders', count: folderGroups.length },
                    ] as const
                  ).map((tab) => {
                    const isActive = activeFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setActiveFilter(tab.id);
                          if (tab.id !== 'folders') setActiveFolder(null);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                          isActive
                            ? 'bg-white dark:bg-[#00a884] text-[#075E54] dark:text-white shadow-xs'
                            : 'text-gray-600 dark:text-[#8696a0] hover:text-gray-900 dark:hover:text-white'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span className={`text-[10px] ${isActive ? 'opacity-90' : 'opacity-65'}`}>
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* File & Cloud Integration Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={localFileInputRef}
                  type="file"
                  multiple
                  accept={LIBRARY_FILE_ACCEPT_STRING}
                  className="hidden"
                  onChange={handleLocalFilesChosen}
                />
                <button
                  type="button"
                  disabled={isImportingLocal}
                  onClick={() => localFileInputRef.current?.click()}
                  title="Upload PDF, DOCX, XLSX, PPTX, TXT, CSV, SQL, Code, GIS, or Images"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#075E54] hover:bg-[#086e62] dark:bg-[#00a884] dark:hover:bg-[#009474] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isImportingLocal ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Upload size={14} />
                  )}
                  <span>
                    {isImportingLocal
                      ? uploadProgress
                        ? `Saving... ${uploadProgress.percent}%`
                        : 'Saving...'
                      : 'Local Files (PDF / Docs / Img)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleConnectDriveClick()}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    activeCloudPanel === 'drive'
                      ? 'bg-emerald-50 dark:bg-[#005c4b]/40 border-[#00a884] text-[#075E54] dark:text-[#00FF88]'
                      : 'bg-white dark:bg-[#202c33] border-gray-200 dark:border-[#2f3b43] text-gray-700 dark:text-[#d1d7db] hover:border-[#00a884]'
                  }`}
                >
                  {cloudIntegration.isConnectingDrive ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <HardDrive size={14} className="text-emerald-600 dark:text-[#00FF88]" />
                  )}
                  <span>
                    {cloudIntegration.isDriveConnected || cloudIntegration.driveToken
                      ? cloudIntegration.driveAccountEmail
                        ? `Google Drive (${cloudIntegration.driveAccountEmail.split('@')[0]})`
                        : 'Google Drive (Connected)'
                      : 'Connect Google Drive'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleConnectPhotosClick()}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    activeCloudPanel === 'photos'
                      ? 'bg-emerald-50 dark:bg-[#005c4b]/40 border-[#00a884] text-[#075E54] dark:text-[#00FF88]'
                      : 'bg-white dark:bg-[#202c33] border-gray-200 dark:border-[#2f3b43] text-gray-700 dark:text-[#d1d7db] hover:border-[#00a884]'
                  }`}
                >
                  {cloudIntegration.isConnectingPhotos ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Cloud size={14} className="text-sky-500" />
                  )}
                  <span>
                    {cloudIntegration.photosToken ? 'Google Photos (Connected)' : 'Connect Google Photos'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isIndexingAll}
                  onClick={() => void handleIndexAll()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-[#005c4b]/40 border border-[#00a884]/40 text-[#075E54] dark:text-[#00FF88] hover:border-[#00a884] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                  title="Index all unindexed library documents for AI retrieval"
                >
                  {isIndexingAll ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  <span>{isIndexingAll ? 'Indexing...' : 'Index Library'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowNewFolderInput((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] text-gray-700 dark:text-[#d1d7db] hover:border-[#00a884] text-xs font-semibold transition-colors cursor-pointer ml-auto"
                >
                  <FolderPlus size={14} />
                  <span>New Folder</span>
                </button>
              </div>

              {/* Optional inline New Folder form */}
              {showNewFolderInput && (
                <form onSubmit={handleCreateNewFolder} className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newFolderInput}
                    onChange={(e) => setNewFolderInput(e.target.value)}
                    placeholder="Andika izina rya folder (urugero: Invoices, School)..."
                    className="flex-1 bg-white dark:bg-[#202c33] border border-gray-300 dark:border-[#2f3b43] rounded-xl px-3 py-2 text-xs text-gray-900 dark:text-white focus:outline-none focus:border-[#00a884]"
                    autoFocus
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-xl bg-[#00a884] hover:bg-[#075E54] text-white text-xs font-semibold cursor-pointer"
                  >
                    Create
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewFolderInput(false);
                      setNewFolderInput('');
                    }}
                    className="px-2.5 py-2 rounded-xl text-xs text-gray-500 hover:text-gray-800 dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </form>
              )}
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 scrollbar-thin">
              {uploadProgress && (
                <div className="rounded-2xl border border-emerald-200 dark:border-[#2a3942] bg-emerald-50/70 dark:bg-[#1a242b] px-4 py-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[#075E54] dark:text-[#00FF88] font-semibold">
                    <span className="truncate">Saving &quot;{uploadProgress.fileName}&quot;...</span>
                    <span>{uploadProgress.percent}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-emerald-100 dark:bg-[#2a3942] overflow-hidden">
                    <div
                      className="h-full bg-[#00a884] transition-all duration-200"
                      style={{ width: `${Math.min(100, Math.max(5, uploadProgress.percent))}%` }}
                    />
                  </div>
                </div>
              )}

              {(failedUploadRetryState || saveErrorBanner) && (
                <div className="rounded-2xl border border-red-300 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-4 py-3.5 text-xs text-red-800 dark:text-red-200 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <AlertTriangle size={16} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 break-words">
                        <p className="font-bold">Kubika dosiye muri Library byanze:</p>
                        <p className="mt-0.5 opacity-95">
                          {saveErrorBanner || failedUploadRetryState?.message}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSaveErrorBanner(null);
                        setFailedUploadRetryState(null);
                      }}
                      aria-label="Dismiss save error"
                      className="p-1 rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer shrink-0"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  {failedUploadRetryState &&
                    (failedUploadRetryState.pendingLocalFiles.length > 0 ||
                      Boolean(failedUploadRetryState.pendingDriveFile)) && (
                      <div className="flex flex-wrap items-center gap-2 pl-6">
                        {(failedUploadRetryState.errorCode === 'drive/auth-required' ||
                          failedUploadRetryState.errorCode === 'drive/token-expired' ||
                          failedUploadRetryState.errorCode === 'drive/scope-insufficient' ||
                          failedUploadRetryState.errorCode === 'drive/popup-blocked') ? (
                          <button
                            type="button"
                            disabled={
                              isImportingLocal ||
                              isSavingFirestoreFallback ||
                              importingCloudId !== null ||
                              cloudIntegration.isConnectingDrive
                            }
                            onClick={() => void handleConnectDriveAndRetry()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#075E54] hover:bg-[#086e62] dark:bg-[#00a884] dark:hover:bg-[#009474] text-white font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                          >
                            {cloudIntegration.isConnectingDrive ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <HardDrive size={13} />
                            )}
                            <span>Connect Google Drive &amp; Retry</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isImportingLocal || isSavingFirestoreFallback || importingCloudId !== null}
                            onClick={() => void handleRetryFailedUpload()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#202c33] border border-red-300 dark:border-red-700 text-red-900 dark:text-red-100 font-semibold hover:border-red-500 transition-colors cursor-pointer disabled:opacity-60"
                          >
                            <RefreshCw size={13} />
                            <span>Ongera ugerageze (Retry)</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isSavingFirestoreFallback || isImportingLocal}
                          onClick={() => void handleSaveFirestoreFallback()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#202c33] border border-emerald-300 dark:border-emerald-700 text-[#075E54] dark:text-[#00FF88] font-semibold hover:border-[#00a884] transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {isSavingFirestoreFallback ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Sparkles size={13} />
                          )}
                          <span>
                            {isSavingFirestoreFallback
                              ? 'Birimo kubikwa muri Firestore...'
                              : 'Bika Inyandiko gusa muri Firestore (Text & AI Index)'}
                          </span>
                        </button>
                      </div>
                    )}
                </div>
              )}

              {/* Connected Google Drive / Photos Browser Panel */}
              {activeCloudPanel !== 'none' && (
                <div className="rounded-2xl border border-emerald-200 dark:border-[#2a3942] bg-white dark:bg-[#1a242b] p-4 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {activeCloudPanel === 'drive' ? (
                        <HardDrive size={16} className="text-emerald-600 dark:text-[#00FF88]" />
                      ) : (
                        <Cloud size={16} className="text-sky-500" />
                      )}
                      <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white">
                        {activeCloudPanel === 'drive' ? 'Google Drive Files' : 'Google Photos'}
                      </h3>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {activeCloudPanel === 'drive' && cloudIntegration.driveToken && (
                        <button
                          type="button"
                          onClick={() => void cloudIntegration.refreshGoogleDrive(driveSearch)}
                          className="p-1.5 rounded-lg text-gray-500 hover:text-[#00a884] hover:bg-gray-100 dark:hover:bg-[#202c33] cursor-pointer"
                          title="Refresh Drive files"
                        >
                          <RefreshCw size={14} className={cloudIntegration.isConnectingDrive ? 'animate-spin' : ''} />
                        </button>
                      )}
                      {activeCloudPanel === 'photos' && (
                        <button
                          type="button"
                          onClick={() => void cloudIntegration.connectGooglePhotos()}
                          className="p-1.5 rounded-lg text-gray-500 hover:text-[#00a884] hover:bg-gray-100 dark:hover:bg-[#202c33] cursor-pointer"
                          title="Refresh Photos"
                        >
                          <RefreshCw size={14} className={cloudIntegration.isConnectingPhotos ? 'animate-spin' : ''} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveCloudPanel('none')}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>

                  {cloudIntegration.cloudStatusMessage && !cloudIntegration.driveApiDisabledUrl && (
                    <div className="text-xs rounded-xl px-3 py-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/40 text-amber-800 dark:text-amber-300">
                      {cloudIntegration.cloudStatusMessage}
                    </div>
                  )}

                  {recentlySavedNotice && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs rounded-xl px-3 py-2 bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/50 text-emerald-800 dark:text-emerald-200">
                      <span className="font-medium truncate">
                        ✅ &quot;{recentlySavedNotice.label}&quot; yabitswe muri Library
                        {recentlySavedNotice.folderName ? ` (${recentlySavedNotice.folderName})` : ''}!
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCloudPanel('none');
                          setSearchQuery('');
                          if (recentlySavedNotice.isFolder && recentlySavedNotice.folderName) {
                            setActiveFilter('folders');
                            setActiveFolder(recentlySavedNotice.folderName);
                          } else {
                            setActiveFilter('all');
                            setActiveFolder(null);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#075E54] dark:bg-[#00a884] text-white text-[11px] font-semibold cursor-pointer shrink-0"
                      >
                        Reba muri Library →
                      </button>
                    </div>
                  )}

                  {activeCloudPanel === 'drive' && (
                    <>
                      {/* Actionable Google Drive API 403 Disabled Alert Card */}
                      {cloudIntegration.driveApiDisabledUrl && (
                        <div className="rounded-2xl border-2 border-amber-400 dark:border-amber-600/80 bg-amber-50/90 dark:bg-amber-950/40 p-4 space-y-3.5 shadow-md">
                          <div className="flex items-start gap-3">
                            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
                              <AlertTriangle size={22} className="text-amber-600 dark:text-amber-400" />
                            </div>
                            <div className="space-y-1 min-w-0 flex-1">
                              <h4 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                                Google Drive API ntabwo irafungurwa muri Google Cloud (Error 403)
                              </h4>
                              <p className="text-xs text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                                Kugira ngo Izi AI ibashe gusoma no kwerekana ama folders, ama documents (PDF, Google Docs, Sheets) n&apos;amadosiye yawe ya Google Drive, Google isaba kubanza gufungura <strong className="font-semibold">Google Drive API</strong> muri project ya Google Cloud (<code className="px-1.5 py-0.5 rounded bg-amber-200/60 dark:bg-amber-900/60 font-mono text-[11px]">879633979254</code>).
                              </p>
                              <p className="text-xs text-amber-800 dark:text-amber-300 font-medium">
                                Kanda kuri iyi buto y&apos;icyatsi hasi uyifungure (Kanda <strong className="font-bold underline">ENABLE</strong> mu masegonda 2 gusa), hanyuma ugaruke hano ukande <strong className="font-bold">&quot;Subukura / Ongera Gerageza&quot;</strong>.
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-amber-200 dark:border-amber-800/50">
                            <a
                              href={cloudIntegration.driveApiDisabledUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                            >
                              <ExternalLink size={14} />
                              <span>👉 Fungura Google Drive API muri Google Cloud (Kanda hano)</span>
                            </a>

                            <button
                              type="button"
                              disabled={cloudIntegration.isConnectingDrive}
                              onClick={() => void cloudIntegration.connectGoogleDrive()}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#202c33] border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100/50 dark:hover:bg-[#2a3942] text-xs font-semibold cursor-pointer disabled:opacity-60 transition-colors"
                            >
                              <RefreshCw size={13} className={cloudIntegration.isConnectingDrive ? 'animate-spin' : ''} />
                              <span>{cloudIntegration.isConnectingDrive ? 'Checking...' : 'Subukura / Ongera Gerageza (Check Now)'}</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {(cloudIntegration.driveToken || cloudIntegration.isDriveConnected) ? (
                        <div className="space-y-3">
                          {/* Connected Google Account Bar + View Switcher */}
                          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-[#005c4b]/20 border border-emerald-200/80 dark:border-[#00a884]/30 text-xs">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                              <span className="font-semibold text-emerald-900 dark:text-emerald-200 truncate">
                                {cloudIntegration.driveAccountEmail
                                  ? `Account: ${cloudIntegration.driveAccountEmail}`
                                  : 'Google Drive Account Connected'}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(cloudIntegration.driveNeedsReauth || !cloudIntegration.driveToken) && (
                                <button
                                  type="button"
                                  disabled={cloudIntegration.isConnectingDrive}
                                  onClick={() => void cloudIntegration.connectGoogleDrive(undefined, { forcePopup: true })}
                                  className="px-2.5 py-1 rounded-lg bg-[#00a884] hover:bg-[#075E54] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                                >
                                  Reconnect Drive
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={cloudIntegration.isConnectingDrive}
                                onClick={() => void cloudIntegration.connectGoogleDrive(undefined, { forceAccountSelect: true, forcePopup: true })}
                                className="px-2 py-1 rounded-lg bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] text-[11px] font-medium text-gray-700 dark:text-gray-200 hover:border-[#00a884] cursor-pointer"
                              >
                                Switch Account
                              </button>
                              <button
                                type="button"
                                onClick={() => void cloudIntegration.disconnectGoogleDrive()}
                                className="px-2 py-1 rounded-lg text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                              >
                                Disconnect
                              </button>
                            </div>
                          </div>

                          {/* Drive Scope Switcher + Search bar */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                { id: 'root', label: 'My Drive' },
                                { id: 'all', label: 'Drive Yose (All)' },
                                { id: 'shared', label: 'Shared with me' },
                              ] as const
                            ).map((mode) => {
                              const currentRoot = cloudIntegration.driveFolderStack[0]?.id || 'root';
                              const activeMode = currentRoot === mode.id && cloudIntegration.driveFolderStack.length === 1;
                              return (
                                <button
                                  key={mode.id}
                                  type="button"
                                  disabled={cloudIntegration.isConnectingDrive}
                                  onClick={() => {
                                    setDriveSearch('');
                                    void cloudIntegration.switchDriveScopeMode(mode.id);
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                    activeMode
                                      ? 'bg-[#075E54] dark:bg-[#00a884] text-white border-transparent'
                                      : 'bg-gray-50 dark:bg-[#202c33] border-gray-200 dark:border-[#2f3b43] text-gray-700 dark:text-gray-300 hover:border-[#00a884]'
                                  }`}
                                >
                                  {mode.label}
                                </button>
                              );
                            })}
                            {(nonFolderItems.length > 0 || folderGroups.length > 0) && (
                              <button
                                type="button"
                                onClick={() => setActiveCloudPanel('none')}
                                className="ml-auto px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-[#202c33] text-[#075E54] dark:text-[#00FF88] text-[11px] font-semibold hover:underline cursor-pointer"
                              >
                                Reba Library ({nonFolderItems.length}) →
                              </button>
                            )}
                          </div>

                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={driveSearch}
                              onChange={(e) => setDriveSearch(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void cloudIntegration.refreshGoogleDrive(driveSearch);
                              }}
                              placeholder="Search PDF, Docs, Sheets, Folders in Google Drive..."
                              className="flex-1 bg-gray-50 dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] rounded-xl px-3 py-1.5 text-xs text-gray-900 dark:text-white focus:outline-none focus:border-[#00a884]"
                            />
                            <button
                              type="button"
                              onClick={() => void cloudIntegration.refreshGoogleDrive(driveSearch)}
                              className="px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-[#202c33] hover:bg-gray-200 dark:hover:bg-[#2a3942] text-xs font-semibold text-gray-700 dark:text-gray-200 cursor-pointer"
                            >
                              Search
                            </button>
                            {driveSearch && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDriveSearch('');
                                  void cloudIntegration.refreshGoogleDrive('');
                                }}
                                className="px-2.5 py-1.5 rounded-xl text-xs text-gray-500 hover:text-gray-800 dark:hover:text-white cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>

                          {/* Breadcrumbs Trail & Folder Analysis Action */}
                          <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl bg-gray-50 dark:bg-[#152026] border border-gray-200/80 dark:border-[#2a3942]">
                            <div className="flex flex-wrap items-center gap-1 text-xs">
                              {cloudIntegration.driveFolderStack.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => void cloudIntegration.navigateDriveFolder(cloudIntegration.driveFolderStack.length - 2)}
                                  className="mr-1 p-1 rounded-lg text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-[#202c33] cursor-pointer"
                                  title="Subira inyuma"
                                >
                                  <ArrowLeft size={13} />
                                </button>
                              )}
                              {cloudIntegration.driveFolderStack.map((crumb, idx) => {
                                const isLast = idx === cloudIntegration.driveFolderStack.length - 1;
                                return (
                                  <React.Fragment key={crumb.id}>
                                    {idx > 0 && <ChevronRight size={11} className="text-gray-400 shrink-0" />}
                                    <button
                                      type="button"
                                      disabled={isLast}
                                      onClick={() => void cloudIntegration.navigateDriveFolder(idx)}
                                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs transition-colors ${
                                        isLast
                                          ? 'font-bold text-gray-900 dark:text-white bg-white dark:bg-[#202c33] shadow-2xs'
                                          : 'text-gray-500 dark:text-[#8696a0] hover:text-[#00a884] cursor-pointer'
                                      }`}
                                    >
                                      {idx === 0 ? (
                                        <HardDrive size={13} className="text-emerald-500 shrink-0" />
                                      ) : (
                                        <Folder size={13} className="text-amber-500 shrink-0" />
                                      )}
                                      <span className="truncate max-w-[130px]">{crumb.name}</span>
                                    </button>
                                  </React.Fragment>
                                );
                              })}
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-medium text-gray-500 dark:text-[#8696a0]">
                                {driveFolders.length} folders · {driveFilesOnly.length} files
                              </span>
                              {cloudIntegration.driveFiles.length > 0 && onAnalyzeDriveFolder && (
                                <button
                                  type="button"
                                  onClick={() => onAnalyzeDriveFolder(cloudIntegration.currentDriveFolder.name, cloudIntegration.driveFiles)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer shadow-2xs transition-colors"
                                  title="Soma amadosiye yose ari muri iyi folder na AI"
                                >
                                  <Sparkles size={11} />
                                  <span>Soma Folder na AI</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Folders List */}
                          {driveFolders.length > 0 && (
                            <div className="space-y-1.5">
                              <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-[#8696a0] flex items-center gap-1.5">
                                <Folder size={13} className="text-amber-500" />
                                <span>Ama Folder ({driveFolders.length})</span>
                              </h4>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {driveFolders.map((f) => {
                                  const busy = importingCloudId === f.id;
                                  const isSavedFolder = savedFolderNameSet.has(f.name.trim().toLowerCase());
                                  return (
                                    <div
                                      key={f.id}
                                      className="p-2.5 rounded-xl bg-gray-50 dark:bg-[#202c33] border border-gray-200/80 dark:border-[#2f3b43] hover:border-[#00a884] transition-all flex items-center justify-between gap-2"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => void cloudIntegration.openDriveFolder(f)}
                                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
                                      >
                                        <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                                          <FolderOpen size={16} />
                                        </div>
                                        <div className="min-w-0">
                                          <p className="text-xs font-semibold text-gray-900 dark:text-white truncate group-hover:text-[#00a884]">
                                            {f.name}
                                          </p>
                                          <p className="text-[10px] text-gray-400 dark:text-[#8696a0]">
                                            Kanda hano ufungure
                                          </p>
                                        </div>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleImportDriveFile(f, false)}
                                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-semibold cursor-pointer shrink-0 disabled:opacity-50 ${
                                          isSavedFolder
                                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                            : 'bg-white dark:bg-[#111b21] border-gray-200 dark:border-[#2f3b43] text-gray-600 dark:text-gray-300 hover:border-[#00a884]'
                                        }`}
                                        title="Bika iyi folder muri Library yawe"
                                      >
                                        {busy ? (
                                          '...'
                                        ) : isSavedFolder ? (
                                          <>
                                            <Check size={10} />
                                            <span>Saved</span>
                                          </>
                                        ) : (
                                          'Bika'
                                        )}
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Files List */}
                          {driveFilesOnly.length > 0 && (
                            <div className="space-y-1.5">
                              <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-[#8696a0] flex items-center gap-1.5">
                                <FileText size={13} className="text-emerald-500" />
                                <span>Files &amp; Documents ({driveFilesOnly.length})</span>
                              </h4>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
                                {driveFilesOnly.map((f) => {
                                  const busy = importingCloudId === f.id;
                                  const isPdf = f.mimeType === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
                                  const isDoc = f.mimeType === 'application/vnd.google-apps.document';
                                  const isSheet = f.mimeType === 'application/vnd.google-apps.spreadsheet';
                                  const isImg = f.mimeType.startsWith('image/');
                                  return (
                                    <div
                                      key={f.id}
                                      className="p-2.5 rounded-xl bg-gray-50 dark:bg-[#202c33] border border-gray-200/80 dark:border-[#2f3b43] flex items-center justify-between gap-2 shadow-2xs hover:border-[#00a884]/70 transition-all"
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div
                                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                            isPdf
                                              ? 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400'
                                              : isDoc
                                                ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                                                : isSheet
                                                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                                                  : isImg
                                                    ? 'bg-purple-50 text-purple-600 dark:bg-purple-950/40 dark:text-purple-400'
                                                    : 'bg-gray-100 text-gray-600 dark:bg-[#2a3942] dark:text-gray-300'
                                          }`}
                                        >
                                          {isSheet ? (
                                            <FileSpreadsheet size={16} />
                                          ) : isImg ? (
                                            <ImageIcon size={16} />
                                          ) : (
                                            <FileText size={16} />
                                          )}
                                        </div>
                                        <div className="min-w-0">
                                          <p className="text-xs font-semibold text-gray-900 dark:text-white truncate" title={f.name}>
                                            {f.name}
                                          </p>
                                          <p className="text-[10px] text-gray-500 dark:text-[#8696a0] truncate">
                                            {f.sizeLabel} · {isPdf ? 'PDF' : isDoc ? 'Google Doc' : isSheet ? 'Google Sheet' : isImg ? 'Image' : 'Doc'}
                                          </p>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1 shrink-0">
                                        {(() => {
                                          const isSavedFile = savedCloudFileIdSet.has(f.id);
                                          return (
                                            <button
                                              type="button"
                                              disabled={busy}
                                              onClick={() => void handleImportDriveFile(f, false)}
                                              className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                                                isSavedFile
                                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                                  : 'bg-white dark:bg-[#111b21] border-gray-200 dark:border-[#2f3b43] text-gray-700 dark:text-gray-200 hover:border-[#00a884]'
                                              }`}
                                              title="Bika muri Library"
                                            >
                                              {busy ? (
                                                '...'
                                              ) : isSavedFile ? (
                                                <>
                                                  <Check size={11} />
                                                  <span>Saved</span>
                                                </>
                                              ) : (
                                                'Save'
                                              )}
                                            </button>
                                          );
                                        })()}
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() => void handleImportDriveFile(f, true)}
                                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00a884] hover:bg-[#075E54] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50 shadow-2xs"
                                          title="Soma no gusesengura iyi dosiye na AI"
                                        >
                                          <Sparkles size={11} />
                                          <span>{busy ? '...' : 'Soma na AI'}</span>
                                        </button>
                                        {f.webViewLink && (
                                          <a
                                            href={f.webViewLink}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#2a3942]"
                                            title="Reba kuri Google Drive"
                                          >
                                            <ExternalLink size={12} />
                                          </a>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {driveFolders.length === 0 && driveFilesOnly.length === 0 && !cloudIntegration.isConnectingDrive && (
                            <div className="py-8 text-center space-y-2.5 text-gray-500 dark:text-[#8696a0]">
                              <FolderOpen size={28} className="mx-auto text-gray-300 dark:text-gray-600" />
                              <div className="space-y-1">
                                <p className="text-xs font-semibold">Iyi folder ya Google Drive iracyari ubusa.</p>
                                <p className="text-[11px] text-gray-400">
                                  {cloudIntegration.driveNeedsReauth || !cloudIntegration.driveToken
                                    ? 'Session ya Google Drive yarangiye cyangwa ikeneye kuvugururwa kugira ngo yerekane amadosiye.'
                                    : 'Nta PDF, Google Doc, Sheet cyangwa amadosiye abonetse muri aka gace.'}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void cloudIntegration.switchDriveScopeMode('all')}
                                  className="px-3 py-1.5 rounded-xl bg-[#00a884] hover:bg-[#075E54] text-white text-xs font-semibold cursor-pointer"
                                >
                                  Reba Drive Yose (All Folders &amp; Files)
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void cloudIntegration.refreshGoogleDrive(driveSearch)}
                                  className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] text-xs font-semibold text-gray-700 dark:text-gray-200 hover:border-[#00a884] cursor-pointer"
                                >
                                  Refresh
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : !cloudIntegration.driveApiDisabledUrl && (
                        <div className="flex items-center justify-between gap-3 py-1">
                          <p className="text-xs text-gray-600 dark:text-[#8696a0]">
                            Emeza Google Drive OAuth kugira ngo Izi AI isome PDFs, Google Docs, ama folders, cyangwa amafoto biri kuri Drive yawe.
                          </p>
                          <button
                            type="button"
                            onClick={() => void cloudIntegration.connectGoogleDrive()}
                            className="px-3 py-1.5 rounded-xl bg-[#00a884] text-white text-xs font-semibold shrink-0 cursor-pointer"
                          >
                            Authorize Drive
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  {activeCloudPanel === 'photos' && (
                    <>
                      {cloudIntegration.photosToken ? (
                        cloudIntegration.photosItems.length > 0 ? (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-h-60 overflow-y-auto pr-1">
                            {cloudIntegration.photosItems.map((photo) => {
                              const busy = importingCloudId === photo.id;
                              const isSavedPhoto = savedCloudFileIdSet.has(photo.id);
                              return (
                                <div
                                  key={photo.id}
                                  className="rounded-xl overflow-hidden bg-gray-50 dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] flex flex-col"
                                >
                                  <img
                                    src={`${photo.baseUrl}=w360-h260-c`}
                                    alt={photo.filename}
                                    className="w-full h-24 object-cover"
                                  />
                                  <div className="p-2 space-y-1.5">
                                    <span className="block text-[11px] text-gray-700 dark:text-gray-200 truncate">
                                      {photo.filename}
                                    </span>
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleImportPhotoItem(photo, false)}
                                        className={`inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-semibold cursor-pointer disabled:opacity-50 ${
                                          isSavedPhoto
                                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                                            : 'bg-white dark:bg-[#111b21] border-gray-200 dark:border-[#2f3b43] text-gray-700 dark:text-gray-200 hover:border-[#00a884]'
                                        }`}
                                      >
                                        {busy ? '...' : isSavedPhoto ? (
                                          <>
                                            <Check size={10} />
                                            <span>Saved</span>
                                          </>
                                        ) : (
                                          'Save'
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleImportPhotoItem(photo, true)}
                                        className="flex-1 px-2 py-1 rounded-lg bg-[#00a884] text-white text-[10px] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                                      >
                                        {busy ? '...' : 'Analyze'}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-gray-500 dark:text-[#8696a0]">
                            Nta mafoto mashya yabonetse muri Google Photos.
                          </p>
                        )
                      ) : (
                        <div className="flex items-center justify-between gap-3 py-1">
                          <p className="text-xs text-gray-600 dark:text-[#8696a0]">
                            Emeza Google Photos OAuth kugira ngo uhitemo amafoto yo kubika no gusesengura na Izi AI.
                          </p>
                          <button
                            type="button"
                            onClick={() => void cloudIntegration.connectGooglePhotos()}
                            className="px-3 py-1.5 rounded-xl bg-[#00a884] text-white text-xs font-semibold shrink-0 cursor-pointer"
                          >
                            Authorize Photos
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {!authUid && (
                <div className="rounded-2xl border border-amber-200 dark:border-amber-800/40 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
                  Injira muri konti yawe (Login) kugira ngo Library yawe ibikwe kuri Firestore burundu no ku bindi bikoresho byose ukoresha.
                </div>
              )}

              {isLoading ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2 text-gray-500 dark:text-[#8696a0]">
                  <Loader2 size={24} className="animate-spin text-[#00a884]" />
                  <span className="text-xs">Loading your Library...</span>
                </div>
              ) : activeFilter === 'folders' && !activeFolder ? (
                /* Folders Grid View */
                filteredFolders.length === 0 ? (
                  <div className="py-16 text-center space-y-2">
                    <Folder size={36} className="mx-auto text-gray-300 dark:text-gray-600" />
                    <p className="text-sm font-semibold text-gray-600 dark:text-gray-300">
                      Nta folder irakorwa
                    </p>
                    <p className="text-xs text-gray-400 dark:text-[#8696a0]">
                      Kanda &quot;New Folder&quot; cyangwa shyiramo amadosiye ahite yirema.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {filteredFolders.map((folder) => (
                      <button
                        key={folder.name}
                        type="button"
                        onClick={() => setActiveFolder(folder.name)}
                        className="group text-left p-4 rounded-2xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2a3942] hover:border-[#00a884] transition-all shadow-xs cursor-pointer flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {folder.imagePreview ? (
                            <img
                              src={folder.imagePreview}
                              alt={folder.name}
                              className="w-12 h-12 rounded-xl object-cover shrink-0 border border-gray-200 dark:border-[#2f3b43]"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-[#005c4b]/35 text-[#075E54] dark:text-[#00FF88] flex items-center justify-center shrink-0">
                              <Folder size={22} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-gray-900 dark:text-white truncate group-hover:text-[#075E54] dark:group-hover:text-[#00FF88]">
                              {folder.name}
                            </p>
                            <p className="text-xs text-gray-500 dark:text-[#8696a0]">
                              {folder.items.length} {folder.items.length === 1 ? 'item' : 'items'}
                            </p>
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )
              ) : (
                /* Items View (All, Images, or Inside Selected Folder) */
                <>
                  {activeFilter === 'folders' && activeFolder && (
                    <div className="flex items-center justify-between gap-2 pb-1">
                      <button
                        type="button"
                        onClick={() => setActiveFolder(null)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#075E54] dark:text-[#00FF88] hover:underline cursor-pointer"
                      >
                        <ArrowLeft size={14} />
                        <span>All Folders</span>
                      </button>
                      <span className="text-xs font-bold text-gray-700 dark:text-gray-200">
                        {activeFolder} · {filteredItems.length}
                      </span>
                    </div>
                  )}

                  {filteredItems.length === 0 ? (
                    <div className="py-16 text-center space-y-2.5">
                      {activeFilter === 'images' ? (
                        <ImageIcon size={36} className="mx-auto text-gray-300 dark:text-gray-600" />
                      ) : (
                        <FileText size={36} className="mx-auto text-gray-300 dark:text-gray-600" />
                      )}
                      <p className="text-sm font-semibold text-gray-600 dark:text-gray-300">
                        {searchQuery
                          ? 'Nta dosiye ihuye n’ibyo ushatse'
                          : 'Library yawe iracyari ubusa'}
                      </p>
                      <p className="text-xs text-gray-400 dark:text-[#8696a0] max-w-md mx-auto">
                        Shyiramo PDF, inyandiko, cyangwa amafoto ukoresheje Local Files, Google Drive, cyangwa wohereze dosiye muri chat zihite zibikwa hano.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {filteredItems.map((item) => {
                        const isImg = item.kind === 'image' && Boolean(item.imageUrl);
                        return (
                          <div
                            key={item.itemId}
                            className="rounded-2xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2a3942] overflow-hidden flex flex-col shadow-xs hover:border-[#00a884]/70 transition-all"
                          >
                            {/* Preview Top */}
                            {isImg ? (
                              <div
                                className="relative h-40 bg-gray-100 dark:bg-[#111b21] cursor-pointer overflow-hidden group"
                                onClick={() => onPreviewImage(item.imageUrl!)}
                              >
                                <img
                                  src={item.imageUrl}
                                  alt={item.title}
                                  className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                                />
                              </div>
                            ) : (
                              <div className="h-32 px-4 py-3 bg-gradient-to-br from-slate-50 to-emerald-50/50 dark:from-[#182229] dark:to-[#162723] border-b border-gray-100 dark:border-[#2a3942] flex flex-col justify-between">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="w-9 h-9 rounded-xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] flex items-center justify-center text-[#075E54] dark:text-[#00FF88] shrink-0">
                                    <FileText size={18} />
                                  </div>
                                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-[#8696a0]">
                                    {item.mimeType.includes('pdf')
                                      ? 'PDF'
                                      : item.fileName.split('.').pop()?.toUpperCase() || 'DOC'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-gray-500 dark:text-[#8696a0] line-clamp-2 leading-relaxed">
                                  {item.summary || item.previewText || (item.textContent ? item.textContent.slice(0, 140) : item.fileName)}
                                </p>
                              </div>
                            )}

                            {/* Card Body */}
                            <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <h4
                                  className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white truncate"
                                  title={item.title}
                                >
                                  {item.title}
                                </h4>
                                <p className="text-[11px] text-gray-500 dark:text-[#8696a0] truncate">
                                  {formatSourceLabel(item.source)} · {item.sizeLabel} · {item.folderName}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                                      item.indexingStatus === 'indexed'
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200/60'
                                        : item.indexingStatus === 'processing'
                                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-300 border border-blue-200/60'
                                          : item.indexingStatus === 'failed'
                                            ? 'bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 border border-red-200/60'
                                            : 'bg-gray-100 dark:bg-[#2a3942] text-gray-600 dark:text-gray-300'
                                    }`}
                                  >
                                    {item.indexingStatus === 'indexed' && <Check size={10} />}
                                    {item.indexingStatus === 'processing' && <Loader2 size={10} className="animate-spin" />}
                                    <span>
                                      {item.indexingStatus === 'indexed'
                                        ? `Indexed (${item.chunkCount || 0})`
                                        : item.indexingStatus === 'processing'
                                          ? 'Processing...'
                                          : item.indexingStatus === 'failed'
                                            ? 'Failed (Retry)'
                                            : 'Unindexed'}
                                    </span>
                                  </span>

                                  {item.subject && (
                                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-[#075E54] dark:text-[#00FF88] text-[10px] font-medium border border-[#00a884]/20 truncate max-w-[140px]">
                                      {item.subject}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Folder selector + primary actions */}
                              <div className="space-y-2">
                                <div className="flex items-center gap-1.5">
                                  <Folder size={12} className="text-gray-400 shrink-0" />
                                  <select
                                    aria-label={`Folder for ${item.title}`}
                                    value={item.folderName}
                                    onChange={(e) => void onMoveItemToFolder(item.itemId, e.target.value)}
                                    className="flex-1 min-w-0 bg-gray-50 dark:bg-[#182229] border border-gray-200 dark:border-[#2f3b43] rounded-lg px-2 py-1 text-[11px] text-gray-700 dark:text-gray-200 focus:outline-none focus:border-[#00a884]"
                                  >
                                    {allFolderNames.map((fname) => (
                                      <option key={fname} value={fname}>
                                        {fname}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => onAnalyzeItem(item, 'analyze')}
                                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-[#075E54] hover:bg-[#086e62] dark:bg-[#00a884] dark:hover:bg-[#009172] text-white text-xs font-semibold transition-colors cursor-pointer"
                                  >
                                    <Sparkles size={13} />
                                    <span>Analyze AI</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => onAnalyzeItem(item, 'attach')}
                                    title="Attach to composer"
                                    className="p-2 rounded-xl bg-gray-100 dark:bg-[#182229] hover:bg-gray-200 dark:hover:bg-[#2a3942] text-gray-700 dark:text-gray-200 transition-colors cursor-pointer"
                                  >
                                    <Paperclip size={14} />
                                  </button>

                                  {(item.imageUrl || item.fileDataUrl || item.textContent || item.storagePath || item.hasFullText || item.hasBinaryFile) && (
                                    <button
                                      type="button"
                                      onClick={() => void handleDownloadLibraryItem(item)}
                                      title="Download"
                                      className="p-2 rounded-xl bg-gray-100 dark:bg-[#182229] hover:bg-gray-200 dark:hover:bg-[#2a3942] text-gray-700 dark:text-gray-200 transition-colors cursor-pointer"
                                    >
                                      <Download size={14} />
                                    </button>
                                  )}

                                  {item.externalUrl && (
                                    <a
                                      href={item.externalUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Open original"
                                      className="p-2 rounded-xl bg-gray-100 dark:bg-[#182229] hover:bg-gray-200 dark:hover:bg-[#2a3942] text-gray-700 dark:text-gray-200 transition-colors"
                                    >
                                      <ExternalLink size={14} />
                                    </a>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => setPendingDeleteItem(item)}
                                    title="Delete from Library"
                                    className="p-2 rounded-xl text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {hasMore && onLoadMore && (
                    <div className="pt-2 flex justify-center">
                      <button
                        type="button"
                        disabled={isLoadingMore}
                        onClick={() => void onLoadMore()}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] hover:border-[#00a884] text-xs font-semibold text-gray-700 dark:text-gray-200 shadow-2xs transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {isLoadingMore && <Loader2 size={14} className="animate-spin text-[#00a884]" />}
                        <span>{isLoadingMore ? 'Loading more...' : 'Load more Library items'}</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {pendingDeleteItem && (
              <div
                className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
                onClick={() => {
                  if (!isDeletingItem) setPendingDeleteItem(null);
                }}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md rounded-2xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] p-5 shadow-2xl space-y-4"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                      <AlertTriangle size={20} />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                        Siba dosiye muri Library?
                      </h3>
                      <p className="text-xs text-gray-600 dark:text-[#d1d7db] leading-relaxed break-words">
                        {pendingDeleteItem.storageProvider === 'google_drive' &&
                        pendingDeleteItem.source !== 'google_drive'
                          ? `"${pendingDeleteItem.title}" izasibwa muri Library ya Izi AI kandi kopi yayo yabitswe muri folder ya "Izi AI Library" kuri Google Drive yawe nayo izasibwa.`
                          : pendingDeleteItem.source === 'google_drive'
                            ? `"${pendingDeleteItem.title}" izavanwa muri Library ya Izi AI gusa. Dosiye y'umwimerere iri muri Google Drive yawe ntizakorwaho.`
                            : `Urashaka gusiba "${pendingDeleteItem.title}" muri Library ya Izi AI?`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isDeletingItem}
                      onClick={() => setPendingDeleteItem(null)}
                      className="px-3.5 py-2 rounded-xl bg-gray-100 dark:bg-[#111b21] hover:bg-gray-200 dark:hover:bg-[#2a3942] text-xs font-semibold text-gray-700 dark:text-gray-200 cursor-pointer disabled:opacity-50"
                    >
                      Oya (Cancel)
                    </button>
                    <button
                      type="button"
                      disabled={isDeletingItem}
                      onClick={() => void handleConfirmDeleteItem()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {isDeletingItem && <Loader2 size={13} className="animate-spin" />}
                      <span>{isDeletingItem ? 'Birimo gusibwa...' : 'Emeza Gusiba'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
