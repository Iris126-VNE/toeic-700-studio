export type PartNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type Accent = 'US' | 'UK' | 'AU' | 'CA';

export type QuestionPool = 'mock' | 'drill' | 'custom';

export type ChoiceKey = 'A' | 'B' | 'C' | 'D';

export type TrapType =
  | 'active-vs-passive'
  | 'object-mismatch'
  | 'indirect-answer'
  | 'wh-trap'
  | 'word-repeat'
  | 'paraphrase'
  | 'graphic-link'
  | 'speaker-intent'
  | 'three-speaker'
  | 'collocation'
  | 'word-family'
  | 'grammar-tense'
  | 'connector-prep'
  | 'sentence-insertion'
  | 'cohesion'
  | 'chat-chain'
  | 'cross-inference'
  | 'not-exception'
  | 'detail-scan';

export type AudioTurn = {
  speaker: string;
  voice: string;
  accent: Accent;
  text: string;
  audioUrl?: string;
  evidenceFor?: string[];
};

export type GraphicSpec = {
  kind: 'table' | 'schedule' | 'chart' | 'map' | 'image';
  title: string;
  subtitle?: string;
  headers?: string[];
  rows?: string[][];
  items?: { label: string; value: string; note?: string }[];
  imageUrl?: string;
};

export type PassageItem = {
  id: string;
  docType: 'email' | 'chat' | 'notice' | 'article' | 'review' | 'invoice' | 'form' | 'memo';
  title: string;
  meta?: Record<string, string>;
  paragraphs?: string[];
  messages?: { sender: string; time: string; text: string }[];
  table?: { headers: string[]; rows: string[][] };
  imageUrl?: string;
};

export type Question = {
  id: string;
  part: PartNumber;
  pool: QuestionPool;
  groupId?: string;
  numberInGroup?: number;
  prompt: string;
  choices: { key: ChoiceKey; text: string }[];
  answer: ChoiceKey;
  trapType: TrapType;
  accent?: Accent;
  targetSeconds: number;
  vnExplanation: string;
  paraphrasePairs?: { source: string; target: string }[];
  collocations?: string[];
  imageUrl?: string;
  sceneDescription?: string;
  audioTurns?: AudioTurn[];
};

export type QuestionGroup = {
  id: string;
  part: 3 | 4 | 6 | 7;
  pool: QuestionPool;
  title: string;
  accent?: Accent;
  audioTurns?: AudioTurn[];
  graphic?: GraphicSpec;
  passages?: PassageItem[];
  questionIds: string[];
};

export type SrsCard = {
  id: string;
  category: 'paraphrase' | 'collocation';
  front: string;
  back: string;
  vnMeaning: string;
  exampleEn: string;
  partFocus: PartNumber[];
  trapTag?: TrapType;
};

export type SrsCardState = {
  cardId: string;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  dueDate: string;
  lastQuality?: 1 | 2 | 3 | 4;
};

export type SrsRating = 'again' | 'hard' | 'good' | 'easy';

export type AttemptAnswer = {
  questionId: string;
  part: PartNumber;
  trapType: TrapType;
  selected: ChoiceKey | null;
  correct: boolean;
  secondsSpent: number;
  source: 'builtin' | 'custom';
  packId?: string;
};

export type ExamFormat = 'study4' | 'iig-cbt';

export type AttemptMode =
  | 'daily-sprint'
  | 'part-drill'
  | 'mini-50'
  | 'mini-100'
  | 'full-200'
  | 'custom-exam'
  | 'mistake-drill';

export type AttemptRecord = {
  id: string;
  createdAt: string;
  mode: AttemptMode;
  title: string;
  source: 'builtin' | 'custom';
  packId?: string;
  durationSeconds: number;
  answers: AttemptAnswer[];
  scaledListening?: number;
  scaledReading?: number;
  scaledTotal?: number;
  catalogTestId?: string;
  examFormat?: ExamFormat;
};

export type MistakeEntry = {
  questionId: string;
  part: PartNumber;
  trapType: TrapType;
  source: 'builtin' | 'custom';
  packId?: string;
  wrongCount: number;
  consecutiveCorrect: number;
  mastered: boolean;
  lastSeenAt: string;
};

export type CustomPack = {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  questions: Question[];
  groups: QuestionGroup[];
  mediaFiles?: string[];
};

export type CustomPackSummary = {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  questionCount: number;
  mediaCount: number;
};

export type RoadmapDay = {
  day: number;
  week: number;
  phase: 1 | 2 | 3 | 4;
  phaseTitle: string;
  title: string;
  focusNote: string;
  estimatedMinutes: number;
  parts: PartNumber[];
  trapFocus?: TrapType[];
  srsTarget: number;
  sessionType: 'daily-sprint' | 'mini-50' | 'mini-100' | 'full-200' | 'mistake-review';
};

export type BuiltSession = {
  id: string;
  title: string;
  mode: AttemptMode;
  source: 'builtin' | 'custom';
  packId?: string;
  roadmapDay?: number;
  timeLimitSeconds: number | null;
  strictListening?: boolean;
  examFormat?: ExamFormat;
  listeningTimeLimitSeconds?: number | null;
  readingTimeLimitSeconds?: number | null;
  catalogTestId?: string;
  immediateFeedback: boolean;
  questions: Question[];
  groupsById: Record<string, QuestionGroup>;
};

export type CatalogTestSummary = {
  id: string;
  title: string;
  subtitle: string;
  category: 'full-test' | 'mini-test' | 'drill-set' | 'custom';
  tags: string[];
  durationMinutes: number;
  questionCount: number;
  partCounts: Record<PartNumber, number>;
  partTraps: Record<PartNumber, TrapType[]>;
  source: 'builtin' | 'custom';
  packId?: string;
  isMockPool?: boolean;
};

export type PartStat = {
  part: PartNumber;
  total: number;
  correct: number;
  accuracyPct: number;
  targetPct: number;
  avgSeconds: number;
};

export type TrapStat = {
  trapType: TrapType;
  total: number;
  correct: number;
  accuracyPct: number;
};

export type ScorePoint = {
  date: string;
  label: string;
  listening: number;
  reading: number;
  total: number;
  mode: AttemptMode;
};

export type ScoreSummary = {
  hasRealData: boolean;
  estimatedListening: number;
  estimatedReading: number;
  estimatedTotal: number;
  targetListening: number;
  targetReading: number;
  targetTotal: number;
  partStats: PartStat[];
  trapStats: TrapStat[];
  part5AvgSeconds: number | null;
  part7AvgSeconds: number | null;
  trajectory: ScorePoint[];
};

export type ScoreLever = {
  id: string;
  title: string;
  detail: string;
  part: PartNumber;
  trapType?: TrapType;
  currentPct: number | null;
  targetPct: number;
  estimatedGain: string;
};

export type UserState = {
  version: 1;
  theme: 'light' | 'dark';
  fontSize: 15 | 17 | 19;
  targetScore: 700;
  baselineScore: 550;
  completedRoadmapDays: number[];
  attempts: AttemptRecord[];
  mistakes: Record<string, MistakeEntry>;
  srs: Record<string, SrsCardState>;
  customSrsCards?: SrsCard[];
  deletedCustomSrsCardIds?: Record<string, string>;
  updatedAt: string;
};
