import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Presentation,
  Share2,
} from 'lucide-react';
import {
  downloadGeneratedDocument,
  getSavedDeviceFileInfo,
  openGeneratedDocument,
  shareGeneratedDocument,
} from '../services/documents/documentDownloadService';
import {
  getGeneratedDocumentUnitLabel,
  type GeneratedDocumentArtifact,
} from '../services/documents/documentTypes';
import DocumentPreviewModal from './DocumentPreviewModal';

interface GeneratedDocumentCardProps {
  artifact: GeneratedDocumentArtifact;
  authToken?: string | null;
  userUid?: string | null;
  language?: string;
}

function getFormatMeta(format: GeneratedDocumentArtifact['format']) {
  switch (format) {
    case 'pdf':
      return {
        label: 'PDF',
        tile: 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25',
        icon: <FileText size={18} />,
      };
    case 'docx':
      return {
        label: 'DOCX',
        tile: 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/25',
        icon: <FileText size={18} />,
      };
    case 'pptx':
      return {
        label: 'PPTX',
        tile: 'bg-orange-500/12 text-orange-600 dark:text-orange-400 border-orange-500/25',
        icon: <Presentation size={18} />,
      };
    case 'xlsx':
      return {
        label: 'XLSX',
        tile: 'bg-emerald-500/12 text-emerald-700 dark:text-[#00FF88] border-emerald-500/25',
        icon: <FileSpreadsheet size={18} />,
      };
    case 'md':
      return {
        label: 'MD',
        tile: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/25',
        icon: <FileCode2 size={18} />,
      };
    default:
      return {
        label: 'TXT',
        tile: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-400/25',
        icon: <FileText size={18} />,
      };
  }
}

export default function GeneratedDocumentCard({
  artifact,
  authToken,
  userUid,
  language = 'en',
}: GeneratedDocumentCardProps) {
  const [isDownloading, setIsDownloading] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState<'idle' | 'done' | 'error'>('idle');
  const [savedLocation, setSavedLocation] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const isNative = Capacitor.isNativePlatform();
  const meta = getFormatMeta(artifact.format);
  const isRw = language === 'rw';
  const count = artifact.pageOrSlideOrSheetCount ?? artifact.validation?.pageOrSlideOrSheetCount;
  const isValidated = artifact.validation?.valid === true;

  useEffect(() => {
    const info = getSavedDeviceFileInfo(artifact.id);
    if (info?.location) {
      setSavedLocation(info.location);
    } else {
      setSavedLocation(null);
    }
  }, [artifact.id]);

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setErrorText(null);
    setStatusNotice(null);
    const result = await downloadGeneratedDocument(artifact, authToken, userUid);
    setIsDownloading(false);
    if (result.success) {
      setDownloadStatus('done');
      if (result.location) {
        setSavedLocation(result.location);
        setStatusNotice(
          isRw
            ? `Yabitswe muri: ${result.location}`
            : `Saved to ${result.location}`
        );
      }
      window.setTimeout(() => setDownloadStatus('idle'), 2600);
    } else {
      setDownloadStatus('error');
      setErrorText(result.error || (isRw ? 'Ntibyakunze kubika dosiye.' : 'Download failed.'));
    }
  };

  const handleOpen = async () => {
    if (isOpening) return;
    setIsOpening(true);
    setErrorText(null);
    setStatusNotice(null);
    const result = await openGeneratedDocument(artifact, authToken, userUid, () => setShowPreview(true));
    setIsOpening(false);
    if (!result.success) {
      setErrorText(result.error || (isRw ? 'Ntibyakunze gufungura dosiye.' : 'Could not open file.'));
    }
  };

  const handleShare = async () => {
    if (isSharing) return;
    setIsSharing(true);
    setErrorText(null);
    setStatusNotice(null);
    const result = await shareGeneratedDocument(artifact, authToken, userUid);
    setIsSharing(false);
    if (result.success) {
      if (result.message) {
        setStatusNotice(result.message);
      }
    } else {
      setErrorText(result.error || (isRw ? 'Ntibyakunze gusangiza dosiye.' : 'Could not share file.'));
    }
  };

  return (
    <>
      <div className="mt-2.5 max-w-md rounded-2xl border border-gray-200 dark:border-[#2a323a] bg-white dark:bg-[#14191e] shadow-xs overflow-hidden text-left transition-colors hover:border-gray-300 dark:hover:border-[#37424c]">
        {/* File Header */}
        <button
          type="button"
          onClick={() => setShowPreview(true)}
          className="w-full px-3.5 pt-3 pb-2.5 flex items-center gap-3 text-left cursor-pointer group focus:outline-none"
          title={isRw ? 'Fungura dosiye' : `Preview ${artifact.fileName}`}
        >
          <div
            className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-transform group-hover:scale-[1.03] ${meta.tile}`}
          >
            {meta.icon}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-gray-900 dark:text-[#e9edef] truncate group-hover:text-[#075E54] dark:group-hover:text-[#00c49a] transition-colors">
              {artifact.fileName}
            </p>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-gray-500 dark:text-[#8d9ca6] tabular-nums">
              <span className="font-semibold text-gray-600 dark:text-[#b4c0c8]">{meta.label}</span>
              <span>·</span>
              <span>{artifact.sizeLabel}</span>
              {count ? (
                <>
                  <span>·</span>
                  <span>
                    {count} {getGeneratedDocumentUnitLabel(artifact.format, count)}
                  </span>
                </>
              ) : null}
              <span>·</span>
              {isValidated ? (
                <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700 dark:text-[#00FF88]">
                  <CheckCircle2 size={11} />
                  <span>{isRw ? 'Yagenzuwe' : 'Validated'}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 font-medium text-amber-600 dark:text-amber-400">
                  <AlertCircle size={11} />
                  <span>{isRw ? 'Isuzumwe' : 'Check file'}</span>
                </span>
              )}
            </div>
          </div>
        </button>

        {/* Action Bar */}
        <div className="px-3 py-2 border-t border-gray-100 dark:border-[#222930] bg-gray-50/70 dark:bg-[#101519]/70 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowPreview(true)}
              aria-label={`Preview ${artifact.fileName}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border border-gray-200 dark:border-[#303942] bg-white hover:bg-gray-100 dark:bg-[#1b2228] dark:hover:bg-[#232c34] text-gray-700 dark:text-[#d5dce0] transition-colors cursor-pointer"
            >
              <Eye size={13} />
              <span>{isRw ? 'Reba' : 'Preview'}</span>
            </button>

            {isNative && (
              <button
                type="button"
                disabled={isOpening}
                onClick={() => void handleOpen()}
                aria-label={`Open ${artifact.fileName}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border border-gray-200 dark:border-[#303942] bg-white hover:bg-gray-100 dark:bg-[#1b2228] dark:hover:bg-[#232c34] disabled:opacity-60 text-gray-700 dark:text-[#d5dce0] transition-colors cursor-pointer"
              >
                {isOpening ? <Loader2 size={13} className="animate-spin" /> : <ExternalLink size={13} />}
                <span>{isRw ? 'Fungura' : 'Open'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={isSharing}
              onClick={() => void handleShare()}
              aria-label={`Share ${artifact.fileName}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border border-gray-200 dark:border-[#303942] bg-white hover:bg-gray-100 dark:bg-[#1b2228] dark:hover:bg-[#232c34] disabled:opacity-60 text-gray-700 dark:text-[#d5dce0] transition-colors cursor-pointer"
            >
              {isSharing ? <Loader2 size={13} className="animate-spin" /> : <Share2 size={13} />}
              <span>{isRw ? 'Sangiza' : 'Share'}</span>
            </button>
          </div>

          <button
            type="button"
            disabled={isDownloading}
            onClick={() => void handleDownload()}
            aria-label={`Download ${artifact.fileName}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-semibold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#00c49a] disabled:opacity-60 text-white transition-colors cursor-pointer"
          >
            {isDownloading ? (
              <Loader2 size={13} className="animate-spin" />
            ) : downloadStatus === 'done' ? (
              <CheckCircle2 size={13} />
            ) : (
              <Download size={13} />
            )}
            <span>
              {isDownloading
                ? isRw ? 'Kubika...' : 'Saving...'
                : downloadStatus === 'done'
                  ? isRw ? 'Byabitswe' : 'Saved'
                  : isRw ? 'Bika' : 'Download'}
            </span>
          </button>
        </div>

        {(statusNotice || (isNative && savedLocation && !errorText)) && (
          <div className="px-3.5 py-1.5 text-[11px] text-emerald-800 dark:text-[#86efac] bg-emerald-50/70 dark:bg-emerald-950/25 border-t border-emerald-200/60 dark:border-emerald-900/35 truncate">
            {statusNotice || (isRw ? `Iri kuri telefoni: ${savedLocation}` : `Saved on device: ${savedLocation}`)}
          </div>
        )}

        {errorText && (
          <div className="px-3.5 py-2 text-[11px] text-red-600 dark:text-red-400 bg-red-50/80 dark:bg-red-950/30 border-t border-red-200/70 dark:border-red-900/40">
            {errorText}
          </div>
        )}
      </div>

      <DocumentPreviewModal
        isOpen={showPreview}
        artifact={artifact}
        authToken={authToken}
        userUid={userUid}
        language={language}
        onClose={() => setShowPreview(false)}
      />
    </>
  );
}
