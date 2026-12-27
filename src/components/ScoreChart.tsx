import { TrendingUp } from 'lucide-react';
import type { ScorePoint } from '../types/toeic';

export interface ScoreChartProps {
  points: ScorePoint[];
  targetTotal?: number;
}

const VIEW_W = 640;
const VIEW_H = 240;
const PAD_LEFT = 48;
const PAD_RIGHT = 24;
const PAD_TOP = 24;
const PAD_BOTTOM = 42;
const PLOT_W = VIEW_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM;
const MAX_SCORE = 990;

const Y_TICKS = [0, 250, 500, 990];

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_SCORE, value));
}

function yForScore(score: number): number {
  const ratio = clampScore(score) / MAX_SCORE;
  return PAD_TOP + PLOT_H * (1 - ratio);
}

function xForIndex(index: number, count: number): number {
  if (count <= 1) return PAD_LEFT + PLOT_W / 2;
  return PAD_LEFT + (index / (count - 1)) * PLOT_W;
}

function formatShortDate(raw: string, fallbackIndex: number): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return `#${fallbackIndex + 1}`;
  const day = String(parsed.getDate()).padStart(2, '0');
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}`;
}

function toPolylinePoints(
  points: ScorePoint[],
  accessor: (p: ScorePoint) => number,
): string {
  return points
    .map((p, idx) => `${xForIndex(idx, points.length).toFixed(1)},${yForScore(accessor(p)).toFixed(1)}`)
    .join(' ');
}

export function ScoreChart({ points, targetTotal = 700 }: ScoreChartProps) {
  const safeTarget = clampScore(targetTotal);

  if (points.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] px-6 py-10 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
          <TrendingUp className="h-5 w-5" strokeWidth={1.8} />
        </div>
        <h3 className="mt-3 text-[14.5px] font-bold text-[var(--ink)]">
          Chưa có dữ liệu biểu đồ xu hướng
        </h3>
        <p className="mt-1.5 max-w-[46ch] text-[13px] leading-relaxed text-[var(--muted)]">
          Hoàn thành một bài Mini-Test 50/100, bài luyện tập hoặc Full Mock 200 để biểu đồ tự vẽ hành trình tăng điểm từ mức nền 550 lên mục tiêu{' '}
          <strong className="font-score text-[var(--ink)]">{safeTarget}</strong>.
        </p>
      </div>
    );
  }

  const targetY = yForScore(safeTarget);
  const showLabelStep = points.length <= 7 ? 1 : Math.ceil(points.length / 6);

  const totalLine = toPolylinePoints(points, (p) => p.total);
  const listeningLine = toPolylinePoints(points, (p) => p.listening);
  const readingLine = toPolylinePoints(points, (p) => p.reading);

  return (
    <div className="space-y-3">
      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-[var(--muted)]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
          <span
            aria-hidden="true"
            className="h-0.5 w-4 rounded-full"
            style={{ backgroundColor: 'var(--accent)' }}
          />
          Tổng điểm (990)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-0.5 w-4 rounded-full"
            style={{ backgroundColor: 'var(--ok-text)' }}
          />
          Nghe (Listening)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="h-0.5 w-4 rounded-full"
            style={{ backgroundColor: 'var(--warn-text)' }}
          />
          Đọc (Reading)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="w-4 border-t-2 border-dashed"
            style={{ borderColor: 'var(--accent)' }}
          />
          Mục tiêu {safeTarget}
        </span>
      </div>

      {/* Responsive SVG chart */}
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        role="img"
        aria-label={`Biểu đồ xu hướng điểm TOEIC qua ${points.length} lần làm bài với mục tiêu ${safeTarget} điểm`}
        className="h-auto w-full select-none"
      >
        {/* Horizontal gridlines & Y ticks */}
        {Y_TICKS.map((tick) => {
          const y = yForScore(tick);
          return (
            <g key={tick}>
              <line
                x1={PAD_LEFT}
                y1={y}
                x2={VIEW_W - PAD_RIGHT}
                y2={y}
                stroke="var(--border)"
                strokeWidth="1"
              />
              <text
                x={PAD_LEFT - 10}
                y={y + 4}
                textAnchor="end"
                fill="var(--muted)"
                fontSize="12"
                className="font-score"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {/* Baseline axis */}
        <line
          x1={PAD_LEFT}
          y1={PAD_TOP}
          x2={PAD_LEFT}
          y2={VIEW_H - PAD_BOTTOM}
          stroke="var(--border)"
          strokeWidth="1"
        />

        {/* Target reference line */}
        <line
          x1={PAD_LEFT}
          y1={targetY}
          x2={VIEW_W - PAD_RIGHT}
          y2={targetY}
          stroke="var(--accent)"
          strokeWidth="1.5"
          strokeDasharray="6 5"
          opacity="0.85"
        />
        <text
          x={VIEW_W - PAD_RIGHT}
          y={targetY - 6}
          textAnchor="end"
          fill="var(--accent)"
          fontSize="12"
          fontWeight="600"
        >
          Mục tiêu {safeTarget}
        </text>

        {/* Listening & Reading secondary trend lines */}
        {points.length > 1 && (
          <>
            <polyline
              fill="none"
              stroke="var(--ok-text)"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.8"
              points={listeningLine}
            />
            <polyline
              fill="none"
              stroke="var(--warn-text)"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.8"
              points={readingLine}
            />
            <polyline
              fill="none"
              stroke="var(--accent)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={totalLine}
            />
          </>
        )}

        {/* Data points & X labels */}
        {points.map((point, idx) => {
          const x = xForIndex(idx, points.length);
          const yTotal = yForScore(point.total);
          const yListening = yForScore(point.listening);
          const yReading = yForScore(point.reading);
          const showXLabel =
            idx === 0 || idx === points.length - 1 || idx % showLabelStep === 0;
          const dateLabel = formatShortDate(point.date, idx);

          return (
            <g key={`${point.date}-${idx}`}>
              <circle
                cx={x}
                cy={yListening}
                r="3"
                fill="var(--ok-text)"
                opacity="0.85"
              >
                <title>{`${point.label} (${dateLabel}) · Nghe: ${point.listening}`}</title>
              </circle>
              <circle
                cx={x}
                cy={yReading}
                r="3"
                fill="var(--warn-text)"
                opacity="0.85"
              >
                <title>{`${point.label} (${dateLabel}) · Đọc: ${point.reading}`}</title>
              </circle>
              <circle
                cx={x}
                cy={yTotal}
                r="5"
                fill="var(--accent)"
                stroke="var(--surface)"
                strokeWidth="2"
              >
                <title>{`${point.label} (${dateLabel}) · Tổng: ${point.total} (Nghe ${point.listening} / Đọc ${point.reading})`}</title>
              </circle>

              {points.length <= 6 && (
                <text
                  x={x}
                  y={Math.max(14, yTotal - 11)}
                  textAnchor="middle"
                  fill="var(--ink)"
                  fontSize="12"
                  fontWeight="600"
                  className="font-score"
                >
                  {clampScore(point.total)}
                </text>
              )}

              {showXLabel && (
                <text
                  x={x}
                  y={VIEW_H - 16}
                  textAnchor="middle"
                  fill="var(--muted)"
                  fontSize="12"
                  className="font-score"
                >
                  {dateLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
