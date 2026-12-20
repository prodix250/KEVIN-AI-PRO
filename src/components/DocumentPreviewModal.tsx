import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Capacitor } from '@capacitor/core';
import { motion, AnimatePresence } from 'motion/react';
import * as pdfjsLib from 'pdfjs-dist';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Maximize2,
  Presentation,
  RefreshCw,
  Share2,
  StickyNote,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  downloadGeneratedDocument,
  fetchGeneratedDocumentBytes,
  openGeneratedDocument,
  shareGeneratedDocument,
} from '../services/documents/documentDownloadService';
import {
  parseDocxBytesForPreview,
  parsePptxBytesForPreview,
  parseTxtBytesForPreview,
  parseXlsxBytesForPreview,
  type DocxPreviewBlock,
  type DocxPreviewData,
  type PptxPreviewData,
  type TxtPreviewData,
  type XlsxPreviewData,
} from '../services/documents/documentPreviewParser';
import {
  getGeneratedDocumentUnitLabel,
  type GeneratedDocumentArtifact,
} from '../services/documents/documentTypes';

function resolvePdfWorkerSrc(): string {
  if (typeof window === 'undefined') return '';
  const base = import.meta.env.BASE_URL || './';
  if (base === './' || base === '.') {
    return `${window.location.origin}/pdf.worker.min.mjs`;
  }
  return new URL('pdf.worker.min.mjs', new URL(base, window.location.href)).href;
}

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = resolvePdfWorkerSrc();
}

interface DocumentPreviewModalProps {
  isOpen: boolean;
  artifact: GeneratedDocumentArtifact;
  authToken?: string | null;
  userUid?: string | null;
  language?: string;
  onClose: () => void;
}

function getFormatAccent(format: GeneratedDocumentArtifact['format']) {
  switch (format) {
    case 'pdf':
      return {
        label: 'PDF',
        tile: 'bg-red-500/12 text-red-600 dark:text-red-400 border-red-500/25',
        icon: <FileText size={16} />,
      };
    case 'docx':
      return {
        label: 'DOCX',
        tile: 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/25',
        icon: <FileText size={16} />,
      };
    case 'pptx':
      return {
        label: 'PPTX',
        tile: 'bg-orange-500/12 text-orange-600 dark:text-orange-400 border-orange-500/25',
        icon: <Presentation size={16} />,
      };
    case 'xlsx':
      return {
        label: 'XLSX',
        tile: 'bg-emerald-500/12 text-emerald-700 dark:text-[#00FF88] border-emerald-500/25',
        icon: <FileSpreadsheet size={16} />,
      };
    case 'md':
      return {
        label: 'MD',
        tile: 'bg-violet-500/12 text-violet-700 dark:text-violet-300 border-violet-500/25',
        icon: <FileCode2 size={16} />,
      };
    default:
      return {
        label: 'TXT',
        tile: 'bg-slate-500/12 text-slate-700 dark:text-slate-300 border-slate-400/25',
        icon: <FileText size={16} />,
      };
  }
}

function renderSafeMarkdownInline(text: string) {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx} className="font-semibold text-gray-950 dark:text-white">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={idx} className="px-1 py-0.5 rounded bg-gray-100 dark:bg-white/10 font-mono text-[0.88em]">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return <span key={idx}>{part}</span>;
  });
}

function SafeMarkdownPreview({ markdown }: { markdown: string }) {
  const lines = String(markdown || '').split(/\r?\n/);
  const nodes: ReactElement[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      nodes.push(<hr key={`hr-${i}`} className="border-gray-200 dark:border-[#2a3138] my-3" />);
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      if (level === 1) {
        nodes.push(
          <h1 key={`h1-${i}`} className="text-[1.45em] font-bold text-gray-950 dark:text-white border-b border-gray-200 dark:border-[#2a3138] pb-1.5 mt-2">
            {renderSafeMarkdownInline(text)}
          </h1>
        );
      } else if (level === 2) {
        nodes.push(
          <h2 key={`h2-${i}`} className="text-[1.2em] font-semibold text-gray-900 dark:text-[#e9edef] mt-4">
            {renderSafeMarkdownInline(text)}
          </h2>
        );
      } else {
        nodes.push(
          <h3 key={`h3-${i}`} className="text-[1.06em] font-semibold text-gray-800 dark:text-[#d5dce0] mt-3">
            {renderSafeMarkdownInline(text)}
          </h3>
        );
      }
      i += 1;
      continue;
    }

    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
      const parseRow = (rowLine: string) =>
        rowLine
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim().replace(/\\\|/g, '|'));
      const headers = parseRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      nodes.push(
        <div key={`tbl-${i}`} className="overflow-x-auto my-3">
          <table className="w-full border-collapse border border-gray-300 dark:border-[#2f3842] text-[0.9em]">
            <thead className="bg-gray-100 dark:bg-[#1d242b]">
              <tr>
                {headers.map((h, hIdx) => (
                  <th key={hIdx} className="border border-gray-300 dark:border-[#2f3842] px-2.5 py-1.5 text-left font-semibold">
                    {renderSafeMarkdownInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, rIdx) => (
                <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-gray-50/60 dark:bg-white/[0.02]' : ''}>
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="border border-gray-300 dark:border-[#2f3842] px-2.5 py-1.5 align-top">
                      {renderSafeMarkdownInline(r[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      nodes.push(
        <blockquote key={`bq-${i}`} className="border-l-4 border-[#075E54] dark:border-[#00a884] bg-emerald-50/50 dark:bg-emerald-950/20 px-3.5 py-2 my-2 rounded-r-lg text-gray-800 dark:text-[#d5dce0]">
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx}>{renderSafeMarkdownInline(ql)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      nodes.push(
        <ul key={`ul-${i}`} className="list-disc pl-5 space-y-1 text-gray-800 dark:text-[#d5dce0]">
          {items.map((item, idx) => (
            <li key={idx}>{renderSafeMarkdownInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      nodes.push(
        <ol key={`ol-${i}`} className="list-decimal pl-5 space-y-1 text-gray-800 dark:text-[#d5dce0]">
          {items.map((item, idx) => (
            <li key={idx}>{renderSafeMarkdownInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    nodes.push(
      <p key={`p-${i}`} className="text-gray-800 dark:text-[#d5dce0] leading-relaxed">
        {renderSafeMarkdownInline(trimmed)}
      </p>
    );
    i += 1;
  }

  return <div className="space-y-2.5">{nodes}</div>;
}

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.5;
const ZOOM_STEP = 0.15;

export default function DocumentPreviewModal({
  isOpen,
  artifact,
  authToken,
  userUid,
  language = 'en',
  onClose,
}: DocumentPreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isExpired, setIsExpired] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [docxData, setDocxData] = useState<DocxPreviewData | null>(null);
  const [pptxData, setPptxData] = useState<PptxPreviewData | null>(null);
  const [xlsxData, setXlsxData] = useState<XlsxPreviewData | null>(null);
  const [txtData, setTxtData] = useState<TxtPreviewData | null>(null);

  const [currentIndex, setCurrentIndex] = useState(1); // 1-based page/slide/sheet
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1);
  const [showSpeakerNotes, setShowSpeakerNotes] = useState(false);
  const [pdfRenderError, setPdfRenderError] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [downloadState, setDownloadState] = useState<'idle' | 'done' | 'error'>('idle');
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [showRawMarkdown, setShowRawMarkdown] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pdfRenderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const loadedPdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const pdfLoadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);

  const isNative = Capacitor.isNativePlatform();
  const isRw = language === 'rw';
  const accent = getFormatAccent(artifact.format);

  const totalItems = useMemo(() => {
    if (artifact.format === 'pdf') return pdfDoc?.numPages || 0;
    if (artifact.format === 'docx') return docxData?.pages.length || 0;
    if (artifact.format === 'pptx') return pptxData?.slides.length || 0;
    if (artifact.format === 'xlsx') return xlsxData?.sheets.length || 0;
    return txtData ? 1 : 0;
  }, [artifact.format, pdfDoc, docxData, pptxData, xlsxData, txtData]);

  const displayedCount =
    totalItems > 0
      ? totalItems
      : artifact.pageOrSlideOrSheetCount ?? artifact.validation?.pageOrSlideOrSheetCount;

  useEffect(() => {
    setPageInput(String(currentIndex));
  }, [currentIndex]);

  // Clean up & fetch actual generated bytes whenever modal opens
  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setLoading(true);
    setFetchError(null);
    setIsExpired(false);
    setPdfRenderError(null);
    setDocxData(null);
    setPptxData(null);
    setXlsxData(null);
    setTxtData(null);
    setCurrentIndex(1);
    setZoom(1);
    setShowSpeakerNotes(false);

    if (pdfLoadingTaskRef.current) {
      void pdfLoadingTaskRef.current.destroy().catch(() => undefined);
      pdfLoadingTaskRef.current = null;
    }
    if (loadedPdfDocRef.current) {
      loadedPdfDocRef.current = null;
      setPdfDoc(null);
    }

    const load = async () => {
      const fetched = await fetchGeneratedDocumentBytes(artifact, authToken, userUid, 'preview');
      if (cancelled) return;

      if (fetched.ok === false) {
        setFetchError(fetched.error);
        setIsExpired(Boolean(fetched.expired));
        setLoading(false);
        return;
      }

      try {
        if (artifact.format === 'pdf') {
          const loadingTask = pdfjsLib.getDocument({ data: fetched.bytes });
          pdfLoadingTaskRef.current = loadingTask;
          const doc = await loadingTask.promise;
          if (cancelled) {
            void loadingTask.destroy().catch(() => undefined);
            if (pdfLoadingTaskRef.current === loadingTask) pdfLoadingTaskRef.current = null;
            return;
          }
          loadedPdfDocRef.current = doc;
          setPdfDoc(doc);
        } else if (artifact.format === 'docx') {
          const parsed = await parseDocxBytesForPreview(fetched.bytes);
          if (cancelled) return;
          setDocxData(parsed);
        } else if (artifact.format === 'pptx') {
          const parsed = await parsePptxBytesForPreview(fetched.bytes);
          if (cancelled) return;
          setPptxData(parsed);
        } else if (artifact.format === 'xlsx') {
          const parsed = parseXlsxBytesForPreview(fetched.bytes);
          if (cancelled) return;
          setXlsxData(parsed);
        } else {
          const parsed = parseTxtBytesForPreview(fetched.bytes);
          if (cancelled) return;
          setTxtData(parsed);
        }
      } catch (parseErr) {
        if (cancelled) return;
        setFetchError(
          parseErr instanceof Error
            ? `Unable to render preview: ${parseErr.message}`
            : 'Unable to render this document preview.'
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (pdfRenderTaskRef.current) {
        try {
          pdfRenderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        pdfRenderTaskRef.current = null;
      }
      if (pdfLoadingTaskRef.current) {
        void pdfLoadingTaskRef.current.destroy().catch(() => undefined);
        pdfLoadingTaskRef.current = null;
      }
      loadedPdfDocRef.current = null;
    };
  }, [isOpen, artifact, authToken, userUid, reloadNonce]);

  // Render active PDF page onto HiDPI canvas
  useEffect(() => {
    if (!isOpen || artifact.format !== 'pdf' || !pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    setPdfRenderError(null);

    const renderPage = async () => {
      if (pdfRenderTaskRef.current) {
        try {
          pdfRenderTaskRef.current.cancel();
        } catch {
          // ignore
        }
        pdfRenderTaskRef.current = null;
      }

      try {
        const safePageNum = Math.min(Math.max(1, currentIndex), pdfDoc.numPages);
        const page = await pdfDoc.getPage(safePageNum);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const containerWidth = scrollContainerRef.current?.clientWidth || 720;
        const targetWidth = Math.max(280, Math.min(containerWidth - 40, 860));
        const fitScale = targetWidth / baseViewport.width;
        const cssScale = fitScale * zoom;
        const viewport = page.getViewport({ scale: cssScale });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        const task = page.render({
          canvasContext: ctx,
          viewport,
          canvas,
        });
        pdfRenderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        const name = (err as { name?: string })?.name;
        if (name === 'RenderingCancelledException' || cancelled) return;
        setPdfRenderError(err instanceof Error ? err.message : 'PDF page rendering failed.');
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [isOpen, artifact.format, pdfDoc, currentIndex, zoom]);

  const handleZoomOut = useCallback(() => {
    setZoom((z) => Math.max(ZOOM_MIN, Math.round((z - ZOOM_STEP) * 100) / 100));
  }, []);

  const handleZoomIn = useCallback(() => {
    setZoom((z) => Math.min(ZOOM_MAX, Math.round((z + ZOOM_STEP) * 100) / 100));
  }, []);

  const handleResetZoom = useCallback(() => {
    setZoom(1);
  }, []);

  const handlePrev = useCallback(() => {
    setCurrentIndex((idx) => Math.max(1, idx - 1));
  }, []);

  const handleNext = useCallback(() => {
    setCurrentIndex((idx) => (totalItems > 0 ? Math.min(totalItems, idx + 1) : idx));
  }, [totalItems]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (isInput) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNext();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === '-') {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === '0') {
        e.preventDefault();
        handleResetZoom();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, handlePrev, handleNext, handleZoomIn, handleZoomOut, handleResetZoom]);

  const handlePageInputCommit = () => {
    const parsed = Number.parseInt(pageInput, 10);
    if (Number.isFinite(parsed) && totalItems > 0) {
      setCurrentIndex(Math.min(Math.max(1, parsed), totalItems));
    } else {
      setPageInput(String(currentIndex));
    }
  };

  const handleDownload = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setDownloadError(null);
    setDownloadNotice(null);
    const result = await downloadGeneratedDocument(artifact, authToken, userUid);
    setIsDownloading(false);
    if (result.success) {
      setDownloadState('done');
      if (result.location) {
        setDownloadNotice(isRw ? `Yabitswe muri: ${result.location}` : `Saved to ${result.location}`);
      }
      window.setTimeout(() => setDownloadState('idle'), 2400);
    } else {
      setDownloadState('error');
      setDownloadError(result.error || 'Download failed.');
    }
  };

  const handleOpenExternal = async () => {
    if (isOpening) return;
    setIsOpening(true);
    setDownloadError(null);
    const result = await openGeneratedDocument(artifact, authToken, userUid);
    setIsOpening(false);
    if (!result.success) {
      setDownloadError(result.error || 'Could not open file on this device.');
    }
  };

  const handleShare = async () => {
    if (isSharing) return;
    setIsSharing(true);
    setDownloadError(null);
    setDownloadNotice(null);
    const result = await shareGeneratedDocument(artifact, authToken, userUid);
    setIsSharing(false);
    if (result.success) {
      if (result.message) setDownloadNotice(result.message);
    } else {
      setDownloadError(result.error || 'Could not share file.');
    }
  };

  const activeDocxPage: DocxPreviewBlock[] =
    docxData && docxData.pages.length > 0
      ? docxData.pages[Math.min(currentIndex - 1, docxData.pages.length - 1)]
      : [];

  const activeSlide =
    pptxData && pptxData.slides.length > 0
      ? pptxData.slides[Math.min(currentIndex - 1, pptxData.slides.length - 1)]
      : null;

  const activeSheet =
    xlsxData && xlsxData.sheets.length > 0
      ? xlsxData.sheets[Math.min(currentIndex - 1, xlsxData.sheets.length - 1)]
      : null;

  const hasLivePreview =
    Boolean(pdfDoc) || Boolean(docxData) || Boolean(pptxData) || Boolean(xlsxData) || Boolean(txtData);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${artifact.fileName}`}
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 8 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl h-[92vh] sm:h-[88vh] bg-white dark:bg-[#101417] border border-gray-200 dark:border-[#262d34] rounded-2xl shadow-2xl flex flex-col overflow-hidden text-left"
          >
            {/* Primary Header */}
            <div className="px-3.5 sm:px-5 py-3 border-b border-gray-200 dark:border-[#232a31] bg-white dark:bg-[#14191e] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${accent.tile}`}>
                  {accent.icon}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-gray-900 dark:text-[#e9edef] truncate">
                      {artifact.fileName}
                    </h2>
                    {artifact.validation?.valid && (
                      <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-[#00FF88] shrink-0">
                        <CheckCircle2 size={10} />
                        {isRw ? 'Yagenzuwe' : 'Validated'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-[#8696a0] tabular-nums truncate">
                    {accent.label} · {artifact.sizeLabel}
                    {displayedCount
                      ? ` · ${displayedCount} ${getGeneratedDocumentUnitLabel(artifact.format, displayedCount)}`
                      : ''}
                    {docxData ? ` · ${docxData.wordCount.toLocaleString()} words` : ''}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {isNative && (
                  <button
                    type="button"
                    disabled={isOpening}
                    onClick={() => void handleOpenExternal()}
                    aria-label="Open in viewer app"
                    title={isRw ? 'Fungura muri app' : 'Open in viewer app'}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-gray-200 dark:border-[#303942] bg-gray-50 hover:bg-gray-100 dark:bg-[#1b2228] dark:hover:bg-[#232c34] disabled:opacity-60 text-gray-700 dark:text-[#d5dce0] transition-colors cursor-pointer"
                  >
                    {isOpening ? <Loader2 size={13} className="animate-spin" /> : <ExternalLink size={13} />}
                    <span className="hidden md:inline">{isRw ? 'Fungura' : 'Open'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSharing}
                  onClick={() => void handleShare()}
                  aria-label="Share document"
                  title={isRw ? 'Sangiza dosiye' : 'Share document'}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-gray-200 dark:border-[#303942] bg-gray-50 hover:bg-gray-100 dark:bg-[#1b2228] dark:hover:bg-[#232c34] disabled:opacity-60 text-gray-700 dark:text-[#d5dce0] transition-colors cursor-pointer"
                >
                  {isSharing ? <Loader2 size={13} className="animate-spin" /> : <Share2 size={13} />}
                  <span className="hidden md:inline">{isRw ? 'Sangiza' : 'Share'}</span>
                </button>
                <button
                  type="button"
                  disabled={isDownloading}
                  onClick={() => void handleDownload()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#00c49a] disabled:opacity-60 text-white transition-colors cursor-pointer"
                >
                  {isDownloading ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : downloadState === 'done' ? (
                    <CheckCircle2 size={13} />
                  ) : (
                    <Download size={13} />
                  )}
                  <span className="hidden sm:inline">
                    {isDownloading
                      ? isRw ? 'Gupakurura...' : 'Downloading...'
                      : downloadState === 'done'
                        ? isRw ? 'Byabitswe!' : 'Downloaded'
                        : 'Download'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close preview"
                  className="p-2 rounded-lg text-gray-500 hover:text-gray-800 dark:text-[#9aa7b0] dark:hover:text-[#e9edef] hover:bg-gray-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {downloadNotice && (
              <div className="px-4 py-2 text-xs text-emerald-800 dark:text-[#86efac] bg-emerald-50 dark:bg-emerald-950/30 border-b border-emerald-200 dark:border-emerald-900/40 shrink-0 flex items-center justify-between gap-2">
                <span className="truncate">{downloadNotice}</span>
                <button
                  type="button"
                  onClick={() => setDownloadNotice(null)}
                  className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {downloadError && (
              <div className="px-4 py-2 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/35 border-b border-red-200 dark:border-red-900/40 shrink-0 flex items-center justify-between gap-2">
                <span>{downloadError}</span>
                <button
                  type="button"
                  onClick={() => setDownloadError(null)}
                  className="text-red-500 hover:text-red-700 cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {/* Viewer Toolbar (navigation, zoom, sheet tabs, speaker notes) */}
            {hasLivePreview && !loading && (
              <div className="px-3 sm:px-5 py-2 border-b border-gray-200 dark:border-[#232a31] bg-gray-50/90 dark:bg-[#171c22] flex flex-wrap items-center justify-between gap-2 shrink-0">
                {/* Left: Page / Slide navigation OR Spreadsheet tabs */}
                {artifact.format === 'xlsx' && xlsxData ? (
                  <div className="flex items-center gap-1 overflow-x-auto max-w-full sm:max-w-[60%] py-0.5">
                    {xlsxData.sheets.map((sheet, idx) => {
                      const active = currentIndex === idx + 1;
                      return (
                        <button
                          key={sheet.name}
                          type="button"
                          onClick={() => setCurrentIndex(idx + 1)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#075E54] text-white dark:bg-[#00a884]'
                              : 'text-gray-600 dark:text-[#aeb8c0] hover:bg-gray-200/80 dark:hover:bg-white/5'
                          }`}
                        >
                          {sheet.name}
                        </button>
                      );
                    })}
                  </div>
                ) : totalItems > 1 ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={currentIndex <= 1}
                      onClick={handlePrev}
                      aria-label="Previous page"
                      className="p-1.5 rounded-lg text-gray-600 dark:text-[#cbd5e1] hover:bg-gray-200/80 dark:hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <div className="flex items-center gap-1 text-xs text-gray-700 dark:text-[#d1d7db] tabular-nums">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={pageInput}
                        onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ''))}
                        onBlur={handlePageInputCommit}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handlePageInputCommit();
                        }}
                        aria-label="Current page number"
                        className="w-10 text-center py-0.5 rounded-md border border-gray-300 dark:border-[#303942] bg-white dark:bg-[#101417] text-xs font-medium focus:outline-none focus:ring-1 focus:ring-[#00a884]"
                      />
                      <span className="text-gray-500 dark:text-[#8696a0]">/ {totalItems}</span>
                    </div>
                    <button
                      type="button"
                      disabled={currentIndex >= totalItems}
                      onClick={handleNext}
                      aria-label="Next page"
                      className="p-1.5 rounded-lg text-gray-600 dark:text-[#cbd5e1] hover:bg-gray-200/80 dark:hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-gray-500 dark:text-[#8696a0] tabular-nums">
                    {txtData
                      ? `${txtData.lines.length} lines`
                      : `1 ${getGeneratedDocumentUnitLabel(artifact.format, 1)}`}
                  </span>
                )}

                {/* Right: Optional Notes + Zoom Controls */}
                <div className="flex items-center gap-1 sm:gap-1.5 ml-auto">
                  {artifact.format === 'md' && txtData && (
                    <button
                      type="button"
                      onClick={() => setShowRawMarkdown((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium mr-1 transition-colors cursor-pointer ${
                        showRawMarkdown
                          ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-500/30'
                          : 'text-gray-600 dark:text-[#aeb8c0] hover:bg-gray-200/70 dark:hover:bg-white/5 border border-transparent'
                      }`}
                    >
                      <FileCode2 size={12} />
                      <span>{showRawMarkdown ? 'Rendered' : 'Raw'}</span>
                    </button>
                  )}

                  {artifact.format === 'pptx' && activeSlide?.speakerNotes && (
                    <button
                      type="button"
                      onClick={() => setShowSpeakerNotes((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium mr-1 transition-colors cursor-pointer ${
                        showSpeakerNotes
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                          : 'text-gray-600 dark:text-[#aeb8c0] hover:bg-gray-200/70 dark:hover:bg-white/5 border border-transparent'
                      }`}
                    >
                      <StickyNote size={12} />
                      <span className="hidden sm:inline">Notes</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={zoom <= ZOOM_MIN}
                    onClick={handleZoomOut}
                    aria-label="Zoom out"
                    className="p-1.5 rounded-lg text-gray-600 dark:text-[#cbd5e1] hover:bg-gray-200/80 dark:hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ZoomOut size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={handleResetZoom}
                    title="Reset zoom to 100%"
                    className="min-w-[46px] px-1.5 py-1 rounded-md text-[11px] font-medium text-gray-700 dark:text-[#d1d7db] hover:bg-gray-200/80 dark:hover:bg-white/10 tabular-nums cursor-pointer"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    disabled={zoom >= ZOOM_MAX}
                    onClick={handleZoomIn}
                    aria-label="Zoom in"
                    className="p-1.5 rounded-lg text-gray-600 dark:text-[#cbd5e1] hover:bg-gray-200/80 dark:hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ZoomIn size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={handleResetZoom}
                    title="Fit to view"
                    aria-label="Fit to view"
                    className="p-1.5 rounded-lg text-gray-600 dark:text-[#cbd5e1] hover:bg-gray-200/80 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <Maximize2 size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Main Viewport */}
            <div
              ref={scrollContainerRef}
              className="flex-1 overflow-auto bg-[#e9edf1] dark:bg-[#0b0e11] p-3 sm:p-6 flex flex-col items-center"
            >
              {loading && (
                <div className="my-auto flex flex-col items-center justify-center gap-3 text-gray-500 dark:text-[#8696a0]">
                  <Loader2 size={26} className="animate-spin text-[#075E54] dark:text-[#00a884]" />
                  <p className="text-xs font-medium">
                    {isRw ? 'Gufungura dosiye...' : 'Loading document preview...'}
                  </p>
                </div>
              )}

              {!loading && fetchError && (
                <div className="my-auto w-full max-w-lg rounded-2xl bg-white dark:bg-[#151a1f] border border-gray-200 dark:border-[#2a3138] p-5 shadow-sm space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-amber-500/12 border border-amber-500/25 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
                      <AlertTriangle size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-[#e9edef]">
                        {isExpired
                          ? isRw ? 'Iyi dosiye ntabwo yabonetse mu bubiko' : 'Stored file unavailable'
                          : isRw ? 'Ntibyakunze gufungura dosiye' : 'Could not load document preview'}
                      </h3>
                      <p className="mt-1 text-xs text-gray-600 dark:text-[#9fb0ba] leading-relaxed">
                        {fetchError}
                      </p>
                    </div>
                  </div>

                  {artifact.previewSummary && (
                    <div className="rounded-xl bg-gray-50 dark:bg-[#101417] border border-gray-200/80 dark:border-[#232a31] p-3.5 space-y-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500 dark:text-[#8696a0]">
                        {isRw ? 'Incamake yabitswe' : 'Saved summary'}
                      </p>
                      <p className="text-xs text-gray-700 dark:text-[#cbd5e1] leading-relaxed">
                        {artifact.previewSummary}
                      </p>
                      {artifact.outline && artifact.outline.length > 0 && (
                        <ul className="pt-1 space-y-1 text-xs text-gray-600 dark:text-[#aeb8c0] list-disc list-inside">
                          {artifact.outline.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {!isExpired && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => setReloadNonce((n) => n + 1)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-300 dark:border-[#323a42] text-gray-700 dark:text-[#d1d7db] hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer"
                      >
                        <RefreshCw size={13} />
                        <span>{isRw ? 'Ongera ugerageze' : 'Retry'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* PDF Canvas Renderer */}
              {!loading && !fetchError && artifact.format === 'pdf' && pdfDoc && (
                <div className="flex flex-col items-center gap-3 my-auto">
                  {pdfRenderError ? (
                    <div className="rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                      {pdfRenderError}
                    </div>
                  ) : (
                    <div className="bg-white rounded-md shadow-xl overflow-hidden border border-gray-300/70 dark:border-white/10">
                      <canvas ref={canvasRef} className="block" />
                    </div>
                  )}
                </div>
              )}

              {/* DOCX Paper Renderer */}
              {!loading && !fetchError && artifact.format === 'docx' && docxData && (
                <div
                  className="w-full max-w-[780px] bg-white text-gray-900 rounded-md shadow-xl border border-gray-200/80 px-6 sm:px-12 py-8 sm:py-10 origin-top transition-transform"
                  style={{ fontSize: `${Math.round(14 * zoom)}px` }}
                >
                  {activeDocxPage.length === 0 ? (
                    <p className="text-sm text-gray-500">This document page has no readable text.</p>
                  ) : (
                    <div className="space-y-3 leading-relaxed">
                      {activeDocxPage.map((block, bIdx) => {
                        const renderRuns = (runs: DocxPreviewBlock extends never ? never : Array<{ text: string; bold?: boolean; italic?: boolean }>) =>
                          runs.map((run, rIdx) => {
                            if (run.bold && run.italic) {
                              return (
                                <strong key={rIdx} className="italic">
                                  {run.text}
                                </strong>
                              );
                            }
                            if (run.bold) return <strong key={rIdx}>{run.text}</strong>;
                            if (run.italic) return <em key={rIdx}>{run.text}</em>;
                            return <span key={rIdx}>{run.text}</span>;
                          });

                        if (block.type === 'heading') {
                          if (block.level === 1) {
                            return (
                              <h1
                                key={bIdx}
                                className="font-bold text-gray-950 border-b border-gray-200 pb-1.5 pt-2"
                                style={{ fontSize: '1.5em' }}
                              >
                                {renderRuns(block.runs)}
                              </h1>
                            );
                          }
                          if (block.level === 2) {
                            return (
                              <h2 key={bIdx} className="font-semibold text-gray-900 pt-2" style={{ fontSize: '1.22em' }}>
                                {renderRuns(block.runs)}
                              </h2>
                            );
                          }
                          return (
                            <h3 key={bIdx} className="font-semibold text-gray-800 pt-1" style={{ fontSize: '1.08em' }}>
                              {renderRuns(block.runs)}
                            </h3>
                          );
                        }

                        if (block.type === 'bullet') {
                          return (
                            <div key={bIdx} className="flex items-start gap-2.5 pl-2">
                              <span className="mt-2 w-1.5 h-1.5 rounded-full bg-gray-600 shrink-0" />
                              <p className="whitespace-pre-wrap text-gray-800">{renderRuns(block.runs)}</p>
                            </div>
                          );
                        }

                        if (block.type === 'table') {
                          return (
                            <div key={bIdx} className="overflow-x-auto my-3">
                              <table className="w-full border-collapse border border-gray-300 text-[0.9em]">
                                <tbody>
                                  {block.rows.map((row, rIdx) => (
                                    <tr key={rIdx} className={rIdx === 0 ? 'bg-gray-100 font-semibold' : ''}>
                                      {row.map((cell, cIdx) => (
                                        <td
                                          key={cIdx}
                                          className="border border-gray-300 px-2.5 py-1.5 align-top whitespace-pre-wrap"
                                        >
                                          {cell}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          );
                        }

                        return (
                          <p key={bIdx} className="whitespace-pre-wrap text-gray-800">
                            {renderRuns(block.runs)}
                          </p>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* PPTX Slide Stage Renderer */}
              {!loading && !fetchError && artifact.format === 'pptx' && activeSlide && (
                <div className="w-full flex flex-col items-center gap-4 my-auto">
                  <div
                    className="w-full max-w-[820px] aspect-[16/9] bg-white text-gray-900 rounded-xl shadow-2xl border border-gray-200/80 p-6 sm:p-10 flex flex-col overflow-auto relative"
                    style={{ fontSize: `${Math.round(14 * zoom)}px` }}
                  >
                    <div className="absolute top-3.5 right-4 text-[11px] font-medium text-gray-400 tabular-nums">
                      {activeSlide.slideNumber} / {pptxData!.slides.length}
                    </div>
                    <h2
                      className="font-bold text-gray-950 pr-12 pb-3 mb-4 border-b-2 border-[#075E54]"
                      style={{ fontSize: '1.55em' }}
                    >
                      {activeSlide.title}
                    </h2>
                    <div className="space-y-2.5 flex-1">
                      {activeSlide.bodyLines.map((line, lIdx) => (
                        <div key={lIdx} className="flex items-start gap-2.5">
                          <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#075E54] shrink-0" />
                          <p className="text-gray-800 leading-snug">{line}</p>
                        </div>
                      ))}
                      {activeSlide.tables.map((table, tIdx) => (
                        <div key={tIdx} className="overflow-x-auto pt-2">
                          <table className="w-full border-collapse border border-gray-300 text-[0.85em]">
                            <tbody>
                              {table.map((row, rIdx) => (
                                <tr key={rIdx} className={rIdx === 0 ? 'bg-gray-100 font-semibold' : ''}>
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx} className="border border-gray-300 px-2 py-1">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  </div>

                  {showSpeakerNotes && activeSlide.speakerNotes && (
                    <div className="w-full max-w-[820px] rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
                      <p className="font-semibold mb-1">Speaker Notes</p>
                      <p className="whitespace-pre-wrap leading-relaxed">{activeSlide.speakerNotes}</p>
                    </div>
                  )}

                  {pptxData && pptxData.slides.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1">
                      {pptxData.slides.map((s) => (
                        <button
                          key={s.slideNumber}
                          type="button"
                          onClick={() => setCurrentIndex(s.slideNumber)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium tabular-nums shrink-0 transition-colors cursor-pointer ${
                            currentIndex === s.slideNumber
                              ? 'bg-[#075E54] text-white dark:bg-[#00a884]'
                              : 'bg-white/80 dark:bg-[#1a2127] text-gray-600 dark:text-[#aeb8c0] border border-gray-200 dark:border-[#2a3138] hover:bg-white dark:hover:bg-[#222b33]'
                          }`}
                        >
                          {s.slideNumber}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* XLSX Spreadsheet Renderer */}
              {!loading && !fetchError && artifact.format === 'xlsx' && activeSheet && (
                <div className="w-full max-w-full bg-white dark:bg-[#14191e] rounded-xl shadow-lg border border-gray-300/80 dark:border-[#2a3138] overflow-hidden flex flex-col">
                  <div className="overflow-auto max-h-[68vh]">
                    <table
                      className="w-full border-collapse text-left tabular-nums"
                      style={{ fontSize: `${Math.round(12.5 * zoom)}px` }}
                    >
                      <thead className="sticky top-0 z-10">
                        <tr className="bg-gray-100 dark:bg-[#1d242b] text-gray-500 dark:text-[#8696a0]">
                          <th className="sticky left-0 z-20 w-10 border-b border-r border-gray-300 dark:border-[#2c343d] bg-gray-100 dark:bg-[#1d242b] px-2 py-1 text-center text-[10px] font-medium" />
                          {activeSheet.headers.map((_, cIdx) => (
                            <th
                              key={cIdx}
                              className="border-b border-r border-gray-300 dark:border-[#2c343d] px-2.5 py-1 text-center text-[10px] font-medium"
                            >
                              {XLSX.utils.encode_col(cIdx)}
                            </th>
                          ))}
                        </tr>
                        <tr className="bg-emerald-50/80 dark:bg-[#075E54]/25 text-gray-900 dark:text-[#e9edef]">
                          <th className="sticky left-0 z-20 border-b border-r border-gray-300 dark:border-[#2c343d] bg-gray-100 dark:bg-[#1d242b] px-2 py-1.5 text-center text-[10px] font-medium text-gray-500 dark:text-[#8696a0]">
                            1
                          </th>
                          {activeSheet.headers.map((h, cIdx) => (
                            <th
                              key={cIdx}
                              className="border-b border-r border-gray-300 dark:border-[#2c343d] px-3 py-1.5 font-semibold whitespace-nowrap"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activeSheet.rows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx % 2 === 1
                                ? 'bg-gray-50/70 dark:bg-white/[0.02]'
                                : 'bg-white dark:bg-transparent'
                            }
                          >
                            <td className="sticky left-0 border-b border-r border-gray-200 dark:border-[#252c34] bg-gray-100 dark:bg-[#1a2026] px-2 py-1.5 text-center text-[10px] text-gray-500 dark:text-[#8696a0]">
                              {rIdx + 2}
                            </td>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="border-b border-r border-gray-200 dark:border-[#252c34] px-3 py-1.5 text-gray-800 dark:text-[#d1d7db] whitespace-nowrap"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {(activeSheet.totalRows > activeSheet.rows.length + 1 || activeSheet.totalCols > activeSheet.headers.length) && (
                    <div className="px-3.5 py-2 text-[11px] text-gray-500 dark:text-[#8696a0] bg-gray-50 dark:bg-[#171c22] border-t border-gray-200 dark:border-[#262d34]">
                      Showing {activeSheet.rows.length + 1} of {activeSheet.totalRows} rows and {activeSheet.headers.length} of {activeSheet.totalCols} columns. Download the XLSX file to inspect everything.
                    </div>
                  )}
                </div>
              )}

              {/* Markdown Renderer */}
              {!loading && !fetchError && artifact.format === 'md' && txtData && (
                <div
                  className="w-full max-w-[780px] bg-white dark:bg-[#14191e] text-gray-900 dark:text-[#e9edef] rounded-xl shadow-xl border border-gray-200/80 dark:border-[#2a3138] p-6 sm:p-10"
                  style={{ fontSize: `${Math.round(14 * zoom)}px` }}
                >
                  {showRawMarkdown ? (
                    <pre className="whitespace-pre-wrap font-mono leading-relaxed break-words text-[0.92em]">
                      {txtData.text}
                    </pre>
                  ) : (
                    <SafeMarkdownPreview markdown={txtData.text} />
                  )}
                </div>
              )}

              {/* TXT Renderer */}
              {!loading && !fetchError && artifact.format === 'txt' && txtData && (
                <div
                  className="w-full max-w-[780px] bg-white dark:bg-[#14191e] text-gray-900 dark:text-[#e9edef] rounded-xl shadow-xl border border-gray-200/80 dark:border-[#2a3138] p-6 sm:p-8"
                  style={{ fontSize: `${Math.round(13.5 * zoom)}px` }}
                >
                  <pre className="whitespace-pre-wrap font-mono leading-relaxed break-words">
                    {txtData.text}
                  </pre>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
