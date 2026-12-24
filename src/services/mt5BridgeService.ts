/**
 * MetaTrader 5 (MT5) Python Bridge Client Service
 * -----------------------------------------------
 * Communicates with the user's local Python bridge script (mt5_bridge.py)
 * running behind a local server or Cloudflare tunnel.
 * 
 * Storage: LocalStorage only (URL and Bearer Token). NEVER hardcoded.
 */

export interface Mt5BridgeHealth {
  status: string;
  accountMode: 'DEMO' | 'REAL';
  server: string;
  algoTradingEnabled: boolean;
  bridgeAllowTrading: boolean;
  bridgeAllowReal: boolean;
  maxLotSize: number;
}

export interface Mt5BridgeAccount {
  login: number | string;
  name: string;
  server: string;
  currency: string;
  mode: string;
  leverage: number;
  balance: number;
  equity: number;
  profit: number;
  margin: number;
  margin_free: number;
  margin_level: number;
}

export interface Mt5BridgeTick {
  symbol: string;
  bid: number;
  ask: number;
  spread_points: number;
  digits: number;
  time: number;
}

export interface Mt5BridgeCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  tick_volume: number;
}

export interface Mt5BridgePosition {
  ticket: number;
  symbol: string;
  side: 'BUY' | 'SELL';
  volume: number;
  price_open: number;
  price_current: number;
  sl: number;
  tp: number;
  profit: number;
  swap: number;
  time: number;
}

export interface Mt5TradeOpenPayload {
  symbol: string;
  side: 'BUY' | 'SELL';
  volume: number;
  sl?: number;
  tp?: number;
  comment?: string;
  dry_run?: boolean;
}

export interface Mt5TradeModifyPayload {
  ticket: number;
  sl?: number;
  tp?: number;
}

export interface Mt5TradeClosePayload {
  ticket: number;
}

const STORAGE_KEY_URL = 'izi_ai_mt5_bridge_url';
const STORAGE_KEY_TOKEN = 'izi_ai_mt5_bridge_token';

export function getStoredMt5BridgeUrl(): string {
  try {
    const val = localStorage.getItem(STORAGE_KEY_URL);
    return val ? val.trim().replace(/\/+$/, '') : '';
  } catch {
    return '';
  }
}

export function setStoredMt5BridgeUrl(url: string): void {
  try {
    const cleaned = url ? url.trim().replace(/\/+$/, '') : '';
    if (cleaned) {
      localStorage.setItem(STORAGE_KEY_URL, cleaned);
    } else {
      localStorage.removeItem(STORAGE_KEY_URL);
    }
  } catch (err) {
    console.error('Failed to save MT5 bridge URL:', err);
  }
}

export function getStoredMt5BridgeToken(): string {
  try {
    return localStorage.getItem(STORAGE_KEY_TOKEN) || '';
  } catch {
    return '';
  }
}

export function setStoredMt5BridgeToken(token: string): void {
  try {
    const val = token ? token.trim() : '';
    if (val) {
      localStorage.setItem(STORAGE_KEY_TOKEN, val);
    } else {
      localStorage.removeItem(STORAGE_KEY_TOKEN);
    }
  } catch (err) {
    console.error('Failed to save MT5 bridge token:', err);
  }
}

async function requestMt5Bridge<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const baseUrl = getStoredMt5BridgeUrl();
  const token = getStoredMt5BridgeToken();

  if (!baseUrl) {
    throw new Error('MT5 Bridge URL is not configured. Please set it in Settings > MT5 Trading Bridge.');
  }

  const url = `${baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (res.status === 401) {
      throw new Error('MT5 Bridge Authentication failed (401 Unauthorized). Check your Bridge Token.');
    }
    if (res.status === 403) {
      throw new Error('MT5 Bridge access forbidden (403 Forbidden).');
    }
    if (res.status === 503 || res.status === 502 || res.status === 504) {
      throw new Error('MT5 Bridge is offline or MetaTrader 5 terminal is not responding (503 Service Unavailable).');
    }

    if (!res.ok) {
      const errorBody = await res.text().catch(() => '');
      throw new Error(`MT5 Bridge error (${res.status}): ${errorBody || res.statusText}`);
    }

    const data = await res.json();
    return data as T;
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (err?.name === 'AbortError') {
      throw new Error('MT5 Bridge request timed out after 12 seconds. Ensure mt5_bridge.py is running and tunnel is active.');
    }
    if (err instanceof TypeError && err.message.includes('Failed to fetch')) {
      throw new Error('Cannot connect to MT5 Bridge. Verify URL and ensure python mt5_bridge.py is running.');
    }
    throw err;
  }
}

export async function fetchMt5BridgeHealth(): Promise<Mt5BridgeHealth> {
  return requestMt5Bridge<Mt5BridgeHealth>('/health');
}

export async function fetchMt5BridgeAccount(): Promise<Mt5BridgeAccount> {
  return requestMt5Bridge<Mt5BridgeAccount>('/account');
}

export async function fetchMt5BridgeSymbols(searchQuery?: string): Promise<string[]> {
  const query = searchQuery ? `?search=${encodeURIComponent(searchQuery)}` : '';
  const res = await requestMt5Bridge<any>(`/symbols${query}`);
  if (Array.isArray(res)) return res.map((s) => String(s));
  if (res && Array.isArray(res.symbols)) return res.symbols.map((s: any) => String(s));
  return [];
}

export async function fetchMt5BridgeTick(symbol: string): Promise<Mt5BridgeTick> {
  return requestMt5Bridge<Mt5BridgeTick>(`/tick/${encodeURIComponent(symbol.toUpperCase())}`);
}

export async function fetchMt5BridgeCandles(
  symbol: string,
  timeframe = 'H1',
  count = 100
): Promise<Mt5BridgeCandle[]> {
  const res = await requestMt5Bridge<any>(
    `/candles/${encodeURIComponent(symbol.toUpperCase())}?timeframe=${encodeURIComponent(timeframe)}&count=${count}`
  );
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.candles)) return res.candles;
  return [];
}

export async function fetchMt5BridgePositions(): Promise<Mt5BridgePosition[]> {
  const res = await requestMt5Bridge<any>('/positions');
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.positions)) return res.positions;
  return [];
}

export async function fetchMt5BridgeOrders(): Promise<any[]> {
  const res = await requestMt5Bridge<any>('/orders');
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.orders)) return res.orders;
  return [];
}

export async function fetchMt5BridgeHistory(days = 7): Promise<any[]> {
  const res = await requestMt5Bridge<any>(`/history?days=${days}`);
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.history)) return res.history;
  return [];
}

export async function openMt5BridgeTrade(payload: Mt5TradeOpenPayload): Promise<any> {
  return requestMt5Bridge<any>('/trade/open', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function modifyMt5BridgeTrade(payload: Mt5TradeModifyPayload): Promise<any> {
  return requestMt5Bridge<any>('/trade/modify', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function closeMt5BridgeTrade(payload: Mt5TradeClosePayload): Promise<any> {
  return requestMt5Bridge<any>('/trade/close', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function testMt5BridgeConnection(): Promise<{
  health: Mt5BridgeHealth;
  account: Mt5BridgeAccount;
}> {
  const [health, account] = await Promise.all([
    fetchMt5BridgeHealth(),
    fetchMt5BridgeAccount(),
  ]);
  return { health, account };
}

export interface Mt5AutoAgentConfig {
  symbols: string[];
  timeframe: string;
  lot_size: number;
  max_open_trades: number;
  max_daily_loss_usd: number;
  break_even_pips: number;
  trailing_stop_pips: number;
  min_confidence: number;
  min_rr?: number;
  max_spread_points?: number;
  scan_interval_sec?: number;
}

export type Mt5AutoAgentStartPayload = Partial<
  Pick<
    Mt5AutoAgentConfig,
    | 'symbols'
    | 'timeframe'
    | 'lot_size'
    | 'max_open_trades'
    | 'max_daily_loss_usd'
    | 'break_even_pips'
    | 'trailing_stop_pips'
    | 'min_confidence'
  >
>;

export interface Mt5AutoAgentLogEntry {
  time: string;
  event: string;
  symbol?: string;
  detail: string;
  data?: Record<string, unknown>;
}

export interface Mt5AgentNewsPost {
  id: string;
  dedupKey: string;
  timestampMs: number;
  time: string;
  event: string;
  symbol?: string;
  detail: string;
  data?: Record<string, unknown>;
  body: string;
}

export interface Mt5AutoAgentStatus {
  running: boolean;
  killSwitchTriggered: boolean;
  dailyPnlUsd: number;
  lastScanAt: string | null;
  hasGeminiKeys: boolean;
  config: Mt5AutoAgentConfig;
  logs: Mt5AutoAgentLogEntry[];
}

export async function getAgentStatus(): Promise<Mt5AutoAgentStatus> {
  return requestMt5Bridge<Mt5AutoAgentStatus>('/agent/status');
}

export async function startAutoAgent(
  config?: Mt5AutoAgentStartPayload
): Promise<Mt5AutoAgentStatus> {
  return requestMt5Bridge<Mt5AutoAgentStatus>('/agent/start', {
    method: 'POST',
    body: JSON.stringify(config ?? {}),
  });
}

export async function saveAgentConfig(
  config: Mt5AutoAgentStartPayload
): Promise<{ supported: boolean; status?: Mt5AutoAgentStatus }> {
  const baseUrl = getStoredMt5BridgeUrl();
  if (!baseUrl) {
    return { supported: false };
  }
  const token = getStoredMt5BridgeToken();
  const url = `${baseUrl}/agent/config`;
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(config),
      signal: controller.signal,
    });
    if (res.status === 404 || res.status === 405) {
      return { supported: false };
    }
    if (!res.ok) {
      const errorBody = await res.text().catch(() => '');
      throw new Error(`MT5 Bridge error (${res.status}): ${errorBody || res.statusText}`);
    }
    const data = await res.json().catch(() => undefined);
    return { supported: true, status: data as Mt5AutoAgentStatus | undefined };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('MT5 Bridge config save timed out.');
    }
    if (err instanceof TypeError && err.message.includes('Failed to fetch')) {
      return { supported: false };
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function stopAutoAgent(): Promise<Mt5AutoAgentStatus> {
  return requestMt5Bridge<Mt5AutoAgentStatus>('/agent/stop', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export const MT5_AGENT_LOGS_STORAGE_KEY = 'izi_ai_mt5_agent_logs_v1';
export const MT5_AGENT_LAST_READ_STORAGE_KEY = 'izi_ai_mt5_agent_last_read_key_v1';
export const MT5_AGENT_SORT_PREF_KEY = 'izi_ai_mt5_agent_sort_order_v1';
export const MT5_AGENT_SORT_EVENT = 'iziMt5AgentSortChanged';
export const MT5_AGENT_MAX_LOGS = 200;

export const MT5_AGENT_NEWS_POSTS_STORAGE_KEY = 'izi_ai_mt5_agent_news_posts_v1';
export const MT5_AGENT_MAX_NEWS_POSTS = 100;
export const MT5_AGENT_POST_IN_CHAT_PREF_KEY = 'izi_ai_mt5_agent_post_in_chat_v1';
export const MT5_AGENT_SHOW_HOLD_PREF_KEY = 'izi_ai_mt5_agent_show_hold_v1';
export const MT5_AGENT_PREFS_EVENT = 'iziMt5AgentPrefsChanged';

export interface Mt5AgentPrefsDetail {
  postInChat?: boolean;
  showHold?: boolean;
}

function sanitizeMt5AgentLogData(raw: unknown): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};
  let hasAny = false;
  for (const [k, v] of Object.entries(src)) {
    if (v === null || v === undefined) continue;
    const t = typeof v;
    if (t === 'string' || t === 'boolean') {
      cleaned[k] = v;
      hasAny = true;
    } else if (t === 'number' && Number.isFinite(v as number)) {
      cleaned[k] = v;
      hasAny = true;
    }
  }
  return hasAny ? cleaned : undefined;
}

export function getMt5AgentSortOrder(): 'desc' | 'asc' {
  try {
    const saved = localStorage.getItem(MT5_AGENT_SORT_PREF_KEY);
    if (saved === 'asc' || saved === 'desc') return saved;
  } catch {}
  return 'desc';
}

export function setMt5AgentSortOrder(order: 'desc' | 'asc'): void {
  try {
    localStorage.setItem(MT5_AGENT_SORT_PREF_KEY, order);
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent<'desc' | 'asc'>(MT5_AGENT_SORT_EVENT, { detail: order }));
  } catch {}
}

export function getMt5AgentPostInChatPref(): boolean {
  try {
    const saved = localStorage.getItem(MT5_AGENT_POST_IN_CHAT_PREF_KEY);
    if (saved === 'false' || saved === '0') return false;
    if (saved === 'true' || saved === '1') return true;
  } catch {}
  return true;
}

export function setMt5AgentPostInChatPref(value: boolean): void {
  try {
    localStorage.setItem(MT5_AGENT_POST_IN_CHAT_PREF_KEY, value ? 'true' : 'false');
  } catch {}
  try {
    window.dispatchEvent(
      new CustomEvent<Mt5AgentPrefsDetail>(MT5_AGENT_PREFS_EVENT, {
        detail: { postInChat: value },
      })
    );
  } catch {}
}

export function getMt5AgentShowHoldPref(): boolean {
  try {
    const saved = localStorage.getItem(MT5_AGENT_SHOW_HOLD_PREF_KEY);
    if (saved === 'false' || saved === '0') return false;
    if (saved === 'true' || saved === '1') return true;
  } catch {}
  return true;
}

export function setMt5AgentShowHoldPref(value: boolean): void {
  try {
    localStorage.setItem(MT5_AGENT_SHOW_HOLD_PREF_KEY, value ? 'true' : 'false');
  } catch {}
  try {
    window.dispatchEvent(
      new CustomEvent<Mt5AgentPrefsDetail>(MT5_AGENT_PREFS_EVENT, {
        detail: { showHold: value },
      })
    );
  } catch {}
}

export function buildMt5AgentLogKey(entry: Mt5AutoAgentLogEntry): string {
  return `${entry.time ?? ''}|${entry.event ?? ''}|${entry.symbol ?? ''}|${entry.detail ?? ''}`;
}

export function loadLocalMt5AgentLogs(): Mt5AutoAgentLogEntry[] {
  try {
    const raw = localStorage.getItem(MT5_AGENT_LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: Mt5AutoAgentLogEntry[] = parsed
      .filter((item) => item && typeof item === 'object' && typeof item.event === 'string')
      .map((item) => {
        const sanitizedData = sanitizeMt5AgentLogData(item.data);
        const entry: Mt5AutoAgentLogEntry = {
          time: String(item.time ?? ''),
          event: String(item.event ?? ''),
          symbol: item.symbol ? String(item.symbol) : undefined,
          detail: String(item.detail ?? ''),
        };
        if (sanitizedData) entry.data = sanitizedData;
        return entry;
      });
    // Sort strictly newest-first by parsed date/time
    valid.sort((a, b) => {
      const da = parseMt5BridgeTimestamp(a.time)?.getTime() ?? 0;
      const db = parseMt5BridgeTimestamp(b.time)?.getTime() ?? 0;
      return db - da; // newest first
    });
    return valid.slice(0, MT5_AGENT_MAX_LOGS).reverse(); // store chronological oldest-to-newest internally for clean append
  } catch {
    return [];
  }
}

export function mergeLocalMt5AgentLogs(
  incoming: Mt5AutoAgentLogEntry[]
): {
  logs: Mt5AutoAgentLogEntry[];
  addedLogs: Mt5AutoAgentLogEntry[];
  addedCount: number;
  latestKey: string;
} {
  const existing = loadLocalMt5AgentLogs();
  const byKey = new Map<string, number>();
  existing.forEach((item, idx) => byKey.set(buildMt5AgentLogKey(item), idx));
  const merged = [...existing];
  const addedLogs: Mt5AutoAgentLogEntry[] = [];
  let addedCount = 0;
  let updatedExistingData = false;

  if (Array.isArray(incoming)) {
    for (const entry of incoming) {
      if (!entry || typeof entry !== 'object' || typeof entry.event !== 'string') continue;
      const key = buildMt5AgentLogKey(entry);
      const sanitizedData = sanitizeMt5AgentLogData(entry.data);
      const existingIdx = byKey.get(key);
      if (existingIdx !== undefined) {
        if (sanitizedData && !merged[existingIdx].data) {
          merged[existingIdx] = { ...merged[existingIdx], data: sanitizedData };
          updatedExistingData = true;
        }
        continue;
      }
      const normalized: Mt5AutoAgentLogEntry = {
        time: String(entry.time ?? ''),
        event: String(entry.event ?? ''),
        symbol: entry.symbol ? String(entry.symbol) : undefined,
        detail: String(entry.detail ?? ''),
      };
      if (sanitizedData) normalized.data = sanitizedData;
      byKey.set(key, merged.length);
      merged.push(normalized);
      addedLogs.push(normalized);
      addedCount += 1;
    }
  }

  // Sort strictly chronological oldest-first before capping
  merged.sort((a, b) => {
    const da = parseMt5BridgeTimestamp(a.time)?.getTime() ?? 0;
    const db = parseMt5BridgeTimestamp(b.time)?.getTime() ?? 0;
    return da - db;
  });

  const capped = merged.slice(-MT5_AGENT_MAX_LOGS);
  if (addedCount > 0 || updatedExistingData) {
    try {
      localStorage.setItem(MT5_AGENT_LOGS_STORAGE_KEY, JSON.stringify(capped));
    } catch {}
  }
  const latestKey = capped.length > 0 ? buildMt5AgentLogKey(capped[capped.length - 1]) : '';
  return { logs: capped, addedLogs, addedCount, latestKey };
}

export function clearLocalMt5AgentLogs(): void {
  try {
    localStorage.removeItem(MT5_AGENT_LOGS_STORAGE_KEY);
    localStorage.removeItem(MT5_AGENT_LAST_READ_STORAGE_KEY);
  } catch {}
}

function hashAgentKeyShort(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * Loads MT5 Agent Pro-Trader analysis posts strictly from localStorage.
 * ZERO Firestore reads or writes.
 */
export function loadLocalMt5AgentNewsPosts(): Mt5AgentNewsPost[] {
  try {
    const raw = localStorage.getItem(MT5_AGENT_NEWS_POSTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: Mt5AgentNewsPost[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || typeof item.event !== 'string') continue;
      const dedupKey =
        typeof item.dedupKey === 'string' && item.dedupKey
          ? item.dedupKey
          : buildMt5AgentLogKey({
              time: String(item.time ?? ''),
              event: String(item.event ?? ''),
              symbol: item.symbol ? String(item.symbol) : undefined,
              detail: String(item.detail ?? ''),
            });
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      const timeStr = String(item.time ?? '');
      const parsedMs =
        typeof item.timestampMs === 'number' && Number.isFinite(item.timestampMs) && item.timestampMs > 0
          ? item.timestampMs
          : (parseMt5BridgeTimestamp(timeStr)?.getTime() ?? 0);
      const sanitizedData = sanitizeMt5AgentLogData(item.data);
      const post: Mt5AgentNewsPost = {
        id:
          typeof item.id === 'string' && item.id
            ? item.id
            : `mt5_agent_post_${parsedMs}_${hashAgentKeyShort(dedupKey)}`,
        dedupKey,
        timestampMs: parsedMs,
        time: timeStr,
        event: String(item.event ?? ''),
        symbol: item.symbol ? String(item.symbol) : undefined,
        detail: String(item.detail ?? ''),
        body: typeof item.body === 'string' ? item.body : '',
      };
      if (sanitizedData) post.data = sanitizedData;
      valid.push(post);
    }
    valid.sort((a, b) => a.timestampMs - b.timestampMs);
    return valid.slice(-MT5_AGENT_MAX_NEWS_POSTS);
  } catch {
    return [];
  }
}

/**
 * Deduplicates by `time|event|symbol|detail`, builds rich analysis posts locally,
 * caps at latest 100 entries, and saves strictly to device localStorage ONLY.
 */
export function appendLocalMt5AgentNewsPosts(
  incoming: Mt5AutoAgentLogEntry[],
  buildBody: (entry: Mt5AutoAgentLogEntry) => string
): { posts: Mt5AgentNewsPost[]; addedCount: number } {
  const existing = loadLocalMt5AgentNewsPosts();
  const byKey = new Map<string, number>();
  existing.forEach((p, idx) => byKey.set(p.dedupKey, idx));
  const merged = [...existing];
  let addedCount = 0;
  let updatedData = false;

  if (Array.isArray(incoming)) {
    for (const rawEntry of incoming) {
      if (!rawEntry || typeof rawEntry !== 'object' || typeof rawEntry.event !== 'string') continue;
      const sanitizedData = sanitizeMt5AgentLogData(rawEntry.data);
      const entry: Mt5AutoAgentLogEntry = {
        time: String(rawEntry.time ?? ''),
        event: String(rawEntry.event ?? ''),
        symbol: rawEntry.symbol ? String(rawEntry.symbol) : undefined,
        detail: String(rawEntry.detail ?? ''),
      };
      if (sanitizedData) entry.data = sanitizedData;

      const dedupKey = buildMt5AgentLogKey(entry);
      const existingIdx = byKey.get(dedupKey);
      if (existingIdx !== undefined) {
        if (sanitizedData && !merged[existingIdx].data) {
          merged[existingIdx] = {
            ...merged[existingIdx],
            data: sanitizedData,
            body: buildBody(entry),
          };
          updatedData = true;
        }
        continue;
      }

      const timestampMs = parseMt5BridgeTimestamp(entry.time)?.getTime() ?? Date.now();
      const post: Mt5AgentNewsPost = {
        id: `mt5_agent_post_${timestampMs}_${hashAgentKeyShort(dedupKey)}`,
        dedupKey,
        timestampMs,
        time: entry.time,
        event: entry.event,
        symbol: entry.symbol,
        detail: entry.detail,
        body: buildBody(entry),
      };
      if (sanitizedData) post.data = sanitizedData;

      byKey.set(dedupKey, merged.length);
      merged.push(post);
      addedCount += 1;
    }
  }

  merged.sort((a, b) => a.timestampMs - b.timestampMs);
  const capped = merged.slice(-MT5_AGENT_MAX_NEWS_POSTS);

  if (addedCount > 0 || updatedData) {
    try {
      localStorage.setItem(MT5_AGENT_NEWS_POSTS_STORAGE_KEY, JSON.stringify(capped));
    } catch {}
  }

  return { posts: capped, addedCount };
}

export function clearLocalMt5AgentNewsPosts(): void {
  try {
    localStorage.removeItem(MT5_AGENT_NEWS_POSTS_STORAGE_KEY);
  } catch {}
}

export function getMt5AgentLastReadKey(): string {
  try {
    return localStorage.getItem(MT5_AGENT_LAST_READ_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setMt5AgentLastReadKey(key: string): void {
  try {
    if (key) localStorage.setItem(MT5_AGENT_LAST_READ_STORAGE_KEY, key);
  } catch {}
}

export function parseMt5BridgeTimestamp(raw: string | number | null | undefined): Date | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const str = String(raw).trim();
  if (!str) return null;

  // Epoch numeric string
  if (/^\d{10,13}$/.test(str)) {
    const num = Number(str);
    const ms = num > 1e12 ? num : num * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Normalize "YYYY-MM-DD HH:mm:ss" (or "YYYY-MM-DD HH:mm:ss UTC") into valid ISO UTC
  const spaceDateMatch = str.match(
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(?:\s*(UTC|GMT|Z|[+-]\d{2}:?\d{2}))?$/i
  );
  if (spaceDateMatch) {
    const datePart = spaceDateMatch[1];
    const timePart = spaceDateMatch[2];
    const fracPart = spaceDateMatch[3] ? `.${spaceDateMatch[3].slice(0, 3)}` : '';
    const tzRaw = spaceDateMatch[4];
    const tzPart = !tzRaw || /^(UTC|GMT|Z)$/i.test(tzRaw)
      ? 'Z'
      : tzRaw.includes(':')
        ? tzRaw
        : `${tzRaw.slice(0, 3)}:${tzRaw.slice(3)}`;
    const d = new Date(`${datePart}T${timePart}${fracPart}${tzPart}`);
    if (!Number.isNaN(d.getTime())) return d;
  }

  const direct = new Date(str);
  return Number.isNaN(direct.getTime()) ? null : direct;
}

export function formatMt5AgentTimestamp(
  raw: string | number | null | undefined,
  options?: { includeDateAlways?: boolean }
): string {
  if (raw === null || raw === undefined || raw === '') return '--:--:-- CAT';
  const d = parseMt5BridgeTimestamp(raw);
  if (!d) {
    // Fallback: return full cleaned string (never clip to 12 chars like "2026-12-23 2")
    return String(raw).trim();
  }
  try {
    const tz = 'Africa/Kigali';
    const timeStr = d.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: tz,
    });
    const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: tz });
    const entryKey = d.toLocaleDateString('en-CA', { timeZone: tz });
    if (options?.includeDateAlways || todayKey !== entryKey) {
      const dateStr = d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: tz,
      });
      return `${dateStr}, ${timeStr} CAT`;
    }
    return `${timeStr} CAT`;
  } catch {
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  }
}

export type Mt5Timeframe = 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4' | 'D1' | 'W1';

export const MT5_HIGHER_TIMEFRAME: Record<Mt5Timeframe, Mt5Timeframe> = {
  M1: 'M30',
  M5: 'M30',
  M15: 'H4',
  M30: 'H4',
  H1: 'H4',
  H4: 'D1',
  D1: 'W1',
  W1: 'W1',
};

const KNOWN_MT5_SYMBOLS = [
  'XAUUSD', 'XAGUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'USDCAD',
  'AUDUSD', 'NZDUSD', 'EURGBP', 'EURJPY', 'GBPJPY', 'EURCHF', 'EURCAD',
  'EURAUD', 'EURNZD', 'GBPAUD', 'GBPCAD', 'GBPCHF', 'GBPNZD', 'AUDJPY',
  'AUDCAD', 'AUDCHF', 'AUDNZD', 'CADJPY', 'CHFJPY', 'NZDJPY', 'BTCUSD',
  'ETHUSD', 'US30', 'NAS100', 'USTEC', 'US500', 'SPX500', 'GER40', 'UK100',
];

export function parseMt5SymbolAndTimeframe(query: string): {
  symbol: string | null;
  timeframe: Mt5Timeframe;
} {
  const normalized = query.toUpperCase().replace(/\b([A-Z]{3})\s*\/\s*([A-Z]{3})\b/g, '$1$2');
  let matchedSymbol: string | null = null;
  for (const sym of KNOWN_MT5_SYMBOLS) {
    if (new RegExp(`\\b${sym}\\b`).test(normalized)) {
      matchedSymbol = sym;
      break;
    }
  }
  const tfMatch = normalized.match(/\b(M1|M5|M15|M30|H1|H4|D1|W1)\b/);
  const timeframe: Mt5Timeframe = (tfMatch?.[1] as Mt5Timeframe) || 'H1';
  return { symbol: matchedSymbol, timeframe };
}

function calcEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function formatCandleTime(rawTime: number): string {
  if (!Number.isFinite(rawTime)) return String(rawTime);
  const ms = rawTime > 1e12 ? rawTime : rawTime * 1000;
  try {
    return new Date(ms).toISOString().slice(5, 16).replace('T', ' ');
  } catch {
    return String(rawTime);
  }
}

export function summarizeMt5Candles(
  symbol: string,
  timeframe: string,
  rawCandles: Mt5BridgeCandle[],
  options?: { digits?: number; currentPrice?: number; includeRecentRows?: number }
): string {
  if (!Array.isArray(rawCandles) || rawCandles.length === 0) return '';

  const candles = [...rawCandles]
    .filter(
      (c) =>
        Number.isFinite(Number(c.open)) &&
        Number.isFinite(Number(c.high)) &&
        Number.isFinite(Number(c.low)) &&
        Number.isFinite(Number(c.close))
    )
    .sort((a, b) => Number(a.time) - Number(b.time));

  if (candles.length === 0) return '';

  const latest = candles[candles.length - 1];
  const refPrice = options?.currentPrice ?? Number(latest.close);
  const digits =
    typeof options?.digits === 'number' && options.digits >= 0 && options.digits <= 6
      ? options.digits
      : Math.abs(refPrice) >= 100
        ? 2
        : Math.abs(refPrice) >= 10
          ? 3
          : 5;
  const fmt = (n: number) => n.toFixed(digits);

  const closes = candles.map((c) => Number(c.close));
  const ema20Arr = calcEma(closes, Math.min(20, closes.length));
  const ema50Arr = calcEma(closes, Math.min(50, closes.length));
  const ema20 = ema20Arr[ema20Arr.length - 1];
  const ema20Prev = ema20Arr[Math.max(0, ema20Arr.length - 6)];
  const ema50 = ema50Arr[ema50Arr.length - 1];
  const ema20Slope = ema20 - ema20Prev;

  // ATR-14
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const h = Number(candles[i].high);
    const l = Number(candles[i].low);
    const pc = Number(candles[i - 1].close);
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  const atrSlice = trs.slice(-14);
  const atr14 = atrSlice.length > 0 ? atrSlice.reduce((a, b) => a + b, 0) / atrSlice.length : 0;

  // Period high/low
  const rangeHigh = Math.max(...candles.map((c) => Number(c.high)));
  const rangeLow = Math.min(...candles.map((c) => Number(c.low)));
  const recent20 = candles.slice(-20);
  const recent20High = Math.max(...recent20.map((c) => Number(c.high)));
  const recent20Low = Math.min(...recent20.map((c) => Number(c.low)));

  // Fractal swing highs/lows (lookback 2 on each side)
  const swingHighs: number[] = [];
  const swingLows: number[] = [];
  for (let i = 2; i < candles.length - 2; i++) {
    const h = Number(candles[i].high);
    const l = Number(candles[i].low);
    if (
      h >= Number(candles[i - 1].high) &&
      h >= Number(candles[i - 2].high) &&
      h >= Number(candles[i + 1].high) &&
      h >= Number(candles[i + 2].high)
    ) {
      swingHighs.push(h);
    }
    if (
      l <= Number(candles[i - 1].low) &&
      l <= Number(candles[i - 2].low) &&
      l <= Number(candles[i + 1].low) &&
      l <= Number(candles[i + 2].low)
    ) {
      swingLows.push(l);
    }
  }

  let structure = 'Range';
  if (swingHighs.length >= 2 && swingLows.length >= 2) {
    const lastSH = swingHighs[swingHighs.length - 1];
    const prevSH = swingHighs[swingHighs.length - 2];
    const lastSL = swingLows[swingLows.length - 1];
    const prevSL = swingLows[swingLows.length - 2];
    if (lastSH > prevSH && lastSL > prevSL) {
      structure = `HH/HL(${fmt(prevSH)}>${fmt(lastSH)},${fmt(prevSL)}>${fmt(lastSL)})`;
    } else if (lastSH < prevSH && lastSL < prevSL) {
      structure = `LH/LL(${fmt(prevSH)}>${fmt(lastSH)},${fmt(prevSL)}>${fmt(lastSL)})`;
    } else {
      structure = `Mixed(SH:${fmt(prevSH)}/${fmt(lastSH)},SL:${fmt(prevSL)}/${fmt(lastSL)})`;
    }
  }

  let trend = 'Sideways';
  if (refPrice > ema20 && ema20 > ema50 && ema20Slope > 0) trend = 'Bullish';
  else if (refPrice < ema20 && ema20 < ema50 && ema20Slope < 0) trend = 'Bearish';
  else if (ema20 > ema50) trend = 'MildBull/Pullback';
  else if (ema20 < ema50) trend = 'MildBear/Pullback';

  const supports = [...new Set(swingLows.filter((v) => v <= refPrice).map((v) => fmt(v)))].slice(-3).reverse();
  const resistances = [...new Set(swingHighs.filter((v) => v >= refPrice).map((v) => fmt(v)))].slice(-3);

  const lines: string[] = [
    `${symbol} ${timeframe} (n=${candles.length}, ${formatCandleTime(candles[0].time)}..${formatCandleTime(latest.time)}):`,
    `Last: O=${fmt(Number(latest.open))}|H=${fmt(Number(latest.high))}|L=${fmt(Number(latest.low))}|C=${fmt(Number(latest.close))}`,
    `Trend=${trend}|EMA20=${fmt(ema20)}(${ema20Slope >= 0 ? '+' : ''}${fmt(ema20Slope)})|EMA50=${fmt(ema50)}|ATR14=${fmt(atr14)}`,
    `Struct=${structure}|Rng${candles.length}=${fmt(rangeLow)}-${fmt(rangeHigh)}|Rng20=${fmt(recent20Low)}-${fmt(recent20High)}`,
    `S=${supports.length > 0 ? supports.join(',') : fmt(recent20Low)}|R=${resistances.length > 0 ? resistances.join(',') : fmt(recent20High)}`,
  ];

  const rowsCount = options?.includeRecentRows ?? 0;
  if (rowsCount > 0) {
    const tail = candles.slice(-rowsCount);
    lines.push(`Last${tail.length} ${timeframe} (t|O|H|L|C):`);
    for (const c of tail) {
      lines.push(
        `${formatCandleTime(c.time)}|${fmt(Number(c.open))}|${fmt(Number(c.high))}|${fmt(Number(c.low))}|${fmt(Number(c.close))}`
      );
    }
  }

  return lines.join('\n');
}
