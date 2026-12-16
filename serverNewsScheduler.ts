import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildNewsSlotId,
  computeKigaliSlotEpochMs,
  DAILY_NEWS_SLOTS,
  DailyNewsBriefing,
  DailyNewsSlotKey,
  getDueDailyNewsSlots,
  getKigaliClockInfo,
} from './src/services/dailyNewsConfig';
import { fetchAiWeeklyItems, isAiNewsQuery } from './serverAiWeeklySource';

interface RssArticleItem {
  title: string;
  description?: string;
  url: string;
  pubDate: string;
  pubMs: number;
  sourceName: string;
  domain?: string;
  fromCustomQuery?: boolean;
}

type CachedDailyNewsBriefing = DailyNewsBriefing & {
  customSig?: string;
};

const CACHE_FILE_PATH = path.join(os.tmpdir(), 'kevin-ai-daily-news-cache-v2.json');
const briefingCache = new Map<string, CachedDailyNewsBriefing>();
const inFlightGenerations = new Map<string, Promise<DailyNewsBriefing | null>>();
const usedMorningUrlsByDate = new Map<string, Set<string>>();
let cacheLoaded = false;

function normalizeNewsCustomInstructions(raw?: string): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 1200);
}

function getNewsCustomSignature(cleanCustom: string): string {
  if (!cleanCustom) return 'default';
  return crypto.createHash('sha256').update(`v4:${cleanCustom}`).digest('hex').slice(0, 12);
}

function makeBriefingCacheKey(slotId: string, customSig: string): string {
  return customSig === 'default' ? slotId : `${slotId}__${customSig}`;
}

function isSportsHeadline(title: string): boolean {
  return /\b(nba|nfl|mlb|nhl|ncaa|ivy\s*league|uefa|fifa|premier league|champions league|la liga|bundesliga|serie a|football|soccer|basketball|baseball|tennis|golf|cricket|rugby|boxing|ufc|f1|formula 1|playoffs|quarterback|touchdown|goalkeeper|striker|coach|transfer)\b/i.test(title);
}

function buildCustomNewsRssUrl(cleanCustom: string): string | null {
  if (!cleanCustom) return null;
  const kinyarwandaTopicMap: Record<string, string> = {
    ikoranabuhanga: 'technology',
    telefone: 'smartphone',
    telefoni: 'smartphone',
    amaterefoni: 'smartphone',
    mudasobwa: 'computer',
    imikino: 'sports',
    siporo: 'sports',
    umupira: 'football',
    amaguru: 'football',
    ubukungu: 'economy',
    ubuzima: 'health',
    politiki: 'politics',
    ubwenge: 'AI',
    ubukorano: 'AI',
    imodoka: 'automotive',
    ingufu: 'energy',
    amashanyarazi: 'energy',
    ubucuruzi: 'business',
    amafaranga: 'finance',
  };

  const stopWords = new Set([
    'amakuru', 'jya', 'wibanda', 'wibande', 'wibanza', 'cyane', 'kuri', 'ku', 'mu', 'muri', 'na', 'no', 'n',
    'nshaka', 'ndifuza', 'shaka', 'ko', 'uzajya', 'ajya', 'zajya', 'izajya', 'umpa', 'mpere', 'unyohereze',
    'nyohereza', 'ohereza', 'gusa', 'kandi', 'ariko', 'cyangwa', 'yerekeye', 'yerekeyeho', 'bijyanye', 'birebana',
    'ibyerekeye', 'byerekeye', 'byiriwe', 'byavugwaga', 'yiriwe', 'yavugwaga', 'avugwa', 'bivugwa', 'zasohotse',
    'yasohotse', 'basohoye', 'asohoka', 'mashya', 'masha', 'amashya', 'agezweho', 'bigezweho', 'neza', 'uko',
    'wandika', 'wandike', 'incamake', 'muzi', 'kwisi', 'isi', 'yose', 'y', 'ya', 'wa', 'ba', 'za', 'rya', 'bya',
    'nk', 'nka', 'ayo', 'aya', 'ibyo', 'ibi', 'ibishya', 'ibintu', 'mbwira', 'umbwire', 'ushyire', 'uburyo',
    'ubwoko', 'nkuko', 'kubona', 'kumenya', 'ziza', 'yiza', 'meza', 'byose', 'hose', 'kose', 'hano', 'noneho',
    'ubu', 'ejo', 'ijoro', 'munsi', 'umunsi', 'amanywa', 'mugitondo', 'nimugoroba', 'isaha', 'amasaha', 'ryari',
    'igihe', 'buri', 'byinshi', 'imibare', 'amanota', 'yihariye', 'cyari', 'yari', 'ari', 'aba', 'iyo', 'aho',
    'news', 'focus', 'about', 'only', 'please', 'write', 'send', 'always', 'give', 'tell', 'want', 'prefer',
    'update', 'updates', 'latest', 'fresh', 'today', 'report', 'briefing', 'summary', 'format', 'topic', 'topics',
    'bullet', 'points', 'short', 'detailed', 'style', 'tone', 'more', 'most', 'very', 'just', 'with', 'related',
    'from', 'into', 'that', 'this', 'the', 'and', 'for', 'you', 'your', 'are', 'have', 'will', 'new', 'using',
  ]);

  const rawTokens = cleanCustom
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);

  const uniqueTokens: string[] = [];
  const seen = new Set<string>();
  for (const rawTok of rawTokens) {
    const low = rawTok.toLowerCase();
    if (stopWords.has(low)) continue;
    const mapped = kinyarwandaTopicMap[low] || rawTok;
    if (mapped.length < 2) continue;
    // Skip unknown non-ASCII/long Kinyarwanda words that weren't in the topic map to avoid random fuzzy matches
    const isMappedTopic = Boolean(kinyarwandaTopicMap[low]);
    const isShortAcronym = /^(ai|uk|us|eu|ev|5g|f1)$/i.test(mapped);
    if (!isMappedTopic && !isShortAcronym && mapped.length < 3) continue;
    if (!isMappedTopic && /^(kug|kub|kumen|kwib|guha|gush|bya|iby|muri|uko|iyo)/.test(low)) continue;

    const dedupKey = mapped.toLowerCase();
    if (!seen.has(dedupKey)) {
      seen.add(dedupKey);
      uniqueTokens.push(mapped);
    }
    if (uniqueTokens.length >= 6) break;
  }
  if (uniqueTokens.length === 0) return null;
  const query = `(${uniqueTokens.map((t) => encodeURIComponent(t)).join('+OR+')})+when:1d`;
  return `https://news.google.com/rss/search?q=${query}&hl=en&gl=US&ceid=US:en`;
}

function decodeXmlEntities(text: string): string {
  return String(text || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rsquo;/g, '’')
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&hellip;/g, '…')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = Number(dec);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .trim();
}

const SCHEDULER_WRAPPER_HOSTS = new Set([
  'news.google.com',
  'vertexaisearch.cloud.google.com',
  'grounding.googleapis.com',
  'google.com',
]);

const SCHEDULER_PUBLISHER_DOMAINS: Array<[RegExp, string]> = [
  [/\binyarwanda\b/i, 'inyarwanda.com'],
  [/\bigihe\b/i, 'igihe.com'],
  [/\bkigali\s*today\b/i, 'kigalitoday.com'],
  [/\bnew\s*times\b/i, 'newtimes.co.rw'],
  [/\bkt\s*press\b/i, 'ktpress.co.rw'],
  [/\bvariety\b/i, 'variety.com'],
  [/\btechcrunch\b/i, 'techcrunch.com'],
  [/\bventurebeat\b/i, 'venturebeat.com'],
  [/\b(?:mit\s+)?technology\s*review\b/i, 'technologyreview.com'],
  [/\b(?:bbc(?:\s*sport|\s*news)?)\b/i, 'bbc.com'],
  [/\bespn(?:\s*fc)?\b/i, 'espn.co.uk'],
  [/\bsupersport\b/i, 'supersport.com'],
  [/\bsky\s*sports?\b/i, 'skysports.com'],
  [/\bai\s*weekly\b/i, 'aiweekly.co'],
  [/\breuters\b/i, 'reuters.com'],
  [/\bal\s*jazeera\b/i, 'aljazeera.com'],
  [/\bthe\s*verge\b/i, 'theverge.com'],
  [/\bars\s*technica\b/i, 'arstechnica.com'],
  [/\bcnbc\b/i, 'cnbc.com'],
  [/\bbloomberg\b/i, 'bloomberg.com'],
  [/\bbusiness\s*standard\b/i, 'business-standard.com'],
  [/\bustr\b/i, 'ustr.gov'],
  [/\bfx\s*street\b|\bfxstreet\b/i, 'fxstreet.com'],
  [/\bforex\s*live\b|\bforexlive\b/i, 'forexlive.com'],
  [/\bdaily\s*fx\b|\bdailyfx\b/i, 'dailyfx.com'],
];

function resolveSchedulerPublisherDomain(opts: {
  url?: string;
  sourceHostUrl?: string;
  title?: string;
  sourceName?: string;
}): string {
  const tryHost = (raw?: string): string => {
    if (!raw) return '';
    try {
      return new URL(raw).hostname.replace(/^www\./i, '').toLowerCase();
    } catch {
      return '';
    }
  };
  const hSource = tryHost(opts.sourceHostUrl);
  if (hSource && !SCHEDULER_WRAPPER_HOSTS.has(hSource)) return hSource;
  const hUrl = tryHost(opts.url);
  if (hUrl && !SCHEDULER_WRAPPER_HOSTS.has(hUrl)) return hUrl;
  const cleanTitle = String(opts.title || '').trim();
  const domainMatch = cleanTitle.match(/^([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\s|$|\/|:)/i);
  if (domainMatch?.[1]) {
    const d = domainMatch[1].replace(/^www\./i, '').toLowerCase();
    if (!SCHEDULER_WRAPPER_HOSTS.has(d)) return d;
  }
  const combined = `${opts.sourceName || ''} ${cleanTitle}`;
  for (const [rx, dom] of SCHEDULER_PUBLISHER_DOMAINS) {
    if (rx.test(combined)) return dom;
  }
  return hUrl || hSource || '';
}

function loadCacheFromDisk() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    if (!fs.existsSync(CACHE_FILE_PATH)) return;
    const raw = fs.readFileSync(CACHE_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
      for (const item of parsed) {
        if (item && typeof item.slotId === 'string' && typeof item.body === 'string' && (item.generatedAtMs || 0) >= cutoff) {
          const cachedItem = item as CachedDailyNewsBriefing;
          const cacheKey = makeBriefingCacheKey(cachedItem.slotId, cachedItem.customSig || 'default');
          briefingCache.set(cacheKey, cachedItem);
          if (item.slotKey === 'morning_tech' && Array.isArray(item.sources)) {
            usedMorningUrlsByDate.set(
              item.kigaliDate,
              new Set(item.sources.map((s: any) => String(s?.url || '')).filter(Boolean))
            );
          }
        }
      }
    }
  } catch (err) {
    console.warn('[NewsScheduler] Unable to load disk cache:', err);
  }
}

function saveCacheToDisk() {
  try {
    const cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    const items = Array.from(briefingCache.values()).filter((it) => it.generatedAtMs >= cutoff);
    briefingCache.clear();
    for (const it of items) {
      const cacheKey = makeBriefingCacheKey(it.slotId, it.customSig || 'default');
      briefingCache.set(cacheKey, it);
    }
    fs.writeFileSync(CACHE_FILE_PATH, JSON.stringify(items), 'utf8');
  } catch (err) {
    console.warn('[NewsScheduler] Unable to save disk cache:', err);
  }
}

function isTechOrAiArticle(title: string): boolean {
  return /\b(ai|artificial intelligence|openai|chatgpt|gpt-\d|gpt\s*\d|anthropic|claude|gemini|deepmind|llm|machine learning|nvidia|semiconductor|chipmaker|tsmc|apple|iphone|ios|android|google|microsoft|meta|tesla|cybersecurity|ransomware|hacker|software|startup|silicon valley|robotics|robot|quantum|tech|gadget|smartphone|vr|ar)\b/i.test(title);
}

async function fetchRssUrl(
  rssUrl: string,
  timeoutMs = 4500,
  fallbackSourceName = '',
  urlFilter?: (url: string, title: string) => boolean
): Promise<RssArticleItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(rssUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
    });
    if (!response.ok) return [];
    const xml = await response.text();
    const itemMatches = [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g)].slice(0, 16);
    const out: RssArticleItem[] = [];
    for (const match of itemMatches) {
      const block = match[1];
      const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '';
      const rawDesc = block.match(/<description>([\s\S]*?)<\/description>/)?.[1] || '';
      const rawLink = block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '';
      const rawDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '';
      const rawSource = block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || '';
      const sourceUrl = block.match(/<source[^>]*url="([^"]+)"/)?.[1] || '';

      const title = decodeXmlEntities(rawTitle)
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const description = decodeXmlEntities(rawDesc)
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 450);
      const url = decodeXmlEntities(rawLink) || decodeXmlEntities(sourceUrl);
      const pubDate = decodeXmlEntities(rawDate);
      const sourceName = decodeXmlEntities(rawSource) || fallbackSourceName;
      const parsedMs = pubDate ? Date.parse(pubDate) : Date.now();
      const pubMs = Number.isFinite(parsedMs) ? parsedMs : Date.now();

      if (title && url && (!urlFilter || urlFilter(url, title))) {
        const domain = resolveSchedulerPublisherDomain({
          url,
          sourceHostUrl: decodeXmlEntities(sourceUrl),
          title,
          sourceName,
        });
        out.push({
          title,
          ...(description && !description.startsWith(title.slice(0, 24)) ? { description } : {}),
          url,
          pubDate,
          pubMs,
          sourceName,
          ...(domain ? { domain } : {}),
        });
      }
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFreshRssForSlot(
  slotKey: DailyNewsSlotKey,
  kigaliDate: string,
  cleanCustomNews = ''
): Promise<RssArticleItem[]> {
  const nowMs = Date.now();
  const maxAgeHours = slotKey === 'evening_tech' ? 30 : 18;
  const minPubMs = nowMs - maxAgeHours * 3600 * 1000;

  const baseFeedUrls =
    slotKey === 'afternoon_sports_analysis'
      ? [
          // In-depth European & World Football Club Analysis, tactics & transfers
          'https://news.google.com/rss/search?q=(%22tactical+analysis%22+OR+%22football+analysis%22+OR+%22match+preview%22+OR+%22Premier+League%22+OR+%22Champions+League%22+OR+%22Real+Madrid%22+OR+%22Barcelona%22+OR+%22Arsenal%22+OR+%22Manchester+City%22+OR+%22Liverpool%22+OR+%22Bayern+Munich%22)+when:1d&hl=en&gl=US&ceid=US:en',
          'https://news.google.com/rss/search?q=(football+tactics+OR+club+analysis+OR+manager+analysis+OR+squad+depth+OR+transfer+analysis)+when:1d&hl=en&gl=GB&ceid=GB:en',
          'https://news.google.com/rss/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRFp1ZEdvU0FtVnVHZ0pWVXlnQVAB?hl=en-US&gl=US&ceid=US:en',
        ]
      : slotKey === 'noon_world'
      ? [
          // World general news + Sports + Rwanda/Africa breaking news (1d recency filter)
          'https://news.google.com/rss/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRGx1YlY4U0FtVnVHZ0pWVXlnQVAB?hl=en-US&gl=US&ceid=US:en',
          'https://news.google.com/rss/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRFp1ZEdvU0FtVnVHZ0pWVXlnQVAB?hl=en-US&gl=US&ceid=US:en',
          'https://news.google.com/rss/search?q=(Rwanda+OR+Africa+OR+world+breaking+news+OR+football+OR+Champions+League+OR+Premier+League)+when:1d&hl=en&gl=RW&ceid=RW:en',
        ]
      : slotKey === 'evening_rwanda'
      ? [
          // Rwanda regional & national news across Kigali & all provinces (today)
          'https://news.google.com/rss/search?q=(Rwanda+OR+Kigali+OR+Musanze+OR+Rubavu+OR+Huye+OR+Rusizi+OR+Nyagatare+OR+Muhanga+OR+Rwamagana+OR+Karongi)+when:1d&hl=en&gl=RW&ceid=RW:en',
          'https://news.google.com/rss/search?q=(Rwanda+news+OR+IGIHE+OR+%22Kigali+Today%22+OR+RBA+OR+%22New+Times+Rwanda%22+OR+Umuseke)+when:1d&hl=en&gl=RW&ceid=RW:en',
          'https://news.google.com/rss/search?q=(Rwanda+OR+%22Northern+Province%22+OR+%22Southern+Province%22+OR+%22Eastern+Province%22+OR+%22Western+Province%22+OR+Amajyaruguru+OR+Amajyepfo+OR+Iburasirazuba+OR+Iburengerazuba)+when:1d&hl=en&gl=RW&ceid=RW:en',
        ]
      : slotKey === 'evening_tech'
      ? [
          // Global Showbiz & Entertainment (Artists, Music, Celebrities, Concerts, Awards)
          'https://news.google.com/rss/search?q=(entertainment+OR+music+OR+celebrity+OR+Hollywood+OR+Billboard+OR+Grammy+OR+concert+OR+album+OR+singer+OR+Afrobeats)+when:1d&hl=en&gl=US&ceid=US:en',
          // Global Movies, Film, Series, Dance & Pop Culture
          'https://news.google.com/rss/search?q=(movies+OR+cinema+OR+%22box+office%22+OR+Netflix+OR+film+OR+trailer+OR+dance+OR+choreography+OR+showbiz)+when:1d&hl=en&gl=US&ceid=US:en',
          // Rwanda Showbiz, Artists, Music, Film, Dance & Entertainment
          'https://news.google.com/rss/search?q=(InyaRwanda+OR+%22Rwanda+music%22+OR+%22Rwandan+artist%22+OR+imyidagaduro+OR+%22Rwanda+showbiz%22+OR+%22Rwanda+entertainment%22+OR+%22Bruce+Melodie%22+OR+%22The+Ben%22+OR+Meddy+OR+Kigali+concert)+when:2d&hl=en&gl=RW&ceid=RW:en',
        ]
      : [
          // Technology & AI global breaking news (overnight or today)
          'https://news.google.com/rss/search?q=(%22artificial+intelligence%22+OR+OpenAI+OR+Google+AI+OR+Anthropic+OR+new+AI+model+OR+AI+release)+when:1d&hl=en&gl=US&ceid=US:en',
          'https://news.google.com/rss/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRGRqTVhZU0FtVnVHZ0pWVXlnQVAB?hl=en-US&gl=US&ceid=US:en',
          'https://news.google.com/rss/search?q=(technology+news+OR+software+update+OR+cybersecurity+OR+Apple+OR+Microsoft+OR+Nvidia+OR+Meta)+when:1d&hl=en&gl=US&ceid=US:en',
        ];

  // Additional trusted domain feeds per scheduled slot (merged with existing feeds — never replaces existing search)
  const approvedDomainFeedSpecs: Array<{
    url: string;
    fallbackSourceName?: string;
    urlFilter?: (url: string, title: string) => boolean;
  }> =
    slotKey === 'afternoon_sports_analysis'
      ? [
          {
            url: 'https://news.google.com/rss/search?q=(site:bbc.com/sport/football+OR+site:espn.co.uk/football+OR+site:supersport.com+OR+site:kigalitoday.com/imikino)+when:2d&hl=en&gl=GB&ceid=GB:en',
          },
          {
            url: 'https://feeds.bbci.co.uk/sport/football/rss.xml',
            fallbackSourceName: 'BBC Sport Football',
          },
          {
            url: 'https://www.kigalitoday.com/spip.php?page=backend',
            fallbackSourceName: 'Kigali Today Imikino',
            urlFilter: (u, t) => /\/imikino\b/i.test(u) || isSportsHeadline(t),
          },
        ]
      : slotKey === 'noon_world'
      ? [
          {
            url: 'https://news.google.com/rss/search?q=(site:bbc.com/sport/football+OR+site:espn.co.uk/football+OR+site:supersport.com+OR+site:kigalitoday.com/imikino+OR+site:igihe.com)+when:1d&hl=en&gl=RW&ceid=RW:en',
          },
          {
            url: 'https://feeds.bbci.co.uk/sport/football/rss.xml',
            fallbackSourceName: 'BBC Sport Football',
          },
          {
            url: 'https://www.kigalitoday.com/spip.php?page=backend',
            fallbackSourceName: 'Kigali Today',
          },
        ]
      : slotKey === 'evening_rwanda'
      ? [
          {
            url: 'https://news.google.com/rss/search?q=(site:igihe.com+OR+site:kigalitoday.com+OR+site:inyarwanda.com)+when:2d&hl=en&gl=RW&ceid=RW:en',
          },
          {
            url: 'https://www.kigalitoday.com/spip.php?page=backend',
            fallbackSourceName: 'Kigali Today',
          },
        ]
      : slotKey === 'evening_tech'
      ? [
          {
            url: 'https://news.google.com/rss/search?q=(site:inyarwanda.com+OR+site:igihe.com+OR+site:variety.com)+(showbiz+OR+entertainment+OR+music+OR+film+OR+movie+OR+celebrity+OR+imyidagaduro+OR+abahanzi+OR+indirimbo+OR+filime)+when:2d&hl=en&gl=RW&ceid=RW:en',
          },
          {
            url: 'https://news.google.com/rss/search?q=(site:variety.com+OR+site:inyarwanda.com)+when:2d&hl=en&gl=US&ceid=US:en',
          },
        ]
      : [
          {
            url: 'https://news.google.com/rss/search?q=(site:techcrunch.com/category/artificial-intelligence+OR+site:venturebeat.com+OR+site:technologyreview.com/topic/artificial-intelligence)+when:2d&hl=en&gl=US&ceid=US:en',
          },
          {
            url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed/',
            fallbackSourceName: 'MIT Technology Review',
          },
        ];

  const includeAiWeekly =
    slotKey === 'morning_tech' ||
    isAiNewsQuery(cleanCustomNews);

  const customFeedUrl = buildCustomNewsRssUrl(cleanCustomNews);
  const customPromise = customFeedUrl
    ? fetchRssUrl(customFeedUrl).then((items) =>
        items.map((it) => ({ ...it, fromCustomQuery: true }))
      )
    : Promise.resolve([] as RssArticleItem[]);
  const aiWeeklyPromise = includeAiWeekly
    ? fetchAiWeeklyItems(1800).catch(() => [])
    : Promise.resolve([]);

  const [customItems, aiWeeklyItems, domainFeedBatches, baseArrays] = await Promise.all([
    customPromise,
    aiWeeklyPromise,
    Promise.all(
      approvedDomainFeedSpecs.map((spec) =>
        fetchRssUrl(spec.url, 4500, spec.fallbackSourceName || '', spec.urlFilter)
      )
    ),
    Promise.all(baseFeedUrls.map((u) => fetchRssUrl(u))),
  ]);

  const domainExtraRaw = domainFeedBatches.flat();
  const baseRaw = baseArrays.flat();
  const seenKeys = new Set<string>();
  const morningUsed = slotKey === 'evening_tech' ? (usedMorningUrlsByDate.get(kigaliDate) || new Set<string>()) : new Set<string>();
  const customAsksSports = Boolean(
    cleanCustomNews && /\b(sport|sports|siporo|imikino|football|soccer|umupira|arsenal|chelsea|liverpool|barcelona|madrid|bayern|psg|nba|mlb|nfl|uefa|premier|champions)\b/i.test(cleanCustomNews)
  );
  const isTechSlot = slotKey === 'morning_tech';

  const filterList = (list: RssArticleItem[], isCustom: boolean): RssArticleItem[] => {
    const kept: RssArticleItem[] = [];
    for (const item of list) {
      if (item.pubMs < minPubMs) continue;
      if (!isCustom && (slotKey === 'noon_world' || slotKey === 'afternoon_sports_analysis') && isTechOrAiArticle(item.title)) continue;
      if (!isCustom && slotKey === 'evening_tech' && isSportsHeadline(item.title)) continue;
      if (isCustom && isTechSlot && !customAsksSports && isSportsHeadline(item.title) && !isTechOrAiArticle(item.title)) continue;
      if (slotKey === 'evening_tech' && morningUsed.has(item.url)) continue;

      const normTitle = item.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48);
      if (!normTitle || seenKeys.has(normTitle) || seenKeys.has(item.url)) continue;
      seenKeys.add(normTitle);
      seenKeys.add(item.url);
      kept.push(item);
    }
    kept.sort((a, b) => b.pubMs - a.pubMs);
    return kept;
  };

  // Convert fresh AI Weekly Live Alerts + recent (<= 7d) issues into candidate items without stealing all slots from Google News RSS
  const aiWeeklyMaxIssueAgeMs = 7 * 24 * 3600 * 1000;
  const aiWeeklyMapped: RssArticleItem[] = [];
  for (const aw of aiWeeklyItems) {
    if (!aw?.title || !aw?.url) continue;
    if (slotKey === 'evening_tech' && morningUsed.has(aw.url)) continue;
    const isFreshAlert = aw.kind === 'live_alert';
    const isRecentIssue = nowMs - aw.pubMs <= aiWeeklyMaxIssueAgeMs;
    if (!isFreshAlert && !isRecentIssue) continue;

    const normTitle = aw.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 48);
    if (!normTitle || seenKeys.has(normTitle) || seenKeys.has(aw.url)) continue;
    seenKeys.add(normTitle);
    seenKeys.add(aw.url);
    aiWeeklyMapped.push({
      title: aw.title,
      ...(aw.description ? { description: aw.description } : {}),
      url: aw.url,
      pubDate: aw.pubDate || new Date(aw.pubMs).toUTCString(),
      pubMs: aw.pubMs,
      sourceName: aw.sourceName,
      fromCustomQuery: isAiNewsQuery(cleanCustomNews),
    });
    if (aiWeeklyMapped.length >= 4) break;
  }

  const keptCustom = filterList(customItems, true).slice(0, 4);
  const keptDomainExtra = filterList(domainExtraRaw, false).slice(0, 5);
  const remainingSlots = Math.max(0, 14 - keptCustom.length - aiWeeklyMapped.length - keptDomainExtra.length);
  const keptBase = filterList(baseRaw, false).slice(0, remainingSlots);
  return [...keptCustom, ...aiWeeklyMapped, ...keptDomainExtra, ...keptBase].slice(0, 14);
}

function buildBriefingPreview(text: string): string {
  const clean = text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > 140 ? `${clean.slice(0, 137)}...` : clean;
}

function buildNewsGenerationPrompt(
  slotKey: DailyNewsSlotKey,
  kigaliDate: string,
  displayDateRw: string,
  rssItems: RssArticleItem[],
  cleanCustomNews = ''
): { systemInstruction: string; userPrompt: string } {
  const nowKigaliTime = new Date().toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Kigali',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const articlesBlock = rssItems.length > 0
    ? rssItems
        .map((it, idx) => {
          const kigaliPub = new Date(it.pubMs).toLocaleString('en-GB', {
            timeZone: 'Africa/Kigali',
            month: 'short',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          });
          const descSuffix = it.description ? ` — Summary: ${it.description}` : '';
          return `${idx + 1}. "${it.title}"${it.sourceName ? ` (${it.sourceName})` : ''} [Published Kigali: ${kigaliPub}]${descSuffix} — ${it.url}`;
        })
        .join('\n')
    : '(No pre-fetched RSS rows; rely strictly on verified Google Search results from the last 14 hours only.)';

  const customInstructionsBlock = cleanCustomNews
    ? `\n\nUSER'S CUSTOM INSTRUCTION NEWS (PREFERENCES):
"""
${cleanCustomNews}
"""
- Prioritize topics, companies, teams, or formatting/tone requested above ONLY when verified fresh articles about them actually exist in the sources below or live search results.
- STRICT TRUTHFULNESS: NEVER lie, fabricate, exaggerate, or force-fit a story to satisfy a custom preference. Only state facts explicitly confirmed in the verified sources.
- CRITICAL: NEVER output a message saying "Nta makuru mashya ahari / yihariye" ("no news available") as long as there are verified fresh articles for this time slot!
- If today's fresh stories cover other major verified developments in this time slot (e.g., Nvidia, Meta, Apple, AI, sports, world news) rather than one specific custom keyword, STILL report 4 to 6 real, well-verified breaking news items from the provided sources in the user's preferred style.`
    : '';

  const systemInstruction = `You are Izi AI, Rwanda's intelligent WhatsApp-style assistant created by Uwumukiza Kevin.
You are sending a scheduled daily news briefing in authentic, natural, grammatically fluent Rwandan Kinyarwanda (Ikinyarwanda cy'umwimerere).
STRICT FRESHNESS & TRUTHFULNESS RULE (AMAKURU Y'UKURI AHAGAZEHO NEZA):
- Current Rwanda time is ${displayDateRw} (${kigaliDate}) at ${nowKigaliTime} (Africa/Kigali).
- ONLY report genuinely BREAKING / FRESH, REAL news from the last 12 to 16 hours. NEVER include old news from days, weeks, or years ago.
- ZERO HALLUCINATION / NTUKABESHYE: Base EVERY single fact, name, score, figure, date, and claim STRICTLY on the verified live articles / Google Search grounding results provided. NEVER invent, guess, extrapolate, or fabricate any news, quotes, releases, or numbers. If a detail is not explicitly confirmed in the verified sources, DO NOT include it.
- DEPTH & CLARITY RULE (UBUSOBANURO BURAMBUYE KANDI BWUMVIKANA):
  * Write 4 to 6 rich, thoroughly explained bullet points—NEVER write brief, vague 1-sentence bullets!
  * Each bullet MUST begin with a clear bold headline (e.g., • **Umutwe w'inkuru usobanutse:** ) followed by 3 to 4 detailed, clear, informative sentences in fluent Rwandan Kinyarwanda.
  * In every bullet, explain the full story clearly using confirmed details from the sources or live Google Search: WHO is involved (names of people, leaders, companies, clubs, or players), WHAT specific products, programs, decisions, scores, or numbers were announced, WHERE/WHEN it happened, and WHY it matters or the full context—so the reader genuinely understands each point completely.
  * INLINE SOURCE CITATION TOKENS: At the very end of each story's paragraph body, append the zero-based citation token [[src:index]] corresponding to the item index from the provided articles list above (where item 1. is index 0, item 2. is index 1, etc.). Never print raw URLs or [Source: ...].
  * NO DUPLICATE BULLETS: Never split the same event/company into two overlapping bullets unless covering truly separate announcements; merge related facts into one strong, complete bullet and cover distinct stories in the others.
  * End with "Niba wifuza, nshobora:" followed by 2 concrete follow-up bullet options tailored to the exact stories you just reported.${customInstructionsBlock}`;

  if (slotKey === 'morning_tech') {
    return {
      systemInstruction,
      userPrompt: `Tegura ubutumwa bwa mugitondo saa kumi n'ebyiri (06:00 AM Rwanda) bw'amakuru mashya y'IKORANABUHANGA n'UBWENGE BUKORANO (AI) yavugwaga muri iri joro ku isi yose.
Ibyo ubandikaho:
- Tangira uti: "Mwaramutse neza! ☀️💻 Dore amakuru mashya y'ikoranabuhanga na AI yavugwaga muri iri joro ku isi:"
- Garagaza gusa inkuru 4-6 zitandukanye z'ibintu bishya byasohotse cyangwa byavugwaga muri iri joro: AI nshya zasohotse, ibishya byongewe muri AI zisanzwe (ChatGPT, Gemini, Claude, n'izindi), porogaramu nshya, ibikoresho by'ikoranabuhanga, cyangwa umutekano w'ikoranabuhanga.
- Mu gushaka amakuru kuri Google Search cyangwa mu nkuru zahaweho hano, usibye amasoko asanzwe ukoresha, genzura kandi wifashishe n'izi mbuga za AI zizewe: techcrunch.com/category/artificial-intelligence, venturebeat.com, technologyreview.com/topic/artificial-intelligence.
- Buri ngingo igomba kugira umutwe w'umukara (bold) n'interuro 3 kugeza kuri 4 zisobanura inkuru mu buryo burambuye kandi bwumvikana neza (amazina y'ibikoresho, abayobozi, ibigo, impamvu n'icyo bivuze).
- NTUSHIRMO amakuru ashaje cyangwa gusubiramo inkuru imwe kabiri.
- Soza uvuga uti "Niba wifuza, nshobora:" maze utange ibintu 2 wabasobanurira birambuye ku nkuru zivuzwe haruguru.

AMAKURU MASHYA YABONETSE KURI INTERNET:
${articlesBlock}`,
    };
  }

  if (slotKey === 'noon_world') {
    return {
      systemInstruction,
      userPrompt: `Tegura ubutumwa bwa saa sita z'amanywa (12:00 PM Rwanda) bw'amakuru ASANZWE mashya ku isi hose, mu Rwanda/Afurika, n'ay'IMIKINO (Sport).
ITEGEKO RIKOMEYE:
- HATARIMO IKORANABUHANGA NA BUSA (NO technology news, NO AI news, NO apps/phones/software/cyber news).
- Tangira uti: "Mwiriwe neza! 🌍⚽ Dore amakuru mashya y'isi n'imikino (Sport) agezweho kuri uyu munsi saa sita:"
- Vuga inkuru 4-6 zitandukanye z'imikino (football, shampiyona, imikino y'uyu munsi/ijoro ryashize), ubukungu, politiki cyangwa amakuru akomeye yo mu Rwanda, Afurika n'ahandi ku isi. Buri ngingo yisobanure mu buryo burambuye kandi bwumvikana (interuro 3-4 z'ukuri zirimo amazina, ahantu, amatariki n'icyo bivuze).
- Mu gushaka amakuru, usibye amasoko asanzwe ukoresha, genzura kandi wifashishe n'izi mbuga zizewe: bbc.com/sport/football, espn.co.uk/football, supersport.com, kigalitoday.com/imikino, igihe.com.
- NTUSHIRMO amakuru ashaje cyangwa gusubiramo inkuru imwe.
- Soza uvuga uti "Niba wifuza, nshobora:" maze utange ibintu 2 wabasobanurira birambuye ku nkuru zivuzwe.

AMAKURU MASHYA YABONETSE KURI INTERNET:
${articlesBlock}`,
    };
  }

  if (slotKey === 'afternoon_sports_analysis') {
    return {
      systemInstruction,
      userPrompt: `Tegura ubutumwa bwa saa cyenda z'amanywa (15:00 / 3:00 PM Rwanda) bw'UBUSESENGUZI NYABWO BW'AMAKIPE N'IMIKINO YO KU ISI (Sports & Football Tactical Analysis).
ITEGEKO RIKOMEYE RY'UBUSESENGUZI NYABWO:
- Iki ntabwo ari amakuru asanzwe gusa y'amanota cyangwa ibitego—ahubwo ni UBUSESENGUZI BUHAMYE ("Ubusesenguzi nyabwo bw'amakipe n'abatoza").
- Ibanze cyane ku makipe yo ku mugabane w'Uburayi (Premier League mu Bwongereza, UEFA Champions League, La Liga muri Esipanye, Serie A mu Butaliyani, Bundesliga mu Budage, amakipe nka Real Madrid, Barcelona, Arsenal, Manchester City, Liverpool, Chelsea, Bayern Munich, PSG, n'ayandi), ariko uvanzemo n'ubusesenguzi bucye ku yandi makipe akomeye yo ku yindi migabane (Afurika nka CAF Champions League, Amerika y'Epfo, cyangwa Saudi Pro League) mu buryo buringaniye.
- Mu gushaka ubusesenguzi n'amakuru, usibye amasoko asanzwe ukoresha, genzura kandi wifashishe n'izi mbuga za football zizewe: bbc.com/sport/football, espn.co.uk/football, supersport.com, kigalitoday.com/imikino.
- Tanga ubusesenguzi bw'ukuri burambuye (interuro 3-4 kuri buri ngingo zisobanutse neza) ku byiriwe bivugwa uyu munsi mbere ya saa cyenda:
  * Imyiteguro n'ingamba z'abatoza n'amakipe (tactical breakdown, formations, ibisubizo bya tekiniki mu kibuga).
  * Ubusesenguzi ku mikinire n'ubushobozi bw'abakinnyi, n'imvune z'ingenzi zizahindura imikinire y'ikipe.
  * Ubusesenguzi ku isoko ry'abakinnyi (transfers, amasezerano, cyangwa gahunda zo kubaka ikipe).
  * Uko amakipe ahagaze n'ubusesenguzi ku mikino ikomeye yegereje.
- Tangira uti: "Mwiriwe neza! ⚽📊 Dore ubusesenguzi bwimbitse bw'amakipe n'imikino yo ku isi (by'umwihariko ku mugabane w'Uburayi) bwiriwe buvugwa uyu munsi:"
- NTUSHIRMO amakuru ashaje cyangwa iby'ikoranabuhanga/AI.
- Soza uvuga uti "Niba wifuza, nshobora:" maze utange ibintu 2 wabasobanurira birambuye ku makipe cyangwa imikino yavuzwe.

UBUSESENGUZI BUKOMEYE BWAVUZWE KURI INTERNET UYU MUNSI:
${articlesBlock}`,
    };
  }

  if (slotKey === 'evening_rwanda') {
    return {
      systemInstruction,
      userPrompt: `Tegura ubutumwa bwa saa mbiri z'umugoroba (20:00 / 8:00 PM Rwanda) bw'AMAKURU MASHYA YO MU RWANDA HOSE N'UKO BYIRIWE BYIFASHE HIRYA NO HINO MU DUCE DUTANDUKANYE TW'IGIHUGU uyu munsi.
Ibyo ubandikaho:
- Tangira uti: "Mwiriwe neza! 🇷🇼📰 Dore amakuru mashya yo mu Rwanda hose n'uko byiriwe byifashe hirya no hino mu duce tw'igihugu uyu munsi:"
- Ibanze ku makuru nyayo kandi mashya (ingingo 4-6 zitandukanye, buri yose ifite umutwe w'umukara n'interuro 3-4 zisobanutse neza) yiriwe avugwa uyu munsi mu Rwanda mbere ya saa mbiri: mu Mujyi wa Kigali no mu ntara zose (Amajyaruguru, Amajyepfo, Iburasirazuba, Iburengerazuba — uturere nka Musanze, Rubavu, Huye, Rusizi, Nyagatare, Muhanga, Rwamagana, Karongi, n'ahandi habonetse inkuru z'ukuri).
- Mu gushaka amakuru yo mu Rwanda, usibye amasoko asanzwe ukoresha, genzura kandi wifashishe n'izi mbuga zo mu Rwanda zizewe: igihe.com, kigalitoday.com, inyarwanda.com.
- Vuga ibyiriwe bibera mu Rwanda mu bukungu, iterambere, ibikorwaremezo, ubuhinzi, uburezi, ubuzima, imibereho y'abaturage, umutekano, ibyemezo by'inzego cyangwa imikino/umuco mu Rwanda (uhereye ku makuru y'ukuri yiriwe avugwa uyu munsi gusa).
- NTUKABESHYE, NTUKARANGAGE, kandi NTUSHIRMO amakuru ashaje y'iminsi yashize cyangwa ayo hanze atari ayo mu Rwanda.
- Soza uvuga uti "Niba wifuza, nshobora:" maze utange ibintu 2 wabasobanurira birambuye ku turere cyangwa inkuru zo mu Rwanda zavuzwe.

AMAKURU MASHYA YO MU RWANDA YABONETSE KURI INTERNET:
${articlesBlock}`,
    };
  }

  return {
    systemInstruction,
    userPrompt: `Tegura ubutumwa bwa saa kumi n'ebyiri z'umugoroba (18:00 / 6:00 PM Rwanda) bw'AMAKURU MASHYA YA SHOWBIZ N'IMYIDAGADURO (Abahanzi, Indirimbo, Filime, Imbyino/Dance, Ibitaramo n'Ibyamamare) yavugwaga uyu munsi.
Ibyo ubandikaho mu buryo burambuye kandi busobanutse neza cyane:
- Tangira uti: "Mwiriwe neza! 🎬🎤 Dore amakuru mashya ya Showbiz n'imyidagaduro (abahanzi, filime, imbyino n'ibyamamare) yavugwaga uyu munsi ku isi no mu Rwanda:"
- IGICE CYA 1 — SHOWBIZ KU MUGABANE W'ISI MURI RUSANGE (Ingingo 4 kugeza kuri 5 zihagije kandi zisobanuye neza cyane):
  * Vuga amakuru nyayo yavugwaga uyu munsi ku isi muri Showbiz: ibishya by'abahanzi n'indirimbo/album/ibitaramo, ibishya muri sinema na filime (Hollywood, Netflix, box office, series), imbyino zigezweho (dance/choreography), n'ibyaranze ibyamamare muri entertainment uyu munsi.
  * Buri ngingo igomba kugira umutwe w'umukara (bold) n'interuro 3 kugeza kuri 4 zisobanutse neza cyane zivuga amazina nyayo y'abahanzi, abakinnyi ba filime, ibikorwa/indirimbo/filime byabo, ibyabaye n'impamvu bivugwa uyu munsi.
- IGICE CYA 2 — UKO SHOWBIZ YO MU RWANDA IHAGAZE UYU MUNSI (Ingingo 1 kugeza kuri 2 zigufi ariko zisobanutse neza):
  * Nyuma y'amakuru yo ku isi, shyiraho agace ka Showbiz yo mu Rwanda kagaragaza uko imyidagaduro mu Rwanda ihagaze uyu munsi: amakuru mashya y'abahanzi nyarwanda, indirimbo nshya, ibitaramo, filime, imbyino cyangwa ibikorwa by'imyidagaduro byavuzwe uyu munsi mu Rwanda (uhereye ku makuru y'ukuri yabonetse gusa—ntukabeshye cyangwa ngo uhimbe!).
- Mu gushaka amakuru ya Showbiz, usibye amasoko asanzwe ukoresha, genzura kandi wifashishe n'izi mbuga za Showbiz zizewe: variety.com, inyarwanda.com, igihe.com.
- NTUSHIRMO amakuru ashaje, politiki zidasobanutse cyangwa AI/tech, kandi ntugasubiremo inkuru imwe kabiri.
- Ntugasoze ubaza umukoresha ngo agusubize muri iki gice cy'amakuru; soza gusa n'interuro ngufi ishimangira incamake ya showbiz y'uyu munsi.

AMAKURU MASHYA YA SHOWBIZ N'IMYIDAGADURO YABONETSE KURI INTERNET:
${articlesBlock}`,
  };
}

const NEWS_MODELS_TO_TRY = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
const modelKeyCooldownUntil = new Map<string, number>();
const invalidNewsApiKeys = new Set<string>();
const slotCooldownUntil = new Map<string, number>();
let globalQuotaCooldownUntil = 0;

function extractBriefingErrorDetails(err: unknown): {
  statusCode: number;
  message: string;
  isQuota: boolean;
  isNotFound: boolean;
  isInvalidKey: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  const statusCode = Number((err as any)?.status || (err as any)?.code || 0) || 0;
  const isQuota =
    statusCode === 429 ||
    /\b429\b|resource_exhausted|quota|rate[- ]?limit|too many requests/i.test(lower);
  const isNotFound =
    statusCode === 404 ||
    /\b404\b|not_found|no longer available/i.test(lower);
  const isInvalidKey =
    statusCode === 400 ||
    statusCode === 403 ||
    /api_key_invalid|api key not valid|permission_denied|expired.*key/i.test(lower);
  return { statusCode, message: raw, isQuota, isNotFound, isInvalidKey };
}

export async function generateOrGetBriefingForSlot(
  slotKey: DailyNewsSlotKey,
  kigaliDate: string,
  apiKeys: string[],
  forceGenerate = false,
  newsCustomInstructions = ''
): Promise<DailyNewsBriefing | null> {
  loadCacheFromDisk();
  const cleanCustomNews = normalizeNewsCustomInstructions(newsCustomInstructions);
  const customSig = getNewsCustomSignature(cleanCustomNews);
  const slotId = buildNewsSlotId(kigaliDate, slotKey);
  const cacheKey = makeBriefingCacheKey(slotId, customSig);

  const existing = briefingCache.get(cacheKey);
  if (existing && !forceGenerate && !(slotKey === 'evening_tech' && existing.category !== 'showbiz')) {
    return existing;
  }

  const nowMs = Date.now();
  if (!forceGenerate) {
    if (nowMs < globalQuotaCooldownUntil) {
      return null;
    }
    const slotWaitUntil = slotCooldownUntil.get(cacheKey) || 0;
    if (nowMs < slotWaitUntil) {
      return null;
    }
  }

  const pending = inFlightGenerations.get(cacheKey);
  if (pending) {
    return pending;
  }

  const slotMeta = DAILY_NEWS_SLOTS.find((s) => s.key === slotKey)!;
  const scheduledAtMs = computeKigaliSlotEpochMs(kigaliDate, slotMeta.hourKigali, slotMeta.minuteKigali);
  const [yr, mo, dy] = kigaliDate.split('-');
  const displayDateRw = `${dy}/${mo}/${yr}`;

  const task = (async (): Promise<DailyNewsBriefing | null> => {
    const usableKeys = apiKeys.filter((k) => k && !invalidNewsApiKeys.has(k));
    if (usableKeys.length === 0) {
      return null;
    }

    const rssItems = await fetchFreshRssForSlot(slotKey, kigaliDate, cleanCustomNews);
    const { systemInstruction, userPrompt } = buildNewsGenerationPrompt(
      slotKey,
      kigaliDate,
      displayDateRw,
      rssItems,
      cleanCustomNews
    );
    const effectiveUserPrompt = cleanCustomNews
      ? `${userPrompt}\n\nAMABWIRIZA YIHARIYE Y'UMUKORESHA (CUSTOM INSTRUCTION NEWS — Icyitonderwa: niba hari inkuru z'ukuri zihuje n'ibyo yasabye uzishyire imbere, NTUKABESHYE cyangwa ngo uhimbe inkuru udafiteho gihamya. Nanone NTUKAVUGE ngo nta makuru ahari igihe hari inkuru nyinshi z'ukuri zigezweho muri iri tangazo — andika inkuru 4 kugeza kuri 6 z'ukuri kandi zihagazeho neza mu buryo yasabye):\n${cleanCustomNews}`
      : userPrompt;

    const rssSources = rssItems.map((it) => ({
      title: it.sourceName ? `${it.sourceName}: ${it.title}` : it.title,
      url: it.url,
      ...(it.domain ? { domain: it.domain } : {}),
    }));

    const modes: Array<'search' | 'rss'> = ['search', 'rss'];
    let sawQuotaFailure = false;
    let attemptedCount = 0;

    const keysToTryForSlot = usableKeys.slice(0, 2);

    for (const mode of modes) {
      if (mode === 'rss' && rssItems.length === 0) continue;
      if (sawQuotaFailure) break;
      for (const model of NEWS_MODELS_TO_TRY) {
        if (sawQuotaFailure) break;
        const modelCooldownKeyGlobal = `model:${model}`;
        if (Date.now() < (modelKeyCooldownUntil.get(modelCooldownKeyGlobal) || 0)) {
          continue;
        }
        for (const key of keysToTryForSlot) {
          if (invalidNewsApiKeys.has(key)) continue;
          const comboKey = `${key.slice(-8)}:${model}`;
          if (Date.now() < (modelKeyCooldownUntil.get(comboKey) || 0)) {
            continue;
          }
          attemptedCount++;
          try {
            const ai = new GoogleGenAI({
              apiKey: key,
              httpOptions: {
                apiVersion: 'v1beta',
                headers: { 'User-Agent': 'aistudio-build' },
              },
            });
            const genPromise = ai.models.generateContent({
              model,
              contents: effectiveUserPrompt,
              config: {
                systemInstruction,
                ...(mode === 'search' ? { tools: [{ googleSearch: {} }] } : {}),
                ...(model === 'gemini-4-hydrogen'
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : model === 'gemini-3.1-flash-lite'
                    ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                    : {}),
              },
            });
            genPromise.catch(() => {});

            const res = await Promise.race([
              genPromise,
              new Promise<never>((_, reject) => setTimeout(() => reject(new Error('News generation timeout')), 15000)),
            ]);

            const text = (res.text || '').trim();
            if (!text || text.length < 40) continue;
            if (
              rssItems.length >= 3 &&
              text.length < 520 &&
              /nta makuru (mashya|yihariye|abonetse|ahari)/i.test(text)
            ) {
              continue;
            }

            const collectedSources: Array<{ title: string; url: string; domain?: string }> = [];
            const seenUrls = new Set<string>();
            const gChunks = (res as any).candidates?.[0]?.groundingMetadata?.groundingChunks || [];
            for (const gc of gChunks) {
              const uri = gc?.web?.uri;
              const title = gc?.web?.title || uri;
              if (uri && !seenUrls.has(uri)) {
                seenUrls.add(uri);
                const domain = resolveSchedulerPublisherDomain({ url: uri, title });
                collectedSources.push({ title, url: uri, ...(domain ? { domain } : {}) });
              }
            }
            for (const rs of rssSources) {
              if (rs.url && !seenUrls.has(rs.url)) {
                seenUrls.add(rs.url);
                collectedSources.push(rs);
              }
            }
            if (mode === 'search' && collectedSources.length === 0) {
              continue;
            }

            if (slotKey === 'morning_tech') {
              usedMorningUrlsByDate.set(
                kigaliDate,
                new Set(collectedSources.map((s) => s.url).filter(Boolean))
              );
            }

            const briefing: CachedDailyNewsBriefing = {
              slotId,
              kigaliDate,
              slotKey,
              scheduledLabel: slotMeta.scheduledLabel,
              title: `${slotMeta.emoji} ${slotMeta.titleRw}`,
              preview: buildBriefingPreview(text),
              body: text,
              sources: collectedSources.slice(0, 10),
              generatedAtMs: Date.now(),
              scheduledAtMs,
              category: slotKey === 'noon_world'
                ? 'world_sports'
                : slotKey === 'afternoon_sports_analysis'
                  ? 'sports_analysis'
                  : slotKey === 'evening_tech'
                    ? 'showbiz'
                    : slotKey === 'evening_rwanda'
                      ? 'rwanda_news'
                      : 'tech_ai',
              ...(customSig !== 'default' ? { customSig } : {}),
            };
            briefingCache.set(cacheKey, briefing);
            slotCooldownUntil.delete(cacheKey);
            saveCacheToDisk();
            console.log(`[NewsScheduler] Generated fresh briefing for ${cacheKey} (${collectedSources.length} sources)`);
            const { customSig: _omitSig, ...publicBriefing } = briefing;
            return publicBriefing;
          } catch (err) {
            const info = extractBriefingErrorDetails(err);
            if (info.isInvalidKey) {
              invalidNewsApiKeys.add(key);
            } else if (info.isQuota) {
              sawQuotaFailure = true;
              modelKeyCooldownUntil.set(comboKey, Date.now() + 10 * 60 * 1000);
              break;
            } else if (info.isNotFound) {
              modelKeyCooldownUntil.set(modelCooldownKeyGlobal, Date.now() + 6 * 60 * 60 * 1000);
            }
          }
        }
      }
    }

    if (sawQuotaFailure) {
      globalQuotaCooldownUntil = Date.now() + 10 * 60 * 1000;
      slotCooldownUntil.set(cacheKey, Date.now() + 15 * 60 * 1000);
      console.log(`[NewsScheduler] Deferring ${cacheKey} for 10 minutes due to API quota limits.`);
    } else if (attemptedCount > 0) {
      slotCooldownUntil.set(cacheKey, Date.now() + 5 * 60 * 1000);
    }

    return null;
  })();

  inFlightGenerations.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlightGenerations.delete(cacheKey);
  }
}

export async function syncDueNewsBriefings(params: {
  deliveredIds?: string[];
  customApiKeys?: string | string[];
  newsCustomInstructions?: string;
  getServerApiKeys: (customKeys?: string | string[]) => string[];
}): Promise<{
  serverTimeMs: number;
  kigaliDate: string;
  briefings: DailyNewsBriefing[];
}> {
  loadCacheFromDisk();
  const now = new Date();
  const clock = getKigaliClockInfo(now);
  const dueSlots = getDueDailyNewsSlots(now);
  const deliveredSet = new Set(Array.isArray(params.deliveredIds) ? params.deliveredIds : []);
  const apiKeys = params.getServerApiKeys(params.customApiKeys);

  const pendingSlots = dueSlots.filter((due) => !deliveredSet.has(due.slotId));
  const briefings: DailyNewsBriefing[] = [];
  let generatedUncachedSlot = false;
  for (const due of pendingSlots) {
    const existingCached = briefingCache.get(
      makeBriefingCacheKey(
        due.slotId,
        getNewsCustomSignature(normalizeNewsCustomInstructions(params.newsCustomInstructions))
      )
    );
    if (existingCached) {
      const { customSig: _omit, ...publicBriefing } = existingCached;
      briefings.push(publicBriefing);
      continue;
    }
    if (generatedUncachedSlot || Date.now() < globalQuotaCooldownUntil) {
      continue;
    }
    generatedUncachedSlot = true;
    const result = await generateOrGetBriefingForSlot(
      due.meta.key,
      due.kigaliDate,
      apiKeys,
      false,
      params.newsCustomInstructions || ''
    ).catch(() => null);
    if (result) {
      briefings.push(result);
    }
  }

  return {
    serverTimeMs: Date.now(),
    kigaliDate: clock.kigaliDate,
    briefings,
  };
}

let schedulerInterval: NodeJS.Timeout | null = null;

export function startDailyNewsScheduler(getServerApiKeys: () => string[]): void {
  loadCacheFromDisk();
  if (schedulerInterval) return;

  const tick = async () => {
    try {
      if (Date.now() < globalQuotaCooldownUntil) return;
      const apiKeys = getServerApiKeys();
      if (apiKeys.length === 0) return;
      const dueSlots = getDueDailyNewsSlots(new Date());
      // Warm only the most recent uncached slot per tick to preserve Gemini free-tier quota
      for (let i = dueSlots.length - 1; i >= 0; i--) {
        const due = dueSlots[i];
        if (!briefingCache.has(due.slotId)) {
          await generateOrGetBriefingForSlot(due.meta.key, due.kigaliDate, apiKeys, false);
          break;
        }
      }
    } catch (err) {
      console.warn('[NewsScheduler] Tick error:', err);
    }
  };

  setTimeout(() => {
    void tick();
  }, 45_000);
  schedulerInterval = setInterval(() => {
    void tick();
  }, 5 * 60_000);
}
