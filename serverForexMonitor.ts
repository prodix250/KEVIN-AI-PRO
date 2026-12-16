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
const SOURCE_TIMEOUT_MS = 5500;

const serverSeenHashes = new Map<string, number>();
let seenStoreLoaded = false;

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
  { tag: 'XAU/USD', regex: /\b(?:xau\/?usd|xauusd|spot\s+gold|gold\s+price|bullion)\b/i },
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
  { url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=EURUSD=X,GBPUSD=X,USDJPY=X,DX-Y.NYB', fallbackDomain: 'forexlive.com', fallbackName: 'Forex Feed' },
  // Site-scoped feeds strictly constrained to the approved domains
  {
    url: 'https://news.google.com/rss/search?q=(site:fxstreet.com+OR+site:forexlive.com+OR+site:dailyfx.com)+when:1d&hl=en&gl=US&ceid=US:en',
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
  const timer = setTimeout(() => controller.abort(), 7000);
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
  return fetchRssViaJsonProxy(spec);
}

function buildLanguageInstruction(lang: ForexMonitorLanguage): string {
  switch (lang) {
    case 'rw':
      return 'Write 100% in natural Kinyarwanda (keep official tickers like EUR/USD, GBP/USD, USD/JPY, XAU/USD, DXY, Fed, ECB, BOE, BOJ, PBOC, RBI, CPI, PPI, NFP, PMI, GDP, bps, CAT, $M, $B verbatim).';
    default:
      return 'Write 100% in crisp English.';
  }
}

function generateRuleBasedForexInsight(art: RawForexArticle, lang: ForexMonitorLanguage): string {
  const isRw = lang === 'rw';
  const tags = art.matchedTags || [];

  if (tags.includes('EUR/USD')) {
    return isRw
      ? 'Ibi birerekana ko EUR/USD ishobora guhura n\'ihindagurika rikomeye ry\'ibiciro (volatility); abashoramari barasabwa gucungira hafi urwego rw\'ibiciro rwa support na resistance hamwe n\'icyerekezo cy\'amabanki nkuru (ECB na Fed).'
      : 'This suggests EUR/USD is vulnerable to elevated intraday volatility; traders should closely watch key technical support/resistance levels and upcoming central bank cues.';
  }
  if (tags.includes('XAU/USD')) {
    return isRw
      ? 'Zahabu (XAU/USD) ikomeje gukurikira cyane imbaraga z\'Idolari n\'inyungu z\'impapuro mvunjafaranga (US Treasury yields); abashoramari barasabwa kwitonda ku ntera z\'ihinduka ry\'isoko.'
      : 'Gold (XAU/USD) remains acutely sensitive to Dollar index momentum and Treasury yields; traders should manage risk near multi-day swing pivot levels.';
  }
  if (tags.includes('DXY')) {
    return isRw
      ? 'Icyerekezo cy\'Idolari rya Amerika (DXY) kiri kugira ingaruka zikomeye ku ma pairs yose y\'ingenzi; abashoramari bakwiye gucunga neza ibyago mbere y\'itangazwa ry\'imibare y\'ubukungu.'
      : 'Dollar Index (DXY) momentum continues to drive sentiment across major currency pairs; maintain strict stops around major macroeconomic releases.';
  }
  if (tags.includes('GBP/USD')) {
    return isRw
      ? 'GBP/USD irakomeza kugengwa n\'ibipimo by\'ubukungu bw\'Ubwongereza na Bank of England; gucunga ibyago ku masaha y\'isoko rya London ni ngombwa cyane.'
      : 'GBP/USD price action is driven by UK economic fundamentals and BoE policy expectations; monitor London session liquidity closely.';
  }
  if (tags.includes('USD/JPY')) {
    return isRw
      ? 'USD/JPY irakomeza kugengwa n\'itandukaniro ry\'inyungu hagati ya Fed na Bank of Japan (BoJ); witondere ubutumwa bw\'abategetsi ba Bank of Japan ku gaciro k\'iyeni.'
      : 'USD/JPY continues tracking the US-Japan interest rate differential; stay alert to potential BoJ verbal intervention or policy commentary.';
  }
  if (tags.includes('CENTRAL_BANKS')) {
    return isRw
      ? 'Ibyemezo n\'amagambo y\'amabanki nkuru biri guha umurongo isoko; amadorari n\'ama currencies ahanganye bishobora guhita bihinduka vuba.'
      : 'Central bank commentary and rate trajectories are steering broader foreign exchange sentiment; watch for rapid repricing in affected currency pairs.';
  }
  if (tags.includes('MACRO')) {
    return isRw
      ? 'Imibare y\'ubukungu (Macro indicators) iri guhindura ibyitegererezo by\'isoko; abashoramari barasabwa kwirinda gufungura ingano nini z\'amasoko (position sizing).'
      : 'Macroeconomic releases are shifting near-term rate outlooks; ensure disciplined risk sizing ahead of volatility spikes.';
  }
  return isRw
    ? 'Ibi bivuze ko abashoramari bakwiye kwitonda ku ihindagurika ry\'isoko (market volatility) no gucunga neza ingano y\'ibyago (risk management).'
    : 'Traders should factor in potential shifts in market sentiment and maintain tight risk controls across active currency holdings.';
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
  return raw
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
    // Fix spaces inside bold asterisks: ** text ** -> **text**
    .replace(/\*\*\s+([^*\n]+?)\s+\*\*/g, '**$1**')
    .replace(/\*\*\s+([^*\n]+?)\*\*/g, '**$1**')
    .replace(/\*\*([^*\n]+?)\s+\*\*/g, '**$1**')
    // Ensure citations [src:N] have preceding space
    .replace(/(\S)\[src:/gi, '$1 [src:')
    // Remove standalone stray asterisks that break word formatting
    .replace(/(^|\s)\*(?!\*|\w)(\s|$)/g, '$1$2')
    // Ensure headlines start on a fresh paragraph with double newline
    .replace(/([^\n])\n?(#{1,4}\s+|\*{2}[^*\n]{8,}\*{2})/g, '$1\n\n$2')
    // Ensure body text after headline starts on a fresh paragraph
    .replace(/(\*{2}[^*\n]{8,}\*{2})\s*(?!\n\n)([A-Za-z0-9💡📌])/g, '$1\n\n$2')
    // Ensure AI Insight blocks have blank lines before and after
    .replace(/([^\n])\n?(>?\s*💡\s*\*{0,2}(?:Isesenguzi|Izi AI|AI Market Insight)[^\n]*)/gi, '$1\n\n$2')
    // Ensure divider lines have blank lines before and after
    .replace(/([^\n])\n?(---\s*)\n?([^\n])/g, '$1\n\n---\n\n$3')
    // Collapse excess blank lines to double newlines
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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

function buildForexUpdateTitle(articles: RawForexArticle[], lang: ForexMonitorLanguage): string {
  const uniqueTags = Array.from(new Set(articles.flatMap((a) => a.matchedTags))).filter((t) => t !== 'FX').slice(0, 3);
  const tagSummary = uniqueTags.length > 0 ? uniqueTags.join(' · ') : 'FX & Macro';
  const latestKigali = articles[0]?.kigaliDateTime || formatKigaliDateTimeLabel(Date.now());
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
  customApiKeys?: string | string[];
  getServerApiKeys: (customKeys?: string | string[]) => string[];
}): Promise<{
  status: 'ok' | 'no_new_updates';
  checkedAtMs: number;
  kigaliNow: string;
  scannedCount: number;
  updates: ForexMarketUpdate[];
  seenHashesAdded: string[];
}> {
  loadSeenStore();
  const checkedAtMs = Date.now();
  const kigaliNow = formatKigaliDateTimeLabel(checkedAtMs);
  const watchedPairs = normalizeForexWatchedPairs(params.watchedPairs);
  const language = normalizeForexLanguage(params.language);
  const clientSeenSet = new Set(sanitizeForexSeenHashes(params.seenHashes));

  const batches = await Promise.all(FOREX_FEED_SPECS.map((spec) => fetchForexFeedBatch(spec)));
  const flatArticles = batches.flat();

  // Deduplicate across feeds, server cache, and client-supplied hashes
  const cycleSeenTitles = new Set<string>();
  const cycleSeenUrls = new Set<string>();
  const unseenArticles: RawForexArticle[] = [];

  flatArticles.sort((a, b) => b.pubMs - a.pubMs);

  for (const art of flatArticles) {
    if (cycleSeenUrls.has(art.urlHash) || cycleSeenTitles.has(art.titleHash)) continue;
    if (clientSeenSet.has(art.urlHash) || clientSeenSet.has(art.titleHash)) continue;
    if (!params.force && (serverSeenHashes.has(art.urlHash) || serverSeenHashes.has(art.titleHash))) continue;

    // Pair / Macro filter check
    if (!watchedPairs.includes('ALL')) {
      const matchesFilter = watchedPairs.some((f) => art.matchedTags.includes(f));
      if (!matchesFilter) continue;
    }

    cycleSeenUrls.add(art.urlHash);
    cycleSeenTitles.add(art.titleHash);
    unseenArticles.push(art);
  }

  // Silent cycle: skip completely when zero unseen verified items exist
  if (unseenArticles.length === 0) {
    return {
      status: 'no_new_updates',
      checkedAtMs,
      kigaliNow,
      scannedCount: flatArticles.length,
      updates: [],
      seenHashesAdded: [],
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
    const contextBlock = resolvedArticles
      .map((art, idx) => {
        const descLine = art.description ? `\n   Snippet: ${art.description}` : '';
        return `[src:${idx}] Publisher: ${art.sourceName} (${art.domain})\n   Headline: ${art.title}${descLine}\n   Timestamp (${KIGALI_TIMEZONE}): ${art.kigaliDateTime}`;
      })
      .join('\n\n');

    const systemInstruction = `You are the automated Forex Market News and Trading Analyst engine for Izi AI.
STRICT FORMATTING & ANALYSIS RULES:
- ${buildLanguageInstruction(language)}
- Report ONLY verified market-moving facts explicitly present in the items below.
- Preserve ALL numbers verbatim using exact digits, price levels, percentages, basis points (bps), magnitude abbreviations ($M vs $B), and exact Africa/Kigali (CAT) timestamps.
- FOR EVERY STORY, ALWAYS PRODUCE THREE DISTINCT BLOCKS SEPARATED BY BLANK LINES:
  1. Headline block on its own line:
     #### 📌 **[Exact Headline]**
  2. Fact summary paragraph detailing exact price movements, market levels, central bank context, or data releases, ending with its citation token [src:N].
  3. AI commentary block on its own line:
     - In Kinyarwanda: > 💡 **Isesenguzi rya Izi AI:** [Provide a smart, 1-2 sentence actionable trader analysis on what this news means for currency pair volatility, market sentiment, support/resistance, or trader caution, without guaranteed buy/sell signals].
     - In English: > 💡 **Izi AI Market Insight:** [Provide a smart, 1-2 sentence actionable trader analysis on currency pair volatility, market sentiment, key support/resistance levels, or risk considerations, without guaranteed buy/sell signals].
  4. Separate consecutive stories with a blank line and '---' divider.
- NEVER put multiple stories together inline or in a single paragraph. Every headline, every summary, and every AI commentary MUST be on its own separated paragraph.
- NEVER include raw URLs, markdown links, [Source: ...] text, or rumors. Keep output clean and crisp.`;

    let generatedText = '';
    outer: for (const model of FOREX_MODELS_TO_TRY) {
      for (const key of apiKeys) {
        if (invalidForexApiKeys.has(key)) continue;
        const comboKey = `${key.slice(-8)}:${model}`;
        if (Date.now() < (forexComboCooldownUntil.get(comboKey) || 0)) continue;

        try {
          const ai = new GoogleGenAI({
            apiKey: key,
            httpOptions: {
              apiVersion: 'v1beta',
              headers: { 'User-Agent': 'aistudio-build' },
            },
          });
          const res = await Promise.race([
            ai.models.generateContent({
              model,
              contents: `Current Africa/Kigali time: ${kigaliNow}\n\nVerified new Forex & macro releases:\n\n${contextBlock}`,
              config: {
                systemInstruction,
                ...(model === 'gemini-4-hydrogen'
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : model === 'gemini-3.1-flash-lite'
                    ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                    : {}),
              },
            }),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Forex summary timeout')), 12000)),
          ]);
          const candidate = sanitizeForexModelText(res.text || '');
          if (candidate && candidate.length >= 40) {
            generatedText = candidate;
            break outer;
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

    if (generatedText) {
      formattedBody = generatedText;
    }
  }

  const updateId = `fx_${sha256Short(seenHashesAdded.join('|') + '|' + resolvedArticles[0].pubMs).slice(0, 16)}`;
  const matchedTags = Array.from(new Set(resolvedArticles.flatMap((a) => a.matchedTags)));

  const update: ForexMarketUpdate = {
    updateId,
    title: buildForexUpdateTitle(resolvedArticles, language),
    preview: buildForexPreview(formattedBody),
    body: formattedBody,
    kigaliTimestamp: resolvedArticles[0].kigaliDateTime || kigaliNow,
    publishedAtMs: resolvedArticles[0].pubMs || checkedAtMs,
    matchedTags,
    articleHashes: seenHashesAdded,
    sources,
  };

  return {
    status: 'ok',
    checkedAtMs,
    kigaliNow,
    scannedCount: flatArticles.length,
    updates: [update],
    seenHashesAdded,
  };
}
