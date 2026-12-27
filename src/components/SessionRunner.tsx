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
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Flag,
  Gauge,
  Grid2x2,
  Headphones,
  Home,
  Image as ImageIcon,
  Keyboard,
  ListChecks,
  Lock,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PART_TARGET_ACCURACY } from '../data/scoreTable';
import { resolveAssetUrl } from '../lib/assetUrl';
import {
  clearExamDraft,
  saveExamDraft,
  type ExamDraft,
} from '../lib/examDraft';
import { PART_META_VI, TRAP_LABELS_VI } from '../lib/labels';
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
import { ListeningPlayer, type ListeningPlayerHandle } from './ListeningPlayer';
import { PassageReader } from './PassageReader';
import { SelectionWordPopover } from './SelectionWordPopover';

export interface SessionRunnerProps {
  session: BuiltSession;
  initialDraft?: ExamDraft;
}

type RunnerPhase = 'active' | 'report' | 'review';
type IigStage = 'briefing' | 'listening' | 'transition' | 'reading';
type ReviewModalFilter = 'all' | 'unanswered' | 'flagged';
type ReportKeyFilter = 'all' | 'correct' | 'wrong' | 'skipped';

type SessionScreen = {
  key: string;
  part: PartNumber;
  group?: QuestionGroup;
  questions: Question[];
};

const FONT_SIZES: readonly (15 | 17 | 19)[] = [15, 17, 19];
const PART_ORDER: readonly PartNumber[] = [1, 2, 3, 4, 5, 6, 7];
const AUDIO_CHECK_SENTENCE =
  'This is an audio check for your TOEIC Listening test. Adjust your volume now.';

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

function formatMinutesLabel(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || seconds <= 0) return 'Không giới hạn';
  const mins = Math.max(1, Math.round(seconds / 60));
  return `${mins} phút`;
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
    examFormat: 'study4',
    timeLimitSeconds: null,
    listeningTimeLimitSeconds: null,
    readingTimeLimitSeconds: null,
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

export function SessionRunner({ session, initialDraft }: SessionRunnerProps) {
  const {
    state,
    authUser,
    setFontSize,
    setActiveTab,
    setSelectedTestId,
    recordAttempt,
    refreshSavedDraft,
    showToast,
    startSession,
    exitSession,
  } = useApp();

  const isIigCbt = session.examFormat === 'iig-cbt';
  const screens = useMemo(() => buildScreens(session), [session]);

  const {
    questionNumberById,
    screenIndexByQuestionId,
    firstScreenIndexByPart,
    questionsByPart,
    presentParts,
    listeningScreenIndices,
    readingScreenIndices,
    listeningQuestions,
    readingQuestions,
  } = useMemo(() => {
    const qNum: Record<string, number> = {};
    const sIdxMap: Record<string, number> = {};
    const firstByPart: Partial<Record<PartNumber, number>> = {};
    const byPart: Partial<Record<PartNumber, Question[]>> = {};
    const lIndices: number[] = [];
    const rIndices: number[] = [];
    const lQuestions: Question[] = [];
    const rQuestions: Question[] = [];

    let counter = 1;
    screens.forEach((scr, sIdx) => {
      if (firstByPart[scr.part] === undefined) {
        firstByPart[scr.part] = sIdx;
      }
      if (scr.part <= 4) {
        lIndices.push(sIdx);
      } else {
        rIndices.push(sIdx);
      }
      for (const q of scr.questions) {
        qNum[q.id] = counter;
        sIdxMap[q.id] = sIdx;
        if (!byPart[q.part]) byPart[q.part] = [];
        byPart[q.part]!.push(q);
        if (q.part <= 4) {
          lQuestions.push(q);
        } else {
          rQuestions.push(q);
        }
        counter += 1;
      }
    });

    const parts = PART_ORDER.filter((p) => (byPart[p]?.length ?? 0) > 0);
    return {
      questionNumberById: qNum,
      screenIndexByQuestionId: sIdxMap,
      firstScreenIndexByPart: firstByPart,
      questionsByPart: byPart,
      presentParts: parts,
      listeningScreenIndices: lIndices,
      readingScreenIndices: rIndices,
      listeningQuestions: lQuestions,
      readingQuestions: rQuestions,
    };
  }, [screens]);

  const hasListening = listeningScreenIndices.length > 0;
  const hasReading = readingScreenIndices.length > 0;
  const firstListeningScreenIdx = listeningScreenIndices[0] ?? 0;
  const lastListeningScreenIdx =
    listeningScreenIndices[listeningScreenIndices.length - 1] ?? -1;
  const firstReadingScreenIdx = readingScreenIndices[0] ?? 0;

  const listeningLimitSeconds =
    session.listeningTimeLimitSeconds ?? session.timeLimitSeconds;
  const readingLimitSeconds =
    session.readingTimeLimitSeconds ?? session.timeLimitSeconds;

  const validInitialDraft =
    initialDraft && initialDraft.session.id === session.id ? initialDraft : undefined;
  const clampedInitialScreenIdx = validInitialDraft
    ? Math.max(0, Math.min(Math.max(0, screens.length - 1), validInitialDraft.screenIdx))
    : 0;

  const [phase, setPhase] = useState<RunnerPhase>('active');
  const [iigStage, setIigStage] = useState<IigStage>(() =>
    validInitialDraft ? validInitialDraft.iigStage : isIigCbt ? 'briefing' : 'reading',
  );
  const [screenIdx, setScreenIdx] = useState(clampedInitialScreenIdx);
  const [answers, setAnswers] = useState<Record<string, ChoiceKey>>(() =>
    validInitialDraft ? { ...validInitialDraft.answers } : {},
  );
  const [flagged, setFlagged] = useState<Set<string>>(() =>
    validInitialDraft ? new Set(validInitialDraft.flagged) : new Set(),
  );
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [reviewModalFilter, setReviewModalFilter] =
    useState<ReviewModalFilter>('all');
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [passageHighlighterOn, setPassageHighlighterOn] = useState(false);
  const [confirmExitOpen, setConfirmExitOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [confirmSubmitStep, setConfirmSubmitStep] = useState<1 | 2>(1);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(() =>
    validInitialDraft
      ? validInitialDraft.remainingSeconds
      : isIigCbt
        ? null
        : session.timeLimitSeconds,
  );
  const [elapsedDisplay, setElapsedDisplay] = useState(() =>
    validInitialDraft ? validInitialDraft.elapsedSeconds : 0,
  );
  const [activeScreenSeconds, setActiveScreenSeconds] = useState(0);
  const [autoAdvanceRemaining, setAutoAdvanceRemaining] = useState<number | null>(
    null,
  );
  const [choiceTextVisibleByQ, setChoiceTextVisibleByQ] = useState<
    Record<string, boolean>
  >({});
  const [strictPlayedKeys, setStrictPlayedKeys] = useState<Set<string>>(() =>
    validInitialDraft ? new Set(validInitialDraft.strictPlayedKeys) : new Set(),
  );
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [submittedAttempt, setSubmittedAttempt] = useState<AttemptRecord | null>(
    null,
  );

  // Audio check states for IIG Briefing screen
  const [audioCheckStatus, setAudioCheckStatus] = useState<
    'idle' | 'playing' | 'ok' | 'unavailable'
  >('idle');
  const audioCheckCtxRef = useRef<AudioContext | null>(null);
  const audioCheckTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioCheckUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const audioCheckSeqRef = useRef(0);

  // Result quick answer key states
  const [reportKeyFilter, setReportKeyFilter] = useState<ReportKeyFilter>('all');
  const [expandedReportQIds, setExpandedReportQIds] = useState<Set<string>>(
    () => new Set(),
  );

  const submittedRef = useRef(false);
  const prevSessionIdRef = useRef(session.id);
  const totalElapsedRef = useRef(validInitialDraft ? validInitialDraft.elapsedSeconds : 0);
  const elapsedByScreenRef = useRef<Record<string, number>>({});
  const answersRef = useRef(answers);
  const flaggedRef = useRef(flagged);
  const remainingSecondsRef = useRef(remainingSeconds);
  const strictPlayedKeysRef = useRef(strictPlayedKeys);
  const authUidRef = useRef<string | null>(authUser?.uid ?? null);
  const screenRef = useRef(screens[screenIdx]);
  const screenIdxRef = useRef(screenIdx);
  const phaseRef = useRef(phase);
  const iigStageRef = useRef(iigStage);
  const autoAdvanceStartedKeysRef = useRef<Set<string>>(new Set());
  const autoAdvanceExpectedKeyRef = useRef<string | null>(null);
  const modalOpenRef = useRef(false);
  const listeningPlayerRef = useRef<ListeningPlayerHandle | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    modalOpenRef.current = confirmExitOpen || confirmSubmitOpen || shortcutsModalOpen;
  }, [confirmExitOpen, confirmSubmitOpen, shortcutsModalOpen]);

  useEffect(() => {
    flaggedRef.current = flagged;
  }, [flagged]);

  useEffect(() => {
    remainingSecondsRef.current = remainingSeconds;
  }, [remainingSeconds]);

  useEffect(() => {
    strictPlayedKeysRef.current = strictPlayedKeys;
  }, [strictPlayedKeys]);

  useEffect(() => {
    authUidRef.current = authUser?.uid ?? null;
  }, [authUser?.uid]);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    screenRef.current = screens[screenIdx];
    screenIdxRef.current = screenIdx;
  }, [screens, screenIdx]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    iigStageRef.current = iigStage;
  }, [iigStage]);

  const stopAudioCheck = useCallback(() => {
    audioCheckSeqRef.current += 1;
    if (audioCheckTimeoutRef.current !== null) {
      clearTimeout(audioCheckTimeoutRef.current);
      audioCheckTimeoutRef.current = null;
    }
    if (audioCheckUtteranceRef.current) {
      audioCheckUtteranceRef.current.onend = null;
      audioCheckUtteranceRef.current.onerror = null;
      audioCheckUtteranceRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore TTS cancel error.
      }
    }
    if (audioCheckCtxRef.current) {
      try {
        void audioCheckCtxRef.current.close();
      } catch {
        // Ignore close error.
      }
      audioCheckCtxRef.current = null;
    }
  }, []);

  useEffect(() => stopAudioCheck, [stopAudioCheck]);

  const handleRunAudioCheck = useCallback(() => {
    stopAudioCheck();
    const mySeq = audioCheckSeqRef.current;
    let playedAnything = false;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCheckCtxRef.current = ctx;
        const now = ctx.currentTime;

        const playTone = (freq: number, startOffset: number, dur: number) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + startOffset);
          gain.gain.setValueAtTime(0.001, now + startOffset);
          gain.gain.exponentialRampToValueAtTime(0.14, now + startOffset + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + startOffset);
          osc.stop(now + startOffset + dur + 0.02);
        };

        playTone(523.25, 0, 0.24);
        playTone(659.25, 0.22, 0.34);
        playedAnything = true;
      }
    } catch {
      // Ignore Web Audio unavailability and continue to Web Speech.
    }

    const canSpeak =
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined';

    if (canSpeak) {
      setAudioCheckStatus('playing');
      audioCheckTimeoutRef.current = setTimeout(() => {
        audioCheckTimeoutRef.current = null;
        if (mySeq !== audioCheckSeqRef.current) return;
        try {
          const utterance = new SpeechSynthesisUtterance(AUDIO_CHECK_SENTENCE);
          utterance.lang = 'en-US';
          utterance.rate = 1.0;
          utterance.onend = () => {
            if (mySeq !== audioCheckSeqRef.current) return;
            audioCheckUtteranceRef.current = null;
            setAudioCheckStatus('ok');
          };
          utterance.onerror = () => {
            if (mySeq !== audioCheckSeqRef.current) return;
            audioCheckUtteranceRef.current = null;
            setAudioCheckStatus(playedAnything ? 'ok' : 'unavailable');
          };
          audioCheckUtteranceRef.current = utterance;
          window.speechSynthesis.speak(utterance);
          playedAnything = true;
        } catch {
          if (mySeq !== audioCheckSeqRef.current) return;
          audioCheckUtteranceRef.current = null;
          setAudioCheckStatus(playedAnything ? 'ok' : 'unavailable');
        }
      }, 480);
    } else if (playedAnything) {
      setAudioCheckStatus('playing');
      audioCheckTimeoutRef.current = setTimeout(() => {
        audioCheckTimeoutRef.current = null;
        if (mySeq !== audioCheckSeqRef.current) return;
        setAudioCheckStatus('ok');
      }, 650);
    } else {
      setAudioCheckStatus('unavailable');
    }
  }, [stopAudioCheck]);

  // Reset all state cleanly only when session prop changes AFTER mount (preserves restored draft).
  useEffect(() => {
    if (prevSessionIdRef.current === session.id) return;
    prevSessionIdRef.current = session.id;
    stopAudioCheck();
    submittedRef.current = false;
    totalElapsedRef.current = 0;
    elapsedByScreenRef.current = {};
    autoAdvanceStartedKeysRef.current = new Set();
    setPhase('active');
    setIigStage(isIigCbt ? 'briefing' : 'reading');
    setScreenIdx(0);
    setAnswers({});
    setFlagged(new Set());
    setMobileDrawerOpen(false);
    setReviewModalOpen(false);
    setReviewModalFilter('all');
    setShortcutsModalOpen(false);
    setPassageHighlighterOn(false);
    setConfirmExitOpen(false);
    setConfirmSubmitOpen(false);
    setConfirmSubmitStep(1);
    setRemainingSeconds(isIigCbt ? null : session.timeLimitSeconds);
    setElapsedDisplay(0);
    setActiveScreenSeconds(0);
    setAutoAdvanceRemaining(null);
    setChoiceTextVisibleByQ({});
    setStrictPlayedKeys(new Set());
    setBrokenImages({});
    setSubmittedAttempt(null);
    setAudioCheckStatus('idle');
    setReportKeyFilter('all');
    setExpandedReportQIds(new Set());
  }, [session.id, session.timeLimitSeconds, isIigCbt, stopAudioCheck]);

  const buildDraftSnapshot = useCallback((): ExamDraft => {
    return {
      version: 1,
      savedAt: new Date().toISOString(),
      session,
      screenIdx: screenIdxRef.current,
      iigStage: iigStageRef.current,
      answers: { ...answersRef.current },
      flagged: Array.from(flaggedRef.current),
      remainingSeconds: remainingSecondsRef.current,
      elapsedSeconds: totalElapsedRef.current,
      strictPlayedKeys: Array.from(strictPlayedKeysRef.current),
    };
  }, [session]);

  const persistDraftNow = useCallback(() => {
    if (
      submittedRef.current ||
      phaseRef.current !== 'active' ||
      iigStageRef.current === 'briefing' ||
      screens.length === 0
    ) {
      return;
    }
    saveExamDraft(buildDraftSnapshot(), authUidRef.current);
  }, [buildDraftSnapshot, screens.length]);

  // Auto-save draft on every answer, flag, screen, stage, or strict-audio update.
  useEffect(() => {
    if (phase !== 'active' || iigStage === 'briefing' || submittedRef.current) return;
    if (screens.length === 0) return;
    saveExamDraft(
      {
        version: 1,
        savedAt: new Date().toISOString(),
        session,
        screenIdx,
        iigStage,
        answers,
        flagged: Array.from(flagged),
        remainingSeconds: remainingSecondsRef.current,
        elapsedSeconds: totalElapsedRef.current,
        strictPlayedKeys: Array.from(strictPlayedKeys),
      },
      authUidRef.current,
    );
  }, [phase, iigStage, screenIdx, answers, flagged, strictPlayedKeys, session, screens.length]);

  // Periodic 10-second auto-save while exam timer is running.
  useEffect(() => {
    if (phase !== 'active' || iigStage === 'briefing' || screens.length === 0) return;
    const id = window.setInterval(() => {
      persistDraftNow();
    }, 10_000);
    return () => window.clearInterval(id);
  }, [phase, iigStage, screens.length, persistDraftNow]);

  const currentScreen = screens[screenIdx];

  const isIigListeningActive =
    isIigCbt && phase === 'active' && iigStage === 'listening';
  const isIigReadingActive =
    isIigCbt && phase === 'active' && iigStage === 'reading';
  const isIigBriefing =
    isIigCbt && phase === 'active' && iigStage === 'briefing';
  const isIigTransition =
    isIigCbt && phase === 'active' && iigStage === 'transition';
  const isExamTicking =
    phase === 'active' && (!isIigCbt || iigStage === 'listening' || iigStage === 'reading');

  // Sync displayed Part 5 timer immediately when switching screens.
  useEffect(() => {
    if (!currentScreen) return;
    setActiveScreenSeconds(elapsedByScreenRef.current[currentScreen.key] ?? 0);
  }, [currentScreen]);

  // Clear auto-advance timer whenever leaving a Listening screen or changing stage/phase.
  useEffect(() => {
    if (!isIigListeningActive) {
      setAutoAdvanceRemaining(null);
    }
  }, [isIigListeningActive]);

  const handleSubmit = useCallback(() => {
    if (submittedRef.current || phaseRef.current !== 'active') return;
    submittedRef.current = true;
    stopAudioCheck();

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
      catalogTestId: session.catalogTestId,
      examFormat: session.examFormat,
      durationSeconds: Math.max(1, totalElapsedRef.current),
      answers: attemptAnswers,
      scaledListening,
      scaledReading,
      scaledTotal,
    };

    recordAttempt(attempt, session.roadmapDay);
    clearExamDraft(authUidRef.current);
    refreshSavedDraft();
    setSubmittedAttempt(attempt);
    setAutoAdvanceRemaining(null);
    setMobileDrawerOpen(false);
    setReviewModalOpen(false);
    setShortcutsModalOpen(false);
    setConfirmExitOpen(false);
    setConfirmSubmitOpen(false);
    setConfirmSubmitStep(1);
    setPhase('report');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [recordAttempt, refreshSavedDraft, screens, session, stopAudioCheck]);

  const handleSubmitRef = useRef(handleSubmit);
  useEffect(() => {
    handleSubmitRef.current = handleSubmit;
  }, [handleSubmit]);

  const clearAutoAdvanceTimer = useCallback(() => {
    autoAdvanceExpectedKeyRef.current = null;
  }, []);

  const enterIigTransition = useCallback(() => {
    clearAutoAdvanceTimer();
    setAutoAdvanceRemaining(null);
    setMobileDrawerOpen(false);
    setReviewModalOpen(false);
    setConfirmExitOpen(false);
    setConfirmSubmitOpen(false);
    setConfirmSubmitStep(1);
    setRemainingSeconds(null);
    setIigStage('transition');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [clearAutoAdvanceTimer]);

  const enterIigReading = useCallback(() => {
    setAutoAdvanceRemaining(null);
    setScreenIdx(firstReadingScreenIdx);
    setRemainingSeconds(readingLimitSeconds);
    setIigStage('reading');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [firstReadingScreenIdx, readingLimitSeconds]);

  const handleStartFromBriefing = useCallback(() => {
    stopAudioCheck();
    setAudioCheckStatus('idle');
    if (hasListening) {
      setScreenIdx(firstListeningScreenIdx);
      setRemainingSeconds(listeningLimitSeconds);
      setIigStage('listening');
    } else if (hasReading) {
      setScreenIdx(firstReadingScreenIdx);
      setRemainingSeconds(readingLimitSeconds);
      setIigStage('reading');
    } else {
      handleSubmitRef.current();
      return;
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [
    stopAudioCheck,
    hasListening,
    hasReading,
    firstListeningScreenIdx,
    firstReadingScreenIdx,
    listeningLimitSeconds,
    readingLimitSeconds,
  ]);

  const advanceFromListeningScreen = useCallback(
    (expectedSessionKey?: string) => {
      if (phaseRef.current !== 'active' || iigStageRef.current !== 'listening') {
        return;
      }
      if (expectedSessionKey && modalOpenRef.current) {
        return;
      }
      const activeKey = screenRef.current
        ? `${session.id}:${screenRef.current.key}`
        : null;
      if (expectedSessionKey && activeKey !== expectedSessionKey) {
        return;
      }
      clearAutoAdvanceTimer();
      setAutoAdvanceRemaining(null);
      const currIdx = screenIdxRef.current;
      const nextIdx = currIdx + 1;
      if (nextIdx <= lastListeningScreenIdx && screens[nextIdx]?.part <= 4) {
        setScreenIdx(nextIdx);
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }
      // Finished the last Listening screen!
      if (hasReading) {
        enterIigTransition();
      } else {
        handleSubmitRef.current();
      }
    },
    [
      session.id,
      clearAutoAdvanceTimer,
      lastListeningScreenIdx,
      screens,
      hasReading,
      enterIigTransition,
    ],
  );

  const advanceFromListeningRef = useRef(advanceFromListeningScreen);
  useEffect(() => {
    advanceFromListeningRef.current = advanceFromListeningScreen;
  }, [advanceFromListeningScreen]);

  const handleListeningTimeoutRef = useRef(() => {});
  useEffect(() => {
    handleListeningTimeoutRef.current = () => {
      clearAutoAdvanceTimer();
      setAutoAdvanceRemaining(null);
      if (hasReading) {
        enterIigTransition();
      } else {
        handleSubmitRef.current();
      }
    };
  }, [clearAutoAdvanceTimer, hasReading, enterIigTransition]);

  // Auto-advance countdown (5s Part 1/2, 8s Part 3/4) after audio completes in IIG Listening.
  // Pauses cleanly whenever Exit/Submit confirmation modal is open so single-pass audio isn't consumed behind a dialog.
  const isIigModalOpen = confirmExitOpen || confirmSubmitOpen || shortcutsModalOpen;
  const isAutoAdvancing = autoAdvanceRemaining !== null && autoAdvanceRemaining > 0;
  useEffect(() => {
    if (!isIigListeningActive || !isAutoAdvancing || isIigModalOpen) return;

    const id = window.setInterval(() => {
      setAutoAdvanceRemaining((prev) => {
        if (prev === null) return null;
        return prev <= 1 ? 0 : prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(id);
  }, [isIigListeningActive, isAutoAdvancing, isIigModalOpen]);

  // Fire auto-advance strictly outside the state updater and only when no confirmation modal is open.
  useEffect(() => {
    if (!isIigListeningActive || isIigModalOpen || autoAdvanceRemaining !== 0) {
      return;
    }
    const expectedKey = autoAdvanceExpectedKeyRef.current ?? undefined;
    const t = window.setTimeout(() => {
      advanceFromListeningRef.current(expectedKey);
    }, 0);
    return () => window.clearTimeout(t);
  }, [isIigListeningActive, isIigModalOpen, autoAdvanceRemaining]);

  const hasActiveCountdown =
    isExamTicking &&
    screens.length > 0 &&
    (isIigCbt
      ? (iigStage === 'listening' ? listeningLimitSeconds : readingLimitSeconds) !== null
      : session.timeLimitSeconds !== null);

  // Unified 1-second active timer (tracks elapsed time, per-screen speed, and section/exam countdown).
  useEffect(() => {
    if (!isExamTicking || screens.length === 0) return;

    const intervalId = window.setInterval(() => {
      totalElapsedRef.current += 1;
      setElapsedDisplay(totalElapsedRef.current);

      const scr = screenRef.current;
      if (scr) {
        const allAnswered = scr.questions.every((q) =>
          Boolean(answersRef.current[q.id]),
        );
        const shouldCountScreen = !(session.immediateFeedback && allAnswered);
        if (shouldCountScreen) {
          const nextSec = (elapsedByScreenRef.current[scr.key] ?? 0) + 1;
          elapsedByScreenRef.current[scr.key] = nextSec;
          setActiveScreenSeconds(nextSec);
        }
      }

      if (hasActiveCountdown) {
        setRemainingSeconds((prev) => {
          if (prev === null) return null;
          return prev <= 1 ? 0 : prev - 1;
        });
      }
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [isExamTicking, hasActiveCountdown, screens.length, session.immediateFeedback]);

  // Trigger 00:00 expiry cleanly outside the state updater so StrictMode never double-fires.
  useEffect(() => {
    if (!hasActiveCountdown || remainingSeconds !== 0 || submittedRef.current) {
      return;
    }
    const t = window.setTimeout(() => {
      if (submittedRef.current || phaseRef.current !== 'active') return;
      if (isIigCbt && iigStageRef.current === 'listening') {
        handleListeningTimeoutRef.current();
      } else {
        handleSubmitRef.current();
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [hasActiveCountdown, remainingSeconds, isIigCbt, iigStage]);

  const answeredCount = useMemo(
    () => session.questions.filter((q) => Boolean(answers[q.id])).length,
    [session.questions, answers],
  );

  const listeningAnsweredCount = useMemo(
    () => listeningQuestions.filter((q) => Boolean(answers[q.id])).length,
    [listeningQuestions, answers],
  );

  const isScreenLocked = useCallback(
    (targetScreenIdx: number): boolean => {
      if (phase !== 'active' || !isIigCbt) return false;
      if (iigStage === 'listening') {
        return targetScreenIdx !== screenIdx;
      }
      if (iigStage === 'reading') {
        return (screens[targetScreenIdx]?.part ?? 0) <= 4;
      }
      return true;
    },
    [phase, isIigCbt, iigStage, screenIdx, screens],
  );

  const isQuestionLocked = useCallback(
    (q: Question): boolean => {
      const targetIdx = screenIndexByQuestionId[q.id];
      if (targetIdx === undefined) return false;
      return isScreenLocked(targetIdx);
    },
    [screenIndexByQuestionId, isScreenLocked],
  );

  const selectChoice = useCallback(
    (q: Question, choiceKey: ChoiceKey) => {
      if (phase !== 'active') return;
      if (isIigBriefing || isIigTransition) return;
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
    [phase, isIigBriefing, isIigTransition, session.immediateFeedback, answers],
  );

  const toggleFlagForScreen = useCallback(() => {
    if (isIigListeningActive || isIigBriefing || isIigTransition) return;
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
  }, [isIigListeningActive, isIigBriefing, isIigTransition]);

  const toggleFlagQuestion = useCallback(
    (questionId: string) => {
      if (isIigListeningActive || isIigBriefing || isIigTransition) return;
      setFlagged((prev) => {
        const next = new Set(prev);
        if (next.has(questionId)) {
          next.delete(questionId);
        } else {
          next.add(questionId);
        }
        return next;
      });
    },
    [isIigListeningActive, isIigBriefing, isIigTransition],
  );

  const goToScreen = useCallback(
    (nextIdx: number) => {
      if (isIigListeningActive) return;
      const minIdx = isIigReadingActive ? firstReadingScreenIdx : 0;
      const maxIdx = screens.length - 1;
      const clamped = Math.max(minIdx, Math.min(maxIdx, nextIdx));
      setScreenIdx(clamped);
      setMobileDrawerOpen(false);
      setReviewModalOpen(false);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [isIigListeningActive, isIigReadingActive, firstReadingScreenIdx, screens.length],
  );

  const handleSaveDraftAndExit = useCallback(() => {
    saveExamDraft(buildDraftSnapshot(), authUidRef.current);
    showToast('Đã lưu nháp bài thi. Bạn có thể tiếp tục bất cứ lúc nào!', 'ok');
    exitSession();
  }, [buildDraftSnapshot, showToast, exitSession]);

  const handleDiscardAndExit = useCallback(() => {
    clearExamDraft(authUidRef.current);
    exitSession();
  }, [exitSession]);

  const requestExit = useCallback(() => {
    stopAudioCheck();
    if (
      phase === 'active' &&
      screens.length > 0 &&
      !isIigBriefing &&
      (answeredCount > 0 || isExamTicking)
    ) {
      setConfirmExitOpen(true);
      return;
    }
    exitSession();
  }, [
    stopAudioCheck,
    phase,
    screens.length,
    isIigBriefing,
    answeredCount,
    isExamTicking,
    exitSession,
  ]);

  const requestSubmit = useCallback(() => {
    if (submittedRef.current || phaseRef.current !== 'active') return;
    if (isIigListeningActive) {
      setConfirmSubmitStep(1);
      setConfirmSubmitOpen(true);
      return;
    }
    const unanswered = session.questions.length - answeredCount;
    const isTimedExam =
      (isIigCbt || session.timeLimitSeconds !== null) && !session.immediateFeedback;
    if (unanswered > 0 || isTimedExam) {
      setConfirmSubmitStep(1);
      setConfirmSubmitOpen(true);
      return;
    }
    handleSubmit();
  }, [
    answeredCount,
    handleSubmit,
    isIigCbt,
    isIigListeningActive,
    session.immediateFeedback,
    session.questions.length,
    session.timeLimitSeconds,
  ]);

  const handleReturnToLibrary = useCallback(() => {
    stopAudioCheck();
    setSelectedTestId(null);
    setActiveTab('library');
    exitSession();
  }, [stopAudioCheck, setSelectedTestId, setActiveTab, exitSession]);

  // Keyboard shortcuts (strictly locks ArrowLeft / P / F / Space / H appropriately)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (shortcutsModalOpen) {
          setShortcutsModalOpen(false);
        } else if (confirmSubmitOpen) {
          setConfirmSubmitOpen(false);
          setConfirmSubmitStep(1);
        } else if (confirmExitOpen) {
          setConfirmExitOpen(false);
        } else if (reviewModalOpen) {
          setReviewModalOpen(false);
        } else if (mobileDrawerOpen) {
          setMobileDrawerOpen(false);
        }
        return;
      }

      if (
        phase === 'report' ||
        isIigBriefing ||
        isIigTransition ||
        confirmExitOpen ||
        confirmSubmitOpen ||
        reviewModalOpen
      ) {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;

      const key = event.key;
      const lower = key.toLowerCase();

      if (key === '?') {
        event.preventDefault();
        setShortcutsModalOpen((prev) => !prev);
        return;
      }

      if (shortcutsModalOpen) return;

      if (event.code === 'Space' || key === ' ') {
        const tag = (event.target as HTMLElement | null)?.tagName;
        if (
          !isIigCbt &&
          currentScreen &&
          currentScreen.part <= 4 &&
          tag !== 'BUTTON' &&
          tag !== 'A'
        ) {
          event.preventDefault();
          listeningPlayerRef.current?.togglePlayPause();
        }
        return;
      }

      if (lower === 'h') {
        const highlighterAllowed = !isIigCbt || phase === 'review';
        if (
          highlighterAllowed &&
          currentScreen &&
          (currentScreen.part === 6 || currentScreen.part === 7)
        ) {
          event.preventDefault();
          setPassageHighlighterOn((prev) => !prev);
        }
        return;
      }

      if (key === 'ArrowRight' || lower === 'n') {
        event.preventDefault();
        if (isIigListeningActive) {
          advanceFromListeningScreen();
        } else {
          goToScreen(screenIdx + 1);
        }
        return;
      }

      if (key === 'ArrowLeft' || lower === 'p') {
        if (isIigListeningActive) return;
        event.preventDefault();
        goToScreen(screenIdx - 1);
        return;
      }

      if (lower === 'f') {
        if (isIigListeningActive) return;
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
    reviewModalOpen,
    shortcutsModalOpen,
    mobileDrawerOpen,
    phase,
    isIigCbt,
    isIigBriefing,
    isIigTransition,
    isIigListeningActive,
    screenIdx,
    currentScreen,
    advanceFromListeningScreen,
    goToScreen,
    toggleFlagForScreen,
    selectChoice,
  ]);

  const cycleFontSize = (delta: -1 | 1) => {
    const idx = FONT_SIZES.indexOf(state.fontSize);
    const nextIdx = Math.max(0, Math.min(FONT_SIZES.length - 1, idx + delta));
    setFontSize(FONT_SIZES[nextIdx]);
  };

  const handleIigPlaybackDone = useCallback(
    (completedSessionKey: string, qPart: PartNumber) => {
      setStrictPlayedKeys((prev) => new Set(prev).add(completedSessionKey));
      if (!isIigListeningActive) return;
      if (autoAdvanceStartedKeysRef.current.has(completedSessionKey)) return;
      autoAdvanceStartedKeysRef.current.add(completedSessionKey);
      autoAdvanceExpectedKeyRef.current = completedSessionKey;
      const delaySec = qPart === 1 || qPart === 2 ? 5 : 8;
      setAutoAdvanceRemaining(delaySec);
    },
    [isIigListeningActive],
  );

  // Report statistics memoized cleanly
  const reportStats = useMemo(() => {
    if (!submittedAttempt) return null;
    const total = submittedAttempt.answers.length;
    const correct = submittedAttempt.answers.filter((a) => a.correct).length;
    const skipped = submittedAttempt.answers.filter((a) => a.selected === null).length;
    const wrong = total - correct - skipped;
    const accuracyPct = total > 0 ? Math.round((correct / total) * 100) : 0;

    const partBreakdown = PART_ORDER.map((part) => {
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
    }).filter((x): x is NonNullable<typeof x> => x !== null);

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
      wrong,
      skipped,
      accuracyPct,
      partBreakdown,
      weakestTraps,
      wrongQuestions,
      p5Stat,
      p7Stat,
    };
  }, [submittedAttempt, session.questions]);

  // Review Overview modal question list (Reading-only in IIG Reading stage; full list in Study4/Review)
  const reviewModalQuestions = useMemo(() => {
    if (isIigReadingActive) return readingQuestions;
    return session.questions;
  }, [isIigReadingActive, readingQuestions, session.questions]);

  const reviewModalCounts = useMemo(() => {
    let unanswered = 0;
    let flaggedCount = 0;
    for (const q of reviewModalQuestions) {
      if (!answers[q.id]) unanswered += 1;
      if (flagged.has(q.id)) flaggedCount += 1;
    }
    return { total: reviewModalQuestions.length, unanswered, flagged: flaggedCount };
  }, [reviewModalQuestions, answers, flagged]);

  const filteredReviewModalQuestions = useMemo(() => {
    return reviewModalQuestions.filter((q) => {
      if (reviewModalFilter === 'unanswered') return !answers[q.id];
      if (reviewModalFilter === 'flagged') return flagged.has(q.id);
      return true;
    });
  }, [reviewModalQuestions, reviewModalFilter, answers, flagged]);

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

  // ==================== IIG STAGE 1: PRE-TEST AUDIO CHECK & BRIEFING ====================
  if (isIigBriefing) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
        <header className="border-b border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto flex h-14 max-w-[960px] items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex shrink-0 items-center rounded-md bg-[var(--accent)] px-2 py-0.5 font-score text-[11px] font-bold text-[var(--accent-ink)]">
                IIG CBT
              </span>
              <h1 className="truncate text-[14.5px] font-bold text-[var(--ink)]">
                {session.title}
              </h1>
            </div>
            <button
              type="button"
              onClick={requestExit}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} />
              Quay lại
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-[820px] px-4 py-8 sm:px-6 sm:py-10 space-y-6">
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 space-y-6">
            <div className="space-y-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent)] bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--accent)]">
                <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2} />
                Mô phỏng phòng thi máy tính IIG Việt Nam
              </span>
              <h2 className="text-[22px] sm:text-[26px] font-bold leading-snug text-[var(--ink)]">
                Kiểm tra tai nghe &amp; Hướng dẫn trước khi bắt đầu
              </h2>
              <p className="text-[14px] leading-relaxed text-[var(--muted)]">
                Đồng hồ tính giờ chỉ bắt đầu chạy sau khi bạn nhấn nút bắt đầu bên dưới. Hãy kiểm tra âm lượng tai nghe trước khi vào bài thi.
              </p>
            </div>

            {/* Audio check card */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                    <Headphones className="h-5 w-5" strokeWidth={2} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14.5px] font-bold text-[var(--ink)]">
                      Kiểm tra âm thanh &amp; tai nghe
                    </div>
                    <div className="text-[12.5px] text-[var(--muted)]">
                      Phát chuông kiểm tra và câu đọc mẫu tiếng Anh ở tốc độ 1.0x.
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleRunAudioCheck}
                    className="inline-flex items-center gap-2 rounded-lg border border-[var(--accent)] bg-[var(--surface)] px-4 py-2 text-[13px] font-bold text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                  >
                    <Volume2 className="h-4 w-4" strokeWidth={2} />
                    Kiểm tra tai nghe &amp; âm lượng
                  </button>
                  {audioCheckStatus === 'playing' && (
                    <button
                      type="button"
                      onClick={() => {
                        stopAudioCheck();
                        setAudioCheckStatus('idle');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[12.5px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <VolumeX className="h-4 w-4" strokeWidth={2} />
                      Dừng
                    </button>
                  )}
                </div>
              </div>

              {audioCheckStatus === 'playing' && (
                <div className="flex items-center gap-2.5 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--accent)]">
                  <div aria-hidden="true" className="flex h-4 items-end gap-[2.5px]">
                    <span className="iig-wave-bar h-4 w-[3px] rounded-full bg-[var(--accent)]" />
                    <span
                      className="iig-wave-bar h-4 w-[3px] rounded-full bg-[var(--accent)]"
                      style={{ animationDelay: '180ms' }}
                    />
                    <span
                      className="iig-wave-bar h-4 w-[3px] rounded-full bg-[var(--accent)]"
                      style={{ animationDelay: '320ms' }}
                    />
                  </div>
                  <span>Đang phát âm kiểm tra: &ldquo;{AUDIO_CHECK_SENTENCE}&rdquo;</span>
                </div>
              )}

              {audioCheckStatus === 'ok' && (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--ok-border)] bg-[var(--ok-bg)] px-3.5 py-2.5 text-[13px] font-semibold text-[var(--ok-text)]">
                  <CheckCircle2 className="h-4.5 w-4.5 shrink-0" strokeWidth={2.2} />
                  <span>Âm thanh hoạt động bình thường. Bạn đã sẵn sàng làm bài!</span>
                </div>
              )}

              {audioCheckStatus === 'unavailable' && (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--warn-text)]">
                  <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2} />
                  <span>Trình duyệt chưa hỗ trợ phát giọng mẫu. Khi vào bài vẫn sẽ thử phát audio gốc MP3.</span>
                </div>
              )}
            </div>

            {/* 2-part IIG exam structure box */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div
                className={`rounded-xl border p-4 sm:p-5 space-y-2.5 ${
                  hasListening
                    ? 'border-[var(--border)] bg-[var(--surface)]'
                    : 'border-dashed border-[var(--border)] bg-[var(--bg)] opacity-60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--ink)]">
                    <Headphones className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                    Phần 1: Listening
                  </span>
                  <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-score text-[11px] font-bold text-[var(--accent)]">
                    {hasListening
                      ? `${formatMinutesLabel(listeningLimitSeconds)} · ${listeningQuestions.length} câu`
                      : 'Không có'}
                  </span>
                </div>
                {hasListening ? (
                  <ul className="space-y-1.5 text-[13px] leading-relaxed text-[var(--muted)]">
                    <li>• Audio phát tự động <strong className="text-[var(--ink)]">1 lượt duy nhất</strong> (1.0x).</li>
                    <li>• Tự chuyển câu sau <strong className="text-[var(--ink)]">5 giây</strong> (Part 1–2) hoặc <strong className="text-[var(--ink)]">8 giây</strong> (Part 3–4).</li>
                    <li>• <strong className="text-[var(--ink)]">KHÔNG thể quay lại</strong> sửa câu trước, không gắn cờ Review.</li>
                    <li>• Part 1–2 ẩn toàn bộ chữ phương án A–D / A–C.</li>
                  </ul>
                ) : (
                  <p className="text-[12.5px] text-[var(--muted)]">
                    Bộ đề này chỉ gồm phần Reading, hệ thống sẽ chuyển thẳng vào phần Đọc.
                  </p>
                )}
              </div>

              <div
                className={`rounded-xl border p-4 sm:p-5 space-y-2.5 ${
                  hasReading
                    ? 'border-[var(--border)] bg-[var(--surface)]'
                    : 'border-dashed border-[var(--border)] bg-[var(--bg)] opacity-60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--ink)]">
                    <BookOpenCheck className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                    Phần 2: Reading
                  </span>
                  <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-score text-[11px] font-bold text-[var(--accent)]">
                    {hasReading
                      ? `${formatMinutesLabel(readingLimitSeconds)} · ${readingQuestions.length} câu`
                      : 'Không có'}
                  </span>
                </div>
                {hasReading ? (
                  <ul className="space-y-1.5 text-[13px] leading-relaxed text-[var(--muted)]">
                    <li>• Tách riêng đồng hồ Đọc sau khi khóa Listening.</li>
                    <li>• Tự do di chuyển qua lại giữa <strong className="text-[var(--ink)]">Part 5, 6, 7</strong>.</li>
                    <li>• Hỗ trợ <strong className="text-[var(--ink)]">Mark for Review</strong> và bảng tổng quan lọc câu.</li>
                    <li>• Không bật bút đánh dấu văn bản (đúng chuẩn IIG CBT).</li>
                  </ul>
                ) : (
                  <p className="text-[12.5px] text-[var(--muted)]">
                    Bộ đề này chỉ gồm phần Listening, nộp bài tự động khi hết phần Nghe.
                  </p>
                )}
              </div>
            </div>

            {/* Footer buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-5">
              <button
                type="button"
                onClick={requestExit}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" strokeWidth={2} />
                Quay lại
              </button>

              <button
                type="button"
                onClick={handleStartFromBriefing}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-6 py-3 text-[14.5px] font-bold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                {hasListening ? 'BẮT ĐẦU PHẦN LISTENING' : 'BẮT ĐẦU PHẦN READING'}
                <ArrowRight className="h-4.5 w-4.5" strokeWidth={2.2} />
              </button>
            </div>
          </section>
        </main>
      </div>
    );
  }

  // ==================== IIG STAGE 3: TRANSITION (LISTENING LOCKED -> READING) ====================
  if (isIigTransition) {
    return (
      <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--ink)]">
        <header className="border-b border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto flex h-14 max-w-[960px] items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex shrink-0 items-center rounded-md bg-[var(--accent)] px-2 py-0.5 font-score text-[11px] font-bold text-[var(--accent-ink)]">
                IIG CBT
              </span>
              <h1 className="truncate text-[14.5px] font-bold text-[var(--ink)]">
                {session.title}
              </h1>
            </div>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-[680px] flex-1 flex-col justify-center px-4 py-12 sm:px-6">
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-7 sm:p-9 text-center space-y-6">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]">
              <Lock className="h-7 w-7" strokeWidth={2} />
            </div>

            <div className="space-y-2">
              <span className="inline-flex items-center rounded-md bg-[var(--surface-subtle)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--muted)]">
                Hoàn thành phần Listening — Chuẩn bị vào Reading
              </span>
              <h2 className="text-[22px] font-bold text-[var(--ink)]">
                Bạn đã hoàn thành phần Listening (đã khóa đáp án).
              </h2>
              <p className="mx-auto max-w-[52ch] text-[14px] leading-relaxed text-[var(--muted)]">
                Đáp án phần Nghe đã được khóa vĩnh viễn theo đúng quy chế IIG CBT. Đồng hồ phần Reading chưa bắt đầu chạy cho tới khi bạn nhấn nút bên dưới.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 text-left">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
                <div className="text-[12px] font-semibold text-[var(--muted)]">
                  Listening đã trả lời
                </div>
                <div className="mt-1 font-score text-[24px] font-bold text-[var(--ink)]">
                  {listeningAnsweredCount} / {listeningQuestions.length}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
                <div className="text-[12px] font-semibold text-[var(--muted)]">
                  Thời gian Reading
                </div>
                <div className="mt-1 font-score text-[24px] font-bold text-[var(--accent)]">
                  {formatMinutesLabel(readingLimitSeconds)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={enterIigReading}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-6 py-3 text-[14.5px] font-bold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                BẮT ĐẦU PHẦN READING
                <ArrowRight className="h-4.5 w-4.5" strokeWidth={2.2} />
              </button>
            </div>
          </section>
        </main>
      </div>
    );
  }

  // ==================== POST-SESSION STUDY4 + IIG INSTANT RESULT SCREEN ====================
  if (phase === 'report' && submittedAttempt && reportStats) {
    const hasBothSections =
      submittedAttempt.scaledListening !== undefined &&
      submittedAttempt.scaledReading !== undefined &&
      submittedAttempt.scaledTotal !== undefined;
    const totalDelta = hasBothSections
      ? submittedAttempt.scaledTotal! - state.targetScore
      : null;

    const filteredAnswerItems = session.questions
      .map((q, idx) => ({
        q,
        num: idx + 1,
        ans: submittedAttempt.answers.find((a) => a.questionId === q.id),
      }))
      .filter(({ ans }) => {
        if (reportKeyFilter === 'correct') return Boolean(ans?.correct);
        if (reportKeyFilter === 'wrong') return Boolean(ans && ans.selected !== null && !ans.correct);
        if (reportKeyFilter === 'skipped') return !ans || ans.selected === null;
        return true;
      });

    const toggleExpandReportQ = (qid: string) => {
      setExpandedReportQIds((prev) => {
        const next = new Set(prev);
        if (next.has(qid)) next.delete(qid);
        else next.add(qid);
        return next;
      });
    };

    const jumpToReviewQuestion = (qid: string) => {
      const idx = screenIndexByQuestionId[qid] ?? 0;
      setScreenIdx(idx);
      setPhase('review');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    };

    return (
      <div className="min-h-screen bg-[var(--bg)] pb-14 text-[var(--ink)]">
        <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--surface)]">
          <div className="mx-auto flex h-14 max-w-[1120px] items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-2 min-w-0">
              {session.examFormat === 'iig-cbt' && (
                <span className="shrink-0 rounded bg-[var(--accent)] px-1.5 py-0.5 font-score text-[10.5px] font-bold text-[var(--accent-ink)]">
                  IIG CBT
                </span>
              )}
              <div className="truncate text-[14.5px] font-bold text-[var(--ink)]">
                Kết quả bài thi · {session.title}
              </div>
            </div>
            <button
              type="button"
              onClick={handleReturnToLibrary}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <Home className="h-4 w-4" strokeWidth={1.8} />
              Thư viện đề thi
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-[1060px] space-y-6 px-4 pt-6 sm:px-6">
          {/* IIG-Style Score Banner */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--accent)]">
                  {hasBothSections
                    ? session.examFormat === 'iig-cbt'
                      ? 'Báo cáo điểm quy đổi IIG CBT (990)'
                      : 'Báo cáo điểm quy đổi ước tính (990)'
                    : 'Báo cáo luyện tập (theo % chính xác)'}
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

              {totalDelta !== null && (
                <span
                  className={`rounded-md border px-2.5 py-1 font-score text-[12px] font-bold ${
                    totalDelta >= 0
                      ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]'
                      : 'border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)]'
                  }`}
                >
                  {totalDelta >= 0
                    ? `Vượt mốc ${state.targetScore} (+${totalDelta}đ)`
                    : `Còn ${Math.abs(totalDelta)}đ để đạt mốc ${state.targetScore}`}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {hasBothSections ? (
                <>
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:p-5">
                    <div className="text-[12px] font-semibold text-[var(--muted)]">
                      Listening
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-score text-[34px] font-bold leading-none text-[var(--ink)]">
                        {submittedAttempt.scaledListening}
                      </span>
                      <span className="font-score text-[15px] text-[var(--muted)]">/ 495</span>
                    </div>
                    <div className="mt-2 font-score text-[11.5px] text-[var(--muted)]">
                      Mốc mục tiêu: 385
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:p-5">
                    <div className="text-[12px] font-semibold text-[var(--muted)]">
                      Reading
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-score text-[34px] font-bold leading-none text-[var(--ink)]">
                        {submittedAttempt.scaledReading}
                      </span>
                      <span className="font-score text-[15px] text-[var(--muted)]">/ 495</span>
                    </div>
                    <div className="mt-2 font-score text-[11.5px] text-[var(--muted)]">
                      Mốc mục tiêu: 315
                    </div>
                  </div>

                  <div className="rounded-xl border-2 border-[var(--accent)] bg-[var(--accent-soft)] p-4 sm:p-5">
                    <div className="text-[12px] font-bold text-[var(--accent)]">
                      Tổng điểm quy đổi
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-score text-[38px] font-bold leading-none text-[var(--ink)]">
                        {submittedAttempt.scaledTotal}
                      </span>
                      <span className="font-score text-[15px] text-[var(--muted)]">/ 990</span>
                    </div>
                    <div className="mt-2 font-score text-[11.5px] font-semibold text-[var(--accent)]">
                      Mục tiêu cá nhân: {state.targetScore}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="rounded-xl border-2 border-[var(--accent)] bg-[var(--accent-soft)] p-4 sm:p-5 md:col-span-2">
                    <div className="text-[12px] font-bold text-[var(--accent)]">
                      Độ chính xác phần luyện tập
                    </div>
                    <div className="mt-1 flex items-baseline gap-2.5">
                      <span className="font-score text-[38px] font-bold leading-none text-[var(--ink)]">
                        {reportStats.accuracyPct}%
                      </span>
                      <span className="font-score text-[15px] text-[var(--muted)]">
                        ({reportStats.correct} / {reportStats.total} câu đúng)
                      </span>
                    </div>
                    <p className="mt-2 text-[12.5px] text-[var(--muted)]">
                      Phiên chỉ gồm 1 kỹ năng nên hiển thị % chính xác thay vì điểm quy đổi 990.
                    </p>
                  </div>

                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:p-5">
                    <div className="text-[12px] font-semibold text-[var(--muted)]">
                      {submittedAttempt.scaledListening !== undefined
                        ? 'Listening ước tính'
                        : 'Reading ước tính'}
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="font-score text-[32px] font-bold leading-none text-[var(--ink)]">
                        {submittedAttempt.scaledListening ?? submittedAttempt.scaledReading ?? '—'}
                      </span>
                      <span className="font-score text-[14px] text-[var(--muted)]">/ 495</span>
                    </div>
                    <div className="mt-2 font-score text-[11.5px] text-[var(--muted)]">
                      {submittedAttempt.scaledListening !== undefined
                        ? 'Mốc mục tiêu: 385'
                        : 'Mốc mục tiêu: 315'}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Study4 4-box Metric Strip */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-3">
                <div className="text-[11.5px] font-semibold text-[var(--muted)]">
                  Kết quả làm bài
                </div>
                <div className="mt-1 font-score text-[20px] font-bold text-[var(--ink)]">
                  {reportStats.correct}/{reportStats.total}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-3">
                <div className="text-[11.5px] font-semibold text-[var(--muted)]">
                  Độ chính xác
                </div>
                <div className="mt-1 font-score text-[20px] font-bold text-[var(--accent)]">
                  {reportStats.accuracyPct}%
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-3">
                <div className="text-[11.5px] font-semibold text-[var(--muted)]">
                  Thời gian hoàn thành
                </div>
                <div className="mt-1 font-score text-[20px] font-bold text-[var(--ink)]">
                  {formatDurationHuman(submittedAttempt.durationSeconds)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-3">
                <div className="text-[11.5px] font-semibold text-[var(--muted)]">
                  Đúng / Sai / Bỏ qua
                </div>
                <div className="mt-1 font-score text-[18px] font-bold">
                  <span className="text-[var(--ok-text)]">{reportStats.correct}</span>
                  <span className="mx-1 text-[var(--muted)]">/</span>
                  <span className="text-[var(--err-text)]">{reportStats.wrong}</span>
                  <span className="mx-1 text-[var(--muted)]">/</span>
                  <span className="text-[var(--muted)]">{reportStats.skipped}</span>
                </div>
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-5">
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
                Xem chi tiết &amp; Chữa bài (từng màn hình)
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
                onClick={handleReturnToLibrary}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-[14px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                <Home className="h-4 w-4" strokeWidth={1.8} />
                Quay lại Thư viện đề thi
              </button>
            </div>
          </section>

          {/* Per-Part Analysis Table + Weak Traps & Pace */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden lg:col-span-8">
              <div className="border-b border-[var(--border)] px-5 py-4">
                <h2 className="text-[15px] font-bold text-[var(--ink)]">
                  Phân tích theo từng Part (1–7)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-bold uppercase tracking-wide text-[var(--muted)]">
                      <th scope="col" className="px-4 py-2.5">Part</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Đúng</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Chính xác</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Mốc 700</th>
                      <th scope="col" className="px-3 py-2.5 text-right">TB/câu</th>
                      <th scope="col" className="px-4 py-2.5 w-[120px] hidden sm:table-cell">Tiến độ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {reportStats.partBreakdown.map((item) => {
                      const meetsTarget = item.accuracyPct >= item.targetPct;
                      return (
                        <tr key={item.part} className="hover:bg-[var(--bg)]/60">
                          <td className="px-4 py-3 font-semibold text-[var(--ink)]">
                            Part {item.part}{' '}
                            <span className="font-normal text-[var(--muted)]">
                              · {PART_META_VI[item.part].name}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right font-score text-[var(--ink)] whitespace-nowrap">
                            {item.correct}/{item.total}
                          </td>
                          <td
                            className="px-3 py-3 text-right font-score font-bold whitespace-nowrap"
                            style={{
                              color: meetsTarget ? 'var(--ok-text)' : 'var(--err-text)',
                            }}
                          >
                            {item.accuracyPct}%
                          </td>
                          <td className="px-3 py-3 text-right font-score text-[var(--muted)] whitespace-nowrap">
                            ≥{item.targetPct}%
                          </td>
                          <td className="px-3 py-3 text-right font-score text-[var(--muted)] whitespace-nowrap">
                            {item.avgSec}s
                          </td>
                          <td className="px-4 py-3 hidden sm:table-cell">
                            <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${item.accuracyPct}%`,
                                  backgroundColor: meetsTarget
                                    ? 'var(--ok-border)'
                                    : 'var(--accent)',
                                }}
                              />
                              <span
                                aria-hidden="true"
                                className="absolute inset-y-0 w-[2px] bg-[var(--ink)]/50"
                                style={{ left: `${item.targetPct}%` }}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="space-y-5 lg:col-span-4">
              {(reportStats.p5Stat || reportStats.p7Stat) && (
                <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
                  <div className="flex items-center gap-2 text-[14.5px] font-bold text-[var(--ink)]">
                    <Gauge className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                    Tốc độ làm bài Reading
                  </div>
                  <div className="mt-3.5 space-y-2.5">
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

          {/* Study4 Quick Answer Key & Inline Expandable Detail List */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15.5px] font-bold text-[var(--ink)]">
                  Đáp án nhanh &amp; Giải thích chi tiết
                </h2>
                <p className="text-[12.5px] text-[var(--muted)]">
                  Bấm <strong className="text-[var(--ink)]">Chi tiết</strong> để xem giải thích ngay tại đây hoặc nhảy tới câu chữa đầy đủ.
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Lọc đáp án"
                className="flex flex-wrap items-center gap-1.5"
              >
                {(
                  [
                    { id: 'all', label: `Tất cả (${reportStats.total})` },
                    { id: 'correct', label: `Đúng (${reportStats.correct})` },
                    { id: 'wrong', label: `Sai (${reportStats.wrong})` },
                    { id: 'skipped', label: `Bỏ qua (${reportStats.skipped})` },
                  ] as const
                ).map((tab) => {
                  const active = reportKeyFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setReportKeyFilter(tab.id)}
                      className={`rounded-lg border px-3 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredAnswerItems.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] px-4 py-8 text-center text-[13px] text-[var(--muted)]">
                Không có câu hỏi nào ở nhóm lọc này.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {filteredAnswerItems.map(({ q, num, ans }) => {
                  const isExpanded = expandedReportQIds.has(q.id);
                  const picked = ans?.selected ?? null;
                  const isCorrect = Boolean(ans?.correct);
                  const isSkipped = picked === null;

                  return (
                    <div
                      key={q.id}
                      className="rounded-xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center gap-2 min-w-0 text-[12.5px]">
                          <span
                            className={`inline-flex h-6 min-w-[26px] shrink-0 items-center justify-center rounded-md px-1.5 font-score text-[11.5px] font-bold ${
                              isSkipped
                                ? 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                                : isCorrect
                                  ? 'bg-[var(--ok-bg)] text-[var(--ok-text)] border border-[var(--ok-border)]'
                                  : 'bg-[var(--err-bg)] text-[var(--err-text)] border border-[var(--err-border)]'
                            }`}
                          >
                            {num}
                          </span>
                          <span className="text-[var(--ink)]">
                            Đáp án đúng: <strong className="font-score text-[var(--accent)]">{q.answer}</strong>
                          </span>
                          <span className="text-[var(--muted)]">·</span>
                          <span
                            className={`font-medium ${
                              isSkipped
                                ? 'text-[var(--muted)]'
                                : isCorrect
                                  ? 'text-[var(--ok-text)]'
                                  : 'text-[var(--err-text)]'
                            }`}
                          >
                            {isSkipped ? (
                              'Chưa chọn'
                            ) : (
                              <>
                                Bạn chọn: <strong className="font-score">{picked}</strong>{' '}
                                {isCorrect ? '✓' : '✗'}
                              </>
                            )}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleExpandReportQ(q.id)}
                          aria-expanded={isExpanded}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11.5px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                        >
                          Chi tiết
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" strokeWidth={2} />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
                          )}
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded bg-[var(--surface-subtle)] px-2 py-0.5 font-semibold text-[var(--muted)]">
                              Part {q.part} · {PART_META_VI[q.part].name}
                            </span>
                            <span className="rounded bg-[var(--surface-subtle)] px-2 py-0.5 font-medium text-[var(--muted)]">
                              {TRAP_LABELS_VI[q.trapType]}
                            </span>
                          </div>

                          {q.prompt && (
                            <p className="text-[13px] font-semibold text-[var(--ink)] leading-snug">
                              {q.prompt}
                            </p>
                          )}

                          <p className="text-[13px] leading-relaxed text-[var(--ink)]">
                            {renderExplanationText(q.vnExplanation)}
                          </p>

                          {q.paraphrasePairs && q.paraphrasePairs.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {q.paraphrasePairs.map((pair, pIdx) => (
                                <span
                                  key={pIdx}
                                  className="inline-flex flex-wrap items-center gap-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11.5px]"
                                >
                                  <span>{pair.source}</span>
                                  <span className="font-bold text-[var(--accent)]">⇄</span>
                                  <span className="font-semibold text-[var(--accent)]">
                                    {pair.target}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}

                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => jumpToReviewQuestion(q.id)}
                              className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--accent)] hover:underline cursor-pointer"
                            >
                              Nhảy tới câu chữa đầy đủ
                              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.2} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      </div>
    );
  }

  // ==================== ACTIVE / REVIEW RUNNER WITH STICKY RIGHT-HAND PALETTE ====================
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
    isReviewMode ||
    (!isIigCbt && session.immediateFeedback && allGroupAnswered);

  const timerTone =
    remainingSeconds === null
      ? 'normal'
      : remainingSeconds <= 120
        ? 'danger'
        : remainingSeconds <= 600
          ? 'warn'
          : 'normal';

  const sidebarSectionLabel = isReviewMode
    ? 'Chế độ chữa bài'
    : isIigListeningActive
      ? `Listening (${formatMinutesLabel(listeningLimitSeconds)})`
      : isIigReadingActive
        ? `Reading (${formatMinutesLabel(readingLimitSeconds)})`
        : session.timeLimitSeconds !== null
          ? `Thời gian còn lại`
          : 'Thời gian luyện tập';

  const displayClock =
    remainingSeconds !== null && phase === 'active'
      ? formatClock(remainingSeconds)
      : formatClock(
          isReviewMode && submittedAttempt
            ? submittedAttempt.durationSeconds
            : elapsedDisplay,
        );

  const canGoBack = isIigListeningActive
    ? false
    : isIigReadingActive
      ? screenIdx > firstReadingScreenIdx
      : screenIdx > 0;

  const isLastScreenInSection = isIigListeningActive
    ? screenIdx >= lastListeningScreenIdx
    : screenIdx >= screens.length - 1;

  // Top Part Switcher list
  const topPartTabs = isIigReadingActive
    ? presentParts.filter((p) => p >= 5)
    : isIigListeningActive
      ? presentParts.filter((p) => p <= 4)
      : presentParts;

  const renderPaletteBody = (closeOnJump: boolean) => (
    <div className="flex h-full min-h-0 flex-col">
      {/* Timer + Section label */}
      <div className="border-b border-[var(--border)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11.5px] font-bold uppercase tracking-wide text-[var(--muted)]">
            {sidebarSectionLabel}
          </span>
          {closeOnJump && (
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              aria-label="Đóng bảng câu hỏi"
              className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={2} />
            </button>
          )}
        </div>

        <div
          aria-label={remainingSeconds !== null && phase === 'active' ? 'Thời gian còn lại' : 'Thời gian đã làm'}
          className={`flex items-center justify-center gap-2 rounded-xl border py-2.5 font-score text-[24px] font-bold leading-none ${
            remainingSeconds !== null && phase === 'active' && timerTone === 'danger'
              ? 'border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)]'
              : remainingSeconds !== null && phase === 'active' && timerTone === 'warn'
                ? 'border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)]'
                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]'
          }`}
        >
          <Clock className="h-4.5 w-4.5 opacity-75" strokeWidth={2} />
          {displayClock}
        </div>

        <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
          <span>Tiến độ làm bài</span>
          <strong className="font-score text-[var(--ink)]">
            {answeredCount}/{session.questions.length}
          </strong>
        </div>

        {/* Action buttons */}
        {isReviewMode ? (
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              setPhase('report');
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2.5 text-[13px] font-bold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            Xem báo cáo điểm
          </button>
        ) : isIigListeningActive ? (
          <div className="space-y-2">
            {hasReading && (
              <div className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-[11.5px] font-semibold text-[var(--muted)]">
                <Lock className="h-3.5 w-3.5" strokeWidth={2} />
                Phần Reading đang khóa
              </div>
            )}
            <button
              type="button"
              onClick={requestSubmit}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[12.5px] font-bold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" strokeWidth={2} />
              Nộp bài sớm
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={requestSubmit}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2.5 text-[13.5px] font-bold tracking-wide text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" strokeWidth={2} />
            NỘP BÀI
          </button>
        )}

        {!isIigListeningActive && (
          <button
            type="button"
            onClick={() => {
              setMobileDrawerOpen(false);
              setReviewModalFilter('all');
              setReviewModalOpen(true);
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[12px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
          >
            <ListChecks className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
            Bảng tổng quan (Review)
            {flagged.size > 0 && (
              <span className="rounded bg-[var(--warn-bg)] px-1.5 py-0.5 font-score text-[10.5px] font-bold text-[var(--warn-text)] border border-[var(--warn-border)]">
                {flagged.size}
              </span>
            )}
          </button>
        )}

        {/* Micro color legend */}
        <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-[10.5px] text-[var(--muted)] pt-0.5">
          {isReviewMode ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-[var(--ok-border)] bg-[var(--ok-bg)]" />
                Đúng
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-[var(--err-border)] bg-[var(--err-bg)]" />
                Sai
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-[var(--border)] bg-[var(--surface-subtle)]" />
                Bỏ qua
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm ring-2 ring-[var(--accent)]" />
                Đang xem
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />
                Đã làm
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-[var(--warn-border)] bg-[var(--warn-bg)]" />
                Gắn cờ ({flagged.size})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm ring-2 ring-[var(--accent)]" />
                Đang xem
              </span>
              {isIigCbt && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm border border-[var(--border)] bg-[var(--surface-subtle)] opacity-60" />
                  Đã khóa
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Scrollable Part-grouped 5-column question grid */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4">
        {presentParts.map((p) => {
          const qs = questionsByPart[p] ?? [];
          const pAnswered = qs.filter((q) => Boolean(answers[q.id])).length;
          const partAllLocked = qs.every((q) => isQuestionLocked(q));

          return (
            <div key={p} className="space-y-1.5">
              <div className="flex items-center justify-between gap-1 px-0.5">
                <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[var(--ink)]">
                  Part {p}
                  {partAllLocked && (
                    <Lock className="h-3 w-3 text-[var(--muted)]" strokeWidth={2} />
                  )}
                </span>
                <span className="font-score text-[10.5px] text-[var(--muted)]">
                  {pAnswered}/{qs.length}
                </span>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {qs.map((q) => {
                  const num = questionNumberById[q.id];
                  const targetScreenIdx = screenIndexByQuestionId[q.id];
                  const isCurrent = targetScreenIdx === screenIdx;
                  const isAns = Boolean(answers[q.id]);
                  const isCorrect = isAns && answers[q.id] === q.answer;
                  const isFlag = !isIigListeningActive && flagged.has(q.id);
                  const locked = isQuestionLocked(q);

                  let btnClass =
                    'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]';
                  if (locked) {
                    btnClass =
                      'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--muted)] opacity-55 cursor-not-allowed';
                  } else if (isReviewMode) {
                    btnClass = !isAns
                      ? 'border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--muted)]'
                      : isCorrect
                        ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]'
                        : 'border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)]';
                  } else if (isAns && isFlag) {
                    btnClass =
                      'border-[var(--warn-border)] bg-[var(--accent)] text-[var(--accent-ink)]';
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
                      disabled={locked}
                      onClick={() => {
                        if (!locked) goToScreen(targetScreenIdx);
                      }}
                      className={`relative flex h-8 items-center justify-center rounded-md border font-score text-[11px] font-bold transition-colors ${
                        locked ? 'cursor-not-allowed' : 'cursor-pointer'
                      } ${btnClass} ${
                        isCurrent
                          ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--surface)] opacity-100'
                          : ''
                      }`}
                      title={`Câu ${num} (Part ${p})${locked ? ' • Đã khóa' : ''}${isFlag ? ' • Gắn cờ' : ''}`}
                    >
                      {num}
                      {isFlag && !locked && (
                        <span
                          aria-hidden="true"
                          className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[var(--warn-border)] ring-1 ring-[var(--surface)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderAutoAdvanceBanner = () => {
    if (!isIigListeningActive || autoAdvanceRemaining === null) return null;
    const totalDelay = part === 1 || part === 2 ? 5 : 8;
    const pct = Math.min(
      100,
      Math.max(0, Math.round(((totalDelay - autoAdvanceRemaining) / totalDelay) * 100)),
    );
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg)] p-3.5 sm:px-4 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[13px] font-bold text-[var(--warn-text)]">
            {isLastScreenInSection
              ? `Hoàn thành câu cuối phần Listening — ${hasReading ? 'chuyển sang màn hình Reading' : 'tự nộp bài'} sau ${autoAdvanceRemaining}s...`
              : `Chốt đáp án — tự chuyển câu sau ${autoAdvanceRemaining}s...`}
          </span>
          <button
            type="button"
            onClick={() => advanceFromListeningScreen()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-[12.5px] font-bold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            {isLastScreenInSection ? 'Hoàn thành Listening' : 'Chuyển tiếp ngay'}
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface)]/70">
          <div
            className="h-full rounded-full bg-[var(--warn-border)] transition-all duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    );
  };

  const renderQuestionCard = (q: Question) => {
    const globalNum = questionNumberById[q.id];
    const selected = answers[q.id] ?? null;
    const isAnswered = selected !== null;
    const showFeedback =
      isReviewMode || (!isIigCbt && session.immediateFeedback && isAnswered);
    const isCorrect = selected === q.answer;
    const isHideChoicePart = q.part === 1 || q.part === 2;
    const showChoiceText = isHideChoicePart
      ? !isIigListeningActive && showFeedback && (choiceTextVisibleByQ[q.id] ?? true)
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
              Part {q.part} · {PART_META_VI[q.part].name}
            </span>
            {showFeedback && (
              <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                {TRAP_LABELS_VI[q.trapType]}
              </span>
            )}
          </div>

          {!isIigListeningActive && (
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
              {isFlagged ? 'Đã gắn cờ' : 'Mark for Review'}
            </button>
          )}
        </div>

        {/* Calm Part 5 20s Speed Coach pace bar (Study4 mode only; strict IIG CBT keeps calm neutral screen) */}
        {q.part === 5 && phase === 'active' && !isIigCbt && (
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

        {/* Question prompt (hidden on Part 1 in IIG Listening and on Part 2 until feedback/review) */}
        {q.part === 1 && isIigListeningActive ? null : q.part === 2 && !showFeedback ? (
          <p className="text-[13.5px] font-medium text-[var(--muted)]">
            {isIigListeningActive
              ? 'Nghe audio và chọn đáp án đúng nhất.'
              : 'Nghe câu hỏi và 3 phương án trả lời (A), (B), (C), sau đó chọn đáp án phù hợp nhất.'}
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
          role={isHideChoicePart && !showChoiceText ? 'radiogroup' : undefined}
          aria-label={`Chọn đáp án câu ${globalNum}`}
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
              phase !== 'active' ||
              (!isIigCbt && session.immediateFeedback && isAnswered);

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
                  role="radio"
                  aria-checked={isPicked}
                  disabled={disabled}
                  onClick={() => selectChoice(q, choice.key)}
                  aria-label={`Chọn đáp án ${choice.key}`}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 px-4 py-5 transition-colors ${
                    disabled ? 'cursor-default' : 'cursor-pointer'
                  } ${cardStyle}`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                      isPicked
                        ? 'border-[var(--accent)] bg-[var(--accent)]'
                        : 'border-[var(--muted)] bg-[var(--surface)]'
                    }`}
                  >
                    {isPicked && (
                      <span className="h-2 w-2 rounded-full bg-[var(--accent-ink)]" />
                    )}
                  </span>
                  <span className="font-score text-[22px] font-bold leading-none">
                    {choice.key}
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
    // Part 1: Photograph + Audio + 4 hidden radio choices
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
                {q.sceneDescription && !isIigListeningActive && (
                  <p className="mt-2 max-w-[60ch] text-[12.5px] text-[var(--muted)] leading-relaxed">
                    {q.sceneDescription}
                  </p>
                )}
              </div>
            )}
          </div>

          <ListeningPlayer
            ref={listeningPlayerRef}
            turns={resolveQuestionAudioTurns(q)}
            accent={q.accent}
            strictExam={isStrictExam}
            iigStrict={isIigListeningActive}
            autoPlay={isIigListeningActive}
            showTranscript={
              isReviewMode ||
              (!isIigCbt && session.immediateFeedback && Boolean(answers[q.id]))
            }
            highlightQuestionIds={[q.id]}
            sessionKey={sessionKey}
            strictCompleted={strictPlayedKeys.has(sessionKey)}
            onPlaybackDone={() => {
              if (isIigListeningActive) {
                handleIigPlaybackDone(sessionKey, 1);
              } else if (isStrictExam) {
                setStrictPlayedKeys((prev) => new Set(prev).add(sessionKey));
              }
            }}
          />

          {renderAutoAdvanceBanner()}
          {renderQuestionCard(q)}
        </div>
      );
    }

    // Part 2: Audio + 3 hidden radio choices
    if (part === 2) {
      const q = currentScreen.questions[0];
      return (
        <div className="mx-auto max-w-[780px] space-y-4">
          <ListeningPlayer
            ref={listeningPlayerRef}
            turns={resolveQuestionAudioTurns(q)}
            accent={q.accent}
            strictExam={isStrictExam}
            iigStrict={isIigListeningActive}
            autoPlay={isIigListeningActive}
            showTranscript={
              isReviewMode ||
              (!isIigCbt && session.immediateFeedback && Boolean(answers[q.id]))
            }
            highlightQuestionIds={[q.id]}
            sessionKey={sessionKey}
            strictCompleted={strictPlayedKeys.has(sessionKey)}
            onPlaybackDone={() => {
              if (isIigListeningActive) {
                handleIigPlaybackDone(sessionKey, 2);
              } else if (isStrictExam) {
                setStrictPlayedKeys((prev) => new Set(prev).add(sessionKey));
              }
            }}
          />

          {renderAutoAdvanceBanner()}
          {renderQuestionCard(q)}
        </div>
      );
    }

    // Part 3 & 4: Audio + optional Graphic + 3 questions visible immediately
    if ((part === 3 || part === 4) && group) {
      const qIds = currentScreen.questions.map((q) => q.id);
      return (
        <div className="space-y-4">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--ink)]">
                Part {part}: {group.title}
              </h2>
              {!showGroupTranscript && !isIigCbt && session.immediateFeedback && (
                <span className="text-[12px] text-[var(--muted)]">
                  Trả lời hết {currentScreen.questions.length} câu để mở lời thoại &amp; bằng chứng
                </span>
              )}
            </div>

            <ListeningPlayer
              ref={listeningPlayerRef}
              turns={group.audioTurns ?? []}
              accent={group.accent}
              strictExam={isStrictExam}
              iigStrict={isIigListeningActive}
              autoPlay={isIigListeningActive}
              showTranscript={showGroupTranscript}
              highlightQuestionIds={qIds}
              sessionKey={sessionKey}
              strictCompleted={strictPlayedKeys.has(sessionKey)}
              onPlaybackDone={() => {
                if (isIigListeningActive) {
                  handleIigPlaybackDone(sessionKey, part);
                } else if (isStrictExam) {
                  setStrictPlayedKeys((prev) => new Set(prev).add(sessionKey));
                }
              }}
            />

            {renderAutoAdvanceBanner()}
          </div>

          {group.graphic ? (
            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
              <div className="xl:col-span-6 xl:sticky xl:top-[116px] xl:max-h-[calc(100vh-192px)] xl:overflow-y-auto xl:pr-1">
                <GraphicRenderer graphic={group.graphic} />
              </div>
              <div className="space-y-4 xl:col-span-6">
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

    // Part 5: Centered single card
    if (part === 5) {
      return (
        <div className="mx-auto max-w-[780px]">
          {renderQuestionCard(currentScreen.questions[0])}
        </div>
      );
    }

    // Part 6 & Part 7: Split-pane reader (highlighter strictly OFF during active IIG CBT)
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

          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
            <div className="xl:col-span-7 xl:sticky xl:top-[116px] xl:max-h-[calc(100vh-196px)] xl:overflow-y-auto xl:pr-1.5">
              <PassageReader
                passages={group.passages ?? []}
                highlightEnabled={!isIigCbt || isReviewMode}
                highlighterOn={passageHighlighterOn}
                onToggleHighlighter={() => setPassageHighlighterOn((v) => !v)}
              />
            </div>

            <div className="space-y-4 xl:col-span-5 xl:max-h-[calc(100vh-196px)] xl:overflow-y-auto xl:pr-1.5">
              {currentScreen.questions.map((q) => renderQuestionCard(q))}
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-[820px] space-y-4">
        {currentScreen.questions.map((q) => renderQuestionCard(q))}
      </div>
    );
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Sticky Focus Mode Header + Top Horizontal Part Bar */}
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
                {isIigCbt && (
                  <span className="shrink-0 rounded bg-[var(--accent)] px-1.5 py-0.5 font-score text-[10px] font-bold text-[var(--accent-ink)]">
                    IIG CBT
                  </span>
                )}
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

          {/* Right: Font switcher, mobile timer, flag, mobile palette toggle, review/submit */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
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

            {/* Compact Timer shown on mobile (< lg); desktop uses persistent right-hand sidebar */}
            {remainingSeconds !== null && phase === 'active' && (
              <div
                aria-label="Thời gian còn lại"
                className={`inline-flex lg:hidden items-center gap-1 rounded-lg border px-2 py-1.5 font-score text-[12px] font-bold ${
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

            {/* Flag screen button (disabled/hidden during IIG Listening) */}
            {!isIigListeningActive && (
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
            )}

            {/* Keyboard shortcuts cheat-sheet button */}
            <button
              type="button"
              onClick={() => setShortcutsModalOpen(true)}
              title="Phím tắt bàn phím (?)"
              aria-label="Phím tắt bàn phím"
              className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] font-score text-[13px] font-bold text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
            >
              ?
            </button>

            {/* Overview Review Modal trigger */}
            {!isIigListeningActive && (
              <button
                type="button"
                onClick={() => {
                  setReviewModalFilter('all');
                  setReviewModalOpen(true);
                }}
                className="hidden sm:inline-flex lg:hidden items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                <ListChecks className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                Review
              </button>
            )}

            {/* Mobile Question Palette Drawer toggle (< lg) */}
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="inline-flex lg:hidden items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <Grid2x2 className="h-3.5 w-3.5" strokeWidth={2} />
              <span className="font-score text-[11px]">
                {answeredCount}/{session.questions.length}
              </span>
            </button>

            {/* Mobile Submit / Back to Report button (< lg) */}
            {isReviewMode ? (
              <button
                type="button"
                onClick={() => setPhase('report')}
                className="inline-flex lg:hidden items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                Báo cáo
              </button>
            ) : (
              <button
                type="button"
                onClick={requestSubmit}
                className="inline-flex lg:hidden items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" strokeWidth={2} />
                {isIigListeningActive ? 'Nộp sớm' : 'Nộp bài'}
              </button>
            )}
          </div>
        </div>

        {/* Top Horizontal Part Switcher Bar */}
        {topPartTabs.length > 0 && (
          <div className="border-t border-[var(--border)] bg-[var(--bg)]/70">
            <div className="mx-auto flex max-w-[1440px] items-center gap-1.5 overflow-x-auto px-3 py-1.5 sm:px-5">
              {topPartTabs.map((p) => {
                const qs = questionsByPart[p] ?? [];
                const pAns = qs.filter((q) => Boolean(answers[q.id])).length;
                const isActive = part === p;
                const targetIdx = firstScreenIndexByPart[p];

                if (isIigListeningActive) {
                  return (
                    <span
                      key={p}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-semibold ${
                        isActive
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] opacity-65'
                      }`}
                    >
                      Part {p}
                      <span className="font-score text-[10.5px] opacity-80">
                        {pAns}/{qs.length}
                      </span>
                    </span>
                  );
                }

                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      if (targetIdx !== undefined) goToScreen(targetIdx);
                    }}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]'
                    }`}
                  >
                    Part {p}
                    <span className="font-score text-[10.5px] opacity-85">
                      {pAns}/{qs.length}
                    </span>
                  </button>
                );
              })}

              {isIigReadingActive && hasListening && (
                <span className="ml-auto hidden sm:inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[var(--muted)]">
                  <Lock className="h-3 w-3" strokeWidth={2} />
                  Listening đã khóa ({listeningAnsweredCount}/{listeningQuestions.length})
                </span>
              )}
            </div>
          </div>
        )}

        {/* Hairline progress rail */}
        <div className="h-[3px] w-full bg-[var(--surface-subtle)]">
          <div
            className="h-full bg-[var(--accent)] transition-all duration-300"
            style={{ width: `${overallProgressPct}%` }}
          />
        </div>
      </header>

      {/* Main Workspace + Study4 Sticky Right-Hand Question Palette (252px on lg+) */}
      <main className="flex-1 mx-auto w-full max-w-[1440px] px-3 py-5 sm:px-5 sm:py-6">
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_252px] lg:gap-5 lg:items-start">
          <div ref={workspaceRef} className="min-w-0">
            {renderCurrentContent()}
          </div>

          <aside
            aria-label="Bảng câu hỏi"
            className="hidden lg:flex lg:flex-col sticky top-[112px] max-h-[calc(100vh-180px)] rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden"
          >
            {renderPaletteBody(false)}
          </aside>
        </div>
      </main>

      {/* Instant Selection Word Helper (strictly OFF during active IIG CBT exams; no paraphrase spoilers before answer!) */}
      <SelectionWordPopover
        containerRef={workspaceRef}
        enabled={!isIigCbt || isReviewMode}
        currentPart={part}
        paraphrasePairs={currentScreen.questions.flatMap((q) =>
          isReviewMode || (session.immediateFeedback && Boolean(answers[q.id]))
            ? (q.paraphrasePairs ?? [])
            : [],
        )}
      />

      {/* Sticky Footer Navigation */}
      <footer className="sticky bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-3 sm:px-5">
          <button
            type="button"
            disabled={!canGoBack}
            onClick={() => goToScreen(screenIdx - 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            {isIigListeningActive ? (
              <>
                <Lock className="h-3.5 w-3.5" strokeWidth={2} />
                Câu trước (đã khóa)
              </>
            ) : (
              <>
                <ArrowLeft className="h-4 w-4" strokeWidth={2} />
                Câu trước
              </>
            )}
          </button>

          <p className="hidden md:block text-[12px] text-[var(--muted)]">
            {isIigListeningActive ? (
              <>
                Chế độ IIG Listening: chỉ chuyển tiếp · Phím{' '}
                <span className="font-score text-[var(--ink)]">→</span> chuyển câu tiếp
              </>
            ) : (
              <>
                Phím tắt: <span className="font-score text-[var(--ink)]">A–D</span> chọn đáp án ·{' '}
                <span className="font-score text-[var(--ink)]">← / →</span> chuyển màn ·{' '}
                <span className="font-score text-[var(--ink)]">F</span> gắn cờ
              </>
            )}
          </p>

          {isIigListeningActive ? (
            <button
              type="button"
              onClick={() => advanceFromListeningScreen()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              {isLastScreenInSection
                ? hasReading
                  ? 'Hoàn thành Listening'
                  : 'Hoàn thành & Nộp bài'
                : 'Chuyển tiếp ngay'}
              <ArrowRight className="h-4 w-4" strokeWidth={2} />
            </button>
          ) : screenIdx < screens.length - 1 ? (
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

      {/* Mobile Slide-Over Question Palette Drawer (< lg) */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end lg:hidden">
          <div
            aria-hidden="true"
            onClick={() => setMobileDrawerOpen(false)}
            className="absolute inset-0 bg-black/50"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Bảng câu hỏi"
            className="relative flex h-full w-[290px] max-w-[88vw] flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-xl"
          >
            {renderPaletteBody(true)}
          </aside>
        </div>
      )}

      {/* IIG / Study4 Overview Review Modal */}
      {reviewModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="flex max-h-[86vh] w-full max-w-[780px] flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
              <div>
                <h2
                  id="review-modal-title"
                  className="text-[16px] font-bold text-[var(--ink)]"
                >
                  Bảng tổng quan câu hỏi (Review)
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[var(--muted)]">
                  {isIigReadingActive
                    ? `Phần Reading (${reviewModalCounts.total} câu) · Phần Listening đã khóa đáp án.`
                    : `Toàn bộ phiên học (${reviewModalCounts.total} câu) · Bấm vào câu để nhảy nhanh.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewModalOpen(false)}
                aria-label="Đóng bảng tổng quan"
                className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-5 w-5" strokeWidth={2} />
              </button>
            </div>

            {/* Filter tabs */}
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--bg)] px-5 py-3">
              {(
                [
                  { id: 'all', label: `Tất cả (${reviewModalCounts.total})` },
                  { id: 'unanswered', label: `Chưa làm (${reviewModalCounts.unanswered})` },
                  { id: 'flagged', label: `Đã gắn cờ (${reviewModalCounts.flagged})` },
                ] as const
              ).map((tab) => {
                const active = reviewModalFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setReviewModalFilter(tab.id)}
                    className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Scannable table */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">
              {filteredReviewModalQuestions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] px-4 py-10 text-center text-[13.5px] text-[var(--muted)]">
                  Không có câu hỏi nào trong mục lọc này.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-bold uppercase tracking-wide text-[var(--muted)]">
                        <th scope="col" className="px-3.5 py-2.5">Câu</th>
                        <th scope="col" className="px-3 py-2.5">Part</th>
                        <th scope="col" className="px-3 py-2.5">Trạng thái</th>
                        <th scope="col" className="px-3 py-2.5">Cờ</th>
                        <th scope="col" className="px-3.5 py-2.5 text-right">Đi tới</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {filteredReviewModalQuestions.map((q) => {
                        const num = questionNumberById[q.id];
                        const picked = answers[q.id];
                        const isFlag = flagged.has(q.id);
                        const targetIdx = screenIndexByQuestionId[q.id];
                        const isCurrent = targetIdx === screenIdx;

                        return (
                          <tr
                            key={q.id}
                            className={
                              isCurrent
                                ? 'bg-[var(--accent-soft)]/50'
                                : 'hover:bg-[var(--bg)]/70'
                            }
                          >
                            <td className="px-3.5 py-2.5 font-score font-bold text-[var(--ink)]">
                              Câu {num}
                            </td>
                            <td className="px-3 py-2.5 text-[var(--muted)] whitespace-nowrap">
                              Part {q.part}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              {picked ? (
                                <span className="inline-flex items-center rounded bg-[var(--accent-soft)] px-2 py-0.5 font-score text-[11.5px] font-bold text-[var(--accent)]">
                                  Đã chọn {picked}
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded bg-[var(--surface-subtle)] px-2 py-0.5 text-[11.5px] font-semibold text-[var(--muted)]">
                                  Chưa làm
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              {isFlag ? (
                                <span className="inline-flex items-center gap-1 rounded border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warn-text)]">
                                  <Flag className="h-3 w-3 fill-current" strokeWidth={2} />
                                  Mark
                                </span>
                              ) : (
                                <span className="text-[12px] text-[var(--muted)]">—</span>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => goToScreen(targetIdx)}
                                className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                              >
                                Mở câu
                                <ArrowRight className="h-3 w-3" strokeWidth={2.2} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border)] bg-[var(--bg)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => setReviewModalOpen(false)}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                Quay lại làm bài
              </button>
              {!isReviewMode && (
                <button
                  type="button"
                  onClick={() => {
                    setReviewModalOpen(false);
                    requestSubmit();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-bold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" strokeWidth={2} />
                  Nộp bài
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal (supports double confirmation for early submit in IIG Listening) */}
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
                {isIigListeningActive ? (
                  <AlertTriangle className="h-4.5 w-4.5" strokeWidth={2} />
                ) : (
                  <Send className="h-4.5 w-4.5" strokeWidth={2} />
                )}
              </div>
              <div>
                <h2
                  id="submit-confirm-title"
                  className="text-[16px] font-bold text-[var(--ink)]"
                >
                  {isIigListeningActive
                    ? confirmSubmitStep === 1
                      ? 'Nộp bài sớm trong phần Listening?'
                      : 'Xác nhận lần 2: Kết thúc toàn bộ bài thi?'
                    : 'Xác nhận nộp bài?'}
                </h2>
                {isIigListeningActive ? (
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--muted)]">
                    {confirmSubmitStep === 1
                      ? `Bạn đang ở phần Listening và mới trả lời ${answeredCount}/${session.questions.length} câu. Nếu nộp sớm, toàn bộ bài thi (bao gồm cả phần Reading chưa mở) sẽ kết thúc ngay.`
                      : 'Hành động này không thể hoàn tác. Nhấn xác nhận để khóa đáp án và xem kết quả ngay lập tức.'}
                  </p>
                ) : session.questions.length - answeredCount > 0 ? (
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
                onClick={() => {
                  setConfirmSubmitOpen(false);
                  setConfirmSubmitStep(1);
                }}
                className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                Tiếp tục làm bài
              </button>
              {isIigListeningActive && confirmSubmitStep === 1 ? (
                <button
                  type="button"
                  onClick={() => setConfirmSubmitStep(2)}
                  className="rounded-lg border border-[var(--err-border)] bg-[var(--err-bg)] px-4 py-2 text-[13px] font-bold text-[var(--err-text)] hover:opacity-90 cursor-pointer"
                >
                  Tôi hiểu, tiếp tục nộp sớm
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  className={`rounded-lg px-4 py-2 text-[13px] font-bold cursor-pointer ${
                    isIigListeningActive
                      ? 'border border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)] hover:opacity-90'
                      : 'bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
                  }`}
                >
                  {isIigListeningActive ? 'Xác nhận nộp sớm ngay' : 'Nộp bài ngay'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Cheat-Sheet Modal */}
      {shortcutsModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="shortcuts-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div
            aria-hidden="true"
            onClick={() => setShortcutsModalOpen(false)}
            className="absolute inset-0"
          />
          <div className="relative w-full max-w-[440px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Keyboard className="h-4.5 w-4.5" strokeWidth={2} />
                </div>
                <div>
                  <h2
                    id="shortcuts-modal-title"
                    className="text-[16px] font-bold text-[var(--ink)]"
                  >
                    Phím tắt bàn phím
                  </h2>
                  <p className="text-[12px] text-[var(--muted)]">
                    Thao tác nhanh như phòng thi thật
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShortcutsModalOpen(false)}
                aria-label="Đóng bảng phím tắt"
                className="rounded-lg p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-4.5 w-4.5" strokeWidth={2} />
              </button>
            </div>

            <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--bg)]">
              {[
                { keys: 'A–D / 1–4', desc: 'Chọn nhanh đáp án (màn 1 câu)' },
                { keys: '← / →', desc: 'Chuyển câu trước / câu tiếp (hoặc P / N)' },
                { keys: 'Space', desc: 'Phát / tạm dừng audio (chế độ Luyện tập)' },
                { keys: 'F', desc: 'Gắn cờ xem lại (Mark for Review)' },
                { keys: 'H', desc: 'Bật / tắt bút highlight (Part 6–7)' },
                { keys: '?', desc: 'Mở / đóng bảng phím tắt' },
                { keys: 'Esc', desc: 'Đóng hộp thoại đang mở' },
              ].map((item) => (
                <li
                  key={item.keys}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]"
                >
                  <span className="text-[var(--muted)]">{item.desc}</span>
                  <kbd className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-score text-[11.5px] font-bold text-[var(--ink)]">
                    {item.keys}
                  </kbd>
                </li>
              ))}
            </ul>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShortcutsModalOpen(false)}
                className="rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clean theme-styled Exit Confirmation Modal (3 options including Save Draft & Exit) */}
      {confirmExitOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="exit-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-[460px] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xl">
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
                  câu. Bạn có thể lưu nháp để tạm nghỉ và làm tiếp sau, hoặc thoát không lưu.
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmExitOpen(false)}
                className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                Tiếp tục làm bài
              </button>
              <button
                type="button"
                onClick={handleSaveDraftAndExit}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-[13px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" strokeWidth={2} />
                Lưu nháp &amp; Thoát
              </button>
              <button
                type="button"
                onClick={handleDiscardAndExit}
                className="rounded-lg border border-[var(--err-border)] bg-[var(--err-bg)] px-3.5 py-2 text-[13px] font-semibold text-[var(--err-text)] hover:opacity-90 cursor-pointer"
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
