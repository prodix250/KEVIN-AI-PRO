export const FOREX_CHANNEL_SESSION_ID = 1000000002;
export const FOREX_CHANNEL_TITLE = '💱 Forex Market Updates';

export const DEFAULT_FOREX_INTERVAL_MINUTES = 10;
export const MIN_FOREX_INTERVAL_MINUTES = 5;
export const MAX_FOREX_INTERVAL_MINUTES = 60;

export const FOREX_APPROVED_DOMAINS = [
  'fxstreet.com',
  'forexlive.com',
  'dailyfx.com',
  'reuters.com',
  'cnbc.com',
  'bloomberg.com',
] as const;

export type ForexMonitorLanguage = 'en' | 'rw';

export type ForexPairFilterId =
  | 'ALL'
  | 'EUR/USD'
  | 'GBP/USD'
  | 'USD/JPY'
  | 'XAU/USD'
  | 'DXY'
  | 'CENTRAL_BANKS'
  | 'MACRO';

export interface ForexPairFilterOption {
  id: ForexPairFilterId;
  label: string;
  shortLabel: string;
}

export const FOREX_PAIR_FILTER_OPTIONS: ForexPairFilterOption[] = [
  { id: 'ALL', label: 'All Majors & Macro', shortLabel: 'All' },
  { id: 'XAU/USD', label: 'XAU/USD (Gold Spot)', shortLabel: 'XAU/USD Gold' },
  { id: 'EUR/USD', label: 'EUR/USD', shortLabel: 'EUR/USD' },
  { id: 'GBP/USD', label: 'GBP/USD', shortLabel: 'GBP/USD' },
  { id: 'USD/JPY', label: 'USD/JPY', shortLabel: 'USD/JPY' },
  { id: 'DXY', label: 'DXY (Dollar Index)', shortLabel: 'DXY' },
  { id: 'CENTRAL_BANKS', label: 'Central Banks (Fed/ECB/BOE/BOJ/PBOC/RBI)', shortLabel: 'Central Banks' },
  { id: 'MACRO', label: 'Macro & Yields (CPI/PPI/NFP/PMI/GDP)', shortLabel: 'Macro & Yields' },
];

export const FOREX_LANGUAGE_OPTIONS: Array<{ id: ForexMonitorLanguage; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'rw', label: 'Kinyarwanda' },
];

export interface ForexMonitorSettings {
  forexMonitorEnabled: boolean;
  forexIntervalMinutes: number;
  forexWatchedPairs: string[];
  forexLanguage: ForexMonitorLanguage;
  forexSeenHashes: string[];
}

export const DEFAULT_FOREX_MONITOR_SETTINGS: ForexMonitorSettings = {
  forexMonitorEnabled: false,
  forexIntervalMinutes: DEFAULT_FOREX_INTERVAL_MINUTES,
  forexWatchedPairs: ['ALL'],
  forexLanguage: 'rw',
  forexSeenHashes: [],
};

export interface XauUsdSpotQuote {
  symbol: 'XAU/USD';
  priceUsd: number;
  changeUsd?: number;
  changePercent?: number;
  dayHighUsd?: number;
  dayLowUsd?: number;
  trend: 'bullish' | 'bearish' | 'neutral';
  asOfKigali: string;
  fetchedAtMs: number;
  sourceName: string;
  sourceUrl: string;
}

export interface ForexMarketSource {
  title: string;
  url: string;
  domain: string;
  publisherName?: string;
}

export interface ForexMarketUpdate {
  updateId: string;
  title: string;
  preview: string;
  body: string;
  kigaliTimestamp: string;
  publishedAtMs: number;
  matchedTags: string[];
  articleHashes: string[];
  sources: ForexMarketSource[];
  goldSpot?: XauUsdSpotQuote | null;
}

export function normalizeForexWatchedPairs(raw: unknown): string[] {
  const validIds = new Set<string>(FOREX_PAIR_FILTER_OPTIONS.map((o) => o.id));
  if (!Array.isArray(raw)) return ['ALL'];
  const cleaned = Array.from(
    new Set(
      raw
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().toUpperCase())
        .filter((item) => validIds.has(item))
    )
  ).slice(0, 12);

  if (cleaned.length === 0 || cleaned.includes('ALL')) {
    return ['ALL'];
  }
  return cleaned;
}

export function normalizeForexLanguage(raw: unknown): ForexMonitorLanguage {
  if (raw === 'en') {
    return 'en';
  }
  return 'rw';
}

export function clampForexIntervalMinutes(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_FOREX_INTERVAL_MINUTES;
  return Math.min(MAX_FOREX_INTERVAL_MINUTES, Math.max(MIN_FOREX_INTERVAL_MINUTES, Math.round(num)));
}

export function sanitizeForexSeenHashes(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 128);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out.slice(-200);
}
