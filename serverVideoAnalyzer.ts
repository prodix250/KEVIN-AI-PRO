export type VideoPlatform = 'youtube' | 'tiktok' | 'instagram';

export interface DetectedVideoLink {
  url: string;
  platform: VideoPlatform;
  youtubeVideoId?: string;
}

export interface VideoMediaPart {
  fileData?: {
    fileUri: string;
    mimeType?: string;
  };
  inlineData?: {
    mimeType: string;
    data: string;
  };
}

export interface VideoLinkAnalysisResult {
  url: string;
  canonicalUrl: string;
  platform: VideoPlatform;
  platformLabel: string;
  title?: string;
  author?: string;
  description?: string;
  music?: string;
  transcript?: string;
  durationSec?: number;
  hashtags?: string[];
  hasActualVideo: boolean;
  hasVisualImages: boolean;
  hasVerifiedMetadata: boolean;
  isUnavailable: boolean;
  unavailableReason?: string;
  mediaParts: VideoMediaPart[];
  fallbackImageParts: VideoMediaPart[];
  contextText: string;
  sources: Array<{ title: string; url: string }>;
}

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MAX_INLINE_VIDEO_BYTES = 8 * 1024 * 1024; // 8 MB raw -> ~10.6 MB base64 (fast & reliably under multimodal latency limits)
const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024;
const ANALYSIS_CACHE_TTL_MS = 12 * 60 * 1000;

const analysisCache = new Map<string, { expiresAt: number; result: VideoLinkAnalysisResult }>();

function decodeHtmlAndJsonEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003c/gi, '<')
    .replace(/\\u003e/gi, '>')
    .replace(/\\u002F/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/\\n/g, '\n')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .trim();
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com' || host.endsWith('.youtube.com')) {
      const vParam = u.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
      const pathMatch = u.pathname.match(/^\/(?:shorts|live|embed|v)\/([a-zA-Z0-9_-]{11})/i);
      if (pathMatch?.[1]) return pathMatch[1];
    }
  } catch {
    // fallback regex
  }
  const rx = rawUrl.match(/(?:youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i);
  return rx?.[1] || null;
}

export function detectVideoLinkInText(text: string): DetectedVideoLink | null {
  if (!text || typeof text !== 'string') return null;
  const urlMatches = text.match(/https?:\/\/[^\s<>"'`]+/gi) || [];
  for (const rawMatch of urlMatches) {
    const cleanUrl = rawMatch.replace(/[.,!?;:)\]]+$/, '');
    let host = '';
    let pathname = '';
    try {
      const u = new URL(cleanUrl);
      host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
      pathname = u.pathname.toLowerCase();
    } catch {
      continue;
    }

    if (
      host === 'youtu.be'
      || host === 'youtube.com'
      || host === 'youtube-nocookie.com'
      || host.endsWith('.youtube.com')
    ) {
      const ytId = extractYouTubeVideoId(cleanUrl);
      if (ytId) {
        return { url: cleanUrl, platform: 'youtube', youtubeVideoId: ytId };
      }
    }

    if (
      host === 'tiktok.com'
      || host === 'vm.tiktok.com'
      || host === 'vt.tiktok.com'
      || host.endsWith('.tiktok.com')
    ) {
      if (pathname.length > 1) {
        return { url: cleanUrl, platform: 'tiktok' };
      }
    }

    if (host === 'instagr.am' || host === 'instagram.com' || host.endsWith('.instagram.com')) {
      if (
        /^\/(?:reel|reels|p|tv|share)\//i.test(pathname)
        || host === 'instagr.am'
      ) {
        return { url: cleanUrl, platform: 'instagram' };
      }
    }
  }
  return null;
}

function extractBalancedJsonObject(source: string, marker: string): any | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('{', idx);
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  const maxScan = Math.min(source.length, start + 1_500_000);
  for (let i = start; i < maxScan; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(source.slice(start, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
  }
  return null;
}

function extractMetaContent(html: string, attrName: string, attrVal: string): string {
  const escapedAttr = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedVal = attrVal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const attrRx = new RegExp(`\\b${escapedAttr}\\s*=\\s*["']${escapedVal}["']`, 'i');
  const contentRx = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
  // Scan only <meta ...> tags (each tag is small; zero catastrophic backtracking)
  const metaTagRx = /<meta\b[^>]{1,1500}>/gi;
  let tagMatch: RegExpExecArray | null;
  while ((tagMatch = metaTagRx.exec(html)) !== null) {
    const tag = tagMatch[0];
    if (!attrRx.test(tag)) continue;
    const cm = tag.match(contentRx);
    if (cm) {
      return decodeHtmlAndJsonEntities(cm[1] ?? cm[2] ?? '');
    }
  }
  return '';
}

async function fetchBinaryAsBase64(
  url: string,
  options: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxBytes: number;
    expectedMimePrefix: 'video/' | 'image/';
    defaultMime: string;
  }
): Promise<{ mimeType: string; data: string; bytes: number } | null> {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 9000);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': CHROME_UA,
        ...(options.headers || {}),
      },
    });
    if (!res.ok) return null;

    const ctype = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const contentLen = Number(res.headers.get('content-length') || '0');
    if (Number.isFinite(contentLen) && contentLen > options.maxBytes) {
      return null;
    }

    if (ctype && !ctype.startsWith(options.expectedMimePrefix) && ctype !== 'application/octet-stream') {
      return null;
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 4096 || buf.length > options.maxBytes) {
      return null;
    }

    if (options.expectedMimePrefix === 'video/') {
      const headAscii = buf.subarray(0, 32).toString('latin1');
      const looksHtml = /^\s*<(?:!doctype|html|head|script)/i.test(headAscii);
      if (looksHtml) return null;
    }

    return {
      mimeType: ctype && ctype.startsWith(options.expectedMimePrefix) ? ctype : options.defaultMime,
      data: buf.toString('base64'),
      bytes: buf.length,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function formatTimestampSec(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function parseVttTimestampToSec(rawTs: string): number | null {
  const parts = rawTs.trim().split(':').map((p) => Number(p.replace(',', '.')));
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return null;
}

function compactTimestampedCues(cues: Array<{ startSec: number; text: string }>, maxChars = 48000): string {
  if (cues.length === 0) return '';
  const buckets: Array<{ startSec: number; texts: string[] }> = [];
  let lastSeenText = '';

  for (const cue of cues) {
    const clean = cue.text.replace(/\s+/g, ' ').trim();
    if (!clean || clean === lastSeenText) continue;
    lastSeenText = clean;

    const prevBucket = buckets[buckets.length - 1];
    if (prevBucket && cue.startSec - prevBucket.startSec < 14 && prevBucket.texts.join(' ').length < 320) {
      prevBucket.texts.push(clean);
    } else {
      buckets.push({ startSec: cue.startSec, texts: [clean] });
    }
  }

  const formattedLines = buckets.map((b) => `[${formatTimestampSec(b.startSec)}] ${b.texts.join(' ')}`);
  const full = formattedLines.join('\n');
  if (full.length <= maxChars) return full;

  // Evenly preserve timestamps from start to end for very long 1h+ videos
  const ratio = maxChars / full.length;
  const step = Math.max(2, Math.ceil(1 / ratio));
  const sampled: string[] = [];
  let currentLen = 0;
  for (let i = 0; i < formattedLines.length; i += step) {
    const line = formattedLines[i];
    if (currentLen + line.length + 1 > maxChars) break;
    sampled.push(line);
    currentLen += line.length + 1;
  }
  return sampled.join('\n');
}

function parseVttOrXmlCaptions(raw: string): string {
  if (!raw || !raw.trim()) return '';
  const cues: Array<{ startSec: number; text: string }> = [];

  if (raw.includes('<transcript') || raw.includes('<text')) {
    const matches = raw.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/gi);
    for (const m of matches) {
      const attrs = m[1] || '';
      const startMatch = attrs.match(/\bstart\s*=\s*["']?([\d.]+)["']?/i);
      const startSec = startMatch ? Number(startMatch[1]) : 0;
      const clean = decodeHtmlAndJsonEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      if (clean) {
        cues.push({ startSec: Number.isFinite(startSec) ? startSec : 0, text: clean });
      }
    }
    return compactTimestampedCues(cues);
  }

  if (raw.includes('<timedtext') || /<p\b[^>]*\bt=["']?\d+/i.test(raw)) {
    const matches = raw.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi);
    for (const m of matches) {
      const attrs = m[1] || '';
      const tMatch = attrs.match(/\bt\s*=\s*["']?(\d+)["']?/i);
      const startSec = tMatch ? Number(tMatch[1]) / 1000 : 0;
      const clean = decodeHtmlAndJsonEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      if (clean) {
        cues.push({ startSec: Number.isFinite(startSec) ? startSec : 0, text: clean });
      }
    }
    if (cues.length > 0) return compactTimestampedCues(cues);
  }

  // WebVTT format (used by TikTok subtitles and some YouTube tracks)
  const rawLines = raw.split(/\r?\n/);
  let currentStartSec: number | null = null;
  let currentCueLines: string[] = [];

  const flushCue = () => {
    const combined = currentCueLines.join(' ').replace(/\s+/g, ' ').trim();
    if (combined) {
      cues.push({ startSec: currentStartSec ?? 0, text: combined });
    }
    currentCueLines = [];
  };

  for (const rawLine of rawLines) {
    const l = rawLine.trim();
    if (!l) {
      flushCue();
      continue;
    }
    if (/^(?:WEBVTT|NOTE|STYLE|REGION)\b/i.test(l) || /^\d+$/.test(l)) continue;
    const tsMatch = l.match(/^((?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3})\s*-->/);
    if (tsMatch) {
      flushCue();
      currentStartSec = parseVttTimestampToSec(tsMatch[1]);
      continue;
    }
    const clean = decodeHtmlAndJsonEntities(l.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (clean) currentCueLines.push(clean);
  }
  flushCue();

  return compactTimestampedCues(cues);
}

async function analyzeYouTubeLink(detected: DetectedVideoLink): Promise<VideoLinkAnalysisResult> {
  const videoId = detected.youtubeVideoId!;
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

  const fetchWithTimeout = async (url: string, timeoutMs = 5500) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': CHROME_UA,
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
    } finally {
      clearTimeout(timer);
    }
  };

  const [oembedRes, watchRes] = await Promise.allSettled([
    fetchWithTimeout(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`, 5000),
    fetchWithTimeout(`${canonicalUrl}&hl=en`, 6000),
  ]);

  let title = '';
  let author = '';
  let thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  let oembedStatus = 0;

  if (oembedRes.status === 'fulfilled') {
    oembedStatus = oembedRes.value.status;
    if (oembedRes.value.ok) {
      try {
        const oe = (await oembedRes.value.json()) as any;
        title = String(oe?.title || '').trim();
        author = String(oe?.author_name || '').trim();
        if (oe?.thumbnail_url) thumbnailUrl = String(oe.thumbnail_url);
      } catch {
        // ignore
      }
    }
  }

  let description = '';
  let durationSec: number | undefined;
  let keywords: string[] = [];
  let transcript = '';
  let watchPlayabilityStatus = '';
  let watchPlayabilityReason = '';

  if (watchRes.status === 'fulfilled' && watchRes.value.ok) {
    try {
      const html = await watchRes.value.text();
      const player = extractBalancedJsonObject(html, 'ytInitialPlayerResponse = {');
      if (player) {
        watchPlayabilityStatus = String(player?.playabilityStatus?.status || '');
        watchPlayabilityReason = String(player?.playabilityStatus?.reason || '');
        const vd = player?.videoDetails;
        if (vd) {
          if (!title && vd.title) title = String(vd.title).trim();
          if (!author && vd.author) author = String(vd.author).trim();
          if (vd.shortDescription) description = String(vd.shortDescription).trim().slice(0, 2500);
          if (vd.lengthSeconds) {
            const d = Number(vd.lengthSeconds);
            if (Number.isFinite(d) && d > 0) durationSec = d;
          }
          if (Array.isArray(vd.keywords)) {
            keywords = vd.keywords.map((k: unknown) => String(k || '').trim()).filter(Boolean).slice(0, 12);
          }
        }
        const tracks: any[] = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
        if (tracks.length > 0) {
          const preferred =
            tracks.find((t) => String(t?.languageCode || '').startsWith('en'))
            || tracks.find((t) => String(t?.languageCode || '').startsWith('fr'))
            || tracks[0];
          if (preferred?.baseUrl) {
            try {
              const capRes = await fetchWithTimeout(String(preferred.baseUrl), 4000);
              if (capRes.ok) {
                const capBody = await capRes.text();
                transcript = parseVttOrXmlCaptions(capBody);
              }
            } catch {
              // ignore caption fetch errors
            }
          }
        }
      }
    } catch {
      // ignore watch parse errors
    }
  }

  const isExplicitlyDeleted =
    (oembedStatus === 404 || oembedStatus === 400)
    && (watchPlayabilityStatus === 'ERROR' || watchPlayabilityStatus === 'UNPLAYABLE');

  const thumbBin = await fetchBinaryAsBase64(thumbnailUrl, {
    timeoutMs: 4500,
    maxBytes: MAX_INLINE_IMAGE_BYTES,
    expectedMimePrefix: 'image/',
    defaultMime: 'image/jpeg',
  });

  const fallbackImageParts: VideoMediaPart[] = thumbBin
    ? [{ inlineData: { mimeType: thumbBin.mimeType, data: thumbBin.data } }]
    : [];

  const skipLongVideoFileData = Boolean(
    durationSec && durationSec > 2700 && transcript && transcript.length >= 200
  );

  const mediaParts: VideoMediaPart[] = isExplicitlyDeleted
    ? []
    : skipLongVideoFileData
      ? fallbackImageParts
      : [{ fileData: { fileUri: canonicalUrl } }];

  const hasVerifiedMetadata = Boolean(title || author || description || transcript);
  const sources = !isExplicitlyDeleted
    ? [{ title: title ? `YouTube: ${title}` : `YouTube Video (${videoId})`, url: canonicalUrl }]
    : [];

  return {
    url: detected.url,
    canonicalUrl,
    platform: 'youtube',
    platformLabel: 'YouTube',
    title: title || undefined,
    author: author || undefined,
    description: description || undefined,
    transcript: transcript || undefined,
    durationSec,
    hashtags: keywords.length > 0 ? keywords : undefined,
    hasActualVideo: !isExplicitlyDeleted && !skipLongVideoFileData && mediaParts.length > 0,
    hasVisualImages: fallbackImageParts.length > 0,
    hasVerifiedMetadata,
    isUnavailable: isExplicitlyDeleted,
    unavailableReason: isExplicitlyDeleted
      ? (watchPlayabilityReason || 'This YouTube video does not exist, was removed, or is private.')
      : undefined,
    mediaParts,
    fallbackImageParts,
    contextText: '',
    sources,
  };
}

async function analyzeTikTokLink(detected: DetectedVideoLink): Promise<VideoLinkAnalysisResult> {
  let finalUrl = detected.url;
  let cookies = '';
  let html = '';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(detected.url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': CHROME_UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    finalUrl = res.url || detected.url;
    const anyHeaders = res.headers as any;
    if (typeof anyHeaders.getSetCookie === 'function') {
      cookies = (anyHeaders.getSetCookie() as string[]).map((c) => c.split(';')[0]).join('; ');
    } else {
      const rawCookie = res.headers.get('set-cookie');
      if (rawCookie) cookies = rawCookie.split(',')[0].split(';')[0];
    }
    if (res.ok) {
      html = await res.text();
    }
  } catch {
    // handle below
  } finally {
    clearTimeout(timer);
  }

  let oembedTitle = '';
  let oembedAuthor = '';
  let oembedThumb = '';
  try {
    const oeController = new AbortController();
    const oeTimer = setTimeout(() => oeController.abort(), 5000);
    const oeRes = await fetch(
      `https://www.tiktok.com/oembed?url=${encodeURIComponent(finalUrl.split('?')[0])}`,
      {
        signal: oeController.signal,
        headers: { 'User-Agent': CHROME_UA },
      }
    );
    clearTimeout(oeTimer);
    if (oeRes.ok) {
      const oe = (await oeRes.json()) as any;
      oembedTitle = String(oe?.title || '').trim();
      oembedAuthor = String(oe?.author_name || '').trim();
      oembedThumb = String(oe?.thumbnail_url || '').trim();
    }
  } catch {
    // ignore oembed failure
  }

  let author = oembedAuthor;
  let description = oembedTitle;
  let music = '';
  let durationSec: number | undefined;
  let hashtags: string[] = [];
  let transcript = '';
  const playCandidateUrls: string[] = [];
  const imageCandidateUrls: string[] = [];

  if (html) {
    const uniMatch = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/i);
    if (uniMatch?.[1]) {
      try {
        const parsed = JSON.parse(uniMatch[1]);
        const item = parsed?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
        if (item) {
          const nick = String(item.author?.nickname || '').trim();
          const uniq = String(item.author?.uniqueId || '').trim();
          if (nick && uniq) author = `${nick} (@${uniq})`;
          else if (nick || uniq) author = nick || `@${uniq}`;

          if (item.desc) description = String(item.desc).trim();
          if (item.music?.title) {
            music = item.music?.authorName
              ? `${item.music.title} — ${item.music.authorName}`
              : String(item.music.title);
          }
          if (item.video?.duration) {
            const d = Number(item.video.duration);
            if (Number.isFinite(d) && d > 0) durationSec = d;
          }
          if (Array.isArray(item.challenges)) {
            hashtags = item.challenges
              .map((c: any) => (c?.title ? `#${c.title}` : ''))
              .filter(Boolean)
              .slice(0, 12);
          }

          const subInfos: any[] = Array.isArray(item.video?.subtitleInfos) ? item.video.subtitleInfos : [];
          if (subInfos.length > 0) {
            const prefSub =
              subInfos.find((s) => String(s?.LanguageCodeName || '').startsWith('eng'))
              || subInfos.find((s) => s?.Url)
              || subInfos[0];
            if (prefSub?.Url) {
              try {
                const subController = new AbortController();
                const subTimer = setTimeout(() => subController.abort(), 4500);
                const subRes = await fetch(String(prefSub.Url), {
                  signal: subController.signal,
                  headers: {
                    'User-Agent': CHROME_UA,
                    'Referer': 'https://www.tiktok.com/',
                    ...(cookies ? { Cookie: cookies } : {}),
                  },
                });
                clearTimeout(subTimer);
                if (subRes.ok) {
                  transcript = parseVttOrXmlCaptions(await subRes.text());
                }
              } catch {
                // ignore subtitle error
              }
            }
          }

          if (item.video?.playAddr) playCandidateUrls.push(String(item.video.playAddr));
          if (item.video?.downloadAddr) playCandidateUrls.push(String(item.video.downloadAddr));
          if (Array.isArray(item.video?.bitrateInfo)) {
            for (const br of item.video.bitrateInfo) {
              for (const u of (br?.PlayAddr?.UrlList || [])) {
                if (typeof u === 'string' && u) playCandidateUrls.push(u);
              }
            }
          }

          if (Array.isArray(item.imagePost?.images)) {
            for (const img of item.imagePost.images.slice(0, 4)) {
              const u = img?.imageURL?.urlList?.[0];
              if (u) imageCandidateUrls.push(String(u));
            }
          } else {
            const cover = item.video?.originCover || item.video?.cover || item.video?.dynamicCover;
            if (cover) imageCandidateUrls.push(String(cover));
          }
        }
      } catch {
        // ignore JSON parse failure
      }
    }

    if (!description) {
      const ogDesc = extractMetaContent(html, 'property', 'og:description') || extractMetaContent(html, 'name', 'description');
      if (ogDesc && !/^TikTok\b/i.test(ogDesc) && !/Make Your Day/i.test(ogDesc)) {
        description = ogDesc;
      }
    }
    if (!author) {
      const ogTitle = extractMetaContent(html, 'property', 'og:title');
      if (ogTitle && !/^TikTok\s*-\s*Make Your Day/i.test(ogTitle)) {
        author = ogTitle;
      }
    }
  }

  if (oembedThumb && !imageCandidateUrls.includes(oembedThumb)) {
    imageCandidateUrls.push(oembedThumb);
  }

  const mediaParts: VideoMediaPart[] = [];
  const fallbackImageParts: VideoMediaPart[] = [];
  let hasActualVideo = false;

  for (const playUrl of playCandidateUrls.slice(0, 3)) {
    const vid = await fetchBinaryAsBase64(playUrl, {
      timeoutMs: 11000,
      maxBytes: MAX_INLINE_VIDEO_BYTES,
      expectedMimePrefix: 'video/',
      defaultMime: 'video/mp4',
      headers: {
        'Referer': 'https://www.tiktok.com/',
        ...(cookies ? { Cookie: cookies } : {}),
      },
    });
    if (vid) {
      mediaParts.push({ inlineData: { mimeType: vid.mimeType, data: vid.data } });
      hasActualVideo = true;
      break;
    }
  }

  for (const imgUrl of imageCandidateUrls.slice(0, 4)) {
    const img = await fetchBinaryAsBase64(imgUrl, {
      timeoutMs: 5000,
      maxBytes: MAX_INLINE_IMAGE_BYTES,
      expectedMimePrefix: 'image/',
      defaultMime: 'image/jpeg',
      headers: {
        'Referer': 'https://www.tiktok.com/',
        ...(cookies ? { Cookie: cookies } : {}),
      },
    });
    if (img) {
      fallbackImageParts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
    }
  }

  if (!hasActualVideo && fallbackImageParts.length > 0) {
    mediaParts.push(...fallbackImageParts);
  }

  const hasVerifiedMetadata = Boolean(description || author || music || transcript);
  const isUnavailable = !hasActualVideo && !hasVerifiedMetadata && fallbackImageParts.length === 0;

  return {
    url: detected.url,
    canonicalUrl: finalUrl,
    platform: 'tiktok',
    platformLabel: 'TikTok',
    title: description ? description.slice(0, 120) : undefined,
    author: author || undefined,
    description: description || undefined,
    music: music || undefined,
    transcript: transcript || undefined,
    durationSec,
    hashtags: hashtags.length > 0 ? hashtags : undefined,
    hasActualVideo,
    hasVisualImages: fallbackImageParts.length > 0,
    hasVerifiedMetadata,
    isUnavailable,
    unavailableReason: isUnavailable
      ? 'This TikTok video could not be retrieved (it may be private, deleted, age-restricted, or temporarily blocked).'
      : undefined,
    mediaParts,
    fallbackImageParts,
    contextText: '',
    sources: !isUnavailable
      ? [{ title: author ? `TikTok (${author})` : 'TikTok Video', url: finalUrl }]
      : [],
  };
}

function isGenericInstagramBoilerplate(text: string): boolean {
  if (!text) return true;
  const lower = text.trim().toLowerCase();
  return (
    lower === 'instagram'
    || lower.includes('create an account or log in to instagram')
    || lower.includes('log in • instagram')
    || lower.includes('login • instagram')
    || lower.startsWith('welcome back to instagram')
    || lower === 'instagram photos and videos'
  );
}

async function analyzeInstagramLink(detected: DetectedVideoLink): Promise<VideoLinkAnalysisResult> {
  let canonicalUrl = detected.url;

  const fetchText = async (url: string, timeoutMs = 6500): Promise<{ finalUrl: string; status: number; html: string }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': CHROME_UA,
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      const html = res.ok ? await res.text() : '';
      return { finalUrl: res.url || url, status: res.status, html };
    } catch {
      return { finalUrl: url, status: 0, html: '' };
    } finally {
      clearTimeout(timer);
    }
  };

  // Resolve short /share/ or instagr.am redirects first if shortcode isn't visible yet
  let shortcode = canonicalUrl.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i)?.[1] || '';
  let mainPageHtml = '';
  if (!shortcode || /instagr\.am|\/share\//i.test(canonicalUrl)) {
    const firstHop = await fetchText(canonicalUrl, 6500);
    canonicalUrl = firstHop.finalUrl || canonicalUrl;
    mainPageHtml = firstHop.html;
    shortcode = canonicalUrl.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/i)?.[1] || shortcode;
  }

  const embedUrls: string[] = [];
  if (shortcode) {
    embedUrls.push(`https://www.instagram.com/p/${shortcode}/embed/captioned/`);
    if (/\/reels?\//i.test(canonicalUrl)) {
      embedUrls.push(`https://www.instagram.com/reel/${shortcode}/embed/captioned/`);
    }
  }

  const fetchList: Array<Promise<{ finalUrl: string; status: number; html: string }>> = [
    ...embedUrls.map((u) => fetchText(u, 6500)),
    ...(mainPageHtml ? [] : [fetchText(canonicalUrl, 6500)]),
  ];

  const responses = await Promise.all(fetchList);
  const htmlCandidates = [mainPageHtml, ...responses.map((r) => r.html)].filter(Boolean);

  let author = '';
  let description = '';
  const videoCandidateUrls: string[] = [];
  const imageCandidateUrls: string[] = [];

  for (const html of htmlCandidates) {
    // 1. JSON embedded video/image URLs & caption
    const vidMatches = html.matchAll(/"video_url"\s*:\s*"([^"]+)"/g);
    for (const m of vidMatches) {
      const clean = decodeHtmlAndJsonEntities(m[1]);
      if (clean.startsWith('http') && !videoCandidateUrls.includes(clean)) {
        videoCandidateUrls.push(clean);
      }
    }

    const dispMatches = html.matchAll(/"display_url"\s*:\s*"([^"]+)"/g);
    for (const m of dispMatches) {
      const clean = decodeHtmlAndJsonEntities(m[1]);
      if (clean.startsWith('http') && !imageCandidateUrls.includes(clean)) {
        imageCandidateUrls.push(clean);
      }
    }

    const userMatch = html.match(/"owner"\s*:\s*\{[^}]*"username"\s*:\s*"([^"]+)"/)
      || html.match(/class="UsernameText"[^>]*>([^<]+)</i);
    if (!author && userMatch?.[1]) {
      const u = decodeHtmlAndJsonEntities(userMatch[1]);
      if (u && !isGenericInstagramBoilerplate(u)) author = u.startsWith('@') ? u : `@${u}`;
    }

    const jsonCaption = html.match(/"edge_media_to_caption"\s*:\s*\{"edges"\s*:\s*\[\{"node"\s*:\s*\{"text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (!description && jsonCaption?.[1]) {
      const cap = decodeHtmlAndJsonEntities(jsonCaption[1]);
      if (cap && !isGenericInstagramBoilerplate(cap)) description = cap;
    }

    const domCaption = html.match(/class="Caption"[^>]*>([\s\S]*?)<\/div>/i);
    if (!description && domCaption?.[1]) {
      const stripped = decodeHtmlAndJsonEntities(
        domCaption[1]
          .replace(/<a[^>]*class="CaptionUsername"[^>]*>[\s\S]*?<\/a>/i, '')
          .replace(/<[^>]+>/g, ' ')
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (stripped && stripped.length > 2 && !isGenericInstagramBoilerplate(stripped)) {
        description = stripped;
      }
    }

    // 2. HTML <video> / <img class="EmbeddedMediaImage"> (bounded tag match, zero backtracking)
    const videoTagMatches = html.matchAll(/<video\b[^>]{1,1500}>/gi);
    for (const vm of videoTagMatches) {
      const srcM = vm[0].match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
      const videoTagSrc = srcM?.[1] || srcM?.[2];
      if (videoTagSrc) {
        const clean = decodeHtmlAndJsonEntities(videoTagSrc);
        if (clean.startsWith('http') && !videoCandidateUrls.includes(clean)) {
          videoCandidateUrls.push(clean);
        }
      }
    }

    const imgTagMatches = html.matchAll(/<img\b[^>]{1,2000}>/gi);
    for (const im of imgTagMatches) {
      const tag = im[0];
      if (!/EmbeddedMediaImage/i.test(tag)) continue;
      const srcM = tag.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
      const embedImgSrc = srcM?.[1] || srcM?.[2];
      if (embedImgSrc) {
        const clean = decodeHtmlAndJsonEntities(embedImgSrc);
        if (clean.startsWith('http') && !imageCandidateUrls.includes(clean)) {
          imageCandidateUrls.push(clean);
        }
      }
    }

    // 3. OpenGraph meta tags (filtered against login boilerplate)
    const ogVideo = extractMetaContent(html, 'property', 'og:video')
      || extractMetaContent(html, 'property', 'og:video:secure_url');
    if (ogVideo && ogVideo.startsWith('http') && !videoCandidateUrls.includes(ogVideo)) {
      videoCandidateUrls.push(ogVideo);
    }

    const ogImage = extractMetaContent(html, 'property', 'og:image');
    if (
      ogImage
      && ogImage.startsWith('http')
      && !/static\.cdninstagram\.com\/rsrc\.php/i.test(ogImage)
      && !imageCandidateUrls.includes(ogImage)
    ) {
      imageCandidateUrls.push(ogImage);
    }

    const ogDesc = extractMetaContent(html, 'property', 'og:description') || extractMetaContent(html, 'name', 'description');
    if (!description && ogDesc && !isGenericInstagramBoilerplate(ogDesc)) {
      description = ogDesc;
    }

    const ogTitle = extractMetaContent(html, 'property', 'og:title');
    if (!author && ogTitle && !isGenericInstagramBoilerplate(ogTitle)) {
      author = ogTitle.slice(0, 120);
    }
  }

  const mediaParts: VideoMediaPart[] = [];
  const fallbackImageParts: VideoMediaPart[] = [];
  let hasActualVideo = false;

  for (const vidUrl of videoCandidateUrls.slice(0, 3)) {
    const vid = await fetchBinaryAsBase64(vidUrl, {
      timeoutMs: 11000,
      maxBytes: MAX_INLINE_VIDEO_BYTES,
      expectedMimePrefix: 'video/',
      defaultMime: 'video/mp4',
      headers: { 'Referer': 'https://www.instagram.com/' },
    });
    if (vid) {
      mediaParts.push({ inlineData: { mimeType: vid.mimeType, data: vid.data } });
      hasActualVideo = true;
      break;
    }
  }

  for (const imgUrl of imageCandidateUrls.slice(0, 2)) {
    const img = await fetchBinaryAsBase64(imgUrl, {
      timeoutMs: 5000,
      maxBytes: MAX_INLINE_IMAGE_BYTES,
      expectedMimePrefix: 'image/',
      defaultMime: 'image/jpeg',
      headers: { 'Referer': 'https://www.instagram.com/' },
    });
    if (img) {
      fallbackImageParts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
    }
  }

  if (!hasActualVideo && fallbackImageParts.length > 0) {
    mediaParts.push(...fallbackImageParts);
  }

  const hasVerifiedMetadata = Boolean(description || author);
  const isUnavailable = !hasActualVideo && !hasVerifiedMetadata && fallbackImageParts.length === 0;

  return {
    url: detected.url,
    canonicalUrl,
    platform: 'instagram',
    platformLabel: 'Instagram',
    title: description ? description.slice(0, 120) : undefined,
    author: author || undefined,
    description: description || undefined,
    hasActualVideo,
    hasVisualImages: fallbackImageParts.length > 0,
    hasVerifiedMetadata,
    isUnavailable,
    unavailableReason: isUnavailable
      ? 'Instagram restricted unauthenticated server access for this link (login wall, private account, or blocked embed), so neither video nor caption could be verified.'
      : undefined,
    mediaParts,
    fallbackImageParts,
    contextText: '',
    sources: !isUnavailable
      ? [{ title: author ? `Instagram (${author})` : 'Instagram Reel/Post', url: canonicalUrl }]
      : [],
  };
}

function buildGroundedVideoContextText(res: VideoLinkAnalysisResult): string {
  const facts: string[] = [`Platform: ${res.platformLabel}`, `URL: ${res.canonicalUrl}`];
  if (res.title) facts.push(`Title: ${res.title}`);
  if (res.author) facts.push(`Creator / Channel: ${res.author}`);
  if (res.durationSec) facts.push(`Duration: ${res.durationSec} seconds (${formatTimestampSec(res.durationSec)})`);
  if (res.music) facts.push(`Audio / Music: ${res.music}`);
  if (res.hashtags && res.hashtags.length > 0) facts.push(`Tags: ${res.hashtags.join(', ')}`);
  if (res.description) facts.push(`Description / Caption:\n${res.description}`);
  if (res.transcript) facts.push(`Verified Timestamped Spoken Transcript / Captions:\n${res.transcript}`);

  if (res.isUnavailable || (!res.hasActualVideo && !res.hasVerifiedMetadata && !res.hasVisualImages)) {
    return `[USER SHARED ${res.platformLabel.toUpperCase()} VIDEO LINK — ACCESS RESTRICTED / UNAVAILABLE]:
Link: ${res.canonicalUrl}
Status: UNAVAILABLE (${res.unavailableReason || 'No video stream, captions, or caption metadata could be retrieved from the platform.'})

[CRITICAL ANTI-HALLUCINATION MANDATE]:
- DO NOT GUESS, INVENT, OR FABRICATE what happens in this video or any fake timestamps!
- NEVER make up fake topics, people, scenes, or spoken lines!
- Unless the URL Context tool genuinely retrieves verified page content, you MUST honestly tell the user (in the EXACT language of their message) that ${res.platformLabel} prevented reading this link (for example because the video/account is private, deleted, or requires login) so you refused to lie or guess, and kindly invite them to download/share the video clip or tell you a bit about it so you can analyze it accurately.`;
  }

  if (res.hasActualVideo) {
    return `[USER SHARED ${res.platformLabel.toUpperCase()} VIDEO LINK — DIRECT MULTIMODAL VIDEO ATTACHED]:
The actual ${res.platformLabel} video stream is attached directly in this turn alongside the verified metadata below.

VERIFIED METADATA:
${facts.join('\n')}

[MANDATORY GROUNDED VIDEO, PHONETIC NAME & TIMESTAMP ANALYSIS INSTRUCTIONS]:
- Watch the visual frames and listen carefully through the ENTIRE timeline (start, middle, and later Q&A sections) of the attached video itself.
- PHONETIC & AUTO-CAPTION NAME RULE (CRITICAL): Spoken names, football players, artists, and foreign names in accented speech or auto-generated transcripts are VERY frequently misheard or phonetically garbled (for example "Bouaddi" written/heard as "Batti", "Bawadi", "Body", "Boetti"; "Ayyoub" as "AU", "Ayoub"; "Cherki" as "Cherire", "Sherky").
  * ALWAYS check phonetic matches, partial names, and contextual clues (age, teammates, languages spoken, club, position, match details) across the WHOLE video!
  * NEVER output broken phonetic misspellings of real public figures (e.g., verify and spell "Rayan Cherki" / "Ayyoub Bouaddi" accurately instead of writing distorted caption typos like "Rayan Cherire").
  * NEVER claim a person or topic asked by the user or listed in the title "was never mentioned" or dismiss it as "clickbait" unless you genuinely verified the ENTIRE video timeline from 00:00 to the end and confirmed neither the exact name, phonetic sound-alikes, nor contextual discussion appear anywhere.
- ALWAYS include exact timestamps (formatted cleanly as MM:SS, or HH:MM:SS for videos 1 hour+, e.g. **00:05**, **13:39 - 17:43**) showing WHEN each key point, quote, action, or topic was spoken or shown in the video!
- If the user asks about a specific person, topic, or quote ("yamuvuzeho iki?", "ryari yavuze...", "where did they say...", etc.), pinpoint the exact time range and key timestamps (MM:SS) where it occurs and summarize every detail discussed there accurately.
- STRICT TIMESTAMP ACCURACY RULE: Only cite timestamps genuinely observed in the attached video/audio, in the timestamped transcript above, or in verified chapter timestamps in the description — NEVER invent or guess timestamps, and NEVER cite a timestamp past the video's duration${res.durationSec ? ` (${formatTimestampSec(res.durationSec)})` : ''}.
- Reply 100% in the EXACT language of the user's latest message (fluent Kinyarwanda if the user wrote in Kinyarwanda, English if English, etc.).`;
  }

  const hasVerifiedTimestamps = Boolean(
    (res.transcript && /\[\d{1,2}:\d{2}(?::\d{2})?\]/.test(res.transcript))
    || (res.description && /\b\d{1,2}:\d{2}(?::\d{2})?\b/.test(res.description))
  );

  return `[USER SHARED ${res.platformLabel.toUpperCase()} VIDEO LINK — VERIFIED METADATA / VISUAL PREVIEW ONLY]:
Note: The full raw video stream could not be attached (due to size/platform limit), so ONLY the verified details below (and any attached cover image) are confirmed.

VERIFIED RETRIEVED DETAILS:
${facts.join('\n')}

[MANDATORY ANTI-HALLUCINATION, PHONETIC & TIMESTAMP INSTRUCTIONS]:
- Base your response STRICTLY and ONLY on the verified caption, description, timestamped transcript, creator, and attached preview image above.
- PHONETIC AUTO-CAPTION RULE: Auto-generated transcripts often misspell accented names phonetically (e.g. "Bouaddi" -> "Batti", "Ayyoub" -> "AU", "Cherki" -> "Cherire"). Scan the ENTIRE transcript carefully for phonetic matches and contextual clues (age, teammates, club, languages spoken) before ever saying someone wasn't mentioned, and spell verified public names properly.
- ${hasVerifiedTimestamps
    ? 'ALWAYS cite the exact timestamps (MM:SS / HH:MM:SS) from the Verified Timestamped Transcript or chapter timestamps above next to each point or quote mentioned!'
    : 'No video stream or timestamped captions were available from the platform for this link, so DO NOT invent or guess timestamps; summarize strictly what is confirmed in the metadata/preview image and mention honestly if exact minute/second timestamps require the video file or captions.'}
- NEVER invent or fabricate unseen scenes, fake dialogue, fake timestamps, or unverified claims.
- Reply 100% in the EXACT language of the user's latest message.`;
}

export async function analyzeVideoLinkForChat(detected: DetectedVideoLink): Promise<VideoLinkAnalysisResult> {
  const cacheKey = detected.youtubeVideoId
    ? `yt:${detected.youtubeVideoId}`
    : `${detected.platform}:${detected.url}`;

  const cached = analysisCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  let result: VideoLinkAnalysisResult;
  if (detected.platform === 'youtube' && detected.youtubeVideoId) {
    result = await analyzeYouTubeLink(detected);
  } else if (detected.platform === 'tiktok') {
    result = await analyzeTikTokLink(detected);
  } else {
    result = await analyzeInstagramLink(detected);
  }

  result.contextText = buildGroundedVideoContextText(result);

  analysisCache.set(cacheKey, {
    expiresAt: Date.now() + ANALYSIS_CACHE_TTL_MS,
    result,
  });

  if (analysisCache.size > 60) {
    const oldestKey = analysisCache.keys().next().value;
    if (oldestKey) analysisCache.delete(oldestKey);
  }

  return result;
}
