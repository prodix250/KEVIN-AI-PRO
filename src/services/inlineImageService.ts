import { resolveApiEndpoint } from './geminiService';

export type InlineImageSourceLabel =
  | 'Wikimedia Commons'
  | 'Wikipedia'
  | 'Openverse'
  | 'MetaTrader 5'
  | 'Rally Trade'
  | 'TradingView'
  | 'BabyPips'
  | 'Pepperstone'
  | 'OANDA'
  | 'XM';

export interface ResolvedInlineImage {
  url: string;
  previewUrl: string;
  caption: string;
  sourceLabel: InlineImageSourceLabel;
  sourcePageUrl: string;
  title: string;
  mime: string;
}

export interface InlineImageMarker {
  rawMarker: string;
  query: string;
  caption: string;
  index: number;
}

interface CachedEntry {
  expiresAt: number;
  candidates: ResolvedInlineImage[];
}

const INLINE_IMG_TITLE_PREFIX = 'inline-img:';
const INLINE_IMG_PLACEHOLDER_ORIGIN = 'https://inline-img.izi.invalid/resolve';
const STORAGE_CACHE_KEY = 'izi_ai_inline_images_v7';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MEMORY_CACHE_MAX = 100;
const STORAGE_CACHE_MAX = 60;

const memoryCache = new Map<string, CachedEntry>();
const inflightRequests = new Map<string, Promise<ResolvedInlineImage[]>>();

// Prefer stable raster formats (JPG / PNG / WebP); skip raw SVGs & video frame URLs.
const ALLOWED_RASTER_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const DISALLOWED_URL_RE =
  /(?:\.svg|\.tiff?|\.pdf|\.webm|\.ogv|\.ogg|\.midi?|\.wav|\.mp3|\.mp4)(?:$|[?#])|\.(?:ogv|webm|pdf|tiff?)\//i;

const DISALLOWED_FILE_TITLE_RE =
  /\b(?:logo|icon|symbol|commons-logo|wiki|ambox|padlock|lock-|edit-|question_book|disambig|stub|flag_of|coat_of_arms|signature|headquarters|booth|portrait|bust_of|statue|memorial|stamp|coin|medal|poster|screenshot_of_wikipedia|wikidata|wiktionary|arrow|check_mark|x_mark|green_pog|red_pog|blue_pog|speaker|sound|loudspeaker|gnome-|crystal_clear|nuvola|tango|button|banner|keysmash)\b/i;

const PREFERRED_VISUAL_HINT_RE =
  /\b(?:diagram|topology|architecture|anatomy|structure|system|schema|model|flowchart|chart|circuit|cross[- ]section|illustration|components|layer|process|cycle|layout|hardware|motherboard|keyboard|qwerty|keypad|cpu|processor|router|switch|server|database|relational|digestive|stomach|intestine|organ|cell|dna|solar|planet|volcano|engine|network|socket|slot|dimm|pcie|sata)\b/i;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'of', 'in', 'on', 'to', 'a', 'an', 'from', 'by', 'is', 'are',
  'main', 'parts', 'part', 'components', 'component', 'types', 'section', 'diagram', 'illustration',
  'image', 'photo', 'picture', 'showing', 'layout', 'overview', 'f1', 'f12',
]);

export function isSafeWikimediaUrl(rawUrl: string): boolean {
  if (!rawUrl || !/^https:\/\//i.test(rawUrl)) return false;
  if (DISALLOWED_URL_RE.test(rawUrl)) return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 'upload.wikimedia.org' || host === 'thumb.wikimedia.org';
  } catch {
    return false;
  }
}

export function isSafeInlineImageUrl(rawUrl: string): boolean {
  if (!rawUrl || !/^https:\/\//i.test(rawUrl)) return false;
  if (DISALLOWED_URL_RE.test(rawUrl)) return false;
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host === 'upload.wikimedia.org' || host === 'thumb.wikimedia.org' || host.endsWith('.wikimedia.org')) return true;
    if (host === 'api.openverse.org' || host.endsWith('.staticflickr.com') || host === 'live.staticflickr.com') return true;
    if (host.endsWith('.si.edu') || host.endsWith('.metmuseum.org') || host.endsWith('.europeana.eu') || host.endsWith('.rijksmuseum.nl') || host.endsWith('.clevelandart.org') || host.endsWith('.wordpress.com')) return true;
    // Trusted Trading, Broker, TradingView & MetaTrader 5 hosts
    if (
      host === 'www.metatrader5.com' ||
      host === 'metatrader5.com' ||
      host === 'cms.rally.trade' ||
      host === 'rally.trade' ||
      host === 's3.tradingview.com' ||
      host === 'static.tradingview.com' ||
      host === 'www.tradingview.com' ||
      host === 'tradingview.com' ||
      host === 'bpcdn.co' ||
      host === 'www.babypips.com' ||
      host === 'babypips.com' ||
      host === 'pepperstone.com' ||
      host === 'www.pepperstone.com' ||
      host === 'images.ctfassets.net' ||
      host === 'assets.pepperstone.com' ||
      host === 'storage.googleapis.com' ||
      host === 'www.oanda.com' ||
      host === 'oanda.com' ||
      host === 'www.xm.com' ||
      host === 'xm.com' ||
      host === 'xmza.com'
    ) {
      return true;
    }
    if (host === 'localhost' || host === '127.0.0.1' || host.startsWith('192.168.') || host.startsWith('10.') || host.endsWith('.invalid')) return false;
    return false;
  } catch {
    return false;
  }
}

export type TradingTopicCategory = 'mt5' | 'charts' | 'broker';

export function detectTradingTopicCategory(rawQuery: string, topicContext = ''): TradingTopicCategory | null {
  const hay = `${rawQuery || ''} ${topicContext || ''}`.toLowerCase();
  if (
    /\b(?:mt5|metatrader\s*5?|metatrader|market\s*watch|one[-\s]?click\s*trading|pending\s*order|buy\s*limit|sell\s*limit|buy\s*stop|sell\s*stop|depth\s*of\s*market|\bdom\b|order\s*ticket|modify\s*position|trade\s*history|new\s*order|stop\s*loss|take\s*profit|\bsl\/tp\b|trailing\s*stop|mt5\s*mobile|mt5\s*android|mt5\s*desktop)\b/i.test(hay)
  ) {
    return 'mt5';
  }
  if (
    /\b(?:candlestick|candles?|bullish|bearish|doji|hammer|shooting\s*star|engulfing|pin\s*bar|morning\s*star|evening\s*star|chart\s*pattern|double\s*top|double\s*bottom|head\s*and\s*shoulders|triangle|wedge|flag\s*pattern|support\s*and\s*resistance|\bs\/r\b|support\s*level|resistance\s*level|trendline|trend\s*line|timeframe|multi[-\s]?timeframe|rsi|macd|moving\s*average|bollinger|fibonacci|ichimoku|stochastic|indicator|tradingview|price\s*action|breakout|forex\s*chart|reading\s*charts?|chart\s*types?|ohlc)\b/i.test(hay)
  ) {
    return 'charts';
  }
  if (
    /\b(?:forex|broker|brokers|leverage|margin|margin\s*call|spread|lot\s*size|pip|pips|swap|commission|ecn|stp|demo\s*account|live\s*account|account\s*types?|risk\s*management|risk[-\s]?reward|position\s*sizing|drawdown|trading\s*account|currency\s*pair|eur\/?usd|xau\/?usd)\b/i.test(hay)
  ) {
    return 'broker';
  }
  return null;
}

interface VerifiedTradingFallbackEntry {
  url: string;
  caption: string;
  title: string;
  sourceLabel: InlineImageSourceLabel;
  sourcePageUrl: string;
  category: TradingTopicCategory;
  keywords: string;
  mime: string;
  priority: number;
}

// Verified HTTP 200 diagrams used as instant client-side fallback for Android APK & Electron PC when /api/images/search is unavailable
const TRADING_VERIFIED_FALLBACK_DIAGRAMS: VerifiedTradingFallbackEntry[] = [
  {
    url: 'https://www.metatrader5.com/i/help/terminal/en/chart_oneclick_trading.png',
    caption: 'MT5 Desktop: One-Click Trading panel on chart for instant Buy/Sell orders and lot size selection',
    title: 'MT5 Desktop One-Click Trading',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/terminal/help/trading/performing_deals',
    category: 'mt5',
    keywords: 'mt5 metatrader desktop one click trading buy sell order lot size stop loss chart panel',
    mime: 'image/png',
    priority: 12,
  },
  {
    url: 'https://www.metatrader5.com/i/help/terminal/en/modify_position.png',
    caption: 'MT5 Desktop: Modify Position window to set or adjust Stop Loss (SL) and Take Profit (TP) levels',
    title: 'MT5 Desktop Modify SL/TP',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/terminal/help/trading/performing_deals',
    category: 'mt5',
    keywords: 'mt5 metatrader desktop stop loss take profit sl tp modify position order risk',
    mime: 'image/png',
    priority: 12,
  },
  {
    url: 'https://www.metatrader5.com/i/help/terminal/en/modify_position_chart.png',
    caption: 'MT5 Desktop: Dragging Stop Loss (SL) and Take Profit (TP) levels directly on the live price chart',
    title: 'MT5 Desktop Chart SL/TP Levels',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/terminal/help/trading/performing_deals',
    category: 'mt5',
    keywords: 'mt5 metatrader desktop stop loss take profit sl tp drag chart order',
    mime: 'image/png',
    priority: 11,
  },
  {
    url: 'https://www.metatrader5.com/i/help/terminal/en/market_watch.png',
    caption: 'MT5 Desktop: Market Watch window showing live Bid/Ask quotes, spreads, and symbols',
    title: 'MT5 Desktop Market Watch',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/terminal/help/startworking/interface',
    category: 'mt5',
    keywords: 'mt5 metatrader desktop market watch bid ask spread quotes symbols',
    mime: 'image/png',
    priority: 11,
  },
  {
    url: 'https://www.metatrader5.com/i/help/terminal/en/chart_operations.png',
    caption: 'MT5 Desktop: Chart toolbar, timeframes, candlesticks, zoom controls, and quick operations',
    title: 'MT5 Desktop Chart Operations',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/terminal/help/charts_analysis/charts',
    category: 'mt5',
    keywords: 'mt5 metatrader desktop chart operations toolbar timeframes zoom candlestick',
    mime: 'image/png',
    priority: 10,
  },
  {
    url: 'https://www.metatrader5.com/i/help/terminal/en/dom.png',
    caption: 'MT5 Desktop: Depth of Market (DOM) showing order book liquidity, Buy/Sell Limit & Stop orders',
    title: 'MT5 Desktop Depth of Market',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/terminal/help/trading/depth_of_market',
    category: 'mt5',
    keywords: 'mt5 metatrader desktop dom depth of market buy limit sell limit stop pending',
    mime: 'image/png',
    priority: 10,
  },
  {
    url: 'https://www.metatrader5.com/i/help/terminal/en/chart_properties_common.png',
    caption: 'MT5 Desktop: Chart Properties Common tab (candlesticks, bars, line chart, Ask line)',
    title: 'MT5 Desktop Chart Properties',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/terminal/help/charts_analysis/charts',
    category: 'mt5',
    keywords: 'mt5 metatrader desktop chart properties settings candlesticks bar line ask line',
    mime: 'image/png',
    priority: 9,
  },
  {
    url: 'https://www.metatrader5.com/i/help/android/en/open_market.png',
    caption: 'MT5 Mobile (Android): New Order screen with lot size, Stop Loss (SL), Take Profit (TP), and Sell/Buy',
    title: 'MT5 Mobile New Order (SL/TP)',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/mobile-trading/android/help/trade',
    category: 'mt5',
    keywords: 'mt5 mobile android new order market execution stop loss take profit sl tp lot size phone',
    mime: 'image/png',
    priority: 11,
  },
  {
    url: 'https://www.metatrader5.com/i/help/android/en/order_types.png',
    caption: 'MT5 Mobile (Android): Order types menu (Market Execution, Buy/Sell Limit, Buy/Sell Stop)',
    title: 'MT5 Mobile Order Types',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/mobile-trading/android/help/trade',
    category: 'mt5',
    keywords: 'mt5 mobile android order types pending buy limit sell limit buy stop sell stop',
    mime: 'image/png',
    priority: 11,
  },
  {
    url: 'https://www.metatrader5.com/i/help/android/en/pending_place.png',
    caption: 'MT5 Mobile (Android): Placing a Pending Order with Entry Price, SL, TP, and Expiration',
    title: 'MT5 Mobile Pending Order Setup',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/mobile-trading/android/help/trade',
    category: 'mt5',
    keywords: 'mt5 mobile android pending order place buy limit sell limit buy stop sell stop sl tp',
    mime: 'image/png',
    priority: 10,
  },
  {
    url: 'https://www.metatrader5.com/i/help/android/en/one_click_trading.png',
    caption: 'MT5 Mobile (Android): One-Click Trading panel directly on the chart',
    title: 'MT5 Mobile One-Click Trading',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/mobile-trading/android/help/chart',
    category: 'mt5',
    keywords: 'mt5 mobile android one click trading buy sell chart lot size phone',
    mime: 'image/png',
    priority: 11,
  },
  {
    url: 'https://www.metatrader5.com/i/help/android/en/quotes.png',
    caption: 'MT5 Mobile (Android): Quotes screen displaying live Bid/Ask prices and spreads',
    title: 'MT5 Mobile Quotes & Spreads',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/mobile-trading/android/help/quotes',
    category: 'mt5',
    keywords: 'mt5 mobile android quotes market watch bid ask spread symbols phone',
    mime: 'image/png',
    priority: 9,
  },
  {
    url: 'https://www.metatrader5.com/i/help/android/en/chart.png',
    caption: 'MT5 Mobile (Android): Live candlestick chart view with timeframe switcher and indicators',
    title: 'MT5 Mobile Candlestick Chart',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/mobile-trading/android/help/chart',
    category: 'mt5',
    keywords: 'mt5 mobile android chart candlestick timeframe indicator phone',
    mime: 'image/png',
    priority: 9,
  },
  {
    url: 'https://www.metatrader5.com/i/help/android/en/trade.png',
    caption: 'MT5 Mobile (Android): Trade tab displaying Balance, Equity, Margin, and Free Margin',
    title: 'MT5 Mobile Trade & Margin Tab',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/mobile-trading/android/help/trade',
    category: 'broker',
    keywords: 'mt5 mobile android trade tab balance equity margin free margin leverage broker account',
    mime: 'image/png',
    priority: 10,
  },
  {
    url: 'https://www.metatrader5.com/i/help/android/en/history_orders.png',
    caption: 'MT5 Mobile (Android): History tab showing executed orders and closed trade records',
    title: 'MT5 Mobile Trade History',
    sourceLabel: 'MetaTrader 5',
    sourcePageUrl: 'https://www.metatrader5.com/en/mobile-trading/android/help/history',
    category: 'mt5',
    keywords: 'mt5 mobile android history orders deals closed trades profit loss',
    mime: 'image/png',
    priority: 9,
  },
  {
    url: 'https://cms.rally.trade/uploads/rally_trade_forex_charts_candlestick_anatomy_69b08cf49d.webp',
    caption: 'Bullish & Bearish Candlestick Anatomy: Open, High, Low, Close (OHLC), Body, and Wicks',
    title: 'Candlestick Anatomy (Bullish & Bearish)',
    sourceLabel: 'Rally Trade',
    sourcePageUrl: 'https://rally.trade/en/blog/how-to-read-forex-charts',
    category: 'charts',
    keywords: 'candlestick candle anatomy bullish bearish open high low close ohlc body wick shadow forex chart',
    mime: 'image/webp',
    priority: 13,
  },
  {
    url: 'https://cms.rally.trade/uploads/rally_trade_forex_charts_8_candlestick_patterns_grid_4d8cd06fb9.webp',
    caption: '8 Key Forex Candlestick Patterns Grid (Doji, Hammer, Engulfing, Shooting Star, Morning/Evening Star)',
    title: '8 Key Candlestick Patterns',
    sourceLabel: 'Rally Trade',
    sourcePageUrl: 'https://rally.trade/en/blog/how-to-read-forex-charts',
    category: 'charts',
    keywords: 'candlestick pattern patterns doji hammer engulfing shooting star pin bar reversal bullish bearish',
    mime: 'image/webp',
    priority: 12,
  },
  {
    url: 'https://cms.rally.trade/uploads/rally_trade_forex_charts_three_chart_types_comparison_60b31879fb.webp',
    caption: 'Three Forex Chart Types Compared: Line Chart, Bar Chart, and Japanese Candlestick Chart',
    title: 'Line vs Bar vs Candlestick Charts',
    sourceLabel: 'Rally Trade',
    sourcePageUrl: 'https://rally.trade/en/blog/how-to-read-forex-charts',
    category: 'charts',
    keywords: 'chart types line bar candlestick ohlc comparison tradingview forex beginner',
    mime: 'image/webp',
    priority: 11,
  },
  {
    url: 'https://cms.rally.trade/uploads/rally_trade_forex_charts_timeframes_tiers_abf45d2c5f.webp',
    caption: 'Forex Timeframes Explained: Scalping (M1–M15), Intraday (M30–H4), and Swing (D1–MN)',
    title: 'Forex Timeframe Tiers',
    sourceLabel: 'Rally Trade',
    sourcePageUrl: 'https://rally.trade/en/blog/how-to-read-forex-charts',
    category: 'charts',
    keywords: 'timeframe timeframes m1 m5 m15 m30 h1 h4 d1 scalping intraday swing trading',
    mime: 'image/webp',
    priority: 11,
  },
  {
    url: 'https://cms.rally.trade/uploads/rally_trade_forex_charts_multi_timeframe_flow_00b593c72f.webp',
    caption: 'Multi-Timeframe Analysis Flow: Higher Timeframe Trend → Zones → Lower Timeframe Entry',
    title: 'Multi-Timeframe Analysis Flow',
    sourceLabel: 'Rally Trade',
    sourcePageUrl: 'https://rally.trade/en/blog/how-to-read-forex-charts',
    category: 'charts',
    keywords: 'multi timeframe analysis top down trend entry structure flow forex',
    mime: 'image/webp',
    priority: 10,
  },
  {
    url: 'https://cms.rally.trade/uploads/Support_and_Resistance_Trading_Strategy_07dea1e392.png',
    caption: 'Support and Resistance Trading Strategy: Key Floor & Ceiling Reversal/Breakout Zones',
    title: 'Support & Resistance Key Levels',
    sourceLabel: 'Rally Trade',
    sourcePageUrl: 'https://rally.trade/en/blog/support-and-resistance-strategy-key-levels',
    category: 'charts',
    keywords: 'support resistance key levels floor ceiling breakout retest zone double top bottom trendline',
    mime: 'image/png',
    priority: 13,
  },
  {
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/92/Candlestick_chart_scheme_01-en.svg/500px-Candlestick_chart_scheme_01-en.svg.png',
    caption: 'Candlestick Chart Scheme: Bullish and Bearish Open/High/Low/Close Structure',
    title: 'Candlestick Chart Scheme (Wikipedia)',
    sourceLabel: 'Wikipedia',
    sourcePageUrl: 'https://en.wikipedia.org/wiki/Candlestick_chart',
    category: 'charts',
    keywords: 'candlestick anatomy bullish bearish open high low close wick body',
    mime: 'image/png',
    priority: 10,
  },
  {
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/81/Doubletop_confirmed.jpg/500px-Doubletop_confirmed.jpg',
    caption: 'Double Top Reversal Chart Pattern Confirmed Below Support Neckline',
    title: 'Double Top Chart Pattern',
    sourceLabel: 'Wikipedia',
    sourcePageUrl: 'https://en.wikipedia.org/wiki/Double_top_and_double_bottom',
    category: 'charts',
    keywords: 'double top resistance support neckline reversal chart pattern',
    mime: 'image/jpeg',
    priority: 11,
  },
  {
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/59/Double_bottom_confirmation.jpg/500px-Double_bottom_confirmation.jpg',
    caption: 'Double Bottom Reversal Chart Pattern Confirmed Above Resistance Neckline',
    title: 'Double Bottom Chart Pattern',
    sourceLabel: 'Wikipedia',
    sourcePageUrl: 'https://en.wikipedia.org/wiki/Double_top_and_double_bottom',
    category: 'charts',
    keywords: 'double bottom support resistance neckline reversal chart pattern',
    mime: 'image/jpeg',
    priority: 10,
  },
  {
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/6e/Bitcoin_RSI14_Divergence.png/500px-Bitcoin_RSI14_Divergence.png',
    caption: 'Relative Strength Index (RSI-14) Overbought/Oversold & Divergence Example',
    title: 'RSI-14 Indicator Divergence',
    sourceLabel: 'Wikipedia',
    sourcePageUrl: 'https://en.wikipedia.org/wiki/Relative_strength_index',
    category: 'charts',
    keywords: 'rsi indicator relative strength index divergence overbought oversold chart',
    mime: 'image/png',
    priority: 10,
  },
  {
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3c/Candlestick_Chart_in_MetaTrader_5.png/500px-Candlestick_Chart_in_MetaTrader_5.png',
    caption: 'Candlestick Chart Inside MetaTrader 5 Platform',
    title: 'Candlestick Chart in MetaTrader 5',
    sourceLabel: 'Wikimedia Commons',
    sourcePageUrl: 'https://en.wikipedia.org/wiki/Candlestick_chart',
    category: 'mt5',
    keywords: 'mt5 metatrader candlestick chart platform trading',
    mime: 'image/png',
    priority: 9,
  },
];

function getCuratedTradingFallbackImages(
  rawQuery: string,
  captionFallback: string,
  category: TradingTopicCategory,
  topicContext?: string
): ResolvedInlineImage[] {
  const hayQuery = `${rawQuery || ''} ${topicContext || ''}`.toLowerCase();
  const qTokens = hayQuery
    .split(/[^a-z0-9/]+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const scored: Array<{ score: number; item: ResolvedInlineImage }> = [];
  for (const entry of TRADING_VERIFIED_FALLBACK_DIAGRAMS) {
    const entryHay = `${entry.title} ${entry.caption} ${entry.keywords}`.toLowerCase();
    let score = entry.category === category ? entry.priority : 2;
    let matches = 0;
    for (const tok of qTokens) {
      if (entryHay.includes(tok)) {
        matches += 1;
        score += tok.length >= 5 ? 6 : 4;
      }
    }
    if (category === 'mt5' && /\b(?:mobile|android|phone|telefoni)\b/i.test(hayQuery) && entry.url.includes('/android/')) {
      score += 8;
    }
    if (category === 'mt5' && /\b(?:desktop|pc|laptop|computer|mudasobwa)\b/i.test(hayQuery) && entry.url.includes('/terminal/')) {
      score += 8;
    }
    if (matches === 0 && entry.category !== category) continue;
    if (score >= 10) {
      scored.push({
        score,
        item: {
          url: entry.url,
          previewUrl: entry.url,
          caption: captionFallback || entry.caption,
          sourceLabel: entry.sourceLabel,
          sourcePageUrl: entry.sourcePageUrl,
          title: entry.title,
          mime: entry.mime,
        },
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.item);
}

export function cleanMetadataText(raw: unknown): string {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[\d+\]/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Produces a concise 2-3 core-noun fallback query (e.g.
 * "Function Keys (F1 to F12) on computer keyboard" -> "computer keyboard").
 */
export function shortenQueryToCoreNouns(rawQuery: string): string {
  const withoutParens = String(rawQuery || '').replace(/\([^)]*\)/g, ' ');
  const tokens = withoutParens
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  if (tokens.length === 0) return '';
  if (tokens.includes('computer') && tokens.includes('keyboard')) {
    return 'computer keyboard';
  }
  if (tokens.includes('keyboard')) {
    const specific = tokens.filter((t) => t !== 'keyboard' && t !== 'key' && t !== 'keys');
    return specific.length > 0 ? `${specific[0]} keyboard` : 'computer keyboard';
  }
  if (tokens.includes('motherboard')) {
    const specific = tokens.filter((t) => t !== 'motherboard');
    return specific.length > 0 ? `${specific.slice(0, 2).join(' ')} motherboard` : 'motherboard';
  }
  return tokens.slice(0, 3).join(' ');
}

const NON_ENGLISH_QUERY_RE =
  /\b(?:kurdish|arabic|french|german|spanish|portuguese|italian|russian|chinese|japanese|korean|turkish|polish|dutch|persian|farsi|hindi|ukrainian|czech|swedish|hungarian|romanian|vietnamese|hebrew|greek|indonesian|kurd[iî]|arabi[sc]|deutsch|français|español)\b/i;

// Two-letter / regional language codes that do NOT collide with common English technical words
const UNAMBIGUOUS_LANG_CODES =
  'ku|ckb|kmr|ar|ru|de|fr|es|tr|pl|nl|fa|zh|ja|ko|uk|cs|sv|hu|ro|vi|he|el|bg|ka|hy|az|uz|kk|sq|sr|hr|sk|sl|lt|lv|et|fi|da|nn|nb|cy|eu|gl|bn|mr|ta|te|ur|th|ml|kn|gu|pa|si|ne|km|lo|my|mn|be|mk|bs|sh|ast|bar|zh-hans|zh-hant|pt-br|de-ch|fr-ca';

// Full set including short codes that could appear as English prepositions/acronyms mid-phrase;
// only matched strictly at the trailing end of filename stem or inside parentheses/brackets.
const ALL_LANG_CODES =
  `${UNAMBIGUOUS_LANG_CODES}|pt|it|id|hi|ca|is|no|la|af|sw|ga|eo|or|in|be`;

const MID_STEM_LANG_TAG_RE = new RegExp(
  `(?:^|[_\\-\\s(\\[])(?:${UNAMBIGUOUS_LANG_CODES})(?:$|[_\\-\\s)\\]])`,
  'i'
);

const TRAILING_STEM_LANG_TAG_RE = new RegExp(
  `(?:_|\\-|\\s|\\(|\\[)(${ALL_LANG_CODES})\\)?\\]?$`
);

const PAREN_LANG_TAG_RE = new RegExp(
  `[\\(\\[]\\s*(${ALL_LANG_CODES})\\s*[\\)\\]]`,
  'i'
);

const FOREIGN_LANGUAGE_CATEGORY_RE =
  /(?:^|[|_,\s])(?:ku|kurdish|arabic|russian|german|french|spanish|portuguese|italian|turkish|polish|dutch|persian|farsi|chinese|japanese|korean|hindi|ukrainian|czech|swedish|hungarian|romanian|vietnamese|hebrew|greek|indonesian|catalan|bulgarian|serbian|croatian|slovak|slovenian|finnish|danish|norwegian|basque|malayalam|bengali|tamil|telugu|urdu|thai|georgian|armenian)-language\b|\b(?:diagrams?|images?|illustrations?|charts?|drawings?|graphics?)\s+in\s+(?:kurdish|arabic|russian|german|french|spanish|portuguese|italian|turkish|polish|dutch|persian|farsi|chinese|japanese|korean|hindi|ukrainian|czech|swedish|hungarian|romanian|vietnamese|hebrew|greek|indonesian|catalan|bulgarian|serbian|croatian|slovak|slovenian|finnish|danish|norwegian)\b/i;

// Cyrillic, Arabic/Persian, Hebrew, CJK, Kana, Hangul, Devanagari, Thai, Georgian, Armenian, Indic, or >=3 Greek letters
const NON_LATIN_SCRIPT_RE =
  /[\u0400-\u04FF\u0600-\u06FF\u0750-\u077F\u0590-\u05FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\u0900-\u097F\u0E00-\u0E7F\u10A0-\u10FF\u0530-\u058F\u0980-\u0D7F]|[\u0370-\u03FF]{3,}/;

// Diacritics strongly indicative of Kurdish, Turkish, Polish, Czech, Slovak, Croatian, Hungarian, Romanian, Vietnamese diagram labels
const FOREIGN_DIACRITIC_RE =
  /[îûêşğıçłżźčšžćńśřěůőűăâđơưñÎÛÊŞĞİÇŁŻŹČŠŽĆŃŚŘĚŮŐŰĂÂĐƠƯÑ]/;

const OTHER_NON_ASCII_RE = /[^\x00-\x7F]/;

function extractFileStem(fileTitleOrUrl: string): string {
  const raw = String(fileTitleOrUrl || '').split('?')[0].split('#')[0];
  const lastSegment = raw.split('/').pop() || raw;
  return lastSegment
    .replace(/^File:/i, '')
    .replace(/^\d+px-/i, '')
    .replace(/(?:\.svg)?\.(?:png|jpe?g|webp|gif|svg)$/i, '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .trim();
}

function extractEnglishHtmlBlock(rawHtml: string): string {
  const html = String(rawHtml || '');
  if (!html) return '';
  const enMatch =
    html.match(/<div[^>]*\bclass="[^"]*\bdescription\b[^"]*\ben\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i) ||
    html.match(/<span[^>]*\blang="en"[^>]*>([\s\S]*?)<\/span>/i);
  if (enMatch?.[1]) {
    return cleanMetadataText(enMatch[1]);
  }
  return '';
}

export function evaluateCandidateLanguage(opts: {
  rawQuery: string;
  fileTitle?: string;
  url?: string;
  articleTitle?: string;
  entryCaption?: string;
  imageDescription?: string;
  rawImageDescription?: string;
  categories?: string;
}): {
  rejected: boolean;
  scoreDelta: number;
  hasEnglishTag: boolean;
  reason?: string;
} {
  const query = String(opts.rawQuery || '');
  if (NON_ENGLISH_QUERY_RE.test(query) || NON_LATIN_SCRIPT_RE.test(query)) {
    return { rejected: false, scoreDelta: 0, hasEnglishTag: false };
  }

  const fileRef = String(opts.fileTitle || opts.url || '');
  const stem = extractFileStem(fileRef);
  const stemLower = stem.toLowerCase();
  const categories = String(opts.categories || '');
  const articleTitle = String(opts.articleTitle || '');
  const entryCaption = String(opts.entryCaption || '');

  // If Commons ImageDescription is multilingual HTML, prefer the English block so other language translations don't cause false positives
  const enBlock = extractEnglishHtmlBlock(opts.rawImageDescription || '');
  const imageDesc = enBlock || String(opts.imageDescription || '');
  const isMultilingualDesc =
    Boolean(enBlock) ||
    /\b(?:english|deutsch|français|español|italiano|polski|kurd[iî]|русский|العربية)\s*:/i.test(imageDesc);

  const hasEnglishTag =
    /(?:^|[\s._(-])en(?:$|[\s._)-])|\benglish\b/i.test(stem) ||
    /\b(?:English-language|English language \(en\) as default|diagrams?\s+in\s+English)\b/i.test(categories);

  // 1. Filename / title non-English language tags (even if hasEnglishTag is false or true for explicit _ku/_ar/_de/etc.)
  if (PAREN_LANG_TAG_RE.test(stem) && !/(?:\(|\[\s*)en(?:\)|\])/i.test(stem)) {
    return { rejected: true, scoreDelta: -30, hasEnglishTag, reason: 'paren-lang-tag' };
  }
  if (MID_STEM_LANG_TAG_RE.test(stemLower)) {
    return { rejected: true, scoreDelta: -30, hasEnglishTag, reason: 'mid-stem-lang-tag' };
  }
  const trailingMatch = stemLower.match(TRAILING_STEM_LANG_TAG_RE);
  if (trailingMatch) {
    const rawOriginalTrailing = stem.slice(stem.length - trailingMatch[1].length);
    const prevWord = stemLower.slice(0, stemLower.length - trailingMatch[0].length);
    const isTechnicalAcronym =
      /^(?:IT|ID|NO|IS|OR|LA|BE|IN)$/.test(rawOriginalTrailing) ||
      /(?:plug|built|log|add|pci|usb|cpu|ram|non)$/.test(prevWord);
    if (!isTechnicalAcronym) {
      return { rejected: true, scoreDelta: -30, hasEnglishTag, reason: `trailing-lang-${trailingMatch[1]}` };
    }
  }

  // 2. Foreign-language diagram categories (skip secondary translation cats on explicitly English-default files like *_en.svg)
  if (!hasEnglishTag && FOREIGN_LANGUAGE_CATEGORY_RE.test(`${fileRef} ${categories}`)) {
    return { rejected: true, scoreDelta: -25, hasEnglishTag, reason: 'foreign-category' };
  }

  // 3. Non-Latin script in filename, article title, Wikipedia caption, or non-multilingual description
  const primaryText = `${stem} ${articleTitle} ${entryCaption}`;
  if (NON_LATIN_SCRIPT_RE.test(primaryText)) {
    return { rejected: true, scoreDelta: -30, hasEnglishTag, reason: 'non-latin-script' };
  }
  if (!isMultilingualDesc && !hasEnglishTag && NON_LATIN_SCRIPT_RE.test(imageDesc)) {
    return { rejected: true, scoreDelta: -25, hasEnglishTag, reason: 'non-latin-desc' };
  }

  // 4. Kurdish / Turkish / Slavic / Romanian / Spanish foreign diacritics
  if (FOREIGN_DIACRITIC_RE.test(primaryText)) {
    return { rejected: true, scoreDelta: -30, hasEnglishTag, reason: 'foreign-diacritic' };
  }
  if (!isMultilingualDesc && !hasEnglishTag && FOREIGN_DIACRITIC_RE.test(imageDesc)) {
    return { rejected: true, scoreDelta: -25, hasEnglishTag, reason: 'foreign-diacritic-desc' };
  }

  let scoreDelta = 0;
  if (hasEnglishTag) {
    scoreDelta += 10;
  } else if (!OTHER_NON_ASCII_RE.test(`${stem} ${entryCaption}`)) {
    scoreDelta += 4;
  } else {
    scoreDelta -= 8;
  }

  return { rejected: false, scoreDelta, hasEnglishTag };
}

const ANIMAL_QUERY_INTENT_RE =
  /\b(?:ruminant|rumen|abomasum|omasum|reticulum|cow|cows|cattle|bovine|bull|calf|sheep|ovine|goat|caprine|horse|equine|pig|swine|porcine|dog|canine|cat|feline|bird|avian|insect|earthworm|worm|fish|poultry|chicken|veterinary|livestock|herbivore|zoology)\b/i;

const HUMAN_MEDICAL_CONTEXT_RE =
  /\b(?:human|person|people|patient|clinical|medical|digestive\s+system|esophagus|stomach|intestine|colon|rectum|liver|pancreas|heart|lung|kidney|brain|neuron|skeleton|muscle|anatomy|physiology|peristalsis)\b/i;

const ANIMAL_MISMATCH_RE =
  /\b(?:ruminant|rumen|abomasum|omasum|reticulum|cattle|cow|cows|bovine|bos\s+taurus|ovine|sheep|goat|caprine|horse|equine|pig|swine|porcine|canine|feline|veterinary|livestock|earthworm|annelid|invertebrate|insect|avian|poultry)\b/i;

const JUNK_DOMAIN_RE =
  /\b(?:logo|logotype|icon|favicon|flag of|flags of|coat of arms|emblem|seal of|stamp|postage stamp|coin|numismatic|banknote|cartoon|caricature|meme|comic|comics|poster|book cover|album cover|dvd cover|newspaper|front page|screenshot|autograph|signature|portrait of|mugshot|gravestone)\b/i;

const TRADING_OFF_DOMAIN_RE =
  /\b(?:tank|tanks|artillery|cannon|cannons|military|army|navy|air\s*force|war|warfare|battle|weapon|weapons|missile|missiles|soldier|soldiers|infantry|troops|combat|statue|statues|sculpture|sculptures|monument|monuments|memorial|cathedral|church|mosque|temple|chapel|building|buildings|architecture|facade|palace|castle|fortress|ship|ships|battleship|aircraft|airplane|jet|helicopter|submarine|bridge|bridges)\b/i;

const TRADING_STRICT_CHART_SIGNAL_RE =
  /\b(?:candlestick|candle|candles|chart|charts|forex|fx|trading|metatrader|mt5|mt4|double\s*top|double\s*bottom|head\s*and\s*shoulders|rsi|macd|fibonacci|bollinger|moving\s*average|trendline|breakout|price\s*action|broker|leverage|margin|spread|pips?|lot\s*size|order\s*book|depth\s*of\s*market|stock\s*market|technical\s*analysis|ohlc|financial|bullish|bearish|divergence|retracement|timeframe|indicator|stop\s*loss|take\s*profit|doji|engulfing|pin\s*bar)\b/i;

export function evaluateCandidateContextRelevance(opts: {
  rawQuery: string;
  topicContext?: string;
  fileTitle?: string;
  articleTitle?: string;
  entryCaption?: string;
  imageDescription?: string;
  categories?: string;
}): {
  rejected: boolean;
  scoreDelta: number;
  queryMatches: number;
  reason?: string;
} {
  const queryAndContext = `${opts.rawQuery || ''} ${opts.topicContext || ''}`.trim();
  const fullHay = `${opts.articleTitle || ''} ${opts.fileTitle || ''} ${opts.entryCaption || ''} ${opts.imageDescription || ''} ${opts.categories || ''}`
    .replace(/[_-]+/g, ' ')
    .toLowerCase();
  const coreHay = `${opts.articleTitle || ''} ${opts.fileTitle || ''} ${opts.entryCaption || ''} ${opts.imageDescription || ''}`
    .replace(/[_-]+/g, ' ')
    .toLowerCase();

  const asksForAnimal = ANIMAL_QUERY_INTENT_RE.test(queryAndContext);
  const isHumanMedicalContext = !asksForAnimal && HUMAN_MEDICAL_CONTEXT_RE.test(queryAndContext);

  if (isHumanMedicalContext && ANIMAL_MISMATCH_RE.test(fullHay)) {
    return { rejected: true, scoreDelta: -40, queryMatches: 0, reason: 'animal-mismatch-in-human-context' };
  }

  if (!/\b(?:logo|icon|flag|coat|emblem|cartoon|comic|meme|poster|cover|stamp|coin|signature)\b/i.test(queryAndContext)) {
    if (JUNK_DOMAIN_RE.test(fullHay)) {
      return { rejected: true, scoreDelta: -30, queryMatches: 0, reason: 'junk-domain' };
    }
  }

  const tradingCat = detectTradingTopicCategory(opts.rawQuery, opts.topicContext || '');
  if (tradingCat) {
    if (!TRADING_OFF_DOMAIN_RE.test(queryAndContext) && TRADING_OFF_DOMAIN_RE.test(fullHay)) {
      return { rejected: true, scoreDelta: -60, queryMatches: 0, reason: 'trading-off-domain' };
    }
    if (!TRADING_STRICT_CHART_SIGNAL_RE.test(fullHay)) {
      return { rejected: true, scoreDelta: -40, queryMatches: 0, reason: 'trading-missing-domain-signal' };
    }
  }

  const qTokens = String(opts.rawQuery || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  const ctxTokens = String(opts.topicContext || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t) && !qTokens.includes(t));

  let queryMatches = 0;
  let scoreDelta = 0;

  for (const tok of qTokens) {
    const esc = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|[^a-z0-9])${esc}`, 'i');
    if (re.test(coreHay)) {
      queryMatches += 1;
      scoreDelta += 5;
    } else if (tok.length >= 5 && coreHay.includes(tok.slice(0, tok.length - 2))) {
      queryMatches += 1;
      scoreDelta += 3;
    }
  }

  if (qTokens.length > 0 && queryMatches === 0) {
    return { rejected: true, scoreDelta: -20, queryMatches: 0, reason: 'zero-query-token-overlap' };
  }

  let ctxMatches = 0;
  for (const ct of ctxTokens.slice(0, 6)) {
    if (fullHay.includes(ct)) {
      ctxMatches += 1;
      scoreDelta += 3;
    }
  }
  if (ctxMatches > 2) scoreDelta -= (ctxMatches - 2) * 1;

  if (isHumanMedicalContext && /\bhuman\b/i.test(fullHay)) scoreDelta += 5;
  if (asksForAnimal) {
    const animalTokens = qTokens.filter((t) => ANIMAL_QUERY_INTENT_RE.test(t));
    if (animalTokens.some((t) => fullHay.includes(t))) scoreDelta += 8;
    if (/\bhuman digestive\b/i.test(fullHay) && !/\bhuman\b/i.test(queryAndContext)) scoreDelta -= 6;
  }

  return { rejected: false, scoreDelta, queryMatches };
}

export function normalizeSearchQuery(rawQuery: string): {
  commonsQuery: string;
  shortQuery: string;
  wikiSearchQueries: string[];
  preferHardwarePhoto: boolean;
} {
  const cleaned = String(rawQuery || '')
    .replace(/[\[\]|<>`*_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
  const lower = cleaned.toLowerCase();

  if (/^(?:ram|memory)\s+slots?$/i.test(lower) || /^dimm(?:\s+(?:ram\s+)?slots?)?$/i.test(lower)) {
    return { commonsQuery: 'DIMM RAM slot motherboard', shortQuery: 'DIMM motherboard', wikiSearchQueries: ['DIMM', 'Random-access memory'], preferHardwarePhoto: true };
  }
  if (/^pci(?:e|\s*express)?\s*(?:expansion\s*)?slots?$/i.test(lower) || /^expansion\s+slots?$/i.test(lower)) {
    return { commonsQuery: 'PCI Express motherboard slot', shortQuery: 'PCI Express', wikiSearchQueries: ['PCI Express'], preferHardwarePhoto: true };
  }
  if (/^(?:storage|sata)\s*(?:connectors?|ports?|interfaces?)?$/i.test(lower)) {
    return { commonsQuery: 'SATA connectors motherboard', shortQuery: 'SATA motherboard', wikiSearchQueries: ['SATA', 'Serial ATA'], preferHardwarePhoto: true };
  }
  if (/^m\.2(?:\s+(?:slots?|connectors?|nvme))?$/i.test(lower)) {
    return { commonsQuery: 'M.2 slot motherboard', shortQuery: 'M.2 slot', wikiSearchQueries: ['M.2'], preferHardwarePhoto: true };
  }
  if (/^cpu(?:\s+socket)?(?:\s+motherboard)?$/i.test(lower)) {
    return { commonsQuery: 'CPU socket motherboard', shortQuery: 'CPU socket', wikiSearchQueries: ['CPU socket'], preferHardwarePhoto: true };
  }
  if (/^(?:computer\s+)?network(?:ing)?(?:\s+(?:architecture|topology|diagram|system|components))?$/i.test(lower)) {
    return { commonsQuery: 'Computer network topology', shortQuery: 'Computer network', wikiSearchQueries: ['Computer network', 'Network topology'], preferHardwarePhoto: false };
  }
  if (/\bosi\s+model\b/i.test(lower)) {
    return { commonsQuery: cleaned, shortQuery: 'OSI model', wikiSearchQueries: ['OSI model', 'Computer network', 'Network topology'], preferHardwarePhoto: false };
  }
  if (/^(?:relational\s+)?database(?:\s+(?:architecture|system|design|management|diagram|schema|model))?$/i.test(lower)) {
    return { commonsQuery: 'Relational database architecture', shortQuery: 'Database schema', wikiSearchQueries: ['Database', 'Database schema'], preferHardwarePhoto: false };
  }
  if (/\ber\s+diagram\b|\bentity[- ]relationship\b/i.test(lower)) {
    return { commonsQuery: cleaned, shortQuery: 'Entity relationship model', wikiSearchQueries: ['Entity–relationship model', 'Database'], preferHardwarePhoto: false };
  }
  if (/^(?:human\s+)?digestive\s+system(?:\s+(?:diagram|anatomy|parts|organs))?$/i.test(lower)) {
    return { commonsQuery: 'Human digestive system', shortQuery: 'Digestive system', wikiSearchQueries: ['Human digestive system'], preferHardwarePhoto: false };
  }
  if (/^computer\s+hardware(?:\s+(?:components|parts|diagram|architecture))?$/i.test(lower)) {
    return { commonsQuery: 'Computer hardware components', shortQuery: 'Computer hardware', wikiSearchQueries: ['Computer hardware', 'Motherboard'], preferHardwarePhoto: false };
  }

  const shortQuery = shortenQueryToCoreNouns(cleaned);
  const preferHardwarePhoto = /\b(?:slot|slots|socket|connector|connectors|port|ports|header|dimm|pcie|pci\s*express|sata|m\.2|keyboard|keypad)\b/i.test(cleaned)
    && !/\bmotherboard\b/i.test(cleaned);

  const sigTokens = cleaned
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  const twoWordPrefix = sigTokens.length >= 2 ? sigTokens.slice(0, 2).join(' ') : '';
  const genericSingleBlacklist = new Set(['human', 'animal', 'anatomy', 'layers', 'network', 'networking', 'database', 'computer', 'architecture', 'biology', 'system', 'model']);
  const coreTokens = sigTokens
    .filter((t) => t.length >= 4 && !genericSingleBlacklist.has(t))
    .sort((a, b) => b.length - a.length);

  const wikiSearchQueries = Array.from(
    new Set([cleaned, shortQuery, twoWordPrefix, ...coreTokens].map((s) => s.trim()).filter((s) => s.length >= 2))
  ).slice(0, 4);

  return {
    commonsQuery: cleaned,
    shortQuery,
    wikiSearchQueries,
    preferHardwarePhoto,
  };
}

function getNormalizedCacheKey(rawQuery: string, topicContext?: string): string {
  const base = normalizeSearchQuery(rawQuery).commonsQuery.toLowerCase();
  if (!base) return '';
  const ctx = String(topicContext || '').trim().toLowerCase();
  if (!ctx) return base;
  const domainTag = ANIMAL_QUERY_INTENT_RE.test(ctx)
    ? 'animal'
    : HUMAN_MEDICAL_CONTEXT_RE.test(ctx)
      ? 'human'
      : ctx.split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !STOP_WORDS.has(t)).slice(0, 2).join('_');
  return domainTag ? `${base}::${domainTag}` : base;
}

function loadStorageCache(): Record<string, CachedEntry> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveStorageCache(key: string, entry: CachedEntry): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const current = loadStorageCache();
    const now = Date.now();
    const freshEntries = Object.entries(current).filter(
      ([k, val]) => k !== key && val && typeof val.expiresAt === 'number' && val.expiresAt > now && Array.isArray(val.candidates)
    );
    freshEntries.push([key, entry]);
    const trimmed = freshEntries.slice(-STORAGE_CACHE_MAX);
    window.localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(Object.fromEntries(trimmed)));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function getCachedCandidates(cacheKey: string): ResolvedInlineImage[] | null {
  const now = Date.now();
  const mem = memoryCache.get(cacheKey);
  if (mem && mem.expiresAt > now) {
    return mem.candidates;
  }
  const disk = loadStorageCache()[cacheKey];
  if (disk && disk.expiresAt > now && Array.isArray(disk.candidates)) {
    const safe = disk.candidates.filter((c) => c && isSafeInlineImageUrl(c.url));
    if (safe.length > 0) {
      memoryCache.set(cacheKey, { expiresAt: disk.expiresAt, candidates: safe });
      return safe;
    }
  }
  return null;
}

export function getCachedInlineImagesSync(rawQuery: string, rawCaption?: string, topicContext?: string): ResolvedInlineImage[] | null {
  const cacheKey = getNormalizedCacheKey(rawQuery, topicContext);
  if (!cacheKey) return null;
  const cached = getCachedCandidates(cacheKey);
  if (!cached || cached.length === 0) return null;
  return cached.map((item) => ({
    ...item,
    caption: rawCaption?.trim() || item.caption,
  }));
}

function setCachedCandidates(cacheKey: string, candidates: ResolvedInlineImage[]): void {
  if (candidates.length === 0) return;
  const entry: CachedEntry = {
    expiresAt: Date.now() + CACHE_TTL_MS,
    candidates,
  };
  if (memoryCache.size >= MEMORY_CACHE_MAX) {
    const oldest = memoryCache.keys().next().value;
    if (oldest) memoryCache.delete(oldest);
  }
  memoryCache.set(cacheKey, entry);
  saveStorageCache(cacheKey, entry);
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number, signal?: AbortSignal): Promise<any | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const onAbort = () => controller?.abort();
  if (signal && controller) {
    if (signal.aborted) return null;
    signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const fetchOpts: RequestInit = typeof window === 'undefined'
      ? { signal: controller?.signal, headers: { 'User-Agent': 'IziAI-App/1.0 (https://izi.ai; educational visual answers)' } }
      : { signal: controller?.signal };
    const res = await fetch(url, fetchOpts);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && controller) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

async function searchWikimediaCommons(
  searchQuery: string,
  captionFallback: string,
  preferHardwarePhoto: boolean,
  signal?: AbortSignal,
  topicContext?: string,
  primaryQuery?: string
): Promise<{ items: Array<ResolvedInlineImage & { score: number }>; throttled: boolean }> {
  if (!searchQuery || searchQuery.trim().length < 2) return { items: [], throttled: false };
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=6` +
    `&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=640&format=json&origin=*` +
    `&gsrsearch=${encodeURIComponent(searchQuery)}`;

  const data = await fetchJsonWithTimeout(url, 4500, signal);
  if (!data) return { items: [], throttled: true };
  if (data.error) {
    const code = String(data.error?.code || '');
    return { items: [], throttled: /too-busy|ratelimit|maxlag/i.test(code) };
  }
  if (!data.query?.pages) return { items: [], throttled: false };

  const pages = Object.values(data.query.pages) as any[];
  const tokens = (primaryQuery || searchQuery)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  const scored: Array<ResolvedInlineImage & { score: number }> = [];

  for (const page of pages) {
    const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
    if (!info) continue;

    const fileTitle = String(page?.title || '');
    if (!fileTitle || DISALLOWED_FILE_TITLE_RE.test(fileTitle)) continue;

    // Skip raw SVGs and unstable/non-raster formats on Commons; prefer sized JPG/PNG/WebP thumbnails.
    const mime = String(info?.mime || '').toLowerCase();
    if (!ALLOWED_RASTER_MIMES.has(mime)) continue;

    const rawW = Number(info?.thumbwidth || info?.width || 0);
    const rawH = Number(info?.thumbheight || info?.height || 0);
    if (rawW > 0 && rawH > 0) {
      if (rawW < 120 || rawH < 120) continue;
      const ratio = Math.max(rawW / rawH, rawH / rawW);
      if (ratio > 5.0) continue;
    }

    const thumbUrl = String(info?.thumburl || '').replace(/^http:\/\//i, 'https://');
    const origUrl = String(info?.url || '').replace(/^http:\/\//i, 'https://');
    const displayUrl = isSafeWikimediaUrl(thumbUrl) ? thumbUrl : origUrl;
    const previewUrl = isSafeWikimediaUrl(thumbUrl) ? thumbUrl : origUrl;

    if (!isSafeWikimediaUrl(displayUrl)) continue;

    const rawImageDesc = String(info?.extmetadata?.ImageDescription?.value || '');
    const metaDesc = extractEnglishHtmlBlock(rawImageDesc) || cleanMetadataText(rawImageDesc);
    const metaObj = cleanMetadataText(info?.extmetadata?.ObjectName?.value);
    const metaCats = cleanMetadataText(info?.extmetadata?.Categories?.value);

    const langEval = evaluateCandidateLanguage({
      rawQuery: primaryQuery || searchQuery,
      fileTitle,
      url: displayUrl,
      articleTitle: metaObj,
      imageDescription: metaDesc,
      rawImageDescription: rawImageDesc,
      categories: metaCats,
    });
    if (langEval.rejected) continue;

    const cleanTitle = fileTitle.replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
    const ctxEval = evaluateCandidateContextRelevance({
      rawQuery: primaryQuery || searchQuery,
      topicContext,
      fileTitle: cleanTitle,
      articleTitle: metaObj,
      imageDescription: metaDesc,
      categories: metaCats,
    });
    if (ctxEval.rejected) continue;

    const hay = `${cleanTitle} ${metaObj} ${metaDesc}`.toLowerCase();
    let score = langEval.scoreDelta + ctxEval.scoreDelta;
    if (preferHardwarePhoto) {
      if (/\b(?:slots?|socket|connectors?|ports?|motherboard|keyboard|keypad|qwerty)\b/.test(hay)) score += 5;
      if (mime === 'image/jpeg' || mime === 'image/png') score += 3;
    } else if (PREFERRED_VISUAL_HINT_RE.test(hay)) {
      score += 4;
    }
    if (/\b(?:19\d\d|18\d\d|museum|vintage|antique|logo|coat_of_arms)\b/i.test(hay)) score -= 6;

    if (score < 8) continue;

    const descriptionUrl = String(info?.descriptionurl || '').replace(/^http:\/\//i, 'https://');
    const sourcePageUrl = /^https:\/\/commons\.wikimedia\.org\//i.test(descriptionUrl)
      ? descriptionUrl
      : `https://commons.wikimedia.org/wiki/${encodeURIComponent(fileTitle.replace(/ /g, '_'))}`;

    scored.push({
      score,
      url: displayUrl,
      previewUrl: isSafeWikimediaUrl(previewUrl) ? previewUrl : displayUrl,
      caption: captionFallback || metaObj || cleanTitle.slice(0, 90),
      sourceLabel: 'Wikimedia Commons',
      sourcePageUrl,
      title: metaObj || cleanTitle.slice(0, 80),
      mime,
    });
  }

  return {
    items: scored.sort((a, b) => b.score - a.score),
    throttled: false,
  };
}

/**
 * Fallback to Wikipedia PageImages Search API (always returns HTTP 200 JSON, never blind 404).
 */
async function searchWikipediaPageImages(
  searchQueries: string[],
  captionFallback: string,
  signal?: AbortSignal,
  topicContext?: string,
  primaryQuery?: string
): Promise<ResolvedInlineImage[]> {
  const scoredResults: Array<ResolvedInlineImage & { score: number }> = [];
  const seenUrls = new Set<string>();
  const refQuery = primaryQuery || searchQueries[0] || '';

  for (const q of searchQueries.slice(0, 2)) {
    if (!q || q.length < 2 || signal?.aborted) continue;
    const url =
      `https://en.wikipedia.org/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(q)}&gsrlimit=5&prop=pageimages` +
      `&piprop=thumbnail&pithumbsize=640&format=json&origin=*`;
    const data = await fetchJsonWithTimeout(url, 4000, signal);
    const pages = Object.values(data?.query?.pages || {}) as any[];
    pages.sort((a, b) => Number(a?.index ?? 99) - Number(b?.index ?? 99));

    const qLower = q.toLowerCase();

    for (const p of pages) {
      const title = String(p?.title || '').trim();
      const thumbUrl = String(p?.thumbnail?.source || '').replace(/^http:\/\//i, 'https://');
      if (!title || !thumbUrl) continue;
      if (DISALLOWED_FILE_TITLE_RE.test(title) || DISALLOWED_FILE_TITLE_RE.test(thumbUrl)) continue;
      if (!isSafeWikimediaUrl(thumbUrl) || /\.gif(?:$|\?)/i.test(thumbUrl)) continue;
      if (seenUrls.has(thumbUrl)) continue;

      const langEval = evaluateCandidateLanguage({
        rawQuery: refQuery,
        url: thumbUrl,
        articleTitle: title,
      });
      if (langEval.rejected) continue;

      const ctxEval = evaluateCandidateContextRelevance({
        rawQuery: refQuery,
        topicContext,
        fileTitle: thumbUrl.split('/').pop() || '',
        articleTitle: title,
      });
      if (ctxEval.rejected) continue;

      const titleLower = title.toLowerCase();
      const fileLower = thumbUrl.toLowerCase();
      let score = langEval.scoreDelta + ctxEval.scoreDelta;
      if (titleLower === qLower || titleLower.includes(qLower)) score += 6;
      if (/\b(?:encryption|cryptographic|hmac|cipher|booth|imdb|disambiguation)\b/i.test(titleLower) && !qLower.includes('crypt')) {
        score -= 6;
      }
      if (PREFERRED_VISUAL_HINT_RE.test(`${titleLower} ${fileLower}`)) score += 2;
      if (score < 7) continue;

      seenUrls.add(thumbUrl);
      scoredResults.push({
        score,
        url: thumbUrl,
        previewUrl: thumbUrl,
        caption: captionFallback || title,
        sourceLabel: 'Wikipedia',
        sourcePageUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
        title,
        mime: /\.png(?:$|\?)/i.test(thumbUrl) ? 'image/png' : 'image/jpeg',
      });
    }

    if (scoredResults.length >= 3) break;
  }

  return scoredResults
    .sort((a, b) => b.score - a.score)
    .map(({ score: _s, ...clean }) => clean);
}

async function searchServerProxy(
  searchQuery: string,
  captionFallback: string,
  topicContext?: string
): Promise<ResolvedInlineImage[]> {
  if (typeof window === 'undefined' || !searchQuery || searchQuery.trim().length < 2) return [];
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 3800) : null;
  try {
    const endpoint = resolveApiEndpoint('/api/images/search');
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        queries: [{ query: searchQuery, topicContext: topicContext || undefined }],
        topicContext: topicContext || undefined,
        maxImages: 6,
        allCandidates: true,
      }),
      signal: controller?.signal,
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !ct.includes('application/json')) return [];
    const data = await res.json();
    const raw = Array.isArray(data?.images) ? data.images : [];
    const mapped: ResolvedInlineImage[] = [];
    for (const item of raw) {
      const url = String(item?.url || '').replace(/^http:\/\//i, 'https://');
      const previewUrl = String(item?.previewUrl || url).replace(/^http:\/\//i, 'https://');
      if (!isSafeInlineImageUrl(url)) continue;
      mapped.push({
        url,
        previewUrl: isSafeInlineImageUrl(previewUrl) ? previewUrl : url,
        caption: captionFallback || String(item?.caption || item?.title || ''),
        sourceLabel: (item?.sourceLabel as InlineImageSourceLabel) || 'Wikipedia',
        sourcePageUrl: String(item?.sourcePageUrl || ''),
        title: String(item?.title || searchQuery),
        mime: /\.png(?:$|\?)/i.test(url) ? 'image/png' : 'image/jpeg',
      });
    }
    return mapped;
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function searchOpenverseImages(
  query: string,
  topicContext?: string,
  signal?: AbortSignal
): Promise<ResolvedInlineImage[]> {
  try {
    const cleanQ = query.trim().slice(0, 80);
    if (!cleanQ || cleanQ.length < 2) return [];
    const url = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(cleanQ)}&page_size=10`;
    const data = await fetchJsonWithTimeout(url, 3000, signal);
    const results = Array.isArray(data?.results) ? data.results : [];
    const picked: ResolvedInlineImage[] = [];

    for (const r of results) {
      const imgUrl = String(r?.thumbnail || r?.url || '').replace(/^http:\/\//i, 'https://');
      const previewUrl = String(r?.url || imgUrl).replace(/^http:\/\//i, 'https://');
      if (!imgUrl || !isSafeInlineImageUrl(imgUrl)) continue;

      const title = String(r?.title || '').trim();
      const langEval = evaluateCandidateLanguage({
        rawQuery: query,
        url: imgUrl,
        articleTitle: title,
        fileTitle: title,
      });
      if (langEval.rejected) continue;

      const ctxEval = evaluateCandidateContextRelevance({
        rawQuery: query,
        topicContext,
        fileTitle: title,
        articleTitle: title,
      });
      if (ctxEval.rejected) continue;

      picked.push({
        url: imgUrl,
        previewUrl,
        caption: title || query,
        sourceLabel: 'Openverse',
        sourcePageUrl: String(r?.foreign_landing_url || r?.url || ''),
        title: title || query,
        mime: 'image/jpeg',
      });
      if (picked.length >= 4) break;
    }
    return picked;
  } catch {
    return [];
  }
}

/**
 * Browser-safe direct Wikipedia lookup using action=opensearch + prop=pageimages + rest_v1/page/media-list.
 * Avoids Wikimedia CirrusSearch (generator=search) browser UA throttling in Chrome preview & Android WebView.
 */
async function searchWikipediaOpensearchAndMedia(
  searchQueries: string[],
  captionFallback: string,
  primaryQuery: string,
  topicContext?: string
): Promise<ResolvedInlineImage[]> {
  const scored: Array<ResolvedInlineImage & { score: number }> = [];
  const seenUrls = new Set<string>();
  const matchedTitles: string[] = [];
  const seenTitles = new Set<string>();

  for (const q of searchQueries.slice(0, 4)) {
    if (!q || q.length < 2) continue;
    const osUrl =
      `https://en.wikipedia.org/w/api.php?action=opensearch&format=json&origin=*&limit=4&namespace=0` +
      `&search=${encodeURIComponent(q)}`;
    const osData = await fetchJsonWithTimeout(osUrl, 3600);
    const titles: string[] = Array.isArray(osData?.[1]) ? osData[1].slice(0, 4) : [];
    const qTokens = q.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
    for (const t of titles) {
      const cleanT = String(t || '').trim();
      if (!cleanT || /disambiguation/i.test(cleanT) || seenTitles.has(cleanT)) continue;
      if (qTokens.length > 0) {
        const tWords = cleanT.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        const matches = qTokens.some((tok) =>
          tWords.some((w) => w === tok || (tok.length >= 4 && w.startsWith(tok)))
        );
        if (!matches) continue;
      }
      seenTitles.add(cleanT);
      matchedTitles.push(cleanT);
    }
    if (matchedTitles.length >= 4) break;
  }

  if (matchedTitles.length === 0) return [];

  const scoreWikiEntry = (opts: {
    articleTitle: string;
    fileTitle: string;
    url: string;
    entryCaption: string;
  }): number | null => {
    const langEval = evaluateCandidateLanguage({
      rawQuery: primaryQuery,
      fileTitle: opts.fileTitle || opts.url,
      url: opts.url,
      articleTitle: opts.articleTitle,
      entryCaption: opts.entryCaption,
    });
    if (langEval.rejected) return null;

    const ctxEval = evaluateCandidateContextRelevance({
      rawQuery: primaryQuery,
      topicContext,
      fileTitle: opts.fileTitle || opts.url.split('/').pop() || '',
      articleTitle: opts.articleTitle,
      entryCaption: opts.entryCaption,
    });
    if (ctxEval.rejected) return null;

    const hay = `${opts.articleTitle} ${opts.fileTitle} ${opts.entryCaption}`.toLowerCase();
    let score = langEval.scoreDelta + ctxEval.scoreDelta;
    if (PREFERRED_VISUAL_HINT_RE.test(hay)) score += 4;
    if (/\.svg/i.test(opts.fileTitle || opts.url)) score += 3;
    if (/\b(?:19\d\d|18\d\d|vintage|museum|antique)\b/i.test(hay)) score -= 4;
    return score >= 8 ? score : null;
  };

  // Batch pageimages lookup for matched article titles
  const titlesParam = matchedTitles.slice(0, 4).join('|');
  const piUrl =
    `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titlesParam)}` +
    `&prop=pageimages&piprop=thumbnail&pithumbsize=640&format=json&origin=*`;
  const piData = await fetchJsonWithTimeout(piUrl, 3600);
  const piPages = Object.values(piData?.query?.pages || {}) as any[];
  for (const p of piPages) {
    const title = String(p?.title || '').trim();
    const thumbUrl = String(p?.thumbnail?.source || '').replace(/^http:\/\//i, 'https://');
    if (!title || !thumbUrl) continue;
    if (DISALLOWED_FILE_TITLE_RE.test(title) || DISALLOWED_FILE_TITLE_RE.test(thumbUrl)) continue;
    if (!isSafeWikimediaUrl(thumbUrl) || /\.gif(?:$|\?)/i.test(thumbUrl) || seenUrls.has(thumbUrl)) continue;
    const score = scoreWikiEntry({
      articleTitle: title,
      fileTitle: '',
      url: thumbUrl,
      entryCaption: '',
    });
    if (score === null) continue;
    seenUrls.add(thumbUrl);
    scored.push({
      score: score + 2,
      url: thumbUrl,
      previewUrl: thumbUrl,
      caption: captionFallback || title,
      sourceLabel: 'Wikipedia',
      sourcePageUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
      title,
      mime: /\.png(?:$|\?)/i.test(thumbUrl) ? 'image/png' : 'image/jpeg',
    });
  }

  // Grab diagrams/media from top 2 matched English Wikipedia articles' REST media-list
  for (const topTitle of matchedTitles.slice(0, 2)) {
    const mediaUrl = `https://en.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(topTitle.replace(/ /g, '_'))}`;
    const mediaData = await fetchJsonWithTimeout(mediaUrl, 3600);
    const items: any[] = Array.isArray(mediaData?.items) ? mediaData.items : [];
    for (const entry of items) {
      if (entry?.type !== 'image' || !Array.isArray(entry?.srcset) || entry.srcset.length === 0) continue;
      const fileTitle = String(entry.title || '');
      if (!fileTitle || DISALLOWED_FILE_TITLE_RE.test(fileTitle) || /\.gif$/i.test(fileTitle)) continue;
      const srcsetSorted = [...entry.srcset]
        .map((s: any) => ({
          src: String(s?.src || '').startsWith('//') ? `https:${s.src}` : String(s?.src || ''),
          scale: parseFloat(String(s?.scale || '1').replace(/[^0-9.]/g, '')) || 1,
        }))
        .filter((s) => isSafeWikimediaUrl(s.src) && !/\.gif(?:$|\?)/i.test(s.src))
        .sort((a, b) => a.scale - b.scale);
      if (srcsetSorted.length === 0) continue;
      const thumbUrl = srcsetSorted[Math.min(1, srcsetSorted.length - 1)].src;
      const previewUrl = srcsetSorted[srcsetSorted.length - 1].src;
      if (seenUrls.has(thumbUrl)) continue;
      const entryCaption = cleanMetadataText(entry?.caption?.text);
      const score = scoreWikiEntry({
        articleTitle: topTitle,
        fileTitle,
        url: thumbUrl,
        entryCaption,
      });
      if (score === null) continue;
      seenUrls.add(thumbUrl);
      scored.push({
        score,
        url: thumbUrl,
        previewUrl,
        caption: captionFallback || entryCaption || topTitle,
        sourceLabel: 'Wikipedia',
        sourcePageUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(topTitle.replace(/\s+/g, '_'))}`,
        title: topTitle,
        mime: /\.png(?:$|\?)/i.test(thumbUrl) ? 'image/png' : 'image/jpeg',
      });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ score: _s, ...clean }) => clean);
}

export async function fetchInlineImageCandidates(
  rawQuery: string,
  rawCaption?: string,
  signal?: AbortSignal,
  topicContext?: string
): Promise<ResolvedInlineImage[]> {
  if (signal?.aborted) return [];
  const normalized = normalizeSearchQuery(rawQuery);
  if (!normalized.commonsQuery || normalized.commonsQuery.length < 2) return [];

  const cacheKey = getNormalizedCacheKey(rawQuery, topicContext);
  const cached = getCachedCandidates(cacheKey);
  if (cached && cached.length > 0) {
    console.info('[InlineIMG] cache hit:', { query: rawQuery, count: cached.length, url: cached[0].url });
    return cached.map((item) => ({
      ...item,
      caption: rawCaption?.trim() || item.caption,
    }));
  }

  const existingInflight = inflightRequests.get(cacheKey);
  if (existingInflight) {
    const list = await existingInflight;
    if (signal?.aborted) return [];
    return list.map((item) => ({
      ...item,
      caption: rawCaption?.trim() || item.caption,
    }));
  }

  // IMPORTANT: Shared task must NOT take caller AbortSignal so React StrictMode double-mount cleanup never cancels an active fetch.
  const task = (async (): Promise<ResolvedInlineImage[]> => {
    const combined: ResolvedInlineImage[] = [];
    const seen = new Set<string>();

    const pushUnique = (items: ResolvedInlineImage[]) => {
      for (const item of items) {
        if (!seen.has(item.url) && isSafeInlineImageUrl(item.url)) {
          seen.add(item.url);
          combined.push(item);
        }
      }
    };

    const tradingCategory = detectTradingTopicCategory(normalized.commonsQuery, topicContext);

    // 1. In browser/APK, prefer Express /api/images/search proxy (uses compliant server User-Agent + multi-source Trading/MT5/Broker registry)
    if (typeof window !== 'undefined') {
      const proxyHits = await searchServerProxy(normalized.commonsQuery, rawCaption || '', topicContext);
      pushUnique(proxyHits);
    }

    // 2. Client-side verified Trading/MT5/Rally Trade fallback (guarantees diagrams on Android APK & Electron PC when /api/images/search is unavailable)
    if (tradingCategory && combined.length < 4) {
      const curatedFallback = getCuratedTradingFallbackImages(
        normalized.commonsQuery,
        rawCaption || '',
        tradingCategory,
        topicContext
      );
      pushUnique(curatedFallback);
    }

    // Stop redundant Wikipedia/Commons/Openverse browser fetches once verified trading diagrams are already loaded
    const skipExtraBrowserFetches = Boolean(tradingCategory && combined.length >= 3);

    // 3. Direct browser-safe English Wikipedia OpenSearch + PageImages + Media-List (works identically on Web, Electron PC, and Android APK)
    if (!skipExtraBrowserFetches && combined.length < 6) {
      const opensearchHits = await searchWikipediaOpensearchAndMedia(
        normalized.wikiSearchQueries,
        rawCaption || '',
        normalized.commonsQuery,
        topicContext
      );
      pushUnique(opensearchHits);
    }

    // 3. Fallback Wikimedia Commons API (iiurlwidth=640) strictly filtered for English / language-neutral & domain context
    let primaryCommonsThrottled = false;
    if (!skipExtraBrowserFetches && combined.length < 6) {
      const primaryCommons = await searchWikimediaCommons(
        normalized.commonsQuery,
        rawCaption || '',
        normalized.preferHardwarePhoto,
        undefined,
        topicContext,
        normalized.commonsQuery
      );
      primaryCommonsThrottled = primaryCommons.throttled;
      pushUnique(primaryCommons.items.map(({ score: _s, ...clean }) => clean));
    }

    // 4. Shorten query to 2-3 core nouns or top specific noun on Commons if still fewer than 6 candidates and not throttled
    if (!skipExtraBrowserFetches && combined.length < 6 && !primaryCommonsThrottled) {
      const fallbackCommonsQueries = Array.from(
        new Set([normalized.shortQuery, ...normalized.wikiSearchQueries].map((q) => q.trim()))
      ).filter((q) => q.length >= 2 && q.toLowerCase() !== normalized.commonsQuery.toLowerCase());
      for (const fq of fallbackCommonsQueries.slice(0, 2)) {
        const shortCommons = await searchWikimediaCommons(
          fq,
          rawCaption || '',
          normalized.preferHardwarePhoto,
          undefined,
          topicContext,
          normalized.commonsQuery
        );
        pushUnique(shortCommons.items.map(({ score: _s, ...clean }) => clean));
        if (shortCommons.throttled || combined.length >= 6) break;
      }
    }

    // 5. Fallback Wikipedia generator=search PageImages
    if (!skipExtraBrowserFetches && combined.length < 6) {
      const wikiHits = await searchWikipediaPageImages(
        normalized.wikiSearchQueries,
        rawCaption || '',
        undefined,
        topicContext,
        normalized.commonsQuery
      );
      pushUnique(wikiHits);
    }

    // 6. Extra source: Openverse API for real-world photos & technology/product images (gracefully skipped if it times out or rate-limits)
    if (!skipExtraBrowserFetches && !tradingCategory && combined.length < 6) {
      const ovHits = await searchOpenverseImages(normalized.commonsQuery, topicContext);
      pushUnique(ovHits);
    }

    if (combined.length > 0) {
      setCachedCandidates(cacheKey, combined.slice(0, 6));
      console.info('[InlineIMG] resolved:', {
        query: rawQuery,
        topicContext: topicContext || undefined,
        count: combined.length,
        source: combined[0].sourceLabel,
        url: combined[0].url,
      });
    } else {
      console.warn('[InlineIMG] failed to resolve any image:', {
        query: rawQuery,
        normalized: normalized.commonsQuery,
        shortQuery: normalized.shortQuery,
        topicContext: topicContext || undefined,
      });
    }
    return combined.slice(0, 6);
  })();

  inflightRequests.set(cacheKey, task);
  try {
    const list = await task;
    if (signal?.aborted) return [];
    return list.map((item) => ({
      ...item,
      caption: rawCaption?.trim() || item.caption,
    }));
  } finally {
    inflightRequests.delete(cacheKey);
  }
}

export async function resolveInlineImage(
  query: string,
  caption?: string,
  options?: { excludedUrls?: Set<string>; signal?: AbortSignal; topicContext?: string }
): Promise<ResolvedInlineImage | null> {
  const candidates = await fetchInlineImageCandidates(query, caption, options?.signal, options?.topicContext);
  if (candidates.length === 0) return null;

  const excluded = options?.excludedUrls;
  for (const cand of candidates) {
    if (excluded && excluded.has(cand.url)) continue;
    if (excluded) excluded.add(cand.url);
    return cand;
  }
  return null;
}

export function parseInlineImgTitle(rawTitle?: string): {
  idx: number;
  query: string;
  caption: string;
} | null {
  if (!rawTitle || !rawTitle.startsWith(INLINE_IMG_TITLE_PREFIX)) return null;
  const payload = rawTitle.slice(INLINE_IMG_TITLE_PREFIX.length);
  const parts = payload.split('|');
  const idx = Number.parseInt(parts[0] || '0', 10) || 0;
  try {
    const query = decodeURIComponent(parts[1] || '').trim();
    const caption = decodeURIComponent(parts[2] || '').trim();
    if (!query) return null;
    return { idx, query, caption };
  } catch {
    return null;
  }
}

export function extractInlineImageMarkers(markdown: string): InlineImageMarker[] {
  const text = String(markdown || '');
  if (!text) return [];
  const markers: InlineImageMarker[] = [];
  const lines = text.split('\n');
  let inCodeFence = false;
  let idx = 0;

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    const lineNoInlineCode = line.replace(/`[^`]*`/g, '');
    const re = /\[\[IMG:\s*((?:(?!\]\])[^\n])+?)\s*\]\]|\[IMG:\s*([^\]\n]+?)\s*\]/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(lineNoInlineCode)) !== null) {
      const inner = (m[1] ?? m[2] ?? '').trim();
      const pipeIdx = inner.indexOf('|');
      const query = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
      const caption = (pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : '').trim();
      if (query.length >= 2) {
        markers.push({ rawMarker: m[0], query, caption, index: idx++ });
      }
    }
  }
  return markers;
}

/**
 * Rewrites finalized `[[IMG: query | caption]]` (or `[IMG: query | caption]`) markers outside
 * fenced/inline code into Markdown image tokens. Incomplete `[[IMG:...` without closing `]]`
 * is hidden until closed.
 */
export function preprocessInlineImageMarkdown(markdown: string): string {
  const text = String(markdown || '');
  if (!text) return text;
  if (!/\[{1,2}IMG:/i.test(text)) return text;

  const lines = text.split('\n');
  const outLines: string[] = [];
  let inCodeFence = false;
  let idx = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inCodeFence = !inCodeFence;
      outLines.push(line);
      continue;
    }
    if (inCodeFence) {
      outLines.push(line);
      continue;
    }

    // Preserve inline `...` code spans verbatim while processing [[IMG:...]] outside them
    const codeSpans: string[] = [];
    const maskedLine = line.replace(/`[^`\n]+`/g, (span) => {
      const token = `\u0000IC_${codeSpans.length}\u0000`;
      codeSpans.push(span);
      return token;
    });

    // Hide any unclosed [[IMG:... or [IMG:... partial marker during streaming until closed
    const withoutPartial = maskedLine
      .replace(/\[\[IMG:(?:(?!\]\]).)*$/i, '')
      .replace(/(?:^|\s)\[IMG:[^\]]*$/i, '');

    const replaced = withoutPartial.replace(
      /(?:\*{1,2})?(?:\[\[IMG:\s*((?:(?!\]\])[^\n])+?)\s*\]\]|\[IMG:\s*([^\]\n]+?)\s*\])(?:\*{1,2})?/gi,
      (_match, doubleInner?: string, singleInner?: string) => {
        const inner = (doubleInner ?? singleInner ?? '').trim();
        const pipeIdx = inner.indexOf('|');
        const query = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim().slice(0, 100);
        const caption = (pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : '').trim().slice(0, 140);
        if (query.length < 2) return '';
        const safeAlt = (caption || query).replace(/[\[\]\r\n"]+/g, ' ').replace(/\s+/g, ' ').trim();
        const titlePayload = `${INLINE_IMG_TITLE_PREFIX}${idx++}|${encodeURIComponent(query)}|${encodeURIComponent(caption)}`;
        return `\n\n![${safeAlt}](${INLINE_IMG_PLACEHOLDER_ORIGIN} "${titlePayload}")\n\n`;
      }
    );

    const unmasked = replaced.replace(/\u0000IC_(\d+)\u0000/g, (_m, n) => codeSpans[Number(n)] || '');
    outLines.push(unmasked);
  }

  return outLines.join('\n').replace(/\n{3,}/g, '\n\n');
}

export function stripInlineImageMarkers(rawText: string): string {
  return String(rawText || '')
    .replace(/(?:\[\[IMG:(?:(?!\]\])[^\n])*?\]\]|\[IMG:[^\]\n]*?\])/gi, '')
    .replace(/\[{1,2}IMG:[^\n]*$/i, '')
    .replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n')
    .trim();
}
