import { describe, it, expect } from 'vitest';
import { reviewSrsCard, getDueSrsCards } from '../src/lib/srs';
import type { SrsCard, SrsCardState } from '../src/types/toeic';

const NOW = '2026-12-27T12:00:00.000Z';

function addDaysIso(baseIso: string, days: number): string {
  return new Date(Date.parse(baseIso) + days * 86_400_000).toISOString();
}

describe('SM-2 SRS scheduler', () => {
  it('follows the SM-2 good progression: +1 day, +6 days, >6 days', () => {
    const first = reviewSrsCard(undefined, 'card-1', 'good', NOW);
    expect(first.cardId).toBe('card-1');
    expect(first.repetitions).toBe(1);
    expect(first.intervalDays).toBe(1);
    expect(first.dueDate).toBe(addDaysIso(NOW, 1));
    expect(first.lastQuality).toBe(3);

    const second = reviewSrsCard(first, 'card-1', 'good', first.dueDate);
    expect(second.repetitions).toBe(2);
    expect(second.intervalDays).toBe(6);
    expect(second.dueDate).toBe(addDaysIso(first.dueDate, 6));
    expect(second.lastQuality).toBe(3);

    const third = reviewSrsCard(second, 'card-1', 'good', second.dueDate);
    expect(third.repetitions).toBe(3);
    expect(third.intervalDays).toBeGreaterThan(6);
    expect(third.dueDate).toBe(addDaysIso(second.dueDate, third.intervalDays));
    expect(third.lastQuality).toBe(3);
  });

  it('resets repetitions to 0 and interval to 1 day on again', () => {
    const mature: SrsCardState = {
      cardId: 'card-2',
      repetitions: 4,
      intervalDays: 20,
      easeFactor: 2.5,
      dueDate: NOW,
      lastQuality: 3,
    };

    const lapsed = reviewSrsCard(mature, 'card-2', 'again', NOW);
    expect(lapsed.repetitions).toBe(0);
    expect(lapsed.intervalDays).toBe(1);
    expect(lapsed.dueDate).toBe(addDaysIso(NOW, 1));
    expect(lapsed.lastQuality).toBe(1);
    expect(lapsed.easeFactor).toBeGreaterThanOrEqual(1.3);
  });

  it('reduces easeFactor on hard with a strict floor of 1.3', () => {
    const initial: SrsCardState = {
      cardId: 'card-3',
      repetitions: 2,
      intervalDays: 6,
      easeFactor: 1.4,
      dueDate: NOW,
      lastQuality: 3,
    };

    const once = reviewSrsCard(initial, 'card-3', 'hard', NOW);
    expect(once.easeFactor).toBeLessThan(initial.easeFactor);
    expect(once.easeFactor).toBeGreaterThanOrEqual(1.3);
    expect(once.lastQuality).toBe(2);

    const twice = reviewSrsCard(once, 'card-3', 'hard', once.dueDate);
    expect(twice.easeFactor).toBe(1.3);

    const thrice = reviewSrsCard(twice, 'card-3', 'hard', twice.dueDate);
    expect(thrice.easeFactor).toBe(1.3);
  });

  it('increases easeFactor and interval more than good on easy', () => {
    const goodFirst = reviewSrsCard(undefined, 'card-4', 'good', NOW);
    const easyFirst = reviewSrsCard(undefined, 'card-4', 'easy', NOW);
    expect(easyFirst.easeFactor).toBeGreaterThan(goodFirst.easeFactor);
    expect(easyFirst.intervalDays).toBeGreaterThan(goodFirst.intervalDays);
    expect(easyFirst.lastQuality).toBe(4);

    const goodSecond = reviewSrsCard(goodFirst, 'card-4', 'good', goodFirst.dueDate);
    const easySecond = reviewSrsCard(easyFirst, 'card-4', 'easy', easyFirst.dueDate);
    expect(easySecond.easeFactor).toBeGreaterThan(goodSecond.easeFactor);
    expect(easySecond.intervalDays).toBeGreaterThan(goodSecond.intervalDays);
  });

  it('prioritizes due cards (most overdue first) before unseen cards and excludes future cards', () => {
    const deck: SrsCard[] = [
      {
        id: 'unseen-1',
        category: 'paraphrase',
        front: 'postpone',
        back: 'put off',
        vnMeaning: 'trì hoãn',
        exampleEn: 'The meeting was put off until Friday.',
        partFocus: [3, 7],
      },
      {
        id: 'future-1',
        category: 'collocation',
        front: 'submit a proposal',
        back: 'turn in a proposal',
        vnMeaning: 'nộp đề xuất',
        exampleEn: 'Please submit a proposal by noon.',
        partFocus: [5],
      },
      {
        id: 'due-recent',
        category: 'paraphrase',
        front: 'verify',
        back: 'confirm',
        vnMeaning: 'xác nhận',
        exampleEn: 'Kindly confirm your reservation.',
        partFocus: [6, 7],
      },
      {
        id: 'due-oldest',
        category: 'collocation',
        front: 'comply with',
        back: 'adhere to',
        vnMeaning: 'tuân thủ',
        exampleEn: 'All staff must comply with safety rules.',
        partFocus: [5],
      },
    ];

    const states: Record<string, SrsCardState> = {
      'future-1': {
        cardId: 'future-1',
        repetitions: 2,
        intervalDays: 6,
        easeFactor: 2.5,
        dueDate: addDaysIso(NOW, 3),
      },
      'due-recent': {
        cardId: 'due-recent',
        repetitions: 1,
        intervalDays: 1,
        easeFactor: 2.5,
        dueDate: addDaysIso(NOW, -1),
      },
      'due-oldest': {
        cardId: 'due-oldest',
        repetitions: 1,
        intervalDays: 1,
        easeFactor: 2.5,
        dueDate: addDaysIso(NOW, -4),
      },
    };

    const due = getDueSrsCards(deck, states, NOW);
    expect(due.map((c) => c.id)).toEqual(['due-oldest', 'due-recent', 'unseen-1']);
  });
});
