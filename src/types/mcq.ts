export type McqLanguage = 'en' | 'rw' | 'fr';

export type McqDifficulty = 'beginner' | 'intermediate' | 'advanced';

export type McqMode = 'batch' | 'one_by_one';

export type McqOptionId = 'A' | 'B' | 'C' | 'D';

export const MCQ_OPTION_IDS: McqOptionId[] = ['A', 'B', 'C', 'D'];

export interface McqOption {
  id: McqOptionId;
  text: string;
}

export interface McqQuestion {
  id: string;
  question: string;
  options: McqOption[];
  correctOptionIds: McqOptionId[];
  allowMultiple?: boolean;
  explanation: string;
  wrongOptionExplanations?: Partial<Record<McqOptionId, string>>;
  topic: string;
  difficulty: McqDifficulty;
}

export interface McqAnswerRecord {
  selectedOptionIds: McqOptionId[];
  isCorrect: boolean;
  submittedAt: number;
}

export interface NextLessonPreview {
  title: string;
  description: string;
}

export interface McqQuizSession {
  id: string;
  title: string;
  topic: string;
  language: McqLanguage;
  difficulty: McqDifficulty;
  mode: McqMode;
  allowMultiple?: boolean;
  isAutoUnderstanding?: boolean;
  nextLessonPreview?: NextLessonPreview;
  sourceSummary?: string;
  questions: McqQuestion[];
  currentIndex: number;
  answers: Record<string, McqAnswerRecord>;
  completed: boolean;
  showReview: boolean;
  createdAt: number;
  updatedAt: number;
  attemptNumber: number;
}

export type McqIntentAction =
  | 'new_quiz'
  | 'evaluate_pasted_question'
  | 'more_questions'
  | 'harder'
  | 'easier'
  | 'retry_wrong'
  | 'explain_last'
  | 'one_by_one'
  | 'none';

export interface McqPastedQuestion {
  question: string;
  options: McqOption[];
}

export interface McqIntentResult {
  isMcqRequest: boolean;
  action: McqIntentAction;
  questionCount: number;
  difficulty?: McqDifficulty;
  language?: McqLanguage;
  mode?: McqMode;
  allowMultiple?: boolean;
  topic?: string;
  pastedQuestion?: McqPastedQuestion;
  usesDocumentOrContext: boolean;
  confidence: number;
  reason: string;
}

export interface McqConversationMessage {
  sender: 'user' | 'kevin';
  text: string;
}

export interface McqSourceAttachment {
  name?: string;
  mimeType?: string;
  base64?: string;
  textContent?: string;
}

export interface McqScoreSummary {
  total: number;
  answered: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  percentage: number;
  weakTopics: Array<{ topic: string; missed: number }>;
}

export interface QuickReplyOption {
  id: string;
  label: string;
  value?: string;
}

export type AutoCheckPlanMode = 'quiz' | 'quick_replies' | 'none';

export interface AutoCheckPlanResult {
  mode: AutoCheckPlanMode;
  language: McqLanguage;
  questionCount: number; // 0..4
  topicHint?: string;
  trailingQuestion?: string;
  isBinaryYesNo?: boolean;
}

export interface IntakeFormOption {
  id: string;
  label: string;
}

export interface IntakeFormQuestion {
  id: string;
  question: string;
  options: IntakeFormOption[];
  defaultOptionId?: string;
}

export interface IntakeFormSession {
  id: string;
  title: string;
  submitLabel: string;
  language: McqLanguage;
  topic?: string;
  intentType?: 'learn' | 'plan';
  questions: IntakeFormQuestion[];
  selectedOptionIds: Record<string, string>;
  submitted: boolean;
  submittedSummary?: string;
  createdAt: number;
  updatedAt: number;
}


