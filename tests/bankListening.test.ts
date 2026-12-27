import { describe, expect, it } from 'vitest';
import { PART1_QUESTIONS } from '../src/data/part1';
import { PART2_QUESTIONS } from '../src/data/part2';
import { PART3_GROUPS, PART3_QUESTIONS } from '../src/data/part3';
import { PART4_GROUPS, PART4_QUESTIONS } from '../src/data/part4';
import type { Accent, GraphicSpec, Question, QuestionGroup } from '../src/types/toeic';

const VOICE_TO_ACCENT: Record<string, Accent> = {
  'en-US-GuyNeural': 'US',
  'en-US-AriaNeural': 'US',
  'en-GB-RyanNeural': 'UK',
  'en-GB-SoniaNeural': 'UK',
  'en-AU-WilliamNeural': 'AU',
  'en-AU-NatashaNeural': 'AU',
  'en-CA-LiamNeural': 'CA',
  'en-CA-ClaraNeural': 'CA',
};

const ALL_ACCENTS: Accent[] = ['US', 'UK', 'AU', 'CA'];

function isValidGraphic(graphic: GraphicSpec | undefined): boolean {
  if (!graphic || !graphic.title.trim()) return false;
  if (!['table', 'schedule', 'chart', 'map', 'image'].includes(graphic.kind)) return false;
  const hasTable =
    Array.isArray(graphic.headers) &&
    graphic.headers.length >= 2 &&
    Array.isArray(graphic.rows) &&
    graphic.rows.length >= 2 &&
    graphic.rows.every((row) => row.length === graphic.headers!.length);
  const hasItems =
    Array.isArray(graphic.items) &&
    graphic.items.length >= 2 &&
    graphic.items.every((item) => item.label.trim().length > 0 && item.value.trim().length > 0);
  const hasImage = typeof graphic.imageUrl === 'string' && graphic.imageUrl.trim().length > 0;
  return hasTable || hasItems || hasImage;
}

describe('Built-in ETS 2024-2026 Listening Bank (Parts 1-4)', () => {
  const allQuestions: Question[] = [
    ...PART1_QUESTIONS,
    ...PART2_QUESTIONS,
    ...PART3_QUESTIONS,
    ...PART4_QUESTIONS,
  ];
  const allGroups: QuestionGroup[] = [...PART3_GROUPS, ...PART4_GROUPS];

  it('has exact pool counts totaling 154 unique questions (54 drill + 100 mock)', () => {
    expect(PART1_QUESTIONS).toHaveLength(12);
    expect(PART1_QUESTIONS.filter((q) => q.pool === 'drill')).toHaveLength(6);
    expect(PART1_QUESTIONS.filter((q) => q.pool === 'mock')).toHaveLength(6);

    expect(PART2_QUESTIONS).toHaveLength(40);
    expect(PART2_QUESTIONS.filter((q) => q.pool === 'drill')).toHaveLength(15);
    expect(PART2_QUESTIONS.filter((q) => q.pool === 'mock')).toHaveLength(25);

    expect(PART3_GROUPS).toHaveLength(19);
    expect(PART3_GROUPS.filter((g) => g.pool === 'drill')).toHaveLength(6);
    expect(PART3_GROUPS.filter((g) => g.pool === 'mock')).toHaveLength(13);
    expect(PART3_QUESTIONS).toHaveLength(57);
    expect(PART3_QUESTIONS.filter((q) => q.pool === 'drill')).toHaveLength(18);
    expect(PART3_QUESTIONS.filter((q) => q.pool === 'mock')).toHaveLength(39);

    expect(PART4_GROUPS).toHaveLength(15);
    expect(PART4_GROUPS.filter((g) => g.pool === 'drill')).toHaveLength(5);
    expect(PART4_GROUPS.filter((g) => g.pool === 'mock')).toHaveLength(10);
    expect(PART4_QUESTIONS).toHaveLength(45);
    expect(PART4_QUESTIONS.filter((q) => q.pool === 'drill')).toHaveLength(15);
    expect(PART4_QUESTIONS.filter((q) => q.pool === 'mock')).toHaveLength(30);

    expect(allQuestions).toHaveLength(154);
    expect(allQuestions.filter((q) => q.pool === 'drill')).toHaveLength(54);
    expect(allQuestions.filter((q) => q.pool === 'mock')).toHaveLength(100);
  });

  it('has globally unique question IDs, group IDs, and audio URLs with exact naming conventions', () => {
    const qIds = new Set(allQuestions.map((q) => q.id));
    expect(qIds.size).toBe(154);

    const gIds = new Set(allGroups.map((g) => g.id));
    expect(gIds.size).toBe(34);

    const expectedP1Ids = [
      'p1_d01', 'p1_d02', 'p1_d03', 'p1_d04', 'p1_d05', 'p1_d06',
      'p1_m01', 'p1_m02', 'p1_m03', 'p1_m04', 'p1_m05', 'p1_m06',
    ];
    expect(PART1_QUESTIONS.map((q) => q.id)).toEqual(expectedP1Ids);

    const expectedP2Ids = [
      ...Array.from({ length: 15 }, (_, i) => `p2_d${String(i + 1).padStart(2, '0')}`),
      ...Array.from({ length: 25 }, (_, i) => `p2_m${String(i + 1).padStart(2, '0')}`),
    ];
    expect(PART2_QUESTIONS.map((q) => q.id)).toEqual(expectedP2Ids);

    const expectedP3GroupIds = [
      ...Array.from({ length: 6 }, (_, i) => `p3_dg${String(i + 1).padStart(2, '0')}`),
      ...Array.from({ length: 13 }, (_, i) => `p3_mg${String(i + 1).padStart(2, '0')}`),
    ];
    expect(PART3_GROUPS.map((g) => g.id)).toEqual(expectedP3GroupIds);

    const expectedP4GroupIds = [
      ...Array.from({ length: 5 }, (_, i) => `p4_dg${String(i + 1).padStart(2, '0')}`),
      ...Array.from({ length: 10 }, (_, i) => `p4_mg${String(i + 1).padStart(2, '0')}`),
    ];
    expect(PART4_GROUPS.map((g) => g.id)).toEqual(expectedP4GroupIds);

    const audioUrls: string[] = [];
    for (const q of [...PART1_QUESTIONS, ...PART2_QUESTIONS]) {
      for (const turn of q.audioTurns ?? []) {
        expect(turn.audioUrl).toBeTruthy();
        audioUrls.push(turn.audioUrl!);
      }
    }
    for (const g of allGroups) {
      for (const turn of g.audioTurns ?? []) {
        expect(turn.audioUrl).toBeTruthy();
        audioUrls.push(turn.audioUrl!);
      }
    }
    expect(new Set(audioUrls).size).toBe(audioUrls.length);
  });

  it('validates choices, answer keys, explanations, and answer balance across all parts', () => {
    for (const q of allQuestions) {
      expect(q.vnExplanation.trim().length).toBeGreaterThanOrEqual(25);
      expect(q.prompt.trim().length).toBeGreaterThan(0);
      expect(q.targetSeconds).toBeGreaterThan(0);

      const keys = q.choices.map((c) => c.key);
      if (q.part === 2) {
        expect(keys).toEqual(['A', 'B', 'C']);
      } else {
        expect(keys).toEqual(['A', 'B', 'C', 'D']);
      }
      expect(keys).toContain(q.answer);
      for (const choice of q.choices) {
        expect(choice.text.trim().length).toBeGreaterThan(0);
      }
    }

    const countKeys = (questions: Question[]) =>
      questions.reduce<Record<string, number>>((acc, q) => {
        acc[q.answer] = (acc[q.answer] ?? 0) + 1;
        return acc;
      }, {});

    const p1Dist = countKeys(PART1_QUESTIONS);
    expect(['A', 'B', 'C', 'D'].every((k) => (p1Dist[k] ?? 0) >= 2)).toBe(true);

    const p2Dist = countKeys(PART2_QUESTIONS);
    expect(['A', 'B', 'C'].every((k) => (p2Dist[k] ?? 0) >= 10)).toBe(true);

    const p3Dist = countKeys(PART3_QUESTIONS);
    expect(['A', 'B', 'C', 'D'].every((k) => (p3Dist[k] ?? 0) >= 11)).toBe(true);

    const p4Dist = countKeys(PART4_QUESTIONS);
    expect(['A', 'B', 'C', 'D'].every((k) => (p4Dist[k] ?? 0) >= 9)).toBe(true);
  });

  it('validates Part 1 imageUrl, sceneDescription, and single audioTurn', () => {
    const expectedImages = Array.from(
      { length: 12 },
      (_, i) => `/images/part1/p1_${String(i + 1).padStart(2, '0')}.jpg`,
    );
    expect(PART1_QUESTIONS.map((q) => q.imageUrl)).toEqual(expectedImages);

    for (const q of PART1_QUESTIONS) {
      expect(q.part).toBe(1);
      expect(q.sceneDescription?.trim().length).toBeGreaterThanOrEqual(80);
      expect(q.audioTurns).toHaveLength(1);
      const turn = q.audioTurns![0];
      expect(turn.audioUrl).toBe(`/audio/p1/${q.id}.mp3`);
      expect(turn.text).toContain('(A)');
      expect(turn.text).toContain('(B)');
      expect(turn.text).toContain('(C)');
      expect(turn.text).toContain('(D)');
    }
  });

  it('validates Part 2 two-turn audio structure and indirect-answer density (>=16)', () => {
    for (const q of PART2_QUESTIONS) {
      expect(q.part).toBe(2);
      expect(q.audioTurns).toHaveLength(2);
      expect(q.audioTurns![0].audioUrl).toBe(`/audio/p2/${q.id}_t0.mp3`);
      expect(q.audioTurns![1].audioUrl).toBe(`/audio/p2/${q.id}_t1.mp3`);
      expect(q.audioTurns![1].text).toContain('(A)');
      expect(q.audioTurns![1].text).toContain('(B)');
      expect(q.audioTurns![1].text).toContain('(C)');
    }

    const indirectCount = PART2_QUESTIONS.filter((q) => q.trapType === 'indirect-answer').length;
    expect(indirectCount).toBeGreaterThanOrEqual(16);
  });

  it('validates Part 3 groups, graphics, 3-speaker dialogues, speaker-intent, and evidence spans', () => {
    const qById = new Map(PART3_QUESTIONS.map((q) => [q.id, q]));

    for (const q of PART3_QUESTIONS) {
      expect(q.part).toBe(3);
      expect(q.groupId).toBeTruthy();
      expect(q.paraphrasePairs?.length ?? 0).toBeGreaterThanOrEqual(1);
      const group = PART3_GROUPS.find((g) => g.id === q.groupId);
      expect(group).toBeDefined();
      expect(group!.questionIds).toContain(q.id);
      expect(group!.pool).toBe(q.pool);
    }

    let graphicDrill = 0;
    let graphicMock = 0;
    let threeSpeakerGroups = 0;

    for (const g of PART3_GROUPS) {
      expect(g.part).toBe(3);
      expect(g.questionIds).toHaveLength(3);
      const nums = g.questionIds.map((id) => qById.get(id)?.numberInGroup).sort();
      expect(nums).toEqual([1, 2, 3]);

      const turns = g.audioTurns ?? [];
      expect(turns.length).toBeGreaterThanOrEqual(4);
      expect(turns.length).toBeLessThanOrEqual(7);
      turns.forEach((t, idx) => {
        expect(t.audioUrl).toBe(`/audio/p3/${g.id}_t${idx}.mp3`);
      });

      const distinctSpeakers = new Set(turns.map((t) => t.speaker));
      if (distinctSpeakers.size === 3) threeSpeakerGroups += 1;

      const evidenceIds = turns.flatMap((t) => t.evidenceFor ?? []);
      expect(evidenceIds.length).toBeGreaterThanOrEqual(1);
      for (const eid of evidenceIds) {
        expect(g.questionIds).toContain(eid);
      }
      for (const qid of g.questionIds) {
        expect(evidenceIds).toContain(qid);
      }

      if (g.graphic) {
        expect(isValidGraphic(g.graphic)).toBe(true);
        if (g.pool === 'drill') graphicDrill += 1;
        if (g.pool === 'mock') graphicMock += 1;
      }
    }

    expect(graphicDrill).toBeGreaterThanOrEqual(2);
    expect(graphicMock).toBeGreaterThanOrEqual(4);
    expect(graphicDrill + graphicMock).toBeGreaterThanOrEqual(6);
    expect(threeSpeakerGroups).toBeGreaterThanOrEqual(4);

    const intentCount = PART3_QUESTIONS.filter((q) => q.trapType === 'speaker-intent').length;
    expect(intentCount).toBeGreaterThanOrEqual(6);
  });

  it('validates Part 4 groups, single-speaker turns, graphics, speaker-intent, and evidence spans', () => {
    const qById = new Map(PART4_QUESTIONS.map((q) => [q.id, q]));

    for (const q of PART4_QUESTIONS) {
      expect(q.part).toBe(4);
      expect(q.groupId).toBeTruthy();
      expect(q.paraphrasePairs?.length ?? 0).toBeGreaterThanOrEqual(1);
      const group = PART4_GROUPS.find((g) => g.id === q.groupId);
      expect(group).toBeDefined();
      expect(group!.questionIds).toContain(q.id);
      expect(group!.pool).toBe(q.pool);
    }

    let graphicDrill = 0;
    let graphicMock = 0;

    for (const g of PART4_GROUPS) {
      expect(g.part).toBe(4);
      expect(g.questionIds).toHaveLength(3);
      const nums = g.questionIds.map((id) => qById.get(id)?.numberInGroup).sort();
      expect(nums).toEqual([1, 2, 3]);

      const turns = g.audioTurns ?? [];
      expect(turns.length).toBeGreaterThanOrEqual(3);
      expect(turns.length).toBeLessThanOrEqual(5);
      turns.forEach((t, idx) => {
        expect(t.audioUrl).toBe(`/audio/p4/${g.id}_t${idx}.mp3`);
      });

      const distinctSpeakers = new Set(turns.map((t) => t.speaker));
      expect(distinctSpeakers.size).toBe(1);
      const distinctVoices = new Set(turns.map((t) => t.voice));
      expect(distinctVoices.size).toBe(1);

      const evidenceIds = turns.flatMap((t) => t.evidenceFor ?? []);
      expect(evidenceIds.length).toBeGreaterThanOrEqual(1);
      for (const eid of evidenceIds) {
        expect(g.questionIds).toContain(eid);
      }
      for (const qid of g.questionIds) {
        expect(evidenceIds).toContain(qid);
      }

      if (g.graphic) {
        expect(isValidGraphic(g.graphic)).toBe(true);
        if (g.pool === 'drill') graphicDrill += 1;
        if (g.pool === 'mock') graphicMock += 1;
      }
    }

    expect(graphicDrill).toBeGreaterThanOrEqual(2);
    expect(graphicMock).toBeGreaterThanOrEqual(3);
    expect(graphicDrill + graphicMock).toBeGreaterThanOrEqual(5);

    const intentCount = PART4_QUESTIONS.filter((q) => q.trapType === 'speaker-intent').length;
    expect(intentCount).toBeGreaterThanOrEqual(5);
  });

  it('uses only the 8 approved Edge Neural voices and balances all 4 accents across Parts 2, 3, and 4', () => {
    const allTurns = [
      ...PART1_QUESTIONS.flatMap((q) => q.audioTurns ?? []),
      ...PART2_QUESTIONS.flatMap((q) => q.audioTurns ?? []),
      ...allGroups.flatMap((g) => g.audioTurns ?? []),
    ];

    for (const turn of allTurns) {
      expect(Object.keys(VOICE_TO_ACCENT)).toContain(turn.voice);
      expect(VOICE_TO_ACCENT[turn.voice]).toBe(turn.accent);
    }

    const countAccents = (items: { accent?: Accent }[]) =>
      items.reduce<Record<Accent, number>>(
        (acc, item) => {
          if (item.accent) acc[item.accent] += 1;
          return acc;
        },
        { US: 0, UK: 0, AU: 0, CA: 0 },
      );

    const p2Accents = countAccents(PART2_QUESTIONS);
    const p3GroupAccents = countAccents(PART3_GROUPS);
    const p4GroupAccents = countAccents(PART4_GROUPS);
    const p3TurnAccents = countAccents(PART3_GROUPS.flatMap((g) => g.audioTurns ?? []));
    const p4TurnAccents = countAccents(PART4_GROUPS.flatMap((g) => g.audioTurns ?? []));

    for (const accent of ALL_ACCENTS) {
      expect(p2Accents[accent]).toBeGreaterThanOrEqual(5);
      expect(p3GroupAccents[accent]).toBeGreaterThanOrEqual(4);
      expect(p4GroupAccents[accent]).toBeGreaterThanOrEqual(3);
      expect(p3TurnAccents[accent]).toBeGreaterThanOrEqual(5);
      expect(p4TurnAccents[accent]).toBeGreaterThanOrEqual(5);
      expect(p2Accents[accent] + p3GroupAccents[accent] + p4GroupAccents[accent]).toBeGreaterThanOrEqual(15);
    }
  });
});
