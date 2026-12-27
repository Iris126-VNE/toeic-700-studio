import type { Accent, AudioTurn } from '../types/toeic';
import { resolveAssetUrl } from './assetUrl';

export const ACCENT_LOCALE: Record<Accent, string> = {
  US: 'en-US',
  UK: 'en-GB',
  AU: 'en-AU',
  CA: 'en-CA',
};

export type AudioLike = {
  playbackRate: number;
  currentTime?: number;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play: () => Promise<void> | void;
  pause: () => void;
};

export type UtteranceLike = {
  lang: string;
  rate: number;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};

export type SpeechLike = {
  speak: (utterance: UtteranceLike) => void;
  cancel: () => void;
  pause?: () => void;
  resume?: () => void;
  createUtterance?: (text: string) => UtteranceLike;
};

export type AudioQueueCallbacks = {
  onTurnChange?: (index: number) => void;
  onStateChange?: (playing: boolean) => void;
  onComplete?: () => void;
  onFallbackTts?: (turnIndex: number) => void;
  onAutoplayBlocked?: (turnIndex: number) => void;
};

export type AudioQueueController = {
  play: (turns: AudioTurn[], startIndex?: number) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  setRate: (rate: number) => void;
  getRate: () => number;
  isPlaying: () => boolean;
};

export type AudioQueueDeps = {
  createAudio?: (src: string) => AudioLike;
  speech?: SpeechLike;
  pauseMs?: number;
};

const MIN_RATE = 0.85;
const MAX_RATE = 1.25;
const DEFAULT_PAUSE_MS = 350;

function clampRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
}

function getDefaultSpeech(): SpeechLike | undefined {
  if (typeof globalThis !== 'undefined' && 'speechSynthesis' in globalThis) {
    return globalThis.speechSynthesis as unknown as SpeechLike;
  }
  return undefined;
}

function buildUtterance(speech: SpeechLike, text: string): UtteranceLike {
  if (speech.createUtterance) {
    return speech.createUtterance(text);
  }
  if (typeof SpeechSynthesisUtterance !== 'undefined') {
    return new SpeechSynthesisUtterance(text) as unknown as UtteranceLike;
  }
  return { lang: '', rate: 1, onend: null, onerror: null };
}

export function createAudioQueuePlayer(
  callbacks?: AudioQueueCallbacks,
  deps?: AudioQueueDeps,
): AudioQueueController {
  const usingBrowserAudio = !deps?.createAudio && typeof Audio !== 'undefined';
  const createAudio =
    deps?.createAudio ??
    (typeof Audio !== 'undefined'
      ? (src: string) => new Audio(src) as unknown as AudioLike
      : undefined);
  const speech = deps?.speech ?? getDefaultSpeech();
  const pauseMs = deps?.pauseMs ?? DEFAULT_PAUSE_MS;

  let runId = 0;
  let rate = 1;
  let playing = false;
  let paused = false;
  let usingTts = false;
  let turns: AudioTurn[] = [];
  let currentIndex = 0;
  let nextTurnIndexOnResume: number | null = null;
  let currentAudio: AudioLike | null = null;
  let preloadAudio: HTMLAudioElement | null = null;
  let preloadedSrc: string | null = null;
  let currentUtterance: UtteranceLike | null = null;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;

  const clearPreload = () => {
    if (preloadAudio) {
      try {
        preloadAudio.pause();
        preloadAudio.removeAttribute('src');
        preloadAudio.load();
      } catch {
        // Ignore cleanup errors on background preload element.
      }
      preloadAudio = null;
    }
    preloadedSrc = null;
  };

  const preloadNextTurn = (index: number) => {
    if (!usingBrowserAudio) return;
    const nextUrl = turns[index + 1]?.audioUrl;
    if (!nextUrl) {
      clearPreload();
      return;
    }
    const resolvedNext = resolveAssetUrl(nextUrl) ?? nextUrl;
    if (preloadedSrc === resolvedNext) return;
    clearPreload();
    try {
      const el = new Audio();
      el.preload = 'auto';
      el.src = resolvedNext;
      el.load();
      preloadAudio = el;
      preloadedSrc = resolvedNext;
    } catch {
      preloadAudio = null;
      preloadedSrc = null;
    }
  };

  const setPlaying = (next: boolean) => {
    if (playing !== next) {
      playing = next;
      callbacks?.onStateChange?.(next);
    }
  };

  const clearPendingTimer = () => {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  };

  const cleanupActiveMedia = () => {
    clearPendingTimer();
    clearPreload();
    nextTurnIndexOnResume = null;
    if (currentAudio) {
      const audio = currentAudio;
      currentAudio = null;
      audio.onended = null;
      audio.onerror = null;
      try {
        audio.pause();
        if (typeof audio.currentTime === 'number') {
          audio.currentTime = 0;
        }
      } catch {
        // Ignore media element errors during teardown.
      }
    }
    if (currentUtterance) {
      currentUtterance.onend = null;
      currentUtterance.onerror = null;
      currentUtterance = null;
    }
    usingTts = false;
    try {
      speech?.cancel();
    } catch {
      // Ignore speech synthesis cancellation errors.
    }
  };

  const completeRun = (myRunId: number) => {
    if (myRunId !== runId) return;
    clearPendingTimer();
    clearPreload();
    nextTurnIndexOnResume = null;
    paused = false;
    usingTts = false;
    setPlaying(false);
    callbacks?.onComplete?.();
  };

  const advanceToNext = (myRunId: number, completedIndex: number) => {
    if (myRunId !== runId) return;
    const nextIdx = completedIndex + 1;
    if (nextIdx >= turns.length) {
      completeRun(myRunId);
      return;
    }
    if (pauseMs <= 0) {
      playTurn(myRunId, nextIdx);
      return;
    }
    nextTurnIndexOnResume = nextIdx;
    clearPendingTimer();
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      if (myRunId !== runId || paused) return;
      nextTurnIndexOnResume = null;
      playTurn(myRunId, nextIdx);
    }, pauseMs);
  };

  const fallbackToTts = (myRunId: number, index: number, turn: AudioTurn) => {
    if (myRunId !== runId || paused) return;
    callbacks?.onFallbackTts?.(index);
    if (myRunId !== runId || paused) return;

    if (!speech) {
      advanceToNext(myRunId, index);
      return;
    }

    usingTts = true;
    const utterance = buildUtterance(speech, turn.text);
    utterance.lang = ACCENT_LOCALE[turn.accent] ?? 'en-US';
    utterance.rate = rate;
    currentUtterance = utterance;

    let settled = false;
    const onFinished = () => {
      if (paused) return;
      if (settled || myRunId !== runId) return;
      settled = true;
      if (currentUtterance === utterance) {
        currentUtterance = null;
      }
      usingTts = false;
      advanceToNext(myRunId, index);
    };

    utterance.onend = onFinished;
    utterance.onerror = onFinished;

    try {
      speech.speak(utterance);
    } catch {
      onFinished();
    }
  };

  const playTurn = (myRunId: number, index: number) => {
    if (myRunId !== runId || paused) return;
    if (index >= turns.length) {
      completeRun(myRunId);
      return;
    }

    currentIndex = index;
    preloadNextTurn(index);
    callbacks?.onTurnChange?.(index);
    if (myRunId !== runId || paused) return;

    const turn = turns[index];
    if (turn.audioUrl && createAudio) {
      usingTts = false;
      const resolvedSrc = resolveAssetUrl(turn.audioUrl) ?? turn.audioUrl;
      const audio = createAudio(resolvedSrc);
      currentAudio = audio;
      audio.playbackRate = rate;

      let settled = false;
      const handleFallback = (err?: unknown) => {
        if (settled || myRunId !== runId) return;
        settled = true;
        if (currentAudio === audio) {
          currentAudio = null;
        }
        audio.onended = null;
        audio.onerror = null;
        try {
          audio.pause();
        } catch {
          // Ignore teardown error before TTS fallback.
        }
        const errName =
          err && typeof err === 'object' && 'name' in err
            ? String((err as { name?: unknown }).name)
            : '';
        if (errName === 'NotAllowedError' && callbacks?.onAutoplayBlocked) {
          clearPendingTimer();
          nextTurnIndexOnResume = null;
          paused = false;
          usingTts = false;
          setPlaying(false);
          callbacks.onAutoplayBlocked(index);
          return;
        }
        fallbackToTts(myRunId, index, turn);
      };

      audio.onended = () => {
        if (settled || myRunId !== runId) return;
        settled = true;
        if (currentAudio === audio) {
          currentAudio = null;
        }
        advanceToNext(myRunId, index);
      };
      audio.onerror = () => handleFallback();

      try {
        const result = audio.play();
        if (result && typeof (result as Promise<void>).catch === 'function') {
          (result as Promise<void>).catch((err) => handleFallback(err));
        }
      } catch (err) {
        handleFallback(err);
      }
      return;
    }

    fallbackToTts(myRunId, index, turn);
  };

  return {
    play(nextTurns: AudioTurn[], startIndex = 0) {
      runId += 1;
      const myRunId = runId;
      cleanupActiveMedia();
      turns = [...nextTurns];
      paused = false;

      const safeStart = Math.max(0, Math.floor(startIndex));
      if (turns.length === 0 || safeStart >= turns.length) {
        turns = [];
        currentIndex = 0;
        setPlaying(false);
        callbacks?.onComplete?.();
        return;
      }

      currentIndex = safeStart;
      setPlaying(true);
      playTurn(myRunId, safeStart);
    },

    pause() {
      if (!playing || paused) return;
      paused = true;
      clearPendingTimer();
      if (currentAudio) {
        try {
          currentAudio.pause();
        } catch {
          // Ignore pause error.
        }
      } else if (usingTts) {
        if (speech?.pause) {
          try {
            speech.pause();
          } catch {
            // Ignore pause error.
          }
        } else {
          if (currentUtterance) {
            currentUtterance.onend = null;
            currentUtterance.onerror = null;
            currentUtterance = null;
          }
          usingTts = false;
          try {
            speech?.cancel();
          } catch {
            // Ignore cancel error.
          }
        }
      }
      setPlaying(false);
    },

    resume() {
      if (!paused || turns.length === 0) return;
      const myRunId = runId;
      paused = false;
      setPlaying(true);
      if (myRunId !== runId || paused) return;

      if (currentAudio) {
        const audio = currentAudio;
        audio.playbackRate = rate;
        const handleResumeReject = () => {
          if (myRunId !== runId || paused) return;
          audio.onended = null;
          audio.onerror = null;
          const turn = turns[currentIndex];
          if (currentAudio === audio) {
            currentAudio = null;
          }
          if (turn) fallbackToTts(myRunId, currentIndex, turn);
        };
        try {
          const result = audio.play();
          if (result && typeof (result as Promise<void>).catch === 'function') {
            (result as Promise<void>).catch(handleResumeReject);
          }
        } catch {
          handleResumeReject();
        }
        return;
      }

      if (usingTts && speech?.resume) {
        try {
          speech.resume();
        } catch {
          // Ignore resume error.
        }
        return;
      }

      if (nextTurnIndexOnResume !== null) {
        const idx = nextTurnIndexOnResume;
        nextTurnIndexOnResume = null;
        playTurn(myRunId, idx);
        return;
      }

      playTurn(myRunId, currentIndex);
    },

    stop() {
      runId += 1;
      cleanupActiveMedia();
      paused = false;
      turns = [];
      currentIndex = 0;
      setPlaying(false);
    },

    setRate(nextRate: number) {
      rate = clampRate(nextRate);
      if (currentAudio) {
        currentAudio.playbackRate = rate;
      }
    },

    getRate() {
      return rate;
    },

    isPlaying() {
      return playing;
    },
  };
}

export function speakPhrase(text: string, accent: Accent = 'US', rate = 1): void {
  const speech = getDefaultSpeech();
  if (!speech || !text.trim()) return;
  try {
    speech.cancel();
    const utterance = buildUtterance(speech, text);
    utterance.lang = ACCENT_LOCALE[accent] ?? 'en-US';
    utterance.rate = clampRate(rate);
    speech.speak(utterance);
  } catch {
    // Ignore browser TTS unavailability cleanly.
  }
}
