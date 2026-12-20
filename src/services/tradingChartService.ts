export type Mt5SignalAction = 'BUY' | 'SELL' | 'WAIT';

export interface Mt5TradingSignal {
  mt5_signal: true;
  source: string;
  symbol: string;
  action: Mt5SignalAction;
  order_type: string;
  timeframe: string;
  entry_price: number | null;
  stop_loss: number | null;
  take_profit: number[];
  risk_reward: string;
  suggested_risk_percent: number;
  trend: string;
  confidence: string;
  support_levels: number[];
  resistance_levels: number[];
  indicators_observed: string[];
  invalidation: string;
  analysis_summary: string;
  risk_advice: string;
  generated_at_cat: string;
}

export interface TradingViewAnalysisPromptParams {
  language?: string;
  symbolHint?: string;
  timeframeHint?: string;
  riskPercent?: number;
  accountBalance?: string;
  userNotes?: string;
}

export const TRADINGVIEW_ANALYSIS_MARKER = '[TRADINGVIEW CHART ANALYSIS]';

export function formatCatTimestamp(date: Date = new Date()): string {
  try {
    return (
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Africa/Kigali',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(date) + ' CAT'
    );
  } catch {
    return date.toISOString();
  }
}

export function buildTradingViewAnalysisPrompt(params: TradingViewAnalysisPromptParams = {}): string {
  const isRw = !params.language || params.language === 'rw';
  const symbolHint = params.symbolHint?.trim();
  const timeframeHint = params.timeframeHint?.trim();
  const riskPercent =
    typeof params.riskPercent === 'number' && Number.isFinite(params.riskPercent) && params.riskPercent > 0
      ? Math.min(5, Math.max(0.1, params.riskPercent))
      : 1;
  const accountBalance = params.accountBalance?.trim();
  const userNotes = params.userNotes?.trim();
  const nowCat = formatCatTimestamp();

  const contextLines = [
    symbolHint ? `Symbol hint: ${symbolHint}` : '',
    timeframeHint ? `Timeframe hint: ${timeframeHint}` : '',
    `Preferred max risk per trade: ${riskPercent}%`,
    accountBalance ? `Account balance context: ${accountBalance}` : '',
    userNotes ? `Trader notes: ${userNotes}` : '',
    `Timestamp: ${nowCat}`,
  ]
    .filter(Boolean)
    .join('\n');

  const languageNote = isRw
    ? 'Write the human-readable technical analysis in clear Kinyarwanda (keep standard Forex terms like Entry, Stop Loss, Take Profit, Support, Resistance, Risk-to-Reward, BUY, SELL clear).'
    : 'Write the human-readable technical analysis in clear English.';

  return [
    TRADINGVIEW_ANALYSIS_MARKER,
    isRw
      ? 'Sesengura iyi screenshot ya TradingView Chart nk\'umusesenguzi w\'umwuga wa Forex (Senior Technical Analyst), utange Trading Setup yuzuye hamwe na JSON yiteguye MT5.'
      : 'Analyze this TradingView chart screenshot as a senior Forex technical analyst and provide a complete Trading Setup plus an MT5-ready JSON block.',
    contextLines ? `\n${contextLines}` : '',
    `
Instructions:
1. ${languageNote}
2. Examine ONLY what is clearly visible in the screenshot: candlestick structure/patterns, trendlines, market structure (HH/HL or LH/LL, BOS/CHoCH), key Support & Resistance zones, visible indicators (e.g., Moving Averages, RSI, MACD, Bollinger Bands, Volume, Fibonacci), and timeframe/symbol labels on the chart.
3. Do NOT fabricate prices if axes are unreadable; if a price level cannot be read clearly, state that honestly and use \`WAIT\` with \`null\` for unreadable levels.
4. Structure your readable answer cleanly with blank lines between sections:
   - **Isesengura ry'isoko / Market Trend & Analysis** (trend bias, candlestick clues, S/R, indicators)
   - **Trading Setup** (Pair/Symbol, Timeframe, Direction: BUY / SELL / WAIT, Entry Price, Stop Loss (SL), Take Profit TP1 / TP2 / TP3)
   - **Risk-to-Reward & Risk Management** (exact R:R estimate, invalidation condition, recommended risk %${accountBalance ? `, and estimated lot/dollar risk for ${accountBalance}` : ''}, plus a short reminder that this is technical analysis and not guaranteed financial advice)
   - **MT5 Execution Note** (1 short sentence reminding the user they can copy/download the MT5 JSON card below and test in Demo/DRY_RUN first)
5. At the very end of your response, ALWAYS append ONE valid fenced \`\`\`json code block following this EXACT schema (use numbers for readable prices, \`null\` if unreadable, no trailing commas, no comments inside JSON):

\`\`\`json
{
  "mt5_signal": true,
  "source": "Izi AI TradingView Vision Analyzer",
  "symbol": "${symbolHint || 'XAUUSD'}",
  "action": "BUY",
  "order_type": "BUY_LIMIT",
  "timeframe": "${timeframeHint || 'H1'}",
  "entry_price": 2350.50,
  "stop_loss": 2338.00,
  "take_profit": [2370.00, 2385.00, 2400.00],
  "risk_reward": "1:2.0",
  "suggested_risk_percent": ${riskPercent},
  "trend": "Bullish",
  "confidence": "Medium",
  "support_levels": [2340.00, 2328.00],
  "resistance_levels": [2370.00, 2385.00],
  "indicators_observed": ["EMA 50", "RSI"],
  "invalidation": "Clean close below 2338.00",
  "analysis_summary": "Short 1-2 sentence technical summary",
  "risk_advice": "Risk max ${riskPercent}% and confirm spread/session before executing.",
  "generated_at_cat": "${nowCat}"
}
\`\`\`

Ensure \`action\` is strictly one of "BUY", "SELL", or "WAIT". Ensure \`entry_price\`, \`stop_loss\`, and \`take_profit\` numbers match your written analysis and logical direction (for BUY: SL < Entry < TP; for SELL: SL > Entry > TP).`,
  ]
    .filter(Boolean)
    .join('\n');
}

function toFiniteNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[,\s$€£]/g, '').trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function toNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) {
    const single = toFiniteNumberOrNull(value);
    return single !== null ? [single] : [];
  }
  return value
    .map((item) => toFiniteNumberOrNull(item))
    .filter((n): n is number => n !== null);
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

function normalizeAction(value: unknown): Mt5SignalAction | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  if (upper.startsWith('BUY')) return 'BUY';
  if (upper.startsWith('SELL')) return 'SELL';
  if (upper === 'WAIT' || upper === 'HOLD' || upper === 'NEUTRAL' || upper === 'NO_TRADE') {
    return 'WAIT';
  }
  return null;
}

function parseCandidateSignal(raw: unknown): Mt5TradingSignal | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const hasExplicitMarker = obj.mt5_signal === true;
  const rawAction = obj.action ?? obj.direction ?? obj.signal;
  const action = normalizeAction(rawAction);
  const symbol = typeof (obj.symbol ?? obj.pair) === 'string'
    ? String(obj.symbol ?? obj.pair).trim().toUpperCase()
    : '';
  const entryPrice = toFiniteNumberOrNull(obj.entry_price ?? obj.entryPrice ?? obj.entry);
  const stopLoss = toFiniteNumberOrNull(obj.stop_loss ?? obj.stopLoss ?? obj.sl);
  const takeProfit = toNumberArray(obj.take_profit ?? obj.takeProfit ?? obj.tp ?? obj.take_profits);

  // Strict guard so arbitrary JSON code blocks never masquerade as trading signals
  if (!hasExplicitMarker) {
    const hasCompleteTradeFields =
      Boolean(symbol) &&
      action !== null &&
      entryPrice !== null &&
      stopLoss !== null &&
      takeProfit.length > 0;
    if (!hasCompleteTradeFields) return null;
  }

  if (!action) return null;

  const normalizedSymbol = symbol || 'UNKNOWN';
  const orderType =
    typeof (obj.order_type ?? obj.orderType) === 'string' && String(obj.order_type ?? obj.orderType).trim()
      ? String(obj.order_type ?? obj.orderType).trim().toUpperCase()
      : action === 'WAIT'
        ? 'NONE'
        : `${action}_MARKET`;

  const timeframe =
    typeof obj.timeframe === 'string' && obj.timeframe.trim()
      ? obj.timeframe.trim().toUpperCase()
      : 'H1';

  const riskPercentRaw = toFiniteNumberOrNull(obj.suggested_risk_percent ?? obj.risk_percent ?? obj.riskPercent);
  const suggestedRiskPercent =
    riskPercentRaw !== null && riskPercentRaw > 0 && riskPercentRaw <= 10 ? riskPercentRaw : 1;

  return {
    mt5_signal: true,
    source:
      typeof obj.source === 'string' && obj.source.trim()
        ? obj.source.trim()
        : 'Izi AI TradingView Vision Analyzer',
    symbol: normalizedSymbol,
    action,
    order_type: orderType,
    timeframe,
    entry_price: entryPrice,
    stop_loss: stopLoss,
    take_profit: takeProfit.slice(0, 4),
    risk_reward:
      typeof (obj.risk_reward ?? obj.riskReward) === 'string' && String(obj.risk_reward ?? obj.riskReward).trim()
        ? String(obj.risk_reward ?? obj.riskReward).trim()
        : 'N/A',
    suggested_risk_percent: suggestedRiskPercent,
    trend: typeof obj.trend === 'string' && obj.trend.trim() ? obj.trend.trim() : 'Unclear',
    confidence: typeof obj.confidence === 'string' && obj.confidence.trim() ? obj.confidence.trim() : 'Medium',
    support_levels: toNumberArray(obj.support_levels ?? obj.supportLevels ?? obj.support).slice(0, 5),
    resistance_levels: toNumberArray(obj.resistance_levels ?? obj.resistanceLevels ?? obj.resistance).slice(0, 5),
    indicators_observed: toStringArray(obj.indicators_observed ?? obj.indicatorsObserved ?? obj.indicators).slice(0, 8),
    invalidation: typeof obj.invalidation === 'string' ? obj.invalidation.trim() : '',
    analysis_summary:
      typeof (obj.analysis_summary ?? obj.summary) === 'string'
        ? String(obj.analysis_summary ?? obj.summary).trim()
        : '',
    risk_advice:
      typeof (obj.risk_advice ?? obj.riskAdvice) === 'string'
        ? String(obj.risk_advice ?? obj.riskAdvice).trim()
        : '',
    generated_at_cat:
      typeof (obj.generated_at_cat ?? obj.generatedAtCat) === 'string' &&
      String(obj.generated_at_cat ?? obj.generatedAtCat).trim()
        ? String(obj.generated_at_cat ?? obj.generatedAtCat).trim()
        : formatCatTimestamp(),
  };
}

const FENCED_JSON_BLOCK_REGEX = /```(?:json|mt5-signal|mt5)?\s*\n([\s\S]*?)```/gi;

export function extractMt5SignalFromMessage(text: string): Mt5TradingSignal | null {
  if (!text || typeof text !== 'string' || !text.includes('```')) return null;

  let match: RegExpExecArray | null;
  const regex = new RegExp(FENCED_JSON_BLOCK_REGEX.source, 'gi');
  while ((match = regex.exec(text)) !== null) {
    const body = match[1]?.trim();
    if (!body || (!body.startsWith('{') && !body.startsWith('['))) continue;
    try {
      const parsed = JSON.parse(body);
      const signal = parseCandidateSignal(parsed);
      if (signal) return signal;
    } catch {
      // Ignore malformed JSON blocks
    }
  }
  return null;
}

export function stripMt5SignalJsonBlock(text: string): string {
  if (!text || !text.includes('```')) return text;
  const regex = new RegExp(FENCED_JSON_BLOCK_REGEX.source, 'gi');
  let changed = false;
  const cleaned = text.replace(regex, (fullMatch, body: string) => {
    const trimmed = (body || '').trim();
    if (!trimmed.startsWith('{')) return fullMatch;
    try {
      const parsed = JSON.parse(trimmed);
      if (parseCandidateSignal(parsed)) {
        changed = true;
        return '';
      }
    } catch {
      return fullMatch;
    }
    return fullMatch;
  });
  return changed ? cleaned.replace(/\n{3,}/g, '\n\n').trim() : text;
}

export function formatMt5SignalJson(signal: Mt5TradingSignal): string {
  return JSON.stringify(signal, null, 2);
}

export function formatChartAnalysisUserPreview(
  text: string,
  language: string = 'rw'
): string {
  if (!text || !text.startsWith(TRADINGVIEW_ANALYSIS_MARKER)) return text;
  const symbolMatch = text.match(/Symbol hint:\s*([^\n]+)/i);
  const tfMatch = text.match(/Timeframe hint:\s*([^\n]+)/i);
  const notesMatch = text.match(/Trader notes:\s*([^\n]+)/i);
  const parts = [
    language === 'rw'
      ? '📈 Isesengura rya TradingView Chart (MT5 Signal)'
      : '📈 TradingView Chart Analysis (MT5 Signal)',
  ];
  const meta = [symbolMatch?.[1]?.trim(), tfMatch?.[1]?.trim()].filter(Boolean).join(' · ');
  if (meta) parts.push(`**${meta}**`);
  if (notesMatch?.[1]?.trim()) parts.push(notesMatch[1].trim());
  return parts.join('\n');
}

export function buildMt5PythonBridgeScript(): string {
  return `"""
Izi AI -> MetaTrader 5 (MT5) Python Bridge
------------------------------------------
Safety first: DRY_RUN is True by default so no real order is sent
until you inspect output and test thoroughly on a Demo account.

Requirements:
  pip install MetaTrader5

Usage:
  1. Open your MetaTrader 5 desktop terminal and sign in (Demo first!).
  2. Enable "Algo Trading" inside MT5.
  3. Save the exported signal JSON from Izi AI as "signal.json" beside this file.
  4. Run: python izi_ai_mt5_bridge.py
"""

import json
import math
import sys
from pathlib import Path

try:
    import MetaTrader5 as mt5
except ImportError:
    print("Missing package: run 'pip install MetaTrader5' first.")
    sys.exit(1)

SIGNAL_FILE = Path("signal.json")
DRY_RUN = True          # Keep True while testing! Change to False only when ready.
MAX_RISK_PERCENT = 1.0  # Safety cap (%) even if JSON asks for higher.
MAGIC_NUMBER = 20261219


def load_signal(path: Path) -> dict:
    if not path.exists():
        raise FileNotFoundError(f"Signal file not found: {path.resolve()}")
    data = json.loads(path.read_text(encoding="utf-8"))
    if not data.get("mt5_signal"):
        raise ValueError("Invalid Izi AI signal JSON: missing mt5_signal=true")
    return data


def show_account_and_positions() -> None:
    account = mt5.account_info()
    if account is None:
        raise RuntimeError(f"Failed to read MT5 account_info: {mt5.last_error()}")

    print("=== MT5 ACCOUNT ===")
    print(f"Login: {account.login} | Server: {account.server}")
    print(f"Balance: {account.balance:.2f} {account.currency} | Equity: {account.equity:.2f} {account.currency}")
    print(f"Free Margin: {account.margin_free:.2f} | Leverage: 1:{account.leverage}")

    positions = mt5.positions_get() or []
    print(f"\\n=== OPEN POSITIONS ({len(positions)}) ===")
    for pos in positions:
        side = "BUY" if pos.type == mt5.ORDER_TYPE_BUY else "SELL"
        print(
            f"Ticket #{pos.ticket} | {pos.symbol} {side} {pos.volume} lots | "
            f"Open: {pos.price_open} | SL: {pos.sl} | TP: {pos.tp} | Profit: {pos.profit:.2f}"
        )


def calculate_lot_size(symbol: str, entry: float, sl: float, risk_percent: float) -> float:
    account = mt5.account_info()
    info = mt5.symbol_info(symbol)
    if account is None or info is None:
        return 0.01

    risk_amount = account.balance * (min(risk_percent, MAX_RISK_PERCENT) / 100.0)
    price_distance = abs(entry - sl)
    if price_distance <= 0 or info.trade_tick_size <= 0 or info.trade_tick_value <= 0:
        return info.volume_min

    ticks_at_risk = price_distance / info.trade_tick_size
    raw_lots = risk_amount / (ticks_at_risk * info.trade_tick_value)
    step = info.volume_step or 0.01
    lots = math.floor(raw_lots / step) * step
    return max(info.volume_min, min(info.volume_max, round(lots, 2)))


def execute_signal(signal: dict) -> None:
    symbol = str(signal.get("symbol", "")).upper().strip()
    action = str(signal.get("action", "WAIT")).upper().strip()
    entry = signal.get("entry_price")
    sl = signal.get("stop_loss")
    tp_list = signal.get("take_profit") or []
    tp1 = tp_list[0] if tp_list else None
    risk_pct = float(signal.get("suggested_risk_percent") or MAX_RISK_PERCENT)

    print(f"\\n=== SIGNAL: {symbol} {action} ({signal.get('timeframe', 'H1')}) ===")
    if action == "WAIT":
        print("Action is WAIT. No trade executed.")
        return

    if not mt5.symbol_select(symbol, True):
        raise RuntimeError(f"Symbol '{symbol}' unavailable in MT5 Market Watch.")

    tick = mt5.symbol_info_tick(symbol)
    info = mt5.symbol_info(symbol)
    if tick is None or info is None:
        raise RuntimeError(f"No live tick data for {symbol}.")

    market_price = tick.ask if action == "BUY" else tick.bid
    ref_entry = float(entry) if entry is not None else market_price
    if sl is None:
        raise ValueError("Stop Loss is required before placing any order.")

    lot_size = calculate_lot_size(symbol, ref_entry, float(sl), risk_pct)
    order_type = mt5.ORDER_TYPE_BUY if action == "BUY" else mt5.ORDER_TYPE_SELL

    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": symbol,
        "volume": lot_size,
        "type": order_type,
        "price": market_price,
        "sl": round(float(sl), info.digits),
        "tp": round(float(tp1), info.digits) if tp1 is not None else 0.0,
        "deviation": 20,
        "magic": MAGIC_NUMBER,
        "comment": "Izi AI Signal",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_IOC,
    }

    print("Prepared MT5 order request:")
    print(json.dumps(request, indent=2))

    if DRY_RUN:
        print("\\n[DRY_RUN=True] Order NOT sent. Set DRY_RUN=False after verifying on Demo.")
        return

    result = mt5.order_send(request)
    if result is None:
        raise RuntimeError(f"order_send returned None: {mt5.last_error()}")
    print(f"MT5 Result retcode={result.retcode} | comment={result.comment} | order={result.order}")


def main() -> None:
    if not mt5.initialize():
        print(f"MT5 initialize failed: {mt5.last_error()}")
        sys.exit(1)

    try:
        show_account_and_positions()
        signal = load_signal(SIGNAL_FILE)
        execute_signal(signal)
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
`;
}

export interface Mt5GuidePromptItem {
  id: string;
  title: string;
  description: string;
  prompt: string;
}

export function getMt5IntegrationPrompts(language: string = 'rw'): Mt5GuidePromptItem[] {
  const isRw = language === 'rw';
  return [
    {
      id: 'risk-lot',
      title: isRw ? 'Kubara Lot Size & Risk' : 'Balance & Lot Size Calculator',
      description: isRw
        ? 'Reba lot size ikwiye kuri konti yawe ya MT5 ukurikije SL pips.'
        : 'Calculate safe MT5 lot size from balance, risk %, and SL pips.',
      prompt: isRw
        ? 'Konti yanjye ya MT5 ifite $1,000, ndashaka gufata risk ya 1% gusa. Mbarira lot size ikwiye kuri XAUUSD niba Stop Loss ari 120 pips (12.00 points) hamwe n\'inama z\'ubwirinzi.'
        : 'My MT5 balance is $1,000 and I want to risk 1% per trade. Calculate the safe lot size for XAUUSD with a 120-pip ($12) stop loss and explain the risk management.',
    },
    {
      id: 'positions-review',
      title: isRw ? 'Gusesengura Open Positions' : 'Open Positions Audit',
      description: isRw
        ? 'Ohereza urutonde rw\'imyanya ifunguye kuri MT5 kugira ngo uhabwe isesenguzi.'
        : 'Paste your open MT5 positions to audit exposure and SL/TP safety.',
      prompt: isRw
        ? 'Dore open positions mfite kuri MT5 ubu:\n- XAUUSD BUY 0.02 @ 2348.00 | SL: 2336.00 | TP: 2372.00\n- EURUSD SELL 0.05 @ 1.0845 | SL: 1.0875 | TP: 1.0790\nSesengura risk yanjye yose, correlation, n\'aho nakosora SL/TP.'
        : 'Here are my current MT5 open positions:\n- XAUUSD BUY 0.02 @ 2348.00 | SL: 2336.00 | TP: 2372.00\n- EURUSD SELL 0.05 @ 1.0845 | SL: 1.0875 | TP: 1.0790\nAudit total risk exposure, pair correlation, and SL/TP placement.',
    },
    {
      id: 'pre-trade',
      title: isRw ? 'Pre-Trade Execution Checklist' : 'Pre-Trade Execution Checklist',
      description: isRw
        ? 'Banza ugenzure amategeko mbere yo kwemeza trade kuri MT5.'
        : 'Run a strict checklist before executing any signal in MT5.',
      prompt: isRw
        ? 'Ntegurira Pre-Trade Checklist y\'umwuga mbere yo gushyira trade kuri MT5 (news check, spread, London/NY session, SL/TP validation, risk-to-reward).'
        : 'Give me a disciplined pre-trade execution checklist before placing an order in MT5 (high-impact news, spread, session timing, SL/TP validation, and R:R).',
    },
  ];
}
