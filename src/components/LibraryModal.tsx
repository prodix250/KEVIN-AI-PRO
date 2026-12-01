import React, { useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import type {
  GoogleDriveRemoteFile,
  GooglePhotosRemoteItem,
  LibraryFilterTab,
  LibraryItem,
} from '../services/libraryService';
import {
  importGoogleDriveFileToLibrary,
  importGooglePhotoToLibrary,
  importLocalFileToLibraryItem,
  useGoogleCloudLibraryIntegration,
} from '../services/libraryService';

interface LibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  authUid: string | null;
  items: LibraryItem[];
  isLoading: boolean;
  onCreateFolder: (folderName: string) => Promise<void>;
  onMoveItemToFolder: (itemId: string, folderName: string) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onAnalyzeItem: (item: LibraryItem, mode: 'analyze' | 'attach') => void;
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
  onCreateFolder,
  onMoveItemToFolder,
  onDeleteItem,
  onAnalyzeItem,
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
  const localFileInputRef = useRef<HTMLInputElement | null>(null);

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
      onToast('Nyamuneka banza winjire muri konti yawe (Login) kugira ngo amadosiye abikwe muri Library yawe.');
      return;
    }

    setIsImportingLocal(true);
    let savedCount = 0;
    try {
      for (const file of fileList) {
        const saved = await importLocalFileToLibraryItem(
          authUid,
          file,
          activeFilter === 'folders' && activeFolder ? activeFolder : undefined
        );
        if (saved) savedCount++;
      }
      if (savedCount > 0) {
        onToast(`📁 Amadosiye ${savedCount} yabitswe muri Library yawe!`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Byanze kubika dosiye muri Library.');
    } finally {
      setIsImportingLocal(false);
    }
  };

  const handleConnectDriveClick = async () => {
    setActiveCloudPanel('drive');
    if (!cloudIntegration.driveToken) {
      await cloudIntegration.connectGoogleDrive();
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
    if (!authUid || !cloudIntegration.driveToken) {
      onToast('Banza winjire muri konti kandi uhuze Google Drive.');
      return;
    }
    setImportingCloudId(file.id);
    try {
      const saved = await importGoogleDriveFileToLibrary(
        authUid,
        cloudIntegration.driveToken,
        file,
        activeFilter === 'folders' && activeFolder ? activeFolder : 'Google Drive'
      );
      if (saved) {
        onToast(`✅ "${file.name}" yakuwe kuri Google Drive ibikwa muri Library.`);
        if (analyzeRightAway) {
          onAnalyzeItem(saved, 'analyze');
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Byanze gukurura dosiye muri Google Drive.');
    } finally {
      setImportingCloudId(null);
    }
  };

  const handleImportPhotoItem = async (
    photo: GooglePhotosRemoteItem,
    analyzeRightAway = false
  ) => {
    if (!authUid) {
      onToast('Banza winjire muri konti kugira ngo ubike amafoto muri Library.');
      return;
    }
    setImportingCloudId(photo.id);
    try {
      const saved = await importGooglePhotoToLibrary(
        authUid,
        photo,
        activeFilter === 'folders' && activeFolder ? activeFolder : 'Google Photos'
      );
      if (saved) {
        onToast(`✅ "${photo.filename}" yabitswe muri Library.`);
        if (analyzeRightAway) {
          onAnalyzeItem(saved, 'analyze');
        }
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Byanze kubika ifoto ya Google Photos.');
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

  const handleDownloadLibraryItem = (item: LibraryItem) => {
    if (item.imageUrl) {
      const link = document.createElement('a');
      link.href = item.imageUrl;
      link.download = item.fileName || 'izi_ai_image.jpg';
      link.click();
      return;
    }
    if (item.fileDataUrl) {
      const link = document.createElement('a');
      link.href = item.fileDataUrl;
      link.download = item.fileName || 'izi_ai_document.pdf';
      link.click();
      return;
    }
    if (item.textContent) {
      const blob = new Blob([item.textContent], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = item.fileName.endsWith('.txt') ? item.fileName : `${item.fileName}.txt`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
                  accept="image/*,.pdf,.doc,.docx,.txt,.md,.csv,.json,.js,.ts,.py,.html,.css"
                  className="hidden"
                  onChange={handleLocalFilesChosen}
                />
                <button
                  type="button"
                  disabled={isImportingLocal}
                  onClick={() => localFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#075E54] hover:bg-[#086e62] dark:bg-[#00a884] dark:hover:bg-[#009474] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isImportingLocal ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Upload size={14} />
                  )}
                  <span>{isImportingLocal ? 'Saving...' : 'Local Files (PDF / Image)'}</span>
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
                    {cloudIntegration.driveToken ? 'Google Drive (Connected)' : 'Connect Google Drive'}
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

                  {cloudIntegration.cloudStatusMessage && (
                    <div className="text-xs rounded-xl px-3 py-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/40 text-amber-800 dark:text-amber-300">
                      {cloudIntegration.cloudStatusMessage}
                    </div>
                  )}

                  {activeCloudPanel === 'drive' && (
                    <>
                      {cloudIntegration.driveToken ? (
                        <div className="space-y-2.5">
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={driveSearch}
                              onChange={(e) => setDriveSearch(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void cloudIntegration.refreshGoogleDrive(driveSearch);
                              }}
                              placeholder="Search PDF, Docs, Images in Google Drive..."
                              className="flex-1 bg-gray-50 dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] rounded-xl px-3 py-1.5 text-xs text-gray-900 dark:text-white focus:outline-none focus:border-[#00a884]"
                            />
                            <button
                              type="button"
                              onClick={() => void cloudIntegration.refreshGoogleDrive(driveSearch)}
                              className="px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-[#202c33] hover:bg-gray-200 dark:hover:bg-[#2a3942] text-xs font-semibold text-gray-700 dark:text-gray-200 cursor-pointer"
                            >
                              Search
                            </button>
                          </div>

                          {cloudIntegration.driveFiles.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                              {cloudIntegration.driveFiles.map((f) => {
                                const busy = importingCloudId === f.id;
                                return (
                                  <div
                                    key={f.id}
                                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-gray-50 dark:bg-[#202c33] border border-gray-200/80 dark:border-[#2f3b43]"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-gray-900 dark:text-white truncate">
                                        {f.name}
                                      </p>
                                      <p className="text-[11px] text-gray-500 dark:text-[#8696a0] truncate">
                                        {f.sizeLabel} · {f.mimeType.includes('pdf') ? 'PDF' : f.mimeType.startsWith('image/') ? 'Image' : 'Document'}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleImportDriveFile(f, false)}
                                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] text-[11px] font-semibold text-gray-700 dark:text-gray-200 hover:border-[#00a884] cursor-pointer disabled:opacity-50"
                                      >
                                        {busy ? '...' : 'Save'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleImportDriveFile(f, true)}
                                        className="px-2.5 py-1.5 rounded-lg bg-[#00a884] hover:bg-[#075E54] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                      >
                                        {busy ? '...' : 'Analyze'}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3 py-1">
                          <p className="text-xs text-gray-600 dark:text-[#8696a0]">
                            Emeza Google Drive OAuth kugira ngo Izi AI isome PDFs, Google Docs, cyangwa amafoto biri kuri Drive yawe.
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
                                  <div className="p-2 flex items-center justify-between gap-1">
                                    <span className="text-[11px] text-gray-700 dark:text-gray-200 truncate">
                                      {photo.filename}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void handleImportPhotoItem(photo, true)}
                                      className="px-2 py-1 rounded-lg bg-[#00a884] text-white text-[10px] font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                                    >
                                      {busy ? '...' : 'Analyze'}
                                    </button>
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
                                  {item.textContent
                                    ? item.textContent.slice(0, 140)
                                    : item.fileName}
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

                                  {(item.imageUrl || item.fileDataUrl || item.textContent) && (
                                    <button
                                      type="button"
                                      onClick={() => handleDownloadLibraryItem(item)}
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
                                    onClick={() => void onDeleteItem(item.itemId)}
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
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
