import {
  forwardRef,
  memo,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { AudioLines, Mic, Send } from 'lucide-react';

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
}

const ChatComposerInput = forwardRef<ChatComposerHandle, ChatComposerInputProps>(
  function ChatComposerInput(
    { isRecording, hasAttachments, onSend, onToggleRecording, onOpenLiveVoice },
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
      <>
        {!isRecording && (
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
            className="chat-scroll-area flex-1 min-w-0 w-full px-3.5 sm:px-4 py-2.5 rounded-2xl bg-white dark:bg-[#2a3942] text-[15px] sm:text-base font-bold leading-snug focus:outline-none text-gray-900 dark:text-[#e9edef] placeholder:text-gray-400 dark:placeholder:text-[#8696a0] placeholder:font-normal resize-none max-h-[136px] overflow-y-auto whitespace-pre-wrap break-words"
          />
        )}

        {!isRecording && hasContent ? (
          <button
            type="button"
            aria-label="Send message"
            className="pointer-events-auto z-[50] shrink-0 w-9 h-9 sm:w-10 sm:h-10 mb-0.5 rounded-full bg-[#075E54] dark:bg-[#00a884] flex items-center justify-center cursor-pointer shadow-md transform transition-transform hover:scale-105 touch-manipulation relative"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onSend(latestTextRef.current);
            }}
          >
            <Send className="w-5 h-5 text-white ml-0.5" />
          </button>
        ) : (
          <button
            type="button"
            aria-label={isRecording ? 'Stop listening' : 'Start listening'}
            className={`pointer-events-auto z-[50] shrink-0 w-9 h-9 sm:w-10 sm:h-10 mb-0.5 rounded-full flex items-center justify-center cursor-pointer shadow-md transform transition-transform hover:scale-105 touch-manipulation relative ${
              isRecording ? 'bg-red-500 animate-pulse' : 'bg-[#075E54] dark:bg-[#00a884]'
            }`}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onToggleRecording(latestTextRef.current);
            }}
          >
            <Mic className="w-5 h-5 text-white" />
          </button>
        )}

        {!isRecording && !hasContent && (
          <button
            type="button"
            aria-label="Live voice conversation"
            title="Ikiganiro cy'ijwi ako kanya (Live Voice)"
            onClick={onOpenLiveVoice}
            className="pointer-events-auto z-[50] shrink-0 w-9 h-9 sm:w-10 sm:h-10 mb-0.5 rounded-full bg-gray-900 dark:bg-[#111b21] border border-[#00a884]/50 text-[#00FF88] flex items-center justify-center cursor-pointer shadow-md transform transition-transform hover:scale-105 touch-manipulation"
          >
            <AudioLines className="w-5 h-5" />
          </button>
        )}
      </>
    );
  }
);

export default memo(ChatComposerInput);
