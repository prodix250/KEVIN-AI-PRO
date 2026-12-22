import { useState } from 'react';
import { ShieldAlert, TrendingUp, TrendingDown, Check, X, Loader2, AlertTriangle } from 'lucide-react';
import { openMt5BridgeTrade, type Mt5TradeOpenPayload } from '../services/mt5BridgeService';

interface Mt5TradeConfirmationCardProps {
  payload: Mt5TradeOpenPayload;
  accountMode?: 'DEMO' | 'REAL';
  language?: string;
  onSuccess?: (result: any) => void;
  onError?: (error: string) => void;
}

export default function Mt5TradeConfirmationCard({
  payload,
  accountMode = 'DEMO',
  language = 'rw',
  onSuccess,
  onError,
}: Mt5TradeConfirmationCardProps) {
  const [status, setStatus] = useState<'idle' | 'executing' | 'success' | 'failed'>('idle');
  const [resultMessage, setResultMessage] = useState<string>('');
  const isRw = language === 'rw';

  const isBuy = payload.side === 'BUY';
  const isReal = accountMode === 'REAL';

  const handleConfirmExecute = async () => {
    setStatus('executing');
    setResultMessage('');
    try {
      const res = await openMt5BridgeTrade({
        ...payload,
        dry_run: false, // User confirmed execution
      });
      setStatus('success');
      const ticketNum = res?.ticket || res?.order || 'OK';
      const msg = isRw
        ? `Trade yoherejwe neza kuri MT5! Ticket #${ticketNum}`
        : `Trade successfully executed on MT5! Ticket #${ticketNum}`;
      setResultMessage(msg);
      if (onSuccess) onSuccess(res);
    } catch (err: any) {
      setStatus('failed');
      const errText = err?.message || String(err);
      setResultMessage(errText);
      if (onError) onError(errText);
    }
  };

  return (
    <div className="mt-3 rounded-xl border border-amber-500/40 dark:border-amber-500/30 bg-white dark:bg-[#14171a] overflow-hidden text-left shadow-md">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/40">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
            isReal
              ? 'bg-red-500/15 text-red-700 dark:text-red-400 border border-red-500/30'
              : 'bg-emerald-500/15 text-emerald-700 dark:text-[#00FF88] border border-emerald-500/30'
          }`}>
            <ShieldAlert size={13} />
            <span>{isReal ? 'REAL ACCOUNT (LIVE MONEY)' : 'DEMO ACCOUNT (PRACTICE)'}</span>
          </span>
        </div>
        <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
          {isRw ? 'Genzura mbere yo kwemeza' : 'Confirmation Required'}
        </span>
      </div>

      {/* Body */}
      <div className="p-3.5 space-y-2.5 text-xs">
        <div className="flex items-center justify-between font-bold text-sm text-gray-900 dark:text-white">
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-extrabold ${
              isBuy ? 'bg-emerald-500/20 text-emerald-700 dark:text-[#00FF88]' : 'bg-red-500/20 text-red-700 dark:text-red-400'
            }`}>
              {isBuy ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
              <span>{payload.side}</span>
            </span>
            <span>{payload.symbol}</span>
          </div>
          <span className="font-mono text-gray-700 dark:text-[#d1d7db]">
            {payload.volume} {isRw ? 'Lots' : 'lots'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
          <div className="p-2 rounded-lg bg-gray-50 dark:bg-[#1c2126] border border-gray-200 dark:border-[#262c33]">
            <div className="text-[10px] text-gray-500 dark:text-[#8696a0] font-sans">Stop Loss</div>
            <div className="font-bold text-red-600 dark:text-red-400 mt-0.5">{payload.sl ?? '—'}</div>
          </div>
          <div className="p-2 rounded-lg bg-gray-50 dark:bg-[#1c2126] border border-gray-200 dark:border-[#262c33]">
            <div className="text-[10px] text-gray-500 dark:text-[#8696a0] font-sans">Take Profit</div>
            <div className="font-bold text-emerald-600 dark:text-[#00FF88] mt-0.5">{payload.tp ?? '—'}</div>
          </div>
          <div className="p-2 rounded-lg bg-gray-50 dark:bg-[#1c2126] border border-gray-200 dark:border-[#262c33]">
            <div className="text-[10px] text-gray-500 dark:text-[#8696a0] font-sans">Comment</div>
            <div className="font-bold text-gray-800 dark:text-[#e9edef] truncate mt-0.5">{payload.comment || 'Izi AI Signal'}</div>
          </div>
        </div>

        {isReal && (
          <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40 text-[11px] text-red-700 dark:text-red-300 flex items-start gap-1.5">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>
              {isRw
                ? 'URI KURI KONTI NYAYO (REAL). Genzura neza ko washizeho Stop Loss n\'ingano ya lot ikwiye.'
                : 'YOU ARE ON A LIVE REAL ACCOUNT. Ensure Stop Loss and lot size are verified before confirming.'}
            </span>
          </div>
        )}

        {status === 'success' && (
          <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40 text-[11px] text-emerald-700 dark:text-[#00FF88] flex items-center gap-2">
            <Check size={14} className="shrink-0" />
            <span className="font-medium">{resultMessage}</span>
          </div>
        )}

        {status === 'failed' && (
          <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/40 text-[11px] text-red-700 dark:text-red-400 flex items-center gap-2">
            <X size={14} className="shrink-0" />
            <span className="font-medium">{resultMessage}</span>
          </div>
        )}

        {/* Action Buttons */}
        {status !== 'success' && (
          <div className="pt-1 flex items-center gap-2">
            <button
              type="button"
              disabled={status === 'executing'}
              onClick={() => void handleConfirmExecute()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#00c49a] text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              {status === 'executing' ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>{isRw ? 'Gushyira muri MT5...' : 'Executing on MT5...'}</span>
                </>
              ) : (
                <>
                  <Check size={14} />
                  <span>{isRw ? 'Emeza & Ohereza kuri MT5' : 'Confirm & Send to MT5'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={status === 'executing'}
              onClick={() => setStatus('failed')}
              className="px-3 py-2 rounded-xl text-xs font-semibold border border-gray-300 dark:border-[#323942] text-gray-700 dark:text-[#d1d7db] hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer"
            >
              {isRw ? 'Hagarika' : 'Cancel'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
