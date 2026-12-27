import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { BookmarkPlus, Sparkles, Volume2, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { SRS_DECK } from '../data/srsDeck';
import { speakPhrase } from '../lib/audioPlayer';
import type { PartNumber, SrsCard } from '../types/toeic';

export interface SelectionWordPopoverProps {
  containerRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  currentPart: PartNumber;
  paraphrasePairs?: { source: string; target: string }[];
}

type InstantMatch = {
  equivalent: string;
  saveBack: string;
  vnMeaning?: string;
  exampleEn?: string;
  category: 'paraphrase' | 'collocation';
  sourceLabel: string;
};

const VALID_PHRASE_RE = /^[A-Za-z][A-Za-z\s'-]{0,58}[A-Za-z]?$/;

function normalizePhrase(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function isValidSelectionPhrase(raw: string): string | null {
  const cleaned = normalizePhrase(raw);
  if (cleaned.length < 2 || cleaned.length > 60) return null;
  if (!VALID_PHRASE_RE.test(cleaned)) return null;
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length < 1 || words.length > 5) return null;
  return cleaned;
}

function findInstantMatch(
  phrase: string,
  extraPairs: { source: string; target: string }[],
  customCards: SrsCard[],
): InstantMatch | null {
  const needle = phrase.toLowerCase();

  // 1. Exact/substring match in built-in SRS deck + personal flashcards
  const allCards = [...customCards, ...SRS_DECK];
  const exactCard = allCards.find(
    (c) =>
      c.front.toLowerCase() === needle ||
      c.back.toLowerCase() === needle,
  );
  if (exactCard) {
    const isFront = exactCard.front.toLowerCase() === needle;
    const eq = isFront ? exactCard.back : exactCard.front;
    return {
      equivalent: eq,
      saveBack: eq,
      vnMeaning: exactCard.vnMeaning,
      exampleEn: exactCard.exampleEn,
      category: exactCard.category,
      sourceLabel: 'Kho Flashcards',
    };
  }

  // 2. Match inside revealed question's paraphrasePairs (exact match or >= 4 chars substring to avoid noisy 2-char hits)
  const exactPair = extraPairs.find((p) => {
    const src = p.source.trim().toLowerCase();
    const tgt = p.target.trim().toLowerCase();
    if (src === needle || tgt === needle) return true;
    return needle.length >= 4 && (src.includes(needle) || tgt.includes(needle));
  });
  if (exactPair) {
    const src = exactPair.source.trim().toLowerCase();
    const matchSource = src === needle || (needle.length >= 4 && src.includes(needle));
    const eq = matchSource ? exactPair.target : exactPair.source;
    return {
      equivalent: eq,
      saveBack: eq,
      category: 'paraphrase',
      sourceLabel: 'Paraphrase câu hiện tại',
    };
  }

  // 3. Phrase containment inside 128 SRS cards (only for queries >= 4 chars)
  if (needle.length >= 4) {
    const partialCard = allCards.find(
      (c) =>
        c.front.toLowerCase().includes(needle) ||
        c.back.toLowerCase().includes(needle),
    );
    if (partialCard) {
      return {
        equivalent: `${partialCard.front} ⇄ ${partialCard.back}`,
        saveBack: partialCard.back,
        vnMeaning: partialCard.vnMeaning,
        exampleEn: partialCard.exampleEn,
        category: partialCard.category,
        sourceLabel: 'Gợi ý liên quan',
      };
    }
  }

  return null;
}

export function SelectionWordPopover({
  containerRef,
  enabled,
  currentPart,
  paraphrasePairs = [],
}: SelectionWordPopoverProps) {
  const { state, addCustomSrsCard, showToast } = useApp();

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [selectedPhrase, setSelectedPhrase] = useState<string | null>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    placeBelow: boolean;
  }>({
    top: 100,
    left: 16,
    placeBelow: true,
  });
  const [saveFormOpen, setSaveFormOpen] = useState(false);
  const [backInput, setBackInput] = useState('');
  const [meaningInput, setMeaningInput] = useState('');

  const match = useMemo(() => {
    if (!selectedPhrase) return null;
    return findInstantMatch(
      selectedPhrase,
      paraphrasePairs,
      state.customSrsCards ?? [],
    );
  }, [selectedPhrase, paraphrasePairs, state.customSrsCards]);

  useEffect(() => {
    if (!enabled) {
      setSelectedPhrase(null);
      setSaveFormOpen(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;

    const readSelection = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
      const container = containerRef.current;
      if (!container) return;
      const range = sel.getRangeAt(0);
      const anchorNode = sel.anchorNode;
      if (!anchorNode || !container.contains(anchorNode)) return;
      if (popoverRef.current?.contains(anchorNode)) return;

      const valid = isValidSelectionPhrase(sel.toString());
      if (!valid) {
        setSelectedPhrase(null);
        setSaveFormOpen(false);
        return;
      }

      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const clampedLeft = Math.max(12, Math.min(vw - 332, rect.left + rect.width / 2 - 160));
      const preferAbove = rect.top > 150;
      const top = preferAbove ? rect.top - 10 : Math.min(vh - 96, rect.bottom + 10);

      setCoords({ top, left: clampedLeft, placeBelow: !preferAbove });
      setSelectedPhrase(valid);
      setSaveFormOpen(false);
    };

    let timer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRead = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(readSelection, 60);
    };

    const onMouseDown = (event: MouseEvent) => {
      if (popoverRef.current?.contains(event.target as Node)) return;
      setSelectedPhrase(null);
      setSaveFormOpen(false);
    };

    const dismiss = () => {
      setSelectedPhrase(null);
      setSaveFormOpen(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };

    const onScroll = () => {
      if (!saveFormOpen) dismiss();
    };

    document.addEventListener('mouseup', scheduleRead);
    document.addEventListener('touchend', scheduleRead);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', dismiss);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('mouseup', scheduleRead);
      document.removeEventListener('touchend', scheduleRead);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [enabled, containerRef, saveFormOpen]);

  if (!enabled || !selectedPhrase) return null;

  const openQuickSave = () => {
    setBackInput(match?.saveBack ?? '');
    setMeaningInput(match?.vnMeaning ?? '');
    setSaveFormOpen(true);
  };

  const handleSaveCard = () => {
    const trimmedBack = backInput.trim() || selectedPhrase;
    const trimmedMeaning = meaningInput.trim() || '(Chưa ghi nghĩa tiếng Việt)';
    addCustomSrsCard({
      category: match?.category ?? 'collocation',
      front: selectedPhrase,
      back: trimmedBack,
      vnMeaning: trimmedMeaning,
      exampleEn: match?.exampleEn ?? `Context phrase from TOEIC Part ${currentPart}: "${selectedPhrase}".`,
      partFocus: [currentPart],
    });
    showToast('Đã lưu thẻ vào Flashcards cá nhân', 'ok');
    setSaveFormOpen(false);
    setSelectedPhrase(null);
    window.getSelection()?.removeAllRanges();
  };

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Tra nhanh từ đã bôi đen"
      style={{
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        transform: coords.placeBelow ? 'translateY(0)' : 'translateY(-100%)',
      }}
      className="fixed z-40 w-[320px] max-w-[calc(100vw-24px)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-2xl space-y-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate font-score text-[13px] font-bold text-[var(--accent)]">
            “{selectedPhrase}”
          </div>
          {match && (
            <div className="mt-1 space-y-0.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[11.5px]">
              <div className="flex items-center gap-1 font-semibold text-[var(--ink)]">
                <Sparkles className="h-3 w-3 shrink-0 text-[var(--accent)]" strokeWidth={2} />
                <span className="truncate">{match.equivalent}</span>
              </div>
              {match.vnMeaning && (
                <div className="text-[var(--muted)]">{match.vnMeaning}</div>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setSelectedPhrase(null);
            setSaveFormOpen(false);
          }}
          aria-label="Đóng tra nhanh"
          className="rounded p-1 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </div>

      {!saveFormOpen ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => speakPhrase(selectedPhrase)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
            Nghe phát âm
          </button>
          <button
            type="button"
            onClick={openQuickSave}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            <BookmarkPlus className="h-3.5 w-3.5" strokeWidth={2} />
            + Lưu Flashcard
          </button>
        </div>
      ) : (
        <div className="space-y-2 border-t border-[var(--border)] pt-2">
          <input
            type="text"
            value={backInput}
            onChange={(e) => setBackInput(e.target.value)}
            placeholder="Từ tương đương / paraphrase (English)"
            aria-label="Từ tương đương"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <input
            type="text"
            value={meaningInput}
            onChange={(e) => setMeaningInput(e.target.value)}
            placeholder="Nghĩa tiếng Việt (vd: tuân thủ theo)"
            aria-label="Nghĩa tiếng Việt"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setSaveFormOpen(false)}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={handleSaveCard}
              className="rounded-lg bg-[var(--accent)] px-3 py-1 text-[11.5px] font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              Lưu thẻ
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
