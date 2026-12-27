import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { createAudioQueuePlayer, type AudioQueueController } from '../lib/audioPlayer';
import type { Accent, AudioTurn } from '../types/toeic';

export interface ListeningPlayerHandle {
  togglePlayPause: () => void;
}

export interface ListeningPlayerProps {
  turns: AudioTurn[];
  accent?: Accent;
  strictExam?: boolean;
  /** Automatically start playing audio when this screen mounts (e.g. authentic IIG CBT mode). */
  autoPlay?: boolean;
  /** Authentic IIG CBT strict single-pass mode: locks rate to 1.0x, hides pause/replay/speed, shows waveform & autoplay fallback. */
  iigStrict?: boolean;
  showTranscript: boolean;
  highlightQuestionIds?: string[];
  sessionKey: string;
  onPlaybackDone?: () => void;
  /** Optional external guard so strict 1-pass state persists across unmounts in the same exam. */
  strictCompleted?: boolean;
}

const SPEED_OPTIONS: readonly number[] = [0.85, 1.0, 1.15, 1.25];
const WAVE_DELAYS_MS: readonly number[] = [0, 160, 320, 120, 240];

function formatSpeed(rate: number): string {
  return `${rate === 1 ? '1.0' : rate}x`;
}

function getAccentLabel(turns: AudioTurn[], fallbackAccent?: Accent): string {
  const unique = Array.from(new Set(turns.map((t) => t.accent).filter(Boolean)));
  if (unique.length === 0) return fallbackAccent ?? 'US';
  if (unique.length === 1) return unique[0];
  return unique.join(' · ');
}

export const ListeningPlayer = forwardRef<ListeningPlayerHandle, ListeningPlayerProps>(
  function ListeningPlayer(
    {
      turns,
      accent,
      strictExam = false,
      autoPlay = false,
      iigStrict = false,
      showTranscript,
      highlightQuestionIds,
      sessionKey,
      onPlaybackDone,
      strictCompleted = false,
    },
    ref,
  ) {
  const effectiveStrict = strictExam || iigStrict;

  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [activeTurnIndex, setActiveTurnIndex] = useState<number>(-1);
  const [localCompleted, setLocalCompleted] = useState(false);
  const [rate, setRate] = useState<number>(1.0);
  const [usedTtsFallback, setUsedTtsFallback] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [blockedTurnIndex, setBlockedTurnIndex] = useState(0);
  const [showEvidence, setShowEvidence] = useState(true);

  const controllerRef = useRef<AudioQueueController | null>(null);
  const onPlaybackDoneRef = useRef<(() => void) | undefined>(onPlaybackDone);
  const strictCompletedKeysRef = useRef<Set<string>>(new Set());
  const sessionKeyRef = useRef(sessionKey);
  const effectiveStrictRef = useRef(effectiveStrict);
  const strictCompletedRef = useRef(strictCompleted);
  const rateRef = useRef(rate);
  const turnsRef = useRef(turns);

  turnsRef.current = turns;
  strictCompletedRef.current = strictCompleted;

  useEffect(() => {
    rateRef.current = rate;
    if (!iigStrict) {
      controllerRef.current?.setRate(rate);
    } else {
      controllerRef.current?.setRate(1.0);
    }
  }, [rate, iigStrict]);

  useEffect(() => {
    onPlaybackDoneRef.current = onPlaybackDone;
  }, [onPlaybackDone]);

  useEffect(() => {
    effectiveStrictRef.current = effectiveStrict;
  }, [effectiveStrict]);

  useEffect(() => {
    const controller = createAudioQueuePlayer({
      onTurnChange: (idx) => {
        setActiveTurnIndex(idx);
      },
      onStateChange: (playing) => {
        setIsPlaying(playing);
      },
      onComplete: () => {
        setIsPlaying(false);
        setIsPaused(false);
        setAutoplayBlocked(false);
        setBlockedTurnIndex(0);
        setLocalCompleted(true);
        if (effectiveStrictRef.current) {
          strictCompletedKeysRef.current.add(sessionKeyRef.current);
        }
        onPlaybackDoneRef.current?.();
      },
      onFallbackTts: () => {
        setUsedTtsFallback(true);
      },
      onAutoplayBlocked: (turnIdx) => {
        setBlockedTurnIndex(turnIdx);
        setIsPlaying(false);
        setIsPaused(false);
        setAutoplayBlocked(true);
      },
    });
    controllerRef.current = controller;

    return () => {
      controller.stop();
      controllerRef.current = null;
    };
  }, []);

  // Always halt active audio and reset playback UI when navigating to a new item/group.
  // In IIG autoPlay mode, immediately launch single-pass playback at 1.0x speed.
  useEffect(() => {
    sessionKeyRef.current = sessionKey;
    const controller = controllerRef.current;
    controller?.stop();
    setIsPlaying(false);
    setIsPaused(false);
    setActiveTurnIndex(-1);
    setUsedTtsFallback(false);
    setAutoplayBlocked(false);
    setBlockedTurnIndex(0);

    const alreadyDone =
      strictCompletedRef.current || strictCompletedKeysRef.current.has(sessionKey);
    setLocalCompleted(alreadyDone);

    const targetRate = iigStrict ? 1.0 : rateRef.current;
    controller?.setRate(targetRate);

    if (autoPlay && !alreadyDone && turnsRef.current.length > 0 && controller) {
      controller.play(turnsRef.current, 0);
    }
  }, [sessionKey, autoPlay, iigStrict]);

  const hasCompleted =
    localCompleted || strictCompleted || strictCompletedKeysRef.current.has(sessionKey);
  const isLocked = effectiveStrict && hasCompleted;
  const hasTurns = turns.length > 0;
  const accentLabel = useMemo(() => getAccentLabel(turns, accent), [turns, accent]);

  const highlightIdSet = useMemo(
    () => new Set(highlightQuestionIds ?? []),
    [highlightQuestionIds],
  );

  const hasEvidenceTurns = useMemo(
    () =>
      turns.some((turn) =>
        (turn.evidenceFor ?? []).some((qid) => highlightIdSet.has(qid)),
      ),
    [turns, highlightIdSet],
  );

  const handleStartIigAudio = () => {
    const controller = controllerRef.current;
    if (!controller || !hasTurns || isLocked) return;
    const startIdx = autoplayBlocked
      ? Math.min(blockedTurnIndex, Math.max(0, turns.length - 1))
      : 0;
    setAutoplayBlocked(false);
    setBlockedTurnIndex(0);
    setLocalCompleted(false);
    setUsedTtsFallback(false);
    setIsPaused(false);
    controller.setRate(1.0);
    controller.play(turns, startIdx);
  };

  const handlePlayPause = () => {
    const controller = controllerRef.current;
    if (!controller || !hasTurns || isLocked) return;

    if (isPlaying) {
      controller.pause();
      setIsPaused(true);
      return;
    }

    if (isPaused) {
      controller.setRate(rate);
      controller.resume();
      setIsPaused(false);
      return;
    }

    setAutoplayBlocked(false);
    setLocalCompleted(false);
    setUsedTtsFallback(false);
    controller.setRate(rate);
    controller.play(turns, 0);
  };

  useImperativeHandle(ref, () => ({
    togglePlayPause() {
      if (iigStrict) return;
      handlePlayPause();
    },
  }));

  const handleReplay = () => {
    const controller = controllerRef.current;
    if (!controller || !hasTurns || effectiveStrict) return;
    setAutoplayBlocked(false);
    setLocalCompleted(false);
    setIsPaused(false);
    setUsedTtsFallback(false);
    controller.setRate(rate);
    controller.play(turns, 0);
  };

  const handleTurnClick = (index: number) => {
    const controller = controllerRef.current;
    if (!controller || !hasTurns || isLocked) return;
    setAutoplayBlocked(false);
    setLocalCompleted(false);
    setIsPaused(false);
    setUsedTtsFallback(false);
    controller.setRate(iigStrict ? 1.0 : rate);
    controller.play(turns, index);
  };

  const progressPct = useMemo(() => {
    if (!hasTurns) return 0;
    if (hasCompleted && !isPlaying && !isPaused) return 100;
    if (activeTurnIndex < 0) return 0;
    return Math.round(((activeTurnIndex + 1) / turns.length) * 100);
  }, [hasTurns, hasCompleted, isPlaying, isPaused, activeTurnIndex, turns.length]);

  const statusText = !hasTurns
    ? 'Không có audio cho mục này'
    : isLocked
      ? iigStrict
        ? 'Đã phát xong 1 lượt duy nhất'
        : 'Đã hoàn tất 1 lượt nghe'
      : isPlaying
        ? `Lượt ${Math.max(1, activeTurnIndex + 1)} / ${turns.length}`
        : isPaused
          ? `Tạm dừng · Lượt ${Math.max(1, activeTurnIndex + 1)} / ${turns.length}`
          : autoplayBlocked
            ? 'Trình duyệt đang chặn tự phát'
            : hasCompleted
              ? `Đã nghe xong (${turns.length} lượt)`
              : `Sẵn sàng · ${turns.length} lượt`;

  // ==================== AUTHENTIC IIG STRICT SINGLE-PASS PLAYER ====================
  if (iigStrict) {
    return (
      <section
        aria-label="Trình phát audio phòng thi IIG CBT"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden"
      >
        <div className="p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-soft)] px-2.5 py-1 font-score text-[11.5px] font-semibold text-[var(--accent)]">
                <Volume2 className="h-3.5 w-3.5" strokeWidth={2} />
                {accentLabel} · 1.0x
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--warn-text)]">
                <ShieldAlert className="h-3.5 w-3.5" strokeWidth={2} />
                Chế độ IIG CBT: phát 1 lượt duy nhất
              </span>
            </div>
            <span className="font-score text-[12px] font-medium text-[var(--muted)]">
              {statusText}
            </span>
          </div>

          {!hasTurns ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-[13px] text-[var(--muted)]">
              Mục này không có dữ liệu audio. Hãy chọn đáp án rồi chuyển tiếp.
            </div>
          ) : isPlaying ? (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-3"
            >
              <div
                aria-hidden="true"
                className="flex h-5 items-end gap-[3px] shrink-0"
              >
                {WAVE_DELAYS_MS.map((delayMs, i) => (
                  <span
                    key={i}
                    className="iig-wave-bar w-[3.5px] h-5 rounded-full bg-[var(--accent)]"
                    style={{ animationDelay: `${delayMs}ms` }}
                  />
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-bold text-[var(--accent)]">
                  Đang phát audio chuẩn IIG (1 lượt duy nhất)...
                </div>
                <div className="text-[12px] text-[var(--muted)]">
                  Không thể tạm dừng, tua lại hoặc chỉnh tốc độ trong phần Listening.
                </div>
              </div>
            </div>
          ) : isLocked ? (
            <div className="flex items-center gap-2.5 rounded-lg border border-[var(--ok-border)] bg-[var(--ok-bg)] px-4 py-3 text-[13px] font-semibold text-[var(--ok-text)]">
              <CheckCircle2 className="h-4.5 w-4.5 shrink-0" strokeWidth={2.2} />
              <span>Đã hoàn thành lượt phát duy nhất cho câu này.</span>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleStartIigAudio}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-[var(--accent)] px-5 py-3.5 text-[14.5px] font-bold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <Play className="h-4.5 w-4.5 fill-current" />
                Bấm để bắt đầu phát audio
              </button>
              {autoplayBlocked && (
                <p className="text-center text-[12px] text-[var(--warn-text)]">
                  Trình duyệt chặn tự động phát âm thanh — bấm nút trên để nghe lượt duy nhất.
                </p>
              )}
            </div>
          )}

          {/* Subtle progress bar */}
          <div
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Tiến độ lượt nghe"
            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]"
          >
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {usedTtsFallback && (
            <p className="text-[11.5px] text-[var(--muted)]">
              Lưu ý: không tìm thấy tệp MP3 cục bộ, đang dùng giọng đọc trình duyệt (TTS).
            </p>
          )}
        </div>
      </section>
    );
  }

  // ==================== STANDARD / STUDY4 / REVIEW PLAYER ====================
  return (
    <section
      aria-label="Trình phát audio luyện nghe"
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden"
    >
      <div className="p-4 sm:p-5 space-y-3.5">
        {/* Top row: badges + status */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-soft)] px-2.5 py-1 font-score text-[11.5px] font-semibold text-[var(--accent)]">
              <Volume2 className="h-3.5 w-3.5" strokeWidth={2} />
              {accentLabel}
            </span>
            {strictExam && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--warn-text)]">
                <ShieldAlert className="h-3.5 w-3.5" strokeWidth={2} />
                Chế độ phòng thi: nghe 1 lượt
              </span>
            )}
          </div>
          <span className="font-score text-[12px] font-medium text-[var(--muted)]">
            {statusText}
          </span>
        </div>

        {/* Transport & speed controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePlayPause}
              disabled={!hasTurns || isLocked}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-4 w-4 fill-current" />
                  Tạm dừng
                </>
              ) : isPaused ? (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Nghe tiếp
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  {isLocked ? 'Đã nghe xong' : 'Phát audio'}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleReplay}
              disabled={!hasTurns || strictExam}
              title={
                strictExam
                  ? 'Chế độ phòng thi chỉ cho phép nghe 1 lượt'
                  : 'Nghe lại từ đầu'
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
              Nghe lại
            </button>
          </div>

          {/* Speed pills */}
          <div
            role="group"
            aria-label="Tốc độ phát audio"
            className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5"
          >
            {SPEED_OPTIONS.map((opt) => {
              const active = rate === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setRate(opt)}
                  aria-pressed={active}
                  className={`rounded-md px-2.5 py-1 font-score text-[11.5px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {formatSpeed(opt)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Subtle progress bar */}
        <div
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Tiến độ lượt nghe"
          className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]"
        >
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {usedTtsFallback && (
          <p className="text-[11.5px] text-[var(--muted)]">
            Lưu ý: không tìm thấy tệp MP3 cục bộ, đang dùng giọng đọc trình duyệt (TTS).
          </p>
        )}
      </div>

      {/* Synchronized interactive transcript */}
      {showTranscript && hasTurns && (
        <div className="border-t border-[var(--border)] bg-[var(--bg)]/60">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5 sm:px-5">
            <div className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink)]">
              <FileText className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
              Lời thoại (nhấn từng lượt để nghe lại)
            </div>

            {hasEvidenceTurns && (
              <button
                type="button"
                onClick={() => setShowEvidence((v) => !v)}
                aria-pressed={showEvidence}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer ${
                  showEvidence
                    ? 'border-[var(--accent)] bg-[var(--highlight)] text-[var(--ink)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Sparkles className="h-3 w-3" strokeWidth={2} />
                Hiện bằng chứng Paraphrase
              </button>
            )}
          </div>

          <ul className="divide-y divide-[var(--border)]">
            {turns.map((turn, idx) => {
              const isActiveTurn = activeTurnIndex === idx && (isPlaying || isPaused);
              const matchedEvidence = (turn.evidenceFor ?? []).filter((qid) =>
                highlightIdSet.has(qid),
              );
              const isEvidenceHighlighted = showEvidence && matchedEvidence.length > 0;

              return (
                <li key={`${sessionKey}-turn-${idx}`}>
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => handleTurnClick(idx)}
                    style={
                      isEvidenceHighlighted
                        ? { backgroundColor: 'var(--highlight)' }
                        : undefined
                    }
                    className={`group flex w-full items-start gap-3 px-4 py-3 text-left transition-colors sm:px-5 ${
                      isLocked ? 'cursor-default' : 'cursor-pointer hover:bg-[var(--surface-subtle)]'
                    } ${
                      isActiveTurn
                        ? 'border-l-[3px] border-l-[var(--accent)] bg-[var(--accent-soft)]'
                        : isEvidenceHighlighted
                          ? 'border-l-[3px] border-l-[var(--accent)]'
                          : 'border-l-[3px] border-l-transparent'
                    }`}
                  >
                    <div className="w-[82px] shrink-0 pt-0.5">
                      <div className="truncate text-[12px] font-bold text-[var(--ink)]">
                        {turn.speaker}
                      </div>
                      <div className="font-score text-[10.5px] text-[var(--muted)]">
                        {turn.accent} · #{idx + 1}
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="study-text-sm text-[var(--ink)]">{turn.text}</p>
                      {isEvidenceHighlighted && (
                        <span className="inline-flex items-center gap-1 rounded bg-[var(--surface)]/80 px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--ink)] border border-[var(--border)]">
                          <Sparkles className="h-2.5 w-2.5 text-[var(--accent)]" strokeWidth={2} />
                          Bằng chứng đáp án ({matchedEvidence.length} câu)
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
});
