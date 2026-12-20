import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CandlestickChart,
  Loader2,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { compressImageToAttachment, type AttachmentItem } from '../services/geminiService';
import { buildTradingViewAnalysisPrompt } from '../services/tradingChartService';

interface ChartAnalyzerModalProps {
  isOpen: boolean;
  language?: string;
  onClose: () => void;
  onAnalyze: (prompt: string, attachment: AttachmentItem) => void;
  onOpenMt5Bridge: () => void;
}

const TIMEFRAMES = ['M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
const COMMON_SYMBOLS = ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTCUSD', 'US30', 'NAS100'];

export default function ChartAnalyzerModal({
  isOpen,
  language = 'rw',
  onClose,
  onAnalyze,
  onOpenMt5Bridge,
}: ChartAnalyzerModalProps) {
  const isRw = language === 'rw';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [chartAttachment, setChartAttachment] = useState<AttachmentItem | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [symbolHint, setSymbolHint] = useState('');
  const [timeframeHint, setTimeframeHint] = useState('H1');
  const [riskPercent, setRiskPercent] = useState('1');
  const [accountBalance, setAccountBalance] = useState('');
  const [userNotes, setUserNotes] = useState('');

  const handleImageBlob = async (blob: Blob, name?: string) => {
    if (!blob.type.startsWith('image/')) {
      setErrorMsg(
        isRw
          ? 'Nyamuneka hitamo ifoto ya TradingView chart (PNG, JPG, WebP).'
          : 'Please select a TradingView chart image (PNG, JPG, WebP).'
      );
      return;
    }
    setErrorMsg(null);
    setIsProcessing(true);
    try {
      const attachment = await compressImageToAttachment(blob, {
        name: name || `tradingview_chart_${Date.now()}.png`,
        mimeType: blob.type || 'image/png',
        maxDim: 1600,
        quality: 0.9,
      });
      setChartAttachment(attachment);
    } catch {
      setErrorMsg(
        isRw
          ? 'Ntibyakunze gusoma iyi foto. Gerageza indi screenshot.'
          : 'Failed to read this image. Please try another screenshot.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          e.preventDefault();
          void handleImageBlob(blob, `tradingview_paste_${Date.now()}.png`);
          return;
        }
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      void handleImageBlob(file, file.name);
    }
  };

  const handleSubmit = () => {
    if (!chartAttachment) {
      setErrorMsg(
        isRw
          ? 'Banza ushyiremo cyangwa u-paste screenshot ya TradingView Chart.'
          : 'Upload or paste a TradingView chart screenshot first.'
      );
      return;
    }
    const parsedRisk = Number(riskPercent);
    const prompt = buildTradingViewAnalysisPrompt({
      language,
      symbolHint: symbolHint.trim().toUpperCase(),
      timeframeHint,
      riskPercent: Number.isFinite(parsedRisk) && parsedRisk > 0 ? parsedRisk : 1,
      accountBalance: accountBalance.trim(),
      userNotes: userNotes.trim(),
    });
    onAnalyze(prompt, chartAttachment);
    setChartAttachment(null);
    setUserNotes('');
    setErrorMsg(null);
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[65] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.94, opacity: 0 }}
            transition={{ type: 'spring', damping: 24, stiffness: 300 }}
            onClick={(e) => e.stopPropagation()}
            onPaste={handlePaste}
            tabIndex={-1}
            className="bg-white dark:bg-[#14171a] border border-gray-200 dark:border-[#2a2f35] shadow-2xl rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden focus:outline-none"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-200 dark:border-[#262b31] shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-[#075E54] dark:text-[#00FF88] flex items-center justify-center shrink-0">
                  <CandlestickChart size={19} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold text-gray-900 dark:text-[#e9edef] truncate">
                    {isRw
                      ? 'TradingView Chart Analyzer (Vision AI)'
                      : 'TradingView Chart Analyzer'}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-[#8696a0] truncate">
                    {isRw
                      ? 'Entry, SL/TP, R:R & MT5 JSON Signal'
                      : 'Entry, SL/TP, R:R & MT5 JSON signal'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Chart Analyzer"
                className="p-2 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Upload / Paste Dropzone */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                className={`rounded-xl border-2 border-dashed transition-colors ${
                  chartAttachment
                    ? 'border-emerald-500/50 bg-emerald-500/5 p-2'
                    : 'border-gray-300 dark:border-[#323942] hover:border-[#00a884] bg-gray-50 dark:bg-[#191d22] p-5'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      void handleImageBlob(file, file.name);
                    }
                    e.currentTarget.value = '';
                  }}
                />

                {isProcessing ? (
                  <div className="flex flex-col items-center justify-center py-6 gap-2 text-xs text-gray-500 dark:text-[#8696a0]">
                    <Loader2 size={22} className="animate-spin text-[#00a884]" />
                    <span>{isRw ? 'Gutegura screenshot...' : 'Preparing screenshot...'}</span>
                  </div>
                ) : chartAttachment ? (
                  <div className="relative rounded-lg overflow-hidden bg-black/5 dark:bg-black/40">
                    <img
                      src={chartAttachment.base64}
                      alt="TradingView chart preview"
                      className="w-full max-h-52 object-contain mx-auto"
                    />
                    <div className="absolute top-2 right-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-black/70 text-white hover:bg-black/85 cursor-pointer"
                      >
                        {isRw ? 'Hindura' : 'Replace'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartAttachment(null)}
                        aria-label="Remove chart screenshot"
                        className="p-1.5 rounded-lg bg-red-600/90 text-white hover:bg-red-700 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full flex flex-col items-center justify-center gap-2 text-center cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-full bg-emerald-500/15 text-[#075E54] dark:text-[#00FF88] flex items-center justify-center">
                      <Upload size={20} />
                    </div>
                    <div className="text-sm font-semibold text-gray-800 dark:text-[#e9edef]">
                      {isRw
                        ? 'Shyiramo cyangwa Paste (Ctrl+V) Screenshot'
                        : 'Upload or Paste (Ctrl+V) Chart Screenshot'}
                    </div>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0]">
                      {isRw
                        ? 'TradingView PNG/JPG · candles, S/R, indicators & price axis zigaragara neza'
                        : 'TradingView PNG/JPG · keep price axis, candles & indicators visible'}
                    </p>
                  </button>
                )}
              </div>

              {errorMsg && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">{errorMsg}</p>
              )}

              {/* Optional Chart Metadata */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 dark:text-[#9fb0ba] mb-1">
                    {isRw ? 'Pair / Symbol (si itegeko)' : 'Pair / Symbol (optional)'}
                  </label>
                  <input
                    type="text"
                    value={symbolHint}
                    onChange={(e) => setSymbolHint(e.target.value.toUpperCase())}
                    placeholder="XAUUSD"
                    list="izi-forex-symbols"
                    className="w-full rounded-xl px-3 py-2 text-xs font-semibold bg-gray-100 dark:bg-[#1b1f24] border border-gray-300 dark:border-[#323942] text-gray-900 dark:text-[#e9edef] focus:outline-none focus:border-[#00a884]"
                  />
                  <datalist id="izi-forex-symbols">
                    {COMMON_SYMBOLS.map((sym) => (
                      <option key={sym} value={sym} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 dark:text-[#9fb0ba] mb-1">
                    Timeframe
                  </label>
                  <select
                    value={timeframeHint}
                    onChange={(e) => setTimeframeHint(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-xs font-semibold bg-gray-100 dark:bg-[#1b1f24] border border-gray-300 dark:border-[#323942] text-gray-900 dark:text-[#e9edef] focus:outline-none focus:border-[#00a884] cursor-pointer"
                  >
                    {TIMEFRAMES.map((tf) => (
                      <option key={tf} value={tf}>{tf}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 dark:text-[#9fb0ba] mb-1">
                    {isRw ? 'Risk kuri trade (%)' : 'Risk per trade (%)'}
                  </label>
                  <input
                    type="number"
                    step="0.25"
                    min="0.1"
                    max="5"
                    value={riskPercent}
                    onChange={(e) => setRiskPercent(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-xs font-semibold bg-gray-100 dark:bg-[#1b1f24] border border-gray-300 dark:border-[#323942] text-gray-900 dark:text-[#e9edef] focus:outline-none focus:border-[#00a884]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-600 dark:text-[#9fb0ba] mb-1">
                    {isRw ? 'Balance ya MT5 (optional)' : 'MT5 Balance (optional)'}
                  </label>
                  <input
                    type="text"
                    value={accountBalance}
                    onChange={(e) => setAccountBalance(e.target.value)}
                    placeholder="$1,000"
                    className="w-full rounded-xl px-3 py-2 text-xs font-semibold bg-gray-100 dark:bg-[#1b1f24] border border-gray-300 dark:border-[#323942] text-gray-900 dark:text-[#e9edef] focus:outline-none focus:border-[#00a884]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-gray-600 dark:text-[#9fb0ba] mb-1">
                  {isRw ? 'Icyo wibandaho (optional)' : 'Extra notes (optional)'}
                </label>
                <textarea
                  rows={2}
                  value={userNotes}
                  onChange={(e) => setUserNotes(e.target.value)}
                  placeholder={
                    isRw
                      ? 'Urugero: Nshaka swing setup kuri London session, reba breakout ya resistance...'
                      : 'e.g., Looking for London session breakout or conservative pullback entry...'
                  }
                  className="w-full rounded-xl px-3 py-2 text-xs bg-gray-100 dark:bg-[#1b1f24] border border-gray-300 dark:border-[#323942] text-gray-900 dark:text-[#e9edef] focus:outline-none focus:border-[#00a884] resize-none"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-gray-200 dark:border-[#262b31] bg-gray-50/70 dark:bg-[#181c20] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenMt5Bridge();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#075E54] dark:text-[#00FF88] hover:underline cursor-pointer"
              >
                <Terminal size={13} />
                <span>{isRw ? 'MT5 Bridge Guide' : 'MT5 Bridge Guide'}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-2 rounded-xl text-xs font-semibold text-gray-600 dark:text-[#aeb5bc] hover:bg-gray-200/70 dark:hover:bg-white/5 cursor-pointer"
                >
                  {isRw ? 'Reka' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={!chartAttachment || isProcessing}
                  onClick={handleSubmit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#00c49a] disabled:opacity-50 text-white shadow-sm cursor-pointer"
                >
                  <Sparkles size={14} />
                  <span>{isRw ? 'Sesengura Chart & MT5' : 'Analyze Chart & MT5'}</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
