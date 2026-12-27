import { describe, expect, it } from 'vitest';
import {
  buildCustomPackExam,
  buildDailySprint,
  buildFullMockExam,
  buildMiniTest,
  buildMistakeDrill,
  buildPartDrill,
} from '../src/lib/examBuilder';
import { ROADMAP_DAYS } from '../src/data/roadmap';
import type { BuiltSession, CustomPack, MistakeEntry, PartNumber } from '../src/types/toeic';

function countByPart(session: BuiltSession): Record<PartNumber, number> {
  const counts: Record<PartNumber, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
  for (const q of session.questions) {
    counts[q.part] += 1;
  }
  return counts;
}

function assertUniqueQuestions(session: BuiltSession): void {
  const ids = session.questions.map((q) => q.id);
  expect(new Set(ids).size).toBe(ids.length);
}

function assertPartOrderNonDecreasing(session: BuiltSession): void {
  for (let i = 1; i < session.questions.length; i += 1) {
    expect(session.questions[i].part).toBeGreaterThanOrEqual(session.questions[i - 1].part);
  }
}

function assertGroupIntegrity(session: BuiltSession): void {
  const seenGroupIds = new Set<string>();
  const positionsByGroup = new Map<string, number[]>();

  session.questions.forEach((q, idx) => {
    if (q.groupId) {
      seenGroupIds.add(q.groupId);
      const arr = positionsByGroup.get(q.groupId) ?? [];
      arr.push(idx);
      positionsByGroup.set(q.groupId, arr);
    }
  });

  // Every referenced group must exist in groupsById and appear completely and contiguously.
  for (const gid of seenGroupIds) {
    const group = session.groupsById[gid];
    expect(group, `missing group ${gid} in groupsById`).toBeDefined();
    const presentIds = session.questions
      .filter((q) => q.groupId === gid)
      .map((q) => q.id);
    expect(presentIds).toHaveLength(group.questionIds.length);
    expect(new Set(presentIds)).toEqual(new Set(group.questionIds));

    const positions = positionsByGroup.get(gid)!;
    for (let i = 1; i < positions.length; i += 1) {
      expect(positions[i], `group ${gid} is split non-contiguously`).toBe(positions[i - 1] + 1);
    }
  }

  // No orphan groups in groupsById.
  for (const gid of Object.keys(session.groupsById)) {
    expect(seenGroupIds.has(gid), `orphan group ${gid} in groupsById`).toBe(true);
  }
}

function makeSampleCustomPack(questionCount = 5): CustomPack {
  const questions = Array.from({ length: questionCount }, (_, idx) => {
    const num = idx + 1;
    if (num <= 3) {
      return {
        id: `cp_p3_q${num}`,
        part: 3 as PartNumber,
        pool: 'custom' as const,
        groupId: 'cp_g1',
        numberInGroup: num,
        prompt: `Custom P3 question ${num}?`,
        choices: [
          { key: 'A' as const, text: 'Alpha' },
          { key: 'B' as const, text: 'Beta' },
          { key: 'C' as const, text: 'Gamma' },
          { key: 'D' as const, text: 'Delta' },
        ],
        answer: 'A' as const,
        trapType: (num === 2 ? 'graphic-link' : 'paraphrase') as 'graphic-link' | 'paraphrase',
        accent: 'UK' as const,
        targetSeconds: 20,
        vnExplanation: 'Giai thich cau hoi custom pack de kiem thu.',
      };
    }
    return {
      id: `cp_p5_q${num}`,
      part: 5 as PartNumber,
      pool: 'custom' as const,
      prompt: `Custom P5 sentence ______ ${num}.`,
      choices: [
        { key: 'A' as const, text: 'option A' },
        { key: 'B' as const, text: 'option B' },
        { key: 'C' as const, text: 'option C' },
        { key: 'D' as const, text: 'option D' },
      ],
      answer: 'B' as const,
      trapType: 'collocation' as const,
      targetSeconds: 20,
      vnExplanation: 'Giai thich cau hoi custom pack P5.',
    };
  });

  const groups =
    questionCount >= 3
      ? [
          {
            id: 'cp_g1',
            part: 3 as const,
            pool: 'custom' as const,
            title: 'Custom UK Dialogue',
            accent: 'UK' as const,
            audioTurns: [
              {
                speaker: 'Man',
                voice: 'en-GB-RyanNeural',
                accent: 'UK' as const,
                text: 'Good morning, let us review the schedule.',
              },
            ],
            questionIds: ['cp_p3_q1', 'cp_p3_q2', 'cp_p3_q3'],
          },
        ]
      : [];

  return {
    id: 'pack-custom-1',
    name: 'ETS Sample Custom Pack',
    description: 'Test pack',
    createdAt: '2026-12-01T00:00:00.000Z',
    questions,
    groups,
  };
}

describe('examBuilder', () => {
  describe('buildFullMockExam', () => {
    it('builds exactly 200 unique mock questions in Part 1 -> 7 order with intact groups', () => {
      const session = buildFullMockExam({ strictListening: true });

      expect(session.mode).toBe('full-200');
      expect(session.source).toBe('builtin');
      expect(session.timeLimitSeconds).toBe(7200);
      expect(session.strictListening).toBe(true);
      expect(session.immediateFeedback).toBe(false);
      expect(session.questions).toHaveLength(200);
      expect(session.questions.every((q) => q.pool === 'mock')).toBe(true);

      assertUniqueQuestions(session);
      assertPartOrderNonDecreasing(session);
      assertGroupIntegrity(session);

      expect(countByPart(session)).toEqual({
        1: 6,
        2: 25,
        3: 39,
        4: 30,
        5: 30,
        6: 16,
        7: 54,
      });
    });

    it('defaults strictListening to false when omitted', () => {
      const session = buildFullMockExam();
      expect(session.strictListening).toBe(false);
    });
  });

  describe('buildMiniTest', () => {
    it('builds Mini-50 with exact 25L + 25R drill questions, zero mock items, and intact groups', () => {
      const session = buildMiniTest(50, { strictListening: true });

      expect(session.mode).toBe('mini-50');
      expect(session.source).toBe('builtin');
      expect(session.timeLimitSeconds).toBe(1800);
      expect(session.strictListening).toBe(true);
      expect(session.immediateFeedback).toBe(false);
      expect(session.questions).toHaveLength(50);
      expect(session.questions.every((q) => q.pool === 'drill')).toBe(true);
      expect(session.questions.some((q) => q.pool === 'mock')).toBe(false);

      const counts = countByPart(session);
      expect(counts[1] + counts[2] + counts[3] + counts[4]).toBe(25);
      expect(counts[5] + counts[6] + counts[7]).toBe(25);
      expect(counts).toEqual({
        1: 3,
        2: 7,
        3: 9,
        4: 6,
        5: 12,
        6: 4,
        7: 9,
      });

      assertUniqueQuestions(session);
      assertPartOrderNonDecreasing(session);
      assertGroupIntegrity(session);
    });

    it('builds Mini-100 with exact 50L + 50R drill questions, zero mock items, and intact groups', () => {
      const session = buildMiniTest(100);

      expect(session.mode).toBe('mini-100');
      expect(session.source).toBe('builtin');
      expect(session.timeLimitSeconds).toBe(3600);
      expect(session.strictListening).toBe(false);
      expect(session.immediateFeedback).toBe(false);
      expect(session.questions).toHaveLength(100);
      expect(session.questions.every((q) => q.pool === 'drill')).toBe(true);
      expect(session.questions.some((q) => q.pool === 'mock')).toBe(false);

      const counts = countByPart(session);
      expect(counts[1] + counts[2] + counts[3] + counts[4]).toBe(50);
      expect(counts[5] + counts[6] + counts[7]).toBe(50);
      expect(counts).toEqual({
        1: 5,
        2: 12,
        3: 18,
        4: 15,
        5: 15,
        6: 16,
        7: 19,
      });

      assertUniqueQuestions(session);
      assertPartOrderNonDecreasing(session);
      assertGroupIntegrity(session);
    });
  });

  describe('buildPartDrill', () => {
    it('isolates mock questions by default and includes them only when includeMock is true', () => {
      const drillOnly = buildPartDrill({ part: 5 });
      expect(drillOnly.mode).toBe('part-drill');
      expect(drillOnly.source).toBe('builtin');
      expect(drillOnly.immediateFeedback).toBe(true);
      expect(drillOnly.questions).toHaveLength(30);
      expect(drillOnly.questions.every((q) => q.pool === 'drill')).toBe(true);

      const withMock = buildPartDrill({ part: 5, includeMock: true });
      expect(withMock.questions).toHaveLength(60);
      expect(withMock.questions.some((q) => q.pool === 'mock')).toBe(true);
    });

    it('filters by trapType and accent while preserving whole groups for grouped parts', () => {
      const p3Graphic = buildPartDrill({ part: 3, trapType: 'graphic-link' });
      expect(p3Graphic.questions.length).toBeGreaterThanOrEqual(3);
      expect(p3Graphic.questions.every((q) => q.pool === 'drill')).toBe(true);
      expect(p3Graphic.questions.some((q) => q.trapType === 'graphic-link')).toBe(true);
      assertGroupIntegrity(p3Graphic);

      const p2Uk = buildPartDrill({ part: 2, accent: 'UK' });
      expect(p2Uk.questions.length).toBeGreaterThan(0);
      expect(p2Uk.questions.every((q) => q.part === 2 && q.pool === 'drill')).toBe(true);
      expect(
        p2Uk.questions.every(
          (q) => q.accent === 'UK' || (q.audioTurns ?? []).some((t) => t.accent === 'UK'),
        ),
      ).toBe(true);

      const p3Limited = buildPartDrill({ part: 3, limit: 6 });
      expect(p3Limited.questions).toHaveLength(6);
      assertGroupIntegrity(p3Limited);
    });

    it('supports drilling inside a custom pack and respects immediateFeedback override', () => {
      const pack = makeSampleCustomPack(5);
      const session = buildPartDrill({
        part: 3,
        customPack: pack,
        trapType: 'graphic-link',
        accent: 'UK',
        immediateFeedback: false,
      });

      expect(session.source).toBe('custom');
      expect(session.packId).toBe(pack.id);
      expect(session.immediateFeedback).toBe(false);
      expect(session.questions).toHaveLength(3);
      assertGroupIntegrity(session);
    });
  });

  describe('buildDailySprint', () => {
    it('delegates milestone days 28, 42, 49, and 56 cleanly with roadmapDay tagged', () => {
      const d28 = buildDailySprint(28, {});
      expect(d28.mode).toBe('mini-50');
      expect(d28.questions).toHaveLength(50);
      expect(d28.roadmapDay).toBe(28);
      expect(d28.timeLimitSeconds).toBe(1800);
      expect(d28.questions.every((q) => q.pool === 'drill')).toBe(true);
      assertGroupIntegrity(d28);

      const d42 = buildDailySprint(42, {});
      expect(d42.mode).toBe('mini-100');
      expect(d42.questions).toHaveLength(100);
      expect(d42.roadmapDay).toBe(42);
      expect(d42.timeLimitSeconds).toBe(3600);
      expect(d42.questions.every((q) => q.pool === 'drill')).toBe(true);
      assertGroupIntegrity(d42);

      const d49 = buildDailySprint(49, {});
      expect(d49.mode).toBe('full-200');
      expect(d49.questions).toHaveLength(200);
      expect(d49.roadmapDay).toBe(49);
      expect(d49.timeLimitSeconds).toBe(7200);
      expect(d49.questions.every((q) => q.pool === 'mock')).toBe(true);
      assertGroupIntegrity(d49);

      const d56 = buildDailySprint(56, {});
      expect(d56.mode).toBe('full-200');
      expect(d56.questions).toHaveLength(200);
      expect(d56.roadmapDay).toBe(56);
      expect(d56.timeLimitSeconds).toBe(7200);
      expect(d56.questions.every((q) => q.pool === 'mock')).toBe(true);
      assertGroupIntegrity(d56);
    });

    it('builds valid untimed isolated ~12-18 question sprints with intact groups for all non-milestone days', () => {
      expect(buildDailySprint(1, {}).timeLimitSeconds).toBeNull();
      expect(buildDailySprint(3, {}).timeLimitSeconds).toBeNull();

      for (const day of ROADMAP_DAYS) {
        if (day.sessionType === 'mini-50' || day.sessionType === 'mini-100' || day.sessionType === 'full-200') {
          continue;
        }
        const session = buildDailySprint(day.day, {});
        expect(session.roadmapDay).toBe(day.day);
        expect(session.timeLimitSeconds, `day ${day.day} must not auto-submit`).toBeNull();
        expect(session.questions.length, `day ${day.day} count`).toBeGreaterThanOrEqual(12);
        expect(session.questions.length, `day ${day.day} count`).toBeLessThanOrEqual(18);
        expect(
          session.questions.every((q) => q.pool === 'drill'),
          `day ${day.day} leaked mock question`,
        ).toBe(true);
        expect(
          session.questions.every((q) => day.parts.includes(q.part)),
          `day ${day.day} included unexpected part`,
        ).toBe(true);
        assertUniqueQuestions(session);
        assertPartOrderNonDecreasing(session);
        assertGroupIntegrity(session);
      }
    });

    it('prioritizes unresolved drill mistakes while still never leaking mock mistakes', () => {
      const mistakes: Record<string, MistakeEntry> = {
        p5_d29: {
          questionId: 'p5_d29',
          part: 5,
          trapType: 'collocation',
          source: 'builtin',
          wrongCount: 3,
          consecutiveCorrect: 0,
          mastered: false,
          lastSeenAt: '2026-12-20T00:00:00.000Z',
        },
        p5_m01: {
          questionId: 'p5_m01',
          part: 5,
          trapType: 'word-family',
          source: 'builtin',
          wrongCount: 5,
          consecutiveCorrect: 0,
          mastered: false,
          lastSeenAt: '2026-12-21T00:00:00.000Z',
        },
      };

      const session = buildDailySprint(3, mistakes);
      expect(session.questions.some((q) => q.id === 'p5_d29')).toBe(true);
      expect(session.questions.some((q) => q.id === 'p5_m01')).toBe(false);
    });
  });

  describe('buildCustomPackExam', () => {
    it('preserves pack order within Part 1 -> 7 and sets proportional time limits', () => {
      const unsortedPack = makeSampleCustomPack(5);
      // Put Part 5 items before Part 3 group to verify Part 1 -> 7 sorting keeps group contiguous.
      unsortedPack.questions = [
        unsortedPack.questions[3],
        unsortedPack.questions[4],
        unsortedPack.questions[0],
        unsortedPack.questions[1],
        unsortedPack.questions[2],
      ];

      const session = buildCustomPackExam(unsortedPack, { strictListening: true });
      expect(session.mode).toBe('custom-exam');
      expect(session.source).toBe('custom');
      expect(session.packId).toBe(unsortedPack.id);
      expect(session.strictListening).toBe(true);
      expect(session.immediateFeedback).toBe(false);
      expect(session.timeLimitSeconds).toBe(300); // max(300, 5 * 36)
      expect(session.questions.map((q) => q.id)).toEqual([
        'cp_p3_q1',
        'cp_p3_q2',
        'cp_p3_q3',
        'cp_p5_q4',
        'cp_p5_q5',
      ]);
      assertGroupIntegrity(session);
    });

    it('uses 7200s timeLimitSeconds for a 200-question custom pack and exact round(n*36) otherwise', () => {
      const smallPack = makeSampleCustomPack(20);
      expect(buildCustomPackExam(smallPack).timeLimitSeconds).toBe(720);

      const twoHundredPack = makeSampleCustomPack(200);
      expect(buildCustomPackExam(twoHundredPack).timeLimitSeconds).toBe(7200);
    });
  });

  describe('buildMistakeDrill', () => {
    it('collects only unresolved mistakes from built-in and custom packs with intact group context', () => {
      const customPack = makeSampleCustomPack(5);
      const mistakes: Record<string, MistakeEntry> = {
        p5_d01: {
          questionId: 'p5_d01',
          part: 5,
          trapType: 'word-family',
          source: 'builtin',
          wrongCount: 2,
          consecutiveCorrect: 0,
          mastered: false,
          lastSeenAt: '2026-12-20T00:00:00.000Z',
        },
        p5_d02: {
          questionId: 'p5_d02',
          part: 5,
          trapType: 'collocation',
          source: 'builtin',
          wrongCount: 1,
          consecutiveCorrect: 2,
          mastered: true, // mastered -> excluded
          lastSeenAt: '2026-12-21T00:00:00.000Z',
        },
        cp_p3_q2: {
          questionId: 'cp_p3_q2',
          part: 3,
          trapType: 'graphic-link',
          source: 'custom',
          packId: customPack.id,
          wrongCount: 1,
          consecutiveCorrect: 0,
          mastered: false,
          lastSeenAt: '2026-12-22T00:00:00.000Z',
        },
        deleted_q: {
          questionId: 'deleted_q',
          part: 7,
          trapType: 'detail-scan',
          source: 'custom',
          packId: 'missing-pack',
          wrongCount: 1,
          consecutiveCorrect: 0,
          mastered: false,
          lastSeenAt: '2026-12-22T00:00:00.000Z',
        },
      };

      const all = buildMistakeDrill(mistakes, [customPack]);
      expect(all.mode).toBe('mistake-drill');
      expect(all.immediateFeedback).toBe(true);
      expect(all.questions.some((q) => q.id === 'p5_d01')).toBe(true);
      expect(all.questions.some((q) => q.id === 'p5_d02')).toBe(false);
      // Pulling in cp_p3_q2 preserves the full 3-question group.
      expect(all.questions.filter((q) => q.groupId === 'cp_g1')).toHaveLength(3);
      assertUniqueQuestions(all);
      assertPartOrderNonDecreasing(all);
      assertGroupIntegrity(all);

      const onlyP5 = buildMistakeDrill(mistakes, [customPack], 5);
      expect(onlyP5.questions.map((q) => q.id)).toEqual(['p5_d01']);
    });
  });
});
