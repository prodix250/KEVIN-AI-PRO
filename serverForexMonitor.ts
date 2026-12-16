import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import net from 'net';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  FOREX_APPROVED_DOMAINS,
  ForexMarketSource,
  ForexMarketUpdate,
  ForexMonitorLanguage,
  XauUsdSpotQuote,
  normalizeForexLanguage,
  normalizeForexWatchedPairs,
  sanitizeForexSeenHashes,
} from './src/services/forexUpdatesConfig';
import { getKigaliClockInfo, KIGALI_TIMEZONE } from './src/services/dailyNewsConfig';

interface RawForexArticle {
  title: string;
  description: string;
  url: string;
  pubDateRaw: string;
  pubMs: number;
  kigaliDateTime: string;
  sourceName: string;
  domain: string;
  matchedTags: string[];
  urlHash: string;
  titleHash: string;
}

interface PersistedSeenRecord {
  hash: string;
  seenAtMs: number;
}

const FOREX_SEEN_DISK_PATH = path.join(os.tmpdir(), 'izi-ai-forex-seen-v1.json');
const MAX_PERSISTED_SEEN = 1500;
const SEEN_RETENTION_MS = 45 * 60 * 1000;
const ARTICLE_MAX_AGE_MS = 24 * 3600 * 1000;
const SOURCE_TIMEOUT_MS = 4000;
const GOLD_CACHE_TTL_MS = 20_000;

const serverSeenHashes = new Map<string, number>();
let seenStoreLoaded = false;
let cachedGoldSpotQuote: XauUsdSpotQuote | null = null;
let cachedGoldSpotFetchedAtMs = 0;

const FOREX_MODELS_TO_TRY = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash',
] as const;

const invalidForexApiKeys = new Set<string>();
const forexComboCooldownUntil = new Map<string, number>();

const APPROVED_DOMAIN_META: Array<{
  domain: (typeof FOREX_APPROVED_DOMAINS)[number];
  name: string;
  pattern: RegExp;
}> = [
  { domain: 'fxstreet.com', name: 'FXStreet', pattern: /\bfx\s*street\b|\bfxstreet\b/i },
  { domain: 'forexlive.com', name: 'ForexLive', pattern: /\bforex\s*live\b|\bforexlive\b/i },
  { domain: 'dailyfx.com', name: 'DailyFX', pattern: /\bdaily\s*fx\b|\bdailyfx\b/i },
  { domain: 'reuters.com', name: 'Reuters', pattern: /\breuters\b/i },
  { domain: 'cnbc.com', name: 'CNBC', pattern: /\bcnbc\b/i },
  { domain: 'bloomberg.com', name: 'Bloomberg', pattern: /\bbloomberg\b/i },
];

const PAIR_TAG_RULES: Array<{ tag: string; regex: RegExp }> = [
  { tag: 'EUR/USD', regex: /\b(?:eur\/?usd|eurusd|euro[-\s]dollar)\b/i },
  { tag: 'GBP/USD', regex: /\b(?:gbp\/?usd|gbpusd|cable|pound[-\s]dollar|sterling)\b/i },
  { tag: 'USD/JPY', regex: /\b(?:usd\/?jpy|usdjpy|dollar[-\s]yen|japanese\s+yen)\b/i },
  {
    tag: 'XAU/USD',
    regex: /\b(?:xau\/?usd|xauusd|spot\s+gold|gold\s+price|gold\s+(?:rises?|falls?|drops?|slips?|climbs?|surges?|edges?|holds?|steady|retreats?|gains?|losses?|trades?|ticks?|jumps?|sinks?|rebounds?)|bullion)\b/i,
  },
  { tag: 'DXY', regex: /\b(?:dxy|us\s+dollar\s+index|dollar\s+index|greenback)\b/i },
  {
    tag: 'CENTRAL_BANKS',
    regex: /\b(?:fed|fomc|federal\s+reserve|powell|ecb|lagarde|boe|bank\s+of\s+england|boj|bank\s+of\s+japan|ueda|pboc|people['’]?s\s+bank\s+of\s+china|rbi|reserve\s+bank\s+of\s+india|rate\s+(?:decision|cut|hike|hold)|central\s+bank|basis\s+points|\bbps\b)\b/i,
  },
  {
    tag: 'MACRO',
    regex: /\b(?:cpi|ppi|pce|nfp|nonfarm\s+payrolls?|non-farm\s+payrolls?|pmi|gdp|inflation|treasury\s+yields?|bond\s+yields?|10-year\s+yield|producer\s+prices?|consumer\s+prices?|retail\s+sales|jobless\s+claims)\b/i,
  },
];

const GENERAL_FOREX_RELEVANCE_REGEX =
  /\b(?:forex|\bfx\b|currenc(?:y|ies)|exchange\s+rates?|eur\/?usd|eurusd|gbp\/?usd|gbpusd|usd\/?jpy|usdjpy|usd\/?chf|aud\/?usd|usd\/?cad|nzd\/?usd|xau\/?usd|xauusd|spot\s+gold|\bdxy\b|us\s+dollar\s+index|greenback|fed|fomc|ecb|boe|boj|pboc|rbi|rate\s+(?:decision|cut|hike)|basis\s+points|\bbps\b|cpi|ppi|pce|nfp|nonfarm|pmi|gdp|bond\s+yields?|treasury\s+yields?)\b/i;

const FOREX_EXCLUSION_REGEX =
  /\b(?:rumor|rumour|unconfirmed|gossip|guaranteed\s+profit|sure\s+signal|100%\s+win|get\s+rich|football|soccer|premier\s*league|champions\s*league|nba|nfl|celebrity|horoscope|box\s*office|recipe)\b/i;

function loadSeenStore(): void {
  if (seenStoreLoaded) return;
  seenStoreLoaded = true;
  try {
    if (!fs.existsSync(FOREX_SEEN_DISK_PATH)) return;
    const raw = fs.readFileSync(FOREX_SEEN_DISK_PATH, 'utf8');
    const parsed = JSON.parse(raw) as PersistedSeenRecord[];
    if (!Array.isArray(parsed)) return;
    const cutoff = Date.now() - SEEN_RETENTION_MS;
    for (const row of parsed) {
      if (row && typeof row.hash === 'string' && typeof row.seenAtMs === 'number' && row.seenAtMs >= cutoff) {
        serverSeenHashes.set(row.hash, row.seenAtMs);
      }
    }
  } catch (err) {
    console.warn('[ForexMonitor] Unable to read seen store:', err);
  }
}

function saveSeenStore(): void {
  try {
    const cutoff = Date.now() - SEEN_RETENTION_MS;
    const freshEntries = Array.from(serverSeenHashes.entries())
      .filter(([, ts]) => ts >= cutoff)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_PERSISTED_SEEN);
    serverSeenHashes.clear();
    const payload: PersistedSeenRecord[] = [];
    for (const [hash, seenAtMs] of freshEntries) {
      serverSeenHashes.set(hash, seenAtMs);
      payload.push({ hash, seenAtMs });
    }
    fs.writeFileSync(FOREX_SEEN_DISK_PATH, JSON.stringify(payload), 'utf8');
  } catch (err) {
    console.warn('[ForexMonitor] Unable to write seen store:', err);
  }
}

function sha256Short(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, 32);
}

function normalizeArticleUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const trackingParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'oc', 'guccounter', 'guce_referrer', 'guce_referrer_sig'];
    for (const p of trackingParams) {
      parsed.searchParams.delete(p);
    }
    parsed.hash = '';
    const cleaned = parsed.toString().replace(/\/+$/, '');
    return cleaned.toLowerCase();
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

function normalizeHeadlineForHash(title: string): string {
  return title
    .replace(/\s[-–|]\s(?:FXStreet|ForexLive|DailyFX|Reuters|CNBC|Bloomberg).*$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 90);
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

function extractHostname(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function matchApprovedDomain(host: string): (typeof FOREX_APPROVED_DOMAINS)[number] | '' {
  if (!host) return '';
  for (const approved of FOREX_APPROVED_DOMAINS) {
    if (host === approved || host.endsWith(`.${approved}`)) {
      return approved;
    }
  }
  return '';
}

function resolveApprovedForexPublisher(opts: {
  url: string;
  sourceHostUrl: string;
  sourceName: string;
  title: string;
}): { domain: (typeof FOREX_APPROVED_DOMAINS)[number]; name: string } | null {
  const candidates = [extractHostname(opts.url), extractHostname(opts.sourceHostUrl)];
  for (const cand of candidates) {
    const matched = matchApprovedDomain(cand);
    if (matched) {
      const meta = APPROVED_DOMAIN_META.find((m) => m.domain === matched);
      return { domain: matched, name: meta?.name || opts.sourceName || matched };
    }
  }

  const combined = `${opts.sourceName} ${opts.title}`;
  for (const meta of APPROVED_DOMAIN_META) {
    if (meta.pattern.test(combined)) {
      return { domain: meta.domain, name: meta.name };
    }
  }
  return null;
}

function isPublicHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return false;
    }
    if (net.isIP(host)) {
      if (
        host === '127.0.0.1' ||
        host === '::1' ||
        host.startsWith('10.') ||
        host.startsWith('192.168.') ||
        host.startsWith('169.254.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
        host.startsWith('fc') ||
        host.startsWith('fd') ||
        host.startsWith('fe80:')
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function resolveNonWrapperArticleUrl(
  rawUrl: string,
  approvedDomain: string
): Promise<string> {
  const host = extractHostname(rawUrl);
  if (host && host !== 'news.google.com' && matchApprovedDomain(host)) {
    return rawUrl;
  }

  if (isPublicHttpUrl(rawUrl) && host === 'news.google.com') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    try {
      const resp = await fetch(rawUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        },
      });
      const finalHost = extractHostname(resp.url);
      if (finalHost && finalHost !== 'news.google.com' && matchApprovedDomain(finalHost)) {
        return resp.url;
      }
    } catch {
      // Fallback safely below without exposing news.google.com
    } finally {
      clearTimeout(timer);
    }
  }

  return `https://www.${approvedDomain}`;
}

function formatKigaliDateTimeLabel(ms: number): string {
  const d = new Date(ms);
  const info = getKigaliClockInfo(d);
  const hh = String(info.hour).padStart(2, '0');
  const mm = String(info.minute).padStart(2, '0');
  return `${info.kigaliDate} ${hh}:${mm} CAT`;
}

function stripPublisherSuffix(title: string): string {
  return title
    .replace(/\s[-–|]\s(?:FXStreet|ForexLive|DailyFX|Reuters|CNBC|Bloomberg).*$/i, '')
    .trim();
}

function extractMatchedForexTags(text: string): string[] {
  const tags: string[] = [];
  for (const rule of PAIR_TAG_RULES) {
    if (rule.regex.test(text)) {
      tags.push(rule.tag);
    }
  }
  return tags;
}

interface ForexFeedSpec {
  url: string;
  fallbackDomain?: (typeof FOREX_APPROVED_DOMAINS)[number];
  fallbackName?: string;
}

const FOREX_FEED_SPECS: ForexFeedSpec[] = [
  // Direct publisher RSS feeds with reliable rss2json fallback
  { url: 'https://www.fxstreet.com/rss/news', fallbackDomain: 'fxstreet.com', fallbackName: 'FXStreet' },
  { url: 'https://www.fxstreet.com/rss/analysis', fallbackDomain: 'fxstreet.com', fallbackName: 'FXStreet' },
  { url: 'https://www.forexlive.com/feed/news', fallbackDomain: 'forexlive.com', fallbackName: 'ForexLive' },
  { url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', fallbackDomain: 'cnbc.com', fallbackName: 'CNBC' },
  { url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839135', fallbackDomain: 'cnbc.com', fallbackName: 'CNBC' },
  { url: 'https://www.investing.com/rss/forex.rss', fallbackDomain: 'fxstreet.com', fallbackName: 'Investing FX' },
  { url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=GC=F,EURUSD=X,GBPUSD=X,USDJPY=X,DX-Y.NYB', fallbackDomain: 'forexlive.com', fallbackName: 'Forex Feed' },
  // Site-scoped feeds strictly constrained to the approved domains (including XAU/USD Gold spot news)
  {
    url: 'https://news.google.com/rss/search?q=(site:fxstreet.com+OR+site:forexlive.com+OR+site:dailyfx.com)+when:1d&hl=en&gl=US&ceid=US:en',
  },
  {
    url: 'https://news.google.com/rss/search?q=(site:fxstreet.com+OR+site:forexlive.com+OR+site:reuters.com+OR+site:cnbc.com)+(XAU/USD+OR+%22spot+gold%22+OR+%22gold+price%22+OR+bullion)+when:1d&hl=en&gl=US&ceid=US:en',
  },
  {
    url: 'https://news.google.com/rss/search?q=(site:reuters.com+OR+site:cnbc.com+OR+site:bloomberg.com)+(forex+OR+EUR/USD+OR+GBP/USD+OR+USD/JPY+OR+XAU/USD+OR+DXY+OR+Fed+OR+ECB+OR+BOE+OR+BOJ+OR+PBOC+OR+RBI+OR+CPI+OR+PPI+OR+NFP+OR+PMI+OR+GDP+OR+%22bond+yields%22)+when:1d&hl=en&gl=US&ceid=US:en',
  },
];

async function fetchDirectXmlFeed(spec: ForexFeedSpec): Promise<RawForexArticle[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS);
  try {
    const res = await fetch(spec.url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const itemMatches = [
      ...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/g),
      ...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/g),
    ].slice(0, 20);

    const nowMs = Date.now();
    const cutoffMs = nowMs - ARTICLE_MAX_AGE_MS;
    const out: RawForexArticle[] = [];

    for (const match of itemMatches) {
      const block = match[1];
      const rawTitle = decodeXmlEntities(block.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const title = stripPublisherSuffix(rawTitle);
      if (!title || title.length < 14) continue;

      const rawDesc = decodeXmlEntities(
        block.match(/<description[^>]*>([\s\S]*?)<\/description>/)?.[1] ||
          block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/)?.[1] ||
          ''
      )
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 700);

      const linkHref = block.match(/<link[^>]*href="([^"]+)"[^>]*\/?>/)?.[1] || '';
      const linkText = block.match(/<link[^>]*>([\s\S]*?)<\/link>/)?.[1] || '';
      const rawUrl = decodeXmlEntities(linkText.trim() || linkHref);
      if (!rawUrl || !isPublicHttpUrl(rawUrl)) continue;

      const blockWithoutUpdated = block.replace(/<(?:atom:)?updated[^>]*>[\s\S]*?<\/(?:atom:)?updated>/gi, '');
      const pubDateRaw = decodeXmlEntities(
        blockWithoutUpdated.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/)?.[1] ||
          blockWithoutUpdated.match(/<published[^>]*>([\s\S]*?)<\/published>/)?.[1] ||
          blockWithoutUpdated.match(/<dc:date[^>]*>([\s\S]*?)<\/dc:date>/)?.[1] ||
          ''
      );
      if (!pubDateRaw) continue;
      const pubMs = Date.parse(pubDateRaw);
      if (!Number.isFinite(pubMs) || pubMs < cutoffMs || pubMs > nowMs + 15 * 60_000) continue;

      const sourceName =
        decodeXmlEntities(block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || '') ||
        spec.fallbackName ||
        '';
      const sourceHostUrl =
        decodeXmlEntities(block.match(/<source[^>]*url="([^"]+)"/)?.[1] || '') ||
        (spec.fallbackDomain ? `https://www.${spec.fallbackDomain}` : '');

      const approved = resolveApprovedForexPublisher({
        url: rawUrl,
        sourceHostUrl,
        sourceName,
        title: rawTitle,
      });
      if (!approved) continue;

      const combined = `${title} ${rawDesc}`;
      if (FOREX_EXCLUSION_REGEX.test(combined)) continue;
      if (!GENERAL_FOREX_RELEVANCE_REGEX.test(combined)) continue;

      const matchedTags = extractMatchedForexTags(combined);
      const urlHash = `url_${sha256Short(normalizeArticleUrl(rawUrl))}`;
      const titleHash = `ttl_${sha256Short(normalizeHeadlineForHash(title))}`;

      out.push({
        title,
        description: rawDesc && !rawDesc.startsWith(title.slice(0, 20)) ? rawDesc : '',
        url: rawUrl,
        pubDateRaw,
        pubMs,
        kigaliDateTime: formatKigaliDateTimeLabel(pubMs),
        sourceName: approved.name,
        domain: approved.domain,
        matchedTags: matchedTags.length > 0 ? matchedTags : ['FX'],
        urlHash,
        titleHash,
      });
    }

    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRssViaJsonProxy(spec: ForexFeedSpec): Promise<RawForexArticle[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4200);
  try {
    const proxyUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(spec.url)}`;
    const res = await fetch(proxyUrl, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as {
      status?: string;
      items?: Array<{
        title?: string;
        description?: string;
        content?: string;
        link?: string;
        pubDate?: string;
        author?: string;
      }>;
    } | null;

    if (!data || data.status !== 'ok' || !Array.isArray(data.items)) return [];

    const nowMs = Date.now();
    const cutoffMs = nowMs - ARTICLE_MAX_AGE_MS;
    const out: RawForexArticle[] = [];

    for (const item of data.items.slice(0, 15)) {
      const rawTitle = decodeXmlEntities(item.title || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const title = stripPublisherSuffix(rawTitle);
      if (!title || title.length < 14) continue;

      const rawDesc = decodeXmlEntities(item.description || item.content || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 700);

      const rawUrl = decodeXmlEntities(item.link || '').trim();
      if (!rawUrl || !isPublicHttpUrl(rawUrl)) continue;

      const pubDateRaw = item.pubDate || '';
      const pubMs = pubDateRaw ? Date.parse(pubDateRaw) : nowMs;
      if (!Number.isFinite(pubMs) || pubMs < cutoffMs || pubMs > nowMs + 15 * 60_000) continue;

      const approved =
        resolveApprovedForexPublisher({
          url: rawUrl,
          sourceHostUrl: spec.fallbackDomain ? `https://www.${spec.fallbackDomain}` : '',
          sourceName: item.author || spec.fallbackName || '',
          title: rawTitle,
        }) ||
        (spec.fallbackDomain
          ? { domain: spec.fallbackDomain, name: spec.fallbackName || spec.fallbackDomain }
          : null);

      if (!approved) continue;

      const combined = `${title} ${rawDesc}`;
      if (FOREX_EXCLUSION_REGEX.test(combined)) continue;
      if (!GENERAL_FOREX_RELEVANCE_REGEX.test(combined)) continue;

      const matchedTags = extractMatchedForexTags(combined);
      const urlHash = `url_${sha256Short(normalizeArticleUrl(rawUrl))}`;
      const titleHash = `ttl_${sha256Short(normalizeHeadlineForHash(title))}`;

      out.push({
        title,
        description: rawDesc && !rawDesc.startsWith(title.slice(0, 20)) ? rawDesc : '',
        url: rawUrl,
        pubDateRaw,
        pubMs,
        kigaliDateTime: formatKigaliDateTimeLabel(pubMs),
        sourceName: approved.name,
        domain: approved.domain,
        matchedTags: matchedTags.length > 0 ? matchedTags : ['FX'],
        urlHash,
        titleHash,
      });
    }

    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchForexFeedBatch(spec: ForexFeedSpec): Promise<RawForexArticle[]> {
  const direct = await fetchDirectXmlFeed(spec);
  if (direct.length > 0) {
    return direct;
  }
  if (spec.url.includes('news.google.com')) {
    return [];
  }
  return fetchRssViaJsonProxy(spec);
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 3500): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as T | null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getLiveGoldXauUsdSpotQuote(force = false): Promise<XauUsdSpotQuote | null> {
  const now = Date.now();
  if (!force && cachedGoldSpotQuote && now - cachedGoldSpotFetchedAtMs < GOLD_CACHE_TTL_MS) {
    return cachedGoldSpotQuote;
  }

  const [spotRes, comexRes] = await Promise.all([
    fetchJsonWithTimeout<{
      price?: number;
      symbol?: string;
      updatedAt?: string;
    }>('https://api.gold-api.com/price/XAU', 3500),
    fetchJsonWithTimeout<{
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            fulldayChange?: number;
            fulldayChangePercent?: number;
            regularMarketChangePercent?: number;
            chartPreviousClose?: number;
            previousClose?: number;
            regularMarketDayHigh?: number;
            regularMarketDayLow?: number;
          };
        }>;
      };
    }>('https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=5m&range=1d', 3500),
  ]);

  const spotPrice =
    typeof spotRes?.price === 'number' && Number.isFinite(spotRes.price) && spotRes.price > 500
      ? Number(spotRes.price.toFixed(2))
      : null;

  const meta = comexRes?.chart?.result?.[0]?.meta;
  const comexPrice =
    typeof meta?.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 500
      ? Number(meta.regularMarketPrice.toFixed(2))
      : null;

  const finalPrice = spotPrice ?? comexPrice;
  if (!finalPrice) {
    return cachedGoldSpotQuote;
  }

  const rawChangePct =
    typeof meta?.fulldayChangePercent === 'number' && Number.isFinite(meta.fulldayChangePercent)
      ? Number(meta.fulldayChangePercent.toFixed(2))
      : typeof meta?.regularMarketChangePercent === 'number' && Number.isFinite(meta.regularMarketChangePercent)
        ? Number(meta.regularMarketChangePercent.toFixed(2))
        : undefined;

  const rawChangeUsd =
    typeof meta?.fulldayChange === 'number' && Number.isFinite(meta.fulldayChange)
      ? Number(meta.fulldayChange.toFixed(2))
      : undefined;

  const dayHighUsd =
    typeof meta?.regularMarketDayHigh === 'number' && Number.isFinite(meta.regularMarketDayHigh) && meta.regularMarketDayHigh > 500
      ? Number(meta.regularMarketDayHigh.toFixed(2))
      : undefined;

  const dayLowUsd =
    typeof meta?.regularMarketDayLow === 'number' && Number.isFinite(meta.regularMarketDayLow) && meta.regularMarketDayLow > 500
      ? Number(meta.regularMarketDayLow.toFixed(2))
      : undefined;

  const trend: XauUsdSpotQuote['trend'] =
    typeof rawChangePct === 'number'
      ? rawChangePct >= 0.15
        ? 'bullish'
        : rawChangePct <= -0.15
          ? 'bearish'
          : 'neutral'
      : 'neutral';

  const quote: XauUsdSpotQuote = {
    symbol: 'XAU/USD',
    priceUsd: finalPrice,
    ...(typeof rawChangeUsd === 'number' ? { changeUsd: rawChangeUsd } : {}),
    ...(typeof rawChangePct === 'number' ? { changePercent: rawChangePct } : {}),
    ...(typeof dayHighUsd === 'number' ? { dayHighUsd } : {}),
    ...(typeof dayLowUsd === 'number' ? { dayLowUsd } : {}),
    trend,
    asOfKigali: formatKigaliDateTimeLabel(now),
    fetchedAtMs: now,
    sourceName: spotPrice ? 'Gold-API Spot (XAU/USD)' : 'Yahoo Finance COMEX Gold',
    sourceUrl: spotPrice
      ? 'https://www.fxstreet.com/rates-charts/xauusd'
      : 'https://finance.yahoo.com/quote/GC=F/',
  };

  cachedGoldSpotQuote = quote;
  cachedGoldSpotFetchedAtMs = now;
  return quote;
}

function buildGoldSpotAiInsight(
  gold: XauUsdSpotQuote,
  articles: RawForexArticle[],
  lang: ForexMonitorLanguage
): string {
  const isRw = lang === 'rw';
  const pct = gold.changePercent;
  const hasDxyOrFedCue = articles.some((a) =>
    a.matchedTags.includes('DXY') || a.matchedTags.includes('CENTRAL_BANKS') || a.matchedTags.includes('MACRO')
  );
  const priceStr = `$${gold.priceUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  if (isRw) {
    if (gold.trend === 'bullish' && typeof pct === 'number') {
      return `Zahabu (XAU/USD) iri kuzamuka (+${pct.toFixed(2)}%) ikagera kuri ${priceStr}, ibigaragaza ubushake bw'abaguzi mu gihe isoko rihangayikishijwe n'imibare ya Macro${hasDxyOrFedCue ? ' hamwe n\'icyerekezo cya USD/Fed' : ''}; abashoramari bakwiye gucunga neza intera za resistance na Stop-Loss.`;
    }
    if (gold.trend === 'bearish' && typeof pct === 'number') {
      return `Zahabu (XAU/USD) iri ku gitutu cyo kugabanyuka (${pct.toFixed(2)}%) kuri ${priceStr}${hasDxyOrFedCue ? ' bitewe n\'imbaraga z\'Idolari (DXY) cyangwa ibipimo bya Fed' : ''}; abashoramari barasabwa kwitondera intera ya support y'umunsi (${gold.dayLowUsd ? `$${gold.dayLowUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'day low'}) mbere yo gufata icyemezo.`;
    }
    return `Zahabu (XAU/USD) iri guhagarara hafi ya ${priceStr} itegereje icyerekezo gishya kivuye ku Idolari (DXY) n'amabanki nkuru; abashoramari bakwiye gutegereza breakout yemejwe no kurinda positions zabo.`;
  }

  if (gold.trend === 'bullish' && typeof pct === 'number') {
    return `Gold (XAU/USD) is trading higher (+${pct.toFixed(2)}%) at ${priceStr}, reflecting safe-haven and dip-buying demand${hasDxyOrFedCue ? ' alongside USD/Fed rate sensitivity' : ''}; watch intraday resistance and protect gains with disciplined Stop-Loss placement.`;
  }
  if (gold.trend === 'bearish' && typeof pct === 'number') {
    return `Gold (XAU/USD) is under selling pressure (${pct.toFixed(2)}%) near ${priceStr}${hasDxyOrFedCue ? ' as Dollar/yield catalysts weigh on bullion' : ''}; monitor key intraday support${gold.dayLowUsd ? ` around $${gold.dayLowUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''} before entering fresh trades.`;
  }
  return `Gold (XAU/USD) is consolidating near ${priceStr} ahead of fresh DXY and macro catalysts; wait for confirmed directional volume and keep strict risk management.`;
}

function buildGoldSpotSectionMarkdown(
  gold: XauUsdSpotQuote,
  sourceIdx: number,
  articles: RawForexArticle[],
  lang: ForexMonitorLanguage
): string {
  const isRw = lang === 'rw';
  const priceStr = `$${gold.priceUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const arrow = gold.trend === 'bullish' ? '▲ Bullish' : gold.trend === 'bearish' ? '▼ Bearish' : '• Neutral';
  const pctStr =
    typeof gold.changePercent === 'number'
      ? `${gold.changePercent > 0 ? '+' : ''}${gold.changePercent.toFixed(2)}%`
      : '';
  const chgUsdStr =
    typeof gold.changeUsd === 'number'
      ? `${gold.changeUsd > 0 ? '+' : gold.changeUsd < 0 ? '-' : ''}$${Math.abs(gold.changeUsd).toFixed(2)}`
      : '';
  const rangeStr =
    typeof gold.dayLowUsd === 'number' && typeof gold.dayHighUsd === 'number'
      ? isRw
        ? `Range y'umunsi: $${gold.dayLowUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} – $${gold.dayHighUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : `Day range: $${gold.dayLowUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} – $${gold.dayHighUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : '';

  const detailParts = [
    arrow,
    [chgUsdStr, pctStr].filter(Boolean).join(' / '),
    rangeStr,
    gold.asOfKigali,
  ].filter(Boolean);

  const headline = isRw
    ? `#### 🪙 **Zahabu (XAU/USD) Spot Live — ${priceStr}/oz**`
    : `#### 🪙 **Gold (XAU/USD) Spot Live — ${priceStr}/oz**`;

  const bodyLine = isRw
    ? `Igiciro cya **XAU/USD** ku isoko muri aka kanya ni **${priceStr}** (${detailParts.join(' • ')}) [src:${sourceIdx}]`
    : `Live **XAU/USD** spot price is **${priceStr}** (${detailParts.join(' • ')}) [src:${sourceIdx}]`;

  const insightHeader = isRw ? 'Isesenguzi rya Izi AI' : 'Izi AI Market Insight';
  const insightText = buildGoldSpotAiInsight(gold, articles, lang);

  return `${headline}\n\n${bodyLine}\n\n> 💡 **${insightHeader}:** ${insightText}`;
}

function buildLanguageInstruction(lang: ForexMonitorLanguage): string {
  switch (lang) {
    case 'rw':
      return 'Write 100% in natural Kinyarwanda (keep official tickers like EUR/USD, GBP/USD, USD/JPY, XAU/USD, DXY, Fed, ECB, BOE, BOJ, PBOC, RBI, CPI, PPI, NFP, PMI, GDP, bps, CAT, $M, $B verbatim).';
    default:
      return 'Write 100% in crisp English.';
  }
}

function detectSpecificPairsLabel(art: RawForexArticle): string {
  const pairTags = (art.matchedTags || []).filter(
    (t) => t !== 'FX' && t !== 'CENTRAL_BANKS' && t !== 'MACRO'
  );
  if (pairTags.length > 0) return pairTags.slice(0, 2).join(' na ');
  const combined = `${art.title} ${art.description}`.toUpperCase();
  if (combined.includes('EUR/USD') || combined.includes('EURUSD')) return 'EUR/USD';
  if (combined.includes('GBP/USD') || combined.includes('GBPUSD')) return 'GBP/USD';
  if (combined.includes('USD/JPY') || combined.includes('USDJPY')) return 'USD/JPY';
  if (combined.includes('XAU/USD') || combined.includes('XAUUSD') || combined.includes('GOLD')) return 'XAU/USD';
  if (combined.includes('DXY') || combined.includes('DOLLAR')) return 'DXY (USD)';
  return 'ama pairs akomeye ya Forex';
}

function generateRuleBasedForexInsight(art: RawForexArticle, lang: ForexMonitorLanguage): string {
  const isRw = lang === 'rw';
  const tags = art.matchedTags || [];
  const pairLabel = detectSpecificPairsLabel(art);
  const textLower = `${art.title} ${art.description}`.toLowerCase();
  const hasBearishCue = /\b(fall|falls|fell|drop|drops|dropped|slip|slips|slipped|decline|declines|declined|down|weak|weaker|loss|losses|sink|sinks|slide|slides|bearish|pressure|low|lows)\b/.test(textLower);
  const hasBullishCue = /\b(rise|rises|rose|gain|gains|rally|rallies|rallied|climb|climbs|climbed|surge|surges|surged|jump|jumps|high|higher|strong|stronger|bullish|rebound|bounce)\b/.test(textLower);

  if (tags.includes('EUR/USD')) {
    if (isRw) {
      return hasBearishCue
        ? `Ibi bivuze ko isoko kuri ${pairLabel} rishobora gukomeza kugira igitutu cyo kugwa cyangwa ihindagurika rikomeye; abashoramari bakwiye kwitonda kandi bagacungira hafi intera za support na resistance z'umunsi.`
        : hasBullishCue
          ? `Ibi biragaragaza imbaraga za ${pairLabel} mu gihe gito, ariko abashoramari bakwiye kugenzura niba rishobora kuguma hejuru y'intera y'ibiciro bya resistance mbere yo gufata icyemezo.`
          : `Ibi birerekana ko ${pairLabel} ishobora guhura n'ihindagurika rikomeye ry'ibiciro (volatility); abashoramari barasabwa gucungira hafi support na resistance hamwe n'icyerekezo cya ECB na Fed.`;
    }
    return hasBearishCue
      ? `This suggests ${pairLabel} could remain under short-term downward pressure; traders should monitor key intraday support levels and ECB/Fed rate cues carefully.`
      : `This indicates potential intraday volatility in ${pairLabel}; traders should watch key technical support/resistance zones and upcoming central bank cues.`;
  }
  if (tags.includes('XAU/USD')) {
    if (isRw) {
      return hasBearishCue
        ? `Ibi bivuze ko zahabu (XAU/USD) ishobora kugabanyuka mu gihe gito bitewe n'imbaraga z'Idolari cyangwa inyungu z'impapuro mvunjafaranga (Treasury yields); abashoramari bakwiye gucunga neza Stop-Loss.`
        : `Zahabu (XAU/USD) ikomeje gukurikira cyane imbaraga z'Idolari (DXY) n'inyungu z'impapuro mvunjafaranga; abashoramari barasabwa kwitonda ku ntera z'ihinduka ry'isoko.`;
    }
    return `Gold (XAU/USD) remains acutely sensitive to Dollar index momentum and US Treasury yields; traders should manage risk carefully around key swing levels.`;
  }
  if (tags.includes('DXY')) {
    return isRw
      ? `Icyerekezo cy'Idolari rya Amerika (DXY) kiri kugira ingaruka zikomeye ku ma pairs yose nka EUR/USD, GBP/USD na XAU/USD; abashoramari bakwiye kwitonda no gucunga ibyago mbere y'imibare mishya y'ubukungu.`
      : `Dollar Index (DXY) momentum continues to steer sentiment across EUR/USD, GBP/USD, and gold; maintain disciplined risk controls ahead of key releases.`;
  }
  if (tags.includes('GBP/USD')) {
    return isRw
      ? `Ibi biragira ingaruka kuri ${pairLabel} bigendanye n'ubukungu bw'Ubwongereza na Bank of England; gucunga neza ingano y'ibyago mu masaha y'isoko rya London ni ingenzi cyane.`
      : `GBP/USD price action remains tied to UK macro fundamentals and BoE expectations; watch London session liquidity and key pivot levels closely.`;
  }
  if (tags.includes('USD/JPY')) {
    return isRw
      ? `USD/JPY ikomeje kugengwa n'itandukaniro ry'inyungu hagati ya Fed na Bank of Japan (BoJ); abashoramari bakwiye kwitondera ihindagurika ritunguranye cyangwa ubutumwa bwa BoJ ku gaciro k'iyeni.`
      : `USD/JPY continues tracking the US-Japan yield differential; stay alert for sudden volatility or BoJ policy commentary on yen weakness.`;
  }
  if (tags.includes('CENTRAL_BANKS')) {
    return isRw
      ? `Ibyemezo n'amagambo y'amabanki nkuru biri guha umurongo isoko rya ${pairLabel}; ibiciro bishobora guhita bihinduka vuba, bityo birasaba kwitonda mbere yo gufungura positions nini.`
      : `Central bank signals are steering near-term expectations for ${pairLabel}; watch for sharp volatility spikes and protect open trades.`;
  }
  if (tags.includes('MACRO')) {
    return isRw
      ? `Imibare y'ubukungu (Macro data) iri guhindura icyerekezo cy'isoko kuri ${pairLabel}; abashoramari barasabwa kwirinda guhubuka no gucunga neza ibyago (risk management).`
      : `Macroeconomic releases are shifting rate expectations around ${pairLabel}; ensure disciplined position sizing around market volatility.`;
  }
  return isRw
    ? `Ibi bivuze ko isoko rya ${pairLabel} rishobora kubona ihindagurika ry'ibiciro mu gihe gito; abashoramari bakwiye kwitonda kandi bakagendera ku bipimo byabo byo gucunga ibyago.`
    : `This development may trigger short-term volatility across ${pairLabel}; traders should wait for confirmation around key levels and keep tight risk controls.`;
}

function buildFallbackForexBody(articles: RawForexArticle[], lang: ForexMonitorLanguage): string {
  const isRw = lang === 'rw';
  return articles
    .map((art, idx) => {
      const timePrefix = isRw ? 'Igihe' : 'Published';
      const details = art.description
        ? `${art.description} (${timePrefix}: ${art.kigaliDateTime}) [src:${idx}]`
        : `${art.title} — ${art.sourceName} (${timePrefix}: ${art.kigaliDateTime}). [src:${idx}]`;
      const insight = generateRuleBasedForexInsight(art, lang);
      const insightHeader = isRw ? 'Isesenguzi rya Izi AI' : 'Izi AI Market Insight';
      return `#### 📌 **${art.title}**\n\n${details}\n\n> 💡 **${insightHeader}:** ${insight}`;
    })
    .join('\n\n---\n\n');
}

export function cleanForexMarkdownText(raw: string): string {
  if (!raw) return '';
  let text = raw
    .replace(/\r\n/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\[Source:[^\]]+\]/gi, '')
    // Normalize excessive asterisks: 3 or more -> exactly 2
    .replace(/\*{3,}/g, '**')
    // Ensure citations [src:N] have preceding space
    .replace(/(\S)(\[{1,2}src:\s*[\d,\s]+\]{1,2})/gi, '$1 $2')
    // Ensure markdown headings (#..####) always start on a new paragraph with blank line before them (never split inside ####)
    .replace(/([^\n#])(?:[ \t]+|[ \t]*\n[ \t]*)(#{1,4}[ \t]+)/g, '$1\n\n$2')
    // Ensure horizontal dividers (---) have blank lines before and after
    .replace(/([^\n-])[ \t]*\n*[ \t]*(?:-{3,})[ \t]*\n*[ \t]*/g, '$1\n\n---\n\n')
    .replace(/(^|\n)[ \t]*(?:-{3,})[ \t]*\n*([^\n-])/g, '$1---\n\n$2')
    // Ensure AI Market Insight / Commentary blocks always start on a fresh paragraph
    .replace(
      /([^\n>💡\s])[ \t]*\n*[ \t]*((?:>[ \t]*)?(?:💡[ \t]*)?\*{0,2}(?:Isesenguzi\s+rya\s+Izi\s+AI|Izi\s+AI\s+Market\s+Insight|AI\s+Market\s+Insight)\b\s*:?)/gi,
      '$1\n\n$2'
    )
    .replace(
      /([^\n>\s])[ \t]*\n*[ \t]*((?:>[ \t]*)?💡[ \t]+(?!\*{0,2}(?:Isesenguzi\s+rya\s+Izi\s+AI|Izi\s+AI\s+Market\s+Insight|AI\s+Market\s+Insight)\b))/gi,
      '$1\n\n$2'
    )
    // Normalize AI Insight lines into clean blockquotes
    .replace(
      /^[ \t]*(?:>[ \t]*)?(?:💡[ \t]*)?\*{0,2}(Isesenguzi\s+rya\s+Izi\s+AI|Izi\s+AI\s+Market\s+Insight|AI\s+Market\s+Insight)\s*:?\*{0,2}[ \t]*/gim,
      '> 💡 **$1:** '
    )
    // Ensure inline stories or headings right after a [src:N] citation break into a new paragraph
    .replace(
      /(\[{1,2}src:\s*[\d,\s]+\]{1,2}[.!?]?)[ \t]*(?=(?:#{1,4}\s|\*{2}(?:[^*\n:]*\s+[^*\n:]*|[^*\n:]{10,})\*{2}|---|>|💡|\d{1,2}\.\s+\*\*))/gi,
      '$1\n\n'
    )
    // Split numbered story headers stuck inline or on single newline
    .replace(/([^\n])[ \t]*\n*[ \t]*(\d{1,2}\.\s+\*{2}[^*\n]{8,}\*{2})/g, '$1\n\n$2')
    // Split heading + body on same line (e.g. #### 📌 **Headline** Summary)
    .replace(/^(#{1,4}[ \t]+(?:📌[ \t]*)?\*\*[^*\n]+\*\*)[ \t]+(?=\S)/gm, '$1\n\n')
    // Split multi-word bold headline stuck to body text on the SAME line (only at line start, excluding blockquotes/lists/colons)
    .replace(/^(?![ \t]*(?:>|[-*][ \t]+|\d+[.)][ \t]+))(\*{2}[^*\n:]+?[ \t]+[^*\n:]+?\*{2})[ \t]+(?=[A-Za-z0-9(\["'💡📌])/gm, '$1\n\n');

  // Convert any remaining single newlines between distinct non-list/non-table/non-blockquote lines into blank lines
  const rawLines = text.split('\n');
  const outLines: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const curr = rawLines[i].trimEnd();
    outLines.push(curr);
    if (i < rawLines.length - 1) {
      const next = rawLines[i + 1].trimStart();
      if (curr.trim().length > 0 && next.trim().length > 0) {
        const isCurrList = /^\s*(?:[-*+]|\d+[.)])\s/.test(curr);
        const isNextList = /^\s*(?:[-*+]|\d+[.)])\s/.test(next);
        const isCurrTable = /^\s*\|/.test(curr);
        const isNextTable = /^\s*\|/.test(next);
        const isCurrQuote = /^\s*>/.test(curr);
        const isNextQuote = /^\s*>/.test(next);
        if (
          !(isCurrList && isNextList) &&
          !(isCurrTable && isNextTable) &&
          !(isCurrQuote && isNextQuote)
        ) {
          outLines.push('');
        }
      }
    }
  }

  return outLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractFirstSrcIndex(block: string, fallbackIdx: number, maxLen: number): number {
  const m = block.match(/\[{1,2}src:\s*(\d+)/i);
  if (m) {
    const parsed = parseInt(m[1], 10);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed < maxLen) {
      return parsed;
    }
  }
  return Math.min(Math.max(0, fallbackIdx), Math.max(0, maxLen - 1));
}

function ensurePerStoryForexInsight(
  formattedText: string,
  articles: RawForexArticle[],
  lang: ForexMonitorLanguage
): string {
  const cleaned = cleanForexMarkdownText(formattedText);
  if (!cleaned) return '';

  const isRw = lang === 'rw';
  const insightHeader = isRw ? 'Isesenguzi rya Izi AI' : 'Izi AI Market Insight';
  const insightRegex = /(?:Isesenguzi\s+rya\s+Izi\s+AI|Izi\s+AI\s+Market\s+Insight|AI\s+Market\s+Insight)/i;

  let blocks = cleaned
    .split(/\n{2,}---\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  if (blocks.length === 1 && articles.length > 1) {
    const splitByHeading = cleaned
      .split(/\n{2,}(?=#{1,4}\s+📌|\*{2}[^*\n]{12,}\*{2})/)
      .map((b) => b.trim())
      .filter(Boolean);
    if (splitByHeading.length > 1) {
      blocks = splitByHeading;
    }
  }

  const enrichedBlocks = blocks.map((block, idx) => {
    if (insightRegex.test(block)) {
      return block;
    }
    if (articles.length === 0) {
      return block;
    }
    const artIdx = extractFirstSrcIndex(block, idx, articles.length);
    const matchedArticle = articles[artIdx] || articles[0];
    const insight = generateRuleBasedForexInsight(matchedArticle, lang);
    return `${block}\n\n> 💡 **${insightHeader}:** ${insight}`;
  });

  return cleanForexMarkdownText(enrichedBlocks.join('\n\n---\n\n'));
}

function sanitizeForexModelText(raw: string): string {
  return cleanForexMarkdownText(raw);
}

function buildForexPreview(body: string): string {
  const clean = body
    .replace(/\*\*/g, '')
    .replace(/\[src:\s*[\d,\s]+\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > 140 ? `${clean.slice(0, 137)}...` : clean;
}

function buildForexUpdateTitle(
  articles: RawForexArticle[],
  lang: ForexMonitorLanguage,
  goldSpot?: XauUsdSpotQuote | null
): string {
  const rawTags = articles.flatMap((a) => a.matchedTags);
  if (goldSpot && !rawTags.includes('XAU/USD')) {
    rawTags.unshift('XAU/USD');
  }
  const uniqueTags = Array.from(new Set(rawTags)).filter((t) => t !== 'FX').slice(0, 3);
  const tagSummary = uniqueTags.length > 0 ? uniqueTags.join(' · ') : 'FX & Macro';
  const latestKigali = articles[0]?.kigaliDateTime || goldSpot?.asOfKigali || formatKigaliDateTimeLabel(Date.now());
  if (lang === 'rw') return `💱 Forex Live (${tagSummary}) • ${latestKigali}`;
  return `💱 Forex Update (${tagSummary}) • ${latestKigali}`;
}

export function getForexMonitorStatus(): {
  ok: boolean;
  approvedDomains: readonly string[];
  persistedSeenCount: number;
  kigaliNow: string;
} {
  loadSeenStore();
  return {
    ok: true,
    approvedDomains: FOREX_APPROVED_DOMAINS,
    persistedSeenCount: serverSeenHashes.size,
    kigaliNow: formatKigaliDateTimeLabel(Date.now()),
  };
}

export async function pollForexMarketUpdates(params: {
  seenHashes?: string[];
  watchedPairs?: string[];
  language?: string;
  force?: boolean;
  clientHasMessages?: boolean;
  customApiKeys?: string | string[];
  getServerApiKeys: (customKeys?: string | string[]) => string[];
}): Promise<{
  status: 'ok' | 'no_new_updates';
  checkedAtMs: number;
  kigaliNow: string;
  scannedCount: number;
  updates: ForexMarketUpdate[];
  seenHashesAdded: string[];
  goldSpot: XauUsdSpotQuote | null;
}> {
  loadSeenStore();
  const checkedAtMs = Date.now();
  const kigaliNow = formatKigaliDateTimeLabel(checkedAtMs);
  const watchedPairs = normalizeForexWatchedPairs(params.watchedPairs);
  const language = normalizeForexLanguage(params.language);
  const clientSeenSet = new Set(sanitizeForexSeenHashes(params.seenHashes));

  const [batches, goldSpot] = await Promise.all([
    Promise.all(FOREX_FEED_SPECS.map((spec) => fetchForexFeedBatch(spec))),
    getLiveGoldXauUsdSpotQuote(Boolean(params.force)),
  ]);
  const flatArticles = batches.flat();

  // Deduplicate across feeds, server cache, and client-supplied hashes
  const collectMatchingArticles = (ignoreClientSeen: boolean): RawForexArticle[] => {
    const cycleSeenTitles = new Set<string>();
    const cycleSeenUrls = new Set<string>();
    const matched: RawForexArticle[] = [];

    for (const art of flatArticles) {
      if (cycleSeenUrls.has(art.urlHash) || cycleSeenTitles.has(art.titleHash)) continue;
      if (!ignoreClientSeen && (clientSeenSet.has(art.urlHash) || clientSeenSet.has(art.titleHash))) continue;
      if (!params.force && (serverSeenHashes.has(art.urlHash) || serverSeenHashes.has(art.titleHash))) continue;

      if (!watchedPairs.includes('ALL')) {
        const matchesFilter = watchedPairs.some((f) => art.matchedTags.includes(f));
        if (!matchesFilter) continue;
      }

      cycleSeenUrls.add(art.urlHash);
      cycleSeenTitles.add(art.titleHash);
      matched.push(art);
    }
    return matched;
  };

  flatArticles.sort((a, b) => b.pubMs - a.pubMs);

  let unseenArticles = collectMatchingArticles(false);

  // If the user forced a check while their Forex chat thread is completely empty,
  // allow surfacing the latest verified stories + live Gold spot immediately.
  if (unseenArticles.length === 0 && params.force && params.clientHasMessages === false) {
    unseenArticles = collectMatchingArticles(true);
  }

  // If still 0 unseen articles:
  // - If thread is empty on force and live Gold spot is available, emit a live XAU/USD snapshot update.
  // - Otherwise skip silent cycle cleanly while returning latest goldSpot for the live header ticker.
  if (unseenArticles.length === 0) {
    if (params.force && params.clientHasMessages === false && goldSpot) {
      const goldSource: ForexMarketSource = {
        title: `${goldSpot.sourceName} (${goldSpot.asOfKigali}) — XAU/USD Spot Live`,
        url: goldSpot.sourceUrl,
        domain: 'fxstreet.com',
        publisherName: goldSpot.sourceName,
      };
      const goldOnlyBody = cleanForexMarkdownText(buildGoldSpotSectionMarkdown(goldSpot, 0, [], language));
      const updateId = `fx_gold_${Math.floor(checkedAtMs / 60_000)}`;
      const goldUpdate: ForexMarketUpdate = {
        updateId,
        title: buildForexUpdateTitle([], language, goldSpot),
        preview: buildForexPreview(goldOnlyBody),
        body: goldOnlyBody,
        kigaliTimestamp: goldSpot.asOfKigali,
        publishedAtMs: checkedAtMs,
        matchedTags: ['XAU/USD'],
        articleHashes: [],
        sources: [goldSource],
        goldSpot,
      };
      return {
        status: 'ok',
        checkedAtMs,
        kigaliNow,
        scannedCount: flatArticles.length,
        updates: [goldUpdate],
        seenHashesAdded: [],
        goldSpot,
      };
    }

    return {
      status: 'no_new_updates',
      checkedAtMs,
      kigaliNow,
      scannedCount: flatArticles.length,
      updates: [],
      seenHashesAdded: [],
      goldSpot,
    };
  }

  const selectedArticles = unseenArticles.slice(0, 4);

  // Resolve final non-wrapper URLs in parallel so source pills never expose news.google.com
  const resolvedArticles = await Promise.all(
    selectedArticles.map(async (art) => {
      const resolvedUrl = await resolveNonWrapperArticleUrl(art.url, art.domain);
      const resolvedUrlHash = `url_${sha256Short(normalizeArticleUrl(resolvedUrl))}`;
      return {
        ...art,
        url: resolvedUrl,
        resolvedUrlHash,
      };
    })
  );

  // Mark seen on server disk immediately before formatting so concurrent polls never duplicate
  const seenHashesAdded: string[] = [];
  for (const art of resolvedArticles) {
    for (const h of [art.urlHash, art.resolvedUrlHash, art.titleHash]) {
      serverSeenHashes.set(h, checkedAtMs);
      if (!seenHashesAdded.includes(h)) seenHashesAdded.push(h);
    }
  }
  saveSeenStore();

  const sources: ForexMarketSource[] = resolvedArticles.map((art) => ({
    title: `${art.sourceName} (${art.kigaliDateTime}) — ${art.title}`,
    url: art.url,
    domain: art.domain,
    publisherName: art.sourceName,
  }));

  const fallbackBody = buildFallbackForexBody(resolvedArticles, language);
  let formattedBody = fallbackBody;

  const apiKeys = params.getServerApiKeys(params.customApiKeys).filter((k) => k && !invalidForexApiKeys.has(k));
  if (apiKeys.length > 0) {
    const generated = await runAiForexMarketAnalysis({
      articles: resolvedArticles,
      language,
      kigaliNow,
      apiKeys,
      goldSpot,
    });
    if (generated) {
      formattedBody = generated;
    }
  }

  // Always include live Gold (XAU/USD) spot price & AI commentary when available
  if (goldSpot) {
    const goldSourceIdx = sources.length;
    sources.push({
      title: `${goldSpot.sourceName} (${goldSpot.asOfKigali}) — XAU/USD Live Spot`,
      url: goldSpot.sourceUrl,
      domain: 'fxstreet.com',
      publisherName: goldSpot.sourceName,
    });
    const goldSection = buildGoldSpotSectionMarkdown(goldSpot, goldSourceIdx, resolvedArticles, language);
    formattedBody = cleanForexMarkdownText(`${goldSection}\n\n---\n\n${formattedBody}`);
  }

  const updateId = `fx_${sha256Short(seenHashesAdded.join('|') + '|' + resolvedArticles[0].pubMs).slice(0, 16)}`;
  const matchedTags = Array.from(
    new Set([
      ...(goldSpot ? ['XAU/USD'] : []),
      ...resolvedArticles.flatMap((a) => a.matchedTags),
    ])
  );

  const update: ForexMarketUpdate = {
    updateId,
    title: buildForexUpdateTitle(resolvedArticles, language, goldSpot),
    preview: buildForexPreview(formattedBody),
    body: formattedBody,
    kigaliTimestamp: resolvedArticles[0].kigaliDateTime || kigaliNow,
    publishedAtMs: resolvedArticles[0].pubMs || checkedAtMs,
    matchedTags,
    articleHashes: seenHashesAdded,
    sources,
    goldSpot,
  };

  return {
    status: 'ok',
    checkedAtMs,
    kigaliNow,
    scannedCount: flatArticles.length,
    updates: [update],
    seenHashesAdded,
    goldSpot,
  };
}

async function runAiForexMarketAnalysis(opts: {
  articles: RawForexArticle[];
  language: ForexMonitorLanguage;
  kigaliNow: string;
  apiKeys: string[];
  goldSpot?: XauUsdSpotQuote | null;
}): Promise<string> {
  const { articles, language, kigaliNow, apiKeys, goldSpot } = opts;
  if (articles.length === 0 || apiKeys.length === 0) return '';

  const contextBlock = articles
    .map((art, idx) => {
      const descLine = art.description ? `\n   Snippet: ${art.description}` : '';
      return `[src:${idx}] Publisher: ${art.sourceName} (${art.domain})\n   Headline: ${art.title}${descLine}\n   Timestamp (${KIGALI_TIMEZONE}): ${art.kigaliDateTime}`;
    })
    .join('\n\n');

  const goldContextLine = goldSpot
    ? `\nVerified Live Gold (XAU/USD) Spot Reference: $${goldSpot.priceUsd.toFixed(2)} (${
        typeof goldSpot.changePercent === 'number'
          ? `${goldSpot.changePercent >= 0 ? '+' : ''}${goldSpot.changePercent.toFixed(2)}%`
          : goldSpot.trend
      }, as of ${goldSpot.asOfKigali})`
    : '';

  const systemInstruction = `You are the automated Forex Market News and Trading Analyst engine for Izi AI.
STRICT FORMATTING & ANALYSIS RULES:
- ${buildLanguageInstruction(language)}
- Report ONLY verified market-moving facts explicitly present in the items below.
- Preserve ALL numbers verbatim using exact digits, price levels, percentages, basis points (bps), magnitude abbreviations ($M vs $B), and exact Africa/Kigali (CAT) timestamps.
- FOR EVERY SINGLE STORY BELOW, YOU MUST OUTPUT THREE DISTINCT PARAGRAPHS SEPARATED BY BLANK LINES (\\n\\n):
  1. Headline on its own line:
     #### 📌 **[Translated/Clean Headline]**
     (blank line)
  2. Fact summary paragraph detailing exact price movements, market levels, central bank context, or data releases, ending with its citation token [src:N].
     (blank line)
  3. AI commentary & market analysis in its own blockquote paragraph:
     - In Kinyarwanda: > 💡 **Isesenguzi rya Izi AI:** [Andika isesenguzi ryiza ry'interuro 1-2 risobanura icyo aya makuru avuze ku isoko, nk'uko pair ishobora gukomeza kugwa/kuzamuka, volatility, cyangwa icyo abashoramari bakwiye kwitondera, utanga amakuru afite umumaro kuri trader ariko udasezeranya inyungu zidakuka].
     - In English: > 💡 **Izi AI Market Insight:** [Provide a sharp, 1-2 sentence trader commentary analyzing what this news means for pair direction, intraday volatility, support/resistance, or risk caution without guaranteed buy/sell promises].
- Separate consecutive stories with a blank line, a divider '---', and another blank line (\\n\\n---\\n\\n).
- NEVER put multiple stories together inline or on the same line, and NEVER omit the AI commentary block on ANY story.
- NEVER include raw URLs, markdown links, [Source: ...] text, or rumors. Keep output crisp and interactive.`;

  const deadlineMs = Date.now() + 9000;
  let attempts = 0;

  for (const model of FOREX_MODELS_TO_TRY) {
    for (const key of apiKeys) {
      if (attempts >= 3 || Date.now() >= deadlineMs) return '';
      if (invalidForexApiKeys.has(key)) continue;
      const comboKey = `${key.slice(-8)}:${model}`;
      if (Date.now() < (forexComboCooldownUntil.get(comboKey) || 0)) continue;

      attempts++;
      const remainingMs = Math.max(2500, Math.min(7500, deadlineMs - Date.now()));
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
          contents: `Current Africa/Kigali time: ${kigaliNow}${goldContextLine}\n\nVerified new Forex & macro releases:\n\n${contextBlock}`,
          config: {
            systemInstruction,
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
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Forex summary timeout')), remainingMs)),
        ]);
        const candidate = sanitizeForexModelText(res.text || '');
        if (candidate && candidate.length >= 40) {
          return ensurePerStoryForexInsight(candidate, articles, language);
        }
      } catch (err: any) {
        const rawErr = String(err?.message || err || '').toLowerCase();
        const status = Number(err?.status || err?.code || 0) || 0;
        if (status === 400 || status === 403 || /api_key_invalid|api key not valid/i.test(rawErr)) {
          invalidForexApiKeys.add(key);
        } else if (status === 429 || /quota|resource_exhausted|rate/i.test(rawErr)) {
          forexComboCooldownUntil.set(comboKey, Date.now() + 10 * 60_000);
        } else if (status === 404 || /not_found/i.test(rawErr)) {
          forexComboCooldownUntil.set(comboKey, Date.now() + 60 * 60_000);
        }
      }
    }
  }
  return '';
}

export async function analyzeClientForexArticles(params: {
  articles: Array<{
    title?: string;
    description?: string;
    url?: string;
    domain?: string;
    publisherName?: string;
    kigaliDateTime?: string;
    matchedTags?: string[];
  }>;
  language?: string;
  customApiKeys?: string | string[];
  getServerApiKeys: (customKeys?: string | string[]) => string[];
}): Promise<{ body: string; preview: string; goldSpot: XauUsdSpotQuote | null }> {
  const language = normalizeForexLanguage(params.language);
  const kigaliNow = formatKigaliDateTimeLabel(Date.now());
  const normalized: RawForexArticle[] = (Array.isArray(params.articles) ? params.articles : [])
    .slice(0, 4)
    .map((a, idx) => {
      const title = stripPublisherSuffix(String(a?.title || '').trim());
      const desc = String(a?.description || '').trim().slice(0, 700);
      const combined = `${title} ${desc}`;
      const matchedTags = Array.isArray(a?.matchedTags) && a.matchedTags.length > 0
        ? a.matchedTags.map((t) => String(t))
        : extractMatchedForexTags(combined);
      return {
        title: title || `Forex Market Update ${idx + 1}`,
        description: desc,
        url: String(a?.url || ''),
        pubDateRaw: '',
        pubMs: Date.now(),
        kigaliDateTime: String(a?.kigaliDateTime || kigaliNow),
        sourceName: String(a?.publisherName || a?.domain || 'Forex Feed'),
        domain: String(a?.domain || 'fxstreet.com'),
        matchedTags: matchedTags.length > 0 ? matchedTags : ['FX'],
        urlHash: '',
        titleHash: '',
      };
    });

  const goldSpot = await getLiveGoldXauUsdSpotQuote(false);

  if (normalized.length === 0) {
    return { body: '', preview: '', goldSpot };
  }

  const fallbackBody = buildFallbackForexBody(normalized, language);
  let finalBody = fallbackBody;

  const apiKeys = params.getServerApiKeys(params.customApiKeys).filter((k) => k && !invalidForexApiKeys.has(k));
  if (apiKeys.length > 0) {
    const generated = await runAiForexMarketAnalysis({
      articles: normalized,
      language,
      kigaliNow,
      apiKeys,
      goldSpot,
    });
    if (generated) {
      finalBody = generated;
    }
  }

  return {
    body: finalBody,
    preview: buildForexPreview(finalBody),
    goldSpot,
  };
}
