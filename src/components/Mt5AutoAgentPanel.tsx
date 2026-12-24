import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Bot,
  Loader2,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Square,
} from 'lucide-react';
import {
  buildMt5AgentLogKey,
  formatMt5AgentTimestamp,
  getAgentStatus,
  getMt5AgentSortOrder,
  mergeLocalMt5AgentLogs,
  MT5_AGENT_SORT_EVENT,
  parseMt5BridgeTimestamp,
  saveAgentConfig,
  setMt5AgentSortOrder,
  startAutoAgent,
  stopAutoAgent,
  type Mt5AutoAgentStartPayload,
  type Mt5AutoAgentStatus,
} from '../services/mt5BridgeService';
import type { Mt5AgentCloudConfig } from '../services/cloudSyncService';

interface Mt5AutoAgentPanelProps {
  isOpen: boolean;
  bridgeConfigured: boolean;
  accountMode?: 'DEMO' | 'REAL';
  maxLotSize?: number;
  initialAgentConfig?: Mt5AgentCloudConfig;
  onSaveAgentConfig?: (config: Mt5AgentCloudConfig) => Promise<void> | void;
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
  return formatMt5AgentTimestamp(iso);
}

function formatLogTime(raw: string | undefined): string {
  if (!raw) return '--:--:-- CAT';
  return formatMt5AgentTimestamp(raw);
}

export const Mt5AutoAgentPanel: React.FC<Mt5AutoAgentPanelProps> = ({
  isOpen,
  bridgeConfigured,
  accountMode,
  maxLotSize,
  initialAgentConfig,
  onSaveAgentConfig,
  onEnsureSaved,
  onToast,
}) => {
  const effectiveMaxLot =
    typeof maxLotSize === 'number' && Number.isFinite(maxLotSize) && maxLotSize > 0
      ? maxLotSize
      : 0.1;

  const [status, setStatus] = useState<Mt5AutoAgentStatus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [logSortOrder, setLogSortOrder] = useState<'desc' | 'asc'>(() => getMt5AgentSortOrder());

  // Editable form state (never overwritten by 5s background polls or while user has unsaved edits)
  const [symbolsInput, setSymbolsInput] = useState('EURUSD, XAUUSD');
  const [timeframeInput, setTimeframeInput] = useState('H1');
  const [lotSizeInput, setLotSizeInput] = useState('0.01');
  const [breakEvenInput, setBreakEvenInput] = useState('15');
  const [trailingStopInput, setTrailingStopInput] = useState('20');
  const [maxDailyLossInput, setMaxDailyLossInput] = useState('20');

  const isDirtyRef = useRef(false);
  const hydratedFromCloudRef = useRef(false);
  const hydratedFromBridgeRef = useRef(false);
  const wasOpenRef = useRef(false);
  const initialAgentConfigRef = useRef<Mt5AgentCloudConfig | undefined>(initialAgentConfig);
  initialAgentConfigRef.current = initialAgentConfig;

  const hydrateFormFromCloudConfig = useCallback((cfg: Mt5AgentCloudConfig) => {
    if (Array.isArray(cfg.symbols) && cfg.symbols.length > 0) {
      setSymbolsInput(cfg.symbols.join(', '));
    }
    if (cfg.timeframe) {
      setTimeframeInput(String(cfg.timeframe).toUpperCase());
    }
    if (Number.isFinite(Number(cfg.lotSize))) {
      setLotSizeInput(String(cfg.lotSize));
    }
    if (Number.isFinite(Number(cfg.breakEvenPips))) {
      setBreakEvenInput(String(cfg.breakEvenPips));
    }
    if (Number.isFinite(Number(cfg.trailingStopPips))) {
      setTrailingStopInput(String(cfg.trailingStopPips));
    }
    if (Number.isFinite(Number(cfg.maxDailyLossUsd))) {
      setMaxDailyLossInput(String(cfg.maxDailyLossUsd));
    }
    hydratedFromCloudRef.current = true;
  }, []);

  // Sync log sort preference with MT5 Agent channel feed
  useEffect(() => {
    const handleSortSync = (ev: Event) => {
      const next = (ev as CustomEvent<'desc' | 'asc'>).detail;
      if (next === 'asc' || next === 'desc') {
        setLogSortOrder(next);
      }
    };
    window.addEventListener(MT5_AGENT_SORT_EVENT, handleSortSync);
    return () => window.removeEventListener(MT5_AGENT_SORT_EVENT, handleSortSync);
  }, []);

  const handleToggleSortOrder = () => {
    const next = logSortOrder === 'desc' ? 'asc' : 'desc';
    setLogSortOrder(next);
    setMt5AgentSortOrder(next);
  };

  // Reset edit tracking on modal open and hydrate from saved cloud config
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      isDirtyRef.current = false;
      hydratedFromCloudRef.current = false;
      hydratedFromBridgeRef.current = false;
      setLogSortOrder(getMt5AgentSortOrder());
      if (initialAgentConfigRef.current) {
        hydrateFormFromCloudConfig(initialAgentConfigRef.current);
      }
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
    }
  }, [isOpen, hydrateFormFromCloudConfig]);

  // If saved cloud settings finish loading while modal is open and user hasn't edited inputs, hydrate once
  useEffect(() => {
    if (!isOpen || !initialAgentConfig) return;
    if (isDirtyRef.current) return;
    hydrateFormFromCloudConfig(initialAgentConfig);
  }, [isOpen, initialAgentConfig, hydrateFormFromCloudConfig]);

  const applyStatus = useCallback((next: Mt5AutoAgentStatus, allowBridgeHydrate: boolean) => {
    setStatus(next);
    setFetchError(null);
    if (Array.isArray(next?.logs) && next.logs.length > 0) {
      mergeLocalMt5AgentLogs(next.logs);
    }
    // Never overwrite user edits, saved cloud settings, or active inputs during background polls
    if (
      allowBridgeHydrate &&
      next?.config &&
      !isDirtyRef.current &&
      !hydratedFromCloudRef.current &&
      !initialAgentConfigRef.current &&
      !hydratedFromBridgeRef.current
    ) {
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
      hydratedFromBridgeRef.current = true;
    }
  }, []);

  const refreshStatus = useCallback(
    async (silent = false) => {
      if (!bridgeConfigured) return;
      if (!silent) setIsLoading(true);
      try {
        const res = await getAgentStatus();
        // Background polls (silent=true) never touch form inputs
        applyStatus(res, !silent);
      } catch (err: any) {
        setFetchError(err?.message || String(err));
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [bridgeConfigured, applyStatus]
  );

  // Auto-refresh status every 5 seconds while the modal is open (silent poll)
  useEffect(() => {
    if (!isOpen || !bridgeConfigured) return;
    void refreshStatus(false);
    const interval = window.setInterval(() => {
      void refreshStatus(true);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [isOpen, bridgeConfigured, refreshStatus]);

  const buildCurrentConfigPayload = (): Mt5AgentCloudConfig => {
    const parsedSymbols = symbolsInput
      .split(',')
      .map((s) => s.trim().toUpperCase().slice(0, 32))
      .filter(Boolean)
      .slice(0, 20);
    const safeSymbols = parsedSymbols.length > 0 ? parsedSymbols : ['EURUSD', 'XAUUSD'];

    const rawLot = Number.parseFloat(lotSizeInput);
    const safeLot = Number.isFinite(rawLot)
      ? Math.max(0.01, Math.min(effectiveMaxLot, Number(rawLot.toFixed(2))))
      : 0.01;

    const rawBe = Number.parseFloat(breakEvenInput);
    const safeBe = Number.isFinite(rawBe) && rawBe >= 0 ? rawBe : 15;

    const rawTs = Number.parseFloat(trailingStopInput);
    const safeTs = Number.isFinite(rawTs) && rawTs >= 0 ? rawTs : 20;

    const rawLoss = Number.parseFloat(maxDailyLossInput);
    const safeLoss = Number.isFinite(rawLoss) && rawLoss > 0 ? rawLoss : 20;

    const maxOpenTrades =
      initialAgentConfigRef.current?.maxOpenTrades ?? status?.config?.max_open_trades;
    const minConfidence =
      initialAgentConfigRef.current?.minConfidence ?? status?.config?.min_confidence;

    return {
      symbols: safeSymbols,
      timeframe: timeframeInput,
      lotSize: safeLot,
      maxDailyLossUsd: safeLoss,
      breakEvenPips: safeBe,
      trailingStopPips: safeTs,
      ...(maxOpenTrades != null && Number.isFinite(Number(maxOpenTrades))
        ? { maxOpenTrades: Math.min(50, Math.max(1, Math.round(Number(maxOpenTrades)))) }
        : {}),
      ...(minConfidence != null && Number.isFinite(Number(minConfidence))
        ? { minConfidence: Math.min(100, Math.max(0, Number(minConfidence))) }
        : {}),
    };
  };

  const toBridgePayload = (config: Mt5AgentCloudConfig): Mt5AutoAgentStartPayload => ({
    symbols: config.symbols,
    timeframe: config.timeframe,
    lot_size: config.lotSize,
    break_even_pips: config.breakEvenPips,
    trailing_stop_pips: config.trailingStopPips,
    max_daily_loss_usd: config.maxDailyLossUsd,
    ...(config.maxOpenTrades != null ? { max_open_trades: config.maxOpenTrades } : {}),
    ...(config.minConfidence != null ? { min_confidence: config.minConfidence } : {}),
  });

  const handleSaveConfig = async () => {
    onEnsureSaved?.();
    const config = buildCurrentConfigPayload();
    setSymbolsInput(config.symbols.join(', '));
    setLotSizeInput(String(config.lotSize));
    setBreakEvenInput(String(config.breakEvenPips));
    setTrailingStopInput(String(config.trailingStopPips));
    setMaxDailyLossInput(String(config.maxDailyLossUsd));

    setIsSavingConfig(true);
    setFetchError(null);
    try {
      const [bridgeRes] = await Promise.all([
        bridgeConfigured
          ? saveAgentConfig(toBridgePayload(config)).catch((err) => {
              console.warn('MT5 bridge /agent/config save warning:', err);
              return { supported: false, status: undefined };
            })
          : Promise.resolve({ supported: false, status: undefined }),
        Promise.resolve(onSaveAgentConfig?.(config)),
      ]);
      if (bridgeRes?.status) {
        applyStatus(bridgeRes.status, false);
      }
      isDirtyRef.current = false;
      hydratedFromCloudRef.current = true;
      onToast(
        bridgeRes?.supported
          ? '💾 Agent config saved to Cloud & MT5 Bridge!'
          : '💾 Agent config saved to Cloud!'
      );
    } catch (err: any) {
      const msg = err?.message || String(err);
      setFetchError(msg);
      onToast(`❌ Saving agent config failed: ${msg}`);
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleStart = async () => {
    onEnsureSaved?.();
    const config = buildCurrentConfigPayload();
    setSymbolsInput(config.symbols.join(', '));
    setLotSizeInput(String(config.lotSize));
    setBreakEvenInput(String(config.breakEvenPips));
    setTrailingStopInput(String(config.trailingStopPips));
    setMaxDailyLossInput(String(config.maxDailyLossUsd));

    const payload = toBridgePayload(config);

    setIsToggling(true);
    setFetchError(null);
    try {
      await Promise.resolve(onSaveAgentConfig?.(config));
      isDirtyRef.current = false;
      hydratedFromCloudRef.current = true;
      const updated = await startAutoAgent(payload);
      applyStatus(updated, false);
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
  const logs = useMemo(() => (Array.isArray(status?.logs) ? status!.logs : []), [status?.logs]);

  const sortedLogs = useMemo(() => {
    return [...logs].sort((a, b) => {
      const ta = parseMt5BridgeTimestamp(a.time)?.getTime() ?? 0;
      const tb = parseMt5BridgeTimestamp(b.time)?.getTime() ?? 0;
      if (ta === tb) return 0;
      return logSortOrder === 'desc' ? tb - ta : ta - tb;
    });
  }, [logs, logSortOrder]);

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
            onChange={(e) => {
              isDirtyRef.current = true;
              setSymbolsInput(e.target.value);
            }}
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
            onChange={(e) => {
              isDirtyRef.current = true;
              setTimeframeInput(e.target.value);
            }}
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
            onChange={(e) => {
              isDirtyRef.current = true;
              setLotSizeInput(e.target.value);
            }}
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
            onChange={(e) => {
              isDirtyRef.current = true;
              setBreakEvenInput(e.target.value);
            }}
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
            onChange={(e) => {
              isDirtyRef.current = true;
              setTrailingStopInput(e.target.value);
            }}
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
            onChange={(e) => {
              isDirtyRef.current = true;
              setMaxDailyLossInput(e.target.value);
            }}
            className="w-full px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-[#111b21] border border-gray-300 dark:border-[#3a4750] text-gray-900 dark:text-white font-mono text-xs focus:outline-none focus:border-[#00a884]"
          />
        </div>
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={isSavingConfig || isToggling}
          onClick={() => void handleSaveConfig()}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-gray-200 dark:bg-[#2a3942] hover:bg-gray-300 dark:hover:bg-[#3a4750] text-gray-800 dark:text-white cursor-pointer disabled:opacity-50 transition-colors"
        >
          {isSavingConfig ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
          <span>Save Agent Config</span>
        </button>
        {isRunning ? (
          <button
            type="button"
            disabled={!bridgeConfigured || isToggling || isSavingConfig}
            onClick={() => void handleStop()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer disabled:opacity-50 transition-colors shadow-sm"
          >
            {isToggling ? <Loader2 size={14} className="animate-spin" /> : <Square size={13} className="fill-current" />}
            <span>Stop Auto-Agent</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!bridgeConfigured || isToggling || isSavingConfig}
            onClick={() => void handleStart()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#029475] text-white cursor-pointer disabled:opacity-50 transition-colors shadow-sm"
          >
            {isToggling ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} className="fill-current" />}
            <span>Start Auto-Agent</span>
          </button>
        )}
      </div>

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
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleSortOrder}
              className="inline-flex items-center gap-1 text-[10px] font-medium text-gray-500 hover:text-gray-900 dark:text-[#8696a0] dark:hover:text-white cursor-pointer"
              title="Sort log order"
            >
              <ArrowUpDown size={10} />
              <span>{logSortOrder === 'desc' ? 'Newest first' : 'Oldest first'}</span>
            </button>
            {!bridgeConfigured && (
              <span className="text-[10px] text-gray-400">Save Bridge URL first</span>
            )}
          </div>
        </div>
        <div className="max-h-44 overflow-y-auto rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] divide-y divide-gray-200/70 dark:divide-[#222e35]">
          {sortedLogs.length === 0 ? (
            <div className="p-3 text-center text-[11px] text-gray-500 dark:text-[#8696a0]">
              {isLoading ? 'Loading agent logs...' : 'No activity logs yet.'}
            </div>
          ) : (
            sortedLogs.map((entry, idx) => (
              <div key={`${buildMt5AgentLogKey(entry)}-${idx}`} className="p-2 text-[11px] space-y-0.5">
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
