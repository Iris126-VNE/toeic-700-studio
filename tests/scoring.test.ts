import { describe, it, expect } from 'vitest';
import {
  LISTENING_SCORE_TABLE,
  READING_SCORE_TABLE,
  PART_TARGET_ACCURACY,
} from '../src/data/scoreTable';
import {
  rawToScaledListening,
  rawToScaledReading,
  computeScoreSummary,
  computeTopScoreLevers,
} from '../src/lib/scoring';
import type { AttemptAnswer, AttemptRecord, MistakeEntry, PartNumber, TrapType } from '../src/types/toeic';

function makeAnswer(
  part: PartNumber,
  correct: boolean,
  secondsSpent: number,
  options: {
    questionId?: string;
    trapType?: TrapType;
    source?: 'builtin' | 'custom';
    packId?: string;
  } = {},
): AttemptAnswer {
  return {
    questionId: options.questionId ?? `p${part}-${Math.random().toString(36).slice(2, 8)}`,
    part,
    trapType: options.trapType ?? 'detail-scan',
    selected: correct ? 'A' : 'B',
    correct,
    secondsSpent,
    source: options.source ?? 'builtin',
    packId: options.packId,
  };
}

function makeAnswers(
  part: PartNumber,
  total: number,
  correctCount: number,
  secondsEach: number,
  source: 'builtin' | 'custom' = 'builtin',
  trapType: TrapType = 'detail-scan',
): AttemptAnswer[] {
  return Array.from({ length: total }, (_, idx) =>
    makeAnswer(part, idx < correctCount, secondsEach, {
      questionId: `p${part}-q${idx + 1}`,
      source,
      trapType,
    }),
  );
}

describe('ETS 990 score tables', () => {
  it('defines 101 monotonic multiples of 5 in [5, 495] for both Listening and Reading', () => {
    expect(LISTENING_SCORE_TABLE).toHaveLength(101);
    expect(READING_SCORE_TABLE).toHaveLength(101);

    for (const table of [LISTENING_SCORE_TABLE, READING_SCORE_TABLE]) {
      expect(table[0]).toBe(5);
      expect(table[100]).toBe(495);
      for (let i = 0; i < table.length; i += 1) {
        expect(table[i]).toBeGreaterThanOrEqual(5);
        expect(table[i]).toBeLessThanOrEqual(495);
        expect(table[i] % 5).toBe(0);
        if (i > 0) {
          expect(table[i]).toBeGreaterThanOrEqual(table[i - 1]);
        }
      }
    }
  });

  it('matches ETS benchmark ranges for raw 76L and raw 70R', () => {
    expect(rawToScaledListening(0)).toBe(5);
    expect(rawToScaledListening(100)).toBe(495);
    expect(rawToScaledReading(0)).toBe(5);
    expect(rawToScaledReading(100)).toBe(495);

    const l76 = rawToScaledListening(76);
    expect(l76).toBeGreaterThanOrEqual(380);
    expect(l76).toBeLessThanOrEqual(405);

    const r70 = rawToScaledReading(70);
    expect(r70).toBeGreaterThanOrEqual(310);
    expect(r70).toBeLessThanOrEqual(340);
  });

  it('scales proportionally and clamps out-of-range inputs safely', () => {
    expect(rawToScaledListening(19, 25)).toBe(rawToScaledListening(76, 100));
    expect(rawToScaledReading(14, 20)).toBe(rawToScaledReading(70, 100));
    expect(rawToScaledListening(-5, 100)).toBe(5);
    expect(rawToScaledListening(150, 100)).toBe(495);
    expect(rawToScaledReading(0, 0)).toBe(5);
  });

  it('exports the exact per-part 700 target accuracy benchmarks', () => {
    expect(PART_TARGET_ACCURACY).toEqual({
      1: 83,
      2: 76,
      3: 74,
      4: 73,
      5: 80,
      6: 75,
      7: 65,
    });
  });
});

describe('computeScoreSummary', () => {
  it('returns baseline 550 (L 295 / R 255) with hasRealData=false and no NaN when empty', () => {
    const summary = computeScoreSummary([]);
    expect(summary.hasRealData).toBe(false);
    expect(summary.estimatedListening).toBe(295);
    expect(summary.estimatedReading).toBe(255);
    expect(summary.estimatedTotal).toBe(550);
    expect(summary.targetListening).toBe(385);
    expect(summary.targetReading).toBe(315);
    expect(summary.targetTotal).toBe(700);
    expect(summary.part5AvgSeconds).toBeNull();
    expect(summary.part7AvgSeconds).toBeNull();
    expect(summary.partStats).toHaveLength(7);
    expect(summary.trapStats).toEqual([]);
    expect(summary.trajectory).toEqual([]);

    for (const ps of summary.partStats) {
      expect(Number.isNaN(ps.accuracyPct)).toBe(false);
      expect(Number.isNaN(ps.avgSeconds)).toBe(false);
      expect(ps.targetPct).toBe(PART_TARGET_ACCURACY[ps.part]);
    }
  });

  it('computes estimated scores, partStats, trapStats, pace metrics, and trajectory from real attempts', () => {
    const fullAttempt: AttemptRecord = {
      id: 'att-full-1',
      createdAt: '2026-12-20T08:00:00.000Z',
      mode: 'full-200',
      title: 'Thi thử 200 câu #1',
      source: 'builtin',
      durationSeconds: 7200,
      answers: [
        ...makeAnswers(1, 6, 5, 10, 'builtin', 'active-vs-passive'),
        ...makeAnswers(2, 25, 20, 9, 'builtin', 'indirect-answer'),
        ...makeAnswers(3, 39, 29, 20, 'builtin', 'paraphrase'),
        ...makeAnswers(4, 30, 22, 20, 'builtin', 'speaker-intent'),
        ...makeAnswers(5, 30, 24, 24, 'builtin', 'word-family'),
        ...makeAnswers(6, 16, 12, 30, 'builtin', 'sentence-insertion'),
        ...makeAnswers(7, 54, 34, 62, 'builtin', 'cross-inference'),
      ],
    };

    const summary = computeScoreSummary([fullAttempt]);
    expect(summary.hasRealData).toBe(true);
    // Listening raw: 5+20+29+22 = 76 / 100
    expect(summary.estimatedListening).toBe(rawToScaledListening(76, 100));
    // Reading raw: 24+12+34 = 70 / 100
    expect(summary.estimatedReading).toBe(rawToScaledReading(70, 100));
    expect(summary.estimatedTotal).toBe(summary.estimatedListening + summary.estimatedReading);

    const p5 = summary.partStats.find((p) => p.part === 5)!;
    expect(p5.total).toBe(30);
    expect(p5.correct).toBe(24);
    expect(p5.accuracyPct).toBe(80);
    expect(summary.part5AvgSeconds).toBe(24);

    const p7 = summary.partStats.find((p) => p.part === 7)!;
    expect(p7.total).toBe(54);
    expect(p7.correct).toBe(34);
    expect(p7.accuracyPct).toBe(63);
    expect(summary.part7AvgSeconds).toBe(62);

    expect(summary.trapStats.length).toBeGreaterThan(0);
    expect(summary.trapStats[0].trapType).toBe('cross-inference');

    expect(summary.trajectory).toHaveLength(1);
    expect(summary.trajectory[0].listening).toBe(rawToScaledListening(76, 100));
    expect(summary.trajectory[0].reading).toBe(rawToScaledReading(70, 100));
    expect(summary.trajectory[0].total).toBe(summary.estimatedTotal);
    expect(summary.trajectory[0].mode).toBe('full-200');
  });

  it('keeps unattempted section at baseline during a single-section drill', () => {
    const p5Drill: AttemptRecord = {
      id: 'att-p5',
      createdAt: '2026-12-21T09:00:00.000Z',
      mode: 'part-drill',
      title: 'Luyện Part 5',
      source: 'builtin',
      durationSeconds: 360,
      answers: makeAnswers(5, 20, 15, 18, 'builtin', 'collocation'),
    };

    const summary = computeScoreSummary([p5Drill]);
    expect(summary.hasRealData).toBe(true);
    expect(summary.estimatedListening).toBe(295);
    expect(summary.estimatedReading).toBe(rawToScaledReading(15, 20));
    expect(summary.part5AvgSeconds).toBe(18);
    expect(summary.part7AvgSeconds).toBeNull();
  });

  it('filters attempts cleanly by source (all / builtin / custom)', () => {
    const builtinAttempt: AttemptRecord = {
      id: 'att-b',
      createdAt: '2026-12-20T08:00:00.000Z',
      mode: 'part-drill',
      title: 'Builtin P5',
      source: 'builtin',
      durationSeconds: 200,
      answers: makeAnswers(5, 10, 9, 15, 'builtin', 'grammar-tense'),
    };
    const customAttempt: AttemptRecord = {
      id: 'att-c',
      createdAt: '2026-12-21T08:00:00.000Z',
      mode: 'custom-exam',
      title: 'Custom Pack P5',
      source: 'custom',
      packId: 'pack-ets',
      durationSeconds: 300,
      answers: makeAnswers(5, 10, 3, 28, 'custom', 'connector-prep'),
    };

    const allSummary = computeScoreSummary([builtinAttempt, customAttempt], 'all');
    const builtinSummary = computeScoreSummary([builtinAttempt, customAttempt], 'builtin');
    const customSummary = computeScoreSummary([builtinAttempt, customAttempt], 'custom');

    expect(allSummary.trajectory).toHaveLength(2);
    expect(builtinSummary.trajectory).toHaveLength(1);
    expect(builtinSummary.partStats.find((p) => p.part === 5)!.accuracyPct).toBe(90);
    expect(customSummary.trajectory).toHaveLength(1);
    expect(customSummary.partStats.find((p) => p.part === 5)!.accuracyPct).toBe(30);
    expect(customSummary.part5AvgSeconds).toBe(28);
  });
});

describe('computeTopScoreLevers', () => {
  it('always returns exactly 3 Vietnamese coaching levers when empty', () => {
    const levers = computeTopScoreLevers([], {});
    expect(levers).toHaveLength(3);
    for (const lever of levers) {
      expect(lever.id.length).toBeGreaterThan(0);
      expect(lever.title.length).toBeGreaterThan(0);
      expect(lever.detail.length).toBeGreaterThan(0);
      expect(lever.targetPct).toBe(PART_TARGET_ACCURACY[lever.part]);
      expect(lever.currentPct).toBeNull();
      expect(lever.estimatedGain).toMatch(/điểm/);
    }
  });

  it('returns 3 prioritized levers when populated with weak attempts and mistakes', () => {
    const attempts: AttemptRecord[] = [
      {
        id: 'att-1',
        createdAt: '2026-12-22T08:00:00.000Z',
        mode: 'mini-100',
        title: 'Mini Test 100',
        source: 'builtin',
        durationSeconds: 3600,
        answers: [
          ...makeAnswers(2, 20, 10, 9, 'builtin', 'indirect-answer'),
          ...makeAnswers(5, 20, 12, 26, 'builtin', 'word-family'),
          ...makeAnswers(7, 25, 10, 68, 'builtin', 'cross-inference'),
        ],
      },
    ];
    const mistakes: Record<string, MistakeEntry> = {
      'm-1': {
        questionId: 'p7-q1',
        part: 7,
        trapType: 'cross-inference',
        source: 'builtin',
        wrongCount: 3,
        consecutiveCorrect: 0,
        mastered: false,
        lastSeenAt: '2026-12-22T08:30:00.000Z',
      },
      'm-2': {
        questionId: 'p5-q1',
        part: 5,
        trapType: 'word-family',
        source: 'builtin',
        wrongCount: 2,
        consecutiveCorrect: 0,
        mastered: false,
        lastSeenAt: '2026-12-22T08:31:00.000Z',
      },
    };

    const levers = computeTopScoreLevers(attempts, mistakes);
    expect(levers).toHaveLength(3);
    expect(levers.some((l) => l.part === 7)).toBe(true);
    expect(levers.some((l) => l.part === 5)).toBe(true);
    for (const lever of levers) {
      expect(lever.title.length).toBeGreaterThan(0);
      expect(lever.detail.length).toBeGreaterThan(0);
      expect(lever.estimatedGain).toMatch(/điểm/);
    }
  });
});
