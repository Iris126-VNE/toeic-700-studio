import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCENT_LOCALE,
  createAudioQueuePlayer,
  speakPhrase,
  type AudioLike,
  type SpeechLike,
  type UtteranceLike,
} from '../src/lib/audioPlayer';
import type { AudioTurn } from '../src/types/toeic';

class FakeAudio implements AudioLike {
  src: string;
  playbackRate = 1;
  currentTime = 0;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  playCalls = 0;
  pauseCalls = 0;
  private rejectPlay?: (err: unknown) => void;

  constructor(src: string) {
    this.src = src;
  }

  play(): Promise<void> {
    this.playCalls += 1;
    return new Promise((_resolve, reject) => {
      this.rejectPlay = reject;
    });
  }

  pause(): void {
    this.pauseCalls += 1;
  }

  triggerEnd(): void {
    this.onended?.();
  }

  triggerError(): void {
    this.onerror?.();
  }

  triggerReject(err = new Error('load failed')): void {
    this.rejectPlay?.(err);
  }
}

class FakeUtterance implements UtteranceLike {
  text: string;
  lang = '';
  rate = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function createFakeSpeech(): SpeechLike & {
  spoken: FakeUtterance[];
  cancelCalls: number;
  pauseCalls: number;
  resumeCalls: number;
} {
  const spoken: FakeUtterance[] = [];
  return {
    spoken,
    cancelCalls: 0,
    pauseCalls: 0,
    resumeCalls: 0,
    createUtterance(text: string) {
      return new FakeUtterance(text);
    },
    speak(utterance: UtteranceLike) {
      spoken.push(utterance as FakeUtterance);
    },
    cancel() {
      this.cancelCalls += 1;
    },
    pause() {
      this.pauseCalls += 1;
    },
    resume() {
      this.resumeCalls += 1;
    },
  };
}

describe('audioPlayer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('maps all 4 TOEIC accents to BCP-47 locales', () => {
    expect(ACCENT_LOCALE).toEqual({
      US: 'en-US',
      UK: 'en-GB',
      AU: 'en-AU',
      CA: 'en-CA',
    });
  });

  it('plays audio turns sequentially with inter-turn pause and fires callbacks cleanly', () => {
    const audios: FakeAudio[] = [];
    const speech = createFakeSpeech();
    const turnChanges: number[] = [];
    const stateChanges: boolean[] = [];
    let completed = 0;

    const player = createAudioQueuePlayer(
      {
        onTurnChange: (i) => turnChanges.push(i),
        onStateChange: (p) => stateChanges.push(p),
        onComplete: () => {
          completed += 1;
        },
      },
      {
        createAudio: (src) => {
          const a = new FakeAudio(src);
          audios.push(a);
          return a;
        },
        speech,
        pauseMs: 350,
      },
    );

    const turns: AudioTurn[] = [
      { speaker: 'A', voice: 'en-US-GuyNeural', accent: 'US', text: 'First line', audioUrl: '/a.mp3' },
      { speaker: 'B', voice: 'en-GB-SoniaNeural', accent: 'UK', text: 'Second line', audioUrl: '/b.mp3' },
    ];

    player.setRate(1.15);
    player.play(turns);

    expect(player.isPlaying()).toBe(true);
    expect(audios).toHaveLength(1);
    expect(audios[0].playbackRate).toBe(1.15);
    expect(turnChanges).toEqual([0]);
    expect(stateChanges).toEqual([true]);

    audios[0].triggerEnd();
    // Waiting during 350ms gap before second turn starts.
    vi.advanceTimersByTime(349);
    expect(audios).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(audios).toHaveLength(2);
    expect(audios[1].src).toBe('/b.mp3');
    expect(audios[1].playbackRate).toBe(1.15);
    expect(turnChanges).toEqual([0, 1]);

    audios[1].triggerEnd();
    expect(player.isPlaying()).toBe(false);
    expect(completed).toBe(1);
    expect(stateChanges).toEqual([true, false]);
  });

  it('clamps playback rate between 0.85 and 1.25 and updates active audio', () => {
    const audios: FakeAudio[] = [];
    const player = createAudioQueuePlayer(undefined, {
      createAudio: (src) => {
        const a = new FakeAudio(src);
        audios.push(a);
        return a;
      },
      speech: createFakeSpeech(),
    });

    player.setRate(0.5);
    expect(player.getRate()).toBe(0.85);
    player.setRate(2.0);
    expect(player.getRate()).toBe(1.25);

    player.play([{ speaker: 'A', voice: 'v', accent: 'AU', text: 'Hi', audioUrl: '/hi.mp3' }]);
    player.setRate(0.95);
    expect(player.getRate()).toBe(0.95);
    expect(audios[0].playbackRate).toBe(0.95);
  });

  it('falls back to matching-accent TTS on audio error or missing audioUrl without double-firing', () => {
    const audios: FakeAudio[] = [];
    const speech = createFakeSpeech();
    const fallbacks: number[] = [];
    let completed = 0;

    const player = createAudioQueuePlayer(
      {
        onFallbackTts: (i) => fallbacks.push(i),
        onComplete: () => {
          completed += 1;
        },
      },
      {
        createAudio: (src) => {
          const a = new FakeAudio(src);
          audios.push(a);
          return a;
        },
        speech,
        pauseMs: 200,
      },
    );

    const turns: AudioTurn[] = [
      { speaker: 'A', voice: 'v', accent: 'AU', text: 'Audio missing', audioUrl: '/missing.mp3' },
      { speaker: 'B', voice: 'v', accent: 'CA', text: 'No url turn' },
    ];

    player.setRate(1.1);
    player.play(turns);

    // Fire both error and play rejection to ensure fallback runs exactly once.
    audios[0].triggerError();
    audios[0].triggerReject();
    expect(fallbacks).toEqual([0]);
    expect(speech.spoken).toHaveLength(1);
    expect(speech.spoken[0].lang).toBe('en-AU');
    expect(speech.spoken[0].rate).toBe(1.1);

    speech.spoken[0].onend?.();
    vi.advanceTimersByTime(200);
    expect(fallbacks).toEqual([0, 1]);
    expect(speech.spoken).toHaveLength(2);
    expect(speech.spoken[1].lang).toBe('en-CA');

    speech.spoken[1].onend?.();
    expect(completed).toBe(1);
    expect(player.isPlaying()).toBe(false);
  });

  it('aborts previous audio, clears timers, cancels TTS, and blocks stale callbacks on stop() or overlapping play() (Review Focus #4)', () => {
    const audios: FakeAudio[] = [];
    const speech = createFakeSpeech();
    const turnChanges: number[] = [];
    let completed = 0;

    const player = createAudioQueuePlayer(
      {
        onTurnChange: (i) => turnChanges.push(i),
        onComplete: () => {
          completed += 1;
        },
      },
      {
        createAudio: (src) => {
          const a = new FakeAudio(src);
          audios.push(a);
          return a;
        },
        speech,
        pauseMs: 350,
      },
    );

    const firstTurns: AudioTurn[] = [
      { speaker: 'A', voice: 'v', accent: 'US', text: 'Old 1', audioUrl: '/old1.mp3' },
      { speaker: 'B', voice: 'v', accent: 'US', text: 'Old 2', audioUrl: '/old2.mp3' },
    ];
    const secondTurns: AudioTurn[] = [
      { speaker: 'C', voice: 'v', accent: 'UK', text: 'New 1', audioUrl: '/new1.mp3' },
    ];

    player.play(firstTurns);
    const oldAudio = audios[0];
    // Start a brand new queue mid-playback.
    player.play(secondTurns);

    expect(oldAudio.pauseCalls).toBe(1);
    expect(speech.cancelCalls).toBeGreaterThanOrEqual(2);
    expect(turnChanges).toEqual([0, 0]);
    expect(audios[1].src).toBe('/new1.mp3');

    // Stale end/error/reject on old audio must be completely ignored.
    oldAudio.triggerEnd();
    oldAudio.triggerError();
    oldAudio.triggerReject();
    vi.advanceTimersByTime(1000);
    expect(completed).toBe(0);
    expect(audios).toHaveLength(2);
    expect(speech.spoken).toHaveLength(0);

    // Stop during inter-turn timer must prevent next turn and onComplete from firing.
    player.play(firstTurns);
    const thirdAudio = audios[2];
    thirdAudio.triggerEnd(); // schedules 350ms timer for turn 1
    player.stop();
    vi.advanceTimersByTime(1000);
    expect(player.isPlaying()).toBe(false);
    expect(audios).toHaveLength(3);
    expect(completed).toBe(0);
  });

  it('supports pause and resume cleanly both mid-audio and during inter-turn gap', () => {
    const audios: FakeAudio[] = [];
    const speech = createFakeSpeech();
    const player = createAudioQueuePlayer(undefined, {
      createAudio: (src) => {
        const a = new FakeAudio(src);
        audios.push(a);
        return a;
      },
      speech,
      pauseMs: 350,
    });

    const turns: AudioTurn[] = [
      { speaker: 'A', voice: 'v', accent: 'US', text: 'One', audioUrl: '/1.mp3' },
      { speaker: 'B', voice: 'v', accent: 'US', text: 'Two', audioUrl: '/2.mp3' },
    ];

    player.play(turns);
    player.pause();
    expect(player.isPlaying()).toBe(false);
    expect(audios[0].pauseCalls).toBe(1);

    player.resume();
    expect(player.isPlaying()).toBe(true);
    expect(audios[0].playCalls).toBe(2);

    // Finish turn 0, pause during gap, advance time, confirm turn 1 waits until resume.
    audios[0].triggerEnd();
    player.pause();
    vi.advanceTimersByTime(1000);
    expect(audios).toHaveLength(1);

    player.resume();
    expect(audios).toHaveLength(2);
    expect(audios[1].src).toBe('/2.mp3');
  });

  it('detaches TTS handlers before cancel on pause when speech.pause is unavailable so playback does not advance', () => {
    const spoken: FakeUtterance[] = [];
    let capturedOnEnd: (() => void) | null = null;
    let capturedOnError: (() => void) | null = null;
    const turnChanges: number[] = [];
    let completed = 0;

    const speechNoPause: SpeechLike = {
      createUtterance: (text: string) => new FakeUtterance(text),
      speak(utterance) {
        spoken.push(utterance as FakeUtterance);
      },
      cancel() {
        // Simulate mobile browser firing stale onend/onerror synchronously during cancel().
        capturedOnEnd?.();
        capturedOnError?.();
      },
    };

    const player = createAudioQueuePlayer(
      {
        onTurnChange: (i) => turnChanges.push(i),
        onComplete: () => {
          completed += 1;
        },
      },
      {
        speech: speechNoPause,
        pauseMs: 0,
      },
    );

    player.play([
      { speaker: 'A', voice: 'v', accent: 'US', text: 'First TTS turn' },
      { speaker: 'B', voice: 'v', accent: 'US', text: 'Second TTS turn' },
    ]);

    expect(spoken).toHaveLength(1);
    capturedOnEnd = spoken[0].onend;
    capturedOnError = spoken[0].onerror;

    player.pause();

    expect(spoken[0].onend).toBeNull();
    expect(spoken[0].onerror).toBeNull();
    expect(player.isPlaying()).toBe(false);
    expect(turnChanges).toEqual([0]);
    expect(completed).toBe(0);
    expect(spoken).toHaveLength(1);
  });

  it('detaches audio handlers before falling back to TTS when resume play() rejects', async () => {
    const audios: FakeAudio[] = [];
    const speech = createFakeSpeech();
    const fallbacks: number[] = [];

    const player = createAudioQueuePlayer(
      { onFallbackTts: (i) => fallbacks.push(i) },
      {
        createAudio: (src) => {
          const a = new FakeAudio(src);
          audios.push(a);
          return a;
        },
        speech,
        pauseMs: 0,
      },
    );

    player.play([
      { speaker: 'A', voice: 'v', accent: 'US', text: 'Turn 1', audioUrl: '/1.mp3' },
      { speaker: 'B', voice: 'v', accent: 'US', text: 'Turn 2', audioUrl: '/2.mp3' },
    ]);
    player.pause();
    player.resume();

    audios[0].triggerReject(new Error('interrupted'));
    await Promise.resolve();

    expect(audios[0].onended).toBeNull();
    expect(audios[0].onerror).toBeNull();
    expect(fallbacks).toEqual([0]);
    expect(speech.spoken).toHaveLength(1);
  });

  it('invokes onAutoplayBlocked instead of falling back to TTS on NotAllowedError', async () => {
    const audios: FakeAudio[] = [];
    const speech = createFakeSpeech();
    const blocked: number[] = [];
    const fallbacks: number[] = [];

    const player = createAudioQueuePlayer(
      {
        onAutoplayBlocked: (i) => blocked.push(i),
        onFallbackTts: (i) => fallbacks.push(i),
      },
      {
        createAudio: (src) => {
          const a = new FakeAudio(src);
          audios.push(a);
          return a;
        },
        speech,
      },
    );

    player.play([{ speaker: 'A', voice: 'v', accent: 'US', text: 'Autoplay line', audioUrl: '/q1.mp3' }]);

    const notAllowed = new Error('Autoplay blocked');
    notAllowed.name = 'NotAllowedError';
    audios[0].triggerReject(notAllowed);
    await Promise.resolve();

    expect(blocked).toEqual([0]);
    expect(fallbacks).toEqual([]);
    expect(speech.spoken).toHaveLength(0);
    expect(player.isPlaying()).toBe(false);
  });

  it('speakPhrase cancels previous speech and uses accent locale and clamped rate', () => {
    const speech = createFakeSpeech();
    vi.stubGlobal('speechSynthesis', speech);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);

    speakPhrase('comply with', 'UK', 1.4);
    expect(speech.cancelCalls).toBe(1);
    expect(speech.spoken).toHaveLength(1);
    expect(speech.spoken[0].text).toBe('comply with');
    expect(speech.spoken[0].lang).toBe('en-GB');
    expect(speech.spoken[0].rate).toBe(1.25);
  });
});
