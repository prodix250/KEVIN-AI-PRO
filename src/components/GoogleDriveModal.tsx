import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  FileCode,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { AttachmentItem } from '../services/geminiService';
import type { GoogleDriveRemoteFile } from '../services/libraryService';
import {
  prepareGoogleDriveFileAttachment,
  useGoogleCloudLibraryIntegration,
} from '../services/libraryService';

interface GoogleDriveModalProps {
  isOpen: boolean;
  onClose: () => void;
  cloudIntegration: ReturnType<typeof useGoogleCloudLibraryIntegration>;
  onAttachFile: (attachment: AttachmentItem, file: GoogleDriveRemoteFile) => void;
  onAnalyzeFile: (attachment: AttachmentItem, file: GoogleDriveRemoteFile) => void;
  onAnalyzeFolder?: (folderName: string, files: GoogleDriveRemoteFile[]) => void;
  onToast: (message: string) => void;
}

export default function GoogleDriveModal({
  isOpen,
  onClose,
  cloudIntegration,
  onAttachFile,
  onAnalyzeFile,
  onAnalyzeFolder,
  onToast,
}: GoogleDriveModalProps) {
  const [driveSearch, setDriveSearch] = useState('');
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const [busyMode, setBusyMode] = useState<'attach' | 'analyze' | null>(null);

  // Auto-refresh files when opening if already connected with a valid token
  useEffect(() => {
    if (!isOpen) return;
    if (
      cloudIntegration.driveToken &&
      cloudIntegration.driveFiles.length === 0 &&
      !cloudIntegration.isConnectingDrive &&
      !cloudIntegration.driveNeedsReauth
    ) {
      void cloudIntegration.refreshGoogleDrive(driveSearch);
    }
  }, [
    isOpen,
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

  const hasActiveSession = Boolean(cloudIntegration.driveToken) && !cloudIntegration.driveNeedsReauth;

  const handlePickFile = async (file: GoogleDriveRemoteFile, mode: 'attach' | 'analyze') => {
    if (busyFileId) return;
    if (!cloudIntegration.driveToken) {
      await cloudIntegration.connectGoogleDrive(undefined, { forcePopup: true });
      return;
    }

    setBusyFileId(file.id);
    setBusyMode(mode);
    try {
      const attachment = await prepareGoogleDriveFileAttachment(cloudIntegration.driveToken, file);
      if (mode === 'analyze') {
        onAnalyzeFile(attachment, file);
      } else {
        onAttachFile(attachment, file);
      }
      onClose();
    } catch (err: any) {
      if (err?.message === 'DRIVE_TOKEN_EXPIRED') {
        onToast('Google Drive session expired. Please reconnect your Google account.');
        await cloudIntegration.connectGoogleDrive(undefined, { forcePopup: true });
      } else {
        onToast(err instanceof Error ? err.message : `Unable to open "${file.name}" from Google Drive.`);
      }
    } finally {
      setBusyFileId(null);
      setBusyMode(null);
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
            className="w-full max-w-3xl h-[88vh] max-h-[780px] bg-[#fbfbfb] dark:bg-[#111b21] border border-gray-200 dark:border-[#2a3942] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 sm:px-6 py-4 border-b border-gray-200 dark:border-[#222e35] flex items-center justify-between gap-3 bg-white dark:bg-[#202c33]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-gray-100 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] flex items-center justify-center shrink-0 shadow-xs">
                  <svg viewBox="0 0 87.3 78" className="w-6 h-6" aria-hidden="true">
                    <path fill="#0066da" d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" />
                    <path fill="#00ac47" d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0-1.2 4.5h27.5z" />
                    <path fill="#ea4335" d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" />
                    <path fill="#00832d" d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" />
                    <path fill="#2684fc" d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" />
                    <path fill="#ffba00" d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" />
                  </svg>
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white truncate">
                    Google Drive
                  </h2>
                  <p className="text-xs text-gray-500 dark:text-[#8696a0] truncate">
                    {hasActiveSession
                      ? cloudIntegration.driveAccountEmail
                        ? `Connected as ${cloudIntegration.driveAccountEmail}`
                        : 'Select files or folders to attach'
                      : 'Connect your Google Drive to attach Docs, Sheets, PDFs & images'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {cloudIntegration.driveToken && (
                  <button
                    type="button"
                    disabled={cloudIntegration.isConnectingDrive}
                    onClick={() => void cloudIntegration.refreshGoogleDrive(driveSearch)}
                    aria-label="Refresh Google Drive"
                    title="Refresh files"
                    className="p-2 rounded-xl text-gray-500 hover:text-[#00a884] hover:bg-gray-100 dark:hover:bg-[#2a3942] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={17} className={cloudIntegration.isConnectingDrive ? 'animate-spin' : ''} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close Google Drive"
                  className="p-2 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#2a3942] transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 scrollbar-thin">
              {/* Google Drive API 403 Disabled Card */}
              {cloudIntegration.driveApiDisabledUrl && (
                <div className="rounded-2xl border-2 border-amber-400 dark:border-amber-600/80 bg-amber-50/90 dark:bg-amber-950/40 p-4 space-y-3 shadow-sm">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                      <AlertTriangle size={20} />
                    </div>
                    <div className="space-y-1 min-w-0 flex-1">
                      <h4 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                        Enable Google Drive API
                      </h4>
                      <p className="text-xs text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                        Google Drive API needs to be enabled in Google Cloud before files can be listed. Open the link below, click Enable, then click Retry.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={cloudIntegration.driveApiDisabledUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                    >
                      <ExternalLink size={14} />
                      <span>Open Google Cloud Console</span>
                    </a>
                    <button
                      type="button"
                      disabled={cloudIntegration.isConnectingDrive}
                      onClick={() => void cloudIntegration.connectGoogleDrive()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#202c33] border border-amber-300 dark:border-amber-700 text-xs font-semibold text-amber-900 dark:text-amber-200 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw size={13} className={cloudIntegration.isConnectingDrive ? 'animate-spin' : ''} />
                      <span>Retry</span>
                    </button>
                  </div>
                </div>
              )}

              {cloudIntegration.cloudStatusMessage && !cloudIntegration.driveApiDisabledUrl && (
                <div className="text-xs rounded-xl px-3.5 py-2.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/40 text-amber-800 dark:text-amber-300">
                  {cloudIntegration.cloudStatusMessage}
                </div>
              )}

              {/* Connect / Sign in View */}
              {(!cloudIntegration.driveToken || cloudIntegration.driveNeedsReauth) && (
                <div className="rounded-2xl border border-gray-200 dark:border-[#2a3942] bg-white dark:bg-[#1a242b] p-6 text-center space-y-4">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 dark:bg-[#005c4b]/30 border border-emerald-200 dark:border-[#00a884]/30 flex items-center justify-center">
                    <HardDrive size={26} className="text-[#075E54] dark:text-[#00FF88]" />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h3 className="text-base font-bold text-gray-900 dark:text-white">
                      {cloudIntegration.driveNeedsReauth
                        ? 'Reconnect Google Drive'
                        : 'Connect Google Drive'}
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0] leading-relaxed">
                      Sign in with your Google account to browse folders and attach Google Docs, Sheets, Slides, PDFs, or images directly to your conversation.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={cloudIntegration.isConnectingDrive}
                      onClick={() => void cloudIntegration.connectGoogleDrive(undefined, { forcePopup: true })}
                      className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl bg-white hover:bg-gray-50 text-gray-800 border border-gray-300 shadow-sm text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {cloudIntegration.isConnectingDrive ? (
                        <Loader2 size={16} className="animate-spin text-[#00a884]" />
                      ) : (
                        <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true">
                          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                        </svg>
                      )}
                      <span>
                        {cloudIntegration.isConnectingDrive
                          ? 'Connecting...'
                          : cloudIntegration.driveNeedsReauth
                            ? 'Reconnect Google Drive'
                            : 'Sign in with Google'}
                      </span>
                    </button>

                    {cloudIntegration.driveAccountEmail && (
                      <button
                        type="button"
                        disabled={cloudIntegration.isConnectingDrive}
                        onClick={() =>
                          void cloudIntegration.connectGoogleDrive(undefined, {
                            forceAccountSelect: true,
                            forcePopup: true,
                          })
                        }
                        className="px-3.5 py-2.5 rounded-xl bg-gray-100 dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] text-xs font-semibold text-gray-700 dark:text-gray-200 hover:border-[#00a884] cursor-pointer"
                      >
                        Switch Google Account
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Connected Drive Browser */}
              {cloudIntegration.driveToken && (
                <div className="space-y-3.5">
                  {/* Account strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 dark:bg-[#005c4b]/20 border border-emerald-200/80 dark:border-[#00a884]/30 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                      <span className="font-semibold text-emerald-900 dark:text-emerald-200 truncate">
                        {cloudIntegration.driveAccountEmail || 'Google Drive Connected'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={cloudIntegration.isConnectingDrive}
                        onClick={() =>
                          void cloudIntegration.connectGoogleDrive(undefined, {
                            forceAccountSelect: true,
                            forcePopup: true,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] text-[11px] font-medium text-gray-700 dark:text-gray-200 hover:border-[#00a884] cursor-pointer"
                      >
                        Switch Account
                      </button>
                      <button
                        type="button"
                        onClick={() => void cloudIntegration.disconnectGoogleDrive()}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        Disconnect
                      </button>
                    </div>
                  </div>

                  {/* Scope tabs + Search */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(
                        [
                          { id: 'root', label: 'My Drive' },
                          { id: 'all', label: 'All Files' },
                          { id: 'shared', label: 'Shared with me' },
                        ] as const
                      ).map((mode) => {
                        const currentRoot = cloudIntegration.driveFolderStack[0]?.id || 'root';
                        const activeMode =
                          currentRoot === mode.id && cloudIntegration.driveFolderStack.length === 1;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            disabled={cloudIntegration.isConnectingDrive}
                            onClick={() => {
                              setDriveSearch('');
                              void cloudIntegration.switchDriveScopeMode(mode.id);
                            }}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                              activeMode
                                ? 'bg-[#075E54] dark:bg-[#00a884] text-white border-transparent'
                                : 'bg-white dark:bg-[#202c33] border-gray-200 dark:border-[#2f3b43] text-gray-700 dark:text-gray-300 hover:border-[#00a884]'
                            }`}
                          >
                            {mode.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex gap-1.5 flex-1">
                      <div className="relative flex-1">
                        <Search
                          size={14}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-[#8696a0]"
                        />
                        <input
                          type="text"
                          value={driveSearch}
                          onChange={(e) => setDriveSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void cloudIntegration.refreshGoogleDrive(driveSearch);
                          }}
                          placeholder="Search PDF, Docs, Sheets, Folders..."
                          className="w-full bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] rounded-xl pl-8 pr-7 py-1.5 text-xs text-gray-900 dark:text-white focus:outline-none focus:border-[#00a884]"
                        />
                        {driveSearch && (
                          <button
                            type="button"
                            onClick={() => {
                              setDriveSearch('');
                              void cloudIntegration.refreshGoogleDrive('');
                            }}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-white cursor-pointer"
                          >
                            <X size={13} />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={cloudIntegration.isConnectingDrive}
                        onClick={() => void cloudIntegration.refreshGoogleDrive(driveSearch)}
                        className="px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-[#202c33] hover:bg-gray-200 dark:hover:bg-[#2a3942] border border-gray-200 dark:border-[#2f3b43] text-xs font-semibold text-gray-700 dark:text-gray-200 cursor-pointer shrink-0"
                      >
                        Search
                      </button>
                    </div>
                  </div>

                  {/* Breadcrumb bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-[#1a242b] border border-gray-200/80 dark:border-[#2a3942]">
                    <div className="flex flex-wrap items-center gap-1 text-xs min-w-0">
                      {cloudIntegration.driveFolderStack.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            void cloudIntegration.navigateDriveFolder(
                              cloudIntegration.driveFolderStack.length - 2
                            )
                          }
                          className="mr-1 p-1 rounded-lg text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#202c33] cursor-pointer"
                          title="Go back"
                        >
                          <ArrowLeft size={14} />
                        </button>
                      )}
                      {cloudIntegration.driveFolderStack.map((crumb, idx) => {
                        const isLast = idx === cloudIntegration.driveFolderStack.length - 1;
                        return (
                          <React.Fragment key={crumb.id}>
                            {idx > 0 && <ChevronRight size={12} className="text-gray-400 shrink-0" />}
                            <button
                              type="button"
                              disabled={isLast}
                              onClick={() => void cloudIntegration.navigateDriveFolder(idx)}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs transition-colors ${
                                isLast
                                  ? 'font-bold text-gray-900 dark:text-white bg-gray-100 dark:bg-[#202c33]'
                                  : 'text-gray-500 dark:text-[#8696a0] hover:text-[#00a884] cursor-pointer'
                              }`}
                            >
                              {idx === 0 ? (
                                <HardDrive size={12} className="text-emerald-500 shrink-0" />
                              ) : (
                                <Folder size={12} className="text-amber-500 shrink-0" />
                              )}
                              <span className="truncate max-w-[140px]">{crumb.name}</span>
                            </button>
                          </React.Fragment>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] text-gray-500 dark:text-[#8696a0]">
                        {driveFolders.length} folders · {driveFilesOnly.length} files
                      </span>
                      {cloudIntegration.driveFiles.length > 0 && onAnalyzeFolder && (
                        <button
                          type="button"
                          onClick={() => {
                            onAnalyzeFolder(
                              cloudIntegration.currentDriveFolder.name,
                              cloudIntegration.driveFiles
                            );
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00a884] hover:bg-[#075E54] text-white text-[11px] font-semibold cursor-pointer shadow-2xs transition-colors"
                        >
                          <Sparkles size={11} />
                          <span>Analyze Folder</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Loading state */}
                  {cloudIntegration.isConnectingDrive && cloudIntegration.driveFiles.length === 0 && (
                    <div className="py-12 flex flex-col items-center justify-center text-gray-500 dark:text-[#8696a0] gap-2">
                      <Loader2 size={24} className="animate-spin text-[#00a884]" />
                      <span className="text-xs">Loading Google Drive files...</span>
                    </div>
                  )}

                  {/* Folders Grid */}
                  {driveFolders.length > 0 && (
                    <div className="space-y-1.5">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-[#8696a0] flex items-center gap-1.5">
                        <Folder size={13} className="text-amber-500" />
                        <span>Folders ({driveFolders.length})</span>
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {driveFolders.map((folder) => (
                          <button
                            key={folder.id}
                            type="button"
                            onClick={() => void cloudIntegration.openDriveFolder(folder)}
                            className="p-2.5 rounded-xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] hover:border-[#00a884] transition-all flex items-center gap-2.5 text-left cursor-pointer group"
                          >
                            <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                              <FolderOpen size={16} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-gray-900 dark:text-white truncate group-hover:text-[#00a884]">
                                {folder.name}
                              </p>
                              <p className="text-[10px] text-gray-400 dark:text-[#8696a0]">
                                Open folder
                              </p>
                            </div>
                            <ChevronRight size={14} className="text-gray-400 group-hover:text-[#00a884] shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Files List */}
                  {driveFilesOnly.length > 0 && (
                    <div className="space-y-1.5">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-[#8696a0] flex items-center gap-1.5">
                        <FileText size={13} className="text-emerald-500" />
                        <span>Files ({driveFilesOnly.length})</span>
                      </h4>
                      <div className="space-y-2">
                        {driveFilesOnly.map((file) => {
                          const isBusy = busyFileId === file.id;
                          const lowerName = file.name.toLowerCase();
                          const isPdf =
                            file.mimeType === 'application/pdf' ||
                            lowerName.endsWith('.pdf');
                          const isDoc =
                            file.mimeType === 'application/vnd.google-apps.document' ||
                            /\.(docx?|docm|dotx|odt|rtf|epub)$/i.test(lowerName);
                          const isSheet =
                            file.mimeType === 'application/vnd.google-apps.spreadsheet' ||
                            /\.(xlsx?|xlsm|xlsb|ods|csv|tsv)$/i.test(lowerName);
                          const isSlide =
                            file.mimeType === 'application/vnd.google-apps.presentation' ||
                            /\.(pptx?|pptm|ppsx|odp)$/i.test(lowerName);
                          const isImg =
                            file.mimeType.startsWith('image/') ||
                            file.mimeType === 'application/vnd.google-apps.drawing' ||
                            /\.(png|jpe?g|webp|gif|bmp|heic|heif|svg)$/i.test(lowerName);
                          const isCode =
                            file.mimeType.includes('colaboratory') ||
                            file.mimeType === 'application/vnd.google-apps.script' ||
                            /\.(ipynb|sql|py|js|jsx|ts|tsx|json|html?|css|scss|md|cs|java|cpp|c|h|php|rb|go|rs|kt|swift|dart|sh|xml|ya?ml|toml)$/i.test(
                              lowerName
                            );

                          return (
                            <div
                              key={file.id}
                              className="p-2.5 sm:p-3 rounded-xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] hover:border-[#00a884]/70 transition-all flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5"
                            >
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <div
                                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                    isPdf
                                      ? 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400'
                                      : isDoc
                                        ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400'
                                        : isSheet
                                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                                          : isSlide
                                            ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400'
                                            : isImg
                                              ? 'bg-purple-50 text-purple-600 dark:bg-purple-950/40 dark:text-purple-400'
                                              : 'bg-gray-100 text-gray-600 dark:bg-[#2a3942] dark:text-gray-300'
                                  }`}
                                >
                                  {isSheet ? (
                                    <FileSpreadsheet size={17} />
                                  ) : isImg ? (
                                    <ImageIcon size={17} />
                                  ) : isCode ? (
                                    <FileCode size={17} />
                                  ) : (
                                    <FileText size={17} />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p
                                    className="text-xs sm:text-sm font-semibold text-gray-900 dark:text-white truncate"
                                    title={file.name}
                                  >
                                    {file.name}
                                  </p>
                                  <p className="text-[11px] text-gray-500 dark:text-[#8696a0] truncate">
                                    {file.sizeLabel}
                                    {file.modifiedTime
                                      ? ` · ${new Date(file.modifiedTime).toLocaleDateString()}`
                                      : ''}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                                <button
                                  type="button"
                                  disabled={Boolean(busyFileId)}
                                  onClick={() => void handlePickFile(file, 'attach')}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-[#111b21] dark:hover:bg-[#2a3942] border border-gray-200 dark:border-[#2f3b43] text-xs font-semibold text-gray-800 dark:text-white cursor-pointer disabled:opacity-50 transition-colors"
                                >
                                  {isBusy && busyMode === 'attach' ? (
                                    <Loader2 size={12} className="animate-spin text-[#00a884]" />
                                  ) : (
                                    <Paperclip size={12} className="text-[#00a884]" />
                                  )}
                                  <span>{isBusy && busyMode === 'attach' ? 'Attaching...' : 'Attach'}</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={Boolean(busyFileId)}
                                  onClick={() => void handlePickFile(file, 'analyze')}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#00a884] hover:bg-[#075E54] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shadow-2xs transition-colors"
                                >
                                  {isBusy && busyMode === 'analyze' ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    <Sparkles size={12} />
                                  )}
                                  <span>{isBusy && busyMode === 'analyze' ? 'Reading...' : 'Ask AI'}</span>
                                </button>

                                {file.webViewLink && (
                                  <a
                                    href={file.webViewLink}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#2a3942]"
                                    title="Open in Google Drive"
                                  >
                                    <ExternalLink size={14} />
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Empty Folder State */}
                  {driveFolders.length === 0 &&
                    driveFilesOnly.length === 0 &&
                    !cloudIntegration.isConnectingDrive && (
                      <div className="py-10 text-center space-y-3 text-gray-500 dark:text-[#8696a0]">
                        <FolderOpen size={30} className="mx-auto text-gray-300 dark:text-gray-600" />
                        <div className="space-y-1">
                          <p className="text-xs font-semibold">No files found in this view.</p>
                          <p className="text-[11px] text-gray-400">
                            Try switching to All Files or refreshing your Drive list.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setDriveSearch('');
                              void cloudIntegration.switchDriveScopeMode('all');
                            }}
                            className="px-3.5 py-1.5 rounded-xl bg-[#00a884] hover:bg-[#075E54] text-white text-xs font-semibold cursor-pointer"
                          >
                            View All Files
                          </button>
                          <button
                            type="button"
                            onClick={() => void cloudIntegration.refreshGoogleDrive(driveSearch)}
                            className="px-3.5 py-1.5 rounded-xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] text-xs font-semibold text-gray-700 dark:text-gray-200 hover:border-[#00a884] cursor-pointer"
                          >
                            Refresh
                          </button>
                        </div>
                      </div>
                    )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
