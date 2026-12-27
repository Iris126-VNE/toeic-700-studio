import type { SrsCard, SrsCardState, SrsRating } from '../types/toeic';

const MS_PER_DAY = 86_400_000;
const DEFAULT_EASE_FACTOR = 2.5;
const MIN_EASE_FACTOR = 1.3;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function addDaysIso(nowIso: string, days: number): string {
  const parsed = Date.parse(nowIso);
  const baseMs = Number.isNaN(parsed) ? Date.now() : parsed;
  return new Date(baseMs + days * MS_PER_DAY).toISOString();
}

export function reviewSrsCard(
  prev: SrsCardState | undefined,
  cardId: string,
  rating: SrsRating,
  nowIso: string,
): SrsCardState {
  const prevReps = prev?.repetitions ?? 0;
  const prevInterval = prev?.intervalDays ?? 0;
  const prevEase = prev?.easeFactor ?? DEFAULT_EASE_FACTOR;

  let repetitions = prevReps;
  let intervalDays = 1;
  let easeFactor = prevEase;
  let lastQuality: 1 | 2 | 3 | 4 = 3;

  switch (rating) {
    case 'again': {
      repetitions = 0;
      intervalDays = 1;
      easeFactor = Math.max(MIN_EASE_FACTOR, round2(prevEase - 0.2));
      lastQuality = 1;
      break;
    }
    case 'hard': {
      easeFactor = Math.max(MIN_EASE_FACTOR, round2(prevEase - 0.15));
      if (prevReps === 0) {
        repetitions = 1;
        intervalDays = 1;
      } else if (prevReps === 1) {
        repetitions = 2;
        intervalDays = 3;
      } else {
        repetitions = prevReps + 1;
        intervalDays = Math.max(1, Math.round(prevInterval * 1.2));
      }
      lastQuality = 2;
      break;
    }
    case 'good': {
      easeFactor = round2(prevEase);
      if (prevReps === 0) {
        repetitions = 1;
        intervalDays = 1;
      } else if (prevReps === 1) {
        repetitions = 2;
        intervalDays = 6;
      } else {
        repetitions = prevReps + 1;
        intervalDays = Math.max(prevInterval + 1, Math.round(prevInterval * prevEase));
      }
      lastQuality = 3;
      break;
    }
    case 'easy': {
      easeFactor = round2(prevEase + 0.15);
      if (prevReps === 0) {
        repetitions = 1;
        intervalDays = 4;
      } else if (prevReps === 1) {
        repetitions = 2;
        intervalDays = 8;
      } else {
        repetitions = prevReps + 1;
        intervalDays = Math.max(prevInterval + 2, Math.round(prevInterval * easeFactor * 1.3));
      }
      lastQuality = 4;
      break;
    }
  }

  return {
    cardId,
    repetitions,
    intervalDays,
    easeFactor,
    dueDate: addDaysIso(nowIso, intervalDays),
    lastQuality,
  };
}

export function getDueSrsCards(
  deck: SrsCard[],
  states: Record<string, SrsCardState>,
  nowIso: string,
): SrsCard[] {
  const parsedNow = Date.parse(nowIso);
  const nowMs = Number.isNaN(parsedNow) ? Date.now() : parsedNow;

  const dueEntries: { card: SrsCard; dueMs: number }[] = [];
  const unseenCards: SrsCard[] = [];

  for (const card of deck) {
    const state = states[card.id];
    if (!state) {
      unseenCards.push(card);
      continue;
    }
    const dueMs = Date.parse(state.dueDate);
    if (Number.isNaN(dueMs) || dueMs <= nowMs) {
      dueEntries.push({ card, dueMs: Number.isNaN(dueMs) ? 0 : dueMs });
    }
  }

  dueEntries.sort((a, b) => a.dueMs - b.dueMs);
  return [...dueEntries.map((entry) => entry.card), ...unseenCards];
}
