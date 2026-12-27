import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock,
  HelpCircle,
  History,
  Info,
  Lightbulb,
  Play,
  ShieldCheck,
  Target,
  Trophy,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  buildCatalogFullExam,
  buildCatalogPracticeSession,
  getCatalogTests,
} from '../lib/examBuilder';
import {
  ALL_PARTS,
  PART_META_VI,
  TRAP_LABELS_VI,
  formatDurationCompact,
  getMatchingAttemptsForTest,
} from '../lib/labels';
import { computeScoreSummary } from '../lib/scoring';
import type { ExamFormat, PartNumber } from '../types/toeic';

type DetailTab = 'practice' | 'full' | 'history';

const TIME_LIMIT_OPTIONS: readonly (number | null)[] = [
  null,
  5,
  10,
  15,
  20,
  30,
  45,
  60,
  75,
  90,
  120,
];

export function TestDetailView() {
  const {
    state,
    customPacks,
    selectedTestId,
    setSelectedTestId,
    startSession,
  } = useApp();

  const catalogTests = useMemo(() => getCatalogTests(customPacks), [customPacks]);
  const test = useMemo(
    () => catalogTests.find((t) => t.id === selectedTestId) ?? null,
    [catalogTests, selectedTestId],
  );

  const availableParts = useMemo<PartNumber[]>(
    () => (test ? ALL_PARTS.filter((p) => test.partCounts[p] > 0) : []),
    [test],
  );
  const availableListeningParts = useMemo(
    () => availableParts.filter((p) => p <= 4),
    [availableParts],
  );
  const availableReadingParts = useMemo(
    () => availableParts.filter((p) => p >= 5),
    [availableParts],
  );

  const [detailTab, setDetailTab] = useState<DetailTab>('practice');
  const [selectedParts, setSelectedParts] = useState<PartNumber[]>(availableParts);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number | null>(null);
  const [immediateFeedback, setImmediateFeedback] = useState(false);
  const [examFormat, setExamFormat] = useState<ExamFormat>('iig-cbt');

  const matchingAttempts = useMemo(
    () => (test ? getMatchingAttemptsForTest(state.attempts, test) : []),
    [state.attempts, test],
  );

  const scoreSummary = useMemo(
    () => computeScoreSummary(state.attempts, 'all'),
    [state.attempts],
  );

  if (!test) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center space-y-4">
        <p className="text-[16px] font-bold text-[var(--ink)]">
          Không tìm thấy đề thi này trong thư viện.
        </p>
        <p className="text-[13.5px] text-[var(--muted)]">
          Bộ đề tự nạp có thể đã được xóa hoặc mã đề không còn tồn tại.
        </p>
        <button
          type="button"
          onClick={() => setSelectedTestId(null)}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-[13.5px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={2} />
          Quay lại Thư viện đề thi
        </button>
      </div>
    );
  }

  const displayTags = test.tags.includes('#TOEIC')
    ? test.tags
    : ['#TOEIC', ...test.tags];

  const selectedSet = new Set<PartNumber>(selectedParts);
  const selectedQuestionCount = selectedParts.reduce(
    (sum, part) => sum + (test.partCounts[part] ?? 0),
    0,
  );

  const togglePart = (part: PartNumber) => {
    setSelectedParts((prev) => {
      if (prev.includes(part)) {
        return prev.filter((p) => p !== part);
      }
      return [...prev, part].sort((a, b) => a - b);
    });
  };

  const handleStartPractice = () => {
    if (selectedParts.length === 0) return;
    const session = buildCatalogPracticeSession({
      catalogTestId: test.id,
      selectedParts,
      timeLimitMinutes,
      immediateFeedback,
      customPacks,
    });
    if (session.questions.length > 0) {
      startSession(session);
    }
  };

  const handleStartFullExam = () => {
    const session = buildCatalogFullExam({
      catalogTestId: test.id,
      examFormat,
      customPacks,
    });
    if (session.questions.length > 0) {
      startSession(session);
    }
  };

  const bestScore = matchingAttempts.reduce<number | null>((best, att) => {
    if (typeof att.scaledTotal !== 'number') return best;
    return best === null ? att.scaledTotal : Math.max(best, att.scaledTotal);
  }, null);

  const listeningPct = Math.min(
    100,
    Math.round((scoreSummary.estimatedListening / scoreSummary.targetListening) * 100),
  );
  const readingPct = Math.min(
    100,
    Math.round((scoreSummary.estimatedReading / scoreSummary.targetReading) * 100),
  );

  const hasBothSkills = availableListeningParts.length > 0 && availableReadingParts.length > 0;
  const listeningQCount = availableListeningParts.reduce((s, p) => s + test.partCounts[p], 0);
  const splitListeningMins = hasBothSkills
    ? Math.max(
        1,
        Math.min(
          test.durationMinutes - 1,
          test.id === 'ets-2026-full-01'
            ? 45
            : Math.round((test.durationMinutes * listeningQCount) / Math.max(1, test.questionCount)),
        ),
      )
    : null;
  const splitReadingMins =
    splitListeningMins !== null ? test.durationMinutes - splitListeningMins : null;

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <div>
        <button
          type="button"
          onClick={() => setSelectedTestId(null)}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-semibold text-[var(--muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--accent)] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={2} />
          Quay lại Thư viện đề thi
        </button>
      </div>

      {/* 75% / 25% Layout */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left 9 cols: Single large white rounded configurator card */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7 space-y-5 lg:col-span-9">
          {/* Card Header */}
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {displayTags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--muted)]"
                >
                  {tag}
                </span>
              ))}
            </div>

            <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-[var(--ink)]">
              {test.title}
            </h1>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-[var(--muted)]">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                Thời gian làm bài: <strong className="font-score text-[var(--ink)]">{test.durationMinutes}</strong> phút
              </span>
              <span className="hidden sm:inline text-[var(--border)]">|</span>
              <span className="inline-flex items-center gap-1.5">
                <ClipboardList className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                <strong className="font-score text-[var(--ink)]">{availableParts.length}</strong> phần thi
              </span>
              <span className="hidden sm:inline text-[var(--border)]">|</span>
              <span className="inline-flex items-center gap-1.5">
                <HelpCircle className="h-4 w-4 shrink-0" strokeWidth={1.9} />
                <strong className="font-score text-[var(--ink)]">{test.questionCount}</strong> câu hỏi
              </span>
            </div>

            <p className="text-[13px] italic" style={{ color: 'var(--err-text)' }}>
              Chú ý: để được quy đổi sang thang điểm chuẩn 990 (giống IIG), vui lòng chọn chế độ{' '}
              <strong>Làm full test</strong>.
            </p>
          </div>

          {/* 3 Study4 Underline Tabs */}
          <div
            role="tablist"
            aria-label="Chế độ làm bài"
            className="scrollbar-none flex items-center gap-1 overflow-x-auto border-b border-[var(--border)]"
          >
            {(
              [
                { id: 'practice', label: 'Luyện tập' },
                { id: 'full', label: 'Làm full test (Chuẩn IIG)' },
                { id: 'history', label: `Lịch sử làm bài (${matchingAttempts.length})` },
              ] as const
            ).map((tab) => {
              const active = detailTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setDetailTab(tab.id)}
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

          {/* TAB 1: LUYỆN TẬP */}
          {detailTab === 'practice' && (
            <div role="tabpanel" aria-label="Luyện tập" className="space-y-5">
              {/* Mint-green Pro Tips Callout */}
              <div
                className="flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[13px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--ok-bg)',
                  borderColor: 'var(--ok-border)',
                  color: 'var(--ok-text)',
                }}
              >
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                <p>
                  <strong>Pro tips:</strong> Hình thức luyện tập từng phần và chọn mức thời gian phù hợp sẽ giúp bạn tập trung xử lý đúng phần yếu (Part 2, Part 5, Part 7) mà không bị quá tải.
                </p>
              </div>

              {test.isMockPool && (
                <div
                  className="flex items-start gap-2.5 rounded-xl border px-4 py-3 text-[12.5px] leading-relaxed"
                  style={{
                    backgroundColor: 'var(--warn-bg)',
                    borderColor: 'var(--warn-border)',
                    color: 'var(--warn-text)',
                  }}
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                  <p>
                    <strong>Lưu ý tránh lộ đề Mock:</strong> Đây là kho câu hỏi của đề Full Mock 200. Nếu bạn muốn luyện từng Part mà không làm mất tính khách quan khi thi thử 200 câu, hãy dùng <strong>Bộ Luyện Chuyên Sâu 7 Part (Kho Drill)</strong>.
                  </p>
                </div>
              )}

              {/* Part Checkboxes + Quick Buttons */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[14.5px] font-bold text-[var(--ink)]">
                    Chọn phần thi bạn muốn làm
                  </h2>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedParts(availableParts)}
                      className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                    >
                      Chọn tất cả
                    </button>
                    {availableListeningParts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedParts(availableListeningParts)}
                        className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                      >
                        Chỉ Listening
                      </button>
                    )}
                    {availableReadingParts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedParts(availableReadingParts)}
                        className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                      >
                        Chỉ Reading
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedParts([])}
                      className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      Bỏ chọn
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--bg)]/40">
                  {availableParts.map((part) => {
                    const checked = selectedSet.has(part);
                    const count = test.partCounts[part];
                    const traps = test.partTraps[part] ?? [];
                    const meta = PART_META_VI[part];

                    return (
                      <div key={part} className="p-3.5 sm:px-4 space-y-2">
                        <label className="flex cursor-pointer items-center gap-3 select-none">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePart(part)}
                            className="h-4 w-4 rounded border-[var(--border)] accent-[var(--accent)] cursor-pointer"
                          />
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-[14px] font-bold text-[var(--ink)]">
                              Part {part}{' '}
                              <span className="font-score text-[13px] font-medium text-[var(--muted)]">
                                ({count} câu hỏi)
                              </span>
                            </span>
                            <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                              {meta.skillVi} · {meta.name}
                            </span>
                          </div>
                        </label>

                        {traps.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pl-7">
                            {traps.map((trap) => (
                              <span
                                key={trap}
                                className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]"
                              >
                                #[Part {part}] {TRAP_LABELS_VI[trap]}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Time Limit & Feedback Mode Controls */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="detail-time-limit"
                    className="block text-[13.5px] font-bold text-[var(--ink)]"
                  >
                    Giới hạn thời gian
                  </label>
                  <select
                    id="detail-time-limit"
                    value={timeLimitMinutes === null ? '' : String(timeLimitMinutes)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTimeLimitMinutes(val === '' ? null : Number(val));
                    }}
                    className="h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-[13.5px] font-medium text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    {TIME_LIMIT_OPTIONS.map((mins) => (
                      <option key={mins === null ? 'unlimited' : mins} value={mins === null ? '' : String(mins)}>
                        {mins === null ? '-- Không giới hạn --' : `${mins} phút`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-[13.5px] font-bold text-[var(--ink)]">
                    Chế độ chữa bài
                  </span>
                  <div
                    role="group"
                    aria-label="Chế độ chữa bài"
                    className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
                  >
                    <button
                      type="button"
                      aria-pressed={!immediateFeedback}
                      onClick={() => setImmediateFeedback(false)}
                      className={`min-h-[40px] rounded-lg border px-2.5 py-1.5 text-[12px] font-semibold leading-tight transition-colors cursor-pointer ${
                        !immediateFeedback
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Nộp bài mới chấm (giống Study4)
                    </button>
                    <button
                      type="button"
                      aria-pressed={immediateFeedback}
                      onClick={() => setImmediateFeedback(true)}
                      className={`min-h-[40px] rounded-lg border px-2.5 py-1.5 text-[12px] font-semibold leading-tight transition-colors cursor-pointer ${
                        immediateFeedback
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Chữa ngay sau từng câu
                    </button>
                  </div>
                </div>
              </div>

              {/* Action CTA */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={selectedParts.length === 0}
                  onClick={handleStartPractice}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-7 py-3 text-[14px] font-bold tracking-wide text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  LUYỆN TẬP
                  {selectedQuestionCount > 0 && (
                    <span className="font-score text-[12.5px] font-semibold opacity-90">
                      ({selectedQuestionCount} câu)
                    </span>
                  )}
                </button>
                {selectedParts.length === 0 && (
                  <span className="text-[12.5px] font-medium" style={{ color: 'var(--err-text)' }}>
                    Vui lòng chọn ít nhất 1 phần thi để bắt đầu.
                  </span>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: LÀM FULL TEST (CHUẨN IIG) */}
          {detailTab === 'full' && (
            <div role="tabpanel" aria-label="Làm full test (Chuẩn IIG)" className="space-y-5">
              {/* Warm-Amber IIG Notice Box */}
              <div
                className="flex items-start gap-2.5 rounded-xl border px-4 py-3.5 text-[13px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--warn-bg)',
                  borderColor: 'var(--warn-border)',
                  color: 'var(--warn-text)',
                }}
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                <div className="space-y-1">
                  {hasBothSkills && splitListeningMins !== null && splitReadingMins !== null ? (
                    <p>
                      Sẵn sàng để bắt đầu làm bài thi đầy đủ? Chế độ <strong>IIG CBT Thực tế</strong> sẽ tách đồng hồ <strong>Listening ({splitListeningMins} phút</strong> — tự chạy audio 1 lượt, không được quay lại câu trước) và <strong>Reading ({splitReadingMins} phút</strong> — tự do nhảy câu &amp; đánh dấu Review) y hệt thi máy tính tại IIG Vietnam.
                    </p>
                  ) : availableListeningParts.length > 0 ? (
                    <p>
                      Sẵn sàng bắt đầu? Bộ đề này chỉ gồm phần <strong>Listening ({test.durationMinutes} phút, {test.questionCount} câu)</strong>. Chế độ <strong>IIG CBT Thực tế</strong> sẽ tự chạy audio 1 lượt duy nhất, khóa quay lại câu trước và tự nộp bài khi hết phần Nghe.
                    </p>
                  ) : (
                    <p>
                      Sẵn sàng bắt đầu? Bộ đề này chỉ gồm phần <strong>Reading ({test.durationMinutes} phút, {test.questionCount} câu)</strong>. Chế độ <strong>IIG CBT Thực tế</strong> cho phép di chuyển tự do, dùng <em>Mark for Review</em> và tắt bút đánh dấu văn bản đúng chuẩn phòng thi.
                    </p>
                  )}
                </div>
              </div>

              {/* Exam Format Selector Cards */}
              <div className="space-y-2.5">
                <h2 className="text-[14.5px] font-bold text-[var(--ink)]">
                  Chế độ thi
                </h2>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {/* IIG CBT */}
                  <button
                    type="button"
                    aria-pressed={examFormat === 'iig-cbt'}
                    onClick={() => setExamFormat('iig-cbt')}
                    className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                      examFormat === 'iig-cbt'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/60 ring-1 ring-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]/60'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[var(--ink)]">
                        <ShieldCheck className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                        Thi thật IIG CBT (Khuyên dùng)
                      </span>
                      {examFormat === 'iig-cbt' && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={2.2} />
                      )}
                    </div>
                    <p className="text-[12.5px] leading-relaxed text-[var(--muted)]">
                      Màn hình test tai nghe → Nghe tách giờ, tự chuyển câu, khóa quay lại → Đọc tách giờ, tự do nhảy câu &amp; Mark for Review.
                    </p>
                  </button>

                  {/* Study4 Classic */}
                  <button
                    type="button"
                    aria-pressed={examFormat === 'study4'}
                    onClick={() => setExamFormat('study4')}
                    className={`flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                      examFormat === 'study4'
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]/60 ring-1 ring-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--bg)] hover:border-[var(--accent)]/60'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[14px] font-bold text-[var(--ink)]">
                        <Info className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                        Làm đề tự do (Study4 cổ điển)
                      </span>
                      {examFormat === 'study4' && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={2.2} />
                      )}
                    </div>
                    <p className="text-[12.5px] leading-relaxed text-[var(--muted)]">
                      Một đồng hồ chung, cho phép tua lại audio và nhảy câu tự do.
                    </p>
                  </button>
                </div>
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleStartFullExam}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-7 py-3 text-[14px] font-bold tracking-wide text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" />
                  BẮT ĐẦU THI
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: LỊCH SỬ LÀM BÀI */}
          {detailTab === 'history' && (
            <div role="tabpanel" aria-label="Lịch sử làm bài" className="space-y-3">
              {matchingAttempts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] px-6 py-10 text-center space-y-2">
                  <History className="mx-auto h-8 w-8 text-[var(--muted)]" strokeWidth={1.7} />
                  <p className="text-[14px] font-semibold text-[var(--ink)]">
                    Chưa có lịch sử làm bài cho đề này
                  </p>
                  <p className="text-[12.5px] text-[var(--muted)]">
                    Sau khi hoàn thành một phiên Luyện tập hoặc Full Test, kết quả sẽ được lưu tại đây.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                  <table className="w-full border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="bg-[var(--surface-subtle)] text-[11.5px] font-bold text-[var(--ink)]">
                        <th scope="col" className="border-b border-[var(--border)] px-3.5 py-2.5">
                          Ngày làm
                        </th>
                        <th scope="col" className="border-b border-[var(--border)] px-3.5 py-2.5">
                          Chế độ
                        </th>
                        <th scope="col" className="border-b border-[var(--border)] px-3.5 py-2.5 text-right">
                          Kết quả
                        </th>
                        <th scope="col" className="border-b border-[var(--border)] px-3.5 py-2.5 text-right">
                          Điểm 990
                        </th>
                        <th scope="col" className="border-b border-[var(--border)] px-3.5 py-2.5 text-right">
                          Thời gian
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)] bg-[var(--surface)]">
                      {matchingAttempts.map((att) => {
                        const total = att.answers.length;
                        const correct = att.answers.filter((a) => a.correct).length;
                        const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
                        const dateStr = new Date(att.createdAt).toLocaleString('vi-VN', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        const modeLabel =
                          att.examFormat === 'iig-cbt'
                            ? 'IIG CBT'
                            : att.mode === 'part-drill'
                              ? 'Luyện tập'
                              : 'Study4';

                        return (
                          <tr key={att.id}>
                            <td className="whitespace-nowrap px-3.5 py-3 font-score text-[12px] text-[var(--ink)]">
                              {dateStr}
                            </td>
                            <td className="px-3.5 py-3">
                              <span
                                className="inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold"
                                style={
                                  att.examFormat === 'iig-cbt'
                                    ? {
                                        backgroundColor: 'var(--warn-bg)',
                                        color: 'var(--warn-text)',
                                      }
                                    : att.mode === 'part-drill'
                                      ? {
                                          backgroundColor: 'var(--accent-soft)',
                                          color: 'var(--accent)',
                                        }
                                      : {
                                          backgroundColor: 'var(--surface-subtle)',
                                          color: 'var(--muted)',
                                        }
                                }
                              >
                                {modeLabel}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-3 text-right font-score text-[12.5px] text-[var(--ink)]">
                              <strong>{correct}</strong>/{total}{' '}
                              <span className="text-[var(--muted)]">({pct}%)</span>
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-3 text-right font-score text-[12.5px]">
                              {typeof att.scaledTotal === 'number' ? (
                                <span className="font-bold text-[var(--accent)]">
                                  {att.scaledTotal}
                                  {typeof att.scaledListening === 'number' &&
                                    typeof att.scaledReading === 'number' && (
                                      <span className="ml-1 text-[11px] font-normal text-[var(--muted)]">
                                        ({att.scaledListening}L/{att.scaledReading}R)
                                      </span>
                                    )}
                                </span>
                              ) : (
                                <span className="text-[var(--muted)]">—</span>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-3 text-right font-score text-[12px] text-[var(--muted)]">
                              {formatDurationCompact(att.durationSeconds)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right 3 cols: Compact exam tips & 990 target reminder */}
        <aside className="space-y-4 lg:col-span-3">
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
              <h2 className="text-[14px] font-bold text-[var(--ink)]">
                Mục tiêu 700 / 990
              </h2>
            </div>

            <div className="flex items-baseline gap-1.5">
              <span className="font-score text-[28px] font-bold leading-none text-[var(--ink)]">
                {scoreSummary.estimatedTotal}
              </span>
              <span className="font-score text-[12.5px] text-[var(--muted)]">ước tính hiện tại</span>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="mb-1 flex justify-between text-[11.5px]">
                  <span className="text-[var(--muted)]">Listening</span>
                  <span className="font-score font-semibold text-[var(--ink)]">
                    {scoreSummary.estimatedListening} / {scoreSummary.targetListening}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: `${listeningPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11.5px]">
                  <span className="text-[var(--muted)]">Reading</span>
                  <span className="font-score font-semibold text-[var(--ink)]">
                    {scoreSummary.estimatedReading} / {scoreSummary.targetReading}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: `${readingPct}%` }}
                  />
                </div>
              </div>
            </div>

            {bestScore !== null && (
              <div
                className="flex items-center gap-2 rounded-lg border px-3 py-2 text-[12px] font-semibold"
                style={{
                  backgroundColor: 'var(--ok-bg)',
                  borderColor: 'var(--ok-border)',
                  color: 'var(--ok-text)',
                }}
              >
                <Trophy className="h-4 w-4 shrink-0" strokeWidth={2} />
                <span>Điểm cao nhất đề này: {bestScore}/990</span>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-2.5">
            <h2 className="text-[14px] font-bold text-[var(--ink)]">
              Mẹo làm bài hiệu quả
            </h2>
            <ul className="space-y-2 text-[12.5px] leading-relaxed text-[var(--muted)]">
              <li>• Giữ nhịp <strong>Part 5 ≤ 20 giây/câu</strong> để dành ít nhất 52 phút cho Part 7.</li>
              <li>• Ở <strong>Part 2</strong>, cảnh giác bẫy lặp từ gần âm và ưu tiên câu trả lời gián tiếp.</li>
              <li>• Ở chế độ <strong>IIG CBT</strong>, tận dụng cờ <em>Mark for Review</em> cho các câu suy luận Part 7 chưa chắc chắn.</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
