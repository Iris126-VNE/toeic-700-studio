import { useEffect, useMemo, useRef, useState } from 'react';
import {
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

export interface ListeningPlayerProps {
  turns: AudioTurn[];
  accent?: Accent;
  strictExam?: boolean;
  showTranscript: boolean;
  highlightQuestionIds?: string[];
  sessionKey: string;
  onPlaybackDone?: () => void;
  /** Optional external guard so strict 1-pass state persists across unmounts in the same exam. */
  strictCompleted?: boolean;
}

const SPEED_OPTIONS: readonly number[] = [0.85, 1.0, 1.15, 1.25];

function formatSpeed(rate: number): string {
  return `${rate === 1 ? '1.0' : rate}x`;
}

function getAccentLabel(turns: AudioTurn[], fallbackAccent?: Accent): string {
  const unique = Array.from(new Set(turns.map((t) => t.accent).filter(Boolean)));
  if (unique.length === 0) return fallbackAccent ?? 'US';
  if (unique.length === 1) return unique[0];
  return unique.join(' · ');
}

export function ListeningPlayer({
  turns,
  accent,
  strictExam = false,
  showTranscript,
  highlightQuestionIds,
  sessionKey,
  onPlaybackDone,
  strictCompleted = false,
}: ListeningPlayerProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [activeTurnIndex, setActiveTurnIndex] = useState<number>(-1);
  const [localCompleted, setLocalCompleted] = useState(false);
  const [rate, setRate] = useState<number>(1.0);
  const [usedTtsFallback, setUsedTtsFallback] = useState(false);
  const [showEvidence, setShowEvidence] = useState(true);

  const controllerRef = useRef<AudioQueueController | null>(null);
  const onPlaybackDoneRef = useRef<(() => void) | undefined>(onPlaybackDone);
  const strictCompletedKeysRef = useRef<Set<string>>(new Set());
  const sessionKeyRef = useRef(sessionKey);
  const strictExamRef = useRef(strictExam);
  const rateRef = useRef(rate);

  useEffect(() => {
    rateRef.current = rate;
    controllerRef.current?.setRate(rate);
  }, [rate]);

  useEffect(() => {
    onPlaybackDoneRef.current = onPlaybackDone;
  }, [onPlaybackDone]);

  useEffect(() => {
    strictExamRef.current = strictExam;
  }, [strictExam]);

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
        setLocalCompleted(true);
        if (strictExamRef.current) {
          strictCompletedKeysRef.current.add(sessionKeyRef.current);
        }
        onPlaybackDoneRef.current?.();
      },
      onFallbackTts: () => {
        setUsedTtsFallback(true);
      },
    });
    controllerRef.current = controller;

    return () => {
      controller.stop();
      controllerRef.current = null;
    };
  }, []);

  // Always halt active audio and reset playback UI when navigating to a new item/group.
  useEffect(() => {
    sessionKeyRef.current = sessionKey;
    controllerRef.current?.stop();
    setIsPlaying(false);
    setIsPaused(false);
    setActiveTurnIndex(-1);
    setUsedTtsFallback(false);
    setLocalCompleted(strictCompletedKeysRef.current.has(sessionKey));
    controllerRef.current?.setRate(rateRef.current);
  }, [sessionKey]);

  const hasCompleted =
    localCompleted || strictCompleted || strictCompletedKeysRef.current.has(sessionKey);
  const isLocked = strictExam && hasCompleted;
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

    setLocalCompleted(false);
    setUsedTtsFallback(false);
    controller.setRate(rate);
    controller.play(turns, 0);
  };

  const handleReplay = () => {
    const controller = controllerRef.current;
    if (!controller || !hasTurns || strictExam) return;
    setLocalCompleted(false);
    setIsPaused(false);
    setUsedTtsFallback(false);
    controller.setRate(rate);
    controller.play(turns, 0);
  };

  const handleTurnClick = (index: number) => {
    const controller = controllerRef.current;
    if (!controller || !hasTurns || isLocked) return;
    setLocalCompleted(false);
    setIsPaused(false);
    setUsedTtsFallback(false);
    controller.setRate(rate);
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
      ? 'Đã hoàn tất 1 lượt nghe'
      : isPlaying
        ? `Lượt ${Math.max(1, activeTurnIndex + 1)} / ${turns.length}`
        : isPaused
          ? `Tạm dừng · Lượt ${Math.max(1, activeTurnIndex + 1)} / ${turns.length}`
          : hasCompleted
            ? `Đã nghe xong (${turns.length} lượt)`
            : `Sẵn sàng · ${turns.length} lượt`;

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
}
