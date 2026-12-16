import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  DEFAULT_FOREX_MONITOR_SETTINGS,
  FOREX_LANGUAGE_OPTIONS,
  ForexMarketUpdate,
  ForexMonitorLanguage,
  ForexMonitorSettings,
  XauUsdSpotQuote,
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
export const FOREX_NOTIFIED_STORAGE_KEY = 'izi_ai_forex_notified_ids_v1';
export const FOREX_UPDATE_EVENT = 'iziForexUpdateReceived';
export const FOREX_NOTIFICATION_TAPPED_EVENT = 'kevinForexNotificationTapped';
export const FOREX_NATIVE_RECEIVED_EVENT = 'kevinForexNativeReceived';
export const FOREX_NOTIFICATION_TITLE = 'Izi AI: Forex Update 🚨';
const FOREX_CAPACITOR_CHANNEL_ID = 'kevin_forex_alerts_v1';
const MAX_STORED_NOTIFIED_KEYS = 300;

export interface PollForexResult {
  status: 'ok' | 'no_updates' | 'no_new_updates' | 'error';
  checkedAtMs: number;
  kigaliNow?: string;
  scannedCount?: number;
  updates: ForexMarketUpdate[];
  seenHashesAdded: string[];
  goldSpot?: XauUsdSpotQuote | null;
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

export function saveLocalForexSettings(
  settings: Partial<ForexMonitorSettings>,
  options?: { replaceSeenHashes?: boolean }
): ForexMonitorSettings {
  const current = loadLocalForexSettings();
  const nextSeenHashes = options?.replaceSeenHashes
    ? sanitizeForexSeenHashes(settings.forexSeenHashes ?? [])
    : sanitizeForexSeenHashes([
        ...current.forexSeenHashes,
        ...(settings.forexSeenHashes ?? []),
      ]);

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
    forexSeenHashes: nextSeenHashes,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FOREX_SETTINGS_STORAGE_KEY, JSON.stringify(merged));
      saveStoredForexSeenHashes(merged.forexSeenHashes);
    } catch {}
  }

  return merged;
}

export function clearLocalForexData(): ForexMonitorSettings {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(FOREX_SEEN_HASHES_STORAGE_KEY);
      window.localStorage.removeItem(FOREX_NOTIFIED_STORAGE_KEY);
      window.localStorage.removeItem(FOREX_LAST_CHECK_STORAGE_KEY);
      window.localStorage.removeItem(FOREX_UNREAD_COUNT_STORAGE_KEY);
      window.localStorage.removeItem(FOREX_MSG_ORIGIN_LANG_KEY);
    } catch {}
    try {
      (window as any).__kevinPendingNativeForexUpdates = [];
    } catch {}
    try {
      (window as any).KevinAgentBridge?.clearForexData?.();
    } catch {}
  }
  updateAppBadgeCount(0);
  const resetSettings = saveLocalForexSettings({ forexSeenHashes: [] }, { replaceSeenHashes: true });
  syncForexConfigToNative(resetSettings);
  return resetSettings;
}

export async function fetchLiveGoldSpotQuote(force = false): Promise<XauUsdSpotQuote | null> {
  if (typeof window === 'undefined') return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const endpoint = resolveApiEndpoint(`/api/forex-updates/gold-spot${force ? '?force=1' : ''}`);
    const res = await fetch(endpoint, { signal: controller.signal }).finally(() => clearTimeout(timer));
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as { goldSpot?: XauUsdSpotQuote | null } | null;
      if (data?.goldSpot && typeof data.goldSpot.priceUsd === 'number') {
        return data.goldSpot;
      }
    }
  } catch {}

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch('https://api.gold-api.com/price/XAU', { signal: controller.signal }).finally(() =>
      clearTimeout(timer)
    );
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as { price?: number } | null;
      if (typeof data?.price === 'number' && Number.isFinite(data.price) && data.price > 500) {
        const now = Date.now();
        return {
          symbol: 'XAU/USD',
          priceUsd: Number(data.price.toFixed(2)),
          trend: 'neutral',
          asOfKigali: formatClientKigaliTimestamp(now),
          fetchedAtMs: now,
          sourceName: 'Gold-API Spot (XAU/USD)',
          sourceUrl: 'https://www.fxstreet.com/rates-charts/xauusd',
        };
      }
    }
  } catch {}

  return null;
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

function readNotifiedForexKeys(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FOREX_NOTIFIED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function saveNotifiedForexKeys(keys: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const deduped = Array.from(new Set(keys.filter(Boolean))).slice(-MAX_STORED_NOTIFIED_KEYS);
    window.localStorage.setItem(FOREX_NOTIFIED_STORAGE_KEY, JSON.stringify(deduped));
  } catch {}
}

export function hasForexUpdateBeenNotified(update: ForexMarketUpdate): boolean {
  if (!update) return true;
  const updateId = String(update.updateId || '').trim();
  const articleHashes = Array.isArray(update.articleHashes)
    ? update.articleHashes.map((h) => String(h || '').trim()).filter(Boolean)
    : [];

  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.isForexUpdateNotified && bridge.isForexUpdateNotified(updateId, JSON.stringify(articleHashes))) {
      return true;
    }
  } catch {}

  const stored = new Set(readNotifiedForexKeys());
  if (updateId && stored.has(`id:${updateId}`)) {
    return true;
  }
  if (articleHashes.length > 0 && articleHashes.every((h) => stored.has(`h:${h}`))) {
    return true;
  }
  return false;
}

export function markForexUpdateNotified(update: ForexMarketUpdate): void {
  if (!update) return;
  const updateId = String(update.updateId || '').trim();
  const articleHashes = Array.isArray(update.articleHashes)
    ? update.articleHashes.map((h) => String(h || '').trim()).filter(Boolean)
    : [];

  const nextKeys = readNotifiedForexKeys();
  if (updateId) nextKeys.push(`id:${updateId}`);
  for (const h of articleHashes) {
    nextKeys.push(`h:${h}`);
  }
  saveNotifiedForexKeys(nextKeys);

  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.markForexUpdateNotified) {
      bridge.markForexUpdateNotified(updateId, JSON.stringify(articleHashes));
    }
  } catch {}
}

export function buildForexSystemNotificationSummary(update: ForexMarketUpdate): string {
  const raw = String(update.preview || update.body || '').trim();
  const clean = raw
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\[{1,2}src:\s*[\d,\s]+\]{1,2}/gi, '')
    .replace(/^[ \t]*#{1,4}[ \t]*/gm, '')
    .replace(/[*_`📌💡>]/g, '')
    .replace(/---+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const fallback = String(update.title || 'Amakuru mashya y’isoko rya Forex arahari.')
    .replace(/\s+/g, ' ')
    .trim();

  const text = clean.length >= 12 ? clean : fallback;
  return text.length > 165 ? `${text.slice(0, 162)}...` : text;
}

export async function requestForexNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  let granted = false;

  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.requestNotificationPermission) {
      bridge.requestNotificationPermission();
    }
  } catch {}

  try {
    if (Capacitor?.isNativePlatform?.()) {
      const status = await LocalNotifications.checkPermissions().catch(() => null);
      if (status?.display === 'granted') {
        granted = true;
      } else {
        const req = await LocalNotifications.requestPermissions().catch(() => null);
        if (req?.display === 'granted') granted = true;
      }
      try {
        await LocalNotifications.createChannel?.({
          id: FOREX_CAPACITOR_CHANNEL_ID,
          name: 'Izi AI Forex Alerts',
          description: 'Amakuru mashya ya Forex n’isoko ry’ivunjisha',
          importance: 5,
          visibility: 1,
          vibration: true,
        });
      } catch {}
    }
  } catch {}

  try {
    if ('Notification' in window) {
      if (Notification.permission === 'granted') {
        granted = true;
      } else if (Notification.permission === 'default') {
        const perm = await Notification.requestPermission().catch(() => 'default');
        if (perm === 'granted') granted = true;
      }
    }
  } catch {}

  return granted;
}

export function updateAppBadgeCount(count: number): void {
  if (typeof window === 'undefined') return;
  const safeCount = Math.max(0, Math.min(999, Math.floor(Number(count) || 0)));

  try {
    const desktopBridge = (window as any).IziDesktopBridge;
    if (desktopBridge?.isElectron && desktopBridge?.setBadgeCount) {
      desktopBridge.setBadgeCount(safeCount);
    }
  } catch {}

  try {
    const nav = navigator as any;
    if (safeCount > 0 && typeof nav?.setAppBadge === 'function') {
      void nav.setAppBadge(safeCount).catch(() => {});
    } else if (safeCount === 0 && typeof nav?.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => {});
    }
  } catch {}
}

export function syncForexConfigToNative(settings: ForexMonitorSettings): void {
  if (typeof window === 'undefined') return;
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.syncForexMonitorConfig) {
      bridge.syncForexMonitorConfig(
        Boolean(settings.forexMonitorEnabled),
        clampForexIntervalMinutes(settings.forexIntervalMinutes),
        JSON.stringify(normalizeForexWatchedPairs(settings.forexWatchedPairs)),
        normalizeForexLanguage(settings.forexLanguage),
        JSON.stringify(sanitizeForexSeenHashes(settings.forexSeenHashes || []))
      );
    }
  } catch {}
}

export function consumeNativePendingForexUpdates(): ForexMarketUpdate[] {
  if (typeof window === 'undefined') return [];
  const collected: ForexMarketUpdate[] = [];
  const seenIds = new Set<string>();

  const pushIfValid = (item: any) => {
    if (!item || typeof item !== 'object') return;
    const updateId = String(item.updateId || '').trim();
    const body = String(item.body || '').trim();
    if (!updateId || !body || seenIds.has(updateId)) return;
    seenIds.add(updateId);
    collected.push(item as ForexMarketUpdate);
  };

  try {
    const winQueue = (window as any).__kevinPendingNativeForexUpdates;
    if (Array.isArray(winQueue) && winQueue.length > 0) {
      (window as any).__kevinPendingNativeForexUpdates = [];
      for (const item of winQueue) pushIfValid(item);
    }
  } catch {}

  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.consumePendingForexUpdatesJson) {
      const raw = bridge.consumePendingForexUpdatesJson();
      if (raw && raw !== '[]' && raw !== '{}') {
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) pushIfValid(item);
      }
    }
  } catch {}

  return collected;
}

export function initForexLocalNotificationTapListener(): () => void {
  if (typeof window === 'undefined') return () => {};
  let handle: { remove?: () => Promise<void> } | null = null;
  try {
    if (Capacitor?.isNativePlatform?.()) {
      void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        const tag = String(action?.notification?.extra?.tag || '');
        const updateId = String(action?.notification?.extra?.updateId || '');
        if (tag.startsWith('forex:') || updateId) {
          window.dispatchEvent(
            new CustomEvent(FOREX_NOTIFICATION_TAPPED_EVENT, {
              detail: { updateId },
            })
          );
        }
      })
        .then((listener) => {
          handle = listener;
        })
        .catch(() => {});
    }
  } catch {}

  return () => {
    try {
      void handle?.remove?.().catch(() => {});
    } catch {}
  };
}

function showBrowserSystemNotification(title: string, body: string, updateId: string): void {
  if (typeof window === 'undefined') return;
  const tag = `forex:${updateId}`;

  const dispatchTap = () => {
    try {
      window.focus();
      window.dispatchEvent(
        new CustomEvent(FOREX_NOTIFICATION_TAPPED_EVENT, {
          detail: { updateId },
        })
      );
    } catch {}
  };

  const tryPostWebNotification = () => {
    try {
      const notif = new Notification(title, {
        body,
        icon: '/assets/aistudio/image_020a0787.png',
        badge: '/assets/aistudio/image_020a0787.png',
        tag,
      });
      notif.onclick = () => {
        dispatchTap();
        try {
          notif.close();
        } catch {}
      };
      return;
    } catch {
      // Mobile browsers (e.g. Chrome on Android) require ServiceWorkerRegistration.showNotification
    }

    try {
      if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistration === 'function') {
        void navigator.serviceWorker
          .getRegistration()
          .then((reg) => {
            if (reg?.showNotification) {
              return reg.showNotification(title, {
                body,
                icon: '/assets/aistudio/image_020a0787.png',
                badge: '/assets/aistudio/image_020a0787.png',
                tag,
                data: { updateId, channel: 'forex' },
              });
            }
            return undefined;
          })
          .catch(() => {});
      }
    } catch {}
  };

  if (!('Notification' in window)) {
    try {
      if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistration === 'function') {
        void navigator.serviceWorker
          .getRegistration()
          .then((reg) =>
            reg?.showNotification?.(title, {
              body,
              icon: '/assets/aistudio/image_020a0787.png',
              tag,
            })
          )
          .catch(() => {});
      }
    } catch {}
    return;
  }

  if (Notification.permission === 'granted') {
    tryPostWebNotification();
  } else if (Notification.permission === 'default') {
    Notification.requestPermission()
      .then((perm) => {
        if (perm === 'granted') {
          tryPostWebNotification();
        }
      })
      .catch(() => {});
  }
}

export function triggerForexNotification(update: ForexMarketUpdate): void {
  if (typeof window === 'undefined' || !update || !update.updateId) return;

  // Strict deduplication: never notify twice for an already-notified story/update
  if (hasForexUpdateBeenNotified(update)) {
    return;
  }
  markForexUpdateNotified(update);

  const notifTitle = FOREX_NOTIFICATION_TITLE;
  const notifBody = buildForexSystemNotificationSummary(update);

  let nativeNotified = false;
  let nativePlayedSound = false;

  // 1. Android Native Heads-Up System Notification via KevinAgentBridge
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.showForexNotification) {
      nativeNotified = true;
      nativePlayedSound = Boolean(
        bridge.showForexNotification(notifTitle, notifBody, update.updateId)
      );
    }
  } catch {}

  // 2. Capacitor LocalNotifications (Android/iOS native fallback if KevinAgentBridge was absent)
  if (!nativeNotified) {
    try {
      if (Capacitor?.isNativePlatform?.()) {
        nativeNotified = true;
        void LocalNotifications.schedule({
          notifications: [
            {
              title: notifTitle,
              body: notifBody,
              id: Math.abs(hashCode(update.updateId)) % 2147483647,
              channelId: FOREX_CAPACITOR_CHANNEL_ID,
              schedule: { at: new Date(Date.now() + 80) },
              smallIcon: 'ic_launcher',
              extra: { tag: `forex:${update.updateId}`, updateId: update.updateId },
            },
          ],
        }).catch(() => {});
      }
    } catch {}
  }

  if (!nativePlayedSound) {
    try {
      playNewsNotificationSound();
    } catch {}
  }

  // 3. Windows PC (Electron) Native Toast Notification OR Web Browser System Notification
  try {
    const desktopBridge = (window as any).IziDesktopBridge;
    if (desktopBridge?.isElectron && desktopBridge?.showNotification) {
      desktopBridge.showNotification({
        title: notifTitle,
        body: notifBody,
        tag: `forex:${update.updateId}`,
      });
    } else if (!Capacitor?.isNativePlatform?.()) {
      showBrowserSystemNotification(notifTitle, notifBody, update.updateId);
    }
  } catch {}

  // 4. In-App Pop-up Card event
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
  const text = raw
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
    // Ensure markdown headings (#..####) always start on a fresh paragraph (never split inside ####)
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
    // Ensure inline stories or headings right after [src:N] break onto a fresh paragraph
    .replace(
      /(\[{1,2}src:\s*[\d,\s]+\]{1,2}[.!?]?)[ \t]*(?=(?:#{1,4}\s|\*{2}(?:[^*\n:]*\s+[^*\n:]*|[^*\n:]{10,})\*{2}|---|>|💡|\d{1,2}\.\s+\*\*))/gi,
      '$1\n\n'
    )
    // Split numbered story headers stuck inline or on single newline
    .replace(/([^\n])[ \t]*\n*[ \t]*(\d{1,2}\.\s+\*{2}[^*\n]{8,}\*{2})/g, '$1\n\n$2')
    // Split heading + body on same line
    .replace(/^(#{1,4}[ \t]+(?:📌[ \t]*)?\*\*[^*\n]+\*\*)[ \t]+(?=\S)/gm, '$1\n\n')
    // Split multi-word bold headline stuck to body text on the SAME line (only at line start, excluding blockquotes/lists/colons)
    .replace(/^(?![ \t]*(?:>|[-*][ \t]+|\d+[.)][ \t]+))(\*{2}[^*\n:]+?[ \t]+[^*\n:]+?\*{2})[ \t]+(?=[A-Za-z0-9(\["'💡📌])/gm, '$1\n\n');

  // Ensure every non-list/non-table/non-blockquote paragraph separation uses full blank lines (\n\n)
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

function generateClientForexInsight(
  title: string,
  desc: string,
  matchedTags: string[],
  isKinyarwanda: boolean
): string {
  const pairTags = matchedTags.filter((t) => t !== 'FX' && t !== 'CENTRAL_BANKS' && t !== 'MACRO');
  const pairLabel = pairTags.length > 0 ? pairTags.slice(0, 2).join(' na ') : 'ama pairs akomeye ya Forex';
  const textLower = `${title} ${desc}`.toLowerCase();
  const hasBearishCue = /\b(fall|falls|fell|drop|drops|dropped|slip|slips|slipped|decline|declines|declined|down|weak|weaker|loss|losses|sink|sinks|slide|slides|bearish|pressure|low|lows)\b/.test(textLower);
  const hasBullishCue = /\b(rise|rises|rose|gain|gains|rally|rallies|rallied|climb|climbs|climbed|surge|surges|surged|jump|jumps|high|higher|strong|stronger|bullish|rebound|bounce)\b/.test(textLower);

  if (matchedTags.includes('EUR/USD')) {
    if (isKinyarwanda) {
      return hasBearishCue
        ? `Ibi bivuze ko isoko kuri ${pairLabel} rishobora gukomeza kugira igitutu cyo kugwa cyangwa ihindagurika rikomeye; abashoramari bakwiye kwitonda no gucungira hafi intera za support na resistance.`
        : hasBullishCue
          ? `Ibi biragaragaza imbaraga za ${pairLabel} mu gihe gito, ariko abashoramari bakwiye kugenzura intera ya resistance mbere yo gufata icyemezo.`
          : `Ibi birerekana ko ${pairLabel} ishobora guhura n'ihindagurika rikomeye ry'ibiciro (volatility); abashoramari bakwiye kwitonda no gukurikirana icyerekezo cya ECB na Fed.`;
    }
    return hasBearishCue
      ? `This suggests ${pairLabel} may stay under downward pressure; traders should monitor key support levels and central bank commentary closely.`
      : `This indicates elevated intraday volatility for ${pairLabel}; watch key technical support/resistance zones before entering positions.`;
  }
  if (matchedTags.includes('XAU/USD')) {
    return isKinyarwanda
      ? `Zahabu (XAU/USD) ikomeje gukurikira cyane imbaraga z'Idolari (DXY) n'inyungu z'impapuro mvunjafaranga (Treasury yields); abashoramari barasabwa kwitonda no gukoresha Stop-Loss.`
      : `Gold (XAU/USD) remains sensitive to USD momentum and Treasury yields; traders should manage risk around key swing pivot levels.`;
  }
  if (matchedTags.includes('DXY')) {
    return isKinyarwanda
      ? `Icyerekezo cy'Idolari (DXY) kiri kugira ingaruka zikomeye ku ma pairs yose nka EUR/USD, GBP/USD na XAU/USD; abashoramari bakwiye kwitonda mbere y'imibare y'ubukungu.`
      : `Dollar Index (DXY) direction continues to drive major FX pairs; exercise disciplined risk controls ahead of macro catalysts.`;
  }
  if (matchedTags.includes('GBP/USD')) {
    return isKinyarwanda
      ? `Ibi biragira ingaruka kuri ${pairLabel} bigendanye n'ubukungu bw'Ubwongereza na Bank of England; abashoramari bakwiye gukurikirana umuvuduko w'isoko mu masaha ya London.`
      : `GBP/USD continues responding to UK macro indicators and BoE rate expectations; monitor London session volatility carefully.`;
  }
  if (matchedTags.includes('USD/JPY')) {
    return isKinyarwanda
      ? `USD/JPY irakomeza kugengwa n'itandukaniro ry'inyungu hagati ya Fed na Bank of Japan (BoJ); witondere impinduka zitunguranye ku gaciro k'iyeni.`
      : `USD/JPY remains tethered to US-Japan yield spreads; watch closely for sharp reversals or BoJ verbal intervention cues.`;
  }
  if (matchedTags.includes('CENTRAL_BANKS') || matchedTags.includes('MACRO')) {
    return isKinyarwanda
      ? `Amakuru y'amabanki nkuru n'imibare y'ubukungu ari guhindura icyerekezo cya ${pairLabel}; abashoramari bakwiye kwitonda no kugabanya ingano y'ibyago.`
      : `Central bank signals and macro releases are steering near-term volatility across ${pairLabel}; maintain tight position sizing.`;
  }
  return isKinyarwanda
    ? `Ibi bivuze ko isoko rya ${pairLabel} rishobora kubona ihindagurika ry'ibiciro; abashoramari bakwiye kwitonda kandi bagacunga neza ibyago (risk management).`
    : `This release may drive short-term volatility across ${pairLabel}; traders should prioritize strict risk management around key price levels.`;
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

    const insightHeader = isKinyarwanda ? 'Isesenguzi rya Izi AI' : 'Izi AI Market Insight';
    const fallbackBlocks = selected.map((s, idx) => {
      const timeLabel = isKinyarwanda ? 'Igihe' : 'Published';
      const cleanDesc =
        s.desc && !s.desc.startsWith(s.title.slice(0, 20))
          ? s.desc
          : `${s.title} — ${s.publisher}`;
      const insight = generateClientForexInsight(s.title, s.desc, s.matchedTags, isKinyarwanda);
      return `#### 📌 **${s.title}**\n\n${cleanDesc} (${timeLabel}: ${formatClientKigaliTimestamp(s.pubMs)}) [src:${idx}]\n\n> 💡 **${insightHeader}:** ${insight}`;
    });

    let body = cleanForexMarkdownText(fallbackBlocks.join('\n\n---\n\n'));
    try {
      const analyzeController = new AbortController();
      const analyzeTimer = setTimeout(() => analyzeController.abort(), 9000);
      const analyzeRes = await fetch(resolveApiEndpoint('/api/forex-updates/analyze'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          articles: selected.map((s) => ({
            title: s.title,
            description: s.desc,
            url: s.url,
            domain: s.domain,
            publisherName: s.publisher,
            kigaliDateTime: formatClientKigaliTimestamp(s.pubMs),
            matchedTags: s.matchedTags,
          })),
          language: params.settings.forexLanguage,
          customApiKey: getUserCustomApiKey(),
          customApiKeys: getGeminiApiKeysArray(),
        }),
        signal: analyzeController.signal,
      }).finally(() => clearTimeout(analyzeTimer));

      if (analyzeRes.ok) {
        const analyzed = (await analyzeRes.json().catch(() => null)) as { body?: string } | null;
        if (analyzed?.body && analyzed.body.trim().length >= 40) {
          body = cleanForexMarkdownText(analyzed.body);
        }
      }
    } catch {
      // Keep well-formatted fallbackBlocks with per-story insight when offline/unavailable
    }

    const fallbackGoldSpot = await fetchLiveGoldSpotQuote(Boolean(params.force));
    if (fallbackGoldSpot) {
      const goldSourceIdx = sources.length;
      sources.push({
        title: `${fallbackGoldSpot.sourceName} (${fallbackGoldSpot.asOfKigali}) — XAU/USD Live Spot`,
        url: fallbackGoldSpot.sourceUrl,
        domain: 'fxstreet.com',
        publisherName: fallbackGoldSpot.sourceName,
      });
      const priceStr = `$${fallbackGoldSpot.priceUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      const trendLabel =
        fallbackGoldSpot.trend === 'bullish'
          ? '▲ Bullish'
          : fallbackGoldSpot.trend === 'bearish'
            ? '▼ Bearish'
            : '• Neutral';
      const pctPart =
        typeof fallbackGoldSpot.changePercent === 'number'
          ? ` • ${fallbackGoldSpot.changePercent > 0 ? '+' : ''}${fallbackGoldSpot.changePercent.toFixed(2)}%`
          : '';
      const goldHeading = isKinyarwanda
        ? `#### 🪙 **Zahabu (XAU/USD) Spot Live — ${priceStr}/oz**`
        : `#### 🪙 **Gold (XAU/USD) Spot Live — ${priceStr}/oz**`;
      const goldFact = isKinyarwanda
        ? `Igiciro cya **XAU/USD** ku isoko muri aka kanya ni **${priceStr}** (${trendLabel}${pctPart} • ${fallbackGoldSpot.asOfKigali}) [src:${goldSourceIdx}]`
        : `Live **XAU/USD** spot price is **${priceStr}** (${trendLabel}${pctPart} • ${fallbackGoldSpot.asOfKigali}) [src:${goldSourceIdx}]`;
      const goldInsight = isKinyarwanda
        ? `Zahabu (XAU/USD) ikomeje gukurikira imbaraga z'Idolari (DXY) n'ibyemezo by'amabanki nkuru; abashoramari bakwiye gucunga neza intera ya support na resistance hamwe na Stop-Loss.`
        : `Gold (XAU/USD) continues tracking DXY momentum and central bank rate cues; watch intraday pivot levels and manage risk with disciplined Stop-Loss controls.`;
      body = cleanForexMarkdownText(
        `${goldHeading}\n\n${goldFact}\n\n> 💡 **${insightHeader}:** ${goldInsight}\n\n---\n\n${body}`
      );
    }

    const uniqueTags = Array.from(
      new Set([...(fallbackGoldSpot ? ['XAU/USD'] : []), ...selected.flatMap((s) => s.matchedTags)])
    ).filter((t) => t !== 'FX');
    const tagSummary = uniqueTags.length > 0 ? uniqueTags.slice(0, 3).join(' · ') : 'FX & Macro';
    const title = isKinyarwanda
      ? `💱 Forex Live (${tagSummary}) • ${formatClientKigaliTimestamp(selected[0].pubMs)}`
      : `💱 Forex Update (${tagSummary}) • ${formatClientKigaliTimestamp(selected[0].pubMs)}`;

    const preview = body.replace(/\*\*/g, '').replace(/\[src:[^\]]+\]/gi, '').replace(/\s+/g, ' ').trim().slice(0, 137) + '...';

    const update: ForexMarketUpdate = {
      updateId: `fx_c_${hashCode(selected[0].hash + '|' + selected[0].pubMs).toString(16)}`,
      title,
      preview,
      body,
      kigaliTimestamp: formatClientKigaliTimestamp(selected[0].pubMs),
      publishedAtMs: selected[0].pubMs,
      matchedTags: Array.from(
        new Set([...(fallbackGoldSpot ? ['XAU/USD'] : []), ...selected.flatMap((s) => s.matchedTags)])
      ),
      articleHashes: seenHashesAdded,
      sources,
      goldSpot: fallbackGoldSpot,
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
      goldSpot: fallbackGoldSpot,
    };
  } catch (err: any) {
    return { status: 'error', checkedAtMs, updates: [], seenHashesAdded: [], error: err?.message };
  }
}

let inFlightForexPoll: Promise<PollForexResult> | null = null;
let inFlightForexPollIsForce = false;

export async function pollForexUpdatesOnce(params: {
  settings: ForexMonitorSettings;
  seenHashes?: string[];
  force?: boolean;
  clientHasMessages?: boolean;
}): Promise<PollForexResult> {
  if (typeof window === 'undefined') {
    return { status: 'no_updates', checkedAtMs: Date.now(), updates: [], seenHashesAdded: [] };
  }
  if (!params.force && !params.settings.forexMonitorEnabled) {
    return { status: 'no_updates', checkedAtMs: Date.now(), updates: [], seenHashesAdded: [] };
  }
  if (inFlightForexPoll && (!params.force || inFlightForexPollIsForce)) {
    return inFlightForexPoll;
  }

  const runForce = Boolean(params.force);
  inFlightForexPollIsForce = runForce;

  const pollPromise = (async (): Promise<PollForexResult> => {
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
      const timeout = setTimeout(() => controller.abort(), 16000);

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
            force: runForce,
            clientHasMessages:
              typeof params.clientHasMessages === 'boolean' ? params.clientHasMessages : undefined,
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
      let goldSpot = data?.goldSpot ?? updates[0]?.goldSpot ?? null;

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
          goldSpot,
        };
      }

      // If backend failed or if force refresh requested while backend returned 0 updates and client thread is empty/stale:
      if (backendFailed || (runForce && updates.length === 0 && params.clientHasMessages === false)) {
        const fallback = await fetchClientSideForexFallback({
          settings: params.settings,
          seenHashes: params.clientHasMessages === false ? [] : mergedSeen,
          force: runForce,
        });
        if (fallback.updates.length > 0) {
          return fallback;
        }
        if (!goldSpot && fallback.goldSpot) {
          goldSpot = fallback.goldSpot;
        }
      }

      if (!goldSpot && runForce) {
        goldSpot = await fetchLiveGoldSpotQuote(true);
      }

      saveLocalForexLastCheckMs(finalCheckedAt);
      return {
        status: data?.status || 'no_updates',
        checkedAtMs: finalCheckedAt,
        kigaliNow: data?.kigaliNow,
        scannedCount: data?.scannedCount,
        updates: [],
        seenHashesAdded: [],
        goldSpot,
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
          force: runForce,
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
      if (inFlightForexPoll === pollPromise) {
        inFlightForexPoll = null;
        inFlightForexPollIsForce = false;
      }
    }
  })();

  inFlightForexPoll = pollPromise;
  return pollPromise;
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
