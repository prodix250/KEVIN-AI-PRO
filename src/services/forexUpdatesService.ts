import {
  DEFAULT_FOREX_MONITOR_SETTINGS,
  FOREX_LANGUAGE_OPTIONS,
  ForexMarketUpdate,
  ForexMonitorLanguage,
  ForexMonitorSettings,
  clampForexIntervalMinutes,
  normalizeForexLanguage,
  normalizeForexWatchedPairs,
  sanitizeForexSeenHashes,
} from './forexUpdatesConfig';
import {
  getGeminiApiKeysArray,
  getUserCustomApiKey,
  playNewsNotificationSound,
  resolveApiEndpoint,
} from './geminiService';

export const FOREX_SETTINGS_STORAGE_KEY = 'izi_ai_forex_settings_v1';
export const FOREX_SEEN_HASHES_STORAGE_KEY = 'izi_ai_forex_seen_hashes_v1';
export const FOREX_UNREAD_COUNT_STORAGE_KEY = 'izi_ai_forex_unread_count_v1';
export const FOREX_LAST_CHECK_STORAGE_KEY = 'izi_ai_forex_last_check_v1';
export const FOREX_UPDATE_EVENT = 'iziForexUpdateReceived';

export interface PollForexResult {
  status: 'ok' | 'no_updates' | 'error';
  checkedAtMs: number;
  kigaliNow?: string;
  scannedCount?: number;
  updates: ForexMarketUpdate[];
  seenHashesAdded: string[];
  error?: string;
}

export function getStoredForexSeenHashes(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FOREX_SEEN_HASHES_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeForexSeenHashes(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveStoredForexSeenHashes(hashes: string[]): string[] {
  const sanitized = sanitizeForexSeenHashes(hashes);
  if (typeof window === 'undefined') return sanitized;
  try {
    window.localStorage.setItem(FOREX_SEEN_HASHES_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {}
  return sanitized;
}

export function appendStoredForexSeenHashes(newHashes: string[]): string[] {
  const current = getStoredForexSeenHashes();
  return saveStoredForexSeenHashes([...current, ...newHashes]);
}

export function loadLocalForexSettings(): ForexMonitorSettings {
  const storedSeen = getStoredForexSeenHashes();
  if (typeof window === 'undefined') {
    return {
      ...DEFAULT_FOREX_MONITOR_SETTINGS,
      forexSeenHashes: storedSeen,
    };
  }
  try {
    const raw = window.localStorage.getItem(FOREX_SETTINGS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<ForexMonitorSettings>) : {};
    return {
      forexMonitorEnabled:
        typeof parsed.forexMonitorEnabled === 'boolean'
          ? parsed.forexMonitorEnabled
          : DEFAULT_FOREX_MONITOR_SETTINGS.forexMonitorEnabled,
      forexIntervalMinutes: clampForexIntervalMinutes(parsed.forexIntervalMinutes),
      forexWatchedPairs: normalizeForexWatchedPairs(parsed.forexWatchedPairs),
      forexLanguage: normalizeForexLanguage(parsed.forexLanguage),
      forexSeenHashes: sanitizeForexSeenHashes([...storedSeen, ...(parsed.forexSeenHashes || [])]),
    };
  } catch {
    return {
      ...DEFAULT_FOREX_MONITOR_SETTINGS,
      forexSeenHashes: storedSeen,
    };
  }
}

export function saveLocalForexSettings(settings: Partial<ForexMonitorSettings>): ForexMonitorSettings {
  const current = loadLocalForexSettings();
  const merged: ForexMonitorSettings = {
    forexMonitorEnabled:
      typeof settings.forexMonitorEnabled === 'boolean'
        ? settings.forexMonitorEnabled
        : current.forexMonitorEnabled,
    forexIntervalMinutes: clampForexIntervalMinutes(
      settings.forexIntervalMinutes ?? current.forexIntervalMinutes
    ),
    forexWatchedPairs: normalizeForexWatchedPairs(
      settings.forexWatchedPairs ?? current.forexWatchedPairs
    ),
    forexLanguage: normalizeForexLanguage(settings.forexLanguage ?? current.forexLanguage),
    forexSeenHashes: sanitizeForexSeenHashes([
      ...current.forexSeenHashes,
      ...(settings.forexSeenHashes ?? []),
    ]),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FOREX_SETTINGS_STORAGE_KEY, JSON.stringify(merged));
      saveStoredForexSeenHashes(merged.forexSeenHashes);
    } catch {}
  }

  return merged;
}

export function loadLocalForexUnreadCount(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const num = Number(window.localStorage.getItem(FOREX_UNREAD_COUNT_STORAGE_KEY) || 0);
    return Number.isFinite(num) && num > 0 ? Math.min(999, Math.floor(num)) : 0;
  } catch {
    return 0;
  }
}

export function saveLocalForexUnreadCount(count: number): number {
  const safe = Math.max(0, Math.min(999, Math.floor(Number(count) || 0)));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FOREX_UNREAD_COUNT_STORAGE_KEY, String(safe));
    } catch {}
  }
  return safe;
}

export function loadLocalForexLastCheckMs(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const num = Number(window.localStorage.getItem(FOREX_LAST_CHECK_STORAGE_KEY) || 0);
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function saveLocalForexLastCheckMs(ts: number): void {
  if (typeof window === 'undefined' || !ts || !Number.isFinite(ts)) return;
  try {
    window.localStorage.setItem(FOREX_LAST_CHECK_STORAGE_KEY, String(Math.floor(ts)));
  } catch {}
}

export function triggerForexNotification(update: ForexMarketUpdate): void {
  if (typeof window === 'undefined' || !update) return;

  let nativePlayedSound = false;
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.showNewsNotification) {
      nativePlayedSound = Boolean(
        bridge.showNewsNotification(update.title, update.preview, update.updateId)
      );
    }
    if (bridge?.showNotification) {
      bridge.showNotification(update.title, update.preview, `forex:${update.updateId}`);
    }
  } catch {}

  try {
    const cap = (window as any).Capacitor;
    const LocalNotifications = (window as any).Capacitor?.Plugins?.LocalNotifications;
    if (cap?.isNativePlatform?.() && LocalNotifications?.schedule) {
      void LocalNotifications.schedule({
        notifications: [
          {
            title: update.title,
            body: update.preview,
            id: Math.abs(hashCode(update.updateId)) % 2147483647,
            schedule: { at: new Date(Date.now() + 100) },
            sound: 'default',
            extra: { tag: `forex:${update.updateId}` },
          },
        ],
      }).catch(() => {});
    }
  } catch {}

  if (!nativePlayedSound) {
    try {
      playNewsNotificationSound();
    } catch {}
  }

  try {
    const desktopBridge = (window as any).IziDesktopBridge;
    if (desktopBridge?.isElectron && desktopBridge?.showNotification) {
      desktopBridge.showNotification({
        title: update.title,
        body: update.preview,
        tag: `forex:${update.updateId}`,
      });
    } else if ('Notification' in window) {
      if (Notification.permission === 'granted') {
        const notif = new Notification(update.title, {
          body: update.preview,
          icon: '/assets/aistudio/image_020a0787.png',
          tag: `forex:${update.updateId}`,
        });
        notif.onclick = () => {
          window.focus();
          notif.close();
        };
      } else if (Notification.permission === 'default') {
        Notification.requestPermission()
          .then((perm) => {
            if (perm === 'granted') {
              new Notification(update.title, {
                body: update.preview,
                icon: '/assets/aistudio/image_020a0787.png',
                tag: `forex:${update.updateId}`,
              });
            }
          })
          .catch(() => {});
      }
    }
  } catch {}

  try {
    window.dispatchEvent(
      new CustomEvent(FOREX_UPDATE_EVENT, {
        detail: update,
      })
    );
  } catch {}
}

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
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
    // Fix bold headlines stuck directly to body text
    .replace(/(\*\*[^*\n]+?\*\*)\s*([A-Za-z0-9])/g, '$1\n$2')
    // Ensure citations [src:N] have preceding space
    .replace(/(\S)\[src:/gi, '$1 [src:')
    // Remove standalone stray asterisks that break formatting
    .replace(/(^|\s)\*(?!\*|\w)(\s|$)/g, '$1$2')
    // Collapse excess blank lines
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const CLIENT_FOREX_FEEDS: Array<{
  url: string;
  domain: string;
  name: string;
}> = [
  { url: 'https://www.forexlive.com/feed/news', domain: 'forexlive.com', name: 'ForexLive' },
  { url: 'https://www.fxstreet.com/rss/news', domain: 'fxstreet.com', name: 'FXStreet' },
  { url: 'https://www.fxstreet.com/rss/analysis', domain: 'fxstreet.com', name: 'FXStreet' },
  { url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', domain: 'cnbc.com', name: 'CNBC' },
];

const FOREX_PAIR_PATTERNS: Array<{ tag: string; regex: RegExp }> = [
  { tag: 'EUR/USD', regex: /\b(?:eur\/?usd|eurusd|euro[-\s]dollar)\b/i },
  { tag: 'GBP/USD', regex: /\b(?:gbp\/?usd|gbpusd|cable|sterling)\b/i },
  { tag: 'USD/JPY', regex: /\b(?:usd\/?jpy|usdjpy|dollar[-\s]yen|japanese\s+yen)\b/i },
  { tag: 'XAU/USD', regex: /\b(?:xau\/?usd|xauusd|spot\s+gold|gold\s+price|bullion)\b/i },
  { tag: 'DXY', regex: /\b(?:dxy|us\s+dollar\s+index|dollar\s+index|greenback)\b/i },
  { tag: 'CENTRAL_BANKS', regex: /\b(?:fed|fomc|powell|ecb|lagarde|boe|boj|pboc|rate\s+(?:cut|hike|decision|hold)|central\s+bank|basis\s+points|\bbps\b)\b/i },
  { tag: 'MACRO', regex: /\b(?:cpi|ppi|pce|nfp|nonfarm|pmi|gdp|inflation|treasury\s+yields?|bond\s+yields?)\b/i },
];

function formatClientKigaliTimestamp(ms: number): string {
  try {
    const d = new Date(ms);
    const dateStr = d.toLocaleDateString('en-CA', { timeZone: 'Africa/Kigali' });
    const timeStr = d.toLocaleTimeString('en-GB', {
      timeZone: 'Africa/Kigali',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `${dateStr} ${timeStr} CAT`;
  } catch {
    return `${new Date(ms).toISOString().slice(0, 10)} CAT`;
  }
}

async function fetchClientSideForexFallback(params: {
  settings: ForexMonitorSettings;
  seenHashes: string[];
  force?: boolean;
}): Promise<PollForexResult> {
  const checkedAtMs = Date.now();
  const kigaliNow = formatClientKigaliTimestamp(checkedAtMs);
  const clientSeenSet = new Set(params.seenHashes);
  const watchedPairs = normalizeForexWatchedPairs(params.settings.forexWatchedPairs);
  const isKinyarwanda = params.settings.forexLanguage === 'rw';

  try {
    const promises = CLIENT_FOREX_FEEDS.map(async (feed) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8500);
      try {
        const proxyUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feed.url)}`;
        const res = await fetch(proxyUrl, { signal: controller.signal });
        if (!res.ok) return [];
        const data = (await res.json().catch(() => null)) as {
          status?: string;
          items?: Array<{
            title?: string;
            description?: string;
            content?: string;
            link?: string;
            pubDate?: string;
          }>;
        } | null;
        if (!data || data.status !== 'ok' || !Array.isArray(data.items)) return [];
        return data.items.map((it) => ({ ...it, feedDomain: feed.domain, feedName: feed.name }));
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
      }
    });

    const results = await Promise.all(promises);
    const flatItems = results.flat();
    if (flatItems.length === 0) {
      return { status: 'no_updates', checkedAtMs, kigaliNow, updates: [], seenHashesAdded: [] };
    }

    const cutoffMs = checkedAtMs - 24 * 3600 * 1000;
    const candidates: Array<{
      title: string;
      desc: string;
      url: string;
      pubMs: number;
      domain: string;
      publisher: string;
      hash: string;
      matchedTags: string[];
    }> = [];

    const seenUrlsInBatch = new Set<string>();

    for (const item of flatItems) {
      const title = (item.title || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s[-–|]\s(?:FXStreet|ForexLive|CNBC|Bloomberg).*$/i, '')
        .trim();
      if (!title || title.length < 14) continue;

      const url = String(item.link || '').trim();
      if (!url || !url.startsWith('http')) continue;

      const hash = `url_${hashCode(url).toString(16)}`;
      const titleHash = `ttl_${hashCode(title.slice(0, 80).toLowerCase().replace(/[^a-z0-9]/g, '')).toString(16)}`;

      if (seenUrlsInBatch.has(hash)) continue;
      if (clientSeenSet.has(hash) || clientSeenSet.has(titleHash)) continue;

      const pubMs = item.pubDate ? Date.parse(item.pubDate) : checkedAtMs;
      if (Number.isFinite(pubMs) && pubMs < cutoffMs) continue;

      const rawDesc = (item.description || item.content || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 600);

      const combined = `${title} ${rawDesc}`;
      const matchedTags: string[] = [];
      for (const rule of FOREX_PAIR_PATTERNS) {
        if (rule.regex.test(combined)) matchedTags.push(rule.tag);
      }
      if (matchedTags.length === 0) matchedTags.push('FX');

      if (!watchedPairs.includes('ALL')) {
        const matches = watchedPairs.some((w) => matchedTags.includes(w));
        if (!matches) continue;
      }

      seenUrlsInBatch.add(hash);
      candidates.push({
        title,
        desc: rawDesc,
        url,
        pubMs: Number.isFinite(pubMs) ? pubMs : checkedAtMs,
        domain: item.feedDomain,
        publisher: item.feedName,
        hash,
        matchedTags,
      });
    }

    if (candidates.length === 0) {
      return { status: 'no_updates', checkedAtMs, kigaliNow, updates: [], seenHashesAdded: [] };
    }

    candidates.sort((a, b) => b.pubMs - a.pubMs);
    const selected = candidates.slice(0, 3);
    const seenHashesAdded = selected.map((s) => s.hash);

    const sources = selected.map((s) => ({
      title: `${s.publisher} (${formatClientKigaliTimestamp(s.pubMs)}) — ${s.title}`,
      url: s.url,
      domain: s.domain,
      publisherName: s.publisher,
    }));

    const updateBodyLines = selected.map((s, idx) => {
      const timeLabel = isKinyarwanda ? 'Igihe' : 'Published';
      const cleanDesc =
        s.desc && !s.desc.startsWith(s.title.slice(0, 20))
          ? s.desc
          : `${s.title} — ${s.publisher}`;
      return `**${s.title}**\n${cleanDesc} (${timeLabel}: ${formatClientKigaliTimestamp(s.pubMs)}) [src:${idx}]`;
    });

    const body = cleanForexMarkdownText(updateBodyLines.join('\n\n'));
    const uniqueTags = Array.from(new Set(selected.flatMap((s) => s.matchedTags))).filter((t) => t !== 'FX');
    const tagSummary = uniqueTags.length > 0 ? uniqueTags.slice(0, 3).join(' · ') : 'FX & Macro';
    const title = isKinyarwanda
      ? `💱 Forex Live (${tagSummary}) • ${formatClientKigaliTimestamp(selected[0].pubMs)}`
      : `💱 Forex Update (${tagSummary}) • ${formatClientKigaliTimestamp(selected[0].pubMs)}`;

    const preview = body.replace(/\*\*/g, '').replace(/\[src:[^\]]+\]/gi, '').slice(0, 137) + '...';

    const update: ForexMarketUpdate = {
      updateId: `fx_c_${hashCode(selected[0].hash + '|' + selected[0].pubMs).toString(16)}`,
      title,
      preview,
      body,
      kigaliTimestamp: formatClientKigaliTimestamp(selected[0].pubMs),
      publishedAtMs: selected[0].pubMs,
      matchedTags: selected.flatMap((s) => s.matchedTags),
      articleHashes: seenHashesAdded,
      sources,
    };

    saveLocalForexLastCheckMs(checkedAtMs);
    appendStoredForexSeenHashes(seenHashesAdded);

    return {
      status: 'ok',
      checkedAtMs,
      kigaliNow,
      scannedCount: flatItems.length,
      updates: [update],
      seenHashesAdded,
    };
  } catch (err: any) {
    return { status: 'error', checkedAtMs, updates: [], seenHashesAdded: [], error: err?.message };
  }
}

let inFlightForexPoll: Promise<PollForexResult> | null = null;

export async function pollForexUpdatesOnce(params: {
  settings: ForexMonitorSettings;
  seenHashes?: string[];
  force?: boolean;
}): Promise<PollForexResult> {
  if (typeof window === 'undefined') {
    return { status: 'no_updates', checkedAtMs: Date.now(), updates: [], seenHashesAdded: [] };
  }
  if (!params.force && !params.settings.forexMonitorEnabled) {
    return { status: 'no_updates', checkedAtMs: Date.now(), updates: [], seenHashesAdded: [] };
  }
  if (inFlightForexPoll) {
    return inFlightForexPoll;
  }

  inFlightForexPoll = (async (): Promise<PollForexResult> => {
    const checkedAtMs = Date.now();
    try {
      const mergedSeen = sanitizeForexSeenHashes([
        ...getStoredForexSeenHashes(),
        ...(params.settings.forexSeenHashes || []),
        ...(params.seenHashes || []),
      ]);
      const endpoint = resolveApiEndpoint('/api/forex-updates/poll');
      const customApiKey = getUserCustomApiKey();
      const customApiKeys = getGeminiApiKeysArray();

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);

      let backendFailed = false;
      let data: PollForexResult | null = null;

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seenHashes: mergedSeen,
            watchedPairs: normalizeForexWatchedPairs(params.settings.forexWatchedPairs),
            language: normalizeForexLanguage(params.settings.forexLanguage),
            force: Boolean(params.force),
            customApiKey,
            customApiKeys,
          }),
          signal: controller.signal,
        });

        if (res.ok) {
          data = (await res.json().catch(() => null)) as PollForexResult | null;
        } else {
          backendFailed = true;
        }
      } catch {
        backendFailed = true;
      } finally {
        clearTimeout(timeout);
      }

      const updates = Array.isArray(data?.updates) ? data!.updates : [];
      const seenHashesAdded = Array.isArray(data?.seenHashesAdded) ? data!.seenHashesAdded : [];
      const finalCheckedAt = Number(data?.checkedAtMs) || checkedAtMs;

      if (updates.length > 0) {
        saveLocalForexLastCheckMs(finalCheckedAt);
        if (seenHashesAdded.length > 0) {
          appendStoredForexSeenHashes(seenHashesAdded);
        }
        return {
          status: 'ok',
          checkedAtMs: finalCheckedAt,
          kigaliNow: data?.kigaliNow,
          scannedCount: data?.scannedCount,
          updates,
          seenHashesAdded,
        };
      }

      // If backend failed or if force refresh requested and backend returned 0 updates:
      // Run robust client-side RSS-to-JSON fallback that bypasses CORS
      if (backendFailed || (params.force && updates.length === 0)) {
        const fallback = await fetchClientSideForexFallback({
          settings: params.settings,
          seenHashes: mergedSeen,
          force: params.force,
        });
        if (fallback.updates.length > 0) {
          return fallback;
        }
      }

      saveLocalForexLastCheckMs(finalCheckedAt);
      return {
        status: data?.status || 'no_updates',
        checkedAtMs: finalCheckedAt,
        kigaliNow: data?.kigaliNow,
        scannedCount: data?.scannedCount,
        updates: [],
        seenHashesAdded: [],
      };
    } catch (err: any) {
      // Final attempt: client-side RSS-to-JSON fallback
      try {
        const mergedSeen = sanitizeForexSeenHashes([
          ...getStoredForexSeenHashes(),
          ...(params.settings.forexSeenHashes || []),
          ...(params.seenHashes || []),
        ]);
        const fallback = await fetchClientSideForexFallback({
          settings: params.settings,
          seenHashes: mergedSeen,
          force: params.force,
        });
        if (fallback.updates.length > 0) {
          return fallback;
        }
      } catch {}

      return {
        status: 'error',
        checkedAtMs,
        updates: [],
        seenHashesAdded: [],
        error: err?.message || 'Network error',
      };
    } finally {
      inFlightForexPoll = null;
    }
  })();

  return inFlightForexPoll;
}

const MESSAGE_TRANSLATION_CACHE_KEY = 'izi_ai_msg_translations_v1';
const FOREX_MSG_ORIGIN_LANG_KEY = 'izi_ai_forex_msg_langs_v1';
const MAX_CACHED_TRANSLATIONS = 80;
const inMemoryTranslationCache = new Map<string, string>();

function buildTranslationCacheKey(messageId: string, sourceText: string, targetLang: ForexMonitorLanguage): string {
  const sig = `${sourceText.length}:${sourceText.slice(0, 48)}:${sourceText.slice(-24)}`;
  return `${messageId}::${targetLang}::${sig}`;
}

export function getForexLanguageLabel(lang: ForexMonitorLanguage): string {
  return FOREX_LANGUAGE_OPTIONS.find((item) => item.id === lang)?.label || 'English';
}

export function recordForexMessageOriginLang(messageId: string, lang: ForexMonitorLanguage): void {
  if (typeof window === 'undefined' || !messageId) return;
  try {
    const raw = window.localStorage.getItem(FOREX_MSG_ORIGIN_LANG_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, ForexMonitorLanguage>) : {};
    const keys = Object.keys(parsed);
    if (keys.length >= 200) {
      for (const k of keys.slice(0, keys.length - 150)) {
        delete parsed[k];
      }
    }
    parsed[messageId] = normalizeForexLanguage(lang);
    window.localStorage.setItem(FOREX_MSG_ORIGIN_LANG_KEY, JSON.stringify(parsed));
  } catch {}
}

export function getForexMessageOriginLang(messageId: string): ForexMonitorLanguage {
  if (typeof window === 'undefined' || !messageId) return 'en';
  try {
    const raw = window.localStorage.getItem(FOREX_MSG_ORIGIN_LANG_KEY);
    if (!raw) return 'en';
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return normalizeForexLanguage(parsed?.[messageId]);
  } catch {
    return 'en';
  }
}

export function getCachedMessageTranslation(
  messageId: string,
  sourceText: string,
  targetLang: ForexMonitorLanguage
): string | null {
  const key = buildTranslationCacheKey(messageId, sourceText, targetLang);
  const mem = inMemoryTranslationCache.get(key);
  if (mem) return mem;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(MESSAGE_TRANSLATION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, string>;
    const hit = parsed?.[key];
    if (typeof hit === 'string' && hit.trim()) {
      inMemoryTranslationCache.set(key, hit);
      return hit;
    }
  } catch {}
  return null;
}

function saveCachedMessageTranslation(
  messageId: string,
  sourceText: string,
  targetLang: ForexMonitorLanguage,
  translatedText: string
): void {
  const key = buildTranslationCacheKey(messageId, sourceText, targetLang);
  inMemoryTranslationCache.set(key, translatedText);
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(MESSAGE_TRANSLATION_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    const keys = Object.keys(parsed);
    if (keys.length >= MAX_CACHED_TRANSLATIONS) {
      for (const oldKey of keys.slice(0, keys.length - MAX_CACHED_TRANSLATIONS + 1)) {
        delete parsed[oldKey];
      }
    }
    parsed[key] = translatedText;
    window.localStorage.setItem(MESSAGE_TRANSLATION_CACHE_KEY, JSON.stringify(parsed));
  } catch {}
}

export async function translateMessageViaApi(params: {
  messageId: string;
  text: string;
  targetLanguage: ForexMonitorLanguage;
}): Promise<{ translatedText: string; fromCache: boolean }> {
  const targetLang = normalizeForexLanguage(params.targetLanguage);
  const sourceText = String(params.text || '').trim();
  if (!sourceText) {
    throw new Error('No message text to translate.');
  }

  const cached = getCachedMessageTranslation(params.messageId, sourceText, targetLang);
  if (cached) {
    return { translatedText: cached, fromCache: true };
  }

  const endpoint = resolveApiEndpoint('/api/translate');
  const customApiKey = getUserCustomApiKey();
  const customApiKeys = getGeminiApiKeysArray();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 18000);

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: sourceText,
      targetLanguage: targetLang,
      customApiKey,
      customApiKeys,
    }),
    signal: controller.signal,
  }).finally(() => clearTimeout(timeout));

  const data = (await res.json().catch(() => null)) as { translatedText?: string; error?: string } | null;
  if (!res.ok || !data?.translatedText?.trim()) {
    throw new Error(data?.error || `Translation failed (HTTP ${res.status})`);
  }

  const translatedText = data.translatedText.trim();
  saveCachedMessageTranslation(params.messageId, sourceText, targetLang, translatedText);
  return { translatedText, fromCache: false };
}
