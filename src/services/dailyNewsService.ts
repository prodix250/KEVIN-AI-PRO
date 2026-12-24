import {
  DailyNewsBriefing,
  DAILY_NEWS_SLOTS,
  buildNewsSlotId,
  getKigaliClockInfo,
} from './dailyNewsConfig';
import {
  getGeminiApiKeysArray,
  getUserCustomApiKey,
  playNewsNotificationSound,
  resolveApiEndpoint,
} from './geminiService';

export const DELIVERED_NEWS_SLOTS_KEY = 'kevin_ai_delivered_news_slots_v1';
export const NEWS_CLEARED_AT_KEY = 'izi_ai_news_cleared_at_ms_v1';
export const NEWS_PENDING_TOAST_EVENT = 'kevinNewsBriefingReceived';
export const NEWS_CUSTOM_INSTRUCTIONS_KEY = 'kevin_news_custom_instructions';
export const NEWS_CUSTOM_INSTRUCTIONS_LEGACY_KEY = 'kevin_ai_news_custom_instructions';
export const NEWS_ENABLED_STORAGE_KEY = 'kevin_ai_news_enabled';

export function isDailyNewsEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(NEWS_ENABLED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setDailyNewsEnabledLocal(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(NEWS_ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.setDailyNewsEnabled) {
      bridge.setDailyNewsEnabled(Boolean(enabled));
    }
  } catch {}
}

export function getNewsCustomInstructions(): string {
  if (typeof window === 'undefined') return '';
  try {
    const local = (
      window.localStorage.getItem(NEWS_CUSTOM_INSTRUCTIONS_KEY) ||
      window.localStorage.getItem(NEWS_CUSTOM_INSTRUCTIONS_LEGACY_KEY) ||
      ''
    ).trim();
    if (local) return local;
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.getNewsCustomInstructions) {
      const nativeVal = String(bridge.getNewsCustomInstructions() || '').trim();
      if (nativeVal) {
        window.localStorage.setItem(NEWS_CUSTOM_INSTRUCTIONS_KEY, nativeVal);
        window.localStorage.setItem(NEWS_CUSTOM_INSTRUCTIONS_LEGACY_KEY, nativeVal);
        return nativeVal;
      }
    }
  } catch {}
  return '';
}

export function saveNewsCustomInstructions(raw: string): string {
  const trimmed = (raw || '').trim();
  if (typeof window === 'undefined') return trimmed;
  try {
    if (trimmed) {
      window.localStorage.setItem(NEWS_CUSTOM_INSTRUCTIONS_KEY, trimmed);
      window.localStorage.setItem(NEWS_CUSTOM_INSTRUCTIONS_LEGACY_KEY, trimmed);
    } else {
      window.localStorage.removeItem(NEWS_CUSTOM_INSTRUCTIONS_KEY);
      window.localStorage.removeItem(NEWS_CUSTOM_INSTRUCTIONS_LEGACY_KEY);
    }
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.setNewsCustomInstructions) {
      bridge.setNewsCustomInstructions(trimmed);
    }
  } catch {}
  return trimmed;
}

export function getDeliveredSlotIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DELIVERED_NEWS_SLOTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getNewsClearedAtMs(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = Number(window.localStorage.getItem(NEWS_CLEARED_AT_KEY) || 0);
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

export function setNewsClearedAtMs(timestampMs: number): void {
  if (typeof window === 'undefined') return;
  try {
    const safe = Math.max(0, Math.floor(timestampMs || Date.now()));
    window.localStorage.setItem(NEWS_CLEARED_AT_KEY, String(safe));
  } catch {}
}

export function markSlotIdDelivered(slotId: string): void {
  if (typeof window === 'undefined' || !slotId) return;
  try {
    const current = getDeliveredSlotIds();
    if (!current.includes(slotId)) {
      const updated = [...current.slice(-60), slotId];
      window.localStorage.setItem(DELIVERED_NEWS_SLOTS_KEY, JSON.stringify(updated));
    }
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.syncDeliveredSlotId) {
      bridge.syncDeliveredSlotId(slotId);
    }
  } catch {}
}

export function markAllCurrentNewsSlotsCleared(existingSlotIds: string[] = []): number {
  const clearedAtMs = Date.now();
  setNewsClearedAtMs(clearedAtMs);
  if (typeof window === 'undefined') return clearedAtMs;
  try {
    const clock = getKigaliClockInfo(new Date(clearedAtMs));
    const currentTotalMinutes = clock.hour * 60 + clock.minute;
    const toMark = new Set<string>(existingSlotIds.filter(Boolean));
    for (const slot of DAILY_NEWS_SLOTS) {
      if (currentTotalMinutes >= slot.hourKigali * 60 + slot.minuteKigali) {
        toMark.add(buildNewsSlotId(clock.kigaliDate, slot.key));
      }
    }
    for (const id of toMark) {
      markSlotIdDelivered(id);
    }
    // Drop any pending native briefings queued before clear
    (window as any).__kevinPendingNativeBriefings = [];
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.consumePendingNewsBriefingsJson) {
      bridge.consumePendingNewsBriefingsJson();
    }
  } catch {}
  return clearedAtMs;
}

function isBriefingBeforeClearBarrier(b: Partial<DailyNewsBriefing> | null | undefined): boolean {
  if (!b) return false;
  const clearedAtMs = getNewsClearedAtMs();
  if (!clearedAtMs) return false;
  const genMs = Number(b.generatedAtMs || 0);
  const schedMs = Number(b.scheduledAtMs || 0);
  if (schedMs > 0 && schedMs <= clearedAtMs) return true;
  if (genMs > 0 && genMs <= clearedAtMs) return true;
  return false;
}

export function triggerHeadsUpNewsNotification(briefing: DailyNewsBriefing): void {
  if (typeof window === 'undefined') return;

  // 1. Android native heads-up pop-up notification (plays custom R.raw.kevin_news_whistle via NotificationChannel)
  let nativePlayedSound = false;
  try {
    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.showNewsNotification) {
      nativePlayedSound = Boolean(
        bridge.showNewsNotification(briefing.title, briefing.preview, briefing.slotId)
      );
    }
  } catch (err) {
    console.warn('[DailyNews] Native notification error:', err);
  }

  // 2. Play custom news whistle sound on Web/Desktop/PWA or APK fallback if notifications are disabled
  if (!nativePlayedSound) {
    try {
      playNewsNotificationSound();
    } catch {}
  }

  // 3. Desktop Electron Native Notification OR Web Notification API (Browser / PWA)
  try {
    const desktopBridge = (window as any).IziDesktopBridge;
    if (desktopBridge?.isElectron && desktopBridge?.showNotification) {
      desktopBridge.showNotification({
        title: briefing.title,
        body: briefing.preview,
        tag: `news:${briefing.slotId}`,
      });
    } else if ('Notification' in window) {
      if (Notification.permission === 'granted') {
        const notif = new Notification(briefing.title, {
          body: briefing.preview,
          icon: '/assets/aistudio/image_020a0787.png',
          tag: briefing.slotId,
        });
        notif.onclick = () => {
          window.focus();
          notif.close();
        };
      } else if (Notification.permission === 'default') {
        Notification.requestPermission().then((perm) => {
          if (perm === 'granted') {
            new Notification(briefing.title, {
              body: briefing.preview,
              icon: '/assets/aistudio/image_020a0787.png',
              tag: briefing.slotId,
            });
          }
        }).catch(() => {});
      }
    }
  } catch {}

  // 4. Dispatch in-app top pop-up notification event
  try {
    window.dispatchEvent(
      new CustomEvent(NEWS_PENDING_TOAST_EVENT, {
        detail: briefing,
      })
    );
  } catch {}
}

let isSyncing = false;
let lastSyncAt = 0;

export async function fetchAndDeliverDueNewsBriefings(
  onDeliverBriefing: (briefing: DailyNewsBriefing) => void
): Promise<number> {
  if (typeof window === 'undefined') return 0;
  if (!isDailyNewsEnabled()) return 0;
  if (isSyncing) return 0;
  const now = Date.now();
  if (now - lastSyncAt < 7000) return 0;

  isSyncing = true;
  lastSyncAt = now;
  let deliveredCount = 0;

  try {
    const deliveredIds = getDeliveredSlotIds();
    const endpoint = resolveApiEndpoint('/api/news-briefings/sync');
    const customApiKey = getUserCustomApiKey();
    const customApiKeys = getGeminiApiKeysArray();
    const newsCustomInstructions = getNewsCustomInstructions();

    let briefings: DailyNewsBriefing[] = [];
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 40000);

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deliveredIds,
          customApiKey,
          customApiKeys,
          ...(newsCustomInstructions ? { newsCustomInstructions } : {}),
        }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timeout));

      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (Array.isArray(data?.briefings)) {
          briefings = data.briefings;
        }
      }
    } catch {
      // Backend unreachable or timed out
    }

    for (const b of briefings) {
      if (!b || !b.slotId || !b.body) continue;
      if (isBriefingBeforeClearBarrier(b)) {
        markSlotIdDelivered(b.slotId);
        continue;
      }
      const currentDelivered = getDeliveredSlotIds();
      if (currentDelivered.includes(b.slotId)) continue;

      markSlotIdDelivered(b.slotId);
      onDeliverBriefing(b);
      triggerHeadsUpNewsNotification(b);
      deliveredCount++;
    }
  } catch (err) {
    // If device is temporarily offline, this silently catches and will automatically
    // sync and deliver the moment the user turns on mobile bundle / internet!
  } finally {
    isSyncing = false;
  }

  return deliveredCount;
}

export const NATIVE_NEWS_EVENT = 'kevinNewsBriefingNativeReceived';

export function consumeNativePendingBriefings(
  onDeliverBriefing: (briefing: DailyNewsBriefing) => void
): number {
  if (typeof window === 'undefined') return 0;
  let count = 0;
  const deliveredInPass = new Set<string>();

  const deliverItem = (b: any) => {
    if (b && b.slotId && b.body && !deliveredInPass.has(b.slotId)) {
      if (isBriefingBeforeClearBarrier(b)) {
        markSlotIdDelivered(b.slotId);
        return;
      }
      deliveredInPass.add(b.slotId);
      markSlotIdDelivered(b.slotId);
      onDeliverBriefing(b);
      count++;
    }
  };

  try {
    const winQueue = (window as any).__kevinPendingNativeBriefings;
    if (Array.isArray(winQueue) && winQueue.length > 0) {
      (window as any).__kevinPendingNativeBriefings = [];
      for (const item of winQueue) {
        deliverItem(item);
      }
    }

    const bridge = (window as any).KevinAgentBridge;
    if (bridge?.consumePendingNewsBriefingsJson) {
      const raw = bridge.consumePendingNewsBriefingsJson();
      if (raw && raw !== '[]' && raw !== '{}') {
        const parsed = JSON.parse(raw);
        const list: DailyNewsBriefing[] = Array.isArray(parsed) ? parsed : [parsed];
        for (const b of list) {
          deliverItem(b);
        }
      }
    }
  } catch (err) {
    console.warn('[DailyNews] consumeNativePendingBriefings error:', err);
  }
  return count;
}

export function initDailyNewsDelivery(
  onDeliverBriefing: (briefing: DailyNewsBriefing) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  if (!isDailyNewsEnabled()) return () => {};

  // Sync any slot IDs, API keys & Custom Instruction News to/from Android native prefs
  try {
    const bridge = (window as any).KevinAgentBridge;
    const keys = getGeminiApiKeysArray();
    if (keys.length > 0 && bridge?.setAgentApiKeys) {
      bridge.setAgentApiKeys(JSON.stringify(keys));
    }
    const localNewsInstr = getNewsCustomInstructions();
    if (localNewsInstr && bridge?.setNewsCustomInstructions) {
      bridge.setNewsCustomInstructions(localNewsInstr);
    }
    if (bridge?.setDailyNewsEnabled) {
      bridge.setDailyNewsEnabled(true);
    }
    if (bridge?.getDeliveredNewsSlotIdsJson) {
      const nativeDeliveredRaw = bridge.getDeliveredNewsSlotIdsJson();
      const nativeDelivered: string[] = JSON.parse(nativeDeliveredRaw || '[]');
      for (const id of nativeDelivered) {
        if (id) markSlotIdDelivered(id);
      }
    }
  } catch {}

  // Check if any news briefings arrived while app was closed or outside
  consumeNativePendingBriefings(onDeliverBriefing);

  const executeSync = () => {
    if (!isDailyNewsEnabled()) return;
    consumeNativePendingBriefings(onDeliverBriefing);
    void fetchAndDeliverDueNewsBriefings(onDeliverBriefing);
  };

  // Immediate check on boot
  const initialTimer = setTimeout(executeSync, 1200);

  // When native Android service dispatches a briefing
  const onNativeNews = (e: Event) => {
    try {
      const detail = (e as CustomEvent<DailyNewsBriefing | DailyNewsBriefing[]>).detail;
      if (!detail) return;
      const list = Array.isArray(detail) ? detail : [detail];
      let deliveredAny = false;
      for (const b of list) {
        if (b && b.slotId && b.body) {
          markSlotIdDelivered(b.slotId);
          onDeliverBriefing(b);
          deliveredAny = true;
        }
      }
      if (deliveredAny) {
        (window as any).__kevinPendingNativeBriefings = [];
        try {
          (window as any).KevinAgentBridge?.consumePendingNewsBriefingsJson?.();
        } catch {}
      }
    } catch {}
  };
  window.addEventListener(NATIVE_NEWS_EVENT, onNativeNews);

  // When internet comes back / user turns on bundle
  const onOnline = () => {
    console.log('[DailyNews] Internet connection restored — syncing scheduled news...');
    setTimeout(executeSync, 800);
  };
  window.addEventListener('online', onOnline);

  // When tab/app becomes visible
  const onVisibility = () => {
    if (document.visibilityState === 'visible') {
      executeSync();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('focus', onVisibility);

  // Periodic heartbeat every 25 seconds
  const interval = setInterval(executeSync, 25000);

  return () => {
    clearTimeout(initialTimer);
    clearInterval(interval);
    window.removeEventListener(NATIVE_NEWS_EVENT, onNativeNews);
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('focus', onVisibility);
  };
}
