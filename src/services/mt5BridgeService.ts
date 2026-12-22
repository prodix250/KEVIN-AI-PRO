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
