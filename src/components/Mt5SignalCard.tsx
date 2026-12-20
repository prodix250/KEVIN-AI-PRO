import { useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Clock,
} from 'lucide-react';
import {
  formatMt5SignalJson,
  type Mt5TradingSignal,
} from '../services/tradingChartService';

interface Mt5SignalCardProps {
  signal: Mt5TradingSignal;
  language?: string;
  onOpenBridge: () => void;
}

function formatPrice(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  if (Math.abs(val) >= 100) return val.toFixed(2);
  if (Math.abs(val) >= 10) return val.toFixed(3);
  return val.toFixed(5);
}

export default function Mt5SignalCard({
  signal,
  language = 'rw',
  onOpenBridge,
}: Mt5SignalCardProps) {
  const [copiedJson, setCopiedJson] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const isRw = language === 'rw';
  const jsonText = formatMt5SignalJson(signal);

  const actionStyles =
    signal.action === 'BUY'
      ? {
          border: 'border-emerald-500/40 dark:border-[#00FF88]/30',
          accentBg: 'bg-emerald-500/15 text-emerald-700 dark:text-[#00FF88]',
          icon: <TrendingUp size={15} />,
        }
      : signal.action === 'SELL'
        ? {
            border: 'border-red-500/40 dark:border-red-400/30',
            accentBg: 'bg-red-500/15 text-red-700 dark:text-red-400',
            icon: <TrendingDown size={15} />,
          }
        : {
            border: 'border-amber-500/40 dark:border-amber-400/30',
            accentBg: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
            icon: <Clock size={15} />,
          };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonText);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      const textArea = document.createElement('textarea');
      textArea.value = jsonText;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1800);
    }
  };

  const handleDownloadJson = () => {
    const safeSymbol = (signal.symbol || 'signal').replace(/[^A-Z0-9_-]/gi, '');
    const fileName = `izi_ai_mt5_${safeSymbol}_${signal.action}.json`.toLowerCase();
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className={`mt-3 rounded-xl border ${actionStyles.border} bg-gray-50/90 dark:bg-[#14171a] overflow-hidden text-left shadow-xs`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-gray-200/80 dark:border-[#252a30] bg-white/80 dark:bg-[#191d22]">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold tracking-wide ${actionStyles.accentBg}`}
          >
            {actionStyles.icon}
            <span>{signal.action}</span>
          </span>
          <span className="text-sm font-bold text-gray-900 dark:text-[#e9edef] tracking-tight tabular-nums">
            {signal.symbol}
          </span>
          <span className="text-[11px] font-semibold text-gray-500 dark:text-[#8696a0] uppercase">
            {signal.timeframe}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-semibold tabular-nums">
          <span className="text-gray-500 dark:text-[#8696a0]">
            R:R <strong className="text-gray-900 dark:text-[#e9edef]">{signal.risk_reward}</strong>
          </span>
          <span className="text-gray-400 dark:text-[#4b5563]">·</span>
          <span className="text-gray-500 dark:text-[#8696a0]">
            Risk <strong className="text-gray-900 dark:text-[#e9edef]">{signal.suggested_risk_percent}%</strong>
          </span>
        </div>
      </div>

      {/* Levels Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 text-xs tabular-nums">
        <div className="rounded-lg bg-white dark:bg-[#1c2126] border border-gray-200/70 dark:border-[#262c33] px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-[#8696a0]">
            Entry
          </div>
          <div className="mt-0.5 font-mono font-bold text-gray-900 dark:text-[#e9edef]">
            {formatPrice(signal.entry_price)}
          </div>
        </div>

        <div className="rounded-lg bg-white dark:bg-[#1c2126] border border-red-200/70 dark:border-red-900/40 px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-red-600 dark:text-red-400">
            Stop Loss
          </div>
          <div className="mt-0.5 font-mono font-bold text-red-700 dark:text-red-300">
            {formatPrice(signal.stop_loss)}
          </div>
        </div>

        <div className="rounded-lg bg-white dark:bg-[#1c2126] border border-emerald-200/70 dark:border-emerald-900/40 px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-[#00FF88]">
            TP 1
          </div>
          <div className="mt-0.5 font-mono font-bold text-emerald-700 dark:text-[#00FF88]">
            {formatPrice(signal.take_profit[0])}
          </div>
        </div>

        <div className="rounded-lg bg-white dark:bg-[#1c2126] border border-gray-200/70 dark:border-[#262c33] px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-[#8696a0]">
            {signal.take_profit[1] !== undefined ? 'TP 2 / TP 3' : 'Trend'}
          </div>
          <div className="mt-0.5 font-mono font-bold text-gray-900 dark:text-[#e9edef] truncate">
            {signal.take_profit[1] !== undefined
              ? signal.take_profit.slice(1, 3).map((tp) => formatPrice(tp)).join(' / ')
              : signal.trend}
          </div>
        </div>
      </div>

      {/* Extra Meta Row */}
      {(signal.indicators_observed.length > 0 ||
        signal.support_levels.length > 0 ||
        signal.resistance_levels.length > 0) && (
        <div className="px-3 pb-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600 dark:text-[#9fb0ba]">
          <span>
            <strong className="text-gray-800 dark:text-[#e9edef]">Trend:</strong> {signal.trend}
          </span>
          <span>
            <strong className="text-gray-800 dark:text-[#e9edef]">Order:</strong> {signal.order_type}
          </span>
          {signal.support_levels.length > 0 && (
            <span className="tabular-nums">
              <strong className="text-gray-800 dark:text-[#e9edef]">S:</strong>{' '}
              {signal.support_levels.slice(0, 2).map((n) => formatPrice(n)).join(', ')}
            </span>
          )}
          {signal.resistance_levels.length > 0 && (
            <span className="tabular-nums">
              <strong className="text-gray-800 dark:text-[#e9edef]">R:</strong>{' '}
              {signal.resistance_levels.slice(0, 2).map((n) => formatPrice(n)).join(', ')}
            </span>
          )}
          {signal.indicators_observed.length > 0 && (
            <span>
              <strong className="text-gray-800 dark:text-[#e9edef]">Indicators:</strong>{' '}
              {signal.indicators_observed.slice(0, 4).join(', ')}
            </span>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <div className="px-3 py-2 border-t border-gray-200/80 dark:border-[#252a30] bg-white/60 dark:bg-[#181c20] flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleCopyJson()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#00c49a] text-white transition-colors cursor-pointer"
        >
          {copiedJson ? <Check size={12} /> : <Copy size={12} />}
          <span>{copiedJson ? (isRw ? 'Byakopiwe!' : 'Copied!') : 'Copy MT5 JSON'}</span>
        </button>

        <button
          type="button"
          onClick={handleDownloadJson}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-gray-300 dark:border-[#323942] text-gray-700 dark:text-[#d1d7db] hover:bg-gray-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
        >
          <Download size={12} />
          <span>signal.json</span>
        </button>

        <button
          type="button"
          onClick={() => setShowJson((prev) => !prev)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-gray-300 dark:border-[#323942] text-gray-700 dark:text-[#d1d7db] hover:bg-gray-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
        >
          <Code2 size={12} />
          <span>{showJson ? (isRw ? 'Hisha JSON' : 'Hide JSON') : 'JSON'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenBridge}
          className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#075E54] dark:text-[#00FF88] hover:bg-emerald-500/10 transition-colors cursor-pointer"
        >
          <span>{isRw ? 'MT5 Bridge Guide' : 'MT5 Guide'}</span>
          <ExternalLink size={11} />
        </button>
      </div>

      {/* Expandable JSON Preview */}
      {showJson && (
        <pre className="p-3 text-[11px] leading-relaxed font-mono bg-[#0d1117] text-emerald-300 overflow-x-auto max-h-60 border-t border-gray-200 dark:border-[#252a30]">
          {jsonText}
        </pre>
      )}

      {/* Compact Risk Notice */}
      <div className="px-3 py-1.5 flex items-center gap-1.5 text-[10px] text-amber-700 dark:text-amber-300/90 bg-amber-50/70 dark:bg-amber-950/20 border-t border-amber-200/60 dark:border-amber-900/30">
        <ShieldAlert size={11} className="shrink-0" />
        <span>
          {isRw
            ? 'Ni isesengura rya tekiniki gusa — gerageza kuri Demo mbere yo gukoresha amafaranga nyayo.'
            : 'Technical analysis only — always verify levels and test on a Demo account first.'}
        </span>
      </div>
    </div>
  );
}
