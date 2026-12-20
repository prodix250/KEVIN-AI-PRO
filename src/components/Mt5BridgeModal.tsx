import { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  Code2,
  Copy,
  Download,
  MessageSquare,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';
import {
  buildMt5PythonBridgeScript,
  getMt5IntegrationPrompts,
} from '../services/tradingChartService';

interface Mt5BridgeModalProps {
  isOpen: boolean;
  language?: string;
  onClose: () => void;
  onUsePrompt: (prompt: string) => void;
}

type BridgeTab = 'setup' | 'script' | 'prompts';

export default function Mt5BridgeModal({
  isOpen,
  language = 'rw',
  onClose,
  onUsePrompt,
}: Mt5BridgeModalProps) {
  const [activeTab, setActiveTab] = useState<BridgeTab>('setup');
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedPromptId, setCopiedPromptId] = useState<string | null>(null);

  const isRw = language === 'rw';
  const scriptCode = buildMt5PythonBridgeScript();
  const prompts = getMt5IntegrationPrompts(language);

  const copyText = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const area = document.createElement('textarea');
        area.value = text;
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
        return true;
      } catch {
        return false;
      }
    }
  };

  const handleCopyScript = async () => {
    if (await copyText(scriptCode)) {
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 1800);
    }
  };

  const handleDownloadScript = () => {
    const blob = new Blob([scriptCode], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'izi_ai_mt5_bridge.py';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyPrompt = async (id: string, prompt: string) => {
    if (await copyText(prompt)) {
      setCopiedPromptId(id);
      window.setTimeout(() => setCopiedPromptId(null), 1600);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.94, opacity: 0 }}
            transition={{ type: 'spring', damping: 24, stiffness: 300 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#14171a] border border-gray-200 dark:border-[#2a2f35] shadow-2xl rounded-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-gray-200 dark:border-[#262b31] shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-[#075E54] dark:text-[#00FF88] flex items-center justify-center shrink-0">
                  <Terminal size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold text-gray-900 dark:text-[#e9edef] truncate">
                    {isRw
                      ? 'Guhuza Izi AI na MetaTrader 5 (MT5)'
                      : 'MetaTrader 5 (MT5) Python Bridge'}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-[#8696a0] truncate">
                    {isRw
                      ? 'Balance, Open Positions & JSON Signal Execution'
                      : 'Account balance, open positions & JSON signal execution'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close MT5 Bridge Guide"
                className="p-2 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Tabs */}
            <div className="px-5 pt-3 flex items-center gap-2 border-b border-gray-200 dark:border-[#262b31] shrink-0">
              {[
                { id: 'setup' as const, label: isRw ? 'Amabwiriza' : 'Setup Guide' },
                { id: 'script' as const, label: 'Python Bridge (.py)' },
                { id: 'prompts' as const, label: isRw ? 'Prompts za MT5' : 'MT5 Prompts' },
              ].map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                      active
                        ? 'border-[#00a884] text-[#075E54] dark:text-[#00FF88]'
                        : 'border-transparent text-gray-500 dark:text-[#8696a0] hover:text-gray-800 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Content */}
            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {activeTab === 'setup' && (
                <>
                  <div className="rounded-xl p-3.5 bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                    <ShieldAlert size={16} className="shrink-0 mt-0.5" />
                    <div>
                      <strong>{isRw ? 'Umutekano mbere ya byose:' : 'Safety First:'}</strong>{' '}
                      {isRw
                        ? 'Script itangira ifite DRY_RUN = True kugira ngo itohereza trade nyayo utabanje kugenzura. Banza uyigerageze kuri Demo Account ya MT5 mbere yo gukoresha Real Account.'
                        : 'The bridge script defaults to DRY_RUN = True so no real order is executed automatically. Always test on an MT5 Demo account first before considering live trading.'}
                    </div>
                  </div>

                  <ol className="space-y-3 text-xs sm:text-[13px] text-gray-700 dark:text-[#d1d7db] leading-relaxed list-decimal list-inside">
                    <li>
                      <strong>{isRw ? 'Funga MetaTrader 5 kuri Windows PC:' : 'Open MT5 on Windows PC:'}</strong>{' '}
                      {isRw
                        ? 'Injira kuri Demo account yawe maze wemere "Algo Trading" hejuru muri toolbar ya MT5.'
                        : 'Sign into your MT5 Demo account and enable the "Algo Trading" button in the top toolbar.'}
                    </li>
                    <li>
                      <strong>{isRw ? 'Shyiraho Python package ya MT5:' : 'Install the MetaTrader5 Python package:'}</strong>
                      <pre className="mt-1.5 rounded-lg bg-[#0d1117] text-emerald-300 px-3 py-2 font-mono text-[11px] overflow-x-auto">
                        pip install MetaTrader5
                      </pre>
                    </li>
                    <li>
                      <strong>{isRw ? 'Kuramo MT5 JSON na Python Script:' : 'Export signal JSON and bridge script:'}</strong>{' '}
                      {isRw
                        ? 'Kanda "signal.json" kuri Trading Setup card igaragara muri chat, ubike hamwe na "izi_ai_mt5_bridge.py" mu bubiko bumwe.'
                        : 'Download signal.json from any AI setup card in chat and place it in the same folder as izi_ai_mt5_bridge.py.'}
                    </li>
                    <li>
                      <strong>{isRw ? 'Koresha Bridge Script:' : 'Run the bridge:'}</strong>
                      <pre className="mt-1.5 rounded-lg bg-[#0d1117] text-emerald-300 px-3 py-2 font-mono text-[11px] overflow-x-auto">
                        python izi_ai_mt5_bridge.py
                      </pre>
                      <p className="mt-1 text-xs text-gray-500 dark:text-[#8696a0]">
                        {isRw
                          ? 'Izerekana Balance, Equity, Free Margin, Open Positions zawe, hamwe na lot size ikwiye mbere yo kwemeza trade.'
                          : 'It prints your Balance, Equity, Free Margin, Open Positions, and calculated risk-based lot size before sending any trade.'}
                      </p>
                    </li>
                  </ol>

                  <div className="pt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('script')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] text-white cursor-pointer"
                    >
                      <Code2 size={14} />
                      <span>{isRw ? 'Reba Python Script' : 'View Python Script'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('prompts')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-gray-300 dark:border-[#323942] text-gray-700 dark:text-[#d1d7db] hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer"
                    >
                      <MessageSquare size={14} />
                      <span>{isRw ? 'Prompts z\'isoko & MT5' : 'MT5 Analysis Prompts'}</span>
                    </button>
                  </div>
                </>
              )}

              {activeTab === 'script' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-mono text-gray-600 dark:text-[#9fb0ba]">
                      izi_ai_mt5_bridge.py
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyScript()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] text-white cursor-pointer"
                      >
                        {copiedScript ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedScript ? (isRw ? 'Byakopiwe!' : 'Copied!') : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadScript}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-gray-300 dark:border-[#323942] text-gray-700 dark:text-[#d1d7db] hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer"
                      >
                        <Download size={13} />
                        <span>Download .py</span>
                      </button>
                    </div>
                  </div>
                  <pre className="p-3.5 rounded-xl bg-[#0d1117] text-emerald-300 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-[52vh] border border-[#252a30]">
                    {scriptCode}
                  </pre>
                </div>
              )}

              {activeTab === 'prompts' && (
                <div className="space-y-3">
                  {prompts.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-gray-200 dark:border-[#2a2f35] bg-gray-50 dark:bg-[#191d22] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-xs sm:text-[13px] font-bold text-gray-900 dark:text-[#e9edef]">
                            {item.title}
                          </h4>
                          <p className="text-[11px] text-gray-500 dark:text-[#8696a0]">
                            {item.description}
                          </p>
                        </div>
                      </div>
                      <pre className="text-[11px] whitespace-pre-wrap font-sans text-gray-700 dark:text-[#cbd5e1] bg-white dark:bg-[#12161a] border border-gray-200/70 dark:border-[#262b31] rounded-lg p-2.5">
                        {item.prompt}
                      </pre>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onUsePrompt(item.prompt);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] text-white cursor-pointer"
                        >
                          <MessageSquare size={12} />
                          <span>{isRw ? 'Shyira muri Chat' : 'Send to Chat'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopyPrompt(item.id, item.prompt)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold border border-gray-300 dark:border-[#323942] text-gray-700 dark:text-[#d1d7db] hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer"
                        >
                          {copiedPromptId === item.id ? <Check size={12} /> : <Copy size={12} />}
                          <span>{copiedPromptId === item.id ? (isRw ? 'Byakopiwe' : 'Copied') : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
