/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  DEFAULT_FOREX_MONITOR_SETTINGS,
  ForexMarketSource,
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

// Storage Keys
export const FOREX_SETTINGS_STORAGE_KEY = 'kevin_forex_monitor_settings_v1';
export const FOREX_SEEN_HASHES_STORAGE_KEY = 'kevin_forex_seen_hashes_v1';
export const FOREX_UNREAD_COUNT_STORAGE_KEY = 'kevin_forex_unread_count_v1';
export const FOREX_LAST_CHECK_STORAGE_KEY = 'kevin_forex_last_check_ms_v1';
export const FOREX_UPDATE_EVENT = 'kevin:forex:update';
export const FOREX_NOTIFICATION_TAPPED_EVENT = 'kevin:forex:notification_tapped';
export const FOREX_NATIVE_RECEIVED_EVENT = 'kevin:forex:native_received';
export const FOREX_MESSAGE_ORIGIN_LANG_STORAGE_KEY = 'kevin_forex_origin_lang_v1';
export const FOREX_CAPACITOR_CHANNEL_ID = 'forex_market_updates';

// Simple string hash code for integer notification IDs
function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

// -------------------------------------------------------------
// Settings & State Persistence
// -------------------------------------------------------------

export function loadLocalForexSettings(): ForexMonitorSettings {
  if (typeof window === 'undefined') return DEFAULT_FOREX_MONITOR_SETTINGS;
  try {
    const raw = window.localStorage.getItem(FOREX_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_FOREX_MONITOR_SETTINGS;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return DEFAULT_FOREX_MONITOR_SETTINGS;

    const watched = normalizeForexWatchedPairs(parsed.forexWatchedPairs);
    const lang = normalizeForexLanguage(parsed.forexLanguage);
    const interval = clampForexIntervalMinutes(parsed.forexIntervalMinutes);
    const seen = sanitizeForexSeenHashes(parsed.forexSeenHashes);

    return {
      forexMonitorEnabled: Boolean(parsed.forexMonitorEnabled),
      forexIntervalMinutes: interval,
      forexWatchedPairs: watched,
      forexLanguage: lang,
      forexSeenHashes: seen,
    };
  } catch {
    return DEFAULT_FOREX_MONITOR_SETTINGS;
  }
}

export function saveLocalForexSettings(patch: Partial<ForexMonitorSettings>): ForexMonitorSettings {
  const current = loadLocalForexSettings();
  const next: ForexMonitorSettings = {
    ...current,
    ...patch,
  };

  next.forexWatchedPairs = normalizeForexWatchedPairs(next.forexWatchedPairs);
  next.forexLanguage = normalizeForexLanguage(next.forexLanguage);
  next.forexIntervalMinutes = clampForexIntervalMinutes(next.forexIntervalMinutes);
  next.forexSeenHashes = sanitizeForexSeenHashes(next.forexSeenHashes);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FOREX_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  }
  return next;
}

export function loadLocalForexUnreadCount(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(FOREX_UNREAD_COUNT_STORAGE_KEY);
    const parsed = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function saveLocalForexUnreadCount(count: number): number {
  const clamped = Math.max(0, Math.round(Number(count) || 0));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FOREX_UNREAD_COUNT_STORAGE_KEY, String(clamped));
    } catch {}
  }
  return clamped;
}

export function loadLocalForexLastCheckMs(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(FOREX_LAST_CHECK_STORAGE_KEY);
    const parsed = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function saveLocalForexLastCheckMs(timestampMs: number): number {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FOREX_LAST_CHECK_STORAGE_KEY, String(timestampMs));
    } catch {}
  }
  return timestampMs;
}

export function clearLocalForexData(): ForexMonitorSettings {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(FOREX_SEEN_HASHES_STORAGE_KEY);
      window.localStorage.removeItem(FOREX_UNREAD_COUNT_STORAGE_KEY);
      window.localStorage.removeItem(FOREX_LAST_CHECK_STORAGE_KEY);
    } catch {}
  }
  return saveLocalForexSettings({ ...DEFAULT_FOREX_MONITOR_SETTINGS });
}

export function appendStoredForexSeenHashes(hashes: string[]): string[] {
  if (!Array.isArray(hashes) || hashes.length === 0) {
    return loadLocalForexSettings().forexSeenHashes;
  }
  const current = loadLocalForexSettings();
  const merged = sanitizeForexSeenHashes([...current.forexSeenHashes, ...hashes]);
  saveLocalForexSettings({ forexSeenHashes: merged });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FOREX_SEEN_HASHES_STORAGE_KEY, JSON.stringify(merged));
    } catch {}
  }
  return merged;
}

// -------------------------------------------------------------
// Formatters & Labels
// -------------------------------------------------------------

export function cleanForexMarkdownText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/^```markdown\s*/i, '')
    .replace(/```\s*$/i, '')
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .trim();
}

export function getForexLanguageLabel(lang: ForexMonitorLanguage): string {
  return lang === 'en' ? 'English' : 'Kinyarwanda';
}

// -------------------------------------------------------------
// Origin Language & Translation Cache
// -------------------------------------------------------------

const messageOriginLangMap = new Map<string, ForexMonitorLanguage>();

export function recordForexMessageOriginLang(messageId: string, lang: ForexMonitorLanguage): void {
  if (!messageId) return;
  messageOriginLangMap.set(messageId, lang);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(`kevin_forex_lang_${messageId}`, lang);
    }
  } catch {}
}

export function getForexMessageOriginLang(messageId: string): ForexMonitorLanguage {
  if (!messageId) return 'rw';
  if (messageOriginLangMap.has(messageId)) {
    return messageOriginLangMap.get(messageId)!;
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const stored = sessionStorage.getItem(`kevin_forex_lang_${messageId}`);
      if (stored === 'en' || stored === 'rw') {
        messageOriginLangMap.set(messageId, stored);
        return stored;
      }
    }
  } catch {}
  return 'rw';
}

const translationCache = new Map<string, string>();

function getTranslationCacheKey(
  messageId: string | undefined,
  text: string,
  targetLanguage: ForexMonitorLanguage
): string {
  return `${messageId || ''}::${targetLanguage}::${text.length}::${hashCode(text)}`;
}

export function getCachedMessageTranslation(
  messageId: string | undefined,
  text: string,
  targetLanguage: ForexMonitorLanguage
): string | null {
  const key = getTranslationCacheKey(messageId, text, targetLanguage);
  if (translationCache.has(key)) {
    return translationCache.get(key)!;
  }
  return null;
}

export async function translateMessageViaApi(params: {
  messageId?: string;
  text: string;
  targetLanguage: ForexMonitorLanguage;
}): Promise<{ translatedText: string; cached?: boolean }> {
  const { messageId, text, targetLanguage } = params;
  const sourceText = String(text || '').trim();
  if (!sourceText) {
    throw new Error('No message text to translate.');
  }

  const cached = getCachedMessageTranslation(messageId, sourceText, targetLanguage);
  if (cached) {
    return { translatedText: cached, cached: true };
  }

  const customApiKey = getUserCustomApiKey() || undefined;
  const customApiKeys = getGeminiApiKeysArray();
  const endpoint = resolveApiEndpoint('/api/translate');
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(new Error('Translation request timed out')), 45000)
    : undefined;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller?.signal,
      body: JSON.stringify({
        text: sourceText,
        targetLanguage,
        customApiKey,
        customApiKeys,
      }),
    });

    const data = (await res.json().catch(() => null)) as {
      translatedText?: string;
      error?: string;
      warning?: string;
      fallback?: boolean;
    } | null;

    if (!res.ok) {
      throw new Error(
        data?.error || data?.warning || `Translation API error: ${res.status}`
      );
    }

    if (data?.fallback) {
      throw new Error(
        data.warning || data.error || 'Ntibyashobotse guhindura ubu butumwa muri aka kanya.'
      );
    }

    const translatedText = String(data?.translatedText || '').trim();
    if (!translatedText) {
      throw new Error(data?.error || 'Translation returned empty text.');
    }

    const cacheKey = getTranslationCacheKey(messageId, sourceText, targetLanguage);
    translationCache.set(cacheKey, translatedText);

    return { translatedText, cached: false };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Translation request timed out. Ongera ugerageze.');
    }
    throw err instanceof Error ? err : new Error(String(err || 'Translation failed.'));
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

// -------------------------------------------------------------
// Native Bridge Synchronization
// -------------------------------------------------------------

export function syncForexConfigToNative(settings: ForexMonitorSettings): void {
  if (typeof window === 'undefined') return;
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.syncForexConfig) {
      bridge.syncForexConfig(
        Boolean(settings.forexMonitorEnabled),
        settings.forexIntervalMinutes,
        JSON.stringify(settings.forexWatchedPairs),
        settings.forexLanguage
      );
    }
  } catch (err) {
    console.warn('[Forex] syncForexConfigToNative error:', err);
  }
}

export function consumeNativePendingForexUpdates(): ForexMarketUpdate[] {
  if (typeof window === 'undefined') return [];
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.consumePendingForexUpdates) {
      const raw = bridge.consumePendingForexUpdates();
      if (!raw) return [];
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (err) {
    console.warn('[Forex] consumeNativePendingForexUpdates error:', err);
  }
  return [];
}

// -------------------------------------------------------------
// Notifications: Capacitor LocalNotifications + Bridge + Web
// -------------------------------------------------------------

let channelCreated = false;

export async function ensureForexNotificationChannel(): Promise<void> {
  if (channelCreated) return;
  try {
    if (Capacitor.isPluginAvailable('LocalNotifications')) {
      await LocalNotifications.createChannel({
        id: FOREX_CAPACITOR_CHANNEL_ID,
        name: 'Forex Market Updates',
        description: 'Instant notifications for verified currency pairs and XAU/USD gold market updates',
        importance: 4, // HIGH
        visibility: 1, // PUBLIC
        vibration: true,
      });
      channelCreated = true;
    }
  } catch (err) {
    console.warn('[Forex] Could not create local notification channel:', err);
  }
}

export async function requestForexNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  // 1. Native Android WebView bridge
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.requestNotificationPermission) {
      bridge.requestNotificationPermission();
    }
  } catch {}

  // 2. Capacitor LocalNotifications (Native Android APK / iOS)
  try {
    if (Capacitor.isPluginAvailable('LocalNotifications')) {
      const current = await LocalNotifications.checkPermissions();
      if (current.display !== 'granted') {
        const req = await LocalNotifications.requestPermissions();
        if (req.display === 'granted') {
          await ensureForexNotificationChannel();
          return true;
        }
      } else {
        await ensureForexNotificationChannel();
        return true;
      }
    }
  } catch (err) {
    console.warn('[Forex] LocalNotifications permission check failed:', err);
  }

  // 3. Web Notification API (Browser fallback for Desktop / PC / Web)
  try {
    if (typeof Notification !== 'undefined') {
      if (Notification.permission === 'granted') {
        return true;
      }
      if (Notification.permission !== 'denied') {
        const res = await Notification.requestPermission();
        return res === 'granted';
      }
    }
  } catch {}

  return false;
}

export async function triggerForexNotification(update: ForexMarketUpdate): Promise<void> {
  if (!update || !update.title) return;

  const notifTitle = update.title.trim();
  const notifBody = (update.preview || update.body || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 180);

  // Play notification chime
  try {
    playNewsNotificationSound();
  } catch {}

  let nativeNotified = false;

  // 1. Android Native KevinAgentBridge (if available)
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.showForexNotification) {
      bridge.showForexNotification(
        update.updateId,
        notifTitle,
        notifBody,
        JSON.stringify(update.matchedTags || []),
        update.sources?.[0]?.url || ''
      );
      nativeNotified = true;
    }
  } catch (err) {
    console.warn('[Forex] Native bridge notification error:', err);
  }

  // 2. Capacitor LocalNotifications (Android APK system notification)
  if (!nativeNotified) {
    try {
      if (Capacitor.isPluginAvailable('LocalNotifications')) {
        await ensureForexNotificationChannel();
        const numericId = Math.abs(hashCode(update.updateId)) % 2147483647;
        await LocalNotifications.schedule({
          notifications: [
            {
              id: numericId,
              title: notifTitle,
              body: notifBody,
              channelId: FOREX_CAPACITOR_CHANNEL_ID,
              schedule: { at: new Date(Date.now() + 80) },
              smallIcon: 'ic_launcher',
              extra: {
                tag: `forex:${update.updateId}`,
                updateId: update.updateId,
              },
            },
          ],
        });
        nativeNotified = true;
      }
    } catch (err) {
      console.warn('[Forex] Capacitor LocalNotifications schedule error:', err);
    }
  }

  // 3. Web Notification API (Browser fallback for PC / Web)
  if (!nativeNotified && typeof window !== 'undefined' && 'Notification' in window) {
    try {
      if (Notification.permission === 'granted') {
        const notif = new Notification(notifTitle, {
          body: notifBody,
          icon: '/favicon.ico',
          tag: `forex:${update.updateId}`,
        });
        notif.onclick = () => {
          try {
            window.focus();
            window.dispatchEvent(
              new CustomEvent(FOREX_NOTIFICATION_TAPPED_EVENT, { detail: { updateId: update.updateId } })
            );
          } catch {}
          notif.close();
        };
      }
    } catch (err) {
      console.warn('[Forex] Web notification error:', err);
    }
  }
}

export function initForexLocalNotificationTapListener(): () => void {
  let active = true;
  let listenerHandle: { remove: () => Promise<void> } | null = null;

  try {
    if (Capacitor.isPluginAvailable('LocalNotifications')) {
      void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        try {
          const updateId =
            action?.notification?.extra?.updateId ||
            (typeof action?.notification?.extra?.tag === 'string'
              ? action.notification.extra.tag.replace(/^forex:/, '')
              : '') ||
            '';
          if (updateId && typeof window !== 'undefined') {
            (window as any).__kevinPendingForexUpdateId = updateId;
            window.dispatchEvent(
              new CustomEvent(FOREX_NOTIFICATION_TAPPED_EVENT, { detail: { updateId } })
            );
          }
        } catch {}
      }).then((handle) => {
        if (!active) {
          void handle.remove();
        } else {
          listenerHandle = handle;
        }
      }).catch(() => {});
    }
  } catch {}

  return () => {
    active = false;
    if (listenerHandle) {
      try {
        void listenerHandle.remove();
      } catch {}
    }
  };
}

export function updateAppBadgeCount(count: number): void {
  if (typeof navigator === 'undefined') return;
  try {
    if ('setAppBadge' in navigator && typeof (navigator as any).setAppBadge === 'function') {
      if (count > 0) {
        void (navigator as any).setAppBadge(count).catch(() => {});
      } else if ('clearAppBadge' in navigator && typeof (navigator as any).clearAppBadge === 'function') {
        void (navigator as any).clearAppBadge().catch(() => {});
      }
    }
  } catch {}
}

// -------------------------------------------------------------
// Live Quotes & Polling
// -------------------------------------------------------------

let goldSpotQuoteCache: { quote: XauUsdSpotQuote; timestamp: number } | null = null;
const GOLD_QUOTE_CACHE_MS = 20_000;

export async function fetchLiveGoldSpotQuote(force?: boolean): Promise<XauUsdSpotQuote | null> {
  const now = Date.now();
  if (!force && goldSpotQuoteCache && now - goldSpotQuoteCache.timestamp < GOLD_QUOTE_CACHE_MS) {
    return goldSpotQuoteCache.quote;
  }

  const endpoint = resolveApiEndpoint(`/api/forex-updates/gold-spot${force ? '?force=1' : ''}`);
  try {
    const res = await fetch(endpoint);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.success && data?.quote) {
      goldSpotQuoteCache = { quote: data.quote, timestamp: now };
      return data.quote;
    }
  } catch (err) {
    console.warn('[Forex] fetchLiveGoldSpotQuote error:', err);
  }
  return goldSpotQuoteCache?.quote || null;
}

export interface PollForexUpdatesOptions {
  settings: ForexMonitorSettings;
  seenHashes: string[];
  force?: boolean;
  clientHasMessages?: boolean;
}

export interface PollForexUpdatesResult {
  updates: ForexMarketUpdate[];
  seenHashesAdded: string[];
  goldSpot?: XauUsdSpotQuote | null;
  checkedAtMs?: number;
  status?: string;
}

export async function pollForexUpdatesOnce(
  options: PollForexUpdatesOptions
): Promise<PollForexUpdatesResult> {
  const { settings, seenHashes, force, clientHasMessages } = options;
  const endpoint = resolveApiEndpoint('/api/forex-updates/poll');
  const now = Date.now();

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        settings,
        seenHashes,
        force: Boolean(force),
        clientHasMessages: Boolean(clientHasMessages),
      }),
    });

    if (res.ok) {
      const data = await res.json();
      const updates: ForexMarketUpdate[] = Array.isArray(data?.updates) ? data.updates : [];
      const seenHashesAdded: string[] = Array.isArray(data?.seenHashesAdded) ? data.seenHashesAdded : [];
      const goldSpot: XauUsdSpotQuote | null = data?.goldSpot || null;
      const checkedAtMs = typeof data?.checkedAtMs === 'number' ? data.checkedAtMs : now;

      saveLocalForexLastCheckMs(checkedAtMs);
      if (seenHashesAdded.length > 0) {
        appendStoredForexSeenHashes(seenHashesAdded);
      }

      return {
        updates,
        seenHashesAdded,
        goldSpot,
        checkedAtMs,
        status: data?.status || 'ok',
      };
    }
  } catch (err) {
    console.warn('[Forex] Server poll failed, attempting fallback:', err);
  }

  // Fallback: If server is unavailable, attempt direct gold spot quote
  const gold = await fetchLiveGoldSpotQuote(force);
  saveLocalForexLastCheckMs(now);
  return {
    updates: [],
    seenHashesAdded: [],
    goldSpot: gold,
    checkedAtMs: now,
    status: 'error',
  };
}