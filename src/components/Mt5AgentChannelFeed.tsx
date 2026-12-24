import React, { useMemo, useState, useEffect } from 'react';
import {
  AlertTriangle,
  Bot,
  ArrowUpDown,
  Eye,
  EyeOff,
  MessageSquare,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  buildMt5AgentLogKey,
  formatMt5AgentTimestamp,
  getMt5AgentPostInChatPref,
  getMt5AgentShowHoldPref,
  getMt5AgentSortOrder,
  MT5_AGENT_PREFS_EVENT,
  MT5_AGENT_SORT_EVENT,
  parseMt5BridgeTimestamp,
  setMt5AgentPostInChatPref,
  setMt5AgentShowHoldPref,
  setMt5AgentSortOrder,
  type Mt5AgentPrefsDetail,
  type Mt5AutoAgentLogEntry,
  type Mt5AutoAgentStatus,
} from '../services/mt5BridgeService';
import { explainMt5AgentLog } from '../utils/mt5AgentExplainer';

interface Mt5AgentChannelFeedProps {
  bridgeConfigured: boolean;
  status: Mt5AutoAgentStatus | null;
  logs: Mt5AutoAgentLogEntry[];
  isRefreshing: boolean;
  pollError: string | null;
  onRefresh: () => void;
  onClearLogs: () => void;
  onOpenControls: () => void;
}


function getEventBadgeStyle(event: string): string {
  const upper = (event || '').toUpperCase();
  if (upper.includes('KILL_SWITCH')) {
    return 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/35';
  }
  if (upper.includes('ERROR') || upper.includes('FAIL')) {
    return 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30';
  }
  if (upper.includes('OPEN_TRADE') || upper.includes('EXECUTE')) {
    return 'bg-emerald-500/20 text-emerald-700 dark:text-[#00FF88] border-emerald-500/35';
  }
  if (upper.includes('BREAK_EVEN') || upper.includes('TRAILING_STOP') || upper.includes('TRAILING')) {
    return 'bg-sky-500/20 text-sky-700 dark:text-sky-300 border-sky-500/35';
  }
  if (upper.includes('AGENT_STARTED') || upper.includes('START')) {
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
  }
  if (upper.includes('AGENT_STOPPED') || upper.includes('STOP')) {
    return 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/35';
  }
  return 'bg-gray-200 dark:bg-[#2a3942] text-gray-700 dark:text-[#aebac1] border-gray-300 dark:border-[#3a4750]';
}

export const Mt5AgentChannelFeed: React.FC<Mt5AgentChannelFeedProps> = ({
  bridgeConfigured,
  status,
  logs,
  isRefreshing,
  pollError,
  onRefresh,
  onClearLogs,
  onOpenControls,
}) => {
  const [showHoldScans, setShowHoldScans] = useState<boolean>(() => getMt5AgentShowHoldPref());
  const [postInChat, setPostInChat] = useState<boolean>(() => getMt5AgentPostInChatPref());
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>(() => getMt5AgentSortOrder());

  useEffect(() => {
    const handleSortSync = (ev: Event) => {
      const next = (ev as CustomEvent<'desc' | 'asc'>).detail;
      if (next === 'asc' || next === 'desc') {
        setSortOrder(next);
      }
    };
    const handlePrefsSync = (ev: Event) => {
      const detail = (ev as CustomEvent<Mt5AgentPrefsDetail>).detail;
      if (typeof detail?.showHold === 'boolean') {
        setShowHoldScans(detail.showHold);
      }
      if (typeof detail?.postInChat === 'boolean') {
        setPostInChat(detail.postInChat);
      }
    };
    window.addEventListener(MT5_AGENT_SORT_EVENT, handleSortSync);
    window.addEventListener(MT5_AGENT_PREFS_EVENT, handlePrefsSync);
    return () => {
      window.removeEventListener(MT5_AGENT_SORT_EVENT, handleSortSync);
      window.removeEventListener(MT5_AGENT_PREFS_EVENT, handlePrefsSync);
    };
  }, []);

  const handleToggleShowHold = () => {
    const next = !showHoldScans;
    setShowHoldScans(next);
    setMt5AgentShowHoldPref(next);
  };

  const handleTogglePostInChat = () => {
    const next = !postInChat;
    setPostInChat(next);
    setMt5AgentPostInChatPref(next);
  };

  const handleToggleSortOrder = () => {
    const next = sortOrder === 'desc' ? 'asc' : 'desc';
    setSortOrder(next);
    setMt5AgentSortOrder(next);
  };

  const visibleLogs = useMemo(() => {
    const filtered = showHoldScans
      ? logs
      : logs.filter((entry) => !(entry.event || '').toUpperCase().includes('HOLD'));

    const sorted = [...filtered].sort((a, b) => {
      const ta = parseMt5BridgeTimestamp(a.time)?.getTime() ?? 0;
      const tb = parseMt5BridgeTimestamp(b.time)?.getTime() ?? 0;
      return sortOrder === 'desc' ? tb - ta : ta - tb;
    });
    return sorted;
  }, [logs, showHoldScans, sortOrder]);

  const isRunning = Boolean(status?.running);
  const isKillSwitch = Boolean(status?.killSwitchTriggered);
  const dailyPnl = Number(status?.dailyPnlUsd ?? 0);

  return (
    <div className="max-w-3xl mx-auto py-3 space-y-3">
      {/* Control / Status Summary Bar */}
      <div className="rounded-2xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] shadow-sm p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-[#00FF88] flex items-center justify-center shrink-0">
              <Bot size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-2">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white leading-tight">
                  MT5 Autonomous Demo Agent
                </h3>
                {isKillSwitch ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/20 text-red-700 dark:text-red-300 border border-red-500/35">
                    <AlertTriangle size={11} />
                    KILL SWITCH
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
              </div>
              <p className="text-[11px] text-gray-500 dark:text-[#8696a0] mt-0.5">
                Stored locally on device (max 200 entries) • Last scan:{' '}
                <span className="font-mono text-gray-700 dark:text-[#d1d7db]">
                  {status?.lastScanAt ? formatMt5AgentTimestamp(status.lastScanAt) : 'Never'}
                </span>
              </p>
            </div>
          </div>

          <div className="px-2.5 py-1 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] text-right shrink-0">
            <div className="text-[10px] text-gray-500 dark:text-[#8696a0] leading-none mb-0.5">
              Daily P&amp;L
            </div>
            <div
              className={`font-mono text-xs font-bold leading-none ${
                dailyPnl > 0
                  ? 'text-emerald-600 dark:text-[#00FF88]'
                  : dailyPnl < 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-gray-800 dark:text-[#e9edef]'
              }`}
            >
              {dailyPnl >= 0 ? '+' : ''}${dailyPnl.toFixed(2)}
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-200/80 dark:border-[#2a3942]">
          <button
            type="button"
            onClick={handleTogglePostInChat}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
              postInChat
                ? 'bg-teal-500/15 border-teal-500/40 text-teal-700 dark:text-teal-300'
                : 'bg-gray-100 dark:bg-[#182229] border-gray-300 dark:border-[#374248] text-gray-600 dark:text-[#aebac1]'
            }`}
            title="Show MT5 Agent deep analysis cards in the Forex News tab (localStorage only)"
          >
            <MessageSquare size={12} />
            <span>Post Agent logs in chat: {postInChat ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleShowHold}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
              showHoldScans
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-[#00FF88]'
                : 'bg-gray-100 dark:bg-[#182229] border-gray-300 dark:border-[#374248] text-gray-600 dark:text-[#aebac1]'
            }`}
          >
            {showHoldScans ? <Eye size={13} /> : <EyeOff size={13} />}
            <span>Show HOLD scans: {showHoldScans ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={handleToggleSortOrder}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-gray-100 dark:bg-[#182229] hover:bg-gray-200 dark:hover:bg-[#2a3942] border border-gray-300 dark:border-[#374248] text-gray-700 dark:text-[#e9edef] transition-colors cursor-pointer"
            title="Sort Order"
          >
            <ArrowUpDown size={12} />
            <span>{sortOrder === 'desc' ? 'Newest first (Inshya)' : 'Oldest first (Izishaje)'}</span>
          </button>

          <button
            type="button"
            disabled={!bridgeConfigured || isRefreshing}
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-gray-100 dark:bg-[#182229] hover:bg-gray-200 dark:hover:bg-[#2a3942] border border-gray-300 dark:border-[#374248] text-gray-700 dark:text-[#e9edef] transition-colors cursor-pointer disabled:opacity-45"
          >
            <RefreshCw size={12} className={isRefreshing ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            disabled={logs.length === 0}
            onClick={onClearLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold bg-gray-100 dark:bg-[#182229] hover:bg-red-50 dark:hover:bg-red-950/30 border border-gray-300 dark:border-[#374248] hover:border-red-300 dark:hover:border-red-900/50 text-gray-700 dark:text-[#e9edef] hover:text-red-700 dark:hover:text-red-300 transition-colors cursor-pointer disabled:opacity-40"
          >
            <Trash2 size={12} />
            <span>Clear</span>
          </button>

          <button
            type="button"
            onClick={onOpenControls}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-bold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#029475] text-white transition-colors cursor-pointer shadow-sm"
          >
            <SlidersHorizontal size={12} />
            <span>Controls</span>
          </button>
        </div>
      </div>

      {!bridgeConfigured && (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3">
          <span>MT5 Bridge URL is not configured yet. Open Controls to connect your Python MT5 Bridge.</span>
          <button
            type="button"
            onClick={onOpenControls}
            className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] cursor-pointer"
          >
            Configure
          </button>
        </div>
      )}

      {pollError && bridgeConfigured && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/25 border border-red-200 dark:border-red-900/40 text-[11px] text-red-800 dark:text-red-200">
          Bridge sync error: {pollError}
        </div>
      )}

      {/* Agent Log Feed Cards */}
      {visibleLogs.length === 0 ? (
        <div className="py-12 px-4 text-center rounded-2xl bg-white/70 dark:bg-[#202c33]/70 border border-dashed border-gray-300 dark:border-[#374248]">
          <Bot size={28} className="mx-auto text-gray-400 dark:text-[#8696a0] mb-2" />
          <p className="text-sm font-semibold text-gray-700 dark:text-[#e9edef]">
            {logs.length === 0
              ? 'No MT5 Auto-Agent events recorded yet'
              : 'All current events are HOLD scans (hidden)'}
          </p>
          <p className="text-xs text-gray-500 dark:text-[#8696a0] mt-1">
            {logs.length === 0
              ? 'Start the Autonomous Demo Agent from Controls to stream live scan logs here.'
              : 'Toggle "Show HOLD scans" ON above to view scan decisions.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleLogs.map((entry, idx) => {
            const explained = explainMt5AgentLog(entry, 'rw');
            return (
              <div
                key={`${buildMt5AgentLogKey(entry)}-${idx}`}
                className="rounded-2xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] shadow-xs p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-lg border text-[10px] font-extrabold uppercase tracking-wide ${getEventBadgeStyle(entry.event)}`}
                    >
                      {entry.event}
                    </span>
                    {entry.symbol && (
                      <span className="font-mono font-bold text-xs text-gray-900 dark:text-white bg-gray-100 dark:bg-[#111b21] px-2 py-0.5 rounded-md border border-gray-200 dark:border-[#2f3b43]">
                        {entry.symbol}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] font-medium text-gray-500 dark:text-[#8696a0] whitespace-nowrap">
                    {formatMt5AgentTimestamp(entry.time)}
                  </span>
                </div>
                <div className="space-y-1 pt-0.5">
                  <div className="text-xs font-bold text-gray-900 dark:text-white">
                    {explained.title}
                  </div>
                  <p className="text-xs sm:text-[13px] text-gray-700 dark:text-[#d1d7db] leading-relaxed break-words">
                    {explained.explanation}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
