export interface SmoothTokenStreamerOptions {
  onUpdate: (visibleText: string) => void;
  onFirstToken?: () => void;
  tickMs?: number;
}

export interface SmoothTokenStreamer {
  pushChunk: (chunk: string) => void;
  finish: () => Promise<string>;
  cancel: () => void;
  getFullText: () => string;
  getVisibleText: () => string;
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

function advancePastGraphemeTail(text: string, idx: number): number {
  let cursor = Math.min(text.length, Math.max(0, idx));
  if (cursor > 0 && cursor < text.length) {
    const prev = text.charCodeAt(cursor - 1);
    const curr = text.charCodeAt(cursor);
    if (isHighSurrogate(prev) && isLowSurrogate(curr)) {
      cursor += 1;
    }
  }
  while (cursor < text.length) {
    const code = text.charCodeAt(cursor);
    if (code === 0xfe0f || code === 0xfe0e) {
      cursor += 1;
      continue;
    }
    if (code === 0x200d) {
      cursor += 1;
      if (cursor < text.length) {
        const nextCode = text.charCodeAt(cursor);
        cursor += isHighSurrogate(nextCode) && cursor + 1 < text.length ? 2 : 1;
      }
      continue;
    }
    break;
  }
  return cursor;
}

function nextTokenEnd(fullText: string, currentLen: number): number {
  const remaining = fullText.length - currentLen;
  if (remaining <= 0) return fullText.length;

  let desiredStep: number;
  if (remaining <= 20) {
    desiredStep = 2;
  } else if (remaining <= 80) {
    desiredStep = 3;
  } else if (remaining <= 220) {
    desiredStep = 4;
  } else if (remaining <= 500) {
    desiredStep = 6;
  } else {
    desiredStep = Math.min(16, Math.ceil(remaining / 55));
  }

  let targetIdx = Math.min(fullText.length, currentLen + desiredStep);

  // Snap lightly forward to a natural word boundary when stepping across words
  if (desiredStep >= 3 && targetIdx < fullText.length) {
    const lookaheadLimit = Math.min(fullText.length, targetIdx + 3);
    for (let i = targetIdx; i < lookaheadLimit; i++) {
      const ch = fullText[i];
      if (ch === ' ' || ch === '\n' || ch === '\t') {
        targetIdx = i + 1;
        break;
      }
    }
  }

  return advancePastGraphemeTail(fullText, targetIdx);
}

/**
 * Buffers incoming streamed chunks and reveals them gently token-by-token
 * (calm ChatGPT-style pacing) without sudden chunk jumps.
 */
export function createSmoothTokenStreamer(
  options: SmoothTokenStreamerOptions
): SmoothTokenStreamer {
  const tickMs = options.tickMs ?? 45;
  let fullText = '';
  let visibleLen = 0;
  let timerId: number | null = null;
  let failsafeTimerId: number | null = null;
  let cancelled = false;
  let notifiedFirstToken = false;
  let finishMode = false;
  let finishResolve: ((finalText: string) => void) | null = null;

  const stopTimers = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    if (failsafeTimerId !== null) {
      window.clearTimeout(failsafeTimerId);
      failsafeTimerId = null;
    }
  };

  const resolveFinishIfReady = () => {
    if (finishMode && finishResolve) {
      const resolve = finishResolve;
      finishResolve = null;
      stopTimers();
      resolve(fullText);
    }
  };

  const emitStep = () => {
    if (cancelled) {
      stopTimers();
      return;
    }

    if (visibleLen >= fullText.length) {
      stopTimers();
      resolveFinishIfReady();
      return;
    }

    const nextLen = nextTokenEnd(fullText, visibleLen);
    if (nextLen > visibleLen) {
      visibleLen = nextLen;
      if (!notifiedFirstToken) {
        notifiedFirstToken = true;
        options.onFirstToken?.();
      }
      options.onUpdate(fullText.slice(0, visibleLen));
    }

    if (visibleLen >= fullText.length) {
      stopTimers();
      resolveFinishIfReady();
    }
  };

  const ensureRunning = () => {
    if (cancelled || timerId !== null) return;
    emitStep();
    if (!cancelled && visibleLen < fullText.length) {
      timerId = window.setInterval(emitStep, tickMs);
    }
  };

  return {
    pushChunk(chunk: string) {
      if (cancelled || !chunk) return;
      fullText += chunk;
      ensureRunning();
    },

    finish(): Promise<string> {
      if (cancelled) return Promise.resolve(fullText);
      if (visibleLen >= fullText.length) {
        stopTimers();
        return Promise.resolve(fullText);
      }

      finishMode = true;
      const remaining = fullText.length - visibleLen;
      const failsafeMs = Math.max(4000, Math.min(20000, remaining * 40));

      return new Promise<string>((resolve) => {
        finishResolve = resolve;
        ensureRunning();
        failsafeTimerId = window.setTimeout(() => {
          if (cancelled || !finishResolve) return;
          if (visibleLen < fullText.length) {
            visibleLen = fullText.length;
            if (!notifiedFirstToken) {
              notifiedFirstToken = true;
              options.onFirstToken?.();
            }
            options.onUpdate(fullText);
          }
          resolveFinishIfReady();
        }, failsafeMs);
      });
    },

    cancel() {
      cancelled = true;
      stopTimers();
      if (finishResolve) {
        const resolve = finishResolve;
        finishResolve = null;
        resolve(fullText);
      }
    },

    getFullText() {
      return fullText;
    },

    getVisibleText() {
      return fullText.slice(0, visibleLen);
    },
  };
}
