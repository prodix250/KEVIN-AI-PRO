import React, { useMemo } from 'react';
import { CheckCircle2, ClipboardList, Send } from 'lucide-react';
import type { IntakeFormSession } from '../types/mcq';
import {
  buildIntakeFormSubmissionSummary,
  compactIntakeOptionValue,
  compactIntakeQuestionKey,
  getIntakeFormUiStrings,
} from '../services/intakeFormService';

interface InteractiveFormCardProps {
  form: IntakeFormSession;
  disabled?: boolean;
  onUpdateForm: (nextForm: IntakeFormSession) => void;
  onSubmitForm: (submittedForm: IntakeFormSession, summaryText: string) => void;
}

export const InteractiveFormCard: React.FC<InteractiveFormCardProps> = ({
  form,
  disabled = false,
  onUpdateForm,
  onSubmitForm,
}) => {
  const strings = useMemo(() => getIntakeFormUiStrings(form.language), [form.language]);

  const handleSelectOption = (questionId: string, optionId: string) => {
    if (form.submitted || disabled) return;
    const nextForm: IntakeFormSession = {
      ...form,
      selectedOptionIds: {
        ...form.selectedOptionIds,
        [questionId]: optionId,
      },
      updatedAt: Date.now(),
    };
    onUpdateForm(nextForm);
  };

  const handleSubmit = () => {
    if (form.submitted || disabled) return;
    // Ensure every question has a sensible selection (fallback to default/first option)
    const finalizedSelections: Record<string, string> = { ...form.selectedOptionIds };
    for (const q of form.questions) {
      if (!finalizedSelections[q.id]) {
        finalizedSelections[q.id] = q.defaultOptionId || q.options[0]?.id || '';
      }
    }
    const baseNext: IntakeFormSession = {
      ...form,
      selectedOptionIds: finalizedSelections,
      updatedAt: Date.now(),
    };
    const summaryText = buildIntakeFormSubmissionSummary(baseNext);
    const submittedForm: IntakeFormSession = {
      ...baseNext,
      submitted: true,
      submittedSummary: summaryText,
    };
    onSubmitForm(submittedForm, summaryText);
  };

  // ---------------------------------------------------------------------------
  // Locked / Submitted Summary State
  // ---------------------------------------------------------------------------
  if (form.submitted) {
    return (
      <div className="mt-2.5 w-full max-w-full rounded-2xl border border-emerald-500/25 dark:border-[#00FF88]/20 bg-white/95 dark:bg-[#141a1f] text-gray-900 dark:text-[#e9edef] shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-200/80 dark:border-[#243038] bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-[#00FF88] flex items-center justify-center shrink-0">
              <CheckCircle2 size={16} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold leading-tight truncate text-gray-900 dark:text-white">
                {form.title}
              </div>
              <div className="text-[11px] text-gray-500 dark:text-[#8696a0] leading-snug">
                {strings.submittedNote}
              </div>
            </div>
          </div>
          <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-[#00FF88] text-[10px] font-bold uppercase tracking-wide">
            <CheckCircle2 size={11} />
            <span>{strings.submittedBadge}</span>
          </span>
        </div>

        <div className="px-4 py-3 flex flex-wrap gap-2">
          {form.questions.map((q) => {
            const chosenId = form.selectedOptionIds[q.id] || q.defaultOptionId || q.options[0]?.id;
            const chosenOpt = q.options.find((o) => o.id === chosenId) || q.options[0];
            if (!chosenOpt) return null;
            const shortKey = compactIntakeQuestionKey(q.question, form.language);
            const shortVal = compactIntakeOptionValue(chosenOpt.label);
            return (
              <div
                key={q.id}
                title={`${q.question} — ${chosenOpt.label}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-gray-200/80 dark:border-[#2a3740] bg-gray-50/80 dark:bg-[#1a2228] text-xs max-w-full"
              >
                <span className="font-medium text-gray-500 dark:text-[#8696a0] whitespace-nowrap">
                  {shortKey}:
                </span>
                <span className="font-bold text-[#075E54] dark:text-[#00FF88] truncate">
                  {shortVal}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Active Interactive Multi-Question Radio Form Card
  // ---------------------------------------------------------------------------
  return (
    <div className="mt-2.5 w-full max-w-full rounded-2xl border border-gray-200/90 dark:border-[#2c3942] bg-white/95 dark:bg-[#141a1f] text-gray-900 dark:text-[#e9edef] shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-gray-200/80 dark:border-[#243038] bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-xl bg-[#075E54]/12 dark:bg-[#00FF88]/15 text-[#075E54] dark:text-[#00FF88] flex items-center justify-center shrink-0">
          <ClipboardList size={16} />
        </div>
        <div className="min-w-0">
          <h4 className="text-sm sm:text-[15px] font-bold text-gray-900 dark:text-white leading-tight break-words">
            {form.title}
          </h4>
          <p className="text-[11px] sm:text-xs text-gray-500 dark:text-[#8696a0] leading-snug mt-0.5">
            {strings.subtitle}
          </p>
        </div>
      </div>

      {/* Numbered Radio Questions */}
      <div className="p-4 space-y-5">
        {form.questions.map((q, qIdx) => {
          const selectedId =
            form.selectedOptionIds[q.id] || q.defaultOptionId || q.options[0]?.id;

          return (
            <div key={q.id} className="space-y-2.5">
              <div className="text-xs sm:text-[13.5px] font-bold text-gray-900 dark:text-white leading-snug break-words">
                <span className="text-[#075E54] dark:text-[#00FF88] mr-1.5">{qIdx + 1}.</span>
                {q.question}
              </div>

              <div role="radiogroup" aria-label={q.question} className="space-y-1.5">
                {q.options.map((opt) => {
                  const isSelected = selectedId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      disabled={disabled}
                      onClick={() => handleSelectOption(q.id, opt.id)}
                      className={`w-full text-left rounded-xl border px-3 py-2.5 flex items-center gap-3 transition-all touch-manipulation cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.995] ${
                        isSelected
                          ? 'border-[#075E54] dark:border-[#00FF88] bg-[#075E54]/8 dark:bg-[#00FF88]/10 text-gray-900 dark:text-white ring-1 ring-[#075E54]/20 dark:ring-[#00FF88]/20'
                          : 'border-gray-200 dark:border-[#2a3740] bg-gray-50/70 dark:bg-[#1a2228] hover:border-[#075E54]/45 dark:hover:border-[#00FF88]/35 text-gray-800 dark:text-[#d1d7db]'
                      }`}
                    >
                      {/* Crisp custom radio indicator (◉ / ○) */}
                      <span
                        aria-hidden="true"
                        className={`w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'border-[#075E54] dark:border-[#00FF88]'
                            : 'border-gray-400 dark:border-[#5f707b]'
                        }`}
                      >
                        {isSelected && (
                          <span className="w-2.5 h-2.5 rounded-full bg-[#075E54] dark:bg-[#00FF88]" />
                        )}
                      </span>
                      <span className="text-xs sm:text-[13.5px] leading-snug break-words flex-1 font-medium">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* Single Prominent Submit Button */}
        <div className="pt-1">
          <button
            type="button"
            disabled={disabled}
            onClick={handleSubmit}
            className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-full bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#029475] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer touch-manipulation active:scale-[0.98]"
          >
            <span>{form.submitLabel}</span>
            <Send size={14} className="shrink-0 opacity-90" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default InteractiveFormCard;
