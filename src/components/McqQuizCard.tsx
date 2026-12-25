import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  HelpCircle,
  ListChecks,
  PlusCircle,
  RotateCcw,
  Sparkles,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import type { McqOptionId, McqQuizSession } from '../types/mcq';
import {
  buildRestartQuiz,
  computeMcqScoreSummary,
  getMcqUiStrings,
  submitMcqAnswer,
} from '../services/mcqService';

interface McqQuizCardProps {
  quiz: McqQuizSession;
  onUpdateQuiz: (nextQuiz: McqQuizSession) => void;
  onRetryWrong?: (quiz: McqQuizSession) => void;
  onStartNewQuiz?: (quiz: McqQuizSession) => void;
  onRequestFurtherExplanations?: (quiz: McqQuizSession) => void;
  onRequestHarder?: (quiz: McqQuizSession) => void;
  onContinueLesson?: (quiz: McqQuizSession) => void;
  onRequestMore?: (quiz: McqQuizSession) => void;
}

export const McqQuizCard: React.FC<McqQuizCardProps> = ({
  quiz,
  onUpdateQuiz,
  onRetryWrong,
  onStartNewQuiz,
  onRequestFurtherExplanations,
  onRequestHarder,
  onContinueLesson,
  onRequestMore,
}) => {
  const strings = useMemo(() => getMcqUiStrings(quiz.language), [quiz.language]);
  const summary = useMemo(() => computeMcqScoreSummary(quiz), [quiz]);

  const safeIndex = Math.min(Math.max(0, quiz.currentIndex), Math.max(0, quiz.questions.length - 1));
  const currentQuestion = quiz.questions[safeIndex];
  const submittedRecord = currentQuestion ? quiz.answers[currentQuestion.id] : undefined;

  // Ephemeral selection state before the user submits the active question
  const [draftSelection, setDraftSelection] = useState<McqOptionId[]>([]);

  const activeSelection = submittedRecord ? submittedRecord.selectedOptionIds : draftSelection;

  const difficultyLabel =
    quiz.difficulty === 'beginner'
      ? strings.beginner
      : quiz.difficulty === 'advanced'
        ? strings.advanced
        : strings.intermediate;

  const difficultyClasses =
    quiz.difficulty === 'beginner'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-[#00FF88] border-emerald-500/30'
      : quiz.difficulty === 'advanced'
        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';

  const handleToggleOption = (optionId: McqOptionId) => {
    if (submittedRecord || !currentQuestion) return;
    if (currentQuestion.allowMultiple) {
      setDraftSelection((prev) =>
        prev.includes(optionId) ? prev.filter((id) => id !== optionId) : [...prev, optionId]
      );
    } else {
      setDraftSelection([optionId]);
    }
  };

  const handleSubmit = () => {
    if (!currentQuestion || submittedRecord || draftSelection.length === 0) return;
    const nextQuiz = submitMcqAnswer(quiz, currentQuestion.id, draftSelection);
    if (nextQuiz === quiz) return;
    setDraftSelection([]);
    onUpdateQuiz(nextQuiz);
  };

  const handleNext = () => {
    setDraftSelection([]);
    if (safeIndex + 1 < quiz.questions.length) {
      onUpdateQuiz({
        ...quiz,
        currentIndex: safeIndex + 1,
        updatedAt: Date.now(),
      });
    } else {
      onUpdateQuiz({
        ...quiz,
        completed: true,
        showReview: false,
        updatedAt: Date.now(),
      });
    }
  };

  const handleJumpToQuestion = (idx: number) => {
    setDraftSelection([]);
    onUpdateQuiz({
      ...quiz,
      currentIndex: idx,
      completed: false,
      showReview: false,
      updatedAt: Date.now(),
    });
  };

  const handleRestart = () => {
    setDraftSelection([]);
    onUpdateQuiz(buildRestartQuiz(quiz));
  };

  const handleToggleReview = (show: boolean) => {
    onUpdateQuiz({
      ...quiz,
      showReview: show,
      updatedAt: Date.now(),
    });
  };

  const scoreToneClasses =
    summary.percentage >= 80
      ? 'text-emerald-600 dark:text-[#00FF88]'
      : summary.percentage >= 50
        ? 'text-amber-600 dark:text-amber-300'
        : 'text-rose-600 dark:text-rose-400';

  const progressPct = quiz.questions.length > 0
    ? Math.round((summary.answered / quiz.questions.length) * 100)
    : 0;

  // ---------------------------------------------------------------------------
  // Results & Review Screens
  // ---------------------------------------------------------------------------
  if (quiz.completed) {
    const incorrectQuestions = quiz.questions.filter(
      (q) => quiz.answers[q.id] && !quiz.answers[q.id].isCorrect
    );
    const reviewList = incorrectQuestions.length > 0 ? incorrectQuestions : quiz.questions;

    return (
      <div className="mt-2.5 w-full max-w-full rounded-2xl border border-emerald-500/25 dark:border-[#00FF88]/20 bg-white/95 dark:bg-[#141a1f] text-gray-900 dark:text-[#e9edef] shadow-sm overflow-hidden">
        {/* Header */}
        <div className="px-3.5 py-3 border-b border-gray-200/80 dark:border-[#243038] bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-[#00FF88] flex items-center justify-center shrink-0">
              {quiz.showReview ? <BookOpen size={16} /> : <Award size={16} />}
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold leading-tight truncate">
                {quiz.showReview
                  ? incorrectQuestions.length > 0
                    ? strings.reviewWrong
                    : strings.reviewAll
                  : strings.resultsTitle}
              </div>
              <div className="text-[11px] text-gray-500 dark:text-[#8696a0] truncate">
                {quiz.title}
                {quiz.attemptNumber > 1 ? ` • ${strings.attemptLabel(quiz.attemptNumber)}` : ''}
              </div>
            </div>
          </div>
          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wide ${difficultyClasses}`}>
            {quiz.isAutoUnderstanding ? strings.testUnderstandingBadge : difficultyLabel}
          </span>
        </div>

        {quiz.showReview ? (
          <div className="p-3.5 space-y-3">
            <button
              type="button"
              onClick={() => handleToggleReview(false)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#075E54] dark:text-[#00FF88] hover:underline cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>{strings.backToResults}</span>
            </button>

            <div className="space-y-3">
              {reviewList.map((q) => {
                const rec = quiz.answers[q.id];
                const qIndex = quiz.questions.findIndex((item) => item.id === q.id);
                const chosenLabels = rec
                  ? rec.selectedOptionIds
                      .map((id) => `${id}) ${q.options.find((o) => o.id === id)?.text || ''}`)
                      .join(', ')
                  : '—';
                const correctLabels = q.correctOptionIds
                  .map((id) => `${id}) ${q.options.find((o) => o.id === id)?.text || ''}`)
                  .join(', ');

                return (
                  <div
                    key={q.id}
                    className={`rounded-xl border p-3 space-y-2 ${
                      rec?.isCorrect
                        ? 'border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/15'
                        : 'border-rose-500/30 bg-rose-50/50 dark:bg-rose-950/15'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[11px] font-bold text-gray-500 dark:text-[#aebac1]">
                        {strings.questionLabel(qIndex + 1, quiz.questions.length)} • {q.topic}
                      </span>
                      {rec?.isCorrect ? (
                        <CheckCircle2 size={15} className="text-emerald-600 dark:text-[#00FF88] shrink-0" />
                      ) : (
                        <XCircle size={15} className="text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs sm:text-[13px] font-semibold text-gray-900 dark:text-white leading-relaxed break-words">
                      {q.question}
                    </p>
                    <div className="text-[11px] sm:text-xs space-y-1 pt-0.5">
                      <div className={rec?.isCorrect ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}>
                        <strong>{strings.yourAnswer}:</strong> {chosenLabels}
                      </div>
                      {!rec?.isCorrect && (
                        <div className="text-emerald-700 dark:text-[#00FF88]">
                          <strong>{strings.correctAnswerIs}</strong> {correctLabels}
                        </div>
                      )}
                      <p className="text-gray-700 dark:text-[#d1d7db] leading-relaxed pt-1">
                        <strong>{strings.explanationLabel}</strong> {q.explanation}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="p-3.5 sm:p-4 space-y-4">
            {/* Hero score */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200/80 dark:border-[#243038] p-3.5">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-[#8696a0]">
                  {quiz.topic}
                </div>
                <div className={`text-3xl font-black tracking-tight ${scoreToneClasses}`}>
                  {summary.percentage}%
                </div>
                <div className="text-xs font-semibold text-gray-600 dark:text-[#aebac1]">
                  {summary.correct} / {summary.total}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                <div className="px-2.5 py-2 rounded-lg bg-white dark:bg-[#1b262d] border border-gray-200/70 dark:border-[#2a3942]">
                  <div className="text-[10px] text-gray-500 dark:text-[#8696a0]">{strings.totalLabel}</div>
                  <div className="text-sm font-bold">{summary.total}</div>
                </div>
                <div className="px-2.5 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                  <div className="text-[10px] text-emerald-700 dark:text-emerald-300">{strings.correctLabel}</div>
                  <div className="text-sm font-bold text-emerald-700 dark:text-[#00FF88]">{summary.correct}</div>
                </div>
                <div className="px-2.5 py-2 rounded-lg bg-rose-500/10 border border-rose-500/20">
                  <div className="text-[10px] text-rose-700 dark:text-rose-300">{strings.incorrectLabel}</div>
                  <div className="text-sm font-bold text-rose-700 dark:text-rose-400">{summary.incorrect}</div>
                </div>
                <div className="px-2.5 py-2 rounded-lg bg-gray-100 dark:bg-[#1b262d] border border-gray-200/70 dark:border-[#2a3942]">
                  <div className="text-[10px] text-gray-500 dark:text-[#8696a0]">{strings.unansweredLabel}</div>
                  <div className="text-sm font-bold">{summary.unanswered}</div>
                </div>
              </div>
            </div>

            {quiz.isAutoUnderstanding && (
              <div
                className={`rounded-xl border p-3 text-xs sm:text-[13px] leading-relaxed space-y-1.5 ${
                  summary.incorrect === 0 && summary.unanswered === 0
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-100'
                    : 'border-teal-500/30 bg-teal-500/10 text-teal-950 dark:text-teal-100'
                }`}
              >
                <div className="font-bold flex items-center gap-1.5">
                  <Sparkles size={14} className="shrink-0 text-emerald-600 dark:text-[#00FF88]" />
                  <span>
                    {summary.incorrect === 0 && summary.unanswered === 0
                      ? quiz.language === 'rw'
                        ? `${summary.correct}/${summary.total} — Wabisobanukiwe neza! Komereza aho.`
                        : quiz.language === 'fr'
                          ? `${summary.correct}/${summary.total} — Bravo ! Vous avez parfaitement compris.`
                          : `${summary.correct}/${summary.total} — You nailed it! Great understanding.`
                      : summary.correct > 0
                        ? quiz.language === 'rw'
                          ? `${summary.correct}/${summary.total} — Wakoze neza! Dore icyo wakwongera kwitaho:`
                          : quiz.language === 'fr'
                            ? `${summary.correct}/${summary.total} — Bon progrès ! Voici le point à revoir :`
                            : `${summary.correct}/${summary.total} — Nice progress! Here’s what to revisit:`
                        : quiz.language === 'rw'
                          ? `${summary.correct}/${summary.total} — Nta kibazo! Reba ibi bisobanuro wongere ugerageze:`
                          : quiz.language === 'fr'
                            ? `${summary.correct}/${summary.total} — Pas de souci ! Revoyez ces points clés :`
                            : `${summary.correct}/${summary.total} — No worries! Review these key points:`}
                  </span>
                </div>
                {incorrectQuestions.length > 0 && (
                  <ul className="list-disc pl-4 space-y-1 text-xs opacity-95">
                    {incorrectQuestions.slice(0, 3).map((mq) => (
                      <li key={mq.id}>
                        <strong>{mq.topic}:</strong> {mq.explanation}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Weak topics */}
            <div className="rounded-xl bg-gray-50/80 dark:bg-[#111b21]/80 border border-gray-200/80 dark:border-[#243038] p-3">
              <div className="text-xs font-bold flex items-center gap-1.5 text-gray-800 dark:text-white mb-1.5">
                {summary.weakTopics.length > 0 ? (
                  <AlertCircle size={14} className="text-amber-500 shrink-0" />
                ) : (
                  <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                )}
                <span>{strings.weakTopicsTitle}</span>
              </div>
              {summary.weakTopics.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {summary.weakTopics.map((wt) => (
                    <span
                      key={wt.topic}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/25 text-[11px] font-semibold text-amber-800 dark:text-amber-200"
                    >
                      <span>{wt.topic}</span>
                      <span className="opacity-75">({wt.missed})</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-emerald-700 dark:text-[#00FF88] font-medium">
                  {strings.allMasteredNote}
                </p>
              )}
            </div>

            {/* Primary Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleRestart}
                className="min-h-[42px] px-3 py-2 rounded-xl bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#029475] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer touch-manipulation"
              >
                <RotateCcw size={14} />
                <span>{strings.retryQuiz}</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleReview(true)}
                className="min-h-[42px] px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-[#202c33] dark:hover:bg-[#2a3942] border border-gray-300 dark:border-[#374248] text-gray-800 dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer touch-manipulation"
              >
                <ListChecks size={14} />
                <span>{incorrectQuestions.length > 0 ? strings.reviewWrong : strings.reviewAll}</span>
              </button>

              {onStartNewQuiz && (
                <button
                  type="button"
                  onClick={() => onStartNewQuiz(quiz)}
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-[#202c33] dark:hover:bg-[#2a3942] border border-gray-300 dark:border-[#374248] text-gray-800 dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer touch-manipulation"
                >
                  <PlusCircle size={14} />
                  <span>{strings.newQuiz}</span>
                </button>
              )}

              {onRequestFurtherExplanations && (
                <button
                  type="button"
                  onClick={() => onRequestFurtherExplanations(quiz)}
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-teal-500/12 hover:bg-teal-500/20 border border-teal-500/30 text-teal-800 dark:text-teal-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer touch-manipulation"
                >
                  <Sparkles size={14} />
                  <span>{strings.furtherExplanations}</span>
                </button>
              )}
            </div>

            {/* Primary Continue Lesson CTA */}
            {onContinueLesson && (
              <button
                type="button"
                onClick={() => onContinueLesson(quiz)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#075E54] to-teal-600 hover:from-[#0a7a6d] hover:to-teal-500 dark:from-[#00a884] dark:to-emerald-500 dark:hover:from-[#029475] dark:hover:to-emerald-400 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer touch-manipulation"
              >
                <span>{strings.continueBtn}</span>
                <ArrowRight size={15} />
              </button>
            )}

            {/* Extra Follow-up Actions */}
            {(incorrectQuestions.length > 0 && onRetryWrong) || (!onContinueLesson && onRequestHarder) || onRequestMore ? (
              <div className="pt-2 border-t border-gray-200/80 dark:border-[#243038] flex flex-wrap gap-2">
                {incorrectQuestions.length > 0 && onRetryWrong && (
                  <button
                    type="button"
                    onClick={() => onRetryWrong(quiz)}
                    className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/25 cursor-pointer"
                  >
                    {strings.reviewWrong} ({incorrectQuestions.length})
                  </button>
                )}
                {!onContinueLesson && onRequestHarder && quiz.difficulty !== 'advanced' && (
                  <button
                    type="button"
                    onClick={() => onRequestHarder(quiz)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 dark:bg-[#202c33] dark:hover:bg-[#2a3942] border border-gray-300 dark:border-[#374248] text-gray-700 dark:text-[#d1d7db] cursor-pointer"
                  >
                    <TrendingUp size={12} />
                    <span>{strings.harderBtn}</span>
                  </button>
                )}
                {onRequestMore && (
                  <button
                    type="button"
                    onClick={() => onRequestMore(quiz)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-gray-100 hover:bg-gray-200 dark:bg-[#202c33] dark:hover:bg-[#2a3942] border border-gray-300 dark:border-[#374248] text-gray-700 dark:text-[#d1d7db] cursor-pointer"
                  >
                    <PlusCircle size={12} />
                    <span>{strings.moreBtn}</span>
                  </button>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
    );
  }

  if (!currentQuestion) return null;

  // ---------------------------------------------------------------------------
  // Active Interactive Question Screen
  // ---------------------------------------------------------------------------
  return (
    <div className="mt-2.5 w-full max-w-full rounded-2xl border border-emerald-500/25 dark:border-[#00FF88]/20 bg-white/95 dark:bg-[#141a1f] text-gray-900 dark:text-[#e9edef] shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-gray-200/80 dark:border-[#243038] bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#075E54]/12 dark:bg-[#00FF88]/15 text-[#075E54] dark:text-[#00FF88] text-[11px] font-bold whitespace-nowrap">
              <HelpCircle size={12} />
              <span>{strings.questionLabel(safeIndex + 1, quiz.questions.length)}</span>
            </span>
            <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${difficultyClasses}`}>
              {difficultyLabel}
            </span>
            {quiz.isAutoUnderstanding && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-teal-500/30 bg-teal-500/15 text-teal-700 dark:text-teal-300 text-[10px] font-bold whitespace-nowrap">
                <Sparkles size={10} />
                <span>{strings.testUnderstandingBadge}</span>
              </span>
            )}
            {quiz.mode === 'one_by_one' && (
              <span className="px-2 py-0.5 rounded-md border border-sky-500/30 bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[10px] font-bold whitespace-nowrap">
                {strings.oneByOneBadge}
              </span>
            )}
          </div>
          <span className="text-[11px] font-mono font-semibold text-gray-500 dark:text-[#8696a0] whitespace-nowrap">
            {strings.answeredProgress(summary.answered, summary.total)}
          </span>
        </div>

        {/* Thin progress track */}
        <div className="h-1.5 w-full rounded-full bg-gray-200/90 dark:bg-[#243038] overflow-hidden">
          <div
            className="h-full bg-[#075E54] dark:bg-[#00FF88] transition-all duration-300 rounded-full"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Compact question navigator dots only in batch mode (one-by-one waits for each answer before advancing) */}
        {quiz.mode !== 'one_by_one' && quiz.questions.length > 1 && quiz.questions.length <= 15 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {quiz.questions.map((q, idx) => {
              const rec = quiz.answers[q.id];
              const isCurrent = idx === safeIndex;
              const cls = rec
                ? rec.isCorrect
                  ? 'bg-emerald-500 text-white border-emerald-600'
                  : 'bg-rose-500 text-white border-rose-600'
                : isCurrent
                  ? 'bg-[#075E54] dark:bg-[#00a884] text-white border-[#075E54] dark:border-[#00FF88]'
                  : 'bg-white dark:bg-[#202c33] text-gray-600 dark:text-[#aebac1] border-gray-300 dark:border-[#374248]';
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => handleJumpToQuestion(idx)}
                  aria-label={strings.questionLabel(idx + 1, quiz.questions.length)}
                  className={`w-6 h-6 rounded-md border text-[10px] font-bold flex items-center justify-center transition-colors cursor-pointer touch-manipulation ${cls} ${
                    isCurrent ? 'ring-2 ring-emerald-500/40' : ''
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Question Body */}
      <div className="p-3.5 sm:p-4 space-y-3">
        <div className="space-y-1">
          {currentQuestion.topic && (
            <div className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 uppercase tracking-wide">
              {currentQuestion.topic}
            </div>
          )}
          <h4 className="text-sm sm:text-[15px] font-bold text-gray-900 dark:text-white leading-relaxed break-words">
            {currentQuestion.question}
          </h4>
          {currentQuestion.allowMultiple && !submittedRecord && (
            <p className="text-[11px] text-gray-500 dark:text-[#8696a0] italic">
              {strings.multiSelectHint}
            </p>
          )}
        </div>

        {/* Selectable Options (compact 2-column layout for binary A/B checks, stacked for 3-4 options) */}
        <div
          className={
            currentQuestion.options.length === 2
              ? 'grid grid-cols-1 sm:grid-cols-2 gap-2'
              : 'space-y-2'
          }
        >
          {currentQuestion.options.map((opt) => {
            const isSelected = activeSelection.includes(opt.id);
            const isCorrectOption = currentQuestion.correctOptionIds.includes(opt.id);

            let containerCls =
              'border-gray-200 dark:border-[#2e3a42] bg-gray-50/70 dark:bg-[#1a2228] hover:border-[#075E54]/50 dark:hover:border-[#00FF88]/40 text-gray-900 dark:text-[#e9edef]';
            let badgeCls =
              'bg-white dark:bg-[#243038] text-gray-700 dark:text-[#d1d7db] border-gray-300 dark:border-[#3b4a54]';

            if (!submittedRecord && isSelected) {
              containerCls =
                'border-[#075E54] dark:border-[#00FF88] bg-[#075E54]/10 dark:bg-[#00FF88]/10 text-gray-900 dark:text-white ring-1 ring-[#075E54]/30 dark:ring-[#00FF88]/30';
              badgeCls =
                'bg-[#075E54] dark:bg-[#00a884] text-white border-transparent';
            } else if (submittedRecord) {
              if (isCorrectOption) {
                containerCls =
                  'border-emerald-500 bg-emerald-500/12 dark:bg-emerald-500/15 text-emerald-950 dark:text-emerald-100';
                badgeCls = 'bg-emerald-600 text-white border-transparent';
              } else if (isSelected && !isCorrectOption) {
                containerCls =
                  'border-rose-500 bg-rose-500/12 dark:bg-rose-500/15 text-rose-950 dark:text-rose-100';
                badgeCls = 'bg-rose-600 text-white border-transparent';
              } else {
                containerCls =
                  'border-gray-200/70 dark:border-[#243038] bg-gray-50/40 dark:bg-[#161c21] text-gray-500 dark:text-[#8696a0]';
              }
            }

            return (
              <button
                key={opt.id}
                type="button"
                disabled={Boolean(submittedRecord)}
                onClick={() => handleToggleOption(opt.id)}
                className={`w-full min-h-[48px] text-left rounded-xl border px-3 py-2.5 flex items-start gap-2.5 transition-all touch-manipulation ${
                  submittedRecord ? 'cursor-default' : 'cursor-pointer active:scale-[0.99]'
                } ${containerCls}`}
              >
                <span
                  className={`w-7 h-7 rounded-lg border text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 ${badgeCls}`}
                >
                  {submittedRecord && isCorrectOption ? (
                    <Check size={14} strokeWidth={3} />
                  ) : submittedRecord && isSelected && !isCorrectOption ? (
                    <XCircle size={14} />
                  ) : (
                    opt.id
                  )}
                </span>
                <span className="text-xs sm:text-[13.5px] leading-snug break-words flex-1 pt-1">
                  {opt.text}
                </span>
              </button>
            );
          })}
        </div>

        {/* Post-submission Feedback & Educational Explanation */}
        {submittedRecord && (
          <div
            className={`rounded-xl border p-3 space-y-1.5 text-xs sm:text-[13px] ${
              submittedRecord.isCorrect
                ? 'border-emerald-500/35 bg-emerald-50/80 dark:bg-emerald-950/25 text-emerald-950 dark:text-emerald-100'
                : 'border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/25 text-rose-950 dark:text-rose-100'
            }`}
          >
            <div className="flex items-center gap-1.5 font-bold">
              {submittedRecord.isCorrect ? (
                <CheckCircle2 size={16} className="text-emerald-600 dark:text-[#00FF88] shrink-0" />
              ) : (
                <XCircle size={16} className="text-rose-600 dark:text-rose-400 shrink-0" />
              )}
              <span>
                {submittedRecord.isCorrect ? strings.correctTitle : strings.incorrectTitle}
              </span>
            </div>

            {!submittedRecord.isCorrect && (
              <p className="text-xs font-semibold">
                {strings.correctAnswerIs}{' '}
                <span className="underline">
                  {currentQuestion.correctOptionIds
                    .map((id) => `${id}) ${currentQuestion.options.find((o) => o.id === id)?.text || ''}`)
                    .join(', ')}
                </span>
              </p>
            )}

            <p className="leading-relaxed break-words opacity-95">
              <strong>{strings.explanationLabel}</strong> {currentQuestion.explanation}
            </p>

            {!submittedRecord.isCorrect &&
              currentQuestion.wrongOptionExplanations &&
              submittedRecord.selectedOptionIds.some(
                (id) => currentQuestion.wrongOptionExplanations?.[id]
              ) && (
                <div className="pt-1 border-t border-rose-500/20 text-xs space-y-0.5">
                  <div className="font-semibold">{strings.whyWrongLabel}</div>
                  {submittedRecord.selectedOptionIds.map((id) => {
                    const why = currentQuestion.wrongOptionExplanations?.[id];
                    if (!why) return null;
                    return (
                      <p key={id} className="opacity-90 leading-snug">
                        <strong>{id}:</strong> {why}
                      </p>
                    );
                  })}
                </div>
              )}
          </div>
        )}

        {/* Primary Action Footer */}
        <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
          {!submittedRecord ? (
            <button
              type="button"
              disabled={draftSelection.length === 0}
              onClick={handleSubmit}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#029475] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-bold shadow-sm transition-colors cursor-pointer touch-manipulation"
            >
              {strings.submitAnswer}
            </button>
          ) : (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleNext}
                className="flex-1 sm:flex-none min-h-[44px] px-5 py-2.5 rounded-xl bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] dark:hover:bg-[#029475] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer touch-manipulation"
              >
                <span>
                  {safeIndex + 1 < quiz.questions.length ? strings.nextQuestion : strings.seeResults}
                </span>
                <ArrowRight size={15} />
              </button>

              {quiz.mode === 'one_by_one' && onRequestMore && safeIndex + 1 === quiz.questions.length && (
                <button
                  type="button"
                  onClick={() => onRequestMore(quiz)}
                  className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-[#202c33] dark:hover:bg-[#2a3942] border border-gray-300 dark:border-[#374248] text-gray-800 dark:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
                >
                  <PlusCircle size={14} />
                  <span>{strings.nextQuestion}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default McqQuizCard;
