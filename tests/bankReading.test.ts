import { describe, expect, it } from 'vitest';
import { PART5_QUESTIONS } from '../src/data/part5';
import { PART6_GROUPS, PART6_QUESTIONS } from '../src/data/part6';
import { PART7_GROUPS, PART7_QUESTIONS } from '../src/data/part7';
import { SRS_DECK } from '../src/data/srsDeck';
import { ROADMAP_DAYS } from '../src/data/roadmap';
import {
  ALL_BUILTIN_GROUPS,
  ALL_BUILTIN_QUESTIONS,
  GROUP_BY_ID,
  QUESTION_BY_ID,
} from '../src/data';
import type { ChoiceKey, PartNumber, Question, QuestionGroup } from '../src/types/toeic';

const VALID_PARTS = new Set<PartNumber>([1, 2, 3, 4, 5, 6, 7]);
const VALID_CHOICES = new Set<ChoiceKey>(['A', 'B', 'C', 'D']);

function countByPart(questions: Question[]): Record<PartNumber, number> {
  const counts: Record<PartNumber, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
  for (const q of questions) {
    counts[q.part] += 1;
  }
  return counts;
}

function assertFourUniqueChoices(q: Question): void {
  expect(q.choices).toHaveLength(4);
  expect(q.choices.map((c) => c.key)).toEqual(['A', 'B', 'C', 'D']);
  for (const c of q.choices) {
    expect(VALID_CHOICES.has(c.key)).toBe(true);
    expect(c.text.trim().length).toBeGreaterThan(0);
  }
  const normalizedTexts = new Set(q.choices.map((c) => c.text.trim().toLowerCase()));
  expect(normalizedTexts.size).toBe(4);
  expect(VALID_CHOICES.has(q.answer)).toBe(true);
  expect(q.choices.some((c) => c.key === q.answer)).toBe(true);
}

function assertNoTripleRun(answers: ChoiceKey[], label: string): void {
  for (let i = 2; i < answers.length; i += 1) {
    const isTriple = answers[i] === answers[i - 1] && answers[i - 1] === answers[i - 2];
    expect(isTriple, `${label}: 3 consecutive ${answers[i]} at index ${i}`).toBe(false);
  }
}

function assertValidGroupLinkage(groups: QuestionGroup[], questions: Question[]): void {
  const qMap = new Map(questions.map((q) => [q.id, q]));
  const seenInGroups = new Set<string>();

  for (const g of groups) {
    expect(g.questionIds.length).toBeGreaterThanOrEqual(2);
    expect(g.passages && g.passages.length >= 1, `group ${g.id} must have passages`).toBe(true);

    g.questionIds.forEach((qid, idx) => {
      expect(seenInGroups.has(qid), `duplicate questionId ${qid} across groups`).toBe(false);
      seenInGroups.add(qid);
      const q = qMap.get(qid);
      expect(q, `missing question ${qid} referenced by ${g.id}`).toBeDefined();
      expect(q!.groupId).toBe(g.id);
      expect(q!.pool).toBe(g.pool);
      expect(q!.part).toBe(g.part);
      expect(q!.numberInGroup).toBe(idx + 1);
    });
  }

  expect(seenInGroups.size).toBe(questions.length);
}

describe('Built-in ETS 2024-2026 Reading Bank (Parts 5-7)', () => {
  it('has exact pool splits for Part 5 (60), Part 6 (32), and Part 7 (73)', () => {
    expect(PART5_QUESTIONS).toHaveLength(60);
    expect(PART5_QUESTIONS.filter((q) => q.pool === 'drill')).toHaveLength(30);
    expect(PART5_QUESTIONS.filter((q) => q.pool === 'mock')).toHaveLength(30);

    expect(PART6_GROUPS).toHaveLength(8);
    expect(PART6_GROUPS.filter((g) => g.pool === 'drill')).toHaveLength(4);
    expect(PART6_GROUPS.filter((g) => g.pool === 'mock')).toHaveLength(4);
    expect(PART6_QUESTIONS).toHaveLength(32);
    expect(PART6_QUESTIONS.filter((q) => q.pool === 'drill')).toHaveLength(16);
    expect(PART6_QUESTIONS.filter((q) => q.pool === 'mock')).toHaveLength(16);

    expect(PART7_GROUPS).toHaveLength(20);
    expect(PART7_GROUPS.filter((g) => g.pool === 'drill')).toHaveLength(5);
    expect(PART7_GROUPS.filter((g) => g.pool === 'mock')).toHaveLength(15);
    expect(PART7_QUESTIONS).toHaveLength(73);
    expect(PART7_QUESTIONS.filter((q) => q.pool === 'drill')).toHaveLength(19);
    expect(PART7_QUESTIONS.filter((q) => q.pool === 'mock')).toHaveLength(54);
  });

  it('uses exact ID conventions for Part 5, Part 6, and Part 7', () => {
    const expectedP5Ids = [
      ...Array.from({ length: 30 }, (_, i) => `p5_d${String(i + 1).padStart(2, '0')}`),
      ...Array.from({ length: 30 }, (_, i) => `p5_m${String(i + 1).padStart(2, '0')}`),
    ];
    expect(PART5_QUESTIONS.map((q) => q.id)).toEqual(expectedP5Ids);

    const expectedP6GroupIds = [
      ...Array.from({ length: 4 }, (_, i) => `p6_dg${String(i + 1).padStart(2, '0')}`),
      ...Array.from({ length: 4 }, (_, i) => `p6_mg${String(i + 1).padStart(2, '0')}`),
    ];
    expect(PART6_GROUPS.map((g) => g.id)).toEqual(expectedP6GroupIds);

    const expectedP7GroupIds = [
      ...Array.from({ length: 5 }, (_, i) => `p7_dg${String(i + 1).padStart(2, '0')}`),
      ...Array.from({ length: 15 }, (_, i) => `p7_mg${String(i + 1).padStart(2, '0')}`),
    ];
    expect(PART7_GROUPS.map((g) => g.id)).toEqual(expectedP7GroupIds);
  });

  it('satisfies Part 5 ETS 2024-2026 requirements (20s pace, collocation/word-family weight, balanced keys)', () => {
    for (const q of PART5_QUESTIONS) {
      expect(q.part).toBe(5);
      expect(q.targetSeconds).toBe(20);
      expect(q.prompt).toContain('______');
      expect(q.vnExplanation.trim().length).toBeGreaterThan(20);
      assertFourUniqueChoices(q);
    }

    const collocations = PART5_QUESTIONS.filter((q) => q.trapType === 'collocation');
    const wordFamilies = PART5_QUESTIONS.filter((q) => q.trapType === 'word-family');
    const tenses = PART5_QUESTIONS.filter((q) => q.trapType === 'grammar-tense');
    const connectors = PART5_QUESTIONS.filter((q) => q.trapType === 'connector-prep');
    expect(collocations.length).toBeGreaterThanOrEqual(20);
    expect(wordFamilies.length).toBeGreaterThanOrEqual(16);
    expect(tenses.length).toBeGreaterThanOrEqual(6);
    expect(connectors.length).toBeGreaterThanOrEqual(6);

    assertNoTripleRun(PART5_QUESTIONS.filter((q) => q.pool === 'drill').map((q) => q.answer), 'P5 drill');
    assertNoTripleRun(PART5_QUESTIONS.filter((q) => q.pool === 'mock').map((q) => q.answer), 'P5 mock');

    for (const key of ['A', 'B', 'C', 'D'] as ChoiceKey[]) {
      const count = PART5_QUESTIONS.filter((q) => q.answer === key).length;
      expect(count).toBeGreaterThanOrEqual(12);
      expect(count).toBeLessThanOrEqual(18);
    }
  });

  it('satisfies Part 6 requirements (4 blanks, 1 passage, exactly 1 sentence-insertion per group)', () => {
    assertValidGroupLinkage(PART6_GROUPS, PART6_QUESTIONS);

    for (const g of PART6_GROUPS) {
      expect(g.passages).toHaveLength(1);
      expect(g.questionIds).toHaveLength(4);
      const passage = g.passages![0];
      const text = (passage.paragraphs ?? []).join(' ');
      for (const marker of ['[1]', '[2]', '[3]', '[4]']) {
        expect(text, `Part 6 group ${g.id} missing blank ${marker}`).toContain(marker);
      }

      const groupQs = g.questionIds.map((id) => PART6_QUESTIONS.find((q) => q.id === id)!);
      const insertions = groupQs.filter((q) => q.trapType === 'sentence-insertion');
      expect(insertions, `Part 6 group ${g.id} sentence-insertion count`).toHaveLength(1);
      for (const q of groupQs) {
        expect(q.vnExplanation.trim().length).toBeGreaterThan(20);
        expect(q.targetSeconds).toBe(30);
        assertFourUniqueChoices(q);
      }
    }

    assertNoTripleRun(PART6_QUESTIONS.filter((q) => q.pool === 'drill').map((q) => q.answer), 'P6 drill');
    assertNoTripleRun(PART6_QUESTIONS.filter((q) => q.pool === 'mock').map((q) => q.answer), 'P6 mock');
  });

  it('satisfies Part 7 single/double/triple splits, docType diversity, and cross-document inference', () => {
    assertValidGroupLinkage(PART7_GROUPS, PART7_QUESTIONS);

    const drillGroups = PART7_GROUPS.filter((g) => g.pool === 'drill');
    const drillSingles = drillGroups.filter((g) => g.passages!.length === 1);
    const drillDoubles = drillGroups.filter((g) => g.passages!.length === 2);
    const drillTriples = drillGroups.filter((g) => g.passages!.length === 3);

    expect(drillSingles).toHaveLength(3);
    expect(drillSingles.reduce((sum, g) => sum + g.questionIds.length, 0)).toBe(9);
    expect(drillDoubles).toHaveLength(1);
    expect(drillDoubles[0].questionIds).toHaveLength(5);
    expect(drillTriples).toHaveLength(1);
    expect(drillTriples[0].questionIds).toHaveLength(5);

    const mockGroups = PART7_GROUPS.filter((g) => g.pool === 'mock');
    const mockSingles = mockGroups.filter((g) => g.passages!.length === 1);
    const mockDoubles = mockGroups.filter((g) => g.passages!.length === 2);
    const mockTriples = mockGroups.filter((g) => g.passages!.length === 3);

    expect(mockSingles).toHaveLength(10);
    expect(mockSingles.reduce((sum, g) => sum + g.questionIds.length, 0)).toBe(29);
    expect(mockDoubles).toHaveLength(2);
    expect(mockDoubles.reduce((sum, g) => sum + g.questionIds.length, 0)).toBe(10);
    expect(mockTriples).toHaveLength(3);
    expect(mockTriples.reduce((sum, g) => sum + g.questionIds.length, 0)).toBe(15);

    const allDocTypes = new Set(PART7_GROUPS.flatMap((g) => g.passages!.map((p) => p.docType)));
    for (const required of ['chat', 'email', 'review', 'invoice', 'notice'] as const) {
      expect(allDocTypes.has(required), `missing Part 7 docType ${required}`).toBe(true);
    }

    const threePersonChats = PART7_GROUPS.flatMap((g) => g.passages!).filter(
      (p) => p.docType === 'chat' && new Set((p.messages ?? []).map((m) => m.sender)).size >= 3,
    );
    expect(threePersonChats.length).toBeGreaterThanOrEqual(3);

    const drillChatCount = drillGroups.flatMap((g) => g.passages!).filter(
      (p) => p.docType === 'chat' && new Set((p.messages ?? []).map((m) => m.sender)).size >= 3,
    ).length;
    expect(drillChatCount).toBeGreaterThanOrEqual(1);

    const drillMultiQs = [...drillDoubles, ...drillTriples].flatMap((g) =>
      g.questionIds.map((id) => PART7_QUESTIONS.find((q) => q.id === id)!),
    );
    expect(drillMultiQs.some((q) => q.trapType === 'cross-inference')).toBe(true);
    expect(
      drillTriples[0].questionIds.some(
        (id) => PART7_QUESTIONS.find((q) => q.id === id)!.trapType === 'not-exception',
      ),
    ).toBe(true);

    for (const g of PART7_GROUPS) {
      const passages = g.passages!;
      const passageIds = new Set(passages.map((p) => p.id));
      expect(passageIds.size).toBe(passages.length);
      for (const p of passages) {
        expect(p.title.trim().length).toBeGreaterThan(0);
        const hasBody =
          (p.paragraphs && p.paragraphs.length > 0) ||
          (p.messages && p.messages.length >= 2) ||
          (p.table && p.table.headers.length >= 2 && p.table.rows.length >= 1);
        expect(hasBody, `empty passage ${p.id} in ${g.id}`).toBeTruthy();
        if (p.table) {
          for (const row of p.table.rows) {
            expect(row.length).toBe(p.table.headers.length);
          }
        }
      }
      if (passages.length >= 2) {
        const gQs = g.questionIds.map((id) => PART7_QUESTIONS.find((q) => q.id === id)!);
        expect(
          gQs.some((q) => q.trapType === 'cross-inference'),
          `multi-passage group ${g.id} must include cross-inference`,
        ).toBe(true);
      }
    }

    for (const q of PART7_QUESTIONS) {
      expect(q.vnExplanation.trim().length).toBeGreaterThan(20);
      expect(q.targetSeconds).toBe(55);
      assertFourUniqueChoices(q);
    }

    assertNoTripleRun(PART7_QUESTIONS.filter((q) => q.pool === 'drill').map((q) => q.answer), 'P7 drill');
    assertNoTripleRun(PART7_QUESTIONS.filter((q) => q.pool === 'mock').map((q) => q.answer), 'P7 mock');

    for (const key of ['A', 'B', 'C', 'D'] as ChoiceKey[]) {
      const count = PART7_QUESTIONS.filter((q) => q.answer === key).length;
      expect(count).toBeGreaterThanOrEqual(14);
      expect(count).toBeLessThanOrEqual(23);
    }
  });
});

describe('Unified Built-in Bank Registry (src/data/index.ts)', () => {
  it('combines all 319 unique questions and 62 groups with exact ETS 200 mock + 119 drill counts', () => {
    expect(ALL_BUILTIN_QUESTIONS).toHaveLength(319);
    expect(ALL_BUILTIN_GROUPS).toHaveLength(62);

    const uniqueIds = new Set(ALL_BUILTIN_QUESTIONS.map((q) => q.id));
    expect(uniqueIds.size).toBe(319);
    expect(Object.keys(QUESTION_BY_ID)).toHaveLength(319);

    const uniqueGroupIds = new Set(ALL_BUILTIN_GROUPS.map((g) => g.id));
    expect(uniqueGroupIds.size).toBe(62);
    expect(Object.keys(GROUP_BY_ID)).toHaveLength(62);

    const mockQuestions = ALL_BUILTIN_QUESTIONS.filter((q) => q.pool === 'mock');
    const drillQuestions = ALL_BUILTIN_QUESTIONS.filter((q) => q.pool === 'drill');
    expect(mockQuestions).toHaveLength(200);
    expect(drillQuestions).toHaveLength(119);

    expect(countByPart(mockQuestions)).toEqual({
      1: 6,
      2: 25,
      3: 39,
      4: 30,
      5: 30,
      6: 16,
      7: 54,
    });
    expect(countByPart(drillQuestions)).toEqual({
      1: 6,
      2: 15,
      3: 18,
      4: 15,
      5: 30,
      6: 16,
      7: 19,
    });
  });

  it('provides accurate O(1) lookup maps for every question and group', () => {
    for (const q of ALL_BUILTIN_QUESTIONS) {
      expect(QUESTION_BY_ID[q.id]).toBe(q);
    }
    for (const g of ALL_BUILTIN_GROUPS) {
      expect(GROUP_BY_ID[g.id]).toBe(g);
    }
  });
});

describe('ETS 2024-2026 SRS Deck (src/data/srsDeck.ts)', () => {
  it('contains at least 120 unique cards with >=60 paraphrase and >=60 collocation items', () => {
    expect(SRS_DECK.length).toBeGreaterThanOrEqual(120);
    const ids = new Set(SRS_DECK.map((c) => c.id));
    expect(ids.size).toBe(SRS_DECK.length);

    const fronts = new Set(SRS_DECK.map((c) => `${c.category}:${c.front.trim().toLowerCase()}`));
    expect(fronts.size).toBe(SRS_DECK.length);

    const paraphrases = SRS_DECK.filter((c) => c.category === 'paraphrase');
    const collocations = SRS_DECK.filter((c) => c.category === 'collocation');
    expect(paraphrases.length).toBeGreaterThanOrEqual(60);
    expect(collocations.length).toBeGreaterThanOrEqual(60);

    for (const card of SRS_DECK) {
      expect(card.front.trim().length).toBeGreaterThan(2);
      expect(card.back.trim().length).toBeGreaterThan(2);
      expect(card.vnMeaning.trim().length).toBeGreaterThan(2);
      expect(card.exampleEn.trim().length).toBeGreaterThan(10);
      expect(card.partFocus.length).toBeGreaterThanOrEqual(1);
      for (const p of card.partFocus) {
        expect(VALID_PARTS.has(p)).toBe(true);
      }
    }
  });
});

describe('8-Week / 56-Day Roadmap (src/data/roadmap.ts)', () => {
  it('has 56 sequential days across weeks 1-8 and phases 1-4 with required milestones', () => {
    expect(ROADMAP_DAYS).toHaveLength(56);
    expect(ROADMAP_DAYS.map((d) => d.day)).toEqual(Array.from({ length: 56 }, (_, i) => i + 1));

    for (const d of ROADMAP_DAYS) {
      expect(d.week).toBe(Math.ceil(d.day / 7));
      expect(d.phase).toBe(Math.ceil(d.week / 2));
      expect(d.phaseTitle.trim().length).toBeGreaterThan(5);
      expect(d.title.trim().length).toBeGreaterThan(5);
      expect(d.focusNote.trim().length).toBeGreaterThan(10);
      expect(d.estimatedMinutes).toBeGreaterThanOrEqual(20);
      expect(d.srsTarget).toBeGreaterThanOrEqual(10);
      expect(d.parts.length).toBeGreaterThanOrEqual(1);
      for (const p of d.parts) {
        expect(VALID_PARTS.has(p)).toBe(true);
      }
    }

    expect(ROADMAP_DAYS.find((d) => d.day === 28)?.sessionType).toBe('mini-50');
    expect(ROADMAP_DAYS.find((d) => d.day === 42)?.sessionType).toBe('mini-100');
    expect(ROADMAP_DAYS.find((d) => d.day === 49)?.sessionType).toBe('full-200');
    expect(ROADMAP_DAYS.find((d) => d.day === 56)?.sessionType).toBe('full-200');
  });
});
