import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Play,
  Target,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ROADMAP_DAYS } from '../data/roadmap';
import { SRS_DECK } from '../data/srsDeck';
import { buildDailySprint, buildPartDrill } from '../lib/examBuilder';
import { computeScoreSummary, computeTopScoreLevers } from '../lib/scoring';
import { getDueSrsCards } from '../lib/srs';
import type { RoadmapDay, ScoreLever } from '../types/toeic';

const MAX_SECTION_SCORE = 495;

const PHASE_WEEK_RANGES: Record<1 | 2 | 3 | 4, string> = {
  1: 'Tuần 1–2',
  2: 'Tuần 3–4',
  3: 'Tuần 5–6',
  4: 'Tuần 7–8',
};

function getSessionBadge(sessionType: RoadmapDay['sessionType']): {
  label: string;
  tone: 'milestone' | 'review' | null;
} {
  switch (sessionType) {
    case 'mini-50':
      return { label: 'Mini-Test 50', tone: 'milestone' };
    case 'mini-100':
      return { label: 'Mini-Test 100', tone: 'milestone' };
    case 'full-200':
      return { label: 'Full Mock 200', tone: 'milestone' };
    case 'mistake-review':
      return { label: 'Ôn sổ lỗi', tone: 'review' };
    default:
      return { label: '', tone: null };
  }
}

export function TodayView() {
  const { state, startSession } = useApp();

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

  const allCompleted = state.completedRoadmapDays.length >= ROADMAP_DAYS.length;

  const [expandedPhases, setExpandedPhases] = useState<Set<number>>(
    () => new Set([nextDay.phase]),
  );

  const dueSrsCount = useMemo(
    () => getDueSrsCards(SRS_DECK, state.srs, new Date().toISOString()).length,
    [state.srs],
  );

  const scoreSummary = useMemo(
    () => computeScoreSummary(state.attempts, 'all'),
    [state.attempts],
  );

  const topLevers = useMemo(
    () => computeTopScoreLevers(state.attempts, state.mistakes),
    [state.attempts, state.mistakes],
  );

  const phases = useMemo(() => {
    const groups: {
      phase: 1 | 2 | 3 | 4;
      title: string;
      days: RoadmapDay[];
      weeks: { week: number; days: RoadmapDay[] }[];
      completedCount: number;
    }[] = [];

    for (const phase of [1, 2, 3, 4] as const) {
      const days = ROADMAP_DAYS.filter((d) => d.phase === phase);
      const weekNumbers = Array.from(new Set(days.map((d) => d.week))).sort((a, b) => a - b);
      const weeks = weekNumbers.map((week) => ({
        week,
        days: days.filter((d) => d.week === week),
      }));
      const completedCount = days.filter((d) => completedSet.has(d.day)).length;
      groups.push({
        phase,
        title: days[0]?.phaseTitle ?? `Giai đoạn ${phase}`,
        days,
        weeks,
        completedCount,
      });
    }

    return groups;
  }, [completedSet]);

  const togglePhase = (phase: number) => {
    setExpandedPhases((prev) => {
      const next = new Set(prev);
      if (next.has(phase)) {
        next.delete(phase);
      } else {
        next.add(phase);
      }
      return next;
    });
  };

  const handleLaunchDay = (dayNumber: number) => {
    startSession(buildDailySprint(dayNumber, state.mistakes));
  };

  const handleLaunchLever = (lever: ScoreLever) => {
    let session = buildPartDrill({
      part: lever.part,
      trapType: lever.trapType ?? 'all',
    });
    if (session.questions.length === 0) {
      session = buildPartDrill({
        part: lever.part,
        trapType: lever.trapType ?? 'all',
        includeMock: true,
      });
    }
    if (session.questions.length === 0) {
      session = buildPartDrill({
        part: lever.part,
        trapType: 'all',
        includeMock: true,
      });
    }
    if (session.questions.length > 0) {
      startSession(session);
    }
  };

  const completedTotal = Math.min(ROADMAP_DAYS.length, completedSet.size);
  const overallProgressPct = Math.round((completedTotal / ROADMAP_DAYS.length) * 100);
  const totalDelta = scoreSummary.estimatedTotal - state.baselineScore;
  const listeningPct = Math.min(100, Math.round((scoreSummary.estimatedListening / MAX_SECTION_SCORE) * 100));
  const listeningTargetPct = Math.round((scoreSummary.targetListening / MAX_SECTION_SCORE) * 100);
  const readingPct = Math.min(100, Math.round((scoreSummary.estimatedReading / MAX_SECTION_SCORE) * 100));
  const readingTargetPct = Math.round((scoreSummary.targetReading / MAX_SECTION_SCORE) * 100);
  const nextDayBadge = getSessionBadge(nextDay.sessionType);

  return (
    <div className="space-y-6">
      {/* Page title row */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-[22px] font-bold tracking-tight text-[var(--ink)]">
          Hôm nay
        </h1>
        <p className="font-score text-[12px] text-[var(--muted)]">
          {completedTotal} / {ROADMAP_DAYS.length} ngày hoàn thành ({overallProgressPct}%)
        </p>
      </div>

      {/* Hero Daily Sprint Card */}
      <section
        aria-label="Phiên học hôm nay"
        className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
      >
        <div className="p-6 sm:p-7">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-md bg-[var(--accent-soft)] px-2.5 py-1 font-score text-[12px] font-semibold text-[var(--accent)]">
              Tuần {nextDay.week} • Ngày {nextDay.day} / {ROADMAP_DAYS.length}
            </span>
            <span className="inline-flex items-center rounded-md bg-[var(--surface-subtle)] px-2.5 py-1 text-[12px] font-medium text-[var(--muted)]">
              Giai đoạn {nextDay.phase}: {nextDay.phaseTitle}
            </span>
            {nextDayBadge.tone === 'milestone' && (
              <span className="inline-flex items-center rounded-md border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--warn-text)]">
                {nextDayBadge.label}
              </span>
            )}
            {allCompleted && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[var(--ok-border)] bg-[var(--ok-bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--ok-text)]">
                <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
                Đã xong lộ trình
              </span>
            )}
          </div>

          <div className="mt-4 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0 flex-1 space-y-2.5">
              <h2 className="text-[22px] sm:text-[26px] font-bold leading-snug tracking-tight text-[var(--ink)]">
                {nextDay.title}
              </h2>
              <p className="max-w-[66ch] text-[14.5px] leading-relaxed text-[var(--muted)]">
                {nextDay.focusNote}
              </p>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-[13px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                  <span className="font-score text-[var(--ink)]">{nextDay.estimatedMinutes}</span> phút
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                  <span className="font-score text-[var(--ink)]">{dueSrsCount}</span> thẻ SRS đến hạn
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Target className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                  <span>
                    Trọng tâm:{' '}
                    <span className="font-score text-[var(--ink)]">
                      {nextDay.parts.map((p) => `P${p}`).join(' · ')}
                    </span>
                  </span>
                </span>
              </div>
            </div>

            <div className="shrink-0">
              <button
                type="button"
                onClick={() => handleLaunchDay(nextDay.day)}
                className="inline-flex w-full md:w-auto items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-6 py-3 text-[14.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                Bắt đầu học ngay
              </button>
            </div>
          </div>
        </div>

        {/* Hairline progress rail */}
        <div
          role="progressbar"
          aria-valuenow={overallProgressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Tiến độ lộ trình 56 ngày"
          className="h-1 w-full bg-[var(--surface-subtle)]"
        >
          <div
            className="h-full bg-[var(--accent)] transition-all duration-300"
            style={{ width: `${overallProgressPct}%` }}
          />
        </div>
      </section>

      {/* 2-Column Overview Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left (5 cols): Estimated Score Card */}
        <section
          aria-label="Ước tính điểm hiện tại"
          className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 lg:col-span-5"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[14px] font-semibold text-[var(--ink)]">
                Ước tính điểm hiện tại
              </h3>
              <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 font-score text-[11px] font-medium text-[var(--muted)]">
                Mục tiêu {scoreSummary.targetTotal}
              </span>
            </div>

            <div className="mt-4 flex items-baseline gap-2">
              <span className="font-score text-[42px] font-bold leading-none tracking-tight text-[var(--ink)]">
                {scoreSummary.estimatedTotal}
              </span>
              <span className="font-score text-[15px] text-[var(--muted)]">/ 990</span>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[12.5px]">
              <span
                className={`inline-flex items-center rounded px-2 py-0.5 font-score text-[11.5px] font-semibold ${
                  totalDelta > 0
                    ? 'bg-[var(--ok-bg)] text-[var(--ok-text)]'
                    : totalDelta < 0
                      ? 'bg-[var(--err-bg)] text-[var(--err-text)]'
                      : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
                }`}
              >
                {totalDelta > 0 ? `+${totalDelta}` : totalDelta} so với mốc {state.baselineScore}
              </span>
              {!scoreSummary.hasRealData && (
                <span className="text-[12px] text-[var(--muted)]">
                  Điểm xuất phát tham khảo
                </span>
              )}
            </div>

            {/* Section target bars */}
            <div className="mt-6 space-y-4">
              <div>
                <div className="mb-1.5 flex items-baseline justify-between text-[12.5px]">
                  <span className="font-medium text-[var(--ink)]">Listening</span>
                  <span className="font-score text-[var(--muted)]">
                    <span className="font-semibold text-[var(--ink)]">
                      {scoreSummary.estimatedListening}
                    </span>{' '}
                    / {scoreSummary.targetListening}
                  </span>
                </div>
                <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${listeningPct}%` }}
                  />
                  <span
                    aria-hidden="true"
                    title={`Mốc Listening ${scoreSummary.targetListening}`}
                    className="absolute inset-y-0 w-[2px] bg-[var(--ink)]/45"
                    style={{ left: `${listeningTargetPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-baseline justify-between text-[12.5px]">
                  <span className="font-medium text-[var(--ink)]">Reading</span>
                  <span className="font-score text-[var(--muted)]">
                    <span className="font-semibold text-[var(--ink)]">
                      {scoreSummary.estimatedReading}
                    </span>{' '}
                    / {scoreSummary.targetReading}
                  </span>
                </div>
                <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${readingPct}%` }}
                  />
                  <span
                    aria-hidden="true"
                    title={`Mốc Reading ${scoreSummary.targetReading}`}
                    className="absolute inset-y-0 w-[2px] bg-[var(--ink)]/45"
                    style={{ left: `${readingTargetPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-4 text-[12px] text-[var(--muted)]">
            <span>
              {scoreSummary.estimatedTotal >= scoreSummary.targetTotal
                ? 'Đang ở ngưỡng mục tiêu 700+'
                : `Còn thiếu ${scoreSummary.targetTotal - scoreSummary.estimatedTotal} điểm tới 700`}
            </span>
            {(scoreSummary.part5AvgSeconds !== null || scoreSummary.part7AvgSeconds !== null) && (
              <span className="font-score">
                {scoreSummary.part5AvgSeconds !== null && `P5: ${scoreSummary.part5AvgSeconds}s`}
                {scoreSummary.part5AvgSeconds !== null &&
                  scoreSummary.part7AvgSeconds !== null &&
                  ' · '}
                {scoreSummary.part7AvgSeconds !== null && `P7: ${scoreSummary.part7AvgSeconds}s`}
              </span>
            )}
          </div>
        </section>

        {/* Right (7 cols): Top 3 Score Levers */}
        <section
          aria-label="3 điểm dễ kéo điểm nhất"
          className="flex flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] lg:col-span-7"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-6 py-4">
            <h3 className="text-[14px] font-semibold text-[var(--ink)]">
              3 điểm dễ kéo điểm nhất
            </h3>
            <span className="text-[12px] text-[var(--muted)]">
              Nhấn để luyện ngay
            </span>
          </div>

          <div className="divide-y divide-[var(--border)] flex-1">
            {topLevers.map((lever, idx) => (
              <button
                key={lever.id}
                type="button"
                onClick={() => handleLaunchLever(lever)}
                className="group flex w-full items-start gap-4 px-6 py-4 text-left transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                <span className="mt-0.5 font-score text-[13px] font-semibold text-[var(--muted)]">
                  0{idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-semibold text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors">
                      {lever.title}
                    </span>
                    <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-score text-[11px] font-medium text-[var(--muted)]">
                      Part {lever.part}
                    </span>
                  </div>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--muted)]">
                    {lever.detail}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px]">
                    <span className="font-score text-[var(--muted)]">
                      {lever.currentPct !== null ? `${lever.currentPct}%` : '—'} → {lever.targetPct}%
                    </span>
                    <span className="rounded bg-[var(--ok-bg)] px-2 py-0.5 font-score font-semibold text-[var(--ok-text)]">
                      {lever.estimatedGain}
                    </span>
                  </div>
                </div>
                <ArrowUpRight
                  className="mt-1 h-4 w-4 shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[var(--accent)]"
                  strokeWidth={1.8}
                />
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* 8-Week (56-Day) Roadmap Accordions */}
      <section aria-label="Lộ trình 8 tuần (56 ngày)" className="space-y-3 pt-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-bold tracking-tight text-[var(--ink)]">
            Lộ trình 8 tuần (56 ngày)
          </h2>
          <span className="text-[12.5px] text-[var(--muted)]">
            4 giai đoạn · Từ nền tốc độ tới Full Mock 200
          </span>
        </div>

        <div className="space-y-3">
          {phases.map((group) => {
            const isExpanded = expandedPhases.has(group.phase);
            const isActivePhase = group.phase === nextDay.phase;
            const phasePct = Math.round((group.completedCount / group.days.length) * 100);

            return (
              <div
                key={group.phase}
                className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
              >
                <button
                  type="button"
                  onClick={() => togglePhase(group.phase)}
                  aria-expanded={isExpanded}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-score text-[11.5px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                        Giai đoạn {group.phase}
                      </span>
                      <span className="text-[11.5px] text-[var(--muted)]">
                        • {PHASE_WEEK_RANGES[group.phase]}
                      </span>
                      {isActivePhase && !allCompleted && (
                        <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                          Đang học
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 truncate text-[15px] font-semibold text-[var(--ink)]">
                      {group.title}
                    </h3>
                  </div>

                  <div className="flex shrink-0 items-center gap-4">
                    <div className="hidden sm:flex items-center gap-2.5">
                      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                        <div
                          className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                          style={{ width: `${phasePct}%` }}
                        />
                      </div>
                      <span className="font-score text-[12px] text-[var(--muted)]">
                        {group.completedCount}/{group.days.length}
                      </span>
                    </div>
                    <span className="sm:hidden font-score text-[12px] text-[var(--muted)]">
                      {group.completedCount}/{group.days.length}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-[var(--muted)] transition-transform duration-200 ${
                        isExpanded ? 'rotate-180' : ''
                      }`}
                      strokeWidth={2}
                    />
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-[var(--border)]">
                    {group.weeks.map((weekBlock) => (
                      <div key={weekBlock.week}>
                        <div className="border-b border-[var(--border)] bg-[var(--bg)] px-5 py-2 font-score text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                          Tuần {weekBlock.week}
                        </div>
                        <ul className="divide-y divide-[var(--border)]">
                          {weekBlock.days.map((day) => {
                            const isDone = completedSet.has(day.day);
                            const isNext = day.day === nextDay.day && !allCompleted;
                            const badge = getSessionBadge(day.sessionType);

                            return (
                              <li
                                key={day.day}
                                className={`flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between ${
                                  isNext ? 'bg-[var(--accent-soft)]/50' : ''
                                }`}
                              >
                                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                                  <span
                                    aria-label={isDone ? 'Đã hoàn thành' : `Ngày ${day.day}`}
                                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border font-score text-[11.5px] font-semibold ${
                                      isDone
                                        ? 'border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]'
                                        : isNext
                                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
                                    }`}
                                  >
                                    {isDone ? (
                                      <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                                    ) : (
                                      day.day
                                    )}
                                  </span>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-[13.5px] font-semibold text-[var(--ink)]">
                                        Ngày {day.day}: {day.title}
                                      </span>
                                      {badge.tone === 'milestone' && (
                                        <span className="rounded border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--warn-text)]">
                                          {badge.label}
                                        </span>
                                      )}
                                      {badge.tone === 'review' && (
                                        <span className="rounded bg-[var(--surface-subtle)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--muted)]">
                                          {badge.label}
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--muted)]">
                                      {day.focusNote}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center justify-between gap-3 pl-10 sm:justify-end sm:pl-0">
                                  <span className="font-score text-[12px] text-[var(--muted)]">
                                    {day.estimatedMinutes}p
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleLaunchDay(day.day)}
                                    className={`rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                                      isNext
                                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
                                        : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                                    }`}
                                  >
                                    {isDone ? 'Học lại' : 'Học bài này'}
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
