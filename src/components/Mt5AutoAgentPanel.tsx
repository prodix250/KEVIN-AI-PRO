import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
} from 'lucide-react';
import {
  getAgentStatus,
  startAutoAgent,
  stopAutoAgent,
  type Mt5AutoAgentStartPayload,
  type Mt5AutoAgentStatus,
} from '../services/mt5BridgeService';

interface Mt5AutoAgentPanelProps {
  isOpen: boolean;
  bridgeConfigured: boolean;
  accountMode?: 'DEMO' | 'REAL';
  maxLotSize?: number;
  onEnsureSaved?: () => void;
  onToast: (msg: string) => void;
}

const TIMEFRAME_OPTIONS = ['M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

function getEventBadgeClasses(event: string): string {
  const upper = (event || '').toUpperCase();
  if (upper.includes('KILL_SWITCH')) {
    return 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/30';
  }
  if (upper.includes('ERROR') || upper.includes('FAIL')) {
    return 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/25';
  }
  if (upper.includes('OPEN_TRADE') || upper.includes('EXECUTE')) {
    return 'bg-emerald-500/20 text-emerald-700 dark:text-[#00FF88] border-emerald-500/30';
  }
  if (upper.includes('BREAK_EVEN') || upper.includes('TRAILING')) {
    return 'bg-sky-500/20 text-sky-700 dark:text-sky-300 border-sky-500/30';
  }
  if (upper.includes('START')) {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25';
  }
  if (upper.includes('STOP')) {
    return 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/30';
  }
  return 'bg-gray-200 dark:bg-[#2a3942] text-gray-700 dark:text-[#aebac1] border-gray-300 dark:border-[#3a4750]';
}

function formatScanTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatLogTime(raw: string | undefined): string {
  if (!raw) return '--:--:--';
  const d = new Date(raw);
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }
  return String(raw).slice(0, 12);
}

export const Mt5AutoAgentPanel: React.FC<Mt5AutoAgentPanelProps> = ({
  isOpen,
  bridgeConfigured,
  accountMode,
  maxLotSize,
  onEnsureSaved,
  onToast,
}) => {
  const effectiveMaxLot =
    typeof maxLotSize === 'number' && Number.isFinite(maxLotSize) && maxLotSize > 0
      ? maxLotSize
      : 0.1;

  const [status, setStatus] = useState<Mt5AutoAgentStatus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Editable form state (hydrated once from bridge config so polling never overwrites active edits)
  const [symbolsInput, setSymbolsInput] = useState('EURUSD, XAUUSD');
  const [timeframeInput, setTimeframeInput] = useState('H1');
  const [lotSizeInput, setLotSizeInput] = useState('0.01');
  const [breakEvenInput, setBreakEvenInput] = useState('15');
  const [trailingStopInput, setTrailingStopInput] = useState('20');
  const [maxDailyLossInput, setMaxDailyLossInput] = useState('20');
  const formHydratedRef = useRef(false);

  const applyStatus = useCallback((next: Mt5AutoAgentStatus, hydrateFormIfNeeded: boolean) => {
    setStatus(next);
    setFetchError(null);
    if (hydrateFormIfNeeded && next?.config) {
      if (Array.isArray(next.config.symbols) && next.config.symbols.length > 0) {
        setSymbolsInput(next.config.symbols.join(', '));
      }
      if (next.config.timeframe) {
        setTimeframeInput(String(next.config.timeframe).toUpperCase());
      }
      if (Number.isFinite(Number(next.config.lot_size))) {
        setLotSizeInput(String(next.config.lot_size));
      }
      if (Number.isFinite(Number(next.config.break_even_pips))) {
        setBreakEvenInput(String(next.config.break_even_pips));
      }
      if (Number.isFinite(Number(next.config.trailing_stop_pips))) {
        setTrailingStopInput(String(next.config.trailing_stop_pips));
      }
      if (Number.isFinite(Number(next.config.max_daily_loss_usd))) {
        setMaxDailyLossInput(String(next.config.max_daily_loss_usd));
      }
      formHydratedRef.current = true;
    }
  }, []);

  const refreshStatus = useCallback(
    async (silent = false) => {
      if (!bridgeConfigured) return;
      if (!silent) setIsLoading(true);
      try {
        const res = await getAgentStatus();
        applyStatus(res, !formHydratedRef.current);
      } catch (err: any) {
        setFetchError(err?.message || String(err));
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [bridgeConfigured, applyStatus]
  );

  // Auto-refresh every 5 seconds while the modal is open
  useEffect(() => {
    if (!isOpen || !bridgeConfigured) return;
    formHydratedRef.current = false;
    void refreshStatus(false);
    const interval = window.setInterval(() => {
      void refreshStatus(true);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [isOpen, bridgeConfigured, refreshStatus]);

  const handleStart = async () => {
    onEnsureSaved?.();
    const parsedSymbols = symbolsInput
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const safeSymbols = parsedSymbols.length > 0 ? parsedSymbols : ['EURUSD', 'XAUUSD'];

    const rawLot = Number.parseFloat(lotSizeInput);
    const safeLot = Number.isFinite(rawLot)
      ? Math.max(0.01, Math.min(effectiveMaxLot, Number(rawLot.toFixed(2))))
      : 0.01;
    setLotSizeInput(String(safeLot));

    const rawBe = Number.parseFloat(breakEvenInput);
    const safeBe = Number.isFinite(rawBe) && rawBe >= 0 ? rawBe : 0;

    const rawTs = Number.parseFloat(trailingStopInput);
    const safeTs = Number.isFinite(rawTs) && rawTs >= 0 ? rawTs : 0;

    const rawLoss = Number.parseFloat(maxDailyLossInput);
    const safeLoss = Number.isFinite(rawLoss) && rawLoss > 0 ? rawLoss : 20;

    const payload: Mt5AutoAgentStartPayload = {
      symbols: safeSymbols,
      timeframe: timeframeInput,
      lot_size: safeLot,
      break_even_pips: safeBe,
      trailing_stop_pips: safeTs,
      max_daily_loss_usd: safeLoss,
      ...(status?.config?.max_open_trades != null ? { max_open_trades: status.config.max_open_trades } : {}),
      ...(status?.config?.min_confidence != null ? { min_confidence: status.config.min_confidence } : {}),
    };

    setIsToggling(true);
    try {
      const updated = await startAutoAgent(payload);
      applyStatus(updated, true);
      onToast('🤖 Autonomous Demo Agent yatangiye!');
    } catch (err: any) {
      const msg = err?.message || String(err);
      setFetchError(msg);
      onToast(`❌ Gutangiza Auto-Agent byanze: ${msg}`);
    } finally {
      setIsToggling(false);
    }
  };

  const handleStop = async () => {
    onEnsureSaved?.();
    setIsToggling(true);
    try {
      const updated = await stopAutoAgent();
      applyStatus(updated, false);
      onToast('🛑 Autonomous Demo Agent yahagaritswe.');
    } catch (err: any) {
      const msg = err?.message || String(err);
      setFetchError(msg);
      onToast(`❌ Guhagarika Auto-Agent byanze: ${msg}`);
    } finally {
      setIsToggling(false);
    }
  };

  const isRunning = Boolean(status?.running);
  const isKillSwitch = Boolean(status?.killSwitchTriggered);
  const dailyPnl = Number(status?.dailyPnlUsd ?? 0);
  const logs = Array.isArray(status?.logs) ? status!.logs : [];

  return (
    <div className="pt-3 border-t border-gray-200 dark:border-[#2f3b43] space-y-3">
      {/* Header + Status Badge */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-[#00FF88] flex items-center justify-center shrink-0">
            <Bot size={16} />
          </div>
          <div className="min-w-0">
            <h4 className="font-bold text-xs text-gray-900 dark:text-white leading-tight">
              Autonomous Demo Agent
            </h4>
            <p className="text-[10px] text-gray-500 dark:text-[#8696a0] truncate">
              Auto-refresh every 5s while open
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isKillSwitch ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/20 text-red-700 dark:text-red-300 border border-red-500/35">
              <AlertTriangle size={11} />
              KILL SWITCH TRIGGERED
            </span>
          ) : isRunning ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-700 dark:text-[#00FF88] border border-emerald-500/35">
              <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-[#00FF88] animate-pulse" />
              RUNNING
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-200 dark:bg-[#2a3942] text-gray-600 dark:text-[#aebac1] border border-gray-300 dark:border-[#3a4750]">
              STOPPED
            </span>
          )}
          <button
            type="button"
            disabled={!bridgeConfigured || isLoading}
            onClick={() => void refreshStatus(false)}
            title="Refresh Auto-Agent status"
            className="p-1.5 rounded-lg border border-gray-200 dark:border-[#3a4750] text-gray-500 hover:text-gray-900 dark:text-[#aebac1] dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer disabled:opacity-40 transition-colors"
          >
            <RefreshCw size={12} className={isLoading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* DEMO Protection Reminder */}
      <div className={`flex items-start gap-2 p-2.5 rounded-xl border text-[11px] ${
        accountMode === 'REAL'
          ? 'bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-900/50 text-red-800 dark:text-red-200'
          : 'bg-amber-50 dark:bg-amber-950/25 border-amber-200 dark:border-amber-900/40 text-amber-800 dark:text-amber-200'
      }`}>
        <ShieldCheck size={14} className="shrink-0 mt-0.5" />
        <span>
          {accountMode === 'REAL'
            ? 'Warning: Connected account appears to be REAL. The Autonomous Agent is protected for DEMO accounts only.'
            : 'DEMO Protection: Autonomous Agent enforces DEMO-account safety limits, daily loss kill switch, and bridge max lot cap.'}
        </span>
      </div>

      {/* Live Metrics Row */}
      <div className="grid grid-cols-3 gap-2 text-[11px]">
        <div className="p-2 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43]">
          <div className="text-[10px] text-gray-500 dark:text-[#8696a0]">Daily P&amp;L</div>
          <div className={`font-mono font-bold ${
            dailyPnl > 0
              ? 'text-emerald-600 dark:text-[#00FF88]'
              : dailyPnl < 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-gray-800 dark:text-[#e9edef]'
          }`}>
            {dailyPnl >= 0 ? '+' : ''}${dailyPnl.toFixed(2)}
          </div>
        </div>
        <div className="p-2 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43]">
          <div className="text-[10px] text-gray-500 dark:text-[#8696a0]">Last Scan</div>
          <div className="font-mono font-semibold text-gray-800 dark:text-[#e9edef] truncate">
            {formatScanTime(status?.lastScanAt)}
          </div>
        </div>
        <div className="p-2 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43]">
          <div className="text-[10px] text-gray-500 dark:text-[#8696a0]">AI Keys</div>
          <div className={`font-semibold truncate ${
            status
              ? status.hasGeminiKeys
                ? 'text-emerald-600 dark:text-[#00FF88]'
                : 'text-amber-600 dark:text-amber-300'
              : 'text-gray-500 dark:text-[#8696a0]'
          }`}>
            {status ? (status.hasGeminiKeys ? 'Configured' : 'Missing') : '--'}
          </div>
        </div>
      </div>

      {/* Editable Safe Config Inputs */}
      <div className="grid grid-cols-2 gap-2.5 text-[11px]">
        <div className="col-span-2">
          <label className="block font-semibold text-gray-700 dark:text-[#d1d7db] mb-1">
            Symbols (comma-separated)
          </label>
          <input
            type="text"
            value={symbolsInput}
            onChange={(e) => setSymbolsInput(e.target.value)}
            placeholder="EURUSD, XAUUSD"
            className="w-full px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-[#111b21] border border-gray-300 dark:border-[#3a4750] text-gray-900 dark:text-white font-mono text-xs focus:outline-none focus:border-[#00a884]"
          />
        </div>

        <div>
          <label className="block font-semibold text-gray-700 dark:text-[#d1d7db] mb-1">
            Timeframe
          </label>
          <select
            value={timeframeInput}
            onChange={(e) => setTimeframeInput(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-[#111b21] border border-gray-300 dark:border-[#3a4750] text-gray-900 dark:text-white font-mono text-xs focus:outline-none focus:border-[#00a884]"
          >
            {TIMEFRAME_OPTIONS.map((tf) => (
              <option key={tf} value={tf}>
                {tf}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-semibold text-gray-700 dark:text-[#d1d7db] mb-1">
            Lot Size (max {effectiveMaxLot})
          </label>
          <input
            type="number"
            min={0.01}
            max={effectiveMaxLot}
            step={0.01}
            value={lotSizeInput}
            onChange={(e) => setLotSizeInput(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-[#111b21] border border-gray-300 dark:border-[#3a4750] text-gray-900 dark:text-white font-mono text-xs focus:outline-none focus:border-[#00a884]"
          />
        </div>

        <div>
          <label className="block font-semibold text-gray-700 dark:text-[#d1d7db] mb-1">
            Break-Even Pips
          </label>
          <input
            type="number"
            min={0}
            step={1}
            value={breakEvenInput}
            onChange={(e) => setBreakEvenInput(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-[#111b21] border border-gray-300 dark:border-[#3a4750] text-gray-900 dark:text-white font-mono text-xs focus:outline-none focus:border-[#00a884]"
          />
        </div>

        <div>
          <label className="block font-semibold text-gray-700 dark:text-[#d1d7db] mb-1">
            Trailing Stop Pips
          </label>
          <input
            type="number"
            min={0}
            step={1}
            value={trailingStopInput}
            onChange={(e) => setTrailingStopInput(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-[#111b21] border border-gray-300 dark:border-[#3a4750] text-gray-900 dark:text-white font-mono text-xs focus:outline-none focus:border-[#00a884]"
          />
        </div>

        <div className="col-span-2">
          <label className="block font-semibold text-gray-700 dark:text-[#d1d7db] mb-1">
            Max Daily Loss ($)
          </label>
          <input
            type="number"
            min={1}
            step={1}
            value={maxDailyLossInput}
            onChange={(e) => setMaxDailyLossInput(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-[#111b21] border border-gray-300 dark:border-[#3a4750] text-gray-900 dark:text-white font-mono text-xs focus:outline-none focus:border-[#00a884]"
          />
        </div>
      </div>

      {/* Primary Start / Stop Button */}
      {isRunning ? (
        <button
          type="button"
          disabled={!bridgeConfigured || isToggling}
          onClick={() => void handleStop()}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer disabled:opacity-50 transition-colors shadow-sm"
        >
          {isToggling ? <Loader2 size={14} className="animate-spin" /> : <Square size={13} className="fill-current" />}
          <span>Stop Auto-Agent</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={!bridgeConfigured || isToggling}
          onClick={() => void handleStart()}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#029475] text-white cursor-pointer disabled:opacity-50 transition-colors shadow-sm"
        >
          {isToggling ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} className="fill-current" />}
          <span>Start Auto-Agent</span>
        </button>
      )}

      {fetchError && (
        <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/25 border border-red-200 dark:border-red-900/40 text-[11px] text-red-800 dark:text-red-200">
          {fetchError}
        </div>
      )}

      {/* Live Agent Activity Log */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-bold text-gray-700 dark:text-[#d1d7db]">
            Live Agent Activity Log ({logs.length})
          </span>
          {!bridgeConfigured && (
            <span className="text-[10px] text-gray-400">Save Bridge URL first</span>
          )}
        </div>
        <div className="max-h-44 overflow-y-auto rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] divide-y divide-gray-200/70 dark:divide-[#222e35]">
          {logs.length === 0 ? (
            <div className="p-3 text-center text-[11px] text-gray-500 dark:text-[#8696a0]">
              {isLoading ? 'Loading agent logs...' : 'No activity logs yet.'}
            </div>
          ) : (
            [...logs].reverse().map((entry, idx) => (
              <div key={`${entry.time}-${entry.event}-${idx}`} className="p-2 text-[11px] space-y-0.5">
                <div className="flex items-center flex-wrap gap-1.5">
                  <span className="font-mono text-[10px] text-gray-500 dark:text-[#8696a0]">
                    {formatLogTime(entry.time)}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded border font-bold text-[9px] uppercase tracking-wide ${getEventBadgeClasses(entry.event)}`}>
                    {entry.event}
                  </span>
                  {entry.symbol && (
                    <span className="font-mono font-bold text-[10px] text-gray-800 dark:text-[#e9edef]">
                      {entry.symbol}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-gray-600 dark:text-[#aebac1] break-words leading-snug">
                  {entry.detail}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
