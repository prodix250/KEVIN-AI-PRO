import { memo, useState, Children, isValidElement, cloneElement } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Copy, Check, Terminal, Sparkles, Download, ExternalLink, Loader2, Info } from 'lucide-react';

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
    .replace(/\s*\[{1,2}src:\s*[\d,\s]+\]{1,2}/gi, '');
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
              loading="eager"
              decoding="async"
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

      <pre className="p-3 sm:p-3.5 text-[12px] sm:text-[13px] font-mono text-gray-100 dark:text-[#e9edef] leading-relaxed whitespace-pre-wrap break-words overflow-hidden">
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

const MarkdownRenderer = ({ content, sources = [] }: MarkdownRendererProps) => {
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
          if (!seenIndices.has(idx) && sources[idx]) {
            seenIndices.add(idx);
            matchedSources.push(sources[idx]);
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

        matchedSources = sources.filter(s => {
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

  return (
    <div className="markdown-content text-[15px] sm:text-[16px] leading-relaxed break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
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
          pre({ children }) {
            return <>{children}</>;
          },
          blockquote({ children }) {
            return (
              <blockquote className="border-l-4 border-[#075E54] dark:border-[#00a884] bg-black/5 dark:bg-[#182229]/80 pl-3.5 pr-3 py-2 my-2.5 rounded-r-xl text-gray-800 dark:text-gray-200 italic text-[14.5px] sm:text-[15.5px]">
                {children}
              </blockquote>
            );
          },
          h1({ children }) {
            return <h1 className="text-xl sm:text-2xl font-bold my-3 text-gray-900 dark:text-white leading-tight">{cleanChildren(children)}</h1>;
          },
          h2({ children }) {
            return <h2 className="text-lg sm:text-xl font-bold my-2.5 text-gray-900 dark:text-white leading-snug">{cleanChildren(children)}</h2>;
          },
          h3({ children }) {
            return <h3 className="text-base sm:text-lg font-semibold my-2 text-gray-900 dark:text-white">{cleanChildren(children)}</h3>;
          },
          h4({ children }) {
            return <h4 className="text-[15px] sm:text-base font-semibold my-1.5 text-gray-900 dark:text-white">{cleanChildren(children)}</h4>;
          },
          table({ children }) {
            return (
              <div className="my-2 rounded-lg border border-gray-300 dark:border-[#222e35] shadow-xs w-full overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-300 dark:divide-[#222e35] text-xs sm:text-[13px]">
                  {children}
                </table>
              </div>
            );
          },
          thead({ children }) {
            return <thead className="bg-[#075E54] dark:bg-[#005c4b] text-white">{children}</thead>;
          },
          tbody({ children }) {
            return <tbody className="divide-y divide-gray-200 dark:divide-[#222e35] bg-white/40 dark:bg-[#182229]/40">{children}</tbody>;
          },
          tr({ children }) {
            return <tr className="even:bg-gray-50/80 dark:even:bg-[#1f2c34]/60 transition-colors">{children}</tr>;
          },
          th({ children }) {
            return (
              <th className="px-2 py-1.5 text-left text-[11px] sm:text-xs font-bold text-white uppercase tracking-wider">
                {children}
              </th>
            );
          },
          td({ children }) {
            return (
              <td className="px-2 py-1.5 text-xs sm:text-[13px] text-gray-800 dark:text-gray-200 border-b border-gray-200/60 dark:border-[#222e35]/60 break-words">
                {children}
              </td>
            );
          },
          ul({ children }) {
            return <ul className="list-disc list-outside ml-5 my-2 space-y-1.5 text-[15px] sm:text-[16px]">{children}</ul>;
          },
          ol({ children }) {
            return <ol className="list-decimal list-outside ml-5 my-2 space-y-1.5 text-[15px] sm:text-[16px]">{children}</ol>;
          },
          li({ children }) {
            const { matchedSources } = processParagraph(children);
            const cleanedChildren = cleanChildren(children);
            return (
              <li className="leading-relaxed mb-1.5 last:mb-0">
                {cleanedChildren}
                {matchedSources.length > 0 && renderInlineSourcePills(matchedSources)}
              </li>
            );
          },
          a({ href, children }) {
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
                className="text-[#075E54] dark:text-[#00a884] font-medium hover:underline break-all"
              >
                {children}
              </a>
            );
          },
          p({ children }) {
            const { matchedSources } = processParagraph(children);
            const cleanedChildren = cleanChildren(children);
            return (
              <div className="mb-2.5 last:mb-0 leading-relaxed text-[15px] sm:text-[16px]">
                {cleanedChildren}
                {matchedSources.length > 0 && renderInlineSourcePills(matchedSources)}
              </div>
            );
          },
          img({ src, alt }) {
            return <MarkdownImage src={src} alt={alt} />;
          },
          hr() {
            return <hr className="my-3 border-gray-300 dark:border-[#2f3b43]" />;
          }
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

export default memo(MarkdownRenderer);
