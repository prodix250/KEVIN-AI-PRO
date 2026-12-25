/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useState, useEffect, useRef, useMemo } from 'react';
import { Send, Paperclip, MoreVertical, Search, Phone, Video, Smile, Settings, X, Menu, Plus, Trash2, Camera as CameraIcon, Image as ImageIcon, FileText, Check, CheckCheck, Bot, Sparkles, Info, Copy, ClipboardPaste, Download, Sun, Moon, Pencil, MessageSquare, Clock, History, AlertTriangle, Key, ShieldCheck, ExternalLink, User, Volume2, UserPlus, Upload, ChevronRight, Globe, ChevronDown, Pause, Play, RotateCcw, Square, Loader2, Newspaper, Eye, EyeOff, Mail, Trophy, Lock, ArrowRight, ArrowUp, Pin, Brain, Zap, FolderOpen, AudioLines, ZoomIn, Minus, Maximize2, Minimize2, Palette, TrendingUp, RefreshCw, RefreshCcw, Languages, CandlestickChart, Terminal } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { App as CapApp } from '@capacitor/app';
import { Camera as CapCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { sendMessageToGemini, generateImagePrompt, generateAIImage, cleanImagePrompt, cleanBase64, compressImageToAttachment, readNativeCompressedImage, playWhatsAppSound, AttachmentItem, DeviceAction, getUserCustomApiKey, setUserCustomApiKey, getGeminiKeysPool, setGeminiKeysPool, clearAllGeminiApiKeys, consumeLegacyLocalStorageApiKeys, purgeLegacyLocalStorageApiKeys, GeminiKeysPool, getGeminiApiKeysArray, isCapacitorApkRuntime, isElectronDesktopRuntime, isKevinPhotoRequest, getKevinPhotoUrl, runDeviceAction, executeDeviceAction, loadChatHistory, saveChatHistory, getAgentPermissions, saveAgentPermissions, getWhatsAppAutoReplyState, formatRemainingPauseDuration, getNativeAgentStatus, getAgentOutbox, appendAgentOutbox, clearAgentOutbox, transcribeAudioWithSTT, generateWhatsAppAutoReply, getSavedContacts, saveContact, deleteSavedContact, importContactsFromVcfText, importContactsFromDevice, sanitizePhoneNumber, formatWhatsAppPhoneNumber, isLikelyPhoneNumber, AgentPermissions, NativeAgentStatus, AgentOutboxItem, SavedContact, GroundingSource, playSongInLarkPlayer, executeLarkPlayerCommand, executeAudiomackCommand, getDeviceSongs, DeviceSong, resolveApiEndpoint, AdvancedAiSettings, ADVANCED_AI_SETTINGS_STORAGE_KEY, DEFAULT_ADVANCED_AI_SETTINGS, getAdvancedAiSettings, saveAdvancedAiSettings } from './services/geminiService';
import { extractTextFromFile } from './services/fileExtractionService';
import MarkdownRenderer from './components/MarkdownRenderer';
import ChatComposerInput, { type ChatComposerHandle } from './components/ChatComposerInput';
import AssistantOverlay from './components/AssistantOverlay';
import EmailReplyModal from './components/EmailReplyModal';
import WhatsAppReplyModal from './components/WhatsAppReplyModal';
import LiveScoreModal from './components/LiveScoreModal';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import LibraryModal from './components/LibraryModal';
import GoogleDriveModal from './components/GoogleDriveModal';
import LiveVoiceModal, { type LiveTranscriptTurn } from './components/LiveVoiceModal';
import { signInWithGoogleAccount } from './services/gmailService';
import {
  backfillLibraryFromChatSessions,
  compressImageDataUrlForLibrary,
  createLibraryFolderInCloud,
  deleteLibraryItemInCloud,
  extractLibraryFileContentViaApi,
  fetchLibraryItemFullContent,
  fetchUserLibraryMetadataPage,
  resetLibraryServiceCache,
  subscribeToUserLibraryInCloud,
  updateLibraryItemFolderInCloud,
  upsertLibraryItemInCloud,
  useGoogleCloudLibraryIntegration,
  getCachedGoogleDriveFiles,
  getCachedGoogleDriveToken,
  fetchGoogleDriveFileText,
  fetchGoogleDriveLinksContext,
  extractGoogleDriveUrlsFromText,
  searchAllGoogleDriveForAi,
  type GoogleDriveRemoteFile,
  type LibraryItem,
} from './services/libraryService';
import { downloadAIImage } from './utils/download';
import { getNewsCustomInstructions, initDailyNewsDelivery, isDailyNewsEnabled, markAllCurrentNewsSlotsCleared, NEWS_ENABLED_STORAGE_KEY, NEWS_PENDING_TOAST_EVENT, saveNewsCustomInstructions, setDailyNewsEnabledLocal } from './services/dailyNewsService';
import type { DailyNewsBriefing } from './services/dailyNewsConfig';
import {
  DEFAULT_FOREX_MONITOR_SETTINGS,
  FOREX_CHANNEL_SESSION_ID,
  FOREX_CHANNEL_TITLE,
  FOREX_LANGUAGE_OPTIONS,
  FOREX_PAIR_FILTER_OPTIONS,
  type ForexMarketUpdate,
  type ForexMonitorLanguage,
  type ForexMonitorSettings,
  type XauUsdSpotQuote,
  clampForexIntervalMinutes,
  normalizeForexLanguage,
  normalizeForexWatchedPairs,
  sanitizeForexSeenHashes,
} from './services/forexUpdatesConfig';
import {
  FOREX_LAST_CHECK_STORAGE_KEY,
  FOREX_NATIVE_RECEIVED_EVENT,
  FOREX_NOTIFICATION_TAPPED_EVENT,
  FOREX_SEEN_HASHES_STORAGE_KEY,
  FOREX_SETTINGS_STORAGE_KEY,
  FOREX_UNREAD_COUNT_STORAGE_KEY,
  FOREX_UPDATE_EVENT,
  appendStoredForexSeenHashes,
  cleanForexMarkdownText,
  clearLocalForexData,
  consumeNativePendingForexUpdates,
  fetchLiveGoldSpotQuote,
  getCachedMessageTranslation,
  getForexLanguageLabel,
  getForexMessageOriginLang,
  initForexLocalNotificationTapListener,
  loadLocalForexLastCheckMs,
  loadLocalForexSettings,
  loadLocalForexUnreadCount,
  pollForexUpdatesOnce,
  recordForexMessageOriginLang,
  requestForexNotificationPermission,
  saveLocalForexSettings,
  saveLocalForexUnreadCount,
  syncForexConfigToNative,
  translateMessageViaApi,
  triggerForexNotification,
  updateAppBadgeCount,
} from './services/forexUpdatesService';
import { KEVIN_TTS_VOICE_OPTIONS, KevinTtsVoiceType, speakReplyText, stopReplySpeech } from './services/ttsService';
import {
  analyzeQueryAndAttachments,
  formatQuestionAnalysisContext,
} from './services/libraryQueryAnalysisService';
import {
  retrieveLibraryEvidenceForAnalysis,
} from './services/libraryRetrievalService';
import { ChatScrollIndicator } from './components/ChatScrollIndicator';
import { COUNTRY_CODES, CountryFlag } from './components/CountryFlag';
import { createSmoothTokenStreamer, type SmoothTokenStreamer } from './utils/smoothTokenStreamer';
import ChartAnalyzerModal from './components/ChartAnalyzerModal';
import Mt5BridgeModal from './components/Mt5BridgeModal';
import Mt5SignalCard from './components/Mt5SignalCard';
import Mt5TradeConfirmationCard from './components/Mt5TradeConfirmationCard';
import { Mt5AutoAgentPanel } from './components/Mt5AutoAgentPanel';
import { Mt5AgentChannelFeed } from './components/Mt5AgentChannelFeed';
import GeneratedDocumentCard from './components/GeneratedDocumentCard';
import McqQuizCard from './components/McqQuizCard';
import InteractiveFormCard from './components/InteractiveFormCard';
import type { IntakeFormSession, McqLanguage, McqQuizSession, QuickReplyOption } from './types/mcq';
import {
  generateIntakeForm,
  loadIntakeFormFromStorage,
  saveIntakeFormToStorage,
  shouldTriggerIntakeForm,
  stripFormMarkers,
} from './services/intakeFormService';
import {
  buildContinueLessonHiddenContext,
  buildExplainAnswerPrompt,
  buildFurtherExplanationsPrompt,
  buildMcqFallbackText,
  buildRetryWrongQuiz,
  detectMcqLanguage,
  evaluatePastedMcqQuestion,
  generateAutoTestUnderstandingQuiz,
  generateMcqQuiz,
  generateQuickRepliesForQuestion,
  getAutoTestUnderstandingEnabled,
  getMcqUiStrings,
  loadMcqQuizFromStorage,
  planAutoUnderstandingOrQuickReplies,
  saveMcqQuizToStorage,
  setAutoTestUnderstandingEnabled,
} from './services/mcqService';
import { classifyAppMessageIntent } from './services/intentRouter';
import {
  extractVisualQueries,
  fetchRelevantAnswerImages,
  insertImagesIntoMarkdown,
  shouldIncludeVisualAnswers,
} from './services/visualAnswerService';
import {
  getStoredMt5BridgeUrl,
  setStoredMt5BridgeUrl,
  getStoredMt5BridgeToken,
  setStoredMt5BridgeToken,
  testMt5BridgeConnection,
  fetchMt5BridgeAccount,
  fetchMt5BridgePositions,
  fetchMt5BridgeTick,
  fetchMt5BridgeCandles,
  fetchMt5BridgeOrders,
  fetchMt5BridgeHistory,
  openMt5BridgeTrade,
  modifyMt5BridgeTrade,
  closeMt5BridgeTrade,
  getAgentStatus,
  startAutoAgent,
  stopAutoAgent,
  buildMt5AgentLogKey,
  clearLocalMt5AgentLogs,
  clearLocalMt5AgentNewsPosts,
  appendLocalMt5AgentNewsPosts,
  formatMt5AgentTimestamp,
  getMt5AgentLastReadKey,
  getMt5AgentPostInChatPref,
  getMt5AgentShowHoldPref,
  loadLocalMt5AgentLogs,
  loadLocalMt5AgentNewsPosts,
  mergeLocalMt5AgentLogs,
  MT5_AGENT_PREFS_EVENT,
  parseMt5BridgeTimestamp,
  setMt5AgentLastReadKey,
  setMt5AgentPostInChatPref,
  setMt5AgentShowHoldPref,
  parseMt5SymbolAndTimeframe,
  summarizeMt5Candles,
  MT5_HIGHER_TIMEFRAME,
  type Mt5AgentNewsPost,
  type Mt5AgentPrefsDetail,
  type Mt5BridgeHealth,
  type Mt5BridgeAccount,
  type Mt5BridgePosition,
  type Mt5TradeOpenPayload,
  type Mt5AutoAgentLogEntry,
  type Mt5AutoAgentStatus,
} from './services/mt5BridgeService';
import { buildProTraderAnalysis } from './utils/mt5AgentExplainer';
import {
  requestMultiFormatDocumentGeneration,
  resolveDocumentIntentWithFallback,
} from './services/documents/clientDocumentFallbackService';
import {
  isDocumentAttachment,
} from './services/documents/documentIntentService';
import {
  getMessageGeneratedDocuments,
  type DocumentIntentContextMessage,
  type GeneratedDocumentArtifact,
} from './services/documents/documentTypes';
import {
  extractMt5SignalFromMessage,
  formatChartAnalysisUserPreview,
  stripMt5SignalJsonBlock,
} from './services/tradingChartService';

function SoccerPlayerShootingIcon({
  className = 'w-5 h-5',
  size = 20,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={className}
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Player shooting football"
    >
      <circle cx="21" cy="9" r="4.5" />
      <path d="M17.5 15.5 C19 14.5, 23 14.8, 24.5 16.5 C25.5 18, 25 24, 23 27 L20 28 C18 25, 17 20, 17.5 15.5 Z" />
      <path d="M18 17 L12 21 C11 21.6, 10 21, 10.5 19.8 L14 15.5 C15 14.2, 16.5 15, 18 17 Z" />
      <path d="M24 17.5 L29 20 C30 20.6, 30.2 22, 29 22.5 L26 23 C24.5 23, 23.5 21, 24 17.5 Z" />
      <path d="M20 27 L18 34 C17.5 36, 17 38.5, 17 40 L19.5 40.5 C20.5 40.7, 20.5 38.5, 21 35 L22.5 28 Z" />
      <path d="M15 41.5 C15 40.5, 18 39.5, 21 40.5 C21.5 41.5, 20 42.5, 16 42.5 Z" />
      <path d="M23 26 L29 29 C32 30.5, 34 32, 37.5 31.5 C38.5 31.3, 38.8 30.2, 38 29.5 C35 27, 31 25.5, 26 24 Z" />
      <path d="M37.5 30 L41 30.5 C42 30.7, 42 32, 40.8 32.5 L37.5 32 Z" />
      <circle cx="43" cy="27" r="3.6" fill="currentColor" />
      <circle cx="43" cy="27" r="3.1" className="fill-white dark:fill-[#111b21]" />
      <polygon points="43,25.2 44.5,26.3 43.9,28 42.1,28 41.5,26.3" fill="currentColor" />
      <path d="M34 22 L38 23.5 M37 20 L42 22" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function MemoryBookFlipLoader({ label = 'Generating' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-10 select-none">
      <div className="relative w-14 h-11 mb-3 [perspective:400px] text-gray-500 dark:text-[#8696a0]">
        {/* Book cover / outer shell */}
        <div className="absolute inset-x-0 bottom-0 top-1 rounded-md border-2 border-current flex overflow-hidden opacity-85">
          <div className="w-1/2 h-full border-r border-current/70 bg-gray-100/40 dark:bg-white/[0.03]" />
          <div className="w-1/2 h-full bg-gray-100/40 dark:bg-white/[0.03]" />
        </div>
        {/* Center spine */}
        <div className="absolute left-1/2 top-1 bottom-0 w-0.5 -translate-x-1/2 bg-current opacity-85 z-20" />
        {/* Animated flipping pages */}
        {[0, 0.35, 0.7].map((delay, idx) => (
          <motion.div
            key={idx}
            className="absolute right-[3px] top-[5px] bottom-[3px] w-[calc(50%-4px)] origin-left rounded-r-[3px] border border-current/70 bg-white/90 dark:bg-[#202c33]/95 z-10"
            animate={{
              rotateY: [0, -175, -175, 0],
              opacity: [0.95, 0.85, 0, 0],
            }}
            transition={{
              duration: 1.5,
              delay,
              repeat: Infinity,
              ease: 'easeInOut',
              times: [0, 0.55, 0.72, 1],
            }}
          />
        ))}
      </div>
      <motion.span
        className="text-sm font-medium tracking-wide text-gray-500 dark:text-[#8696a0]"
        animate={{ opacity: [0.45, 1, 0.45] }}
        transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
      >
        {label}
      </motion.span>
    </div>
  );
}
import { onAuthStateChanged } from 'firebase/auth';
import {
  AuthAccountMethod,
  auth,
  createDatabaseAccount,
  ensureGoogleUserInDatabase,
  getSavedDeviceAccounts,
  isValidUsernameFormat,
  loginWithDatabaseAccount,
  normalizeUsernameKey,
  removeSavedDeviceAccount,
  SavedDeviceAccount,
  sendDatabasePasswordReset,
  signOutFirebaseAuth,
  upsertSavedDeviceAccount,
} from './services/firebaseClient';
import {
  bumpChatSyncEpoch,
  CHAT_TRASH_RETENTION_DAYS,
  CHAT_TRASH_RETENTION_MS,
  clearAllUserChatsInCloud,
  DEFAULT_APPEARANCE_SETTINGS,
  deleteChatSessionFromCloud,
  emptyUserChatTrashInCloud,
  fetchChatMessagesFromCloud,
  fetchUserApiKeysFromCloud,
  fetchUserChatTrashFromCloud,
  fetchUserChatsFromCloud,
  fetchUserSettingsFromCloud,
  getChannelClearedBarrierMs,
  getPendingCloudSyncSnapshot,
  hasAnyApiKeys,
  hasPendingApiKeysSync,
  hasPendingSettingsSync,
  markChatMessagesPendingCloudSync,
  mergeCloudAndLocalChatSessions,
  normalizeAppearanceSettings,
  normalizeMt5AgentCloudConfig,
  permanentlyClearChannelInCloud,
  permanentlyDeleteTrashItemsFromCloud,
  resetCloudSyncCache,
  restoreChatFromTrashInCloud,
  sanitizeHexColor,
  saveUserApiKeysToCloud,
  saveUserSettingsToCloud,
  saveUserThemeToCloud,
  SelectedModelId,
  subscribeToUserApiKeysInCloud,
  subscribeToUserChatTrashInCloud,
  subscribeToUserChatsInCloud,
  subscribeToUserSettingsInCloud,
  syncChatSessionsToCloud,
  syncSingleChatSessionToCloudNow,
  unmarkChatMessagesPendingCloudSync,
  updateCloudUserDisplayName,
  type AppearanceAccentColor,
  type AppearanceFontStyle,
  type AppearanceSettings,
  type CloudChatTrashSession,
  type Mt5AgentCloudConfig,
  type UserCloudSettings,
} from './services/cloudSyncService';
import {
  FavoritesState,
  FOOTBALL_NOTIFICATION_EVENT,
  FootballNotification,
  getFavorites,
  saveFavorites,
  startFootballNotificationWatcher,
} from './services/footballNotificationService';
import { clearStoredWhatsAppChats } from './services/whatsappService';
import {
  AI_MEMORY_ENABLED_STORAGE_KEY,
  askOrUpdateUserMemories,
  buildShortTermConversationWindow,
  clearMemoryServiceCache,
  deleteUserMemoryInCloud,
  fetchUserMemoriesFromCloud,
  generateMemorySummary,
  isAiMemoryEnabled,
  mapCategoryToMemoryLayer,
  setAiMemoryEnabledLocal,
  subscribeToUserMemoriesInCloud,
  updateUserMemoryInCloud,
  type MemoryCategory,
  type MemoryLayer,
  type UserMemoryItem,
} from './services/memoryService';
import loginBgImg from './assets/login_bg.png';

const THEME_LIGHT_DEFAULT_MIGRATION_KEY = 'kevin_ai_theme_light_default_migrated';
const LAST_AUTHENTICATED_UID_KEY = 'kevin_last_authenticated_uid';
const DEFAULT_RESET_AGENT_PERMISSIONS: AgentPermissions = {
  autoSend: true,
  autoCall: true,
  autoPlayYouTube: true,
  whatsappAutoReply: false,
  whatsappAutoReplyPausedUntil: 0,
  whatsappReplyStyle: '',
};

declare global {
  interface Window {
    KevinAssistantNative?: {
      onAssistantReady?: () => void;
      onAssistantVoiceStarted?: () => void;
      onAssistantVoiceStopped?: () => void;
      onGeminiResponse?: (response: string) => void;
      onGeminiError?: (message: string) => void;
    };
    KevinAssistantBridge?: {
      send: (requestJson: string) => Promise<void>;
      startVoice?: () => Promise<void>;
      stopVoice?: (imageBase64?: string) => Promise<void>;
    };
    IziDesktopBridge?: {
      isElectron: boolean;
      minimize: () => void;
      toggleMaximize: () => void;
      closeToTray: () => void;
      quitApp: () => void;
      setFullScreen: (flag: boolean) => Promise<boolean>;
      isFullScreen: () => Promise<boolean>;
      isMaximized: () => Promise<boolean>;
      setTheme: (theme: 'light' | 'dark') => void;
      setZoomFactor: (factor: number) => void;
      getZoomFactor: () => Promise<number>;
      showNotification: (payload: { title: string; body: string; tag?: string }) => void;
      setBadgeCount?: (count: number) => void;
      onFullScreenChange: (cb: (isFs: boolean) => void) => () => void;
      onMaximizedChange: (cb: (isMax: boolean) => void) => () => void;
      onNotificationClicked: (cb: (data: { tag?: string }) => void) => () => void;
    };
  }
}

const downloadImage = async (url: string, filename = 'kevin_ai_image.jpg', onSuccess?: () => void) => {
  try {
    await downloadAIImage(url, filename);
    if (onSuccess) onSuccess();
  } catch (err) {
    console.error('Download error:', err);
  }
};

const createImageAttachment = async (file: File): Promise<AttachmentItem> => {
  return compressImageToAttachment(file, {
    name: file.name,
    mimeType: file.type || 'image/jpeg',
    maxDim: 1024,
    quality: 0.78,
  });
};

type VoiceRecordingSession = {
  mimeType: string;
  stop: () => Promise<Blob>;
  cancel: () => void;
};

const createVoiceRecordingSession = async (): Promise<VoiceRecordingSession> => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('Audio recording is not supported on this device.');
    }

    let stream: MediaStream;
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
    } catch (err) {
      throw err;
    }
    const supportedMimeType = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
      'audio/ogg',
      'audio/aac',
    ].find(type => MediaRecorder.isTypeSupported(type)) || '';
    if (!supportedMimeType) {
      stream.getTracks().forEach(track => track.stop());
      throw new Error('This device cannot record audio.');
    }
    const recorder = new MediaRecorder(stream, supportedMimeType ? { mimeType: supportedMimeType } : undefined);
    const chunks: Blob[] = [];
    let cancelled = false;
    let settled = false;
    let stopRequested = false;
    let resolveStop: (blob: Blob) => void = () => undefined;
    let rejectStop: (error: Error) => void = () => undefined;
    const stopped = new Promise<Blob>((resolve, reject) => {
      resolveStop = resolve;
      rejectStop = reject;
    });
    const recorderMimeType = (recorder.mimeType || supportedMimeType || 'audio/webm').split(';')[0];
    const cleanup = () => {
      stream.getTracks().forEach(track => track.stop());
    };

    recorder.ondataavailable = event => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      rejectStop(new Error('Microphone recording failed.'));
    };
    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (chunks.length === 0) {
        console.warn('No audio chunks recorded.');
      }
      resolveStop(new Blob(cancelled ? [] : chunks, {
        type: recorder.mimeType || supportedMimeType || 'audio/webm',
      }));
    };
    recorder.start(200);

    return {
      mimeType: recorderMimeType,
      stop: () => {
        if (recorder.state === 'inactive') {
          return Promise.resolve(new Blob(chunks, { type: recorderMimeType }));
        }
        if (!stopRequested) {
          stopRequested = true;
          recorder.stop();
        }
        return stopped;
      },
      cancel: () => {
        cancelled = true;
        if (recorder.state === 'inactive') {
          cleanup();
        } else if (!stopRequested) {
          stopRequested = true;
          recorder.stop();
        }
      },
    };
};

const blobToBase64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onloadend = () => {
    const result = typeof reader.result === 'string' ? reader.result.split(',')[1] : '';
    result ? resolve(result) : reject(new Error('Unable to encode recorded audio.'));
  };
  reader.onerror = () => reject(reader.error || new Error('Unable to read recorded audio.'));
  reader.readAsDataURL(blob);
});

const CopyButton = ({ text }: { text: string }) => {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return copied ? (
    <Check size={12} className="text-[#25D366]" />
  ) : (
    <Copy size={12} className="cursor-pointer hover:text-gray-800" onClick={handleCopy} />
  );
};

type MessageStatus = 'sent' | 'delivered' | 'read';

type Message = {
  id: string;
  text: string;
  sender: 'user' | 'kevin';
  timestamp: string;
  image?: string;
  images?: string[];
  audioUrl?: string;
  document?: {
    type: 'pdf' | 'docx' | 'pptx' | 'txt' | 'image' | 'doc';
    name: string;
    url?: string;
    size: string;
    thumbnail?: string;
    title?: string;
    content?: string;
    format?: 'pdf' | 'docx' | 'txt';
  };
  status?: MessageStatus;
  action?: DeviceAction;
  sources?: GroundingSource[];
  searchQueries?: string[];
  generatedDocument?: GeneratedDocumentArtifact;
  generatedDocuments?: GeneratedDocumentArtifact[];
  mcqQuiz?: McqQuizSession;
  quickReplies?: QuickReplyOption[];
  intakeForm?: IntakeFormSession;
  orderIndex?: number;
};

const WRAPPER_SOURCE_HOSTS = new Set([
  'vertexaisearch.cloud.google.com',
  'grounding.googleapis.com',
  'news.google.com',
]);

const KNOWN_SOURCE_PUBLISHER_DOMAINS: Array<[RegExp, string]> = [
  [/\binyarwanda\b/i, 'inyarwanda.com'],
  [/\bigihe\b/i, 'igihe.com'],
  [/\bkigali\s*today\b/i, 'kigalitoday.com'],
  [/\bnew\s*times\b/i, 'newtimes.co.rw'],
  [/\bkt\s*press\b/i, 'ktpress.co.rw'],
  [/\bvariety\b/i, 'variety.com'],
  [/\btechcrunch\b/i, 'techcrunch.com'],
  [/\bventurebeat\b/i, 'venturebeat.com'],
  [/\b(?:mit\s+)?technology\s*review\b/i, 'technologyreview.com'],
  [/\b(?:bbc(?:\s*sport|\s*news)?)\b/i, 'bbc.com'],
  [/\bespn(?:\s*fc)?\b/i, 'espn.co.uk'],
  [/\bsupersport\b/i, 'supersport.com'],
  [/\bsky\s*sports?\b/i, 'skysports.com'],
  [/\bcbs\s*sports?\b/i, 'cbssports.com'],
  [/\bai\s*weekly\b/i, 'aiweekly.co'],
  [/\breuters\b/i, 'reuters.com'],
  [/\bassociated\s*press\b|\bap\s*news\b/i, 'apnews.com'],
  [/\bal\s*jazeera\b/i, 'aljazeera.com'],
  [/\bcnn\b/i, 'cnn.com'],
  [/\bgoal\.com\b|\bgoal\b/i, 'goal.com'],
  [/\bwikipedia\b/i, 'wikipedia.org'],
  [/\bthe\s*verge\b/i, 'theverge.com'],
  [/\bars\s*technica\b/i, 'arstechnica.com'],
  [/\bcnbc\b/i, 'cnbc.com'],
  [/\bbloomberg\b/i, 'bloomberg.com'],
  [/\bbusiness\s*standard\b/i, 'business-standard.com'],
  [/\bustr\b/i, 'ustr.gov'],
  [/\bfx\s*street\b|\bfxstreet\b/i, 'fxstreet.com'],
  [/\bforex\s*live\b|\bforexlive\b/i, 'forexlive.com'],
  [/\bdaily\s*fx\b|\bdailyfx\b/i, 'dailyfx.com'],
];

const decodeSourceTitleEntities = (raw?: string): string => {
  if (!raw) return '';
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&lsquo;/g, '‘')
    .replace(/&rsquo;/g, '’')
    .replace(/&ldquo;/g, '“')
    .replace(/&rdquo;/g, '”')
    .replace(/&hellip;/g, '…')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = Number(dec);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
};

const getDomainFromSource = (sourceOrUrl: GroundingSource | string, title?: string): string => {
  const explicitDomain = typeof sourceOrUrl === 'object' ? sourceOrUrl.domain : undefined;
  const rawUrl = typeof sourceOrUrl === 'object' ? sourceOrUrl.url : sourceOrUrl;
  const resolvedTitle = typeof sourceOrUrl === 'object' ? (sourceOrUrl.title || title) : title;

  if (explicitDomain) {
    const cleanExplicit = explicitDomain.replace(/^www\./i, '').toLowerCase();
    if (cleanExplicit && !WRAPPER_SOURCE_HOSTS.has(cleanExplicit)) {
      return cleanExplicit;
    }
  }

  const inferFromTitle = (): string | null => {
    const cleanTitle = decodeSourceTitleEntities(String(resolvedTitle || '')).trim();
    const domainMatch = cleanTitle.match(/^([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:\s|$|\/|:)/i);
    if (domainMatch?.[1]) {
      const d = domainMatch[1].replace(/^www\./i, '').toLowerCase();
      if (!WRAPPER_SOURCE_HOSTS.has(d)) return d;
    }
    for (const [pattern, publisherDomain] of KNOWN_SOURCE_PUBLISHER_DOMAINS) {
      if (pattern.test(cleanTitle)) return publisherDomain;
    }
    return null;
  };

  try {
    const parsedHost = new URL(rawUrl).hostname.replace(/^www\./, '').toLowerCase();
    if (WRAPPER_SOURCE_HOSTS.has(parsedHost)) {
      return inferFromTitle() || parsedHost;
    }
    return parsedHost;
  } catch {
    return inferFromTitle() || 'web';
  }
};

const getSourceFaviconUrl = (domain: string, stage: 0 | 1 | 2): string | null => {
  if (!domain || domain === 'web') return null;
  if (stage === 0) return resolveApiEndpoint(`/api/favicon?domain=${encodeURIComponent(domain)}`);
  if (stage === 1) return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
  return null;
};

const SearchSourcesBadge = ({ sources, searchQueries }: { sources: GroundingSource[]; searchQueries?: string[] }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [iconStage, setIconStage] = useState<Record<string, 0 | 1 | 2>>({});
  if ((!sources || sources.length === 0) && (!searchQueries || searchQueries.length === 0)) return null;

  // Show up to 3 distinct publisher domains in the stacked icon preview (never duplicate the same website icon)
  const previewSources: Array<{ source: GroundingSource; domain: string }> = [];
  const seenDomains = new Set<string>();
  for (const s of sources) {
    if (previewSources.length >= 3) break;
    const domain = getDomainFromSource(s);
    if (!seenDomains.has(domain)) {
      seenDomains.add(domain);
      previewSources.push({ source: s, domain });
    }
  }
  const extraCount = Math.max(0, sources.length - previewSources.length);

  return (
    <div className="my-1.5 pt-1">
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        className="inline-flex items-center gap-2 py-0.5 cursor-pointer group select-none hover:opacity-85 transition-opacity"
        title="Kanda urebe amasoko y'amakuru n'ubushakashatsi bwa Google"
      >
        {previewSources.length > 0 ? (
          <div className="flex items-center -space-x-1.5">
            {previewSources.map(({ source, domain }, idx) => {
              const iconKey = `preview_${domain}`;
              const stage = iconStage[iconKey] ?? 0;
              const imgSrc = getSourceFaviconUrl(domain, stage);
              const initial = (domain[0] || 'W').toUpperCase();
              return (
                <span
                  key={`${source.url}_${idx}`}
                  style={{ zIndex: previewSources.length - idx }}
                  className="relative w-6 h-6 rounded-full overflow-hidden bg-white ring-2 ring-[#EFEAE2] dark:ring-[#111b21] flex items-center justify-center shrink-0 shadow-xs"
                >
                  {imgSrc ? (
                    <img
                      src={imgSrc}
                      alt={domain}
                      className="w-full h-full object-contain p-[2px]"
                      onError={() =>
                        setIconStage((prev) => ({
                          ...prev,
                          [iconKey]: stage === 0 ? 1 : 2,
                        }))
                      }
                    />
                  ) : (
                    <span className="text-[10px] font-bold text-gray-800">
                      {initial}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        ) : (
          <span className="w-6 h-6 rounded-full bg-white ring-2 ring-[#EFEAE2] dark:ring-[#111b21] flex items-center justify-center shrink-0">
            <Globe size={13} className="text-gray-600" />
          </span>
        )}
        {extraCount > 0 && (
          <span className="text-xs font-semibold text-gray-700 dark:text-[#e9edef] tabular-nums">
            +{extraCount}
          </span>
        )}
      </button>

      {isExpanded && (
        <div className="mt-2 space-y-2 max-h-56 overflow-y-auto pr-1">
          {searchQueries && searchQueries.length > 0 && (
            <div className="p-2 rounded-xl bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/10 text-[11px]">
              <p className="font-semibold text-gray-700 dark:text-[#e9edef] mb-1">Google Search Queries:</p>
              <div className="flex flex-wrap gap-1">
                {searchQueries.map((q, qIdx) => (
                  <span key={qIdx} className="px-2 py-0.5 rounded-md bg-black/10 dark:bg-white/10 text-gray-800 dark:text-[#e9edef] font-mono text-[10px]">
                    "{q}"
                  </span>
                ))}
              </div>
            </div>
          )}

          {sources.map((s, idx) => {
            const domain = getDomainFromSource(s);
            const iconKey = `row_${domain}`;
            const stage = iconStage[iconKey] ?? 0;
            const imgSrc = getSourceFaviconUrl(domain, stage);
            const displayTitle = decodeSourceTitleEntities(s.title) || s.url;
            return (
              <a
                key={idx}
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 p-2 rounded-xl bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 transition-colors text-xs text-gray-800 dark:text-[#e9edef] group cursor-pointer border border-black/5 dark:border-white/5"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {imgSrc ? (
                    <img
                      src={imgSrc}
                      alt={domain}
                      className="w-4 h-4 rounded-full object-contain p-[1px] shrink-0 bg-white"
                      onError={() =>
                        setIconStage((prev) => ({
                          ...prev,
                          [iconKey]: stage === 0 ? 1 : 2,
                        }))
                      }
                    />
                  ) : (
                    <span className="w-4 h-4 rounded-full bg-white text-[9px] font-bold text-gray-800 flex items-center justify-center shrink-0">
                      {(domain[0] || 'W').toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="font-medium truncate group-hover:text-[#00a884] transition-colors">{displayTitle}</p>
                    <p className="text-[10px] text-gray-400 dark:text-[#8696a0] font-mono truncate">{domain}</p>
                  </div>
                </div>
                <ExternalLink size={12} className="shrink-0 text-gray-400 group-hover:text-[#00a884] transition-colors" />
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
};

const NEWS_CHANNEL_SESSION_ID = 1000000001;
const NEWS_CHANNEL_TITLE = '📰 Amakuru ya Izi AI';
const APPEARANCE_SETTINGS_STORAGE_KEY = 'izi_ai_appearance_settings_v1';

const APPEARANCE_FONT_STACKS: Record<AppearanceFontStyle, string> = {
  sans: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
  rounded: '"Nunito", "Quicksand", ui-rounded, "SF Pro Rounded", system-ui, sans-serif',
};

const APPEARANCE_ACCENT_ORDER: AppearanceAccentColor[] = [
  'default',
  'blue',
  'green',
  'yellow',
  'pink',
  'orange',
  'purple',
  'white',
  'custom',
];

const APPEARANCE_ACCENT_META: Record<AppearanceAccentColor, { label: string; hex: string }> = {
  default: { label: 'Default', hex: '#00a884' },
  blue: { label: 'Blue', hex: '#3b82f6' },
  green: { label: 'Green', hex: '#22c55e' },
  yellow: { label: 'Yellow', hex: '#eab308' },
  pink: { label: 'Pink', hex: '#ec4899' },
  orange: { label: 'Orange', hex: '#f97316' },
  purple: { label: 'Purple', hex: '#8b5cf6' },
  white: { label: 'White', hex: '#ffffff' },
  custom: { label: 'Custom', hex: '#3b82f6' },
};

function parseHexRgb(hex: string): { r: number; g: number; b: number } {
  const clean = sanitizeHexColor(hex, '#3b82f6').slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function mixHexColor(hexA: string, hexB: string, ratioB: number): string {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const r = clamp(a.r + (b.r - a.r) * ratioB);
  const g = clamp(a.g + (b.g - a.g) * ratioB);
  const bl = clamp(a.b + (b.b - a.b) * ratioB);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

function hexWithAlpha(hex: string, alpha: number): string {
  const { r, g, b } = parseHexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getRelativeLuminance(hex: string): number {
  const { r, g, b } = parseHexRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function computeAccentCssPalette(
  accent: AppearanceAccentColor,
  customHex: string,
  isDark: boolean
): Record<string, string> {
  if (accent === 'white') {
    if (isDark) {
      return {
        '--izi-accent-color': '#f8fafc',
        '--izi-accent-dark': '#cbd5e1',
        '--izi-accent-bright': '#ffffff',
        '--izi-accent-text': '#f8fafc',
        '--izi-accent-btn-bg': '#ffffff',
        '--izi-accent-btn-hover': '#e2e8f0',
        '--izi-accent-btn-text': '#111827',
        '--izi-accent-btn-border': 'transparent',
        '--izi-accent-soft-bg': 'rgba(255, 255, 255, 0.14)',
        '--izi-user-bubble-bg': '#2a3139',
        '--izi-user-bubble-border': 'rgba(255, 255, 255, 0.32)',
        '--izi-active-item-bg': 'rgba(255, 255, 255, 0.14)',
        '--izi-active-item-border': 'rgba(255, 255, 255, 0.42)',
      };
    }
    return {
      '--izi-accent-color': '#334155',
      '--izi-accent-dark': '#e2e8f0',
      '--izi-accent-bright': '#ffffff',
      '--izi-accent-text': '#1e293b',
      '--izi-accent-btn-bg': '#ffffff',
      '--izi-accent-btn-hover': '#f8fafc',
      '--izi-accent-btn-text': '#111827',
      '--izi-accent-btn-border': 'rgba(15, 23, 42, 0.18)',
      '--izi-accent-soft-bg': 'rgba(148, 163, 184, 0.18)',
      '--izi-user-bubble-bg': '#ffffff',
      '--izi-user-bubble-border': 'rgba(15, 23, 42, 0.18)',
      '--izi-active-item-bg': 'rgba(255, 255, 255, 0.96)',
      '--izi-active-item-border': 'rgba(15, 23, 42, 0.24)',
    };
  }

  const presetBaseHex: Record<Exclude<AppearanceAccentColor, 'white' | 'custom'>, string> = {
    default: '#00a884',
    blue: '#3b82f6',
    green: '#22c55e',
    yellow: '#eab308',
    pink: '#ec4899',
    orange: '#f97316',
    purple: '#8b5cf6',
  };

  if (accent === 'default') {
    if (isDark) {
      return {
        '--izi-accent-color': '#00a884',
        '--izi-accent-dark': '#075E54',
        '--izi-accent-bright': '#00FF88',
        '--izi-accent-text': '#00FF88',
        '--izi-accent-btn-bg': '#00a884',
        '--izi-accent-btn-hover': '#075E54',
        '--izi-accent-btn-text': '#ffffff',
        '--izi-accent-btn-border': 'transparent',
        '--izi-accent-soft-bg': 'rgba(0, 168, 132, 0.16)',
        '--izi-user-bubble-bg': '#005c4b',
        '--izi-user-bubble-border': 'rgba(0, 168, 132, 0.35)',
        '--izi-active-item-bg': 'rgba(0, 92, 75, 0.48)',
        '--izi-active-item-border': 'rgba(0, 168, 132, 0.5)',
      };
    }
    return {
      '--izi-accent-color': '#00a884',
      '--izi-accent-dark': '#075E54',
      '--izi-accent-bright': '#00FF88',
      '--izi-accent-text': '#075E54',
      '--izi-accent-btn-bg': '#075E54',
      '--izi-accent-btn-hover': '#064e46',
      '--izi-accent-btn-text': '#ffffff',
      '--izi-accent-btn-border': 'transparent',
      '--izi-accent-soft-bg': 'rgba(0, 168, 132, 0.14)',
      '--izi-user-bubble-bg': '#DCF8C6',
      '--izi-user-bubble-border': 'rgba(37, 211, 102, 0.25)',
      '--izi-active-item-bg': 'rgba(225, 255, 199, 0.85)',
      '--izi-active-item-border': 'rgba(37, 211, 102, 0.45)',
    };
  }

  const baseHex = accent === 'custom'
    ? sanitizeHexColor(customHex, '#3b82f6')
    : presetBaseHex[accent];
  const lum = getRelativeLuminance(baseHex);
  const darkVariant = mixHexColor(baseHex, '#000000', 0.28);
  const brightVariant = lum < 0.45 ? mixHexColor(baseHex, '#ffffff', 0.32) : baseHex;

  if (isDark) {
    const btnBg = lum > 0.72 ? mixHexColor(baseHex, '#000000', 0.1) : baseHex;
    const btnLum = getRelativeLuminance(btnBg);
    const bubbleBg = mixHexColor(baseHex, '#0b141a', 0.64);
    const textAccent = lum < 0.22 ? mixHexColor(baseHex, '#ffffff', 0.48) : brightVariant;
    return {
      '--izi-accent-color': baseHex,
      '--izi-accent-dark': darkVariant,
      '--izi-accent-bright': brightVariant,
      '--izi-accent-text': textAccent,
      '--izi-accent-btn-bg': btnBg,
      '--izi-accent-btn-hover': mixHexColor(btnBg, '#000000', 0.16),
      '--izi-accent-btn-text': btnLum > 0.42 ? '#111827' : '#ffffff',
      '--izi-accent-btn-border': 'transparent',
      '--izi-accent-soft-bg': hexWithAlpha(baseHex, 0.18),
      '--izi-user-bubble-bg': bubbleBg,
      '--izi-user-bubble-border': hexWithAlpha(brightVariant, 0.36),
      '--izi-active-item-bg': hexWithAlpha(bubbleBg, 0.72),
      '--izi-active-item-border': hexWithAlpha(brightVariant, 0.45),
    };
  }

  const lightBtnBg = lum > 0.55 ? baseHex : mixHexColor(baseHex, '#000000', 0.12);
  const lightBtnLum = getRelativeLuminance(lightBtnBg);
  const lightText = lum > 0.35 ? mixHexColor(baseHex, '#000000', 0.42) : darkVariant;
  const lightBubbleBg = mixHexColor(baseHex, '#ffffff', 0.84);

  return {
    '--izi-accent-color': lum > 0.7 ? mixHexColor(baseHex, '#000000', 0.2) : baseHex,
    '--izi-accent-dark': darkVariant,
    '--izi-accent-bright': brightVariant,
    '--izi-accent-text': lightText,
    '--izi-accent-btn-bg': lightBtnBg,
    '--izi-accent-btn-hover': mixHexColor(lightBtnBg, '#000000', 0.14),
    '--izi-accent-btn-text': lightBtnLum > 0.44 ? '#111827' : '#ffffff',
    '--izi-accent-btn-border': lightBtnLum > 0.75 ? 'rgba(15, 23, 42, 0.16)' : 'transparent',
    '--izi-accent-soft-bg': hexWithAlpha(baseHex, 0.15),
    '--izi-user-bubble-bg': lightBubbleBg,
    '--izi-user-bubble-border': hexWithAlpha(baseHex, 0.34),
    '--izi-active-item-bg': hexWithAlpha(lightBubbleBg, 0.92),
    '--izi-active-item-border': hexWithAlpha(baseHex, 0.48),
  };
}

function getAppearanceStorageKeyForUid(uid?: string | null): string | null {
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  if (!cleanUid) return null;
  return `${APPEARANCE_SETTINGS_STORAGE_KEY}__${cleanUid}`;
}

function loadLocalAppearanceSettings(explicitUid?: string | null): AppearanceSettings {
  try {
    const resolvedUid =
      (typeof explicitUid === 'string' && explicitUid.trim()) ||
      auth.currentUser?.uid ||
      localStorage.getItem(LAST_AUTHENTICATED_UID_KEY) ||
      null;
    const perUidKey = getAppearanceStorageKeyForUid(resolvedUid);
    if (perUidKey) {
      const uidRaw = localStorage.getItem(perUidKey);
      if (uidRaw) {
        return normalizeAppearanceSettings(JSON.parse(uidRaw) as Partial<AppearanceSettings>);
      }
      if (explicitUid) {
        return { ...DEFAULT_APPEARANCE_SETTINGS };
      }
    }
    const raw = localStorage.getItem(APPEARANCE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE_SETTINGS };
    return normalizeAppearanceSettings(JSON.parse(raw) as Partial<AppearanceSettings>);
  } catch {
    return { ...DEFAULT_APPEARANCE_SETTINGS };
  }
}

function saveLocalAppearanceSettings(
  next: AppearanceSettings,
  explicitUid?: string | null
): AppearanceSettings {
  const normalized = normalizeAppearanceSettings(next);
  try {
    const serialized = JSON.stringify(normalized);
    localStorage.setItem(APPEARANCE_SETTINGS_STORAGE_KEY, serialized);
    const cleanExplicitUid = typeof explicitUid === 'string' ? explicitUid.trim() : '';
    const perUidKey = getAppearanceStorageKeyForUid(cleanExplicitUid || null);
    if (perUidKey) {
      localStorage.setItem(perUidKey, serialized);
    }
  } catch {}
  return normalized;
}

function normalizePhoneWithCountryCode(countryCode: string, rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  const stripped = digits.replace(/^0+/, '');
  return `${countryCode}${stripped || digits}`;
}

type ChatSession = {
  id: number;
  title: string;
  messages: Message[];
  timestamp: number;
  isNewsChannel?: boolean;
  isForexChannel?: boolean;
  isPinned?: boolean;
  pinnedAt?: number;
  messagesLoaded?: boolean;
  hasMoreOlderMessages?: boolean;
  oldestOrderIndex?: number;
  highestOrderIndex?: number;
};

const isNewsChannelSession = (s: ChatSession): boolean =>
  s.id === NEWS_CHANNEL_SESSION_ID || s.isNewsChannel === true;

const isForexChannelSession = (s: ChatSession): boolean =>
  s.id === FOREX_CHANNEL_SESSION_ID || s.isForexChannel === true;

const isSystemChannelSession = (s: ChatSession): boolean =>
  isNewsChannelSession(s) || isForexChannelSession(s);

export default function App() {
  const assistantStartVoiceRef = useRef<() => Promise<void>>(async () => undefined);
  const assistantStopVoiceRef = useRef<(imageBase64?: string) => Promise<void>>(
    async () => undefined
  );
  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    const persisted = loadChatHistory<unknown>(null);
    const legacy = localStorage.getItem('kevin_ai_chats');
    let legacySessions: unknown = null;
    if (legacy) {
      try {
        legacySessions = JSON.parse(legacy);
      } catch (error) {
        console.error('Unable to load legacy Kevin AI chat history.', error);
      }
    }
    const saved = Array.isArray(persisted) ? persisted : legacySessions;
    if (Array.isArray(saved) && saved.length > 0) {
      return saved as ChatSession[];
    }
    return [{ id: Date.now(), title: "New Chat", messages: [], timestamp: Date.now() }];
  });
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const storedTheme = localStorage.getItem('kevin_ai_theme');
    const validStoredTheme: 'light' | 'dark' | null =
      storedTheme === 'dark' || storedTheme === 'light' ? storedTheme : null;

    if (localStorage.getItem(THEME_LIGHT_DEFAULT_MIGRATION_KEY) !== 'true') {
      localStorage.setItem(THEME_LIGHT_DEFAULT_MIGRATION_KEY, 'true');
      if (validStoredTheme) {
        return validStoredTheme;
      }
      localStorage.setItem('kevin_ai_theme', 'light');
      return 'light';
    }
    const hasLoggedInSession = Boolean(
      localStorage.getItem(LAST_AUTHENTICATED_UID_KEY) ||
      localStorage.getItem('kevin_user_name') ||
      localStorage.getItem('kevin_ai_user_name')
    );
    if (!hasLoggedInSession) {
      if (!validStoredTheme) {
        localStorage.removeItem('kevin_ai_theme');
        return 'light';
      }
      return validStoredTheme;
    }
    return validStoredTheme || 'light';
  });

  useEffect(() => {
    localStorage.setItem('kevin_ai_theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      window.IziDesktopBridge?.setTheme?.(theme);
    } catch {}
  }, [theme]);

  const [appearanceSettings, setAppearanceSettings] = useState<AppearanceSettings>(() =>
    loadLocalAppearanceSettings()
  );
  const [uiFontDraft, setUiFontDraft] = useState<string>(() => String(loadLocalAppearanceSettings().uiFontSize));
  const [codeFontDraft, setCodeFontDraft] = useState<string>(() => String(loadLocalAppearanceSettings().codeFontSize));
  const [showAccentDropdown, setShowAccentDropdown] = useState(false);
  const accentDropdownRef = useRef<HTMLDivElement | null>(null);
  const [customHexDraft, setCustomHexDraft] = useState<string>(() => loadLocalAppearanceSettings().customAccentHex);

  useEffect(() => {
    setUiFontDraft(String(appearanceSettings.uiFontSize));
    setCodeFontDraft(String(appearanceSettings.codeFontSize));
  }, [appearanceSettings.uiFontSize, appearanceSettings.codeFontSize]);

  useEffect(() => {
    const activeHex = appearanceSettings.separateLightDarkModes
      ? (theme === 'dark' ? appearanceSettings.darkCustomAccentHex : appearanceSettings.lightCustomAccentHex)
      : appearanceSettings.customAccentHex;
    setCustomHexDraft(activeHex);
  }, [
    appearanceSettings.separateLightDarkModes,
    appearanceSettings.customAccentHex,
    appearanceSettings.lightCustomAccentHex,
    appearanceSettings.darkCustomAccentHex,
    theme,
  ]);

  useEffect(() => {
    if (!showAccentDropdown) return;
    const handleOutside = (event: MouseEvent) => {
      if (accentDropdownRef.current && !accentDropdownRef.current.contains(event.target as Node)) {
        setShowAccentDropdown(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [showAccentDropdown]);

  useEffect(() => {
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--izi-ui-font-size', `${appearanceSettings.uiFontSize}px`);
    rootStyle.setProperty('--izi-code-font-size', `${appearanceSettings.codeFontSize}px`);

    const contrastVal = appearanceSettings.appearanceContrast;
    const contrastFactor =
      contrastVal <= 71
        ? 0.85 + (contrastVal / 71) * 0.15
        : 1 + ((contrastVal - 71) / 29) * 0.18;
    rootStyle.setProperty('--izi-ui-contrast', contrastFactor.toFixed(3));

    const activeAccent: AppearanceAccentColor = appearanceSettings.separateLightDarkModes
      ? (theme === 'dark' ? appearanceSettings.darkAccentColor : appearanceSettings.lightAccentColor)
      : appearanceSettings.accentColor;
    const activeCustomHex: string = appearanceSettings.separateLightDarkModes
      ? (theme === 'dark' ? appearanceSettings.darkCustomAccentHex : appearanceSettings.lightCustomAccentHex)
      : appearanceSettings.customAccentHex;
    const activeFont: AppearanceFontStyle = appearanceSettings.separateLightDarkModes
      ? (theme === 'dark' ? appearanceSettings.darkFontStyle : appearanceSettings.lightFontStyle)
      : 'sans';

    const paletteVars = computeAccentCssPalette(activeAccent, activeCustomHex, theme === 'dark');
    for (const [cssVar, cssVal] of Object.entries(paletteVars)) {
      rootStyle.setProperty(cssVar, cssVal);
    }

    document.documentElement.setAttribute('data-izi-accent', activeAccent);
    rootStyle.setProperty('--izi-font-family', APPEARANCE_FONT_STACKS[activeFont]);
  }, [appearanceSettings, theme]);

  const CHROME_ZOOM_STEPS = [25, 33, 50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300] as const;
  const isElectronDesktop = typeof window !== 'undefined' && Boolean(window.IziDesktopBridge?.isElectron || /\bElectron\b/i.test(navigator.userAgent || ''));

  const [zoomPercent, setZoomPercent] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('izi_ai_app_zoom_percent_v2');
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 25 && parsed <= 300) return parsed;
      }
    } catch {}
    return 100;
  });

  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [showFullscreenExitOverlay, setShowFullscreenExitOverlay] = useState<boolean>(false);
  const [isDesktopMaximized, setIsDesktopMaximized] = useState<boolean>(false);
  const [showDesktopWindowControls, setShowDesktopWindowControls] = useState<boolean>(false);
  const [desktopControlsPinnedByEsc, setDesktopControlsPinnedByEsc] = useState<boolean>(false);
  const fullscreenOverlayTimerRef = useRef<number | null>(null);
  const desktopControlsTimerRef = useRef<number | null>(null);
  const isHoveringFullscreenBtnRef = useRef<boolean>(false);
  const isHoveringDesktopControlsRef = useRef<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem('izi_ai_app_zoom_percent_v2', String(zoomPercent));
      if (window.IziDesktopBridge?.setZoomFactor) {
        window.IziDesktopBridge.setZoomFactor(zoomPercent / 100);
        document.documentElement.style.zoom = '';
        document.documentElement.style.setProperty('--izi-app-zoom', '1');
      } else {
        const zoomFactor = zoomPercent / 100;
        document.documentElement.style.setProperty('--izi-app-zoom', String(zoomFactor));
        document.documentElement.style.zoom = zoomPercent === 100 ? '' : String(zoomFactor);
      }
    } catch {}
  }, [zoomPercent]);

  const stepZoom = useCallback((direction: 'in' | 'out') => {
    setZoomPercent((curr) => {
      if (direction === 'in') {
        const next = CHROME_ZOOM_STEPS.find((s) => s > curr);
        return next ?? CHROME_ZOOM_STEPS[CHROME_ZOOM_STEPS.length - 1];
      } else {
        const prev = [...CHROME_ZOOM_STEPS].reverse().find((s) => s < curr);
        return prev ?? CHROME_ZOOM_STEPS[0];
      }
    });
  }, []);

  const resetZoom = useCallback(() => {
    setZoomPercent(100);
  }, []);

  const enterOrToggleFullscreen = useCallback(async (forceState?: boolean) => {
    try {
      const desktopBridge = window.IziDesktopBridge;
      if (desktopBridge?.setFullScreen) {
        const currentFs = await desktopBridge.isFullScreen();
        const target = typeof forceState === 'boolean' ? forceState : !currentFs;
        const nextFs = await desktopBridge.setFullScreen(target);
        setIsFullscreen(Boolean(nextFs));
        return;
      }
      const isDocFs = Boolean(document.fullscreenElement);
      const target = typeof forceState === 'boolean' ? forceState : !isDocFs;
      if (target && !isDocFs) {
        await document.documentElement.requestFullscreen();
      } else if (!target && isDocFs) {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.warn('Fullscreen toggle warning:', err);
    }
  }, []);

  // Sync fullscreen & maximized states across Electron IPC and Web Fullscreen API
  useEffect(() => {
    const desktopBridge = window.IziDesktopBridge;
    let unsubFs: (() => void) | undefined;
    let unsubMax: (() => void) | undefined;

    if (desktopBridge) {
      desktopBridge.isFullScreen?.().then((val) => setIsFullscreen(Boolean(val))).catch(() => {});
      desktopBridge.isMaximized?.().then((val) => setIsDesktopMaximized(Boolean(val))).catch(() => {});
      unsubFs = desktopBridge.onFullScreenChange?.((val) => {
        setIsFullscreen(Boolean(val));
        if (!val) setShowFullscreenExitOverlay(false);
      });
      unsubMax = desktopBridge.onMaximizedChange?.((val) => {
        setIsDesktopMaximized(Boolean(val));
      });
    }

    const onBrowserFullscreenChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!fs) setShowFullscreenExitOverlay(false);
    };
    document.addEventListener('fullscreenchange', onBrowserFullscreenChange);

    return () => {
      unsubFs?.();
      unsubMax?.();
      document.removeEventListener('fullscreenchange', onBrowserFullscreenChange);
    };
  }, []);

  // Briefly show exit X pill when entering fullscreen, then reveal whenever mouse cursor moves to top
  useEffect(() => {
    if (!isFullscreen) {
      setShowFullscreenExitOverlay(false);
      if (fullscreenOverlayTimerRef.current) {
        window.clearTimeout(fullscreenOverlayTimerRef.current);
        fullscreenOverlayTimerRef.current = null;
      }
      return;
    }

    setShowFullscreenExitOverlay(true);
    if (fullscreenOverlayTimerRef.current) window.clearTimeout(fullscreenOverlayTimerRef.current);
    fullscreenOverlayTimerRef.current = window.setTimeout(() => {
      if (!isHoveringFullscreenBtnRef.current) {
        setShowFullscreenExitOverlay(false);
      }
    }, 2200);
  }, [isFullscreen]);

  // Mouse cursor top-edge detection (Fullscreen X button + Electron windowed controls) & keyboard shortcuts
  useEffect(() => {
    const scheduleHideFullscreenOverlay = () => {
      if (fullscreenOverlayTimerRef.current) window.clearTimeout(fullscreenOverlayTimerRef.current);
      fullscreenOverlayTimerRef.current = window.setTimeout(() => {
        if (!isHoveringFullscreenBtnRef.current) {
          setShowFullscreenExitOverlay(false);
        }
      }, 1700);
    };

    const scheduleHideDesktopControls = () => {
      if (desktopControlsTimerRef.current) window.clearTimeout(desktopControlsTimerRef.current);
      desktopControlsTimerRef.current = window.setTimeout(() => {
        if (!isHoveringDesktopControlsRef.current && !desktopControlsPinnedByEsc) {
          setShowDesktopWindowControls(false);
        }
      }, 1600);
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (isFullscreen) {
        if (e.clientY <= 72) {
          setShowFullscreenExitOverlay(true);
          scheduleHideFullscreenOverlay();
        } else if (showFullscreenExitOverlay && !isHoveringFullscreenBtnRef.current) {
          scheduleHideFullscreenOverlay();
        }
      } else if (isElectronDesktop) {
        if (e.clientY <= 44) {
          setShowDesktopWindowControls(true);
          scheduleHideDesktopControls();
        } else if (showDesktopWindowControls && !isHoveringDesktopControlsRef.current && !desktopControlsPinnedByEsc) {
          scheduleHideDesktopControls();
        }
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isFullscreen) {
          void enterOrToggleFullscreen(false);
          return;
        }
        if (isElectronDesktop) {
          setDesktopControlsPinnedByEsc((prev) => {
            const next = !prev;
            setShowDesktopWindowControls(next);
            return next;
          });
        }
      } else if (e.key === 'F11') {
        e.preventDefault();
        void enterOrToggleFullscreen();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        stepZoom('in');
      } else if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        stepZoom('out');
      } else if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        resetZoom();
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    isFullscreen,
    showFullscreenExitOverlay,
    isElectronDesktop,
    showDesktopWindowControls,
    desktopControlsPinnedByEsc,
    enterOrToggleFullscreen,
    stepZoom,
    resetZoom,
  ]);


  useEffect(() => {
    const nativeBridge = window.KevinAssistantNative;
    if (!nativeBridge) return;

    window.KevinAssistantBridge = {
      send: async (requestJson: string) => {
        try {
          const request = JSON.parse(requestJson) as {
            prompt?: string;
            imageBase64?: string;
          };
          const prompt = request.prompt?.trim();
          if (!prompt) {
            throw new Error('Kevin AI received an empty assistant request.');
          }

          const attachment = request.imageBase64
            ? {
                base64: request.imageBase64,
                mimeType: 'image/jpeg',
                name: 'live-screen.jpg',
              }
            : undefined;
          const response = await sendMessageToGemini(
            [],
            prompt,
            undefined,
            attachment,
            'gemini-4-hydrogen'
          );
          nativeBridge.onGeminiResponse?.(response);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Kevin AI could not process the request.';
          nativeBridge.onGeminiError?.(message);
        }
      },
      startVoice: async () => {
        await assistantStartVoiceRef.current();
      },
      stopVoice: async (imageBase64?: string) => {
        await assistantStopVoiceRef.current(imageBase64);
      },
    };
    nativeBridge.onAssistantReady?.();

    return () => {
      delete window.KevinAssistantBridge;
    };
  }, []);

  const isDedicatedAssistantOverlay = typeof window !== 'undefined' && (
    new URLSearchParams(window.location.search).get('assistant') === '1' ||
    Boolean((window as any).KevinOverlayBridge?.isOverlay?.())
  );

  const setAppTheme = (nextTheme: 'light' | 'dark') => {
    const safeNextTheme: 'light' | 'dark' = nextTheme === 'dark' ? 'dark' : 'light';
    if (themeRef.current === safeNextTheme) return;
    if (lastCloudSettingApplyTimerRef.current !== null) {
      window.clearTimeout(lastCloudSettingApplyTimerRef.current);
      lastCloudSettingApplyTimerRef.current = null;
    }
    isApplyingCloudSettingsRef.current = false;
    localSettingsRevisionRef.current += 1;
    const nextRevision = localSettingsRevisionRef.current;
    hasLocalThemeOverrideRef.current = true;
    themeRef.current = safeNextTheme;
    localStorage.setItem('kevin_ai_theme', safeNextTheme);
    localStorage.setItem(THEME_LIGHT_DEFAULT_MIGRATION_KEY, 'true');
    setTheme(safeNextTheme);

    const targetUid =
      auth.currentUser?.uid ||
      authUid ||
      activeApiKeysUidRef.current ||
      localStorage.getItem(LAST_AUTHENTICATED_UID_KEY) ||
      '';
    if (!targetUid) {
      return;
    }
    void saveUserThemeToCloud(targetUid, safeNextTheme, {
      displayName: userNameRef.current || auth.currentUser?.displayName || '',
      customInstructions: customInstructionsRef.current,
      newsCustomInstructions: newsCustomInstructionsRef.current,
      selectedModel: selectedModelRef.current,
      permissions: agentPermissionsRef.current,
      favorites: getFavorites(),
      aiMemoryEnabled: aiMemoryEnabledRef.current,
      newsEnabled: newsEnabledRef.current,
      ...advancedAiSettingsRef.current,
      ...appearanceSettingsRef.current,
      ...forexSettingsRef.current,
      ...(mt5AgentConfigRef.current ? { mt5AgentConfig: mt5AgentConfigRef.current } : {}),
    })
      .then(() => {
        if (localSettingsRevisionRef.current <= nextRevision) {
          hasLocalThemeOverrideRef.current = false;
        }
      })
      .catch((err) => {
        const code = String((err as { code?: string })?.code || '');
        const message = err instanceof Error ? err.message : String(err);
        console.error('[Theme Sync] Immediate theme cloud sync failed:', {
          uid: targetUid,
          theme: safeNextTheme,
          code,
          message,
        });
      });
  };

  const toggleTheme = () => {
    setAppTheme(themeRef.current === 'light' ? 'dark' : 'light');
  };
  const [showSplash, setShowSplash] = useState(() => !isDedicatedAssistantOverlay);
  const [splashFadeOut, setSplashFadeOut] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showAssistantOverlay, setShowAssistantOverlay] = useState(false);
  const [activeNewsPopup, setActiveNewsPopup] = useState<DailyNewsBriefing | null>(null);
  const [activeForexPopup, setActiveForexPopup] = useState<ForexMarketUpdate | null>(null);
  const [activeFootballPopup, setActiveFootballPopup] = useState<FootballNotification | null>(null);
  const [focusedLiveScoreMatchId, setFocusedLiveScoreMatchId] = useState<string | null>(null);
  const [voiceMenuMsgId, setVoiceMenuMsgId] = useState<string | null>(null);
  const [translateMenuState, setTranslateMenuState] = useState<{
    messageId: string;
    originalText: string;
    left: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const [translatedMessages, setTranslatedMessages] = useState<Record<string, { lang: ForexMonitorLanguage; text: string }>>({});
  const [translatingMessageIds, setTranslatingMessageIds] = useState<Record<string, boolean>>({});
  const inFlightTranslationsRef = useRef<Set<string>>(new Set());
  const [preferredTtsVoice, setPreferredTtsVoice] = useState<KevinTtsVoiceType>(() => {
    try {
      const saved = localStorage.getItem('izi_ai_tts_voice_v1');
      if (saved === 'male' || saved === 'child' || saved === 'female') return saved;
    } catch {
      // ignore storage errors
    }
    return 'female';
  });
  const [ttsState, setTtsState] = useState<{
    messageId: string | null;
    status: 'idle' | 'loading' | 'playing';
    voiceType: KevinTtsVoiceType | null;
  }>({ messageId: null, status: 'idle', voiceType: null });

  useEffect(() => {
    const unsubClick = window.IziDesktopBridge?.onNotificationClicked?.(({ tag }) => {
      if (!tag) return;
      if (tag.startsWith('football:')) {
        const matchId = tag.slice('football:'.length);
        if (matchId) setFocusedLiveScoreMatchId(matchId);
        navigateModalStep(null, 'liveScore');
      } else if (tag.startsWith('news:')) {
        setActiveNewsPopup(null);
        openNewsChannel();
      } else if (tag.startsWith('forex:')) {
        setActiveForexPopup(null);
        openForexChannel();
      }
    });
    return () => unsubClick?.();
  }, []);

  useEffect(() => {
    if (!voiceMenuMsgId) return;
    const closeMenu = () => setVoiceMenuMsgId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, [voiceMenuMsgId]);

  useEffect(() => {
    if (!translateMenuState) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-translate-popover],[data-translate-trigger]')) {
        return;
      }
      setTranslateMenuState(null);
    };
    const handleScrollClose = () => setTranslateMenuState(null);
    window.addEventListener('pointerdown', handlePointerDown);
    const chatEl = chatContainerRef.current;
    chatEl?.addEventListener('scroll', handleScrollClose, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      chatEl?.removeEventListener('scroll', handleScrollClose);
    };
  }, [translateMenuState]);

  useEffect(() => () => {
    stopReplySpeech();
  }, []);

  useEffect(() => {
    if (!isDedicatedAssistantOverlay) return;
    document.documentElement.style.backgroundColor = 'transparent';
    document.body.style.backgroundColor = 'transparent';
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    return () => {
      document.documentElement.style.backgroundColor = '';
      document.body.style.backgroundColor = '';
    };
  }, [isDedicatedAssistantOverlay]);

  useEffect(() => {
    if (isDedicatedAssistantOverlay) return;
    const canvasBg = theme === 'dark' ? '#111b21' : '#ECE5DD';
    document.documentElement.style.backgroundColor = canvasBg;
    document.body.style.backgroundColor = canvasBg;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
  }, [theme, isDedicatedAssistantOverlay]);

  useEffect(() => {
    if (isDedicatedAssistantOverlay) return;
    const openOnWake = () => {
      setShowAssistantOverlay(true);
    };
    window.addEventListener('kevinWakeWordTriggered', openOnWake);
    return () => {
      window.removeEventListener('kevinWakeWordTriggered', openOnWake);
    };
  }, [isDedicatedAssistantOverlay]);

  useEffect(() => {
    if (isDedicatedAssistantOverlay) return;
    try {
      (window as any).KevinAgentBridge?.setInAppOverlayOpen?.(showAssistantOverlay);
    } catch {
      // ignore
    }
  }, [showAssistantOverlay, isDedicatedAssistantOverlay]);

  useEffect(() => {
    const startTime = Date.now();
    const duration = 2200;

    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const current = Math.min(Math.floor((elapsed / duration) * 100), 100);
      setProgress(current);
      if (current >= 100) {
        clearInterval(interval);
      }
    }, 20);

    const timer = setTimeout(() => {
      setSplashFadeOut(true);
      setTimeout(() => setShowSplash(false), 700);
    }, duration);

    return () => {
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, []);
  const [currentSessionId, setCurrentSessionId] = useState<number>(() => {
    const savedId = localStorage.getItem('kevin_current_session_id');
    if (savedId) {
      const numId = Number(savedId);
      if (sessions.some(s => s.id === numId)) return numId;
    }
    const firstRegular = sessions.find(s => !isSystemChannelSession(s));
    return (firstRegular || sessions[0]).id;
  });
  const currentSessionIdRef = useRef<number>(currentSessionId);
  currentSessionIdRef.current = currentSessionId;

  const [messages, setMessages] = useState<Message[]>(() => {
    const savedId = localStorage.getItem('kevin_current_session_id');
    const numId = savedId ? Number(savedId) : null;
    const current = sessions.find(s => s.id === numId) || sessions.find(s => !isSystemChannelSession(s)) || sessions[0];
    return current ? current.messages : sessions[0].messages;
  });

  useEffect(() => {
    const current = sessions.find(s => s.id === currentSessionId);
    if (current) {
      setMessages(current.messages);
    }
    try {
      localStorage.setItem('kevin_current_session_id', currentSessionId.toString());
    } catch {
      // ignore storage errors
    }
  }, [currentSessionId]);
  const composerRef = useRef<ChatComposerHandle | null>(null);
  const composerSendRef = useRef<((text: string) => void) | null>(null);
  const composerToggleRecordingRef = useRef<((currentText: string) => void) | null>(null);
  const composerOpenLiveVoiceRef = useRef<(() => void) | null>(null);
  const handleComposerSend = useCallback((text: string) => {
    composerSendRef.current?.(text);
  }, []);
  const handleComposerToggleRecording = useCallback((currentText: string) => {
    composerToggleRecordingRef.current?.(currentText);
  }, []);
  const handleComposerOpenLiveVoice = useCallback(() => {
    composerOpenLiveVoiceRef.current?.();
  }, []);
  const [screenSharingActive, setScreenSharingActive] = useState(false);
  const [latestScreenFrame, setLatestScreenFrame] = useState<AttachmentItem | null>(null);
  const [generatingChatIds, setGeneratingChatIds] = useState<number[]>([]);
  const [typingChatIds, setTypingChatIds] = useState<number[]>([]);
  const generatingChatIdsRef = useRef<Set<number>>(new Set());
  const abortControllersByChatRef = useRef<Map<number, AbortController>>(new Map());
  const streamersByChatRef = useRef<Map<number, SmoothTokenStreamer>>(new Map());
  const isAnyChatGenerating = generatingChatIds.length > 0;
  const isCurrentChatGenerating = generatingChatIds.includes(currentSessionId);
  const isCurrentChatTyping = typingChatIds.includes(currentSessionId);
  const setChatGenerating = useCallback((chatId: number, active: boolean) => {
    if (active) {
      generatingChatIdsRef.current.add(chatId);
      setGeneratingChatIds((prev) => (prev.includes(chatId) ? prev : [...prev, chatId]));
    } else {
      generatingChatIdsRef.current.delete(chatId);
      setGeneratingChatIds((prev) => (prev.includes(chatId) ? prev.filter((id) => id !== chatId) : prev));
    }
  }, []);
  const setChatTyping = useCallback((chatId: number, active: boolean) => {
    setTypingChatIds((prev) => {
      if (active) return prev.includes(chatId) ? prev : [...prev, chatId];
      return prev.includes(chatId) ? prev.filter((id) => id !== chatId) : prev;
    });
  }, []);
  const [isTranscribingSTT, setIsTranscribingSTT] = useState(false);
  const [aiThinkingSteps, setAiThinkingSteps] = useState<string[]>([
    "Gusesengura ubutumwa n'ikibazo...",
    "Gushakisha muri Saved Library & Google Drive...",
    "Gusoma amadosiye cyangwa ifoto yoherejwe...",
    "Gusesengura no gutegura igisubizo...",
  ]);
  const [activeThinkingStepIdx, setActiveThinkingStepIdx] = useState<number>(0);
  const [thinkingSeconds, setThinkingSeconds] = useState<number>(0);

  useEffect(() => {
    if (!isCurrentChatGenerating && !isCurrentChatTyping && !isTranscribingSTT) {
      setThinkingSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setThinkingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isCurrentChatGenerating, isCurrentChatTyping, isTranscribingSTT]);

  useEffect(() => {
    if (!isCurrentChatGenerating && !isCurrentChatTyping) {
      setActiveThinkingStepIdx(0);
      return;
    }
    const interval = window.setInterval(() => {
      setActiveThinkingStepIdx((prev) => (prev + 1) % aiThinkingSteps.length);
    }, 1100);
    return () => window.clearInterval(interval);
  }, [isCurrentChatGenerating, isCurrentChatTyping, aiThinkingSteps.length]);

  const latestSessionsRef = useRef(sessions);
  latestSessionsRef.current = sessions;

  useEffect(() => {
    if (!isAnyChatGenerating) {
      saveChatHistory(sessions);
      return;
    }
    const timer = window.setTimeout(() => {
      saveChatHistory(latestSessionsRef.current);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [sessions, isAnyChatGenerating]);

  useEffect(() => {
    const flushSessions = () => saveChatHistory(latestSessionsRef.current);
    window.addEventListener('pagehide', flushSessions);
    return () => {
      window.removeEventListener('pagehide', flushSessions);
      flushSessions();
    };
  }, []);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [attachmentPopupOpen, setAttachmentPopupOpen] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [userName, setUserName] = useState<string>(() => localStorage.getItem('kevin_user_name') || localStorage.getItem('kevin_ai_user_name') || '');
  const [userAccountLabel, setUserAccountLabel] = useState<string>(() => localStorage.getItem('kevin_user_account') || localStorage.getItem('kevin_user_name') || '');
  const [tempUserName, setTempUserName] = useState<string>(() => localStorage.getItem('kevin_user_name') || localStorage.getItem('kevin_ai_user_name') || '');
  const [showProfileModal, setShowProfileModal] = useState<boolean>(() => !localStorage.getItem('kevin_user_name') && !localStorage.getItem('kevin_ai_user_name'));
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [loginMethod, setLoginMethod] = useState<'email' | 'phone'>('email');
  const [loginUsername, setLoginUsername] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginCountryCode, setLoginCountryCode] = useState('+250');
  const [countryDropdownOpen, setCountryDropdownOpen] = useState(false);
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPhoneNickname, setLoginPhoneNickname] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginConfirmPassword, setLoginConfirmPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginSuccessMsg, setLoginSuccessMsg] = useState('');
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<SavedDeviceAccount[]>(() => getSavedDeviceAccounts());
  const [switchingAccountTarget, setSwitchingAccountTarget] = useState<SavedDeviceAccount | null>(null);
  const [showGoogleChooserModal, setShowGoogleChooserModal] = useState(false);
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);
  const [activeGoogleChooserEmail, setActiveGoogleChooserEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!showGoogleChooserModal) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isGoogleSigningIn) {
        setShowGoogleChooserModal(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [showGoogleChooserModal, isGoogleSigningIn]);

  const selectedCountry =
    COUNTRY_CODES.find((c) => c.code === loginCountryCode) || COUNTRY_CODES[0];

  const handleForgotPassword = async () => {
    if (isAuthSubmitting) return;
    setLoginError('');
    setLoginSuccessMsg('');
    const targetInput = loginEmail.trim();
    if (!targetInput) {
      setLoginError('Banza wandike Email cyangwa Username yawe hejuru kugira ngo twohereze link yo guhindura Password.');
      return;
    }
    setIsAuthSubmitting(true);
    try {
      const { sentTo } = await sendDatabasePasswordReset(targetInput);
      setLoginSuccessMsg(`✅ Link yo guhindura Password yoherejwe kuri ${sentTo}. Reba muri Inbox cyangwa Spam!`);
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'izi/account-not-in-database' || code === 'auth/user-not-found') {
        setLoginError('Nta konti ihuye n’iyo Email cyangwa Username yabonetse.');
      } else if (code === 'izi/phone-password-reset-unsupported') {
        setLoginError('Konti ya telefone ntishobora koherezwa reset link kuri email.');
      } else if (code === 'auth/invalid-email') {
        setLoginError('Shyiramo Email cyangwa Username yemewe.');
      } else {
        setLoginError('Kohereza link yo guhindura Password byanze. Ongera ugerageze.');
      }
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleEmailOrPhoneAuth = async () => {
    if (isAuthSubmitting) return;
    setLoginError('');
    setLoginSuccessMsg('');
    setCountryDropdownOpen(false);
    let identifier = '';
    let displayName = '';
    let cleanUsername: string | undefined;

    if (authMode === 'register') {
      const normalizedUser = normalizeUsernameKey(loginUsername);
      if (!normalizedUser) {
        setLoginError('Shyiramo Username yawe (urugero: kevin_250).');
        return;
      }
      if (!isValidUsernameFormat(normalizedUser)) {
        setLoginError('Username igomba kugira inyuguti 3–32 (a-z, 0-9, _ cyangwa -) nta mwanya urimo.');
        return;
      }
      cleanUsername = normalizedUser;
    }

    if (loginMethod === 'email') {
      if (authMode === 'register') {
        const cleanEmail = loginEmail.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          setLoginError('Shyiramo email yuzuye kandi yemewe (urugero: izina@gmail.com).');
          return;
        }
        identifier = cleanEmail;
        displayName = cleanUsername || cleanEmail.split('@')[0] || cleanEmail;
      } else {
        const rawInput = loginEmail.trim();
        if (!rawInput) {
          setLoginError('Shyiramo Email cyangwa Username yawe.');
          return;
        }
        if (rawInput.includes('@')) {
          const cleanEmail = rawInput.toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
            setLoginError('Shyiramo email yuzuye kandi yemewe (urugero: izina@gmail.com).');
            return;
          }
          identifier = cleanEmail;
          displayName = cleanEmail.split('@')[0] || cleanEmail;
        } else {
          const cleanLoginUser = normalizeUsernameKey(rawInput);
          if (!isValidUsernameFormat(cleanLoginUser)) {
            setLoginError('Username igomba kugira inyuguti 3–32 (a-z, 0-9, _ cyangwa -).');
            return;
          }
          identifier = cleanLoginUser;
          displayName = cleanLoginUser;
        }
      }
    } else {
      const digitsOnly = loginPhone.replace(/\D/g, '');
      const stripped = digitsOnly.replace(/^0+/, '');
      if (stripped.length < 7 || stripped.length > 14) {
        setLoginError('Shyiramo nimero ya telefone yuzuye (imibare 7–14).');
        return;
      }
      identifier = normalizePhoneWithCountryCode(loginCountryCode, loginPhone);
      const cleanNick = loginPhoneNickname.trim().slice(0, 100);
      if (cleanNick && /^\+?[0-9\s-]{6,}$/.test(cleanNick)) {
        setLoginError('Username/Izina rigomba kuba amagambo, atari nimero ya telefone.');
        return;
      }
      displayName = cleanNick || cleanUsername || '';
    }

    if (loginPassword.length < 6) {
      setLoginError('Ijambo ry’ibanga (Password) rigomba kugira nibura inyuguti 6.');
      return;
    }

    if (authMode === 'register' && loginPassword !== loginConfirmPassword) {
      setLoginError('Ijambo ry’ibanga ridahuje! Nyamuneka subi mo neza password yawe.');
      return;
    }

    setIsAuthSubmitting(true);
    try {
      const accountResult =
        authMode === 'register'
          ? await createDatabaseAccount({
              method: loginMethod,
              identifier,
              displayName: displayName || cleanUsername || 'Umukoresha',
              password: loginPassword,
              username: cleanUsername,
            })
          : await loginWithDatabaseAccount({
              method: loginMethod,
              identifier,
              password: loginPassword,
              preferredDisplayName: loginMethod === 'phone' && displayName ? displayName : undefined,
            });

      localStorage.setItem('kevin_user_name', accountResult.displayName);
      localStorage.setItem('kevin_ai_user_name', accountResult.displayName);
      localStorage.setItem('kevin_user_account', accountResult.identifier);
      activeApiKeysUidRef.current = accountResult.uid;
      setAuthUid(accountResult.uid);
      setSavedAccounts(
        upsertSavedDeviceAccount({
          uid: accountResult.uid,
          displayName: accountResult.displayName,
          identifier: accountResult.identifier,
          method: accountResult.method,
        })
      );
      setUserName(accountResult.displayName);
      setUserAccountLabel(accountResult.identifier);
      setTempUserName(accountResult.displayName);
      setSwitchingAccountTarget(null);
      setLoginUsername('');
      setLoginPassword('');
      setLoginPhoneNickname('');
      setLoginError('');
      setLoginSuccessMsg('');
      setCountryDropdownOpen(false);
      if (modalReturnStackRef.current.length > 0) {
        closeModalStep('profileModal');
      } else {
        modalReturnStackRef.current = [];
        setShowProfileModal(false);
      }
      showToastMessage(`✨ Ikaze kuri Izi AI, ${accountResult.displayName}!`);
    } catch (err: any) {
      const code = String(err?.code || '');
      const msg = String(err?.message || '');
      if (code === 'izi/username-already-exists') {
        setLoginError('Iyi Username isanzwe ikoreshwa n’undi muntu! Hitamo indi itandukanye.');
      } else if (code === 'izi/invalid-username') {
        setLoginError('Username igomba kugira inyuguti 3–32 (a-z, 0-9, _ cyangwa -) nta mwanya urimo.');
      } else if (code === 'auth/email-already-in-use') {
        setLoginError('Iyi konti isanzwe iri muri database! Kanda "Log In" kugira ngo winjire.');
      } else if (code === 'auth/user-not-found' || code === 'izi/account-not-in-database') {
        setLoginError('Nta konti ufite muri database! Banza ukande "Sign Up" ufungure konti yawe.');
      } else if (code === 'auth/wrong-password') {
        setLoginError('Ijambo ry’ibanga (Password) si ryo. Ongera ugerageze.');
      } else if (code === 'auth/invalid-credential') {
        setLoginError(
          'Nta konti ufite muri database cyangwa Password si yo. Niba utarakora konti, banza ukande "Sign Up".'
        );
      } else if (code === 'auth/weak-password') {
        setLoginError('Ijambo ry’ibanga rigomba kugira nibura inyuguti 6.');
      } else if (code === 'auth/operation-not-allowed') {
        setLoginError(
          'Kwinjira na Email/Phone birasaba kubyemerera muri Firebase Console (Authentication → Sign-in method → Email/Password). Koresha "Google" cyangwa ubyemereze.'
        );
      } else if (code === 'auth/too-many-requests') {
        setLoginError('Wagerageje kenshi cyane. Tegereza akanya gato wongere ugerageze.');
      } else if (code === 'auth/network-request-failed') {
        setLoginError('Nta murongo wa interineti uhagije. Reba interineti yawe wongere ugerageze.');
      } else if (msg.includes('Missing or insufficient permissions')) {
        setLoginError('Database yanze uburenganzira (PERMISSION_DENIED). Ongera ugerageze.');
      } else {
        setLoginError(
          authMode === 'login'
            ? 'Nta konti ibonetse muri database. Banza ukande "Sign Up" uyifungure.'
            : 'Gufungura konti muri database byanze. Ongera ugerageze.'
        );
      }
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleSaveUserNameFromSettings = () => {
    const trimmed = tempUserName.trim();
    if (!trimmed) {
      showToastMessage("⚠️ Nyamuneka shyiramo izina ryawe!");
      return;
    }
    localStorage.setItem('kevin_user_name', trimmed);
    localStorage.setItem('kevin_ai_user_name', trimmed);
    userNameRef.current = trimmed;
    setUserName(trimmed);
    const activeUid = auth.currentUser?.uid;
    if (activeUid) {
      setSavedAccounts((prev) =>
        prev.map((acct) => (acct.uid === activeUid ? { ...acct, displayName: trimmed } : acct))
      );
      const existingMatch = savedAccounts.find((acct) => acct.uid === activeUid);
      if (existingMatch) {
        setSavedAccounts(
          upsertSavedDeviceAccount({
            ...existingMatch,
            displayName: trimmed,
          })
        );
      }
      void updateCloudUserDisplayName(activeUid, trimmed).catch((err) => {
        console.warn('Unable to sync displayName to cloud:', err);
      });
      void flushCurrentSettingsToCloud({ displayName: trimmed }).catch((err) => {
        console.warn('Immediate displayName cloud sync warning:', err);
      });
    }
    showToastMessage(`✨ Izina ryahinduwe neza: ${trimmed}`);
  };

  const handleGoogleAuthLogin = async (
    loginHint?: unknown,
    options?: { forceAccountSelect?: boolean }
  ) => {
    if (isGoogleSigningIn) return;
    const resolvedHint = typeof loginHint === 'string' && loginHint.trim() ? loginHint.trim() : undefined;
    const forceAccountSelect = Boolean(options?.forceAccountSelect);
    setLoginError('');
    setIsGoogleSigningIn(true);
    setActiveGoogleChooserEmail(forceAccountSelect ? '__add__' : (resolvedHint || '__direct__'));
    try {
      const result = await signInWithGoogleAccount(resolvedHint, { forceAccountSelect });
      const firebaseUser = auth.currentUser;
      if (!firebaseUser?.uid) {
        const msg = 'Kwinjira na Google muri konti ya Izi AI ntibyarangiye (Firebase Auth). Ongera ugerageze.';
        setLoginError(msg);
        showToastMessage(`⚠️ ${msg}`);
        setShowGoogleChooserModal(false);
        return;
      }
      try {
        await ensureGoogleUserInDatabase(result.user);
      } catch (dbSyncErr) {
        console.warn('Google profile Firestore sync note:', dbSyncErr);
      }
      const nameToUse = firebaseUser.displayName || result.user.displayName || result.user.email || 'Umukoresha';
      const accountStr = firebaseUser.email || result.user.email || nameToUse;
      const resolvedUid = firebaseUser.uid;
      activeApiKeysUidRef.current = resolvedUid;
      setAuthUid(resolvedUid);
      localStorage.setItem('kevin_user_name', nameToUse);
      localStorage.setItem('kevin_ai_user_name', nameToUse);
      localStorage.setItem('kevin_user_account', accountStr);
      setSavedAccounts(
        upsertSavedDeviceAccount({
          uid: resolvedUid,
          displayName: nameToUse,
          identifier: accountStr,
          method: 'google',
          photoURL: firebaseUser.photoURL || result.user.photoURL || null,
        })
      );
      setUserName(nameToUse);
      setUserAccountLabel(accountStr);
      setTempUserName(nameToUse);
      setSwitchingAccountTarget(null);
      setLoginError('');
      setCountryDropdownOpen(false);
      setShowGoogleChooserModal(false);
      if (modalReturnStackRef.current.length > 0) {
        closeModalStep('profileModal');
      } else {
        modalReturnStackRef.current = [];
        setShowProfileModal(false);
      }
      showToastMessage(`✨ Ikaze kuri Izi AI, ${nameToUse}!`);
    } catch (err: any) {
      setShowGoogleChooserModal(false);
      if (err?.code === 'auth/unauthorized-domain') {
        const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
        const domainMsg = currentHost
          ? `Domain "${currentHost}" ntabwo yemewe muri Firebase Authorized Domains. Yishyire muri Firebase Console → Authentication → Settings → Authorized domains.`
          : 'Iyi domain ntabwo yemewe muri Firebase Authorized Domains.';
        setLoginError(domainMsg);
        showToastMessage(`⚠️ ${domainMsg}`);
      } else if (err?.code === 'auth/popup-blocked') {
        const msg = 'Browser yafunze popup ya Google. Emerera popups kuri iyi site wongere ugerageze.';
        setLoginError(msg);
        showToastMessage(`⚠️ ${msg}`);
      } else if (err?.code !== 'auth/popup-closed-by-user') {
        const msg = `Kwinjira na Google byanze: ${err?.message || 'Unknown error'}`;
        setLoginError(msg);
        showToastMessage(`⚠️ ${msg}`);
      }
    } finally {
      setIsGoogleSigningIn(false);
      setActiveGoogleChooserEmail(null);
    }
  };

  const handleOpenGoogleChooser = () => {
    if (isGoogleSigningIn) return;
    setLoginError('');
    setLoginSuccessMsg('');
    const googleAccounts = savedAccounts.filter((a) => a.method === 'google');
    if (googleAccounts.length > 0) {
      setShowGoogleChooserModal(true);
    } else {
      void handleGoogleAuthLogin(undefined, { forceAccountSelect: true });
    }
  };

  const handleSwitchSavedAccount = (acct: SavedDeviceAccount) => {
    const isAlreadyActive = Boolean(
      (authUid && acct.uid === authUid) ||
      (!authUid && acct.identifier === userAccountLabel && userName)
    );
    if (isAlreadyActive) {
      setShowAccountPopover(false);
      if (showProfileModal) {
        setShowProfileModal(false);
      }
      return;
    }

    const cameFromDrawer = drawerOpen;
    setShowAccountPopover(false);
    setLoginError('');
    setCountryDropdownOpen(false);

    if (acct.method === 'google') {
      setDrawerOpen(false);
      setSwitchingAccountTarget(null);
      void handleGoogleAuthLogin(acct.identifier);
      return;
    }

    setSwitchingAccountTarget(acct);
    setAuthMode('login');
    setLoginMethod(acct.method);
    setLoginPassword('');
    if (acct.method === 'email') {
      setLoginEmail(acct.identifier);
    } else {
      const matchedCountry = [...COUNTRY_CODES]
        .sort((a, b) => b.code.length - a.code.length)
        .find((c) => acct.identifier.startsWith(c.code));
      if (matchedCountry) {
        setLoginCountryCode(matchedCountry.code);
        setLoginPhone(acct.identifier.slice(matchedCountry.code.length));
      } else {
        setLoginPhone(acct.identifier);
      }
      setLoginPhoneNickname(acct.displayName || '');
    }
    if (cameFromDrawer) {
      navigateModalStep('drawer', 'profileModal');
    } else {
      setShowProfileModal(true);
    }
  };

  const handleOpenAddAccount = () => {
    const cameFromDrawer = drawerOpen;
    setShowAccountPopover(false);
    setSwitchingAccountTarget(null);
    setAuthMode('login');
    setLoginUsername('');
    setLoginEmail('');
    setLoginPhone('');
    setLoginPhoneNickname('');
    setLoginPassword('');
    setLoginError('');
    setLoginSuccessMsg('');
    setCountryDropdownOpen(false);
    navigateModalStep(cameFromDrawer ? 'drawer' : null, 'profileModal');
  };

  const handleRemoveSavedAccount = (uidToRemove: string) => {
    const updated = removeSavedDeviceAccount(uidToRemove);
    setSavedAccounts(updated);
    if (switchingAccountTarget?.uid === uidToRemove) {
      setSwitchingAccountTarget(null);
    }
  };

  const [customInstructions, setCustomInstructions] = useState<string>(() => localStorage.getItem('kevin_custom_instructions') || localStorage.getItem('kevin_ai_custom_instructions') || '');
  const [tempCustomInstructions, setTempCustomInstructions] = useState<string>(() => localStorage.getItem('kevin_custom_instructions') || localStorage.getItem('kevin_ai_custom_instructions') || '');
  const [showCustomInstructionsModal, setShowCustomInstructionsModal] = useState<boolean>(false);

  const handleSaveCustomInstructions = () => {
    const trimmed = tempCustomInstructions.trim();
    if (trimmed) {
      localStorage.setItem('kevin_custom_instructions', trimmed);
      localStorage.setItem('kevin_ai_custom_instructions', trimmed);
      customInstructionsRef.current = trimmed;
      setCustomInstructions(trimmed);
      showToastMessage("✨ Custom Instructions zabitswe neza!");
    } else {
      localStorage.removeItem('kevin_custom_instructions');
      localStorage.removeItem('kevin_ai_custom_instructions');
      customInstructionsRef.current = '';
      setCustomInstructions('');
      showToastMessage("✨ Custom Instructions zasibwe.");
    }
    void flushCurrentSettingsToCloud({ customInstructions: trimmed }).catch((err) => {
      console.warn('Immediate custom instructions cloud sync warning:', err);
    });
    closeModalStep('customInstructions');
  };

  const [newsEnabled, setNewsEnabled] = useState<boolean>(() => isDailyNewsEnabled());
  const [newsCustomInstructions, setNewsCustomInstructions] = useState<string>(() => getNewsCustomInstructions());
  const [tempNewsCustomInstructions, setTempNewsCustomInstructions] = useState<string>(() => getNewsCustomInstructions());
  const [showNewsInstructionsModal, setShowNewsInstructionsModal] = useState<boolean>(false);

  const handleToggleNewsEnabled = (nextEnabled: boolean) => {
    setDailyNewsEnabledLocal(nextEnabled);
    newsEnabledRef.current = nextEnabled;
    setNewsEnabled(nextEnabled);
    void flushCurrentSettingsToCloud({ newsEnabled: nextEnabled }).catch((err) => {
      console.warn('Cloud News toggle sync warning:', err);
    });
    if (nextEnabled) {
      showToastMessage("📰 Amakuru ya Izi AI yafunguwe! Ubu uzajya uyabona buri munsi.");
    } else {
      setActiveNewsPopup(null);
      showToastMessage("📰 Amakuru ya Izi AI yafunzwe.");
    }
  };

  const [forexSettings, setForexSettings] = useState<ForexMonitorSettings>(() => loadLocalForexSettings());
  const [forexUnreadCount, setForexUnreadCount] = useState<number>(() => loadLocalForexUnreadCount());
  const [isCheckingForex, setIsCheckingForex] = useState<boolean>(false);
  const [lastForexCheckedAtMs, setLastForexCheckedAtMs] = useState<number>(() => loadLocalForexLastCheckMs());
  const [showForexSettingsModal, setShowForexSettingsModal] = useState<boolean>(false);
  const [goldSpotQuote, setGoldSpotQuote] = useState<XauUsdSpotQuote | null>(null);
  const [isLoadingGoldSpot, setIsLoadingGoldSpot] = useState<boolean>(false);
  const [showClearForexConfirm, setShowClearForexConfirm] = useState<boolean>(false);
  const [isClearingForex, setIsClearingForex] = useState<boolean>(false);
  const [showClearNewsConfirm, setShowClearNewsConfirm] = useState<boolean>(false);
  const [isClearingNews, setIsClearingNews] = useState<boolean>(false);
  const [isLoadingChatMessages, setIsLoadingChatMessages] = useState<boolean>(false);
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState<boolean>(false);
  const [showChartAnalyzerModal, setShowChartAnalyzerModal] = useState<boolean>(false);
  const [showMt5BridgeModal, setShowMt5BridgeModal] = useState<boolean>(false);
  const [mt5AgentConfig, setMt5AgentConfig] = useState<Mt5AgentCloudConfig | undefined>(undefined);

  const handleComposerPasteImage = useCallback((event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = event.clipboardData?.items;
    if (!items || items.length === 0) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type && item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          event.preventDefault();
          void (async () => {
            try {
              const attachment = await compressImageToAttachment(blob, {
                name: `chart_paste_${Date.now()}.png`,
                mimeType: blob.type || 'image/png',
                maxDim: 1600,
                quality: 0.9,
              });
              setAttachedImages((prev) => [...prev, attachment]);
              showToastMessage(
                forexSettings.forexLanguage === 'rw'
                  ? 'Ifoto / Chart screenshot yashyizwe mu butumwa!'
                  : 'Image / chart screenshot attached!'
              );
            } catch {
              showToastMessage(
                forexSettings.forexLanguage === 'rw'
                  ? 'Ntibyakunze gushyiramo ifoto.'
                  : 'Could not paste image.'
              );
            }
          })();
          return;
        }
      }
    }
  }, [forexSettings.forexLanguage]);

  const formatForexKigaliClock = (ms: number): string => {
    if (!ms || !Number.isFinite(ms)) return 'Not checked yet';
    try {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Kigali',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(ms)) + ' CAT';
    } catch {
      return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
  };

  const refreshLiveGoldSpot = async (force = false): Promise<XauUsdSpotQuote | null> => {
    setIsLoadingGoldSpot(true);
    try {
      const quote = await fetchLiveGoldSpotQuote(force);
      if (quote) {
        setGoldSpotQuote(quote);
      }
      return quote;
    } finally {
      setIsLoadingGoldSpot(false);
    }
  };

  const handleClearAllForexData = async (): Promise<void> => {
    if (isClearingForex || isClearingChatsRef.current) return;
    isClearingChatsRef.current = true;
    setIsClearingForex(true);

    if (chatSyncTimerRef.current !== null) {
      window.clearTimeout(chatSyncTimerRef.current);
      chatSyncTimerRef.current = null;
    }

    try {
      const oldForexSession = latestSessionsRef.current.find(isForexChannelSession);
      const oldMessageIds = new Set((oldForexSession?.messages || []).map((m) => m.id));

      const nextSessions = latestSessionsRef.current.map((s) =>
        isForexChannelSession(s)
          ? {
              ...s,
              id: FOREX_CHANNEL_SESSION_ID,
              title: FOREX_CHANNEL_TITLE,
              isForexChannel: true,
              messages: [],
              timestamp: Date.now(),
            }
          : s
      );

      latestSessionsRef.current = nextSessions;
      setSessions(nextSessions);
      if (currentSessionIdRef.current === FOREX_CHANNEL_SESSION_ID) {
        setMessages([]);
      }
      saveChatHistory(nextSessions);

      if (oldMessageIds.size > 0) {
        setTranslatedMessages((prev) => {
          const next = { ...prev };
          for (const mid of oldMessageIds) {
            delete next[mid];
          }
          return next;
        });
      }

      const resetForex = clearLocalForexData();
      forexSettingsRef.current = resetForex;
      setForexSettings(resetForex);
      setForexUnreadCount(0);
      setLastForexCheckedAtMs(0);
      setActiveForexPopup(null);

      const targetUid = auth.currentUser?.uid || authUid;
      if (targetUid && auth.currentUser?.uid === targetUid) {
        await permanentlyClearChannelInCloud(targetUid, FOREX_CHANNEL_SESSION_ID, {
          title: FOREX_CHANNEL_TITLE,
          isForexChannel: true,
        }).catch((err) => {
          console.warn('Cloud Forex thread clear warning:', err);
        });
        await flushCurrentSettingsToCloud({ forexSeenHashes: [] }).catch((err) => {
          console.warn('Cloud Forex seen hashes reset warning:', err);
        });
      }

      setShowClearForexConfirm(false);
      setShowForexSettingsModal(false);
      const isRw = resetForex.forexLanguage === 'rw';
      showToastMessage(
        isRw
          ? "🧹 Amakuru yose ya Forex yasibwe burundu! Kanda 'Check Now' ubonereho amashya."
          : "🧹 All Forex updates permanently cleared! Tap 'Check Now' for fresh live updates."
      );
    } catch (err) {
      console.error('Clear Forex data error:', err);
      showToastMessage('⚠️ Ntibyashobotse gusiba amakuru ya Forex. Ongera ugerageze.');
    } finally {
      isClearingChatsRef.current = false;
      setIsClearingForex(false);
    }
  };

  const handleClearAllNewsData = async (): Promise<void> => {
    if (isClearingNews || isClearingChatsRef.current) return;
    isClearingChatsRef.current = true;
    setIsClearingNews(true);

    if (chatSyncTimerRef.current !== null) {
      window.clearTimeout(chatSyncTimerRef.current);
      chatSyncTimerRef.current = null;
    }

    try {
      const oldNewsSession = latestSessionsRef.current.find(isNewsChannelSession);
      const oldMessages = oldNewsSession?.messages || [];
      const oldMessageIds = new Set(oldMessages.map((m) => m.id));
      const existingSlotIds: string[] = [];
      for (const m of oldMessages) {
        const match = /^news_([0-9]{4}-[0-9]{2}-[0-9]{2}_[a-z_]+)/.exec(String(m.id || ''));
        if (match?.[1]) existingSlotIds.push(match[1]);
      }

      const clearedAtMs = markAllCurrentNewsSlotsCleared(existingSlotIds);

      const nextSessions = latestSessionsRef.current.map((s) =>
        isNewsChannelSession(s)
          ? {
              ...s,
              id: NEWS_CHANNEL_SESSION_ID,
              title: NEWS_CHANNEL_TITLE,
              isNewsChannel: true,
              messages: [],
              messagesLoaded: true,
              hasMoreOlderMessages: false,
              oldestOrderIndex: undefined,
              highestOrderIndex: -1,
              timestamp: clearedAtMs,
            }
          : s
      );

      latestSessionsRef.current = nextSessions;
      setSessions(nextSessions);
      if (currentSessionIdRef.current === NEWS_CHANNEL_SESSION_ID) {
        setMessages([]);
      }
      saveChatHistory(nextSessions);
      setActiveNewsPopup(null);

      if (oldMessageIds.size > 0) {
        setTranslatedMessages((prev) => {
          const next = { ...prev };
          for (const mid of oldMessageIds) {
            delete next[mid];
          }
          return next;
        });
      }

      const targetUid = auth.currentUser?.uid || authUid;
      if (targetUid && auth.currentUser?.uid === targetUid) {
        await permanentlyClearChannelInCloud(targetUid, NEWS_CHANNEL_SESSION_ID, {
          title: NEWS_CHANNEL_TITLE,
          isNewsChannel: true,
        }).catch((err) => {
          console.warn('Cloud News thread clear warning:', err);
        });
      }

      setShowClearNewsConfirm(false);
      showToastMessage('🧹 Amakuru yose ya Izi AI yasibwe burundu!');
    } catch (err) {
      console.error('Clear News data error:', err);
      showToastMessage('⚠️ Ntibyashobotse gusiba amakuru. Ongera ugerageze.');
    } finally {
      isClearingChatsRef.current = false;
      setIsClearingNews(false);
    }
  };

  const ensureChatMessagesLoaded = async (
    targetSessionId: number,
    options?: { forceRefresh?: boolean; loadOlder?: boolean; remoteTimestamp?: number }
  ): Promise<void> => {
    const targetUid = auth.currentUser?.uid || authUid;
    if (!targetUid || auth.currentUser?.uid !== targetUid) return;

    const session = latestSessionsRef.current.find((s) => s.id === targetSessionId);
    const remoteTs = options?.remoteTimestamp ?? session?.timestamp ?? 0;
    const isLoadOlder = Boolean(options?.loadOlder);

    // Zero Firestore reads if channel was cleared and no newer timestamp arrived
    const barrierMs = getChannelClearedBarrierMs(targetUid, targetSessionId);
    if (barrierMs > 0 && remoteTs > 0 && remoteTs <= barrierMs && !isLoadOlder) {
      return;
    }

    if (
      !isLoadOlder &&
      !options?.forceRefresh &&
      session?.messagesLoaded &&
      (remoteTs === 0 || remoteTs <= (session.timestamp || 0))
    ) {
      return;
    }

    if (isLoadOlder) {
      if (!session?.hasMoreOlderMessages || typeof session.oldestOrderIndex !== 'number') return;
      setIsLoadingOlderMessages(true);
    } else {
      setIsLoadingChatMessages(true);
    }

    try {
      const result = await fetchChatMessagesFromCloud(targetUid, targetSessionId, {
        limitCount: 30,
        beforeOrderIndex: isLoadOlder ? session?.oldestOrderIndex ?? null : null,
        forceRefresh: Boolean(options?.forceRefresh),
        chatTimestamp: remoteTs,
      });
      if (auth.currentUser?.uid !== targetUid) return;
      if (result.fromCache && !isLoadOlder) {
        if (session) {
          const next = latestSessionsRef.current.map((s) =>
            s.id === targetSessionId
              ? {
                  ...s,
                  messagesLoaded: true,
                  hasMoreOlderMessages: result.hasMore,
                  oldestOrderIndex: result.oldestOrderIndex ?? s.oldestOrderIndex,
                  highestOrderIndex: Math.max(s.highestOrderIndex ?? -1, result.highestOrderIndex),
                }
              : s
          );
          latestSessionsRef.current = next;
          setSessions(next);
        }
        return;
      }

      const fetchedMsgs = result.messages as Message[];
      const nextSessions = latestSessionsRef.current.map((s) => {
        if (s.id !== targetSessionId) return s;
        let combined: Message[];
        if (isLoadOlder) {
          const existingIds = new Set(s.messages.map((m) => m.id));
          const uniqueOlder = fetchedMsgs.filter((m) => !existingIds.has(m.id));
          combined = [...uniqueOlder, ...s.messages];
        } else {
          const fetchedIds = new Set(fetchedMsgs.map((m) => m.id));
          const pendingLocal = getPendingCloudSyncSnapshot(targetUid).pendingMessages;
          const preservedPending = s.messages.filter(
            (m) => !fetchedIds.has(m.id) && Boolean(pendingLocal[`${targetSessionId}/${m.id}`])
          );
          combined = [...fetchedMsgs, ...preservedPending];
        }
        return {
          ...s,
          messages: combined,
          messagesLoaded: true,
          hasMoreOlderMessages: result.hasMore,
          oldestOrderIndex: result.oldestOrderIndex ?? s.oldestOrderIndex,
          highestOrderIndex: Math.max(s.highestOrderIndex ?? -1, result.highestOrderIndex),
        };
      });

      latestSessionsRef.current = nextSessions;
      setSessions(nextSessions);
      saveChatHistory(nextSessions);

      if (currentSessionIdRef.current === targetSessionId) {
        const updated = nextSessions.find((s) => s.id === targetSessionId);
        if (updated) {
          setMessages(updated.messages);
        }
      }
    } catch (err) {
      console.warn('Lazy chat messages load warning:', err);
    } finally {
      if (isLoadOlder) {
        setIsLoadingOlderMessages(false);
      } else {
        setIsLoadingChatMessages(false);
      }
    }
  };

  const updateForexMonitorSettings = (
    patch: Partial<ForexMonitorSettings>,
    toastText?: string
  ) => {
    const saved = saveLocalForexSettings({ ...patch, forexMonitorEnabled: false });
    forexSettingsRef.current = saved;
    setForexSettings(saved);
    syncForexConfigToNative(saved);
    void flushCurrentSettingsToCloud(saved).catch((err) => {
      console.warn('Cloud Forex settings sync warning:', err);
    });
    if (toastText) {
      showToastMessage(toastText);
    }
  };

  const handleChangeAppLanguage = (nextLangRaw: string) => {
    const nextLang = normalizeForexLanguage(nextLangRaw);
    const label = getForexLanguageLabel(nextLang);
    updateForexMonitorSettings(
      { forexLanguage: nextLang },
      `🌐 Ururimi rwahinduwe: ${label}`
    );
  };

  const handleClearMessageTranslation = (messageId: string) => {
    setTranslateMenuState(null);
    setTranslatedMessages((prev) => {
      if (!prev[messageId]) return prev;
      const next = { ...prev };
      delete next[messageId];
      return next;
    });
  };

  const handleTranslateMessage = async (
    messageId: string,
    originalText: string,
    targetLang: ForexMonitorLanguage,
    silent = false
  ) => {
    setTranslateMenuState(null);
    const normalizedTarget = normalizeForexLanguage(targetLang);
    const cleanSource = String(originalText || '').trim();
    if (!cleanSource) return;

    const cached = getCachedMessageTranslation(messageId, cleanSource, normalizedTarget);
    if (cached) {
      setTranslatedMessages((prev) => ({
        ...prev,
        [messageId]: { lang: normalizedTarget, text: cached },
      }));
      return;
    }

    const lockKey = `${messageId}:${normalizedTarget}`;
    if (inFlightTranslationsRef.current.has(lockKey)) return;
    inFlightTranslationsRef.current.add(lockKey);
    setTranslatingMessageIds((prev) => ({ ...prev, [messageId]: true }));

    try {
      const { translatedText } = await translateMessageViaApi({
        messageId,
        text: cleanSource,
        targetLanguage: normalizedTarget,
      });
      setTranslatedMessages((prev) => ({
        ...prev,
        [messageId]: { lang: normalizedTarget, text: translatedText },
      }));
    } catch (err: any) {
      if (!silent) {
        const rawErr = String(err?.message || '').trim();
        const isAuthOrKeyIssue = /401|403|api key|api_key_invalid|unauthenticated|gemini api key/i.test(rawErr);
        showToastMessage(
          isAuthOrKeyIssue
            ? '⚠️ Shyiramo cyangwa uvugurure Gemini API key muri Settings > IZI API Key kugira ngo translation ikore.'
            : `⚠️ ${rawErr || 'Ntibyashobotse guhindura ubu butumwa.'}`
        );
      }
    } finally {
      inFlightTranslationsRef.current.delete(lockKey);
      setTranslatingMessageIds((prev) => {
        if (!prev[messageId]) return prev;
        const next = { ...prev };
        delete next[messageId];
        return next;
      });
    }
  };

  const handleToggleForexWatchedPair = (pairId: string) => {
    const currentPairs = normalizeForexWatchedPairs(forexSettingsRef.current.forexWatchedPairs);
    let nextPairs: string[];
    if (pairId === 'ALL') {
      nextPairs = ['ALL'];
    } else {
      const withoutAll = currentPairs.filter((p) => p !== 'ALL');
      if (withoutAll.includes(pairId)) {
        const remaining = withoutAll.filter((p) => p !== pairId);
        nextPairs = remaining.length > 0 ? remaining : ['ALL'];
      } else {
        nextPairs = [...withoutAll, pairId];
      }
    }
    updateForexMonitorSettings({ forexWatchedPairs: nextPairs });
    void requestForexNotificationPermission();
  };

  const handleSaveNewsCustomInstructions = () => {
    const saved = saveNewsCustomInstructions(tempNewsCustomInstructions);
    newsCustomInstructionsRef.current = saved;
    setNewsCustomInstructions(saved);
    setTempNewsCustomInstructions(saved);
    if (saved) {
      showToastMessage("✨ Custom Instruction News zabitswe neza!");
    } else {
      showToastMessage("✨ Custom Instruction News zasibwe.");
    }
    void flushCurrentSettingsToCloud({ newsCustomInstructions: saved }).catch((err) => {
      console.warn('Immediate news instructions cloud sync warning:', err);
    });
    closeModalStep('newsInstructions');
  };

  const [aiMemoryEnabled, setAiMemoryEnabled] = useState<boolean>(() => isAiMemoryEnabled());
  const [showAiMemoryModal, setShowAiMemoryModal] = useState<boolean>(false);
  const [savedMemoriesList, setSavedMemoriesList] = useState<UserMemoryItem[]>([]);
  const [isLoadingMemories, setIsLoadingMemories] = useState<boolean>(false);
  const [memorySummaryText, setMemorySummaryText] = useState<string>('');
  const [isGeneratingMemorySummary, setIsGeneratingMemorySummary] = useState<boolean>(false);
  const [memoryActiveTab, setMemoryActiveTab] = useState<'summary' | 'items'>('summary');
  const [memoryLayerFilter, setMemoryLayerFilter] = useState<'all' | MemoryLayer>('all');
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryContent, setEditingMemoryContent] = useState<string>('');
  const [editingMemoryCategory, setEditingMemoryCategory] = useState<MemoryCategory>('fact');
  const [isSavingEditedMemory, setIsSavingEditedMemory] = useState<boolean>(false);
  const [memoryAskInput, setMemoryAskInput] = useState<string>('');
  const [isSubmittingMemoryAsk, setIsSubmittingMemoryAsk] = useState<boolean>(false);
  const [memoryAskReply, setMemoryAskReply] = useState<string>('');

  const refreshMemorySummaryForItems = async (items: UserMemoryItem[]) => {
    if (!aiMemoryEnabledRef.current || items.length === 0) {
      setMemorySummaryText('');
      return;
    }
    setIsGeneratingMemorySummary(true);
    try {
      const summary = await generateMemorySummary({
        memories: items,
        userName: userNameRef.current,
        summaryEndpointUrl: resolveApiEndpoint('/api/memory/summary'),
        customApiKeys: getGeminiApiKeysArray(),
        isApk: isCapacitorApkRuntime(),
      });
      setMemorySummaryText(summary);
    } catch (err) {
      console.warn('Memory summary generation warning:', err);
    } finally {
      setIsGeneratingMemorySummary(false);
    }
  };

  const loadUserMemoriesForModal = async (forceRefreshSummary = true) => {
    const targetUid = auth.currentUser?.uid || authUid;
    if (!targetUid) {
      setSavedMemoriesList([]);
      setMemorySummaryText('');
      return;
    }
    setIsLoadingMemories(true);
    if (forceRefreshSummary && aiMemoryEnabledRef.current) {
      setIsGeneratingMemorySummary(true);
    }
    try {
      const items = await fetchUserMemoriesFromCloud(targetUid);
      setSavedMemoriesList(items);
      if (forceRefreshSummary && aiMemoryEnabledRef.current) {
        if (items.length > 0) {
          const summary = await generateMemorySummary({
            memories: items,
            userName: userNameRef.current,
            summaryEndpointUrl: resolveApiEndpoint('/api/memory/summary'),
            customApiKeys: getGeminiApiKeysArray(),
            isApk: isCapacitorApkRuntime(),
          });
          setMemorySummaryText(summary);
        } else {
          setMemorySummaryText('');
        }
      }
    } catch (err) {
      console.warn('Unable to load user memories:', err);
    } finally {
      setIsLoadingMemories(false);
      setIsGeneratingMemorySummary(false);
    }
  };

  const handleToggleAiMemory = (nextEnabled: boolean) => {
    setAiMemoryEnabledLocal(nextEnabled);
    aiMemoryEnabledRef.current = nextEnabled;
    setAiMemoryEnabled(nextEnabled);
    void flushCurrentSettingsToCloud({ aiMemoryEnabled: nextEnabled }).catch((err) => {
      console.warn('Cloud AI Memory toggle sync warning:', err);
    });
    if (nextEnabled) {
      showToastMessage("🧠 AI Memory yafunguwe! Izi AI izajya yibuka amakuru yawe y'ingenzi.");
      void loadUserMemoriesForModal(true);
    } else {
      setMemoryAskReply('');
      showToastMessage("🧠 AI Memory yafunzwe.");
    }
  };

  const [advancedAiSettings, setAdvancedAiSettings] = useState<AdvancedAiSettings>(() => getAdvancedAiSettings());

  const handleToggleAdvancedAiSetting = (key: keyof AdvancedAiSettings) => {
    const nextValue = !advancedAiSettingsRef.current[key];
    const updated = saveAdvancedAiSettings({
      ...advancedAiSettingsRef.current,
      [key]: nextValue,
    });
    advancedAiSettingsRef.current = updated;
    setAdvancedAiSettings(updated);

    if (key === 'voiceAudioOutput' && !nextValue) {
      stopReplySpeech();
    }

    void flushCurrentSettingsToCloud({
      fastAnswers: updated.fastAnswers,
      personalizedSuggestions: updated.personalizedSuggestions,
      webSearchEnabled: updated.webSearchEnabled,
      voiceAudioOutput: updated.voiceAudioOutput,
      referenceRecordHistory: updated.referenceRecordHistory,
    }).catch((err) => {
      console.warn('Cloud advanced setting sync warning:', err);
    });
  };

  const [autoTestUnderstanding, setAutoTestUnderstanding] = useState<boolean>(() =>
    getAutoTestUnderstandingEnabled()
  );
  const autoTestUnderstandingRef = useRef<boolean>(autoTestUnderstanding);
  autoTestUnderstandingRef.current = autoTestUnderstanding;

  const handleToggleAutoTestUnderstanding = () => {
    const nextValue = !autoTestUnderstandingRef.current;
    autoTestUnderstandingRef.current = nextValue;
    setAutoTestUnderstanding(nextValue);
    setAutoTestUnderstandingEnabled(nextValue);
    showToastMessage(
      nextValue
        ? '✅ Auto Test Understanding (MCQ) enabled.'
        : 'ℹ️ Auto Test Understanding (MCQ) turned off.'
    );
  };

  const maybeAttachAutoTestUnderstanding = useCallback(
    async (params: {
      userMessage: string;
      assistantText: string;
      targetSessionId: number;
      targetMsgId: string;
      abortSignal?: AbortSignal;
      isRegularChat: boolean;
      isDedicatedChannel: boolean;
      isMt5Context: boolean;
      receivedModelAction: boolean;
      isDocumentCommand: boolean;
      isExplicitMcq: boolean;
      preferredLanguage?: McqLanguage;
      isTutorContinuation?: boolean;
      isIntakeSubmission?: boolean;
      hasRecentSubmittedIntakeForm?: boolean;
      topicHintOverride?: string;
    }) => {
      try {
        const waitWithAbort = (ms: number) =>
          new Promise<void>((resolve) => {
            if (params.abortSignal?.aborted) {
              resolve();
              return;
            }
            const timer = setTimeout(() => {
              if (params.abortSignal) {
                params.abortSignal.removeEventListener('abort', onAbort);
              }
              resolve();
            }, ms);
            const onAbort = () => {
              clearTimeout(timer);
              resolve();
            };
            if (params.abortSignal) {
              params.abortSignal.addEventListener('abort', onAbort, { once: true });
            }
          });

        // Priority 0: Interactive Multi-Question Intake / Clarification Form Card (NO grading, NO competing MCQ/quick-replies!)
        if (
          shouldTriggerIntakeForm({
            userMessage: params.userMessage,
            assistantText: params.assistantText,
            isRegularChat: params.isRegularChat,
            isDedicatedChannel: params.isDedicatedChannel,
            isMt5Context: params.isMt5Context,
            receivedModelAction: params.receivedModelAction,
            isDocumentCommand: params.isDocumentCommand,
            isExplicitMcq: params.isExplicitMcq,
            isTutorContinuation: params.isTutorContinuation,
            isIntakeSubmission: params.isIntakeSubmission,
            hasRecentSubmittedIntakeForm: params.hasRecentSubmittedIntakeForm,
            enabled: autoTestUnderstandingRef.current,
          })
        ) {
          await waitWithAbort(420);
          if (params.abortSignal?.aborted) return;
          const intakeForm = await generateIntakeForm({
            userMessage: params.userMessage,
            assistantText: params.assistantText,
            preferredLanguage: params.preferredLanguage,
            abortSignal: params.abortSignal,
          });
          if (intakeForm && intakeForm.questions.length >= 2 && !params.abortSignal?.aborted) {
            saveIntakeFormToStorage(params.targetMsgId, intakeForm);
            const applyFormToList = (list: Message[]) =>
              list.map((m) =>
                m.id === params.targetMsgId && !m.intakeForm && !m.mcqQuiz
                  ? { ...m, intakeForm, quickReplies: undefined }
                  : m
              );
            const nextSnapshot = latestSessionsRef.current.map((s) =>
              s.id === params.targetSessionId ? { ...s, messages: applyFormToList(s.messages) } : s
            );
            latestSessionsRef.current = nextSnapshot;
            saveChatHistory(nextSnapshot);
            if (currentSessionIdRef.current === params.targetSessionId) {
              setMessages((prev) => applyFormToList(prev));
            }
            setSessions((prev) =>
              prev.map((s) =>
                s.id === params.targetSessionId
                  ? { ...s, messages: applyFormToList(s.messages) }
                  : s
              )
            );
            return;
          }
        }

        const plan = planAutoUnderstandingOrQuickReplies({
          userMessage: params.userMessage,
          assistantText: params.assistantText,
          isRegularChat: params.isRegularChat,
          isDedicatedChannel: params.isDedicatedChannel,
          isMt5Context: params.isMt5Context,
          receivedModelAction: params.receivedModelAction,
          isDocumentCommand: params.isDocumentCommand,
          isExplicitMcq: params.isExplicitMcq,
          enabled: autoTestUnderstandingRef.current,
          preferredLanguage: params.preferredLanguage,
          isTutorContinuation: params.isTutorContinuation,
          topicHintOverride: params.topicHintOverride,
        });
        if (plan.mode === 'none' || params.abortSignal?.aborted) return;

        // Rule B: Trailing check-in/readiness/choice question -> render clickable quick-reply pills ONLY (no competing MCQ card!)
        if (plan.mode === 'quick_replies') {
          await waitWithAbort(420);
          if (params.abortSignal?.aborted) return;
          const replies = await generateQuickRepliesForQuestion({
            userMessage: params.userMessage,
            assistantText: params.assistantText,
            trailingQuestion: plan.trailingQuestion,
            language: plan.language,
            isBinaryYesNo: plan.isBinaryYesNo,
            abortSignal: params.abortSignal,
          });
          if (!replies.length || params.abortSignal?.aborted) return;
          const applyRepliesToList = (list: Message[]) =>
            list.map((m) =>
              m.id === params.targetMsgId && !m.mcqQuiz && !m.intakeForm && !m.quickReplies?.length
                ? { ...m, quickReplies: replies }
                : m
            );
          const nextSnapshot = latestSessionsRef.current.map((s) =>
            s.id === params.targetSessionId ? { ...s, messages: applyRepliesToList(s.messages) } : s
          );
          latestSessionsRef.current = nextSnapshot;
          saveChatHistory(nextSnapshot);
          if (currentSessionIdRef.current === params.targetSessionId) {
            setMessages((prev) => applyRepliesToList(prev));
          }
          setSessions((prev) =>
            prev.map((s) =>
              s.id === params.targetSessionId
                ? { ...s, messages: applyRepliesToList(s.messages) }
                : s
            )
          );
          return;
        }

        // Rule A: Pure knowledge lesson -> adaptive 1..4 MCQs (with 2..4 flexible options)
        if (plan.questionCount <= 0) return;

        await waitWithAbort(420);
        if (params.abortSignal?.aborted) return;
        const autoQuiz = await generateAutoTestUnderstandingQuiz({
          userMessage: params.userMessage,
          assistantText: params.assistantText,
          language: plan.language,
          questionCount: plan.questionCount,
          topicHint: plan.topicHint,
          abortSignal: params.abortSignal,
        });
        if (!autoQuiz || !autoQuiz.questions.length || params.abortSignal?.aborted) return;

        saveMcqQuizToStorage(params.targetMsgId, autoQuiz);
        const applyQuizToList = (list: Message[]) =>
          list.map((m) =>
            m.id === params.targetMsgId && !m.mcqQuiz && !m.intakeForm ? { ...m, mcqQuiz: autoQuiz, quickReplies: undefined } : m
          );
        const nextSnapshot = latestSessionsRef.current.map((s) =>
          s.id === params.targetSessionId ? { ...s, messages: applyQuizToList(s.messages) } : s
        );
        latestSessionsRef.current = nextSnapshot;
        saveChatHistory(nextSnapshot);
        if (currentSessionIdRef.current === params.targetSessionId) {
          setMessages((prev) => applyQuizToList(prev));
        }
        setSessions((prev) =>
          prev.map((s) =>
            s.id === params.targetSessionId
              ? { ...s, messages: applyQuizToList(s.messages) }
              : s
          )
        );
      } catch (err) {
        if (!params.abortSignal?.aborted) {
          console.warn('Auto Test Understanding MCQ skipped:', err);
        }
      }
    },
    []
  );

  const formatAppearanceFirestoreErrorToast = (err: unknown): string | null => {
    const rawMsg = String((err as { message?: string })?.message || err || '');
    if (
      rawMsg === 'AUTH_REQUIRED' ||
      rawMsg === 'INVALID_AUTH_UID' ||
      rawMsg === 'AUTH_UID_MISMATCH'
    ) {
      return '⚠️ Nyamuneka tegereza gato cyangwa wongere winjire (Login).';
    }
    let detail = rawMsg;
    try {
      const parsed = JSON.parse(rawMsg) as { error?: string };
      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        detail = parsed.error;
      }
    } catch {
      // keep rawMsg
    }
    const lower = detail.toLowerCase();
    if (lower.includes('quota') || lower.includes('resource-exhausted')) {
      return '⚠️ Quota ya Firestore yarangiye uyu munsi. Ongera ugerageze nyuma.';
    }
    if (lower.includes('offline') || lower.includes('unavailable') || lower.includes('network')) {
      return '⚠️ Firestore ntiboneka ubu (offline). Reba interineti wongere ugerageze.';
    }
    if (
      lower.includes('permission-denied') ||
      lower.includes('missing or insufficient permissions') ||
      lower.includes('unauthenticated')
    ) {
      return '⚠️ Uburenganzira bwo kubika Appearance muri Firestore bwahakanwe. Nyamuneka tegereza gato cyangwa wongere winjire (Login).';
    }
    return '⚠️ Ntibyakunze kubika Appearance muri Firestore. Ongera ugerageze.';
  };

  const handleUpdateAppearanceSettings = (
    patch: Partial<AppearanceSettings>,
    options?: { debounceMs?: number }
  ) => {
    const activeUid = auth.currentUser?.uid || authUid || activeApiKeysUidRef.current;
    if (lastCloudSettingApplyTimerRef.current !== null) {
      window.clearTimeout(lastCloudSettingApplyTimerRef.current);
      lastCloudSettingApplyTimerRef.current = null;
    }
    if (appearanceCloudSaveTimerRef.current !== null) {
      window.clearTimeout(appearanceCloudSaveTimerRef.current);
      appearanceCloudSaveTimerRef.current = null;
    }
    isApplyingCloudSettingsRef.current = false;
    localSettingsRevisionRef.current += 1;
    const nextRevision = localSettingsRevisionRef.current;
    hasLocalAppearanceOverrideRef.current = true;

    const updated = saveLocalAppearanceSettings(
      {
        ...appearanceSettingsRef.current,
        ...patch,
      },
      activeUid
    );
    appearanceSettingsRef.current = updated;
    setAppearanceSettings(updated);

    const runCloudFlush = () => {
      appearanceCloudSaveTimerRef.current = null;
      void flushCurrentSettingsToCloud(appearanceSettingsRef.current, {
        force: false,
        mutationRevision: nextRevision,
        throwOnAuthMissing: true,
      }).catch((err: unknown) => {
        console.warn('Cloud appearance settings sync warning:', err);
        const toastMsg = formatAppearanceFirestoreErrorToast(err);
        if (toastMsg) {
          showToastMessage(toastMsg);
        }
      });
    };

    const debounceMs = options?.debounceMs ?? 0;
    if (debounceMs > 0) {
      appearanceCloudSaveTimerRef.current = window.setTimeout(runCloudFlush, debounceMs);
    } else {
      runCloudFlush();
    }
  };

  const handleResetAppearanceSettings = () => {
    const activeUid = auth.currentUser?.uid || authUid || activeApiKeysUidRef.current;
    if (lastCloudSettingApplyTimerRef.current !== null) {
      window.clearTimeout(lastCloudSettingApplyTimerRef.current);
      lastCloudSettingApplyTimerRef.current = null;
    }
    if (appearanceCloudSaveTimerRef.current !== null) {
      window.clearTimeout(appearanceCloudSaveTimerRef.current);
      appearanceCloudSaveTimerRef.current = null;
    }
    isApplyingCloudSettingsRef.current = false;
    localSettingsRevisionRef.current += 1;
    const nextRevision = localSettingsRevisionRef.current;
    hasLocalAppearanceOverrideRef.current = true;

    const resetValues = saveLocalAppearanceSettings({ ...DEFAULT_APPEARANCE_SETTINGS }, activeUid);
    appearanceSettingsRef.current = resetValues;
    setAppearanceSettings(resetValues);
    void flushCurrentSettingsToCloud(resetValues, {
      force: true,
      mutationRevision: nextRevision,
      throwOnAuthMissing: true,
    }).catch((err: unknown) => {
      console.warn('Cloud appearance reset sync warning:', err);
      const toastMsg = formatAppearanceFirestoreErrorToast(err);
      if (toastMsg) {
        showToastMessage(toastMsg);
      }
    });
    showToastMessage('Appearance yasubijwe ku murongo wa mbere.');
  };

  const commitAppearanceFontDrafts = (): AppearanceSettings => {
    const trimmedUi = uiFontDraft.trim();
    const parsedUi = Number(trimmedUi);
    const nextUi =
      trimmedUi !== '' && Number.isFinite(parsedUi)
        ? Math.min(20, Math.max(11, Math.round(parsedUi)))
        : appearanceSettingsRef.current.uiFontSize;

    const trimmedCode = codeFontDraft.trim();
    const parsedCode = Number(trimmedCode);
    const nextCode =
      trimmedCode !== '' && Number.isFinite(parsedCode)
        ? Math.min(20, Math.max(10, Math.round(parsedCode)))
        : appearanceSettingsRef.current.codeFontSize;

    setUiFontDraft(String(nextUi));
    setCodeFontDraft(String(nextCode));

    const patch: Partial<AppearanceSettings> = {};
    if (nextUi !== appearanceSettingsRef.current.uiFontSize) {
      patch.uiFontSize = nextUi;
    }
    if (nextCode !== appearanceSettingsRef.current.codeFontSize) {
      patch.codeFontSize = nextCode;
    }
    if (Object.keys(patch).length > 0) {
      handleUpdateAppearanceSettings(patch);
      return {
        ...appearanceSettingsRef.current,
        ...patch,
      };
    }
    return appearanceSettingsRef.current;
  };

  const handleMemoryAskOrUpdate = async () => {
    const prompt = memoryAskInput.trim();
    const targetUid = auth.currentUser?.uid || authUid;
    if (!prompt || !targetUid || isSubmittingMemoryAsk || !aiMemoryEnabled) return;

    setMemoryAskInput('');
    setIsSubmittingMemoryAsk(true);
    try {
      const result = await askOrUpdateUserMemories({
        uid: targetUid,
        prompt,
        existingMemories: savedMemoriesList,
        userName: userNameRef.current,
        endpointUrl: resolveApiEndpoint('/api/memory/ask-or-update'),
        customApiKeys: getGeminiApiKeysArray(),
        isApk: isCapacitorApkRuntime(),
      });
      setMemoryAskReply(result.reply);
      setSavedMemoriesList(result.updatedMemories);
      if (result.didMutate) {
        await refreshMemorySummaryForItems(result.updatedMemories);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Habaye ikibazo muri Memory assistant.';
      showToastMessage(`⚠️ ${msg}`);
    } finally {
      setIsSubmittingMemoryAsk(false);
    }
  };

  const handleStartEditMemory = (mem: UserMemoryItem) => {
    setEditingMemoryId(mem.memoryId);
    setEditingMemoryContent(mem.content);
    setEditingMemoryCategory(mem.category);
  };

  const handleCancelEditMemory = () => {
    setEditingMemoryId(null);
    setEditingMemoryContent('');
  };

  const handleSaveEditedMemory = async (mem: UserMemoryItem) => {
    const targetUid = auth.currentUser?.uid || authUid;
    const cleanContent = editingMemoryContent.trim();
    if (!targetUid || !cleanContent || isSavingEditedMemory) return;

    setIsSavingEditedMemory(true);
    try {
      const ok = await updateUserMemoryInCloud(
        targetUid,
        mem.memoryId,
        cleanContent,
        editingMemoryCategory,
        mem.importance
      );
      if (!ok) {
        showToastMessage("⚠️ Amakuru y'ibanga cyangwa adafite ireme ntiyemewe muri Memory.");
        return;
      }
      const nextList = savedMemoriesList.map((item) =>
        item.memoryId === mem.memoryId
          ? {
              ...item,
              content: cleanContent,
              category: editingMemoryCategory,
              updatedAtMs: Date.now(),
            }
          : item
      );
      setSavedMemoriesList(nextList);
      setEditingMemoryId(null);
      setEditingMemoryContent('');
      showToastMessage("✅ Memory yavuguruwe neza.");
      if (nextList.length > 0) {
        void refreshMemorySummaryForItems(nextList);
      }
    } catch (err) {
      console.warn('Update memory error:', err);
      showToastMessage("⚠️ Kuvugurura memory byanze. Ongera ugerageze.");
    } finally {
      setIsSavingEditedMemory(false);
    }
  };

  const handleDeleteSingleMemory = async (memoryId: string) => {
    const targetUid = auth.currentUser?.uid || authUid;
    if (!targetUid) return;
    try {
      await deleteUserMemoryInCloud(targetUid, memoryId);
      const nextList = savedMemoriesList.filter((m) => m.memoryId !== memoryId);
      setSavedMemoriesList(nextList);
      if (editingMemoryId === memoryId) {
        setEditingMemoryId(null);
        setEditingMemoryContent('');
      }
      showToastMessage("🗑️ Memory yasibwe.");
      if (nextList.length === 0) {
        setMemorySummaryText('');
      } else if (memoryActiveTab === 'summary') {
        void refreshMemorySummaryForItems(nextList);
      }
    } catch (err) {
      console.warn('Delete memory error:', err);
      showToastMessage("⚠️ Gusiba memory byanze. Ongera ugerageze.");
    }
  };

  const handleClearAllMemories = async () => {
    const targetUid = auth.currentUser?.uid || authUid;
    if (!targetUid || savedMemoriesList.length === 0) return;
    const toDelete = [...savedMemoriesList];
    try {
      await Promise.allSettled(toDelete.map((m) => deleteUserMemoryInCloud(targetUid, m.memoryId)));
      clearMemoryServiceCache(targetUid);
      setSavedMemoriesList([]);
      setMemorySummaryText('');
      setMemoryAskReply('');
      showToastMessage("🗑️ Memories zose zasibwe.");
    } catch (err) {
      console.warn('Clear all memories error:', err);
      showToastMessage("⚠️ Gusiba memories zose byanze.");
    }
  };
  const [attachedImage, setAttachedImage] = useState<AttachmentItem | null>(null);
  const [attachedImages, setAttachedImages] = useState<AttachmentItem[]>([]);
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const emojiButtonRef = useRef<HTMLDivElement>(null);
  const attachmentPopupRef = useRef<HTMLDivElement>(null);
  const attachmentButtonRef = useRef<HTMLButtonElement>(null);
  const composerModelMenuRef = useRef<HTMLDivElement>(null);
  const [composerModelMenuOpen, setComposerModelMenuOpen] = useState(false);
  const chatContainerRef = useRef<HTMLDivElement>(null);

  const scrollChatIfNearBottom = useCallback((force = false) => {
    const el = chatContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (force || distanceFromBottom <= 160) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [currentSessionId]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        emojiPickerOpen &&
        emojiPickerRef.current &&
        !emojiPickerRef.current.contains(event.target as Node) &&
        emojiButtonRef.current &&
        !emojiButtonRef.current.contains(event.target as Node)
      ) {
        setEmojiPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [emojiPickerOpen]);

  useEffect(() => {
    if (!attachmentPopupOpen) return;

    const handleOutsideAttachmentClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (
        attachmentPopupRef.current &&
        !attachmentPopupRef.current.contains(target) &&
        (!attachmentButtonRef.current || !attachmentButtonRef.current.contains(target))
      ) {
        setAttachmentPopupOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideAttachmentClick);
    document.addEventListener('touchstart', handleOutsideAttachmentClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideAttachmentClick);
      document.removeEventListener('touchstart', handleOutsideAttachmentClick);
    };
  }, [attachmentPopupOpen]);

  useEffect(() => {
    if (!composerModelMenuOpen) return;

    const handleOutsideModelMenuClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (composerModelMenuRef.current && !composerModelMenuRef.current.contains(target)) {
        setComposerModelMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideModelMenuClick);
    document.addEventListener('touchstart', handleOutsideModelMenuClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideModelMenuClick);
      document.removeEventListener('touchstart', handleOutsideModelMenuClick);
    };
  }, [composerModelMenuOpen]);

  // Rename Chat Modal State
  const [editingSessionId, setEditingSessionId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (editingSessionId === null) return;
    const timer = window.setTimeout(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select?.();
    }, 70);
    return () => window.clearTimeout(timer);
  }, [editingSessionId]);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [isClearingChats, setIsClearingChats] = useState(false);
  const isClearingChatsRef = useRef(false);
  const chatSyncTimerRef = useRef<number | null>(null);
  const [chatTrashItems, setChatTrashItems] = useState<CloudChatTrashSession[]>([]);
  const [showChatTrashModal, setShowChatTrashModal] = useState(false);
  const [trashCountdownNowMs, setTrashCountdownNowMs] = useState<number>(() => Date.now());
  const autoPurgingTrashIdsRef = useRef<Set<string>>(new Set());
  const [isLoadingChatTrash, setIsLoadingChatTrash] = useState(false);
  const [restoringTrashId, setRestoringTrashId] = useState<string | null>(null);
  const [deletingTrashId, setDeletingTrashId] = useState<string | null>(null);
  const [showEmptyTrashConfirm, setShowEmptyTrashConfirm] = useState(false);
  const [isEmptyingTrash, setIsEmptyingTrash] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [sessionToDelete, setSessionToDelete] = useState<number | null>(null);
  const [showAbout, setShowAbout] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showAccountPopover, setShowAccountPopover] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showAdvancedSettingsModal, setShowAdvancedSettingsModal] = useState(false);
  const [showAppearanceModal, setShowAppearanceModal] = useState(false);
  useEffect(() => {
    if (!showAppearanceModal) {
      setShowAccentDropdown(false);
    }
  }, [showAppearanceModal]);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const [showLiveScoreModal, setShowLiveScoreModal] = useState(false);
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [showGoogleDriveModal, setShowGoogleDriveModal] = useState(false);
  const [showLiveVoiceModal, setShowLiveVoiceModal] = useState(false);
  const [forceWebSearch, setForceWebSearch] = useState(false);
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>([]);
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
  const [hasMoreLibraryItems, setHasMoreLibraryItems] = useState(false);
  const [isLoadingMoreLibrary, setIsLoadingMoreLibrary] = useState(false);
  const libraryNextCursorRef = useRef<QueryDocumentSnapshot | null>(null);
  const hasLoadedExtraLibraryPagesRef = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLoadMoreLibraryItems = async () => {
    const uid = auth.currentUser?.uid || authUid;
    if (!uid || isLoadingMoreLibrary || !hasMoreLibraryItems || !libraryNextCursorRef.current) return;
    setIsLoadingMoreLibrary(true);
    try {
      const page = await fetchUserLibraryMetadataPage(uid, {
        pageSize: 30,
        cursor: libraryNextCursorRef.current,
      });
      hasLoadedExtraLibraryPagesRef.current = true;
      libraryNextCursorRef.current = page.nextCursor;
      setHasMoreLibraryItems(page.hasMore);
      if (page.items.length > 0) {
        setLibraryItems((prev) => {
          const map = new Map<string, LibraryItem>();
          for (const item of prev) map.set(item.itemId, item);
          for (const item of page.items) map.set(item.itemId, item);
          return Array.from(map.values()).sort(
            (a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs)
          );
        });
      }
    } catch (err) {
      console.warn('Load more library items warning:', err);
    } finally {
      setIsLoadingMoreLibrary(false);
    }
  };

  const handleCreateLibraryFolder = async (folderName: string) => {
    const uid = auth.currentUser?.uid || authUid;
    if (!uid) {
      showToastMessage('Banza winjire muri konti kugira ngo ukore folder.');
      return;
    }
    try {
      await createLibraryFolderInCloud(uid, folderName);
      showToastMessage(`📁 Folder "${folderName}" yakozwe!`);
    } catch (err) {
      console.warn('Create library folder failed:', err);
      showToastMessage('⚠️ Gukora folder byanze.');
    }
  };

  const handleMoveLibraryItemFolder = async (itemId: string, folderName: string) => {
    const uid = auth.currentUser?.uid || authUid;
    if (!uid) return;
    try {
      await updateLibraryItemFolderInCloud(uid, itemId, folderName);
      setLibraryItems((prev) =>
        prev.map((it) => (it.itemId === itemId ? { ...it, folderName, updatedAtMs: Date.now() } : it))
      );
      showToastMessage(`📁 Byimuriwe muri "${folderName}"`);
    } catch (err) {
      console.warn('Move library folder failed:', err);
      showToastMessage('⚠️ Kwimura dosiye byanze.');
    }
  };

  const handleDeleteLibraryItem = async (itemId: string) => {
    const uid = auth.currentUser?.uid || authUid;
    if (!uid) return;
    try {
      await deleteLibraryItemInCloud(uid, itemId);
      setLibraryItems((prev) => prev.filter((it) => it.itemId !== itemId));
      showToastMessage('🗑️ Byakuwe muri Library.');
    } catch (err) {
      console.warn('Delete library item failed:', err);
      showToastMessage('⚠️ Gusiba dosiye byanze.');
    }
  };

  const handleAnalyzeLibraryItem = async (item: LibraryItem, mode: 'analyze' | 'attach') => {
    const uid = auth.currentUser?.uid || authUid;
    let resolvedItem: LibraryItem & { storageDownloadUrl?: string } = item;
    if (
      uid &&
      ((item.hasFullText && !item.textContent) ||
        (item.kind !== 'folder' && !item.fileDataUrl && !item.textContent && (item.hasBinaryFile || item.storagePath)))
    ) {
      const fullDoc = await fetchLibraryItemFullContent(uid, item.itemId).catch(() => null);
      if (fullDoc) {
        resolvedItem = fullDoc;
      }
    }

    let att: AttachmentItem | null = null;
    if (resolvedItem.kind === 'image' && resolvedItem.imageUrl) {
      let encoded = resolvedItem.imageUrl;
      if (!encoded.startsWith('data:')) {
        try {
          const resp = await fetch(encoded);
          if (resp.ok) {
            const blob = await resp.blob();
            const compressed = await compressImageDataUrlForLibrary(blob);
            if (compressed) encoded = compressed;
          }
        } catch {
          // keep fallback below if remote image blocks CORS
        }
      }
      att = encoded.startsWith('data:')
        ? {
            base64: encoded,
            mimeType: resolvedItem.mimeType || 'image/jpeg',
            name: resolvedItem.fileName,
            size: resolvedItem.sizeLabel,
            textContent: resolvedItem.textContent || resolvedItem.summary,
          }
        : {
            mimeType: 'text/plain',
            name: resolvedItem.fileName,
            size: resolvedItem.sizeLabel,
            textContent:
              resolvedItem.textContent ||
              resolvedItem.summary ||
              `Image title: "${resolvedItem.title}" (${resolvedItem.fileName}). Source URL: ${resolvedItem.imageUrl}`,
          };
    } else if (resolvedItem.fileDataUrl || resolvedItem.textContent) {
      att = {
        base64: resolvedItem.fileDataUrl,
        mimeType: resolvedItem.mimeType || (resolvedItem.fileDataUrl ? 'application/pdf' : 'text/plain'),
        name: resolvedItem.fileName,
        size: resolvedItem.sizeLabel,
        textContent: resolvedItem.textContent,
      };
    } else if (resolvedItem.storageDownloadUrl) {
      try {
        const resp = await fetch(resolvedItem.storageDownloadUrl);
        if (resp.ok) {
          const blob = await resp.blob();
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject());
            reader.onerror = () => reject();
            reader.readAsDataURL(blob);
          });
          att = {
            base64: dataUrl,
            mimeType: resolvedItem.mimeType || 'application/pdf',
            name: resolvedItem.fileName,
            size: resolvedItem.sizeLabel,
            textContent: resolvedItem.summary,
          };
        }
      } catch {
        // ignore Storage fetch CORS fallback below
      }
    } else if (resolvedItem.cloudFileId && (googleCloudLibrary.driveToken || getCachedGoogleDriveToken())) {
      const liveToken = googleCloudLibrary.driveToken || getCachedGoogleDriveToken() || '';
      try {
        const liveText = await fetchGoogleDriveFileText(
          resolvedItem.cloudFileId,
          resolvedItem.mimeType,
          resolvedItem.fileName,
          liveToken
        );
        if (liveText) {
          att = {
            mimeType: 'text/plain',
            name: resolvedItem.fileName,
            size: resolvedItem.sizeLabel,
            textContent: liveText,
          };
        }
      } catch (err: any) {
        if (err?.message === 'DRIVE_TOKEN_EXPIRED') {
          showToastMessage('Google Drive session expired. Please reconnect your Google account.');
          void googleCloudLibrary.connectGoogleDrive(undefined, { forcePopup: true });
          return;
        }
      }
    }

    if (!att) {
      if (resolvedItem.source === 'google_drive' && !resolvedItem.summary && !resolvedItem.previewText) {
        showToastMessage('⚠️ Reconnect Google Drive to read this file content.');
        void googleCloudLibrary.connectGoogleDrive(undefined, { forcePopup: true });
        return;
      }
      att = {
        mimeType: 'text/plain',
        name: resolvedItem.fileName,
        size: resolvedItem.sizeLabel,
        textContent:
          resolvedItem.summary ||
          resolvedItem.previewText ||
          `Library document "${resolvedItem.title}" (${resolvedItem.fileName}, size: ${resolvedItem.sizeLabel}, folder: ${resolvedItem.folderName}).`,
      };
    }

    modalReturnStackRef.current = [];
    setShowLibraryModal(false);

    if (mode === 'attach') {
      if (att.mimeType.startsWith('image/') && att.base64?.startsWith('data:')) {
        setAttachedImages((prev) => [...prev, att!]);
      } else {
        setAttachedImage(att);
      }
      showToastMessage(`📎 "${item.title}" yashyizwe mu butumwa!`);
      return;
    }

    const analyzePrompt =
      item.kind === 'image'
        ? `Sesengura neza iyi foto "${item.title}" unsobanurire ibiyigaragaramo n'ibyanditseho byose.`
        : `Sesengura neza iyi dosiye "${item.title}" utange incamake y'ingenzi n'ibiyikubiyemo byose.`;
    void handleSendMessage(analyzePrompt, att);
  };

  const handleAnalyzeDriveFolder = async (folderName: string, driveFiles: GoogleDriveRemoteFile[]) => {
    modalReturnStackRef.current = [];
    setShowLibraryModal(false);
    setShowGoogleDriveModal(false);
    const activeToken = googleCloudLibrary.driveToken || getCachedGoogleDriveToken();
    const filesDesc = driveFiles.slice(0, 40).map((f, i) => {
      const typeStr = f.isFolder ? 'Folder' : f.sizeLabel;
      return `${i + 1}. ${f.name} (${typeStr})`;
    }).join('\n');

    let extractedSummary = '';
    if (activeToken) {
      showToastMessage(`⏳ Izi AI irimo gusoma amadosiye yo muri "${folderName}"...`);
      const readableDocs = driveFiles
        .filter((f) => !f.isFolder)
        .slice(0, 8);
      const chunks = await Promise.all(
        readableDocs.map(async (docItem) => {
          const text = await fetchGoogleDriveFileText(docItem.id, docItem.mimeType, docItem.name, activeToken).catch(() => '');
          return text ? `=== File: ${docItem.name} ===\n${text.slice(0, 14000)}` : '';
        })
      );
      extractedSummary = chunks.filter(Boolean).join('\n\n');
    }

    const folderAtt: AttachmentItem = {
      mimeType: 'text/plain',
      name: `Google_Drive_${folderName}.txt`,
      size: `${driveFiles.length} items`,
      textContent: `Google Drive Folder "${folderName}" (${driveFiles.length} items):\n${filesDesc}${extractedSummary ? `\n\nExtracted Document Contents:\n${extractedSummary}` : ''}`,
    };

    const prompt = `Dore amadosiye n'ama folders bibonetse muri Google Drive mu gace kitwa "${folderName}" (${driveFiles.length} items). Nyamuneka sesengura ibikubiyemo utange incamake kandi witegure gusubiza ikibazo cyose nabazaho.`;
    void handleSendMessage(prompt, folderAtt);
  };

  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Model Selection State (Kevin pro, Prodix pro, Kevin 1.3 Lite)
  const [selectedModel, setSelectedModel] = useState<'Kevin pro' | 'Prodix pro' | 'Kevin 1.3 Lite'>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('kevin_ai_selected_model') as any) || 'Kevin pro';
    }
    return 'Kevin pro';
  });
  const [showModelPicker, setShowModelPicker] = useState(false);

  // Multi-Key Rotation Pool Settings State (Account-bound via Firestore, never persisted in localStorage)
  const EMPTY_KEYS_POOL: GeminiKeysPool = {
    primary: '',
    backup1: '',
    backup2: '',
    backup3: '',
    backup4: '',
    backup5: '',
    backup6: '',
    backup7: '',
    backup8: '',
    backup9: '',
  };
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [showMoreApiKeys, setShowMoreApiKeys] = useState(false);
  const [keysPool, setKeysPool] = useState<GeminiKeysPool>(() => getGeminiKeysPool());
  const [savedApiKeyStatus, setSavedApiKeyStatus] = useState<string | null>(null);
  const [isSavingApiKeys, setIsSavingApiKeys] = useState(false);
  const [isLoadingApiKeys, setIsLoadingApiKeys] = useState(false);
  const [apiKeysFetchError, setApiKeysFetchError] = useState<string | null>(null);
  const localApiKeysRevisionRef = useRef<number>(0);
  const apiKeyModalCloseTimerRef = useRef<number | null>(null);
  const [visibleApiKeys, setVisibleApiKeys] = useState<Record<keyof GeminiKeysPool, boolean>>({
    primary: false,
    backup1: false,
    backup2: false,
    backup3: false,
    backup4: false,
    backup5: false,
    backup6: false,
    backup7: false,
    backup8: false,
    backup9: false,
  });

  const [pastedApiKeyField, setPastedApiKeyField] = useState<keyof GeminiKeysPool | null>(null);
  const [apiKeyPasteFeedback, setApiKeyPasteFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const apiKeyInputRefs = useRef<Partial<Record<keyof GeminiKeysPool, HTMLInputElement | null>>>({});

  const toggleApiKeyVisibility = (field: keyof GeminiKeysPool) => {
    setVisibleApiKeys((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const applyPastedApiKey = (field: keyof GeminiKeysPool, rawText: string) => {
    const cleaned = rawText.trim().replace(/^["']|["']$/g, '');
    if (!cleaned) return false;
    localApiKeysRevisionRef.current += 1;
    setKeysPool((prev) => ({ ...prev, [field]: cleaned }));
    setPastedApiKeyField(field);
    setApiKeyPasteFeedback({ type: 'success', message: 'API Key yashyizwemo neza!' });
    setTimeout(() => {
      setPastedApiKeyField((curr) => (curr === field ? null : curr));
    }, 1600);
    setTimeout(() => {
      setApiKeyPasteFeedback((curr) => (curr?.type === 'success' ? null : curr));
    }, 3000);
    showToastMessage('📋 API Key yashyizwemo neza!');
    return true;
  };

  const handlePasteApiKey = async (field: keyof GeminiKeysPool) => {
    setApiKeyPasteFeedback(null);
    let clipText = '';
    let permissionBlocked = false;

    try {
      const bridge = (window as any)?.KevinAgentBridge;
      if (typeof bridge?.readClipboardText === 'function') {
        const nativeText = bridge.readClipboardText();
        if (typeof nativeText === 'string' && nativeText.trim()) {
          clipText = nativeText;
        }
      }
    } catch {
      // Continue to Capacitor / Web clipboard fallbacks
    }

    if (!clipText) {
      try {
        const nativeClipboard = (window as any)?.Capacitor?.Plugins?.Clipboard;
        if (isCapacitorApkRuntime() && nativeClipboard?.read) {
          const res = await nativeClipboard.read();
          if (typeof res?.value === 'string') {
            clipText = res.value;
          }
        }
      } catch {
        // Continue to Web clipboard fallbacks
      }
    }

    if (!clipText && navigator?.clipboard?.readText) {
      try {
        clipText = await navigator.clipboard.readText();
      } catch {
        permissionBlocked = true;
      }
    }

    if (!clipText && typeof document !== 'undefined') {
      try {
        const tempArea = document.createElement('textarea');
        tempArea.setAttribute('aria-hidden', 'true');
        tempArea.style.position = 'fixed';
        tempArea.style.opacity = '0';
        tempArea.style.pointerEvents = 'none';
        tempArea.style.left = '-9999px';
        document.body.appendChild(tempArea);
        tempArea.focus();
        document.execCommand('paste');
        if (tempArea.value) {
          clipText = tempArea.value;
        }
        document.body.removeChild(tempArea);
      } catch {
        // Legacy execCommand paste unavailable
      }
    }

    if (applyPastedApiKey(field, clipText)) {
      return;
    }

    const inputEl = apiKeyInputRefs.current[field];
    if (inputEl) {
      inputEl.focus();
      inputEl.select?.();
    }

    const msg = permissionBlocked
      ? 'Browser yanze gufungura clipboard hano (iframe). Kanda Ctrl+V cyangwa ukande umwanya munini muri box ukore Paste.'
      : 'Nta API Key wakoreye copy ibonetse muri clipboard.';
    setApiKeyPasteFeedback({ type: 'error', message: msg });
    showToastMessage(`⚠️ ${msg}`);
  };

  const handleSaveKeysPool = async () => {
    if (isLoadingApiKeys || isSavingApiKeys) return;
    if (apiKeyModalCloseTimerRef.current !== null) {
      window.clearTimeout(apiKeyModalCloseTimerRef.current);
      apiKeyModalCloseTimerRef.current = null;
    }

    const cleanedPool: GeminiKeysPool = {
      primary: String(keysPool.primary || '').trim(),
      backup1: String(keysPool.backup1 || '').trim(),
      backup2: String(keysPool.backup2 || '').trim(),
      backup3: String(keysPool.backup3 || '').trim(),
      backup4: String(keysPool.backup4 || '').trim(),
      backup5: String(keysPool.backup5 || '').trim(),
      backup6: String(keysPool.backup6 || '').trim(),
      backup7: String(keysPool.backup7 || '').trim(),
      backup8: String(keysPool.backup8 || '').trim(),
      backup9: String(keysPool.backup9 || '').trim(),
    };

    if (apiKeysFetchError && !hasAnyApiKeys(cleanedPool)) {
      const guardMsg = 'Kugira ngo tutavanamo API Keys zari zisanzwe muri konti yawe, banza ukande "Ongera ufungure Keys" zigaruke mbere yo kubika.';
      setApiKeyPasteFeedback({ type: 'error', message: guardMsg });
      showToastMessage(`⚠️ ${guardMsg}`);
      return;
    }

    try {
      await auth.authStateReady();
    } catch {
      // Ignore authStateReady error and inspect current user below
    }
    const activeUid = auth.currentUser?.uid || authUid;
    if (!activeUid || auth.currentUser?.uid !== activeUid) {
      pendingApiKeyDraftRef.current = hasAnyApiKeys(cleanedPool) ? cleanedPool : null;
      const msg = 'Nyamuneka banza winjire muri konti yawe (Login) kugira ngo API Keys zibikwe muri konti.';
      setApiKeyPasteFeedback({ type: 'error', message: msg });
      showToastMessage(`⚠️ ${msg}`);
      return;
    }

    setIsSavingApiKeys(true);
    setApiKeyPasteFeedback(null);
    setSavedApiKeyStatus(null);
    localApiKeysRevisionRef.current += 1;
    try {
      await saveUserApiKeysToCloud(activeUid, cleanedPool, { force: true });
      pendingApiKeyDraftRef.current = null;
      lastAppliedApiKeysSigRef.current = JSON.stringify(cleanedPool);
      setApiKeysFetchError(null);
      setGeminiKeysPool(cleanedPool);
      setKeysPool(cleanedPool);
      activeApiKeysUidRef.current = activeUid;
      apiKeysHydratedUidRef.current = activeUid;
      const hasAny = hasAnyApiKeys(cleanedPool);
      setSavedApiKeyStatus(hasAny ? "API Keys zabitswe muri konti yawe neza!" : "API Keys zose zakuwe muri konti yawe.");
      showToastMessage(hasAny ? "✅ IZI API Keys zabitswe muri konti yawe!" : "ℹ️ API Keys zakuwe muri konti yawe.");
      apiKeyModalCloseTimerRef.current = window.setTimeout(() => {
        apiKeyModalCloseTimerRef.current = null;
        closeModalStep('apiKey');
        setSavedApiKeyStatus(null);
      }, 1000);
    } catch (err: any) {
      console.warn('Cloud API keys save failed:', err);
      const isAuthErr = String(err?.message || '').includes('AUTH_REQUIRED') || String(err?.message || '').includes('INVALID_AUTH_UID');
      if (isAuthErr) {
        pendingApiKeyDraftRef.current = hasAnyApiKeys(cleanedPool) ? cleanedPool : null;
      }
      const errMsg = isAuthErr
        ? 'Nyamuneka banza winjire muri konti yawe (Login) kugira ngo API Keys zibikwe muri konti.'
        : 'Habaye ikibazo mu kubika API Keys muri konti yawe. Genzura internet maze wongere ugerageze.';
      setApiKeyPasteFeedback({ type: 'error', message: errMsg });
      showToastMessage(`⚠️ ${errMsg}`);
    } finally {
      setIsSavingApiKeys(false);
    }
  };

  // Full Agent Permissions, WhatsApp Auto-Reply & STT State
  const [agentPermissions, setAgentPermissions] = useState<AgentPermissions>(() => getAgentPermissions());
  const [nativeAgentStatus, setNativeAgentStatus] = useState<NativeAgentStatus>(() => getNativeAgentStatus());
  const [agentOutbox, setAgentOutbox] = useState<AgentOutboxItem[]>(() => getAgentOutbox());
  const [savedContacts, setSavedContacts] = useState<SavedContact[]>(() => getSavedContacts());
  const [newContactName, setNewContactName] = useState('');
  const [newContactPhone, setNewContactPhone] = useState('');
  const [quickPhoneInputs, setQuickPhoneInputs] = useState<Record<string, string>>({});
  const [showAgentModal, setShowAgentModal] = useState(false);

  // MT5 Bridge Settings State
  const [showMt5BridgeSettingsModal, setShowMt5BridgeSettingsModal] = useState(false);
  const [mt5BridgeUrlInput, setMt5BridgeUrlInput] = useState(() => getStoredMt5BridgeUrl());
  const [mt5BridgeTokenInput, setMt5BridgeTokenInput] = useState(() => getStoredMt5BridgeToken());
  const [showMt5Token, setShowMt5Token] = useState(false);
  const [isTestingMt5, setIsTestingMt5] = useState(false);
  const [mt5TestResult, setMt5TestResult] = useState<{
    success: boolean;
    health?: Mt5BridgeHealth;
    account?: Mt5BridgeAccount;
    error?: string;
  } | null>(null);

  // Forex Channel tab & MT5 Auto-Agent local-only live feed (ZERO Firestore reads/writes)
  const [forexActiveTab, setForexActiveTab] = useState<'news' | 'agent'>('news');
  const [mt5AgentStatus, setMt5AgentStatus] = useState<Mt5AutoAgentStatus | null>(null);
  const [mt5AgentLogs, setMt5AgentLogs] = useState<Mt5AutoAgentLogEntry[]>(() => loadLocalMt5AgentLogs());
  const [mt5AgentNewsPosts, setMt5AgentNewsPosts] = useState<Mt5AgentNewsPost[]>(() => {
    const existingPosts = loadLocalMt5AgentNewsPosts();
    if (existingPosts.length > 0) return existingPosts;
    const existingLogs = loadLocalMt5AgentLogs();
    if (existingLogs.length === 0) return [];
    const initLang: 'rw' | 'en' = loadLocalForexSettings().forexLanguage === 'rw' ? 'rw' : 'en';
    return appendLocalMt5AgentNewsPosts(existingLogs, (entry) =>
      buildProTraderAnalysis(entry, initLang)
    ).posts;
  });
  const [postAgentLogsInChat, setPostAgentLogsInChat] = useState<boolean>(() => getMt5AgentPostInChatPref());
  const [showHoldAgentScans, setShowHoldAgentScans] = useState<boolean>(() => getMt5AgentShowHoldPref());
  const [mt5AgentUnread, setMt5AgentUnread] = useState<boolean>(() => {
    const existing = loadLocalMt5AgentLogs();
    if (existing.length === 0) return false;
    const latestKey = buildMt5AgentLogKey(existing[existing.length - 1]);
    return Boolean(latestKey) && latestKey !== getMt5AgentLastReadKey();
  });
  const [isRefreshingMt5Agent, setIsRefreshingMt5Agent] = useState(false);
  const [mt5AgentPollError, setMt5AgentPollError] = useState<string | null>(null);
  const mt5AgentPollingBusyRef = useRef(false);
  const forexActiveTabRef = useRef<'news' | 'agent'>('news');
  const currentSessionIdForMt5Ref = useRef<number>(currentSessionId);
  const showMt5ModalRef = useRef<boolean>(false);

  useEffect(() => {
    const handlePrefsSync = (ev: Event) => {
      const detail = (ev as CustomEvent<Mt5AgentPrefsDetail>).detail;
      if (typeof detail?.postInChat === 'boolean') {
        setPostAgentLogsInChat(detail.postInChat);
      }
      if (typeof detail?.showHold === 'boolean') {
        setShowHoldAgentScans(detail.showHold);
      }
    };
    window.addEventListener(MT5_AGENT_PREFS_EVENT, handlePrefsSync);
    return () => window.removeEventListener(MT5_AGENT_PREFS_EVENT, handlePrefsSync);
  }, []);

  useEffect(() => {
    forexActiveTabRef.current = forexActiveTab;
  }, [forexActiveTab]);

  useEffect(() => {
    currentSessionIdForMt5Ref.current = currentSessionId;
  }, [currentSessionId]);

  useEffect(() => {
    showMt5ModalRef.current = showMt5BridgeSettingsModal;
  }, [showMt5BridgeSettingsModal]);

  const markMt5AgentRead = useCallback((overrideLatestKey?: string) => {
    const latestKey =
      overrideLatestKey ??
      (() => {
        const stored = loadLocalMt5AgentLogs();
        return stored.length > 0 ? buildMt5AgentLogKey(stored[stored.length - 1]) : '';
      })();
    if (latestKey) {
      setMt5AgentLastReadKey(latestKey);
    }
    setMt5AgentUnread(false);
  }, []);

  const applyMt5AgentStatusResult = useCallback((next: Mt5AutoAgentStatus) => {
    setMt5AgentStatus(next);
    setMt5AgentPollError(null);
    const incomingLogs = Array.isArray(next?.logs) ? next.logs : [];
    const { logs: mergedLogs, addedCount, latestKey } = mergeLocalMt5AgentLogs(incomingLogs);
    setMt5AgentLogs(mergedLogs);
    // Strictly localStorage-only deep pro-trader analysis posts (ZERO Firestore reads/writes)
    if (incomingLogs.length > 0) {
      const lang: 'rw' | 'en' = forexSettingsRef.current.forexLanguage === 'rw' ? 'rw' : 'en';
      const { posts: updatedPosts, addedCount: postsAdded } = appendLocalMt5AgentNewsPosts(
        incomingLogs,
        (entry) => buildProTraderAnalysis(entry, lang)
      );
      if (postsAdded > 0) {
        setMt5AgentNewsPosts(updatedPosts);
      } else {
        setMt5AgentNewsPosts((prev) =>
          prev.length === updatedPosts.length ? prev : updatedPosts
        );
      }
    }
    const isViewingAgentFeed =
      (currentSessionIdForMt5Ref.current === FOREX_CHANNEL_SESSION_ID &&
        forexActiveTabRef.current === 'agent') ||
      showMt5ModalRef.current;
    if (isViewingAgentFeed) {
      if (latestKey) setMt5AgentLastReadKey(latestKey);
      setMt5AgentUnread(false);
    } else if (addedCount > 0 && latestKey && latestKey !== getMt5AgentLastReadKey()) {
      setMt5AgentUnread(true);
    }
  }, []);

  const refreshMt5AgentStatus = useCallback(async (manual = false) => {
    if (!getStoredMt5BridgeUrl().trim()) {
      setMt5AgentPollError(null);
      return;
    }
    if (mt5AgentPollingBusyRef.current) return;
    mt5AgentPollingBusyRef.current = true;
    if (manual) setIsRefreshingMt5Agent(true);
    try {
      const next = await getAgentStatus();
      applyMt5AgentStatusResult(next);
    } catch (err: any) {
      setMt5AgentPollError(err?.message || String(err));
    } finally {
      mt5AgentPollingBusyRef.current = false;
      if (manual) setIsRefreshingMt5Agent(false);
    }
  }, [applyMt5AgentStatusResult]);

  const handleClearMt5AgentLogs = useCallback(() => {
    clearLocalMt5AgentLogs();
    clearLocalMt5AgentNewsPosts();
    setMt5AgentLogs([]);
    setMt5AgentNewsPosts([]);
    setMt5AgentUnread(false);
    showToastMessage('🗑️ MT5 Agent logs & local analysis posts cleared.');
  }, []);

  const handleClearMt5AgentNewsPosts = useCallback(() => {
    clearLocalMt5AgentNewsPosts();
    setMt5AgentNewsPosts([]);
    showToastMessage('🗑️ Agent analysis posts cleared (localStorage only).');
  }, []);

  const visibleMt5AgentNewsPosts = useMemo(() => {
    if (!postAgentLogsInChat) return [];
    if (showHoldAgentScans) return mt5AgentNewsPosts;
    return mt5AgentNewsPosts.filter((p) => !(p.event || '').toUpperCase().includes('HOLD'));
  }, [mt5AgentNewsPosts, postAgentLogsInChat, showHoldAgentScans]);

  const mergedForexNewsTimeline = useMemo(() => {
    type TimelineItem =
      | { kind: 'msg'; id: string; timestampMs: number; order: number; message: Message }
      | { kind: 'mt5_agent'; id: string; timestampMs: number; order: number; post: Mt5AgentNewsPost };

    const items: TimelineItem[] = [];
    messages.forEach((msg, idx) => {
      let ts = 0;
      const idEpochMatch = msg.id.match(/_(\d{13})$/);
      if (idEpochMatch) {
        ts = Number(idEpochMatch[1]);
      } else {
        ts = parseMt5BridgeTimestamp(msg.timestamp)?.getTime() ?? 0;
      }
      items.push({ kind: 'msg', id: msg.id, timestampMs: ts, order: idx, message: msg });
    });

    if (currentSessionId === FOREX_CHANNEL_SESSION_ID && forexActiveTab === 'news') {
      visibleMt5AgentNewsPosts.forEach((post, idx) => {
        const ts =
          Number.isFinite(post.timestampMs) && post.timestampMs > 0
            ? post.timestampMs
            : (parseMt5BridgeTimestamp(post.time)?.getTime() ?? 0);
        items.push({
          kind: 'mt5_agent',
          id: post.id,
          timestampMs: ts,
          order: messages.length + idx,
          post,
        });
      });
    }

    items.sort((a, b) => {
      if (a.timestampMs !== b.timestampMs) return a.timestampMs - b.timestampMs;
      return a.order - b.order;
    });
    return items;
  }, [messages, visibleMt5AgentNewsPosts, currentSessionId, forexActiveTab]);

  // Mark agent logs read whenever the user opens the MT5 Agent tab or Agent Controls modal
  useEffect(() => {
    const viewingAgentTab =
      currentSessionId === FOREX_CHANNEL_SESSION_ID && forexActiveTab === 'agent';
    if (viewingAgentTab || showMt5BridgeSettingsModal) {
      const stored = loadLocalMt5AgentLogs();
      setMt5AgentLogs(stored);
      markMt5AgentRead(
        stored.length > 0 ? buildMt5AgentLogKey(stored[stored.length - 1]) : undefined
      );
    }
  }, [currentSessionId, forexActiveTab, showMt5BridgeSettingsModal, markMt5AgentRead]);

  // Initial lightweight status check on mount when bridge is already configured (updates chat bar status dot)
  useEffect(() => {
    if (getStoredMt5BridgeUrl().trim()) {
      void refreshMt5AgentStatus(false);
    }
  }, [refreshMt5AgentStatus]);

  // Safe 10s polling ONLY when bridge is configured AND (MT5 Agent tab is active OR agent is running)
  useEffect(() => {
    const isAgentTabActive =
      currentSessionId === FOREX_CHANNEL_SESSION_ID && forexActiveTab === 'agent';
    const shouldPoll =
      Boolean(getStoredMt5BridgeUrl().trim()) &&
      (isAgentTabActive || mt5AgentStatus?.running === true);
    if (!shouldPoll) return;
    if (isAgentTabActive) {
      void refreshMt5AgentStatus(false);
    }
    const timer = window.setInterval(() => {
      void refreshMt5AgentStatus(false);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [currentSessionId, forexActiveTab, mt5AgentStatus?.running, refreshMt5AgentStatus]);

  type ModalStepId =
    | 'drawer'
    | 'settings'
    | 'advancedSettings'
    | 'appearance'
    | 'customInstructions'
    | 'newsInstructions'
    | 'aiMemory'
    | 'apiKey'
    | 'agent'
    | 'email'
    | 'whatsapp'
    | 'liveScore'
    | 'forexSettings'
    | 'library'
    | 'googleDrive'
    | 'chatTrash'
    | 'liveVoice'
    | 'assistantOverlay'
    | 'about'
    | 'help'
    | 'profileModal'
    | 'mt5BridgeSettings';

  const modalReturnStackRef = useRef<ModalStepId[]>([]);

  const setModalStepOpen = (step: ModalStepId, open: boolean) => {
    switch (step) {
      case 'drawer': setDrawerOpen(open); break;
      case 'settings': setShowSettingsModal(open); break;
      case 'advancedSettings': setShowAdvancedSettingsModal(open); break;
      case 'appearance': setShowAppearanceModal(open); break;
      case 'customInstructions': setShowCustomInstructionsModal(open); break;
      case 'newsInstructions': setShowNewsInstructionsModal(open); break;
      case 'aiMemory': setShowAiMemoryModal(open); break;
      case 'apiKey':
        setShowApiKeyModal(open);
        setApiKeyPasteFeedback(null);
        setPastedApiKeyField(null);
        break;
      case 'agent': setShowAgentModal(open); break;
      case 'email': setShowEmailModal(open); break;
      case 'whatsapp': setShowWhatsAppModal(open); break;
      case 'liveScore': setShowLiveScoreModal(open); break;
      case 'forexSettings': setShowForexSettingsModal(open); break;
      case 'library': setShowLibraryModal(open); break;
      case 'googleDrive': setShowGoogleDriveModal(open); break;
      case 'chatTrash': setShowChatTrashModal(open); break;
      case 'liveVoice': setShowLiveVoiceModal(open); break;
      case 'assistantOverlay': setShowAssistantOverlay(open); break;
      case 'about': setShowAbout(open); break;
      case 'help': setShowHelpModal(open); break;
      case 'profileModal': setShowProfileModal(open); break;
      case 'mt5BridgeSettings':
        if (open) markMt5AgentRead();
        setShowMt5BridgeSettingsModal(open);
        break;
    }
  };

  const navigateModalStep = (fromStep: ModalStepId | null, toStep: ModalStepId) => {
    if (fromStep) {
      const stack = modalReturnStackRef.current;
      if (stack[stack.length - 1] !== fromStep) {
        stack.push(fromStep);
      }
      setModalStepOpen(fromStep, false);
    } else {
      modalReturnStackRef.current = [];
    }
    setModalStepOpen(toStep, true);
  };

  const closeModalStep = (currentStep: ModalStepId) => {
    if (currentStep === 'appearance') {
      commitAppearanceFontDrafts();
    }
    setModalStepOpen(currentStep, false);
    if (currentStep === 'profileModal') {
      setSwitchingAccountTarget(null);
      setLoginError('');
      setCountryDropdownOpen(false);
    }
    let prevStep = modalReturnStackRef.current.pop();
    while (prevStep === currentStep) {
      prevStep = modalReturnStackRef.current.pop();
    }
    if (prevStep) {
      if (prevStep === 'settings') {
        setTempUserName(userName);
      }
      setModalStepOpen(prevStep, true);
    }
  };
  const [waTestSender, setWaTestSender] = useState('Aline');
  const [waTestMessage, setWaTestMessage] = useState('');
  const [isTestingWaReply, setIsTestingWaReply] = useState(false);
  const [customPauseMinutes, setCustomPauseMinutes] = useState('');
  const [pauseNowTick, setPauseNowTick] = useState(() => Date.now());
  const vcfInputRef = useRef<HTMLInputElement | null>(null);
  const autoSyncedContactsRef = useRef(false);

  useEffect(() => {
    saveAgentPermissions(agentPermissions);
  }, []);

  useEffect(() => {
    const pausedUntil = Number(agentPermissions.whatsappAutoReplyPausedUntil || 0);
    if (!agentPermissions.whatsappAutoReply || pausedUntil <= Date.now()) {
      return;
    }
    const remaining = pausedUntil - Date.now();
    const intervalId = setInterval(() => {
      setPauseNowTick(Date.now());
    }, 10_000);
    const expiryTimer = setTimeout(() => {
      setPauseNowTick(Date.now());
      const latest = getAgentPermissions();
      if (latest.whatsappAutoReply && Number(latest.whatsappAutoReplyPausedUntil || 0) <= Date.now()) {
        const resumed = { ...latest, whatsappAutoReplyPausedUntil: 0 };
        setAgentPermissions(resumed);
        saveAgentPermissions(resumed);
        setNativeAgentStatus(getNativeAgentStatus());
        showToastMessage('💬 Igihe cyo guhagarika cyarangiye — WhatsApp Auto-Reply yongeye gutangira!');
      }
    }, Math.min(remaining + 120, 2_147_483_647));

    return () => {
      clearInterval(intervalId);
      clearTimeout(expiryTimer);
    };
  }, [agentPermissions.whatsappAutoReply, agentPermissions.whatsappAutoReplyPausedUntil]);

  useEffect(() => {
    if (!nativeAgentStatus.isAndroid || !nativeAgentStatus.hasContactsPermission || autoSyncedContactsRef.current) {
      return;
    }
    autoSyncedContactsRef.current = true;
    importContactsFromDevice()
      .then((res) => {
        if (Array.isArray(res.contacts) && res.contacts.length > 0) {
          setSavedContacts(res.contacts);
        }
      })
      .catch(() => {});
  }, [nativeAgentStatus.isAndroid, nativeAgentStatus.hasContactsPermission]);

  useEffect(() => {
    const handlePerms = (e: Event) => {
      const detail = (e as CustomEvent<AgentPermissions>).detail;
      if (detail) setAgentPermissions(detail);
    };
    const handleNativeStatus = (e: Event) => {
      const detail = (e as CustomEvent<NativeAgentStatus>).detail;
      if (detail) setNativeAgentStatus(detail);
    };
    const handleOutbox = (e: Event) => {
      const detail = (e as CustomEvent<AgentOutboxItem[]>).detail;
      if (detail) setAgentOutbox(detail);
    };
    const handleContacts = (e: Event) => {
      const detail = (e as CustomEvent<SavedContact[]>).detail;
      if (detail) setSavedContacts(detail);
    };
    const handleWaReplied = (e: Event) => {
      const detail = (e as CustomEvent<{ sender: string; incoming: string; reply: string }>).detail;
      if (!detail) return;
      playWhatsAppSound('receive');
      appendAgentOutbox({
        channel: 'whatsapp-autoreply',
        recipient: detail.sender || 'WhatsApp Contact',
        incoming: detail.incoming,
        message: detail.reply,
        status: 'sent',
      });
      showToastMessage(`💬 Izi AI yasubije ${detail.sender} kuri WhatsApp!`);
    };

    window.addEventListener('kevinAgentPermissionsUpdated', handlePerms);
    window.addEventListener('kevinAgentStatus', handleNativeStatus);
    window.addEventListener('kevinAgentOutboxUpdated', handleOutbox);
    window.addEventListener('kevinContactsUpdated', handleContacts);
    window.addEventListener('kevinWhatsAppAutoReplied', handleWaReplied);
    return () => {
      window.removeEventListener('kevinAgentPermissionsUpdated', handlePerms);
      window.removeEventListener('kevinAgentStatus', handleNativeStatus);
      window.removeEventListener('kevinAgentOutboxUpdated', handleOutbox);
      window.removeEventListener('kevinContactsUpdated', handleContacts);
      window.removeEventListener('kevinWhatsAppAutoReplied', handleWaReplied);
    };
  }, []);

  useEffect(() => {
    if (isDedicatedAssistantOverlay || !newsEnabled) return;

    const deliverBriefing = (briefing: DailyNewsBriefing) => {
      const newsId = `news_${briefing.slotId}_${Date.now()}`;
      const newsMsg: Message = {
        id: newsId,
        sender: 'kevin',
        text: `### ${briefing.title}\n\n${briefing.body}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: 'delivered',
        sources: briefing.sources && briefing.sources.length > 0 ? briefing.sources : undefined,
      };

      setSessions((prevSessions) => {
        const existingNews = prevSessions.find(isNewsChannelSession);
        if (existingNews) {
          return prevSessions.map((s) => {
            if (isNewsChannelSession(s)) {
              const alreadyHas = s.messages.some((m) => m.id.startsWith(`news_${briefing.slotId}`));
              if (alreadyHas) return s;
              return {
                ...s,
                id: NEWS_CHANNEL_SESSION_ID,
                title: NEWS_CHANNEL_TITLE,
                isNewsChannel: true,
                messages: [...s.messages, newsMsg],
                timestamp: Date.now(),
              };
            }
            return s;
          });
        }
        return [
          ...prevSessions,
          {
            id: NEWS_CHANNEL_SESSION_ID,
            title: NEWS_CHANNEL_TITLE,
            isNewsChannel: true,
            messages: [newsMsg],
            timestamp: Date.now(),
          },
        ];
      });

      if (currentSessionIdRef.current === NEWS_CHANNEL_SESSION_ID) {
        setMessages((prev) => {
          if (prev.some((m) => m.id.startsWith(`news_${briefing.slotId}`))) return prev;
          return [...prev, newsMsg];
        });
        setTimeout(() => {
          if (chatContainerRef.current) {
            chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
          }
        }, 140);
      }

      setActiveNewsPopup(briefing);
    };

    const cleanupNews = initDailyNewsDelivery(deliverBriefing);

    const onNewsEvent = (e: Event) => {
      const b = (e as CustomEvent<DailyNewsBriefing>).detail;
      if (b) {
        setActiveNewsPopup(b);
      }
    };
    window.addEventListener(NEWS_PENDING_TOAST_EVENT, onNewsEvent);

    return () => {
      cleanupNews();
      window.removeEventListener(NEWS_PENDING_TOAST_EVENT, onNewsEvent);
    };
  }, [isDedicatedAssistantOverlay, newsEnabled]);

  useEffect(() => {
    if (!activeNewsPopup) return;
    const timer = setTimeout(() => {
      setActiveNewsPopup(null);
    }, 3200);
    return () => clearTimeout(timer);
  }, [activeNewsPopup]);

  useEffect(() => {
    if (!activeForexPopup) return;
    const timer = setTimeout(() => {
      setActiveForexPopup(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [activeForexPopup]);

  const ingestForexUpdatesIntoThread = (
    updatesList: ForexMarketUpdate[],
    options?: { silentNotification?: boolean; showManualToast?: boolean }
  ): ForexMarketUpdate[] => {
    const activeSettings = forexSettingsRef.current;
    const newlyPosted: ForexMarketUpdate[] = [];
    const currentForexSession = latestSessionsRef.current.find(isForexChannelSession);
    const knownMsgIds = new Set((currentForexSession?.messages || []).map((m) => m.id));

    for (const update of updatesList) {
      if (!update || !update.updateId || !update.body) continue;
      const alreadyExists = Array.from(knownMsgIds).some(
        (id) => id === `forex_${update.updateId}` || id.startsWith(`forex_${update.updateId}_`)
      );
      if (alreadyExists) continue;

      const msgId = `forex_${update.updateId}_${Date.now()}`;
      knownMsgIds.add(msgId);

      const tagLine =
        update.matchedTags && update.matchedTags.length > 0
          ? `\`${update.matchedTags.map((t) => t.replace(/_/g, ' ')).join(' · ')}\` • ${update.kigaliTimestamp}\n\n`
          : `${update.kigaliTimestamp}\n\n`;
      const cleanBody = cleanForexMarkdownText(update.body);
      const forexMsg: Message = {
        id: msgId,
        sender: 'kevin',
        text: `### ${update.title}\n\n${tagLine}${cleanBody}`,
        timestamp: update.kigaliTimestamp || formatForexKigaliClock(update.publishedAtMs || Date.now()),
        status: 'delivered',
        sources: update.sources && update.sources.length > 0 ? update.sources : undefined,
      };
      recordForexMessageOriginLang(msgId, activeSettings.forexLanguage);

      setSessions((prevSessions) => {
        const existingForex = prevSessions.find(isForexChannelSession);
        if (existingForex) {
          const alreadyHas = existingForex.messages.some(
            (m) => m.id === msgId || m.id.startsWith(`forex_${update.updateId}`)
          );
          if (alreadyHas) return prevSessions;
          return prevSessions.map((s) =>
            isForexChannelSession(s)
              ? {
                  ...s,
                  id: FOREX_CHANNEL_SESSION_ID,
                  title: FOREX_CHANNEL_TITLE,
                  isForexChannel: true,
                  messages: [...s.messages, forexMsg],
                  timestamp: Date.now(),
                }
              : s
          );
        }
        return [
          ...prevSessions,
          {
            id: FOREX_CHANNEL_SESSION_ID,
            title: FOREX_CHANNEL_TITLE,
            isForexChannel: true,
            messages: [forexMsg],
            timestamp: Date.now(),
          },
        ];
      });

      if (currentSessionIdRef.current === FOREX_CHANNEL_SESSION_ID) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === msgId || m.id.startsWith(`forex_${update.updateId}`))) {
            return prev;
          }
          return [...prev, forexMsg];
        });
        setTimeout(() => {
          if (chatContainerRef.current) {
            chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
          }
        }, 140);
      }

      if (update.articleHashes && update.articleHashes.length > 0) {
        appendStoredForexSeenHashes(update.articleHashes);
      }

      if (update.goldSpot) {
        setGoldSpotQuote(update.goldSpot);
      }

      newlyPosted.push(update);
    }

    if (newlyPosted.length > 0) {
      const latestUpdate = newlyPosted[newlyPosted.length - 1];
      if (currentSessionIdRef.current !== FOREX_CHANNEL_SESSION_ID) {
        setForexUnreadCount((prev) => {
          const next = saveLocalForexUnreadCount(prev + newlyPosted.length);
          updateAppBadgeCount(next);
          return next;
        });
      }
      if (!options?.silentNotification) {
        triggerForexNotification(latestUpdate);
      } else {
        setActiveForexPopup(latestUpdate);
      }
      if (options?.showManualToast) {
        showToastMessage(`💱 Amakuru mashya ya Forex (${newlyPosted.length}) yageze mu kiganiro!`);
      }
    }

    return newlyPosted;
  };

  const runForexMonitorCycle = async (mode: boolean | 'online' | 'manual' = false): Promise<void> => {
    if (isDedicatedAssistantOverlay) return;
    const isManual = mode === true || mode === 'manual';
    if (!isManual) return;
    const isForce = true;
    const activeSettings = forexSettingsRef.current;

    if (isManual) {
      void requestForexNotificationPermission();
    }

    const existingForexMsgs = latestSessionsRef.current.find(isForexChannelSession)?.messages || [];
    const clientHasMessages = existingForexMsgs.length > 0;

    setIsCheckingForex(true);
    try {
      const result = await pollForexUpdatesOnce({
        settings: activeSettings,
        seenHashes: activeSettings.forexSeenHashes,
        force: isForce,
        clientHasMessages,
      });

      if (result.checkedAtMs) {
        setLastForexCheckedAtMs(result.checkedAtMs);
      }

      const resolvedGoldSpot = result.goldSpot || result.updates?.[0]?.goldSpot || null;
      if (resolvedGoldSpot) {
        setGoldSpotQuote(resolvedGoldSpot);
      }

      if (result.seenHashesAdded.length > 0) {
        const mergedHashes = sanitizeForexSeenHashes([
          ...forexSettingsRef.current.forexSeenHashes,
          ...result.seenHashesAdded,
        ]);
        const updatedSettings = saveLocalForexSettings({ forexSeenHashes: mergedHashes });
        forexSettingsRef.current = updatedSettings;
        setForexSettings(updatedSettings);
        syncForexConfigToNative(updatedSettings);
        void flushCurrentSettingsToCloud({ forexSeenHashes: mergedHashes }).catch((err) => {
          console.warn('Cloud Forex seen hashes sync warning:', err);
        });
      }

      if (!result.updates || result.updates.length === 0) {
        // Skip silent cycles completely: do NOT post empty updates or fire notifications
        if (isManual) {
          const isRw = activeSettings.forexLanguage === 'rw';
          if (resolvedGoldSpot) {
            const pctStr =
              typeof resolvedGoldSpot.changePercent === 'number'
                ? ` (${resolvedGoldSpot.changePercent > 0 ? '+' : ''}${resolvedGoldSpot.changePercent.toFixed(2)}%)`
                : '';
            const priceStr = `$${resolvedGoldSpot.priceUsd.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}`;
            showToastMessage(
              isRw
                ? `🪙 XAU/USD Live: ${priceStr}${pctStr} · Nta zindi nkuru nshya ubu.`
                : `🪙 XAU/USD Live: ${priceStr}${pctStr} · No newer headlines since last check.`
            );
          } else {
            showToastMessage(
              result.status === 'error'
                ? isRw
                  ? '⚠️ Ntibyashobotse kugenzura amakuru ya Forex ubu. Turongera vuba.'
                  : '⚠️ Unable to check Forex feeds right now. Will retry next cycle.'
                : isRw
                  ? '💱 Nta makuru mashya ya Forex yabonetse ubu.'
                  : '💱 No new verified Forex updates since the last check.'
            );
          }
        }
        return;
      }

      ingestForexUpdatesIntoThread(result.updates, {
        silentNotification: false,
        showManualToast: isManual,
      });
    } finally {
      setIsCheckingForex(false);
    }
  };

  useEffect(() => {
    updateAppBadgeCount(forexUnreadCount);
  }, [forexUnreadCount]);

  useEffect(() => {
    if (isDedicatedAssistantOverlay) return;
    syncForexConfigToNative(forexSettings);
  }, [isDedicatedAssistantOverlay, forexSettings]);

  useEffect(() => {
    if (isDedicatedAssistantOverlay) return;

    // Clear any stale native background queue without auto-posting updates in Manual / On-Demand mode
    try {
      consumeNativePendingForexUpdates();
      (window as any).__kevinPendingNativeForexUpdates = [];
    } catch {}

    const onForexNotificationTap = () => {
      setActiveForexPopup(null);
      openForexChannel();
    };

    window.addEventListener(FOREX_NOTIFICATION_TAPPED_EVENT, onForexNotificationTap);
    const unsubLocalNotifTap = initForexLocalNotificationTapListener();

    const pendingTapId = (window as any).__kevinPendingForexUpdateId;
    if (typeof pendingTapId === 'string' && pendingTapId.length > 0) {
      delete (window as any).__kevinPendingForexUpdateId;
      openForexChannel();
    }

    return () => {
      window.removeEventListener(FOREX_NOTIFICATION_TAPPED_EVENT, onForexNotificationTap);
      unsubLocalNotifTap();
    };
  }, [isDedicatedAssistantOverlay]);

  useEffect(() => {
    // Background auto-polling timer removed completely to prevent Firestore database reads.
    // Forex updates now run strictly on-demand / manual via "Check Now" or user prompts.
    const onForexEvent = (e: Event) => {
      const detail = (e as CustomEvent<ForexMarketUpdate>).detail;
      if (detail) {
        setActiveForexPopup(detail);
        if (detail.goldSpot) {
          setGoldSpotQuote(detail.goldSpot);
        }
      }
    };

    window.addEventListener(FOREX_UPDATE_EVENT, onForexEvent);

    return () => {
      window.removeEventListener(FOREX_UPDATE_EVENT, onForexEvent);
    };
  }, [isDedicatedAssistantOverlay]);

  useEffect(() => {
    if (isDedicatedAssistantOverlay || currentSessionId !== FOREX_CHANNEL_SESSION_ID) return;
    void refreshLiveGoldSpot(true);
    const goldTickerInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshLiveGoldSpot(false);
      }
    }, 45_000);
    return () => {
      window.clearInterval(goldTickerInterval);
    };
  }, [isDedicatedAssistantOverlay, currentSessionId]);

  useEffect(() => {
    if (isDedicatedAssistantOverlay || currentSessionId !== FOREX_CHANNEL_SESSION_ID) return;
    const targetLang = normalizeForexLanguage(forexSettings.forexLanguage);
    const forexAiMessages = messages.filter((m) => m.sender === 'kevin' && m.text.trim().length > 0);
    if (forexAiMessages.length === 0) return;

    let cancelled = false;
    const pendingToTranslate: Message[] = [];

    for (const msg of forexAiMessages) {
      const originLang = getForexMessageOriginLang(msg.id);
      if (originLang === targetLang) {
        if (translatedMessages[msg.id]) {
          handleClearMessageTranslation(msg.id);
        }
        continue;
      }

      if (translatedMessages[msg.id]?.lang === targetLang) continue;

      const cached = getCachedMessageTranslation(msg.id, msg.text, targetLang);
      if (cached) {
        setTranslatedMessages((prev) => ({
          ...prev,
          [msg.id]: { lang: targetLang, text: cached },
        }));
      } else {
        pendingToTranslate.push(msg);
      }
    }

    if (pendingToTranslate.length === 0) return;

    (async () => {
      for (const msg of pendingToTranslate) {
        if (cancelled) break;
        await handleTranslateMessage(msg.id, msg.text, targetLang, true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isDedicatedAssistantOverlay, currentSessionId, forexSettings.forexLanguage, messages]);

  useEffect(() => {
    if (!activeFootballPopup) return;
    const timer = setTimeout(() => {
      setActiveFootballPopup(null);
    }, 4500);
    return () => clearTimeout(timer);
  }, [activeFootballPopup]);

  useEffect(() => {
    if (!showAgentModal || !nativeAgentStatus.isAndroid) return;
    setNativeAgentStatus(getNativeAgentStatus());
    const id = setInterval(() => {
      setNativeAgentStatus(getNativeAgentStatus());
    }, 1200);
    return () => clearInterval(id);
  }, [showAgentModal, nativeAgentStatus.isAndroid]);

  const updateAgentPerms = (patch: Partial<AgentPermissions>) => {
    const next = { ...agentPermissionsRef.current, ...patch };
    agentPermissionsRef.current = next;
    setAgentPermissions(next);
    saveAgentPermissions(next);
    setPauseNowTick(Date.now());
    setNativeAgentStatus(getNativeAgentStatus());
    const isPureStyleTyping =
      Object.keys(patch).length === 1 &&
      Object.prototype.hasOwnProperty.call(patch, 'whatsappReplyStyle');
    if (!isPureStyleTyping) {
      void flushCurrentSettingsToCloud({ permissions: next }).catch((err) => {
        console.warn('Immediate agent permissions cloud sync warning:', err);
      });
    }
  };

  const waAutoReplyState = (() => {
    void pauseNowTick;
    return getWhatsAppAutoReplyState(agentPermissions);
  })();

  const pauseWhatsAppAutoReplyForMinutes = (minutes: number) => {
    const cleanMins = Math.max(1, Math.round(minutes));
    const pausedUntil = Date.now() + cleanMins * 60_000;
    updateAgentPerms({
      whatsappAutoReply: true,
      whatsappAutoReplyPausedUntil: pausedUntil,
    });
    const resumeAt = new Date(pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    showToastMessage(`⏸️ WhatsApp Auto-Reply yahagaritsweho ${formatRemainingPauseDuration(cleanMins * 60_000)} (izongera saa ${resumeAt}).`);
  };

  const stopWhatsAppAutoReplyCompletely = () => {
    updateAgentPerms({
      whatsappAutoReply: false,
      whatsappAutoReplyPausedUntil: 0,
    });
    showToastMessage('🔕 WhatsApp Auto-Reply yafunzwe kugeza igihe uzayifungurira.');
  };

  const resumeWhatsAppAutoReplyNow = () => {
    updateAgentPerms({
      whatsappAutoReply: true,
      whatsappAutoReplyPausedUntil: 0,
    });
    showToastMessage('💬 WhatsApp Auto-Reply yongeye gukora!');
  };

  const handleAddContact = () => {
    const cleanName = newContactName.trim();
    const cleanPhone = sanitizePhoneNumber(newContactPhone);
    if (!cleanName || !isLikelyPhoneNumber(cleanPhone)) {
      showToastMessage('Shyiramo izina na nimero ya telefoni yuzuye.');
      return;
    }
    const updated = saveContact(cleanName, cleanPhone);
    setSavedContacts(updated);
    setNewContactName('');
    setNewContactPhone('');
    showToastMessage(`📇 ${cleanName} yabitswe muri Contacts!`);
  };

  const handleImportContacts = async () => {
    try {
      const res = await importContactsFromDevice();
      setSavedContacts(res.contacts);
      if (res.source === 'needs_permission') {
        showToastMessage('Emera permission ya READ_CONTACTS kuri Android maze wongere ukande Import.');
      } else if (res.source === 'unsupported') {
        vcfInputRef.current?.click();
      } else {
        showToastMessage(`✅ Contacts ${res.added} zongerewe muri Izi AI!`);
      }
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : 'Byanze kuvana contacts kuri telefone.');
    }
  };

  const handleVcfSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importContactsFromVcfText(text);
      setSavedContacts(res.contacts);
      showToastMessage(`📇 Contacts ${res.added} zavuye muri ${file.name} zabitswe!`);
    } catch {
      showToastMessage('Ntibyashobotse gusoma dosiye ya .vcf.');
    }
  };

  const executeResolvedContactAction = (messageId: string, action: DeviceAction, name: string, phone: string) => {
    const cleanPhone = action.name === 'open_whatsapp' ? formatWhatsAppPhoneNumber(phone) : sanitizePhoneNumber(phone);
    if (!isLikelyPhoneNumber(cleanPhone) || (action.name === 'open_whatsapp' && (cleanPhone.length < 9 || cleanPhone.length > 15))) {
      showToastMessage('Shyiramo nimero ya telefoni yemewe.');
      return;
    }
    const waAppUri = `whatsapp://send?phone=${cleanPhone}&text=${encodeURIComponent(action.messageText || '')}`;
    const updatedAction: DeviceAction = {
      ...action,
      phoneNumber: cleanPhone,
      contactName: name || action.contactName,
      args: { ...action.args, phone_number: cleanPhone, contact_name: name || action.contactName },
      label: action.name === 'make_call'
        ? `Hamagara ${name ? `${name} (${cleanPhone})` : cleanPhone}`
        : action.name === 'send_sms'
          ? `SMS → ${name ? `${name} (${cleanPhone})` : cleanPhone}`
          : `WhatsApp → ${name || cleanPhone}`,
      url: action.name === 'make_call'
        ? `tel:${cleanPhone}`
        : action.name === 'send_sms'
          ? `sms:${cleanPhone}?body=${encodeURIComponent(action.messageText || '')}`
          : waAppUri,
      fallbackUrl: action.name === 'make_call'
        ? `tel:${cleanPhone}`
        : action.name === 'open_whatsapp'
          ? waAppUri
          : action.fallbackUrl,
      contactMatches: undefined,
      status: 'executed',
    };
    const ok = runDeviceAction(updatedAction, true);
    if (!ok && action.name === 'open_whatsapp') {
      showToastMessage('⚠️ WhatsApp App ntabwo yabashije kohereza kuri iyo nimero. Reba ko WhatsApp irimo kandi nimero yemewe.');
    }
    setMessages(prev => prev.map(m => m.id === messageId ? { ...m, action: updatedAction } : m));
  };

  const handleTestWhatsAppReply = async () => {
    if (!waTestMessage.trim() || isTestingWaReply) return;
    setIsTestingWaReply(true);
    try {
      const reply = await generateWhatsAppAutoReply(
        waTestSender.trim() || 'Contact',
        waTestMessage.trim(),
        agentPermissions.whatsappReplyStyle
      );
      appendAgentOutbox({
        channel: 'whatsapp-autoreply',
        recipient: waTestSender.trim() || 'Contact',
        incoming: waTestMessage.trim(),
        message: reply,
        status: 'sent',
      });
      setWaTestMessage('');
      showToastMessage(`✅ Igisubizo cya WhatsApp cyoherejwe kuri ${waTestSender.trim() || 'Contact'}!`);
    } catch (err) {
      showToastMessage(err instanceof Error ? err.message : 'Byanze kohereza igisubizo.');
    } finally {
      setIsTestingWaReply(false);
    }
  };

  // Speech Recognition State
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const voiceRecordingRef = useRef<VoiceRecordingSession | null>(null);
  const timerRef = useRef<any>(null);
  const voiceStoppingRef = useRef(false);
  const initialInputRef = useRef<string>('');
  const toastTimeoutRef = useRef<any>(null);
  const latestScreenFrameRef = useRef<AttachmentItem | null>(null);

  const showToastMessage = (msg: string) => {
    setToastMsg(msg);
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => setToastMsg(null), 3000);
  };

  const stopRecording = () => {
    if (voiceRecordingRef.current) {
      void finishVoiceRecording();
    }
  };

  const cancelRecording = () => {
    if (voiceRecordingRef.current) {
      voiceRecordingRef.current.cancel();
      resetVoiceRecordingState();
      showToastMessage('Amajwi yasibwe.');
    }
  };

  const resetVoiceRecordingState = () => {
    clearInterval(timerRef.current);
    voiceRecordingRef.current = null;
    setIsRecording(false);
  };

  const transcribeRecordingToInput = async () => {
    if (voiceStoppingRef.current) return;
    const recording = voiceRecordingRef.current;
    if (!recording) return;

    voiceStoppingRef.current = true;
    setIsTranscribingSTT(true);
    try {
      const audioBlob = await recording.stop();
      resetVoiceRecordingState();
      if (!audioBlob.size) {
        throw new Error('No audio was captured.');
      }
      const audioBase64 = await blobToBase64(audioBlob);
      const recentContext = messages
        .slice(-4)
        .map((m) => `${m.sender === 'user' ? 'User' : 'AI'}: ${String(m.text || '').slice(0, 120)}`)
        .join(' | ');
      const transcript = await transcribeAudioWithSTT(audioBase64, recording.mimeType, recentContext);
      if (transcript) {
        const prevText = composerRef.current?.getText() || '';
        composerRef.current?.setText(prevText ? `${prevText.trim()} ${transcript}` : transcript);
        showToastMessage('🎙️ Byanditswe!');
      } else {
        showToastMessage('Ntacyo ijwi ryabashije kumvikana. Ongera ugerageze.');
      }
    } catch (error) {
      showToastMessage(error instanceof Error ? error.message : 'Byanze gusoma amajwi.');
    } finally {
      setIsTranscribingSTT(false);
      voiceStoppingRef.current = false;
      resetVoiceRecordingState();
    }
  };

  const finishVoiceRecording = async (imageBase64?: string, assistantRequest = false) => {
    if (voiceStoppingRef.current) return;
    const recording = voiceRecordingRef.current;
    if (!recording) return;

    voiceStoppingRef.current = true;
    try {
      const audioBlob = await recording.stop();
      resetVoiceRecordingState();
      if (!audioBlob.size || (!assistantRequest && audioBlob.size < 1400)) {
        if (!assistantRequest) {
          showToastMessage('🎙️ Ijwi ryabaye rigufi cyane. Ongera ufate amajwi neza.');
          return;
        }
        throw new Error('No audio was captured.');
      }

      const audioBase64 = await blobToBase64(audioBlob);
      if (audioBase64.length <= 200) {
        if (!assistantRequest) {
          showToastMessage('🎙️ Nta jwi ryumvikanye neza. Ongera uvuge.');
          return;
        }
        throw new Error('The recorded audio is empty or invalid. Please record your message again.');
      }

      // Send raw recorded audio straight to /api/chat without blocking on a separate STT roundtrip
      const cleanTranscript = '';

      if (assistantRequest) {
        const nativeBridge = window.KevinAssistantNative;
        const attachments: Array<Blob | AttachmentItem> = [audioBlob];
        if (imageBase64) {
          attachments.push({
            base64: imageBase64,
            mimeType: 'image/jpeg',
            name: 'live-screen.jpg',
          });
        }
        const response = await sendMessageToGemini(
          [],
          cleanTranscript || '🎤 Voice Note',
          undefined,
          attachments,
          'gemini-4-hydrogen',
          undefined,
          audioBase64,
          recording.mimeType
        );
        nativeBridge?.onGeminiResponse?.(response);
        return;
      }

      const audioUrl = URL.createObjectURL(audioBlob);
      void handleSendMessage(cleanTranscript || '🎤 Voice Note', audioBlob, audioBase64, recording.mimeType, audioUrl);
    } catch (error) {
      console.error("Audio processing error:", error);
      const message = error instanceof Error ? error.message : "Unable to process the voice message.";
      if (assistantRequest) {
        window.KevinAssistantNative?.onGeminiError?.(message);
      } else {
        showToastMessage(message);
      }
    } finally {
      setIsTranscribingSTT(false);
      voiceStoppingRef.current = false;
      resetVoiceRecordingState();
    }
  };

  const startVoiceRecording = async () => {
    if (voiceRecordingRef.current) return;
    try {
      const recording = await createVoiceRecordingSession();
      voiceRecordingRef.current = recording;
      setIsRecording(true);
      setRecordingTime(0);
      timerRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } catch (error) {
      console.error("Microphone recording start error:", error);
      resetVoiceRecordingState();
      throw error;
    }
  };

  const toggleRecording = async (startingText = composerRef.current?.getText() || '') => {
    if (isRecording) {
      stopRecording();
    } else {
      try {
        initialInputRef.current = startingText;
        await startVoiceRecording();
      } catch (error) {
        showToastMessage(error instanceof Error
          ? error.message
          : "Microphone permission denied or unavailable.");
      }
    }
  };
  composerToggleRecordingRef.current = (currentText: string) => {
    void toggleRecording(currentText);
  };
  composerOpenLiveVoiceRef.current = () => {
    navigateModalStep(null, 'liveVoice');
  };

  const startAssistantVoice = async () => {
    await startVoiceRecording();
    window.KevinAssistantNative?.onAssistantVoiceStarted?.();
  };

  const stopAssistantVoice = async (imageBase64?: string) => {
    await finishVoiceRecording(imageBase64, true);
    window.KevinAssistantNative?.onAssistantVoiceStopped?.();
  };

  assistantStartVoiceRef.current = startAssistantVoice;
  assistantStopVoiceRef.current = stopAssistantVoice;

  useEffect(() => () => {
    clearInterval(timerRef.current);
    voiceRecordingRef.current?.cancel();
    voiceRecordingRef.current = null;
  }, []);

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const attachment = await createImageAttachment(file);
      setAttachedImages(prev => [...prev, attachment]);
      setAttachmentPopupOpen(false);
    } catch (error) {
      console.error('Image attachment failed:', error);
      showToastMessage('The selected image could not be attached.');
    }
  };

  const handleGalleryFilesSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;

    try {
      const processed = await Promise.all(
        files.map(async (file) => {
          try {
            return await createImageAttachment(file);
          } catch (itemErr) {
            console.warn('Skipping unreadable gallery file:', itemErr);
            return null;
          }
        })
      );
      const selectedImages = processed.filter((att): att is AttachmentItem => Boolean(att));
      if (selectedImages.length > 0) {
        setAttachedImages(prev => [...prev, ...selectedImages]);
        setAttachmentPopupOpen(false);
      } else {
        showToastMessage('Ifoto yahiswemo ntiyabashije gufunguka.');
      }
    } catch (error) {
      console.error('Gallery image attachment failed:', error);
      showToastMessage('One or more selected images could not be attached.');
    }
  };

  const openUniversalFileInput = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    document.getElementById('universal-file-input')?.click();
  };

  const handleTakePhoto = async () => {
    try {
      console.log('Camera button clicked - launching camera directly...');
      const photo = await CapCamera.getPhoto({
        quality: 75,
        width: 1024,
        height: 1024,
        allowEditing: false,
        resultType: CameraResultType.Base64,
        source: CameraSource.Camera,
        correctOrientation: true,
        saveToGallery: false,
      });
      const rawBase64 = cleanBase64(photo.base64String || '');
      const mime = photo.format ? `image/${photo.format === 'jpg' ? 'jpeg' : photo.format}` : 'image/jpeg';

      if (rawBase64) {
        const approxBytes = Math.round((rawBase64.length * 3) / 4);
        const rawDataUrl = `data:${mime};base64,${rawBase64}`;
        if (approxBytes > 300 * 1024) {
          const blob = await (await fetch(rawDataUrl)).blob();
          const compressed = await compressImageToAttachment(blob, {
            name: 'camera_photo.jpg',
            mimeType: mime,
            maxDim: 1024,
            quality: 0.78,
          });
          setAttachedImages(prev => [...prev, compressed]);
        } else {
          setAttachedImages(prev => [
            ...prev,
            {
              base64: rawDataUrl,
              mimeType: mime,
              name: 'camera_photo.jpg',
              size: `${Math.max(1, Math.round(approxBytes / 1024))} KB`,
            },
          ]);
        }
        setAttachmentPopupOpen(false);
        return;
      }

      if (photo.path || photo.webPath) {
        const nativeAtt = readNativeCompressedImage(photo.path || photo.webPath || '', {
          name: 'camera_photo.jpg',
          maxDim: 1024,
          quality: 78,
        });
        if (nativeAtt) {
          setAttachedImages(prev => [...prev, nativeAtt]);
          setAttachmentPopupOpen(false);
          return;
        }
      }

      if (photo.webPath) {
        const blob = await (await fetch(photo.webPath)).blob();
        const compressed = await compressImageToAttachment(blob, {
          name: 'camera_photo.jpg',
          mimeType: blob.type || mime,
          maxDim: 1024,
          quality: 0.78,
        });
        setAttachedImages(prev => [...prev, compressed]);
        setAttachmentPopupOpen(false);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('User cancelled') || message.includes('cancelled')) return;
      console.error('Camera capture error:', error);
      if (/plugin|not implemented|not available/i.test(message)) {
        const fileInput = document.getElementById('camera-fallback-input') as HTMLInputElement | null;
        fileInput?.click();
      }
    }
  };

  const handleGalleryClick = async (event?: React.MouseEvent) => {
    event?.preventDefault();
    event?.stopPropagation();

    try {
      const { results } = await CapCamera.chooseFromGallery({
        allowMultipleSelection: true,
        quality: 78,
        targetWidth: 1024,
        targetHeight: 1024,
        correctOrientation: true,
      });

      if (!results || results.length === 0) return;

      const processedResults = await Promise.all(
        results.map(async (item, index) => {
          try {
            if (item.type && String(item.type).toLowerCase().includes('video')) return null;

            const itemName = `gallery_image_${Date.now()}_${index + 1}.jpg`;
            const nativeCompressed = readNativeCompressedImage(item.uri || item.webPath || '', {
              name: itemName,
              maxDim: 1024,
              quality: 78,
            });
            if (nativeCompressed) {
              return nativeCompressed;
            }

            let blob: Blob | null = null;
            if (item.webPath) {
              const response = await fetch(item.webPath);
              if (response.ok) {
                blob = await response.blob();
              }
            }
            if (!blob && item.thumbnail) {
              const thumbUrl = item.thumbnail.startsWith('data:')
                ? item.thumbnail
                : `data:image/jpeg;base64,${item.thumbnail}`;
              const thumbRes = await fetch(thumbUrl);
              if (thumbRes.ok) {
                blob = await thumbRes.blob();
              }
            }
            if (!blob || !blob.size) return null;
            if (blob.type && blob.type.startsWith('video/')) return null;

            const mimeType = blob.type || 'image/jpeg';
            return await compressImageToAttachment(blob, {
              name: itemName,
              mimeType,
              maxDim: 1024,
              quality: 0.78,
            });
          } catch (itemErr) {
            console.warn('Gallery item processing skipped:', itemErr);
            return null;
          }
        })
      );
      const selectedImages = processedResults.filter((att): att is AttachmentItem => Boolean(att));

      if (selectedImages.length > 0) {
        setAttachedImages(prev => [...prev, ...selectedImages]);
        setAttachmentPopupOpen(false);
      } else {
        showToastMessage('Ntihashoboye gukururwa ifoto muri gallery. Ongera ugerageze.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/cancel|cancelled|canceled/i.test(message)) return;
      if (/plugin|not implemented|not available/i.test(message)) {
        const picker = document.getElementById('kevin-multi-picker') as HTMLInputElement | null;
        picker?.click();
        return;
      }

      console.error('Modern Photo Picker error:', error);
      showToastMessage('Could not select images. Please try again.');
    }
  };

  const backButtonHandlerRef = useRef<() => void>(() => {});
  backButtonHandlerRef.current = () => {
    if (previewImage) { setPreviewImage(null); return; }
    if (showGoogleChooserModal) { if (!isGoogleSigningIn) setShowGoogleChooserModal(false); return; }
    if (showProfileModal && Boolean(authUid || userName)) { closeModalStep('profileModal'); return; }
    if (showEmailModal) { closeModalStep('email'); return; }
    if (showWhatsAppModal) { closeModalStep('whatsapp'); return; }
    if (showGoogleDriveModal) { closeModalStep('googleDrive'); return; }
    if (showLibraryModal) { closeModalStep('library'); return; }
    if (showEmptyTrashConfirm) { setShowEmptyTrashConfirm(false); return; }
    if (showChatTrashModal) { closeModalStep('chatTrash'); return; }
    if (showLiveVoiceModal) { closeModalStep('liveVoice'); return; }
    if (showLiveScoreModal) { closeModalStep('liveScore'); return; }
    if (showAssistantOverlay) { closeModalStep('assistantOverlay'); return; }
    if (showAgentModal) { closeModalStep('agent'); return; }
    if (showApiKeyModal) { closeModalStep('apiKey'); return; }
    if (showCustomInstructionsModal) { closeModalStep('customInstructions'); return; }
    if (showNewsInstructionsModal) { closeModalStep('newsInstructions'); return; }
    if (showAiMemoryModal) { closeModalStep('aiMemory'); return; }
    if (showAppearanceModal) { closeModalStep('appearance'); return; }
    if (showAdvancedSettingsModal) { closeModalStep('advancedSettings'); return; }
    if (showSettingsModal) { closeModalStep('settings'); return; }
    if (showAbout) { closeModalStep('about'); return; }
    if (showHelpModal) { closeModalStep('help'); return; }
    if (editingSessionId !== null) { setEditingSessionId(null); return; }
    if (sessionToDelete !== null) { setSessionToDelete(null); return; }
    if (showMt5BridgeModal) { setShowMt5BridgeModal(false); return; }
    if (showChartAnalyzerModal) { setShowChartAnalyzerModal(false); return; }
    if (showClearForexConfirm) { setShowClearForexConfirm(false); return; }
    if (showClearNewsConfirm) { setShowClearNewsConfirm(false); return; }
    if (showForexSettingsModal) { closeModalStep('forexSettings'); return; }
    if (showLogoutConfirm) { setShowLogoutConfirm(false); return; }
    if (showClearConfirm) { setShowClearConfirm(false); return; }
    if (menuOpen) { setMenuOpen(false); return; }
    if (attachmentPopupOpen) { setAttachmentPopupOpen(false); return; }
    if (emojiPickerOpen) { setEmojiPickerOpen(false); return; }
    if (drawerOpen) { modalReturnStackRef.current = []; setDrawerOpen(false); return; }
    if (messages.length > 0 || currentSessionId === NEWS_CHANNEL_SESSION_ID || currentSessionId === FOREX_CHANNEL_SESSION_ID) {
      stopReplySpeech();
      setVoiceMenuMsgId(null);
      const currentMsgs = messages;
      const updatedSessions = sessions.map(s => {
        if (s.id !== currentSessionId) return s;
        let title = s.title;
        if ((s.title === "New Chat" || s.title === "Ibiganiro bishya") && currentMsgs.length > 0) {
          const firstUserMsg = currentMsgs.find(m => m.sender === 'user');
          if (firstUserMsg && firstUserMsg.text.trim()) {
            const clean = firstUserMsg.text.trim().replace(/^[\s#*`\-]+/, '').slice(0, 36);
            title = clean.length > 0 ? clean : "Chat";
          }
        }
        return { ...s, messages: currentMsgs, title, timestamp: s.timestamp || Date.now() };
      });
      const existingEmpty = updatedSessions.find(s => s.id !== currentSessionId && !isSystemChannelSession(s) && s.messages.length === 0);
      if (existingEmpty) {
        saveChatHistory(updatedSessions);
        setSessions(updatedSessions);
        setCurrentSessionId(existingEmpty.id);
        setMessages([]);
      } else {
        const freshSession: ChatSession = {
          id: Date.now(),
          title: "New Chat",
          messages: [],
          timestamp: Date.now(),
        };
        const nextSessions = [freshSession, ...updatedSessions];
        saveChatHistory(nextSessions);
        setSessions(nextSessions);
        setCurrentSessionId(freshSession.id);
        setMessages([]);
      }
      setDrawerOpen(false);
      return;
    }
    CapApp.exitApp();
  };

  useEffect(() => {
    let backButtonListener: any;
    const initBackButton = async () => {
      try {
        backButtonListener = await CapApp.addListener('backButton', () => {
          backButtonHandlerRef.current();
        });
      } catch (e) {
        console.log("CapApp backButton not supported on web preview", e);
      }
    };
    initBackButton();

    return () => {
      if (backButtonListener) {
        backButtonListener.remove();
      }
    };
  }, []);

  useEffect(() => {
    const handlePreview = (e: Event) => {
      const customEvt = e as CustomEvent<{ src: string }>;
      if (customEvt.detail?.src) {
        setPreviewImage(customEvt.detail.src);
      }
    };
    window.addEventListener('preview-image', handlePreview);
    return () => window.removeEventListener('preview-image', handlePreview);
  }, []);

  useEffect(() => {
    const handleToast = (e: Event) => {
      const customEvt = e as CustomEvent<{ message: string }>;
      if (customEvt.detail?.message) {
        showToastMessage(customEvt.detail.message);
      }
    };
    window.addEventListener('show-toast', handleToast);
    return () => window.removeEventListener('show-toast', handleToast);
  }, []);

  // Live football favorite notifications watcher (goals, penalties, red cards, kickoff, fulltime)
  useEffect(() => {
    if (isDedicatedAssistantOverlay) return;

    const unsubscribe = startFootballNotificationWatcher((notif) => {
      setActiveFootballPopup(notif);
    });

    const onFootballEvent = (e: Event) => {
      const notif = (e as CustomEvent<FootballNotification>).detail;
      if (notif) {
        setActiveFootballPopup(notif);
      }
    };

    const openFromNotification = (matchId?: string | null) => {
      setActiveFootballPopup(null);
      if (matchId) {
        setFocusedLiveScoreMatchId(matchId);
      }
      navigateModalStep(null, 'liveScore');
    };

    const onNotificationTap = (e: Event) => {
      const detail = (e as CustomEvent<{ matchId?: string }>).detail;
      openFromNotification(detail?.matchId || null);
    };

    window.addEventListener(FOOTBALL_NOTIFICATION_EVENT, onFootballEvent);
    window.addEventListener('kevinLiveScoreNotificationTapped', onNotificationTap);

    const pendingMatchId = (window as any).__kevinPendingLiveScoreMatchId;
    if (typeof pendingMatchId === 'string' && pendingMatchId.length > 0) {
      delete (window as any).__kevinPendingLiveScoreMatchId;
      openFromNotification(pendingMatchId);
    }

    return () => {
      unsubscribe();
      window.removeEventListener(FOOTBALL_NOTIFICATION_EVENT, onFootballEvent);
      window.removeEventListener('kevinLiveScoreNotificationTapped', onNotificationTap);
    };
  }, [isDedicatedAssistantOverlay]);

  // --- Cloud Firestore Chat History & User Settings Sync (tied to user.uid) ---
  const [authUid, setAuthUid] = useState<string | null>(() => auth.currentUser?.uid || null);
  const googleCloudLibrary = useGoogleCloudLibraryIntegration(authUid);

  const openGoogleDriveModal = () => {
    setAttachmentPopupOpen(false);
    setMenuOpen(false);
    navigateModalStep(null, 'googleDrive');
    if (
      googleCloudLibrary.driveToken &&
      !googleCloudLibrary.driveNeedsReauth &&
      googleCloudLibrary.driveFiles.length === 0 &&
      !googleCloudLibrary.isConnectingDrive
    ) {
      void googleCloudLibrary.refreshGoogleDrive();
    }
  };

  const handleAttachDriveItem = (attachment: AttachmentItem, file: GoogleDriveRemoteFile) => {
    if (attachment.mimeType?.startsWith('image/') && attachment.base64?.startsWith('data:')) {
      setAttachedImages((prev) => [...prev, attachment]);
    } else if (!attachedImage) {
      setAttachedImage(attachment);
    } else {
      setAttachedImages((prev) => [...prev, attachment]);
    }
    showToastMessage(`📎 "${file.name}" yashyizwe mu butumwa!`);
  };

  const handleAnalyzeDriveFile = (attachment: AttachmentItem, file: GoogleDriveRemoteFile) => {
    const prompt = attachment.mimeType?.startsWith('image/')
      ? `Sesengura neza iyi foto ya Google Drive "${file.name}" unsobanurire ibiyigaragaramo n'ibyanditseho byose.`
      : `Sesengura neza iyi dosiye ya Google Drive "${file.name}" utange incamake y'ingenzi kandi witegure gusubiza ikibazo cyose nabazaho.`;
    void handleSendMessage(prompt, attachment);
  };
  const cloudHydratedUidRef = useRef<string | null>(null);
  const settingsHydratedUidRef = useRef<string | null>(null);
  const activeApiKeysUidRef = useRef<string | null>(auth.currentUser?.uid || null);
  const apiKeysHydratedUidRef = useRef<string | null>(null);
  const apiKeysHydrationPromiseRef = useRef<Promise<void> | null>(null);
  const pendingApiKeyDraftRef = useRef<GeminiKeysPool | null>(null);
  const isApplyingCloudSettingsRef = useRef<boolean>(false);

  const refreshCloudApiKeysForModal = (activeUid: string) => {
    const fetchStartRevision = localApiKeysRevisionRef.current;
    setIsLoadingApiKeys(true);
    setApiKeysFetchError(null);
    void fetchUserApiKeysFromCloud(activeUid)
      .then((cloudKeys) => {
        if ((auth.currentUser?.uid || activeApiKeysUidRef.current) !== activeUid) return;
        apiKeysHydratedUidRef.current = activeUid;
        setApiKeysFetchError(null);
        if (
          cloudKeys &&
          localApiKeysRevisionRef.current === fetchStartRevision &&
          !hasPendingApiKeysSync(activeUid)
        ) {
          lastAppliedApiKeysSigRef.current = JSON.stringify(cloudKeys);
          setGeminiKeysPool(cloudKeys);
          setKeysPool(cloudKeys);
        }
      })
      .catch((err) => {
        console.warn('Cloud API keys fetch warning:', err);
        if ((auth.currentUser?.uid || activeApiKeysUidRef.current) === activeUid) {
          setApiKeysFetchError(
            'Ntibishoboye gukura API Keys zo muri konti yawe muri Firestore. Genzura internet maze ukande "Ongera ufungure Keys".'
          );
        }
      })
      .finally(() => {
        setIsLoadingApiKeys(false);
      });
  };

  const openApiKeyModal = (fromStep: ModalStepId | null) => {
    if (apiKeyModalCloseTimerRef.current !== null) {
      window.clearTimeout(apiKeyModalCloseTimerRef.current);
      apiKeyModalCloseTimerRef.current = null;
    }
    setApiKeyPasteFeedback(null);
    setSavedApiKeyStatus(null);
    setApiKeysFetchError(null);
    setShowMoreApiKeys(false);
    const activeUid = auth.currentUser?.uid || authUid;
    if (!activeUid) {
      if (pendingApiKeyDraftRef.current && hasAnyApiKeys(pendingApiKeyDraftRef.current)) {
        setKeysPool(pendingApiKeyDraftRef.current);
      } else {
        clearAllGeminiApiKeys();
        setKeysPool({ ...EMPTY_KEYS_POOL });
      }
      navigateModalStep(fromStep, 'apiKey');
      void auth.authStateReady().then(() => {
        const readyUid = auth.currentUser?.uid;
        if (readyUid && showApiKeyModalRef.current && apiKeysHydratedUidRef.current !== readyUid) {
          refreshCloudApiKeysForModal(readyUid);
        }
      }).catch(() => undefined);
      return;
    }

    setKeysPool(getGeminiKeysPool());
    navigateModalStep(fromStep, 'apiKey');
    if (apiKeysHydratedUidRef.current !== activeUid || !hasAnyApiKeys(getGeminiKeysPool())) {
      refreshCloudApiKeysForModal(activeUid);
    }
  };
  const userNameRef = useRef(userName);
  userNameRef.current = userName;
  const customInstructionsRef = useRef(customInstructions);
  customInstructionsRef.current = customInstructions;
  const newsCustomInstructionsRef = useRef(newsCustomInstructions);
  newsCustomInstructionsRef.current = newsCustomInstructions;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const selectedModelRef = useRef<SelectedModelId>(selectedModel);
  selectedModelRef.current = selectedModel;
  const agentPermissionsRef = useRef(agentPermissions);
  agentPermissionsRef.current = agentPermissions;
  const newsEnabledRef = useRef(newsEnabled);
  newsEnabledRef.current = newsEnabled;
  const aiMemoryEnabledRef = useRef(aiMemoryEnabled);
  aiMemoryEnabledRef.current = aiMemoryEnabled;
  const advancedAiSettingsRef = useRef<AdvancedAiSettings>(advancedAiSettings);
  advancedAiSettingsRef.current = advancedAiSettings;
  const appearanceSettingsRef = useRef<AppearanceSettings>(appearanceSettings);
  appearanceSettingsRef.current = appearanceSettings;
  const forexSettingsRef = useRef<ForexMonitorSettings>(forexSettings);
  forexSettingsRef.current = forexSettings;
  const mt5AgentConfigRef = useRef<Mt5AgentCloudConfig | undefined>(mt5AgentConfig);
  mt5AgentConfigRef.current = mt5AgentConfig;
  const showSettingsModalRef = useRef(showSettingsModal);
  showSettingsModalRef.current = showSettingsModal;
  const showAppearanceModalRef = useRef(showAppearanceModal);
  showAppearanceModalRef.current = showAppearanceModal;
  const showCustomInstructionsModalRef = useRef(showCustomInstructionsModal);
  showCustomInstructionsModalRef.current = showCustomInstructionsModal;
  const showNewsInstructionsModalRef = useRef(showNewsInstructionsModal);
  showNewsInstructionsModalRef.current = showNewsInstructionsModal;
  const showAiMemoryModalRef = useRef(showAiMemoryModal);
  showAiMemoryModalRef.current = showAiMemoryModal;
  const showApiKeyModalRef = useRef(showApiKeyModal);
  showApiKeyModalRef.current = showApiKeyModal;
  const memoryActiveTabRef = useRef(memoryActiveTab);
  memoryActiveTabRef.current = memoryActiveTab;
  const isGeneratingRef = useRef(isAnyChatGenerating);
  isGeneratingRef.current = isAnyChatGenerating || generatingChatIdsRef.current.size > 0;
  const lastCloudSettingApplyTimerRef = useRef<number | null>(null);
  const appearanceCloudSaveTimerRef = useRef<number | null>(null);
  const lastAppliedSettingsSigRef = useRef<string | null>(null);
  const lastAppliedApiKeysSigRef = useRef<string | null>(null);
  const localSettingsRevisionRef = useRef<number>(0);
  const syncedSettingsRevisionRef = useRef<number>(0);
  const hasLocalAppearanceOverrideRef = useRef<boolean>(false);
  const hasLocalThemeOverrideRef = useRef<boolean>(false);
  const isHydratingSettingsForUidRef = useRef<string | null>(null);

  const applyCloudSettingsToApp = (
    uid: string,
    cloudSettings: UserCloudSettings,
    options?: {
      syncDraftInputs?: boolean;
      preserveLocalAppearance?: boolean;
      preserveLocalTheme?: boolean;
      ignorePendingGuard?: boolean;
    }
  ) => {
    if (!options?.ignorePendingGuard && hasPendingSettingsSync(uid)) {
      return;
    }
    const syncDrafts = options?.syncDraftInputs === true;
    const preserveLocalAppearance = options?.preserveLocalAppearance === true;
    const preserveLocalTheme =
      options?.preserveLocalTheme !== undefined
        ? options.preserveLocalTheme
        : hasLocalThemeOverrideRef.current;
    const prevMemoryEnabled = aiMemoryEnabledRef.current;
    const incomingSig = JSON.stringify(cloudSettings);
    if (
      !syncDrafts &&
      !preserveLocalAppearance &&
      !preserveLocalTheme &&
      lastAppliedSettingsSigRef.current === incomingSig &&
      settingsHydratedUidRef.current === uid
    ) {
      return;
    }
    lastAppliedSettingsSigRef.current = incomingSig;

    if (lastCloudSettingApplyTimerRef.current !== null) {
      window.clearTimeout(lastCloudSettingApplyTimerRef.current);
      lastCloudSettingApplyTimerRef.current = null;
    }

    isApplyingCloudSettingsRef.current = true;
    try {
      if (cloudSettings.displayName) {
        localStorage.setItem('kevin_user_name', cloudSettings.displayName);
        localStorage.setItem('kevin_ai_user_name', cloudSettings.displayName);
        userNameRef.current = cloudSettings.displayName;
        setUserName(cloudSettings.displayName);
        if (syncDrafts || !showSettingsModalRef.current) {
          setTempUserName(cloudSettings.displayName);
        }
        setSavedAccounts((prev) => {
          const found = prev.find((acct) => acct.uid === uid);
          if (!found || found.displayName === cloudSettings.displayName) return prev;
          return upsertSavedDeviceAccount({
            ...found,
            displayName: cloudSettings.displayName,
          });
        });
      }

      if (cloudSettings.customInstructions) {
        localStorage.setItem('kevin_custom_instructions', cloudSettings.customInstructions);
        localStorage.setItem('kevin_ai_custom_instructions', cloudSettings.customInstructions);
      } else {
        localStorage.removeItem('kevin_custom_instructions');
        localStorage.removeItem('kevin_ai_custom_instructions');
      }
      customInstructionsRef.current = cloudSettings.customInstructions;
      setCustomInstructions(cloudSettings.customInstructions);
      if (syncDrafts || !showCustomInstructionsModalRef.current) {
        setTempCustomInstructions(cloudSettings.customInstructions);
      }

      const savedNews = saveNewsCustomInstructions(cloudSettings.newsCustomInstructions);
      newsCustomInstructionsRef.current = savedNews;
      setNewsCustomInstructions(savedNews);
      if (syncDrafts || !showNewsInstructionsModalRef.current) {
        setTempNewsCustomInstructions(savedNews);
      }

      if (!preserveLocalTheme) {
        themeRef.current = cloudSettings.theme;
        setTheme(cloudSettings.theme);
        localStorage.setItem('kevin_ai_theme', cloudSettings.theme);
        localStorage.setItem(THEME_LIGHT_DEFAULT_MIGRATION_KEY, 'true');
      }

      selectedModelRef.current = cloudSettings.selectedModel;
      setSelectedModel(cloudSettings.selectedModel);
      localStorage.setItem('kevin_ai_selected_model', cloudSettings.selectedModel);

      const restoredPerms: AgentPermissions = {
        autoSend: cloudSettings.autoSend,
        autoCall: cloudSettings.autoCall,
        autoPlayYouTube: cloudSettings.autoPlayYouTube,
        whatsappAutoReply: cloudSettings.whatsappAutoReply,
        whatsappAutoReplyPausedUntil: cloudSettings.whatsappAutoReplyPausedUntil,
        whatsappReplyStyle: cloudSettings.whatsappReplyStyle,
      };
      agentPermissionsRef.current = restoredPerms;
      setAgentPermissions(restoredPerms);
      saveAgentPermissions(restoredPerms);
      setNativeAgentStatus(getNativeAgentStatus());

      saveFavorites(
        {
          matches: cloudSettings.favoriteMatches,
          teams: cloudSettings.favoriteTeams,
          leagues: cloudSettings.favoriteLeagues,
        },
        { silent: true }
      );

      const restoredNewsEnabled = cloudSettings.newsEnabled === true;
      newsEnabledRef.current = restoredNewsEnabled;
      setNewsEnabled(restoredNewsEnabled);
      setDailyNewsEnabledLocal(restoredNewsEnabled);
      if (!restoredNewsEnabled) {
        setActiveNewsPopup(null);
      }

      const restoredMemoryEnabled = cloudSettings.aiMemoryEnabled === true;
      aiMemoryEnabledRef.current = restoredMemoryEnabled;
      setAiMemoryEnabled(restoredMemoryEnabled);
      setAiMemoryEnabledLocal(restoredMemoryEnabled);
      if (!restoredMemoryEnabled) {
        setMemoryAskReply('');
      } else if (!prevMemoryEnabled && showAiMemoryModalRef.current) {
        void loadUserMemoriesForModal(true);
      }

      const restoredAdvanced = saveAdvancedAiSettings({
        fastAnswers: cloudSettings.fastAnswers === true,
        personalizedSuggestions: cloudSettings.personalizedSuggestions !== false,
        webSearchEnabled: cloudSettings.webSearchEnabled !== false,
        voiceAudioOutput: cloudSettings.voiceAudioOutput === true,
        referenceRecordHistory: cloudSettings.referenceRecordHistory !== false,
      });
      advancedAiSettingsRef.current = restoredAdvanced;
      setAdvancedAiSettings(restoredAdvanced);
      if (!restoredAdvanced.voiceAudioOutput) {
        stopReplySpeech();
      }

      const appearanceToApply = preserveLocalAppearance
        ? normalizeAppearanceSettings(appearanceSettingsRef.current)
        : normalizeAppearanceSettings(cloudSettings);
      const restoredAppearance = saveLocalAppearanceSettings(appearanceToApply, uid);
      appearanceSettingsRef.current = restoredAppearance;
      setAppearanceSettings(restoredAppearance);
      if (syncDrafts || !showAppearanceModalRef.current) {
        setUiFontDraft(String(restoredAppearance.uiFontSize));
        setCodeFontDraft(String(restoredAppearance.codeFontSize));
      }

      const restoredForex = saveLocalForexSettings({
        forexMonitorEnabled: false,
        forexIntervalMinutes: clampForexIntervalMinutes(cloudSettings.forexIntervalMinutes),
        forexWatchedPairs: normalizeForexWatchedPairs(cloudSettings.forexWatchedPairs),
        forexLanguage: normalizeForexLanguage(cloudSettings.forexLanguage),
        forexSeenHashes: sanitizeForexSeenHashes([
          ...forexSettingsRef.current.forexSeenHashes,
          ...(cloudSettings.forexSeenHashes || []),
        ]),
      });
      forexSettingsRef.current = restoredForex;
      setForexSettings(restoredForex);
      syncForexConfigToNative(restoredForex);
      setActiveForexPopup(null);

      if (cloudSettings.mt5AgentConfig) {
        const normalizedAgent = normalizeMt5AgentCloudConfig(cloudSettings.mt5AgentConfig);
        if (normalizedAgent) {
          mt5AgentConfigRef.current = normalizedAgent;
          setMt5AgentConfig(normalizedAgent);
        }
      }
    } finally {
      settingsHydratedUidRef.current = uid;
      lastCloudSettingApplyTimerRef.current = window.setTimeout(() => {
        isApplyingCloudSettingsRef.current = false;
        lastCloudSettingApplyTimerRef.current = null;
      }, 250);
    }
  };

  const flushCurrentSettingsToCloud = async (
    overrides?: Partial<{
      displayName: string;
      customInstructions: string;
      newsCustomInstructions: string;
      theme: 'light' | 'dark';
      selectedModel: SelectedModelId;
      permissions: AgentPermissions;
      favorites: FavoritesState;
      aiMemoryEnabled: boolean;
      newsEnabled: boolean;
      fastAnswers: boolean;
      personalizedSuggestions: boolean;
      webSearchEnabled: boolean;
      voiceAudioOutput: boolean;
      referenceRecordHistory: boolean;
      uiFontSize: number;
      codeFontSize: number;
      separateLightDarkModes: boolean;
      appearanceContrast: number;
      accentColor: AppearanceAccentColor;
      customAccentHex: string;
      lightAccentColor: AppearanceAccentColor;
      darkAccentColor: AppearanceAccentColor;
      lightCustomAccentHex: string;
      darkCustomAccentHex: string;
      lightFontStyle: AppearanceFontStyle;
      darkFontStyle: AppearanceFontStyle;
      forexMonitorEnabled: boolean;
      forexIntervalMinutes: number;
      forexWatchedPairs: string[];
      forexLanguage: ForexMonitorLanguage;
      forexSeenHashes: string[];
      mt5AgentConfig: Mt5AgentCloudConfig;
    }>,
    options?: { force?: boolean; mutationRevision?: number; throwOnAuthMissing?: boolean }
  ): Promise<void> => {
    const currentFirebaseUid = auth.currentUser?.uid || '';
    const candidateUid = currentFirebaseUid || authUid || '';
    if (!currentFirebaseUid || (authUid && currentFirebaseUid !== authUid)) {
      if (!options?.throwOnAuthMissing) {
        return;
      }
    }
    if (
      !options?.force &&
      !options?.throwOnAuthMissing &&
      (settingsHydratedUidRef.current !== candidateUid || isApplyingCloudSettingsRef.current)
    ) {
      return;
    }
    const targetRevision = options?.mutationRevision ?? localSettingsRevisionRef.current;
    await saveUserSettingsToCloud(
      currentFirebaseUid || candidateUid,
      {
        displayName: overrides?.displayName ?? userNameRef.current,
        customInstructions: overrides?.customInstructions ?? customInstructionsRef.current,
        newsCustomInstructions: overrides?.newsCustomInstructions ?? newsCustomInstructionsRef.current,
        theme: overrides?.theme ?? themeRef.current,
        selectedModel: overrides?.selectedModel ?? selectedModelRef.current,
        permissions: overrides?.permissions ?? agentPermissionsRef.current,
        favorites: overrides?.favorites ?? getFavorites(),
        aiMemoryEnabled: overrides?.aiMemoryEnabled ?? aiMemoryEnabledRef.current,
        newsEnabled: overrides?.newsEnabled ?? newsEnabledRef.current,
        fastAnswers: overrides?.fastAnswers ?? advancedAiSettingsRef.current.fastAnswers,
        personalizedSuggestions: overrides?.personalizedSuggestions ?? advancedAiSettingsRef.current.personalizedSuggestions,
        webSearchEnabled: overrides?.webSearchEnabled ?? advancedAiSettingsRef.current.webSearchEnabled,
        voiceAudioOutput: overrides?.voiceAudioOutput ?? advancedAiSettingsRef.current.voiceAudioOutput,
        referenceRecordHistory: overrides?.referenceRecordHistory ?? advancedAiSettingsRef.current.referenceRecordHistory,
        uiFontSize: overrides?.uiFontSize ?? appearanceSettingsRef.current.uiFontSize,
        codeFontSize: overrides?.codeFontSize ?? appearanceSettingsRef.current.codeFontSize,
        separateLightDarkModes: overrides?.separateLightDarkModes ?? appearanceSettingsRef.current.separateLightDarkModes,
        appearanceContrast: overrides?.appearanceContrast ?? appearanceSettingsRef.current.appearanceContrast,
        accentColor: overrides?.accentColor ?? appearanceSettingsRef.current.accentColor,
        customAccentHex: overrides?.customAccentHex ?? appearanceSettingsRef.current.customAccentHex,
        lightAccentColor: overrides?.lightAccentColor ?? appearanceSettingsRef.current.lightAccentColor,
        darkAccentColor: overrides?.darkAccentColor ?? appearanceSettingsRef.current.darkAccentColor,
        lightCustomAccentHex: overrides?.lightCustomAccentHex ?? appearanceSettingsRef.current.lightCustomAccentHex,
        darkCustomAccentHex: overrides?.darkCustomAccentHex ?? appearanceSettingsRef.current.darkCustomAccentHex,
        lightFontStyle: overrides?.lightFontStyle ?? appearanceSettingsRef.current.lightFontStyle,
        darkFontStyle: overrides?.darkFontStyle ?? appearanceSettingsRef.current.darkFontStyle,
        forexMonitorEnabled: false,
        forexIntervalMinutes: overrides?.forexIntervalMinutes ?? forexSettingsRef.current.forexIntervalMinutes,
        forexWatchedPairs: overrides?.forexWatchedPairs ?? forexSettingsRef.current.forexWatchedPairs,
        forexLanguage: overrides?.forexLanguage ?? forexSettingsRef.current.forexLanguage,
        forexSeenHashes: overrides?.forexSeenHashes ?? forexSettingsRef.current.forexSeenHashes,
        ...((overrides?.mt5AgentConfig ?? mt5AgentConfigRef.current)
          ? { mt5AgentConfig: overrides?.mt5AgentConfig ?? mt5AgentConfigRef.current }
          : {}),
      },
      { force: options?.force }
    );
    syncedSettingsRevisionRef.current = Math.max(syncedSettingsRevisionRef.current, targetRevision);
    if (localSettingsRevisionRef.current <= targetRevision) {
      hasLocalAppearanceOverrideRef.current = false;
    }
  };

  const resetAccountEphemeralState = () => {
    localStorage.removeItem('kevin_ai_theme');
    localStorage.removeItem('kevin_ai_chat_history');
    localStorage.removeItem('kevin_ai_chats');
    localStorage.removeItem('kevin_current_session_id');
    localStorage.removeItem('kevin_custom_instructions');
    localStorage.removeItem('kevin_ai_custom_instructions');
    localStorage.removeItem('kevin_news_custom_instructions');
    localStorage.removeItem('kevin_ai_news_custom_instructions');
    localStorage.removeItem('kevin_ai_selected_model');
    localStorage.removeItem('kevin_ai_agent_permissions');
    localStorage.removeItem('izi_ai_football_favorites_v2');
    localStorage.removeItem(AI_MEMORY_ENABLED_STORAGE_KEY);
    localStorage.removeItem(NEWS_ENABLED_STORAGE_KEY);
    localStorage.removeItem(ADVANCED_AI_SETTINGS_STORAGE_KEY);
    localStorage.removeItem(APPEARANCE_SETTINGS_STORAGE_KEY);
    localStorage.removeItem(FOREX_SETTINGS_STORAGE_KEY);
    localStorage.removeItem(FOREX_SEEN_HASHES_STORAGE_KEY);
    localStorage.removeItem(FOREX_UNREAD_COUNT_STORAGE_KEY);
    localStorage.removeItem(FOREX_LAST_CHECK_STORAGE_KEY);

    activeApiKeysUidRef.current = null;
    apiKeysHydratedUidRef.current = null;
    apiKeysHydrationPromiseRef.current = null;
    pendingApiKeyDraftRef.current = null;
    localApiKeysRevisionRef.current = 0;
    setApiKeysFetchError(null);
    if (apiKeyModalCloseTimerRef.current !== null) {
      window.clearTimeout(apiKeyModalCloseTimerRef.current);
      apiKeyModalCloseTimerRef.current = null;
    }
    cloudHydratedUidRef.current = null;
    settingsHydratedUidRef.current = null;
    isHydratingSettingsForUidRef.current = null;
    lastAppliedSettingsSigRef.current = null;
    lastAppliedApiKeysSigRef.current = null;
    hasLocalAppearanceOverrideRef.current = false;
    hasLocalThemeOverrideRef.current = false;
    if (lastCloudSettingApplyTimerRef.current !== null) {
      window.clearTimeout(lastCloudSettingApplyTimerRef.current);
      lastCloudSettingApplyTimerRef.current = null;
    }
    if (appearanceCloudSaveTimerRef.current !== null) {
      window.clearTimeout(appearanceCloudSaveTimerRef.current);
      appearanceCloudSaveTimerRef.current = null;
    }
    isApplyingCloudSettingsRef.current = false;
    purgeLegacyLocalStorageApiKeys();
    clearAllGeminiApiKeys();
    setKeysPool({ ...EMPTY_KEYS_POOL });
    resetCloudSyncCache();
    resetLibraryServiceCache();
    if (chatSyncTimerRef.current !== null) {
      window.clearTimeout(chatSyncTimerRef.current);
      chatSyncTimerRef.current = null;
    }
    isClearingChatsRef.current = false;
    setIsClearingChats(false);
    setChatTrashItems([]);
    setShowChatTrashModal(false);
    setShowEmptyTrashConfirm(false);
    setShowGoogleDriveModal(false);
    setLibraryItems([]);
    setHasMoreLibraryItems(false);
    setIsLoadingMoreLibrary(false);
    libraryNextCursorRef.current = null;
    hasLoadedExtraLibraryPagesRef.current = false;
    googleCloudLibrary.resetCloudSession();

    themeRef.current = 'light';
    setTheme('light');

    customInstructionsRef.current = '';
    setCustomInstructions('');
    setTempCustomInstructions('');

    newsCustomInstructionsRef.current = '';
    setNewsCustomInstructions('');
    setTempNewsCustomInstructions('');

    newsEnabledRef.current = false;
    setNewsEnabled(false);
    setDailyNewsEnabledLocal(false);

    aiMemoryEnabledRef.current = false;
    setAiMemoryEnabled(false);
    setSavedMemoriesList([]);
    setMemorySummaryText('');
    setMemoryAskReply('');
    setMemoryAskInput('');

    const resetAdvanced: AdvancedAiSettings = { ...DEFAULT_ADVANCED_AI_SETTINGS };
    advancedAiSettingsRef.current = resetAdvanced;
    setAdvancedAiSettings(resetAdvanced);
    stopReplySpeech();

    const resetAppearance: AppearanceSettings = { ...DEFAULT_APPEARANCE_SETTINGS };
    appearanceSettingsRef.current = resetAppearance;
    setAppearanceSettings(resetAppearance);
    setShowAppearanceModal(false);

    const resetForex: ForexMonitorSettings = { ...DEFAULT_FOREX_MONITOR_SETTINGS };
    forexSettingsRef.current = resetForex;
    setForexSettings(resetForex);
    setForexUnreadCount(0);
    setLastForexCheckedAtMs(0);
    setShowForexSettingsModal(false);

    mt5AgentConfigRef.current = undefined;
    setMt5AgentConfig(undefined);

    selectedModelRef.current = 'Kevin pro';
    setSelectedModel('Kevin pro');

    const cleanPerms: AgentPermissions = { ...DEFAULT_RESET_AGENT_PERMISSIONS };
    agentPermissionsRef.current = cleanPerms;
    setAgentPermissions(cleanPerms);
    saveAgentPermissions(cleanPerms);
    setNativeAgentStatus(getNativeAgentStatus());

    clearStoredWhatsAppChats();
    clearAgentOutbox();
    setAgentOutbox([]);

    saveFavorites({ matches: [], teams: [], leagues: [] }, { silent: true });

    const freshId = Date.now();
    const freshSession: ChatSession = {
      id: freshId,
      title: 'New Chat',
      messages: [],
      timestamp: freshId,
    };
    setSessions([freshSession]);
    setCurrentSessionId(freshId);
    setMessages([]);
    setActiveNewsPopup(null);
    setActiveForexPopup(null);
    setActiveFootballPopup(null);
    setFocusedLiveScoreMatchId(null);
  };

  useEffect(() => {
    let active = true;

    const hydrateForUser = async (uid: string) => {
      try {
        const previousMigratedUid = localStorage.getItem('kevin_cloud_migrated_uid');
        const lastKnownUid = localStorage.getItem(LAST_AUTHENTICATED_UID_KEY) || previousMigratedUid;
        const alreadyMigratedSameUser = previousMigratedUid === uid;
        const isSwitchingAccounts = Boolean(lastKnownUid && lastKnownUid !== uid);
        const hadLocalAccountName = Boolean(
          localStorage.getItem('kevin_user_name') || localStorage.getItem('kevin_ai_user_name')
        );

        const startSettingsRevision = localSettingsRevisionRef.current;
        const startApiKeysRevision = localApiKeysRevisionRef.current;

        isHydratingSettingsForUidRef.current = uid;
        const settingsPromise = fetchUserSettingsFromCloud(uid).finally(() => {
          if (isHydratingSettingsForUidRef.current === uid) {
            isHydratingSettingsForUidRef.current = null;
          }
        });
        const chatsPromise = fetchUserChatsFromCloud(uid);
        const apiKeysPromise = fetchUserApiKeysFromCloud(uid).then((cloudApiKeys) => {
          if (
            active &&
            auth.currentUser?.uid === uid &&
            localApiKeysRevisionRef.current === startApiKeysRevision &&
            !hasPendingApiKeysSync(uid)
          ) {
            if (cloudApiKeys && hasAnyApiKeys(cloudApiKeys)) {
              lastAppliedApiKeysSigRef.current = JSON.stringify(cloudApiKeys);
              setGeminiKeysPool(cloudApiKeys);
              setKeysPool(cloudApiKeys);
            }
            apiKeysHydratedUidRef.current = uid;
          }
          return cloudApiKeys;
        });

        const [settingsResult, chatsResult, apiKeysResult] = await Promise.allSettled([
          settingsPromise,
          chatsPromise,
          apiKeysPromise,
        ]);

        if (!active || auth.currentUser?.uid !== uid) return;

        // 1. Restore User Settings / Preferences from Firestore (or seed on first login)
        if (settingsResult.status === 'fulfilled') {
          const cloudSettings = settingsResult.value;
          const hadPendingLocalEdit =
            localSettingsRevisionRef.current > startSettingsRevision ||
            hasLocalAppearanceOverrideRef.current ||
            hasLocalThemeOverrideRef.current ||
            hasPendingSettingsSync(uid);

          if (cloudSettings) {
            const shouldPreserveTheme = hasLocalThemeOverrideRef.current;
            applyCloudSettingsToApp(uid, cloudSettings, {
              syncDraftInputs: true,
              preserveLocalAppearance: hadPendingLocalEdit,
              preserveLocalTheme: shouldPreserveTheme,
              ignorePendingGuard: true,
            });
            if (shouldPreserveTheme) {
              const rev = localSettingsRevisionRef.current;
              void saveUserThemeToCloud(uid, themeRef.current, {
                displayName: userNameRef.current || auth.currentUser?.displayName || '',
                customInstructions: customInstructionsRef.current,
                newsCustomInstructions: newsCustomInstructionsRef.current,
                selectedModel: selectedModelRef.current,
                permissions: agentPermissionsRef.current,
                favorites: getFavorites(),
                aiMemoryEnabled: aiMemoryEnabledRef.current,
                newsEnabled: newsEnabledRef.current,
                ...advancedAiSettingsRef.current,
                ...appearanceSettingsRef.current,
                ...forexSettingsRef.current,
                ...(mt5AgentConfigRef.current ? { mt5AgentConfig: mt5AgentConfigRef.current } : {}),
              })
                .then(() => {
                  if (localSettingsRevisionRef.current <= rev) {
                    hasLocalThemeOverrideRef.current = false;
                  }
                })
                .catch((err) => {
                  console.error('[Theme Sync] Pending local theme flush failed:', {
                    uid,
                    theme: themeRef.current,
                    error: err instanceof Error ? err.message : String(err),
                  });
                });
            }
            if (hadPendingLocalEdit && hasLocalAppearanceOverrideRef.current) {
              void flushCurrentSettingsToCloud(appearanceSettingsRef.current, {
                force: true,
                mutationRevision: localSettingsRevisionRef.current,
              }).catch((err) => {
                console.warn('Pending local appearance flush warning:', err);
              });
            } else if (!hadPendingLocalEdit) {
              hasLocalAppearanceOverrideRef.current = false;
              hasLocalThemeOverrideRef.current = false;
            }
          } else {
            settingsHydratedUidRef.current = uid;
            if ((isSwitchingAccounts || !hadLocalAccountName) && !hadPendingLocalEdit) {
              isApplyingCloudSettingsRef.current = true;
              try {
                const defaultName = auth.currentUser?.displayName || userNameRef.current || '';
                if (defaultName) {
                  localStorage.setItem('kevin_user_name', defaultName);
                  localStorage.setItem('kevin_ai_user_name', defaultName);
                  setUserName(defaultName);
                  setTempUserName(defaultName);
                }
                localStorage.removeItem('kevin_custom_instructions');
                localStorage.removeItem('kevin_ai_custom_instructions');
                customInstructionsRef.current = '';
                setCustomInstructions('');
                setTempCustomInstructions('');

                const clearedNews = saveNewsCustomInstructions('');
                newsCustomInstructionsRef.current = clearedNews;
                setNewsCustomInstructions(clearedNews);
                setTempNewsCustomInstructions(clearedNews);

                themeRef.current = 'light';
                setTheme('light');
                localStorage.setItem('kevin_ai_theme', 'light');
                selectedModelRef.current = 'Kevin pro';
                setSelectedModel('Kevin pro');
                localStorage.setItem('kevin_ai_selected_model', 'Kevin pro');

                newsEnabledRef.current = false;
                setNewsEnabled(false);
                setDailyNewsEnabledLocal(false);

                aiMemoryEnabledRef.current = false;
                setAiMemoryEnabled(false);
                setAiMemoryEnabledLocal(false);

                const defaultPerms: AgentPermissions = { ...DEFAULT_RESET_AGENT_PERMISSIONS };
                agentPermissionsRef.current = defaultPerms;
                setAgentPermissions(defaultPerms);
                saveAgentPermissions(defaultPerms);
                setNativeAgentStatus(getNativeAgentStatus());
                saveFavorites({ matches: [], teams: [], leagues: [] }, { silent: true });

                const defaultAdvanced = saveAdvancedAiSettings({ ...DEFAULT_ADVANCED_AI_SETTINGS });
                advancedAiSettingsRef.current = defaultAdvanced;
                setAdvancedAiSettings(defaultAdvanced);

                const cachedAccountAppearance = loadLocalAppearanceSettings(uid);
                const defaultAppearance = saveLocalAppearanceSettings(cachedAccountAppearance, uid);
                appearanceSettingsRef.current = defaultAppearance;
                setAppearanceSettings(defaultAppearance);

                const defaultForex = saveLocalForexSettings({ ...DEFAULT_FOREX_MONITOR_SETTINGS });
                forexSettingsRef.current = defaultForex;
                setForexSettings(defaultForex);

                void saveUserSettingsToCloud(uid, {
                  displayName: defaultName,
                  customInstructions: '',
                  newsCustomInstructions: '',
                  theme: 'light',
                  selectedModel: 'Kevin pro',
                  permissions: defaultPerms,
                  favorites: { matches: [], teams: [], leagues: [] },
                  aiMemoryEnabled: false,
                  newsEnabled: false,
                  ...defaultAdvanced,
                  ...defaultAppearance,
                  ...defaultForex,
                }).catch((err) => {
                  console.warn('Initial switched cloud settings save warning:', err);
                });
              } finally {
                window.setTimeout(() => {
                  isApplyingCloudSettingsRef.current = false;
                }, 200);
              }
            } else {
              void saveUserSettingsToCloud(uid, {
                displayName: userNameRef.current || auth.currentUser?.displayName || '',
                customInstructions: customInstructionsRef.current,
                newsCustomInstructions: newsCustomInstructionsRef.current,
                theme: themeRef.current,
                selectedModel: selectedModelRef.current,
                permissions: agentPermissionsRef.current,
                favorites: getFavorites(),
                aiMemoryEnabled: aiMemoryEnabledRef.current,
                newsEnabled: newsEnabledRef.current,
                ...advancedAiSettingsRef.current,
                ...appearanceSettingsRef.current,
                ...forexSettingsRef.current,
                ...(mt5AgentConfigRef.current ? { mt5AgentConfig: mt5AgentConfigRef.current } : {}),
              }).then(() => {
                if (localSettingsRevisionRef.current <= startSettingsRevision) {
                  hasLocalAppearanceOverrideRef.current = false;
                }
              }).catch((err) => {
                console.warn('Initial cloud settings save warning:', err);
              });
            }
          }
        } else {
          // Do not mark settingsHydratedUidRef when boot cloud fetch failed so auto-sync cannot overwrite Firestore with defaults.
          console.error('[Theme/Settings Sync] Boot fetchUserSettingsFromCloud failed:', {
            uid,
            error: settingsResult.reason instanceof Error ? settingsResult.reason.message : String(settingsResult.reason),
          });
          if (!hasLocalAppearanceOverrideRef.current) {
            const perUidKey = getAppearanceStorageKeyForUid(uid);
            const rawPerUid = perUidKey ? localStorage.getItem(perUidKey) : null;
            if (rawPerUid) {
              try {
                const cachedAccountAppearance = normalizeAppearanceSettings(
                  JSON.parse(rawPerUid) as Partial<AppearanceSettings>
                );
                appearanceSettingsRef.current = cachedAccountAppearance;
                setAppearanceSettings(cachedAccountAppearance);
                setUiFontDraft(String(cachedAccountAppearance.uiFontSize));
                setCodeFontDraft(String(cachedAccountAppearance.codeFontSize));
              } catch {}
            }
          }
        }

        // 1b. Restore Per-User Gemini API Keys Pool exclusively from Firestore Account (never keep in localStorage)
        const legacyLocalKeys = consumeLegacyLocalStorageApiKeys();
        const pendingDraftKeys = pendingApiKeyDraftRef.current;
        const userModifiedApiKeysDuringHydration =
          localApiKeysRevisionRef.current > startApiKeysRevision || hasPendingApiKeysSync(uid);

        if (!userModifiedApiKeysDuringHydration) {
          if (apiKeysResult.status === 'fulfilled') {
            const cloudApiKeys = apiKeysResult.value;
            if (cloudApiKeys && hasAnyApiKeys(cloudApiKeys)) {
              lastAppliedApiKeysSigRef.current = JSON.stringify(cloudApiKeys);
              setGeminiKeysPool(cloudApiKeys);
              setKeysPool(cloudApiKeys);
              pendingApiKeyDraftRef.current = null;
              apiKeysHydratedUidRef.current = uid;
            } else if (pendingDraftKeys && hasAnyApiKeys(pendingDraftKeys)) {
              setGeminiKeysPool(pendingDraftKeys);
              setKeysPool(pendingDraftKeys);
              apiKeysHydratedUidRef.current = uid;
              void saveUserApiKeysToCloud(uid, pendingDraftKeys, { force: true })
                .then(() => {
                  pendingApiKeyDraftRef.current = null;
                  lastAppliedApiKeysSigRef.current = JSON.stringify(pendingDraftKeys);
                })
                .catch((err) => {
                  console.warn('Pending draft API keys cloud save warning:', err);
                });
            } else if (!isSwitchingAccounts && hasAnyApiKeys(legacyLocalKeys)) {
              setGeminiKeysPool(legacyLocalKeys);
              setKeysPool(legacyLocalKeys);
              pendingApiKeyDraftRef.current = null;
              apiKeysHydratedUidRef.current = uid;
              void saveUserApiKeysToCloud(uid, legacyLocalKeys, { force: true })
                .then(() => {
                  lastAppliedApiKeysSigRef.current = JSON.stringify(legacyLocalKeys);
                })
                .catch((err) => {
                  console.warn('Initial cloud API keys migration warning:', err);
                });
            } else if (cloudApiKeys) {
              lastAppliedApiKeysSigRef.current = JSON.stringify(cloudApiKeys);
              setGeminiKeysPool(cloudApiKeys);
              setKeysPool(cloudApiKeys);
              pendingApiKeyDraftRef.current = null;
              apiKeysHydratedUidRef.current = uid;
            } else {
              clearAllGeminiApiKeys();
              if (!showApiKeyModalRef.current) {
                setKeysPool({ ...EMPTY_KEYS_POOL });
              }
              pendingApiKeyDraftRef.current = null;
              apiKeysHydratedUidRef.current = uid;
            }
          } else if (pendingDraftKeys && hasAnyApiKeys(pendingDraftKeys)) {
            setGeminiKeysPool(pendingDraftKeys);
            setKeysPool(pendingDraftKeys);
            void saveUserApiKeysToCloud(uid, pendingDraftKeys, { force: true })
              .then(() => {
                pendingApiKeyDraftRef.current = null;
                lastAppliedApiKeysSigRef.current = JSON.stringify(pendingDraftKeys);
                apiKeysHydratedUidRef.current = uid;
              })
              .catch((err) => {
                console.warn('Pending draft API keys cloud save warning:', err);
              });
          }
        }

        // 2. Restore Cloud Chat History for this exact userId (preserving pending/unflushed messages & generated documents)
        if (chatsResult.status === 'fulfilled') {
          const cloudChats = chatsResult.value as ChatSession[];
          const currentLocal = isSwitchingAccounts ? [] : latestSessionsRef.current;
          const includeUnsynced =
            !alreadyMigratedSameUser && hadLocalAccountName && !isSwitchingAccounts;

          const { mergedSessions: rawMerged, hasPendingLocalChanges } =
            mergeCloudAndLocalChatSessions(uid, cloudChats, currentLocal, {
              includeUnsyncedLocalSessions: includeUnsynced,
            });

          let mergedSessions: ChatSession[] = rawMerged as ChatSession[];
          if (mergedSessions.length === 0) {
            const existingEmpty = currentLocal.find((s) => !isSystemChannelSession(s) && s.messages.length === 0);
            mergedSessions = [
              existingEmpty || {
                id: Date.now(),
                title: 'New Chat',
                messages: [],
                timestamp: Date.now(),
              },
            ];
          }

          cloudHydratedUidRef.current = uid;
          localStorage.setItem('kevin_cloud_migrated_uid', uid);

          latestSessionsRef.current = mergedSessions;
          setSessions(mergedSessions);
          saveChatHistory(mergedSessions);

          const savedId = Number(localStorage.getItem('kevin_current_session_id') || 0);
          const targetSession =
            mergedSessions.find((s) => s.id === savedId) ||
            mergedSessions.find((s) => !isSystemChannelSession(s)) ||
            mergedSessions[0];
          if (targetSession) {
            setCurrentSessionId(targetSession.id);
            setMessages(targetSession.messages);
            if (targetSession.messagesLoaded === false) {
              void ensureChatMessagesLoaded(targetSession.id, {
                remoteTimestamp: targetSession.timestamp,
              });
            }
          }

          if (hasPendingLocalChanges) {
            void syncChatSessionsToCloud(uid, mergedSessions).catch((err) => {
              console.warn('Cloud catch-up chat migration warning:', err);
            });
          }

          // 3. Hydrate single paginated page of per-user Library metadata (no duplicate boot onSnapshot)
          setIsLoadingLibrary(true);
          void fetchUserLibraryMetadataPage(uid, { pageSize: 30 })
            .then((page) => {
              if (!active || auth.currentUser?.uid !== uid) return;
              hasLoadedExtraLibraryPagesRef.current = false;
              libraryNextCursorRef.current = page.nextCursor;
              setHasMoreLibraryItems(page.hasMore);
              setLibraryItems(page.items);
              const loadedOnlySessions = mergedSessions.filter(
                (s) => s.messagesLoaded !== false && s.messages.length > 0
              );
              if (loadedOnlySessions.length > 0) {
                return backfillLibraryFromChatSessions(uid, loadedOnlySessions);
              }
            })
            .catch((err) => {
              console.warn('Library hydration warning:', err);
            })
            .finally(() => {
              if (active) setIsLoadingLibrary(false);
            });
          // Note: Chat Trash is intentionally lazy-loaded ONLY when the user opens the Trash modal.
        }

        if (active && auth.currentUser?.uid === uid) {
          localStorage.setItem('kevin_cloud_migrated_uid', uid);
          localStorage.setItem(LAST_AUTHENTICATED_UID_KEY, uid);
        }
      } catch (err) {
        console.warn('Cloud hydration warning:', err);
      }
    };

    const unsubscribeAuth = onAuthStateChanged(auth, (firebaseUser) => {
      if (!active) return;
      if (firebaseUser?.uid) {
        const previousUid =
          activeApiKeysUidRef.current || localStorage.getItem(LAST_AUTHENTICATED_UID_KEY);
        if (previousUid && previousUid !== firebaseUser.uid) {
          resetAccountEphemeralState();
        }
        activeApiKeysUidRef.current = firebaseUser.uid;
        setAuthUid(firebaseUser.uid);
        const providerIds = (firebaseUser.providerData || []).map((p) => p.providerId);
        const inferredMethod: AuthAccountMethod = providerIds.includes('google.com')
          ? 'google'
          : firebaseUser.email?.startsWith('phone.') && firebaseUser.email?.endsWith('@iziai.app')
            ? 'phone'
            : 'email';
        const storedLabel = localStorage.getItem('kevin_user_account') || '';
        const storedName = localStorage.getItem('kevin_user_name') || localStorage.getItem('kevin_ai_user_name') || '';
        const inferredIdentifier =
          inferredMethod === 'phone'
            ? (storedLabel.startsWith('+')
                ? storedLabel
                : `+${(firebaseUser.email || '').replace(/^phone\./, '').replace(/@iziai\.app$/, '')}`)
            : firebaseUser.email || storedLabel || firebaseUser.displayName || 'Umukoresha';
        const inferredName = firebaseUser.displayName || storedName || inferredIdentifier;
        setSavedAccounts(
          upsertSavedDeviceAccount({
            uid: firebaseUser.uid,
            displayName: inferredName,
            identifier: inferredIdentifier,
            method: inferredMethod,
            photoURL: firebaseUser.photoURL || null,
          })
        );
        const hydrationPromise = hydrateForUser(firebaseUser.uid);
        apiKeysHydrationPromiseRef.current = hydrationPromise;
        void hydrationPromise;
      } else {
        setAuthUid(null);
        if (
          activeApiKeysUidRef.current !== null ||
          cloudHydratedUidRef.current !== null ||
          settingsHydratedUidRef.current !== null ||
          (!localStorage.getItem('kevin_user_name') && !localStorage.getItem('kevin_ai_user_name'))
        ) {
          resetAccountEphemeralState();
        }
      }
    });

    return () => {
      active = false;
      unsubscribeAuth();
    };
  }, []);

  // Real-time multi-device sync across PC, Phone & Browser tabs without logout/login
  useEffect(() => {
    if (!authUid) return;
    let active = true;
    let lastResumeSyncAt = 0;

    const refreshChatsFromCloudQuietly = async () => {
      if (!active || auth.currentUser?.uid !== authUid || isGeneratingRef.current || isClearingChatsRef.current) return;
      if (cloudHydratedUidRef.current !== authUid) return;
      try {
        const cloudChats = (await fetchUserChatsFromCloud(authUid)) as ChatSession[];
        if (!active || auth.currentUser?.uid !== authUid || isGeneratingRef.current || isClearingChatsRef.current) return;

        const prevLocal = latestSessionsRef.current;
        const { mergedSessions: rawMerged, hasPendingLocalChanges } =
          mergeCloudAndLocalChatSessions(authUid, cloudChats, prevLocal);
        let merged = rawMerged as ChatSession[];
        if (merged.length === 0) {
          const freshId = Date.now();
          merged = [{ id: freshId, title: 'New Chat', messages: [], timestamp: freshId }];
        }

        if (hasPendingLocalChanges) {
          void syncChatSessionsToCloud(authUid, merged).catch(() => undefined);
        }

        const buildSig = (list: ChatSession[]) =>
          list
            .map((s) => {
              const msgSig = s.messages
                .map((m) => {
                  const docIds = getMessageGeneratedDocuments(m)
                    .map((d) => d.id)
                    .join(',');
                  return `${m.id}:${m.text.length}:${docIds}`;
                })
                .join(';');
              return `${s.id}:${s.title}:${s.isPinned ? 1 : 0}:${s.messages.length}:${msgSig}`;
            })
            .join('|');

        if (buildSig(merged) === buildSig(prevLocal)) return;

        latestSessionsRef.current = merged;
        setSessions(merged);
        saveChatHistory(merged);

        const activeId = currentSessionIdRef.current;
        const prevActive = prevLocal.find((s) => s.id === activeId);
        const updatedActive =
          merged.find((s) => s.id === activeId) ||
          merged.find((s) => !isSystemChannelSession(s)) ||
          merged[0];
        if (updatedActive) {
          if (updatedActive.id !== activeId) {
            setCurrentSessionId(updatedActive.id);
          }
          setMessages(updatedActive.messages);
          const remoteTsIncreased =
            updatedActive.id === activeId &&
            (updatedActive.timestamp || 0) > (prevActive?.timestamp || 0);
          if (remoteTsIncreased || updatedActive.messagesLoaded === false) {
            void ensureChatMessagesLoaded(updatedActive.id, {
              forceRefresh: remoteTsIncreased,
              remoteTimestamp: updatedActive.timestamp,
            });
          }
        }
      } catch (err) {
        console.warn('Quiet cloud chat refresh warning:', err);
      }
    };

    const applyCloudApiKeysIfChanged = (cloudKeys: GeminiKeysPool) => {
      if (hasPendingApiKeysSync(authUid)) return;
      const nextSig = JSON.stringify(cloudKeys);
      if (lastAppliedApiKeysSigRef.current === nextSig && apiKeysHydratedUidRef.current === authUid) {
        return;
      }
      lastAppliedApiKeysSigRef.current = nextSig;
      setApiKeysFetchError(null);
      setGeminiKeysPool(cloudKeys);
      if (!showApiKeyModalRef.current) {
        setKeysPool(cloudKeys);
      }
      apiKeysHydratedUidRef.current = authUid;
    };

    const unsubSettings = subscribeToUserSettingsInCloud(authUid, (cloudSettings) => {
      if (!active || auth.currentUser?.uid !== authUid) return;
      if (isHydratingSettingsForUidRef.current === authUid) return;
      if (hasPendingSettingsSync(authUid) || hasLocalAppearanceOverrideRef.current || hasLocalThemeOverrideRef.current) return;
      applyCloudSettingsToApp(authUid, cloudSettings, {
        syncDraftInputs: settingsHydratedUidRef.current !== authUid,
      });
    });

    const unsubApiKeys = subscribeToUserApiKeysInCloud(authUid, (cloudKeys) => {
      if (!active || auth.currentUser?.uid !== authUid) return;
      if (hasPendingApiKeysSync(authUid)) return;
      applyCloudApiKeysIfChanged(cloudKeys);
    });



    const unsubChats = subscribeToUserChatsInCloud(authUid, () => {
      void refreshChatsFromCloudQuietly();
    });

    const syncOnResumeOrFocus = () => {
      if (!active || auth.currentUser?.uid !== authUid) return;
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastResumeSyncAt < 4000) return;
      lastResumeSyncAt = now;

      if (hasLocalThemeOverrideRef.current) {
        const rev = localSettingsRevisionRef.current;
        void saveUserThemeToCloud(authUid, themeRef.current, {
          displayName: userNameRef.current || auth.currentUser?.displayName || '',
          customInstructions: customInstructionsRef.current,
          newsCustomInstructions: newsCustomInstructionsRef.current,
          selectedModel: selectedModelRef.current,
          permissions: agentPermissionsRef.current,
          favorites: getFavorites(),
          aiMemoryEnabled: aiMemoryEnabledRef.current,
          newsEnabled: newsEnabledRef.current,
          ...advancedAiSettingsRef.current,
          ...appearanceSettingsRef.current,
          ...forexSettingsRef.current,
          ...(mt5AgentConfigRef.current ? { mt5AgentConfig: mt5AgentConfigRef.current } : {}),
        })
          .then(() => {
            if (localSettingsRevisionRef.current <= rev) {
              hasLocalThemeOverrideRef.current = false;
            }
          })
          .catch((err) => {
            console.error('[Theme Sync] Resume theme flush failed:', {
              uid: authUid,
              theme: themeRef.current,
              error: err instanceof Error ? err.message : String(err),
            });
          });
      }
      if (hasLocalAppearanceOverrideRef.current) {
        void flushCurrentSettingsToCloud(appearanceSettingsRef.current, {
          force: true,
          mutationRevision: localSettingsRevisionRef.current,
        }).catch(() => undefined);
      }

      // Metadata-only quiet refresh (active onSnapshot listeners handle userSettings & userApiKeys)
      void refreshChatsFromCloudQuietly();
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncOnResumeOrFocus();
      }
    };
    window.addEventListener('focus', syncOnResumeOrFocus);
    window.addEventListener('online', syncOnResumeOrFocus);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      unsubSettings();
      unsubApiKeys();
      unsubChats();
      window.removeEventListener('focus', syncOnResumeOrFocus);
      window.removeEventListener('online', syncOnResumeOrFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [authUid]);

  // Lazy Firestore listener for Memories — ONLY active when AI Memory is enabled or the modal is open
  useEffect(() => {
    if (!authUid || (!aiMemoryEnabled && !showAiMemoryModal)) return;
    let active = true;
    const unsub = subscribeToUserMemoriesInCloud(authUid, (items) => {
      if (!active || auth.currentUser?.uid !== authUid) return;
      setSavedMemoriesList(items);
      if (
        showAiMemoryModalRef.current &&
        aiMemoryEnabledRef.current &&
        memoryActiveTabRef.current === 'summary'
      ) {
        if (items.length === 0) {
          setMemorySummaryText('');
        } else {
          void refreshMemorySummaryForItems(items);
        }
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [authUid, aiMemoryEnabled, showAiMemoryModal]);

  // Lazy Firestore listener for Chat Trash — ONLY active while the Trash modal is open
  useEffect(() => {
    if (!authUid || !showChatTrashModal) return;
    let active = true;
    const unsub = subscribeToUserChatTrashInCloud(authUid, (trashItems) => {
      if (!active || auth.currentUser?.uid !== authUid) return;
      setChatTrashItems(trashItems);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [authUid, showChatTrashModal]);

  // Lazy Firestore listener for Library — ONLY active while the Library modal is open
  useEffect(() => {
    if (!authUid || !showLibraryModal) return;
    let active = true;
    const unsub = subscribeToUserLibraryInCloud(authUid, (cloudLibraryItems) => {
      if (!active || auth.currentUser?.uid !== authUid) return;
      if (!hasLoadedExtraLibraryPagesRef.current) {
        setLibraryItems(cloudLibraryItems);
      } else {
        setLibraryItems((prev) => {
          const map = new Map<string, LibraryItem>();
          for (const item of prev) map.set(item.itemId, item);
          for (const item of cloudLibraryItems) map.set(item.itemId, item);
          return Array.from(map.values()).sort(
            (a, b) => (b.updatedAtMs || b.createdAtMs) - (a.updatedAtMs || a.createdAtMs)
          );
        });
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [authUid, showLibraryModal]);

  // Auto-sync finalized chat sessions & messages to Firestore when logged in
  useEffect(() => {
    if (!authUid || cloudHydratedUidRef.current !== authUid || isAnyChatGenerating || isClearingChatsRef.current) return;
    if (chatSyncTimerRef.current !== null) {
      window.clearTimeout(chatSyncTimerRef.current);
    }
    const pendingSnap = getPendingCloudSyncSnapshot(authUid);
    const hasPending = Object.keys(pendingSnap.pendingMessages).length > 0;
    const delayMs = hasPending ? 0 : 350;
    chatSyncTimerRef.current = window.setTimeout(() => {
      chatSyncTimerRef.current = null;
      if (isClearingChatsRef.current) return;
      void syncChatSessionsToCloud(authUid, latestSessionsRef.current).catch((err) => {
        console.warn('Cloud chat sync warning:', err);
      });
    }, delayMs);
    return () => {
      if (chatSyncTimerRef.current !== null) {
        window.clearTimeout(chatSyncTimerRef.current);
        chatSyncTimerRef.current = null;
      }
    };
  }, [sessions, isAnyChatGenerating, authUid]);

  // Flush pending cloud chat & settings sync on pagehide / background
  useEffect(() => {
    const flushCloudState = () => {
      if (
        authUid &&
        cloudHydratedUidRef.current === authUid &&
        auth.currentUser?.uid === authUid &&
        !isClearingChatsRef.current
      ) {
        void syncChatSessionsToCloud(authUid, latestSessionsRef.current).catch(() => undefined);
      }
      if (authUid && hasLocalThemeOverrideRef.current && auth.currentUser?.uid === authUid) {
        void saveUserThemeToCloud(authUid, themeRef.current, {
          displayName: userNameRef.current || auth.currentUser?.displayName || '',
          customInstructions: customInstructionsRef.current,
          newsCustomInstructions: newsCustomInstructionsRef.current,
          selectedModel: selectedModelRef.current,
          permissions: agentPermissionsRef.current,
          favorites: getFavorites(),
          aiMemoryEnabled: aiMemoryEnabledRef.current,
          newsEnabled: newsEnabledRef.current,
          ...advancedAiSettingsRef.current,
          ...appearanceSettingsRef.current,
          ...forexSettingsRef.current,
          ...(mt5AgentConfigRef.current ? { mt5AgentConfig: mt5AgentConfigRef.current } : {}),
        }).catch((err) => {
          console.error('[Theme Sync] Background flush theme save failed:', {
            uid: authUid,
            theme: themeRef.current,
            error: err instanceof Error ? err.message : String(err),
          });
        });
      }
      if (
        authUid &&
        (settingsHydratedUidRef.current === authUid || hasLocalAppearanceOverrideRef.current) &&
        auth.currentUser?.uid === authUid &&
        !isApplyingCloudSettingsRef.current
      ) {
        void flushCurrentSettingsToCloud(
          hasLocalAppearanceOverrideRef.current ? appearanceSettingsRef.current : undefined,
          hasLocalAppearanceOverrideRef.current
            ? { force: true, mutationRevision: localSettingsRevisionRef.current }
            : undefined
        ).catch(() => undefined);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushCloudState();
      }
    };
    window.addEventListener('pagehide', flushCloudState);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushCloudState);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [authUid]);

  // Auto-sync user settings & preferences to Firestore whenever changed
  useEffect(() => {
    if (
      !authUid ||
      settingsHydratedUidRef.current !== authUid ||
      isApplyingCloudSettingsRef.current
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void saveUserSettingsToCloud(authUid, {
        displayName: userName,
        customInstructions,
        newsCustomInstructions,
        theme,
        selectedModel,
        permissions: agentPermissions,
        favorites: getFavorites(),
        aiMemoryEnabled,
        newsEnabled,
        ...advancedAiSettings,
        ...appearanceSettings,
        ...forexSettings,
        ...(mt5AgentConfigRef.current ? { mt5AgentConfig: mt5AgentConfigRef.current } : {}),
      }).catch((err) => {
        console.warn('Cloud settings sync warning:', err);
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    authUid,
    userName,
    customInstructions,
    newsCustomInstructions,
    theme,
    selectedModel,
    agentPermissions,
    aiMemoryEnabled,
    newsEnabled,
    advancedAiSettings,
    appearanceSettings,
    forexSettings,
  ]);

  // Sync live football favorites to Firestore when user favorites teams/matches
  useEffect(() => {
    const handleFavoritesUpdated = (ev: Event) => {
      if (
        !authUid ||
        settingsHydratedUidRef.current !== authUid ||
        isApplyingCloudSettingsRef.current
      ) {
        return;
      }
      const detail = (ev as CustomEvent<FavoritesState>).detail || getFavorites();
      void saveUserSettingsToCloud(authUid, {
        displayName: userNameRef.current,
        customInstructions: customInstructionsRef.current,
        newsCustomInstructions: newsCustomInstructionsRef.current,
        theme: themeRef.current,
        selectedModel: selectedModelRef.current,
        permissions: agentPermissionsRef.current,
        favorites: detail,
        aiMemoryEnabled: aiMemoryEnabledRef.current,
        newsEnabled: newsEnabledRef.current,
        ...advancedAiSettingsRef.current,
        ...appearanceSettingsRef.current,
        ...forexSettingsRef.current,
        ...(mt5AgentConfigRef.current ? { mt5AgentConfig: mt5AgentConfigRef.current } : {}),
      }).catch((err) => {
        console.warn('Cloud favorites sync warning:', err);
      });
    };
    window.addEventListener('iziFootballFavoritesUpdated', handleFavoritesUpdated);
    return () => {
      window.removeEventListener('iziFootballFavoritesUpdated', handleFavoritesUpdated);
    };
  }, [authUid]);

  const updateSessionMessages = (newMessages: Message[], targetSessionId?: number): ChatSession | undefined => {
    const targetId = targetSessionId ?? currentSessionIdRef.current ?? currentSessionId;
    const activeUid = auth.currentUser?.uid || authUid;

    const computeUpdatedSession = (s: ChatSession): ChatSession => {
      if (s.id === targetId) {
        let title = s.title;
        if ((s.title === "New Chat" || s.title === "Ibiganiro bishya") && newMessages.length > 0) {
          const firstUserMsg = newMessages.find(m => m.sender === 'user');
          if (firstUserMsg && firstUserMsg.text.trim()) {
            const clean = firstUserMsg.text.trim().replace(/^[\s#*`\-]+/, '').slice(0, 36);
            title = clean.length > 0 ? clean : "Chat";
          }
        }
        return { ...s, messages: newMessages, title, timestamp: s.timestamp || Date.now() };
      }
      return s;
    };

    const previousSession = latestSessionsRef.current.find((s) => s.id === targetId);
    if (activeUid) {
      const prevById = new Map<string, Message>((previousSession?.messages || []).map((m) => [m.id, m]));
      const nextIdSet = new Set(newMessages.map((m) => m.id));
      const removedIds = Array.from(prevById.keys()).filter((id) => !nextIdSet.has(id));
      if (removedIds.length > 0) {
        unmarkChatMessagesPendingCloudSync(activeUid, targetId, removedIds);
      }
      const changedIds = newMessages
        .filter((m) => {
          const prev = prevById.get(m.id);
          if (!prev) return true;
          const prevDocs = getMessageGeneratedDocuments(prev).map((d) => d.id).join(',');
          const nextDocs = getMessageGeneratedDocuments(m).map((d) => d.id).join(',');
          return prev.text !== m.text || prevDocs !== nextDocs;
        })
        .map((m) => m.id);
      if (changedIds.length > 0) {
        markChatMessagesPendingCloudSync(activeUid, targetId, changedIds);
      }
    }

    const nextSnapshot = latestSessionsRef.current.map(computeUpdatedSession);
    const updatedTarget = nextSnapshot.find((s) => s.id === targetId);
    latestSessionsRef.current = nextSnapshot;
    saveChatHistory(nextSnapshot);

    if (currentSessionIdRef.current === targetId || targetSessionId === undefined) {
      setMessages(newMessages);
    }
    setSessions(prev => prev.map(computeUpdatedSession));
    return updatedTarget;
  };

  const updateMcqQuizState = (messageId: string, nextQuiz: McqQuizSession, targetSessionId?: number) => {
    saveMcqQuizToStorage(messageId, nextQuiz);
    const targetId = targetSessionId ?? currentSessionIdRef.current ?? currentSessionId;
    const applyUpdate = (list: Message[]) =>
      list.map((m) => (m.id === messageId ? { ...m, mcqQuiz: nextQuiz } : m));
    const nextSnapshot = latestSessionsRef.current.map((s) =>
      s.id === targetId ? { ...s, messages: applyUpdate(s.messages) } : s
    );
    latestSessionsRef.current = nextSnapshot;
    saveChatHistory(nextSnapshot);
    if (currentSessionIdRef.current === targetId || targetSessionId === undefined) {
      setMessages((prev) => applyUpdate(prev));
    }
    setSessions((prev) =>
      prev.map((s) => (s.id === targetId ? { ...s, messages: applyUpdate(s.messages) } : s))
    );
  };

  const updateIntakeFormState = (messageId: string, nextForm: IntakeFormSession, targetSessionId?: number) => {
    saveIntakeFormToStorage(messageId, nextForm);
    const targetId = targetSessionId ?? currentSessionIdRef.current ?? currentSessionId;
    const applyUpdate = (list: Message[]) =>
      list.map((m) => (m.id === messageId ? { ...m, intakeForm: nextForm, quickReplies: undefined } : m));
    const nextSnapshot = latestSessionsRef.current.map((s) =>
      s.id === targetId ? { ...s, messages: applyUpdate(s.messages) } : s
    );
    latestSessionsRef.current = nextSnapshot;
    saveChatHistory(nextSnapshot);
    if (currentSessionIdRef.current === targetId || targetSessionId === undefined) {
      setMessages((prev) => applyUpdate(prev));
    }
    setSessions((prev) =>
      prev.map((s) => (s.id === targetId ? { ...s, messages: applyUpdate(s.messages) } : s))
    );
  };

  const renameSession = (id: number, newTitle: string) => {
    const cleaned = newTitle.trim().slice(0, 120);
    if (!cleaned) return;
    setSessions(prev => prev.map(s => s.id === id ? { ...s, title: cleaned } : s));
    showToastMessage("✅ Izina ry'ikiganiro ryahinduwe.");
  };

  const togglePinSession = (id: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    let nowPinned = false;
    setSessions(prev =>
      prev.map(s => {
        if (s.id !== id) return s;
        nowPinned = !s.isPinned;
        return {
          ...s,
          isPinned: nowPinned,
          pinnedAt: nowPinned ? Date.now() : 0,
        };
      })
    );
    showToastMessage(
      nowPinned
        ? "📌 Ikiganiro cyashyizwe hejuru (Pinned)!"
        : "Ikiganiro cyakuwe muri Pinned."
    );
  };
  
  const openNewsChannel = () => {
    stopReplySpeech();
    setVoiceMenuMsgId(null);
    setEmojiPickerOpen(false);
    setAttachmentPopupOpen(false);
    setAttachedImages([]);
    setAttachedImage(null);
    const existingNews = sessions.find(isNewsChannelSession);
    if (!existingNews) {
      const created: ChatSession = {
        id: NEWS_CHANNEL_SESSION_ID,
        title: NEWS_CHANNEL_TITLE,
        isNewsChannel: true,
        messages: [],
        timestamp: Date.now(),
      };
      setSessions((prev) => [...prev, created]);
      setCurrentSessionId(NEWS_CHANNEL_SESSION_ID);
      setMessages([]);
    } else {
      if (existingNews.id !== NEWS_CHANNEL_SESSION_ID) {
        setSessions((prev) =>
          prev.map((s) =>
            isNewsChannelSession(s)
              ? { ...s, id: NEWS_CHANNEL_SESSION_ID, title: NEWS_CHANNEL_TITLE, isNewsChannel: true }
              : s
          )
        );
      }
      setCurrentSessionId(NEWS_CHANNEL_SESSION_ID);
      setMessages(existingNews.messages);
      void ensureChatMessagesLoaded(NEWS_CHANNEL_SESSION_ID, {
        remoteTimestamp: existingNews.timestamp,
      });
    }
    setDrawerOpen(false);
    setTimeout(() => {
      if (chatContainerRef.current) {
        chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
      }
    }, 140);
  };

  const openForexChannel = () => {
    stopReplySpeech();
    setVoiceMenuMsgId(null);
    setEmojiPickerOpen(false);
    setAttachmentPopupOpen(false);
    setAttachedImages([]);
    setAttachedImage(null);
    setActiveForexPopup(null);
    setForexUnreadCount(saveLocalForexUnreadCount(0));
    updateAppBadgeCount(0);
    void requestForexNotificationPermission();
    const existingForex = latestSessionsRef.current.find(isForexChannelSession);
    if (!existingForex) {
      const created: ChatSession = {
        id: FOREX_CHANNEL_SESSION_ID,
        title: FOREX_CHANNEL_TITLE,
        isForexChannel: true,
        messages: [],
        timestamp: Date.now(),
      };
      setSessions((prev) => [...prev, created]);
      setCurrentSessionId(FOREX_CHANNEL_SESSION_ID);
      setMessages([]);
    } else {
      if (existingForex.id !== FOREX_CHANNEL_SESSION_ID) {
        setSessions((prev) =>
          prev.map((s) =>
            isForexChannelSession(s)
              ? { ...s, id: FOREX_CHANNEL_SESSION_ID, title: FOREX_CHANNEL_TITLE, isForexChannel: true }
              : s
          )
        );
      }
      setCurrentSessionId(FOREX_CHANNEL_SESSION_ID);
      setMessages(existingForex.messages);
      void ensureChatMessagesLoaded(FOREX_CHANNEL_SESSION_ID, {
        remoteTimestamp: existingForex.timestamp,
      });
    }
    setDrawerOpen(false);
    void refreshLiveGoldSpot(true);
    setTimeout(() => {
      if (chatContainerRef.current) {
        chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
      }
    }, 140);
  };

  useEffect(() => {
    if (currentSessionId !== NEWS_CHANNEL_SESSION_ID && currentSessionId !== FOREX_CHANNEL_SESSION_ID) return;
    setEmojiPickerOpen(false);
    setAttachmentPopupOpen(false);
    if (currentSessionId === FOREX_CHANNEL_SESSION_ID) {
      setForexUnreadCount(saveLocalForexUnreadCount(0));
    }
  }, [currentSessionId]);

  const GUEST_CHAT_TRASH_STORAGE_KEY = 'izi_ai_guest_chat_trash_v1';

  const readGuestChatTrash = (): CloudChatTrashSession[] => {
    try {
      const raw = localStorage.getItem(GUEST_CHAT_TRASH_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CloudChatTrashSession[];
      if (!Array.isArray(parsed)) return [];
      const now = Date.now();
      const active = parsed.filter((t) => Number(t.expiresAtMs || 0) > now);
      if (active.length !== parsed.length) {
        localStorage.setItem(GUEST_CHAT_TRASH_STORAGE_KEY, JSON.stringify(active));
      }
      return active.sort((a, b) => b.deletedAtMs - a.deletedAtMs);
    } catch {
      return [];
    }
  };

  const writeGuestChatTrash = (items: CloudChatTrashSession[]) => {
    try {
      localStorage.setItem(GUEST_CHAT_TRASH_STORAGE_KEY, JSON.stringify(items.slice(0, 60)));
    } catch {
      // ignore storage quota error
    }
  };

  const archiveSessionsLocallyToGuestTrash = (sessionsToArchive: ChatSession[]): CloudChatTrashSession[] => {
    const now = Date.now();
    const existing = readGuestChatTrash();
    const created: CloudChatTrashSession[] = sessionsToArchive
      .filter((s) => !isSystemChannelSession(s) && s.messages.length > 0)
      .map((s, idx) => {
        const deletedAtMs = now + idx;
        const lastWithText = [...s.messages].reverse().find((m) => typeof m.text === 'string' && m.text.trim());
        return {
          trashId: `trash_${s.id}_${deletedAtMs}_${idx}`,
          originalChatId: String(s.id),
          title: s.title || 'Chat',
          originalTimestamp: s.timestamp || s.id,
          isPinned: Boolean(s.isPinned),
          pinnedAt: s.pinnedAt || 0,
          messageCount: s.messages.length,
          previewText: String(lastWithText?.text || '').replace(/\s+/g, ' ').trim().slice(0, 290),
          deletedAtMs,
          expiresAtMs: deletedAtMs + CHAT_TRASH_RETENTION_MS,
          messages: s.messages,
        };
      });
    const merged = [...created, ...existing].sort((a, b) => b.deletedAtMs - a.deletedAtMs);
    writeGuestChatTrash(merged);
    setChatTrashItems(merged);
    return created;
  };

  const refreshChatTrashList = async () => {
    const targetUid = auth.currentUser?.uid || authUid;
    if (targetUid && auth.currentUser?.uid === targetUid) {
      setIsLoadingChatTrash(true);
      try {
        const items = await fetchUserChatTrashFromCloud(targetUid);
        setChatTrashItems(items);
      } catch (err) {
        console.warn('Fetch chat trash warning:', err);
      } finally {
        setIsLoadingChatTrash(false);
      }
      return;
    }
    setChatTrashItems(readGuestChatTrash());
  };

  const formatTrashCountdown = (msLeft: number): string => {
    const safeMs = Math.max(0, msLeft);
    if (safeMs <= 0) return '0s left';
    const totalSeconds = Math.floor(safeMs / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad2 = (n: number) => String(n).padStart(2, '0');
    if (days > 0) {
      return `${days}d ${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s left`;
    }
    if (hours > 0) {
      return `${hours}h ${pad2(minutes)}m ${pad2(seconds)}s left`;
    }
    if (minutes > 0) {
      return `${minutes}m ${pad2(seconds)}s left`;
    }
    return `${seconds}s left`;
  };

  useEffect(() => {
    if (!showChatTrashModal) return;
    setTrashCountdownNowMs(Date.now());
    const timer = window.setInterval(() => {
      setTrashCountdownNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [showChatTrashModal]);

  useEffect(() => {
    if (!showChatTrashModal || chatTrashItems.length === 0) return;
    const expiredIds = chatTrashItems
      .filter((item) => {
        const expiresAt = item.expiresAtMs || (item.deletedAtMs ? item.deletedAtMs + CHAT_TRASH_RETENTION_MS : 0);
        return expiresAt > 0 && expiresAt <= trashCountdownNowMs && !autoPurgingTrashIdsRef.current.has(item.trashId);
      })
      .map((item) => item.trashId);

    if (expiredIds.length === 0) return;
    expiredIds.forEach((id) => autoPurgingTrashIdsRef.current.add(id));

    const expiredSet = new Set(expiredIds);
    setChatTrashItems((prev) => {
      const remaining = prev.filter((item) => !expiredSet.has(item.trashId));
      const targetUid = auth.currentUser?.uid || authUid;
      if (!targetUid || auth.currentUser?.uid !== targetUid) {
        writeGuestChatTrash(remaining);
      }
      return remaining;
    });

    const targetUid = auth.currentUser?.uid || authUid;
    if (targetUid && auth.currentUser?.uid === targetUid) {
      void permanentlyDeleteTrashItemsFromCloud(targetUid, expiredIds).catch((err) => {
        console.warn('Auto-purge expired chat trash warning:', err);
      });
    }
  }, [showChatTrashModal, trashCountdownNowMs, chatTrashItems, authUid]);

  const openChatTrashModal = () => {
    setTrashCountdownNowMs(Date.now());
    navigateModalStep('drawer', 'chatTrash');
    void refreshChatTrashList();
  };

  const handleRestoreTrashedChat = async (trashItem: CloudChatTrashSession) => {
    if (restoringTrashId) return;
    setRestoringTrashId(trashItem.trashId);
    try {
      const targetUid = auth.currentUser?.uid || authUid;
      let restored: ChatSession | null = null;

      if (targetUid && auth.currentUser?.uid === targetUid) {
        restored = (await restoreChatFromTrashInCloud(targetUid, trashItem.trashId)) as ChatSession | null;
      } else {
        const guestItems = readGuestChatTrash();
        const found = guestItems.find((g) => g.trashId === trashItem.trashId);
        if (found) {
          restored = {
            id: Number(found.originalChatId) || Date.now(),
            title: found.title || 'Chat',
            messages: (found.messages as Message[]) || [],
            timestamp: found.originalTimestamp || Date.now(),
            ...(found.isPinned ? { isPinned: true, pinnedAt: found.pinnedAt || 0 } : {}),
          };
          const remaining = guestItems.filter((g) => g.trashId !== trashItem.trashId);
          writeGuestChatTrash(remaining);
          setChatTrashItems(remaining);
        }
      }

      if (!restored) {
        showToastMessage('⚠️ Conversation not found in Trash.');
        return;
      }

      setChatTrashItems((prev) => prev.filter((item) => item.trashId !== trashItem.trashId));
      setSessions((prev) => {
        const withoutDup = prev.filter((s) => s.id !== restored!.id);
        const nonEmptyExisting = withoutDup.filter((s) => isSystemChannelSession(s) || s.messages.length > 0 || s.isPinned);
        const next = [restored!, ...nonEmptyExisting].sort((a, b) => {
          if (isSystemChannelSession(a) && !isSystemChannelSession(b)) return 1;
          if (isSystemChannelSession(b) && !isSystemChannelSession(a)) return -1;
          return (b.timestamp || b.id) - (a.timestamp || a.id);
        });
        saveChatHistory(next);
        return next;
      });
      setCurrentSessionId(restored.id);
      setMessages(restored.messages);
      localStorage.setItem('kevin_current_session_id', String(restored.id));
      modalReturnStackRef.current = [];
      setShowChatTrashModal(false);
      setDrawerOpen(false);
      showToastMessage(`♻️ "${restored.title || 'Chat'}" restored to your chats.`);
    } catch (err) {
      console.error('Restore trashed chat error:', err);
      showToastMessage("⚠️ Couldn't restore conversation. Please try again.");
    } finally {
      setRestoringTrashId(null);
    }
  };

  const handleDeleteTrashForever = async (trashId: string) => {
    if (deletingTrashId) return;
    setDeletingTrashId(trashId);
    try {
      const targetUid = auth.currentUser?.uid || authUid;
      if (targetUid && auth.currentUser?.uid === targetUid) {
        await permanentlyDeleteTrashItemsFromCloud(targetUid, [trashId]);
      } else {
        const remaining = readGuestChatTrash().filter((item) => item.trashId !== trashId);
        writeGuestChatTrash(remaining);
      }
      setChatTrashItems((prev) => prev.filter((item) => item.trashId !== trashId));
      showToastMessage('🗑️ Conversation permanently deleted.');
    } catch (err) {
      console.error('Delete trash item forever error:', err);
      showToastMessage("⚠️ Couldn't permanently delete conversation. Please try again.");
    } finally {
      setDeletingTrashId(null);
    }
  };

  const handleEmptyTrashForever = async () => {
    if (isEmptyingTrash) return;
    setIsEmptyingTrash(true);
    try {
      const targetUid = auth.currentUser?.uid || authUid;
      if (targetUid && auth.currentUser?.uid === targetUid) {
        await emptyUserChatTrashInCloud(targetUid);
      } else {
        writeGuestChatTrash([]);
      }
      setChatTrashItems([]);
      setShowEmptyTrashConfirm(false);
      showToastMessage('🗑️ Trash emptied.');
    } catch (err) {
      console.error('Empty chat trash error:', err);
      showToastMessage("⚠️ Couldn't empty Trash. Please try again.");
    } finally {
      setIsEmptyingTrash(false);
    }
  };

  const deleteSession = async (id: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isClearingChatsRef.current) return;

    const currentList = latestSessionsRef.current;
    const targetSession = currentList.find((s) => s.id === id);
    const hasMessagesToTrash = Boolean(
      targetSession && !isSystemChannelSession(targetSession) && targetSession.messages.length > 0
    );

    if (chatSyncTimerRef.current !== null) {
      window.clearTimeout(chatSyncTimerRef.current);
      chatSyncTimerRef.current = null;
    }

    const regularRemaining = currentList.filter((s) => s.id !== id && !isSystemChannelSession(s));
    const newsChan = currentList.find(isNewsChannelSession);
    const forexChan = currentList.find(isForexChannelSession);
    let nextSessions: ChatSession[];
    let nextActiveId = currentSessionId;
    let nextActiveMessages: Message[] = messages;

    if (regularRemaining.length === 0) {
      const newId = Date.now();
      const fresh: ChatSession = { id: newId, title: "New Chat", messages: [], timestamp: newId };
      nextSessions = [
        fresh,
        ...(newsChan && id !== newsChan.id ? [newsChan] : []),
        ...(forexChan && id !== forexChan.id ? [forexChan] : []),
      ];
      nextActiveId = newId;
      nextActiveMessages = [];
    } else {
      nextSessions = currentList.filter((s) => s.id !== id);
      if (currentSessionId === id) {
        nextActiveId = regularRemaining[0].id;
        nextActiveMessages = regularRemaining[0].messages;
      }
    }

    isClearingChatsRef.current = true;
    try {
      latestSessionsRef.current = nextSessions;
      currentSessionIdRef.current = nextActiveId;
      setSessions(nextSessions);
      setCurrentSessionId(nextActiveId);
      setMessages(nextActiveMessages);
      saveChatHistory(nextSessions);
      localStorage.setItem('kevin_current_session_id', String(nextActiveId));
      setSessionToDelete(null);

      const targetUid = auth.currentUser?.uid || authUid;
      if (targetUid && auth.currentUser?.uid === targetUid) {
        const archived = await deleteChatSessionFromCloud(targetUid, id, {
          sessionSnapshot: targetSession,
          moveToTrash: true,
        });
        if (archived.length > 0) {
          setChatTrashItems((prev) => {
            const ids = new Set(archived.map((a) => a.trashId));
            return [...archived, ...prev.filter((p) => !ids.has(p.trashId))].sort(
              (a, b) => b.deletedAtMs - a.deletedAtMs
            );
          });
        }
      } else if (targetSession && hasMessagesToTrash) {
        archiveSessionsLocallyToGuestTrash([targetSession]);
      }

      showToastMessage(
        hasMessagesToTrash
          ? `Chat moved to Trash for ${CHAT_TRASH_RETENTION_DAYS} days.`
          : "Chat deleted."
      );
    } catch (err) {
      console.error('Delete chat error:', err);
      showToastMessage("⚠️ Couldn't delete conversation. Please try again.");
    } finally {
      isClearingChatsRef.current = false;
    }
  };

  const clearAllSessions = async () => {
    if (isClearingChatsRef.current) return;
    isClearingChatsRef.current = true;
    setIsClearingChats(true);

    if (chatSyncTimerRef.current !== null) {
      window.clearTimeout(chatSyncTimerRef.current);
      chatSyncTimerRef.current = null;
    }

    const sessionsSnapshot = latestSessionsRef.current.filter((s) => !isSystemChannelSession(s));
    const newsChan = latestSessionsRef.current.find(isNewsChannelSession);
    const forexChan = latestSessionsRef.current.find(isForexChannelSession);
    const targetUid = auth.currentUser?.uid || authUid;

    if (targetUid) {
      bumpChatSyncEpoch(targetUid);
    }

    try {
      if (targetUid && auth.currentUser?.uid === targetUid) {
        await clearAllUserChatsInCloud(targetUid, {
          localSessions: sessionsSnapshot,
          moveToTrash: false,
        });
      }

      const timestamp = Date.now();
      const freshSession: ChatSession = {
        id: timestamp,
        title: "New Chat",
        messages: [],
        timestamp,
      };
      const nextSessions = [
        freshSession,
        ...(newsChan ? [newsChan] : []),
        ...(forexChan ? [forexChan] : []),
      ];

      latestSessionsRef.current = nextSessions;
      currentSessionIdRef.current = timestamp;
      setSessions(nextSessions);
      setCurrentSessionId(timestamp);
      setMessages([]);
      saveChatHistory(nextSessions);
      localStorage.setItem('kevin_current_session_id', String(timestamp));
      setSessionToDelete(null);
      setChatSearchQuery('');
      setShowClearConfirm(false);
      modalReturnStackRef.current = [];
      setDrawerOpen(false);

      showToastMessage(
        targetUid && auth.currentUser?.uid === targetUid
          ? "🗑️ All conversations removed from chat history and database."
          : "🗑️ All conversations removed from chat history."
      );
    } catch (err) {
      console.error('Clear all chats error:', err);
      showToastMessage("⚠️ Couldn't clear conversations from database. Please try again.");
    } finally {
      isClearingChatsRef.current = false;
      setIsClearingChats(false);
    }
  };

  const getGroupedSessions = () => {
    const filtered = sessions.filter(s => {
      if (isSystemChannelSession(s)) return false;
      if (!chatSearchQuery.trim()) return true;
      const q = chatSearchQuery.toLowerCase();
      const matchTitle = s.title.toLowerCase().includes(q);
      const matchMsg = s.messages.some(m => m.text?.toLowerCase().includes(q));
      return matchTitle || matchMsg;
    });

    const pinnedItems = filtered
      .filter(s => Boolean(s.isPinned))
      .sort((a, b) => (b.pinnedAt || b.timestamp || b.id) - (a.pinnedAt || a.timestamp || a.id));
    const unpinnedItems = filtered
      .filter(s => !s.isPinned)
      .sort((a, b) => (b.timestamp || b.id) - (a.timestamp || a.id));

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterdayStart = todayStart - 24 * 60 * 60 * 1000;
    const last7DaysStart = todayStart - 7 * 24 * 60 * 60 * 1000;
    const last30DaysStart = todayStart - 30 * 24 * 60 * 60 * 1000;

    const groups: { label: string; items: ChatSession[] }[] = [];
    if (pinnedItems.length > 0) {
      groups.push({ label: 'Pinned', items: pinnedItems });
    }

    const todayItems = unpinnedItems.filter(s => (s.timestamp || s.id) >= todayStart);
    const yesterdayItems = unpinnedItems.filter(s => {
      const t = s.timestamp || s.id;
      return t < todayStart && t >= yesterdayStart;
    });
    const past7DaysItems = unpinnedItems.filter(s => {
      const t = s.timestamp || s.id;
      return t < yesterdayStart && t >= last7DaysStart;
    });
    const past30DaysItems = unpinnedItems.filter(s => {
      const t = s.timestamp || s.id;
      return t < last7DaysStart && t >= last30DaysStart;
    });
    const olderItems = unpinnedItems.filter(s => (s.timestamp || s.id) < last30DaysStart);

    if (todayItems.length > 0) groups.push({ label: 'Today', items: todayItems });
    if (yesterdayItems.length > 0) groups.push({ label: 'Yesterday', items: yesterdayItems });
    if (past7DaysItems.length > 0) groups.push({ label: 'Previous 7 Days', items: past7DaysItems });
    if (past30DaysItems.length > 0) groups.push({ label: 'Previous 30 Days', items: past30DaysItems });
    if (olderItems.length > 0) groups.push({ label: 'Older', items: olderItems });

    return { groups, totalFiltered: filtered.length };
  };

  const handleWelcomeYoutubePlay = () => {
    const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const youtubeAutoplayUrl = 'https://www.youtube.com/watch?v=U6JBZNAkp24&autoplay=1';
    const userMessage: Message = {
      id: Date.now().toString(),
      text: 'Nshurangira Yatapita by Diamond Platnumz',
      sender: 'user',
      timestamp: nowStr,
      status: 'read',
    };
    const ytAction = executeDeviceAction('open_youtube', {
      query: 'Yatapita by Diamond Platnumz',
      videoId: 'U6JBZNAkp24',
      videoTitle: 'Diamond Platnumz - Yatapita (Official Music Video)',
      channel: 'Diamond Platnumz',
    });
    const aiMessage: Message = {
      id: (Date.now() + 1).toString(),
      text: `🎶 **Yatapita — Diamond Platnumz**\n\nNdayigufunguriye kuri YouTube irahita yicuranga ako kanya:\n\n[▶️ Curanga Yatapita by Diamond Platnumz (Autoplay)](${youtubeAutoplayUrl})`,
      sender: 'kevin',
      timestamp: nowStr,
      status: 'read',
      action: ytAction || undefined,
    };
    updateSessionMessages([...messages, userMessage, aiMessage]);
    playWhatsAppSound('receive');
  };

  const prepareContextAttachmentsForPrompt = async (
    queryText: string,
    baseAttachments: AttachmentItem | Blob | (AttachmentItem | Blob)[] | null | undefined,
    currentSignedInUid: string | null | undefined
  ): Promise<{
    effectiveAttachments: AttachmentItem | Blob | (AttachmentItem | Blob)[] | null | undefined;
    driveNeedsReconnect: boolean;
  }> => {
    let effectiveAttachments = baseAttachments;
    let driveNeedsReconnect = false;

    const trimmedQuery = (queryText || '').trim();
    const lowerQuery = trimmedQuery.toLowerCase();
    const rawInitialAtts = Array.isArray(baseAttachments)
      ? baseAttachments
      : baseAttachments
        ? [baseAttachments]
        : [];
    const hasAttachments = rawInitialAtts.length > 0;

    const isCasualOrShortGreeting =
      !hasAttachments &&
      (trimmedQuery.length <= 25 || /^(?:hi|hello|hey|yo|amakuru|muraho|salut|bonjour|hola|ciao|bite|yewe|uraho|good\s+(?:morning|afternoon|evening)|thanks|urakoze|ok|yes|yego|oya|bye)\b/i.test(lowerQuery)) &&
      !/\b(?:library|drive|dosiye|amadosiye|folder|pdf|file|files|doc|docx|pptx|ppt|slides|powerpoint|sheet|sheets|notes|note|inyandiko|soma|isome|reba|kureba|ibiri|django|dbms|python|code|error|bug|search|shakisha)\b/i.test(lowerQuery);

    if (isCasualOrShortGreeting) {
      return { effectiveAttachments: baseAttachments, driveNeedsReconnect: false };
    }

    const driveUrlsInQuery = extractGoogleDriveUrlsFromText(queryText);
    const userExplicitlyAsksForLibraryOrDrive =
      driveUrlsInQuery.length > 0 ||
      /\b(?:drive|google\s+drive|library|nabitse|byabitswe|muri\s+library|kuri\s+library|muri\s+drive|kuri\s+drive)\b/i.test(lowerQuery);

    // If user attached a file or photo directly in chat without asking to search library/drive,
    // return attachments immediately with ZERO delay and zero background scans!
    if (hasAttachments && !userExplicitlyAsksForLibraryOrDrive) {
      return { effectiveAttachments: baseAttachments, driveNeedsReconnect: false };
    }

    const appendContextAttachment = (att: AttachmentItem) => {
      const currentArr = Array.isArray(effectiveAttachments)
        ? effectiveAttachments
        : effectiveAttachments
          ? [effectiveAttachments]
          : [];
      effectiveAttachments = [...currentArr, att];
    };

    const hasSavedLibraryDocs = libraryItems.some((item) => item.kind !== 'folder');
    const hasImageToAnalyze = rawInitialAtts.some(
      (att) => !(att instanceof Blob) && att.mimeType?.startsWith('image/') && att.base64
    );

    if (hasSavedLibraryDocs && userExplicitlyAsksForLibraryOrDrive && (hasImageToAnalyze || queryText.trim().length > 4)) {
      try {
        const analysis = await Promise.race([
          analyzeQueryAndAttachments({
            text: queryText,
            attachments: rawInitialAtts.filter((a): a is AttachmentItem => !(a instanceof Blob)),
          }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), hasImageToAnalyze ? 1000 : 250)),
        ]);
        if (analysis && (analysis.isAcademicOrTechnical || analysis.hasImageQuestions)) {
          const contextText = formatQuestionAnalysisContext(analysis);
          if (contextText) {
            appendContextAttachment({
              mimeType: 'text/plain',
              name: 'Question_Recognition_Analysis.txt',
              size: `${analysis.questions.length || 1} items`,
              textContent: contextText,
            });
          }

          if (currentSignedInUid) {
            try {
              const libraryEvidence = await Promise.race([
                retrieveLibraryEvidenceForAnalysis({
                  uid: currentSignedInUid,
                  analysis,
                  rawText: queryText,
                }),
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
              ]);
              if (libraryEvidence && libraryEvidence.formattedContext) {
                appendContextAttachment({
                  mimeType: 'text/plain',
                  name: libraryEvidence.hasSufficientEvidence
                    ? 'Library_Grounded_Evidence.txt'
                    : 'Library_Retrieval_Status.txt',
                  size: `${libraryEvidence.retrievedChunks.length} chunks`,
                  textContent: libraryEvidence.formattedContext,
                });
              }
            } catch (libRetrievalErr) {
              console.warn('Automatic library retrieval warning:', libRetrievalErr);
            }
          }
        }
      } catch (analysisErr) {
        console.warn('Automatic question analysis warning:', analysisErr);
      }
    }

    const recentChatLower = messages
      .slice(-4)
      .map((m) => String(m.text || ''))
      .join(' ')
      .toLowerCase();
    const queryTokens = lowerQuery
      .replace(/[^a-z0-9\s._-]/g, ' ')
      .split(/\s+/)
      .filter(
        (t) =>
          t.length >= 2 &&
          ![
            'neza', 'reba', 'soma', 'isome', 'ibiri', 'yitwa', 'gute', 'kuki', 'ryari', 'hehe',
            'city', 'urambeshye', 'numvise', 'niwe', 'zirimo', 'nkubaze', 'ikibazo', 'wabasha',
            'notes', 'files', 'kureba', 'muri', 'kuri', 'ya', 'za', 'bya', 'cya', 'rya', 'na',
            'ari', 'niba', 'iyo', 'iyi', 'izo', 'hose', 'yose', 'ngo', 'ubu', 'ko', 'mu', 'ku',
            'powerpoint', 'slides', 'pdf', 'doc', 'docs', 'link', 'links', 'drive', 'google',
          ].includes(t)
      );

    const cachedDriveFilesList = getCachedGoogleDriveFiles();
    const currentDriveFiles = cachedDriveFilesList.length > 0 ? cachedDriveFilesList : googleCloudLibrary.driveFiles;
    const driveToken = getCachedGoogleDriveToken() || googleCloudLibrary.driveToken;
    const isDriveConnectedOrCached = Boolean(
      driveToken || googleCloudLibrary.isDriveConnected || currentDriveFiles.length > 0
    );

    if (driveUrlsInQuery.length > 0) {
      try {
        const linkRes = await fetchGoogleDriveLinksContext(driveToken, queryText);
        for (const att of linkRes.attachments) {
          appendContextAttachment(att);
        }
        if (linkRes.tokenExpired && linkRes.attachments.length === 0) {
          driveNeedsReconnect = true;
          appendContextAttachment({
            mimeType: 'text/plain',
            name: 'Google_Drive_Directory.txt',
            size: `${driveUrlsInQuery.length} link(s)`,
            textContent:
              'User shared Google Drive link(s), but the Google Drive OAuth session is expired or disconnected.\n\n' +
              '[SYSTEM STATUS - ACTION BUTTON SHOWN TO USER: Live Google Drive OAuth token is temporarily unavailable in this browser session, so the linked Google Drive file contents could not be downloaded yet. The UI automatically displays a clickable "Reconnect Drive & Answer" button directly below your reply. Invite the user concisely to click "Reconnect Drive & Answer" so you can immediately read the real file contents.]',
          });
        }
      } catch (linkErr) {
        console.warn('Google Drive pasted link resolution warning:', linkErr);
      }
    }

    const hasExplicitFileOrLibraryVerb = /\b(?:soma|isome|reba|kureba|ibiri)\s+(?:muri|mu|kuri|iyo|iyi)?\s*(?:library|drive|dosiye|amadosiye|folder|pdf|file|files|doc|docx|sheet|slides|powerpoint|notes|note|inyandiko|byabitswe|nabitse)\b/i.test(lowerQuery);
    const queryMatchesInitialDriveTest =
      queryTokens.length > 0 &&
      currentDriveFiles.some((f) => {
        const fn = f.name.toLowerCase();
        return queryTokens.some((tok) => fn.includes(tok));
      });
    const isFollowUpDriveContext =
      /\b(?:drive|powerpoint|slides|library|dosiye|amadosiye|pdf|docx?)\b/i.test(recentChatLower) &&
      (/\b(?:yes|yego|oya|soma|isome|reba|iyo|iyi|iryo|bose|byose|number|systems|dbms|django|htmx|drill)\b/i.test(lowerQuery) || queryMatchesInitialDriveTest);

    const hasExplicitDocumentIntent =
      driveUrlsInQuery.length > 0 ||
      lowerQuery.includes('drive') ||
      lowerQuery.includes('library') ||
      lowerQuery.includes('dosiye') ||
      lowerQuery.includes('amadosiye') ||
      lowerQuery.includes('nabitse') ||
      lowerQuery.includes('byabitswe') ||
      hasExplicitFileOrLibraryVerb ||
      isFollowUpDriveContext;

    const queryMatchesCachedDriveItem =
      hasExplicitDocumentIntent &&
      queryTokens.length > 0 &&
      currentDriveFiles.some((f) => {
        const fn = f.name.toLowerCase();
        return queryTokens.some((tok) => tok.length >= 4 && fn.includes(tok));
      });

    const isDriveQuery = hasExplicitDocumentIntent || queryMatchesCachedDriveItem;

    if (!hasExplicitDocumentIntent && !isDriveQuery) {
      return { effectiveAttachments: baseAttachments, driveNeedsReconnect: false };
    }

    const libraryDocsOnly = libraryItems.filter((item) => item.kind !== 'folder');
    const libraryFoldersOnly = Array.from(
      new Set(libraryItems.map((i) => i.folderName).filter(Boolean))
    );
    const asksAboutLibrary =
      hasExplicitDocumentIntent ||
      (hasExplicitDocumentIntent &&
        queryTokens.length > 0 &&
        libraryDocsOnly.some((item) => {
          const haystack = `${item.title} ${item.fileName} ${item.folderName}`.toLowerCase();
          return queryTokens.some((tok) => tok.length >= 4 && haystack.includes(tok));
        }));

    if (libraryItems.length > 0 && (asksAboutLibrary || isDriveQuery)) {
      const libraryDirText = [
        `Izi AI Saved Library (${libraryDocsOnly.length} saved files, ${libraryFoldersOnly.length} folders):`,
        libraryFoldersOnly.length > 0 ? `Folders: ${libraryFoldersOnly.join(', ')}` : 'Folders: none',
        libraryDocsOnly.length > 0
          ? `Saved Items:\n${libraryDocsOnly.slice(0, 40).map((item, idx) => `${idx + 1}. "${item.title}" [Folder: ${item.folderName}, Type: ${item.kind}, Source: ${item.source}]`).join('\n')}`
          : 'Saved Items: none',
      ].join('\n');

      const scoredLibraryItems = libraryDocsOnly
        .map((item) => {
          const hay = `${item.title} ${item.fileName} ${item.folderName} ${item.subject || ''} ${item.summary || item.previewText || item.textContent?.slice(0, 600) || ''}`.toLowerCase();
          let score = queryTokens.reduce((acc, tok) => (hay.includes(tok) ? acc + 5 : acc), 0);
          if (isDriveQuery && item.source === 'google_drive') {
            score += 2;
          }
          return { item, score };
        })
        .filter((entry) => Boolean(entry.item.hasFullText || entry.item.textContent || entry.item.summary || entry.item.previewText))
        .sort((a, b) => b.score - a.score);

      const topMatchedEntries =
        scoredLibraryItems[0]?.score > 0
          ? scoredLibraryItems.filter((e) => e.score > 0).slice(0, 3)
          : scoredLibraryItems.slice(0, 2);

      const loadedMatchedBlocks = (
        await Promise.all(
          topMatchedEntries.map(async ({ item }) => {
            let resolvedText = item.textContent;
            if (!resolvedText && item.hasFullText && currentSignedInUid) {
              const fullDoc = await fetchLibraryItemFullContent(currentSignedInUid, item.itemId).catch(() => null);
              resolvedText = fullDoc?.textContent;
            }
            const bodyText = resolvedText || item.summary || item.previewText || '';
            return bodyText
              ? `--- Library File: ${item.title} (${item.folderName}) ---\n${bodyText.slice(0, 10_000)}`
              : null;
          })
        )
      ).filter((block): block is string => Boolean(block));
      const matchedLibContents = loadedMatchedBlocks.join('\n\n');

      appendContextAttachment({
        mimeType: 'text/plain',
        name: 'Saved_Library_Context.txt',
        size: `${libraryDocsOnly.length} items`,
        textContent: matchedLibContents
          ? `${libraryDirText}\n\nMatching Saved Library Contents:\n${matchedLibContents}`
          : libraryDirText,
      });
    }

    if (isDriveConnectedOrCached && isDriveQuery) {
      try {
        const driveRes = await searchAllGoogleDriveForAi(
          driveToken,
          queryText,
          currentDriveFiles
        );
        const hasLiveTokenNow = Boolean(driveToken || driveRes.refreshedToken);
        driveNeedsReconnect = Boolean(
          driveRes.tokenExpired ||
            (!hasLiveTokenNow && isDriveConnectedOrCached && driveRes.extractedDocs.length === 0)
        );
        const reconnectPromptNote = driveNeedsReconnect
          ? '\n\n[SYSTEM STATUS - ACTION BUTTON SHOWN TO USER: Live Google Drive OAuth token is temporarily unavailable in this browser session, so unread remote file contents could not be downloaded yet. The UI automatically displays a clickable "Reconnect Drive & Answer" button directly below your reply. Keep your reply concise, friendly, and helpful in the user\'s language: DO NOT lecture, scold, or blame the user about checking connections. Briefly mention any matching filenames from the index above if helpful, and invite the user to click the "Reconnect Drive & Answer" button right below so you can immediately read the file contents and answer their question.]'
          : '';

        if (driveRes.directorySummary || reconnectPromptNote) {
          appendContextAttachment({
            mimeType: 'text/plain',
            name: 'Google_Drive_Directory.txt',
            size: `${driveRes.allFiles.length} items`,
            textContent: (driveRes.directorySummary || 'Google Drive connected.') + reconnectPromptNote,
          });
        }
        for (const docItem of driveRes.extractedDocs) {
          appendContextAttachment({
            mimeType: 'text/plain',
            name: docItem.file.name,
            size: docItem.file.sizeLabel,
            textContent: docItem.textContent,
          });
        }
      } catch (driveErr) {
        console.warn('Google Drive context auto-fetch warning:', driveErr);
      }
    }

    return { effectiveAttachments, driveNeedsReconnect };
  };

  const handleStopGeneration = useCallback((targetChatId?: number) => {
    const chatId = targetChatId ?? currentSessionIdRef.current;
    const controller = abortControllersByChatRef.current.get(chatId);
    if (controller) {
      try {
        controller.abort();
      } catch {}
      abortControllersByChatRef.current.delete(chatId);
    }
    const streamer = streamersByChatRef.current.get(chatId);
    if (streamer) {
      try {
        void streamer.finish();
      } catch {}
      streamersByChatRef.current.delete(chatId);
    }
    setChatGenerating(chatId, false);
    setChatTyping(chatId, false);
    if (currentSessionIdRef.current === chatId) {
      setAiThinkingSteps([]);
    }
  }, [setChatGenerating, setChatTyping]);

  const extractCachedForexHeadlines = (maxCount = 5): string[] => {
    const forexSession = sessions.find(
      (s) => s.id === FOREX_CHANNEL_SESSION_ID || s.isForexChannel === true
    );
    if (!forexSession || !Array.isArray(forexSession.messages) || forexSession.messages.length === 0) {
      return [];
    }
    const headlines: string[] = [];
    const seen = new Set<string>();
    const recentMsgs = [...forexSession.messages]
      .filter((m) => m.sender !== 'user' && typeof m.text === 'string' && m.text.trim().length > 0)
      .slice(-8)
      .reverse();

    for (const msg of recentMsgs) {
      const lines = msg.text.split('\n');
      for (const rawLine of lines) {
        if (headlines.length >= maxCount) return headlines;
        const line = rawLine.trim();
        if (!line) continue;
        // Prefer markdown headings or bold headline lines from Forex digests
        const isHeadingOrBold = /^#{2,4}\s+/.test(line) || /^\*\*[^*]{8,}\*\*$/.test(line) || /^>\s*\*\*[^*]{8,}/.test(line);
        if (!isHeadingOrBold && headlines.length > 0) continue;
        if (/^(?:isesenguzi|izi\s+ai\s+market|💱\s*forex\s+market)/i.test(line.replace(/^[#>*\s📌💡]+/, ''))) continue;

        const cleaned = line
          .replace(/^#{1,6}\s*/, '')
          .replace(/^>\s*/, '')
          .replace(/\[{1,2}src:\s*[\d,\s]+\]{1,2}/gi, '')
          .replace(/https?:\/\/\S+/g, '')
          .replace(/\*\*|__|`/g, '')
          .replace(/^[\p{Extended_Pictographic}\s\-•*:]+/u, '')
          .replace(/\s+/g, ' ')
          .trim();

        if (cleaned.length < 12 || cleaned.length > 180) continue;
        const compact = cleaned.length > 95 ? `${cleaned.slice(0, 92).trim()}...` : cleaned;
        const normKey = compact.toLowerCase();
        if (!seen.has(normKey)) {
          seen.add(normKey);
          headlines.push(compact);
        }
      }
    }
    return headlines;
  };

  const maybeFetchMt5LiveContextForQuery = async (
    query: string
  ): Promise<{ context: string; isMarketAnalysis: boolean }> => {
    const url = getStoredMt5BridgeUrl();
    if (!url) return { context: '', isMarketAnalysis: false };
    const lower = query.toLowerCase();
    const { symbol: matchedSymbol, timeframe: requestedTf } = parseMt5SymbolAndTimeframe(query);
    const isExplicitLiveDataOrAction =
      /\b(?:my\s+(?:mt5|account|balance|equity|margin|positions?|trades?|orders?|history)|yanjye|zanjye|live|current|right\s+now|ubu|check|rebye|ndebe|open\s+(?:a\s+)?(?:buy|sell|trade|order)|close\s+(?:my\s+)?(?:trade|position|order)|modify\s+(?:my\s+)?(?:trade|position|sl|tp)|place\s+(?:a\s+)?(?:buy|sell|order)|execute\s+(?:buy|sell|trade))\b/i.test(
        lower
      );
    const isEducationalLesson =
      !matchedSymbol &&
      !isExplicitLiveDataOrAction &&
      /\b(?:ni\s+iki|bivuga\s+iki|bisobanura\s+iki|sobanura|nsobanurira|nyigisha|unyigishe|nshaka\s+kwiga|what\s+is|what\s+are|explain|teach|define|how\s+does|how\s+do|difference\s+between|demo\s+account|c['’]?est\s+quoi|qu['’]?est[- ]ce\s+que|explique|apprends)\b/i.test(
        lower
      );
    if (isEducationalLesson) return { context: '', isMarketAnalysis: false };

    const isMt5Query =
      Boolean(matchedSymbol) ||
      /\b(?:mt5|metatrader|account|balance|equity|positions|trades|history|deal|deals|order|orders|ticket|sl|tp|konti|amateka|urwunguko)\b/i.test(lower);
    if (!isMt5Query) return { context: '', isMarketAnalysis: false };

    const isMarketAnalysis = Boolean(matchedSymbol);
    const wantsHistory = /\b(?:history|closed|past|deal|deals|amateka|zarangiye|byarangiye)\b/i.test(lower);
    const wantsOrders = /\b(?:order|orders|pending|limit|stop\s+order)\b/i.test(lower);

    try {
      const [account, positions, history, orders] = await Promise.all([
        fetchMt5BridgeAccount().catch(() => null),
        fetchMt5BridgePositions().catch(() => []),
        wantsHistory ? fetchMt5BridgeHistory(7).catch(() => []) : Promise.resolve([]),
        wantsOrders ? fetchMt5BridgeOrders().catch(() => []) : Promise.resolve([]),
      ]);

      let symbolLiveContext = '';
      if (matchedSymbol) {
        const htf = MT5_HIGHER_TIMEFRAME[requestedTf];
        const fetchHtf = htf !== requestedTf;
        const [tick, primaryCandles, htfCandles] = await Promise.all([
          fetchMt5BridgeTick(matchedSymbol).catch(() => null),
          fetchMt5BridgeCandles(matchedSymbol, requestedTf, 100).catch(() => []),
          fetchHtf ? fetchMt5BridgeCandles(matchedSymbol, htf, 60).catch(() => []) : Promise.resolve([]),
        ]);

        if (tick) {
          symbolLiveContext += `\nTICK ${matchedSymbol}: bid=${tick.bid} ask=${tick.ask} spread=${tick.spread_points}pts`;
        }

        const primarySummary = summarizeMt5Candles(matchedSymbol, requestedTf, primaryCandles, {
          digits: tick?.digits,
          currentPrice: tick?.bid,
          includeRecentRows: 10,
        });
        if (primarySummary) {
          symbolLiveContext += `\n${primarySummary}`;
        }

        if (fetchHtf && htfCandles.length > 0) {
          const htfSummary = summarizeMt5Candles(matchedSymbol, htf, htfCandles, {
            digits: tick?.digits,
            currentPrice: tick?.bid,
            includeRecentRows: 0,
          });
          if (htfSummary) {
            symbolLiveContext += `\nHTF ${htfSummary}`;
          }
        }
      }

      const accSummary = account
        ? `ACC: ${account.mode} ${account.server} bal=${account.balance}${account.currency} eq=${account.equity} pnl=${account.profit} free=${account.margin_free} lev=1:${account.leverage}`
        : '';

      const posSummary = positions && positions.length > 0
        ? `POS(${positions.length}): ` + positions.slice(0, 8).map((p: any) =>
            `#${p.ticket} ${p.symbol} ${p.side} ${p.volume} @${p.price_open}->${p.price_current} SL=${p.sl} TP=${p.tp} pnl=${p.profit}`
          ).join('; ')
        : `POS: none`;

      const ordersSummary = wantsOrders
        ? (orders.length > 0
            ? `\nORD(${orders.length}): ` + orders.slice(0, 8).map((o: any) =>
                `#${o.ticket ?? o.order} ${o.symbol} ${o.type ?? o.side ?? ''} ${o.volume ?? ''} @${o.price_open ?? o.price ?? ''} SL=${o.sl ?? 0} TP=${o.tp ?? 0}`
              ).join('; ')
            : `\nORD: none`)
        : '';

      const historySummary = wantsHistory
        ? (history.length > 0
            ? `\nHIST7D(${history.length}): ` + history.slice(-10).map((d: any) =>
                `#${d.ticket ?? d.deal ?? ''} ${d.symbol ?? ''} ${d.side ?? d.type ?? ''} ${d.volume ?? ''} @${d.price ?? ''} pnl=${d.profit ?? 0}`
              ).join('; ')
            : `\nHIST7D: none`)
        : '';

      let cachedFxNewsBlock = '';
      if (isMarketAnalysis) {
        const fxHeadlines = extractCachedForexHeadlines(5);
        if (fxHeadlines.length > 0) {
          cachedFxNewsBlock = `\nFX_NEWS:\n` + fxHeadlines.map((h) => `- ${h}`).join('\n');
        }
      }

      const analysisGuide = isMarketAnalysis
        ? `\nGUIDE: Combine live MT5 technicals above with macro/fundamental drivers (live Google Search if available + FX_NEWS above). Reply concisely and objectively in the user's language with: Technical Bias, Fundamental Drivers, Key Levels, Entry, SL, TP, R:R, Invalidation, Risk Note. No mentor lecturing. If concrete BUY/SELL, append one valid mt5_signal JSON block.`
        : `\nGUIDE: Answer concisely using ONLY the live MT5 account/position data above.`;

      return {
        context: [accSummary, posSummary].filter(Boolean).join('\n') + ordersSummary + historySummary + symbolLiveContext + cachedFxNewsBlock + analysisGuide,
        isMarketAnalysis,
      };
    } catch (err) {
      console.warn('Failed to fetch live MT5 bridge context for query:', err);
      return {
        context: `MT5 Bridge error: ${err instanceof Error ? err.message : String(err)}`,
        isMarketAnalysis,
      };
    }
  };

  const enrichAssistantReplyWithVisuals = async (params: {
    userMessage: string;
    assistantText: string;
    targetSessionId: number;
    targetMsgId: string;
    abortSignal?: AbortSignal;
    isDedicatedChannel?: boolean;
    isMt5Context?: boolean;
    hasAttachments?: boolean;
    hasAudio?: boolean;
  }): Promise<void> => {
    const {
      userMessage,
      assistantText,
      targetSessionId,
      targetMsgId,
      abortSignal,
      isDedicatedChannel,
      isMt5Context,
      hasAttachments,
      hasAudio,
    } = params;
    if (
      !assistantText ||
      hasAudio ||
      abortSignal?.aborted ||
      !shouldIncludeVisualAnswers({
        userMessage,
        assistantMarkdown: assistantText,
        hasAttachments,
        isDedicatedChannel,
        isMt5Context,
      })
    ) {
      return;
    }

    const visualQueries = extractVisualQueries(userMessage, assistantText);
    if (visualQueries.length === 0) {
      console.warn('[InlineIMG] deterministic fallback extracted 0 visual queries:', { userMessage });
      return;
    }

    console.info('[InlineIMG] deterministic fallback fetching images:', visualQueries.map((q) => q.query));
    const foundImages = await fetchRelevantAnswerImages(visualQueries, 4, 4800, abortSignal);
    if (!foundImages || foundImages.length === 0 || abortSignal?.aborted) {
      console.warn('[InlineIMG] deterministic fallback returned 0 images:', { queries: visualQueries.map((q) => q.query) });
      return;
    }

    const enriched = insertImagesIntoMarkdown(assistantText, foundImages);
    if (enriched === assistantText) return;
    console.info('[InlineIMG] deterministic fallback inserted images:', foundImages.length);

    const applyVisualUpdate = (list: Message[]) =>
      list.map((m) =>
        m.id === targetMsgId && !m.text.includes('visual-ref:') ? { ...m, text: enriched } : m
      );

    const nextSnapshot = latestSessionsRef.current.map((s) =>
      s.id === targetSessionId ? { ...s, messages: applyVisualUpdate(s.messages) } : s
    );
    latestSessionsRef.current = nextSnapshot;
    saveChatHistory(nextSnapshot);

    if (currentSessionIdRef.current === targetSessionId) {
      setMessages((prevMsgs) => applyVisualUpdate(prevMsgs));
    }
    setSessions((prevSessions) =>
      prevSessions.map((s) =>
        s.id === targetSessionId ? { ...s, messages: applyVisualUpdate(s.messages) } : s
      )
    );
  };

  const handleSendMessage = async (
    overrideInput?: string,
    overrideAttachment?: AttachmentItem | Blob,
    audioBase64?: string,
    audioMimeType?: string,
    audioUrl?: string,
    sendOptions?: {
      hiddenPromptContext?: string;
      skipExplicitMcqRouting?: boolean;
      preferredLanguage?: McqLanguage;
      isTutorContinuation?: boolean;
      isIntakeSubmission?: boolean;
      topicHintOverride?: string;
    }
  ) => {
    const activeSessionIdForSend = currentSessionIdRef.current ?? currentSessionId;
    const getTargetSessionMessages = (): Message[] =>
      latestSessionsRef.current.find((s) => s.id === activeSessionIdForSend)?.messages ?? [];
    const sessionMessagesForSend = getTargetSessionMessages();
    const channelContextForSend: 'forex' | 'news' | undefined =
      activeSessionIdForSend === FOREX_CHANNEL_SESSION_ID
        ? 'forex'
        : activeSessionIdForSend === NEWS_CHANNEL_SESSION_ID
          ? 'news'
          : undefined;
    let textToSend = overrideInput !== undefined ? overrideInput : (composerRef.current?.getText() || '');
    if (textToSend.trim() === '' && attachedImages.length === 0 && !attachedImage && !overrideAttachment) return;

    // Abort only an existing in-flight request for THIS chat — never cancel other chats running in parallel!
    abortControllersByChatRef.current.get(activeSessionIdForSend)?.abort();
    streamersByChatRef.current.get(activeSessionIdForSend)?.cancel();
    streamersByChatRef.current.delete(activeSessionIdForSend);
    const abortController = new AbortController();
    abortControllersByChatRef.current.set(activeSessionIdForSend, abortController);
    setChatGenerating(activeSessionIdForSend, true);

    const markUserMessagesReadInChat = () => {
      const applyRead = (list: Message[]) =>
        list.map((msg) => (msg.sender === 'user' ? { ...msg, status: 'read' as MessageStatus } : msg));
      latestSessionsRef.current = latestSessionsRef.current.map((s) =>
        s.id === activeSessionIdForSend ? { ...s, messages: applyRead(s.messages) } : s
      );
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSessionIdForSend ? { ...s, messages: applyRead(s.messages) } : s))
      );
      if (currentSessionIdRef.current === activeSessionIdForSend) {
        setMessages((prev) => applyRead(prev));
      }
    };
    const patchMessageInTargetChat = (
      targetMsgId: string,
      patch: (m: Message) => Message,
      fallbackCreate?: () => Message
    ) => {
      const applyPatch = (list: Message[]) => {
        const exists = list.some((m) => m.id === targetMsgId);
        if (exists) return list.map((m) => (m.id === targetMsgId ? patch(m) : m));
        return fallbackCreate ? [...list, fallbackCreate()] : list;
      };
      latestSessionsRef.current = latestSessionsRef.current.map((s) =>
        s.id === activeSessionIdForSend ? { ...s, messages: applyPatch(s.messages) } : s
      );
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSessionIdForSend ? { ...s, messages: applyPatch(s.messages) } : s))
      );
      if (currentSessionIdRef.current === activeSessionIdForSend) {
        setMessages((prev) => applyPatch(prev));
      }
    };
    composerRef.current?.clear();
    const selectedAttachments = overrideAttachment
      ? [overrideAttachment]
      : [...attachedImages, ...(attachedImage ? [attachedImage] : [])];
    const currentAttachment = selectedAttachments[0];
    const currentAttachmentMimeType = currentAttachment instanceof Blob
      ? currentAttachment.type
      : currentAttachment?.mimeType;
    const screenFrame = screenSharingActive ? latestScreenFrameRef.current : null;
    const attachmentsForSend = screenFrame
      ? [...selectedAttachments, screenFrame]
      : selectedAttachments;
    setAttachedImages([]);
    setAttachedImage(null);

    const userImages: string[] = [];
    for (const att of selectedAttachments) {
      if (att && !(att instanceof Blob)) {
        const mime = (att.mimeType || '').toLowerCase();
        if (mime.startsWith('image/') && att.base64) {
          userImages.push(att.base64);
        }
      }
    }

    const userMessageId = Date.now().toString();
    const userMessage: Message = {
      id: userMessageId,
      text: textToSend,
      sender: 'user',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      image: userImages[0] || (currentAttachmentMimeType?.startsWith('image/') && !(currentAttachment instanceof Blob)
        ? currentAttachment.base64
        : undefined),
      images: userImages.length > 0 ? userImages : undefined,
      audioUrl: audioUrl || (currentAttachmentMimeType?.startsWith('audio/') && currentAttachment instanceof Blob
        ? URL.createObjectURL(currentAttachment)
        : undefined),
      document: currentAttachment && !(currentAttachment instanceof Blob) && !currentAttachmentMimeType?.startsWith('image/') && !currentAttachmentMimeType?.startsWith('audio/') ? {
        type: currentAttachmentMimeType === 'application/pdf' ? 'pdf' : 'docx',
        name: currentAttachment.name || 'Document',
        size: currentAttachment.size || 'Document',
      } : undefined,
      status: 'delivered' as MessageStatus,
    };
    
    updateSessionMessages([...sessionMessagesForSend, userMessage], activeSessionIdForSend);
    requestAnimationFrame(() => scrollChatIfNearBottom(true));

    // Auto-save user-attached images & documents to per-user Firestore Library
    const activeLibraryUid = auth.currentUser?.uid || authUid;
    if (activeLibraryUid && selectedAttachments.length > 0) {
      void (async () => {
        for (const attItem of selectedAttachments) {
          if (!attItem || attItem instanceof Blob) continue;
          const mime = attItem.mimeType || '';
          const attName = attItem.name || (mime.startsWith('image/') ? 'Chat_Image.jpg' : 'Chat_Document');
          if (mime.startsWith('image/') && attItem.base64) {
            await upsertLibraryItemInCloud(activeLibraryUid, {
              title: attName,
              fileName: attName,
              kind: 'image',
              mimeType: mime,
              sizeLabel: attItem.size || 'Image',
              folderName: 'Images',
              source: 'chat_upload',
              imageUrl: attItem.base64,
              textContent: attItem.textContent,
            }).catch(() => undefined);
          } else if (!mime.startsWith('audio/') && (attItem.textContent || attItem.base64)) {
            let docText = attItem.textContent || '';
            if (!docText && mime === 'application/pdf' && attItem.base64) {
              docText = await extractLibraryFileContentViaApi({
                base64: attItem.base64,
                mimeType: mime,
                fileName: attName,
              });
            }
            await upsertLibraryItemInCloud(activeLibraryUid, {
              title: attName,
              fileName: attName,
              kind: 'document',
              mimeType: mime || 'application/octet-stream',
              sizeLabel: attItem.size || 'Document',
              folderName: 'Documents',
              source: 'chat_upload',
              fileDataUrl: attItem.base64,
              textContent: docText || undefined,
            }).catch(() => undefined);
          }
        }
      })();
    }


    // Handle Kevin Creator Photo Requests
    if (!sendOptions?.isTutorContinuation && isKevinPhotoRequest(textToSend) && selectedAttachments.length === 0) {
      try {
        setChatTyping(activeSessionIdForSend, true);
        markUserMessagesReadInChat();
        
        const { url: kevinPhotoUrl, caption } = getKevinPhotoUrl();
        const aiMessageId = (Date.now() + 1).toString();
        
        const aiReplyText = `${caption}\n\n![Uwumukiza Kevin](${kevinPhotoUrl})`;

        const aiMessage: Message = {
          id: aiMessageId,
          text: aiReplyText,
          sender: 'kevin',
          image: kevinPhotoUrl,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'read' as MessageStatus
        };

        const newMessages = [...sessionMessagesForSend, userMessage, aiMessage];
        const updatedPhotoSession = updateSessionMessages(newMessages, activeSessionIdForSend);
        const immediateUid = auth.currentUser?.uid;
        if (immediateUid && updatedPhotoSession) {
          void syncSingleChatSessionToCloudNow(immediateUid, updatedPhotoSession).catch(() => undefined);
        }
        playWhatsAppSound('receive');
        return;
      } catch (err) {
        console.warn("Kevin photo request handler error:", err);
      } finally {
        if (abortControllersByChatRef.current.get(activeSessionIdForSend) === abortController) {
          abortControllersByChatRef.current.delete(activeSessionIdForSend);
        }
        setChatTyping(activeSessionIdForSend, false);
        setChatGenerating(activeSessionIdForSend, false);
      }
    }

    // Document Intelligence & Generation Routing (runs BEFORE image generation so "PDF about photography" is never hijacked)
    if (!sendOptions?.skipExplicitMcqRouting && !audioBase64 && textToSend.trim().length > 0) {
      const docAttachmentsForIntent = selectedAttachments
        .filter((att): att is AttachmentItem => Boolean(att && !(att instanceof Blob)))
        .filter((att) =>
          isDocumentAttachment({
            name: att.name || '',
            mimeType: att.mimeType,
          })
        );

      const previousDocNames = sessionMessagesForSend
        .filter((m) => m.document?.name)
        .slice(-4)
        .map((m) => m.document!.name);

      const recentIntentMessages: DocumentIntentContextMessage[] = sessionMessagesForSend
        .slice(-4)
        .map((m) => ({
          sender: m.sender === 'user' ? 'user' : 'assistant',
          text: String(m.text || '').slice(0, 350),
          documentName: m.document?.name,
          generatedFormat: m.generatedDocument?.format,
        }));

      const latestAssistantText =
        [...sessionMessagesForSend]
          .reverse()
          .find((m) => m.sender === 'kevin' && typeof m.text === 'string' && m.text.trim().length > 0)
          ?.text || '';

      setChatTyping(activeSessionIdForSend, true);
      let docIntent: Awaited<ReturnType<typeof resolveDocumentIntentWithFallback>> = {
        intent: 'NONE',
        shouldGenerateFile: false,
        usesUploadedSources: false,
        requestedLanguage: 'en',
        confidence: 0,
        exportsPreviousResponse: false,
        classificationSource: 'deterministic_fallback',
        reason: 'Fallback to normal chat after intent check timeout or error.',
      };
      try {
        docIntent = await Promise.race([
          resolveDocumentIntentWithFallback({
            message: textToSend,
            attachments: docAttachmentsForIntent.map((att) => ({
              name: att.name || 'document',
              mimeType: att.mimeType,
            })),
            previousDocumentNames: previousDocNames,
            recentMessages: recentIntentMessages,
            hasPreviousAssistantResponse: Boolean(latestAssistantText.trim()),
            conversationLanguageHint: 'en',
            customApiKeys: getGeminiApiKeysArray(),
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Document intent check timed out')), 7000)
          ),
        ]);
      } catch (intentErr) {
        console.warn('Document intent check skipped/timed out, continuing as normal chat:', intentErr);
      }

      if (
        !channelContextForSend &&
        docIntent.intent === 'AMBIGUOUS_DOCUMENT_REQUEST' &&
        docIntent.clarificationQuestion
      ) {
        const aiMessage: Message = {
          id: (Date.now() + 1).toString(),
          text: docIntent.clarificationQuestion,
          sender: 'kevin',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'read' as MessageStatus,
        };
        markUserMessagesReadInChat();
        const updatedClarifySession = updateSessionMessages([...sessionMessagesForSend, userMessage, aiMessage], activeSessionIdForSend);
        const immediateUid = auth.currentUser?.uid;
        if (immediateUid && updatedClarifySession) {
          void syncSingleChatSessionToCloudNow(immediateUid, updatedClarifySession).catch(() => undefined);
        }
        playWhatsAppSound('receive');
        if (abortControllersByChatRef.current.get(activeSessionIdForSend) === abortController) {
          abortControllersByChatRef.current.delete(activeSessionIdForSend);
        }
        setChatTyping(activeSessionIdForSend, false);
        setChatGenerating(activeSessionIdForSend, false);
        return;
      }

      if (
        docIntent.shouldGenerateFile &&
        (docIntent.intent === 'CREATE_DOCUMENT' ||
          docIntent.intent === 'EDIT_DOCUMENT' ||
          docIntent.intent === 'CONVERT_DOCUMENT' ||
          docIntent.intent === 'CREATE_FROM_SOURCE_DOCUMENT')
      ) {
        try {
          setChatTyping(activeSessionIdForSend, true);
          markUserMessagesReadInChat();

          if (
            (docIntent.intent === 'CONVERT_DOCUMENT' ||
              docIntent.intent === 'EDIT_DOCUMENT' ||
              docIntent.intent === 'CREATE_FROM_SOURCE_DOCUMENT') &&
            docAttachmentsForIntent.length === 0
          ) {
            throw new Error(
              docIntent.requestedLanguage === 'rw'
                ? 'Nyamuneka ongera ushyiremo dosiye ushaka ko mpindura cyangwa nkosora.'
                : docIntent.requestedLanguage === 'fr'
                  ? 'Veuillez joindre le document que vous souhaitez modifier, convertir ou utiliser comme source.'
                  : 'Please attach the document you would like me to edit, convert, or use as the source.'
            );
          }

          // Pass ONLY the latest assistant message text when user explicitly asked to export it
          const previousAssistantContent = docIntent.exportsPreviousResponse ? latestAssistantText : '';

          if (docIntent.exportsPreviousResponse && !previousAssistantContent.trim() && docAttachmentsForIntent.length === 0) {
            throw new Error(
              docIntent.requestedLanguage === 'rw'
                ? 'Nta gisubizo cyabanjirije iki kiriho cyo gushyira muri dosiye. Nyamuneka andika ingingo wifuza cyangwa ushyiremo dosiye.'
                : docIntent.requestedLanguage === 'fr'
                  ? 'Aucun contenu précédent à exporter. Veuillez préciser le sujet ou joindre un document.'
                  : 'There is no previous response to export yet. Please tell me what topic or content to include in this document.'
            );
          }

          const fmtUpper = (docIntent.targetFormat || 'pdf').toUpperCase();
          const stagesRw = [
            'Gusesengura icyifuzo cyawe...',
            ...(docIntent.usesUploadedSources ? ['Gusoma dosiye zoherejwe...'] : []),
            ...(docIntent.intent === 'CONVERT_DOCUMENT'
              ? [`Guhindura dosiye mu buryo bwa ${fmtUpper}...`]
              : docIntent.intent === 'EDIT_DOCUMENT'
                ? ['Gukosora ibirimo no kubika kopi nshya...']
                : ['Gutegura ibirimo n\'ishusho y\'umwuga...']),
            `Gukora no kugenzura dosiye ya ${fmtUpper}...`,
          ];
          const stagesFr = [
            'Analyse de votre demande...',
            ...(docIntent.usesUploadedSources ? ['Lecture des documents source...'] : []),
            ...(docIntent.intent === 'CONVERT_DOCUMENT'
              ? [`Conversion vers le format ${fmtUpper}...`]
              : docIntent.intent === 'EDIT_DOCUMENT'
                ? ['Application des modifications demandées...']
                : ['Organisation du contenu et mise en forme...']),
            `Génération et validation du fichier ${fmtUpper}...`,
          ];
          const stagesEn = [
            'Understanding your request...',
            ...(docIntent.usesUploadedSources ? ['Processing source documents...'] : []),
            ...(docIntent.intent === 'CONVERT_DOCUMENT'
              ? [`Converting document structure to ${fmtUpper}...`]
              : docIntent.intent === 'EDIT_DOCUMENT'
                ? ['Applying requested edits to a new copy...']
                : ['Organizing content and applying professional formatting...']),
            `Generating and validating ${fmtUpper} file...`,
          ];
          setAiThinkingSteps(
            docIntent.requestedLanguage === 'rw'
              ? stagesRw
              : docIntent.requestedLanguage === 'fr'
                ? stagesFr
                : stagesEn
          );
          setActiveThinkingStepIdx(0);

          if (getGeminiApiKeysArray().length === 0 && apiKeysHydrationPromiseRef.current) {
            await Promise.race([
              apiKeysHydrationPromiseRef.current.catch(() => {}),
              new Promise<void>((resolve) => setTimeout(resolve, 900)),
            ]);
          }

          const serializedAttachments = docIntent.usesUploadedSources
            ? docAttachmentsForIntent.map((att) => ({
                name: att.name || 'document',
                mimeType: att.mimeType,
                base64: att.base64,
                textContent: att.textContent,
              }))
            : [];

          const aiMessageId = (Date.now() + 1).toString();
          const docResult = await requestMultiFormatDocumentGeneration({
            message: textToSend,
            intentInfo: docIntent,
            attachments: serializedAttachments,
            previousDocumentNames: previousDocNames,
            recentMessages: recentIntentMessages,
            previousAssistantContent,
            ownerUid: auth.currentUser?.uid || authUid || null,
            chatId: activeSessionIdForSend != null ? String(activeSessionIdForSend) : null,
            messageId: aiMessageId,
            customApiKeys: getGeminiApiKeysArray(),
          });
          const primaryArtifact = docResult.artifacts[0];
          const completionText = docResult.message;

          const aiMessage: Message = {
            id: aiMessageId,
            text:
              completionText ||
              (docIntent.requestedLanguage === 'rw'
                ? `Dosiye yawe **${primaryArtifact.fileName}** yakozwe neza.`
                : docIntent.requestedLanguage === 'fr'
                  ? `Votre fichier **${primaryArtifact.fileName}** a été généré avec succès.`
                  : `Your file **${primaryArtifact.fileName}** has been created successfully.`),
            sender: 'kevin',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'read' as MessageStatus,
            generatedDocument: primaryArtifact,
            ...(docResult.artifacts.length > 1 ? { generatedDocuments: docResult.artifacts } : {}),
          };
          const updatedDocSession = updateSessionMessages([...sessionMessagesForSend, userMessage, aiMessage], activeSessionIdForSend);
          const docSyncUid = auth.currentUser?.uid;
          if (docSyncUid && updatedDocSession) {
            void syncSingleChatSessionToCloudNow(docSyncUid, updatedDocSession).catch((syncErr) => {
              console.warn('Immediate generated document cloud sync warning:', syncErr);
            });
          }
          playWhatsAppSound('receive');
          return;
        } catch (docErr) {
          const errMsg = docErr instanceof Error ? docErr.message : 'Document generation error.';
          const aiErrMessage: Message = {
            id: (Date.now() + 1).toString(),
            text:
              docIntent.requestedLanguage === 'rw'
                ? `Ntibyakunze gukora dosiye: ${errMsg}`
                : docIntent.requestedLanguage === 'fr'
                  ? `Impossible de créer le document : ${errMsg}`
                  : `Could not create document: ${errMsg}`,
            sender: 'kevin',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'read' as MessageStatus,
          };
          updateSessionMessages([...sessionMessagesForSend, userMessage, aiErrMessage], activeSessionIdForSend);
          return;
        } finally {
          if (abortControllersByChatRef.current.get(activeSessionIdForSend) === abortController) {
            abortControllersByChatRef.current.delete(activeSessionIdForSend);
          }
          setChatTyping(activeSessionIdForSend, false);
          setChatGenerating(activeSessionIdForSend, false);
          if (currentSessionIdRef.current === activeSessionIdForSend) {
            setAiThinkingSteps([]);
          }
        }
      }
    }

    // Centralized conflict-free intent routing:
    // Priority: DOCUMENT_GENERATION (handled above) > QUIZ_GENERATION > IMAGE_GENERATION > DOCUMENT_ANALYSIS > NORMAL_CHAT
    const isRegularChatSession =
      activeSessionIdForSend !== NEWS_CHANNEL_SESSION_ID &&
      activeSessionIdForSend !== FOREX_CHANNEL_SESSION_ID;
    const latestQuizMsg = isRegularChatSession
      ? [...sessionMessagesForSend]
          .reverse()
          .find((m) => m.sender === 'kevin' && (m.mcqQuiz || loadMcqQuizFromStorage(m.id)))
      : undefined;
    const activeQuiz = latestQuizMsg
      ? latestQuizMsg.mcqQuiz || loadMcqQuizFromStorage(latestQuizMsg.id)
      : null;
    const previousAssistantMsg = isRegularChatSession
      ? [...sessionMessagesForSend].reverse().find((m) => m.sender === 'kevin')?.text || ''
      : '';
    const lastUserMessageLang = (() => {
      if (sendOptions?.preferredLanguage) return sendOptions.preferredLanguage;
      if (activeQuiz?.language) return activeQuiz.language;
      const recentUserText = [...sessionMessagesForSend]
        .reverse()
        .find((m) => m.sender === 'user' && m.text.trim().length > 3)?.text || '';
      return recentUserText ? detectMcqLanguage(recentUserText, 'en') : undefined;
    })();

    const routedIntent = classifyAppMessageIntent({
      message: textToSend,
      shouldGenerateDocumentFile: false,
      hasActiveQuiz: Boolean(activeQuiz),
      activeQuiz,
      hasAttachments: attachmentsForSend.length > 0 || selectedAttachments.length > 0,
      previousAssistantMessage: previousAssistantMsg,
      preferredLanguage: lastUserMessageLang,
    });

    // Helper: creates the standard generated image message (shared by IMAGE_GENERATION and co-requested quiz+image tasks)
    const buildGeneratedImageMessage = (rawImagePrompt: string) => {
      const cleanPrompt = cleanImagePrompt(rawImagePrompt) || rawImagePrompt;
      const imageUrl = generateAIImage(rawImagePrompt);
      const aiMessageId = (Date.now() + 2).toString();
      const lowerImg = rawImagePrompt.toLowerCase();
      const isKinyarwandaImg =
        lowerImg.includes('ifoto') ||
        lowerImg.includes('shushanya') ||
        lowerImg.includes('kora') ||
        lowerImg.includes('igishushanyo');
      const aiReplyText = isKinyarwandaImg
        ? `🎨 **Ifoto yawe irabonetse:**\n*« ${cleanPrompt} »*\n\n![${cleanPrompt}](${imageUrl})`
        : `🎨 **Here is your generated image:**\n*« ${cleanPrompt} »*\n\n![${cleanPrompt}](${imageUrl})`;
      const aiMessage: Message = {
        id: aiMessageId,
        text: aiReplyText,
        sender: 'kevin',
        image: imageUrl,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: 'read' as MessageStatus,
      };
      return { aiMessage, aiMessageId, cleanPrompt, imageUrl };
    };

    // 1. Handle QUIZ_GENERATION FIRST (before image generation!) — skipped during guided Continue/Bikomeze tutor turns
    if (!sendOptions?.skipExplicitMcqRouting && isRegularChatSession && routedIntent.primaryIntent === 'QUIZ_GENERATION') {
      const mcqIntent = routedIntent.mcqIntent;

      // Follow-up: explain that answer (routes to normal AI chat with exact quiz context!)
      if (mcqIntent.action === 'explain_last' && activeQuiz) {
        textToSend = buildExplainAnswerPrompt(activeQuiz);
      } else if (mcqIntent.action === 'retry_wrong' && activeQuiz) {
        const retryQuiz = buildRetryWrongQuiz(activeQuiz);
        const aiMessageId = (Date.now() + 1).toString();
        if (retryQuiz) {
          saveMcqQuizToStorage(aiMessageId, retryQuiz);
          const aiMsg: Message = {
            id: aiMessageId,
            text: buildMcqFallbackText(retryQuiz),
            sender: 'kevin',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'read' as MessageStatus,
            mcqQuiz: retryQuiz,
          };
          updateSessionMessages([...sessionMessagesForSend, userMessage, aiMsg], activeSessionIdForSend);
          if (abortControllersByChatRef.current.get(activeSessionIdForSend) === abortController) {
            abortControllersByChatRef.current.delete(activeSessionIdForSend);
          }
          setChatTyping(activeSessionIdForSend, false);
          setChatGenerating(activeSessionIdForSend, false);
          playWhatsAppSound('receive');
          return;
        }
        const lang = mcqIntent.language || activeQuiz.language || 'en';
        const perfectText =
          lang === 'rw'
            ? '🎉 Nta kibazo na kimwe wibeshye kuri quiz iheruka! Urashaka indi quiz ikomeye kurushaho cyangwa kuri topic nshya?'
            : lang === 'fr'
              ? '🎉 Vous n’avez fait aucune erreur sur le dernier quiz ! Souhaitez-vous un quiz plus difficile ou un nouveau sujet ?'
              : '🎉 You didn’t miss any questions on the last quiz! Would you like a harder quiz or a new topic?';
        const aiMsg: Message = {
          id: aiMessageId,
          text: perfectText,
          sender: 'kevin',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'read' as MessageStatus,
        };
        updateSessionMessages([...sessionMessagesForSend, userMessage, aiMsg], activeSessionIdForSend);
        if (abortControllersByChatRef.current.get(activeSessionIdForSend) === abortController) {
          abortControllersByChatRef.current.delete(activeSessionIdForSend);
        }
        setChatTyping(activeSessionIdForSend, false);
        setChatGenerating(activeSessionIdForSend, false);
        playWhatsAppSound('receive');
        return;
      } else if (mcqIntent.action === 'one_by_one' && activeQuiz) {
        const updatedQuiz: McqQuizSession = { ...activeQuiz, mode: 'one_by_one', updatedAt: Date.now() };
        if (latestQuizMsg) {
          updateMcqQuizState(latestQuizMsg.id, updatedQuiz, activeSessionIdForSend);
        }
        const lang = mcqIntent.language || activeQuiz.language || 'en';
        const aiMsg: Message = {
          id: (Date.now() + 1).toString(),
          text:
            lang === 'rw'
              ? '✅ Quiz yashyizwe mu buryo bwa **kimwe kimwe**! Komeza usubize ikibazo gikurikira hejuru.'
              : lang === 'fr'
                ? '✅ Le quiz est maintenant en mode **une question à la fois** ! Continuez ci-dessus.'
                : '✅ Switched to **one question at a time** mode! Continue with your quiz card above.',
          sender: 'kevin',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'read' as MessageStatus,
        };
        updateSessionMessages([...sessionMessagesForSend, userMessage, aiMsg], activeSessionIdForSend);
        if (abortControllersByChatRef.current.get(activeSessionIdForSend) === abortController) {
          abortControllersByChatRef.current.delete(activeSessionIdForSend);
        }
        setChatTyping(activeSessionIdForSend, false);
        setChatGenerating(activeSessionIdForSend, false);
        return;
      } else {
        // Generate new / pasted A-D / harder / easier / more questions quiz
        const quizLang = mcqIntent.language || detectMcqLanguage(textToSend, lastUserMessageLang || 'en');
        const isPastedEval = mcqIntent.action === 'evaluate_pasted_question' && Boolean(mcqIntent.pastedQuestion);
        try {
          setChatTyping(activeSessionIdForSend, true);
          setChatGenerating(activeSessionIdForSend, true);
          markUserMessagesReadInChat();
          setAiThinkingSteps(
            isPastedEval
              ? quizLang === 'rw'
                ? ['Gusoma ikibazo na amahitamo A–D...', 'Gushaka igisubizo cy’ukuri n’ibisobanuro...']
                : quizLang === 'fr'
                  ? ['Lecture de la question et des choix A–D...', 'Préparation de la correction interactive...']
                  : ['Reading pasted question and options A–D...', 'Building interactive quiz card and explanation...']
              : quizLang === 'rw'
                ? ['Gusesengura insanganyamatsiko n’inyandiko...', 'Gutegura ibibazo bya MCQ n’ibisobanuro...']
                : quizLang === 'fr'
                  ? ['Analyse du sujet et du contexte...', 'Génération des QCM et explications...']
                  : ['Analyzing topic and context...', 'Generating interactive MCQ quiz and explanations...']
          );
          setActiveThinkingStepIdx(0);

          if (getGeminiApiKeysArray().length === 0 && apiKeysHydrationPromiseRef.current) {
            await Promise.race([
              apiKeysHydrationPromiseRef.current.catch(() => {}),
              new Promise<void>((resolve) => setTimeout(resolve, 900)),
            ]);
          }

          let generatedQuiz: McqQuizSession;
          if (isPastedEval && mcqIntent.pastedQuestion) {
            generatedQuiz = await evaluatePastedMcqQuestion({
              pasted: mcqIntent.pastedQuestion,
              language: quizLang,
              difficulty: mcqIntent.difficulty || 'intermediate',
              topic: mcqIntent.topic,
            });
          } else {
            const currentSignedInUid = auth.currentUser?.uid || authUid;
            const { effectiveAttachments } = mcqIntent.usesDocumentOrContext
              ? await Promise.race([
                  prepareContextAttachmentsForPrompt(textToSend, attachmentsForSend, currentSignedInUid),
                  new Promise<{ effectiveAttachments: typeof attachmentsForSend; driveNeedsReconnect: boolean }>((resolve) =>
                    setTimeout(() => resolve({ effectiveAttachments: attachmentsForSend, driveNeedsReconnect: false }), 10_000)
                  ),
                ])
              : { effectiveAttachments: attachmentsForSend };

            const recentConv = sessionMessagesForSend.slice(-8).map((m) => ({ sender: m.sender, text: m.text }));
            const excludeQuestions =
              mcqIntent.action === 'more_questions' && activeQuiz
                ? activeQuiz.questions.map((q) => q.question)
                : mcqIntent.action === 'harder' && activeQuiz
                  ? activeQuiz.questions.map((q) => q.question)
                  : undefined;

            const rawAttList = Array.isArray(effectiveAttachments)
              ? effectiveAttachments
              : effectiveAttachments
                ? [effectiveAttachments]
                : [];
            const mcqAttachments = rawAttList
              .filter((att): att is Exclude<typeof att, Blob> => Boolean(att && !(att instanceof Blob)))
              .map((att) => ({
                name: att.name,
                mimeType: att.mimeType,
                base64: att.base64,
                textContent: att.textContent,
              }));

            generatedQuiz = await generateMcqQuiz({
              userMessage: textToSend,
              topic: mcqIntent.topic || (mcqIntent.action !== 'new_quiz' ? activeQuiz?.topic : undefined),
              questionCount: mcqIntent.questionCount,
              difficulty: mcqIntent.difficulty || activeQuiz?.difficulty || 'intermediate',
              language: quizLang,
              mode: mcqIntent.mode || 'batch',
              allowMultiple: mcqIntent.allowMultiple,
              recentMessages: recentConv,
              attachments: mcqAttachments,
              excludeQuestions,
              sourceSummary: mcqAttachments.length > 0 ? mcqAttachments[0]?.name : undefined,
            });
          }

          const aiMessageId = (Date.now() + 1).toString();
          saveMcqQuizToStorage(aiMessageId, generatedQuiz);

          const aiQuizMessage: Message = {
            id: aiMessageId,
            text: buildMcqFallbackText(generatedQuiz),
            sender: 'kevin',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'read' as MessageStatus,
            mcqQuiz: generatedQuiz,
          };

          const replyBatch: Message[] = [aiQuizMessage];

          // If user explicitly co-requested BOTH a quiz AND a separate image in the same prompt,
          // keep both tasks separate and append the generated image as its own message.
          if (routedIntent.alsoGenerateImage && routedIntent.imagePrompt) {
            try {
              const { aiMessage: imgMsg, aiMessageId: imgId, cleanPrompt: imgTitle, imageUrl: imgUrl } =
                buildGeneratedImageMessage(routedIntent.imagePrompt);
              replyBatch.push(imgMsg);
              const activeImgLibUid = auth.currentUser?.uid || authUid;
              if (activeImgLibUid && imgUrl) {
                void upsertLibraryItemInCloud(activeImgLibUid, {
                  itemId: `lib_gen_${imgId}`,
                  title: imgTitle.slice(0, 120),
                  fileName: `${imgTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60) || 'ai_image'}.jpg`,
                  kind: 'image',
                  mimeType: 'image/jpeg',
                  sizeLabel: 'AI Image',
                  folderName: 'AI Generated',
                  source: 'ai_generated',
                  imageUrl: imgUrl,
                }).catch(() => undefined);
              }
            } catch (coImgErr) {
              console.warn('Optional co-requested image generation failed:', coImgErr);
            }
          }

          updateSessionMessages([...sessionMessagesForSend, userMessage, ...replyBatch], activeSessionIdForSend);
          playWhatsAppSound('receive');
          return;
        } catch (mcqErr) {
          const errMsg = mcqErr instanceof Error ? mcqErr.message : 'Quiz generation error.';
          const aiErrMessage: Message = {
            id: (Date.now() + 1).toString(),
            text:
              quizLang === 'rw'
                ? `⚠️ Ntibyakunze gutegura quiz ya MCQ: ${errMsg}`
                : quizLang === 'fr'
                  ? `⚠️ Impossible de générer le quiz QCM : ${errMsg}`
                  : `⚠️ Could not generate the MCQ quiz: ${errMsg}`,
            sender: 'kevin',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'read' as MessageStatus,
          };
          updateSessionMessages([...sessionMessagesForSend, userMessage, aiErrMessage], activeSessionIdForSend);
          return;
        } finally {
          if (abortControllersByChatRef.current.get(activeSessionIdForSend) === abortController) {
            abortControllersByChatRef.current.delete(activeSessionIdForSend);
          }
          setChatTyping(activeSessionIdForSend, false);
          setChatGenerating(activeSessionIdForSend, false);
          if (currentSessionIdRef.current === activeSessionIdForSend) {
            setAiThinkingSteps([]);
          }
        }
      }
    }

    // 2. Handle IMAGE_GENERATION ONLY when user explicitly requested an image (never quizzes or doc exports)
    if (!sendOptions?.skipExplicitMcqRouting && routedIntent.primaryIntent === 'IMAGE_GENERATION' && selectedAttachments.length === 0) {
      try {
        setChatTyping(activeSessionIdForSend, true);
        markUserMessagesReadInChat();

        const { aiMessage, aiMessageId, cleanPrompt, imageUrl } = buildGeneratedImageMessage(textToSend);

        const newMessages = [...sessionMessagesForSend, userMessage, aiMessage];
        const updatedImgSession = updateSessionMessages(newMessages, activeSessionIdForSend);
        const immediateUid = auth.currentUser?.uid;
        if (immediateUid && updatedImgSession) {
          void syncSingleChatSessionToCloudNow(immediateUid, updatedImgSession).catch(() => undefined);
        }
        playWhatsAppSound('receive');
        const activeImgLibUid = auth.currentUser?.uid || authUid;
        if (activeImgLibUid && imageUrl) {
          void upsertLibraryItemInCloud(activeImgLibUid, {
            itemId: `lib_gen_${aiMessageId}`,
            title: cleanPrompt.slice(0, 120),
            fileName: `${cleanPrompt.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60) || 'ai_image'}.jpg`,
            kind: 'image',
            mimeType: 'image/jpeg',
            sizeLabel: 'AI Image',
            folderName: 'AI Generated',
            source: 'ai_generated',
            imageUrl,
          }).catch(() => undefined);
        }
        return;
      } catch (imgErr) {
        console.warn("AI Image Generation failed, proceeding with text response:", imgErr);
      } finally {
        if (abortControllersByChatRef.current.get(activeSessionIdForSend) === abortController) {
          abortControllersByChatRef.current.delete(activeSessionIdForSend);
        }
        setChatTyping(activeSessionIdForSend, false);
        setChatGenerating(activeSessionIdForSend, false);
      }
    }

    try {
      const msgLowerText = textToSend.toLowerCase();
      const hasAttsForSend = attachmentsForSend.length > 0;
      const isDriveOrLibraryExplicit =
        /\b(?:library|drive|google\s*drive|nabitse|byabitswe|muri\s*library|muri\s*drive)\b/i.test(msgLowerText);

      if (currentSessionIdRef.current === activeSessionIdForSend) {
        setAiThinkingSteps(
          hasAttsForSend
            ? [
                "Gusoma no gusesengura ifoto cyangwa dosiye yoherejwe...",
                "Gutegura igisubizo byihuse...",
              ]
            : channelContextForSend
              ? [
                  "Gushakisha amakuru mashya kuri Google...",
                  "Gusesengura no gutegura igisubizo cyuzuye...",
                ]
              : isDriveOrLibraryExplicit
                ? [
                    "Gushakisha muri dosiye...",
                    "Gutegura igisubizo...",
                  ]
                : [
                    "Gusesengura icyo usabye...",
                    "Gutegura igisubizo cyiza kandi cyihuse...",
                  ]
        );
        setActiveThinkingStepIdx(0);
      }

      setChatTyping(activeSessionIdForSend, true);
      // Immediately mark user messages as read when AI starts processing
      markUserMessagesReadInChat();
      
      let aiReplyText = "";
      const aiMessageId = (Date.now() + 1).toString();

      const currentSignedInUid = auth.currentUser?.uid || authUid;

      const isElectronClient = isElectronDesktopRuntime();
      if (getGeminiApiKeysArray().length === 0 && apiKeysHydrationPromiseRef.current) {
        await Promise.race([
          apiKeysHydrationPromiseRef.current.catch(() => {}),
          new Promise<void>((resolve) => setTimeout(resolve, isElectronClient ? 3500 : 900)),
        ]);
      }
      if (
        getGeminiApiKeysArray().length === 0 &&
        currentSignedInUid &&
        (isElectronClient || apiKeysHydratedUidRef.current !== currentSignedInUid)
      ) {
        try {
          const directCloudKeys = await Promise.race([
            fetchUserApiKeysFromCloud(currentSignedInUid),
            new Promise<null>((_, reject) =>
              setTimeout(() => reject(new Error('userApiKeys direct fetch timed out')), 5000)
            ),
          ]);
          apiKeysHydratedUidRef.current = currentSignedInUid;
          if (directCloudKeys && hasAnyApiKeys(directCloudKeys)) {
            lastAppliedApiKeysSigRef.current = JSON.stringify(directCloudKeys);
            setGeminiKeysPool(directCloudKeys);
            setKeysPool(directCloudKeys);
          }
        } catch (keyLoadErr) {
          console.error('[API Keys] Failed to fetch userApiKeys/{uid} before chat send:', keyLoadErr);
        }
      }

      // Provide Saved Library & Full Google Drive context to Gemini whenever relevant (bounded so it never hangs)
      const { effectiveAttachments, driveNeedsReconnect } = await Promise.race([
        prepareContextAttachmentsForPrompt(
          textToSend,
          attachmentsForSend,
          currentSignedInUid
        ),
        new Promise<{ effectiveAttachments: typeof attachmentsForSend; driveNeedsReconnect: boolean }>((resolve) =>
          setTimeout(() => resolve({ effectiveAttachments: attachmentsForSend, driveNeedsReconnect: false }), 10_000)
        ),
      ]);
      let receivedModelAction = false;
      streamersByChatRef.current.get(activeSessionIdForSend)?.cancel();
      const applyStreamedVisibleText = (visibleText: string) => {
        if (abortController.signal.aborted) return;
        if (visibleText) {
          setChatTyping(activeSessionIdForSend, false);
        }
        aiReplyText = visibleText;

        const updateMsgList = (prevList: Message[]) => {
          const existingAiMessage = prevList.find((m) => m.id === aiMessageId);
          return existingAiMessage
            ? prevList.map((m) => (m.id === aiMessageId ? { ...m, text: visibleText } : m))
            : [
                ...prevList.map((m) =>
                  m.id === userMessageId ? { ...m, status: 'read' as MessageStatus } : m
                ),
                {
                  id: aiMessageId,
                  text: visibleText,
                  sender: 'kevin' as const,
                  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                  status: 'read' as MessageStatus,
                },
              ];
        };

        const computeTitle = (curTitle: string, list: Message[]) => {
          if (curTitle === 'New Chat' && list.length > 0) {
            const firstUserMsg = list.find((m) => m.sender === 'user');
            if (firstUserMsg) return firstUserMsg.text.substring(0, 30);
          }
          return curTitle;
        };

        latestSessionsRef.current = latestSessionsRef.current.map((s) => {
          if (s.id !== activeSessionIdForSend) return s;
          const nextMsgs = updateMsgList(s.messages);
          return { ...s, messages: nextMsgs, title: computeTitle(s.title, nextMsgs) };
        });

        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== activeSessionIdForSend) return s;
            const nextMsgs = updateMsgList(s.messages);
            return { ...s, messages: nextMsgs, title: computeTitle(s.title, nextMsgs) };
          })
        );

        if (currentSessionIdRef.current === activeSessionIdForSend) {
          setMessages((prevMessages) => updateMsgList(prevMessages));
          requestAnimationFrame(() => scrollChatIfNearBottom());
        }
      };

      const streamer = createSmoothTokenStreamer({
        onFirstToken: () => {
          setChatTyping(activeSessionIdForSend, false);
        },
        onUpdate: applyStreamedVisibleText,
      });
      streamersByChatRef.current.set(activeSessionIdForSend, streamer);

      // Direct chat/voice shortcut for MT5 Autonomous Demo Agent (status / start / stop)
      const autoAgentTrimmed = textToSend.trim();
      const autoAgentStartMatch = !audioBase64 && /(?:tangiza|start|run|fungura)\s+(?:mt5\s+)?auto[\s-]*agent/i.test(autoAgentTrimmed);
      const autoAgentStopMatch = !audioBase64 && /(?:hagarika|stop|pause|funga)\s+(?:mt5\s+)?auto[\s-]*agent/i.test(autoAgentTrimmed);
      const autoAgentStatusMatch = !audioBase64 && !autoAgentStartMatch && !autoAgentStopMatch && (
        /(?:check|show|get|reba|rebe|suza|suzuma)\s+(?:mt5\s+)?auto[\s-]*agent(?:\s+status)?/i.test(autoAgentTrimmed) ||
        /^auto[\s-]*agent(?:\s+status)?$/i.test(autoAgentTrimmed)
      );
      if (!sendOptions?.isTutorContinuation && (autoAgentStartMatch || autoAgentStopMatch || autoAgentStatusMatch)) {
        streamer.cancel();
        if (streamersByChatRef.current.get(activeSessionIdForSend) === streamer) {
          streamersByChatRef.current.delete(activeSessionIdForSend);
        }
        const formatAgentReply = (actionLabel: string, st: Mt5AutoAgentStatus): string => {
          const stateBadge = st.killSwitchTriggered
            ? '🛑 **KILL SWITCH TRIGGERED**'
            : st.running
              ? '🟢 **RUNNING**'
              : '⚪ **STOPPED**';
          const pnl = Number(st.dailyPnlUsd ?? 0);
          const pnlStr = `${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)}`;
          const scanStr = st.lastScanAt ? new Date(st.lastScanAt).toLocaleString() : 'Never';
          const cfg = st.config;
          const cfgLine = cfg
            ? `Symbols: \`${(cfg.symbols || []).join(', ')}\` | TF: \`${cfg.timeframe}\` | Lot: \`${cfg.lot_size}\` | BE: \`${cfg.break_even_pips}p\` | TS: \`${cfg.trailing_stop_pips}p\` | Max Daily Loss: \`$${cfg.max_daily_loss_usd}\``
            : '';
          const recentLogs = Array.isArray(st.logs) ? st.logs.slice(-3).reverse() : [];
          const logsBlock = recentLogs.length > 0
            ? `\n\n**Recent Activity:**\n` + recentLogs.map((l) => `- \`${l.event}\`${l.symbol ? ` **${l.symbol}**` : ''}: ${l.detail}`).join('\n')
            : '';
          return `### 🤖 MT5 Autonomous Demo Agent — ${actionLabel}\n- **Status:** ${stateBadge}\n- **Daily P&L:** \`${pnlStr}\`\n- **Last Scan:** ${scanStr}\n- **AI Keys:** ${st.hasGeminiKeys ? 'Configured ✅' : 'Missing ⚠️'}${cfgLine ? `\n- **Config:** ${cfgLine}` : ''}${logsBlock}`;
        };
        try {
          let replyContent = '';
          if (autoAgentStartMatch) {
            const st = await startAutoAgent();
            applyMt5AgentStatusResult(st);
            replyContent = formatAgentReply('Started', st);
            showToastMessage('🤖 Autonomous Demo Agent yatangiye!');
          } else if (autoAgentStopMatch) {
            const st = await stopAutoAgent();
            applyMt5AgentStatusResult(st);
            replyContent = formatAgentReply('Stopped', st);
            showToastMessage('🛑 Autonomous Demo Agent yahagaritswe.');
          } else {
            const st = await getAgentStatus();
            applyMt5AgentStatusResult(st);
            replyContent = formatAgentReply('Status', st);
            showToastMessage(st.running ? '🟢 Auto-Agent is RUNNING' : '⚪ Auto-Agent is STOPPED');
          }
          const agentMsg: Message = {
            id: aiMessageId,
            text: replyContent,
            sender: 'kevin',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'read' as MessageStatus,
          };
          updateSessionMessages([...sessionMessagesForSend, { ...userMessage, status: 'read' as MessageStatus }, agentMsg], activeSessionIdForSend);
          playWhatsAppSound('receive');
        } catch (agentErr: any) {
          const msg = agentErr?.message || String(agentErr);
          showToastMessage(`❌ Auto-Agent error: ${msg}`);
          const errMsgObj: Message = {
            id: aiMessageId,
            text: `⚠️ **MT5 Auto-Agent Error:** ${msg}`,
            sender: 'kevin',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'read' as MessageStatus,
          };
          updateSessionMessages([...sessionMessagesForSend, userMessage, errMsgObj], activeSessionIdForSend);
        } finally {
          if (abortControllersByChatRef.current.get(activeSessionIdForSend) === abortController) {
            abortControllersByChatRef.current.delete(activeSessionIdForSend);
          }
          setChatTyping(activeSessionIdForSend, false);
          setChatGenerating(activeSessionIdForSend, false);
          if (currentSessionIdRef.current === activeSessionIdForSend) {
            setAiThinkingSteps([]);
          }
        }
        return;
      }

      // Keep user's displayed chat bubble clean; attach live MT5 bridge data or hidden tutor context strictly to the model prompt
      const mt5LiveResultForModel = !audioBase64 && !sendOptions?.isTutorContinuation
        ? await maybeFetchMt5LiveContextForQuery(textToSend)
        : { context: '', isMarketAnalysis: false };
      const mt5LiveCtxForModel = mt5LiveResultForModel.context;
      const hiddenContextBlocks: string[] = [];
      if (sendOptions?.hiddenPromptContext) {
        hiddenContextBlocks.push(
          `[HIDDEN TUTOR CONTINUATION CONTEXT — DO NOT QUOTE THIS HEADER]\n${sendOptions.hiddenPromptContext}`
        );
      }
      if (mt5LiveCtxForModel) {
        hiddenContextBlocks.push(
          `[HIDDEN LIVE METATRADER 5 BRIDGE CONTEXT — DO NOT QUOTE THIS HEADER]\n${mt5LiveCtxForModel}`
        );
      }
      const modelPrompt = hiddenContextBlocks.length > 0
        ? `${textToSend}\n\n${hiddenContextBlocks.join('\n\n')}`
        : textToSend;

      try {
        const geminiResult = await sendMessageToGemini(sessionMessagesForSend, modelPrompt, (chunk) => {
          streamer.pushChunk(chunk);
        }, effectiveAttachments || undefined, selectedModel, (action) => {
          receivedModelAction = true;
          patchMessageInTargetChat(
            aiMessageId,
            (m) => ({ ...m, action }),
            () => ({
              id: aiMessageId,
              text: streamer.getVisibleText() || action.label,
              sender: 'kevin' as const,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              status: 'read' as MessageStatus,
              action,
            })
          );
        }, audioBase64, audioMimeType, (sources, searchQueries) => {
          patchMessageInTargetChat(aiMessageId, (m) => ({ ...m, sources, searchQueries }));
        }, {
          ...(channelContextForSend ? { forceWebSearch: true, channelContext: channelContextForSend } : {}),
          ...(mt5LiveCtxForModel
            ? {
                isMt5BridgeContext: true,
                mt5AnalysisMode: mt5LiveResultForModel.isMarketAnalysis ? 'market' : 'account',
              }
            : {}),
          abortSignal: abortController.signal,
        });

        if (!streamer.getFullText() && geminiResult) {
          streamer.pushChunk(geminiResult);
        }
        aiReplyText = await streamer.finish();
      } catch (streamErr) {
        streamer.cancel();
        if (abortController.signal.aborted) {
          return;
        }
        throw streamErr;
      } finally {
        if (streamersByChatRef.current.get(activeSessionIdForSend) === streamer) {
          streamersByChatRef.current.delete(activeSessionIdForSend);
        }
      }

      // Instant Relevant Images in Answers (real Wikimedia/Wikipedia visuals, never generated):
      // Bounded parallel lookup completes before cloud sync marks/fires so Firestore cannot overwrite visuals with text-only.
      await enrichAssistantReplyWithVisuals({
        userMessage: textToSend,
        assistantText: aiReplyText,
        targetSessionId: activeSessionIdForSend,
        targetMsgId: aiMessageId,
        abortSignal: abortController.signal,
        isDedicatedChannel: Boolean(channelContextForSend) || !isRegularChatSession,
        isMt5Context: Boolean(mt5LiveCtxForModel),
        hasAttachments: attachmentsForSend.length > 0 || selectedAttachments.length > 0,
        hasAudio: Boolean(audioBase64),
      }).catch(() => undefined);

      // Automatic "Test Understanding" (2–3 interactive MCQs after explanations, non-blocking)
      void maybeAttachAutoTestUnderstanding({
        userMessage: textToSend,
        assistantText: aiReplyText,
        targetSessionId: activeSessionIdForSend,
        targetMsgId: aiMessageId,
        abortSignal: abortController.signal,
        isRegularChat: isRegularChatSession,
        isDedicatedChannel: Boolean(channelContextForSend) || !isRegularChatSession,
        isMt5Context: Boolean(mt5LiveCtxForModel),
        receivedModelAction,
        isDocumentCommand: !sendOptions?.skipExplicitMcqRouting && routedIntent.primaryIntent === 'DOCUMENT_GENERATION',
        isExplicitMcq: !sendOptions?.skipExplicitMcqRouting && routedIntent.primaryIntent === 'QUIZ_GENERATION',
        preferredLanguage: lastUserMessageLang,
        isTutorContinuation: sendOptions?.isTutorContinuation,
        isIntakeSubmission: sendOptions?.isIntakeSubmission,
        hasRecentSubmittedIntakeForm: sessionMessagesForSend
          .slice(-2)
          .some((m) => m.sender === 'kevin' && Boolean((m.intakeForm || loadIntakeFormFromStorage(m.id))?.submitted)),
        topicHintOverride: sendOptions?.topicHintOverride,
      });

      if (driveNeedsReconnect && !receivedModelAction) {
        const reconnectAction: DeviceAction = {
          name: 'reconnect_drive',
          label: 'Google Drive Session Needs Refresh',
          status: 'needs_permission',
          args: {
            originalQuery: textToSend,
            accountEmail: googleCloudLibrary.driveAccountEmail || '',
          },
        };
        patchMessageInTargetChat(aiMessageId, (m) => ({ ...m, action: reconnectAction }));
      }

      if (auth.currentUser?.uid) {
        markChatMessagesPendingCloudSync(auth.currentUser.uid, activeSessionIdForSend, [userMessageId, aiMessageId]);
      }
      playWhatsAppSound('receive');
    } catch (error: any) {
      if (abortController.signal.aborted || abortControllersByChatRef.current.get(activeSessionIdForSend) !== abortController) {
        setChatTyping(activeSessionIdForSend, false);
        setChatGenerating(activeSessionIdForSend, false);
        if (currentSessionIdRef.current === activeSessionIdForSend) {
          setAiThinkingSteps([]);
        }
        return;
      }
      console.error("Error:", error);
      setChatTyping(activeSessionIdForSend, false);
      const rawErrMsg = error?.message || String(error);
      let errMsg = rawErrMsg;
      try {
        const parsed = JSON.parse(rawErrMsg);
        if (parsed?.error?.message) errMsg = String(parsed.error.message);
        else if (parsed?.error && typeof parsed.error === 'string') errMsg = parsed.error;
      } catch {}
      const isDirectClientMissingKey = errMsg.includes('APK_NO_API_KEY')
        || errMsg.includes('ELECTRON_NO_API_KEY')
        || ((isCapacitorApkRuntime() || isElectronDesktopRuntime()) && getGeminiApiKeysArray().length === 0 && (errMsg.includes('Nta Gemini API key') || errMsg.includes('API key') || errMsg.includes('Failed to fetch')));
      const isQuotaError = errMsg.toLowerCase().includes('resource_exhausted') || errMsg.includes('Quota exceeded') || errMsg.includes('429') || errMsg.toLowerCase().includes('quota');
      const isAuthError = errMsg.includes('API key not valid') || errMsg.includes('401') || errMsg.includes('UNAUTHENTICATED') || errMsg.includes('Secrets') || errMsg.includes('Nta Gemini API key') || errMsg.includes('Nta kevin API key') || errMsg.includes('API_KEY_INVALID') || errMsg.includes('API key ntabwo yemejwe');
      const isHighDemandError = errMsg.includes('503') || errMsg.toLowerCase().includes('high demand') || errMsg.toLowerCase().includes('unavailable') || errMsg.toLowerCase().includes('overloaded');
      const hasOnlyAuthFailure = isAuthError && !errMsg.toLowerCase().includes('high demand') && !errMsg.toLowerCase().includes('unavailable');
      let displayMsg = "Mbabarira, habaye ikibazo cyo kohereza ubutumwa. Ongera ugerageze.";
      if (isDirectClientMissingKey) {
        displayMsg = "🔑 Nta IZI API Key irashyirwaho muri konti yawe. Nyamuneka jya muri Settings > IZI API Key ushyiremo API Key yawe kugira ngo Izi AI ikore neza.";
        openApiKeyModal(null);
      } else if (isQuotaError) {
        displayMsg = "⚠️ Umubare w'ubutumwa wemerewe muri aka kanya wuzuye (Rate Limit / Quota). Nyamuneka ongera ugerageze nyuma y'iminota mike cyangwa ushyiremo izindi IZI API Keys muri Settings.";
      } else if (hasOnlyAuthFailure || (isAuthError && getGeminiApiKeysArray().length === 0 && !errMsg.includes('UNAVAILABLE'))) {
        displayMsg = (isCapacitorApkRuntime() || isElectronDesktopRuntime() || getGeminiApiKeysArray().length > 0)
          ? "⚠️ API Key yawe ntiyemeye cyangwa ntabwo irashyirwaho. Nyamuneka genzura keys zawe muri Settings > IZI API Key."
          : "⚠️ Nta Gemini API Key yabonetse cyangwa ntabwo yashyizweho neza. Nyamuneka shyiramo key yawe muri Settings > IZI API Key cyangwa genzura Settings > Secrets.";
      } else if (isHighDemandError) {
        displayMsg = "⚠️ Seriveri irimo gukoreshwa n'abantu benshi cyane muri aka kanya. Nyamuneka ongera wohereze nyuma y'amasegonda make.";
      } else if (isAuthError) {
        displayMsg = (isCapacitorApkRuntime() || isElectronDesktopRuntime() || getGeminiApiKeysArray().length > 0)
          ? "⚠️ API Key yawe ntiyemeye cyangwa ntabwo irashyirwaho. Nyamuneka genzura keys zawe muri Settings > IZI API Key."
          : "⚠️ Nta Gemini API Key yabonetse cyangwa ntabwo yashyizweho neza. Nyamuneka shyiramo key yawe muri Settings > IZI API Key cyangwa genzura Settings > Secrets.";
      } else if (errMsg && errMsg.length < 360 && !errMsg.includes("[object")) {
        displayMsg = `⚠️ ${errMsg}`;
      }

      const errorMsg: Message = {
        id: (Date.now() + 1).toString(),
        text: displayMsg,
        sender: 'kevin',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: 'read' as MessageStatus
      };
      updateSessionMessages([...sessionMessagesForSend, userMessage, errorMsg], activeSessionIdForSend);
    } finally {
      if (abortControllersByChatRef.current.get(activeSessionIdForSend) === abortController) {
        abortControllersByChatRef.current.delete(activeSessionIdForSend);
      }
      setChatTyping(activeSessionIdForSend, false);
      setChatGenerating(activeSessionIdForSend, false);
      if (currentSessionIdRef.current === activeSessionIdForSend) {
        setAiThinkingSteps([]);
      }
    }
  };
  composerSendRef.current = (text: string) => {
    void handleSendMessage(text);
  };

  const handleSpeakMessage = (messageId: string, text: string, voiceType: KevinTtsVoiceType) => {
    setVoiceMenuMsgId(null);
    setPreferredTtsVoice(voiceType);
    try {
      localStorage.setItem('izi_ai_tts_voice_v1', voiceType);
    } catch {
      // ignore storage errors
    }
    setTtsState({ messageId, status: 'loading', voiceType });
    void speakReplyText(text, voiceType, {
      onPlaybackStarted: () => {
        setTtsState((prev) =>
          prev.messageId === messageId ? { ...prev, status: 'playing' } : prev
        );
      },
      onFinished: () => {
        setTtsState((prev) =>
          prev.messageId === messageId ? { messageId: null, status: 'idle', voiceType: null } : prev
        );
      },
      onError: (errMsg) => {
        setTtsState({ messageId: null, status: 'idle', voiceType: null });
        showToastMessage(`⚠️ ${errMsg}`);
      },
    });
  };

  const handleRetryMessage = async (kevinMessageId: string) => {
    const activeSessionIdForRetry = currentSessionIdRef.current ?? currentSessionId;
    if (generatingChatIdsRef.current.has(activeSessionIdForRetry)) return;
    const retrySessionMessages =
      latestSessionsRef.current.find((s) => s.id === activeSessionIdForRetry)?.messages ?? messages;
    const channelContextForRetry: 'forex' | 'news' | undefined =
      activeSessionIdForRetry === FOREX_CHANNEL_SESSION_ID
        ? 'forex'
        : activeSessionIdForRetry === NEWS_CHANNEL_SESSION_ID
          ? 'news'
          : undefined;
    stopReplySpeech();
    setVoiceMenuMsgId(null);

    const targetIdx = retrySessionMessages.findIndex((m) => m.id === kevinMessageId);
    if (targetIdx === -1) return;

    let userIdx = -1;
    for (let i = targetIdx - 1; i >= 0; i--) {
      if (retrySessionMessages[i].sender === 'user') {
        userIdx = i;
        break;
      }
    }

    const userMsg = userIdx >= 0 ? retrySessionMessages[userIdx] : null;
    const historyForRetry = userIdx >= 0 ? retrySessionMessages.slice(0, userIdx) : retrySessionMessages.slice(0, targetIdx);
    const baseVisibleMessages = retrySessionMessages.slice(0, targetIdx);
    const promptForRetry = userMsg && userMsg.text && userMsg.text.trim()
      ? userMsg.text
      : userMsg?.image
        ? 'Please read all questions, problems, or text shown in these images carefully and provide complete, accurate answers with clear explanations for each.'
        : userMsg?.document
          ? `Please analyze the attached document (${userMsg.document.name}) and respond clearly.`
          : `Ongera utegure kandi usobanure neza ubu butumwa mu buryo busobanutse kurushaho:\n\n${retrySessionMessages[targetIdx].text.slice(0, 600)}`;

    const retryAttachments: AttachmentItem[] = [];
    if (userMsg?.image && userMsg.image.startsWith('data:')) {
      const mimeMatch = userMsg.image.match(/^data:([^;]+);base64,/);
      retryAttachments.push({
        base64: userMsg.image,
        mimeType: mimeMatch?.[1] || 'image/jpeg',
        name: 'retry-image.jpg',
      });
    }

    const retryAbortController = new AbortController();
    abortControllersByChatRef.current.set(activeSessionIdForRetry, retryAbortController);
    setChatGenerating(activeSessionIdForRetry, true);
    setChatTyping(activeSessionIdForRetry, true);
    updateSessionMessages(baseVisibleMessages, activeSessionIdForRetry);

    try {
      const retryPrevAssistant = [...historyForRetry]
        .reverse()
        .find((m) => m.sender === 'kevin' && typeof m.text === 'string' && m.text.trim().length > 0)
        ?.text || '';
      const retryDocIntent = await resolveDocumentIntentWithFallback({
        message: promptForRetry,
        recentMessages: historyForRetry.slice(-4).map((m) => ({
          sender: m.sender === 'user' ? 'user' : 'assistant',
          text: String(m.text || '').slice(0, 350),
          documentName: m.document?.name,
          generatedFormat: m.generatedDocument?.format,
        })),
        hasPreviousAssistantResponse: Boolean(retryPrevAssistant.trim()),
        conversationLanguageHint: 'en',
        customApiKeys: getGeminiApiKeysArray(),
      });
      if (retryDocIntent.shouldGenerateFile && retryAttachments.length === 0) {
        const prevReply = retryDocIntent.exportsPreviousResponse ? retryPrevAssistant : '';
        if (!retryDocIntent.exportsPreviousResponse || prevReply.trim().length > 0) {
          const retryAiMessageId = (Date.now() + 1).toString();
          const docRes = await requestMultiFormatDocumentGeneration({
            message: promptForRetry,
            intentInfo: retryDocIntent,
            previousAssistantContent: prevReply,
            ownerUid: auth.currentUser?.uid || authUid || null,
            chatId: activeSessionIdForRetry != null ? String(activeSessionIdForRetry) : null,
            messageId: retryAiMessageId,
            customApiKeys: getGeminiApiKeysArray(),
          });
          const aiDocMsg: Message = {
            id: retryAiMessageId,
            text: docRes.message,
            sender: 'kevin',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            status: 'read' as MessageStatus,
            generatedDocument: docRes.artifacts[0],
            ...(docRes.artifacts.length > 1 ? { generatedDocuments: docRes.artifacts } : {}),
          };
          const updatedRetryDocSession = updateSessionMessages([...baseVisibleMessages, aiDocMsg], activeSessionIdForRetry);
          const docSyncUid = auth.currentUser?.uid;
          if (docSyncUid && updatedRetryDocSession) {
            void syncSingleChatSessionToCloudNow(docSyncUid, updatedRetryDocSession).catch((syncErr) => {
              console.warn('Immediate retry document cloud sync warning:', syncErr);
            });
          }
          playWhatsAppSound('receive');
          return;
        }
      }

      let aiReplyText = '';
      const newAiMessageId = (Date.now() + 1).toString();
      const currentSignedInUid = auth.currentUser?.uid || authUid;
      const { effectiveAttachments: retryContextAttachments, driveNeedsReconnect } =
        await prepareContextAttachmentsForPrompt(
          promptForRetry,
          retryAttachments.length > 0 ? retryAttachments : undefined,
          currentSignedInUid
        );
      let receivedModelAction = false;
      streamersByChatRef.current.get(activeSessionIdForRetry)?.cancel();
      const patchRetryMessage = (
        targetMsgId: string,
        patch: (m: Message) => Message,
        fallbackCreate?: () => Message
      ) => {
        const applyPatch = (list: Message[]) => {
          const exists = list.some((m) => m.id === targetMsgId);
          if (exists) return list.map((m) => (m.id === targetMsgId ? patch(m) : m));
          return fallbackCreate ? [...list, fallbackCreate()] : list;
        };
        latestSessionsRef.current = latestSessionsRef.current.map((s) =>
          s.id === activeSessionIdForRetry ? { ...s, messages: applyPatch(s.messages) } : s
        );
        setSessions((prev) =>
          prev.map((s) => (s.id === activeSessionIdForRetry ? { ...s, messages: applyPatch(s.messages) } : s))
        );
        if (currentSessionIdRef.current === activeSessionIdForRetry) {
          setMessages((prev) => applyPatch(prev));
        }
      };
      const streamer = createSmoothTokenStreamer({
        onFirstToken: () => {
          setChatTyping(activeSessionIdForRetry, false);
        },
        onUpdate: (visibleText) => {
          if (retryAbortController.signal.aborted) return;
          if (visibleText) {
            setChatTyping(activeSessionIdForRetry, false);
          }
          aiReplyText = visibleText;
          patchRetryMessage(
            newAiMessageId,
            (m) => ({ ...m, text: visibleText }),
            () => ({
              id: newAiMessageId,
              text: visibleText,
              sender: 'kevin' as const,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              status: 'read' as MessageStatus,
            })
          );
          if (currentSessionIdRef.current === activeSessionIdForRetry) {
            requestAnimationFrame(() => scrollChatIfNearBottom());
          }
        },
      });
      streamersByChatRef.current.set(activeSessionIdForRetry, streamer);

      const mt5LiveResultForRetry = await maybeFetchMt5LiveContextForQuery(promptForRetry);
      const mt5LiveCtxForRetry = mt5LiveResultForRetry.context;
      const retryModelPrompt = mt5LiveCtxForRetry
        ? `${promptForRetry}\n\n[HIDDEN LIVE METATRADER 5 BRIDGE CONTEXT — DO NOT QUOTE THIS HEADER]\n${mt5LiveCtxForRetry}`
        : promptForRetry;

      try {
        const geminiRetryResult = await sendMessageToGemini(
          historyForRetry,
          retryModelPrompt,
          (chunk) => {
            streamer.pushChunk(chunk);
          },
          retryContextAttachments || undefined,
          selectedModel,
          (action) => {
            receivedModelAction = true;
            patchRetryMessage(
              newAiMessageId,
              (m) => ({ ...m, action }),
              () => ({
                id: newAiMessageId,
                text: streamer.getVisibleText() || action.label,
                sender: 'kevin' as const,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                status: 'read' as MessageStatus,
                action,
              })
            );
          },
          undefined,
          undefined,
          (sources, searchQueries) => {
            patchRetryMessage(newAiMessageId, (m) => ({ ...m, sources, searchQueries }));
          },
          {
            ...(channelContextForRetry ? { forceWebSearch: true, channelContext: channelContextForRetry } : {}),
            ...(mt5LiveCtxForRetry
              ? {
                  isMt5BridgeContext: true,
                  mt5AnalysisMode: mt5LiveResultForRetry.isMarketAnalysis ? 'market' : 'account',
                }
              : {}),
            abortSignal: retryAbortController.signal,
          }
        );

        if (!streamer.getFullText() && geminiRetryResult) {
          streamer.pushChunk(geminiRetryResult);
        }
        aiReplyText = await streamer.finish();
      } catch (retryStreamErr) {
        streamer.cancel();
        if (retryAbortController.signal.aborted) {
          return;
        }
        throw retryStreamErr;
      } finally {
        if (streamersByChatRef.current.get(activeSessionIdForRetry) === streamer) {
          streamersByChatRef.current.delete(activeSessionIdForRetry);
        }
      }

      await enrichAssistantReplyWithVisuals({
        userMessage: promptForRetry,
        assistantText: aiReplyText,
        targetSessionId: activeSessionIdForRetry,
        targetMsgId: newAiMessageId,
        abortSignal: retryAbortController.signal,
        isDedicatedChannel: Boolean(channelContextForRetry),
        isMt5Context: Boolean(mt5LiveCtxForRetry),
        hasAttachments: retryAttachments.length > 0,
      }).catch(() => undefined);

      // Automatic "Test Understanding" on regenerated explanations (non-blocking)
      const isRegularRetrySession =
        activeSessionIdForRetry !== NEWS_CHANNEL_SESSION_ID &&
        activeSessionIdForRetry !== FOREX_CHANNEL_SESSION_ID;
      void maybeAttachAutoTestUnderstanding({
        userMessage: promptForRetry,
        assistantText: aiReplyText,
        targetSessionId: activeSessionIdForRetry,
        targetMsgId: newAiMessageId,
        abortSignal: retryAbortController.signal,
        isRegularChat: isRegularRetrySession,
        isDedicatedChannel: Boolean(channelContextForRetry) || !isRegularRetrySession,
        isMt5Context: Boolean(mt5LiveCtxForRetry),
        receivedModelAction,
        isDocumentCommand: false,
        isExplicitMcq: false,
        preferredLanguage: detectMcqLanguage(promptForRetry, 'en'),
        hasRecentSubmittedIntakeForm: retrySessionMessages
          .slice(-2)
          .some((m) => m.sender === 'kevin' && Boolean((m.intakeForm || loadIntakeFormFromStorage(m.id))?.submitted)),
      });

      if (driveNeedsReconnect && !receivedModelAction) {
        const reconnectAction: DeviceAction = {
          name: 'reconnect_drive',
          label: 'Google Drive Session Needs Refresh',
          status: 'needs_permission',
          args: {
            originalQuery: promptForRetry,
            accountEmail: googleCloudLibrary.driveAccountEmail || '',
          },
        };
        patchRetryMessage(newAiMessageId, (m) => ({ ...m, action: reconnectAction }));
      }

      if (auth.currentUser?.uid) {
        markChatMessagesPendingCloudSync(auth.currentUser.uid, activeSessionIdForRetry, [newAiMessageId]);
      }
      playWhatsAppSound('receive');
    } catch (error: any) {
      if (retryAbortController.signal.aborted) {
        return;
      }
      console.error('Retry error:', error);
      const rawErrMsg = error?.message || String(error);
      showToastMessage(
        rawErrMsg && rawErrMsg.length < 180
          ? `⚠️ ${rawErrMsg}`
          : '⚠️ Byanze kongera gusubiza. Ongera ugerageze.'
      );
    } finally {
      if (abortControllersByChatRef.current.get(activeSessionIdForRetry) === retryAbortController) {
        abortControllersByChatRef.current.delete(activeSessionIdForRetry);
      }
      setChatTyping(activeSessionIdForRetry, false);
      setChatGenerating(activeSessionIdForRetry, false);
    }
  };

  const startNewChat = () => {
    setAiThinkingSteps([]);
    stopReplySpeech();
    setVoiceMenuMsgId(null);
    const timestamp = Date.now();
    const newSession: ChatSession = {
      id: timestamp,
      title: "New Chat",
      messages: [],
      timestamp: timestamp,
    };
    const nextSessions = [newSession, ...latestSessionsRef.current];
    latestSessionsRef.current = nextSessions;
    currentSessionIdRef.current = newSession.id;
    saveChatHistory(nextSessions);
    setSessions((prev) => [newSession, ...prev.filter((s) => s.id !== newSession.id)]);
    setCurrentSessionId(newSession.id);
    setMessages([]);
    setDrawerOpen(false);
  };

  useEffect(() => {
    const handleScreenCaptured = (event: Event) => {
      const detail = (event as CustomEvent<{ base64Image?: string }>).detail;
      if (!detail?.base64Image) return;
      const frame: AttachmentItem = {
        base64: detail.base64Image,
        mimeType: 'image/jpeg',
        name: 'live-screen.jpg',
      };
      latestScreenFrameRef.current = frame;
      setLatestScreenFrame(frame);
    };
    const handleScreenSharingState = (event: Event) => {
      const active = Boolean((event as CustomEvent<{ active?: boolean }>).detail?.active);
      setScreenSharingActive(active);
      if (!active) {
        latestScreenFrameRef.current = null;
        setLatestScreenFrame(null);
      }
    };
    window.addEventListener('screenCaptured', handleScreenCaptured);
    window.addEventListener('screenSharingState', handleScreenSharingState);
    return () => {
      window.removeEventListener('screenCaptured', handleScreenCaptured);
      window.removeEventListener('screenSharingState', handleScreenSharingState);
    };
  }, []);

  const toggleScreenSharing = () => {
    const bridge = (window as Window & {
      KevinScreenCapture?: { start?: () => void; stop?: () => void };
    }).KevinScreenCapture;
    if (!bridge) {
      showToastMessage("Live screen vision is available in the Android app.");
      return;
    }
    if (screenSharingActive) {
      bridge.stop?.();
    } else {
      bridge.start?.();
    }
  };

  if (isDedicatedAssistantOverlay) {
    return (
      <div className="izi-zoom-overlay-viewport bg-transparent font-sans">
        <AssistantOverlay
          isOpen
          isDedicatedOverlay
          selectedModel={selectedModel}
          onClose={() => undefined}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col izi-zoom-viewport izi-appearance-surface overflow-hidden izi-chat-theme-bg text-gray-900 dark:text-[#e9edef] relative">
      {/* Animated Splash Screen */}
      {showSplash && (
        <div className={`absolute inset-0 z-[100] flex flex-col items-center justify-center bg-gradient-to-br from-[#075E54] via-[#0b141a] to-[#111b21] text-white transition-opacity duration-700 ${splashFadeOut ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
          <div className="relative mb-6 flex flex-col items-center">
            <div className="relative w-28 h-28 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shadow-2xl shadow-emerald-500/30 ring-4 ring-emerald-400/30 animate-pulse">
              <span className="text-6xl animate-wave">👋</span>
            </div>
            <div className="absolute -inset-4 rounded-full border border-emerald-500/20 animate-ping pointer-events-none"></div>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight mb-2">
            Izi <span className="text-[#00FF88]">AI</span>
          </h1>
          <p className="text-sm font-bold text-orange-500 tracking-wider uppercase mb-8">UKORA GAKE BIKAGENDA CYANE</p>
          
          {/* Loading bar */}
          <div className="w-56 mb-12 flex flex-col items-center">
            <div className="flex justify-between w-full mb-2 px-1 text-xs font-mono">
              <span className="text-gray-400">Loading</span>
              <span className="text-[#00FF88] font-bold tracking-widest">{progress}%</span>
            </div>
            <div className="w-full h-2 bg-gray-800/80 rounded-full overflow-hidden shadow-inner border border-gray-700/50">
              <div 
                className="h-full bg-gradient-to-r from-emerald-500 to-[#00FF88] rounded-full transition-all duration-75 ease-out shadow-sm shadow-[#00FF88]/50"
                style={{ width: `${progress}%` }}
              ></div>
            </div>
          </div>

          <footer className="absolute bottom-8 text-xs text-white font-bold">
            Crafted by Uwumukiza Kevin
          </footer>
        </div>
      )}

      {/* Google Chrome-style Fullscreen Exit X Overlay (drops down at top-center on mouse move) */}
      <AnimatePresence>
        {isFullscreen && showFullscreenExitOverlay && (
          <motion.div
            initial={{ opacity: 0, y: -56 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -56 }}
            transition={{ type: 'spring', damping: 22, stiffness: 320 }}
            onMouseEnter={() => {
              isHoveringFullscreenBtnRef.current = true;
              if (fullscreenOverlayTimerRef.current) window.clearTimeout(fullscreenOverlayTimerRef.current);
            }}
            onMouseLeave={() => {
              isHoveringFullscreenBtnRef.current = false;
              if (fullscreenOverlayTimerRef.current) window.clearTimeout(fullscreenOverlayTimerRef.current);
              fullscreenOverlayTimerRef.current = window.setTimeout(() => {
                if (!isHoveringFullscreenBtnRef.current) setShowFullscreenExitOverlay(false);
              }, 1200);
            }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[150] pointer-events-auto"
            style={{ WebkitAppRegion: 'no-drag' } as any}
          >
            <button
              type="button"
              onClick={() => void enterOrToggleFullscreen(false)}
              title="Exit Full Screen (ESC)"
              aria-label="Exit Full Screen"
              className="w-11 h-11 rounded-full bg-white/95 dark:bg-[#2b2d30]/92 hover:bg-gray-100 dark:hover:bg-[#3c4043] text-gray-800 dark:text-white border border-black/10 dark:border-white/15 shadow-2xl backdrop-blur-md flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Controls (Frameless transparent overlay; Electron drag region when windowed, theme-matched window buttons reveal on top hover / ESC without ever covering 3-dots) */}
      <header
        className="absolute top-0 left-0 right-0 z-30 bg-transparent pointer-events-none select-none"
        style={isElectronDesktop && !isFullscreen ? ({ WebkitAppRegion: 'drag' } as any) : undefined}
      >
        <div className="flex items-center justify-between px-3 py-2.5">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
            style={{ WebkitAppRegion: 'no-drag' } as any}
            className="relative pointer-events-auto p-1.5 rounded-full text-gray-800 dark:text-white hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Menu className="w-6 h-6" />
            {forexUnreadCount > 0 && (
              <span
                title={`${forexUnreadCount} unread Forex updates`}
                className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-500 text-white text-[9px] font-bold flex items-center justify-center shadow"
              >
                {forexUnreadCount > 9 ? '9+' : forexUnreadCount}
              </span>
            )}
          </button>

          <div
            className="pointer-events-auto flex items-center gap-1.5 relative"
            style={{ WebkitAppRegion: 'no-drag' } as any}
          >
            {currentSessionId === FOREX_CHANNEL_SESSION_ID && (
              <button
                type="button"
                onClick={() => {
                  setShowForexSettingsModal(true);
                  void refreshLiveGoldSpot(false);
                }}
                title={
                  forexSettings.forexLanguage === 'rw'
                    ? 'Igenamiterere rya Forex Updates (Manual)'
                    : 'Forex Updates Settings (Manual)'
                }
                aria-label="Forex Updates Settings"
                className="p-1.5 rounded-full text-gray-800 dark:text-white hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0 flex items-center justify-center"
              >
                <Settings
                  size={18}
                  className={isCheckingForex ? 'animate-spin text-[#00a884] dark:text-[#00FF88]' : ''}
                />
              </button>
            )}
            {currentSessionId === NEWS_CHANNEL_SESSION_ID && (
              <button
                type="button"
                disabled={isClearingNews || messages.length === 0}
                onClick={() => setShowClearNewsConfirm(true)}
                title="Siba Amakuru Yose / Clear All"
                aria-label="Siba Amakuru Yose"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-500/15 hover:bg-red-500/25 text-red-600 dark:text-red-400 border border-red-500/30 text-[11px] font-bold transition-colors cursor-pointer shrink-0 shadow-xs disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isClearingNews ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Trash2 size={13} />
                )}
                <span>Siba</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setMenuOpen(!menuOpen)}
              aria-label="More options"
              className="p-1.5 rounded-full text-gray-800 dark:text-white hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {isElectronDesktop && !isFullscreen && (
              <AnimatePresence>
                {showDesktopWindowControls && (
                  <motion.div
                    initial={{ opacity: 0, y: -10, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -10, scale: 0.96 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    onMouseEnter={() => {
                      isHoveringDesktopControlsRef.current = true;
                      if (desktopControlsTimerRef.current) window.clearTimeout(desktopControlsTimerRef.current);
                    }}
                    onMouseLeave={() => {
                      isHoveringDesktopControlsRef.current = false;
                      if (!desktopControlsPinnedByEsc) {
                        if (desktopControlsTimerRef.current) window.clearTimeout(desktopControlsTimerRef.current);
                        desktopControlsTimerRef.current = window.setTimeout(() => {
                          if (!isHoveringDesktopControlsRef.current && !desktopControlsPinnedByEsc) {
                            setShowDesktopWindowControls(false);
                          }
                        }, 1000);
                      }
                    }}
                    className="flex items-center rounded-full overflow-hidden border border-gray-300/80 dark:border-white/15 bg-white/95 dark:bg-[#1f2c34]/95 text-gray-800 dark:text-[#e9edef] shadow-lg backdrop-blur-md"
                  >
                    <button
                      type="button"
                      onClick={() => window.IziDesktopBridge?.minimize?.()}
                      title="Minimize"
                      aria-label="Minimize window"
                      className="w-9 h-7 flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => window.IziDesktopBridge?.toggleMaximize?.()}
                      title={isDesktopMaximized ? 'Restore' : 'Maximize'}
                      aria-label={isDesktopMaximized ? 'Restore window' : 'Maximize window'}
                      className="w-9 h-7 flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      {isDesktopMaximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => window.IziDesktopBridge?.closeToTray?.()}
                      title="Close to background tray (keeps notifications running)"
                      aria-label="Close window"
                      className="w-9 h-7 flex items-center justify-center hover:bg-red-600 hover:text-white transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            )}
            
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-[80] bg-black/20 dark:bg-black/40 backdrop-blur-[0.5px]" onClick={() => setMenuOpen(false)} />
                <div className="absolute top-10 right-0 bg-[#fcfcfc] dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] text-gray-800 dark:text-[#e9edef] rounded-2xl shadow-2xl p-2 w-72 sm:w-80 z-[90]">
                  <div className="pb-1.5 mb-1.5 border-b border-gray-200 dark:border-[#2f3b43]/60">
                    <div className="px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#202c33] rounded-xl cursor-pointer flex items-center justify-between gap-2.5 text-xs font-semibold text-gray-700 dark:text-gray-200" onClick={() => { startNewChat(); setMenuOpen(false); }}>
                      <div className="flex items-center gap-2.5">
                        <Plus size={16} className="text-[#00FF88]" />
                        <span>New Chat</span>
                      </div>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-[#075E54] dark:text-[#00FF88]">
                        NEW
                      </span>
                    </div>

                    <div
                      className="px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#202c33] rounded-xl cursor-pointer flex items-center justify-between gap-2.5 text-xs font-semibold text-gray-700 dark:text-gray-200"
                      onClick={() => { handleToggleAdvancedAiSetting('webSearchEnabled'); }}
                    >
                      <div className="flex items-center gap-2.5">
                        <Globe size={16} className={advancedAiSettings.webSearchEnabled ? 'text-[#00a884]' : 'text-gray-400'} />
                        <span>Web Search (Google)</span>
                      </div>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        advancedAiSettings.webSearchEnabled
                          ? 'bg-emerald-500/15 text-[#075E54] dark:text-[#00FF88]'
                          : 'bg-gray-200 dark:bg-[#2a3942] text-gray-500 dark:text-gray-400'
                      }`}>
                        {advancedAiSettings.webSearchEnabled ? 'ON' : 'OFF'}
                      </span>
                    </div>
                    <div className="px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#202c33] rounded-xl cursor-pointer flex items-center justify-between gap-2.5 text-xs font-semibold text-gray-700 dark:text-gray-200" onClick={() => { setMenuOpen(false); navigateModalStep(null, 'liveVoice'); }}>
                      <div className="flex items-center gap-2.5">
                        <AudioLines size={16} className="text-[#00a884]" />
                        <span>Live Voice Conversation</span>
                      </div>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-[#075E54] dark:text-[#00FF88]">
                        LIVE
                      </span>
                    </div>
                    <div className="px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#202c33] rounded-xl cursor-pointer flex items-center gap-2.5 text-xs font-semibold text-gray-700 dark:text-gray-200" onClick={() => { toggleTheme(); setMenuOpen(false); }}>
                      {theme === 'dark' ? <Sun size={16} className="text-amber-400" /> : <Moon size={16} className="text-indigo-500" />} 
                      <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
                    </div>
                    <div
                      className="px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#202c33] rounded-xl cursor-pointer flex items-center justify-between gap-2.5 text-xs font-semibold text-gray-700 dark:text-gray-200"
                      onClick={() => { setMenuOpen(false); navigateModalStep(null, 'whatsapp'); }}
                    >
                      <div className="flex items-center gap-2.5">
                        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 text-[#25D366]" fill="currentColor">
                          <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-2.646-1.025-5.13-2.887-6.99-1.863-1.86-4.345-2.888-6.99-2.888-5.449 0-9.886 4.434-9.889 9.885-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.124-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
                        </svg>
                        <span>WhatsApp Agent</span>
                      </div>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#25D366]/15 text-[#075E54] dark:text-[#00FF88]">
                        AGENT
                      </span>
                    </div>
                    <div
                      className="px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#202c33] rounded-xl cursor-pointer flex items-center justify-between gap-2.5 text-xs font-semibold text-gray-700 dark:text-gray-200"
                      onClick={() => { setMenuOpen(false); openApiKeyModal(null); }}
                    >
                      <div className="flex items-center gap-2.5">
                        <Key size={16} className="text-amber-500" />
                        <span>Injiza Izi API Keys</span>
                      </div>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        API KEYS
                      </span>
                    </div>
                    <div
                      className="px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-[#202c33] rounded-xl cursor-pointer flex items-center justify-between gap-2.5 text-xs font-semibold text-gray-700 dark:text-gray-200"
                      onClick={() => { setNativeAgentStatus(getNativeAgentStatus()); setMenuOpen(false); navigateModalStep(null, 'agent'); }}
                    >
                      <div className="flex items-center gap-2.5">
                        <Bot size={16} className="text-[#00a884]" />
                        <span>Kevin Permission</span>
                      </div>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        waAutoReplyState.paused
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : agentPermissions.autoSend || waAutoReplyState.active
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'text-gray-400 dark:text-gray-500'
                      }`}>
                        {waAutoReplyState.paused
                          ? 'PAUSED'
                          : agentPermissions.autoSend || waAutoReplyState.active
                            ? 'ACTIVE'
                            : 'SETUP'}
                      </span>
                    </div>
                    {agentPermissions.whatsappAutoReply && (
                      <div className="mx-1 my-1 px-2.5 py-2 rounded-xl bg-gray-100/90 dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                          <span className={waAutoReplyState.paused ? 'text-amber-600 dark:text-amber-400' : 'text-[#075E54] dark:text-[#00FF88]'}>
                            {waAutoReplyState.paused
                              ? `⏸️ WA Auto-Reply yahagaritswe (${formatRemainingPauseDuration(waAutoReplyState.remainingMs)})`
                              : '💬 WA Auto-Reply irakora'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {waAutoReplyState.paused ? (
                            <button
                              type="button"
                              onClick={() => { resumeWhatsAppAutoReplyNow(); setMenuOpen(false); }}
                              className="flex-1 py-1 px-2 rounded-lg bg-[#00a884] hover:bg-[#008f6f] text-white text-[10px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Play size={10} /> Subukura
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => { pauseWhatsAppAutoReplyForMinutes(30); setMenuOpen(false); }}
                                className="flex-1 py-1 px-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[10px] font-bold cursor-pointer"
                              >
                                ⏸️ 30m
                              </button>
                              <button
                                type="button"
                                onClick={() => { pauseWhatsAppAutoReplyForMinutes(60); setMenuOpen(false); }}
                                className="flex-1 py-1 px-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[10px] font-bold cursor-pointer"
                              >
                                ⏸️ 1h
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => { stopWhatsAppAutoReplyCompletely(); setMenuOpen(false); }}
                            className="flex-1 py-1 px-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-600 dark:text-red-400 text-[10px] font-bold cursor-pointer"
                          >
                            ⏹️ Funga
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Google Chrome-Style Zoom & Fullscreen Controls */}
                  <div className="px-2.5 py-2 my-1 border-y border-gray-200 dark:border-[#2f3b43]/60 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 text-xs font-semibold text-gray-700 dark:text-gray-200 pl-0.5">
                      <ZoomIn size={16} className="text-gray-500 dark:text-[#8696a0]" />
                      <span>Zoom</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => stepZoom('out')}
                        disabled={zoomPercent <= CHROME_ZOOM_STEPS[0]}
                        title="Zoom Out (Ctrl -)"
                        aria-label="Zoom out"
                        className="w-7 h-7 rounded-full bg-gray-200/80 dark:bg-[#2a3942] hover:bg-gray-300 dark:hover:bg-[#374852] disabled:opacity-35 disabled:cursor-not-allowed text-gray-800 dark:text-white flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Minus size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={resetZoom}
                        title="Reset Zoom to 100% (Ctrl 0)"
                        className="min-w-[40px] text-center text-xs font-semibold tabular-nums text-gray-800 dark:text-[#e9edef] hover:text-[#00a884] dark:hover:text-[#00FF88] transition-colors cursor-pointer"
                      >
                        {zoomPercent}%
                      </button>
                      <button
                        type="button"
                        onClick={() => stepZoom('in')}
                        disabled={zoomPercent >= CHROME_ZOOM_STEPS[CHROME_ZOOM_STEPS.length - 1]}
                        title="Zoom In (Ctrl +)"
                        aria-label="Zoom in"
                        className="w-7 h-7 rounded-full bg-gray-200/80 dark:bg-[#2a3942] hover:bg-gray-300 dark:hover:bg-[#374852] disabled:opacity-35 disabled:cursor-not-allowed text-gray-800 dark:text-white flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Plus size={14} />
                      </button>
                      <div className="w-px h-5 bg-gray-300 dark:bg-white/15 mx-0.5" />
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          void enterOrToggleFullscreen();
                        }}
                        title={isFullscreen ? 'Exit Full Screen (ESC)' : 'Full Screen (F11)'}
                        aria-label={isFullscreen ? 'Exit Full Screen' : 'Enter Full Screen'}
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                          isFullscreen
                            ? 'bg-[#00a884] text-white'
                            : 'bg-gray-200/80 dark:bg-[#2a3942] hover:bg-gray-300 dark:hover:bg-[#374852] text-gray-800 dark:text-white'
                        }`}
                      >
                        {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                      </button>
                    </div>
                  </div>

                  {/* AI Model Selector Section inside 3-dots Menu */}
                  <div className="px-3 py-1 text-[10px] font-bold text-gray-400 dark:text-gray-400 uppercase tracking-wider flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Sparkles size={12} className="text-[#00FF88]" />
                      <span>Hitamo AI Model</span>
                    </div>
                    <span className="text-[9px] text-[#00a884] dark:text-[#00FF88] font-mono font-bold">{selectedModel}</span>
                  </div>

                  <div className="space-y-1 mt-1">
                    {[
                      {
                        id: 'Kevin pro' as const,
                        title: 'Kevin pro',
                        desc: 'Fast answers',
                        badge: 'Default',
                        badgeStyle: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
                      },
                      {
                        id: 'Prodix pro' as const,
                        title: 'Prodix pro',
                        desc: 'Gukora research na analysis',
                        badge: 'Pro',
                        badgeStyle: 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30',
                      },
                      {
                        id: 'Kevin 1.3 Lite' as const,
                        title: 'Kevin 1.3 Lite',
                        desc: 'Ultra fast answers',
                        badge: 'Lite',
                        badgeStyle: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
                      },
                    ].map((model) => {
                      const isSelected = selectedModel === model.id;
                      return (
                        <div
                          key={model.id}
                          onClick={() => {
                            selectedModelRef.current = model.id;
                            setSelectedModel(model.id);
                            if (typeof window !== 'undefined') {
                              localStorage.setItem('kevin_ai_selected_model', model.id);
                            }
                            void flushCurrentSettingsToCloud({ selectedModel: model.id }).catch((err) => {
                              console.warn('Immediate model cloud sync warning:', err);
                            });
                            setMenuOpen(false);
                            showToastMessage(`✨ Model yahindutse: ${model.title}`);
                          }}
                          className={`p-2 rounded-xl flex items-center justify-between cursor-pointer transition-all ${
                            isSelected
                              ? 'bg-[#00a884]/20 border border-[#00a884]/50'
                              : 'hover:bg-gray-100 dark:hover:bg-[#202c33] border border-transparent'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 pr-1">
                            <div className="w-4 h-4 flex items-center justify-center shrink-0">
                              {isSelected && <Check size={15} className="text-[#00a884] dark:text-[#00FF88]" />}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-xs text-gray-900 dark:text-white truncate">{model.title}</span>
                                <span className={`text-[8px] font-bold px-1.5 py-0.2 rounded-full border ${model.badgeStyle}`}>
                                  {model.badge}
                                </span>
                              </div>
                              <p className="text-[10px] text-gray-500 dark:text-[#8696a0] mt-0.5 leading-tight">{model.desc}</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Heads-up Pop-up Notification for Scheduled Daily News */}
      <AnimatePresence>
        {activeNewsPopup && (
          <motion.div
            initial={{ opacity: 0, y: -40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -30, scale: 0.96 }}
            transition={{ type: 'spring', damping: 20, stiffness: 260 }}
            className="fixed top-16 left-3 right-3 sm:left-auto sm:right-4 sm:w-96 z-50 p-3.5 rounded-2xl bg-white/95 dark:bg-[#1f2c34]/95 backdrop-blur-md border border-[#25D366]/40 dark:border-[#00a884]/40 shadow-2xl flex items-start gap-3"
          >
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#075E54] to-[#25D366] text-white flex items-center justify-center text-lg shrink-0 shadow-md">
              📢
            </div>
            <div className="flex-1 min-w-0 pr-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#075E54] dark:text-[#00FF88]">
                  {activeNewsPopup.scheduledLabel} Rwanda • Amakuru Mashya
                </span>
                <span className="text-[10px] text-gray-400">ubu</span>
              </div>
              <h4 className="font-bold text-xs text-gray-900 dark:text-white truncate mt-0.5">
                {activeNewsPopup.title}
              </h4>
              <p className="text-[11px] text-gray-600 dark:text-[#8696a0] line-clamp-2 mt-0.5 leading-snug">
                {activeNewsPopup.preview}
              </p>
              <div className="flex items-center gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveNewsPopup(null);
                    openNewsChannel();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#00a884] hover:bg-[#008f6f] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                >
                  <span>Soma amakuru yose</span>
                  <ChevronRight size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveNewsPopup(null)}
                  className="px-2 py-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 text-[11px] cursor-pointer transition-colors"
                >
                  Funga
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveNewsPopup(null)}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1 rounded-lg shrink-0 cursor-pointer"
            >
              <X size={15} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Heads-up Pop-up Notification for Automated Verified Forex Market Updates */}
      <AnimatePresence>
        {activeForexPopup && (
          <motion.div
            initial={{ opacity: 0, y: -40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -30, scale: 0.96 }}
            transition={{ type: 'spring', damping: 20, stiffness: 260 }}
            className={`fixed ${activeNewsPopup ? 'top-44' : 'top-16'} left-3 right-3 sm:left-auto sm:right-4 sm:w-96 z-50 p-3.5 rounded-2xl bg-white/95 dark:bg-[#1f2c34]/95 backdrop-blur-md border border-emerald-500/45 shadow-2xl flex items-start gap-3`}
          >
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-500 text-white flex items-center justify-center shrink-0 shadow-md">
              <TrendingUp size={20} />
            </div>
            <div className="flex-1 min-w-0 pr-1">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-[#00FF88] truncate">
                  Forex Market Update{activeForexPopup.matchedTags?.[0] ? ` • ${activeForexPopup.matchedTags[0].replace(/_/g, ' ')}` : ''}
                </span>
                <span className="text-[10px] text-gray-400 shrink-0">{activeForexPopup.kigaliTimestamp}</span>
              </div>
              <h4 className="font-bold text-xs text-gray-900 dark:text-white truncate mt-0.5">
                {activeForexPopup.title}
              </h4>
              <p className="text-[11px] text-gray-600 dark:text-[#8696a0] line-clamp-2 mt-0.5 leading-snug">
                {activeForexPopup.preview}
              </p>
              <div className="flex items-center gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => openForexChannel()}
                  className="px-2.5 py-1 rounded-lg bg-[#00a884] hover:bg-[#008f6f] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                >
                  <span>Open Forex Thread</span>
                  <ChevronRight size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveForexPopup(null)}
                  className="px-2 py-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 text-[11px] cursor-pointer transition-colors"
                >
                  Dismiss
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveForexPopup(null)}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1 rounded-lg shrink-0 cursor-pointer"
              aria-label="Close Forex notification"
            >
              <X size={15} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Heads-up Pop-up Notification for Live Score Favorite Teams & Matches */}
      <AnimatePresence>
        {activeFootballPopup && (
          <motion.div
            initial={{ opacity: 0, y: -40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -30, scale: 0.96 }}
            transition={{ type: 'spring', damping: 20, stiffness: 260 }}
            className={`fixed ${activeNewsPopup && activeForexPopup ? 'top-72' : activeNewsPopup || activeForexPopup ? 'top-44' : 'top-16'} left-3 right-3 sm:left-auto sm:right-4 sm:w-96 z-50 p-3.5 rounded-2xl bg-white/95 dark:bg-[#1f2c34]/95 backdrop-blur-md border ${
              activeFootballPopup.type === 'red_card'
                ? 'border-red-500/50'
                : 'border-[#25D366]/45 dark:border-[#00a884]/45'
            } shadow-2xl flex items-start gap-3`}
          >
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 shadow-md overflow-hidden ${
                activeFootballPopup.type === 'red_card'
                  ? 'bg-gradient-to-br from-red-600 to-rose-500 text-white'
                  : 'bg-gradient-to-br from-[#075E54] to-[#25D366] text-white'
              }`}
            >
              {activeFootballPopup.homeLogo ? (
                <img
                  src={activeFootballPopup.homeLogo}
                  alt=""
                  className="w-7 h-7 object-contain drop-shadow"
                />
              ) : (
                <span>
                  {activeFootballPopup.type === 'red_card'
                    ? '🟥'
                    : activeFootballPopup.type === 'fulltime'
                      ? '🏁'
                      : activeFootballPopup.type === 'halftime'
                        ? '⏱️'
                        : '⚽'}
                </span>
              )}
            </div>
            <div className="flex-1 min-w-0 pr-1">
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider truncate ${
                    activeFootballPopup.type === 'red_card'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-[#075E54] dark:text-[#00FF88]'
                  }`}
                >
                  Live Score{activeFootballPopup.leagueName ? ` • ${activeFootballPopup.leagueName}` : ' • Favorite'}
                </span>
                <span className="text-[10px] text-gray-400 shrink-0">ubu</span>
              </div>
              <h4 className="font-bold text-xs text-gray-900 dark:text-white truncate mt-0.5">
                {activeFootballPopup.title}
              </h4>
              <p className="text-[11px] text-gray-600 dark:text-[#8696a0] line-clamp-2 mt-0.5 leading-snug">
                {activeFootballPopup.message}
              </p>
              <div className="flex items-center gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => {
                    const targetId = activeFootballPopup.matchId;
                    setActiveFootballPopup(null);
                    setFocusedLiveScoreMatchId(targetId);
                    navigateModalStep(null, 'liveScore');
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#00a884] hover:bg-[#008f6f] text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                >
                  <span>Reba Live Score</span>
                  <ChevronRight size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveFootballPopup(null)}
                  className="px-2 py-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 text-[11px] cursor-pointer transition-colors"
                >
                  Funga
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveFootballPopup(null)}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1 rounded-lg shrink-0 cursor-pointer"
              aria-label="Funga notification"
            >
              <X size={15} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Drawer */}
      <AnimatePresence>
        {drawerOpen && (
          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            className="absolute inset-0 z-50 bg-black/60 backdrop-blur-xs" 
            onClick={() => { modalReturnStackRef.current = []; setDrawerOpen(false); }}
          >
            <motion.div 
              initial={{ x: -320 }} 
              animate={{ x: 0 }} 
              exit={{ x: -320 }} 
              transition={{ type: 'spring', damping: 25, stiffness: 220 }}
              className="w-80 max-w-[85vw] h-full bg-[#fbfbfb] dark:bg-[#181818] p-3.5 flex flex-col border-r border-gray-200 dark:border-[#282828] shadow-2xl" 
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-3 mb-2 border-b border-gray-200 dark:border-[#282828]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full overflow-hidden bg-black flex items-center justify-center shadow-md ring-2 ring-[#075E54]/30 dark:ring-[#00FF88]/30 shrink-0">
                    <img
                      src="/assets/aistudio/profile_izi_head.png"
                      alt="Izi AI"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div>
                    <h1 className="font-semibold text-base flex items-center leading-tight">
                      <span className="text-gray-900 dark:text-white font-bold">Izi</span>
                      <span className="izi-accent-text font-extrabold ml-1">AI</span>
                    </h1>
                    <p className="text-[11px] text-gray-600 dark:text-[#8696a0] flex items-center gap-1.5 mt-0.5 min-h-[16px]">
                      {(isCurrentChatTyping || isTranscribingSTT) ? (
                        <span className="izi-accent-text font-medium">typing...</span>
                      ) : (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full bg-[#25D366] inline-block"></span>
                          <span>online</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <button 
                  onClick={() => { modalReturnStackRef.current = []; setDrawerOpen(false); }} 
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors cursor-pointer"
                  aria-label="Close menu"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Quick Icon Actions Row (Library, Trash, Clear All Chats, Settings) */}
              <div className="grid grid-cols-4 gap-1.5 mb-2.5">
                <button
                  type="button"
                  title="Library"
                  aria-label="Library"
                  onClick={() => { setDrawerOpen(false); navigateModalStep(null, 'library'); }}
                  className="py-2 rounded-xl bg-white dark:bg-[#202830] border border-gray-200 dark:border-[#2f3b43] hover:bg-gray-50 dark:hover:bg-[#26323a] text-gray-700 dark:text-[#d1d7db] flex items-center justify-center gap-1 transition-colors cursor-pointer shadow-xs"
                >
                  <FolderOpen size={15} className="text-[#00a884] shrink-0" />
                  <span className="text-[10px] font-semibold">{libraryItems.filter((i) => i.kind !== 'folder').length}</span>
                </button>

                <button
                  type="button"
                  title="Trash (15 days)"
                  aria-label="Trash"
                  onClick={() => { setDrawerOpen(false); openChatTrashModal(); }}
                  className="py-2 rounded-xl bg-white dark:bg-[#202830] border border-gray-200 dark:border-[#2f3b43] hover:bg-gray-50 dark:hover:bg-[#26323a] text-gray-700 dark:text-[#d1d7db] flex items-center justify-center gap-1 transition-colors cursor-pointer shadow-xs"
                >
                  <RotateCcw size={15} className="text-amber-500 shrink-0" />
                  <span className="text-[10px] font-semibold">{chatTrashItems.length}</span>
                </button>

                <button
                  type="button"
                  title="Clear All Chats"
                  aria-label="Clear All Chats"
                  onClick={() => { setDrawerOpen(false); setShowClearConfirm(true); }}
                  className="py-2 rounded-xl bg-white dark:bg-[#202830] border border-gray-200 dark:border-[#2f3b43] hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center gap-1 transition-colors cursor-pointer shadow-xs"
                >
                  <Trash2 size={15} className="shrink-0" />
                  <span className="text-[10px] font-semibold">{sessions.filter(s => !isSystemChannelSession(s)).length}</span>
                </button>

                <button
                  type="button"
                  title="Settings"
                  aria-label="Settings"
                  onClick={() => { setDrawerOpen(false); setTempUserName(userName); navigateModalStep('drawer', 'settings'); }}
                  className="py-2 rounded-xl bg-white dark:bg-[#202830] border border-gray-200 dark:border-[#2f3b43] hover:bg-gray-50 dark:hover:bg-[#26323a] text-gray-700 dark:text-[#d1d7db] flex items-center justify-center transition-colors cursor-pointer shadow-xs"
                >
                  <Settings size={15} className="text-[#00a884]" />
                </button>
              </div>

              {/* New Chat Button */}
              <button 
                onClick={startNewChat} 
                className="w-full izi-accent-gradient-btn p-2.5 rounded-xl font-semibold flex items-center justify-center gap-2 shadow-sm transition-all mb-3 text-sm group cursor-pointer"
              >
                <Plus size={18} className="group-hover:rotate-90 transition-transform duration-200" /> 
                <span>New Chat</span>
              </button>

              {/* Search Past Chats */}
              <div className="relative mb-3">
                <Search size={15} className="absolute left-3 top-2.5 text-gray-400 dark:text-[#8696a0]" />
                <input
                  type="text"
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  placeholder="Search conversations..."
                  className="w-full bg-gray-100 dark:bg-[#222222] text-gray-800 dark:text-[#e9edef] pl-8.5 pr-8 py-2 rounded-xl text-xs border border-transparent focus:border-[#075E54] dark:focus:border-[#00a884] focus:outline-none transition-all placeholder-gray-400 dark:placeholder-[#8696a0]"
                />
                {chatSearchQuery && (
                  <button 
                    onClick={() => setChatSearchQuery('')} 
                    className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>



              {/* Pinned Dedicated Single News Channel */}
              {(() => {
                const newsChan = sessions.find(isNewsChannelSession);
                const newsCount = newsChan?.messages.length || 0;
                const isNewsActive = currentSessionId === NEWS_CHANNEL_SESSION_ID;
                return (
                  <button
                    type="button"
                    onClick={openNewsChannel}
                    className={`w-full mb-3 p-2.5 rounded-xl flex items-center justify-between gap-2 text-left transition-all cursor-pointer border ${
                      isNewsActive
                        ? 'izi-accent-active-row shadow-xs'
                        : 'bg-gray-50 dark:bg-[#1f2c34]/80 hover:bg-gray-100 dark:hover:bg-[#24333d] border-gray-200/80 dark:border-[#2f3b43]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg izi-accent-gradient-btn flex items-center justify-center shrink-0 shadow-xs">
                        <Newspaper size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-gray-900 dark:text-white truncate">
                          Amakuru ya Izi AI
                        </div>
                        <div className="text-[10px] text-gray-500 dark:text-[#8696a0] truncate">
                          {!newsEnabled
                            ? 'Bifunze — Fungura muri Settings'
                            : newsCount > 0
                              ? `${newsCount} amakuru yose ari hano`
                              : 'Ahaza amakuru yose buri munsi'}
                        </div>
                      </div>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                      !newsEnabled
                        ? 'bg-gray-200 dark:bg-[#2a3942] text-gray-500 dark:text-gray-400'
                        : 'bg-[#00a884]/15 text-[#075E54] dark:text-[#00FF88]'
                    }`}>
                      {!newsEnabled ? 'OFF' : newsCount > 0 ? newsCount : 'ON'}
                    </span>
                  </button>
                );
              })()}

              {/* Pinned Dedicated Automated Forex Market Updates Channel */}
              {(() => {
                const forexChan = sessions.find(isForexChannelSession);
                const forexCount = forexChan?.messages.length || 0;
                const isForexActive = currentSessionId === FOREX_CHANNEL_SESSION_ID;
                const activePairsLabel = forexSettings.forexWatchedPairs.includes('ALL')
                  ? 'Majors & Macro'
                  : forexSettings.forexWatchedPairs.slice(0, 2).join(', ');
                return (
                  <button
                    type="button"
                    onClick={openForexChannel}
                    className={`w-full mb-3 p-2.5 rounded-xl flex items-center justify-between gap-2 text-left transition-all cursor-pointer border ${
                      isForexActive
                        ? 'izi-accent-active-row shadow-xs'
                        : 'bg-gray-50 dark:bg-[#1f2c34]/80 hover:bg-gray-100 dark:hover:bg-[#24333d] border-gray-200/80 dark:border-[#2f3b43]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-600 to-teal-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <TrendingUp size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-gray-900 dark:text-white truncate">
                          Forex Market Updates
                        </div>
                        <div className="text-[10px] text-gray-500 dark:text-[#8696a0] truncate">
                          {forexCount > 0
                            ? `${forexCount} updates · Manual (Check Now)`
                            : `Manual · ${activePairsLabel} (Check Now)`}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 tabular-nums ${
                        forexUnreadCount > 0
                          ? 'bg-emerald-500 text-white shadow-xs'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-[#00FF88]'
                      }`}
                    >
                      {forexUnreadCount > 0
                        ? forexUnreadCount
                        : forexCount > 0
                          ? forexCount
                          : 'MANUAL'}
                    </span>
                  </button>
                );
              })()}

              {/* Chat History List (Chronologically Grouped like ChatGPT) */}
              <div className="flex-1 overflow-y-auto pr-1 space-y-4 scrollbar-thin">
                {(() => {
                  const { groups, totalFiltered } = getGroupedSessions();
                  if (totalFiltered === 0) {
                    return (
                      <div className="py-12 text-center px-4">
                        <History size={32} className="mx-auto text-gray-300 dark:text-gray-600 mb-2" />
                        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">Nta kiganiro kigaragara</p>
                        <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">Nta kiganiro gihuye n'ibyo ushatse.</p>
                        {chatSearchQuery && (
                          <button 
                            onClick={() => setChatSearchQuery('')} 
                            className="mt-3 text-xs text-[#075E54] dark:text-[#00a884] font-medium hover:underline cursor-pointer"
                          >
                            Kura ibyo ushatsemo
                          </button>
                        )}
                      </div>
                    );
                  }

                  return groups.map((group, gIdx) => (
                    <div key={gIdx} className="space-y-1">
                      <div className="flex items-center justify-between px-2 py-1">
                        <h4 className={`text-[10px] font-bold tracking-wider uppercase flex items-center gap-1 ${
                          group.label === 'Pinned'
                            ? 'text-[#075E54] dark:text-[#00FF88]'
                            : 'text-gray-400 dark:text-[#8696a0]'
                        }`}>
                          {group.label === 'Pinned' && <Pin size={10} className="fill-current" />}
                          <span>{group.label}</span>
                        </h4>
                        <span className="text-[10px] text-gray-400 dark:text-[#8696a0] font-mono">
                          {group.items.length}
                        </span>
                      </div>

                      <div className="space-y-1">
                        {group.items.map(s => {
                          const isActive = currentSessionId === s.id;
                          const isPinned = Boolean(s.isPinned);

                          return (
                            <div 
                              key={s.id} 
                              className={`group relative flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer transition-all duration-150 ${
                                isActive 
                                  ? 'izi-accent-active-row border shadow-xs' 
                                  : isPinned
                                    ? 'bg-gray-50/70 dark:bg-[#1f2428]/70 hover:bg-gray-100 dark:hover:bg-[#252a30] border border-gray-200/70 dark:border-white/10'
                                    : 'hover:bg-gray-100 dark:hover:bg-[#222222] border border-transparent'
                              }`} 
                              onClick={() => {
                                setCurrentSessionId(s.id);
                                setMessages(s.messages);
                                setDrawerOpen(false);
                                void ensureChatMessagesLoaded(s.id, { remoteTimestamp: s.timestamp });
                              }}
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-1 pr-1.5">
                                <MessageSquare 
                                  size={15} 
                                  className={`shrink-0 ${
                                    isActive 
                                      ? 'izi-accent-text' 
                                      : isPinned
                                        ? 'izi-accent-text opacity-80'
                                        : 'text-gray-400 dark:text-[#8696a0] group-hover:text-gray-600 dark:group-hover:text-gray-300'
                                  }`} 
                                />

                                <span className={`truncate text-xs ${
                                  isActive 
                                    ? 'izi-accent-text font-semibold' 
                                    : isPinned
                                      ? 'text-gray-800 dark:text-gray-100 font-medium'
                                      : 'text-gray-700 dark:text-[#8696a0] group-hover:text-gray-900 dark:group-hover:text-gray-200'
                                }`}>
                                  {s.title || "Chat"}
                                </span>
                              </div>

                              {/* Action Buttons (Always visible) */}
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  title={isPinned ? "Unpin chat" : "Pin chat"}
                                  aria-label={isPinned ? "Unpin chat" : "Pin chat"}
                                  onClick={(e) => togglePinSession(s.id, e)}
                                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                    isPinned
                                      ? 'text-[#075E54] dark:text-[#00FF88] bg-[#075E54]/10 dark:bg-[#00FF88]/15 hover:bg-amber-500/15 hover:text-amber-600 dark:hover:text-amber-400'
                                      : 'text-gray-400 hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-200/60 dark:hover:bg-white/10'
                                  }`}
                                >
                                  {isPinned ? (
                                    <Pin size={13} className="fill-current" />
                                  ) : (
                                    <Pin size={13} />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  title="Rename chat"
                                  aria-label="Rename chat"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingSessionId(s.id);
                                    setEditingTitle(s.title || '');
                                  }}
                                  className="p-1.5 text-gray-400 hover:text-[#075E54] dark:hover:text-[#00FF88] rounded-lg hover:bg-gray-200/60 dark:hover:bg-white/10 transition-colors cursor-pointer"
                                >
                                  <Pencil size={13} />
                                </button>

                                <button
                                  type="button"
                                  title="Delete chat"
                                  aria-label="Delete chat"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSessionToDelete(s.id);
                                  }}
                                  className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ));
                })()}
              </div>

              {/* Bottom Quick Tools & Profile */}
              <div className="pt-3 mt-auto border-t border-gray-200 dark:border-[#282828] space-y-1.5">




                <div 
                  onClick={() => navigateModalStep('drawer', 'about')}
                  className="flex items-center justify-between p-2 rounded-xl text-xs font-medium text-gray-700 dark:text-[#8696a0] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#222222] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Info size={15} />
                    <span>Ibyerekeye Izi AI</span>
                  </div>
                  <span className="text-[10px] font-bold text-amber-600">Amakuru</span>
                </div>

                <div 
                  onClick={() => navigateModalStep('drawer', 'help')}
                  className="flex items-center justify-between p-2 rounded-xl text-xs font-medium text-gray-700 dark:text-[#8696a0] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#222222] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <Info size={15} className="text-cyan-500" />
                    <span>Help & Support</span>
                  </div>
                  <ChevronRight size={14} className="text-gray-400 dark:text-gray-500" />
                </div>

                {/* ChatGPT Account Popover Card at bottom */}
                <div className="relative pt-1">
                  {showAccountPopover && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setShowAccountPopover(false)} />
                      <div className="absolute bottom-full left-0 right-0 mb-2 bg-[#fcfcfc] dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] rounded-2xl shadow-2xl p-2 z-50 text-gray-800 dark:text-[#e9edef] space-y-1">
                        <div className="px-3 py-2 border-b border-gray-200 dark:border-[#2f3b43] flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-gray-500 dark:text-gray-400 truncate">
                            {userAccountLabel || userName || 'Personal Account'}
                          </span>
                          {savedAccounts.length > 1 && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#00a884]/15 text-[#00a884] shrink-0">
                              {savedAccounts.length}
                            </span>
                          )}
                        </div>
                        <div className="max-h-52 overflow-y-auto space-y-1">
                          {(savedAccounts.length > 0
                            ? savedAccounts
                            : [
                                {
                                  uid: authUid || 'current',
                                  displayName: userName || 'Personal account',
                                  identifier: userAccountLabel || userName || 'Personal account',
                                  method: 'email' as AuthAccountMethod,
                                  lastUsedAt: Date.now(),
                                },
                              ]
                          ).map((acct) => {
                            const isActiveAcct = Boolean(
                              (authUid && acct.uid === authUid) ||
                              (!authUid && (acct.identifier === userAccountLabel || acct.displayName === userName))
                            );
                            return (
                              <div
                                key={`${acct.uid}-${acct.identifier}`}
                                onClick={() => handleSwitchSavedAccount(acct)}
                                className={`px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 cursor-pointer text-xs font-semibold transition-colors ${
                                  isActiveAcct
                                    ? 'bg-gray-100/80 dark:bg-[#202c33]'
                                    : 'hover:bg-gray-100 dark:hover:bg-[#202c33]'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {acct.photoURL ? (
                                    <img
                                      src={acct.photoURL}
                                      alt={acct.displayName}
                                      referrerPolicy="no-referrer"
                                      className="w-6 h-6 rounded-full object-cover shrink-0 border border-white/15"
                                    />
                                  ) : (
                                    <span className="w-6 h-6 rounded-full bg-[#075E54] text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                                      {(acct.displayName || acct.identifier || 'U')[0].toUpperCase()}
                                    </span>
                                  )}
                                  <div className="min-w-0">
                                    <div className="truncate text-gray-900 dark:text-white">
                                      {acct.displayName || acct.identifier}
                                    </div>
                                    <div className="text-[10px] font-normal text-gray-500 dark:text-[#8696a0] truncate">
                                      {isActiveAcct
                                        ? 'Personal account'
                                        : acct.identifier !== acct.displayName
                                          ? acct.identifier
                                          : acct.method === 'google'
                                            ? 'Google account'
                                            : acct.method === 'phone'
                                              ? 'Phone account'
                                              : 'Email account'}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {isActiveAcct ? (
                                    <Check size={14} className="text-[#00FF88]" />
                                  ) : (
                                    <button
                                      type="button"
                                      title="Kura kuri iyi telefone"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleRemoveSavedAccount(acct.uid);
                                      }}
                                      className="p-1 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer"
                                    >
                                      <X size={12} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div 
                          onClick={handleOpenAddAccount}
                          className="px-3 py-2 hover:bg-gray-100 dark:hover:bg-[#202c33] rounded-xl flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#075E54] dark:text-[#00FF88]"
                        >
                          <Plus size={14} />
                          <span>Add account</span>
                        </div>
                        <div 
                          onClick={() => { setShowAccountPopover(false); setDrawerOpen(false); setShowLogoutConfirm(true); }}
                          className="px-3 py-2 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl flex items-center gap-2 cursor-pointer text-xs font-semibold text-red-600 dark:text-red-400 border-t border-gray-200 dark:border-[#2f3b43]"
                        >
                          <User size={14} />
                          <span>Log out</span>
                        </div>
                      </div>
                    </>
                  )}

                  <div 
                    onClick={() => setShowAccountPopover(!showAccountPopover)}
                    className="flex items-center justify-between p-2.5 rounded-2xl bg-gray-100 dark:bg-[#202c33] hover:bg-gray-200/80 dark:hover:bg-[#28353d] cursor-pointer transition-all border border-gray-200 dark:border-[#2f3b43]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {(() => {
                        const activeSavedAcct = savedAccounts.find((acct) =>
                          Boolean(
                            (authUid && acct.uid === authUid) ||
                            (!authUid && (acct.identifier === userAccountLabel || acct.displayName === userName))
                          )
                        );
                        const profilePhotoUrl = auth.currentUser?.photoURL || activeSavedAcct?.photoURL || null;
                        return profilePhotoUrl ? (
                          <img
                            src={profilePhotoUrl}
                            alt={userName || userAccountLabel || 'Profile'}
                            referrerPolicy="no-referrer"
                            className="w-8 h-8 rounded-full object-cover shrink-0 border border-gray-200 dark:border-white/15"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-[#075E54] text-white flex items-center justify-center font-bold text-xs shrink-0">
                            {(userName || userAccountLabel || 'U')[0].toUpperCase()}
                          </div>
                        );
                      })()}
                      <div className="min-w-0 text-left">
                        <div className="font-bold text-xs text-gray-900 dark:text-white truncate">
                          {userAccountLabel || userName || 'Personal Account'}
                        </div>
                        <div className="text-[10px] text-gray-500 dark:text-[#8696a0]">
                          Personal account
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={14} className={`text-gray-400 transition-transform ${showAccountPopover ? 'rotate-90' : ''}`} />
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Rename Chat Modal (Mobile-keyboard safe, never auto-closes on blur) */}
      <AnimatePresence>
        {editingSessionId !== null && (
          <div
            className="fixed inset-0 z-[60] bg-black/60 flex items-start sm:items-center justify-center pt-16 sm:pt-4 p-4 backdrop-blur-xs"
            onClick={() => setEditingSessionId(null)}
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              className="bg-white dark:bg-[#1e2428] rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-gray-200 dark:border-[#2f3b43]"
              onClick={(e) => e.stopPropagation()}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (editingSessionId !== null) {
                    renameSession(editingSessionId, editingTitle);
                  }
                  setEditingSessionId(null);
                }}
              >
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-9 h-9 rounded-full bg-[#00a884]/15 flex items-center justify-center text-[#075E54] dark:text-[#00FF88] shrink-0">
                    <Pencil size={17} />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-gray-900 dark:text-white">Hindura izina ry&apos;ikiganiro</h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400">Andika izina rishya maze ukande Bika.</p>
                  </div>
                </div>
                <input
                  ref={renameInputRef}
                  type="text"
                  maxLength={120}
                  value={editingTitle}
                  onChange={(e) => setEditingTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingSessionId(null);
                    }
                  }}
                  placeholder="Izina ry'ikiganiro..."
                  className="w-full text-sm bg-gray-50 dark:bg-[#111b21] px-3 py-2.5 rounded-xl border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-gray-900 dark:text-white"
                />
                <div className="flex items-center justify-end gap-2 mt-4">
                  <button
                    type="button"
                    onClick={() => setEditingSessionId(null)}
                    className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  >
                    Reka
                  </button>
                  <button
                    type="submit"
                    disabled={!editingTitle.trim()}
                    className="px-4 py-1.5 rounded-xl text-xs font-bold bg-[#00a884] hover:bg-[#075E54] disabled:opacity-50 text-white shadow-sm transition-colors cursor-pointer"
                  >
                    Bika
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Single Chat Delete Confirmation Modal */}
      <AnimatePresence>
        {sessionToDelete !== null && (
          <div className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4 backdrop-blur-xs">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.9, opacity: 0 }} 
              className="bg-white dark:bg-[#1e2428] rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-gray-200 dark:border-[#2f3b43]"
            >
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/50 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
                  <Trash2 size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-gray-900 dark:text-white">Delete conversation?</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    This chat will be moved to Trash and kept for {CHAT_TRASH_RETENTION_DAYS} days before being permanently deleted.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 mt-5">
                <button 
                  onClick={() => setSessionToDelete(null)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button 
                  onClick={() => void deleteSession(sessionToDelete)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 text-white shadow-sm transition-colors cursor-pointer"
                >
                  Move to Trash
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Clear All Chats Confirmation Modal */}
      <AnimatePresence>
        {showClearConfirm && (
          <div
            className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4 backdrop-blur-xs"
            onClick={() => {
              if (!isClearingChats) setShowClearConfirm(false);
            }}
          >
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.9, opacity: 0 }} 
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-[#1e2428] rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-gray-200 dark:border-[#2f3b43]"
            >
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/50 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-gray-900 dark:text-white">Clear all conversations?</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    All your conversations will be permanently removed from your chat history and the database. This action cannot be undone.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 mt-5">
                <button 
                  type="button"
                  disabled={isClearingChats}
                  onClick={() => setShowClearConfirm(false)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button 
                  type="button"
                  disabled={isClearingChats}
                  onClick={() => void clearAllSessions()}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  {isClearingChats && <Loader2 size={13} className="animate-spin" />}
                  <span>{isClearingChats ? 'Clearing...' : 'Clear All'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 15-Day Chat Trash Modal */}
      <AnimatePresence>
        {showChatTrashModal && (
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => closeModalStep('chatTrash')}
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-5 sm:p-6 w-full max-w-lg max-h-[88vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-gray-200 dark:border-[#2f3b43] shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => closeModalStep('chatTrash')}
                    aria-label="Back"
                    className="p-1.5 text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  >
                    <ChevronRight size={18} className="rotate-180" />
                  </button>
                  <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <RotateCcw size={18} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-base text-gray-900 dark:text-white truncate">
                      Trash ({CHAT_TRASH_RETENTION_DAYS} days)
                    </h3>
                    <p className="text-[11px] text-gray-500 dark:text-[#8696a0] truncate">
                      Deleted chats stay here for {CHAT_TRASH_RETENTION_DAYS} days before being permanently removed.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {chatTrashItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowEmptyTrashConfirm(true)}
                      className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/35 hover:bg-red-100 dark:hover:bg-red-950/60 transition-colors cursor-pointer"
                    >
                      Empty Trash
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => closeModalStep('chatTrash')}
                    aria-label="Close trash"
                    className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                {isLoadingChatTrash ? (
                  <div className="py-12 flex flex-col items-center justify-center text-gray-400 dark:text-[#8696a0] gap-2">
                    <Loader2 size={24} className="animate-spin text-[#00a884]" />
                    <span className="text-xs">Loading Trash...</span>
                  </div>
                ) : chatTrashItems.length === 0 ? (
                  <div className="py-12 text-center px-4">
                    <RotateCcw size={34} className="mx-auto text-gray-300 dark:text-gray-600 mb-2.5" />
                    <p className="text-sm font-semibold text-gray-600 dark:text-gray-300">
                      Trash is empty
                    </p>
                    <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                      Deleted conversations stay here for {CHAT_TRASH_RETENTION_DAYS} days so you can restore them anytime.
                    </p>
                  </div>
                ) : (
                  chatTrashItems.map((item) => {
                    const effectiveExpiresAtMs =
                      item.expiresAtMs ||
                      (item.deletedAtMs ? item.deletedAtMs + CHAT_TRASH_RETENTION_MS : trashCountdownNowMs + CHAT_TRASH_RETENTION_MS);
                    const msLeft = Math.max(0, effectiveExpiresAtMs - trashCountdownNowMs);
                    const isExpiringSoon = msLeft <= 2 * 24 * 60 * 60 * 1000;
                    const countdownLabel = formatTrashCountdown(msLeft);
                    const isRestoringThis = restoringTrashId === item.trashId;
                    const isDeletingThis = deletingTrashId === item.trashId;

                    return (
                      <div
                        key={item.trashId}
                        className="p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] flex flex-col gap-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <MessageSquare size={14} className="text-[#00a884] shrink-0" />
                              <h4 className="text-xs font-bold text-gray-900 dark:text-white truncate">
                                {item.title || 'Chat'}
                              </h4>
                            </div>
                            {item.previewText && (
                              <p className="text-[11px] text-gray-500 dark:text-[#8696a0] line-clamp-2 mt-1">
                                {item.previewText}
                              </p>
                            )}
                          </div>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 flex items-center gap-1 tabular-nums whitespace-nowrap ${
                              isExpiringSoon
                                ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                            title={`Auto-deletes on ${new Date(effectiveExpiresAtMs).toLocaleString()}`}
                          >
                            <Clock size={10} className="shrink-0" />
                            <span>{countdownLabel}</span>
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-200/70 dark:border-[#2a3942]">
                          <span className="text-[10px] text-gray-400 dark:text-gray-500">
                            {item.messageCount} {item.messageCount === 1 ? 'message' : 'messages'} · {new Date(item.deletedAtMs).toLocaleDateString()}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={Boolean(restoringTrashId) || Boolean(deletingTrashId)}
                              onClick={() => void handleDeleteTrashForever(item.trashId)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              {isDeletingThis ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
                              <span>Delete forever</span>
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(restoringTrashId) || Boolean(deletingTrashId)}
                              onClick={() => void handleRestoreTrashedChat(item)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#00a884] hover:bg-[#075E54] text-white disabled:opacity-50 transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              {isRestoringThis ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />}
                              <span>Restore</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Empty Trash Forever Confirmation Modal */}
      <AnimatePresence>
        {showEmptyTrashConfirm && (
          <div className="fixed inset-0 z-[60] bg-black/65 flex items-center justify-center p-4 backdrop-blur-xs">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-[#1e2428] rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-gray-200 dark:border-[#2f3b43]"
            >
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/50 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-gray-900 dark:text-white">Empty Trash permanently?</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    All chats in Trash will be permanently deleted and cannot be recovered.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 mt-5">
                <button
                  type="button"
                  disabled={isEmptyingTrash}
                  onClick={() => setShowEmptyTrashConfirm(false)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isEmptyingTrash}
                  onClick={() => void handleEmptyTrashForever()}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  {isEmptyingTrash && <Loader2 size={13} className="animate-spin" />}
                  <span>{isEmptyingTrash ? 'Deleting...' : 'Delete Forever'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Forex Updates Manual Settings Modal */}
      <AnimatePresence>
        {showForexSettingsModal && currentSessionId === FOREX_CHANNEL_SESSION_ID && (
          <div
            className="fixed inset-0 z-[55] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => closeModalStep('forexSettings')}
          >
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              transition={{ type: 'spring', damping: 24, stiffness: 300 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-[#14171a] border border-gray-200 dark:border-[#2a2f35] shadow-2xl rounded-2xl p-5 w-full max-w-md max-h-[88vh] flex flex-col"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-gray-200 dark:border-[#262b31] shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-[#00FF88] flex items-center justify-center shrink-0">
                    <TrendingUp size={18} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold text-gray-900 dark:text-[#e9edef] truncate">
                      {forexSettings.forexLanguage === 'rw'
                        ? 'Forex Updates · Manual'
                        : 'Forex Updates · Manual Only'}
                    </h3>
                    <div className="text-xs text-gray-500 dark:text-[#8696a0] flex items-center gap-1.5 truncate">
                      <span className="uppercase font-medium">{forexSettings.forexLanguage}</span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">Last checked: {formatForexKigaliClock(lastForexCheckedAtMs)}</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => closeModalStep('forexSettings')}
                  aria-label="Close Forex Settings"
                  className="p-2 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-white/5 transition-colors cursor-pointer shrink-0"
                >
                  <X size={17} />
                </button>
              </div>

              {/* Scrollable Controls */}
              <div className="divide-y divide-gray-200 dark:divide-[#262b31] overflow-y-auto flex-1 pr-0.5">
                {/* 1. Live XAU/USD + Check Now + Clear */}
                <div className="py-4 space-y-3">
                  <button
                    type="button"
                    onClick={() => void refreshLiveGoldSpot(true)}
                    title="Refresh live Gold (XAU/USD) spot price"
                    className={`w-full min-h-[42px] px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors border tabular-nums ${
                      goldSpotQuote?.trend === 'bullish'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-[#00FF88]'
                        : goldSpotQuote?.trend === 'bearish'
                          ? 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
                          : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span>🪙</span>
                      <span>XAU/USD Live Spot</span>
                    </span>
                    <span className="flex items-center gap-1.5 font-mono font-bold">
                      <span>
                        {goldSpotQuote
                          ? `$${goldSpotQuote.priceUsd.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}`
                          : isLoadingGoldSpot
                            ? '...'
                            : 'Refresh'}
                      </span>
                      {goldSpotQuote && typeof goldSpotQuote.changePercent === 'number' && (
                        <span className="text-[11px] opacity-90">
                          {goldSpotQuote.trend === 'bullish' ? '▲' : goldSpotQuote.trend === 'bearish' ? '▼' : '•'}{' '}
                          {goldSpotQuote.changePercent > 0 ? '+' : ''}
                          {goldSpotQuote.changePercent.toFixed(2)}%
                        </span>
                      )}
                    </span>
                  </button>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={isCheckingForex}
                      onClick={() => void runForexMonitorCycle(true)}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-[#00a884] hover:bg-[#008f6f] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      <RefreshCw size={14} className={isCheckingForex ? 'animate-spin' : ''} />
                      <span>{isCheckingForex ? 'Checking...' : 'Check Now'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isClearingForex}
                      onClick={() => setShowClearForexConfirm(true)}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/25 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
                    >
                      <Trash2 size={14} />
                      <span>{forexSettings.forexLanguage === 'rw' ? 'Siba Yose' : 'Clear Data'}</span>
                    </button>
                  </div>
                </div>

                {/* 2. Language Selector */}
                <div className="py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-gray-900 dark:text-[#e9edef]">
                      {forexSettings.forexLanguage === 'rw' ? 'Ururimi rw’amakuru' : 'Update language'}
                    </div>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0] mt-0.5">
                      {forexSettings.forexLanguage === 'rw'
                        ? 'Hitamo ururimi rw’isesengura rya Forex'
                        : 'Choose language for Forex updates & commentary'}
                    </p>
                  </div>
                  <select
                    aria-label="Forex update language"
                    value={forexSettings.forexLanguage}
                    onChange={(e) => handleChangeAppLanguage(e.target.value)}
                    className="min-h-[40px] text-xs font-semibold rounded-xl px-3 py-2 bg-gray-100 dark:bg-[#1b1f24] border border-gray-300 dark:border-[#343a42] text-gray-900 dark:text-[#e9edef] focus:outline-none focus:border-[#00a884] shrink-0 cursor-pointer"
                  >
                    {FOREX_LANGUAGE_OPTIONS.map((lang) => (
                      <option key={lang.id} value={lang.id}>{lang.label}</option>
                    ))}
                  </select>
                </div>

                {/* 3. Watched Pairs & Macro Filters */}
                <div className="py-4 space-y-2.5">
                  <div>
                    <div className="text-[13px] font-semibold text-gray-900 dark:text-[#e9edef]">
                      Watched Pairs &amp; Macro Filters
                    </div>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0] mt-0.5">
                      Manual Fetch — choose pairs &amp; macro topics to include
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {FOREX_PAIR_FILTER_OPTIONS.map((opt) => {
                      const active = forexSettings.forexWatchedPairs.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleToggleForexWatchedPair(opt.id)}
                          className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-[#00FF88]'
                              : 'bg-gray-100 dark:bg-[#1b1f24] border-gray-200 dark:border-[#2c333c] text-gray-700 dark:text-[#aeb5bc] hover:text-gray-900 dark:hover:text-white'
                          }`}
                        >
                          {opt.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Advanced Chart Analyzer & MT5 Bridge */}
                <div className="py-4 space-y-2">
                  <div className="text-[13px] font-semibold text-gray-900 dark:text-[#e9edef]">
                    {forexSettings.forexLanguage === 'rw'
                      ? 'TradingView Chart & MT5 Integration'
                      : 'TradingView Chart & MT5 Integration'}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        closeModalStep('forexSettings');
                        setShowChartAnalyzerModal(true);
                      }}
                      className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-700 dark:text-[#00FF88] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <CandlestickChart size={15} />
                      <span>{forexSettings.forexLanguage === 'rw' ? 'Sesengura Chart' : 'Analyze Chart'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closeModalStep('forexSettings');
                        setShowMt5BridgeModal(true);
                      }}
                      className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold bg-gray-100 dark:bg-[#1b1f24] hover:bg-gray-200 dark:hover:bg-[#232930] border border-gray-300 dark:border-[#343a42] text-gray-800 dark:text-[#e9edef] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Terminal size={15} />
                      <span>MT5 Bridge</span>
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Clear All Forex Data Confirmation Modal */}
      <AnimatePresence>
        {showClearForexConfirm && (
          <div className="fixed inset-0 z-[60] bg-black/65 flex items-center justify-center p-4 backdrop-blur-xs">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-[#1e2428] rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-gray-200 dark:border-[#2f3b43]"
            >
              <div className="flex items-start gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/50 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
                  <Trash2 size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-gray-900 dark:text-white">
                    {forexSettings.forexLanguage === 'rw'
                      ? 'Siba amakuru yose ya Forex?'
                      : 'Clear all Forex updates?'}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                    {forexSettings.forexLanguage === 'rw'
                      ? 'Ibi birasiba amakuru yose ya Forex yabitswe hano no muri Cloud kugira ngo utangire bushya, ariko ibiganiro byawe bisanzwe na Settings ntibikorwaho.'
                      : 'This deletes all stored Forex chat updates and seen history locally and in Cloud so you start fresh. Regular chats and settings stay untouched.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 mt-5">
                <button
                  type="button"
                  disabled={isClearingForex}
                  onClick={() => setShowClearForexConfirm(false)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {forexSettings.forexLanguage === 'rw' ? 'Reka' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={isClearingForex}
                  onClick={() => void handleClearAllForexData()}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  {isClearingForex && <Loader2 size={13} className="animate-spin" />}
                  <span>
                    {isClearingForex
                      ? forexSettings.forexLanguage === 'rw'
                        ? 'Gusiba...'
                        : 'Clearing...'
                      : forexSettings.forexLanguage === 'rw'
                        ? 'Siba Yose'
                        : 'Clear All Data'}
                  </span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Clear All News Data Confirmation Modal */}
      <AnimatePresence>
        {showClearNewsConfirm && (
          <div className="fixed inset-0 z-[60] bg-black/65 flex items-center justify-center p-4 backdrop-blur-xs">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-[#1e2428] rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-gray-200 dark:border-[#2f3b43]"
            >
              <div className="flex items-start gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/50 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
                  <Trash2 size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-gray-900 dark:text-white">
                    Siba amakuru yose ya Izi AI?
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                    Ibi birasiba burundu amakuru yose ari muri iyi channel hano no muri Cloud Firestore. Amakuru ashize ntazongera kugaruka cyangwa kwisubiramo; ibiganiro byawe bisanzwe na Settings ntibikorwaho.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 mt-5">
                <button
                  type="button"
                  disabled={isClearingNews}
                  onClick={() => setShowClearNewsConfirm(false)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Reka
                </button>
                <button
                  type="button"
                  disabled={isClearingNews}
                  onClick={() => void handleClearAllNewsData()}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  {isClearingNews && <Loader2 size={13} className="animate-spin" />}
                  <span>{isClearingNews ? 'Gusiba...' : 'Siba Yose / Clear All'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ChartAnalyzerModal
        isOpen={showChartAnalyzerModal}
        language={forexSettings.forexLanguage}
        onClose={() => setShowChartAnalyzerModal(false)}
        onAnalyze={(prompt, attachment) => {
          void handleSendMessage(prompt, attachment);
        }}
        onOpenMt5Bridge={() => setShowMt5BridgeModal(true)}
      />

      <Mt5BridgeModal
        isOpen={showMt5BridgeModal}
        language={forexSettings.forexLanguage}
        onClose={() => setShowMt5BridgeModal(false)}
        onUsePrompt={(prompt) => {
          void handleSendMessage(prompt);
        }}
      />

      {/* Logout Warning Confirmation Modal */}
      <AnimatePresence>
        {showLogoutConfirm && (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 backdrop-blur-xs">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.9, opacity: 0 }} 
              className="bg-white dark:bg-[#1e2428] rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-gray-200 dark:border-[#2f3b43]"
            >
              <div className="flex items-start gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-amber-500/15 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                  <AlertTriangle size={22} />
                </div>
                <div>
                  <h3 className="font-bold text-sm sm:text-base text-gray-900 dark:text-white">
                    Urashaka gusohoka muri konti? (Logout)
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                    Nusohoka uzasabwa kongera kwinjira (Login) kugira ngo ukomeze gukoresha Izi AI kuri iki gikoresho.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2.5 mt-5">
                <button 
                  type="button"
                  onClick={() => setShowLogoutConfirm(false)}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button 
                  type="button"
                  onClick={async () => {
                    const committedAppearance = commitAppearanceFontDrafts();
                    const logoutFlushTasks: Promise<unknown>[] = [];
                    const currentUid = auth.currentUser?.uid || authUid;
                    if (currentUid && auth.currentUser?.uid === currentUid) {
                      logoutFlushTasks.push(
                        flushCurrentSettingsToCloud(committedAppearance, {
                          force: true,
                          mutationRevision: localSettingsRevisionRef.current,
                        }).catch(() => undefined)
                      );
                      if (cloudHydratedUidRef.current === currentUid) {
                        logoutFlushTasks.push(
                          syncChatSessionsToCloud(currentUid, latestSessionsRef.current).catch(() => undefined)
                        );
                      }
                    }
                    if (logoutFlushTasks.length > 0) {
                      await Promise.race([
                        Promise.allSettled(logoutFlushTasks),
                        new Promise<void>((resolve) => window.setTimeout(resolve, 4500)),
                      ]);
                    }

                    localStorage.removeItem('kevin_user_name');
                    localStorage.removeItem('kevin_ai_user_name');
                    localStorage.removeItem('kevin_user_account');
                    localStorage.removeItem('kevin_cloud_migrated_uid');
                    localStorage.removeItem(LAST_AUTHENTICATED_UID_KEY);
                    setAuthUid(null);
                    resetAccountEphemeralState();
                    setChatSearchQuery('');
                    setDrawerOpen(false);
                    setShowWhatsAppModal(false);
                    setShowLiveScoreModal(false);
                    setShowAgentModal(false);
                    setShowSettingsModal(false);
                    setUserName('');
                    setUserAccountLabel('');
                    setTempUserName('');
                    setLoginPassword('');
                    setLoginPhoneNickname('');
                    setLoginError('');
                    setCountryDropdownOpen(false);
                    setAuthMode('login');
                    setShowLogoutConfirm(false);
                    setShowGoogleChooserModal(false);
                    setIsGoogleSigningIn(false);
                    setActiveGoogleChooserEmail(null);
                    setShowProfileModal(true);
                    await signOutFirebaseAuth();
                    showToastMessage("⚠️ Wasohotse muri konti yawe.");
                  }}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <User size={13} />
                  <span>Logout</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Chat Area */}
      <div className="relative flex-1 min-h-0 flex flex-col">
      {currentSessionId === FOREX_CHANNEL_SESSION_ID && (
        <div className="shrink-0 z-20 pt-14 px-4 pb-2 bg-[#efeae2]/85 dark:bg-[#0b141a]/80 backdrop-blur-md border-b border-black/5 dark:border-white/10">
          <div className="max-w-3xl mx-auto flex items-center gap-1.5 p-1 rounded-xl bg-black/5 dark:bg-white/5 border border-black/5 dark:border-white/10">
            <button
              type="button"
              onClick={() => setForexActiveTab('news')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                forexActiveTab === 'news'
                  ? 'bg-white dark:bg-[#202c33] text-[#075E54] dark:text-[#00FF88] shadow-sm'
                  : 'text-gray-600 dark:text-[#aebac1] hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Newspaper size={13} />
              <span>News</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setForexActiveTab('agent');
                markMt5AgentRead();
              }}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                forexActiveTab === 'agent'
                  ? 'bg-white dark:bg-[#202c33] text-[#075E54] dark:text-[#00FF88] shadow-sm'
                  : 'text-gray-600 dark:text-[#aebac1] hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Bot size={13} />
              <span>MT5 Agent</span>
              {mt5AgentStatus?.killSwitchTriggered ? (
                <span className="w-2 h-2 rounded-full bg-red-500" title="Kill switch triggered" />
              ) : mt5AgentStatus?.running ? (
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" title="Agent running" />
              ) : null}
              {mt5AgentUnread && forexActiveTab !== 'agent' && (
                <span className="w-2 h-2 rounded-full bg-amber-400" title="New agent events" />
              )}
            </button>
          </div>
        </div>
      )}
      <main
        ref={chatContainerRef}
        className={`flex-1 overflow-y-auto px-4 pb-4 relative chat-scroll-area ${
          currentSessionId === FOREX_CHANNEL_SESSION_ID ? 'pt-3' : 'pt-14'
        }`}
      >
        {currentSessionId === FOREX_CHANNEL_SESSION_ID && forexActiveTab === 'agent' ? (
          <Mt5AgentChannelFeed
            bridgeConfigured={Boolean(getStoredMt5BridgeUrl().trim())}
            status={mt5AgentStatus}
            logs={mt5AgentLogs}
            isRefreshing={isRefreshingMt5Agent}
            pollError={mt5AgentPollError}
            onRefresh={() => void refreshMt5AgentStatus(true)}
            onClearLogs={handleClearMt5AgentLogs}
            onOpenControls={() => {
              markMt5AgentRead();
              navigateModalStep(null, 'mt5BridgeSettings');
            }}
          />
        ) : (
          !(currentSessionId === FOREX_CHANNEL_SESSION_ID && forexActiveTab === 'news' && visibleMt5AgentNewsPosts.length > 0) &&
          (messages.length === 0 || (messages.length === 1 && messages[0].sender === 'kevin' && messages[0].text.includes("Hello! I'm Izi AI")))
        ) ? (
          currentSessionId === NEWS_CHANNEL_SESSION_ID ? (
            <div className="flex flex-col items-center justify-center min-h-[75%] text-center py-10 px-4">
              <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-[#075E54] to-[#00a884] text-white flex items-center justify-center shadow-xl mb-5">
                <Newspaper size={36} />
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white mb-2">
                📰 Amakuru ya Izi AI
              </h2>
              <p className="text-sm text-gray-600 dark:text-[#b1bcc2] max-w-md leading-relaxed">
                {newsEnabled
                  ? "Hano ni ho amakuru mashya yose azajya aza buri gihe (06:00 Tech/AI na 15:00 Ubusesenguzi bwa Siporo) atabangamiye ibiganiro byawe bya buri munsi."
                  : 'Amakuru mashya ya buri munsi arafunze kuri ubu. Kanda buto iri hasi kugira ngo uyafungure (Enable News).'}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                {!newsEnabled && (
                  <button
                    type="button"
                    onClick={() => handleToggleNewsEnabled(true)}
                    className="px-4 py-2 rounded-xl izi-accent-btn text-xs font-bold shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
                  >
                    <Newspaper size={14} />
                    <span>Enable News (Fungura Amakuru)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={startNewChat}
                  className={`px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer ${
                    newsEnabled
                      ? 'izi-accent-btn'
                      : 'bg-gray-200 dark:bg-[#2a3942] hover:bg-gray-300 dark:hover:bg-[#374248] text-gray-800 dark:text-white'
                  }`}
                >
                  Subira mu biganiro (New Chat)
                </button>
              </div>
            </div>
          ) : currentSessionId === FOREX_CHANNEL_SESSION_ID ? (
            <div className="flex flex-col items-center justify-center min-h-[75%] text-center py-8 px-4 max-w-xl mx-auto">
              <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-emerald-600 to-teal-500 text-white flex items-center justify-center shadow-xl mb-5">
                <TrendingUp size={36} />
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white mb-2">
                💱 Forex Market Updates
              </h2>
              <p className="text-sm text-gray-600 dark:text-[#b1bcc2] max-w-md leading-relaxed">
                {forexSettings.forexLanguage === 'rw'
                  ? 'Amakuru ya Forex ari mu buryo bwa Manual / On-Demand gusa (nta background polling). Kanda "Check Now", ufungure Settings hejuru, cyangwa ubaze Izi AI ikibazo cy’isoko muri iyi chat.'
                  : `Forex updates run strictly on Manual / On-Demand mode (background auto-polling disabled). Tap "Check Now", open Settings above, or ask directly in this chat for verified market-moving news and live XAU/USD analysis in ${getForexLanguageLabel(forexSettings.forexLanguage)}.`}
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={isCheckingForex}
                  onClick={() => void runForexMonitorCycle(true)}
                  className="px-4 py-2 rounded-xl izi-accent-btn text-xs font-bold shadow-sm transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw size={14} className={isCheckingForex ? 'animate-spin' : ''} />
                  <span>{isCheckingForex ? 'Checking feeds...' : 'Check Now'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowForexSettingsModal(true);
                    void refreshLiveGoldSpot(false);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-gray-200 dark:bg-[#2a3942] hover:bg-gray-300 dark:hover:bg-[#374248] text-gray-800 dark:text-white shadow-sm transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Settings size={14} />
                  <span>Settings</span>
                </button>
                <button
                  type="button"
                  onClick={startNewChat}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-gray-200 dark:bg-[#2a3942] hover:bg-gray-300 dark:hover:bg-[#374248] text-gray-800 dark:text-white shadow-sm transition-colors cursor-pointer"
                >
                  Regular Chat
                </button>
              </div>
            </div>
          ) : (
          <div className="flex flex-col items-center justify-center min-h-[80%] text-center py-10 px-4">
            <div className="mb-6 animate-float relative flex items-center justify-center">
              <div className="absolute -inset-1.5 rounded-full bg-emerald-500/20 blur-md animate-pulse pointer-events-none" />
              <div className="relative w-32 h-32 flex items-center justify-center shadow-xl shadow-emerald-500/25 ring-4 ring-emerald-500/30 rounded-full overflow-hidden bg-emerald-500/10 backdrop-blur-sm">
                <img
                  src="/assets/aistudio/jesus_10245fcc.png"
                  alt="Izi AI Welcome"
                  className="w-full h-full object-cover object-top"
                />
              </div>
            </div>
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
            >
              <h1 className="text-3xl sm:text-4xl md:text-5xl font-black mb-4 text-gray-900 dark:text-white tracking-tight">
                Happy {new Date().toLocaleDateString('en-US', { weekday: 'long' })} {userName || localStorage.getItem('kevin_user_name') || localStorage.getItem('kevin_ai_user_name') || 'Kevin'}!
              </h1>
            </motion.div>
            <p className="text-gray-600 dark:text-[#b1bcc2] mb-6 max-w-md leading-relaxed">
              Ubu ushobora kumbaza ikibazo icyo ari cyose, niteguye guhita nkugufasha?
            </p>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 w-full max-w-md mx-auto">
              {[
                { id: 'football_livescore', q: "Football Live Score", s: "⚽ Scores, Lineups & Table", isFootball: true },
                { id: 'yt_yatapita', q: "Nshurangira", s: "Yatapita by Diamond Platnumz", isYoutube: true },
                { id: 'whatsapp_agent', q: "WhatsApp Agent", s: "💬 AI WhatsApp Auto Reply", isWhatsApp: true },
                { id: 'kevin_photo', q: "Nyereka ifoto y'uwakuremye (Kevin)", s: "📸 Ifoto y'Uwakuremye" },
                { id: 'email_reply', q: "Subiza ubutumwa kuri Email", s: "📧 Soma & usubize Emails" },
              ].map((card, i) => (
                <div
                  key={card.id || i}
                  className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#222e35] p-2.5 sm:p-3 rounded-2xl cursor-pointer hover:shadow-md hover:border-[#25D366] dark:hover:border-[#00a884] transition-all text-left group flex flex-col justify-center"
                  onClick={() => {
                    if ((card as any).isFootball) {
                      setShowLiveScoreModal(true);
                    } else if (card.id === 'yt_yatapita') {
                      handleWelcomeYoutubePlay();
                    } else if (card.id === 'whatsapp_agent') {
                      setShowWhatsAppModal(true);
                    } else if (card.id === 'email_reply') {
                      setShowEmailModal(true);
                    } else {
                      handleSendMessage(card.q);
                    }
                  }}
                >
                  <p className="text-xs sm:text-sm font-semibold text-gray-800 dark:text-[#e9edef] group-hover:text-[#075E54] dark:group-hover:text-[#00FF88] transition-colors flex items-center gap-1.5">
                    <span>{card.q}</span>
                    {(card as any).isFootball && (
                      <SoccerPlayerShootingIcon size={16} className="text-[#075E54] dark:text-[#00FF88] shrink-0" />
                    )}
                    {card.isYoutube && (
                      <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" aria-label="YouTube">
                        <path
                          fill="#FF0000"
                          d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
                        />
                        <path fill="#FFFFFF" d="M9.545 15.568V8.432L15.818 12z" />
                      </svg>
                    )}
                    {card.isWhatsApp && (
                      <svg viewBox="0 0 24 24" className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 text-[#25D366]" fill="currentColor" aria-label="WhatsApp">
                        <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-2.646-1.025-5.13-2.887-6.99-1.863-1.86-4.345-2.888-6.99-2.888-5.449 0-9.886 4.434-9.889 9.885-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.124-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
                      </svg>
                    )}
                  </p>
                  <p className="text-[10px] sm:text-xs text-gray-500 dark:text-[#8696a0] mt-1">{card.s}</p>
                </div>
              ))}
            </div>
          </div>
          )
        ) : (
          <div className="space-y-4">
            {currentSessionId === NEWS_CHANNEL_SESSION_ID && (
              <div className="p-3 rounded-2xl bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] flex items-center justify-between gap-3 shadow-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-sky-500/10 text-sky-500 flex items-center justify-center shrink-0">
                    <Newspaper size={16} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-gray-900 dark:text-white truncate">
                      {newsEnabled ? 'Amakuru ya buri munsi arafunguye' : 'Amakuru ya buri munsi arafunze'}
                    </div>
                    <div className="text-[11px] text-gray-500 dark:text-[#8696a0] truncate">
                      {newsEnabled ? '06:00 Tech/AI & 15:00 Siporo buri munsi.' : 'Fungura switch kugira ngo wongere guhabwa amakuru.'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isClearingNews || messages.length === 0}
                    onClick={() => setShowClearNewsConfirm(true)}
                    className="px-2.5 py-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/25 text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-40"
                    title="Siba Amakuru Yose / Clear All"
                  >
                    <Trash2 size={12} />
                    <span>Siba Yose</span>
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={newsEnabled}
                    aria-label="Enable News"
                    onClick={() => handleToggleNewsEnabled(!newsEnabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                      newsEnabled ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#444]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                        newsEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            )}
            {currentSessionId === FOREX_CHANNEL_SESSION_ID && forexActiveTab === 'news' && (
              <div className="p-2.5 rounded-2xl bg-white/95 dark:bg-[#202c33] border border-emerald-500/25 flex flex-wrap items-center justify-between gap-2 shadow-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-[#00FF88] flex items-center justify-center shrink-0">
                    <Bot size={14} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-gray-900 dark:text-white truncate">
                      MT5 Agent Analysis ({visibleMt5AgentNewsPosts.length}/{mt5AgentNewsPosts.length})
                    </div>
                    <div className="text-[10px] text-gray-500 dark:text-[#8696a0] truncate">
                      {forexSettings.forexLanguage === 'rw'
                        ? 'Bikwa kuri localStorage gusa (ZERO Firestore)'
                        : 'Device localStorage only (ZERO Firestore)'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !postAgentLogsInChat;
                      setPostAgentLogsInChat(next);
                      setMt5AgentPostInChatPref(next);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
                      postAgentLogsInChat
                        ? 'bg-teal-500/15 border-teal-500/40 text-teal-700 dark:text-teal-300'
                        : 'bg-gray-100 dark:bg-[#182229] border-gray-300 dark:border-[#374248] text-gray-600 dark:text-[#aebac1]'
                    }`}
                  >
                    <MessageSquare size={11} />
                    <span>Chat: {postAgentLogsInChat ? 'ON' : 'OFF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !showHoldAgentScans;
                      setShowHoldAgentScans(next);
                      setMt5AgentShowHoldPref(next);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer ${
                      showHoldAgentScans
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-[#00FF88]'
                        : 'bg-gray-100 dark:bg-[#182229] border-gray-300 dark:border-[#374248] text-gray-600 dark:text-[#aebac1]'
                    }`}
                  >
                    {showHoldAgentScans ? <Eye size={11} /> : <EyeOff size={11} />}
                    <span>HOLD: {showHoldAgentScans ? 'ON' : 'OFF'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={mt5AgentNewsPosts.length === 0}
                    onClick={handleClearMt5AgentNewsPosts}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-600 dark:text-red-400 transition-colors cursor-pointer disabled:opacity-40"
                    title="Clear local MT5 Agent analysis posts (does not touch Firestore)"
                  >
                    <Trash2 size={11} />
                    <span>Clear Agent Posts</span>
                  </button>
                </div>
              </div>
            )}
            {isLoadingChatMessages && (
              <div className="flex justify-center py-1">
                <div className="px-3 py-1 rounded-full text-[11px] font-medium bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] text-gray-500 dark:text-[#8696a0] flex items-center gap-1.5 shadow-xs">
                  <Loader2 size={12} className="animate-spin" />
                  <span>Loading messages...</span>
                </div>
              </div>
            )}
            {(() => {
              const activeSessionObj = sessions.find((s) => s.id === currentSessionId);
              if (activeSessionObj?.hasMoreOlderMessages) {
                return (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={isLoadingOlderMessages}
                      onClick={() => void ensureChatMessagesLoaded(currentSessionId, { loadOlder: true })}
                      className="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-[#28363e] transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isLoadingOlderMessages && <Loader2 size={12} className="animate-spin" />}
                      <span>{isLoadingOlderMessages ? 'Loading...' : 'Load older messages'}</span>
                    </button>
                  </div>
                );
              }
              return null;
            })()}
            <AnimatePresence>
              {(currentSessionId === FOREX_CHANNEL_SESSION_ID && forexActiveTab === 'news'
                ? mergedForexNewsTimeline
                : messages.map((m, idx) => ({ kind: 'msg' as const, id: m.id, timestampMs: idx, order: idx, message: m }))
              ).map((timelineItem) => {
                if (timelineItem.kind === 'mt5_agent') {
                  const post = timelineItem.post;
                  const activeAgentLang: 'rw' | 'en' = forexSettings.forexLanguage === 'rw' ? 'rw' : 'en';
                  const upperEv = (post.event || '').toUpperCase();
                  const badgeTone = upperEv.includes('KILL_SWITCH') || upperEv.includes('ERR')
                    ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/35'
                    : upperEv.includes('OPEN_TRADE') || upperEv.includes('EXECUTE')
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-[#00FF88] border-emerald-500/40'
                      : upperEv.includes('BREAK_EVEN') || upperEv.includes('TRAILING')
                        ? 'bg-teal-500/20 text-teal-700 dark:text-teal-300 border-teal-500/40'
                        : upperEv.includes('SKIP_SPREAD') || upperEv.includes('REJECT_') || upperEv.includes('RATE_LIMIT')
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                          : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';

                  return (
                    <motion.div
                      key={post.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="flex justify-start"
                    >
                      <div className="relative max-w-[92%] sm:max-w-[85%] w-full p-3.5 sm:p-4 rounded-2xl rounded-tl-none shadow-sm bg-emerald-50/60 dark:bg-[#132422] border border-emerald-500/35 border-l-4 border-l-emerald-500 dark:border-l-[#00FF88] text-gray-900 dark:text-[#e9edef] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-emerald-500/20">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-600 dark:bg-teal-600 text-white tracking-wide">
                              <Bot size={11} />
                              MT5 Agent Analysis
                            </span>
                            <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${badgeTone}`}>
                              {post.event}
                            </span>
                            {post.symbol && (
                              <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/80 dark:bg-[#0b141a]/70 border border-emerald-500/25 text-emerald-800 dark:text-emerald-200">
                                {post.symbol}
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[10px] text-emerald-800/80 dark:text-teal-200/80">
                            {formatMt5AgentTimestamp(post.time)}
                          </span>
                        </div>
                        <div className="text-xs sm:text-[13px] leading-relaxed">
                          <MarkdownRenderer content={buildProTraderAnalysis(post, activeAgentLang)} />
                        </div>
                        <div className="flex items-center justify-between pt-1 text-[10px] text-emerald-800/70 dark:text-teal-200/60">
                          <span>Local analysis • saved on device only</span>
                          <span className="font-mono">Izi AI</span>
                        </div>
                      </div>
                    </motion.div>
                  );
                }
                const message = timelineItem.message;
                return (
                <motion.div
                  key={message.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className={`flex ${message.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`relative max-w-[88%] sm:max-w-[82%] ${
                      message.sender === 'user'
                        ? 'p-3.5 sm:p-4 rounded-2xl shadow-xs izi-user-bubble rounded-tr-none text-gray-900 dark:text-[#e9edef]'
                        : (currentSessionId === NEWS_CHANNEL_SESSION_ID || currentSessionId === FOREX_CHANNEL_SESSION_ID)
                          ? 'p-3.5 sm:p-4 rounded-2xl shadow-xs bg-white dark:bg-[#202c33] border border-gray-200/80 dark:border-[#222e35] rounded-tl-none text-gray-900 dark:text-[#e9edef]'
                          : 'px-1 py-1 bg-transparent text-gray-900 dark:text-[#e9edef]'
                    }`}
                  >
                    {(() => {
                      const allMsgImages: string[] = (
                        message.images && message.images.length > 0
                          ? message.images
                          : message.image
                            ? [message.image]
                            : []
                      ).filter((img): img is string => typeof img === 'string' && Boolean(img) && (!message.text || !message.text.includes(img)));

                      if (allMsgImages.length === 0) return null;

                      if (allMsgImages.length === 1) {
                        const singleImg = allMsgImages[0];
                        return (
                          <div className="relative group mb-2 rounded-xl overflow-hidden bg-black/5 dark:bg-black/30 border border-black/10 dark:border-white/10 max-w-[240px] sm:max-w-[270px]">
                            <img 
                              src={singleImg} 
                              className="w-full rounded-xl max-h-52 sm:max-h-60 object-cover cursor-pointer hover:opacity-95 transition-opacity" 
                              alt="Attachment" 
                              onClick={() => setPreviewImage(singleImg)}
                            />
                            {message.sender === 'kevin' && (
                              <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/70 backdrop-blur-sm text-[10px] font-semibold flex items-center gap-1 shadow-md border border-white/20 select-none pointer-events-none z-20">
                                <span className="text-white">Izi</span>
                                <span className="text-[#FF6B00] font-bold">AI</span>
                              </div>
                            )}
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                downloadImage(singleImg, `kevin_ai_${Date.now()}.jpg`, () => {
                                  showToastMessage(message.sender === 'kevin' ? "✨ Ifoto yabitswe ifite watermark ya Izi AI!" : "✨ Ifoto yabitswe!");
                                });
                              }}
                              className="absolute top-1.5 right-1.5 p-1.5 rounded-full bg-black/75 hover:bg-black text-white shadow-md backdrop-blur-xs transition-all hover:scale-105 cursor-pointer flex items-center gap-1 border border-white/10 z-20 opacity-0 group-hover:opacity-100 sm:opacity-90"
                              title="Download Image"
                            >
                              <Download size={13} className="text-[#FF6B00]" />
                            </button>
                          </div>
                        );
                      }

                      return (
                        <div className="mb-2 max-w-[260px] sm:max-w-[300px]">
                          <div className="grid grid-cols-2 gap-1.5 rounded-xl overflow-hidden">
                            {allMsgImages.map((imgUrl, imgIdx) => {
                              const isThirdInThree = allMsgImages.length === 3 && imgIdx === 2;
                              const isFifthInFive = allMsgImages.length === 5 && imgIdx === 4;
                              const isFullRow = isThirdInThree || isFifthInFive;
                              return (
                                <div 
                                  key={imgIdx} 
                                  className={`relative group bg-black/5 dark:bg-black/30 overflow-hidden cursor-pointer rounded-lg border border-black/10 dark:border-white/10 ${
                                    isFullRow ? 'col-span-2' : ''
                                  }`}
                                  onClick={() => setPreviewImage(imgUrl)}
                                >
                                  <img 
                                    src={imgUrl} 
                                    className={`w-full object-cover transition-transform group-hover:scale-105 duration-200 ${
                                      isFullRow ? 'h-28 sm:h-32' : 'h-24 sm:h-28'
                                    }`}
                                    alt={`Attachment ${imgIdx + 1}`} 
                                  />
                                  {message.sender === 'kevin' && (
                                    <div className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-full bg-black/70 backdrop-blur-sm text-[9px] font-semibold flex items-center gap-0.5 shadow-md border border-white/20 select-none pointer-events-none z-20">
                                      <span className="text-white">Izi</span>
                                      <span className="text-[#FF6B00] font-bold">AI</span>
                                    </div>
                                  )}
                                  <button 
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      downloadImage(imgUrl, `kevin_ai_${Date.now()}_${imgIdx + 1}.jpg`, () => {
                                        showToastMessage("✨ Ifoto yabitswe!");
                                      });
                                    }}
                                    className="absolute top-1 right-1 p-1 rounded-full bg-black/70 hover:bg-black text-white shadow-xs opacity-0 group-hover:opacity-100 transition-opacity z-20"
                                    title="Download Image"
                                  >
                                    <Download size={11} className="text-[#FF6B00]" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                          <div className="flex items-center justify-end mt-1 px-0.5">
                            <span className="text-[10px] text-gray-500 dark:text-[#8696a0] font-medium">
                              {allMsgImages.length} amafoto
                            </span>
                          </div>
                        </div>
                      );
                    })()}
                    {message.document && (
                      <div className="my-2.5 p-3 bg-[#F0F2F5] dark:bg-[#2a3942] rounded-xl border border-gray-200 dark:border-[#222e35] flex items-center gap-3">
                        <div className={`w-11 h-11 rounded-xl flex items-center justify-center font-bold text-white text-base ${message.document.type === 'pdf' ? 'bg-red-500' : 'bg-blue-600'}`}>
                          {message.document.type === 'pdf' ? '📄' : '📝'}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-gray-800 dark:text-[#e9edef] truncate">{message.document.name}</p>
                          <p className="text-xs text-gray-500 dark:text-[#8696a0] uppercase">{message.document.type} • {message.document.size}</p>
                        </div>
                      </div>
                    )}
                    {message.audioUrl && (
                      <div className="mb-2.5 flex items-center gap-2 rounded-xl bg-black/5 dark:bg-black/25 p-2 border border-black/10 dark:border-white/10">
                        <Volume2 size={16} className="text-[#075E54] dark:text-[#00FF88] shrink-0" />
                        <audio controls src={message.audioUrl} className="h-8 w-full max-w-[240px]" />
                      </div>
                    )}
                    {message.action && (
                      <div className="my-2.5 rounded-xl border border-[#25D366]/30 bg-[#f0fdf4] dark:bg-[#182229] p-3 space-y-2.5">
                        {message.action.name === 'open_youtube' && message.action.embedUrl && agentPermissions.autoPlayYouTube && (
                          <div className="rounded-xl overflow-hidden bg-black aspect-video w-full shadow-md border border-black/20">
                            <iframe
                              src={message.action.embedUrl}
                              title={message.action.videoTitle || message.action.label}
                              className="w-full h-full"
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                              allowFullScreen
                            />
                          </div>
                        )}
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-[#075E54] text-white flex items-center justify-center text-lg shrink-0">
                            {message.action.name === 'open_youtube' || message.action.name === 'open_audiomack' ? '▶️' :
                              message.action.name === 'open_lark_player' || message.action.name === 'query_device_music' ? '🎵' :
                              message.action.name === 'make_call' ? '📞' :
                              message.action.name === 'send_sms' ? '📩' :
                              message.action.name === 'open_whatsapp' || message.action.name === 'configure_whatsapp_autoreply' || message.action.name === 'scan_whatsapp_chats' ? '💬' :
                              message.action.name === 'reconnect_drive' ? '☁️' :
                              message.action.name === 'open_camera' ? '📸' : '🚀'}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-gray-800 dark:text-[#e9edef] truncate">{message.action.label}</p>
                            <p className="text-xs text-gray-500 dark:text-[#8696a0] truncate">
                              {message.action.name === 'reconnect_drive'
                                ? (message.action.status === 'executed'
                                  ? 'Google Drive yahujwe — irimo gusoma dosiye...'
                                  : 'Kanda buto iri aha wongere uhuze Google Drive nsoma dosiye zawe')
                                : message.action.name === 'open_youtube' && message.action.channel
                                  ? `${message.action.channel} • Playing Now`
                                  : message.action.status === 'choose_contact'
                                    ? 'Hitamo contact imwe hasi'
                                    : message.action.status === 'contact_not_found'
                                      ? 'Contact ntirabikwa — shyiramo nimero cyangwa import'
                                      : message.action.status === 'dialed_needs_permission'
                                        ? 'Dialer yafunguwe — emera Direct Call permission'
                                        : message.action.status === 'needs_permission'
                                          ? 'Permission ikenewe kugira ngo ikore ako kanya'
                                          : message.action.status === 'executed'
                                            ? 'Byakozwe ako kanya (Full Agent)'
                                            : 'Izi AI Device Action'}
                            </p>
                          </div>
                          {(message.action.name === 'open_lark_player' || message.action.name === 'query_device_music') && (
                            <button
                              type="button"
                              onClick={() => {
                                const act = String(message.action!.args?.action || '').toLowerCase();
                                const q = message.action!.songTitle || message.action!.args?.query || '';
                                if (act && act !== 'play' && act !== 'list_songs') {
                                  executeLarkPlayerCommand({
                                    action: act,
                                    query: q,
                                    songTitle: message.action!.songTitle,
                                    artist: message.action!.artist,
                                    playlistName: message.action!.playlistName,
                                    songs: message.action!.args?.songs,
                                    tab: message.action!.args?.tab,
                                  });
                                } else {
                                  playSongInLarkPlayer(q, message.action!.songTitle, message.action!.artist);
                                }
                                showToastMessage(
                                  message.action!.playlistName
                                    ? `🎵 Fungura "${message.action!.playlistName}" muri Lark Player!`
                                    : message.action!.songTitle
                                      ? `🎵 Curanga "${message.action!.songTitle}" muri Lark Player!`
                                      : '🎵 Fungura Lark Player!'
                                );
                              }}
                              className="shrink-0 rounded-full bg-[#075E54] hover:bg-[#128C7E] dark:bg-[#00a884] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer shadow-sm flex items-center gap-1.5"
                            >
                              <Play size={12} fill="currentColor" /> Lark Player
                            </button>
                          )}
                          {message.action.name === 'open_audiomack' && (
                            <button
                              type="button"
                              onClick={() => {
                                executeAudiomackCommand({
                                  action: String(message.action!.args?.action || 'play'),
                                  query: message.action!.args?.query || message.action!.songTitle || '',
                                  songTitle: message.action!.songTitle,
                                  artist: message.action!.artist,
                                  playlistName: message.action!.playlistName,
                                  tab: message.action!.args?.tab,
                                });
                                showToastMessage(
                                  message.action!.songTitle || message.action!.args?.query
                                    ? `🟠 Audiomack: "${message.action!.songTitle || message.action!.args?.query}"`
                                    : '🟠 Fungura Audiomack!'
                                );
                              }}
                              className="shrink-0 rounded-full bg-[#FFA200] hover:bg-[#e59200] px-3.5 py-1.5 text-xs font-bold text-black cursor-pointer shadow-sm flex items-center gap-1.5"
                            >
                              <Play size={12} fill="currentColor" /> Audiomack
                            </button>
                          )}
                          {message.action.status === 'needs_permission' ? (
                            <button
                              type="button"
                              disabled={message.action.name === 'reconnect_drive' && googleCloudLibrary.isConnectingDrive}
                              onClick={async () => {
                                if (message.action!.name === 'reconnect_drive') {
                                  const token = await googleCloudLibrary.connectGoogleDrive(undefined, { forcePopup: true });
                                  if (token) {
                                    const updatedAction: DeviceAction = { ...message.action!, status: 'executed' };
                                    setMessages(prev => prev.map(m => m.id === message.id ? { ...m, action: updatedAction } : m));
                                    showToastMessage('✅ Google Drive yahujwe! Nsubije ikibazo cyawe...');
                                    void handleRetryMessage(message.id);
                                  } else {
                                    showToastMessage('⚠️ Guhuza Google Drive ntibyakunze. Ongera ukande buto wemeze Google konti yawe.');
                                  }
                                  return;
                                }
                                if (message.action!.name === 'scan_whatsapp_chats') {
                                  setNativeAgentStatus(getNativeAgentStatus());
                                  setShowAgentModal(true);
                                  showToastMessage('Emera WA Notif cyangwa Accessibility muri Kevin Permission.');
                                  return;
                                }
                                if (message.action!.name === 'make_call') {
                                  updateAgentPerms({ autoCall: true });
                                } else {
                                  updateAgentPerms({ autoSend: true });
                                }
                                const updatedAction: DeviceAction = { ...message.action!, status: 'executed' };
                                runDeviceAction(updatedAction, true);
                                setMessages(prev => prev.map(m => m.id === message.id ? { ...m, action: updatedAction } : m));
                                showToastMessage(
                                  message.action!.name === 'make_call'
                                    ? '📞 Permission yemejwe! Ariko arahoza guhamagara...'
                                    : '✅ Permission yemejwe! Ubutumwa bwoherejwe ako kanya.'
                                );
                              }}
                              className="shrink-0 rounded-full bg-[#25D366] hover:bg-[#1ebe5b] disabled:opacity-60 px-3 py-1.5 text-xs font-bold text-white cursor-pointer shadow-sm"
                            >
                              {message.action.name === 'reconnect_drive'
                                ? (googleCloudLibrary.isConnectingDrive ? 'Guhuza Drive...' : 'Reconnect Drive & Answer')
                                : message.action.name === 'make_call'
                                  ? 'Emerera & Hamagara'
                                  : message.action.name === 'scan_whatsapp_chats'
                                    ? 'Fungura Permission'
                                    : 'Emerera & Ohereza'}
                            </button>
                          ) : message.action.status === 'dialed_needs_permission' ? (
                            <button
                              type="button"
                              onClick={() => {
                                (window as any).KevinAgentBridge?.requestAgentPermissions?.();
                                showToastMessage('Emera CALL_PHONE & READ_CONTACTS kugira ngo ubutaha ihite ihamagara.');
                              }}
                              className="shrink-0 rounded-full bg-amber-500 hover:bg-amber-600 px-3 py-1.5 text-xs font-bold text-white cursor-pointer shadow-sm"
                            >
                              Emerera Direct Call
                            </button>
                          ) : message.action.url && message.action.status !== 'choose_contact' && message.action.status !== 'contact_not_found' ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (message.action!.name === 'make_call'
                                  || message.action!.name === 'open_whatsapp'
                                  || (message.action!.name === 'open_youtube' && (window as any).KevinAgentBridge?.playYouTube)) {
                                  const updated = { ...message.action! };
                                  runDeviceAction(updated, true);
                                  return;
                                }
                                const target = message.action!.url || message.action!.fallbackUrl!;
                                const link = document.createElement('a');
                                link.href = target;
                                link.target = '_blank';
                                link.rel = 'noopener noreferrer';
                                document.body.appendChild(link);
                                link.click();
                                document.body.removeChild(link);
                              }}
                              className="shrink-0 rounded-full bg-[#075E54] hover:bg-[#128C7E] dark:bg-[#00a884] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                            >
                              {message.action.name === 'open_youtube'
                                ? 'YouTube App'
                                : message.action.name === 'make_call'
                                  ? 'Hamagara Nanone'
                                  : message.action.name === 'open_whatsapp'
                                    ? 'WhatsApp App'
                                    : 'Fungura'}
                            </button>
                          ) : null}
                        </div>

                        {(message.action.name === 'open_lark_player' || message.action.name === 'query_device_music') && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {[
                              { cmd: 'previous', label: '⏮️ Prev' },
                              { cmd: 'toggle', label: '⏯️ Play/Pause' },
                              { cmd: 'next', label: '⏭️ Next' },
                              { cmd: 'shuffle', label: '🔀 Shuffle' },
                              { cmd: 'equalizer', label: '🎚️ EQ' },
                              { cmd: 'list_playlists', label: '📋 Playlists' },
                            ].map((ctrl) => (
                              <button
                                key={ctrl.cmd}
                                type="button"
                                onClick={() => {
                                  executeLarkPlayerCommand({ action: ctrl.cmd });
                                  showToastMessage(`🎵 Lark Player: ${ctrl.label}`);
                                }}
                                className="rounded-full bg-white dark:bg-[#111b21] hover:border-[#00a884] border border-gray-200 dark:border-[#2f3b43] px-2.5 py-1 text-[11px] font-semibold text-gray-700 dark:text-[#d1d7db] cursor-pointer"
                              >
                                {ctrl.label}
                              </button>
                            ))}
                          </div>
                        )}

                        {message.action.name === 'open_audiomack' && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {[
                              { cmd: 'previous', label: '⏮️ Prev' },
                              { cmd: 'toggle', label: '⏯️ Play/Pause' },
                              { cmd: 'next', label: '⏭️ Next' },
                              { cmd: 'shuffle', label: '🔀 Shuffle' },
                              { cmd: 'download', label: '⬇️ Download' },
                              { cmd: 'favorite', label: '❤️ Like' },
                              { cmd: 'list_playlists', label: '📋 Playlists' },
                            ].map((ctrl) => (
                              <button
                                key={ctrl.cmd}
                                type="button"
                                onClick={() => {
                                  executeAudiomackCommand({ action: ctrl.cmd });
                                  showToastMessage(`🟠 Audiomack: ${ctrl.label}`);
                                }}
                                className="rounded-full bg-white dark:bg-[#111b21] hover:border-[#FFA200] border border-gray-200 dark:border-[#2f3b43] px-2.5 py-1 text-[11px] font-semibold text-gray-700 dark:text-[#d1d7db] cursor-pointer"
                              >
                                {ctrl.label}
                              </button>
                            ))}
                          </div>
                        )}

                        {(message.action.name === 'open_lark_player' || message.action.name === 'query_device_music') && message.action.songs && message.action.songs.length > 0 && (
                          <div className="space-y-1.5 pt-1.5">
                            <div className="flex items-center justify-between text-[11px] font-bold text-gray-600 dark:text-gray-300 px-1">
                              <span>Indirimbo zo muri telefone ({message.action.songs.length}):</span>
                              <span className="text-[#00a884]">Lark Player Ready 🎧</span>
                            </div>
                            <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                              {message.action.songs.slice(0, 20).map((song) => (
                                <div
                                  key={song.id || song.uri}
                                  className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-[#111b21] px-3 py-2 border border-gray-200 dark:border-[#2f3b43] hover:border-[#00a884] transition-colors"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-gray-800 dark:text-[#e9edef] truncate">{song.title}</p>
                                    <p className="text-[11px] text-gray-500 dark:text-[#8696a0] truncate">
                                      {song.artist || 'Unknown Artist'}{song.album ? ` • ${song.album}` : ''}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playSongInLarkPlayer(song.uri || song.id, song.title, song.artist);
                                      showToastMessage(`🎵 Curanga "${song.title}" muri Lark Player!`);
                                    }}
                                    className="shrink-0 rounded-full bg-[#00a884] hover:bg-[#075E54] px-3 py-1 text-[11px] font-bold text-white cursor-pointer flex items-center gap-1"
                                  >
                                    <Play size={10} fill="currentColor" /> Curanga
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {message.action.status === 'choose_contact' && message.action.contactMatches && (
                          <div className="space-y-1.5 pt-1">
                            {message.action.contactMatches.map((contact) => (
                              <div
                                key={contact.id}
                                className="flex items-center justify-between gap-2 rounded-lg bg-white dark:bg-[#111b21] px-3 py-2 border border-gray-200 dark:border-[#2f3b43]"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-gray-800 dark:text-[#e9edef] truncate">{contact.name}</p>
                                  <p className="text-[11px] text-gray-500 dark:text-[#8696a0] font-mono">{contact.phone}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => executeResolvedContactAction(message.id, message.action!, contact.name, contact.phone)}
                                  className="shrink-0 rounded-full bg-[#00a884] hover:bg-[#075E54] px-3 py-1 text-[11px] font-bold text-white cursor-pointer"
                                >
                                  {message.action!.name === 'make_call' ? '📞 Hamagara' : 'Ohereza'}
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {message.action.status === 'contact_not_found' && (
                          <div className="space-y-2 rounded-lg bg-white/90 dark:bg-[#111b21]/80 p-2.5 border border-gray-200 dark:border-[#2f3b43]">
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="tel"
                                value={quickPhoneInputs[message.id] || ''}
                                onChange={(e) => setQuickPhoneInputs(prev => ({ ...prev, [message.id]: e.target.value }))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    const phoneVal = quickPhoneInputs[message.id] || '';
                                    if (isLikelyPhoneNumber(phoneVal)) {
                                      const contactLabel = message.action!.contactName || 'Contact';
                                      setSavedContacts(saveContact(contactLabel, phoneVal));
                                      executeResolvedContactAction(message.id, message.action!, contactLabel, phoneVal);
                                    }
                                  }
                                }}
                                placeholder={`Shyiramo nimero ya ${message.action.contactName || 'contact'} (ex: 0788...)`}
                                className="flex-1 bg-gray-50 dark:bg-[#202c33] text-gray-900 dark:text-[#e9edef] px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const phoneVal = quickPhoneInputs[message.id] || '';
                                  if (!isLikelyPhoneNumber(phoneVal)) {
                                    showToastMessage('Andika nimero ya telefoni yuzuye.');
                                    return;
                                  }
                                  const contactLabel = message.action!.contactName || 'Contact';
                                  setSavedContacts(saveContact(contactLabel, phoneVal));
                                  executeResolvedContactAction(message.id, message.action!, contactLabel, phoneVal);
                                  showToastMessage(`📇 ${contactLabel} yabitswe!`);
                                }}
                                className="rounded-lg bg-[#00a884] hover:bg-[#075E54] px-3 py-1.5 text-xs font-bold text-white cursor-pointer shrink-0"
                              >
                                {message.action.name === 'make_call' ? 'Bika & Hamagara' : 'Bika & Ohereza'}
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleImportContacts()}
                                className="text-[11px] font-semibold text-[#075E54] dark:text-[#00FF88] hover:underline cursor-pointer"
                              >
                                📇 Import Contacts (Phone / .vcf)
                              </button>
                              {nativeAgentStatus.isAndroid && !nativeAgentStatus.hasContactsPermission && (
                                <button
                                  type="button"
                                  onClick={() => (window as any).KevinAgentBridge?.requestAgentPermissions?.()}
                                  className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                                >
                                  🔐 Emerera Android Contacts
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {(message.action.name === 'send_sms' || message.action.name === 'open_whatsapp') && message.action.messageText && (
                          <div className="rounded-lg bg-white/80 dark:bg-[#111b21]/70 px-3 py-2 text-xs text-gray-700 dark:text-gray-300 border border-gray-200/70 dark:border-[#2f3b43]">
                            <span className="font-semibold">Ubutumwa:</span> "{message.action.messageText}"
                          </div>
                        )}
                      </div>
                    )}
                    {(() => {
                      const activeTranslation = message.sender === 'kevin' ? translatedMessages[message.id] : undefined;
                      const isTranslatingThis = message.sender === 'kevin' && Boolean(translatingMessageIds[message.id]);
                      const displayedMessageText = activeTranslation?.text || message.text;
                      const mt5Signal =
                        message.sender === 'kevin'
                          ? extractMt5SignalFromMessage(displayedMessageText)
                          : null;
                      const baseMessageText =
                        message.sender === 'user'
                          ? formatChartAnalysisUserPreview(displayedMessageText, forexSettings.forexLanguage)
                          : mt5Signal
                            ? stripMt5SignalJsonBlock(displayedMessageText)
                            : displayedMessageText;
                      const strippedMessageText =
                        message.sender === 'kevin'
                          ? stripFormMarkers(baseMessageText)
                          : baseMessageText;
                      const renderedMessageText =
                        currentSessionId === FOREX_CHANNEL_SESSION_ID && message.sender === 'kevin' && message.id.startsWith('forex_')
                          ? cleanForexMarkdownText(strippedMessageText)
                          : strippedMessageText;
                      return (
                        <>
                          <MarkdownRenderer content={renderedMessageText} sources={message.sources} />
                          {mt5Signal && (
                            <div className="space-y-2">
                              <Mt5SignalCard
                                signal={mt5Signal}
                                language={forexSettings.forexLanguage}
                                onOpenBridge={() => setShowMt5BridgeModal(true)}
                              />
                              {mt5Signal.action !== 'WAIT' && mt5Signal.entry_price !== null && mt5Signal.stop_loss !== null && (
                                <Mt5TradeConfirmationCard
                                  payload={{
                                    symbol: mt5Signal.symbol,
                                    side: mt5Signal.action as 'BUY' | 'SELL',
                                    volume: 0.01,
                                    sl: mt5Signal.stop_loss,
                                    tp: mt5Signal.take_profit[0] ?? undefined,
                                    comment: `Izi AI ${mt5Signal.timeframe} Signal`,
                                  }}
                                  accountMode={mt5TestResult?.health?.accountMode || 'DEMO'}
                                  language={forexSettings.forexLanguage}
                                  onSuccess={() => showToastMessage('🚀 Trade executed successfully on MT5!')}
                                  onError={(err) => showToastMessage(`❌ MT5 Execution Error: ${err}`)}
                                />
                              )}
                            </div>
                          )}
                          {(() => {
                            const artifacts = getMessageGeneratedDocuments(message);
                            if (artifacts.length === 0) return null;
                            return (
                              <div className="space-y-1.5">
                                {artifacts.map((artifact) => (
                                  <GeneratedDocumentCard
                                    key={artifact.id}
                                    artifact={artifact}
                                    userUid={auth.currentUser?.uid || authUid || null}
                                    language={artifact.language}
                                  />
                                ))}
                              </div>
                            );
                          })()}
                          {(() => {
                            const activeIntakeForm =
                              message.sender === 'kevin'
                                ? message.intakeForm || loadIntakeFormFromStorage(message.id)
                                : null;
                            if (!activeIntakeForm) return null;
                            return (
                              <InteractiveFormCard
                                form={activeIntakeForm}
                                disabled={isCurrentChatGenerating}
                                onUpdateForm={(nextForm) => updateIntakeFormState(message.id, nextForm)}
                                onSubmitForm={(submittedForm, summaryText) => {
                                  updateIntakeFormState(message.id, submittedForm);
                                  const hiddenIntakeDirective =
                                    submittedForm.language === 'rw'
                                      ? `[INTAKE FORM SUBMITTED]: Umukoresha amaze guhitamo ibisubizo bye byo gutangira. Koresha ibi bisubizo mu buryo butaziguye utangire Isomo rya 1 cyangwa gahunda yihariye ihuye neza n’urwego rwe, isoko/intego ye, igikoresho n’igihe afite. NTUSUBIREMO ifishi y’ibibazo. Andika mu Kinyarwanda cyiza cyane cyumvikana neza.`
                                      : submittedForm.language === 'fr'
                                        ? `[INTAKE FORM SUBMITTED]: L’utilisateur vient de soumettre ses préférences de départ. Commencez immédiatement la Leçon 1 ou le plan personnalisé adapté exactement à son niveau, son objectif, son appareil et son temps disponible. Ne reposez pas de questionnaire.`
                                        : `[INTAKE FORM SUBMITTED]: The user just submitted their onboarding choices. Immediately deliver Lesson 1 or a tailored action plan matching their exact level, goal, tool/device, and daily time. Do NOT send another intake questionnaire.`;
                                  void handleSendMessage(summaryText, undefined, undefined, undefined, undefined, {
                                    hiddenPromptContext: hiddenIntakeDirective,
                                    skipExplicitMcqRouting: true,
                                    preferredLanguage: submittedForm.language,
                                    isIntakeSubmission: true,
                                    topicHintOverride: submittedForm.topic,
                                  });
                                }}
                              />
                            );
                          })()}
                          {(() => {
                            const activeIntakeForm =
                              message.sender === 'kevin'
                                ? message.intakeForm || loadIntakeFormFromStorage(message.id)
                                : null;
                            const activeMcqQuiz =
                              message.sender === 'kevin' && !activeIntakeForm
                                ? message.mcqQuiz || loadMcqQuizFromStorage(message.id)
                                : null;
                            if (!activeMcqQuiz) return null;
                            const mcqStrings = getMcqUiStrings(activeMcqQuiz.language);
                            const nextPreview =
                              activeMcqQuiz.isAutoUnderstanding && activeMcqQuiz.nextLessonPreview?.title
                                ? activeMcqQuiz.nextLessonPreview
                                : null;
                            return (
                              <>
                                <McqQuizCard
                                  quiz={activeMcqQuiz}
                                  onUpdateQuiz={(nextQuiz) => updateMcqQuizState(message.id, nextQuiz)}
                                  onRetryWrong={(q) => {
                                    const prompt =
                                      q.language === 'rw'
                                        ? 'Subiramo ibibazo nibeshye'
                                        : q.language === 'fr'
                                          ? 'Répète les questions que j’ai ratées'
                                          : 'Repeat the questions I got wrong';
                                    void handleSendMessage(prompt);
                                  }}
                                  onStartNewQuiz={(q) => {
                                    const prompt =
                                      q.language === 'rw'
                                        ? `Mpa quiz nshya ya MCQ kuri ${q.topic}`
                                        : q.language === 'fr'
                                          ? `Fais-moi un nouveau QCM sur ${q.topic}`
                                          : `Give me a new MCQ quiz about ${q.topic}`;
                                    void handleSendMessage(prompt);
                                  }}
                                  onRequestFurtherExplanations={(q) => {
                                    void handleSendMessage(buildFurtherExplanationsPrompt(q));
                                  }}
                                  onContinueLesson={(q) => {
                                    const visibleLabel =
                                      q.language === 'rw'
                                        ? 'Komeza'
                                        : q.language === 'fr'
                                          ? 'Continuer'
                                          : 'Continue';
                                    void handleSendMessage(visibleLabel, undefined, undefined, undefined, undefined, {
                                      hiddenPromptContext: buildContinueLessonHiddenContext(q),
                                      skipExplicitMcqRouting: true,
                                      preferredLanguage: q.language,
                                      isTutorContinuation: true,
                                      topicHintOverride: q.topic,
                                    });
                                  }}
                                  onRequestHarder={(q) => {
                                    const visibleLabel =
                                      q.language === 'rw'
                                        ? 'Komeza'
                                        : q.language === 'fr'
                                          ? 'Continuer'
                                          : 'Continue';
                                    void handleSendMessage(visibleLabel, undefined, undefined, undefined, undefined, {
                                      hiddenPromptContext: buildContinueLessonHiddenContext(q),
                                      skipExplicitMcqRouting: true,
                                      preferredLanguage: q.language,
                                      isTutorContinuation: true,
                                      topicHintOverride: q.topic,
                                    });
                                  }}
                                  onRequestMore={(q) => {
                                    const prompt =
                                      q.language === 'rw'
                                        ? 'Mpa ibindi bibazo 5'
                                        : q.language === 'fr'
                                          ? 'Donne-moi 5 questions de plus'
                                          : 'Give me 5 more questions';
                                    void handleSendMessage(prompt);
                                  }}
                                />
                                {nextPreview && (
                                  <div className="mt-3.5 pt-3 border-t border-gray-200/80 dark:border-[#2f3b43]/80 space-y-2 text-[14.5px] leading-relaxed text-[#111b21] dark:text-[#e9edef]">
                                    <p>
                                      <strong className="font-semibold text-[#111b21] dark:text-white">
                                        {mcqStrings.nextLessonLabel}
                                      </strong>{' '}
                                      {nextPreview.title}
                                      {nextPreview.description ? ` – ${nextPreview.description}` : ''}
                                    </p>
                                    <p className="text-[#3b4a54] dark:text-[#aebac1]">
                                      {mcqStrings.nextLessonMasteryLine} 🎯
                                    </p>
                                  </div>
                                )}
                              </>
                            );
                          })()}
                          {(() => {
                            const hasMcqOrForm =
                              message.sender === 'kevin' &&
                              Boolean(
                                message.intakeForm ||
                                  loadIntakeFormFromStorage(message.id) ||
                                  message.mcqQuiz ||
                                  loadMcqQuizFromStorage(message.id)
                              );
                            if (
                              message.sender !== 'kevin' ||
                              hasMcqOrForm ||
                              !Array.isArray(message.quickReplies) ||
                              message.quickReplies.length === 0
                            ) {
                              return null;
                            }
                            return (
                              <div className="mt-2.5 flex flex-wrap gap-2">
                                {message.quickReplies.map((pill) => (
                                  <button
                                    key={pill.id}
                                    type="button"
                                    disabled={isCurrentChatGenerating}
                                    onClick={() => {
                                      const replyText = (pill.value || pill.label).trim();
                                      if (!replyText) return;
                                      const targetSessionId = currentSessionIdRef.current;
                                      const clearReplies = (list: Message[]) =>
                                        list.map((m) =>
                                          m.id === message.id ? { ...m, quickReplies: undefined } : m
                                        );
                                      const nextSnapshot = latestSessionsRef.current.map((s) =>
                                        s.id === targetSessionId
                                          ? { ...s, messages: clearReplies(s.messages) }
                                          : s
                                      );
                                      latestSessionsRef.current = nextSnapshot;
                                      saveChatHistory(nextSnapshot);
                                      setSessions((prev) =>
                                        prev.map((s) =>
                                          s.id === targetSessionId
                                            ? { ...s, messages: clearReplies(s.messages) }
                                            : s
                                        )
                                      );
                                      setMessages((prev) => clearReplies(prev));
                                      void handleSendMessage(replyText);
                                    }}
                                    className="px-3.5 py-2 rounded-xl border border-[#075E54]/30 dark:border-[#00FF88]/30 bg-white/95 dark:bg-[#1a242b] hover:bg-[#075E54]/10 dark:hover:bg-[#00FF88]/12 hover:border-[#075E54]/60 dark:hover:border-[#00FF88]/60 text-[#075E54] dark:text-[#00FF88] text-xs sm:text-[13px] font-semibold shadow-sm transition-all cursor-pointer disabled:opacity-50 touch-manipulation"
                                  >
                                    {pill.label}
                                  </button>
                                ))}
                              </div>
                            );
                          })()}
                          {((message.sources && message.sources.length > 0) || (message.searchQueries && message.searchQueries.length > 0)) && (
                            <SearchSourcesBadge sources={message.sources || []} searchQueries={message.searchQueries} />
                          )}
                          <div className="text-xs text-gray-500 dark:text-[#a6b4bc] flex items-center justify-between gap-2 mt-1.5 font-medium">
                            <div className="min-w-0 flex items-center gap-1.5">
                              {isTranslatingThis ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-[#075E54] dark:text-[#00FF88]">
                                  <Loader2 size={10} className="animate-spin" />
                                  <span>Translating...</span>
                                </span>
                              ) : activeTranslation ? (
                                <button
                                  type="button"
                                  onClick={() => handleClearMessageTranslation(message.id)}
                                  title="Reba ubutumwa bw'umwimerere (Show original)"
                                  className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-[#075E54] dark:text-[#00FF88] hover:bg-emerald-500/20 transition-colors cursor-pointer truncate"
                                >
                                  <span>{getForexLanguageLabel(activeTranslation.lang)}</span>
                                  <span className="opacity-70">· Original</span>
                                </button>
                              ) : null}
                            </div>
                            <div className="flex items-center justify-end gap-2.5 shrink-0">
                              <CopyButton text={displayedMessageText} />
                              {message.sender === 'kevin' && (
                                <>
                                  <div className="inline-flex items-center">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (ttsState.messageId === message.id && ttsState.status !== 'idle') {
                                          stopReplySpeech();
                                          setTtsState({ messageId: null, status: 'idle', voiceType: null });
                                          return;
                                        }
                                        handleSpeakMessage(message.id, displayedMessageText, preferredTtsVoice);
                                      }}
                                      title={
                                        ttsState.messageId === message.id && ttsState.status !== 'idle'
                                          ? 'Hagarika gusoma'
                                          : 'Soma ubu butumwa mu ijwi ako kanya'
                                      }
                                      className={`cursor-pointer p-0.5 rounded transition-colors flex items-center gap-1 ${
                                        ttsState.messageId === message.id && ttsState.status !== 'idle'
                                          ? 'text-[#075E54] dark:text-[#00FF88]'
                                          : 'hover:text-gray-800 dark:hover:text-gray-200'
                                      }`}
                                    >
                                      {ttsState.messageId === message.id && ttsState.status === 'loading' ? (
                                        <Loader2 size={13} className="animate-spin" />
                                      ) : ttsState.messageId === message.id && ttsState.status === 'playing' ? (
                                        <Square size={11} className="fill-current" />
                                      ) : (
                                        <Volume2 size={13} />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setTranslateMenuState(null);
                                        setVoiceMenuMsgId((prev) => (prev === message.id ? null : message.id));
                                      }}
                                      title="Hitamo ijwi (Umugore, Umugabo, Umwana)"
                                      className="cursor-pointer p-0.5 rounded text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 transition-colors flex items-center"
                                    >
                                      <ChevronDown size={11} />
                                    </button>
                                  </div>

                                  <button
                                    type="button"
                                    data-translate-trigger="true"
                                    disabled={isTranslatingThis}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setVoiceMenuMsgId(null);
                                      if (translateMenuState?.messageId === message.id) {
                                        setTranslateMenuState(null);
                                        return;
                                      }
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const menuWidth = 196;
                                      const menuHeight = activeTranslation ? 215 : 178;
                                      const left = Math.min(
                                        Math.max(12, rect.right - menuWidth),
                                        Math.max(12, window.innerWidth - menuWidth - 12)
                                      );
                                      const openAbove =
                                        rect.bottom + menuHeight > window.innerHeight - 16 &&
                                        rect.top > menuHeight + 16;
                                      setTranslateMenuState({
                                        messageId: message.id,
                                        originalText: message.text,
                                        left,
                                        ...(openAbove
                                          ? { bottom: Math.max(12, window.innerHeight - rect.top + 8) }
                                          : { top: Math.min(window.innerHeight - menuHeight - 12, rect.bottom + 8) }),
                                      });
                                    }}
                                    title="Semura ubu butumwa (Translate)"
                                    aria-label="Translate message"
                                    className={`cursor-pointer p-0.5 rounded transition-colors flex items-center gap-1 ${
                                      activeTranslation || translateMenuState?.messageId === message.id
                                        ? 'text-[#075E54] dark:text-[#00FF88]'
                                        : 'hover:text-gray-800 dark:hover:text-gray-200'
                                    } disabled:opacity-60`}
                                  >
                                    {isTranslatingThis ? (
                                      <Loader2 size={13} className="animate-spin" />
                                    ) : (
                                      <Languages size={13} />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isCurrentChatGenerating}
                                    onClick={() => void handleRetryMessage(message.id)}
                                    title="Ongera usubize (Retry)"
                                    className={`cursor-pointer p-0.5 rounded transition-colors flex items-center ${
                                      isCurrentChatGenerating
                                        ? 'opacity-40 cursor-not-allowed'
                                        : 'hover:text-gray-800 dark:hover:text-gray-200'
                                    }`}
                                  >
                                    <RotateCcw size={12} />
                                  </button>
                                </>
                              )}
                              <span>{message.timestamp}</span>
                              {message.sender === 'user' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={isCurrentChatGenerating}
                                    onClick={() => {
                                      if (isCurrentChatGenerating || !message.text.trim()) return;
                                      void handleSendMessage(message.text);
                                    }}
                                    title="Ongera wohereze cyangwa utange igisubizo gishya (Rerun)"
                                    className={`cursor-pointer p-0.5 rounded transition-colors flex items-center ${
                                      isCurrentChatGenerating
                                        ? 'opacity-40 cursor-not-allowed'
                                        : 'hover:text-gray-800 dark:hover:text-gray-200 text-gray-500 dark:text-gray-400'
                                    }`}
                                  >
                                    <RefreshCcw size={12} />
                                  </button>
                                  <span className={message.status === 'read' ? 'text-[#53bdeb] text-[15px] font-bold leading-none' : 'text-gray-400 dark:text-[#8696a0] text-[15px] leading-none'}>
                                    ✓✓
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <AnimatePresence>
                            {message.sender === 'kevin' && voiceMenuMsgId === message.id && (
                              <motion.div
                                initial={{ opacity: 0, y: 6, scale: 0.95 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: 6, scale: 0.95 }}
                                transition={{ duration: 0.14 }}
                                onClick={(e) => e.stopPropagation()}
                                className="absolute bottom-9 left-2 z-40 w-56 rounded-2xl bg-white dark:bg-[#233138] border border-gray-200 dark:border-[#374248] shadow-xl p-1.5 text-left"
                              >
                                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-[#8696a0]">
                                  Hitamo ijwi rigusomera
                                </div>
                                {KEVIN_TTS_VOICE_OPTIONS.map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => handleSpeakMessage(message.id, displayedMessageText, opt.id)}
                                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-gray-100 dark:hover:bg-[#182229] transition-colors cursor-pointer text-left"
                                  >
                                    <span className="text-base leading-none shrink-0">{opt.emoji}</span>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-semibold text-gray-800 dark:text-[#e9edef] leading-tight">
                                        {opt.label}
                                      </p>
                                      <p className="text-[10px] text-gray-500 dark:text-[#8696a0] truncate">
                                        {opt.subtitle}
                                      </p>
                                    </div>
                                  </button>
                                ))}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </>
                      );
                    })()}
                  </div>
                </motion.div>
                );
              })}
            </AnimatePresence>
            {(isCurrentChatTyping || isTranscribingSTT) && (
              <div
                key="typing-indicator"
                className="flex items-center gap-3 my-2 px-1.5 py-1.5"
                role="status"
                aria-live="polite"
                aria-label="Loading"
              >
                <div className="relative w-7 h-7 flex items-center justify-center shrink-0">
                  <span
                    aria-hidden="true"
                    className="izi-loader-halo absolute inset-0 rounded-full blur-[2px]"
                  />
                  <svg
                    viewBox="0 0 32 32"
                    className="izi-loader-ring relative w-7 h-7"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="iziThemeLoaderGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" className="izi-loader-stop-start" />
                        <stop offset="48%" className="izi-loader-stop-mid" />
                        <stop offset="100%" className="izi-loader-stop-end" />
                      </linearGradient>
                    </defs>
                    <circle
                      cx="16"
                      cy="16"
                      r="12"
                      fill="none"
                      strokeWidth="2.5"
                      className="izi-loader-track"
                    />
                    <circle
                      cx="16"
                      cy="16"
                      r="12"
                      fill="none"
                      stroke="url(#iziThemeLoaderGrad)"
                      strokeWidth="2.8"
                      strokeLinecap="round"
                      strokeDasharray="48 28"
                    />
                  </svg>
                  <span
                    aria-hidden="true"
                    className="izi-loader-core absolute w-2.5 h-2.5 rounded-full"
                  />
                </div>
                <div className="flex flex-col gap-1.5 min-w-0" aria-hidden="true">
                  <span className="izi-shimmer-bar block h-2 w-28 sm:w-36 rounded-full" />
                  <span className="izi-shimmer-bar izi-shimmer-bar-delayed block h-2 w-20 sm:w-24 rounded-full" />
                </div>
              </div>
            )}
          </div>
        )}
      </main>
      <ChatScrollIndicator containerRef={chatContainerRef} />
      </div>

      {/* Input Area */}
      <footer className="px-2.5 sm:px-3.5 pb-2.5 pt-1 bg-transparent flex flex-col gap-2 sticky bottom-0 relative">
        <input
          id="universal-file-input"
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={handleFileSelected}
        />
        <input
          id="camera-fallback-input"
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={handleFileSelected}
        />
        <input
          id="kevin-multi-picker"
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={handleGalleryFilesSelected}
        />
        <AnimatePresence>
          {translateMenuState && (
            <motion.div
              data-translate-popover="true"
              initial={{ opacity: 0, y: 4, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.96 }}
              transition={{ duration: 0.14 }}
              style={{
                left: translateMenuState.left,
                ...(translateMenuState.top !== undefined ? { top: translateMenuState.top } : {}),
                ...(translateMenuState.bottom !== undefined ? { bottom: translateMenuState.bottom } : {}),
              }}
              onClick={(e) => e.stopPropagation()}
              className="fixed z-[110] w-48 rounded-2xl bg-white dark:bg-[#233138] border border-gray-200 dark:border-[#374248] shadow-2xl p-1.5 text-left"
            >
              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-[#8696a0]">
                Translate to
              </div>
              {FOREX_LANGUAGE_OPTIONS.map((opt) => {
                const isSelected = translatedMessages[translateMenuState.messageId]?.lang === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      void handleTranslateMessage(
                        translateMenuState.messageId,
                        translateMenuState.originalText,
                        opt.id
                      )
                    }
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl transition-colors cursor-pointer text-left text-xs font-semibold ${
                      isSelected
                        ? 'bg-emerald-500/15 text-[#075E54] dark:text-[#00FF88]'
                        : 'text-gray-800 dark:text-[#e9edef] hover:bg-gray-100 dark:hover:bg-[#182229]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {isSelected && <Check size={12} />}
                  </button>
                );
              })}
              {translatedMessages[translateMenuState.messageId] && (
                <button
                  type="button"
                  onClick={() => handleClearMessageTranslation(translateMenuState.messageId)}
                  className="w-full mt-1 pt-1.5 border-t border-gray-200/80 dark:border-[#374248] flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-semibold text-gray-600 dark:text-[#aebac1] hover:bg-gray-100 dark:hover:bg-[#182229] transition-colors cursor-pointer text-left"
                >
                  <span>Show Original</span>
                  <RotateCcw size={11} />
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        {attachedImages.length > 0 && (
          <div className="flex gap-2 overflow-x-auto bg-white dark:bg-[#2a3942] p-2.5 rounded-xl border border-gray-200 dark:border-[#222e35] shadow-sm mx-2 mb-1">
            {attachedImages.map((attachment, index) => (
              <div key={`${attachment.name || 'file'}-${index}`} className="relative shrink-0">
                {attachment.mimeType?.startsWith('image/') && attachment.base64 ? (
                  <img src={attachment.base64} className="w-16 h-16 object-cover rounded-lg" alt={`Selected image ${index + 1}`} />
                ) : (
                  <div className="h-16 max-w-[170px] px-3 rounded-lg bg-emerald-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] flex items-center gap-2">
                    <span className="text-lg shrink-0">📄</span>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gray-800 dark:text-[#e9edef] truncate">{attachment.name || 'Document'}</p>
                      <p className="text-[10px] text-gray-500 dark:text-[#8696a0] truncate">{attachment.size || 'Ready'}</p>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  aria-label={`Remove attachment ${index + 1}`}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center shadow cursor-pointer"
                  onClick={() => setAttachedImages(prev => prev.filter((_, imageIndex) => imageIndex !== index))}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        {attachedImage && (
          <div className="flex items-center justify-between bg-white dark:bg-[#2a3942] p-2.5 rounded-xl border border-gray-200 dark:border-[#222e35] shadow-sm mx-2 mb-1">
            <div className="flex items-center gap-3">
              {attachedImage.mimeType?.startsWith('image/') ? (
                <img src={attachedImage.base64} className="w-11 h-11 object-cover rounded-lg" alt="preview" />
              ) : (
                <div className="w-11 h-11 bg-red-500 rounded-lg flex items-center justify-center text-white font-bold text-sm">
                  📄
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold text-gray-800 dark:text-[#e9edef] truncate">{attachedImage.name || 'Attachment'}</p>
                <p className="text-xs text-gray-500 dark:text-[#8696a0]">{attachedImage.size || 'Ready'}</p>
              </div>
            </div>
            <X size={18} className="cursor-pointer text-gray-400 dark:text-[#8696a0] hover:text-red-500" onClick={() => setAttachedImage(null)} />
          </div>
        )}
        <div className="min-w-0 w-full">
          <ChatComposerInput
            ref={composerRef}
            isRecording={isRecording}
            hasAttachments={attachedImages.length > 0 || Boolean(attachedImage)}
            isGenerating={isCurrentChatGenerating}
            onSend={handleComposerSend}
            onStop={() => handleStopGeneration(currentSessionId)}
            onToggleRecording={handleComposerToggleRecording}
            onOpenLiveVoice={handleComposerOpenLiveVoice}
            onPaste={handleComposerPasteImage}
            placeholder={
              currentSessionId === FOREX_CHANNEL_SESSION_ID
                ? 'Baza cyangwa usubize kuri Forex (Izi AI ibanza kureba kuri Google)...'
                : currentSessionId === NEWS_CHANNEL_SESSION_ID
                  ? 'Baza cyangwa usubize ku makuru (Izi AI ibanza kureba kuri Google)...'
                  : 'Type a message...'
            }
            recordingBar={
              <div className="flex-1 min-w-0 w-full px-1 py-1 text-sm sm:text-base flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-red-500 min-w-0">
                  <button
                    type="button"
                    onClick={cancelRecording}
                    className="p-1 rounded-full hover:bg-red-50 dark:hover:bg-red-950/40 text-gray-500 hover:text-red-500 cursor-pointer shrink-0"
                    title="Siba amajwi"
                  >
                    <X size={16} />
                  </button>
                  <div className="flex items-end gap-0.5 h-4 shrink-0">
                    <motion.div animate={{height: ["20%", "100%", "20%"]}} transition={{repeat: Infinity, duration: 0.8}} className="w-1 bg-red-500 rounded-t-sm"></motion.div>
                    <motion.div animate={{height: ["40%", "100%", "40%"]}} transition={{repeat: Infinity, duration: 1, delay: 0.2}} className="w-1 bg-red-500 rounded-t-sm"></motion.div>
                    <motion.div animate={{height: ["60%", "100%", "60%"]}} transition={{repeat: Infinity, duration: 0.9, delay: 0.4}} className="w-1 bg-red-500 rounded-t-sm"></motion.div>
                  </div>
                  <span className="font-medium animate-pulse truncate text-xs sm:text-sm">Recording...</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void transcribeRecordingToInput()}
                    className="px-2.5 py-1 rounded-full bg-[#075E54] hover:bg-[#128C7E] dark:bg-[#00a884] text-white text-[11px] font-bold cursor-pointer"
                    title="Andika amajwi"
                  >
                    Text
                  </button>
                  <span className="text-gray-500 dark:text-[#8696a0] font-mono text-xs">
                    {Math.floor(recordingTime / 60).toString().padStart(2, '0')}:
                    {(recordingTime % 60).toString().padStart(2, '0')}
                  </span>
                </div>
              </div>
            }
            leftToolbar={
              <div className="flex items-center gap-1">
                <button
                  ref={attachmentButtonRef}
                  type="button"
                  aria-label="Add attachment"
                  onClick={() => {
                    setEmojiPickerOpen(false);
                    setComposerModelMenuOpen(false);
                    setAttachmentPopupOpen((prev) => !prev);
                  }}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-gray-600 dark:text-[#c4c7c5] hover:bg-gray-100 dark:hover:bg-[#2d2e30] transition-colors cursor-pointer touch-manipulation shrink-0"
                >
                  <Plus className="w-5 h-5" strokeWidth={2} />
                </button>
                <div ref={emojiButtonRef} className="inline-flex items-center shrink-0">
                  <button
                    type="button"
                    aria-label="Emoji"
                    onClick={() => {
                      setAttachmentPopupOpen(false);
                      setComposerModelMenuOpen(false);
                      setEmojiPickerOpen((prev) => !prev);
                    }}
                    className="w-9 h-9 rounded-full flex items-center justify-center text-gray-600 dark:text-[#c4c7c5] hover:bg-gray-100 dark:hover:bg-[#2d2e30] transition-colors cursor-pointer touch-manipulation"
                  >
                    <Smile className="w-[19px] h-[19px]" strokeWidth={1.9} />
                  </button>
                </div>
                <button
                  type="button"
                  aria-label="Analyze TradingView chart"
                  title={
                    forexSettings.forexLanguage === 'rw'
                      ? 'Sesengura TradingView Chart (MT5 Signal)'
                      : 'Analyze TradingView Chart (MT5 Signal)'
                  }
                  onClick={() => {
                    setAttachmentPopupOpen(false);
                    setEmojiPickerOpen(false);
                    setComposerModelMenuOpen(false);
                    setShowChartAnalyzerModal(true);
                  }}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#075E54] dark:text-[#00FF88] hover:bg-emerald-500/10 transition-colors cursor-pointer touch-manipulation shrink-0"
                >
                  <CandlestickChart className="w-[19px] h-[19px]" strokeWidth={1.9} />
                </button>
                <button
                  type="button"
                  aria-label="MT5 Autonomous Demo Agent"
                  title={
                    mt5AgentStatus?.killSwitchTriggered
                      ? 'MT5 Agent: KILL SWITCH triggered — Open controls'
                      : mt5AgentStatus?.running
                      ? 'MT5 Agent: RUNNING — Open controls'
                      : 'MT5 Agent: STOPPED — Open controls'
                  }
                  onClick={() => {
                    setAttachmentPopupOpen(false);
                    setEmojiPickerOpen(false);
                    setComposerModelMenuOpen(false);
                    markMt5AgentRead();
                    navigateModalStep(null, 'mt5BridgeSettings');
                  }}
                  className="relative w-9 h-9 rounded-full flex items-center justify-center text-gray-600 dark:text-[#c4c7c5] hover:bg-gray-100 dark:hover:bg-[#2d2e30] transition-colors cursor-pointer touch-manipulation shrink-0"
                >
                  <Bot className="w-[19px] h-[19px]" strokeWidth={1.9} />
                  <span
                    className={`absolute bottom-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-white dark:ring-[#1e1f20] ${
                      mt5AgentStatus?.killSwitchTriggered
                        ? 'bg-red-500'
                        : mt5AgentStatus?.running
                        ? 'bg-emerald-500 animate-pulse'
                        : 'bg-gray-400 dark:bg-gray-500'
                    }`}
                  />
                  {mt5AgentUnread && (
                    <span
                      className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-amber-400"
                      title="Unread MT5 Agent activity"
                    />
                  )}
                </button>
              </div>
            }
            rightModelControl={
              <div ref={composerModelMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-label="Switch AI model"
                  onClick={() => {
                    setEmojiPickerOpen(false);
                    setAttachmentPopupOpen(false);
                    setComposerModelMenuOpen((prev) => !prev);
                  }}
                  className="px-3.5 py-1.5 rounded-full border border-gray-300/90 dark:border-[#444746] text-[13px] font-medium text-gray-700 dark:text-[#e3e3e3] hover:bg-gray-100 dark:hover:bg-[#2d2e30] transition-colors cursor-pointer select-none"
                >
                  {selectedModel === 'Kevin pro'
                    ? 'Auto'
                    : selectedModel === 'Prodix pro'
                    ? 'Pro'
                    : 'Lite'}
                </button>
                {composerModelMenuOpen && (
                  <div className="absolute bottom-full right-0 mb-2 w-56 rounded-2xl bg-white dark:bg-[#282a2c] border border-gray-200 dark:border-[#3c4043] shadow-xl p-1.5 z-50">
                    {[
                      { id: 'Kevin pro' as const, label: 'Auto', subtitle: 'Kevin pro • Fast answers' },
                      { id: 'Prodix pro' as const, label: 'Pro', subtitle: 'Prodix pro • Research & analysis' },
                      { id: 'Kevin 1.3 Lite' as const, label: 'Lite', subtitle: 'Kevin 1.3 Lite • Ultra fast' },
                    ].map((model) => {
                      const isSelected = selectedModel === model.id;
                      return (
                        <button
                          key={model.id}
                          type="button"
                          onClick={() => {
                            selectedModelRef.current = model.id;
                            setSelectedModel(model.id);
                            if (typeof window !== 'undefined') {
                              localStorage.setItem('kevin_ai_selected_model', model.id);
                            }
                            void flushCurrentSettingsToCloud({ selectedModel: model.id }).catch((err) => {
                              console.warn('Immediate model cloud sync warning:', err);
                            });
                            setComposerModelMenuOpen(false);
                            showToastMessage(`✨ Model yahindutse: ${model.id}`);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#00a884]/15 text-[#075E54] dark:text-[#00FF88]'
                              : 'hover:bg-gray-100 dark:hover:bg-[#34373a] text-gray-800 dark:text-[#e3e3e3]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold leading-tight">{model.label}</div>
                            <div className="text-[10px] text-gray-500 dark:text-[#9aa0a6] truncate mt-0.5">
                              {model.subtitle}
                            </div>
                          </div>
                          {isSelected && <Check size={14} className="shrink-0 text-[#00a884] dark:text-[#00FF88]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            }
          />
        </div>
        {emojiPickerOpen && (
          <div ref={emojiPickerRef} className="absolute bottom-full left-0 mb-2 w-full max-w-sm sm:max-w-md grid grid-cols-8 gap-2 p-3 bg-white dark:bg-[#2a3942] rounded-xl shadow-xl border border-gray-200 dark:border-gray-700 max-h-48 overflow-y-auto z-50">
            {[
              '😊', '😂', '😅', '🤣', '😍', '😭', '🙈', '❤️', '👍', '🔥', '🎉', '💡', '🤖',
              '🤘', '🙏', '😤', '✅', '☝️', '✊', '🇷🇼', '🔫', '🎂', '🤌', '🏃', '🤟', '👏',
              '❌', '🤝', '👈', '⚽', '👑', '🖕', '🙋', '❗', '‼️', '💋', '🥂', '😲', '🍡'
            ].map(emoji => (
              <span 
                key={emoji} 
                className="cursor-pointer text-2xl flex items-center justify-center hover:bg-gray-100 dark:hover:bg-[#374248] rounded p-1.5 transition-colors" 
                onClick={() => {
                  composerRef.current?.appendText(emoji);
                }}
              >
                {emoji}
              </span>
            ))}
          </div>
        )}
        {attachmentPopupOpen && (
          <div ref={attachmentPopupRef} className="absolute bottom-full left-0 right-0 p-4 bg-[#075E54] rounded-t-2xl shadow-xl border-t border-emerald-600/30 flex justify-around z-40">
            <button
              type="button"
              className="flex flex-col items-center gap-1 cursor-pointer relative z-30 touch-manipulation active:scale-95"
              onClick={(event) => {
                event.stopPropagation();
                void handleTakePhoto();
              }}
            >
              <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-xs">
                <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true">
                  <path fill="#455A64" d="M38 13h-4.8l-2.3-4.2C30.2 7.6 29.1 7 27.9 7h-7.8c-1.2 0-2.3.6-3 1.8L14.8 13H10c-3.3 0-6 2.7-6 6v18c0 3.3 2.7 6 6 6h28c3.3 0 6-2.7 6-6V19c0-3.3-2.7-6-6-6z" />
                  <circle cx="24" cy="27" r="10.5" fill="#263238" />
                  <circle cx="24" cy="27" r="8.5" fill="#1E88E5" />
                  <circle cx="24" cy="27" r="5.5" fill="#0D47A1" />
                  <circle cx="21.5" cy="24.5" r="2" fill="#FFFFFF" opacity="0.85" />
                  <circle cx="36" cy="18" r="1.8" fill="#E53935" />
                </svg>
              </div>
              <span className="text-white font-medium text-[10px]">Fata Ifoto</span>
            </button>
            <div className="flex flex-col items-center gap-1 cursor-pointer" onClick={handleGalleryClick}>
              <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-xs">
                <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true">
                  <path fill="#EA4335" d="M24 13.5c0-5.8 4.7-10.5 10.5-10.5s10.5 4.7 10.5 10.5v10.5H34.5C28.7 24 24 19.3 24 13.5z" />
                  <path fill="#FBBC05" d="M34.5 24c5.8 0 10.5 4.7 10.5 10.5S40.3 45 34.5 45H24V34.5C24 28.7 28.7 24 34.5 24z" />
                  <path fill="#34A853" d="M24 34.5c0 5.8-4.7 10.5-10.5 10.5S3 40.3 3 34.5V24h10.5c5.8 0 10.5 4.7 10.5 10.5z" />
                  <path fill="#4285F4" d="M13.5 24C7.7 24 3 19.3 3 13.5S7.7 3 13.5 3H24v10.5c0 5.8-4.7 10.5-10.5 10.5z" />
                </svg>
              </div>
              <span className="text-white font-medium text-[10px]">Select Images</span>
            </div>
            <label className="flex flex-col items-center gap-1 cursor-pointer">
              <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center shadow-xs">
                <svg viewBox="0 0 48 48" className="w-5 h-5" aria-hidden="true">
                  <path fill="#4285F4" d="M30 4H10C7.8 4 6 5.8 6 8v32c0 2.2 1.8 4 4 4h28c2.2 0 4-1.8 4-4V16L30 4z" />
                  <path fill="#A1C2FA" d="M30 4v12h12L30 4z" />
                  <rect x="13" y="21" width="22" height="3" rx="1.5" fill="#FFFFFF" />
                  <rect x="13" y="27" width="22" height="3" rx="1.5" fill="#FFFFFF" />
                  <rect x="13" y="33" width="14" height="3" rx="1.5" fill="#FFFFFF" />
                </svg>
              </div>
              <span className="text-white font-medium text-[10px]">Docs/Audio</span>
              <input type="file" accept=".pdf,.doc,.docx,.docm,.ppt,.pptx,.pptm,.ppsx,.xls,.xlsx,.xlsm,.odt,.ods,.odp,.rtf,.ipynb,.zip,.sql,.txt,.csv,.tsv,.md,.json,.ts,.tsx,.js,.jsx,.py,.java,.cpp,.c,.cs,.php,.rb,.go,.rs,.html,.css,.xml,.yaml,.yml,.mp3,.wav,.m4a,.ogg,.webm,.aac,audio/*" className="hidden" onChange={async (e) => { 
                const f = e.target.files?.[0]; 
                e.target.value = '';
                if(f) { 
                  const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
                  const isAudio = f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|webm|aac)$/i.test(f.name);
                  if (isAudio) {
                    setAttachmentPopupOpen(false);
                    try {
                      const audioBase64 = await blobToBase64(f);
                      const mimeType = f.type || 'audio/mpeg';
                      const audioUrl = URL.createObjectURL(f);
                      void handleSendMessage(`🎤 ${f.name}`, f, audioBase64, mimeType, audioUrl);
                    } catch (err) {
                      showToastMessage(err instanceof Error ? err.message : 'Byanze gusoma amajwi.');
                    }
                    return;
                  }
                  if (isPdf) {
                    const reader = new FileReader(); 
                    reader.onload = () => setAttachedImage({ 
                      base64: reader.result as string, 
                      mimeType: 'application/pdf', 
                      name: f.name, 
                      size: `${Math.max(1, Math.round(f.size / 1024))} KB` 
                    });
                    reader.readAsDataURL(f);
                  } else {
                    try {
                      const text = await extractTextFromFile(f);
                      const dataUrl = await blobToBase64(f);
                      setAttachedImage({ 
                        base64: dataUrl, 
                        mimeType: f.type || 'text/plain', 
                        name: f.name, 
                        size: `${Math.max(1, Math.round(f.size / 1024))} KB`,
                        textContent: text
                      });
                    } catch (docErr) {
                      showToastMessage(docErr instanceof Error ? docErr.message : `Byanze gusoma "${f.name}".`);
                    }
                  }
                  setAttachmentPopupOpen(false); 
                } 
              }}/>
            </label>
            <button
              type="button"
              onClick={openGoogleDriveModal}
              className="flex flex-col items-center gap-1 cursor-pointer"
            >
              <div className="w-10 h-10 rounded-full bg-white flex items-center justify-center">
                <svg viewBox="0 0 87.3 78" className="w-5 h-5" aria-hidden="true">
                  <path fill="#0066da" d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z" />
                  <path fill="#00ac47" d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0-1.2 4.5h27.5z" />
                  <path fill="#ea4335" d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z" />
                  <path fill="#00832d" d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z" />
                  <path fill="#2684fc" d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" />
                  <path fill="#ffba00" d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z" />
                </svg>
              </div>
              <span className="text-white font-medium text-[10px]">Google Drive</span>
            </button>
          </div>
        )}
      </footer>
      {/* About Modal */}
      {showAbout && (
        <div className="absolute inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => closeModalStep('about')}>
          <div className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-6 w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-3">Ibyerekeye Izi AI</h2>
            <p className="text-gray-700 dark:text-[#d1d7db] leading-relaxed mb-6 text-sm">
              Izi AI ni umufasha wawe w'ubwenge buhangano (AI), yakozwe na <strong className="text-[#00FF88] font-bold">Uwumukiza Kevin</strong> wizera ko <strong className="text-amber-400 font-bold">UKORA GAKE BIKAGENDA CYANE</strong>.
            </p>
            <button onClick={() => closeModalStep('about')} className="bg-[#00a884] hover:bg-[#075E54] text-white font-semibold py-2.5 px-4 rounded-xl w-full transition-colors shadow-md">Funga</button>
          </div>
        </div>
      )}

      {/* Help & Support Modal */}
      <AnimatePresence>
        {showHelpModal && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => closeModalStep('help')}>
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.9, opacity: 0 }} 
              className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-6 w-full max-w-sm" 
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                  <Info size={18} className="text-cyan-500" />
                  <span>Ubufasha (Help & Support)</span>
                </h3>
                <button onClick={() => closeModalStep('help')} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer">
                  <X size={18} />
                </button>
              </div>

              <p className="text-xs text-gray-600 dark:text-[#d1d7db] mb-4">
                Niba ufite ikibazo cyangwa ukeneye ubufasha bwihuse kuri Izi AI, twandikire kuri izi mbuga zikurikira:
              </p>

              <div className="space-y-2.5">
                {/* WhatsApp */}
                <a
                  href="whatsapp://send?phone=250791266464&text=Muraho%20Kevin%2C%20ndashaka%20ubufasha%20kuri%20Izi%20AI"
                  onClick={(e) => {
                    const bridge = (window as any).KevinAgentBridge;
                    if (bridge?.sendWhatsApp) {
                      e.preventDefault();
                      const sent = bridge.sendWhatsApp('250791266464', 'Muraho Kevin, ndashaka ubufasha kuri Izi AI');
                      if (!sent) {
                        showToastMessage('⚠️ Shyiramo WhatsApp App muri telefone yawe.');
                      }
                    }
                  }}
                  className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] hover:border-[#25D366] transition-all group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 text-[#25D366]" fill="currentColor">
                      <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-2.646-1.025-5.13-2.887-6.99-1.863-1.86-4.345-2.888-6.99-2.888-5.449 0-9.886 4.434-9.889 9.885-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.124-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
                    </svg>
                    <div>
                      <div className="font-bold text-xs text-gray-900 dark:text-white group-hover:text-[#25D366]">WhatsApp Support</div>
                      <div className="text-[11px] text-gray-500">0791266464</div>
                    </div>
                  </div>
                  <ExternalLink size={14} className="text-gray-400 group-hover:text-[#25D366]" />
                </a>

                {/* Instagram */}
                <a
                  href="https://www.instagram.com/prodix_250?cnvx=MXNndHlmN2hkaGVoMw=="
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] hover:border-pink-500 transition-all group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 text-pink-500" fill="currentColor">
                      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                    </svg>
                    <div>
                      <div className="font-bold text-xs text-gray-900 dark:text-white group-hover:text-pink-500">Instagram Support</div>
                      <div className="text-[11px] text-gray-500">@prodix_250</div>
                    </div>
                  </div>
                  <ExternalLink size={14} className="text-gray-400 group-hover:text-pink-500" />
                </a>

                {/* Telegram */}
                <a
                  href="https://t.me/Prodi_x"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] hover:border-sky-500 transition-all group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 text-sky-500" fill="currentColor">
                      <path d="M12 0c-6.627 0-12 5.373-12 12s5.373 12 12 12 12-5.373 12-12-5.373-12-12-12zm5.894 8.221l-1.97 9.28c-.145.658-.537.818-1.084.508l-3-2.21-1.446 1.394c-.14.14-.261.26-.548.26l.196-3.053 5.56-5.022c.242-.213-.054-.334-.373-.121l-6.869 4.326-2.96-.924c-.64-.203-.658-.64.135-.954l11.566-4.458c.538-.196 1.006.128.832.941z"/>
                    </svg>
                    <div>
                      <div className="font-bold text-xs text-gray-900 dark:text-white group-hover:text-sky-500">Telegram Support</div>
                      <div className="text-[11px] text-gray-500">t.me/Prodi_x</div>
                    </div>
                  </div>
                  <ExternalLink size={14} className="text-gray-400 group-hover:text-sky-500" />
                </a>
              </div>

              <button onClick={() => closeModalStep('help')} className="mt-5 bg-[#00a884] hover:bg-[#075E54] text-white font-semibold py-2.5 px-4 rounded-xl w-full transition-colors shadow-md text-xs cursor-pointer">Funga</button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Login or Create Account / User Profile Modal */}
      <AnimatePresence>
        {showProfileModal && (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 select-none bg-[#04090d] overflow-y-auto"
          >
            {/* Ambient emerald glow backdrop */}
            <div className="absolute inset-0 bg-radial from-[#00a884]/15 via-transparent to-black/85 pointer-events-none" />

            <motion.div 
              initial={{ scale: 0.92, opacity: 0, y: 15 }} 
              animate={{ scale: 1, opacity: 1, y: 0 }} 
              exit={{ scale: 0.92, opacity: 0, y: 15 }} 
              transition={{ type: 'spring', damping: 25, stiffness: 260 }}
              className="bg-[#061116]/75 backdrop-blur-xs border border-[#00FF88]/30 shadow-[0_0_60px_rgba(0,168,132,0.25)] rounded-[30px] w-full max-w-md relative text-white overflow-hidden" 
              onClick={(e) => e.stopPropagation()}
            >
              {/* Existing Login Background Image */}
              <div className="absolute inset-0 rounded-[30px] overflow-hidden pointer-events-none">
                <img
                  src={loginBgImg}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover object-center opacity-50 select-none"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-[#04110e]/45 via-[#051210]/35 to-[#040b0a]/80" />
                <div className="absolute -top-24 -right-24 w-48 h-48 bg-[#00a884]/25 rounded-full blur-3xl" />
                <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-[#00FF88]/15 rounded-full blur-3xl" />
              </div>

              {/* Close button when adding/switching account while already signed in */}
              {Boolean(authUid || userName) && (
                <button
                  type="button"
                  onClick={() => closeModalStep('profileModal')}
                  aria-label="Funga"
                  className="absolute top-4 right-4 z-20 p-2 rounded-full bg-black/45 hover:bg-black/70 text-gray-200 hover:text-white border border-white/15 transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              )}

              {/* Upper Title Header */}
              <div className="text-center px-6 pt-7 pb-4 relative z-10">
                <h3 className="font-black text-3xl sm:text-4xl tracking-tight drop-shadow-md">
                  {switchingAccountTarget ? (
                    <>
                      <span className="text-white">Switch </span>
                      <span className="text-[#00FF88]">Account</span>
                    </>
                  ) : authMode === 'login' ? (
                    <>
                      <span className="text-white">Welcome </span>
                      <span className="text-[#00FF88]">Back</span>
                    </>
                  ) : (
                    <>
                      <span className="text-white">Create </span>
                      <span className="text-[#00FF88]">Account</span>
                    </>
                  )}
                </h3>
                <p className="text-xs sm:text-sm text-emerald-100/85 mt-1.5 font-medium">
                  {authMode === 'login'
                    ? 'Login to continue your journey with Izi AI'
                    : 'Sign up to start your journey with Izi AI'}
                </p>
              </div>

              {/* Lower Elevated Auth Panel */}
              <div className="relative z-10 mx-2.5 mb-2.5 rounded-[24px] bg-[#061214]/78 backdrop-blur-md border border-white/15 p-5 sm:p-6 shadow-2xl">
                {/* Form Inputs */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleEmailOrPhoneAuth();
                  }}
                  className="space-y-3"
                >
                  {/* Sign Up Username Field (shown at top for both Email and Phone Sign Up) */}
                  {authMode === 'register' && (
                    <div className="flex items-center bg-black/45 border border-white/15 rounded-full p-1.5 pr-4 focus-within:border-[#00FF88] focus-within:ring-1 focus-within:ring-[#00FF88] transition-all shadow-inner">
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#075E54] to-[#00a884] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#00a884]/30">
                        <User size={17} />
                      </div>
                      <input
                        type="text"
                        maxLength={32}
                        autoComplete="username"
                        value={loginUsername}
                        onChange={(e) => { setLoginUsername(e.target.value); setLoginError(''); setLoginSuccessMsg(''); }}
                        placeholder="Username"
                        className="flex-1 min-w-0 bg-transparent text-white placeholder-gray-300/75 px-3 py-1.5 text-sm focus:outline-none"
                      />
                    </div>
                  )}

                  {loginMethod === 'email' ? (
                    <div className="flex items-center bg-black/45 border border-white/15 rounded-full p-1.5 pr-4 focus-within:border-[#00FF88] focus-within:ring-1 focus-within:ring-[#00FF88] transition-all shadow-inner">
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#075E54] to-[#00a884] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#00a884]/30">
                        {authMode === 'login' ? <User size={17} /> : <Mail size={17} />}
                      </div>
                      <input
                        type={authMode === 'login' ? 'text' : 'email'}
                        inputMode="email"
                        autoComplete="username"
                        value={loginEmail}
                        onChange={(e) => { setLoginEmail(e.target.value); setLoginError(''); setLoginSuccessMsg(''); }}
                        placeholder={authMode === 'login' ? 'Email or Username' : 'Email Address'}
                        className="flex-1 min-w-0 bg-transparent text-white placeholder-gray-300/75 px-3 py-1.5 text-sm focus:outline-none"
                      />
                    </div>
                  ) : (
                    <div className="relative z-20 flex items-center bg-black/45 border border-white/15 rounded-full p-1.5 pr-4 focus-within:border-[#00FF88] focus-within:ring-1 focus-within:ring-[#00FF88] transition-all shadow-inner">
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#075E54] to-[#00a884] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#00a884]/30">
                        <Phone size={17} />
                      </div>
                      <div className="relative shrink-0 ml-1.5">
                        <button
                          type="button"
                          onClick={() => setCountryDropdownOpen((prev) => !prev)}
                          aria-label="Country code"
                          aria-expanded={countryDropdownOpen}
                          className="bg-white/10 hover:bg-white/20 text-white px-2.5 py-1.5 rounded-full border border-white/15 focus:border-[#00FF88] focus:outline-none text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <CountryFlag iso={selectedCountry.iso} />
                          <span>{selectedCountry.code}</span>
                          <ChevronDown size={12} className={`text-gray-300 transition-transform ${countryDropdownOpen ? 'rotate-180' : ''}`} />
                        </button>

                        {countryDropdownOpen && (
                          <>
                            <div
                              className="fixed inset-0 z-30"
                              onClick={() => setCountryDropdownOpen(false)}
                            />
                            <div className="absolute left-0 bottom-full mb-2 w-60 max-h-56 overflow-y-auto bg-[#0b141a]/95 backdrop-blur-md border border-[#00FF88]/35 rounded-2xl shadow-2xl p-1.5 z-40">
                              {COUNTRY_CODES.map((c) => {
                                const isSelected = c.code === loginCountryCode;
                                return (
                                  <button
                                    key={`${c.iso}-${c.code}`}
                                    type="button"
                                    onClick={() => {
                                      setLoginCountryCode(c.code);
                                      setCountryDropdownOpen(false);
                                      setLoginError('');
                                    }}
                                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'bg-[#00a884]/25 text-[#00FF88] font-bold'
                                        : 'text-gray-100 hover:bg-white/10'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <CountryFlag iso={c.iso} />
                                      <span className="truncate">{c.name}</span>
                                    </div>
                                    <span className="font-mono text-[11px] text-[#00FF88] shrink-0">{c.code}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                      <input
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel-national"
                        value={loginPhone}
                        onChange={(e) => { setLoginPhone(e.target.value); setLoginError(''); setLoginSuccessMsg(''); }}
                        placeholder="788 123 456"
                        className="flex-1 min-w-0 bg-transparent text-white placeholder-gray-300/75 px-2.5 py-1.5 text-sm focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Password Input Row */}
                  <div className="flex items-center bg-black/45 border border-white/15 rounded-full p-1.5 pr-3.5 focus-within:border-[#00FF88] focus-within:ring-1 focus-within:ring-[#00FF88] transition-all shadow-inner">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#075E54] to-[#00a884] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#00a884]/30">
                      <Lock size={17} />
                    </div>
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                      value={loginPassword}
                      onChange={(e) => { setLoginPassword(e.target.value); setLoginError(''); setLoginSuccessMsg(''); }}
                      placeholder={
                        switchingAccountTarget
                          ? `Password ya ${switchingAccountTarget.displayName}`
                          : 'Password'
                      }
                      className="flex-1 min-w-0 bg-transparent text-white placeholder-gray-300/75 px-3 py-1.5 text-sm focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((p) => !p)}
                      className="p-1 text-gray-300 hover:text-[#00FF88] cursor-pointer transition-colors"
                      aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                    >
                      {showLoginPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>

                  {/* Confirm Password Input Row (Sign Up Mode) */}
                  {authMode === 'register' && (
                    <div className="flex items-center bg-black/45 border border-white/15 rounded-full p-1.5 pr-3.5 focus-within:border-[#00FF88] focus-within:ring-1 focus-within:ring-[#00FF88] transition-all shadow-inner">
                      <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#075E54] to-[#00a884] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#00a884]/30">
                        <Lock size={17} />
                      </div>
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={loginConfirmPassword}
                        onChange={(e) => { setLoginConfirmPassword(e.target.value); setLoginError(''); setLoginSuccessMsg(''); }}
                        placeholder="Confirm Password"
                        className="flex-1 min-w-0 bg-transparent text-white placeholder-gray-300/75 px-3 py-1.5 text-sm focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((p) => !p)}
                        className="p-1 text-gray-300 hover:text-[#00FF88] cursor-pointer transition-colors"
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      >
                        {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                      </button>
                    </div>
                  )}

                  {/* Forgot Password Link (Login Mode) */}
                  {authMode === 'login' && loginMethod === 'email' && (
                    <div className="flex justify-end px-1">
                      <button
                        type="button"
                        onClick={() => { void handleForgotPassword(); }}
                        className="text-xs font-bold text-[#00FF88] hover:text-emerald-300 hover:underline transition-colors cursor-pointer"
                      >
                        Forgot Password?
                      </button>
                    </div>
                  )}

                  {loginError && (
                    <div className="text-xs text-red-200 bg-red-950/65 border border-red-400/40 rounded-2xl px-3.5 py-2">
                      {loginError}
                    </div>
                  )}

                  {loginSuccessMsg && (
                    <div className="text-xs text-emerald-100 bg-emerald-950/65 border border-[#00FF88]/40 rounded-2xl px-3.5 py-2">
                      {loginSuccessMsg}
                    </div>
                  )}

                  <div className="pt-1">
                    <button 
                      type="submit"
                      disabled={isAuthSubmitting}
                      className="w-full py-3 rounded-full text-sm sm:text-base font-extrabold shadow-lg shadow-[#00a884]/35 transition-all flex items-center justify-center gap-2 cursor-pointer bg-gradient-to-r from-[#075E54] via-[#00a884] to-[#00d494] text-white hover:brightness-110 hover:scale-[1.01] active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {isAuthSubmitting ? (
                        <Loader2 size={18} className="animate-spin" />
                      ) : (
                        <>
                          <span>{authMode === 'login' ? 'Login' : 'Sign Up'}</span>
                          <ArrowRight size={18} />
                        </>
                      )}
                    </button>
                  </div>
                </form>

                {/* Divider */}
                <div className="flex items-center my-4 text-gray-300">
                  <div className="flex-1 border-t border-white/15"></div>
                  <span className="px-3 text-[11px] font-medium text-gray-300">or continue with</span>
                  <div className="flex-1 border-t border-white/15"></div>
                </div>

                {/* Circular Social / Method Continue Buttons */}
                <div className="flex items-center justify-center gap-5">
                  <button
                    type="button"
                    onClick={() => handleOpenGoogleChooser()}
                    disabled={isGoogleSigningIn}
                    title="Continue with Google"
                    aria-label="Continue with Google"
                    className="flex flex-col items-center gap-1 group cursor-pointer disabled:opacity-70 disabled:cursor-wait"
                  >
                    <span className="w-12 h-12 rounded-full bg-white shadow-lg flex items-center justify-center group-hover:scale-105 group-active:scale-95 transition-transform border border-white/20">
                      {isGoogleSigningIn && !showGoogleChooserModal ? (
                        <Loader2 size={22} className="animate-spin text-[#00a884]" />
                      ) : (
                        <svg className="w-6 h-6" viewBox="0 0 48 48">
                          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                          <path fill="none" d="M0 0h48v48H0z" />
                        </svg>
                      )}
                    </span>
                    <span className="text-[10px] font-semibold text-gray-300 group-hover:text-white">Google</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod((prev) => (prev === 'email' ? 'phone' : 'email'));
                      setLoginError('');
                      setLoginSuccessMsg('');
                      setCountryDropdownOpen(false);
                    }}
                    title={loginMethod === 'email' ? 'Use Phone Number' : 'Use Email or Username'}
                    aria-label={loginMethod === 'email' ? 'Use Phone Number' : 'Use Email or Username'}
                    className="flex flex-col items-center gap-1 group cursor-pointer"
                  >
                    <span className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 border border-[#00FF88]/50 text-[#00FF88] shadow-lg flex items-center justify-center group-hover:scale-105 group-active:scale-95 transition-transform">
                      {loginMethod === 'email' ? <Phone size={20} /> : <Mail size={20} />}
                    </span>
                    <span className="text-[10px] font-semibold text-gray-300 group-hover:text-white">
                      {loginMethod === 'email' ? 'Phone' : 'Email'}
                    </span>
                  </button>
                </div>

                {/* Bottom Switch Link: Don't have an account? Sign Up */}
                <div className="mt-5 text-center text-xs text-gray-300">
                  {authMode === 'login' ? (
                    <>
                      <span>Don&apos;t have an account?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('register');
                          setSwitchingAccountTarget(null);
                          setLoginError('');
                          setLoginSuccessMsg('');
                          setCountryDropdownOpen(false);
                        }}
                        className="ml-1.5 font-extrabold text-[#00FF88] hover:text-emerald-300 hover:underline cursor-pointer"
                      >
                        Sign Up
                      </button>
                    </>
                  ) : (
                    <>
                      <span>Already have an account?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('login');
                          setLoginError('');
                          setLoginSuccessMsg('');
                          setCountryDropdownOpen(false);
                        }}
                        className="ml-1.5 font-extrabold text-[#00FF88] hover:text-emerald-300 hover:underline cursor-pointer"
                      >
                        Login
                      </button>
                    </>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Lightweight Centered Google Account Chooser Popup */}
      <AnimatePresence>
        {showGoogleChooserModal && (
          <div
            className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 select-none"
            onClick={() => {
              if (!isGoogleSigningIn) setShowGoogleChooserModal(false);
            }}
          >
            <motion.div
              initial={{ scale: 0.92, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.92, opacity: 0, y: 10 }}
              transition={{ type: 'spring', damping: 26, stiffness: 300 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[340px] rounded-[24px] bg-white dark:bg-[#2b2d30] text-gray-900 dark:text-[#e8eaed] border border-gray-200 dark:border-white/10 shadow-2xl px-5 py-6"
            >
              <div className="text-center mb-5">
                <img
                  src="/favicon.png"
                  alt="Izi AI"
                  className="w-10 h-10 rounded-xl object-cover mx-auto mb-3 shadow-md border border-black/10 dark:border-white/10"
                />
                <h4 className="text-[20px] font-bold tracking-tight text-gray-900 dark:text-white">
                  Choose an account
                </h4>
                <p className="text-[13px] text-gray-500 dark:text-[#9aa0a6] mt-0.5">
                  to continue to Izi AI
                </p>
              </div>

              <div className="space-y-1 max-h-64 overflow-y-auto pr-0.5">
                {savedAccounts
                  .filter((a) => a.method === 'google')
                  .map((acct, idx) => {
                    const avatarColors = [
                      'bg-emerald-600',
                      'bg-sky-600',
                      'bg-indigo-600',
                      'bg-amber-600',
                      'bg-rose-600',
                    ];
                    const initial = (acct.displayName || acct.identifier || 'G')[0].toUpperCase();
                    const isRowLoading = isGoogleSigningIn && activeGoogleChooserEmail === acct.identifier;
                    return (
                      <button
                        key={`${acct.uid}-${acct.identifier}`}
                        type="button"
                        disabled={isGoogleSigningIn}
                        onClick={() => {
                          void handleGoogleAuthLogin(acct.identifier);
                        }}
                        className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl hover:bg-gray-100 dark:hover:bg-white/[0.07] active:scale-[0.99] transition-all text-left cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                      >
                        {acct.photoURL ? (
                          <img
                            src={acct.photoURL}
                            alt={acct.displayName || acct.identifier}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-full object-cover shrink-0 border border-black/10 dark:border-white/15"
                          />
                        ) : (
                          <span
                            className={`w-9 h-9 rounded-full ${avatarColors[idx % avatarColors.length]} text-white flex items-center justify-center text-sm font-bold shrink-0`}
                          >
                            {initial}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-[13.5px] font-semibold text-gray-900 dark:text-white truncate">
                            {acct.displayName || acct.identifier}
                          </div>
                          <div className="text-[12px] text-gray-500 dark:text-[#9aa0a6] truncate">
                            {acct.identifier}
                          </div>
                        </div>
                        {isRowLoading && (
                          <Loader2 size={16} className="animate-spin text-[#00a884] shrink-0" />
                        )}
                      </button>
                    );
                  })}

                <button
                  type="button"
                  disabled={isGoogleSigningIn}
                  onClick={() => {
                    void handleGoogleAuthLogin(undefined, { forceAccountSelect: true });
                  }}
                  className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl hover:bg-gray-100 dark:hover:bg-white/[0.07] active:scale-[0.99] transition-all text-left cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                >
                  <span className="w-9 h-9 rounded-full flex items-center justify-center text-gray-600 dark:text-[#c4c7c5] shrink-0">
                    <UserPlus size={18} />
                  </span>
                  <span className="text-[13.5px] font-semibold text-gray-800 dark:text-[#e8eaed] flex-1">
                    Add another account
                  </span>
                  {isGoogleSigningIn && activeGoogleChooserEmail === '__add__' && (
                    <Loader2 size={16} className="animate-spin text-[#00a884] shrink-0" />
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Custom Instructions Modal */}
      <AnimatePresence>
        {showCustomInstructionsModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => closeModalStep('customInstructions')}>
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.9, opacity: 0 }} 
              className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-6 w-full max-w-lg" 
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center font-bold">
                    <Sparkles size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-gray-900 dark:text-white">Custom Instructions</h3>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0]">Bwira Izi AI uko ushaka ko yitwara cyangwa akitaba</p>
                  </div>
                </div>
                <button 
                  onClick={() => closeModalStep('customInstructions')}
                  className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    Amabwiriza yawe (Custom Instructions):
                  </label>
                  <textarea 
                    value={tempCustomInstructions}
                    onChange={(e) => setTempCustomInstructions(e.target.value)}
                    placeholder="Urugero: Always reply in friendly Kinyarwanda with examples, be concise, etc..."
                    rows={5}
                    className="w-full bg-gray-50 dark:bg-[#111b21] text-gray-900 dark:text-[#e9edef] px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-sm transition-all placeholder:text-gray-400 dark:placeholder:text-gray-500 resize-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-[#282828]">
                  <button 
                    onClick={() => closeModalStep('customInstructions')}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                  >
                    Reka
                  </button>
                  <button 
                    onClick={handleSaveCustomInstructions}
                    className="px-5 py-2 rounded-xl text-xs font-bold bg-[#00a884] hover:bg-[#075E54] text-white shadow-sm transition-colors flex items-center gap-1.5"
                  >
                    <Check size={14} />
                    <span>Bika Amabwiriza</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Custom Instruction News Modal */}
      <AnimatePresence>
        {showNewsInstructionsModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => closeModalStep('newsInstructions')}>
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-6 w-full max-w-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/10 text-sky-500 flex items-center justify-center font-bold">
                    <Newspaper size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-gray-900 dark:text-white">Custom Instruction News</h3>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0]">Hitamo amakuru Izi AI yibandaho n'uko iyategura ikayoherereza</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => closeModalStep('newsInstructions')}
                  className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-4">
                {/* Opt-in Enable News Switch */}
                <div className="p-3 rounded-2xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-gray-900 dark:text-white">
                      Enable News (Fungura Amakuru)
                    </div>
                    <p className="text-[11px] text-gray-500 dark:text-[#8696a0] mt-0.5 leading-snug">
                      Iyo ifunguye, Izi AI igutegurira ikanoherereza amakuru mashya asobanutse buri munsi.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={newsEnabled}
                    aria-label="Enable News"
                    onClick={() => handleToggleNewsEnabled(!newsEnabled)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                      newsEnabled ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#444]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                        newsEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                    Amabwiriza y'Amakuru yawe (Custom Instruction News):
                  </label>
                  <textarea
                    value={tempNewsCustomInstructions}
                    onChange={(e) => setTempNewsCustomInstructions(e.target.value)}
                    placeholder="Urugero: Jya wibanda cyane ku makuru ya Arsenal na Champions League, AI nshya za Google na OpenAI, ubukungu bw'u Rwanda, kandi uyahe mu ncamake zisobanutse..."
                    rows={5}
                    className="w-full bg-gray-50 dark:bg-[#111b21] text-gray-900 dark:text-[#e9edef] px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-sm transition-all placeholder:text-gray-400 dark:placeholder:text-gray-500 resize-none"
                  />
                  <p className="mt-1.5 text-[11px] text-gray-500 dark:text-[#8696a0]">
                    Ibi bikoreshwa ku makuru Izi AI yohereza buri munsi (06:00 Tech/AI na 15:00 Ubusesenguzi bwa Siporo).
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-[#282828]">
                  <button
                    type="button"
                    onClick={() => closeModalStep('newsInstructions')}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  >
                    Reka
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveNewsCustomInstructions}
                    className="px-5 py-2 rounded-xl text-xs font-bold bg-[#00a884] hover:bg-[#075E54] text-white shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <Check size={14} />
                    <span>Bika Amabwiriza</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* AI Memory & Memory Summary Modal */}
      <AnimatePresence>
        {showAiMemoryModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => closeModalStep('aiMemory')}>
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-[#212121] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-5 sm:p-6 w-full max-w-lg max-h-[86vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header matching Memory summary design */}
              <div className="flex items-center justify-between mb-3 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                    <Brain size={18} />
                  </div>
                  <h3 className="font-semibold text-base text-gray-900 dark:text-white">
                    Memory summary
                  </h3>
                </div>
                <div className="flex items-center gap-1.5">
                  {aiMemoryEnabled && savedMemoriesList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void loadUserMemoriesForModal(true)}
                      disabled={isGeneratingMemorySummary || isLoadingMemories}
                      className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
                      title="Refresh summary"
                    >
                      <RotateCcw size={15} className={isGeneratingMemorySummary ? 'animate-spin' : ''} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => closeModalStep('aiMemory')}
                    className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Opt-in Enable AI Memory Switch */}
              <div className="p-3 rounded-2xl bg-gray-50 dark:bg-[#2a2a2a] border border-gray-200 dark:border-white/10 flex items-center justify-between gap-3 mb-3 shrink-0">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-900 dark:text-white">
                    Enable AI Memory (Fungura Memory)
                  </div>
                  <p className="text-[11px] text-gray-500 dark:text-[#9ca3af] mt-0.5 leading-snug">
                    Iyo ifunguye, Izi AI ibika kandi ikibuka amakuru yawe muri buri kiganiro.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={aiMemoryEnabled}
                  aria-label="Enable AI Memory"
                  onClick={() => handleToggleAiMemory(!aiMemoryEnabled)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                    aiMemoryEnabled ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#444]'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                      aiMemoryEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Tabs: Summary vs Saved Items */}
              {aiMemoryEnabled && (
                <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
                  <div className="inline-flex rounded-xl bg-gray-100 dark:bg-[#2a2a2a] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMemoryActiveTab('summary');
                        if (!memorySummaryText && savedMemoriesList.length > 0 && !isGeneratingMemorySummary) {
                          void refreshMemorySummaryForItems(savedMemoriesList);
                        }
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        memoryActiveTab === 'summary'
                          ? 'bg-white dark:bg-[#3a3a3a] text-gray-900 dark:text-white shadow-xs'
                          : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                      }`}
                    >
                      Summary
                    </button>
                    <button
                      type="button"
                      onClick={() => setMemoryActiveTab('items')}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        memoryActiveTab === 'items'
                          ? 'bg-white dark:bg-[#3a3a3a] text-gray-900 dark:text-white shadow-xs'
                          : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
                      }`}
                    >
                      Saved ({savedMemoriesList.length})
                    </button>
                  </div>
                  {savedMemoriesList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleClearAllMemories()}
                      className="text-[11px] font-semibold text-red-500 hover:text-red-600 transition-colors cursor-pointer"
                    >
                      Siba zose
                    </button>
                  )}
                </div>
              )}

              {/* Content area */}
              <div className="flex-1 overflow-y-auto pr-1 min-h-[180px]">
                {!aiMemoryEnabled ? (
                  <div className="p-5 rounded-2xl bg-gray-50 dark:bg-[#2a2a2a] border border-dashed border-gray-200 dark:border-white/10 text-center text-xs text-gray-500 dark:text-[#9ca3af]">
                    AI Memory irafunze. Fungura switch iri hejuru kugira ngo Izi AI itangire kwibuka amakuru yawe no gukora Memory summary.
                  </div>
                ) : memoryActiveTab === 'summary' ? (
                  isLoadingMemories || isGeneratingMemorySummary ? (
                    <MemoryBookFlipLoader label="Generating" />
                  ) : savedMemoriesList.length === 0 ? (
                    <div className="space-y-3">
                      {memoryAskReply && (
                        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-gray-800 dark:text-[#e9edef] leading-relaxed">
                          {memoryAskReply}
                        </div>
                      )}
                      <div className="p-5 rounded-2xl bg-gray-50 dark:bg-[#2a2a2a] border border-dashed border-gray-200 dark:border-white/10 text-center text-xs text-gray-500 dark:text-[#9ca3af]">
                        Nta makuru aragerwamo muri memory yawe. Andika hasi kuri &ldquo;Ask or update&rdquo; cyangwa uganire na Izi AI!
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {memoryAskReply && (
                        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-gray-800 dark:text-[#e9edef] leading-relaxed">
                          {memoryAskReply}
                        </div>
                      )}
                      <div className="p-4 rounded-2xl bg-gray-50 dark:bg-[#2a2a2a] border border-gray-200 dark:border-white/10 text-sm text-gray-800 dark:text-[#e9edef] leading-relaxed">
                        <MarkdownRenderer content={memorySummaryText} />
                      </div>
                    </div>
                  )
                ) : isLoadingMemories ? (
                  <MemoryBookFlipLoader label="Generating" />
                ) : (
                  (() => {
                    const layerCounts = {
                      all: savedMemoriesList.length,
                      long_term: savedMemoriesList.filter((m) => mapCategoryToMemoryLayer(m.category) === 'long_term').length,
                      episodic: savedMemoriesList.filter((m) => mapCategoryToMemoryLayer(m.category) === 'episodic').length,
                      preference: savedMemoriesList.filter((m) => mapCategoryToMemoryLayer(m.category) === 'preference').length,
                    };
                    const shortTermPreview = buildShortTermConversationWindow(
                      messages.map((m) => ({ sender: m.sender, text: m.text, image: m.image })),
                      14
                    );
                    const filteredMemories =
                      memoryLayerFilter === 'all'
                        ? savedMemoriesList
                        : memoryLayerFilter === 'short_term'
                          ? []
                          : savedMemoriesList.filter((m) => mapCategoryToMemoryLayer(m.category) === memoryLayerFilter);

                    const filterChips: Array<{ id: 'all' | MemoryLayer; label: string; count?: number }> = [
                      { id: 'all', label: 'All', count: layerCounts.all },
                      { id: 'long_term', label: 'Long-Term', count: layerCounts.long_term },
                      { id: 'episodic', label: 'Episodic', count: layerCounts.episodic },
                      { id: 'preference', label: 'Preference', count: layerCounts.preference },
                      { id: 'short_term', label: 'Short-Term' },
                    ];

                    return (
                      <div className="space-y-2.5">
                        {/* 4-Layer Memory Type Filter Bar */}
                        <div className="flex flex-wrap gap-1.5 pb-1">
                          {filterChips.map((chip) => (
                            <button
                              key={chip.id}
                              type="button"
                              onClick={() => setMemoryLayerFilter(chip.id)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                                memoryLayerFilter === chip.id
                                  ? 'bg-[#00a884] text-white'
                                  : 'bg-gray-100 dark:bg-[#2a2a2a] text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-[#353535]'
                              }`}
                            >
                              {chip.label}
                              {typeof chip.count === 'number' ? ` (${chip.count})` : ''}
                            </button>
                          ))}
                        </div>

                        {memoryLayerFilter === 'short_term' ? (
                          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                                Short-Term Context (Active Chat Only)
                              </span>
                              <span className="text-[10px] text-gray-500 dark:text-gray-400">
                                {shortTermPreview.recentCount} recent / {shortTermPreview.condensedCount} condensed
                              </span>
                            </div>
                            <p className="text-xs text-gray-700 dark:text-[#e9edef] whitespace-pre-wrap leading-relaxed">
                              {shortTermPreview.summaryText || 'Nta kiganiro gihari muri iyi chat; ibiganiro byo muri iyi chat byibukwa muri iki kiganiro gusa.'}
                            </p>
                          </div>
                        ) : filteredMemories.length === 0 ? (
                          <div className="p-5 rounded-2xl bg-gray-50 dark:bg-[#2a2a2a] border border-dashed border-gray-200 dark:border-white/10 text-center text-xs text-gray-500 dark:text-[#9ca3af]">
                            Nta makuru aragerwamo muri iki cyiciro cya memory.
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {filteredMemories.map((mem) => {
                              const layer = mapCategoryToMemoryLayer(mem.category);
                              const layerLabel =
                                layer === 'long_term'
                                  ? 'Long-Term'
                                  : layer === 'episodic'
                                    ? 'Episodic'
                                    : 'Preference';
                              const layerBadgeClass =
                                layer === 'long_term'
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                  : layer === 'episodic'
                                    ? 'bg-sky-500/12 text-sky-700 dark:text-sky-400'
                                    : 'bg-violet-500/12 text-violet-700 dark:text-violet-400';
                              const isEditing = editingMemoryId === mem.memoryId;
                              const dateLabel = mem.updatedAtMs || mem.createdAtMs
                                ? new Date(mem.updatedAtMs || mem.createdAtMs || 0).toLocaleDateString()
                                : '';

                              return (
                                <div
                                  key={mem.memoryId}
                                  className="p-3 rounded-xl bg-gray-50 dark:bg-[#2a2a2a] border border-gray-200 dark:border-white/10"
                                >
                                  {isEditing ? (
                                    <div className="space-y-2">
                                      <div className="flex items-center justify-between gap-2">
                                        <select
                                          value={editingMemoryCategory}
                                          onChange={(e) => setEditingMemoryCategory(e.target.value as MemoryCategory)}
                                          className="text-xs rounded-lg bg-white dark:bg-[#1f1f1f] border border-gray-300 dark:border-white/15 px-2 py-1 text-gray-800 dark:text-[#e9edef] focus:outline-none focus:border-[#00a884]"
                                        >
                                          <option value="identity">Long-Term: Identity</option>
                                          <option value="fact">Long-Term: Fact & Skills</option>
                                          <option value="episodic">Episodic: Project / Event</option>
                                          <option value="context">Episodic: Context</option>
                                          <option value="preference">Preference: Style / Likes</option>
                                          <option value="instruction">Preference: Instruction</option>
                                        </select>
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            disabled={isSavingEditedMemory || !editingMemoryContent.trim()}
                                            onClick={() => void handleSaveEditedMemory(mem)}
                                            className="p-1.5 rounded-lg bg-[#00a884] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                                            title="Bika impinduka"
                                          >
                                            {isSavingEditedMemory ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                                          </button>
                                          <button
                                            type="button"
                                            disabled={isSavingEditedMemory}
                                            onClick={handleCancelEditMemory}
                                            className="p-1.5 rounded-lg bg-gray-200 dark:bg-white/10 text-gray-600 dark:text-gray-300 hover:opacity-90 cursor-pointer"
                                            title="Hagarika"
                                          >
                                            <X size={13} />
                                          </button>
                                        </div>
                                      </div>
                                      <textarea
                                        value={editingMemoryContent}
                                        onChange={(e) => setEditingMemoryContent(e.target.value)}
                                        rows={2}
                                        maxLength={600}
                                        className="w-full rounded-lg bg-white dark:bg-[#1f1f1f] border border-gray-300 dark:border-white/15 px-2.5 py-1.5 text-xs text-gray-900 dark:text-[#e9edef] focus:outline-none focus:border-[#00a884] resize-none"
                                      />
                                    </div>
                                  ) : (
                                    <div className="flex items-start justify-between gap-2.5">
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5 mb-1">
                                          <span className={`inline-block text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded ${layerBadgeClass}`}>
                                            {layerLabel}
                                          </span>
                                          <span className="text-[10px] font-medium text-gray-500 dark:text-gray-400">
                                            {mem.category}
                                          </span>
                                          {typeof mem.importance === 'number' && (
                                            <span className="text-[10px] text-gray-400 dark:text-gray-500">
                                              • Imp {mem.importance}/10
                                            </span>
                                          )}
                                          {dateLabel && (
                                            <span className="text-[10px] text-gray-400 dark:text-gray-500">
                                              • {dateLabel}
                                            </span>
                                          )}
                                        </div>
                                        <p className="text-xs text-gray-800 dark:text-[#e9edef] leading-relaxed break-words">
                                          {mem.content}
                                        </p>
                                      </div>
                                      <div className="flex items-center gap-0.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => handleStartEditMemory(mem)}
                                          className="p-1.5 text-gray-400 hover:text-[#00a884] rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-500/10 transition-colors cursor-pointer"
                                          title="Hindura iyi memory"
                                        >
                                          <Pencil size={13} />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteSingleMemory(mem.memoryId)}
                                          className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors cursor-pointer"
                                          title="Siba iyi memory"
                                        >
                                          <Trash2 size={14} />
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}
              </div>

              {/* Bottom "Ask or update" pill bar matching screenshot 2 */}
              {aiMemoryEnabled && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleMemoryAskOrUpdate();
                  }}
                  className="mt-3 pt-2 shrink-0"
                >
                  <div className="flex items-center gap-2 rounded-full bg-gray-100 dark:bg-[#2a2a2a] border border-gray-200 dark:border-white/10 pl-4 pr-1.5 py-1.5 focus-within:border-[#00a884] transition-colors">
                    <input
                      type="text"
                      value={memoryAskInput}
                      onChange={(e) => setMemoryAskInput(e.target.value)}
                      placeholder="Ask or update"
                      disabled={isSubmittingMemoryAsk}
                      className="flex-1 bg-transparent text-sm text-gray-900 dark:text-[#e9edef] placeholder:text-gray-400 dark:placeholder:text-[#8e8e8e] focus:outline-none disabled:opacity-60"
                    />
                    <button
                      type="submit"
                      disabled={!memoryAskInput.trim() || isSubmittingMemoryAsk}
                      aria-label="Send memory query or update"
                      className={`w-8 h-8 rounded-full flex items-center justify-center transition-all shrink-0 ${
                        memoryAskInput.trim() && !isSubmittingMemoryAsk
                          ? 'bg-gray-900 dark:bg-[#e5e5e5] text-white dark:text-[#171717] hover:opacity-90 cursor-pointer'
                          : 'bg-gray-300 dark:bg-[#525252] text-gray-500 dark:text-[#1f1f1f] cursor-not-allowed'
                      }`}
                    >
                      {isSubmittingMemoryAsk ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <ArrowUp size={16} strokeWidth={2.4} />
                      )}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Settings Hub Modal */}
      <AnimatePresence>
        {showSettingsModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => closeModalStep('settings')}>
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-5 sm:p-6 w-full max-w-md max-h-[88vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#00a884]/15 text-[#00a884] flex items-center justify-center">
                    <Settings size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-gray-900 dark:text-white">Settings</h3>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0]">Igenamiterere rya Izi AI</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => closeModalStep('settings')}
                  className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-1.5 overflow-y-auto pr-0.5 flex-1">
                {/* Direct Nickname Editor Box in Settings */}
                <div className="p-3 rounded-2xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-gray-800 dark:text-[#e9edef]">
                      <User size={16} className="text-emerald-500" />
                      <span>Izina ryawe (Nickname)</span>
                    </div>
                    <span className="text-[10px] text-gray-400 dark:text-[#8696a0]">Hindura hano</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={tempUserName}
                      onChange={(e) => setTempUserName(e.target.value)}
                      placeholder="Shyiramo izina ryawe..."
                      className="flex-1 bg-white dark:bg-[#202c33] text-gray-900 dark:text-[#e9edef] px-3 py-2 rounded-xl border border-gray-300 dark:border-[#3a4750] focus:border-[#00a884] focus:outline-none text-xs transition-all shadow-2xs placeholder:text-gray-400 dark:placeholder:text-gray-500"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          handleSaveUserNameFromSettings();
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleSaveUserNameFromSettings}
                      disabled={!tempUserName.trim() || tempUserName.trim() === userName}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                        tempUserName.trim() && tempUserName.trim() !== userName
                          ? 'bg-[#00a884] hover:bg-[#075E54] text-white shadow-xs'
                          : 'bg-gray-200 dark:bg-[#2a3942] text-gray-400 dark:text-gray-500 cursor-not-allowed'
                      }`}
                    >
                      <Check size={14} />
                      <span>Bika</span>
                    </button>
                  </div>
                </div>

                <div
                  onClick={() => { setTempCustomInstructions(customInstructions); navigateModalStep('settings', 'customInstructions'); }}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Settings size={16} className="text-purple-500" />
                    <span>Custom Instructions</span>
                  </div>
                  <span className="text-[11px] font-medium text-gray-400 dark:text-gray-500 truncate max-w-[120px]">
                    {customInstructions ? 'Birakora (Active)' : 'Ntayo'}
                  </span>
                </div>

                <div
                  onClick={() => { setTempNewsCustomInstructions(newsCustomInstructions); navigateModalStep('settings', 'newsInstructions'); }}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Newspaper size={16} className="text-sky-500 shrink-0" />
                    <span className="truncate">Custom Instruction News</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                      newsEnabled
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-gray-200 dark:bg-[#2a3942] text-gray-500 dark:text-gray-400'
                    }`}>
                      {newsEnabled ? 'ON' : 'OFF'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={newsEnabled}
                      aria-label="Enable News"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleNewsEnabled(!newsEnabled);
                      }}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                        newsEnabled ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#374248]'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                          newsEnabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div
                  onClick={() => {
                    navigateModalStep('settings', 'aiMemory');
                    void loadUserMemoriesForModal();
                  }}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Brain size={16} className="text-emerald-500" />
                    <span>AI Memory</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                      aiMemoryEnabled
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-gray-200 dark:bg-[#2a3942] text-gray-500 dark:text-gray-400'
                    }`}>
                      {aiMemoryEnabled ? 'ON' : 'OFF'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={aiMemoryEnabled}
                      aria-label="Enable AI Memory"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleAiMemory(!aiMemoryEnabled);
                      }}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                        aiMemoryEnabled ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#374248]'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                          aiMemoryEnabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Clickable Advanced Settings Entry */}
                <div
                  onClick={() => navigateModalStep('settings', 'advancedSettings')}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Zap size={16} className="text-[#00a884]" />
                    <span>Advanced Settings</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#00a884]/15 text-[#075E54] dark:text-[#00FF88]">
                      {[
                        advancedAiSettings.fastAnswers,
                        advancedAiSettings.personalizedSuggestions,
                        advancedAiSettings.webSearchEnabled,
                        advancedAiSettings.voiceAudioOutput,
                        advancedAiSettings.referenceRecordHistory,
                      ].filter(Boolean).length}/5 ON
                    </span>
                    <ChevronRight size={15} className="text-gray-400" />
                  </div>
                </div>

                {/* Clickable Appearance Settings Entry */}
                <div
                  onClick={() => navigateModalStep('settings', 'appearance')}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Palette size={16} className="text-sky-500" />
                    <span>Appearance</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-gray-400 dark:text-gray-500 tabular-nums">
                      {appearanceSettings.uiFontSize}px · {appearanceSettings.codeFontSize}px
                    </span>
                    <ChevronRight size={15} className="text-gray-400" />
                  </div>
                </div>

                {/* App & Forex Language Selector */}
                <div className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] bg-gray-50/70 dark:bg-[#111b21]/60 border border-gray-200/70 dark:border-[#2f3b43]/70">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Globe size={16} className="text-emerald-500 shrink-0" />
                    <span className="truncate">Ururimi (App & Forex)</span>
                  </div>
                  <select
                    aria-label="App & Forex Language"
                    value={forexSettings.forexLanguage}
                    onChange={(e) => handleChangeAppLanguage(e.target.value)}
                    className="text-[11px] font-semibold rounded-lg px-2 py-1 bg-white dark:bg-[#202c33] border border-gray-300 dark:border-[#3a4750] text-gray-800 dark:text-gray-200 cursor-pointer focus:outline-none focus:border-[#00a884]"
                  >
                    {FOREX_LANGUAGE_OPTIONS.map((lang) => (
                      <option key={lang.id} value={lang.id}>
                        {lang.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  onClick={() => openApiKeyModal('settings')}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Key size={16} className="text-amber-500" />
                    <span>IZI API Key</span>
                  </div>
                  <span className="text-[11px] font-medium text-gray-400 dark:text-gray-500">
                    {getGeminiApiKeysArray().length > 0 ? `${getGeminiApiKeysArray().length} Keys Active` : 'Default'}
                  </span>
                </div>

                <div
                  onClick={() => { setNativeAgentStatus(getNativeAgentStatus()); navigateModalStep('settings', 'agent'); }}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Bot size={16} className="text-[#00a884]" />
                    <span>Kevin Permission</span>
                  </div>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                    agentPermissions.autoSend || agentPermissions.whatsappAutoReply
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'text-gray-400 dark:text-gray-500'
                  }`}>
                    {agentPermissions.autoSend || agentPermissions.whatsappAutoReply ? 'ACTIVE' : 'SETUP'}
                  </span>
                </div>

                <div
                  onClick={() => navigateModalStep('settings', 'email')}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Mail size={16} className="text-red-500" />
                    <span>Subiza Email (Gmail)</span>
                  </div>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-500/10 text-red-600 dark:text-red-400">
                    GMAIL
                  </span>
                </div>

                <div
                  onClick={() => navigateModalStep('settings', 'whatsapp')}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 text-[#25D366]" fill="currentColor">
                      <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-2.646-1.025-5.13-2.887-6.99-1.863-1.86-4.345-2.888-6.99-2.888-5.449 0-9.886 4.434-9.889 9.885-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.124-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
                    </svg>
                    <span>WhatsApp Agent</span>
                  </div>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#25D366]/15 text-[#075E54] dark:text-[#00FF88]">
                    AGENT
                  </span>
                </div>

                <div
                  onClick={() => navigateModalStep('settings', 'mt5BridgeSettings')}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Terminal size={16} className="text-emerald-500" />
                    <span>MT5 Trading Bridge</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                      getStoredMt5BridgeUrl()
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-[#00FF88]'
                        : 'bg-gray-200 dark:bg-[#2a3942] text-gray-500 dark:text-gray-400'
                    }`}>
                      {getStoredMt5BridgeUrl() ? 'CONNECTED' : 'SETUP'}
                    </span>
                    <ChevronRight size={15} className="text-gray-400" />
                  </div>
                </div>

                <div
                  onClick={() => navigateModalStep('settings', 'assistantOverlay')}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:text-[#075E54] dark:hover:text-[#00FF88] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Sparkles size={16} className="text-[#00FF88]" />
                    <span>Assistant Box (Home)</span>
                  </div>
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#00a884]/15 text-[#075E54] dark:text-[#00FF88]">
                    PREVIEW
                  </span>
                </div>

                <div
                  onClick={toggleTheme}
                  className="flex items-center justify-between p-2.5 rounded-xl text-xs font-medium text-gray-700 dark:text-[#e9edef] hover:bg-gray-100 dark:hover:bg-[#111b21] cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    {theme === 'dark' ? <Sun size={16} className="text-amber-400" /> : <Moon size={16} className="text-indigo-500" />}
                    <span>Theme</span>
                  </div>
                  <span className="text-[11px] font-semibold capitalize">{theme}</span>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Advanced Settings Sub-Modal */}
      <AnimatePresence>
        {showAdvancedSettingsModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => closeModalStep('advancedSettings')}>
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-5 sm:p-6 w-full max-w-md max-h-[88vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4 shrink-0">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => closeModalStep('advancedSettings')}
                    aria-label="Back to Settings"
                    className="p-1.5 text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  >
                    <ChevronRight size={18} className="rotate-180" />
                  </button>
                  <div className="w-10 h-10 rounded-xl bg-[#00a884]/15 text-[#00a884] flex items-center justify-center">
                    <Zap size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-gray-900 dark:text-white">Advanced Settings</h3>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0]">Igenamiterere ryisumbuye rya Izi AI</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => closeModalStep('advancedSettings')}
                  className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-3 rounded-2xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2f3b43] space-y-3 overflow-y-auto flex-1">
                <div className="flex items-center justify-between px-0.5 pb-1.5 border-b border-gray-200/80 dark:border-[#2a3942]">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-[#8696a0]">
                    AI Controls
                  </span>
                  <span className="text-[10px] text-[#00a884] font-medium">Synced</span>
                </div>

                {/* 1. Fast answers */}
                <div className="flex items-center justify-between gap-3 py-1">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Zap size={16} className="text-amber-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-800 dark:text-[#e9edef]">Fast answers</div>
                      <div className="text-[11px] text-gray-500 dark:text-[#8696a0] leading-snug">
                        Gutanga ibisubizo byihuse bishingiye ku bumenyi rusange bwa AI.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={advancedAiSettings.fastAnswers}
                    aria-label="Fast answers"
                    onClick={() => handleToggleAdvancedAiSetting('fastAnswers')}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                      advancedAiSettings.fastAnswers ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#374248]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                        advancedAiSettings.fastAnswers ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* 2. Personalized suggestions */}
                <div className="flex items-center justify-between gap-3 py-1">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Sparkles size={16} className="text-purple-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-800 dark:text-[#e9edef]">Personalized suggestions</div>
                      <div className="text-[11px] text-gray-500 dark:text-[#8696a0] leading-snug">
                        Gutanga inama zihariye zishingiye ku biganiro bya user.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={advancedAiSettings.personalizedSuggestions}
                    aria-label="Personalized suggestions"
                    onClick={() => handleToggleAdvancedAiSetting('personalizedSuggestions')}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                      advancedAiSettings.personalizedSuggestions ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#374248]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                        advancedAiSettings.personalizedSuggestions ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* 3. Web search */}
                <div className="flex items-center justify-between gap-3 py-1">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Globe size={16} className="text-sky-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-800 dark:text-[#e9edef]">Web search</div>
                      <div className="text-[11px] text-gray-500 dark:text-[#8696a0] leading-snug">
                        Kwemerera AI gusohoka igashakisha amakuru agezweho kuri Interineti.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={advancedAiSettings.webSearchEnabled}
                    aria-label="Web search"
                    onClick={() => handleToggleAdvancedAiSetting('webSearchEnabled')}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                      advancedAiSettings.webSearchEnabled ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#374248]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                        advancedAiSettings.webSearchEnabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* 4. Izi AI Voice / Audio Output */}
                <div className="flex items-center justify-between gap-3 py-1">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Volume2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-800 dark:text-[#e9edef]">Izi AI Voice / Audio Output</div>
                      <div className="text-[11px] text-gray-500 dark:text-[#8696a0] leading-snug">
                        Kuvugana na AI mu ijwi cyangwa kumva ibisubizo mu ijwi.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={advancedAiSettings.voiceAudioOutput}
                    aria-label="Izi AI Voice / Audio Output"
                    onClick={() => handleToggleAdvancedAiSetting('voiceAudioOutput')}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                      advancedAiSettings.voiceAudioOutput ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#374248]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                        advancedAiSettings.voiceAudioOutput ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* 5. Reference record history */}
                <div className="flex items-center justify-between gap-3 py-1">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <History size={16} className="text-indigo-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-800 dark:text-[#e9edef]">Reference record history</div>
                      <div className="text-[11px] text-gray-500 dark:text-[#8696a0] leading-snug">
                        Gushingira ku mateka y&apos;amajwi cyangwa notisi za mbere.
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={advancedAiSettings.referenceRecordHistory}
                    aria-label="Reference record history"
                    onClick={() => handleToggleAdvancedAiSetting('referenceRecordHistory')}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                      advancedAiSettings.referenceRecordHistory ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#374248]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                        advancedAiSettings.referenceRecordHistory ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* 6. Auto Test Understanding (MCQ) */}
                <div className="flex items-center justify-between gap-3 py-1">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Brain size={16} className="text-teal-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-800 dark:text-[#e9edef]">
                        Auto Test Understanding (MCQ)
                      </div>
                      <div className="text-[11px] text-gray-500 dark:text-[#8696a0] leading-snug">
                        Ongeraho ibibazo 2–3 bya MCQ nyuma y&apos;ibisobanuro kugira ngo usuzume imyumvire (localStorage).
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoTestUnderstanding}
                    aria-label="Auto Test Understanding (MCQ)"
                    onClick={handleToggleAutoTestUnderstanding}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                      autoTestUnderstanding ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-[#374248]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                        autoTestUnderstanding ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Appearance Settings Sub-Modal */}
      <AnimatePresence>
        {showAppearanceModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => closeModalStep('appearance')}>
            <motion.div
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.94, opacity: 0 }}
              className="bg-white dark:bg-[#14171a] border border-gray-200 dark:border-[#2a2f35] shadow-2xl rounded-2xl p-5 sm:p-6 w-full max-w-lg max-h-[88vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Top Header */}
              <div className="flex items-center justify-between pb-3.5 border-b border-gray-200 dark:border-[#262b31] shrink-0">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => closeModalStep('appearance')}
                    aria-label="Back to Settings"
                    className="p-1.5 text-gray-500 hover:text-gray-900 dark:text-[#9aa0a6] dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
                  >
                    <ChevronRight size={17} className="rotate-180" />
                  </button>
                  <button
                    type="button"
                    onClick={() => closeModalStep('appearance')}
                    className="flex items-center gap-1.5 text-[15px] font-semibold text-gray-900 dark:text-[#e9edef] cursor-pointer"
                  >
                    <span>Appearance</span>
                    <ChevronDown size={15} className="text-gray-400 dark:text-[#8696a0]" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleResetAppearanceSettings}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium text-gray-600 hover:text-gray-900 dark:text-[#aeb5bc] dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
                  >
                    Reset to default
                  </button>
                  <button
                    type="button"
                    onClick={() => closeModalStep('appearance')}
                    aria-label="Close Appearance"
                    className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-white/5 transition-colors cursor-pointer"
                  >
                    <X size={17} />
                  </button>
                </div>
              </div>

              {/* Appearance Controls */}
              <div className="divide-y divide-gray-200 dark:divide-[#262b31] overflow-y-auto flex-1 pr-0.5">
                {/* 1. Accent Color Selector */}
                {(() => {
                  const activeAccent: AppearanceAccentColor = appearanceSettings.separateLightDarkModes
                    ? (theme === 'dark' ? appearanceSettings.darkAccentColor : appearanceSettings.lightAccentColor)
                    : appearanceSettings.accentColor;
                  const activeCustomHex = appearanceSettings.separateLightDarkModes
                    ? (theme === 'dark' ? appearanceSettings.darkCustomAccentHex : appearanceSettings.lightCustomAccentHex)
                    : appearanceSettings.customAccentHex;
                  const activeLabel = APPEARANCE_ACCENT_META[activeAccent]?.label || 'Default';
                  const activeDotHex =
                    activeAccent === 'custom'
                      ? activeCustomHex
                      : APPEARANCE_ACCENT_META[activeAccent]?.hex || '#00a884';

                  const handleSelectPrimaryAccent = (nextAccent: AppearanceAccentColor) => {
                    if (appearanceSettings.separateLightDarkModes) {
                      if (theme === 'dark') {
                        handleUpdateAppearanceSettings({
                          darkAccentColor: nextAccent,
                          accentColor: nextAccent,
                        });
                      } else {
                        handleUpdateAppearanceSettings({
                          lightAccentColor: nextAccent,
                          accentColor: nextAccent,
                        });
                      }
                    } else {
                      handleUpdateAppearanceSettings({ accentColor: nextAccent });
                    }
                    setShowAccentDropdown(false);
                  };

                  const handleUpdatePrimaryCustomHex = (rawHex: string) => {
                    const cleanHex = sanitizeHexColor(rawHex, activeCustomHex);
                    setCustomHexDraft(cleanHex);
                    if (appearanceSettings.separateLightDarkModes) {
                      if (theme === 'dark') {
                        handleUpdateAppearanceSettings(
                          {
                            darkAccentColor: 'custom',
                            accentColor: 'custom',
                            darkCustomAccentHex: cleanHex,
                            customAccentHex: cleanHex,
                          },
                          { debounceMs: 400 }
                        );
                      } else {
                        handleUpdateAppearanceSettings(
                          {
                            lightAccentColor: 'custom',
                            accentColor: 'custom',
                            lightCustomAccentHex: cleanHex,
                            customAccentHex: cleanHex,
                          },
                          { debounceMs: 400 }
                        );
                      }
                    } else {
                      handleUpdateAppearanceSettings(
                        {
                          accentColor: 'custom',
                          customAccentHex: cleanHex,
                        },
                        { debounceMs: 400 }
                      );
                    }
                  };

                  return (
                    <div className="py-4 space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-gray-900 dark:text-[#e9edef]">
                            Accent
                          </div>
                          <p className="text-xs text-gray-500 dark:text-[#8696a0] mt-0.5">
                            Set the color for highlights and selected controls
                          </p>
                        </div>

                        <div className="relative shrink-0" ref={accentDropdownRef}>
                          <button
                            type="button"
                            aria-haspopup="listbox"
                            aria-expanded={showAccentDropdown}
                            onClick={() => setShowAccentDropdown((prev) => !prev)}
                            className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 bg-gray-100 dark:bg-[#1b1f24] border border-gray-300 dark:border-[#343a42] hover:bg-gray-200/80 dark:hover:bg-[#242a31] text-xs font-medium text-gray-900 dark:text-[#e9edef] transition-colors cursor-pointer"
                          >
                            <span
                              className="w-3 h-3 rounded-full shrink-0 ring-1 ring-black/15 dark:ring-white/25"
                              style={{ backgroundColor: activeDotHex }}
                            />
                            <span>{activeLabel}</span>
                            <ChevronDown
                              size={14}
                              className={`text-gray-500 dark:text-[#9aa0a6] transition-transform duration-150 ${
                                showAccentDropdown ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {showAccentDropdown && (
                            <div
                              role="listbox"
                              aria-label="Accent color options"
                              className="absolute right-0 mt-1.5 w-44 rounded-xl bg-white dark:bg-[#1d2227] border border-gray-200 dark:border-[#343a42] shadow-2xl py-1 z-[80]"
                            >
                              {APPEARANCE_ACCENT_ORDER.map((colorKey) => {
                                const meta = APPEARANCE_ACCENT_META[colorKey];
                                const isSelected = activeAccent === colorKey;
                                return (
                                  <button
                                    key={colorKey}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    onClick={() => handleSelectPrimaryAccent(colorKey)}
                                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'bg-gray-100 dark:bg-[#2a3139] text-gray-900 dark:text-white font-semibold'
                                        : 'text-gray-700 dark:text-[#d1d7db] hover:bg-gray-50 dark:hover:bg-[#252b32]'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2.5 min-w-0">
                                      {colorKey === 'custom' ? (
                                        <span
                                          className="w-3 h-3 rounded-full shrink-0 ring-1 ring-black/15 dark:ring-white/25"
                                          style={{
                                            background:
                                              'conic-gradient(#ef4444, #f59e0b, #22c55e, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
                                          }}
                                        />
                                      ) : (
                                        <span
                                          className="w-3 h-3 rounded-full shrink-0 ring-1 ring-black/15 dark:ring-white/25"
                                          style={{ backgroundColor: meta.hex }}
                                        />
                                      )}
                                      <span className="truncate">{meta.label}</span>
                                    </span>
                                    {isSelected && <Check size={13} className="izi-accent-text shrink-0" />}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {activeAccent === 'custom' && (
                        <div className="flex items-center justify-between gap-3 rounded-xl bg-gray-50 dark:bg-[#1b1f24] border border-gray-200 dark:border-[#2c333c] px-3 py-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Palette size={14} className="text-gray-500 dark:text-[#9aa0a6] shrink-0" />
                            <span className="text-xs font-medium text-gray-700 dark:text-[#d1d7db] truncate">
                              Custom color
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <input
                              type="color"
                              aria-label="Pick custom accent color"
                              value={activeCustomHex}
                              onChange={(e) => handleUpdatePrimaryCustomHex(e.target.value)}
                              className="w-7 h-7 rounded-md border border-gray-300 dark:border-[#383e47] bg-transparent cursor-pointer p-0.5"
                            />
                            <input
                              type="text"
                              aria-label="Custom accent hex code"
                              value={customHexDraft}
                              maxLength={7}
                              placeholder="#3b82f6"
                              onChange={(e) => {
                                const val = e.target.value;
                                setCustomHexDraft(val);
                                if (/^#[0-9a-fA-F]{6}$/.test(val.trim())) {
                                  handleUpdatePrimaryCustomHex(val.trim());
                                }
                              }}
                              onBlur={() => setCustomHexDraft(activeCustomHex)}
                              className="w-20 px-2 py-1 rounded-lg bg-white dark:bg-[#23272d] border border-gray-300 dark:border-[#383e47] text-xs font-mono text-gray-900 dark:text-white focus:outline-none focus:border-[#3b82f6]"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 2. UI font size */}
                <div className="flex items-center justify-between gap-4 py-4">
                  <div className="min-w-0">
                    <label htmlFor="izi-ui-font-size-input" className="block text-[13px] font-semibold text-gray-900 dark:text-[#e9edef]">
                      UI font size
                    </label>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0] mt-0.5">
                      Adjust the base size used for Izi AI
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label="Decrease UI font size"
                      disabled={appearanceSettings.uiFontSize <= 11}
                      onClick={() => {
                        const next = Math.max(11, appearanceSettings.uiFontSize - 1);
                        setUiFontDraft(String(next));
                        handleUpdateAppearanceSettings({ uiFontSize: next });
                      }}
                      className="w-7 h-7 flex items-center justify-center rounded-lg bg-gray-100 dark:bg-[#23272d] text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#383e47] hover:bg-gray-200 dark:hover:bg-[#2d333b] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold cursor-pointer transition-colors"
                    >
                      −
                    </button>
                    <input
                      id="izi-ui-font-size-input"
                      type="number"
                      min={11}
                      max={20}
                      step={1}
                      value={uiFontDraft}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setUiFontDraft(raw);
                        if (raw.trim() !== '') {
                          const parsed = Number(raw);
                          if (Number.isFinite(parsed) && parsed >= 11 && parsed <= 20) {
                            handleUpdateAppearanceSettings({ uiFontSize: Math.round(parsed) });
                          }
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      onBlur={() => {
                        const trimmed = uiFontDraft.trim();
                        const parsed = Number(trimmed);
                        const next =
                          trimmed !== '' && Number.isFinite(parsed)
                            ? Math.min(20, Math.max(11, Math.round(parsed)))
                            : appearanceSettings.uiFontSize;
                        setUiFontDraft(String(next));
                        if (next !== appearanceSettings.uiFontSize) {
                          handleUpdateAppearanceSettings({ uiFontSize: next });
                        }
                      }}
                      className="w-14 px-2 py-1.5 rounded-lg bg-gray-100 dark:bg-[#23272d] text-gray-900 dark:text-white border border-gray-300 dark:border-[#383e47] focus:border-[#3b82f6] focus:ring-1 focus:ring-[#3b82f6] focus:outline-none text-xs font-medium tabular-nums text-center transition-colors"
                    />
                    <button
                      type="button"
                      aria-label="Increase UI font size"
                      disabled={appearanceSettings.uiFontSize >= 20}
                      onClick={() => {
                        const next = Math.min(20, appearanceSettings.uiFontSize + 1);
                        setUiFontDraft(String(next));
                        handleUpdateAppearanceSettings({ uiFontSize: next });
                      }}
                      className="w-7 h-7 flex items-center justify-center rounded-lg bg-gray-100 dark:bg-[#23272d] text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#383e47] hover:bg-gray-200 dark:hover:bg-[#2d333b] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold cursor-pointer transition-colors"
                    >
                      +
                    </button>
                    <span className="text-xs text-gray-500 dark:text-[#9aa0a6] ml-0.5">px</span>
                  </div>
                </div>

                {/* 2. Code font size */}
                <div className="flex items-center justify-between gap-4 py-4">
                  <div className="min-w-0">
                    <label htmlFor="izi-code-font-size-input" className="block text-[13px] font-semibold text-gray-900 dark:text-[#e9edef]">
                      Code font size
                    </label>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0] mt-0.5">
                      Adjust the base size used for code across chats and diffs
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label="Decrease Code font size"
                      disabled={appearanceSettings.codeFontSize <= 10}
                      onClick={() => {
                        const next = Math.max(10, appearanceSettings.codeFontSize - 1);
                        setCodeFontDraft(String(next));
                        handleUpdateAppearanceSettings({ codeFontSize: next });
                      }}
                      className="w-7 h-7 flex items-center justify-center rounded-lg bg-gray-100 dark:bg-[#23272d] text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#383e47] hover:bg-gray-200 dark:hover:bg-[#2d333b] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold cursor-pointer transition-colors"
                    >
                      −
                    </button>
                    <input
                      id="izi-code-font-size-input"
                      type="number"
                      min={10}
                      max={20}
                      step={1}
                      value={codeFontDraft}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setCodeFontDraft(raw);
                        if (raw.trim() !== '') {
                          const parsed = Number(raw);
                          if (Number.isFinite(parsed) && parsed >= 10 && parsed <= 20) {
                            handleUpdateAppearanceSettings({ codeFontSize: Math.round(parsed) });
                          }
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      onBlur={() => {
                        const trimmed = codeFontDraft.trim();
                        const parsed = Number(trimmed);
                        const next =
                          trimmed !== '' && Number.isFinite(parsed)
                            ? Math.min(20, Math.max(10, Math.round(parsed)))
                            : appearanceSettings.codeFontSize;
                        setCodeFontDraft(String(next));
                        if (next !== appearanceSettings.codeFontSize) {
                          handleUpdateAppearanceSettings({ codeFontSize: next });
                        }
                      }}
                      className="w-14 px-2 py-1.5 rounded-lg bg-gray-100 dark:bg-[#23272d] text-gray-900 dark:text-white border border-gray-300 dark:border-[#383e47] focus:border-[#3b82f6] focus:ring-1 focus:ring-[#3b82f6] focus:outline-none text-xs font-medium tabular-nums text-center transition-colors"
                    />
                    <button
                      type="button"
                      aria-label="Increase Code font size"
                      disabled={appearanceSettings.codeFontSize >= 20}
                      onClick={() => {
                        const next = Math.min(20, appearanceSettings.codeFontSize + 1);
                        setCodeFontDraft(String(next));
                        handleUpdateAppearanceSettings({ codeFontSize: next });
                      }}
                      className="w-7 h-7 flex items-center justify-center rounded-lg bg-gray-100 dark:bg-[#23272d] text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#383e47] hover:bg-gray-200 dark:hover:bg-[#2d333b] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold cursor-pointer transition-colors"
                    >
                      +
                    </button>
                    <span className="text-xs text-gray-500 dark:text-[#9aa0a6] ml-0.5">px</span>
                  </div>
                </div>

                {/* 3. Separate light and dark modes */}
                <div className="py-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-gray-900 dark:text-[#e9edef]">
                        Separate light and dark modes
                      </div>
                      <p className="text-xs text-gray-500 dark:text-[#8696a0] mt-0.5">
                        Choose a theme, colors, and font styles separately
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={appearanceSettings.separateLightDarkModes}
                      aria-label="Separate light and dark modes"
                      onClick={() =>
                        handleUpdateAppearanceSettings({
                          separateLightDarkModes: !appearanceSettings.separateLightDarkModes,
                        })
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                        appearanceSettings.separateLightDarkModes
                          ? 'izi-accent-switch-on'
                          : 'bg-gray-300 dark:bg-[#383e47]'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                          appearanceSettings.separateLightDarkModes ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {appearanceSettings.separateLightDarkModes && (
                    <div className="pt-2 space-y-3 border-t border-gray-100 dark:border-[#23282e]">
                      {/* Active Theme Mode Switch */}
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="block text-xs font-medium text-gray-700 dark:text-[#e9edef]">Active theme</span>
                          <span className="block text-[11px] text-gray-500 dark:text-[#8696a0]">Switch Light or Dark to preview &amp; apply its style</span>
                        </div>
                        <div className="inline-flex rounded-lg bg-gray-100 dark:bg-[#23272d] p-0.5 border border-gray-200 dark:border-[#323841] shrink-0">
                          <button
                            type="button"
                            onClick={() => setAppTheme('light')}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                              theme === 'light'
                                ? 'bg-white text-gray-900 shadow-2xs'
                                : 'text-gray-500 dark:text-[#9aa0a6] hover:text-gray-800 dark:hover:text-white'
                            }`}
                          >
                            <Sun size={12} />
                            <span>Light</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAppTheme('dark')}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                              theme === 'dark'
                                ? 'bg-[#323841] text-white shadow-2xs'
                                : 'text-gray-500 dark:text-[#9aa0a6] hover:text-gray-800 dark:hover:text-white'
                            }`}
                          >
                            <Moon size={12} />
                            <span>Dark</span>
                          </button>
                        </div>
                      </div>

                      {/* Light & Dark Independent Accent + Font Controls */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(['light', 'dark'] as const).map((modeKey) => {
                          const accentField = modeKey === 'light' ? 'lightAccentColor' : 'darkAccentColor';
                          const customHexField = modeKey === 'light' ? 'lightCustomAccentHex' : 'darkCustomAccentHex';
                          const fontField = modeKey === 'light' ? 'lightFontStyle' : 'darkFontStyle';
                          const selectedAccent = appearanceSettings[accentField];
                          const selectedCustomHex = appearanceSettings[customHexField];
                          const selectedFont = appearanceSettings[fontField];
                          const isModeActive = theme === modeKey;
                          return (
                            <div
                              key={modeKey}
                              className={`p-2.5 rounded-xl border space-y-2.5 transition-colors ${
                                isModeActive
                                  ? 'izi-accent-active-row'
                                  : 'bg-gray-50 dark:bg-[#1b1f24] border-gray-200 dark:border-[#2a3038]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setAppTheme(modeKey)}
                                className="w-full flex items-center justify-between cursor-pointer text-left"
                              >
                                <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-700 dark:text-[#e9edef] flex items-center gap-1.5">
                                  {modeKey === 'light' ? <Sun size={12} className="text-amber-500" /> : <Moon size={12} className="text-indigo-400" />}
                                  {modeKey === 'light' ? 'Light mode' : 'Dark mode'}
                                </span>
                                {isModeActive && (
                                  <span className="text-[10px] font-semibold izi-accent-text">Active</span>
                                )}
                              </button>

                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] text-gray-500 dark:text-[#8696a0] shrink-0">Color</span>
                                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                                    {APPEARANCE_ACCENT_ORDER.map((colorKey) => {
                                      const meta = APPEARANCE_ACCENT_META[colorKey];
                                      const isSelected = selectedAccent === colorKey;
                                      const dotStyle =
                                        colorKey === 'custom'
                                          ? {
                                              background:
                                                'conic-gradient(#ef4444, #f59e0b, #22c55e, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
                                            }
                                          : { backgroundColor: meta.hex };
                                      return (
                                        <button
                                          key={colorKey}
                                          type="button"
                                          title={meta.label}
                                          aria-label={`${modeKey} color ${meta.label}`}
                                          style={dotStyle}
                                          onClick={() => handleUpdateAppearanceSettings({ [accentField]: colorKey })}
                                          className={`w-3.5 h-3.5 rounded-full ring-1 ring-black/15 dark:ring-white/25 cursor-pointer transition-transform ${
                                            isSelected
                                              ? 'ring-2 ring-offset-1 ring-gray-900 dark:ring-white dark:ring-offset-[#1b1f24] scale-115'
                                              : 'opacity-80 hover:opacity-100'
                                          }`}
                                        />
                                      );
                                    })}
                                  </div>
                                </div>

                                {selectedAccent === 'custom' && (
                                  <div className="flex items-center justify-between gap-2 pt-0.5">
                                    <span className="text-[10px] text-gray-500 dark:text-[#8696a0]">Custom</span>
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="color"
                                        aria-label={`${modeKey} custom color`}
                                        value={selectedCustomHex}
                                        onChange={(e) =>
                                          handleUpdateAppearanceSettings(
                                            {
                                              [accentField]: 'custom',
                                              [customHexField]: sanitizeHexColor(e.target.value, selectedCustomHex),
                                            },
                                            { debounceMs: 400 }
                                          )
                                        }
                                        className="w-5 h-5 rounded border border-gray-300 dark:border-[#383e47] bg-transparent cursor-pointer p-0"
                                      />
                                      <span className="text-[10px] font-mono text-gray-600 dark:text-[#aeb5bc]">
                                        {selectedCustomHex}
                                      </span>
                                    </div>
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] text-gray-500 dark:text-[#8696a0]">Font</span>
                                <div className="flex items-center gap-1">
                                  {(['sans', 'serif', 'mono', 'rounded'] as AppearanceFontStyle[]).map((fontKey) => (
                                    <button
                                      key={fontKey}
                                      type="button"
                                      onClick={() => handleUpdateAppearanceSettings({ [fontField]: fontKey })}
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium capitalize cursor-pointer transition-colors ${
                                        selectedFont === fontKey
                                          ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900'
                                          : 'bg-white dark:bg-[#252a31] text-gray-600 dark:text-[#aeb5bc] border border-gray-200 dark:border-[#323841]'
                                      }`}
                                    >
                                      {fontKey}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* 4. Contrast */}
                <div className="flex items-center justify-between gap-4 py-4">
                  <div className="min-w-0">
                    <label htmlFor="izi-contrast-slider" className="block text-[13px] font-semibold text-gray-900 dark:text-[#e9edef]">
                      Contrast
                    </label>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0] mt-0.5">
                      Adjust how strongly text and controls stand out from the background
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 w-40 sm:w-44">
                    <input
                      id="izi-contrast-slider"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={appearanceSettings.appearanceContrast}
                      onChange={(e) =>
                        handleUpdateAppearanceSettings(
                          {
                            appearanceContrast: Number(e.target.value),
                          },
                          { debounceMs: 400 }
                        )
                      }
                      className="w-full h-1 bg-gray-300 dark:bg-[#383e47] rounded-lg appearance-none cursor-pointer izi-accent-range"
                    />
                    <span className="w-7 text-right text-xs font-medium text-gray-700 dark:text-[#e9edef] tabular-nums">
                      {appearanceSettings.appearanceContrast}
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Kevin AI Key Settings Modal */}
      <AnimatePresence>
        {showApiKeyModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => closeModalStep('apiKey')}>
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.9, opacity: 0 }} 
              className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-6 w-full max-w-md" 
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center font-bold">
                    <Key size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-gray-900 dark:text-white">IZI API Key</h3>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0]">aha niho ushyira API KEYS zawe niba uzifite.</p>
                  </div>
                </div>
                <button 
                  onClick={() => closeModalStep('apiKey')}
                  className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-3.5 max-h-[70vh] overflow-y-auto pr-1">
                {(
                  [
                    { field: 'primary', label: '1. Primary API Key:', placeholder: 'Shyiramo Primary API Key hano...', ariaLabel: 'Primary API Key' },
                    { field: 'backup1', label: '2. Backup Key 1:', placeholder: 'Shyiramo Backup Key 1 hano...', ariaLabel: 'Backup Key 1' },
                    { field: 'backup2', label: '3. Backup Key 2:', placeholder: 'Shyiramo Backup Key 2 hano...', ariaLabel: 'Backup Key 2' },
                    { field: 'backup3', label: '4. Backup Key 3:', placeholder: 'Shyiramo Backup Key 3 hano...', ariaLabel: 'Backup Key 3' },
                    { field: 'backup4', label: '5. Backup Key 4:', placeholder: 'Shyiramo Backup Key 4 hano...', ariaLabel: 'Backup Key 4' },
                    ...(showMoreApiKeys
                      ? [
                          { field: 'backup5', label: '6. Backup Key 5:', placeholder: 'Shyiramo Backup Key 5 hano...', ariaLabel: 'Backup Key 5' },
                          { field: 'backup6', label: '7. Backup Key 6:', placeholder: 'Shyiramo Backup Key 6 hano...', ariaLabel: 'Backup Key 6' },
                          { field: 'backup7', label: '8. Backup Key 7:', placeholder: 'Shyiramo Backup Key 7 hano...', ariaLabel: 'Backup Key 7' },
                          { field: 'backup8', label: '9. Backup Key 8:', placeholder: 'Shyiramo Backup Key 8 hano...', ariaLabel: 'Backup Key 8' },
                          { field: 'backup9', label: '10. Backup Key 9:', placeholder: 'Shyiramo Backup Key 9 hano...', ariaLabel: 'Backup Key 9' },
                        ]
                      : []),
                  ] as { field: keyof GeminiKeysPool; label: string; placeholder: string; ariaLabel: string }[]
                ).map(({ field, label, placeholder, ariaLabel }) => (
                  <div key={field}>
                    <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                      {label}
                    </label>
                    <div className="relative">
                      <input
                        ref={(el) => {
                          apiKeyInputRefs.current[field] = el;
                        }}
                        type={visibleApiKeys[field] ? 'text' : 'password'}
                        value={keysPool[field]}
                        onChange={(e) => {
                          localApiKeysRevisionRef.current += 1;
                          setKeysPool(prev => ({ ...prev, [field]: e.target.value }));
                          setApiKeyPasteFeedback(null);
                        }}
                        onPaste={(e) => {
                          const text = e.clipboardData?.getData('text');
                          if (typeof text === 'string' && text.trim()) {
                            e.preventDefault();
                            applyPastedApiKey(field, text);
                          }
                        }}
                        placeholder={placeholder}
                        className="w-full bg-gray-50 dark:bg-[#111b21] text-gray-900 dark:text-[#e9edef] pl-3.5 pr-24 py-2 rounded-xl border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-xs font-mono tracking-wider transition-all placeholder:font-sans placeholder:tracking-normal"
                      />
                      <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => { void handlePasteApiKey(field); }}
                          title="Paste API Key"
                          aria-label={`Paste ${ariaLabel}`}
                          className="px-2 py-1 rounded-lg bg-[#075E54]/10 dark:bg-[#00FF88]/15 hover:bg-[#075E54]/20 dark:hover:bg-[#00FF88]/25 text-[#075E54] dark:text-[#00FF88] text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          {pastedApiKeyField === field ? <Check size={12} /> : <ClipboardPaste size={12} />}
                          <span>{pastedApiKeyField === field ? 'Pasted' : 'Paste'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleApiKeyVisibility(field)}
                          title={visibleApiKeys[field] ? 'Hisha API Key' : 'Reba API Key'}
                          aria-label={visibleApiKeys[field] ? `Hide ${ariaLabel}` : `Show ${ariaLabel}`}
                          className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors cursor-pointer"
                        >
                          {visibleApiKeys[field] ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}

                {(() => {
                  const extraActiveCount = [
                    keysPool.backup5,
                    keysPool.backup6,
                    keysPool.backup7,
                    keysPool.backup8,
                    keysPool.backup9,
                  ].filter((k) => String(k || '').trim().length > 0).length;

                  return (
                    <button
                      type="button"
                      onClick={() => setShowMoreApiKeys((prev) => !prev)}
                      className="w-full py-2 px-3 rounded-xl border border-dashed border-gray-300 dark:border-[#2f3b43] hover:border-[#00a884] text-xs font-bold text-[#075E54] dark:text-[#00FF88] hover:bg-[#075E54]/5 dark:hover:bg-[#00FF88]/10 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {showMoreApiKeys ? (
                        <>
                          <ChevronDown size={14} className="rotate-180 transition-transform" />
                          <span>Hide extra (5)</span>
                        </>
                      ) : (
                        <>
                          <Plus size={14} />
                          <span>
                            Add more{extraActiveCount > 0 ? ` (${extraActiveCount}/5)` : ''}
                          </span>
                        </>
                      )}
                    </button>
                  );
                })()}

                <p className="text-[11px] text-gray-500 dark:text-[#8696a0] flex items-center justify-between">
                  <span>Keys zibikwa muri konti yawe (Account).</span>
                  <a 
                    href="https://aistudio.google.com/app/apikey" 
                    target="_blank" 
                    rel="noreferrer" 
                    className="text-[#075E54] dark:text-[#00FF88] hover:underline flex items-center gap-1 font-medium"
                  >
                    Fata Key Hano <ExternalLink size={10} />
                  </a>
                </p>

                {isLoadingApiKeys && (
                  <div className="p-2.5 rounded-xl bg-gray-100 dark:bg-[#111b21] text-gray-600 dark:text-gray-300 text-xs font-medium flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin text-[#00a884]" />
                    <span>Birimo gufungura API Keys zo muri konti yawe...</span>
                  </div>
                )}

                {apiKeysFetchError && !isLoadingApiKeys && (authUid || auth.currentUser?.uid) && (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-red-700 dark:text-red-300 text-xs space-y-2">
                    <div className="flex items-start gap-2 font-semibold">
                      <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                      <span>{apiKeysFetchError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const retryUid = auth.currentUser?.uid || authUid;
                        if (retryUid) {
                          refreshCloudApiKeysForModal(retryUid);
                        }
                      }}
                      className="w-full py-1.5 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      Ongera ufungure Keys
                    </button>
                  </div>
                )}

                {(!authUid && !auth.currentUser?.uid) && (
                  <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-800 dark:text-amber-200 text-xs space-y-2">
                    <div className="flex items-start gap-2 font-semibold">
                      <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                      <span>
                        Nyamuneka banza winjire muri konti yawe (Login) kugira ngo API Keys zibikwe muri konti.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const draft: GeminiKeysPool = {
                          primary: String(keysPool.primary || '').trim(),
                          backup1: String(keysPool.backup1 || '').trim(),
                          backup2: String(keysPool.backup2 || '').trim(),
                          backup3: String(keysPool.backup3 || '').trim(),
                          backup4: String(keysPool.backup4 || '').trim(),
                          backup5: String(keysPool.backup5 || '').trim(),
                          backup6: String(keysPool.backup6 || '').trim(),
                          backup7: String(keysPool.backup7 || '').trim(),
                          backup8: String(keysPool.backup8 || '').trim(),
                          backup9: String(keysPool.backup9 || '').trim(),
                        };
                        pendingApiKeyDraftRef.current = hasAnyApiKeys(draft) ? draft : null;
                        navigateModalStep('apiKey', 'profileModal');
                      }}
                      className="w-full py-2 px-3 rounded-lg bg-[#00a884] hover:bg-[#075E54] text-white text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <User size={13} />
                      <span>Injira muri Konti (Login)</span>
                    </button>
                  </div>
                )}

                {apiKeyPasteFeedback && !(apiKeyPasteFeedback.type === 'error' && !authUid && !auth.currentUser?.uid) && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`p-2.5 rounded-xl text-xs font-semibold flex items-start gap-2 border ${
                      apiKeyPasteFeedback.type === 'success'
                        ? 'bg-[#00a884]/15 border-[#00a884]/40 text-[#00a884]'
                        : 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {apiKeyPasteFeedback.type === 'success' ? (
                      <Check size={15} className="shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                    )}
                    <span>{apiKeyPasteFeedback.message}</span>
                  </motion.div>
                )}

                {savedApiKeyStatus && (
                  <motion.div 
                    initial={{ opacity: 0, y: -5 }} 
                    animate={{ opacity: 1, y: 0 }} 
                    className="p-2.5 rounded-xl bg-[#00a884]/15 border border-[#00a884]/40 text-[#00a884] text-xs font-semibold flex items-center gap-2"
                  >
                    <Check size={15} />
                    <span>{savedApiKeyStatus}</span>
                  </motion.div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100 dark:border-[#282828]">
                  <button 
                    onClick={() => closeModalStep('apiKey')}
                    disabled={isSavingApiKeys}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Reka
                  </button>
                  <button 
                    onClick={() => { void handleSaveKeysPool(); }}
                    disabled={isSavingApiKeys || isLoadingApiKeys}
                    className="px-5 py-2 rounded-xl text-xs font-bold bg-[#00a884] hover:bg-[#075E54] disabled:opacity-60 text-white shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    {isSavingApiKeys ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                    <span>{isSavingApiKeys ? 'Birimo kubikwa...' : isLoadingApiKeys ? 'Tegereza...' : 'Bika Keys Pool'}</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Full Agent Permissions, WhatsApp Auto-Reply & Outbox Modal */}
      <AnimatePresence>
        {showAgentModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => closeModalStep('agent')}>
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-5 sm:p-6 w-full max-w-lg max-h-[90vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#00a884]/15 text-[#00a884] flex items-center justify-center">
                    <Bot size={22} />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-gray-900 dark:text-white">Kevin Permissions</h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => closeModalStep('agent')}
                  className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="overflow-y-auto space-y-4 pr-1 flex-1">
                {/* Assistant Overlay Preview & Home-Button Setup */}
                <div className="p-3 rounded-xl bg-gradient-to-r from-[#075E54]/10 via-[#00a884]/10 to-[#00FF88]/10 border border-[#00a884]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#075E54] dark:text-[#00FF88] flex items-center gap-1.5">
                      <Sparkles size={14} /> Floating Assistant Box (Home Long-Press)
                    </p>
                    <p className="text-[11px] text-gray-600 dark:text-[#8696a0]">
                      Hafunguka ka box gato hasi udafunguye app yose, nko gukanda Home button cyane.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateModalStep('agent', 'assistantOverlay')}
                    className="shrink-0 px-3 py-1.5 rounded-lg bg-[#075E54] hover:bg-[#128C7E] dark:bg-[#00a884] text-white text-xs font-bold cursor-pointer shadow-xs"
                  >
                    ✨ Gerageza Overlay
                  </button>
                </div>

                {/* Permission Toggles */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2a3942]">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-900 dark:text-[#e9edef]">▶️ YouTube Auto-Play</p>
                      <p className="text-xs text-gray-500 dark:text-[#8696a0]">
                        Iyo usabye indirimbo, ihita ikinwa ako kanya aho guhagararira muri search.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={agentPermissions.autoPlayYouTube}
                      onClick={() => updateAgentPerms({ autoPlayYouTube: !agentPermissions.autoPlayYouTube })}
                      className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                        agentPermissions.autoPlayYouTube ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-gray-700'
                      }`}
                    >
                      <div className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${agentPermissions.autoPlayYouTube ? 'translate-x-5' : 'translate-x-0'}`} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2a3942]">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-900 dark:text-[#e9edef]">📞 Direct Auto-Call & Contacts</p>
                      <p className="text-xs text-gray-500 dark:text-[#8696a0]">
                        Iyo usabye guhamagara umuntu cyangwa nimero, ahita ahamagara ako kanya akoresheje Contacts.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={agentPermissions.autoCall}
                      onClick={() => updateAgentPerms({ autoCall: !agentPermissions.autoCall })}
                      className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                        agentPermissions.autoCall ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-gray-700'
                      }`}
                    >
                      <div className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${agentPermissions.autoCall ? 'translate-x-5' : 'translate-x-0'}`} />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2a3942]">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-900 dark:text-[#e9edef]">📩 Auto-Send Messages (SMS & WhatsApp)</p>
                      <p className="text-xs text-gray-500 dark:text-[#8696a0]">
                        Yemerera Izi AI kohereza ubutumwa ako kanya ku nimero uyihaye nta guhagarara.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={agentPermissions.autoSend}
                      onClick={() => updateAgentPerms({ autoSend: !agentPermissions.autoSend })}
                      className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                        agentPermissions.autoSend ? 'bg-[#00a884]' : 'bg-gray-300 dark:bg-gray-700'
                      }`}
                    >
                      <div className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${agentPermissions.autoSend ? 'translate-x-5' : 'translate-x-0'}`} />
                    </button>
                  </div>

                  <div className="p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2a3942] space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-bold text-gray-900 dark:text-[#e9edef]">💬 WhatsApp Auto-Reply Agent</p>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            waAutoReplyState.active
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : waAutoReplyState.paused
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                          }`}>
                            {waAutoReplyState.active
                              ? 'Irakora'
                              : waAutoReplyState.paused
                                ? `Yahagaritswe (${formatRemainingPauseDuration(waAutoReplyState.remainingMs)})`
                                : 'Irafunze'}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-[#8696a0]">
                          Izi AI ajya areba chat za WhatsApp zose akagusubiriza ubutumwa butarasubizwa.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={agentPermissions.whatsappAutoReply}
                        onClick={() => {
                          if (agentPermissions.whatsappAutoReply) {
                            stopWhatsAppAutoReplyCompletely();
                          } else {
                            resumeWhatsAppAutoReplyNow();
                          }
                        }}
                        className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                          waAutoReplyState.active
                            ? 'bg-[#00a884]'
                            : waAutoReplyState.paused
                              ? 'bg-amber-500'
                              : 'bg-gray-300 dark:bg-gray-700'
                        }`}
                      >
                        <div className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${agentPermissions.whatsappAutoReply ? 'translate-x-5' : 'translate-x-0'}`} />
                      </button>
                    </div>

                    {waAutoReplyState.paused && (
                      <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-800 dark:text-amber-200">
                          <span className="flex items-center gap-1.5">
                            <Pause size={13} />
                            Yahagaritsweho {formatRemainingPauseDuration(waAutoReplyState.remainingMs)}
                          </span>
                          <span className="text-[11px] opacity-90">
                            Izongera saa {new Date(waAutoReplyState.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={resumeWhatsAppAutoReplyNow}
                            className="flex-1 py-1.5 px-3 rounded-lg bg-[#00a884] hover:bg-[#008f6f] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Play size={12} /> Subukura Ubu
                          </button>
                          <button
                            type="button"
                            onClick={stopWhatsAppAutoReplyCompletely}
                            className="py-1.5 px-3 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-600 dark:text-red-300 text-xs font-bold cursor-pointer"
                          >
                            Funga Burundu
                          </button>
                        </div>
                      </div>
                    )}

                    {agentPermissions.whatsappAutoReply && (
                      <div className="p-2.5 rounded-lg bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2f3b43] space-y-2">
                        <p className="text-[11px] font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5">
                          <Clock size={12} className="text-amber-500" />
                          <span>Hagarika gusubiza mu gihe runaka (Pause Auto-Reply):</span>
                        </p>
                        <div className="grid grid-cols-3 gap-1.5">
                          {[
                            { label: '15 min', mins: 15 },
                            { label: '30 min', mins: 30 },
                            { label: '1 isaha', mins: 60 },
                            { label: '2 amasaha', mins: 120 },
                            { label: '8 amasaha', mins: 480 },
                          ].map((preset) => (
                            <button
                              key={preset.mins}
                              type="button"
                              onClick={() => pauseWhatsAppAutoReplyForMinutes(preset.mins)}
                              className="py-1.5 px-2 rounded-lg bg-amber-500/12 hover:bg-amber-500/22 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-[11px] font-bold cursor-pointer transition-colors"
                            >
                              ⏸️ {preset.label}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={stopWhatsAppAutoReplyCompletely}
                            className="py-1.5 px-2 rounded-lg bg-red-500/12 hover:bg-red-500/22 border border-red-500/30 text-red-700 dark:text-red-300 text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            ⏹️ Funga
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <input
                            type="number"
                            min={1}
                            max={1440}
                            value={customPauseMinutes}
                            onChange={(e) => setCustomPauseMinutes(e.target.value)}
                            placeholder="Ibindi (iminota, urugero 45)"
                            className="flex-1 min-w-0 bg-gray-50 dark:bg-[#111b21] text-gray-900 dark:text-[#e9edef] px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const mins = parseInt(customPauseMinutes, 10);
                              if (!Number.isFinite(mins) || mins < 1) {
                                showToastMessage('Shyiramo umubare w\'iminota (urugero 15 cyangwa 45).');
                                return;
                              }
                              pauseWhatsAppAutoReplyForMinutes(Math.min(1440, mins));
                              setCustomPauseMinutes('');
                            }}
                            className="py-1.5 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shrink-0 cursor-pointer"
                          >
                            Hagarika
                          </button>
                        </div>
                      </div>
                    )}

                    {nativeAgentStatus.isAndroid && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!waAutoReplyState.active) {
                            resumeWhatsAppAutoReplyNow();
                          }
                          const raw = (window as any).KevinAgentBridge?.scanAndReplyWhatsAppChats?.();
                          try {
                            const res = JSON.parse(raw || '{}') as {
                              activeNotifQueued?: number;
                              openedWhatsAppForScan?: boolean;
                              hasNotificationAccess?: boolean;
                              hasAccessibility?: boolean;
                              whatsappInstalled?: boolean;
                            };
                            if (!res.hasNotificationAccess && !res.hasAccessibility) {
                              showToastMessage('Emera "WA Notif" cyangwa "Accessibility" hasi kugira ngo Izi AI isubize chat za WhatsApp.');
                            } else if (res.openedWhatsAppForScan) {
                              setShowAgentModal(false);
                              showToastMessage(`💬 Izi AI ifunguye WhatsApp ngo isubize ubutumwa budasubije!`);
                            } else {
                              showToastMessage(
                                res.activeNotifQueued && res.activeNotifQueued > 0
                                  ? `💬 Izi AI irimo gusubiza notifications ${res.activeNotifQueued} za WhatsApp!`
                                  : '💬 Notifications za WhatsApp zarasuzumwe. Emera na Accessibility kugira ngo inarebe chat zose.'
                              );
                            }
                          } catch {
                            showToastMessage('💬 Gusuzuma WhatsApp byatangiye!');
                          }
                        }}
                        className="w-full py-2 px-3 rounded-lg bg-[#00a884]/15 hover:bg-[#00a884]/25 border border-[#00a884]/35 text-[#075E54] dark:text-[#00FF88] text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <span>🔎 Reba &amp; Subiza Chat za WhatsApp zose</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* WhatsApp Auto-Reply Style */}
                <div className="p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2a3942] space-y-2">
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">
                    Uburyo Izi AI asubiza kuri WhatsApp (Reply Style):
                  </label>
                  <textarea
                    rows={2}
                    value={agentPermissions.whatsappReplyStyle}
                    onChange={(e) => updateAgentPerms({ whatsappReplyStyle: e.target.value })}
                    placeholder="Urugero: Subiza mu Kinyarwanda cyiza kandi gitonze nk'umuntu wiyubashye..."
                    className="w-full bg-white dark:bg-[#202c33] text-gray-900 dark:text-[#e9edef] px-3 py-2 rounded-lg border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-xs resize-none"
                  />
                </div>

                {/* Android Native Bridge Permissions */}
                {nativeAgentStatus.isAndroid && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-[#11241f] border border-emerald-200 dark:border-emerald-900/50 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                        <ShieldCheck size={15} /> Android Native Agent Status
                      </span>
                      <button
                        type="button"
                        onClick={() => setNativeAgentStatus(getNativeAgentStatus())}
                        className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 underline cursor-pointer"
                      >
                        Refresh
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                      <div className={`px-2.5 py-1.5 rounded-lg font-semibold ${nativeAgentStatus.hasSmsPermission ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200' : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'}`}>
                        SMS: {nativeAgentStatus.hasSmsPermission ? 'Yemewe' : 'Ntiraboneka'}
                      </div>
                      <div className={`px-2.5 py-1.5 rounded-lg font-semibold ${nativeAgentStatus.hasCallPermission ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200' : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'}`}>
                        Direct Call: {nativeAgentStatus.hasCallPermission ? 'Yemewe' : 'Ntiraboneka'}
                      </div>
                      <div className={`px-2.5 py-1.5 rounded-lg font-semibold ${nativeAgentStatus.hasContactsPermission ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200' : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'}`}>
                        Contacts: {nativeAgentStatus.hasContactsPermission ? 'Yemewe' : 'Ntiraboneka'}
                      </div>
                      <div className={`px-2.5 py-1.5 rounded-lg font-semibold ${nativeAgentStatus.hasMusicPermission ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200' : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'}`}>
                        Music Access: {nativeAgentStatus.hasMusicPermission ? 'Yemewe' : 'Ntiraboneka'}
                      </div>
                      <div className={`px-2.5 py-1.5 rounded-lg font-semibold ${nativeAgentStatus.larkPlayerInstalled ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200' : 'bg-blue-500/20 text-blue-800 dark:text-blue-200'}`}>
                        Lark Player: {nativeAgentStatus.larkPlayerInstalled ? 'Installed' : 'Ready'}
                      </div>
                      <button
                        type="button"
                        onClick={() => (window as any).KevinAgentBridge?.openAccessibilitySettings?.()}
                        className={`px-2.5 py-1.5 rounded-lg font-semibold text-left cursor-pointer ${nativeAgentStatus.hasAccessibility ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200' : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'}`}
                      >
                        Accessibility: {nativeAgentStatus.hasAccessibility ? 'Active' : 'Fungura'}
                      </button>
                      <button
                        type="button"
                        onClick={() => (window as any).KevinAgentBridge?.openNotificationListenerSettings?.()}
                        className={`px-2.5 py-1.5 rounded-lg font-semibold text-left cursor-pointer ${nativeAgentStatus.hasNotificationAccess ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200' : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'}`}
                      >
                        WA Notif: {nativeAgentStatus.hasNotificationAccess ? 'Active' : 'Fungura'}
                      </button>
                      <button
                        type="button"
                        onClick={() => (window as any).KevinAgentBridge?.openAssistantSettings?.()}
                        className={`px-2.5 py-1.5 rounded-lg font-semibold text-left cursor-pointer ${nativeAgentStatus.isDefaultAssistant ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200' : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'}`}
                      >
                        Home Assist: {nativeAgentStatus.isDefaultAssistant ? 'Active' : 'Shyiraho'}
                      </button>
                    </div>
                    {!nativeAgentStatus.hasAccessibility && (
                      <p className="text-[11px] text-amber-800 dark:text-amber-200">
                        Kanda &ldquo;Accessibility: Fungura&rdquo; wemerere &ldquo;Izi AI Full Agent&rdquo; kugira ngo ubutumwa bwa WhatsApp buhite bukanda Send ako kanya.
                      </p>
                    )}
                    {(!nativeAgentStatus.hasSmsPermission || !nativeAgentStatus.hasCallPermission || !nativeAgentStatus.hasContactsPermission || !nativeAgentStatus.hasMicPermission || !nativeAgentStatus.hasMusicPermission) && (
                      <button
                        type="button"
                        onClick={() => (window as any).KevinAgentBridge?.requestAgentPermissions?.()}
                        className="w-full py-2 rounded-lg bg-[#00a884] hover:bg-[#075E54] text-white text-xs font-bold cursor-pointer"
                      >
                        Saba Permissions (SMS, Call, Contacts, Mic &amp; Audio Music)
                      </button>
                    )}
                  </div>
                )}

                {/* Saved Contacts Book & Import */}
                <div className="p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2a3942] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-gray-800 dark:text-[#e9edef] flex items-center gap-1.5">
                      <Phone size={13} className="text-[#00a884]" /> Contacts zawe ({savedContacts.length})
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleImportContacts()}
                        className="px-2.5 py-1 rounded-lg bg-[#00a884]/15 text-[#075E54] dark:text-[#00FF88] hover:bg-[#00a884]/25 text-[11px] font-bold cursor-pointer flex items-center gap-1"
                      >
                        <Upload size={11} /> Import Phone
                      </button>
                      <button
                        type="button"
                        onClick={() => vcfInputRef.current?.click()}
                        className="px-2.5 py-1 rounded-lg bg-gray-200 dark:bg-[#2a3942] text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-[#374248] text-[11px] font-bold cursor-pointer"
                      >
                        .VCF File
                      </button>
                      <input
                        ref={vcfInputRef}
                        type="file"
                        accept=".vcf,text/vcard,text/x-vcard"
                        className="hidden"
                        onChange={(e) => void handleVcfSelected(e)}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                    <input
                      type="text"
                      value={newContactName}
                      onChange={(e) => setNewContactName(e.target.value)}
                      placeholder="Izina (ex: Aline)"
                      className="sm:col-span-2 bg-white dark:bg-[#202c33] text-gray-900 dark:text-[#e9edef] px-3 py-1.5 rounded-lg border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-xs"
                    />
                    <input
                      type="tel"
                      value={newContactPhone}
                      onChange={(e) => setNewContactPhone(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleAddContact(); }}
                      placeholder="Nimero (0788...)"
                      className="sm:col-span-2 bg-white dark:bg-[#202c33] text-gray-900 dark:text-[#e9edef] px-3 py-1.5 rounded-lg border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddContact}
                      className="bg-[#075E54] hover:bg-[#128C7E] dark:bg-[#00a884] text-white rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer flex items-center justify-center gap-1"
                    >
                      <UserPlus size={12} /> Bika
                    </button>
                  </div>
                  {savedContacts.length > 0 && (
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                      {savedContacts.map((c) => (
                        <div key={c.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2a3942] text-xs">
                          <div className="min-w-0">
                            <span className="font-bold text-gray-800 dark:text-[#e9edef]">{c.name}</span>
                            <span className="text-gray-500 dark:text-[#8696a0] ml-2 font-mono text-[11px]">{c.phone}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                runDeviceAction({
                                  name: 'make_call',
                                  args: { phone_number: c.phone, contact_name: c.name },
                                  label: `Hamagara ${c.name}`,
                                  url: `tel:${c.phone}`,
                                  fallbackUrl: `tel:${c.phone}`,
                                  phoneNumber: c.phone,
                                  contactName: c.name,
                                }, true);
                                showToastMessage(`📞 Ariko arahamagara ${c.name}...`);
                              }}
                              className="p-1.5 rounded-lg bg-[#00a884]/15 text-[#075E54] dark:text-[#00FF88] hover:bg-[#00a884]/25 cursor-pointer"
                              title={`Hamagara ${c.name}`}
                            >
                              <Phone size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setSavedContacts(deleteSavedContact(c.id))}
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 cursor-pointer"
                              title="Siba"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* WhatsApp Auto-Reply Live Tester */}
                <div className="p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2a3942] space-y-2.5">
                  <p className="text-xs font-bold text-gray-800 dark:text-[#e9edef]">
                    🧪 Gerageza WhatsApp Auto-Reply (Live AI Reply)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={waTestSender}
                      onChange={(e) => setWaTestSender(e.target.value)}
                      placeholder="Uwohereje (ex: Aline)"
                      className="bg-white dark:bg-[#202c33] text-gray-900 dark:text-[#e9edef] px-3 py-2 rounded-lg border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-xs"
                    />
                    <input
                      type="text"
                      value={waTestMessage}
                      onChange={(e) => setWaTestMessage(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') void handleTestWhatsAppReply(); }}
                      placeholder="Ubutumwa bwinjiye kuri WhatsApp..."
                      className="sm:col-span-2 bg-white dark:bg-[#202c33] text-gray-900 dark:text-[#e9edef] px-3 py-2 rounded-lg border border-gray-300 dark:border-[#2f3b43] focus:border-[#00a884] focus:outline-none text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleTestWhatsAppReply()}
                    disabled={isTestingWaReply || !waTestMessage.trim()}
                    className={`w-full py-2 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-1.5 ${
                      isTestingWaReply || !waTestMessage.trim()
                        ? 'bg-gray-200 dark:bg-[#2a3942] text-gray-400 cursor-not-allowed'
                        : 'bg-[#075E54] hover:bg-[#128C7E] dark:bg-[#00a884] text-white cursor-pointer'
                    }`}
                  >
                    <Send size={13} />
                    <span>{isTestingWaReply ? 'Ariko arategura igisubizo...' : 'Gerageza Gusubiza kuri WhatsApp'}</span>
                  </button>
                </div>

                {/* Agent Outbox / Sent Log */}
                <div className="p-3 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-200 dark:border-[#2a3942] space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-gray-800 dark:text-[#e9edef]">
                      📤 Agent Outbox ({agentOutbox.length})
                    </p>
                    {agentOutbox.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          clearAgentOutbox();
                          setAgentOutbox([]);
                        }}
                        className="text-[11px] font-semibold text-red-500 hover:underline cursor-pointer flex items-center gap-1"
                      >
                        <Trash2 size={12} /> Siba Log
                      </button>
                    )}
                  </div>
                  {agentOutbox.length === 0 ? (
                    <p className="text-xs text-gray-500 dark:text-[#8696a0]">
                      Nta butumwa cyangwa call byoherejwe na Full Agent birabikwa hano.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                      {agentOutbox.map((item) => (
                        <div key={item.id} className="p-2.5 rounded-lg bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#2a3942] text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#075E54] dark:text-[#00FF88] uppercase text-[10px]">
                              {item.channel === 'whatsapp-autoreply'
                                ? 'WA Auto-Reply'
                                : item.channel === 'call'
                                  ? '📞 CALL'
                                  : item.channel.toUpperCase()} • {item.recipient}
                            </span>
                            <span className="text-[10px] text-gray-400">
                              {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          {item.incoming && (
                            <p className="text-[11px] text-gray-500 dark:text-[#8696a0] italic">
                              In: "{item.incoming}"
                            </p>
                          )}
                          <p className="text-gray-800 dark:text-[#e9edef]">{item.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-3 mt-3 border-t border-gray-100 dark:border-[#282828] flex justify-end shrink-0">
                <button
                  type="button"
                  onClick={() => closeModalStep('agent')}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-[#00a884] hover:bg-[#075E54] text-white shadow-sm cursor-pointer"
                >
                  Funga
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>

        {/* Fullscreen Image Preview Lightbox */}
        {previewImage && (
          <div 
            className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-4 select-none"
            onClick={() => setPreviewImage(null)}
          >
            <div className="absolute top-4 right-4 flex items-center gap-3 z-10" onClick={(e) => e.stopPropagation()}>
              <button 
                onClick={() => {
                  downloadImage(previewImage!, `kevin_ai_${Date.now()}.jpg`, () => {
                    showToastMessage("✨ Ifoto yabitswe ifite watermark ya Izi AI!");
                  });
                }}
                className="px-4 py-2 rounded-full bg-black/80 hover:bg-black text-white text-xs font-bold backdrop-blur-md flex items-center gap-2 transition-all cursor-pointer border border-white/20 shadow-lg"
                title="Download Image"
              >
                <Download size={15} className="text-[#FF6B00]" />
                <span>Bika ifoto</span>
              </button>
              <button 
                onClick={() => setPreviewImage(null)}
                className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition-colors cursor-pointer"
                title="Funga"
              >
                <X size={20} />
              </button>
            </div>

            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }} 
              animate={{ scale: 1, opacity: 1 }} 
              exit={{ scale: 0.9, opacity: 0 }} 
              className="max-w-4xl max-h-[85vh] flex items-center justify-center relative group"
              onClick={(e) => e.stopPropagation()}
            >
              <img 
                src={previewImage} 
                alt="Enlarged preview" 
                className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl block"
              />
              <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-sm text-xs font-semibold flex items-center gap-1.5 shadow-md border border-white/20 select-none pointer-events-none z-20">
                <span className="text-white">Izi</span>
                <span className="text-[#FF6B00] font-bold">AI</span>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <EmailReplyModal
        isOpen={showEmailModal}
        onClose={() => closeModalStep('email')}
        selectedModel={selectedModel}
        onToast={showToastMessage}
      />

      <WhatsAppReplyModal
        isOpen={showWhatsAppModal}
        onClose={() => closeModalStep('whatsapp')}
        selectedModel={selectedModel}
        onToast={showToastMessage}
      />

      {/* MT5 Bridge Settings Sub-Modal */}
      <AnimatePresence>
        {showMt5BridgeSettingsModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => closeModalStep('mt5BridgeSettings')}>
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white dark:bg-[#202c33] border border-gray-200 dark:border-[#313d45] shadow-2xl rounded-2xl p-5 sm:p-6 w-full max-w-lg max-h-[90vh] flex flex-col overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4 shrink-0">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => closeModalStep('mt5BridgeSettings')}
                    aria-label="Back to Settings"
                    className="p-1.5 text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                  >
                    <ChevronRight size={18} className="rotate-180" />
                  </button>
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-[#00FF88] flex items-center justify-center">
                    <Terminal size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-gray-900 dark:text-white">MT5 Trading Bridge</h3>
                    <p className="text-xs text-gray-500 dark:text-[#8696a0]">Guhuza Izi AI na Python MT5 Bridge</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => closeModalStep('mt5BridgeSettings')}
                  className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-4 text-xs">
                <div>
                  <label className="block font-bold text-gray-700 dark:text-[#e9edef] mb-1">
                    Bridge URL (e.g. Cloudflare tunnel or localhost)
                  </label>
                  <input
                    type="text"
                    value={mt5BridgeUrlInput}
                    onChange={(e) => setMt5BridgeUrlInput(e.target.value)}
                    placeholder="https://xxxx.trycloudflare.com"
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-300 dark:border-[#3a4750] text-gray-900 dark:text-white focus:outline-none focus:border-[#00a884] font-mono text-xs"
                  />
                  <p className="text-[11px] text-gray-500 dark:text-[#8696a0] mt-1">
                    Strips trailing slash automatically. Stored locally on device only.
                  </p>
                </div>

                <div>
                  <label className="block font-bold text-gray-700 dark:text-[#e9edef] mb-1">
                    Bridge Token (Bearer token from mt5_bridge.py)
                  </label>
                  <div className="relative">
                    <input
                      type={showMt5Token ? 'text' : 'password'}
                      value={mt5BridgeTokenInput}
                      onChange={(e) => setMt5BridgeTokenInput(e.target.value)}
                      placeholder="Enter bridge token..."
                      className="w-full pl-3 pr-10 py-2 rounded-xl bg-gray-50 dark:bg-[#111b21] border border-gray-300 dark:border-[#3a4750] text-gray-900 dark:text-white focus:outline-none focus:border-[#00a884] font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMt5Token(!showMt5Token)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                    >
                      {showMt5Token ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setStoredMt5BridgeUrl(mt5BridgeUrlInput);
                      setStoredMt5BridgeToken(mt5BridgeTokenInput);
                      showToastMessage('✅ MT5 Bridge settings saved locally!');
                      void refreshMt5AgentStatus(false);
                    }}
                    className="flex-1 px-4 py-2 rounded-xl text-xs font-bold bg-[#075E54] hover:bg-[#0a7a6d] dark:bg-[#00a884] text-white cursor-pointer transition-colors"
                  >
                    Save Settings
                  </button>
                  <button
                    type="button"
                    disabled={isTestingMt5}
                    onClick={async () => {
                      setStoredMt5BridgeUrl(mt5BridgeUrlInput);
                      setStoredMt5BridgeToken(mt5BridgeTokenInput);
                      setIsTestingMt5(true);
                      setMt5TestResult(null);
                      try {
                        const res = await testMt5BridgeConnection();
                        setMt5TestResult({ success: true, health: res.health, account: res.account });
                        showToastMessage('🟢 MT5 Bridge connection successful!');
                        void refreshMt5AgentStatus(false);
                      } catch (err: any) {
                        setMt5TestResult({ success: false, error: err?.message || String(err) });
                        showToastMessage(`❌ MT5 Bridge connection failed: ${err?.message || err}`);
                      } finally {
                        setIsTestingMt5(false);
                      }
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold border border-gray-300 dark:border-[#3a4750] text-gray-700 dark:text-[#d1d7db] hover:bg-gray-100 dark:hover:bg-white/5 cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    {isTestingMt5 ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    <span>Test Connection</span>
                  </button>
                </div>

                {mt5TestResult && (
                  <div className={`p-3.5 rounded-xl border space-y-2 text-xs ${
                    mt5TestResult.success
                      ? 'bg-emerald-50 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900/40 text-emerald-900 dark:text-emerald-200'
                      : 'bg-red-50 dark:bg-red-950/25 border-red-200 dark:border-red-900/40 text-red-900 dark:text-red-200'
                  }`}>
                    {mt5TestResult.success && mt5TestResult.health && mt5TestResult.account ? (
                      <>
                        <div className="flex items-center justify-between font-bold">
                          <span className="flex items-center gap-1.5">
                            <span className={`inline-block w-2.5 h-2.5 rounded-full ${
                              mt5TestResult.health.accountMode === 'REAL' ? 'bg-red-500' : 'bg-emerald-500'
                            }`} />
                            <span>Mode: {mt5TestResult.health.accountMode}</span>
                          </span>
                          <span className="font-mono text-[11px] bg-white/60 dark:bg-black/30 px-2 py-0.5 rounded">
                            {mt5TestResult.health.server}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
                          <div>Balance: <strong>${mt5TestResult.account.balance?.toLocaleString()} {mt5TestResult.account.currency}</strong></div>
                          <div>Equity: <strong>${mt5TestResult.account.equity?.toLocaleString()} {mt5TestResult.account.currency}</strong></div>
                          <div>Free Margin: <strong>${mt5TestResult.account.margin_free?.toLocaleString()}</strong></div>
                          <div>Leverage: <strong>1:{mt5TestResult.account.leverage}</strong></div>
                        </div>
                        <div className="pt-1 flex flex-wrap gap-2 text-[10px] font-sans">
                          <span className={`px-2 py-0.5 rounded font-semibold ${mt5TestResult.health.algoTradingEnabled ? 'bg-emerald-500/20 text-emerald-700 dark:text-[#00FF88]' : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'}`}>
                            Algo Trading: {mt5TestResult.health.algoTradingEnabled ? 'Enabled' : 'Disabled'}
                          </span>
                          <span className={`px-2 py-0.5 rounded font-semibold ${mt5TestResult.health.bridgeAllowTrading ? 'bg-emerald-500/20 text-emerald-700 dark:text-[#00FF88]' : 'bg-gray-200 dark:bg-gray-800 text-gray-600 dark:text-gray-300'}`}>
                            {mt5TestResult.health.bridgeAllowTrading ? 'Trading Enabled' : 'Read-Only Mode'}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="font-medium">
                        <strong>Connection Error:</strong> {mt5TestResult.error}
                      </div>
                    )}
                  </div>
                )}

                <Mt5AutoAgentPanel
                  isOpen={showMt5BridgeSettingsModal}
                  bridgeConfigured={Boolean(getStoredMt5BridgeUrl())}
                  accountMode={mt5TestResult?.health?.accountMode}
                  maxLotSize={mt5TestResult?.health?.maxLotSize}
                  initialAgentConfig={mt5AgentConfig}
                  onSaveAgentConfig={async (config) => {
                    const normalized = normalizeMt5AgentCloudConfig(config);
                    if (!normalized) return;
                    mt5AgentConfigRef.current = normalized;
                    setMt5AgentConfig(normalized);
                    if (auth.currentUser?.uid) {
                      await flushCurrentSettingsToCloud(
                        { mt5AgentConfig: normalized },
                        { force: true, throwOnAuthMissing: false }
                      );
                    }
                  }}
                  onEnsureSaved={() => {
                    setStoredMt5BridgeUrl(mt5BridgeUrlInput);
                    setStoredMt5BridgeToken(mt5BridgeTokenInput);
                  }}
                  onToast={showToastMessage}
                />

                <div className="pt-2 border-t border-gray-200 dark:border-[#2f3b43]">
                  <button
                    type="button"
                    onClick={() => {
                      closeModalStep('mt5BridgeSettings');
                      setShowMt5BridgeModal(true);
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold border border-emerald-500/40 text-[#075E54] dark:text-[#00FF88] hover:bg-emerald-500/10 cursor-pointer transition-colors"
                  >
                    <span>Open MT5 Bridge Setup Guide & Script (.py)</span>
                    <ExternalLink size={14} />
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <LiveScoreModal
        isOpen={showLiveScoreModal}
        onClose={() => {
          setFocusedLiveScoreMatchId(null);
          closeModalStep('liveScore');
        }}
        focusedMatchId={focusedLiveScoreMatchId}
        onClearFocusedMatchId={() => setFocusedLiveScoreMatchId(null)}
      />

      <LibraryModal
        isOpen={showLibraryModal}
        onClose={() => closeModalStep('library')}
        authUid={auth.currentUser?.uid || authUid}
        items={libraryItems}
        isLoading={isLoadingLibrary}
        hasMore={hasMoreLibraryItems}
        isLoadingMore={isLoadingMoreLibrary}
        onLoadMore={handleLoadMoreLibraryItems}
        onCreateFolder={handleCreateLibraryFolder}
        onMoveItemToFolder={handleMoveLibraryItemFolder}
        onDeleteItem={handleDeleteLibraryItem}
        onLibraryItemSaved={(savedItem) => {
          setLibraryItems((prev) => [savedItem, ...prev.filter((i) => i.itemId !== savedItem.itemId)]);
        }}
        onAnalyzeItem={(item, mode) => { void handleAnalyzeLibraryItem(item, mode); }}
        onAnalyzeDriveFolder={(folderName, driveFiles) => { void handleAnalyzeDriveFolder(folderName, driveFiles); }}
        onPreviewImage={(url) => setPreviewImage(url)}
        onToast={showToastMessage}
        cloudIntegration={googleCloudLibrary}
      />

      <GoogleDriveModal
        isOpen={showGoogleDriveModal}
        onClose={() => closeModalStep('googleDrive')}
        cloudIntegration={googleCloudLibrary}
        onAttachFile={handleAttachDriveItem}
        onAnalyzeFile={handleAnalyzeDriveFile}
        onAnalyzeFolder={(folderName, driveFiles) => { void handleAnalyzeDriveFolder(folderName, driveFiles); }}
        onToast={showToastMessage}
      />

      <LiveVoiceModal
        isOpen={showLiveVoiceModal}
        onClose={() => closeModalStep('liveVoice')}
        userName={userName || localStorage.getItem('kevin_user_name') || localStorage.getItem('kevin_ai_user_name') || ''}
        customInstructions={customInstructions}
        onToast={showToastMessage}
        onSaveTranscriptToChat={(turns: LiveTranscriptTurn[]) => {
          if (!turns || turns.length === 0) return;
          const mapped: Message[] = turns.map((t, i) => ({
            id: `${t.id}_${i}`,
            text: t.role === 'user' ? `🎙️ ${t.text}` : t.text,
            sender: t.role === 'user' ? 'user' : 'kevin',
            timestamp: t.timestamp,
            status: 'read',
          }));
          updateSessionMessages([...messages, ...mapped]);
        }}
      />

      <AssistantOverlay
        isOpen={showAssistantOverlay}
        selectedModel={selectedModel}
        onClose={() => closeModalStep('assistantOverlay')}
        onExpandToFullApp={(prompt, reply, action) => {
          modalReturnStackRef.current = [];
          setShowAssistantOverlay(false);
          if (prompt && reply) {
            const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const newMsgs: Message[] = [
              ...messages,
              {
                id: Date.now().toString(),
                text: prompt,
                sender: 'user',
                timestamp: nowStr,
                status: 'read',
              },
              {
                id: (Date.now() + 1).toString(),
                text: reply,
                sender: 'kevin',
                timestamp: nowStr,
                status: 'read',
                action: action || undefined,
              },
            ];
            updateSessionMessages(newMsgs);
          }
        }}
      />

      <AnimatePresence>
        {toastMsg && (
          <div className="fixed inset-x-0 bottom-24 z-[9999] flex justify-center px-4 pointer-events-none">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="max-w-[92vw] text-center bg-gray-900/95 dark:bg-[#111b21]/95 backdrop-blur-md border border-gray-700 dark:border-[#2a3942] text-white text-sm py-2.5 px-5 rounded-full shadow-2xl pointer-events-auto"
            >
              {toastMsg}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
