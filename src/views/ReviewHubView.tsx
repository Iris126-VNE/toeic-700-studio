import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  FlipHorizontal2,
  Gauge,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { GraphicRenderer } from '../components/GraphicRenderer';
import { ListeningPlayer } from '../components/ListeningPlayer';
import { PassageReader } from '../components/PassageReader';
import { ScoreChart } from '../components/ScoreChart';
import { useApp } from '../context/AppContext';
import { GROUP_BY_ID, QUESTION_BY_ID } from '../data';
import { SRS_DECK } from '../data/srsDeck';
import { resolveAssetUrl } from '../lib/assetUrl';
import { speakPhrase } from '../lib/audioPlayer';
import { buildMistakeDrill } from '../lib/examBuilder';
import { computeScoreSummary } from '../lib/scoring';
import { getDueSrsCards, reviewSrsCard } from '../lib/srs';
import type {
  AudioTurn,
  CustomPack,
  MistakeEntry,
  PartNumber,
  Question,
  QuestionGroup,
  SrsCard,
  SrsRating,
  TrapType,
} from '../types/toeic';

type SubTab = 'mistakes' | 'srs' | 'analytics';
type MistakeStatusFilter = 'open' | 'mastered' | 'all';
type SrsViewMode = 'flashcard' | 'browse';
type SrsCategoryFilter = 'all' | 'custom' | 'paraphrase' | 'collocation';
type AnalyticsSourceFilter = 'all' | 'builtin' | 'custom';

const ALL_PARTS: readonly PartNumber[] = [1, 2, 3, 4, 5, 6, 7];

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

const RATING_OPTIONS: readonly {
  rating: SrsRating;
  keyHint: string;
  label: string;
  bgVar: string;
  borderVar: string;
  textVar: string;
}[] = [
  {
    rating: 'again',
    keyHint: '1',
    label: 'Quên',
    bgVar: 'var(--err-bg)',
    borderVar: 'var(--err-border)',
    textVar: 'var(--err-text)',
  },
  {
    rating: 'hard',
    keyHint: '2',
    label: 'Khó',
    bgVar: 'var(--warn-bg)',
    borderVar: 'var(--warn-border)',
    textVar: 'var(--warn-text)',
  },
  {
    rating: 'good',
    keyHint: '3',
    label: 'Nhớ',
    bgVar: 'var(--accent-soft)',
    borderVar: 'var(--accent)',
    textVar: 'var(--accent)',
  },
  {
    rating: 'easy',
    keyHint: '4',
    label: 'Quá dễ',
    bgVar: 'var(--ok-bg)',
    borderVar: 'var(--ok-border)',
    textVar: 'var(--ok-text)',
  },
];

interface ResolvedMistake {
  entry: MistakeEntry;
  question?: Question;
  group?: QuestionGroup;
  packName?: string;
  turns: AudioTurn[];
}

function resolveMistakeItem(
  entry: MistakeEntry,
  customPacks: CustomPack[],
): ResolvedMistake {
  if (entry.source === 'custom' || entry.packId) {
    const candidates = entry.packId
      ? customPacks.filter((p) => p.id === entry.packId)
      : customPacks;

    for (const pack of candidates) {
      const q = pack.questions.find((item) => item.id === entry.questionId);
      if (!q) continue;
      const group = q.groupId
        ? pack.groups.find((g) => g.id === q.groupId)
        : undefined;
      const turns =
        q.audioTurns && q.audioTurns.length > 0
          ? q.audioTurns
          : (group?.audioTurns ?? []);
      return { entry, question: q, group, packName: pack.name, turns };
    }

    return { entry, turns: [] };
  }

  const question = QUESTION_BY_ID[entry.questionId];
  const group = question?.groupId ? GROUP_BY_ID[question.groupId] : undefined;
  const turns =
    question?.audioTurns && question.audioTurns.length > 0
      ? question.audioTurns
      : (group?.audioTurns ?? []);

  return { entry, question, group, turns };
}

function formatIntervalDays(days: number): string {
  if (days <= 1) return '1 ngày';
  return `${days} ngày`;
}

function getCardStatusLabel(card: SrsCard, srsState: ReturnType<typeof useApp>['state']['srs']): {
  label: string;
  tone: 'new' | 'due' | 'ok';
} {
  const st = srsState[card.id];
  if (!st) return { label: 'Chưa học', tone: 'new' };
  const dueMs = Date.parse(st.dueDate);
  if (Number.isNaN(dueMs) || dueMs <= Date.now()) {
    return { label: 'Đến hạn ôn', tone: 'due' };
  }
  return { label: `Hẹn ${formatIntervalDays(st.intervalDays)}`, tone: 'ok' };
}

export interface ReviewHubViewProps {
  initialSubtab?: SubTab;
  mode?: 'study' | 'analytics';
}

export function ReviewHubView({
  initialSubtab,
  mode = 'study',
}: ReviewHubViewProps = {}) {
  const {
    state,
    customPacks,
    startSession,
    recordSrsReview,
    addCustomSrsCard,
    deleteCustomSrsCard,
    showToast,
  } = useApp();

  const resolvedInitial: SubTab =
    mode === 'analytics' ? 'analytics' : initialSubtab && initialSubtab !== 'analytics' ? initialSubtab : 'srs';
  const [subtab, setSubtab] = useState<SubTab>(resolvedInitial);

  useEffect(() => {
    setSubtab(
      mode === 'analytics'
        ? 'analytics'
        : initialSubtab && initialSubtab !== 'analytics'
          ? initialSubtab
          : 'srs',
    );
  }, [initialSubtab, mode]);

  // --- Subtab 1: Mistake Notebook state ---
  const [partFilter, setPartFilter] = useState<PartNumber | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<MistakeStatusFilter>('open');
  const [trapFilter, setTrapFilter] = useState<TrapType | 'all'>('all');
  const [expandedMistakeId, setExpandedMistakeId] = useState<string | null>(null);

  // --- Subtab 2: SRS state ---
  const [srsMode, setSrsMode] = useState<SrsViewMode>('flashcard');
  const [flipped, setFlipped] = useState(false);
  const [reviewedInVisit, setReviewedInVisit] = useState(0);
  const [srsSearch, setSrsSearch] = useState('');
  const [srsCategory, setSrsCategory] = useState<SrsCategoryFilter>('all');
  const [addCardOpen, setAddCardOpen] = useState(false);
  const [newCardCategory, setNewCardCategory] = useState<'paraphrase' | 'collocation'>('collocation');
  const [newCardFront, setNewCardFront] = useState('');
  const [newCardBack, setNewCardBack] = useState('');
  const [newCardMeaning, setNewCardMeaning] = useState('');
  const [newCardExample, setNewCardExample] = useState('');
  const [newCardParts, setNewCardParts] = useState<PartNumber[]>([5, 7]);
  const [newCardError, setNewCardError] = useState<string | null>(null);

  // --- Subtab 3: Analytics state ---
  const [sourceFilter, setSourceFilter] = useState<AnalyticsSourceFilter>('all');

  // Derived mistake data
  const allMistakes = useMemo(
    () =>
      Object.values(state.mistakes).sort(
        (a, b) =>
          Number(a.mastered) - Number(b.mastered) ||
          b.wrongCount - a.wrongCount ||
          a.part - b.part,
      ),
    [state.mistakes],
  );

  const unresolvedCount = useMemo(
    () => allMistakes.filter((m) => !m.mastered).length,
    [allMistakes],
  );
  const masteredCount = useMemo(
    () => allMistakes.filter((m) => m.mastered).length,
    [allMistakes],
  );
  const totalWrongHits = useMemo(
    () => allMistakes.reduce((sum, m) => sum + m.wrongCount, 0),
    [allMistakes],
  );

  const availableTraps = useMemo(() => {
    const traps = new Set<TrapType>();
    for (const m of allMistakes) {
      if (partFilter === 'all' || m.part === partFilter) {
        traps.add(m.trapType);
      }
    }
    return Array.from(traps).sort();
  }, [allMistakes, partFilter]);

  const effectiveTrapFilter: TrapType | 'all' =
    trapFilter === 'all' || availableTraps.includes(trapFilter) ? trapFilter : 'all';

  const filteredMistakes = useMemo(() => {
    return allMistakes
      .filter((m) => {
        if (partFilter !== 'all' && m.part !== partFilter) return false;
        if (statusFilter === 'open' && m.mastered) return false;
        if (statusFilter === 'mastered' && !m.mastered) return false;
        if (effectiveTrapFilter !== 'all' && m.trapType !== effectiveTrapFilter) return false;
        return true;
      })
      .map((entry) => resolveMistakeItem(entry, customPacks));
  }, [allMistakes, partFilter, statusFilter, effectiveTrapFilter, customPacks]);

  const pendingMistakeSession = useMemo(
    () => buildMistakeDrill(state.mistakes, customPacks, partFilter),
    [state.mistakes, customPacks, partFilter],
  );

  // Derived SRS data (personal custom flashcards + built-in 128 cards)
  const customCards = useMemo(() => state.customSrsCards ?? [], [state.customSrsCards]);
  const customCardIdSet = useMemo(
    () => new Set(customCards.map((c) => c.id)),
    [customCards],
  );
  const combinedDeck = useMemo(
    () => [...customCards, ...SRS_DECK],
    [customCards],
  );
  const dueCards = useMemo(
    () => getDueSrsCards(combinedDeck, state.srs, new Date().toISOString()),
    [combinedDeck, state.srs],
  );
  const learnedCount = useMemo(
    () => Object.values(state.srs).filter((s) => s.repetitions >= 1).length,
    [state.srs],
  );
  const currentCard = dueCards[0] ?? null;

  const handleToggleNewCardPart = (p: PartNumber) => {
    setNewCardParts((prev) => {
      if (prev.includes(p)) {
        const next = prev.filter((item) => item !== p);
        return next.length > 0 ? next : [p];
      }
      return [...prev, p].sort((a, b) => a - b);
    });
  };

  const handleCreateCustomCard = () => {
    const front = newCardFront.trim();
    const back = newCardBack.trim();
    const vnMeaning = newCardMeaning.trim();
    if (!front) {
      setNewCardError('Vui lòng nhập từ / cụm từ tiếng Anh (mặt trước).');
      return;
    }
    if (!vnMeaning) {
      setNewCardError('Vui lòng nhập nghĩa tiếng Việt.');
      return;
    }
    addCustomSrsCard({
      category: newCardCategory,
      front,
      back: back || front,
      vnMeaning,
      exampleEn: newCardExample.trim() || `Example sentence using "${front}".`,
      partFocus: newCardParts,
    });
    setNewCardFront('');
    setNewCardBack('');
    setNewCardMeaning('');
    setNewCardExample('');
    setNewCardParts([5, 7]);
    setNewCardError(null);
    setAddCardOpen(false);
    showToast('Đã lưu thẻ vào Flashcards cá nhân', 'ok');
  };

  const handleDeleteCustomCard = (cardId: string) => {
    deleteCustomSrsCard(cardId);
    showToast('Đã xóa thẻ khỏi Flashcards cá nhân', 'info');
  };

  useEffect(() => {
    setFlipped(false);
  }, [currentCard?.id]);

  const handleRateCard = useCallback(
    (rating: SrsRating) => {
      if (!currentCard) return;
      recordSrsReview(currentCard.id, rating);
      setReviewedInVisit((n) => n + 1);
      setFlipped(false);
    },
    [currentCard, recordSrsReview],
  );

  // Keyboard shortcuts for SRS Flashcard mode (Space = flip, 1-4 = rate when flipped)
  useEffect(() => {
    if (subtab !== 'srs' || srsMode !== 'flashcard' || !currentCard) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if (event.code === 'Space' || event.key === ' ') {
        if (tag === 'button') return;
        event.preventDefault();
        setFlipped((v) => !v);
        return;
      }

      if (!flipped) return;

      if (event.key === '1') {
        event.preventDefault();
        handleRateCard('again');
      } else if (event.key === '2') {
        event.preventDefault();
        handleRateCard('hard');
      } else if (event.key === '3') {
        event.preventDefault();
        handleRateCard('good');
      } else if (event.key === '4') {
        event.preventDefault();
        handleRateCard('easy');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [subtab, srsMode, currentCard, flipped, handleRateCard]);

  const predictedIntervals = useMemo(() => {
    if (!currentCard) return null;
    const nowIso = new Date().toISOString();
    const prev = state.srs[currentCard.id];
    return {
      again: reviewSrsCard(prev, currentCard.id, 'again', nowIso).intervalDays,
      hard: reviewSrsCard(prev, currentCard.id, 'hard', nowIso).intervalDays,
      good: reviewSrsCard(prev, currentCard.id, 'good', nowIso).intervalDays,
      easy: reviewSrsCard(prev, currentCard.id, 'easy', nowIso).intervalDays,
    };
  }, [currentCard, state.srs]);

  const filteredBrowseCards = useMemo(() => {
    const q = srsSearch.trim().toLowerCase();
    return combinedDeck.filter((card) => {
      if (srsCategory === 'custom' && !customCardIdSet.has(card.id)) return false;
      if (
        (srsCategory === 'paraphrase' || srsCategory === 'collocation') &&
        card.category !== srsCategory
      ) {
        return false;
      }
      if (!q) return true;
      return (
        card.front.toLowerCase().includes(q) ||
        card.back.toLowerCase().includes(q) ||
        card.vnMeaning.toLowerCase().includes(q) ||
        card.exampleEn.toLowerCase().includes(q)
      );
    });
  }, [combinedDeck, customCardIdSet, srsSearch, srsCategory]);

  // Derived Analytics data
  const scoreSummary = useMemo(
    () => computeScoreSummary(state.attempts, sourceFilter),
    [state.attempts, sourceFilter],
  );

  const subtabs: readonly { id: SubTab; label: string; badge?: number; icon: typeof BookMarked }[] = [
    {
      id: 'srs',
      label: 'Thẻ Flashcards (SRS)',
      badge: dueCards.length,
      icon: Sparkles,
    },
    { id: 'mistakes', label: 'Sổ tay Lỗi sai', badge: unresolvedCount, icon: BookMarked },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-[22px] font-bold tracking-tight text-[var(--ink)]">
          {mode === 'analytics' ? 'Thống kê & Phân tích 990' : 'Flashcards & Sổ lỗi'}
        </h1>
        <p className="text-[13.5px] text-[var(--muted)]">
          {mode === 'analytics'
            ? 'Theo dõi hành trình điểm 990, độ vững từng Part 1–7, tốc độ làm bài Đọc và xếp hạng dạng bẫy yếu nhất.'
            : 'Ôn thẻ Paraphrase/Collocation chuẩn SM-2 và xử lý dứt điểm các câu làm sai lặp lại.'}
        </p>
      </div>

      {/* 2-subtab Study4 header (hidden in standalone analytics mode) */}
      {mode !== 'analytics' && (
        <div
          role="tablist"
          aria-label="Phân mục ôn tập"
          className="flex items-center gap-1 border-b border-[var(--border)]"
        >
          {subtabs.map((tab) => {
            const Icon = tab.icon;
            const active = subtab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubtab(tab.id)}
                className={`relative flex items-center gap-2 whitespace-nowrap px-4 py-2.5 text-[13.5px] transition-colors cursor-pointer ${
                  active
                    ? 'font-semibold text-[var(--accent)]'
                    : 'font-medium text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                <span>{tab.label}</span>
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 font-score text-[11px] font-semibold ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-t-full bg-[var(--accent)]"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBTAB 1: MISTAKE NOTEBOOK                                        */}
      {/* ================================================================= */}
      {subtab === 'mistakes' && (
        <div role="tabpanel" aria-label="Sổ tay Lỗi sai" className="space-y-5">
          {/* Summary strip + Drill CTA */}
          <section className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="grid grid-cols-3 gap-4 sm:gap-6">
              <div>
                <div className="text-[12px] font-medium text-[var(--muted)]">Chưa thuộc</div>
                <div
                  className="mt-0.5 font-score text-[24px] font-bold leading-tight"
                  style={{ color: unresolvedCount > 0 ? 'var(--err-text)' : 'var(--ok-text)' }}
                >
                  {unresolvedCount}
                </div>
              </div>
              <div>
                <div className="text-[12px] font-medium text-[var(--muted)]">Đã thuộc</div>
                <div
                  className="mt-0.5 font-score text-[24px] font-bold leading-tight"
                  style={{ color: 'var(--ok-text)' }}
                >
                  {masteredCount}
                </div>
              </div>
              <div>
                <div className="text-[12px] font-medium text-[var(--muted)]">Tổng lượt sai</div>
                <div className="mt-0.5 font-score text-[24px] font-bold leading-tight text-[var(--ink)]">
                  {totalWrongHits}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
              <button
                type="button"
                disabled={pendingMistakeSession.questions.length === 0}
                onClick={() => startSession(pendingMistakeSession)}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" strokeWidth={2} />
                Làm lại các câu chưa thuộc
                {pendingMistakeSession.questions.length > 0 && (
                  <span className="rounded bg-[var(--accent-ink)]/20 px-1.5 py-0.5 font-score text-[11.5px]">
                    {pendingMistakeSession.questions.length} câu
                  </span>
                )}
              </button>
              <span className="text-[11.5px] text-[var(--muted)]">
                Trả lời đúng 2 lần liên tiếp sẽ chuyển sang <strong>Đã thuộc</strong>.
              </span>
            </div>
          </section>

          {/* Filters */}
          <section className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[12px] font-semibold text-[var(--muted)]" htmlFor="mistake-part-filter">
                Part:
              </label>
              <select
                id="mistake-part-filter"
                value={partFilter === 'all' ? 'all' : String(partFilter)}
                onChange={(e) => {
                  const val = e.target.value;
                  setPartFilter(val === 'all' ? 'all' : (Number(val) as PartNumber));
                  setExpandedMistakeId(null);
                }}
                className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--ink)]"
              >
                <option value="all">Tất cả Part</option>
                {ALL_PARTS.map((p) => (
                  <option key={p} value={String(p)}>
                    Part {p}
                  </option>
                ))}
              </select>

              <label className="ml-1 text-[12px] font-semibold text-[var(--muted)]" htmlFor="mistake-trap-filter">
                Loại bẫy:
              </label>
              <select
                id="mistake-trap-filter"
                value={effectiveTrapFilter}
                onChange={(e) => {
                  setTrapFilter(e.target.value as TrapType | 'all');
                  setExpandedMistakeId(null);
                }}
                className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12.5px] font-medium text-[var(--ink)]"
              >
                <option value="all">Tất cả loại bẫy</option>
                {availableTraps.map((trap) => (
                  <option key={trap} value={trap}>
                    {TRAP_LABELS_VI[trap]}
                  </option>
                ))}
              </select>
            </div>

            <div
              role="group"
              aria-label="Lọc trạng thái lỗi sai"
              className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5"
            >
              {(
                [
                  { id: 'open', label: 'Chưa thuộc' },
                  { id: 'mastered', label: 'Đã thuộc' },
                  { id: 'all', label: 'Tất cả' },
                ] as const
              ).map((opt) => {
                const active = statusFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setStatusFilter(opt.id);
                      setExpandedMistakeId(null);
                    }}
                    className={`rounded-md px-3 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Expandable Mistake Cards */}
          {filteredMistakes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center">
              <CheckCircle2
                className="mx-auto h-9 w-9"
                style={{ color: 'var(--ok-text)' }}
                strokeWidth={1.7}
              />
              <h3 className="mt-3 text-[15px] font-bold text-[var(--ink)]">
                {allMistakes.length === 0
                  ? 'Sổ lỗi đang trống'
                  : 'Không có câu nào khớp bộ lọc hiện tại'}
              </h3>
              <p className="mx-auto mt-1 max-w-[46ch] text-[13px] text-[var(--muted)]">
                {allMistakes.length === 0
                  ? 'Mọi câu làm sai trong buổi luyện hoặc thi thử sẽ tự động được ghi vào đây kèm giải thích tiếng Việt và cặp paraphrase.'
                  : 'Hãy chuyển bộ lọc trạng thái sang "Tất cả" hoặc chọn Part khác để xem thêm câu hỏi.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredMistakes.map(({ entry, question, group, packName, turns }) => {
                const isOpen = expandedMistakeId === entry.questionId;
                const snippet = question
                  ? question.prompt
                  : `Câu hỏi ${entry.questionId} (từ bộ đề tự nạp đã xóa)`;
                const correctChoice = question?.choices.find((c) => c.key === question.answer);
                const transcriptPreview =
                  turns.length > 0 && !isOpen ? turns[0].text : null;

                return (
                  <article
                    key={entry.questionId}
                    className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedMistakeId((prev) =>
                          prev === entry.questionId ? null : entry.questionId,
                        )
                      }
                      aria-expanded={isOpen}
                      className="flex w-full items-start justify-between gap-3 px-4 py-4 text-left transition-colors hover:bg-[var(--surface-subtle)]/50 sm:px-5 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-score text-[11px] font-semibold text-[var(--accent)]">
                            Part {entry.part}
                          </span>
                          <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                            {TRAP_LABELS_VI[entry.trapType]}
                          </span>
                          <span
                            className="rounded-md border px-2 py-0.5 text-[11px] font-semibold"
                            style={
                              entry.mastered
                                ? {
                                    backgroundColor: 'var(--ok-bg)',
                                    borderColor: 'var(--ok-border)',
                                    color: 'var(--ok-text)',
                                  }
                                : {
                                    backgroundColor: 'var(--err-bg)',
                                    borderColor: 'var(--err-border)',
                                    color: 'var(--err-text)',
                                  }
                            }
                          >
                            {entry.mastered ? 'Đã thuộc' : 'Chưa thuộc'}
                          </span>
                          {entry.source === 'custom' && (
                            <span className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-[11px] text-[var(--muted)]">
                              {packName ?? 'Bộ tự nạp'}
                            </span>
                          )}
                        </div>

                        <p className="line-clamp-2 text-[14px] font-semibold leading-snug text-[var(--ink)]">
                          {snippet}
                        </p>

                        {transcriptPreview && (
                          <p className="line-clamp-1 text-[12px] text-[var(--muted)]">
                            Lời thoại: {transcriptPreview}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-3 font-score text-[11.5px] text-[var(--muted)]">
                          <span>
                            Sai <strong className="text-[var(--ink)]">{entry.wrongCount}</strong> lần
                          </span>
                          <span>·</span>
                          <span>
                            Chuỗi đúng:{' '}
                            <strong
                              style={{
                                color: entry.mastered
                                  ? 'var(--ok-text)'
                                  : entry.consecutiveCorrect > 0
                                    ? 'var(--accent)'
                                    : 'var(--muted)',
                              }}
                            >
                              {Math.min(2, entry.consecutiveCorrect)}/2
                            </strong>
                          </span>
                          {question?.imageUrl && (
                            <>
                              <span>·</span>
                              <span>Có ảnh minh họa</span>
                            </>
                          )}
                        </div>
                      </div>

                      <ChevronDown
                        className={`mt-1 h-4 w-4 shrink-0 text-[var(--muted)] transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                        strokeWidth={2}
                      />
                    </button>

                    {isOpen && (
                      <div className="space-y-4 border-t border-[var(--border)] bg-[var(--bg)]/50 px-4 py-4 sm:px-5">
                        {!question ? (
                          <p className="text-[13px] text-[var(--muted)]">
                            Nội dung gốc của câu hỏi này không còn trong kho (bộ đề tự nạp đã được gỡ bỏ).
                          </p>
                        ) : (
                          <>
                            {/* Part 1 Image */}
                            {question.imageUrl && (
                              <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                                <img
                                  src={resolveAssetUrl(question.imageUrl)}
                                  alt={question.sceneDescription ?? question.prompt}
                                  className="max-h-[300px] w-full object-contain bg-[var(--bg)]"
                                />
                              </div>
                            )}

                            {/* Listening audio replay */}
                            {question.part <= 4 && turns.length > 0 && (
                              <ListeningPlayer
                                turns={turns}
                                accent={question.accent ?? group?.accent}
                                strictExam={false}
                                showTranscript={true}
                                highlightQuestionIds={[question.id]}
                                sessionKey={`mistake-${entry.questionId}`}
                              />
                            )}

                            {/* Part 3/4 graphic context */}
                            {group?.graphic && (
                              <GraphicRenderer graphic={group.graphic} />
                            )}

                            {/* Reading full passage context (tables, double/triple passages) */}
                            {group?.passages && group.passages.length > 0 && (
                              <PassageReader
                                passages={group.passages}
                                highlightEnabled={false}
                              />
                            )}

                            {/* Choices & Correct Answer */}
                            <div className="space-y-2">
                              <div className="text-[12px] font-semibold text-[var(--muted)]">
                                Đáp án đúng:{' '}
                                <strong style={{ color: 'var(--ok-text)' }}>
                                  ({question.answer}) {correctChoice?.text ?? ''}
                                </strong>
                              </div>
                              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {question.choices.map((choice) => {
                                  const isAnswer = choice.key === question.answer;
                                  return (
                                    <li
                                      key={choice.key}
                                      className="flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px]"
                                      style={
                                        isAnswer
                                          ? {
                                              backgroundColor: 'var(--ok-bg)',
                                              borderColor: 'var(--ok-border)',
                                              color: 'var(--ok-text)',
                                            }
                                          : {
                                              backgroundColor: 'var(--surface)',
                                              borderColor: 'var(--border)',
                                              color: 'var(--ink)',
                                            }
                                      }
                                    >
                                      <span className="font-score font-bold">{choice.key}.</span>
                                      <span className="flex-1">{choice.text}</span>
                                      {isAnswer && <Check className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.2} />}
                                    </li>
                                  );
                                })}
                              </ul>
                            </div>

                            {/* Vietnamese explanation */}
                            {question.vnExplanation && (
                              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-1">
                                <div className="text-[12px] font-bold text-[var(--accent)]">
                                  Giải thích tiếng Việt
                                </div>
                                <p className="text-[13.5px] leading-relaxed text-[var(--ink)]">
                                  {question.vnExplanation}
                                </p>
                              </div>
                            )}

                            {/* Paraphrase pairs */}
                            {question.paraphrasePairs && question.paraphrasePairs.length > 0 && (
                              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2">
                                <div className="text-[12px] font-bold text-[var(--ink)]">
                                  Cặp Paraphrase cần nhớ
                                </div>
                                <div className="flex flex-col gap-1.5">
                                  {question.paraphrasePairs.map((pair, idx) => (
                                    <div
                                      key={idx}
                                      className="flex flex-wrap items-center gap-2 rounded-md px-2.5 py-1.5 text-[12.5px]"
                                      style={{ backgroundColor: 'var(--highlight)' }}
                                    >
                                      <span className="font-medium text-[var(--ink)]">{pair.source}</span>
                                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" strokeWidth={2} />
                                      <span className="font-semibold text-[var(--ink)]">{pair.target}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Collocations */}
                            {question.collocations && question.collocations.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[12px] font-semibold text-[var(--muted)]">
                                  Collocation:
                                </span>
                                {question.collocations.map((col, idx) => (
                                  <span
                                    key={idx}
                                    className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[12px] font-medium text-[var(--accent)]"
                                  >
                                    {col}
                                  </span>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBTAB 2: SRS PARAPHRASE & COLLOCATION TRAINER                    */}
      {/* ================================================================= */}
      {subtab === 'srs' && (
        <div role="tabpanel" aria-label="Thẻ Paraphrase & Collocation (SRS)" className="space-y-5">
          {/* Top bar */}
          <section className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex flex-wrap items-center gap-5">
              <div>
                <div className="text-[11.5px] font-medium text-[var(--muted)]">Đến hạn hôm nay</div>
                <div className="font-score text-[22px] font-bold leading-tight text-[var(--accent)]">
                  {dueCards.length}
                </div>
              </div>
              <div>
                <div className="text-[11.5px] font-medium text-[var(--muted)]">Đã học</div>
                <div className="font-score text-[22px] font-bold leading-tight text-[var(--ink)]">
                  {learnedCount}
                  <span className="text-[13px] font-medium text-[var(--muted)]"> / {combinedDeck.length}</span>
                </div>
              </div>
              {customCards.length > 0 && (
                <div>
                  <div className="text-[11.5px] font-medium text-[var(--muted)]">Thẻ của tôi</div>
                  <div className="font-score text-[22px] font-bold leading-tight text-[var(--accent)]">
                    {customCards.length}
                  </div>
                </div>
              )}
              {reviewedInVisit > 0 && (
                <div>
                  <div className="text-[11.5px] font-medium text-[var(--muted)]">Vừa ôn</div>
                  <div
                    className="font-score text-[22px] font-bold leading-tight"
                    style={{ color: 'var(--ok-text)' }}
                  >
                    +{reviewedInVisit}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setAddCardOpen((v) => !v);
                  setNewCardError(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[12.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
                Thêm thẻ từ mới
              </button>

              <div
                role="group"
                aria-label="Chế độ xem thẻ SRS"
                className="grid grid-cols-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 sm:inline-flex"
              >
                <button
                  type="button"
                  aria-pressed={srsMode === 'flashcard'}
                  onClick={() => setSrsMode('flashcard')}
                  className={`rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                    srsMode === 'flashcard'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Ôn thẻ (Flashcard)
                </button>
                <button
                  type="button"
                  aria-pressed={srsMode === 'browse'}
                  onClick={() => setSrsMode('browse')}
                  className={`rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                    srsMode === 'browse'
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  Tra cứu ({combinedDeck.length})
                </button>
              </div>
            </div>
          </section>

          {/* Inline Create Personal Flashcard Form */}
          {addCardOpen && (
            <section
              aria-label="Tạo thẻ Flashcard cá nhân"
              className="rounded-xl border border-[var(--accent)] bg-[var(--surface)] p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-[var(--ink)]">
                  + Thêm thẻ từ mới (Lưu riêng theo tài khoản)
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setAddCardOpen(false);
                    setNewCardError(null);
                  }}
                  aria-label="Đóng biểu mẫu thêm thẻ"
                  className="rounded-md p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={2} />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="custom-card-front" className="text-[12px] font-semibold text-[var(--ink)]">
                    Mặt trước (Tiếng Anh) *
                  </label>
                  <input
                    id="custom-card-front"
                    type="text"
                    value={newCardFront}
                    onChange={(e) => {
                      setNewCardFront(e.target.value);
                      setNewCardError(null);
                    }}
                    placeholder="vd: in compliance with"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="custom-card-back" className="text-[12px] font-semibold text-[var(--ink)]">
                    Từ tương đương / Paraphrase (English)
                  </label>
                  <input
                    id="custom-card-back"
                    type="text"
                    value={newCardBack}
                    onChange={(e) => setNewCardBack(e.target.value)}
                    placeholder="vd: in accordance with / adhere to"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="custom-card-meaning" className="text-[12px] font-semibold text-[var(--ink)]">
                    Nghĩa tiếng Việt *
                  </label>
                  <input
                    id="custom-card-meaning"
                    type="text"
                    value={newCardMeaning}
                    onChange={(e) => {
                      setNewCardMeaning(e.target.value);
                      setNewCardError(null);
                    }}
                    placeholder="vd: tuân thủ theo quy định"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="custom-card-example" className="text-[12px] font-semibold text-[var(--ink)]">
                    Câu ví dụ (tùy chọn)
                  </label>
                  <input
                    id="custom-card-example"
                    type="text"
                    value={newCardExample}
                    onChange={(e) => setNewCardExample(e.target.value)}
                    placeholder="vd: All units must operate in compliance with local rules."
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5">
                    {(['collocation', 'paraphrase'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        aria-pressed={newCardCategory === cat}
                        onClick={() => setNewCardCategory(cat)}
                        className={`rounded-md px-2.5 py-1 text-[11.5px] font-semibold cursor-pointer ${
                          newCardCategory === cat
                            ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {cat === 'collocation' ? 'Collocation' : 'Paraphrase'}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {ALL_PARTS.map((p) => {
                      const active = newCardParts.includes(p);
                      return (
                        <button
                          key={p}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleToggleNewCardPart(p)}
                          className={`rounded px-2 py-0.5 font-score text-[11px] font-semibold border cursor-pointer ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]'
                          }`}
                        >
                          P{p}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAddCardOpen(false);
                      setNewCardError(null);
                    }}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateCustomCard}
                    className="rounded-lg bg-[var(--accent)] px-4 py-2 text-[12.5px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
                  >
                    Lưu thẻ
                  </button>
                </div>
              </div>

              {newCardError && (
                <p className="text-[12.5px] font-semibold" style={{ color: 'var(--err-text)' }}>
                  {newCardError}
                </p>
              )}
            </section>
          )}

          {srsMode === 'flashcard' ? (
            currentCard ? (
              <div className="mx-auto max-w-[660px] space-y-4">
                <article className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 space-y-6">
                  {/* Card Meta */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-md bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--accent)]">
                      {currentCard.category === 'paraphrase'
                        ? 'Paraphrase ETS'
                        : 'Business Collocation'}
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {customCardIdSet.has(currentCard.id) && (
                        <>
                          <span className="rounded bg-[var(--ok-bg)] border border-[var(--ok-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ok-text)]">
                            Thẻ của tôi
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomCard(currentCard.id)}
                            aria-label="Xóa thẻ cá nhân này"
                            title="Xóa thẻ cá nhân"
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-[var(--err-border)] hover:text-[var(--err-text)] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                          </button>
                        </>
                      )}
                      {currentCard.partFocus.map((p) => (
                        <span
                          key={p}
                          className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-score text-[10.5px] font-semibold text-[var(--muted)]"
                        >
                          P{p}
                        </span>
                      ))}
                      <span className="rounded bg-[var(--bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                        {state.srs[currentCard.id] ? 'Ôn lại' : 'Thẻ mới'}
                      </span>
                    </div>
                  </div>

                  {/* Front Face */}
                  <div className="space-y-4 py-4 text-center">
                    <p className="text-[26px] font-bold leading-snug tracking-tight text-[var(--ink)] sm:text-[30px]">
                      {currentCard.front}
                    </p>

                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => speakPhrase(currentCard.front)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
                      >
                        <Volume2 className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                        Phát âm
                      </button>
                    </div>
                  </div>

                  {/* Back Face or Flip CTA */}
                  {!flipped ? (
                    <div className="space-y-2 border-t border-[var(--border)] pt-5 text-center">
                      <button
                        type="button"
                        onClick={() => setFlipped(true)}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-3 text-[14.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] sm:w-auto sm:min-w-[240px] cursor-pointer"
                      >
                        <FlipHorizontal2 className="h-4 w-4" strokeWidth={2} />
                        Lật xem đáp án
                      </button>
                      <p className="text-[11.5px] text-[var(--muted)]">
                        Mẹo: nhấn phím <kbd className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-score text-[11px] text-[var(--ink)]">Space</kbd> để lật nhanh
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4 border-t border-[var(--border)] pt-5">
                      <div className="text-center space-y-1.5">
                        <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          Cách diễn đạt tương đương / Cụm hoàn chỉnh
                        </div>
                        <p className="text-[20px] font-bold text-[var(--accent)]">
                          {currentCard.back}
                        </p>
                        <p className="text-[15px] font-medium text-[var(--ink)]">
                          {currentCard.vnMeaning}
                        </p>
                      </div>

                      <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="space-y-1">
                          <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">
                            Ví dụ ETS
                          </div>
                          <p className="study-text-sm text-[var(--ink)]">{currentCard.exampleEn}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => speakPhrase(currentCard.exampleEn)}
                          aria-label="Nghe câu ví dụ"
                          className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                        >
                          <Volume2 className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                          Nghe
                        </button>
                      </div>

                      {/* 4 SM-2 Rating Buttons */}
                      <div className="space-y-2 pt-1">
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                          {RATING_OPTIONS.map((opt) => {
                            const intervalDays = predictedIntervals?.[opt.rating] ?? 1;
                            return (
                              <button
                                key={opt.rating}
                                type="button"
                                onClick={() => handleRateCard(opt.rating)}
                                style={{
                                  backgroundColor: opt.bgVar,
                                  borderColor: opt.borderVar,
                                  color: opt.textVar,
                                }}
                                className="flex flex-col items-center gap-0.5 rounded-xl border px-3 py-2.5 transition-opacity hover:opacity-90 cursor-pointer"
                              >
                                <span className="text-[13px] font-bold">
                                  {opt.keyHint}: {opt.label}
                                </span>
                                <span className="font-score text-[11px] opacity-85">
                                  {formatIntervalDays(intervalDays)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-center text-[11.5px] text-[var(--muted)]">
                          Phím tắt đánh giá: <span className="font-score">1</span> Quên ·{' '}
                          <span className="font-score">2</span> Khó ·{' '}
                          <span className="font-score">3</span> Nhớ ·{' '}
                          <span className="font-score">4</span> Quá dễ
                        </p>
                      </div>
                    </div>
                  )}
                </article>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
                <CheckCircle2
                  className="mx-auto h-10 w-10"
                  style={{ color: 'var(--ok-text)' }}
                  strokeWidth={1.7}
                />
                <h3 className="mt-3 text-[16px] font-bold text-[var(--ink)]">
                  Hoàn tất thẻ đến hạn hôm nay!
                </h3>
                <p className="mx-auto mt-1.5 max-w-[46ch] text-[13px] text-[var(--muted)]">
                  Tất cả {combinedDeck.length} thẻ Paraphrase &amp; Collocation đã được lên lịch ôn lặp ngắt quãng SM-2. Bạn có thể chuyển sang chế độ Tra cứu để ôn trước bất kỳ thẻ nào.
                </p>
                <button
                  type="button"
                  onClick={() => setSrsMode('browse')}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <Search className="h-4 w-4" strokeWidth={2} />
                  Tra cứu toàn bộ {combinedDeck.length} thẻ
                </button>
              </div>
            )
          ) : (
            /* Browse all 128 cards */
            <div className="space-y-4">
              <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 sm:max-w-[360px]">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
                    strokeWidth={1.9}
                  />
                  <input
                    type="search"
                    value={srsSearch}
                    onChange={(e) => setSrsSearch(e.target.value)}
                    placeholder="Tìm từ tiếng Anh, nghĩa Việt hoặc ví dụ..."
                    aria-label="Tìm kiếm thẻ SRS"
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] py-2 pl-9 pr-3 text-[13px] text-[var(--ink)] placeholder:text-[var(--muted)]"
                  />
                </div>

                <div
                  role="group"
                  aria-label="Lọc loại thẻ SRS"
                  className="scrollbar-none flex flex-wrap items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5"
                >
                  {(
                    [
                      { id: 'all', label: `Tất cả (${combinedDeck.length})` },
                      { id: 'custom', label: `Thẻ của tôi (${customCards.length})` },
                      {
                        id: 'paraphrase',
                        label: `Paraphrase (${combinedDeck.filter((c) => c.category === 'paraphrase').length})`,
                      },
                      {
                        id: 'collocation',
                        label: `Collocation (${combinedDeck.filter((c) => c.category === 'collocation').length})`,
                      },
                    ] as const
                  ).map((opt) => {
                    const active = srsCategory === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSrsCategory(opt.id)}
                        className={`rounded-md px-2.5 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="text-[12px] text-[var(--muted)]">
                Hiển thị <strong className="font-score text-[var(--ink)]">{filteredBrowseCards.length}</strong> thẻ
              </div>

              {filteredBrowseCards.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-8 text-center text-[13px] text-[var(--muted)]">
                  Không tìm thấy thẻ nào phù hợp với từ khóa “{srsSearch}”.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {filteredBrowseCards.map((card) => {
                    const status = getCardStatusLabel(card, state.srs);
                    const isCustom = customCardIdSet.has(card.id);
                    return (
                      <article
                        key={card.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
                      >
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                                {card.category === 'paraphrase' ? 'Paraphrase ETS' : 'Collocation'}
                              </span>
                              {isCustom && (
                                <span className="rounded-md border border-[var(--ok-border)] bg-[var(--ok-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ok-text)]">
                                  Thẻ của tôi
                                </span>
                              )}
                            </div>
                            <span
                              className="rounded-md px-2 py-0.5 font-score text-[11px] font-semibold"
                              style={
                                status.tone === 'ok'
                                  ? { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }
                                  : status.tone === 'due'
                                    ? { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }
                                    : { backgroundColor: 'var(--surface-subtle)', color: 'var(--muted)' }
                              }
                            >
                              {status.label}
                            </span>
                          </div>

                          <div>
                            <div className="text-[15px] font-bold text-[var(--ink)]">{card.front}</div>
                            <div className="mt-0.5 text-[13.5px] font-semibold text-[var(--accent)]">
                              {card.back}
                            </div>
                            <div className="mt-1 text-[13px] text-[var(--ink)]">{card.vnMeaning}</div>
                          </div>

                          <p className="rounded-lg bg-[var(--bg)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--muted)]">
                            {card.exampleEn}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
                          <div className="flex flex-wrap items-center gap-1">
                            {card.partFocus.map((p) => (
                              <span
                                key={p}
                                className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-score text-[10.5px] text-[var(--muted)]"
                              >
                                P{p}
                              </span>
                            ))}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {isCustom && (
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomCard(card.id)}
                                aria-label={`Xóa thẻ ${card.front}`}
                                className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[11.5px] font-semibold text-[var(--muted)] hover:border-[var(--err-border)] hover:text-[var(--err-text)] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                                Xóa
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => speakPhrase(card.front)}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                            >
                              <Volume2 className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                              Phát âm
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBTAB 3: 990 ANALYTICS                                           */}
      {/* ================================================================= */}
      {subtab === 'analytics' && (
        <div role="tabpanel" aria-label="Phân tích 990" className="space-y-5">
          {/* Source filter segmented control */}
          <section className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-[13px] font-semibold text-[var(--ink)]">
              Nguồn dữ liệu thống kê
            </div>
            <div
              role="group"
              aria-label="Lọc nguồn dữ liệu phân tích"
              className="grid grid-cols-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 sm:inline-flex"
            >
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'builtin', label: 'Bộ đề tích hợp' },
                  { id: 'custom', label: 'Bộ đề tự nạp' },
                ] as const
              ).map((opt) => {
                const active = sourceFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSourceFilter(opt.id)}
                    className={`rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </section>

          {!scoreSummary.hasRealData && (
            <div
              className="rounded-xl border px-4 py-3 text-[13px]"
              style={{
                backgroundColor: 'var(--warn-bg)',
                borderColor: 'var(--warn-border)',
                color: 'var(--warn-text)',
              }}
            >
              Chưa có bài làm thực tế trong nguồn lọc này — số điểm bên dưới đang hiển thị mức nền dự kiến (550: 295 Nghe / 255 Đọc).
            </div>
          )}

          {/* Estimated Total / Listening / Reading KPIs */}
          <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              {
                label: 'Tổng điểm ước tính',
                score: scoreSummary.estimatedTotal,
                target: scoreSummary.targetTotal,
                max: 990,
                barColor: 'var(--accent)',
              },
              {
                label: 'Nghe (Listening)',
                score: scoreSummary.estimatedListening,
                target: scoreSummary.targetListening,
                max: 495,
                barColor: 'var(--ok-text)',
              },
              {
                label: 'Đọc (Reading)',
                score: scoreSummary.estimatedReading,
                target: scoreSummary.targetReading,
                max: 495,
                barColor: 'var(--warn-text)',
              },
            ].map((kpi) => {
              const pct = Math.min(100, Math.round((kpi.score / kpi.max) * 100));
              const targetPct = Math.min(100, Math.round((kpi.target / kpi.max) * 100));
              const diff = kpi.score - kpi.target;
              return (
                <article
                  key={kpi.label}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-[var(--muted)]">
                      {kpi.label}
                    </span>
                    <span
                      className="rounded-md px-2 py-0.5 font-score text-[11px] font-semibold"
                      style={
                        diff >= 0
                          ? { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }
                          : { backgroundColor: 'var(--surface-subtle)', color: 'var(--muted)' }
                      }
                    >
                      {diff >= 0 ? `+${diff} vượt mốc` : `còn ${Math.abs(diff)}`}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-score text-[28px] font-bold leading-none text-[var(--ink)]">
                      {kpi.score}
                    </span>
                    <span className="font-score text-[13px] text-[var(--muted)]">
                      / mục tiêu {kpi.target}
                    </span>
                  </div>
                  <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: kpi.barColor }}
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 w-0.5 bg-[var(--ink)]/60"
                      style={{ left: `${targetPct}%` }}
                    />
                  </div>
                </article>
              );
            })}
          </section>

          {/* Trend Chart */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--ink)]">
                Xu hướng điểm 990 theo các lần làm bài
              </h2>
              <span className="font-score text-[12px] text-[var(--muted)]">
                {scoreSummary.trajectory.length} lượt ghi nhận
              </span>
            </div>
            <ScoreChart points={scoreSummary.trajectory} targetTotal={scoreSummary.targetTotal} />
          </section>

          {/* 7-Part Mastery Horizontal Bars */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--ink)]">
                Độ vững 7 Part so với chuẩn 700 điểm
              </h2>
              <span className="text-[12px] text-[var(--muted)]">
                Vạch đứng là ngưỡng mục tiêu từng Part
              </span>
            </div>

            <div className="space-y-3.5">
              {scoreSummary.partStats.map((ps) => {
                const hasData = ps.total > 0;
                const met = hasData && ps.accuracyPct >= ps.targetPct;
                const barColor = !hasData
                  ? 'var(--border)'
                  : met
                    ? 'var(--ok-text)'
                    : ps.accuracyPct >= ps.targetPct - 10
                      ? 'var(--accent)'
                      : 'var(--warn-text)';

                return (
                  <div key={ps.part} className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[var(--ink)]">Part {ps.part}</span>
                        <span className="font-score text-[12px] text-[var(--muted)]">
                          {hasData ? `${ps.correct}/${ps.total} câu` : 'Chưa làm'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-score text-[12.5px]">
                        <span
                          className="font-bold"
                          style={{ color: hasData ? barColor : 'var(--muted)' }}
                        >
                          {hasData ? `${ps.accuracyPct}%` : '—'}
                        </span>
                        <span className="text-[var(--muted)]">/ ≥{ps.targetPct}%</span>
                      </div>
                    </div>

                    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${hasData ? ps.accuracyPct : 0}%`,
                          backgroundColor: barColor,
                        }}
                      />
                      <span
                        aria-hidden="true"
                        title={`Mục tiêu Part ${ps.part}: ≥${ps.targetPct}%`}
                        className="absolute inset-y-0 w-0.5 bg-[var(--ink)]/70"
                        style={{ left: `${ps.targetPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Reading Speed + Weakest Trap Table */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
            {/* Reading Speed cards */}
            <section className="space-y-3 lg:col-span-2">
              <h2 className="text-[16px] font-bold text-[var(--ink)]">Tốc độ làm bài Đọc</h2>
              {[
                {
                  label: 'Part 5 · Hoàn thành câu',
                  avg: scoreSummary.part5AvgSeconds,
                  target: 20,
                  hint: 'Giữ ≤20s/câu để dư thời gian cho Part 7',
                },
                {
                  label: 'Part 7 · Đọc hiểu',
                  avg: scoreSummary.part7AvgSeconds,
                  target: 55,
                  hint: 'Giữ ≤55s/câu để hoàn thành đủ 54 câu cuối',
                },
              ].map((item) => {
                const ok = item.avg !== null && item.avg <= item.target;
                return (
                  <article
                    key={item.label}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-[var(--ink)]">
                        {item.target === 20 ? (
                          <Gauge className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.9} />
                        ) : (
                          <Clock className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.9} />
                        )}
                        {item.label}
                      </span>
                      {item.avg !== null && (
                        <span
                          className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                          style={
                            ok
                              ? { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }
                              : { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }
                          }
                        >
                          {ok ? 'Đạt tốc độ' : 'Cần tăng tốc'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-baseline gap-2">
                      <span className="font-score text-[26px] font-bold leading-none text-[var(--ink)]">
                        {item.avg !== null ? `${item.avg}s` : '—'}
                      </span>
                      <span className="font-score text-[12.5px] text-[var(--muted)]">
                        / mục tiêu ≤{item.target}s/câu
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--muted)]">{item.hint}</p>
                  </article>
                );
              })}
            </section>

            {/* Weakest Trap Type ranking table */}
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3 lg:col-span-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[16px] font-bold text-[var(--ink)]">
                  Xếp hạng loại bẫy yếu nhất
                </h2>
                <span className="text-[12px] text-[var(--muted)]">Ưu tiên sửa từ trên xuống</span>
              </div>

              {scoreSummary.trapStats.length === 0 ? (
                <p className="rounded-lg bg-[var(--bg)] px-4 py-6 text-center text-[13px] text-[var(--muted)]">
                  Chưa có dữ liệu trả lời để xếp hạng loại bẫy.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-bold text-[var(--ink)]">
                        <th scope="col" className="border-b border-[var(--border)] px-3 py-2">
                          Loại bẫy
                        </th>
                        <th scope="col" className="border-b border-[var(--border)] px-3 py-2 text-right">
                          Đúng / Tổng
                        </th>
                        <th scope="col" className="border-b border-[var(--border)] px-3 py-2 text-right">
                          Tỷ lệ
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {scoreSummary.trapStats.map((ts) => {
                        const toneColor =
                          ts.accuracyPct < 55
                            ? 'var(--err-text)'
                            : ts.accuracyPct < 75
                              ? 'var(--warn-text)'
                              : 'var(--ok-text)';
                        return (
                          <tr key={ts.trapType}>
                            <td className="px-3 py-2.5 font-medium text-[var(--ink)]">
                              {TRAP_LABELS_VI[ts.trapType]}
                            </td>
                            <td className="px-3 py-2.5 text-right font-score text-[12px] text-[var(--muted)]">
                              {ts.correct}/{ts.total}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <span className="font-score text-[12.5px] font-bold" style={{ color: toneColor }}>
                                {ts.accuracyPct}%
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
