import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Headphones,
  BookOpen,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ALL_BUILTIN_QUESTIONS } from '../data';
import { PART_TARGET_ACCURACY } from '../data/scoreTable';
import { buildPartDrill } from '../lib/examBuilder';
import { computeScoreSummary } from '../lib/scoring';
import type { Accent, PartNumber, TrapType } from '../types/toeic';

const PARTS: readonly PartNumber[] = [1, 2, 3, 4, 5, 6, 7];
const ACCENTS: readonly (Accent | 'all')[] = ['all', 'US', 'UK', 'AU', 'CA'];

const PART_META: Record<
  PartNumber,
  { name: string; skill: 'Nghe' | 'Đọc'; desc: string }
> = {
  1: { name: 'Mô tả tranh', skill: 'Nghe', desc: 'Ảnh thực tế, bẫy chủ động / bị động' },
  2: { name: 'Hỏi – Đáp', skill: 'Nghe', desc: 'Phản xạ WH, trả lời gián tiếp' },
  3: { name: 'Hội thoại ngắn', skill: 'Nghe', desc: '3 người nói, bảng biểu & paraphrase' },
  4: { name: 'Bài nói ngắn', skill: 'Nghe', desc: 'Thông báo, lịch trình & ý định' },
  5: { name: 'Hoàn thành câu', skill: 'Đọc', desc: 'Nhịp 20s/câu, từ loại & collocation' },
  6: { name: 'Hoàn thành đoạn văn', skill: 'Đọc', desc: 'Liên kết câu, thì & chèn câu' },
  7: { name: 'Đọc hiểu', skill: 'Đọc', desc: 'Chat, email, hóa đơn & suy luận chéo' },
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

export function PartDrillsView() {
  const { state, customPacks, startSession } = useApp();

  const [sourceKey, setSourceKey] = useState<string>('builtin');
  const [includeMock, setIncludeMock] = useState(false);
  const [immediateFeedback, setImmediateFeedback] = useState(true);
  const [accentFilter, setAccentFilter] = useState<Accent | 'all'>('all');
  const [trapFilter, setTrapFilter] = useState<TrapType | 'all'>('all');
  const [focusedPart, setFocusedPart] = useState<PartNumber>(1);

  const selectedPack = useMemo(
    () =>
      sourceKey.startsWith('custom:')
        ? customPacks.find((p) => p.id === sourceKey.slice('custom:'.length))
        : undefined,
    [sourceKey, customPacks],
  );

  const scoreSummary = useMemo(
    () =>
      computeScoreSummary(
        state.attempts,
        selectedPack ? 'custom' : 'builtin',
      ),
    [state.attempts, selectedPack],
  );

  const sourceQuestions = selectedPack
    ? selectedPack.questions
    : ALL_BUILTIN_QUESTIONS;

  const partAvailability = useMemo(() => {
    const map = new Map<
      PartNumber,
      { count: number; traps: TrapType[] }
    >();

    for (const part of PARTS) {
      const qs = sourceQuestions.filter((q) => {
        if (q.part !== part) return false;
        if (!selectedPack && !includeMock && q.pool !== 'drill') return false;
        if (!selectedPack && includeMock && q.pool !== 'drill' && q.pool !== 'mock') {
          return false;
        }
        return true;
      });

      const trapSet = new Set<TrapType>();
      for (const q of qs) trapSet.add(q.trapType);

      // Compute exact count via buildPartDrill so card badges match the launched session 1:1.
      const matched = buildPartDrill({
        part,
        trapType: 'all',
        accent: part <= 4 ? accentFilter : 'all',
        includeMock: selectedPack ? false : includeMock,
        customPack: selectedPack,
        immediateFeedback,
      });

      map.set(part, {
        count: matched.questions.length,
        traps: Array.from(trapSet),
      });
    }

    return map;
  }, [sourceQuestions, selectedPack, includeMock, accentFilter, immediateFeedback]);

  const focusedTraps = partAvailability.get(focusedPart)?.traps ?? [];

  const effectiveTrapFilter: TrapType | 'all' =
    trapFilter === 'all' || focusedTraps.includes(trapFilter) ? trapFilter : 'all';

  const focusedMatchCount = useMemo(() => {
    const session = buildPartDrill({
      part: focusedPart,
      trapType: effectiveTrapFilter,
      accent: focusedPart <= 4 ? accentFilter : 'all',
      includeMock: selectedPack ? false : includeMock,
      customPack: selectedPack,
      immediateFeedback,
    });
    return session.questions.length;
  }, [
    focusedPart,
    effectiveTrapFilter,
    accentFilter,
    selectedPack,
    includeMock,
    immediateFeedback,
  ]);

  const handleSelectPart = (part: PartNumber) => {
    setFocusedPart(part);
    const nextTraps = partAvailability.get(part)?.traps ?? [];
    if (trapFilter !== 'all' && !nextTraps.includes(trapFilter)) {
      setTrapFilter('all');
    }
  };

  const launchPart = (part: PartNumber, trap: TrapType | 'all' = 'all') => {
    const session = buildPartDrill({
      part,
      trapType: trap,
      accent: part <= 4 ? accentFilter : 'all',
      includeMock: selectedPack ? false : includeMock,
      customPack: selectedPack,
      immediateFeedback,
    });
    if (session.questions.length > 0) {
      startSession(session);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-[22px] font-bold tracking-tight text-[var(--ink)]">
          Luyện Part
        </h1>
        <p className="text-[13.5px] text-[var(--muted)]">
          Luyện chuyên sâu từng Part 1–7 theo dạng bẫy, giọng đọc 4 miền và nguồn đề.
        </p>
      </div>

      {/* Top Filter Bar: Source, Mock Warning, Mode, Accent */}
      <section
        aria-label="Bộ lọc nguồn luyện tập"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 space-y-4"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-end">
          {/* Source Selector */}
          <div className="md:col-span-5 space-y-1.5">
            <label
              htmlFor="drill-source-select"
              className="block text-[12px] font-semibold text-[var(--muted)]"
            >
              Nguồn câu hỏi
            </label>
            <select
              id="drill-source-select"
              value={sourceKey}
              onChange={(e) => {
                setSourceKey(e.target.value);
                setTrapFilter('all');
              }}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13.5px] font-medium text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            >
              <option value="builtin">Kho luyện tập tích hợp</option>
              {customPacks.map((pack) => (
                <option key={pack.id} value={`custom:${pack.id}`}>
                  Bộ tự nạp: {pack.name} ({pack.questions.length} câu)
                </option>
              ))}
            </select>
          </div>

          {/* Feedback Mode Toggle */}
          <div className="md:col-span-4 space-y-1.5">
            <span className="block text-[12px] font-semibold text-[var(--muted)]">
              Chế độ chấm điểm
            </span>
            <div
              role="group"
              aria-label="Chế độ chữa bài"
              className="grid grid-cols-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5"
            >
              <button
                type="button"
                onClick={() => setImmediateFeedback(true)}
                aria-pressed={immediateFeedback}
                className={`rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                  immediateFeedback
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                Chữa bài ngay
              </button>
              <button
                type="button"
                onClick={() => setImmediateFeedback(false)}
                aria-pressed={!immediateFeedback}
                className={`rounded-md px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                  !immediateFeedback
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                Nộp cuối bài
              </button>
            </div>
          </div>

          {/* Accent Filter */}
          <div className="md:col-span-3 space-y-1.5">
            <span className="block text-[12px] font-semibold text-[var(--muted)]">
              Giọng đọc (P1–P4)
            </span>
            <div
              role="group"
              aria-label="Lọc giọng đọc Listening"
              className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5"
            >
              {ACCENTS.map((acc) => {
                const active = accentFilter === acc;
                return (
                  <button
                    key={acc}
                    type="button"
                    onClick={() => setAccentFilter(acc)}
                    aria-pressed={active}
                    className={`flex-1 rounded-md px-1.5 py-1.5 font-score text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {acc === 'all' ? 'Tất cả' : acc}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Include Mock Pool checkbox (built-in source only) */}
        {!selectedPack && (
          <div className="space-y-2 border-t border-[var(--border)] pt-3.5">
            <label className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[var(--ink)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeMock}
                onChange={(e) => setIncludeMock(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--border)] accent-[var(--accent)] cursor-pointer"
              />
              Bao gồm câu Mock Test (200 câu)
            </label>

            {includeMock && (
              <div className="flex items-start gap-2 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3 py-2 text-[12.5px] text-[var(--warn-text)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                <span>
                  Lưu ý: đang mở kho đề Full Mock 200 câu. Luyện trước có thể làm lộ câu hỏi khi bạn làm bài thi thử đánh giá điểm thật.
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 7-Part Card Grid */}
      <section aria-label="Danh sách 7 Part TOEIC" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {PARTS.map((part) => {
          const meta = PART_META[part];
          const stat = scoreSummary.partStats.find((s) => s.part === part);
          const targetPct = PART_TARGET_ACCURACY[part];
          const avail = partAvailability.get(part)?.count ?? 0;
          const isFocused = focusedPart === part;
          const hasData = (stat?.total ?? 0) > 0;
          const accPct = stat?.accuracyPct ?? 0;
          const meetsTarget = hasData && accPct >= targetPct;

          return (
            <article
              key={part}
              className={`flex flex-col justify-between rounded-xl border bg-[var(--surface)] p-4 transition-colors ${
                isFocused
                  ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                  : 'border-[var(--border)] hover:border-[var(--muted)]/60'
              }`}
            >
              <button
                type="button"
                onClick={() => handleSelectPart(part)}
                aria-pressed={isFocused}
                className="w-full text-left cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
                    {meta.skill === 'Nghe' ? (
                      <Headphones className="h-3 w-3" strokeWidth={2} />
                    ) : (
                      <BookOpen className="h-3 w-3" strokeWidth={2} />
                    )}
                    {meta.skill}
                  </span>
                  <span className="font-score text-[11.5px] font-medium text-[var(--muted)]">
                    {avail} câu
                  </span>
                </div>

                <h2 className="mt-2.5 text-[15px] font-bold text-[var(--ink)]">
                  Part {part}: {meta.name}
                </h2>
                <p className="mt-1 text-[12px] leading-relaxed text-[var(--muted)]">
                  {meta.desc}
                </p>

                {/* Live accuracy vs 700 benchmark */}
                <div className="mt-3.5 space-y-1.5">
                  <div className="flex items-baseline justify-between text-[11.5px]">
                    <span className="font-score font-bold text-[var(--ink)]">
                      {hasData ? (
                        <span style={{ color: meetsTarget ? 'var(--ok-text)' : 'var(--ink)' }}>
                          {accPct}%
                        </span>
                      ) : (
                        <span className="text-[var(--muted)]">Chưa làm</span>
                      )}
                    </span>
                    <span className="font-score text-[var(--muted)]">
                      Mốc ≥{targetPct}%
                    </span>
                  </div>
                  <div className="relative h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: hasData ? `${accPct}%` : '0%',
                        backgroundColor: meetsTarget ? 'var(--ok-border)' : 'var(--accent)',
                      }}
                    />
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 w-[2px] bg-[var(--ink)]/45"
                      style={{ left: `${targetPct}%` }}
                    />
                  </div>
                </div>
              </button>

              <button
                type="button"
                disabled={avail === 0}
                onClick={() => launchPart(part, 'all')}
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[12.5px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Luyện Part {part}
              </button>
            </article>
          );
        })}
      </section>

      {/* Contextual Trap-Type Filter Panel for the Selected Part */}
      <section
        aria-label={`Lọc dạng bẫy cho Part ${focusedPart}`}
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
            <h3 className="text-[15px] font-bold text-[var(--ink)]">
              Lọc sâu dạng bẫy — Part {focusedPart}: {PART_META[focusedPart].name}
            </h3>
          </div>
          <span className="font-score text-[12px] font-semibold text-[var(--muted)]">
            Khớp {focusedMatchCount} câu
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTrapFilter('all')}
            aria-pressed={effectiveTrapFilter === 'all'}
            className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
              effectiveTrapFilter === 'all'
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Tất cả dạng bẫy
          </button>

          {focusedTraps.map((trap) => {
            const active = effectiveTrapFilter === trap;
            return (
              <button
                key={trap}
                type="button"
                onClick={() => setTrapFilter(trap)}
                aria-pressed={active}
                className={`rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                {TRAP_LABELS_VI[trap]}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
          <p className="text-[12.5px] text-[var(--muted)]">
            {focusedPart <= 4
              ? `Đang lọc giọng đọc: ${accentFilter === 'all' ? 'Tất cả (US/UK/AU/CA)' : accentFilter}`
              : 'Bộ lọc giọng đọc chỉ áp dụng cho Part 1–4 (Nghe).'}
            {' · '}
            {immediateFeedback ? 'Chữa bài ngay từng câu' : 'Nộp bài & xem điểm cuối phiên'}
          </p>

          <button
            type="button"
            disabled={focusedMatchCount === 0}
            onClick={() => launchPart(focusedPart, effectiveTrapFilter)}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-[13.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current" />
            Bắt đầu luyện ({focusedMatchCount} câu)
          </button>
        </div>
      </section>
    </div>
  );
}
