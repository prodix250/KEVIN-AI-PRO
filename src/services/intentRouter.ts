import type { McqIntentResult, McqLanguage, McqQuizSession } from '../types/mcq';
import {
  extractExplicitImageClause,
  isImageGenerationRequest,
} from './geminiService';
import { detectMcqIntent } from './mcqService';

export type AppMessageIntent =
  | 'DOCUMENT_GENERATION'
  | 'QUIZ_GENERATION'
  | 'IMAGE_GENERATION'
  | 'DOCUMENT_ANALYSIS'
  | 'NORMAL_CHAT';

export interface AppIntentRoutingResult {
  primaryIntent: AppMessageIntent;
  alsoGenerateImage: boolean;
  imagePrompt?: string;
  mcqIntent: McqIntentResult;
  reason: string;
}

export interface ClassifyAppMessageIntentParams {
  message: string;
  shouldGenerateDocumentFile?: boolean;
  hasActiveQuiz: boolean;
  activeQuiz?: McqQuizSession | null;
  hasAttachments?: boolean;
  previousAssistantMessage?: string;
  preferredLanguage?: McqLanguage;
}

const EXPLICIT_DOC_EXPORT_REGEX =
  /\b(?:create|generate|make|export|build|prepare|write|save|convert(?:\s+\S+)?\s+to)\s+(?:me\s+|us\s+)?(?:a\s+|an\s+)?(?:pdf|docx|word\s+(?:file|document)|pptx|powerpoint|presentation|excel|xlsx|spreadsheet)\b|\b(?:as|into|to)\s+(?:a\s+)?(?:pdf|docx|word\s+(?:file|doc|document)|pptx|powerpoint|excel|xlsx)\b/i;

/**
 * Conflict-free intent router for Izi AI chat messages.
 *
 * Strict priority order:
 *   1. DOCUMENT_GENERATION  (PDF / DOCX / PPTX / XLSX exports, including MCQ PDFs)
 *   2. QUIZ_GENERATION      (interactive MCQs & pasted A/B/C/D questions — ALWAYS before image gen)
 *   3. IMAGE_GENERATION     (explicit image-creation commands only)
 *   4. DOCUMENT_ANALYSIS    (uploaded attachments without file-export or quiz requests)
 *   5. NORMAL_CHAT          (ordinary conversation & explanations)
 */
export function classifyAppMessageIntent(
  params: ClassifyAppMessageIntentParams
): AppIntentRoutingResult {
  const raw = String(params.message || '').trim();
  const hasAttachments = Boolean(params.hasAttachments);

  const emptyMcq: McqIntentResult = {
    isMcqRequest: false,
    action: 'none',
    questionCount: 5,
    language: params.preferredLanguage || params.activeQuiz?.language || 'en',
    usesDocumentOrContext: false,
    confidence: 0,
    reason: 'not_evaluated',
  };

  // 1. DOCUMENT_GENERATION takes highest priority (e.g., TEST 6: "Create a PDF containing 10 MCQs...")
  if (params.shouldGenerateDocumentFile || EXPLICIT_DOC_EXPORT_REGEX.test(raw)) {
    return {
      primaryIntent: 'DOCUMENT_GENERATION',
      alsoGenerateImage: false,
      mcqIntent: {
        ...emptyMcq,
        reason: 'explicit_document_export',
      },
      reason: 'explicit_document_generation',
    };
  }

  // 2. QUIZ_GENERATION runs strictly BEFORE image generation (prevents words like "images" in option C
  //    from ever hijacking a quiz or pasted A/B/C/D question into image generation).
  const mcqIntent = detectMcqIntent({
    message: raw,
    hasActiveQuiz: params.hasActiveQuiz,
    activeQuiz: params.activeQuiz,
    hasAttachments,
    previousAssistantMessage: params.previousAssistantMessage,
    preferredLanguage: params.preferredLanguage,
  });

  if (mcqIntent.isMcqRequest) {
    // Only attach a co-requested image task when the user explicitly wrote a separate
    // image-generation command alongside a non-pasted quiz request (e.g.,
    // "Give me 5 MCQs about networking and generate an image of a router").
    const explicitImageClause =
      mcqIntent.action !== 'evaluate_pasted_question'
        ? extractExplicitImageClause(raw)
        : null;

    return {
      primaryIntent: 'QUIZ_GENERATION',
      alsoGenerateImage: Boolean(explicitImageClause),
      ...(explicitImageClause ? { imagePrompt: explicitImageClause } : {}),
      mcqIntent,
      reason: mcqIntent.reason,
    };
  }

  // 3. IMAGE_GENERATION only triggers on explicit image-creation commands when no attachments are present
  if (!hasAttachments && isImageGenerationRequest(raw)) {
    return {
      primaryIntent: 'IMAGE_GENERATION',
      alsoGenerateImage: false,
      imagePrompt: raw,
      mcqIntent,
      reason: 'explicit_image_generation',
    };
  }

  // 4. DOCUMENT_ANALYSIS when user attached documents without requesting export or quiz
  if (hasAttachments) {
    return {
      primaryIntent: 'DOCUMENT_ANALYSIS',
      alsoGenerateImage: false,
      mcqIntent,
      reason: 'attachment_analysis',
    };
  }

  // 5. NORMAL_CHAT fallback
  return {
    primaryIntent: 'NORMAL_CHAT',
    alsoGenerateImage: false,
    mcqIntent,
    reason: 'normal_conversation',
  };
}
