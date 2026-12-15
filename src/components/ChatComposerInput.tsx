import {
  forwardRef,
  memo,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Mic, Send } from 'lucide-react';

export interface ChatComposerHandle {
  getText: () => string;
  setText: (nextText: string) => void;
  appendText: (suffix: string) => void;
  clear: () => void;
  focus: () => void;
}

interface ChatComposerInputProps {
  isRecording: boolean;
  hasAttachments: boolean;
  onSend: (text: string) => void;
  onToggleRecording: (currentText: string) => void;
  onOpenLiveVoice: () => void;
  leftToolbar?: ReactNode;
  rightModelControl?: ReactNode;
  recordingBar?: ReactNode;
}

function LiveVoiceSparkleIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect x="3.5" y="10" width="2.2" height="6" rx="1.1" fill="currentColor" />
      <rect x="7.8" y="6.5" width="2.2" height="13" rx="1.1" fill="currentColor" />
      <rect x="12.1" y="9" width="2.2" height="8" rx="1.1" fill="currentColor" />
      <path
        d="M18.5 2.5L19.45 5.05L22 6L19.45 6.95L18.5 9.5L17.55 6.95L15 6L17.55 5.05L18.5 2.5Z"
        fill="currentColor"
      />
      <rect x="16.4" y="11.5" width="2.2" height="4.5" rx="1.1" fill="currentColor" />
    </svg>
  );
}

const ChatComposerInput = forwardRef<ChatComposerHandle, ChatComposerInputProps>(
  function ChatComposerInput(
    {
      isRecording,
      hasAttachments,
      onSend,
      onToggleRecording,
      onOpenLiveVoice,
      leftToolbar,
      rightModelControl,
      recordingBar,
    },
    ref
  ) {
    const [text, setText] = useState('');
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const latestTextRef = useRef(text);
    latestTextRef.current = text;

    useImperativeHandle(
      ref,
      () => ({
        getText: () => latestTextRef.current,
        setText: (nextText: string) => setText(nextText),
        appendText: (suffix: string) => setText((prev) => prev + suffix),
        clear: () => setText(''),
        focus: () => textareaRef.current?.focus(),
      }),
      []
    );

    useLayoutEffect(() => {
      const el = textareaRef.current;
      if (!el) return;
      if (!text) {
        el.style.height = 'auto';
        return;
      }
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 136)}px`;
    }, [text, isRecording]);

    const hasContent = Boolean(text.trim() || hasAttachments);

    return (
      <div className="w-full min-w-0 rounded-[26px] bg-white dark:bg-[#1e1f20] border border-gray-200/90 dark:border-[#34373a] shadow-md dark:shadow-[0_4px_20px_rgba(0,0,0,0.35)] px-3.5 sm:px-4 pt-3 pb-2.5 flex flex-col gap-2 transition-colors">
        {isRecording ? (
          <div className="w-full min-w-0">{recordingBar}</div>
        ) : (
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onSend(latestTextRef.current);
              }
            }}
            placeholder="Type a message..."
            className="chat-scroll-area w-full min-w-0 px-0.5 py-0.5 bg-transparent text-[15px] sm:text-base font-medium leading-snug focus:outline-none text-gray-900 dark:text-[#e3e3e3] placeholder:text-gray-400 dark:placeholder:text-[#9aa0a6] placeholder:font-normal resize-none max-h-[136px] overflow-y-auto whitespace-pre-wrap break-words"
          />
        )}

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1 min-w-0">
            {!isRecording && leftToolbar}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isRecording && rightModelControl}

            <button
              type="button"
              aria-label={isRecording ? 'Stop listening' : 'Start listening'}
              className={`pointer-events-auto z-[50] shrink-0 w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-all touch-manipulation relative ${
                isRecording
                  ? 'bg-red-500 text-white animate-pulse shadow-md'
                  : 'text-gray-600 dark:text-[#c4c7c5] hover:bg-gray-100 dark:hover:bg-[#2d2e30]'
              }`}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onToggleRecording(latestTextRef.current);
              }}
            >
              <Mic className="w-[19px] h-[19px]" />
            </button>

            {!isRecording &&
              (hasContent ? (
                <button
                  type="button"
                  aria-label="Send message"
                  className="pointer-events-auto z-[50] shrink-0 w-9 h-9 rounded-full bg-[#075E54] dark:bg-[#00a884] hover:opacity-95 text-white flex items-center justify-center cursor-pointer shadow-sm transform transition-transform hover:scale-105 touch-manipulation relative"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onSend(latestTextRef.current);
                  }}
                >
                  <Send className="w-[17px] h-[17px] ml-0.5" />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Live voice conversation"
                  title="Ikiganiro cy'ijwi ako kanya (Live Voice)"
                  onClick={onOpenLiveVoice}
                  className="pointer-events-auto z-[50] shrink-0 w-9 h-9 rounded-full bg-gray-100 dark:bg-[#2d2e30] hover:bg-gray-200 dark:hover:bg-[#3a3c3f] text-gray-800 dark:text-white flex items-center justify-center cursor-pointer transition-transform hover:scale-105 touch-manipulation"
                >
                  <LiveVoiceSparkleIcon className="w-[19px] h-[19px]" />
                </button>
              ))}
          </div>
        </div>
      </div>
    );
  }
);

export default memo(ChatComposerInput);

