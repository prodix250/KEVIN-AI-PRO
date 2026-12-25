import { memo, useEffect, useMemo, useRef, useState, Children, isValidElement, cloneElement } from 'react';
import { createPortal } from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import {
  Copy,
  Check,
  Terminal,
  Sparkles,
  Download,
  ExternalLink,
  Loader2,
  Info,
  Maximize2,
  Images,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { parseVisualRefTitle } from '../services/visualAnswerService';
import {
  extractInlineImageMarkers,
  fetchInlineImageCandidates,
  getCachedInlineImagesSync,
  isSafeInlineImageUrl,
  isSafeWikimediaUrl,
  parseInlineImgTitle,
  preprocessInlineImageMarkdown,
  shortenQueryToCoreNouns,
  type ResolvedInlineImage,
} from '../services/inlineImageService';

interface GroundingSource {
  title?: string;
  url?: string;
  domain?: string;
  publisherName?: string;
}

const WRAPPER_SOURCE_HOSTS = new Set([
  'news.google.com',
  'vertexaisearch.cloud.google.com',
  'grounding.googleapis.com',
  'google.com',
  'www.google.com'
]);

const TITLE_PUBLISHER_DOMAINS: Array<[RegExp, string, string]> = [
  [/\bfx\s*street\b|\bfxstreet\b/i, 'fxstreet.com', 'FXStreet'],
  [/\bforex\s*live\b|\bforexlive\b/i, 'forexlive.com', 'ForexLive'],
  [/\bdaily\s*fx\b|\bdailyfx\b/i, 'dailyfx.com', 'DailyFX'],
  [/\bbusiness\s*standard\b/i, 'business-standard.com', 'Business Standard'],
  [/\bustr\b/i, 'ustr.gov', 'USTR'],
  [/\bthe\s*verge\b/i, 'theverge.com', 'The Verge'],
  [/\bars\s*technica\b|\barstechnica\b/i, 'arstechnica.com', 'Ars Technica'],
  [/\bcnbc\b/i, 'cnbc.com', 'CNBC'],
  [/\bbloomberg\b/i, 'bloomberg.com', 'Bloomberg'],
  [/\breuters\b/i, 'reuters.com', 'Reuters'],
  [/\btechcrunch\b/i, 'techcrunch.com', 'TechCrunch'],
  [/\bventurebeat\b/i, 'venturebeat.com', 'VentureBeat'],
  [/\b(?:mit\s+)?technology\s*review\b/i, 'technologyreview.com', 'MIT Tech Review'],
  [/\bvariety\b/i, 'variety.com', 'Variety'],
  [/\bigihe\b/i, 'igihe.com', 'IGIHE'],
  [/\binyarwanda\b/i, 'inyarwanda.com', 'InyaRwanda'],
  [/\bkigali\s*today\b|\bkigalitoday\b/i, 'kigalitoday.com', 'Kigali Today'],
  [/\bsupersport\b/i, 'supersport.com', 'SuperSport'],
  [/\bespn(?:\s*fc)?\b/i, 'espn.co.uk', 'ESPN'],
  [/\bbbc(?:\s*sport|\s*news)?\b/i, 'bbc.com', 'BBC'],
  [/\bcnn\b/i, 'cnn.com', 'CNN'],
  [/\bassociated\s*press\b|\bap\s*news\b/i, 'apnews.com', 'AP News'],
  [/\bal\s*jazeera\b/i, 'aljazeera.com', 'Al Jazeera'],
  [/\bai\s*weekly\b/i, 'aiweekly.co', 'AI Weekly'],
  [/\bthe\s*hacker\s*news\b/i, 'thehackernews.com', 'The Hacker News'],
  [/\bsocradar\b/i, 'socradar.io', 'SOCRadar'],
];

const getCleanDomain = (url?: string, explicitDomain?: string, title?: string): string => {
  if (explicitDomain) {
    const clean = explicitDomain.replace(/^www\./i, '').toLowerCase();
    if (clean && !WRAPPER_SOURCE_HOSTS.has(clean)) return clean;
  }
  if (url) {
    try {
      const parsed = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
      if (parsed && !WRAPPER_SOURCE_HOSTS.has(parsed)) return parsed;
    } catch {}
  }
  if (title) {
    const domainInTitle = title.match(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)+)\b/i)?.[1]?.replace(/^www\./i, '').toLowerCase();
    if (domainInTitle && !WRAPPER_SOURCE_HOSTS.has(domainInTitle)) {
      return domainInTitle;
    }
    for (const [pattern, inferredDomain] of TITLE_PUBLISHER_DOMAINS) {
      if (pattern.test(title)) return inferredDomain;
    }
  }
  return 'web';
};

const getPublisherDisplayName = (domain: string, title?: string, publisherName?: string): string => {
  if (publisherName && !publisherName.includes('.') && publisherName.trim().toLowerCase() !== 'source') {
    return publisherName.trim();
  }
  if (domain && domain !== 'web') {
    for (const [pattern, mappedDomain, label] of TITLE_PUBLISHER_DOMAINS) {
      if (domain === mappedDomain || domain.endsWith(`.${mappedDomain}`) || pattern.test(domain)) {
        return label;
      }
    }
    const parts = domain.split('.');
    const main = parts.length > 1 ? parts[parts.length - 2] : parts[0];
    return main.charAt(0).toUpperCase() + main.slice(1);
  }
  if (title) {
    for (const [pattern, , label] of TITLE_PUBLISHER_DOMAINS) {
      if (pattern.test(title)) return label;
    }
    const prefixMatch = title.match(/^([^:(—–-]{2,36}?)\s*(?:\(\d{4}-\d{2}-\d{2}\)|:|\s+—\s+)/);
    if (prefixMatch?.[1]) {
      const candidate = prefixMatch[1].trim();
      if (candidate && candidate.toLowerCase() !== 'news source' && candidate.toLowerCase() !== 'source') {
        return candidate;
      }
    }
  }
  return 'Web';
};

const getSourceFaviconUrl = (domain: string): string => {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
};

const extractText = (nodes: any): string => {
  if (typeof nodes === 'string') return nodes;
  if (Array.isArray(nodes)) return nodes.map(extractText).join('');
  if (nodes && (nodes as any).props && (nodes as any).props.children) return extractText((nodes as any).props.children);
  return '';
};

const cleanTextContent = (text: string): string => {
  return text
    .replace(/\s*\[Source:[^\]]+\]/gi, '')
    .replace(/\s*\[{1,2}src:\s*[\d,\s]+\]{1,2}/gi, '')
    .replace(/\s*\[\[IMG:[^\]]*\]\]/gi, '');
};

const cleanChildren = (nodes: any): any => {
  if (typeof nodes === 'string') {
    return cleanTextContent(nodes);
  }
  if (Array.isArray(nodes)) {
    return nodes.map(cleanChildren);
  }
  if (isValidElement(nodes)) {
    const props = (nodes as any).props;
    if (props && props.children) {
      return cloneElement(nodes, {}, cleanChildren(props.children));
    }
  }
  return nodes;
};

const MarkdownImage = ({ src, alt }: { src?: string; alt?: string }) => {
  const [error, setError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);

  if (!src) return null;

  const resolvedSrc = src;

  const handleOpenPreview = () => {
    window.dispatchEvent(new CustomEvent('preview-image', { detail: { src: resolvedSrc } }));
  };

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      const sourceImage = new Image();
      sourceImage.crossOrigin = "anonymous";
      sourceImage.src = resolvedSrc;
      await new Promise<void>((resolve, reject) => {
        sourceImage.onload = () => resolve();
        sourceImage.onerror = () => reject(new Error('Unable to load image for download'));
      });

      const canvas = document.createElement('canvas');
      canvas.width = sourceImage.naturalWidth;
      canvas.height = sourceImage.naturalHeight;
      const context = canvas.getContext('2d');
      if (!context || canvas.width === 0 || canvas.height === 0) {
        throw new Error('Unable to prepare image canvas');
      }

      context.drawImage(sourceImage, 0, 0, canvas.width, canvas.height);

      const scale = Math.max(1, Math.min(canvas.width, canvas.height) / 512);
      const fontSize = Math.round(24 * scale);
      const horizontalPadding = 12 * scale;
      const verticalPadding = 8 * scale;
      const rightMargin = 24 * scale;
      const bottomMargin = 24 * scale;
      const radius = 8 * scale;
      context.font = `700 ${fontSize}px Arial, sans-serif`;
      const whiteText = 'IZI ';
      const orangeText = 'AI';
      const badgeWidth = context.measureText(whiteText).width
        + context.measureText(orangeText).width
        + horizontalPadding * 2;
      const badgeHeight = fontSize + verticalPadding * 2;
      const badgeX = canvas.width - badgeWidth - rightMargin;
      const badgeY = canvas.height - badgeHeight - bottomMargin;

      context.beginPath();
      context.roundRect(badgeX, badgeY, badgeWidth, badgeHeight, radius);
      context.fillStyle = 'rgba(0, 0, 0, 0.6)';
      context.fill();
      context.textBaseline = 'middle';
      const textY = badgeY + badgeHeight / 2;
      const textX = badgeX + horizontalPadding;
      context.fillStyle = '#FFFFFF';
      context.fillText(whiteText, textX, textY);
      context.fillStyle = '#FF7A00';
      context.fillText(orangeText, textX + context.measureText(whiteText).width, textY);

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error('Unable to encode watermarked image'));
        }, 'image/png');
      });
      const downloadUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `kevin-ai-${Date.now()}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(downloadUrl);
      window.dispatchEvent(new CustomEvent('show-toast', {
        detail: { message: '✨ Ifoto yabitswe!' }
      }));
    } catch (err) {
      console.error('Download error:', err);
      window.dispatchEvent(new CustomEvent('show-toast', {
        detail: { message: 'Ntibyashobotse kubika ifoto' }
      }));
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="my-2 rounded-xl overflow-hidden border border-gray-200 dark:border-[#2f3b43] bg-black/5 dark:bg-black/40 shadow-xs max-w-[260px] sm:max-w-[300px] group">
      <div className="relative overflow-hidden cursor-pointer" onClick={handleOpenPreview}>
        {error ? (
          <div className="w-full h-36 bg-gray-100 dark:bg-[#182229] flex flex-col items-center justify-center gap-2 p-4 text-center">
            <span className="text-2xl">🖼️</span>
            <p className="text-xs text-gray-500 dark:text-gray-400">Ntibyashobotse gufungura ifoto</p>
            <a 
              href={resolvedSrc} 
              target="_blank" 
              rel="noopener noreferrer" 
              className="text-xs text-[#25D366] hover:underline flex items-center gap-1 font-medium"
              onClick={(e) => e.stopPropagation()}
            >
              Fungura ahandi <ExternalLink size={12} />
            </a>
          </div>
        ) : (
          <>
            {isLoading && (
              <div className="absolute inset-0 z-10 flex items-center justify-center bg-gray-100/80 dark:bg-[#182229]/80">
                <Loader2 size={24} className="animate-spin text-[#FF7A00]" />
              </div>
            )}
            <img
              src={resolvedSrc}
              alt={alt || "Generated Image"}
              className="w-full max-h-56 sm:max-h-64 object-cover transition-transform duration-200 group-hover:scale-[1.01] block bg-gray-100 dark:bg-[#182229]"
              onLoad={() => setIsLoading(false)}
              onError={() => {
                setIsLoading(false);
                setError(true);
              }}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
            />
          </>
        )}
        
        <div className="absolute bottom-2.5 right-2.5 px-2.5 py-0.5 rounded-md bg-black text-white text-[10px] font-semibold flex items-center gap-1 shadow-md border border-white/20 select-none pointer-events-none z-20">
          <span className="w-1.5 h-1.5 rounded-full bg-[#FF6600]"></span>
          <span className="text-white tracking-wide">IZI</span>
          <span className="text-[#FF7A00] font-black tracking-wider">AI</span>
        </div>

        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
          <button
            type="button"
            onClick={handleDownload}
            disabled={isDownloading}
            className="px-3 py-1.5 rounded-full bg-black/80 hover:bg-black text-white shadow-md backdrop-blur-xs transition-all hover:scale-105 cursor-pointer flex items-center gap-1.5 text-xs font-medium border border-white/10"
            title="Download Image (with Izi AI Watermark)"
          >
            {isDownloading ? (
              <Loader2 size={13} className="animate-spin text-[#FF6600]" />
            ) : (
              <Download size={13} className="text-[#FF6600]" />
            )}
            <span className="text-[11px] font-semibold">Bika ifoto</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenPreview();
            }}
            className="p-2 rounded-full bg-black/80 hover:bg-black text-white shadow-md backdrop-blur-xs transition-all hover:scale-105 cursor-pointer flex items-center gap-1 text-xs border border-white/10"
            title="Reba Nini (Fullscreen)"
          >
            <ExternalLink size={13} />
          </button>
        </div>
      </div>
    </div>
  );
};

const ReferenceVisualImage = ({
  src,
  alt,
  meta,
}: {
  src: string;
  alt?: string;
  meta: { sourceTitle: string; sourcePageUrl: string; previewUrl: string };
}) => {
  const [activeSrc, setActiveSrc] = useState(src);
  const [error, setError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    setActiveSrc(src);
    setError(false);
    setIsLoading(true);
  }, [src]);

  if (error || !/^https:\/\//i.test(activeSrc)) return null;

  const enlargedUrl = meta.previewUrl || activeSrc;
  const captionText = String(alt || meta.sourceTitle || '').trim();

  const handleOpenPreview = () => {
    window.dispatchEvent(new CustomEvent('preview-image', { detail: { src: enlargedUrl } }));
  };

  return (
    <figure className="my-3 w-full max-w-full sm:max-w-[440px] rounded-xl overflow-hidden border border-gray-200/90 dark:border-[#2f3b43] bg-white dark:bg-[#1a242b] shadow-xs group">
      <div
        role="button"
        tabIndex={0}
        onClick={handleOpenPreview}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleOpenPreview();
          }
        }}
        aria-label={`Preview image: ${captionText}`}
        className="relative w-full bg-white cursor-pointer overflow-hidden flex items-center justify-center min-h-[140px]"
      >
        {isLoading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-gray-100/90 dark:bg-[#1f2c34]/90">
            <Loader2 size={20} className="animate-spin text-[#00a884]" />
          </div>
        )}
        <img
          src={activeSrc}
          alt={captionText || 'Reference diagram'}
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setIsLoading(false)}
          onError={() => {
            console.warn('[InlineIMG] ReferenceVisualImage load error:', { activeSrc, previewUrl: meta.previewUrl });
            if (
              meta.previewUrl &&
              /^https:\/\//i.test(meta.previewUrl) &&
              activeSrc !== meta.previewUrl
            ) {
              setActiveSrc(meta.previewUrl);
              setIsLoading(true);
              return;
            }
            setIsLoading(false);
            setError(true);
          }}
          className="w-full max-h-64 sm:max-h-72 object-contain p-1.5 transition-transform duration-200 group-hover:scale-[1.015] block"
        />
        <span className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/55 text-white opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity pointer-events-none shadow-sm">
          <Maximize2 size={13} />
        </span>
      </div>
      {(captionText || meta.sourcePageUrl) && (
        <figcaption className="px-3 py-2 text-[11.5px] leading-snug text-gray-700 dark:text-[#cfd8dc] bg-gray-50/90 dark:bg-[#151e24] border-t border-gray-200/70 dark:border-[#243038] flex items-start justify-between gap-2">
          <span className="break-words flex-1">{captionText}</span>
          {meta.sourcePageUrl && (
            <a
              href={meta.sourcePageUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="shrink-0 inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#075E54] dark:text-[#00FF88] hover:underline whitespace-nowrap pt-0.5"
              title={`Source: ${meta.sourceTitle}`}
            >
              <span>Wikipedia</span>
              <ExternalLink size={10} />
            </a>
          )}
        </figcaption>
      )}
    </figure>
  );
};

interface LightboxGalleryModalProps {
  images: ResolvedInlineImage[];
  initialIndex: number;
  caption: string;
  onClose: () => void;
}

const LightboxGalleryModal = ({
  images,
  initialIndex,
  caption,
  onClose,
}: LightboxGalleryModalProps) => {
  const [currentIndex, setCurrentIndex] = useState(
    Math.max(0, Math.min(initialIndex, images.length - 1))
  );
  const [isZoomed, setIsZoomed] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  const currentImage = images[currentIndex] || images[0];

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
        setIsZoomed(false);
      } else if (e.key === 'ArrowRight') {
        setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));
        setIsZoomed(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [images.length, onClose]);

  if (!currentImage) return null;

  const enlargedSrc =
    isSafeInlineImageUrl(currentImage.previewUrl)
      ? currentImage.previewUrl
      : currentImage.url;

  const currentCaption =
    currentImage.caption || caption || currentImage.title || 'Visual illustration';

  const isCurrentDiagram = (() => {
    const hay = `${currentImage.title || ''} ${currentImage.caption || ''} ${currentImage.url || ''}`.toLowerCase();
    return hay.includes('.svg') || /\b(?:diagram|chart|schema|illustration|anatomy|layers|model|topology|circuit|structure)\b/i.test(hay);
  })();

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const deltaX = e.changedTouches[0].clientX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(deltaX) > 40) {
      if (deltaX > 0) {
        setCurrentIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
      } else {
        setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));
      }
      setIsZoomed(false);
    }
  };

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image gallery lightbox"
      className="fixed inset-0 z-[99999] bg-black/92 backdrop-blur-md flex flex-col justify-between p-3 sm:p-5 select-none animate-in fade-in duration-200"
      onClick={onClose}
    >
      {/* Top action bar */}
      <div
        className="w-full flex items-center justify-between text-white z-20 pb-2 border-b border-white/10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5">
          <span className="px-2.5 py-1 rounded-full bg-white/10 text-xs sm:text-sm font-semibold tracking-wide">
            {currentIndex + 1} / {images.length}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[11px] font-semibold">
            {currentImage.sourceLabel || 'Wikipedia'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsZoomed((prev) => !prev)}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
            title={isZoomed ? 'Zoom Out' : 'Zoom In'}
            aria-label="Toggle zoom"
          >
            {isZoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
          </button>
          <a
            href={enlargedSrc}
            target="_blank"
            rel="noopener noreferrer"
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
            title="Open original image"
            aria-label="Open original"
          >
            <ExternalLink size={18} />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
            title="Close (Esc)"
            aria-label="Close lightbox"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Center image stage */}
      <div
        className="relative flex-1 w-full flex items-center justify-center overflow-hidden my-2"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {images.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCurrentIndex((prev) => (prev > 0 ? prev - 1 : images.length - 1));
              setIsZoomed(false);
            }}
            className="absolute left-2 sm:left-4 z-20 p-2 sm:p-3 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/20 backdrop-blur-xs transition cursor-pointer shadow-lg"
            title="Previous (ArrowLeft)"
            aria-label="Previous image"
          >
            <ChevronLeft size={22} />
          </button>
        )}

        <div
          className={`max-w-[94vw] max-h-[72vh] sm:max-h-[76vh] flex items-center justify-center transition-transform duration-200 ${
            isZoomed ? 'scale-150 cursor-zoom-out' : 'scale-100 cursor-zoom-in'
          }`}
          onClick={(e) => {
            e.stopPropagation();
            setIsZoomed((prev) => !prev);
          }}
        >
          <img
            src={enlargedSrc}
            alt={currentCaption}
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
            className={`max-w-full max-h-[72vh] sm:max-h-[76vh] rounded-xl shadow-2xl object-contain ${
              isCurrentDiagram ? 'bg-white p-3' : ''
            }`}
          />
        </div>

        {images.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCurrentIndex((prev) => (prev < images.length - 1 ? prev + 1 : 0));
              setIsZoomed(false);
            }}
            className="absolute right-2 sm:right-4 z-20 p-2 sm:p-3 rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/20 backdrop-blur-xs transition cursor-pointer shadow-lg"
            title="Next (ArrowRight)"
            aria-label="Next image"
          >
            <ChevronRight size={22} />
          </button>
        )}
      </div>

      {/* Bottom caption & source bar */}
      <div
        className="w-full flex flex-col items-center justify-center text-center text-white/90 pt-2 border-t border-white/10 gap-1.5 z-20"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-xs sm:text-sm font-medium max-w-3xl line-clamp-2 px-2 text-gray-200">
          {currentCaption}
        </p>
        {currentImage.sourcePageUrl && (
          <a
            href={currentImage.sourcePageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:text-emerald-300 hover:underline font-semibold"
          >
            <span>Reba kuri {currentImage.sourceLabel || 'Wikipedia'}</span>
            <ExternalLink size={11} />
          </a>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : null;
};

const InlineResolvedImage = memo(
  ({
    query,
    caption,
    topicContext,
    claimUniqueImages,
  }: {
    query: string;
    caption: string;
    topicContext?: string;
    claimUniqueImages: (markerKey: string, candidates: ResolvedInlineImage[], maxCount?: number) => ResolvedInlineImage[];
  }) => {
    const markerKey = query.trim().toLowerCase();
    const claimRef = useRef(claimUniqueImages);
    claimRef.current = claimUniqueImages;
    const captionRef = useRef(caption);
    captionRef.current = caption;
    const topicContextRef = useRef(topicContext);
    if (topicContext && !topicContextRef.current) {
      topicContextRef.current = topicContext;
    }

    const initialState = useMemo(() => {
      const syncCandidates = getCachedInlineImagesSync(query, caption, topicContextRef.current);
      if (syncCandidates && syncCandidates.length > 0) {
        const picked = claimRef.current(markerKey, syncCandidates, 6);
        const safePicked = picked.filter((p) => isSafeInlineImageUrl(p.url));
        if (safePicked.length > 0) {
          return {
            candidates: syncCandidates,
            resolvedList: safePicked,
            status: 'ready' as const,
          };
        }
      }
      return {
        candidates: [] as ResolvedInlineImage[],
        resolvedList: [] as ResolvedInlineImage[],
        status: 'loading' as const,
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [markerKey]);

    const [candidates, setCandidates] = useState<ResolvedInlineImage[]>(initialState.candidates);
    const [resolvedList, setResolvedList] = useState<ResolvedInlineImage[]>(initialState.resolvedList);
    const [status, setStatus] = useState<'loading' | 'ready' | 'empty'>(initialState.status);
    const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
    const [paintedMap, setPaintedMap] = useState<Record<string, boolean>>({});
    const failedUrlsRef = useRef<Set<string>>(new Set());
    const triedShortFallbackRef = useRef(false);
    const fallbackAttemptsRef = useRef(0);

    useEffect(() => {
      if (initialState.status === 'ready' && initialState.resolvedList.length > 0) {
        return;
      }
      let active = true;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      failedUrlsRef.current.clear();
      triedShortFallbackRef.current = false;
      fallbackAttemptsRef.current = 0;

      fetchInlineImageCandidates(query, captionRef.current, controller?.signal, topicContextRef.current)
        .then((fetched) => {
          if (!active) return;
          if (!fetched || fetched.length === 0) {
            console.warn('[InlineIMG] No candidates found:', { query });
            setStatus('empty');
            return;
          }
          setCandidates(fetched);
          const picked = claimRef.current(markerKey, fetched, 6);
          const safePicked = picked.filter((p) => isSafeInlineImageUrl(p.url));
          if (safePicked.length === 0) {
            console.warn('[InlineIMG] All candidates already used or unsafe:', { query });
            setStatus('empty');
            return;
          }
          console.info('[InlineIMG] gallery resolved:', { query, count: safePicked.length, urls: safePicked.map(p => p.url) });
          setResolvedList(safePicked);
          setStatus('ready');
        })
        .catch((err) => {
          if (!active) return;
          console.warn('[InlineIMG] Lookup failed:', { query, error: err instanceof Error ? err.message : String(err) });
          setStatus('empty');
        });

      return () => {
        active = false;
        controller?.abort();
      };
    }, [query, markerKey, initialState]);

    if (status === 'empty') return null;

    if (status === 'loading') {
      return (
        <div
          className="my-3 w-full"
          aria-busy="true"
          aria-label={`Loading visual references for ${caption || query}`}
        >
          <div className="w-full grid grid-cols-3 gap-2 sm:gap-2.5 md:gap-3">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="relative aspect-[4/3] sm:aspect-auto sm:h-52 md:h-60 lg:h-64 w-full rounded-2xl overflow-hidden border border-gray-200/80 dark:border-[#2f3b43] bg-gray-100 dark:bg-[#182229]"
              >
                <div className="w-full h-full animate-pulse bg-gradient-to-r from-gray-200/80 via-gray-100 to-gray-200/80 dark:from-[#1d2830] dark:via-[#24323c] dark:to-[#1d2830]" />
              </div>
            ))}
          </div>
          <div className="mt-2 px-0.5 w-full flex items-center justify-between gap-2">
            <div className="h-3 w-1/3 rounded animate-pulse bg-gray-200/90 dark:bg-[#2a3842]" />
            <div className="h-3 w-16 rounded animate-pulse bg-gray-200/80 dark:bg-[#2a3842]" />
          </div>
        </div>
      );
    }

    if (resolvedList.length === 0) return null;

    const handleSingleImgError = async (failedImg: ResolvedInlineImage) => {
      if (failedUrlsRef.current.has(failedImg.url)) return;
      failedUrlsRef.current.add(failedImg.url);

      if (fallbackAttemptsRef.current < 4) {
        const currentUrls = new Set(resolvedList.map((r) => r.url));
        const remainingCandidates = candidates.filter(
          (c) => !currentUrls.has(c.url) && !failedUrlsRef.current.has(c.url) && isSafeInlineImageUrl(c.url)
        );

        if (remainingCandidates.length > 0) {
          fallbackAttemptsRef.current += 1;
          const replacement = remainingCandidates[0];
          setResolvedList((prev) => prev.map((item) => (item.url === failedImg.url ? replacement : item)));
          return;
        }

        if (!triedShortFallbackRef.current && resolvedList.length <= 1) {
          triedShortFallbackRef.current = true;
          fallbackAttemptsRef.current += 1;
          const shortQ = shortenQueryToCoreNouns(query);
          if (shortQ && shortQ.toLowerCase() !== query.trim().toLowerCase()) {
            const shortHits = await fetchInlineImageCandidates(shortQ, captionRef.current, undefined, topicContextRef.current);
            const freshShort = shortHits.filter((c) => !failedUrlsRef.current.has(c.url) && isSafeInlineImageUrl(c.url));
            if (freshShort.length > 0) {
              setCandidates((prev) => [...prev, ...freshShort]);
              setResolvedList(freshShort.slice(0, 3));
              return;
            }
          }
        }
      }

      setResolvedList((prev) => {
        const filtered = prev.filter((item) => item.url !== failedImg.url);
        if (filtered.length === 0) {
          setStatus('empty');
        }
        return filtered;
      });
    };

    const isDiagram = (item: ResolvedInlineImage): boolean => {
      const url = (item.url || '').toLowerCase();
      const title = (item.title || '').toLowerCase();
      const cap = (item.caption || '').toLowerCase();
      const q = query.toLowerCase();
      if (url.includes('.svg') || title.endsWith('.svg')) return true;
      if (/(?:metatrader5\.com|cms\.rally\.trade|tradingview\.com|babypips\.com|pepperstone\.com|oanda\.com|xm\.com)/i.test(url)) return true;
      return /\b(?:diagram|chart|schema|illustration|anatomy|layers|model|topology|circuit|structure|map|candlestick|candle|mt5|metatrader|forex|trading|support|resistance|double\s*top|double\s*bottom|rsi|indicator|order|stop\s*loss|market\s*watch|timeframe|screenshot|pattern)\b/i.test(`${title} ${cap} ${q}`);
    };

    const displayCount = Math.min(resolvedList.length, 3);
    const visibleImages = resolvedList.slice(0, displayCount);
    const remainingCount = resolvedList.length - 3;
    const galleryCaption = caption || resolvedList[0]?.caption || resolvedList[0]?.title || query;

    const gridClasses =
      visibleImages.length === 1
        ? 'w-full'
        : visibleImages.length === 2
        ? 'w-full grid grid-cols-2 gap-2 sm:gap-2.5 md:gap-3'
        : 'w-full grid grid-cols-3 gap-2 sm:gap-2.5 md:gap-3';

    return (
      <figure className="my-3 w-full">
        <div className={gridClasses}>
          {visibleImages.map((img, idx) => {
            const isLastOfThree = idx === 2 && remainingCount > 0;
            const diagram = isDiagram(img);
            const isPainted = Boolean(paintedMap[img.url]);

            return (
              <div
                key={img.url}
                role="button"
                tabIndex={0}
                onClick={() => setLightboxIndex(idx)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setLightboxIndex(idx);
                  }
                }}
                aria-label={`View image: ${img.caption || img.title || galleryCaption}`}
                className="relative aspect-[4/3] sm:aspect-auto sm:h-52 md:h-60 lg:h-64 w-full rounded-2xl overflow-hidden border border-gray-200/90 dark:border-[#2f3b43] bg-gray-50 dark:bg-[#182229] cursor-pointer group shadow-2xs hover:shadow-md transition-all select-none"
              >
                {!isPainted && (
                  <div className="absolute inset-0 z-10 animate-pulse bg-gradient-to-r from-gray-200/80 via-gray-100 to-gray-200/80 dark:from-[#1d2830] dark:via-[#24323c] dark:to-[#1d2830]" />
                )}
                <img
                  src={img.url}
                  alt={img.caption || img.title || galleryCaption}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onLoad={() => setPaintedMap((prev) => ({ ...prev, [img.url]: true }))}
                  onError={() => {
                    void handleSingleImgError(img);
                  }}
                  className={`w-full h-full block transition-transform duration-300 group-hover:scale-[1.03] ${
                    diagram ? 'object-contain bg-white p-1' : 'object-cover'
                  }`}
                />

                <span className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none shadow-sm">
                  <Maximize2 size={13} />
                </span>

                {isLastOfThree && (
                  <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-sm text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg border border-white/20 group-hover:bg-black/90 transition pointer-events-none">
                    <Images size={13} className="text-emerald-400" />
                    <span>+{remainingCount}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {(galleryCaption || resolvedList[0]?.sourcePageUrl) && (
          <figcaption className="mt-2 px-0.5 w-full text-[11.5px] sm:text-xs leading-snug text-gray-600 dark:text-[#cfd8dc] flex items-center justify-between gap-2">
            <span className="truncate flex-1 font-medium">{galleryCaption}</span>
            <div className="shrink-0 flex items-center gap-2">
              <span className="text-[10.5px] sm:text-[11px] text-gray-400 dark:text-gray-500 font-medium">
                {resolvedList.length} {resolvedList.length === 1 ? 'image' : 'images'}
              </span>
              {resolvedList[0]?.sourcePageUrl && (
                <a
                  href={resolvedList[0].sourcePageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-0.5 text-[10.5px] sm:text-[11px] font-semibold text-[#075E54] dark:text-[#00FF88] hover:underline"
                  title={`Source: ${resolvedList[0].title}`}
                >
                  <span>{resolvedList[0].sourceLabel}</span>
                  <ExternalLink size={10} />
                </a>
              )}
            </div>
          </figcaption>
        )}

        {lightboxIndex !== null && (
          <LightboxGalleryModal
            images={resolvedList}
            initialIndex={lightboxIndex}
            caption={galleryCaption}
            onClose={() => setLightboxIndex(null)}
          />
        )}
      </figure>
    );
  },
  (prev, next) => prev.query === next.query
);

const CodeBlock = ({ language, codeString, children, ...rest }: { language: string; codeString: string; children: any; [key: string]: any }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(codeString.replace(/\n$/, ''));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="my-3 rounded-xl overflow-hidden border border-gray-300 dark:border-[#2f3b43] bg-[#161c22] dark:bg-[#0d1217] shadow-sm">
      <div className="flex items-center justify-between px-3.5 py-1.5 bg-[#232b34] dark:bg-[#182229] border-b border-black/30 dark:border-[#222e35] text-xs">
        <div className="flex items-center gap-1.5 text-gray-300 dark:text-[#8696a0] font-mono text-[11px]">
          <Terminal size={13} className="text-[#25D366] dark:text-[#00a884]" />
          <span className="font-semibold uppercase tracking-wide">{language || 'code'}</span>
        </div>
        <button
          onClick={handleCopy}
          type="button"
          aria-label="Copy code snippet"
          className="flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium text-gray-300 hover:text-white dark:text-gray-300 dark:hover:text-white bg-white/5 hover:bg-white/15 dark:bg-white/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <Check size={12} className="text-[#25D366] dark:text-[#00a884]" />
              <span className="text-[#25D366] dark:text-[#00a884]">Copied!</span>
            </>
          ) : (
            <>
              <Copy size={12} />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>

      <pre className="izi-code-block-pre p-3 sm:p-3.5 font-mono text-gray-100 dark:text-[#e9edef] leading-relaxed whitespace-pre-wrap break-words overflow-hidden">
        <code className={language ? `language-${language}` : ''} {...rest}>
          {children}
        </code>
      </pre>
    </div>
  );
};

interface MarkdownRendererProps {
  content: string;
  sources?: GroundingSource[];
}

const REMARK_PLUGINS = [remarkGfm, remarkMath];
const REHYPE_PLUGINS = [rehypeKatex, rehypeHighlight];

const MarkdownRenderer = ({ content, sources = [] }: MarkdownRendererProps) => {
  const claimedMapRef = useRef<Map<string, Set<string>>>(new Map());
  const contentAnchorRef = useRef<string>('');
  const sourcesRef = useRef<GroundingSource[]>(sources);
  sourcesRef.current = sources;

  const nextAnchor = String(content || '').slice(0, 32);
  if (
    contentAnchorRef.current &&
    nextAnchor &&
    contentAnchorRef.current !== nextAnchor &&
    !String(content || '').startsWith(contentAnchorRef.current)
  ) {
    claimedMapRef.current.clear();
  }
  contentAnchorRef.current = nextAnchor;

  const claimUniqueImages = useMemo(
    () =>
      (
        markerKey: string,
        candidates: ResolvedInlineImage[],
        maxCount: number = 6
      ): ResolvedInlineImage[] => {
        if (!candidates || candidates.length === 0) return [];
        const existing = claimedMapRef.current.get(markerKey);

        const urlsUsedElsewhere = new Set<string>();
        for (const [k, urlSet] of claimedMapRef.current.entries()) {
          if (k !== markerKey) {
            for (const u of urlSet) urlsUsedElsewhere.add(u);
          }
        }

        const picked: ResolvedInlineImage[] = [];
        const newClaimedSet = new Set<string>();

        if (existing) {
          for (const cand of candidates) {
            if (existing.has(cand.url) && !urlsUsedElsewhere.has(cand.url)) {
              picked.push(cand);
              newClaimedSet.add(cand.url);
              if (picked.length >= maxCount) break;
            }
          }
        }

        for (const cand of candidates) {
          if (picked.length >= maxCount) break;
          if (!newClaimedSet.has(cand.url) && !urlsUsedElsewhere.has(cand.url)) {
            picked.push(cand);
            newClaimedSet.add(cand.url);
          }
        }

        claimedMapRef.current.set(markerKey, newClaimedSet);
        return picked;
      },
    []
  );

  const loggedMarkersSigRef = useRef<string>('');
  const topicContextRef = useRef<string>('');
  const normalizedContent = useMemo(() => {
    const headings = String(content || '')
      .split('\n')
      .filter((l) => /^\s{0,3}#{1,4}\s+/.test(l))
      .map((l) => l.replace(/^\s{0,3}#{1,4}\s+/, '').replace(/[*_`]+/g, '').trim())
      .filter(Boolean)
      .slice(0, 4);
    const leadLine = String(content || '')
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 10 && !/^```|^\[/.test(l)) || '';
    topicContextRef.current = [...headings, leadLine.slice(0, 90)]
      .filter(Boolean)
      .join(' | ')
      .slice(0, 180);

    const markers = extractInlineImageMarkers(content);
    if (markers.length > 0) {
      const sig = markers.map((m) => m.query).join('|');
      if (loggedMarkersSigRef.current !== sig) {
        loggedMarkersSigRef.current = sig;
        console.info('[InlineIMG] markers found:', markers.map((m) => m.query));
      }
    }
    return preprocessInlineImageMarkdown(content);
  }, [content]);

  const markdownComponents = useMemo(() => {
    const renderInlineSourcePills = (matchedSources: GroundingSource[]) => {
      if (!matchedSources || matchedSources.length === 0) return null;
      const primary = matchedSources[0];
      const domain = getCleanDomain(primary.url, primary.domain, primary.title);
      const publisherName = getPublisherDisplayName(domain, primary.title, primary.publisherName);
      const faviconUrl = getSourceFaviconUrl(domain);
      const safeHref = primary.url && (primary.url.startsWith('http://') || primary.url.startsWith('https://')) ? primary.url : '#';

      return (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-2 py-0.5 ml-1.5 my-0.5 rounded-full bg-black/5 hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/15 text-gray-800 dark:text-[#e9edef] text-[11px] font-semibold border border-black/10 dark:border-white/10 transition-all align-baseline cursor-pointer shadow-2xs group"
          title={matchedSources.map(s => s.title || s.url).join('\n')}
        >
          <img
            src={faviconUrl}
            alt={domain}
            className="w-3.5 h-3.5 rounded-full object-contain shrink-0 bg-white"
            onError={(e) => {
              (e.currentTarget as HTMLElement).style.display = 'none';
            }}
          />
          <span>{publisherName}</span>
          {matchedSources.length > 1 && (
            <span className="text-[10px] text-gray-500 dark:text-gray-400 font-bold">
              +{matchedSources.length - 1}
            </span>
          )}
          <ExternalLink size={10} className="text-gray-400 shrink-0 ml-0.5 group-hover:text-[#00a884] transition-colors" />
        </a>
      );
    };

    const processParagraph = (children: any) => {
      const currentSources = sourcesRef.current || [];
      const rawText = extractText(children);
      let matchedSources: GroundingSource[] = [];

      const srcMatches = Array.from(rawText.matchAll(/\[{1,2}src:\s*([\d,\s]+)\]{1,2}/gi));
      if (srcMatches.length > 0) {
        const seenIndices = new Set<number>();
        for (const m of srcMatches) {
          const indices = m[1]
            .split(',')
            .map(s => parseInt(s.trim(), 10))
            .filter(n => !isNaN(n) && n >= 0);
          for (const idx of indices) {
            if (!seenIndices.has(idx) && currentSources[idx]) {
              seenIndices.add(idx);
              matchedSources.push(currentSources[idx]);
            }
          }
        }
      } else {
        const legacyMatch = rawText.match(/\[Source:\s*([^\]]+)\]/i);
        if (legacyMatch) {
          const queryText = legacyMatch[1].toLowerCase();
          const domainMatch = queryText.match(/\(([^)]+)\)/);
          const targetDomain = domainMatch ? domainMatch[1].trim() : '';
          const publisherPart = queryText.replace(/\([^)]+\)/g, '').trim();

          matchedSources = currentSources.filter(s => {
            const d = getCleanDomain(s.url, s.domain, s.title).toLowerCase();
            const p = (s.publisherName || '').toLowerCase();
            const t = (s.title || '').toLowerCase();
            if (targetDomain && d.includes(targetDomain)) return true;
            if (publisherPart && (p.includes(publisherPart) || t.includes(publisherPart))) return true;
            if (d !== 'web' && (d.includes(queryText) || (p && p.includes(queryText)))) return true;
            return false;
          });
        }
      }

      return {
        matchedSources
      };
    };

    return {
      code(props: any) {
        const { inline, className, children, ...rest } = props;
        const match = /language-(\w+)/.exec(className || '');
        const rawString = String(children || '');
        const isMultiline = rawString.includes('\n');

        if (!inline && (match || isMultiline)) {
          return (
            <CodeBlock
              language={match ? match[1] : ''}
              codeString={rawString}
              {...rest}
            >
              {children}
            </CodeBlock>
          );
        }

        return (
          <code
            className="inline-block px-1.5 py-0.5 mx-0.5 rounded font-mono text-[12.5px] sm:text-[13px] font-semibold bg-[#e9edef] dark:bg-[#111b21] text-[#111b21] dark:text-white dark:font-bold border border-gray-300 dark:border-[#2f3b43] shadow-xs align-baseline"
            {...rest}
          >
            {children}
          </code>
        );
      },
      pre({ children }: any) {
        return <>{children}</>;
      },
      blockquote({ children }: any) {
        return (
          <blockquote className="border-l-4 border-[var(--izi-accent-color)] bg-black/5 dark:bg-[#182229]/80 pl-3.5 pr-3 py-2 my-2.5 rounded-r-xl text-gray-800 dark:text-gray-200 italic">
            {children}
          </blockquote>
        );
      },
      h1({ children }: any) {
        return <h1 className="text-xl sm:text-2xl font-bold my-3 text-gray-900 dark:text-white leading-tight">{cleanChildren(children)}</h1>;
      },
      h2({ children }: any) {
        return <h2 className="text-lg sm:text-xl font-bold my-2.5 text-gray-900 dark:text-white leading-snug">{cleanChildren(children)}</h2>;
      },
      h3({ children }: any) {
        return <h3 className="text-base sm:text-lg font-semibold my-2 text-gray-900 dark:text-white">{cleanChildren(children)}</h3>;
      },
      h4({ children }: any) {
        return <h4 className="text-[15px] sm:text-base font-semibold my-1.5 text-gray-900 dark:text-white">{cleanChildren(children)}</h4>;
      },
      table({ children }: any) {
        return (
          <div className="my-2 rounded-lg border border-gray-300 dark:border-[#222e35] shadow-xs w-full overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-300 dark:divide-[#222e35] text-xs sm:text-[13px]">
              {children}
            </table>
          </div>
        );
      },
      thead({ children }: any) {
        return <thead className="bg-[var(--izi-accent-btn-bg)] text-white">{children}</thead>;
      },
      tbody({ children }: any) {
        return <tbody className="divide-y divide-gray-200 dark:divide-[#222e35] bg-white/40 dark:bg-[#182229]/40">{children}</tbody>;
      },
      tr({ children }: any) {
        return <tr className="even:bg-gray-50/80 dark:even:bg-[#1f2c34]/60 transition-colors">{children}</tr>;
      },
      th({ children }: any) {
        return (
          <th className="px-2 py-1.5 text-left text-[11px] sm:text-xs font-bold text-white uppercase tracking-wider">
            {children}
          </th>
        );
      },
      td({ children }: any) {
        return (
          <td className="px-2 py-1.5 text-xs sm:text-[13px] text-gray-800 dark:text-gray-200 border-b border-gray-200/60 dark:border-[#222e35]/60 break-words">
            {children}
          </td>
        );
      },
      ul({ children }: any) {
        return <ul className="list-disc list-outside ml-5 my-2 space-y-1.5 text-[15px] sm:text-[16px]">{children}</ul>;
      },
      ol({ children }: any) {
        return <ol className="list-decimal list-outside ml-5 my-2 space-y-1.5 text-[15px] sm:text-[16px]">{children}</ol>;
      },
      li({ children }: any) {
        const { matchedSources } = processParagraph(children);
        const cleanedChildren = cleanChildren(children);
        return (
          <li className="leading-relaxed mb-1.5 last:mb-0">
            {cleanedChildren}
            {matchedSources.length > 0 && renderInlineSourcePills(matchedSources)}
          </li>
        );
      },
      a({ href, children }: any) {
        if (href === '#help' || href === 'action:help' || href === '#support') {
          return (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                window.dispatchEvent(new CustomEvent('open-help-modal'));
              }}
              className="inline-flex items-center gap-1 font-bold text-[#075E54] dark:text-[#00FF88] underline hover:opacity-80 cursor-pointer ml-0.5"
              title="Fungura Ubufasha (Help & Support)"
            >
              <Info size={13} className="shrink-0 text-cyan-500" />
              <span>{children}</span>
            </button>
          );
        }
        return (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="izi-accent-text font-medium hover:underline break-all"
          >
            {children}
          </a>
        );
      },
      p({ children }: any) {
        const { matchedSources } = processParagraph(children);
        const cleanedChildren = cleanChildren(children);
        return (
          <div className="mb-2.5 last:mb-0 leading-relaxed">
            {cleanedChildren}
            {matchedSources.length > 0 && renderInlineSourcePills(matchedSources)}
          </div>
        );
      },
      img({ src, alt, title }: any) {
        const inlineMeta = parseInlineImgTitle(title);
        if (inlineMeta) {
          return (
            <InlineResolvedImage
              key={inlineMeta.query}
              query={inlineMeta.query}
              caption={inlineMeta.caption || String(alt || '')}
              topicContext={topicContextRef.current}
              claimUniqueImages={claimUniqueImages}
            />
          );
        }
        const visualMeta = parseVisualRefTitle(title);
        if (visualMeta && src) {
          return <ReferenceVisualImage src={src} alt={alt} meta={visualMeta} />;
        }
        return <MarkdownImage src={src} alt={alt} />;
      },
      hr() {
        return <hr className="my-3 border-gray-300 dark:border-[#2f3b43]" />;
      },
    };
  }, [claimUniqueImages]);

  return (
    <div className="markdown-content leading-relaxed break-words">
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        rehypePlugins={REHYPE_PLUGINS}
        components={markdownComponents}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  );
};

export default memo(MarkdownRenderer);
