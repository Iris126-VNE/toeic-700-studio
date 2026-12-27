import { useEffect, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Image as ImageIcon,
  MapPin,
  Table2,
} from 'lucide-react';
import { resolveAssetUrl } from '../lib/assetUrl';
import type { GraphicSpec } from '../types/toeic';

export interface GraphicRendererProps {
  graphic: GraphicSpec;
}

const KIND_META: Record<
  GraphicSpec['kind'],
  { label: string; icon: typeof Table2 }
> = {
  table: { label: 'Bảng số liệu', icon: Table2 },
  schedule: { label: 'Lịch trình', icon: Calendar },
  chart: { label: 'Biểu đồ', icon: BarChart3 },
  map: { label: 'Sơ đồ', icon: MapPin },
  image: { label: 'Hình ảnh', icon: ImageIcon },
};

/** Parses values like "$14,200", "18k", "1.5M", "42 MWh", "35%" into comparable numbers. */
function parseChartValue(raw: string): number | null {
  const cleaned = raw.trim().replaceAll(',', '');
  const match = cleaned.match(/(-?\d+(?:\.\d+)?)\s*([kKmMbB])?(?![a-zA-Z])/);
  if (!match) return null;
  const base = Number.parseFloat(match[1]);
  if (!Number.isFinite(base)) return null;
  const suffix = match[2]?.toLowerCase();
  if (suffix === 'k') return base * 1_000;
  if (suffix === 'm') return base * 1_000_000;
  if (suffix === 'b') return base * 1_000_000_000;
  return base;
}

function isNumericCell(cell: string): boolean {
  return /^[\s$€£¥+\-0-9.,%kKmMbB]+$/.test(cell.trim()) && /\d/.test(cell);
}

export function GraphicRenderer({ graphic }: GraphicRendererProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [graphic.imageUrl, graphic.title]);

  const meta = KIND_META[graphic.kind];
  const Icon = meta.icon;

  return (
    <section
      aria-label={graphic.title}
      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--border)]">
        <div className="min-w-0">
          <h3 className="text-[15px] font-bold leading-snug text-[var(--ink)]">
            {graphic.title}
          </h3>
          {graphic.subtitle && (
            <p className="mt-0.5 text-[12.5px] text-[var(--muted)]">
              {graphic.subtitle}
            </p>
          )}
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)]">
          <Icon className="h-3.5 w-3.5" strokeWidth={1.8} />
          {meta.label}
        </span>
      </div>

      {/* Table / Schedule */}
      {(graphic.kind === 'table' || graphic.kind === 'schedule') && (
        <>
          {graphic.headers && graphic.rows ? (
            <div className="mt-3.5 overflow-x-auto rounded-lg border border-[var(--border)]">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="bg-[var(--surface-subtle)]">
                    {graphic.headers.map((header, idx) => (
                      <th
                        key={idx}
                        scope="col"
                        className="border-b border-[var(--border)] px-3 py-2.5 text-[12px] font-bold text-[var(--ink)]"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {graphic.rows.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className="border-b border-[var(--border)] last:border-b-0 even:bg-[var(--surface-subtle)]/40"
                    >
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={`px-3 py-2.5 align-top text-[var(--ink)] ${
                            cIdx === 0 ? 'font-medium' : ''
                          } ${isNumericCell(cell) ? 'font-score' : ''}`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : graphic.items && graphic.items.length > 0 ? (
            <dl className="mt-3.5 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
              {graphic.items.map((item, idx) => (
                <div key={idx} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-[13px]">
                  <dt className="font-medium text-[var(--ink)]">{item.label}</dt>
                  <dd className="text-right">
                    <div className="font-score font-semibold text-[var(--ink)]">{item.value}</div>
                    {item.note && (
                      <div className="text-[11.5px] text-[var(--muted)]">{item.note}</div>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </>
      )}

      {/* Horizontal Bar Chart */}
      {graphic.kind === 'chart' && graphic.items && graphic.items.length > 0 && (() => {
        const parsed = graphic.items.map((item) => ({
          ...item,
          numeric: parseChartValue(item.value),
        }));
        const maxVal = Math.max(
          0,
          ...parsed.map((p) => (p.numeric !== null && p.numeric > 0 ? p.numeric : 0)),
        );
        const canPlot = maxVal > 0;

        if (!canPlot) {
          return (
            <dl className="mt-3.5 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
              {graphic.items.map((item, idx) => (
                <div key={idx} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-[13px]">
                  <dt className="font-medium text-[var(--ink)]">{item.label}</dt>
                  <dd className="text-right">
                    <span className="font-score font-semibold text-[var(--ink)]">{item.value}</span>
                    {item.note && (
                      <p className="text-[11.5px] text-[var(--muted)]">{item.note}</p>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          );
        }

        return (
          <div className="mt-4 space-y-3.5" role="list" aria-label={`Dữ liệu ${graphic.title}`}>
            {parsed.map((entry, idx) => {
              const pct =
                entry.numeric !== null && entry.numeric > 0
                  ? Math.max(4, Math.min(100, Math.round((entry.numeric / maxVal) * 100)))
                  : 0;

              return (
                <div key={idx} role="listitem" className="space-y-1">
                  <div className="flex items-baseline justify-between gap-3 text-[13px]">
                    <span className="font-semibold text-[var(--ink)]">{entry.label}</span>
                    <span className="font-score font-bold text-[var(--ink)]">{entry.value}</span>
                  </div>
                  <div className="h-3.5 w-full overflow-hidden rounded-md bg-[var(--surface-subtle)] border border-[var(--border)]/60">
                    <div
                      className="h-full rounded-sm bg-[var(--accent)] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {entry.note && (
                    <p className="text-[11.5px] text-[var(--muted)]">{entry.note}</p>
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Structured Map / Floor Plan Cards */}
      {graphic.kind === 'map' && (
        <div className="mt-3.5 space-y-3">
          {graphic.imageUrl && !imgError && (
            <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg)]">
              <img
                src={resolveAssetUrl(graphic.imageUrl)}
                alt={graphic.title}
                className="w-full max-h-[300px] object-contain"
                onError={() => setImgError(true)}
              />
            </div>
          )}

          {graphic.items && graphic.items.length > 0 && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {graphic.items.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3"
                >
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--accent)]">
                    <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                    <span>{item.label}</span>
                  </div>
                  <div className="mt-1 text-[13.5px] font-bold text-[var(--ink)]">
                    {item.value}
                  </div>
                  {item.note && (
                    <p className="mt-0.5 text-[12px] text-[var(--muted)]">{item.note}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Standalone Image */}
      {graphic.kind === 'image' && (
        <figure className="mt-3.5">
          {graphic.imageUrl && !imgError ? (
            <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg)]">
              <img
                src={resolveAssetUrl(graphic.imageUrl)}
                alt={graphic.title}
                className="w-full max-h-[420px] object-contain"
                onError={() => setImgError(true)}
              />
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] px-6 py-10 text-center text-[var(--muted)]">
              <ImageIcon className="h-7 w-7 opacity-60" strokeWidth={1.6} />
              <p className="mt-2 text-[13px] font-medium">
                Không tải được hình ảnh minh họa
              </p>
            </div>
          )}
        </figure>
      )}
    </section>
  );
}
