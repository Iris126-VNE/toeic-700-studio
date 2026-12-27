import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Columns2,
  Eraser,
  FileSpreadsheet,
  FileText,
  Highlighter,
  Image as ImageIcon,
  Mail,
  Megaphone,
  MessageSquare,
  Newspaper,
  Receipt,
  Star,
} from 'lucide-react';
import { resolveAssetUrl } from '../lib/assetUrl';
import type { PassageItem } from '../types/toeic';

export interface PassageReaderProps {
  passages: PassageItem[];
  highlightEnabled?: boolean;
  highlighterOn?: boolean;
  onToggleHighlighter?: () => void;
}

const DOC_META: Record<
  PassageItem['docType'],
  { label: string; icon: typeof Mail }
> = {
  email: { label: 'Email', icon: Mail },
  memo: { label: 'Bản ghi nhớ', icon: FileText },
  chat: { label: 'Tin nhắn', icon: MessageSquare },
  notice: { label: 'Thông báo', icon: Megaphone },
  article: { label: 'Bài báo', icon: Newspaper },
  review: { label: 'Đánh giá', icon: Star },
  invoice: { label: 'Hóa đơn', icon: Receipt },
  form: { label: 'Biểu mẫu', icon: FileSpreadsheet },
};

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'no',
  'vs',
  'inc',
  'ltd',
  'co',
  'corp',
  'dept',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'e.g',
  'i.e',
  'a.m',
  'p.m',
]);

/** Splits a single line of prose into clickable sentences while keeping abbreviations intact. */
function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;

    // Skip periods inside numbers like $3,000.00 or 2.5
    if (ch === '.' && i > 0 && i + 1 < text.length && /\d/.test(text[i - 1]) && /\d/.test(text[i + 1])) {
      continue;
    }

    // Consume closing quote/paren attached to sentence punctuation
    let end = i + 1;
    while (end < text.length && /["'”’)\]]/.test(text[end])) {
      end += 1;
    }

    // Only split at whitespace or end-of-line
    if (end < text.length && !/\s/.test(text[end])) {
      continue;
    }

    // Skip common English abbreviations ending with "."
    if (ch === '.') {
      const before = text.slice(start, i);
      const tokenMatch = before.match(/([A-Za-z.]+)$/);
      const token = tokenMatch ? tokenMatch[1].toLowerCase() : '';
      if (ABBREVIATIONS.has(token) || (token.length === 1 && /^[a-z]$/.test(token))) {
        continue;
      }
      if (/^(?:a\.m|p\.m|e\.g|i\.e)$/i.test(token)) {
        continue;
      }
    }

    // Consume trailing spaces so joined display reads naturally
    let nextStart = end;
    while (nextStart < text.length && text[nextStart] === ' ') {
      nextStart += 1;
    }
    const piece = text.slice(start, nextStart);
    if (piece.length > 0) {
      sentences.push(piece);
    }
    start = nextStart;
    i = nextStart - 1;
  }

  if (start < text.length) {
    sentences.push(text.slice(start));
  }
  return sentences.length > 0 ? sentences : [text];
}

/** Renders Part 6 blank markers like [1]..[4] as clear inline badges. */
function renderWithBlanks(text: string): ReactNode {
  const parts = text.split(/(\[\d+\])/g);
  if (parts.length === 1) return text;

  return parts.map((part, idx) => {
    if (/^\[\d+\]$/.test(part)) {
      return (
        <span
          key={idx}
          className="mx-1 inline-flex items-center rounded border border-[var(--accent)] bg-[var(--accent-soft)] px-1.5 py-0 font-score text-[0.82em] font-bold text-[var(--accent)] align-baseline"
        >
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function isMoneyOrNumber(cell: string): boolean {
  return /^[\s$€£¥+\-0-9.,%]+$/.test(cell.trim()) && /\d/.test(cell);
}

const SENDER_STYLES = [
  { border: 'var(--accent)', badgeBg: 'var(--accent-soft)', badgeText: 'var(--accent)' },
  { border: 'var(--ok-border)', badgeBg: 'var(--ok-bg)', badgeText: 'var(--ok-text)' },
  { border: 'var(--warn-border)', badgeBg: 'var(--warn-bg)', badgeText: 'var(--warn-text)' },
  { border: 'var(--border)', badgeBg: 'var(--surface-subtle)', badgeText: 'var(--ink)' },
] as const;

export function PassageReader({
  passages,
  highlightEnabled = true,
  highlighterOn: controlledHighlighterOn,
  onToggleHighlighter,
}: PassageReaderProps) {
  const passageSignature = useMemo(
    () => passages.map((p) => p.id).join('|'),
    [passages],
  );

  const [activeIdx, setActiveIdx] = useState(0);
  const [stacked, setStacked] = useState(false);
  const [internalHighlighterOn, setInternalHighlighterOn] = useState(false);
  const highlighterOn =
    controlledHighlighterOn !== undefined ? controlledHighlighterOn : internalHighlighterOn;
  const toggleHighlighter = () => {
    if (onToggleHighlighter) {
      onToggleHighlighter();
    } else {
      setInternalHighlighterOn((v) => !v);
    }
  };
  const [highlighted, setHighlighted] = useState<Set<string>>(() => new Set());
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setActiveIdx(0);
    setStacked(false);
    setHighlighted(new Set());
  }, [passageSignature]);

  if (passages.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center text-[13.5px] text-[var(--muted)]">
        Không có nội dung bài đọc cho nhóm câu này.
      </div>
    );
  }

  const toggleHighlightKey = (key: string) => {
    if (!highlighterOn) return;
    setHighlighted((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const renderInteractiveLines = (text: string, baseKey: string) => {
    const lines = text.split('\n');
    return lines.map((line, lIdx) => {
      const sentences = splitSentences(line);
      return (
        <span key={`${baseKey}-l${lIdx}`}>
          {lIdx > 0 && <br />}
          {sentences.map((sentence, sIdx) => {
            const key = `${baseKey}-l${lIdx}-s${sIdx}`;
            const isMarked = highlighted.has(key);
            const interactive = highlighterOn;

            if (!interactive && !isMarked) {
              return <span key={key}>{renderWithBlanks(sentence)}</span>;
            }

            return (
              <span
                key={key}
                role={interactive ? 'button' : undefined}
                tabIndex={interactive ? 0 : undefined}
                onClick={interactive ? () => toggleHighlightKey(key) : undefined}
                onKeyDown={
                  interactive
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleHighlightKey(key);
                        }
                      }
                    : undefined
                }
                style={isMarked ? { backgroundColor: 'var(--highlight)' } : undefined}
                className={`rounded-sm transition-colors ${
                  isMarked ? 'px-0.5 text-[var(--ink)]' : ''
                } ${
                  interactive
                    ? 'cursor-pointer hover:underline hover:decoration-[var(--accent)] hover:decoration-dotted hover:underline-offset-4'
                    : ''
                }`}
              >
                {renderWithBlanks(sentence)}
              </span>
            );
          })}
        </span>
      );
    });
  };

  const renderPassageCard = (passage: PassageItem, index: number) => {
    const metaInfo = DOC_META[passage.docType];
    const DocIcon = metaInfo.icon;
    const isHeaderDoc = passage.docType === 'email' || passage.docType === 'memo';
    const isTableDoc = passage.docType === 'invoice' || passage.docType === 'form';
    const metaEntries = Object.entries(passage.meta ?? {});

    // Map unique chat senders to consistent theme-safe color tokens
    const senderIndexMap = new Map<string, number>();
    if (passage.messages) {
      for (const msg of passage.messages) {
        if (!senderIndexMap.has(msg.sender)) {
          senderIndexMap.set(msg.sender, senderIndexMap.size);
        }
      }
    }

    return (
      <article
        key={passage.id}
        aria-label={passage.title}
        className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
      >
        {/* Passage header */}
        <header className="border-b border-[var(--border)] bg-[var(--surface-subtle)]/75 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)] border border-[var(--border)]">
              <DocIcon className="h-3.5 w-3.5" strokeWidth={1.9} />
              {passages.length > 1 ? `Đoạn ${index + 1} · ${metaInfo.label}` : metaInfo.label}
            </span>
          </div>
          <h3 className="mt-2 text-[15.5px] font-bold leading-snug text-[var(--ink)]">
            {passage.title}
          </h3>

          {/* Structured metadata grid for email/memo/invoice/form and pills for editorial docs */}
          {metaEntries.length > 0 && (
            isHeaderDoc || isTableDoc ? (
              <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-[12.5px]">
                {metaEntries.map(([label, val]) => (
                  <div key={label} className="flex flex-wrap gap-x-2">
                    <dt className="min-w-[82px] shrink-0 font-semibold text-[var(--muted)]">
                      {label}:
                    </dt>
                    <dd className="min-w-0 flex-1 font-medium text-[var(--ink)] break-words">
                      {val}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--muted)]">
                {metaEntries.map(([label, val]) => (
                  <span key={label}>
                    <strong className="font-semibold text-[var(--ink)]">{label}:</strong> {val}
                  </span>
                ))}
              </div>
            )
          )}
        </header>

        {/* Passage body */}
        <div className="space-y-4 px-4 py-4 sm:px-5 sm:py-5">
          {/* Optional embedded image */}
          {passage.imageUrl && (
            brokenImages[passage.id] ? (
              <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg)] px-4 py-6 text-[12.5px] text-[var(--muted)]">
                <ImageIcon className="h-4 w-4" strokeWidth={1.8} />
                Không tải được hình ảnh đính kèm
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg)]">
                <img
                  src={resolveAssetUrl(passage.imageUrl)}
                  alt={passage.title}
                  className="w-full max-h-[360px] object-contain"
                  onError={() =>
                    setBrokenImages((prev) => ({ ...prev, [passage.id]: true }))
                  }
                />
              </div>
            )
          )}

          {/* Chat bubbles */}
          {passage.docType === 'chat' && passage.messages && passage.messages.length > 0 && (
            <div className="space-y-3">
              {passage.messages.map((msg, mIdx) => {
                const sIdx = senderIndexMap.get(msg.sender) ?? 0;
                const style = SENDER_STYLES[sIdx % SENDER_STYLES.length];
                const alignRight = sIdx % 2 === 1;

                return (
                  <div
                    key={`${passage.id}-m-${mIdx}`}
                    className={`flex flex-col ${alignRight ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[92%] sm:max-w-[85%] rounded-2xl border bg-[var(--bg)] px-3.5 py-2.5 ${
                        alignRight ? 'rounded-tr-sm' : 'rounded-tl-sm'
                      }`}
                      style={{ borderColor: style.border }}
                    >
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <span
                          className="rounded px-1.5 py-0.5 text-[11px] font-bold"
                          style={{
                            backgroundColor: style.badgeBg,
                            color: style.badgeText,
                          }}
                        >
                          {msg.sender}
                        </span>
                        <span className="font-score text-[10.5px] text-[var(--muted)]">
                          {msg.time}
                        </span>
                      </div>
                      <p
                        className="text-[var(--ink)]"
                        style={{ fontSize: 'var(--study-font-size)', lineHeight: 1.65 }}
                      >
                        {renderInteractiveLines(msg.text, `${passage.id}:m:${mIdx}`)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Invoice / Form table */}
          {passage.table && passage.table.headers.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="bg-[var(--surface-subtle)]">
                    {passage.table.headers.map((header, hIdx) => (
                      <th
                        key={hIdx}
                        scope="col"
                        className="border-b border-[var(--border)] px-3 py-2.5 text-[12px] font-bold text-[var(--ink)]"
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {passage.table.rows.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className="border-b border-[var(--border)] last:border-b-0 even:bg-[var(--surface-subtle)]/40"
                    >
                      {row.map((cell, cIdx) => {
                        const numeric = isMoneyOrNumber(cell);
                        return (
                          <td
                            key={cIdx}
                            className={`px-3 py-2.5 align-top text-[var(--ink)] ${
                              numeric ? 'font-score text-right whitespace-nowrap' : ''
                            } ${cIdx === 0 ? 'font-medium' : ''}`}
                          >
                            {cell}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Body paragraphs */}
          {passage.paragraphs && passage.paragraphs.length > 0 && (
            <div className="space-y-3.5">
              {passage.paragraphs.map((para, pIdx) => (
                <p
                  key={`${passage.id}-p-${pIdx}`}
                  className="text-[var(--ink)]"
                  style={{ fontSize: 'var(--study-font-size)', lineHeight: 1.75 }}
                >
                  {renderInteractiveLines(para, `${passage.id}:p:${pIdx}`)}
                </p>
              ))}
            </div>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-3">
      {/* Toolbar: multi-passage tabs + stacked toggle + highlighter */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
        {passages.length > 1 ? (
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {!stacked && (
              <div role="tablist" aria-label="Chọn đoạn văn" className="flex flex-wrap items-center gap-1">
                {passages.map((p, idx) => {
                  const selected = activeIdx === idx;
                  const shortTitle =
                    p.title.length > 22 ? `${p.title.slice(0, 22).trim()}…` : p.title;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveIdx(idx)}
                      className={`rounded-md px-2.5 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Đoạn {idx + 1}: {shortTitle}
                    </button>
                  );
                })}
              </div>
            )}
            {stacked && (
              <span className="px-1 text-[12px] font-semibold text-[var(--ink)]">
                Đang xem gộp {passages.length} đoạn văn
              </span>
            )}
          </div>
        ) : (
          <span className="px-1 text-[12px] font-medium text-[var(--muted)]">
            {highlighterOn
              ? 'Nhấn vào từng câu để đánh dấu dẫn chứng'
              : 'Bài đọc gốc'}
          </span>
        )}

        <div className="flex items-center gap-1.5">
          {passages.length > 1 && (
            <button
              type="button"
              onClick={() => setStacked((v) => !v)}
              aria-pressed={stacked}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
                stacked
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" strokeWidth={1.9} />
              Xem gộp
            </button>
          )}

          {highlightEnabled && (
            <>
              <button
                type="button"
                onClick={toggleHighlighter}
                aria-pressed={highlighterOn}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
                  highlighterOn
                    ? 'border-[var(--accent)] bg-[var(--highlight)] text-[var(--ink)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Highlighter className="h-3.5 w-3.5" strokeWidth={1.9} />
                Bút đánh dấu
              </button>

              {highlighted.size > 0 && (
                <button
                  type="button"
                  onClick={() => setHighlighted(new Set())}
                  title="Xóa toàn bộ câu đã đánh dấu"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                  aria-label="Xóa đánh dấu"
                >
                  <Eraser className="h-3.5 w-3.5" strokeWidth={1.8} />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Rendered passage(s) */}
      {stacked || passages.length === 1 ? (
        <div className="space-y-4">
          {passages.map((p, idx) => renderPassageCard(p, idx))}
        </div>
      ) : (
        renderPassageCard(passages[activeIdx] ?? passages[0], activeIdx)
      )}
    </div>
  );
}
