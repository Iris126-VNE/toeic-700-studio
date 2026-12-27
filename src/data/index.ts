import type { Question, QuestionGroup } from '../types/toeic';
import { PART1_QUESTIONS } from './part1';
import { PART2_QUESTIONS } from './part2';
import { PART3_GROUPS, PART3_QUESTIONS } from './part3';
import { PART4_GROUPS, PART4_QUESTIONS } from './part4';
import { PART5_QUESTIONS } from './part5';
import { PART6_GROUPS, PART6_QUESTIONS } from './part6';
import { PART7_GROUPS, PART7_QUESTIONS } from './part7';

export const ALL_BUILTIN_QUESTIONS: Question[] = [
  ...PART1_QUESTIONS,
  ...PART2_QUESTIONS,
  ...PART3_QUESTIONS,
  ...PART4_QUESTIONS,
  ...PART5_QUESTIONS,
  ...PART6_QUESTIONS,
  ...PART7_QUESTIONS,
];

export const ALL_BUILTIN_GROUPS: QuestionGroup[] = [
  ...PART3_GROUPS,
  ...PART4_GROUPS,
  ...PART6_GROUPS,
  ...PART7_GROUPS,
];

export const QUESTION_BY_ID: Record<string, Question> = Object.fromEntries(
  ALL_BUILTIN_QUESTIONS.map((q) => [q.id, q]),
);

export const GROUP_BY_ID: Record<string, QuestionGroup> = Object.fromEntries(
  ALL_BUILTIN_GROUPS.map((g) => [g.id, g]),
);

export {
  PART1_QUESTIONS,
  PART2_QUESTIONS,
  PART3_GROUPS,
  PART3_QUESTIONS,
  PART4_GROUPS,
  PART4_QUESTIONS,
  PART5_QUESTIONS,
  PART6_GROUPS,
  PART6_QUESTIONS,
  PART7_GROUPS,
  PART7_QUESTIONS,
};
export { SRS_DECK } from './srsDeck';
export { ROADMAP_DAYS } from './roadmap';
