import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Calculator,
  ClipboardList,
  Clock,
  Cloud,
  Flame,
  FolderPlus,
  HelpCircle,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ROADMAP_DAYS } from '../data/roadmap';
import {
  buildCatalogPracticeSession,
  buildDailySprint,
  buildMistakeDrill,
  buildPartDrill,
  getCatalogTests,
} from '../lib/examBuilder';
import {
  ALL_PARTS,
  TRAP_LABELS_VI,
  getMatchingAttemptsForTest,
} from '../lib/labels';
import {
  computeScoreSummary,
  rawToScaledListening,
  rawToScaledReading,
} from '../lib/scoring';
import type { CatalogTestSummary } from '../types/toeic';

type CategoryFilter = 'all' | 'full-test' | 'mini-test' | 'drill-set' | 'custom' | 'practice-drill';

const CATEGORY_CHIPS: readonly { id: Exclude<CategoryFilter, 'practice-drill'>; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'full-test', label: 'Full Test 200 (Chuẩn IIG)' },
  { id: 'mini-test', label: 'Mini-Test' },
  { id: 'drill-set', label: 'Bộ Drill 7 Part' },
  { id: 'custom', label: 'Bộ đề tự nạp' },
];

const UNDERLINE_TABS: readonly { id: 'all' | 'full-test' | 'practice-drill' | 'custom'; label: string }[] = [
  { id: 'all', label: 'Tất cả đề' },
  { id: 'full-test', label: 'Thi thử chuẩn IIG' },
  { id: 'practice-drill', label: 'Luyện rút gọn & Drill' },
  { id: 'custom', label: 'Đề tự nạp' },
];

function testMatchesSearch(test: CatalogTestSummary, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  if (
    test.title.toLowerCase().includes(q) ||
    test.subtitle.toLowerCase().includes(q) ||
    test.tags.some((tag) => tag.toLowerCase().includes(q))
  ) {
    return true;
  }

  for (const part of ALL_PARTS) {
    if (test.partCounts[part] <= 0) continue;
    if (`part ${part}`.includes(q) || `p${part}` === q) {
      return true;
    }
    const traps = test.partTraps[part] ?? [];
    for (const trap of traps) {
      const label = TRAP_LABELS_VI[trap]?.toLowerCase() ?? '';
      if (trap.toLowerCase().includes(q) || label.includes(q)) {
        return true;
      }
    }
  }

  return false;
}

function getBestAttemptStats(
  attempts: ReturnType<typeof getMatchingAttemptsForTest>,
): { count: number; bestScore: number | null; bestPct: number | null } | null {
  if (attempts.length === 0) return null;
  let bestScore: number | null = null;
  let bestPct: number | null = null;

  for (const att of attempts) {
    if (typeof att.scaledTotal === 'number') {
      bestScore = bestScore === null ? att.scaledTotal : Math.max(bestScore, att.scaledTotal);
    }
    if (att.answers.length > 0) {
      const correct = att.answers.filter((a) => a.correct).length;
      const pct = Math.round((correct / att.answers.length) * 100);
      bestPct = bestPct === null ? pct : Math.max(bestPct, pct);
    }
  }

  return { count: attempts.length, bestScore, bestPct };
}

function getLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDraftClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function TestLibraryView() {
  const {
    state,
    customPacks,
    syncMode,
    cloudError,
    savedDraft,
    resumeSavedDraft,
    discardSavedDraft,
    setActiveTab,
    setSelectedTestId,
    startSession,
  } = useApp();

  const [category, setCategory] = useState<CategoryFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [calcListeningRaw, setCalcListeningRaw] = useState(75);
  const [calcReadingRaw, setCalcReadingRaw] = useState(67);

  const catalogTests = useMemo(() => getCatalogTests(customPacks), [customPacks]);

  const filteredTests = useMemo(() => {
    return catalogTests.filter((test) => {
      if (category === 'practice-drill') {
        if (test.category !== 'mini-test' && test.category !== 'drill-set') return false;
      } else if (category !== 'all' && test.category !== category) {
        return false;
      }
      return testMatchesSearch(test, searchInput);
    });
  }, [catalogTests, category, searchInput]);

  const completedSet = useMemo(
    () => new Set(state.completedRoadmapDays),
    [state.completedRoadmapDays],
  );

  const nextDay = useMemo(
    () =>
      ROADMAP_DAYS.find((d) => !completedSet.has(d.day)) ??
      ROADMAP_DAYS[ROADMAP_DAYS.length - 1],
    [completedSet],
  );

  const scoreSummary = useMemo(
    () => computeScoreSummary(state.attempts, 'all'),
    [state.attempts],
  );

  const unresolvedMistakes = useMemo(
    () => Object.values(state.mistakes).filter((m) => !m.mastered).length,
    [state.mistakes],
  );

  const studyActivity = useMemo(() => {
    const today = new Date();
    const todayKey = getLocalDateKey(today);
    const activeDays = new Set<string>();
    let todayQuestions = 0;

    for (const att of state.attempts) {
      const dt = new Date(att.createdAt);
      if (Number.isNaN(dt.getTime())) continue;
      const key = getLocalDateKey(dt);
      activeDays.add(key);
      if (key === todayKey) {
        todayQuestions += att.answers.length;
      }
    }

    const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (!activeDays.has(todayKey)) {
      cursor.setDate(cursor.getDate() - 1);
    }

    let streakDays = 0;
    while (activeDays.has(getLocalDateKey(cursor))) {
      streakDays += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    return { todayQuestions, streakDays };
  }, [state.attempts]);

  const draftAnsweredCount = useMemo(() => {
    if (!savedDraft) return 0;
    return savedDraft.session.questions.filter((q) => Boolean(savedDraft.answers[q.id])).length;
  }, [savedDraft]);

  const calcListeningScaled = rawToScaledListening(calcListeningRaw);
  const calcReadingScaled = rawToScaledReading(calcReadingRaw);
  const calcTotalScaled = calcListeningScaled + calcReadingScaled;
  const calcHitsTarget = calcTotalScaled >= 700;

  const activeUnderlineTab: 'all' | 'full-test' | 'practice-drill' | 'custom' =
    category === 'mini-test' || category === 'drill-set' ? 'practice-drill' : category;

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
  };

  const listeningPct = Math.min(
    100,
    Math.round((scoreSummary.estimatedListening / scoreSummary.targetListening) * 100),
  );
  const readingPct = Math.min(
    100,
    Math.round((scoreSummary.estimatedReading / scoreSummary.targetReading) * 100),
  );

  const syncTitle =
    syncMode === 'google' && !cloudError
      ? 'Đã đồng bộ Google'
      : syncMode === 'cloud' && !cloudError
        ? 'Đã đồng bộ Đám mây'
        : syncMode === 'lan'
          ? 'Đã đồng bộ LAN'
          : cloudError
            ? 'Cần kiểm tra đồng bộ'
            : 'Chế độ cục bộ';

  const quickTrapDrills = [
    {
      id: 'p2-indirect',
      label: 'Part 2 Gián tiếp',
      onLaunch: () =>
        startSession(
          buildPartDrill({
            part: 2,
            trapType: 'indirect-answer',
            includeMock: false,
            immediateFeedback: true,
          }),
        ),
    },
    {
      id: 'p34-graphic',
      label: 'Part 3–4 Biểu đồ',
      onLaunch: () =>
        startSession(
          buildCatalogPracticeSession({
            catalogTestId: 'drill-bank-7parts',
            selectedParts: [3, 4],
            trapType: 'graphic-link',
            timeLimitMinutes: null,
            immediateFeedback: true,
          }),
        ),
    },
    {
      id: 'p5-collocation',
      label: 'Part 5 Collocation',
      onLaunch: () =>
        startSession(
          buildPartDrill({
            part: 5,
            trapType: 'collocation',
            includeMock: false,
            immediateFeedback: true,
          }),
        ),
    },
    {
      id: 'p6-insertion',
      label: 'Part 6 Điền câu',
      onLaunch: () =>
        startSession(
          buildPartDrill({
            part: 6,
            trapType: 'sentence-insertion',
            includeMock: false,
            immediateFeedback: true,
          }),
        ),
    },
    {
      id: 'p7-multi',
      label: 'Part 7 Chat/Đa đoạn',
      onLaunch: () =>
        startSession(
          buildPartDrill({
            part: 7,
            trapType: 'cross-inference',
            includeMock: false,
            immediateFeedback: true,
          }),
        ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Per-account In-Progress Exam Auto-Resume Banner */}
      {savedDraft && (
        <section
          role="region"
          aria-label="Tiếp tục bài đang làm dở"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--accent)',
          }}
          className="flex flex-col gap-3.5 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-md bg-[var(--accent)] px-2 py-0.5 text-[11px] font-bold text-[var(--accent-ink)]">
                Tiếp tục bài đang làm dở
              </span>
              {savedDraft.session.examFormat === 'iig-cbt' && (
                <span className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-score text-[10.5px] font-semibold text-[var(--muted)]">
                  IIG CBT
                </span>
              )}
            </div>
            <h2 className="truncate text-[15.5px] font-bold text-[var(--ink)]">
              {savedDraft.session.title}
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-score text-[12px] text-[var(--muted)]">
              <span>
                Đã làm: <strong className="text-[var(--ink)]">{draftAnsweredCount} / {savedDraft.session.questions.length} câu</strong>
              </span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" strokeWidth={2} />
                {savedDraft.remainingSeconds !== null
                  ? `Còn ${formatDraftClock(savedDraft.remainingSeconds)}`
                  : `Đã làm ${formatDraftClock(savedDraft.elapsedSeconds)}`}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={resumeSavedDraft}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-bold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              Tiếp tục làm bài
              <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
            </button>
            <button
              type="button"
              onClick={discardSavedDraft}
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--muted)] transition-colors hover:text-[var(--err-text)] hover:border-[var(--err-border)] cursor-pointer"
            >
              Hủy nháp
            </button>
          </div>
        </section>
      )}

      {/* Top Study4 Header Band */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
        <div className="space-y-1.5">
          <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-[var(--ink)]">
            Thư viện đề thi TOEIC 700
          </h1>
          <p className="text-[13.5px] sm:text-[14px] text-[var(--muted)]">
            Luyện tập theo từng Part kiểu Study4 hoặc thi thử Full Test đúng luật phòng thi IIG Vietnam.
          </p>
        </div>

        {/* Wrapped Category Filter Chips */}
        <div
          role="group"
          aria-label="Lọc danh mục đề thi"
          className="flex flex-wrap items-center gap-2"
        >
          {CATEGORY_CHIPS.map((chip) => {
            const active = category === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCategory(chip.id)}
                className={`rounded-full border px-3.5 py-1.5 text-[12.5px] transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--accent)]/30 bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                    : 'border-transparent bg-[var(--surface-subtle)] font-medium text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Clean Study4 Search Bar */}
        <form onSubmit={handleSearchSubmit} className="flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
              strokeWidth={1.9}
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Nhập tên đề, số Part, hoặc dạng bẫy (vd: Part 7, Collocation, gián tiếp)..."
              aria-label="Tìm kiếm đề thi TOEIC"
              className="h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] pl-10 pr-9 text-[13.5px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            )}
          </div>

          <button
            type="submit"
            className="h-11 shrink-0 rounded-lg bg-[var(--accent)] px-6 text-[13.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            Tìm kiếm
          </button>
        </form>
      </section>

      {/* Study4 2-Column Content Split (Left 9 cols / Right 3 cols) */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Main Left Area (9 cols) */}
        <div className="space-y-5 lg:col-span-9">
          {/* Underline Tabs */}
          <div
            role="tablist"
            aria-label="Nhóm đề thi"
            className="scrollbar-none flex items-center gap-1 overflow-x-auto border-b border-[var(--border)]"
          >
            {UNDERLINE_TABS.map((tab) => {
              const active = activeUnderlineTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(tab.id)}
                  className={`relative whitespace-nowrap px-3.5 py-2.5 text-[13.5px] transition-colors cursor-pointer ${
                    active
                      ? 'font-semibold text-[var(--accent)]'
                      : 'font-medium text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tab.label}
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

          {/* Responsive Card Grid (2 cols mobile, 3 cols desktop inside 9-col main area) */}
          {filteredTests.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center space-y-3">
              <p className="text-[14.5px] font-semibold text-[var(--ink)]">
                {category === 'custom' && customPacks.length === 0
                  ? 'Chưa có bộ đề tự nạp nào trong thư viện.'
                  : 'Không tìm thấy đề thi phù hợp với bộ lọc hiện tại.'}
              </p>
              <p className="text-[13px] text-[var(--muted)]">
                {category === 'custom' && customPacks.length === 0
                  ? 'Nạp file JSON (kèm MP3/ảnh tùy chọn) để luyện riêng ngay tại đây.'
                  : 'Thử xóa từ khóa hoặc chuyển về mục Tất cả đề.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                {category === 'custom' && customPacks.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
                  >
                    <FolderPlus className="h-4 w-4" strokeWidth={2} />
                    Nạp bộ đề ngoài
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setCategory('all');
                      setSearchInput('');
                    }}
                    className="rounded-lg border border-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
                  >
                    Hiện tất cả đề
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3.5 sm:gap-4 md:grid-cols-3">
              {filteredTests.map((test) => {
                const activePartCount = ALL_PARTS.filter((p) => test.partCounts[p] > 0).length;
                const matchedAttempts = getMatchingAttemptsForTest(state.attempts, test);
                const stats = getBestAttemptStats(matchedAttempts);

                return (
                  <article
                    key={test.id}
                    className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4 transition-shadow hover:shadow-md"
                  >
                    <div className="space-y-2.5">
                      {/* 1. Bold 2-line test title */}
                      <h2 className="line-clamp-2 min-h-[2.6em] text-[14px] sm:text-[15px] font-bold leading-snug text-[var(--ink)]">
                        {test.title}
                      </h2>

                      {/* 2. Inline muted stats row */}
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] sm:text-[12px] text-[var(--muted)]">
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
                          <span className="font-score">{test.durationMinutes}</span> phút
                        </span>
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <ClipboardList className="h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
                          <span className="font-score">{activePartCount}</span> phần thi
                        </span>
                        <span className="inline-flex items-center gap-1 whitespace-nowrap">
                          <HelpCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.9} />
                          <span className="font-score">{test.questionCount}</span> câu hỏi
                        </span>
                      </div>

                      {/* Optional Best Score / Attempts badge */}
                      {stats && (
                        <div
                          className="inline-flex flex-wrap items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'var(--ok-bg)',
                            borderColor: 'var(--ok-border)',
                            color: 'var(--ok-text)',
                          }}
                        >
                          <Trophy className="h-3 w-3 shrink-0" strokeWidth={2} />
                          <span>
                            {stats.bestScore !== null
                              ? `${stats.bestScore}/990`
                              : `${stats.bestPct ?? 0}%`}
                          </span>
                          <span className="opacity-80">({stats.count} lần)</span>
                        </div>
                      )}

                      {/* 3. Wrapped soft # hashtag pills */}
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {test.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[10.5px] sm:text-[11px] font-medium text-[var(--muted)]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* 4. Full-width Study4 outlined "Chi tiết" button */}
                    <button
                      type="button"
                      onClick={() => setSelectedTestId(test.id)}
                      className="mt-4 w-full rounded-lg border border-[var(--accent)] bg-transparent py-2 text-[13px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-[var(--accent-ink)] cursor-pointer"
                    >
                      Chi tiết
                    </button>
                  </article>
                );
              })}
            </div>
          )}

          {/* Quick ETS 2024-2026 Trap Drill Bar */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                <h2 className="text-[14.5px] font-bold text-[var(--ink)]">
                  Luyện theo dạng bẫy ETS 2024–2026
                </h2>
              </div>
              <span className="text-[11.5px] text-[var(--muted)]">
                Lấy từ kho Drill — không lộ đề Full Mock
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {quickTrapDrills.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={chip.onLaunch}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-3.5 py-1.5 text-[12.5px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer"
                >
                  <Play className="h-3 w-3 fill-current" />
                  {chip.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  if (unresolvedMistakes > 0) {
                    const session = buildMistakeDrill(state.mistakes, customPacks, 'all');
                    if (session.questions.length > 0) {
                      startSession(session);
                      return;
                    }
                  }
                  setActiveTab('flashcards');
                }}
                className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12.5px] font-semibold transition-opacity hover:opacity-90 cursor-pointer"
                style={
                  unresolvedMistakes > 0
                    ? {
                        backgroundColor: 'var(--err-bg)',
                        borderColor: 'var(--err-border)',
                        color: 'var(--err-text)',
                      }
                    : {
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border)',
                        color: 'var(--muted)',
                      }
                }
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                Ôn lỗi sai
                {unresolvedMistakes > 0 && (
                  <span className="font-score text-[11px]">({unresolvedMistakes})</span>
                )}
              </button>
            </div>
          </section>
        </div>

        {/* Right Utility Column (3 cols) */}
        <aside className="space-y-4 lg:col-span-3">
          {/* Card 1: Target 550 -> 700 */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-bold text-[var(--ink)]">
                Mục tiêu 550 → 700
              </h2>
              <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 font-score text-[10.5px] font-semibold text-[var(--accent)]">
                990
              </span>
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="font-score text-[32px] font-bold leading-none text-[var(--ink)]">
                {scoreSummary.estimatedTotal}
              </span>
              <span className="font-score text-[13px] text-[var(--muted)]">/ 990</span>
            </div>

            <div className="space-y-3">
              <div>
                <div className="mb-1 flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[var(--muted)]">Listening</span>
                  <span className="font-score font-semibold text-[var(--ink)]">
                    {scoreSummary.estimatedListening} / {scoreSummary.targetListening}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${listeningPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[var(--muted)]">Reading</span>
                  <span className="font-score font-semibold text-[var(--ink)]">
                    {scoreSummary.estimatedReading} / {scoreSummary.targetReading}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${readingPct}%` }}
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => startSession(buildDailySprint(nextDay.day, state.mistakes))}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2.5 text-[13px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Học bài hôm nay (Ngày {nextDay.day})
            </button>

            <div className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--muted)]">
              <Flame
                className="h-3.5 w-3.5 shrink-0"
                style={{
                  color: studyActivity.streakDays > 0 ? 'var(--warn-text)' : 'var(--muted)',
                }}
                strokeWidth={2}
              />
              <span className="truncate">
                Hôm nay: <strong className="font-score text-[var(--ink)]">{studyActivity.todayQuestions} câu</strong>
                {' • '}
                Chuỗi <strong className="font-score text-[var(--ink)]">{studyActivity.streakDays} ngày</strong> liên tiếp
              </span>
            </div>
          </section>

          {/* Card 2: Study4 TOEIC 990 Score Calculator Widget */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
              <h2 className="text-[14px] font-bold text-[var(--ink)]">
                Quy đổi điểm TOEIC 990
              </h2>
            </div>

            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <label htmlFor="calc-listening" className="font-medium text-[var(--muted)]">
                    Listening: <strong className="font-score text-[var(--ink)]">{calcListeningRaw}</strong>/100
                  </label>
                  <span className="font-score font-bold text-[var(--accent)]">
                    {calcListeningScaled}
                  </span>
                </div>
                <input
                  id="calc-listening"
                  type="range"
                  min={0}
                  max={100}
                  value={calcListeningRaw}
                  onChange={(e) => setCalcListeningRaw(Number(e.target.value))}
                  className="w-full accent-[var(--accent)] cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px]">
                  <label htmlFor="calc-reading" className="font-medium text-[var(--muted)]">
                    Reading: <strong className="font-score text-[var(--ink)]">{calcReadingRaw}</strong>/100
                  </label>
                  <span className="font-score font-bold text-[var(--accent)]">
                    {calcReadingScaled}
                  </span>
                </div>
                <input
                  id="calc-reading"
                  type="range"
                  min={0}
                  max={100}
                  value={calcReadingRaw}
                  onChange={(e) => setCalcReadingRaw(Number(e.target.value))}
                  className="w-full accent-[var(--accent)] cursor-pointer"
                />
              </div>
            </div>

            <div
              className="rounded-lg border px-3 py-2.5 text-center space-y-0.5"
              style={
                calcHitsTarget
                  ? {
                      backgroundColor: 'var(--ok-bg)',
                      borderColor: 'var(--ok-border)',
                      color: 'var(--ok-text)',
                    }
                  : {
                      backgroundColor: 'var(--surface-subtle)',
                      borderColor: 'var(--border)',
                      color: 'var(--ink)',
                    }
              }
            >
              <div className="font-score text-[11.5px] opacity-85">
                {calcListeningScaled} + {calcReadingScaled}
              </div>
              <div className="font-score text-[24px] font-bold leading-tight">
                {calcTotalScaled}{' '}
                <span className="text-[13px] font-medium opacity-75">/ 990</span>
              </div>
              <div className="text-[11px] font-semibold">
                {calcHitsTarget
                  ? 'Đạt mục tiêu 700+!'
                  : `Còn thiếu ${700 - calcTotalScaled} điểm tới 700`}
              </div>
            </div>
          </section>

          {/* Card 3: Sync & Custom Pack Importer */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
              <h2 className="text-[14px] font-bold text-[var(--ink)]">
                Đồng bộ &amp; Nạp đề ngoài
              </h2>
            </div>

            <div className="space-y-1 text-[12.5px] text-[var(--muted)]">
              <div className="flex items-center justify-between gap-2">
                <span>Trạng thái</span>
                <span
                  className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                  style={
                    ((syncMode === 'google' || syncMode === 'cloud') && !cloudError) ||
                    syncMode === 'lan'
                      ? { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }
                      : cloudError
                        ? { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }
                        : { backgroundColor: 'var(--surface-subtle)', color: 'var(--muted)' }
                  }
                >
                  {syncTitle}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Bộ đề tự nạp</span>
                <span className="font-score font-semibold text-[var(--ink)]">
                  {customPacks.length} bộ
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[12.5px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
            >
              Cài đặt &amp; Nạp đề
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}
