import { useMemo, useState } from 'react';
import {
  Clock,
  FolderPlus,
  Headphones,
  Layers,
  Play,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  buildCustomPackExam,
  buildFullMockExam,
  buildMiniTest,
} from '../lib/examBuilder';
import type { AttemptMode, CustomPack } from '../types/toeic';

function calcPackMinutes(pack: CustomPack): number {
  const seconds =
    pack.questions.length === 200
      ? 7200
      : Math.max(300, Math.round(pack.questions.length * 36));
  return Math.round(seconds / 60);
}

function getLatestAttemptSummary(
  attempts: ReturnType<typeof useApp>['state']['attempts'],
  mode: AttemptMode,
  packId?: string,
) {
  const matched = attempts.filter(
    (a) => a.mode === mode && (!packId || a.packId === packId),
  );
  if (matched.length === 0) return null;
  const sorted = [...matched].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  const latest = sorted[0];
  const total = latest.answers.length;
  const correct = latest.answers.filter((a) => a.correct).length;
  const score = latest.scaledTotal ?? null;
  return { count: matched.length, latestCorrect: correct, latestTotal: total, latestScore: score };
}

export function ExamSimulatorView() {
  const { state, customPacks, startSession, setActiveTab } = useApp();
  const [strictListening, setStrictListening] = useState(true);

  const mini50Summary = useMemo(
    () => getLatestAttemptSummary(state.attempts, 'mini-50'),
    [state.attempts],
  );
  const mini100Summary = useMemo(
    () => getLatestAttemptSummary(state.attempts, 'mini-100'),
    [state.attempts],
  );
  const full200Summary = useMemo(
    () => getLatestAttemptSummary(state.attempts, 'full-200'),
    [state.attempts],
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-[22px] font-bold tracking-tight text-[var(--ink)]">
          Thi thử
        </h1>
        <p className="text-[13.5px] text-[var(--muted)]">
          Giả lập bấm giờ chuẩn ETS 2024–2026 và chấm điểm quy đổi 990 ngay sau khi nộp bài.
        </p>
      </div>

      {/* Listening Strictness Toggle Card */}
      <section className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
            <Headphones className="h-[18px] w-[18px]" strokeWidth={2} />
          </div>
          <div>
            <h2 className="text-[14px] font-bold text-[var(--ink)]">
              Chế độ phát âm thanh khi thi thử
            </h2>
            <p className="text-[12.5px] text-[var(--muted)]">
              {strictListening
                ? 'Nghe 1 lượt duy nhất giống phòng thi thật (khóa nút Nghe lại sau khi phát hết).'
                : 'Cho phép tua lại từng đoạn nghe để tự luyện hoặc kiểm tra kỹ trước khi nộp bài.'}
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Chế độ nghe phòng thi"
          className="grid shrink-0 grid-cols-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5"
        >
          <button
            type="button"
            onClick={() => setStrictListening(true)}
            aria-pressed={strictListening}
            className={`rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
              strictListening
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Chuẩn phòng thi (1 lượt)
          </button>
          <button
            type="button"
            onClick={() => setStrictListening(false)}
            aria-pressed={!strictListening}
            className={`rounded-md px-3 py-1.5 text-[12px] font-semibold transition-colors cursor-pointer ${
              !strictListening
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Tự do tua nghe
          </button>
        </div>
      </section>

      {/* Main Built-In Exam Cards */}
      <section aria-label="Bộ đề thi thử tích hợp" className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {/* Mini-Test 50 */}
        <article className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-md bg-[var(--surface-subtle)] px-2.5 py-0.5 font-score text-[11px] font-semibold text-[var(--muted)]">
                Kho Drill
              </span>
              <span className="inline-flex items-center gap-1 font-score text-[12px] text-[var(--muted)]">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.8} />
                30 phút
              </span>
            </div>

            <h3 className="mt-3 text-[17px] font-bold text-[var(--ink)]">
              Mini-Test 50 câu
            </h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--muted)]">
              25 Nghe + 25 Đọc lấy từ kho Drill, không làm lộ câu hỏi của đề Full Mock 200.
            </p>
            <p className="mt-3 rounded-lg bg-[var(--bg)] px-3 py-2 font-score text-[11.5px] text-[var(--muted)]">
              P1:3 · P2:7 · P3:9 · P4:6 · P5:12 · P6:4 · P7:9
            </p>

            {mini50Summary && (
              <p className="mt-3 text-[12px] text-[var(--muted)]">
                Đã thi <strong className="font-score text-[var(--ink)]">{mini50Summary.count}</strong> lần · Gần nhất:{' '}
                <strong className="font-score text-[var(--ink)]">
                  {mini50Summary.latestScore ?? `${mini50Summary.latestCorrect}/${mini50Summary.latestTotal}`}
                </strong>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => startSession(buildMiniTest(50, { strictListening }))}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current" />
            Bắt đầu Mini-Test 50
          </button>
        </article>

        {/* Mini-Test 100 */}
        <article className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-md bg-[var(--surface-subtle)] px-2.5 py-0.5 font-score text-[11px] font-semibold text-[var(--muted)]">
                Kiểm tra sức bền
              </span>
              <span className="inline-flex items-center gap-1 font-score text-[12px] text-[var(--muted)]">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.8} />
                60 phút
              </span>
            </div>

            <h3 className="mt-3 text-[17px] font-bold text-[var(--ink)]">
              Mini-Test 100 câu
            </h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--muted)]">
              50 Nghe + 50 Đọc (kho Drill) kèm đoạn kép &amp; đoạn ba Part 7 để kiểm tra sức bền.
            </p>
            <p className="mt-3 rounded-lg bg-[var(--bg)] px-3 py-2 font-score text-[11.5px] text-[var(--muted)]">
              P1:5 · P2:12 · P3:18 · P4:15 · P5:15 · P6:16 · P7:19
            </p>

            {mini100Summary && (
              <p className="mt-3 text-[12px] text-[var(--muted)]">
                Đã thi <strong className="font-score text-[var(--ink)]">{mini100Summary.count}</strong> lần · Gần nhất:{' '}
                <strong className="font-score text-[var(--ink)]">
                  {mini100Summary.latestScore ?? `${mini100Summary.latestCorrect}/${mini100Summary.latestTotal}`}
                </strong>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => startSession(buildMiniTest(100, { strictListening }))}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current" />
            Bắt đầu Mini-Test 100
          </button>
        </article>

        {/* Full Mock 200 */}
        <article className="flex flex-col justify-between rounded-xl border-[1.5px] border-[var(--accent)] bg-[var(--surface)] p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]">
                <Trophy className="h-3.5 w-3.5" strokeWidth={2} />
                Chuẩn ETS 2024–2026
              </span>
              <span className="inline-flex items-center gap-1 font-score text-[12px] font-semibold text-[var(--ink)]">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.8} />
                120 phút
              </span>
            </div>

            <h3 className="mt-3 text-[17px] font-bold text-[var(--ink)]">
              Full Mock Test 200 câu
            </h3>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--muted)]">
              45 phút Nghe + 75 phút Đọc với 200 câu độc lập hoàn toàn với kho Drill luyện tập.
            </p>
            <p className="mt-3 rounded-lg bg-[var(--bg)] px-3 py-2 font-score text-[11.5px] text-[var(--muted)]">
              P1:6 · P2:25 · P3:39 · P4:30 · P5:30 · P6:16 · P7:54
            </p>

            {full200Summary && (
              <p className="mt-3 text-[12px] text-[var(--muted)]">
                Đã thi <strong className="font-score text-[var(--ink)]">{full200Summary.count}</strong> lần · Điểm gần nhất:{' '}
                <strong className="font-score text-[var(--accent)]">
                  {full200Summary.latestScore ?? `${full200Summary.latestCorrect}/${full200Summary.latestTotal}`}
                </strong>
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => startSession(buildFullMockExam({ strictListening }))}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            <ShieldCheck className="h-4 w-4" strokeWidth={2} />
            Bắt đầu Full Mock 200
          </button>
        </article>
      </section>

      {/* Standalone Custom Pack Exams */}
      <section aria-label="Bộ đề tự nạp" className="space-y-3 pt-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[17px] font-bold tracking-tight text-[var(--ink)]">
            Bộ đề tự nạp
          </h2>
          <span className="text-[12.5px] text-[var(--muted)]">
            Thi riêng biệt, không trộn với điểm Full Mock gốc
          </span>
        </div>

        {customPacks.length === 0 ? (
          <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-subtle)] text-[var(--muted)]">
                <FolderPlus className="h-5 w-5" strokeWidth={1.8} />
              </div>
              <div>
                <h3 className="text-[14.5px] font-bold text-[var(--ink)]">
                  Chưa có bộ đề tự nạp nào
                </h3>
                <p className="mt-0.5 text-[13px] text-[var(--muted)]">
                  Bạn có thể nạp thêm gói đề JSON kèm ảnh/MP3 trong mục Cài đặt &amp; Nạp đề để thi riêng ngay tại đây.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="shrink-0 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              Mở Cài đặt &amp; Nạp đề
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {customPacks.map((pack) => {
              const minutes = calcPackMinutes(pack);
              const lCount = pack.questions.filter((q) => q.part <= 4).length;
              const rCount = pack.questions.filter((q) => q.part >= 5).length;
              const summary = getLatestAttemptSummary(
                state.attempts,
                'custom-exam',
                pack.id,
              );

              return (
                <article
                  key={pack.id}
                  className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
                        <Layers className="h-3 w-3" strokeWidth={2} />
                        Bộ tự nạp
                      </span>
                      <span className="inline-flex items-center gap-1 font-score text-[12px] text-[var(--muted)]">
                        <Clock className="h-3.5 w-3.5" strokeWidth={1.8} />
                        {minutes} phút
                      </span>
                    </div>

                    <h3 className="mt-2.5 text-[16px] font-bold text-[var(--ink)]">
                      {pack.name}
                    </h3>
                    {pack.description && (
                      <p className="mt-1 text-[13px] text-[var(--muted)]">
                        {pack.description}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-3 font-score text-[12px] text-[var(--muted)]">
                      <span>{pack.questions.length} câu</span>
                      <span>·</span>
                      <span>{lCount} Nghe / {rCount} Đọc</span>
                    </div>

                    {summary && (
                      <p className="mt-2 text-[12px] text-[var(--muted)]">
                        Đã thi <strong className="font-score text-[var(--ink)]">{summary.count}</strong> lần · Gần nhất:{' '}
                        <strong className="font-score text-[var(--ink)]">
                          {summary.latestScore ?? `${summary.latestCorrect}/${summary.latestTotal}`}
                        </strong>
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      startSession(
                        buildCustomPackExam(pack, { strictListening }),
                      )
                    }
                    className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    Bắt đầu thi riêng bộ này
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
