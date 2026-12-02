import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  Globe,
  ListChecks,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  cleanBase64,
  evaluateWithGeminiDecision1,
  type DecisionQuestionSpec,
  type DecisionRunResponse,
} from '../services/geminiService';

type DecisionPresetId = 'triage' | 'rubric' | 'fact_check' | 'custom';

interface DecisionStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  onVerifyWithGoogleSearch?: (queryText: string) => void;
  onSendSummaryToChat?: (summaryText: string) => void;
  onToast?: (msg: string) => void;
}

interface CustomQuestionItem {
  id: string;
  key: string;
  type: 'noul' | 'choice' | 'score';
  instructions: string;
  optionsText: string; // newline or comma-separated for choice / score
  trueDesc?: string;
  falseDesc?: string;
}

const PRESET_META: Record<
  DecisionPresetId,
  {
    label: string;
    subtitle: string;
    placeholder: string;
    sampleText: string;
    questions: Record<string, DecisionQuestionSpec>;
  }
> = {
  triage: {
    label: 'Gushungura (Triage)',
    subtitle: 'Shyira mu byiciro, upime ubutumwa cyangwa ikibazo cyihutirwa',
    placeholder: 'Andika cyangwa omeza hano ubutumwa (WhatsApp, Email, Support ticket)...',
    sampleText: 'Muraho, nakwishyuye amafaranga kuri konti yanjye kabiri uyu munsi ariko serivisi ntirafunguka. Nimudakemura uyu munsi ndahagarika konti yanjye.',
    questions: {
      is_urgent: {
        type: 'noul',
        instructions: 'Is the sender expressing urgency, anger, or asking for immediate action today?',
        criteria: {
          true_description: 'Time-sensitive issue, outage, double charge, deadline, or urgent frustration.',
          false_description: 'Routine inquiry, casual feedback, or non-urgent question.',
        },
      },
      is_billing_or_payment: {
        type: 'noul',
        instructions: 'Does this message involve money, payment, billing, invoice, refund, or subscription charges?',
      },
      department: {
        type: 'choice',
        instructions: 'Which department should handle this message first?',
        criteria: {
          billing: 'Payments, refunds, invoices, or double charges.',
          technical: 'App bugs, login issues, crashes, or broken features.',
          sales: 'Pricing, plans, partnerships, or new purchases.',
          support: 'General account questions, guidance, or feedback.',
          other: 'Anything outside billing, technical, sales, or general support.',
        },
      },
      priority_level: {
        type: 'score',
        instructions: 'How severe and urgent is this request on the triage priority scale?',
        criteria: [
          'Low: informational message or general appreciation with no blocker.',
          'Normal: standard request that can wait for regular queue processing.',
          'High: blocked user task or payment error needing fast attention today.',
          'Critical: severe outage, financial loss, or imminent customer churn.',
        ],
      },
    },
  },
  rubric: {
    label: 'Amanota (Rubric)',
    subtitle: 'Pima ireme ry’inyandiko, igisubizo, CV, cyangwa ifoto/PDF ukoresheje rubric',
    placeholder: 'Andika inyandiko, code, cyangwa igisubizo ushaka guha amanota (cyangwa ushyireho ifoto/PDF)...',
    sampleText: 'Kigali is the capital city of Rwanda. It has clean streets, growing tech hubs like Kigali Innovation City, and reliable fiber connectivity supporting local startups.',
    questions: {
      is_clear_and_coherent: {
        type: 'noul',
        instructions: 'Is the submitted content clear, coherent, and easy to understand?',
      },
      contains_actionable_detail: {
        type: 'noul',
        instructions: 'Does the content include specific facts, examples, or concrete supporting details?',
      },
      quality_band: {
        type: 'choice',
        instructions: 'Which overall evaluation tier fits this submission best?',
        criteria: {
          excellent: 'Accurate, well-structured, detailed, and ready without major edits.',
          good: 'Solid and accurate overall with only minor improvements needed.',
          needs_revision: 'Partially helpful but missing key clarity, structure, or depth.',
          incomplete: 'Too vague, off-topic, or lacking meaningful substance.',
        },
      },
      overall_score: {
        type: 'score',
        instructions: 'Rate the overall quality and usefulness of this submission from lowest to highest.',
        criteria: [
          '0 - Very Weak: unclear, incorrect, or unusable.',
          '1 - Basic: minimal information with major gaps.',
          '2 - Fair: understandable but needs stronger detail or structure.',
          '3 - Strong: clear, accurate, and well-supported.',
          '4 - Exceptional: thorough, precise, and polished.',
        ],
      },
    },
  },
  fact_check: {
    label: 'Ukuri & Search',
    subtitle: 'Reba niba ikibazo cyangwa inkuru ikeneye Google Search y’ako kanya',
    placeholder: 'Andika ikibazo cyangwa amakuru ushaka kugenzura (mu Kinyarwanda cyangwa mu Cyongereza)...',
    sampleText: 'Umutoza wa Arsenal FC ubu ni nde kandi umukino uheruka warangiye gute?',
    questions: {
      needs_google_search: {
        type: 'noul',
        instructions: 'Does answering or verifying this text require live, up-to-date Google Search / current real-world data rather than timeless static knowledge?',
        criteria: {
          true_description: 'Involves current leaders, coaches, prices, news, recent scores, live events, weather, or mutable real-world facts.',
          false_description: 'Timeless math, grammar, static definitions, greetings, or pure creative writing.',
        },
      },
      is_opinion_rather_than_fact: {
        type: 'noul',
        instructions: 'Is this primarily a personal opinion or subjective preference rather than a verifiable factual claim?',
      },
      topic_domain: {
        type: 'choice',
        instructions: 'Which topic category best describes this text?',
        criteria: {
          news_politics: 'Current events, government, leaders, or public affairs.',
          sports: 'Football, teams, coaches, matches, scores, or athletes.',
          finance_prices: 'Currencies, markets, prices, or economic figures.',
          technology_science: 'Software, AI, devices, science, or medicine.',
          other: 'General everyday topics or anything else.',
        },
      },
      time_sensitivity: {
        type: 'score',
        instructions: 'How quickly does the truth of this topic change over time?',
        criteria: [
          'Timeless: rarely or never changes (math, definitions, history).',
          'Slow-moving: changes only over years.',
          'Dynamic: changes over weeks or months (rosters, versions, officials).',
          'Real-time: changes daily or hourly (live scores, prices, breaking news, weather).',
        ],
      },
    },
  },
  custom: {
    label: 'Ibipimo Byihariye',
    subtitle: 'Iyandikire ibibazo byawe (Yes/No, Amahitamo, cyangwa Amanota)',
    placeholder: 'Andika hano amakuru cyangwa inyandiko yo gusuzuma...',
    sampleText: 'Ndashaka kugura mudasobwa nshya yo gukoraho porogaramu mu Rwanda ku mafaranga ari munsi y’ibihumbi 800 RWF.',
    questions: {},
  },
};

function sanitizeDecisionKey(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
  return cleaned || fallback;
}

const DecisionStudioModal: React.FC<DecisionStudioModalProps> = ({
  isOpen,
  onClose,
  onVerifyWithGoogleSearch,
  onSendSummaryToChat,
  onToast,
}) => {
  const [preset, setPreset] = useState<DecisionPresetId>('triage');
  const [inputText, setInputText] = useState(PRESET_META.triage.sampleText);
  const [attachedFile, setAttachedFile] = useState<{
    name: string;
    mimeType: string;
    base64Data: string;
    previewUrl?: string;
  } | null>(null);
  const [customQuestions, setCustomQuestions] = useState<CustomQuestionItem[]>([
    {
      id: 'cq_1',
      key: 'ready_to_approve',
      type: 'noul',
      instructions: 'Does this request meet all requirements to be approved right away?',
      optionsText: '',
      trueDesc: 'Clear, complete, and reasonable.',
      falseDesc: 'Missing details or unclear.',
    },
    {
      id: 'cq_2',
      key: 'category',
      type: 'choice',
      instructions: 'Which category fits best?',
      optionsText: 'hardware: Computers and devices\nsoftware: Apps and programming\nother: Anything else',
    },
    {
      id: 'cq_3',
      key: 'feasibility',
      type: 'score',
      instructions: 'How feasible is this request from lowest to highest?',
      optionsText: 'Very difficult\nSomewhat challenging\nManageable\nVery straightforward',
    },
  ]);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<DecisionRunResponse | null>(null);

  const handleSelectPreset = (next: DecisionPresetId) => {
    setPreset(next);
    setErrorMsg(null);
    setResult(null);
    if (!inputText.trim() || Object.values(PRESET_META).some((p) => p.sampleText === inputText)) {
      setInputText(PRESET_META[next].sampleText);
    }
  };

  const handleFileAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) {
      onToast?.('⚠️ Shyiramo ifoto (PNG/JPG) cyangwa PDF.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const rawB64 = cleanBase64(dataUrl);
      if (!rawB64) return;
      setAttachedFile({
        name: file.name,
        mimeType: isPdf ? 'application/pdf' : file.type || 'image/jpeg',
        base64Data: rawB64,
        previewUrl: isImage ? dataUrl : undefined,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const buildQuestionsPayload = (): Record<string, DecisionQuestionSpec> | null => {
    if (preset !== 'custom') {
      return PRESET_META[preset].questions;
    }
    const out: Record<string, DecisionQuestionSpec> = {};
    for (let idx = 0; idx < customQuestions.length; idx++) {
      const q = customQuestions[idx];
      const key = sanitizeDecisionKey(q.key, `q_${idx + 1}`);
      const instructions = q.instructions.trim();
      if (!instructions) continue;

      if (q.type === 'noul') {
        out[key] = {
          type: 'noul',
          instructions,
          ...(q.trueDesc?.trim() || q.falseDesc?.trim()
            ? {
                criteria: {
                  ...(q.trueDesc?.trim() ? { true_description: q.trueDesc.trim() } : {}),
                  ...(q.falseDesc?.trim() ? { false_description: q.falseDesc.trim() } : {}),
                },
              }
            : {}),
        };
      } else if (q.type === 'choice') {
        const lines = q.optionsText
          .split(/\r?\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
        const criteria: Record<string, string> = {};
        lines.forEach((line, oIdx) => {
          const colonIdx = line.indexOf(':');
          if (colonIdx > 0) {
            const optKey = sanitizeDecisionKey(line.slice(0, colonIdx), `opt_${oIdx + 1}`);
            criteria[optKey] = line.slice(colonIdx + 1).trim();
          } else {
            const optKey = sanitizeDecisionKey(line.toLowerCase(), `opt_${oIdx + 1}`);
            criteria[optKey] = line;
          }
        });
        if (Object.keys(criteria).length < 2) {
          setErrorMsg(`Ikibazo "${key}" (choice) kigomba kugira amahitamo nibura 2 (rimwe kuri buri murongo).`);
          return null;
        }
        out[key] = { type: 'choice', instructions, criteria };
      } else {
        const levels = q.optionsText
          .split(/\r?\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (levels.length < 2) {
          setErrorMsg(`Ikibazo "${key}" (score) kigomba kugira ibipimo nibura 2 bikurikirana kuva hasi ujya hejuru.`);
          return null;
        }
        out[key] = { type: 'score', instructions, criteria: levels };
      }
    }
    if (Object.keys(out).length === 0) {
      setErrorMsg('Andika nibura ikibazo kimwe gifite amabwiriza.');
      return null;
    }
    return out;
  };

  const handleRunDecision = async () => {
    setErrorMsg(null);
    const trimmed = inputText.trim();
    if (!trimmed && !attachedFile) {
      setErrorMsg('Andika inyandiko cyangwa ushyireho ifoto/PDF mbere yo gusuzuma.');
      return;
    }

    const questions = buildQuestionsPayload();
    if (!questions) return;

    let inputPayload: string | Array<Record<string, any>> = trimmed;
    if (attachedFile) {
      const blocks: Array<Record<string, any>> = [];
      if (trimmed) {
        blocks.push({ type: 'text', text: `${trimmed}\n` });
      }
      if (attachedFile.mimeType === 'application/pdf') {
        blocks.push({
          type: 'document',
          data: attachedFile.base64Data,
          mime_type: 'application/pdf',
        });
      } else {
        blocks.push({
          type: 'image',
          data: attachedFile.base64Data,
          mime_type: attachedFile.mimeType,
          resolution: 'medium',
        });
      }
      inputPayload = blocks;
    }

    setIsLoading(true);
    setResult(null);
    try {
      const response = await evaluateWithGeminiDecision1({
        input: inputPayload,
        questions,
      });
      setResult(response);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ntibyashobotse gukoresha Gemini Decision 1.');
    } finally {
      setIsLoading(false);
    }
  };

  const buildChatSummary = (): string => {
    if (!result?.answers) return '';
    const lines = Object.entries(result.answers).map(([k, ans]) => {
      if (ans.type === 'noul') {
        return `- **${k}**: ${ans.noul >= 0.5 ? 'Yego (Yes)' : 'Oya (No)'} — ${Math.round(ans.noul * 100)}% (Confidence: ${Math.round(ans.confidence * 100)}%)`;
      }
      if (ans.type === 'choice') {
        return `- **${k}**: **${ans.choice}** (Confidence: ${Math.round(ans.confidence * 100)}%)`;
      }
      if (ans.type === 'score') {
        const maxIdx = Math.max(1, Object.keys(ans.legend || {}).length - 1);
        const pct = Math.round((ans.score / maxIdx) * 100);
        return `- **${k}**: ${ans.score.toFixed(2)} / ${maxIdx} (${pct}%, Confidence: ${Math.round(ans.confidence * 100)}%)`;
      }
      return `- **${k}**: ${(ans as any).type}`;
    });
    return `📊 **Isuzuma rya Gemini Decision 1 (${PRESET_META[preset].label})**\n> "${inputText.trim().slice(0, 140)}${inputText.trim().length > 140 ? '...' : ''}"\n\n${lines.join('\n')}`;
  };

  const factNeedsSearch =
    result?.answers?.needs_google_search?.type === 'noul'
      ? result.answers.needs_google_search.noul >= 0.5
      : false;

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-2 sm:p-4 bg-black/70 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            className="w-full max-w-2xl max-h-[92vh] bg-white dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-gray-200 dark:border-[#222e35] bg-[#F0F2F5] dark:bg-[#202c33] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#075E54] to-[#00a884] text-white flex items-center justify-center shrink-0 shadow">
                  <ListChecks size={19} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate">
                      Sort, Score &amp; Decide
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-[#075E54] dark:text-[#00FF88] border border-emerald-500/30 shrink-0">
                      Decision 1
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-[#8696a0] truncate">
                    {PRESET_META[preset].subtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-xl text-gray-500 dark:text-[#8696a0] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                aria-label="Funga"
              >
                <X size={20} />
              </button>
            </div>

            {/* Mode tabs */}
            <div className="px-4 py-2 border-b border-gray-200 dark:border-[#222e35] flex items-center gap-1.5 overflow-x-auto no-scrollbar bg-white dark:bg-[#111b21]">
              {(Object.keys(PRESET_META) as DecisionPresetId[]).map((id) => {
                const active = preset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelectPreset(id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold shrink-0 transition-all cursor-pointer ${
                      active
                        ? 'bg-[#075E54] dark:bg-[#00a884] text-white shadow-sm'
                        : 'bg-gray-100 dark:bg-[#202c33] text-gray-700 dark:text-[#e9edef] hover:bg-gray-200 dark:hover:bg-[#2a3942]'
                    }`}
                  >
                    {PRESET_META[id].label}
                  </button>
                );
              })}
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Input area */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-gray-700 dark:text-[#e9edef]">
                    Icyo ushaka gusuzuma (Text, Ifoto, cyangwa PDF)
                  </label>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-[#202c33] hover:bg-gray-200 dark:hover:bg-[#2a3942] text-[11px] font-semibold text-gray-700 dark:text-[#e9edef] cursor-pointer">
                    <FileUp size={13} className="text-[#00a884]" />
                    <span>Ifoto / PDF</span>
                    <input
                      type="file"
                      accept="image/*,.pdf,application/pdf"
                      className="hidden"
                      onChange={handleFileAttach}
                    />
                  </label>
                </div>

                {attachedFile && (
                  <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-gray-50 dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {attachedFile.previewUrl ? (
                        <img
                          src={attachedFile.previewUrl}
                          alt={attachedFile.name}
                          className="w-10 h-10 rounded-lg object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-red-500/15 text-red-500 flex items-center justify-center text-xs font-bold shrink-0">
                          PDF
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-gray-800 dark:text-white truncate">{attachedFile.name}</p>
                        <p className="text-[10px] text-gray-500 dark:text-[#8696a0]">{attachedFile.mimeType}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachedFile(null)}
                      className="p-1 text-gray-400 hover:text-red-500 cursor-pointer"
                    >
                      <X size={16} />
                    </button>
                  </div>
                )}

                <textarea
                  rows={4}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={PRESET_META[preset].placeholder}
                  className="w-full rounded-xl bg-gray-50 dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none p-3 text-xs sm:text-sm text-gray-900 dark:text-[#e9edef]"
                />
              </div>

              {/* Custom Questions Editor */}
              {preset === 'custom' && (
                <div className="space-y-2.5 border border-gray-200 dark:border-[#222e35] rounded-xl p-3 bg-gray-50/60 dark:bg-[#0b141a]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-800 dark:text-white">
                      Ibibazo byo gusuzuma ({customQuestions.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCustomQuestions((prev) => [
                          ...prev,
                          {
                            id: `cq_${Date.now()}`,
                            key: `check_${prev.length + 1}`,
                            type: 'noul',
                            instructions: '',
                            optionsText: '',
                          },
                        ])
                      }
                      className="px-2.5 py-1 rounded-lg bg-[#00a884] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Plus size={12} /> Ongeraho ikibazo
                    </button>
                  </div>

                  {customQuestions.map((cq, idx) => (
                    <div
                      key={cq.id}
                      className="p-2.5 rounded-xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={cq.key}
                          onChange={(e) =>
                            setCustomQuestions((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item))
                            )
                          }
                          placeholder="Izina (urugero: urgency)"
                          className="flex-1 bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] rounded-lg px-2.5 py-1 text-xs text-gray-900 dark:text-white"
                        />
                        <select
                          value={cq.type}
                          onChange={(e) =>
                            setCustomQuestions((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, type: e.target.value as 'noul' | 'choice' | 'score' } : item
                              )
                            )
                          }
                          className="bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] rounded-lg px-2 py-1 text-xs font-semibold text-gray-800 dark:text-white"
                        >
                          <option value="noul">Yes / No (noul)</option>
                          <option value="choice">Hitamo (choice)</option>
                          <option value="score">Amanota (score)</option>
                        </select>
                        {customQuestions.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setCustomQuestions((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 text-gray-400 hover:text-red-500 cursor-pointer"
                            aria-label="Siba ikibazo"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={cq.instructions}
                        onChange={(e) =>
                          setCustomQuestions((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, instructions: e.target.value } : item))
                          )
                        }
                        placeholder="Andika ikibazo cyuzuye (mu Cyongereza cyangwa mu Kinyarwanda)..."
                        className="w-full bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] rounded-lg px-2.5 py-1.5 text-xs text-gray-900 dark:text-white"
                      />
                      {(cq.type === 'choice' || cq.type === 'score') && (
                        <textarea
                          rows={3}
                          value={cq.optionsText}
                          onChange={(e) =>
                            setCustomQuestions((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, optionsText: e.target.value } : item))
                            )
                          }
                          placeholder={
                            cq.type === 'choice'
                              ? 'Andika buri cyiciro ku murongo wacyo (urugero:\nbilling: Ibyerekeye kwishyura\ntechnical: Ibibazo bya tekiniki\nother: Ibindi)'
                              : 'Andika ibipimo kuva hasi ujya hejuru (rimwe ku murongo):\nBiri hasi cyane\nBiraringaniye\nByiza\nByiza cyane'
                          }
                          className="w-full bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] rounded-lg px-2.5 py-1.5 text-xs text-gray-900 dark:text-white"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Run button */}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleRunDecision()}
                  disabled={isLoading}
                  className="px-4 py-2 rounded-xl bg-[#075E54] hover:bg-[#128C7E] dark:bg-[#00a884] dark:hover:bg-[#008f6f] disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer shadow-md"
                >
                  {isLoading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                  <span>{isLoading ? 'Turi gusuzuma...' : 'Suzuma ubu (Run Decision 1)'}</span>
                </button>
              </div>

              {/* Error banner */}
              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Results */}
              {result?.answers && (
                <div className="space-y-3 pt-2 border-t border-gray-200 dark:border-[#222e35]">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#075E54] dark:text-[#00FF88]">
                      <CheckCircle2 size={15} />
                      <span>Ibisubizo bya Gemini Decision 1</span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-gray-500 dark:text-[#8696a0]">
                      <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-[#202c33] font-mono">
                        output tokens: {result.usage?.total_output_tokens ?? 0}
                      </span>
                      {typeof result.usage?.total_input_tokens === 'number' && (
                        <span className="px-2 py-0.5 rounded-full bg-gray-100 dark:bg-[#202c33] font-mono">
                          input: {result.usage.total_input_tokens}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5">
                    {Object.entries(result.answers).map(([qKey, ans]) => {
                      const confidencePct = Math.round((ans.confidence || 0) * 100);
                      if (ans.type === 'noul') {
                        const yesPct = Math.round(ans.noul * 100);
                        const isTrue = ans.noul >= 0.5;
                        return (
                          <div
                            key={qKey}
                            className="p-3 rounded-xl bg-gray-50 dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-gray-800 dark:text-white font-mono">
                                {qKey}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  isTrue
                                    ? 'bg-emerald-500/20 text-[#075E54] dark:text-[#00FF88]'
                                    : 'bg-gray-200 dark:bg-[#111b21] text-gray-700 dark:text-gray-300'
                                }`}
                              >
                                {isTrue ? 'YEGO (TRUE)' : 'OYA (FALSE)'} • {yesPct}%
                              </span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-gray-200 dark:bg-[#111b21] overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-[#075E54] to-[#00FF88] transition-all"
                                style={{ width: `${yesPct}%` }}
                              />
                            </div>
                            <p className="text-[11px] text-gray-500 dark:text-[#8696a0]">
                              P(true) = {ans.noul.toFixed(3)} · Confidence: {confidencePct}%
                            </p>
                          </div>
                        );
                      }

                      if (ans.type === 'choice') {
                        const sortedProbs = Object.entries(ans.probabilities || {}).sort(([, a], [, b]) => b - a);
                        return (
                          <div
                            key={qKey}
                            className="p-3 rounded-xl bg-gray-50 dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-gray-800 dark:text-white font-mono">
                                {qKey}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/15 text-sky-700 dark:text-sky-300">
                                {ans.choice} ({confidencePct}%)
                              </span>
                            </div>
                            <div className="space-y-1">
                              {sortedProbs.map(([opt, prob]) => {
                                const pct = Math.round(prob * 100);
                                return (
                                  <div key={opt} className="space-y-0.5">
                                    <div className="flex items-center justify-between text-[11px]">
                                      <span className="font-medium text-gray-700 dark:text-gray-200">{opt}</span>
                                      <span className="font-mono text-gray-500 dark:text-[#8696a0]">{pct}%</span>
                                    </div>
                                    <div className="w-full h-1.5 rounded-full bg-gray-200 dark:bg-[#111b21] overflow-hidden">
                                      <div
                                        className={`h-full rounded-full ${
                                          opt === ans.choice ? 'bg-[#00a884]' : 'bg-gray-400 dark:bg-gray-600'
                                        }`}
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }

                      if (ans.type === 'score') {
                        const maxIdx = Math.max(1, Object.keys(ans.legend || {}).length - 1);
                        const normPct = Math.round((ans.score / maxIdx) * 100);
                        const topEntry = Object.entries(ans.probabilities || {}).sort(([, a], [, b]) => b - a)[0];
                        const topLabel = topEntry?.[0] ? ans.legend?.[topEntry[0]] : undefined;
                        return (
                          <div
                            key={qKey}
                            className="p-3 rounded-xl bg-gray-50 dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-gray-800 dark:text-white font-mono">
                                {qKey}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                {ans.score.toFixed(2)} / {maxIdx} ({normPct}%)
                              </span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-gray-200 dark:bg-[#111b21] overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-amber-500 to-[#00FF88]"
                                style={{ width: `${normPct}%` }}
                              />
                            </div>
                            {topLabel && (
                              <p className="text-[11px] text-gray-700 dark:text-gray-200">
                                <span className="font-semibold">Urwego nyamukuru:</span> {topLabel} (Confidence: {confidencePct}%)
                              </p>
                            )}
                          </div>
                        );
                      }

                      return null;
                    })}
                  </div>

                  {/* Quick actions */}
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {preset === 'fact_check' && factNeedsSearch && onVerifyWithGoogleSearch && inputText.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          onVerifyWithGoogleSearch(inputText.trim());
                          onClose();
                        }}
                        className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Globe size={14} />
                        <span>Shakisha kuri Google ubu</span>
                      </button>
                    )}
                    {onSendSummaryToChat && (
                      <button
                        type="button"
                        onClick={() => {
                          const summary = buildChatSummary();
                          if (summary) {
                            onSendSummaryToChat(summary);
                            onClose();
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-gray-100 dark:bg-[#202c33] hover:bg-gray-200 dark:hover:bg-[#2a3942] text-gray-800 dark:text-white text-xs font-bold cursor-pointer"
                      >
                        Shyira ibisubizo muri Chat
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

export default DecisionStudioModal;
