import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  CameraOff,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  MessageSquarePlus,
} from 'lucide-react';
import {
  connectGeminiLiveSession,
  DeviceAction,
  executeDeviceAction,
  runDeviceAction,
  searchGoogleGrounded,
} from '../services/geminiService';

export type LiveVoiceName = 'Zephyr' | 'Kore' | 'Puck' | 'Charon' | 'Fenrir';

export interface LiveTranscriptTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

interface LiveVoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  userName?: string;
  customInstructions?: string;
  onSaveTranscriptToChat?: (turns: LiveTranscriptTurn[]) => void;
  onToast?: (msg: string) => void;
}

const VOICE_OPTIONS: Array<{ id: LiveVoiceName; label: string; desc: string }> = [
  { id: 'Zephyr', label: 'Zephyr', desc: 'Ijwi ryiza rituje' },
  { id: 'Kore', label: 'Kore', desc: 'Umugore • Ijwi ryumvikana' },
  { id: 'Charon', label: 'Charon', desc: 'Umugabo • Ijwi riremereye' },
  { id: 'Puck', label: 'Puck', desc: 'Ijwi ryihuse kandi rishyushye' },
  { id: 'Fenrir', label: 'Fenrir', desc: 'Umugabo • Ijwi rikomeye' },
];

function downsampleAndEncodePcm16Base64(inputFloat32: Float32Array, inputSampleRate: number): string {
  const targetRate = 16000;
  let samples: Float32Array;

  if (!inputSampleRate || inputSampleRate === targetRate) {
    samples = inputFloat32;
  } else {
    const ratio = inputSampleRate / targetRate;
    const newLength = Math.max(1, Math.floor(inputFloat32.length / ratio));
    samples = new Float32Array(newLength);
    for (let i = 0; i < newLength; i++) {
      const exactIdx = i * ratio;
      const idx0 = Math.floor(exactIdx);
      const idx1 = Math.min(inputFloat32.length - 1, idx0 + 1);
      const frac = exactIdx - idx0;
      samples[i] = inputFloat32[idx0] * (1 - frac) + inputFloat32[idx1] * frac;
    }
  }

  const pcm16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    pcm16[i] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
  }

  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function decodeBase64Pcm24kToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

const LiveVoiceModal: React.FC<LiveVoiceModalProps> = ({
  isOpen,
  onClose,
  userName,
  customInstructions,
  onSaveTranscriptToChat,
  onToast,
}) => {
  const [selectedVoice, setSelectedVoice] = useState<LiveVoiceName>(() => {
    try {
      const saved = localStorage.getItem('izi_live_voice_name') as LiveVoiceName | null;
      if (saved && VOICE_OPTIONS.some((v) => v.id === saved)) return saved;
    } catch {
      // ignore
    }
    return 'Zephyr';
  });

  const [connectionState, setConnectionState] = useState<'connecting' | 'ready' | 'error' | 'closed'>('connecting');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'user' | 'environment'>('environment');
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [turns, setTurns] = useState<LiveTranscriptTurn[]>([]);
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [liveAiDraft, setLiveAiDraft] = useState('');
  const [textInput, setTextInput] = useState('');
  const [reconnectSeed, setReconnectSeed] = useState(0);

  const isMicMutedRef = useRef(isMicMuted);
  const isSpeakerMutedRef = useRef(isSpeakerMuted);
  const isReadyRef = useRef(false);
  const isUnmountedRef = useRef(false);
  const sessionRef = useRef<ReturnType<typeof connectGeminiLiveSession> | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const videoStreamRef = useRef<MediaStream | null>(null);
  const videoElemRef = useRef<HTMLVideoElement | null>(null);
  const videoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const liveUserDraftRef = useRef('');
  const liveAiDraftRef = useRef('');
  const turnsRef = useRef<LiveTranscriptTurn[]>([]);

  useEffect(() => {
    isMicMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  useEffect(() => {
    isSpeakerMutedRef.current = isSpeakerMuted;
    if (isSpeakerMuted) {
      stopAllOutputAudio();
    }
  }, [isSpeakerMuted]);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, liveUserDraft, liveAiDraft]);

  const stopAllOutputAudio = () => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current.clear();
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    setAiSpeaking(false);
  };

  const commitDrafts = () => {
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const nextTurns: LiveTranscriptTurn[] = [];
    const uText = liveUserDraftRef.current.trim();
    const aText = liveAiDraftRef.current.trim();
    if (uText) {
      nextTurns.push({
        id: `live_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: uText,
        timestamp: nowLabel,
      });
    }
    if (aText) {
      nextTurns.push({
        id: `live_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: aText,
        timestamp: nowLabel,
      });
    }
    if (nextTurns.length > 0) {
      setTurns((prev) => [...prev, ...nextTurns]);
    }
    liveUserDraftRef.current = '';
    liveAiDraftRef.current = '';
    setLiveUserDraft('');
    setLiveAiDraft('');
  };

  const stopCamera = () => {
    if (videoIntervalRef.current) {
      clearInterval(videoIntervalRef.current);
      videoIntervalRef.current = null;
    }
    if (videoStreamRef.current) {
      videoStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      videoStreamRef.current = null;
    }
    if (videoElemRef.current) {
      videoElemRef.current.srcObject = null;
    }
  };

  const cleanupSession = () => {
    isReadyRef.current = false;
    stopCamera();
    stopAllOutputAudio();

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      micStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      try {
        void inputAudioCtxRef.current.close();
      } catch {
        // ignore
      }
      inputAudioCtxRef.current = null;
    }

    if (outputAudioCtxRef.current) {
      try {
        void outputAudioCtxRef.current.close();
      } catch {
        // ignore
      }
      outputAudioCtxRef.current = null;
    }

    if (sessionRef.current) {
      try {
        sessionRef.current.close();
      } catch {
        // ignore
      }
      sessionRef.current = null;
    }

    try {
      (window as any).KevinAgentBridge?.resumeWakeWord?.();
    } catch {
      // ignore
    }
  };

  // Start / manage Live API audio + WebSocket session
  useEffect(() => {
    if (!isOpen) {
      cleanupSession();
      setTurns([]);
      liveUserDraftRef.current = '';
      liveAiDraftRef.current = '';
      setLiveUserDraft('');
      setLiveAiDraft('');
      setIsCameraOn(false);
      setIsMicMuted(false);
      setIsSpeakerMuted(false);
      return;
    }

    isUnmountedRef.current = false;
    isReadyRef.current = false;
    setConnectionState('connecting');
    setErrorMessage('');
    setMicLevel(0);

    let cancelled = false;

    const startLive = async () => {
      try {
        const agentBridge = (window as any).KevinAgentBridge;
        if (agentBridge?.pauseWakeWord) {
          try {
            agentBridge.pauseWakeWord();
            await new Promise((r) => setTimeout(r, 180));
          } catch {
            // ignore
          }
        }

        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Mikoro ntabwo ikora kuri iki gikoresho cyangwa browser.');
        }

        let stream: MediaStream;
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

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        micStreamRef.current = stream;

        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) {
          throw new Error('AudioContext ntiboneka kuri iyi browser.');
        }

        let inputCtx: AudioContext;
        try {
          inputCtx = new AudioCtx({ sampleRate: 16000 });
        } catch {
          inputCtx = new AudioCtx();
        }
        if (inputCtx.state === 'suspended') {
          await inputCtx.resume();
        }
        inputAudioCtxRef.current = inputCtx;

        let outputCtx: AudioContext;
        try {
          outputCtx = new AudioCtx({ sampleRate: 24000 });
        } catch {
          outputCtx = new AudioCtx();
        }
        if (outputCtx.state === 'suspended') {
          await outputCtx.resume();
        }
        outputAudioCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        const liveSession = connectGeminiLiveSession({
          voiceName: selectedVoice,
          systemInstruction: [
            `You are Izi AI, built by Uwumukiza Kevin in Rwanda.`,
            userName ? `The user's name is ${userName}.` : '',
            customInstructions ? `User Custom Instructions:\n${customInstructions}` : '',
            `LANGUAGE & KINYARWANDA VOICE RULE: The user is Rwandan and usually speaks Kinyarwanda (Ikinyarwanda), sometimes mixed with English or French terms. Listen closely to Rwandan Kinyarwanda phonetics and NEVER mishear Kinyarwanda as Spanish, Portuguese, or random English words. Whenever the user speaks Kinyarwanda, respond immediately and fluently in authentic native Rwandan Kinyarwanda (both spoken audio and output transcript). Only switch to English, French, or Swahili if the user clearly speaks those languages. Keep voice replies concise, warm, and natural for live conversation.`,
          ]
            .filter(Boolean)
            .join('\n'),
          onReady: () => {
            if (cancelled) return;
            isReadyRef.current = true;
            setConnectionState('ready');
          },
          onAudio: (base64Pcm) => {
            if (cancelled || isSpeakerMutedRef.current) return;
            const outCtx = outputAudioCtxRef.current;
            if (!outCtx) return;
            if (outCtx.state === 'suspended') {
              void outCtx.resume();
            }

            try {
              const float32 = decodeBase64Pcm24kToFloat32(base64Pcm);
              if (float32.length === 0) return;

              const buffer = outCtx.createBuffer(1, float32.length, 24000);
              buffer.copyToChannel(float32, 0);

              const source = outCtx.createBufferSource();
              source.buffer = buffer;
              source.connect(outCtx.destination);

              const startTime = Math.max(outCtx.currentTime, nextStartTimeRef.current);
              source.start(startTime);
              nextStartTimeRef.current = startTime + buffer.duration;

              activeSourcesRef.current.add(source);
              setAiSpeaking(true);
              source.onended = () => {
                activeSourcesRef.current.delete(source);
                if (activeSourcesRef.current.size === 0) {
                  setAiSpeaking(false);
                }
              };
            } catch (decodeErr) {
              console.warn('Live audio decode error:', decodeErr);
            }
          },
          onInputTranscript: (text) => {
            if (cancelled) return;
            liveUserDraftRef.current = liveUserDraftRef.current
              ? `${liveUserDraftRef.current} ${text}`.replace(/\s+/g, ' ').trim()
              : text;
            setLiveUserDraft(liveUserDraftRef.current);
          },
          onOutputTranscript: (text) => {
            if (cancelled) return;
            liveAiDraftRef.current = liveAiDraftRef.current
              ? `${liveAiDraftRef.current}${text}`
              : text;
            setLiveAiDraft(liveAiDraftRef.current);
          },
          onText: (text) => {
            if (cancelled || !text) return;
            if (!liveAiDraftRef.current) {
              liveAiDraftRef.current = text;
              setLiveAiDraft(liveAiDraftRef.current);
            }
          },
          onToolCall: async (functionCalls) => {
            if (cancelled || !Array.isArray(functionCalls)) return;
            const responses: any[] = [];
            for (const fc of functionCalls) {
              let actionResult: DeviceAction | null = null;
              let toolRespPayload: any = { ok: true };
              if (fc?.name === 'search_google') {
                try {
                  const searchRes = await searchGoogleGrounded(fc.args?.query || '');
                  actionResult = {
                    name: 'search_google',
                    args: fc.args || {},
                    label: `Google Search: "${fc.args?.query || ''}"`,
                    status: 'executed',
                  };
                  toolRespPayload = {
                    ok: true,
                    summary: searchRes.summary || searchRes.contextText?.slice(0, 300) || 'Found',
                    sources: searchRes.sources || [],
                    searchQueries: searchRes.searchQueries || [],
                  };
                } catch (err: any) {
                  toolRespPayload = { ok: false, error: err?.message || 'Search failed' };
                }
              } else if (fc?.name) {
                actionResult = executeDeviceAction(fc.name, fc.args || {});
                if (actionResult) {
                  runDeviceAction(actionResult, true);
                }
                toolRespPayload = {
                  ok: true,
                  executed: Boolean(actionResult),
                  label: actionResult?.label || fc.name || 'executed',
                };
              }
              responses.push({
                id: fc.id,
                name: fc.name,
                response: toolRespPayload,
              });
            }
            if (responses.length > 0) {
              sessionRef.current?.sendToolResponse(responses);
            }
          },
          onInterrupted: () => {
            if (cancelled) return;
            stopAllOutputAudio();
            commitDrafts();
          },
          onTurnComplete: () => {
            if (cancelled) return;
            commitDrafts();
          },
          onError: (errMsg) => {
            if (cancelled) return;
            isReadyRef.current = false;
            setConnectionState('error');
            setErrorMessage(errMsg || 'Ntibyashobotse guhuza na Live Voice.');
          },
          onClose: () => {
            if (cancelled) return;
            isReadyRef.current = false;
            setAiSpeaking(false);
            setConnectionState((prev) => (prev === 'error' ? 'error' : 'closed'));
          },
        });

        sessionRef.current = liveSession;

        const sourceNode = inputCtx.createMediaStreamSource(stream);
        const processorNode = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processorNode;

        let lastUiLevelUpdate = 0;
        processorNode.onaudioprocess = (event) => {
          if (cancelled || isUnmountedRef.current) return;
          const channelData = event.inputBuffer.getChannelData(0);

          let sumSq = 0;
          for (let i = 0; i < channelData.length; i++) {
            sumSq += channelData[i] * channelData[i];
          }
          const rms = Math.sqrt(sumSq / Math.max(1, channelData.length));
          const now = Date.now();
          if (now - lastUiLevelUpdate > 70) {
            lastUiLevelUpdate = now;
            setMicLevel(isMicMutedRef.current ? 0 : Math.min(1, rms * 6));
          }

          if (isMicMutedRef.current || !isReadyRef.current) return;
          const base64Pcm = downsampleAndEncodePcm16Base64(channelData, inputCtx.sampleRate);
          sessionRef.current?.sendAudio(base64Pcm, 'audio/pcm;rate=16000');
        };

        sourceNode.connect(processorNode);
        // Mute feedback loop into speakers while keeping ScriptProcessor active
        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;
        processorNode.connect(silentGain);
        silentGain.connect(inputCtx.destination);
      } catch (err: any) {
        if (cancelled) return;
        setConnectionState('error');
        setErrorMessage(err?.message || 'Ntibyashobotse gutangira ikiganiro cy’ijwi.');
      }
    };

    void startLive();

    return () => {
      cancelled = true;
      isUnmountedRef.current = true;
      cleanupSession();
    };
  }, [isOpen, selectedVoice, reconnectSeed]);

  // Manage optional 1 FPS live camera stream
  useEffect(() => {
    if (!isOpen || !isCameraOn) {
      stopCamera();
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: cameraFacingMode,
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        videoStreamRef.current = stream;
        if (videoElemRef.current) {
          videoElemRef.current.srcObject = stream;
          await videoElemRef.current.play().catch(() => undefined);
        }

        // Send JPEG frames at most 1 FPS per Live API rule
        videoIntervalRef.current = setInterval(() => {
          const video = videoElemRef.current;
          const canvas = videoCanvasRef.current;
          if (!isReadyRef.current || !video || !canvas || !sessionRef.current || video.readyState < 2) return;
          const width = 480;
          const height = Math.max(270, Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * width));
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(video, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
          const base64 = dataUrl.split(',')[1];
          if (base64) {
            sessionRef.current.sendVideoFrame(base64, 'image/jpeg');
          }
        }, 1000);
      } catch {
        setIsCameraOn(false);
        onToast?.('⚠️ Kamera ntiyabashije gufunguka. Emeza Camera permission.');
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, isCameraOn, cameraFacingMode]);

  const handleVoiceChange = (voice: LiveVoiceName) => {
    setSelectedVoice(voice);
    try {
      localStorage.setItem('izi_live_voice_name', voice);
    } catch {
      // ignore
    }
    onToast?.(`🎙️ Ijwi rya Live: ${voice}`);
  };

  const handleSendTextNudge = (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = textInput.trim();
    if (!cleaned || !sessionRef.current) return;
    sessionRef.current.sendText(cleaned);
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    setTurns((prev) => [
      ...prev,
      {
        id: `live_u_${Date.now()}`,
        role: 'user',
        text: cleaned,
        timestamp: nowLabel,
      },
    ]);
    setTextInput('');
  };

  const handleEndCall = () => {
    commitDrafts();
    const finalTurns = [
      ...turnsRef.current,
      ...(liveUserDraftRef.current.trim()
        ? [
            {
              id: `live_u_end_${Date.now()}`,
              role: 'user' as const,
              text: liveUserDraftRef.current.trim(),
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]
        : []),
      ...(liveAiDraftRef.current.trim()
        ? [
            {
              id: `live_a_end_${Date.now()}`,
              role: 'assistant' as const,
              text: liveAiDraftRef.current.trim(),
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]
        : []),
    ];
    if (finalTurns.length > 0 && onSaveTranscriptToChat) {
      onSaveTranscriptToChat(finalTurns);
    }
    cleanupSession();
    onClose();
  };

  const handleSaveToChatNow = () => {
    commitDrafts();
    if (turnsRef.current.length === 0) {
      onToast?.('Nta magambo aravugwa yo kubika muri chat.');
      return;
    }
    onSaveTranscriptToChat?.(turnsRef.current);
    onToast?.('✨ Ikiganiro cyo mu ijwi cyabitswe muri chat!');
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[85] bg-[#081014]/95 backdrop-blur-md flex flex-col text-white"
        >
          <canvas ref={videoCanvasRef} className="hidden" />

          {/* Top Bar */}
          <header className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-[#075E54] to-[#00a884] flex items-center justify-center shadow-lg shadow-emerald-500/25 shrink-0">
                <Sparkles size={18} className="text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-bold text-sm sm:text-base tracking-tight truncate">
                    Izi Live Voice
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      connectionState === 'ready'
                        ? 'bg-emerald-500/20 text-[#00FF88] border border-emerald-400/30'
                        : connectionState === 'error'
                          ? 'bg-red-500/20 text-red-300 border border-red-400/30'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                    }`}
                  >
                    {connectionState === 'ready'
                      ? aiSpeaking
                        ? 'AI Speaking'
                        : isMicMuted
                          ? 'Muted'
                          : 'Live'
                      : connectionState === 'error'
                        ? 'Error'
                        : connectionState === 'closed'
                          ? 'Closed'
                          : 'Connecting...'}
                  </span>
                </div>
                <p className="text-[11px] text-white/60 truncate">
                  Ikiganiro cy&apos;ako kanya mu ijwi (Live API)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {turns.length > 0 && onSaveTranscriptToChat && (
                <button
                  type="button"
                  onClick={handleSaveToChatNow}
                  className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                  title="Bika muri chat"
                >
                  <MessageSquarePlus size={14} className="text-[#00FF88]" />
                  <span className="hidden sm:inline">Bika muri Chat</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleEndCall}
                className="p-2 rounded-xl text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Funga Live Voice"
              >
                <X size={20} />
              </button>
            </div>
          </header>

          {/* Voice selector strip */}
          <div className="px-4 py-2 border-b border-white/10 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-semibold text-white/50 shrink-0 mr-1">Ijwi:</span>
            {VOICE_OPTIONS.map((v) => {
              const active = selectedVoice === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => handleVoiceChange(v.id)}
                  title={v.desc}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold shrink-0 transition-all cursor-pointer ${
                    active
                      ? 'bg-[#00a884] text-white shadow-md shadow-emerald-500/20'
                      : 'bg-white/8 text-white/70 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  {v.label}
                </button>
              );
            })}
          </div>

          {/* Main Visualizer + Optional Camera + Transcript */}
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            {/* Acoustic Presence / Camera Stage */}
            <div className="relative flex-shrink-0 md:w-1/2 flex flex-col items-center justify-center p-6 border-b md:border-b-0 md:border-r border-white/10">
              {isCameraOn && (
                <div className="relative w-full max-w-sm aspect-video rounded-2xl overflow-hidden border border-emerald-400/30 bg-black shadow-2xl mb-4">
                  <video
                    ref={videoElemRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${cameraFacingMode === 'user' ? 'scale-x-[-1]' : ''}`}
                  />
                  <button
                    type="button"
                    onClick={() => setCameraFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
                    className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/70 hover:bg-black text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer border border-white/15"
                  >
                    <RefreshCw size={12} /> Hindura Kamera
                  </button>
                </div>
              )}

              {/* Pulsing Acoustic Orb */}
              <div className="relative flex items-center justify-center my-2">
                <motion.div
                  animate={{
                    scale: aiSpeaking
                      ? [1, 1.24, 1.08, 1.28, 1]
                      : [1, 1 + micLevel * 0.35, 1],
                    opacity: connectionState === 'ready' ? [0.28, 0.55, 0.28] : 0.15,
                  }}
                  transition={{
                    duration: aiSpeaking ? 1.1 : 0.4,
                    repeat: aiSpeaking ? Infinity : 0,
                    ease: 'easeInOut',
                  }}
                  className="absolute w-40 h-40 sm:w-48 sm:h-48 rounded-full bg-gradient-to-tr from-[#075E54] via-[#00a884] to-[#00FF88] blur-2xl pointer-events-none"
                />

                <motion.div
                  animate={{
                    scale: aiSpeaking
                      ? [1, 1.08, 1]
                      : 1 + micLevel * 0.14,
                  }}
                  transition={{
                    duration: aiSpeaking ? 0.8 : 0.15,
                    repeat: aiSpeaking ? Infinity : 0,
                  }}
                  className={`relative w-28 h-28 sm:w-32 sm:h-32 rounded-full flex flex-col items-center justify-center shadow-2xl border-2 transition-colors ${
                    connectionState === 'error'
                      ? 'bg-red-950/70 border-red-400/50'
                      : aiSpeaking
                        ? 'bg-gradient-to-br from-[#00a884] to-[#075E54] border-[#00FF88]'
                        : 'bg-gradient-to-br from-[#132229] to-[#0b141a] border-emerald-400/40'
                  }`}
                >
                  {connectionState === 'connecting' ? (
                    <div className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-[#00FF88] animate-bounce" />
                      <span className="w-2 h-2 rounded-full bg-[#00FF88] animate-bounce [animation-delay:0.15s]" />
                      <span className="w-2 h-2 rounded-full bg-[#00FF88] animate-bounce [animation-delay:0.3s]" />
                    </div>
                  ) : aiSpeaking ? (
                    <div className="flex items-end gap-1 h-8">
                      {[0.4, 0.9, 0.65, 1, 0.55].map((h, i) => (
                        <motion.span
                          key={i}
                          animate={{ height: ['25%', `${Math.round(h * 100)}%`, '30%'] }}
                          transition={{ duration: 0.55, repeat: Infinity, delay: i * 0.08 }}
                          className="w-1.5 bg-white rounded-full"
                        />
                      ))}
                    </div>
                  ) : isMicMuted ? (
                    <MicOff size={32} className="text-red-400" />
                  ) : (
                    <Mic size={32} className="text-[#00FF88]" />
                  )}
                </motion.div>
              </div>

              <p className="mt-3 text-xs sm:text-sm text-center text-white/75 max-w-xs">
                {connectionState === 'error'
                  ? errorMessage
                  : connectionState === 'closed'
                    ? 'Ikiganiro cyahagaze. Kanda "Ongera uhuze (Reconnect)" kugira ngo mukomeze.'
                    : connectionState === 'connecting'
                      ? 'Turi guhuza ijwi ryawe na Izi AI...'
                      : aiSpeaking
                        ? 'Izi AI iri kuvuga... (vuga igihe cyose ushaka kuyica mu ijambo)'
                        : isMicMuted
                          ? 'Mikoro ifunze. Kanda buto ya mikoro hasi wongere uvuge.'
                          : 'Vuga mu Kinyarwanda cyangwa mu Cyongereza — ndakumva ako kanya.'}
              </p>

              {(connectionState === 'error' || connectionState === 'closed') && (
                <button
                  type="button"
                  onClick={() => setReconnectSeed((s) => s + 1)}
                  className="mt-3 px-4 py-1.5 rounded-full bg-[#00a884] hover:bg-[#008f6f] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-lg"
                >
                  <RefreshCw size={13} /> Ongera uhuze (Reconnect)
                </button>
              )}
            </div>

            {/* Real-time Transcripts Panel */}
            <div className="flex-1 min-h-0 flex flex-col bg-black/25">
              <div className="px-4 py-2 border-b border-white/10 text-[11px] font-bold uppercase tracking-wider text-white/50">
                Inyandiko y&apos;ibyo muvuga (Live Transcript)
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {turns.length === 0 && !liveUserDraft && !liveAiDraft && (
                  <p className="text-xs text-white/45 italic text-center mt-8">
                    Tangira uvuge cyangwa wandike hasi — amagambo yanyu araboneka hano ako kanya.
                  </p>
                )}

                {turns.map((t) => (
                  <div
                    key={t.id}
                    className={`flex ${t.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm leading-relaxed ${
                        t.role === 'user'
                          ? 'bg-[#005c4b] text-white rounded-tr-none'
                          : 'bg-[#1f2c34] text-[#e9edef] rounded-tl-none border border-white/10'
                      }`}
                    >
                      <p>{t.text}</p>
                      <span className="block text-[10px] text-white/45 mt-1 text-right">
                        {t.timestamp}
                      </span>
                    </div>
                  </div>
                ))}

                {liveUserDraft && (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm bg-[#005c4b]/70 text-white/90 rounded-tr-none italic">
                      {liveUserDraft}
                    </div>
                  </div>
                )}

                {liveAiDraft && (
                  <div className="flex justify-start">
                    <div className="max-w-[85%] rounded-2xl px-3.5 py-2 text-xs sm:text-sm bg-[#1f2c34]/85 text-[#e9edef] rounded-tl-none border border-emerald-400/20">
                      {liveAiDraft}
                    </div>
                  </div>
                )}
                <div ref={transcriptEndRef} />
              </div>

              {/* Optional Text Nudge inside Live Session */}
              <form
                onSubmit={handleSendTextNudge}
                className="p-3 border-t border-white/10 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Andika ubutumwa bugufi mu gihe uvuga..."
                  className="flex-1 bg-white/10 border border-white/15 focus:border-[#00FF88] focus:outline-none rounded-full px-3.5 py-2 text-xs sm:text-sm text-white placeholder-white/40"
                />
                <button
                  type="submit"
                  disabled={!textInput.trim() || connectionState !== 'ready'}
                  className="w-9 h-9 rounded-full bg-[#00a884] hover:bg-[#008f6f] disabled:opacity-40 text-white flex items-center justify-center shrink-0 cursor-pointer"
                  aria-label="Send text in live session"
                >
                  <Send size={15} />
                </button>
              </form>
            </div>
          </div>

          {/* Bottom Controls */}
          <footer className="px-4 py-4 border-t border-white/10 bg-[#060c0f] flex items-center justify-center gap-4 sm:gap-6">
            <button
              type="button"
              onClick={() => setIsMicMuted((m) => !m)}
              className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer transition-all shadow-lg ${
                isMicMuted
                  ? 'bg-red-500/25 border border-red-400 text-red-300'
                  : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
              title={isMicMuted ? 'Fungura Mikoro' : 'Funga Mikoro (Mute)'}
            >
              {isMicMuted ? <MicOff size={20} /> : <Mic size={20} />}
            </button>

            <button
              type="button"
              onClick={() => setIsSpeakerMuted((m) => !m)}
              className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer transition-all shadow-lg ${
                isSpeakerMuted
                  ? 'bg-amber-500/25 border border-amber-400 text-amber-300'
                  : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
              title={isSpeakerMuted ? 'Fungura Ijwi' : 'Zimya Ijwi'}
            >
              {isSpeakerMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
            </button>

            <button
              type="button"
              onClick={() => setIsCameraOn((c) => !c)}
              className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer transition-all shadow-lg ${
                isCameraOn
                  ? 'bg-[#00a884] text-white'
                  : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
              title={isCameraOn ? 'Funga Kamera' : 'Fungura Kamera (1 FPS Live Vision)'}
            >
              {isCameraOn ? <Camera size={20} /> : <CameraOff size={20} />}
            </button>

            <button
              type="button"
              onClick={handleEndCall}
              className="px-5 h-12 rounded-full bg-red-600 hover:bg-red-700 text-white font-bold text-xs sm:text-sm flex items-center gap-2 cursor-pointer shadow-xl shadow-red-600/30 transition-all"
              title="Hagarika ikiganiro"
            >
              <PhoneOff size={18} />
              <span>Hagarika</span>
            </button>
          </footer>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default LiveVoiceModal;
