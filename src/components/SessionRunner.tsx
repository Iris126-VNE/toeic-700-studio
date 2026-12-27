import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flag,
  Gauge,
  Grid2x2,
  Home,
  Image as ImageIcon,
  RotateCcw,
  Send,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PART_TARGET_ACCURACY } from '../data/scoreTable';
import { resolveAssetUrl } from '../lib/assetUrl';
import { rawToScaledListening, rawToScaledReading } from '../lib/scoring';
import type {
  AttemptAnswer,
  AttemptRecord,
  AudioTurn,
  BuiltSession,
  ChoiceKey,
  PartNumber,
  Question,
  QuestionGroup,
  TrapType,
} from '../types/toeic';
import { GraphicRenderer } from './GraphicRenderer';
import { ListeningPlayer } from './ListeningPlayer';
import { PassageReader } from './PassageReader';

export interface SessionRunnerProps {
  session: BuiltSession;
}

type RunnerPhase = 'active' | 'report' | 'review';

type SessionScreen = {
  key: string;
  part: PartNumber;
  group?: QuestionGroup;
  questions: Question[];
};

const FONT_SIZES: readonly (15 | 17 | 19)[] = [15, 17, 19];

const PART_SHORT_NAMES: Record<PartNumber, string> = {
  1: 'Mô tả tranh',
  2: 'Hỏi – Đáp',
  3: 'Hội thoại ngắn',
  4: 'Bài nói ngắn',
  5: 'Hoàn thành câu',
  6: 'Hoàn thành đoạn văn',
  7: 'Đọc hiểu',
};

const TRAP_LABELS_VI: Record<TrapType, string> = {
  'active-vs-passive': 'Chủ động – Bị động',
  'object-mismatch': 'Lệch tân ngữ / đồ vật',
  'indirect-answer': 'Trả lời gián tiếp',
  'wh-trap': 'Bẫy từ để hỏi (WH)',
  'word-repeat': 'Lặp từ / gần âm',
  paraphrase: 'Paraphrase',
  'graphic-link': 'Liên kết bảng / hình',
  'speaker-intent': 'Ý định người nói',
  'three-speaker': 'Hội thoại 3 người',
  collocation: 'Collocation',
  'word-family': 'Từ loại (Word family)',
  'grammar-tense': 'Thì & thể động từ',
  'connector-prep': 'Liên từ & giới từ',
  'sentence-insertion': 'Chèn câu',
  cohesion: 'Liên kết mạch lạc',
  'chat-chain': 'Chuỗi tin nhắn',
  'cross-inference': 'Suy luận chéo',
  'not-exception': 'Câu NOT / EXCEPT',
  'detail-scan': 'Quét chi tiết',
};

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

function formatDurationHuman(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) return `${hrs}g ${mins}p`;
  if (mins > 0) return `${mins}p ${secs}s`;
  return `${secs}s`;
}

/** Safely formats inline backtick spans inside Vietnamese explanations without HTML injection. */
function renderExplanationText(text: string): ReactNode {
  const segments = text.split(/(`[^`]+`)/g);
  if (segments.length === 1) return text;
  return segments.map((seg, idx) => {
    if (seg.startsWith('`') && seg.endsWith('`') && seg.length > 2) {
      return (
        <code
          key={idx}
          className="mx-0.5 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-score text-[0.88em] font-semibold text-[var(--accent)]"
        >
          {seg.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{seg}</span>;
  });
}

function buildScreens(session: BuiltSession): SessionScreen[] {
  const screens: SessionScreen[] = [];
  const screenByGroupId = new Map<string, SessionScreen>();

  for (const q of session.questions) {
    const group = q.groupId ? session.groupsById[q.groupId] : undefined;
    if (group) {
      const existing = screenByGroupId.get(group.id);
      if (existing) {
        existing.questions.push(q);
      } else {
        const next: SessionScreen = {
          key: group.id,
          part: group.part,
          group,
          questions: [q],
        };
        screenByGroupId.set(group.id, next);
        screens.push(next);
      }
    } else {
      screens.push({
        key: q.id,
        part: q.part,
        questions: [q],
      });
    }
  }

  return screens;
}

function buildWrongRetrySession(
  sourceSession: BuiltSession,
  wrongQuestions: Question[],
): BuiltSession {
  const groupsById: Record<string, QuestionGroup> = {};
  for (const q of wrongQuestions) {
    if (q.groupId && sourceSession.groupsById[q.groupId]) {
      groupsById[q.groupId] = sourceSession.groupsById[q.groupId];
    }
  }
  return {
    id: `retry-${Date.now()}`,
    title: `Ôn câu sai: ${sourceSession.title}`,
    mode: 'mistake-drill',
    source: sourceSession.source,
    packId: sourceSession.packId,
    timeLimitSeconds: null,
    strictListening: false,
    immediateFeedback: true,
    questions: wrongQuestions,
    groupsById,
  };
}

function resolveQuestionAudioTurns(q: Question): AudioTurn[] {
  if (q.audioTurns && q.audioTurns.length > 0) {
    return q.audioTurns;
  }
  const accent = q.accent ?? 'US';
  const turns: AudioTurn[] = [];
  if (q.prompt.trim()) {
    turns.push({
      speaker: q.part === 2 ? 'Speaker 1' : 'Narrator',
      voice: 'default',
      accent,
      text: q.prompt.trim(),
    });
  }
  for (const choice of q.choices) {
    turns.push({
      speaker: q.part === 2 ? 'Speaker 2' : 'Narrator',
      voice: 'default',
      accent,
      text: `(${choice.key}) ${choice.text}`,
    });
  }
  return turns;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export function SessionRunner({ session }: SessionRunnerProps) {
  const { state, setFontSize, recordAttempt, startSession, exitSession } = useApp();

  const screens = useMemo(() => buildScreens(session), [session]);

  const { questionNumberById, screenIndexByQuestionId } = useMemo(() => {
    const qNum: Record<string, number> = {};
    const sIdxMap: Record<string, number> = {};
    let counter = 1;
    screens.forEach((scr, sIdx) => {
      for (const q of scr.questions) {
        qNum[q.id] = counter;
        sIdxMap[q.id] = sIdx;
        counter += 1;
      }
    });
    return { questionNumberById: qNum, screenIndexByQuestionId: sIdxMap };
  }, [screens]);

  const [phase, setPhase] = useState<RunnerPhase>('active');
  const [screenIdx, setScreenIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, ChoiceKey>>({});
  const [flagged, setFlagged] = useState<Set<string>>(() => new Set());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(
    session.timeLimitSeconds,
  );
  const [activeScreenSeconds, setActiveScreenSeconds] = useState(0);
  const [choiceTextVisibleByQ, setChoiceTextVisibleByQ] = useState<
    Record<string, boolean>
  >({});
  const [strictPlayedKeys, setStrictPlayedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [submittedAttempt, setSubmittedAttempt] = useState<AttemptRecord | null>(
    null,
  );

  const submittedRef = useRef(false);
  const totalElapsedRef = useRef(0);
  const elapsedByScreenRef = useRef<Record<string, number>>({});
  const answersRef = useRef(answers);
  const screenRef = useRef(screens[screenIdx]);
  const phaseRef = useRef(phase);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    screenRef.current = screens[screenIdx];
  }, [screens, screenIdx]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // Reset all state cleanly if session prop changes without remounting.
  useEffect(() => {
    submittedRef.current = false;
    totalElapsedRef.current = 0;
    elapsedByScreenRef.current = {};
    setPhase('active');
    setScreenIdx(0);
    setAnswers({});
    setFlagged(new Set());
    setPaletteOpen(false);
    setConfirmExitOpen(false);
    setConfirmSubmitOpen(false);
    setRemainingSeconds(session.timeLimitSeconds);
    setActiveScreenSeconds(0);
    setChoiceTextVisibleByQ({});
    setStrictPlayedKeys(new Set());
    setBrokenImages({});
    setSubmittedAttempt(null);
  }, [session.id, session.timeLimitSeconds]);

  const currentScreen = screens[screenIdx];

  // Sync displayed Part 5 timer immediately when switching screens.
  useEffect(() => {
    if (!currentScreen) return;
    setActiveScreenSeconds(elapsedByScreenRef.current[currentScreen.key] ?? 0);
  }, [currentScreen]);

  const handleSubmit = useCallback(() => {
    if (submittedRef.current || phaseRef.current !== 'active') return;
    submittedRef.current = true;

    const currentAnswers = answersRef.current;
    const screenElapsedMap = elapsedByScreenRef.current;
    const screenByQ = new Map<string, SessionScreen>();
    for (const scr of screens) {
      for (const q of scr.questions) {
        screenByQ.set(q.id, scr);
      }
    }

    const attemptAnswers: AttemptAnswer[] = session.questions.map((q) => {
      const selected = currentAnswers[q.id] ?? null;
      const scr = screenByQ.get(q.id);
      const rawSec = scr ? (screenElapsedMap[scr.key] ?? 0) : 0;
      const perQSec = scr
        ? Math.round((rawSec / Math.max(1, scr.questions.length)) * 10) / 10
        : 0;

      return {
        questionId: q.id,
        part: q.part,
        trapType: q.trapType,
        selected,
        correct: selected === q.answer,
        secondsSpent: perQSec,
        source: session.source,
        packId: session.packId,
      };
    });

    let lTotal = 0;
    let lCorrect = 0;
    let rTotal = 0;
    let rCorrect = 0;
    for (const ans of attemptAnswers) {
      if (ans.part <= 4) {
        lTotal += 1;
        if (ans.correct) lCorrect += 1;
      } else {
        rTotal += 1;
        if (ans.correct) rCorrect += 1;
      }
    }

    const scaledListening =
      lTotal > 0 ? rawToScaledListening(lCorrect, lTotal) : undefined;
    const scaledReading =
      rTotal > 0 ? rawToScaledReading(rCorrect, rTotal) : undefined;
    const scaledTotal =
      scaledListening !== undefined && scaledReading !== undefined
        ? scaledListening + scaledReading
        : undefined;

    const attempt: AttemptRecord = {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
      mode: session.mode,
      title: session.title,
      source: session.source,
      packId: session.packId,
      durationSeconds: Math.max(1, totalElapsedRef.current),
      answers: attemptAnswers,
      scaledListening,
      scaledReading,
      scaledTotal,
    };

    recordAttempt(attempt, session.roadmapDay);
    setSubmittedAttempt(attempt);
    setPaletteOpen(false);
    setConfirmExitOpen(false);
    setConfirmSubmitOpen(false);
    setPhase('report');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [recordAttempt, screens, session]);

  const handleSubmitRef = useRef(handleSubmit);
  useEffect(() => {
    handleSubmitRef.current = handleSubmit;
  }, [handleSubmit]);

  // Unified 1-second active timer (tracks per-screen speed AND exam countdown).
  useEffect(() => {
    if (phase !== 'active' || screens.length === 0) return;

    const intervalId = window.setInterval(() => {
      totalElapsedRef.current += 1;

      const scr = screenRef.current;
      if (scr) {
        const allAnswered = scr.questions.every((q) =>
          Boolean(answersRef.current[q.id]),
        );
        // In immediate-feedback practice, freeze timing once answered so reading explanations stays fair.
        const shouldCountScreen = !(session.immediateFeedback && allAnswered);
        if (shouldCountScreen) {
          const nextSec = (elapsedByScreenRef.current[scr.key] ?? 0) + 1;
          elapsedByScreenRef.current[scr.key] = nextSec;
          setActiveScreenSeconds(nextSec);
        }
      }

      if (session.timeLimitSeconds !== null) {
        setRemainingSeconds((prev) => {
          if (prev === null) return null;
          if (prev <= 1) {
            window.setTimeout(() => handleSubmitRef.current(), 0);
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [phase, screens.length, session.immediateFeedback, session.timeLimitSeconds]);

  const answeredCount = useMemo(
    () => session.questions.filter((q) => Boolean(answers[q.id])).length,
    [session.questions, answers],
  );

  const selectChoice = useCallback(
    (q: Question, choiceKey: ChoiceKey) => {
      if (phase !== 'active') return;
      if (!q.choices.some((c) => c.key === choiceKey)) return;
      if (session.immediateFeedback && answers[q.id]) return;

      setAnswers((prev) => ({
        ...prev,
        [q.id]: choiceKey,
      }));
      if (session.immediateFeedback && (q.part === 1 || q.part === 2)) {
        setChoiceTextVisibleByQ((prev) =>
          prev[q.id] === undefined ? { ...prev, [q.id]: true } : prev,
        );
      }
    },
    [phase, session.immediateFeedback, answers],
  );

  const toggleFlagForScreen = useCallback(() => {
    const scr = screenRef.current;
    if (!scr) return;
    setFlagged((prev) => {
      const next = new Set(prev);
      const anyUnflagged = scr.questions.some((q) => !next.has(q.id));
      for (const q of scr.questions) {
        if (anyUnflagged) {
          next.add(q.id);
        } else {
          next.delete(q.id);
        }
      }
      return next;
    });
  }, []);

  const toggleFlagQuestion = useCallback((questionId: string) => {
    setFlagged((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) {
        next.delete(questionId);
      } else {
        next.add(questionId);
      }
      return next;
    });
  }, []);

  const goToScreen = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(screens.length - 1, nextIdx));
      setScreenIdx(clamped);
      setPaletteOpen(false);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [screens.length],
  );

  const requestExit = useCallback(() => {
    if (
      phase === 'active' &&
      screens.length > 0 &&
      (answeredCount > 0 || (session.timeLimitSeconds !== null && !session.immediateFeedback))
    ) {
      setConfirmExitOpen(true);
      return;
    }
    exitSession();
  }, [phase, screens.length, answeredCount, session.timeLimitSeconds, session.immediateFeedback, exitSession]);

  const requestSubmit = useCallback(() => {
    if (submittedRef.current || phaseRef.current !== 'active') return;
    const unanswered = session.questions.length - answeredCount;
    const isTimedExam = session.timeLimitSeconds !== null && !session.immediateFeedback;
    if (unanswered > 0 || isTimedExam) {
      setConfirmSubmitOpen(true);
      return;
    }
    handleSubmit();
  }, [
    answeredCount,
    handleSubmit,
    session.immediateFeedback,
    session.questions.length,
    session.timeLimitSeconds,
  ]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (confirmSubmitOpen) {
          setConfirmSubmitOpen(false);
        } else if (confirmExitOpen) {
          setConfirmExitOpen(false);
        } else if (paletteOpen) {
          setPaletteOpen(false);
        }
        return;
      }

      if (phase === 'report' || confirmExitOpen || confirmSubmitOpen) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;

      const key = event.key;
      const lower = key.toLowerCase();

      if (key === 'ArrowRight' || lower === 'n') {
        event.preventDefault();
        goToScreen(screenIdx + 1);
        return;
      }
      if (key === 'ArrowLeft' || lower === 'p') {
        event.preventDefault();
        goToScreen(screenIdx - 1);
        return;
      }
      if (lower === 'f') {
        event.preventDefault();
        toggleFlagForScreen();
        return;
      }

      if (phase === 'active' && currentScreen && currentScreen.questions.length === 1) {
        const keyMap: Record<string, ChoiceKey> = {
          a: 'A',
          '1': 'A',
          b: 'B',
          '2': 'B',
          c: 'C',
          '3': 'C',
          d: 'D',
          '4': 'D',
        };
        const mapped = keyMap[lower];
        if (mapped) {
          event.preventDefault();
          selectChoice(currentScreen.questions[0], mapped);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    confirmExitOpen,
    confirmSubmitOpen,
    paletteOpen,
    phase,
    screenIdx,
    currentScreen,
    goToScreen,
    toggleFlagForScreen,
    selectChoice,
  ]);

  const cycleFontSize = (delta: -1 | 1) => {
    const idx = FONT_SIZES.indexOf(state.fontSize);
    const nextIdx = Math.max(0, Math.min(FONT_SIZES.length - 1, idx + delta));
    setFontSize(FONT_SIZES[nextIdx]);
  };

  // Report statistics memoized cleanly
  const reportStats = useMemo(() => {
    if (!submittedAttempt) return null;
    const total = submittedAttempt.answers.length;
    const correct = submittedAttempt.answers.filter((a) => a.correct).length;
    const accuracyPct = total > 0 ? Math.round((correct / total) * 100) : 0;

    const partOrder: PartNumber[] = [1, 2, 3, 4, 5, 6, 7];
    const partBreakdown = partOrder
      .map((part) => {
        const items = submittedAttempt.answers.filter((a) => a.part === part);
        if (items.length === 0) return null;
        const pCorrect = items.filter((a) => a.correct).length;
        const pTotal = items.length;
        const pPct = Math.round((pCorrect / pTotal) * 100);
        const avgSec =
          Math.round(
            (items.reduce((s, a) => s + a.secondsSpent, 0) / pTotal) * 10,
          ) / 10;
        return {
          part,
          correct: pCorrect,
          total: pTotal,
          accuracyPct: pPct,
          targetPct: PART_TARGET_ACCURACY[part],
          avgSec,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const trapMap = new Map<TrapType, { total: number; wrong: number }>();
    for (const ans of submittedAttempt.answers) {
      const prev = trapMap.get(ans.trapType) ?? { total: 0, wrong: 0 };
      prev.total += 1;
      if (!ans.correct) prev.wrong += 1;
      trapMap.set(ans.trapType, prev);
    }
    const weakestTraps = Array.from(trapMap.entries())
      .filter(([, stat]) => stat.wrong > 0)
      .map(([trapType, stat]) => ({
        trapType,
        ...stat,
        accuracyPct: Math.round(((stat.total - stat.wrong) / stat.total) * 100),
      }))
      .sort((a, b) => b.wrong - a.wrong || a.accuracyPct - b.accuracyPct)
      .slice(0, 5);

    const wrongIdSet = new Set(
      submittedAttempt.answers.filter((a) => !a.correct).map((a) => a.questionId),
    );
    const wrongQuestions = session.questions.filter((q) => wrongIdSet.has(q.id));

    const p5Stat = partBreakdown.find((p) => p.part === 5) ?? null;
    const p7Stat = partBreakdown.find((p) => p.part === 7) ?? null;

    return {
      total,
      correct,
      accuracyPct,
      partBreakdown,
      weakestTraps,
      wrongQuestions,
      p5Stat,
      p7Stat,
    };
  }, [submittedAttempt, session.questions]);

  // Empty session fallback
  if (screens.length === 0) {
    return (
      <div className="mx-auto flex min-h-screen max-w-[680px] flex-col justify-center px-6 py-12">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center">
          <AlertTriangle className="mx-auto h-9 w-9 text-[var(--warn-text)]" strokeWidth={1.8} />
          <h1 className="mt-4 text-[20px] font-bold text-[var(--ink)]">
            Không có câu hỏi phù hợp
          </h1>
          <p className="mt-2 text-[14px] text-[var(--muted)]">
            Bộ lọc hiện tại không tìm thấy câu hỏi nào. Hãy quay lại và chọn bộ lọc khác.
          </p>
          <button
            type="button"
            onClick={exitSession}
            className="mt-6 inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-[14px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2} />
            Quay lại
          </button>
        </div>
      </div>
    );
  }

  // ==================== POST-SESSION 990 REPORT ====================
  if (phase === 'report' && submittedAttempt && reportStats) {
    const hasBothSections =
      submittedAttempt.scaledListening !== undefined &&
      submittedAttempt.scaledReading !== undefined &&
      submittedAttempt.scaledTotal !== undefined;

    return (
      <div className="min-h-screen bg-[var(--bg)] pb-14">
        <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto flex h-14 max-w-[1080px] items-center justify-between gap-3 px-4 sm:px-6">
            <div className="min-w-0">
              <div className="truncate text-[14.5px] font-bold text-[var(--ink)]">
                Báo cáo phiên học · {session.title}
              </div>
            </div>
            <button
              type="button"
              onClick={exitSession}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <Home className="h-4 w-4" strokeWidth={1.8} />
              Về trang chính
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-[1000px] space-y-6 px-4 pt-6 sm:px-6">
          {/* Hero Score Card */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-7">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--accent)]">
                Hoàn thành phiên học
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2.5 py-1 font-score text-[11.5px] text-[var(--muted)]">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.8} />
                {formatDurationHuman(submittedAttempt.durationSeconds)}
              </span>
              {session.roadmapDay && (
                <span className="rounded-md border border-[var(--ok-border)] bg-[var(--ok-bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--ok-text)]">
                  Đã đánh dấu xong Ngày {session.roadmapDay}
                </span>
              )}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-12 md:items-center">
              <div className="md:col-span-5 space-y-1">
                <div className="text-[12.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Độ chính xác
                </div>
                <div className="flex items-baseline gap-2.5">
                  <span className="font-score text-[44px] font-bold leading-none text-[var(--ink)]">
                    {reportStats.accuracyPct}%
                  </span>
                  <span className="font-score text-[16px] text-[var(--muted)]">
                    ({reportStats.correct} / {reportStats.total} câu)
                  </span>
                </div>
                <p className="pt-1 text-[13px] text-[var(--muted)]">
                  {reportStats.wrongQuestions.length === 0
                    ? 'Tuyệt vời! Bạn không sai câu nào trong phiên này.'
                    : `Còn ${reportStats.wrongQuestions.length} câu sai đã tự động đưa vào Sổ lỗi.`}
                </p>
              </div>

              <div className="md:col-span-7 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {hasBothSections && (
                  <div className="rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] p-3.5">
                    <div className="text-[11.5px] font-semibold text-[var(--accent)]">
                      Điểm quy đổi (990)
                    </div>
                    <div className="mt-1 font-score text-[28px] font-bold leading-tight text-[var(--ink)]">
                      {submittedAttempt.scaledTotal}
                    </div>
                    <div className="font-score text-[11.5px] text-[var(--muted)]">
                      Mục tiêu: 700
                    </div>
                  </div>
                )}

                {submittedAttempt.scaledListening !== undefined && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5">
                    <div className="text-[11.5px] font-semibold text-[var(--muted)]">
                      Listening (495)
                    </div>
                    <div className="mt-1 font-score text-[24px] font-bold leading-tight text-[var(--ink)]">
                      {submittedAttempt.scaledListening}
                    </div>
                    <div className="font-score text-[11.5px] text-[var(--muted)]">
                      Mục tiêu: 385
                    </div>
                  </div>
                )}

                {submittedAttempt.scaledReading !== undefined && (
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5">
                    <div className="text-[11.5px] font-semibold text-[var(--muted)]">
                      Reading (495)
                    </div>
                    <div className="mt-1 font-score text-[24px] font-bold leading-tight text-[var(--ink)]">
                      {submittedAttempt.scaledReading}
                    </div>
                    <div className="font-score text-[11.5px] text-[var(--muted)]">
                      Mục tiêu: 315
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Action buttons */}
            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-5">
              <button
                type="button"
                onClick={() => {
                  setScreenIdx(0);
                  setPhase('review');
                  if (typeof window !== 'undefined') {
                    window.scrollTo({ top: 0, behavior: 'auto' });
                  }
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-[14px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <Eye className="h-4 w-4" strokeWidth={2} />
                Xem chi tiết &amp; Chữa bài
              </button>

              {reportStats.wrongQuestions.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    startSession(
                      buildWrongRetrySession(session, reportStats.wrongQuestions),
                    )
                  }
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--err-border)] bg-[var(--err-bg)] px-5 py-2.5 text-[14px] font-semibold text-[var(--err-text)] hover:opacity-90 cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" strokeWidth={2} />
                  Ôn ngay các câu sai ({reportStats.wrongQuestions.length})
                </button>
              )}

              <button
                type="button"
                onClick={exitSession}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-[14px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                <Home className="h-4 w-4" strokeWidth={1.8} />
                Về trang chính
              </button>
            </div>
          </section>

          {/* Per-Part breakdown + Pace + Weakest traps */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 lg:col-span-7">
              <h2 className="text-[15px] font-bold text-[var(--ink)]">
                Hiệu suất theo từng Part (so với mốc 700)
              </h2>
              <div className="mt-4 space-y-3.5">
                {reportStats.partBreakdown.map((item) => {
                  const meetsTarget = item.accuracyPct >= item.targetPct;
                  return (
                    <div key={item.part} className="space-y-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-[13px]">
                        <span className="font-semibold text-[var(--ink)]">
                          Part {item.part} · {PART_SHORT_NAMES[item.part]}
                        </span>
                        <span className="font-score text-[12px] text-[var(--muted)]">
                          <strong
                            style={{
                              color: meetsTarget ? 'var(--ok-text)' : 'var(--err-text)',
                            }}
                          >
                            {item.accuracyPct}%
                          </strong>{' '}
                          ({item.correct}/{item.total}) · Mốc ≥{item.targetPct}% · TB{' '}
                          {item.avgSec}s/câu
                        </span>
                      </div>
                      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${item.accuracyPct}%`,
                            backgroundColor: meetsTarget
                              ? 'var(--ok-border)'
                              : 'var(--accent)',
                          }}
                        />
                        <span
                          aria-hidden="true"
                          title={`Mốc 700: ${item.targetPct}%`}
                          className="absolute inset-y-0 w-[2px] bg-[var(--ink)]/50"
                          style={{ left: `${item.targetPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <div className="space-y-5 lg:col-span-5">
              {/* Pace card */}
              {(reportStats.p5Stat || reportStats.p7Stat) && (
                <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
                  <div className="flex items-center gap-2 text-[14.5px] font-bold text-[var(--ink)]">
                    <Gauge className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                    Tốc độ làm bài Reading
                  </div>
                  <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                    {reportStats.p5Stat && (
                      <div className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5">
                        <div>
                          <div className="text-[12.5px] font-semibold text-[var(--ink)]">
                            Part 5
                          </div>
                          <div className="text-[11.5px] text-[var(--muted)]">
                            Mục tiêu ≤ 20s/câu
                          </div>
                        </div>
                        <span
                          className={`rounded-md px-2.5 py-1 font-score text-[13px] font-bold ${
                            reportStats.p5Stat.avgSec <= 20
                              ? 'bg-[var(--ok-bg)] text-[var(--ok-text)]'
                              : 'bg-[var(--warn-bg)] text-[var(--warn-text)]'
                          }`}
                        >
                          {reportStats.p5Stat.avgSec}s
                        </span>
                      </div>
                    )}

                    {reportStats.p7Stat && (
                      <div className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5">
                        <div>
                          <div className="text-[12.5px] font-semibold text-[var(--ink)]">
                            Part 7
                          </div>
                          <div className="text-[11.5px] text-[var(--muted)]">
                            Mục tiêu ≤ 55s/câu
                          </div>
                        </div>
                        <span
                          className={`rounded-md px-2.5 py-1 font-score text-[13px] font-bold ${
                            reportStats.p7Stat.avgSec <= 55
                              ? 'bg-[var(--ok-bg)] text-[var(--ok-text)]'
                              : 'bg-[var(--warn-bg)] text-[var(--warn-text)]'
                          }`}
                        >
                          {reportStats.p7Stat.avgSec}s
                        </span>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* Weakest traps */}
              <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
                <h2 className="text-[14.5px] font-bold text-[var(--ink)]">
                  Dạng bẫy sai nhiều nhất
                </h2>
                {reportStats.weakestTraps.length === 0 ? (
                  <p className="mt-2.5 text-[13px] text-[var(--muted)]">
                    Không có bẫy nào bị vấp trong phiên này.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-[var(--border)]">
                    {reportStats.weakestTraps.map((trap) => (
                      <li
                        key={trap.trapType}
                        className="flex items-center justify-between gap-3 py-2 text-[13px]"
                      >
                        <span className="font-medium text-[var(--ink)]">
                          {TRAP_LABELS_VI[trap.trapType]}
                        </span>
                        <span className="rounded bg-[var(--err-bg)] px-2 py-0.5 font-score text-[11.5px] font-semibold text-[var(--err-text)]">
                          Sai {trap.wrong}/{trap.total}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // ==================== ACTIVE / REVIEW RUNNER ====================
  if (!currentScreen) return null;

  const isReviewMode = phase === 'review';
  const isStrictExam = Boolean(session.strictListening) && phase === 'active';
  const sessionKey = `${session.id}:${currentScreen.key}`;
  const group = currentScreen.group;
  const part = currentScreen.part;
  const firstQNum = questionNumberById[currentScreen.questions[0].id];
  const lastQNum =
    questionNumberById[
      currentScreen.questions[currentScreen.questions.length - 1].id
    ];
  const progressLabel =
    currentScreen.questions.length === 1
      ? `Câu ${firstQNum} / ${session.questions.length}`
      : `Câu ${firstQNum}–${lastQNum} / ${session.questions.length}`;
  const overallProgressPct = Math.round(
    (answeredCount / session.questions.length) * 100,
  );
  const allGroupAnswered = currentScreen.questions.every((q) =>
    Boolean(answers[q.id]),
  );
  const screenIsFlagged = currentScreen.questions.every((q) =>
    flagged.has(q.id),
  );
  const showGroupTranscript =
    isReviewMode || (session.immediateFeedback && allGroupAnswered);

  const timerTone =
    remainingSeconds === null
      ? 'normal'
      : remainingSeconds <= 120
        ? 'danger'
        : remainingSeconds <= 600
          ? 'warn'
          : 'normal';

  const renderQuestionCard = (q: Question) => {
    const globalNum = questionNumberById[q.id];
    const selected = answers[q.id] ?? null;
    const isAnswered = selected !== null;
    const showFeedback =
      isReviewMode || (session.immediateFeedback && isAnswered);
    const isCorrect = selected === q.answer;
    const isHideChoicePart = q.part === 1 || q.part === 2;
    const showChoiceText = isHideChoicePart
      ? showFeedback && (choiceTextVisibleByQ[q.id] ?? true)
      : true;
    const isFlagged = flagged.has(q.id);
    const part5Target = q.targetSeconds || 20;
    const p5Over = activeScreenSeconds > part5Target;
    const p5Pct = Math.min(100, Math.round((activeScreenSeconds / part5Target) * 100));

    return (
      <article
        key={q.id}
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4"
      >
        {/* Question meta row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-md bg-[var(--accent-soft)] px-2.5 py-0.5 font-score text-[12px] font-bold text-[var(--accent)]">
              Câu {globalNum}
            </span>
            <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--muted)]">
              Part {q.part} · {PART_SHORT_NAMES[q.part]}
            </span>
            {showFeedback && (
              <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                {TRAP_LABELS_VI[q.trapType]}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => toggleFlagQuestion(q.id)}
            aria-pressed={isFlagged}
            aria-label={isFlagged ? `Bỏ đánh dấu câu ${globalNum}` : `Đánh dấu câu ${globalNum}`}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer ${
              isFlagged
                ? 'border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)]'
                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Flag className={`h-3 w-3 ${isFlagged ? 'fill-current' : ''}`} strokeWidth={2} />
            {isFlagged ? 'Đã gắn cờ' : 'Gắn cờ'}
          </button>
        </div>

        {/* Calm Part 5 20s Speed Coach pace bar */}
        {q.part === 5 && phase === 'active' && (
          <div className="space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span
                className="inline-flex items-center gap-1.5 font-semibold"
                style={{ color: p5Over ? 'var(--warn-text)' : 'var(--muted)' }}
              >
                <Gauge className="h-3.5 w-3.5" strokeWidth={2} />
                {p5Over
                  ? `Vượt mốc ${part5Target}s — chốt đáp án nhanh nhé`
                  : `Nhịp mục tiêu Part 5: ${part5Target}s/câu`}
              </span>
              <span
                className="font-score font-bold"
                style={{ color: p5Over ? 'var(--warn-text)' : 'var(--ink)' }}
              >
                {activeScreenSeconds}s / {part5Target}s
              </span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full"
              style={{
                backgroundColor: p5Over ? 'var(--warn-bg)' : 'var(--surface-subtle)',
              }}
            >
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${p5Pct}%`,
                  backgroundColor: p5Over ? 'var(--warn-border)' : 'var(--accent)',
                }}
              />
            </div>
          </div>
        )}

        {/* Question prompt (hidden for Part 2 until answered/reviewed to match real TOEIC) */}
        {q.part === 2 && !showFeedback ? (
          <p className="study-text font-medium text-[var(--muted)]">
            Nghe câu hỏi và 3 phương án trả lời (A), (B), (C), sau đó chọn đáp án phù hợp nhất.
          </p>
        ) : (
          <p className="study-text font-semibold text-[var(--ink)]">{q.prompt}</p>
        )}

        {/* Toggle choice text visibility on Part 1 / Part 2 once answered or in Review mode */}
        {isHideChoicePart && showFeedback && (
          <div className="flex items-center justify-end">
            <button
              type="button"
              onClick={() =>
                setChoiceTextVisibleByQ((prev) => ({
                  ...prev,
                  [q.id]: !(prev[q.id] ?? true),
                }))
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[12px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              {showChoiceText ? (
                <EyeOff className="h-3.5 w-3.5" strokeWidth={1.9} />
              ) : (
                <Eye className="h-3.5 w-3.5" strokeWidth={1.9} />
              )}
              {q.part === 1
                ? showChoiceText
                  ? 'Ẩn lời thoại câu A–D'
                  : 'Hiện lời thoại câu A–D'
                : showChoiceText
                  ? 'Ẩn lời thoại câu A–C'
                  : 'Hiện lời thoại câu A–C'}
            </button>
          </div>
        )}

        {/* Choice buttons */}
        <div
          className={
            isHideChoicePart && !showChoiceText
              ? 'grid grid-cols-2 gap-2.5 sm:grid-cols-4'
              : 'space-y-2.5'
          }
          style={
            isHideChoicePart && !showChoiceText && q.part === 2
              ? { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }
              : undefined
          }
        >
          {q.choices.map((choice) => {
            const isPicked = selected === choice.key;
            const isAnswerKey = choice.key === q.answer;
            const disabled =
              phase !== 'active' || (session.immediateFeedback && isAnswered);

            let cardStyle =
              'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]';
            let badgeStyle =
              'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]';

            if (showFeedback) {
              if (isAnswerKey) {
                cardStyle =
                  'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]';
                badgeStyle =
                  'border-[var(--ok-border)] bg-[var(--surface)] text-[var(--ok-text)]';
              } else if (isPicked && !isAnswerKey) {
                cardStyle =
                  'border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)]';
                badgeStyle =
                  'border-[var(--err-border)] bg-[var(--surface)] text-[var(--err-text)]';
              } else {
                cardStyle =
                  'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] opacity-80';
              }
            } else if (isPicked) {
              cardStyle =
                'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]';
              badgeStyle =
                'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]';
            }

            if (isHideChoicePart && !showChoiceText) {
              return (
                <button
                  key={choice.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => selectChoice(q, choice.key)}
                  aria-pressed={isPicked}
                  aria-label={`Chọn đáp án ${choice.key}`}
                  className={`flex flex-col items-center justify-center rounded-xl border-2 px-4 py-5 font-score transition-colors ${
                    disabled ? 'cursor-default' : 'cursor-pointer'
                  } ${cardStyle}`}
                >
                  <span className="text-[22px] font-bold">{choice.key}</span>
                  <span className="mt-1 font-sans text-[11px] font-medium opacity-75">
                    {isPicked ? 'Đã chọn' : 'Chọn'}
                  </span>
                </button>
              );
            }

            return (
              <button
                key={choice.key}
                type="button"
                disabled={disabled}
                onClick={() => selectChoice(q, choice.key)}
                aria-pressed={isPicked}
                className={`flex w-full items-start gap-3 rounded-xl border-[1.5px] px-3.5 py-3 text-left transition-colors ${
                  disabled ? 'cursor-default' : 'cursor-pointer'
                } ${cardStyle}`}
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-score text-[13px] font-bold ${badgeStyle}`}
                >
                  {showFeedback && isAnswerKey ? (
                    <Check className="h-4 w-4" strokeWidth={2.5} />
                  ) : showFeedback && isPicked && !isAnswerKey ? (
                    <X className="h-4 w-4" strokeWidth={2.5} />
                  ) : (
                    choice.key
                  )}
                </span>
                <span className="study-text-sm flex-1 font-medium leading-relaxed">
                  {choice.text}
                </span>
              </button>
            );
          })}
        </div>

        {/* Inline Vietnamese explanation right below answered/reviewed question */}
        {showFeedback && (
          <div
            className={`rounded-xl border p-4 space-y-3 ${
              !isAnswered
                ? 'border-[var(--border)] bg-[var(--surface-subtle)]'
                : isCorrect
                  ? 'border-[var(--ok-border)] bg-[var(--ok-bg)]'
                  : 'border-[var(--err-border)] bg-[var(--err-bg)]'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2">
              {!isAnswered ? (
                <span className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--ink)]">
                  Bỏ trống — Đáp án đúng là ({q.answer})
                </span>
              ) : isCorrect ? (
                <span className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--ok-text)]">
                  <CheckCircle2 className="h-4 w-4" strokeWidth={2.2} />
                  Chính xác! Đáp án ({q.answer})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--err-text)]">
                  <XCircle className="h-4 w-4" strokeWidth={2.2} />
                  Chưa đúng (bạn chọn {selected}) — Đáp án đúng là ({q.answer})
                </span>
              )}
            </div>

            <p className="study-text-sm text-[var(--ink)] leading-relaxed">
              {renderExplanationText(q.vnExplanation)}
            </p>

            {q.paraphrasePairs && q.paraphrasePairs.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="inline-flex items-center gap-1 text-[11.5px] font-bold uppercase tracking-wide text-[var(--muted)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                  Cặp Paraphrase quan trọng
                </div>
                <div className="flex flex-wrap gap-2">
                  {q.paraphrasePairs.map((pair, idx) => (
                    <span
                      key={idx}
                      className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] text-[var(--ink)]"
                    >
                      <span className="font-medium">{pair.source}</span>
                      <span className="text-[var(--accent)] font-bold">⇄</span>
                      <span className="font-semibold text-[var(--accent)]">
                        {pair.target}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {q.collocations && q.collocations.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[11.5px] font-semibold text-[var(--muted)]">
                  Collocations:
                </span>
                {q.collocations.map((col, idx) => (
                  <span
                    key={idx}
                    className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-score text-[11.5px] font-semibold text-[var(--ink)]"
                  >
                    {col}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </article>
    );
  };

  const renderCurrentContent = () => {
    // Part 1: Photograph + Audio + 4 hidden choices
    if (part === 1) {
      const q = currentScreen.questions[0];
      return (
        <div className="mx-auto max-w-[820px] space-y-4">
          <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
            {q.imageUrl && !brokenImages[q.id] ? (
              <div className="overflow-hidden rounded-lg bg-[var(--bg)] flex items-center justify-center">
                <img
                  src={resolveAssetUrl(q.imageUrl)}
                  alt={`Ảnh minh họa câu ${questionNumberById[q.id]}`}
                  className="max-h-[420px] w-full object-contain"
                  onError={() =>
                    setBrokenImages((prev) => ({ ...prev, [q.id]: true }))
                  }
                />
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] px-6 py-10 text-center">
                <ImageIcon className="h-8 w-8 text-[var(--muted)] opacity-60" strokeWidth={1.6} />
                <p className="mt-2 text-[13px] font-semibold text-[var(--ink)]">
                  Không tải được ảnh câu hỏi
                </p>
                {q.sceneDescription && (
                  <p className="mt-2 max-w-[60ch] text-[12.5px] text-[var(--muted)] leading-relaxed">
                    {q.sceneDescription}
                  </p>
                )}
              </div>
            )}
          </div>

          <ListeningPlayer
            turns={resolveQuestionAudioTurns(q)}
            accent={q.accent}
            strictExam={isStrictExam}
            showTranscript={isReviewMode || (session.immediateFeedback && Boolean(answers[q.id]))}
            highlightQuestionIds={[q.id]}
            sessionKey={sessionKey}
            strictCompleted={strictPlayedKeys.has(sessionKey)}
            onPlaybackDone={() => {
              if (isStrictExam) {
                setStrictPlayedKeys((prev) => new Set(prev).add(sessionKey));
              }
            }}
          />

          {renderQuestionCard(q)}
        </div>
      );
    }

    // Part 2: Audio + 3 hidden choices
    if (part === 2) {
      const q = currentScreen.questions[0];
      return (
        <div className="mx-auto max-w-[780px] space-y-4">
          <ListeningPlayer
            turns={resolveQuestionAudioTurns(q)}
            accent={q.accent}
            strictExam={isStrictExam}
            showTranscript={isReviewMode || (session.immediateFeedback && Boolean(answers[q.id]))}
            highlightQuestionIds={[q.id]}
            sessionKey={sessionKey}
            strictCompleted={strictPlayedKeys.has(sessionKey)}
            onPlaybackDone={() => {
              if (isStrictExam) {
                setStrictPlayedKeys((prev) => new Set(prev).add(sessionKey));
              }
            }}
          />

          {renderQuestionCard(q)}
        </div>
      );
    }

    // Part 3 & 4: Audio + optional Split-Pane Graphic + 3 questions
    if ((part === 3 || part === 4) && group) {
      const qIds = currentScreen.questions.map((q) => q.id);
      return (
        <div className="space-y-4">
          <div className="mx-auto max-w-[1360px] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--ink)]">
                Part {part}: {group.title}
              </h2>
              {!showGroupTranscript && session.immediateFeedback && (
                <span className="text-[12px] text-[var(--muted)]">
                  Trả lời hết {currentScreen.questions.length} câu để mở lời thoại &amp; bằng chứng
                </span>
              )}
            </div>

            <ListeningPlayer
              turns={group.audioTurns ?? []}
              accent={group.accent}
              strictExam={isStrictExam}
              showTranscript={showGroupTranscript}
              highlightQuestionIds={qIds}
              sessionKey={sessionKey}
              strictCompleted={strictPlayedKeys.has(sessionKey)}
              onPlaybackDone={() => {
                if (isStrictExam) {
                  setStrictPlayedKeys((prev) => new Set(prev).add(sessionKey));
                }
              }}
            />
          </div>

          {group.graphic ? (
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
              <div className="lg:col-span-6 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-148px)] lg:overflow-y-auto lg:pr-1">
                <GraphicRenderer graphic={group.graphic} />
              </div>
              <div className="space-y-4 lg:col-span-6">
                {currentScreen.questions.map((q) => renderQuestionCard(q))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-[820px] space-y-4">
              {currentScreen.questions.map((q) => renderQuestionCard(q))}
            </div>
          )}
        </div>
      );
    }

    // Part 5: Centered speed-coached single card
    if (part === 5) {
      return (
        <div className="mx-auto max-w-[780px]">
          {renderQuestionCard(currentScreen.questions[0])}
        </div>
      );
    }

    // Part 6 & Part 7: Rock-solid Split-Pane 2-column reading workspace
    if ((part === 6 || part === 7) && group) {
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-bold text-[var(--ink)]">
              Part {part}: {group.title}
            </h2>
            <span className="rounded-md bg-[var(--surface-subtle)] px-2.5 py-0.5 font-score text-[11.5px] font-medium text-[var(--muted)]">
              {(group.passages?.length ?? 1) > 1
                ? `${group.passages!.length} đoạn văn · ${currentScreen.questions.length} câu`
                : `1 đoạn văn · ${currentScreen.questions.length} câu`}
            </span>
          </div>

          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            <div className="lg:col-span-7 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-154px)] lg:overflow-y-auto lg:pr-1.5">
              <PassageReader
                passages={group.passages ?? []}
                highlightEnabled={true}
              />
            </div>

            <div className="space-y-4 lg:col-span-5 lg:max-h-[calc(100vh-154px)] lg:overflow-y-auto lg:pr-1.5">
              {currentScreen.questions.map((q) => renderQuestionCard(q))}
            </div>
          </div>
        </div>
      );
    }

    // Fallback for any unexpected standalone Part 3/4/6/7 question
    return (
      <div className="mx-auto max-w-[820px] space-y-4">
        {currentScreen.questions.map((q) => renderQuestionCard(q))}
      </div>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Sticky Focus Mode Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-2 px-3 sm:px-5">
          {/* Left: Exit + Session title */}
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={requestExit}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} />
              <span className="hidden sm:inline">Thoát</span>
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-[13.5px] sm:text-[14.5px] font-bold text-[var(--ink)]">
                  {session.title}
                </h1>
                {isReviewMode && (
                  <span className="hidden sm:inline-flex shrink-0 rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--accent)]">
                    Chế độ Chữa bài
                  </span>
                )}
              </div>
              <div className="font-score text-[11px] text-[var(--muted)]">
                {progressLabel} · Đã trả lời {answeredCount}/{session.questions.length}
              </div>
            </div>
          </div>

          {/* Right: Font switcher, timer, flag, palette, submit */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* A- / A+ */}
            <div
              role="group"
              aria-label="Điều chỉnh cỡ chữ"
              className="hidden md:inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5"
            >
              <button
                type="button"
                onClick={() => cycleFontSize(-1)}
                disabled={state.fontSize === 15}
                className="rounded px-2 py-1 text-[11.5px] font-bold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                title="Giảm cỡ chữ"
              >
                A-
              </button>
              <span className="px-1 font-score text-[11px] text-[var(--muted)]">
                {state.fontSize}
              </span>
              <button
                type="button"
                onClick={() => cycleFontSize(1)}
                disabled={state.fontSize === 19}
                className="rounded px-2 py-1 text-[11.5px] font-bold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                title="Tăng cỡ chữ"
              >
                A+
              </button>
            </div>

            {/* Countdown Timer */}
            {remainingSeconds !== null && phase === 'active' && (
              <div
                aria-label="Thời gian còn lại"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-score text-[12.5px] font-bold ${
                  timerTone === 'danger'
                    ? 'border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)]'
                    : timerTone === 'warn'
                      ? 'border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]'
                }`}
              >
                <Clock className="h-3.5 w-3.5" strokeWidth={2} />
                {formatClock(remainingSeconds)}
              </div>
            )}

            {/* Flag screen */}
            <button
              type="button"
              onClick={toggleFlagForScreen}
              title="Gắn cờ câu hiện tại (phím F)"
              aria-pressed={screenIsFlagged}
              className={`hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                screenIsFlagged
                  ? 'border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)]'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
              aria-label="Gắn cờ câu hiện tại"
            >
              <Flag className={`h-3.5 w-3.5 ${screenIsFlagged ? 'fill-current' : ''}`} strokeWidth={2} />
            </button>

            {/* Collapsible Question Palette toggle */}
            <button
              type="button"
              onClick={() => setPaletteOpen((v) => !v)}
              aria-expanded={paletteOpen}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                paletteOpen
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <Grid2x2 className="h-3.5 w-3.5" strokeWidth={2} />
              <span className="hidden sm:inline">Bảng câu hỏi</span>
              <span className="font-score text-[11px] opacity-80">
                {answeredCount}/{session.questions.length}
              </span>
            </button>

            {/* Submit / Back to Report */}
            {isReviewMode ? (
              <button
                type="button"
                onClick={() => setPhase('report')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                Xem báo cáo
              </button>
            ) : (
              <button
                type="button"
                onClick={requestSubmit}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" strokeWidth={2} />
                <span>Nộp bài</span>
              </button>
            )}
          </div>
        </div>

        {/* Hairline progress rail */}
        <div className="h-[3px] w-full bg-[var(--surface-subtle)]">
          <div
            className="h-full bg-[var(--accent)] transition-all duration-300"
            style={{ width: `${overallProgressPct}%` }}
          />
        </div>

        {/* Collapsible Question Palette Panel */}
        {paletteOpen && (
          <div className="border-t border-[var(--border)] bg-[var(--surface)] shadow-sm">
            <div className="mx-auto max-w-[1440px] px-4 py-3.5 sm:px-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="font-bold text-[var(--ink)]">
                  Bảng điều hướng ({session.questions.length} câu)
                </span>
                <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-[var(--muted)]">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />
                    Đã trả lời
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm border border-[var(--warn-border)] bg-[var(--warn-bg)]" />
                    Gắn cờ ({flagged.size})
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-sm border border-[var(--border)] bg-[var(--bg)]" />
                    Chưa làm
                  </span>
                </div>
              </div>

              <div className="max-h-[210px] overflow-y-auto grid grid-cols-8 sm:grid-cols-12 md:grid-cols-16 lg:grid-cols-20 gap-1.5 pr-1">
                {session.questions.map((q, idx) => {
                  const num = idx + 1;
                  const targetScreenIdx = screenIndexByQuestionId[q.id];
                  const isCurrent = targetScreenIdx === screenIdx;
                  const isAns = Boolean(answers[q.id]);
                  const isCorrect = isAns && answers[q.id] === q.answer;
                  const isFlag = flagged.has(q.id);

                  let btnClass =
                    'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]';
                  if (isReviewMode) {
                    btnClass = !isAns
                      ? 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--muted)]'
                      : isCorrect
                        ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]'
                        : 'border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)]';
                  } else if (isFlag) {
                    btnClass =
                      'border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)]';
                  } else if (isAns) {
                    btnClass =
                      'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]';
                  }

                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => goToScreen(targetScreenIdx)}
                      className={`relative flex h-8 items-center justify-center rounded-md border font-score text-[11.5px] font-bold transition-colors cursor-pointer ${btnClass} ${
                        isCurrent ? 'ring-2 ring-[var(--ink)] ring-offset-1 ring-offset-[var(--surface)]' : ''
                      }`}
                      title={`Câu ${num} (Part ${q.part})${isFlag ? ' • Gắn cờ' : ''}`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Study Canvas */}
      <main className="flex-1 mx-auto w-full max-w-[1440px] px-3 py-5 sm:px-5 sm:py-6">
        {renderCurrentContent()}
      </main>

      {/* Sticky Footer Navigation */}
      <footer className="sticky bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-3 sm:px-5">
          <button
            type="button"
            disabled={screenIdx === 0}
            onClick={() => goToScreen(screenIdx - 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2} />
            Câu trước
          </button>

          <p className="hidden md:block text-[12px] text-[var(--muted)]">
            Phím tắt: <span className="font-score text-[var(--ink)]">A–D</span> chọn đáp án ·{' '}
            <span className="font-score text-[var(--ink)]">← / →</span> chuyển màn ·{' '}
            <span className="font-score text-[var(--ink)]">F</span> gắn cờ
          </p>

          {screenIdx < screens.length - 1 ? (
            <button
              type="button"
              onClick={() => goToScreen(screenIdx + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              Câu tiếp
              <ArrowRight className="h-4 w-4" strokeWidth={2} />
            </button>
          ) : isReviewMode ? (
            <button
              type="button"
              onClick={() => setPhase('report')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              Quay lại báo cáo
            </button>
          ) : (
            <button
              type="button"
              onClick={requestSubmit}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" strokeWidth={2} />
              Hoàn thành &amp; Nộp bài
            </button>
          )}
        </div>
      </footer>

      {/* Clean theme-styled Submit Confirmation Modal */}
      {confirmSubmitOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-[440px] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)]">
                <Send className="h-4.5 w-4.5" strokeWidth={2} />
              </div>
              <div>
                <h2
                  id="submit-confirm-title"
                  className="text-[16px] font-bold text-[var(--ink)]"
                >
                  Xác nhận nộp bài?
                </h2>
                {session.questions.length - answeredCount > 0 ? (
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--muted)]">
                    Đã trả lời{' '}
                    <strong className="font-score text-[var(--ink)]">
                      {answeredCount}/{session.questions.length}
                    </strong>{' '}
                    câu. Bạn còn{' '}
                    <strong className="font-score text-[var(--ink)]">
                      {session.questions.length - answeredCount}
                    </strong>{' '}
                    câu chưa trả lời. Bạn có chắc muốn nộp bài ngay?
                  </p>
                ) : (
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--muted)]">
                    Bạn đã trả lời đủ{' '}
                    <strong className="font-score text-[var(--ink)]">
                      {answeredCount}/{session.questions.length}
                    </strong>{' '}
                    câu. Bạn có chắc muốn nộp bài ngay?
                  </p>
                )}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                Tiếp tục làm bài
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                className="rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                Nộp bài ngay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clean theme-styled Exit Confirmation Modal */}
      {confirmExitOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-[420px] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--warn-bg)] text-[var(--warn-text)] border border-[var(--warn-border)]">
                <AlertTriangle className="h-5 w-5" strokeWidth={2} />
              </div>
              <div>
                <h2
                  id="exit-confirm-title"
                  className="text-[16px] font-bold text-[var(--ink)]"
                >
                  Thoát phiên học hiện tại?
                </h2>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--muted)]">
                  Bạn đã trả lời{' '}
                  <strong className="font-score text-[var(--ink)]">
                    {answeredCount}/{session.questions.length}
                  </strong>{' '}
                  câu. Nếu thoát bây giờ, bài làm chưa nộp sẽ không được lưu vào lịch sử.
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmExitOpen(false)}
                className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                Tiếp tục làm bài
              </button>
              <button
                type="button"
                onClick={exitSession}
                className="rounded-lg border border-[var(--err-border)] bg-[var(--err-bg)] px-4 py-2 text-[13px] font-semibold text-[var(--err-text)] hover:opacity-90 cursor-pointer"
              >
                Thoát không lưu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
