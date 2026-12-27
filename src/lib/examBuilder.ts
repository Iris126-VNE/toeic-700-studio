import {
  ALL_BUILTIN_GROUPS,
  ALL_BUILTIN_QUESTIONS,
  GROUP_BY_ID,
  QUESTION_BY_ID,
} from '../data';
import { ROADMAP_DAYS } from '../data/roadmap';
import type {
  Accent,
  AttemptMode,
  BuiltSession,
  CatalogTestSummary,
  CustomPack,
  ExamFormat,
  MistakeEntry,
  PartNumber,
  Question,
  QuestionGroup,
  TrapType,
} from '../types/toeic';

const ALL_PARTS: PartNumber[] = [1, 2, 3, 4, 5, 6, 7];
const GROUPED_PARTS = new Set<PartNumber>([3, 4, 6, 7]);
const MIN_SPRINT_QUESTIONS = 12;
const TARGET_SPRINT_QUESTIONS = 15;
const MAX_SPRINT_QUESTIONS = 18;

const ETS_FULL_CATALOG_ID = 'ets-2026-full-01';
const DRILL_BANK_CATALOG_ID = 'drill-bank-7parts';
const MINI_100_CATALOG_ID = 'mini-test-100';
const MINI_50_CATALOG_ID = 'mini-test-50';
const CUSTOM_CATALOG_PREFIX = 'custom:';

let sessionSeq = 0;

function nextSessionId(prefix: string): string {
  sessionSeq += 1;
  return `${prefix}-${Date.now()}-${sessionSeq}`;
}

function isGroupedPart(part: PartNumber): boolean {
  return GROUPED_PARTS.has(part);
}

function selectEvenly<T>(items: T[], count: number): T[] {
  if (count <= 0) return [];
  if (count >= items.length) return [...items];
  const result: T[] = [];
  for (let i = 0; i < count; i += 1) {
    const idx = Math.floor((i * items.length) / count);
    result.push(items[idx]);
  }
  return result;
}

function resolveGroupQuestions(
  group: QuestionGroup,
  qById: Record<string, Question>,
): Question[] {
  const result: Question[] = [];
  for (const qid of group.questionIds) {
    const q = qById[qid];
    if (q) result.push(q);
  }
  return result;
}

function matchesAccentQuestion(q: Question, accent: Accent): boolean {
  if (q.accent === accent) return true;
  return (q.audioTurns ?? []).some((t) => t.accent === accent);
}

function matchesAccentGroup(
  group: QuestionGroup,
  questions: Question[],
  accent: Accent,
): boolean {
  if (group.accent === accent) return true;
  if ((group.audioTurns ?? []).some((t) => t.accent === accent)) return true;
  return questions.some((q) => matchesAccentQuestion(q, accent));
}

type SessionUnit = {
  part: PartNumber;
  key: string;
  group?: QuestionGroup;
  questions: Question[];
};

function assembleSession(
  meta: Omit<BuiltSession, 'questions' | 'groupsById'>,
  units: SessionUnit[],
): BuiltSession {
  const sortedUnits = units
    .map((unit, index) => ({ unit, index }))
    .sort((a, b) => a.unit.part - b.unit.part || a.index - b.index)
    .map((entry) => entry.unit);

  const questions: Question[] = [];
  const groupsById: Record<string, QuestionGroup> = {};
  const seenQuestionIds = new Set<string>();

  for (const unit of sortedUnits) {
    const addedForUnit: Question[] = [];
    for (const q of unit.questions) {
      if (seenQuestionIds.has(q.id)) continue;
      seenQuestionIds.add(q.id);
      addedForUnit.push(q);
      questions.push(q);
    }
    if (unit.group && addedForUnit.length > 0) {
      groupsById[unit.group.id] = unit.group;
    }
  }

  return {
    ...meta,
    questions,
    groupsById,
  };
}

function buildBuiltinPartUnits(
  part: PartNumber,
  poolFilter: (pool: Question['pool']) => boolean,
): SessionUnit[] {
  if (isGroupedPart(part)) {
    return ALL_BUILTIN_GROUPS.filter((g) => g.part === part && poolFilter(g.pool)).map((group) => ({
      part,
      key: `builtin:${group.id}`,
      group,
      questions: resolveGroupQuestions(group, QUESTION_BY_ID),
    }));
  }

  return ALL_BUILTIN_QUESTIONS.filter((q) => q.part === part && poolFilter(q.pool)).map((q) => ({
    part,
    key: `builtin:${q.id}`,
    questions: [q],
  }));
}

function deterministicHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function computePartCounts(questions: Question[]): Record<PartNumber, number> {
  const counts: Record<PartNumber, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
  for (const q of questions) {
    counts[q.part] += 1;
  }
  return counts;
}

function computePartTraps(questions: Question[]): Record<PartNumber, TrapType[]> {
  const sets: Record<PartNumber, Set<TrapType>> = {
    1: new Set(),
    2: new Set(),
    3: new Set(),
    4: new Set(),
    5: new Set(),
    6: new Set(),
    7: new Set(),
  };
  for (const q of questions) {
    sets[q.part].add(q.trapType);
  }
  return {
    1: Array.from(sets[1]),
    2: Array.from(sets[2]),
    3: Array.from(sets[3]),
    4: Array.from(sets[4]),
    5: Array.from(sets[5]),
    6: Array.from(sets[6]),
    7: Array.from(sets[7]),
  };
}

function computeSplitTimers(
  questions: Question[],
  totalTimeSeconds: number,
): { listeningTimeLimitSeconds: number | null; readingTimeLimitSeconds: number | null } {
  const listeningCount = questions.filter((q) => q.part <= 4).length;
  const readingCount = questions.length - listeningCount;
  if (listeningCount === 0 || readingCount === 0 || questions.length === 0) {
    return { listeningTimeLimitSeconds: null, readingTimeLimitSeconds: null };
  }
  const listeningTimeLimitSeconds = Math.max(
    60,
    Math.min(
      totalTimeSeconds - 60,
      Math.round((totalTimeSeconds * listeningCount) / questions.length),
    ),
  );
  const readingTimeLimitSeconds = totalTimeSeconds - listeningTimeLimitSeconds;
  return { listeningTimeLimitSeconds, readingTimeLimitSeconds };
}

function collectFullMockUnits(): SessionUnit[] {
  const units: SessionUnit[] = [];
  for (const part of ALL_PARTS) {
    units.push(...buildBuiltinPartUnits(part, (pool) => pool === 'mock'));
  }
  return units;
}

function collectDrillBankUnits(): SessionUnit[] {
  const units: SessionUnit[] = [];
  for (const part of ALL_PARTS) {
    units.push(...buildBuiltinPartUnits(part, (pool) => pool === 'drill'));
  }
  return units;
}

function collectMiniTestUnits(size: 50 | 100): SessionUnit[] {
  const isDrill = (pool: Question['pool']) => pool === 'drill';

  const p1Drill = ALL_BUILTIN_QUESTIONS.filter((q) => q.part === 1 && isDrill(q.pool));
  const p2Drill = ALL_BUILTIN_QUESTIONS.filter((q) => q.part === 2 && isDrill(q.pool));
  const p3Groups = ALL_BUILTIN_GROUPS.filter((g) => g.part === 3 && isDrill(g.pool));
  const p4Groups = ALL_BUILTIN_GROUPS.filter((g) => g.part === 4 && isDrill(g.pool));
  const p5Drill = ALL_BUILTIN_QUESTIONS.filter((q) => q.part === 5 && isDrill(q.pool));
  const p6Groups = ALL_BUILTIN_GROUPS.filter((g) => g.part === 6 && isDrill(g.pool));
  const p7Groups = ALL_BUILTIN_GROUPS.filter((g) => g.part === 7 && isDrill(g.pool));

  const units: SessionUnit[] = [];
  const pushSingles = (items: Question[]) => {
    for (const q of items) {
      units.push({ part: q.part, key: `builtin:${q.id}`, questions: [q] });
    }
  };
  const pushGroups = (groups: QuestionGroup[]) => {
    for (const group of groups) {
      units.push({
        part: group.part,
        key: `builtin:${group.id}`,
        group,
        questions: resolveGroupQuestions(group, QUESTION_BY_ID),
      });
    }
  };

  if (size === 50) {
    // Listening = 25 (P1:3 + P2:7 + P3:9 [3 sets] + P4:6 [2 sets])
    pushSingles(selectEvenly(p1Drill, 3));
    pushSingles(selectEvenly(p2Drill, 7));
    pushGroups(p3Groups.slice(0, 3));
    pushGroups(p4Groups.slice(0, 2));

    // Reading = 25 (P5:12 + P6:4 [1 set] + P7:9 [3 single-passage sets])
    pushSingles(selectEvenly(p5Drill, 12));
    pushGroups(p6Groups.slice(0, 1));
    const singleP7Groups = p7Groups.filter((g) => (g.passages?.length ?? 1) === 1);
    const selectedP7: QuestionGroup[] = [];
    let p7Count = 0;
    for (const group of singleP7Groups) {
      if (p7Count + group.questionIds.length <= 9) {
        selectedP7.push(group);
        p7Count += group.questionIds.length;
      }
      if (p7Count === 9) break;
    }
    pushGroups(selectedP7);
    return units;
  }

  // size === 100: Listening = 50 (P1:5 + P2:12 + P3:18 [6 sets] + P4:15 [5 sets])
  pushSingles(selectEvenly(p1Drill, 5));
  pushSingles(selectEvenly(p2Drill, 12));
  pushGroups(p3Groups.slice(0, 6));
  pushGroups(p4Groups.slice(0, 5));

  // Reading = 50 (P5:15 + P6:16 [4 sets] + P7:19 [all 5 drill sets])
  pushSingles(selectEvenly(p5Drill, 15));
  pushGroups(p6Groups.slice(0, 4));
  pushGroups(p7Groups);
  return units;
}

function collectCustomPackUnits(pack: CustomPack): SessionUnit[] {
  const qById: Record<string, Question> = Object.fromEntries(pack.questions.map((q) => [q.id, q]));
  const gById: Record<string, QuestionGroup> = Object.fromEntries(pack.groups.map((g) => [g.id, g]));

  const units: SessionUnit[] = [];
  const consumedGroups = new Set<string>();

  for (const q of pack.questions) {
    if (q.groupId && gById[q.groupId]) {
      if (consumedGroups.has(q.groupId)) continue;
      consumedGroups.add(q.groupId);
      const group = gById[q.groupId];
      const members = resolveGroupQuestions(group, qById);
      const completeMembers =
        members.length > 0
          ? members
          : pack.questions.filter((pq) => pq.groupId === group.id);
      units.push({
        part: group.part,
        key: `custom:${pack.id}:${group.id}`,
        group,
        questions: completeMembers,
      });
    } else {
      units.push({
        part: q.part,
        key: `custom:${pack.id}:${q.id}`,
        questions: [q],
      });
    }
  }

  return units;
}

function resolveCatalogSource(
  catalogTestId: string,
  customPacks: CustomPack[],
): {
  title: string;
  source: 'builtin' | 'custom';
  packId?: string;
  units: SessionUnit[];
} {
  switch (catalogTestId) {
    case ETS_FULL_CATALOG_ID:
      return {
        title: 'ETS Trend 2024–2026 — Full Test 01',
        source: 'builtin',
        units: collectFullMockUnits(),
      };
    case DRILL_BANK_CATALOG_ID:
      return {
        title: 'Bộ Luyện Chuyên Sâu 7 Part (Kho Drill)',
        source: 'builtin',
        units: collectDrillBankUnits(),
      };
    case MINI_100_CATALOG_ID:
      return {
        title: 'Mini-Test 100 Câu — Kiểm Tra Sức Bền',
        source: 'builtin',
        units: collectMiniTestUnits(100),
      };
    case MINI_50_CATALOG_ID:
      return {
        title: 'Mini-Test 50 Câu — Đánh Giá Nhanh',
        source: 'builtin',
        units: collectMiniTestUnits(50),
      };
    default: {
      if (catalogTestId.startsWith(CUSTOM_CATALOG_PREFIX)) {
        const packId = catalogTestId.slice(CUSTOM_CATALOG_PREFIX.length);
        const pack = customPacks.find((p) => p.id === packId);
        if (!pack) {
          throw new Error(`Không tìm thấy bộ đề custom: ${packId}`);
        }
        return {
          title: pack.name,
          source: 'custom',
          packId: pack.id,
          units: collectCustomPackUnits(pack),
        };
      }
      throw new Error(`Không tìm thấy đề thi trong thư viện: ${catalogTestId}`);
    }
  }
}

export function buildFullMockExam(options?: {
  strictListening?: boolean;
  examFormat?: ExamFormat;
}): BuiltSession {
  const units = collectFullMockUnits();
  const examFormat: ExamFormat =
    options?.examFormat ?? (options?.strictListening === false ? 'study4' : 'iig-cbt');
  const isIigCbt = examFormat === 'iig-cbt';
  const strictListening = options?.strictListening ?? (options?.examFormat === 'iig-cbt');

  return assembleSession(
    {
      id: nextSessionId('full-200'),
      title: 'Thi thử Full Mock 200 câu (ETS 2024–2026)',
      mode: 'full-200',
      source: 'builtin',
      catalogTestId: ETS_FULL_CATALOG_ID,
      examFormat,
      timeLimitSeconds: 7200,
      listeningTimeLimitSeconds: isIigCbt ? 2700 : null,
      readingTimeLimitSeconds: isIigCbt ? 4500 : null,
      strictListening,
      immediateFeedback: false,
    },
    units,
  );
}

export function buildMiniTest(
  size: 50 | 100,
  options?: { strictListening?: boolean; examFormat?: ExamFormat },
): BuiltSession {
  const units = collectMiniTestUnits(size);
  const examFormat: ExamFormat = options?.examFormat ?? 'study4';
  const isIigCbt = examFormat === 'iig-cbt';
  const strictListening = options?.strictListening ?? isIigCbt;

  if (size === 50) {
    return assembleSession(
      {
        id: nextSessionId('mini-50'),
        title: 'Mini-Test 50 câu (25L + 25R)',
        mode: 'mini-50',
        source: 'builtin',
        catalogTestId: MINI_50_CATALOG_ID,
        examFormat,
        timeLimitSeconds: 1800,
        listeningTimeLimitSeconds: isIigCbt ? 900 : null,
        readingTimeLimitSeconds: isIigCbt ? 900 : null,
        strictListening,
        immediateFeedback: false,
      },
      units,
    );
  }

  return assembleSession(
    {
      id: nextSessionId('mini-100'),
      title: 'Mini-Test 100 câu (50L + 50R)',
      mode: 'mini-100',
      source: 'builtin',
      catalogTestId: MINI_100_CATALOG_ID,
      examFormat,
      timeLimitSeconds: 3600,
      listeningTimeLimitSeconds: isIigCbt ? 1800 : null,
      readingTimeLimitSeconds: isIigCbt ? 1800 : null,
      strictListening,
      immediateFeedback: false,
    },
    units,
  );
}

export function getCatalogTests(customPacks: CustomPack[]): CatalogTestSummary[] {
  const fullQuestions = collectFullMockUnits().flatMap((u) => u.questions);
  const drillQuestions = collectDrillBankUnits().flatMap((u) => u.questions);
  const mini100Questions = collectMiniTestUnits(100).flatMap((u) => u.questions);
  const mini50Questions = collectMiniTestUnits(50).flatMap((u) => u.questions);

  const builtins: CatalogTestSummary[] = [
    {
      id: ETS_FULL_CATALOG_ID,
      title: 'ETS Trend 2024–2026 — Full Test 01',
      subtitle: 'Kho đề Mock cô lập — mô phỏng chuẩn IIG CBT 200 câu (45 phút Nghe + 75 phút Đọc).',
      category: 'full-test',
      tags: ['#TOEIC', '#ETS2026', '#IIG_CBT'],
      durationMinutes: 120,
      questionCount: fullQuestions.length,
      partCounts: computePartCounts(fullQuestions),
      partTraps: computePartTraps(fullQuestions),
      source: 'builtin',
      isMockPool: true,
    },
    {
      id: DRILL_BANK_CATALOG_ID,
      title: 'Bộ Luyện Chuyên Sâu 7 Part (Kho Drill)',
      subtitle: 'Kho câu luyện tập tách biệt hoàn toàn khỏi đề Mock, hỗ trợ chọn nhiều Part và lọc dạng bẫy.',
      category: 'drill-set',
      tags: ['#TOEIC', '#LuyenTungPart', '#KhongLoMock'],
      durationMinutes: 70,
      questionCount: drillQuestions.length,
      partCounts: computePartCounts(drillQuestions),
      partTraps: computePartTraps(drillQuestions),
      source: 'builtin',
      isMockPool: false,
    },
    {
      id: MINI_100_CATALOG_ID,
      title: 'Mini-Test 100 Câu — Kiểm Tra Sức Bền',
      subtitle: 'Cấu trúc cân bằng 50 Listening + 50 Reading từ kho Drill để kiểm tra phong độ 60 phút.',
      category: 'mini-test',
      tags: ['#TOEIC', '#MiniTest', '#50L50R'],
      durationMinutes: 60,
      questionCount: mini100Questions.length,
      partCounts: computePartCounts(mini100Questions),
      partTraps: computePartTraps(mini100Questions),
      source: 'builtin',
      isMockPool: false,
    },
    {
      id: MINI_50_CATALOG_ID,
      title: 'Mini-Test 50 Câu — Đánh Giá Nhanh',
      subtitle: 'Bài kiểm tra ngắn 25 Listening + 25 Reading từ kho Drill để rà soát nhanh trong 30 phút.',
      category: 'mini-test',
      tags: ['#TOEIC', '#MiniTest', '#30Phut'],
      durationMinutes: 30,
      questionCount: mini50Questions.length,
      partCounts: computePartCounts(mini50Questions),
      partTraps: computePartTraps(mini50Questions),
      source: 'builtin',
      isMockPool: false,
    },
  ];

  const customs: CatalogTestSummary[] = customPacks.map((pack) => ({
    id: `${CUSTOM_CATALOG_PREFIX}${pack.id}`,
    title: pack.name,
    subtitle: pack.description?.trim() || 'Bộ đề tự nhập từ máy (Custom Pack).',
    category: 'custom',
    tags: ['#CustomPack', `#${pack.questions.length}Cau`],
    durationMinutes:
      pack.questions.length === 200
        ? 120
        : Math.max(5, Math.round((pack.questions.length * 36) / 60)),
    questionCount: pack.questions.length,
    partCounts: computePartCounts(pack.questions),
    partTraps: computePartTraps(pack.questions),
    source: 'custom',
    packId: pack.id,
    isMockPool: false,
  }));

  return [...builtins, ...customs];
}

export function buildCatalogPracticeSession(opts: {
  catalogTestId: string;
  selectedParts: PartNumber[];
  timeLimitMinutes: number | null;
  immediateFeedback: boolean;
  customPacks?: CustomPack[];
  trapType?: TrapType | 'all';
}): BuiltSession {
  const {
    catalogTestId,
    selectedParts,
    timeLimitMinutes,
    immediateFeedback,
    customPacks = [],
    trapType = 'all',
  } = opts;

  const resolved = resolveCatalogSource(catalogTestId, customPacks);
  const uniqueParts = Array.from(new Set<PartNumber>(selectedParts)).sort((a, b) => a - b);
  const selectedPartSet = new Set<PartNumber>(uniqueParts);

  const filteredUnits = resolved.units.filter((unit) => {
    if (!selectedPartSet.has(unit.part)) return false;
    if (trapType !== 'all' && !unit.questions.some((q) => q.trapType === trapType)) return false;
    return true;
  });

  const timeLimitSeconds =
    timeLimitMinutes !== null && Number.isFinite(timeLimitMinutes) && timeLimitMinutes > 0
      ? Math.round(timeLimitMinutes * 60)
      : null;

  const titleParts = [resolved.title];
  if (uniqueParts.length > 0) titleParts.push(`Part ${uniqueParts.join(', ')}`);
  if (trapType !== 'all') titleParts.push(trapType);

  return assembleSession(
    {
      id: nextSessionId(`catalog-practice-${catalogTestId}`),
      title: titleParts.join(' • '),
      mode: 'part-drill',
      source: resolved.source,
      packId: resolved.packId,
      catalogTestId,
      examFormat: 'study4',
      strictListening: false,
      listeningTimeLimitSeconds: null,
      readingTimeLimitSeconds: null,
      timeLimitSeconds,
      immediateFeedback,
    },
    filteredUnits,
  );
}

export function buildCatalogFullExam(opts: {
  catalogTestId: string;
  examFormat: ExamFormat;
  customPacks?: CustomPack[];
}): BuiltSession {
  const { catalogTestId, examFormat, customPacks = [] } = opts;

  switch (catalogTestId) {
    case ETS_FULL_CATALOG_ID:
      return buildFullMockExam({ examFormat });
    case MINI_50_CATALOG_ID:
      return buildMiniTest(50, { examFormat });
    case MINI_100_CATALOG_ID:
      return buildMiniTest(100, { examFormat });
    case DRILL_BANK_CATALOG_ID: {
      const units = collectDrillBankUnits();
      const isIigCbt = examFormat === 'iig-cbt';
      return assembleSession(
        {
          id: nextSessionId('drill-bank-full'),
          title: 'Bộ Luyện Chuyên Sâu 7 Part (Kho Drill)',
          mode: 'custom-exam',
          source: 'builtin',
          catalogTestId: DRILL_BANK_CATALOG_ID,
          examFormat,
          timeLimitSeconds: 4200,
          listeningTimeLimitSeconds: isIigCbt ? 1920 : null,
          readingTimeLimitSeconds: isIigCbt ? 2280 : null,
          strictListening: isIigCbt,
          immediateFeedback: false,
        },
        units,
      );
    }
    default: {
      if (catalogTestId.startsWith(CUSTOM_CATALOG_PREFIX)) {
        const packId = catalogTestId.slice(CUSTOM_CATALOG_PREFIX.length);
        const pack = customPacks.find((p) => p.id === packId);
        if (!pack) {
          throw new Error(`Không tìm thấy bộ đề custom: ${packId}`);
        }
        return buildCustomPackExam(pack, { examFormat });
      }
      throw new Error(`Không tìm thấy đề thi trong thư viện: ${catalogTestId}`);
    }
  }
}

export function buildPartDrill(opts: {
  part: PartNumber;
  trapType?: TrapType | 'all';
  accent?: Accent | 'all';
  includeMock?: boolean;
  customPack?: CustomPack;
  immediateFeedback?: boolean;
  limit?: number;
}): BuiltSession {
  const {
    part,
    trapType = 'all',
    accent = 'all',
    includeMock = false,
    customPack,
    immediateFeedback = true,
    limit,
  } = opts;

  const sourceQuestions = customPack ? customPack.questions : ALL_BUILTIN_QUESTIONS;
  const sourceGroups = customPack ? customPack.groups : ALL_BUILTIN_GROUPS;
  const qById: Record<string, Question> = Object.fromEntries(
    sourceQuestions.map((q) => [q.id, q]),
  );
  const gById: Record<string, QuestionGroup> = Object.fromEntries(
    sourceGroups.map((g) => [g.id, g]),
  );

  const allowPool = (pool: Question['pool']): boolean => {
    if (customPack) return true;
    return includeMock ? pool === 'drill' || pool === 'mock' : pool === 'drill';
  };

  const units: SessionUnit[] = [];
  const consumedGroups = new Set<string>();

  for (const q of sourceQuestions) {
    if (q.part !== part || !allowPool(q.pool)) continue;

    if (q.groupId && gById[q.groupId]) {
      if (consumedGroups.has(q.groupId)) continue;
      consumedGroups.add(q.groupId);
      const group = gById[q.groupId];
      if (!customPack && !allowPool(group.pool)) continue;
      const members = resolveGroupQuestions(group, qById);
      if (members.length === 0) continue;
      if (accent !== 'all' && !matchesAccentGroup(group, members, accent)) continue;
      if (trapType !== 'all' && !members.some((m) => m.trapType === trapType)) continue;
      units.push({ part, key: `${group.id}`, group, questions: members });
    } else {
      if (accent !== 'all' && !matchesAccentQuestion(q, accent)) continue;
      if (trapType !== 'all' && q.trapType !== trapType) continue;
      units.push({ part, key: q.id, questions: [q] });
    }
  }

  let finalUnits = units;
  if (typeof limit === 'number' && Number.isFinite(limit) && limit > 0) {
    const targetLimit = Math.floor(limit);
    const capped: SessionUnit[] = [];
    let total = 0;
    for (const unit of units) {
      if (capped.length === 0 || total + unit.questions.length <= targetLimit) {
        capped.push(unit);
        total += unit.questions.length;
      }
      if (total >= targetLimit) break;
    }
    finalUnits = capped;
  }

  const labelParts = [`Luyện Part ${part}`];
  if (customPack) labelParts.push(`(${customPack.name})`);
  if (trapType !== 'all') labelParts.push(`• ${trapType}`);
  if (accent !== 'all') labelParts.push(`• ${accent}`);

  return assembleSession(
    {
      id: nextSessionId(`part-${part}`),
      title: labelParts.join(' '),
      mode: 'part-drill',
      source: customPack ? 'custom' : 'builtin',
      packId: customPack?.id,
      timeLimitSeconds: null,
      immediateFeedback,
    },
    finalUnits,
  );
}

export function buildDailySprint(
  dayNumber: number,
  mistakes: Record<string, MistakeEntry>,
): BuiltSession {
  const normalizedDay = Math.min(56, Math.max(1, Math.round(dayNumber)));
  const day = ROADMAP_DAYS.find((d) => d.day === normalizedDay) ?? ROADMAP_DAYS[0];

  if (day.sessionType === 'mini-50') {
    const mini = buildMiniTest(50);
    return {
      ...mini,
      title: `Ngày ${day.day}: ${day.title}`,
      roadmapDay: day.day,
    };
  }

  if (day.sessionType === 'mini-100') {
    const mini = buildMiniTest(100);
    return {
      ...mini,
      title: `Ngày ${day.day}: ${day.title}`,
      roadmapDay: day.day,
    };
  }

  if (day.sessionType === 'full-200') {
    const full = buildFullMockExam();
    return {
      ...full,
      title: `Ngày ${day.day}: ${day.title}`,
      roadmapDay: day.day,
    };
  }

  const trapFocusSet = new Set<TrapType>(day.trapFocus ?? []);
  const candidatesByPart = new Map<
    PartNumber,
    { unit: SessionUnit; score: number; hasMistake: boolean }[]
  >();

  for (const part of day.parts) {
    const rawUnits = buildBuiltinPartUnits(part, (pool) => pool === 'drill');
    const scored = rawUnits.map((unit) => {
      let mistakeWeight = 0;
      let hasMistake = false;
      let trapMatches = 0;

      for (const q of unit.questions) {
        const mistake = mistakes[q.id];
        if (mistake && !mistake.mastered && q.pool === 'drill') {
          hasMistake = true;
          mistakeWeight += 1000 + mistake.wrongCount * 10;
        }
        if (trapFocusSet.has(q.trapType)) {
          trapMatches += 1;
        }
      }

      const tieBreaker = (deterministicHash(`${day.day}:${unit.key}`) % 97) / 100;
      const score = mistakeWeight + trapMatches * 100 + tieBreaker;
      return { unit, score, hasMistake };
    });

    scored.sort((a, b) => b.score - a.score);
    candidatesByPart.set(part, scored);
  }

  const selectedUnits: SessionUnit[] = [];
  const selectedKeys = new Set<string>();
  let totalQuestions = 0;

  const tryAdd = (unit: SessionUnit, allowOverflowIfEmpty = false): boolean => {
    if (selectedKeys.has(unit.key)) return false;
    const nextTotal = totalQuestions + unit.questions.length;
    if (nextTotal > MAX_SPRINT_QUESTIONS && !(allowOverflowIfEmpty && selectedUnits.length === 0)) {
      return false;
    }
    selectedKeys.add(unit.key);
    selectedUnits.push(unit);
    totalQuestions = nextTotal;
    return true;
  };

  // Pass 1: Cover each requested part with its top-scoring unit (prioritizes unresolved mistakes).
  for (const part of day.parts) {
    const list = candidatesByPart.get(part) ?? [];
    for (const candidate of list) {
      if (tryAdd(candidate.unit, true)) break;
    }
  }

  // Pass 2: Pull remaining highest-scoring units across all requested parts to reach 12-18 questions.
  const remainingPool = Array.from(candidatesByPart.values())
    .flat()
    .filter((c) => !selectedKeys.has(c.unit.key))
    .sort((a, b) => {
      if (a.hasMistake !== b.hasMistake) return a.hasMistake ? -1 : 1;
      return b.score - a.score;
    });

  for (const candidate of remainingPool) {
    if (totalQuestions >= TARGET_SPRINT_QUESTIONS && totalQuestions >= MIN_SPRINT_QUESTIONS) {
      break;
    }
    tryAdd(candidate.unit);
  }

  // Pass 3: If greedy fit left fewer than 12 questions, keep trying smaller units that fit <= 18.
  if (totalQuestions < MIN_SPRINT_QUESTIONS) {
    const bySize = remainingPool
      .filter((c) => !selectedKeys.has(c.unit.key))
      .sort((a, b) => b.unit.questions.length - a.unit.questions.length || b.score - a.score);
    for (const candidate of bySize) {
      if (totalQuestions >= MIN_SPRINT_QUESTIONS) break;
      tryAdd(candidate.unit);
    }
  }

  const mode: AttemptMode =
    day.sessionType === 'mistake-review' ? 'mistake-drill' : 'daily-sprint';

  return assembleSession(
    {
      id: nextSessionId(`day-${day.day}`),
      title: `Ngày ${day.day}: ${day.title}`,
      mode,
      source: 'builtin',
      roadmapDay: day.day,
      timeLimitSeconds: null,
      immediateFeedback: true,
    },
    selectedUnits,
  );
}

export function buildCustomPackExam(
  pack: CustomPack,
  options?: { strictListening?: boolean; examFormat?: ExamFormat },
): BuiltSession {
  const units = collectCustomPackUnits(pack);
  const timeLimitSeconds =
    pack.questions.length === 200
      ? 7200
      : Math.max(300, Math.round(pack.questions.length * 36));
  const examFormat: ExamFormat = options?.examFormat ?? 'study4';
  const isIigCbt = examFormat === 'iig-cbt';
  const strictListening = options?.strictListening ?? isIigCbt;

  const session = assembleSession(
    {
      id: nextSessionId(`custom-${pack.id}`),
      title: pack.name,
      mode: 'custom-exam',
      source: 'custom',
      packId: pack.id,
      catalogTestId: `${CUSTOM_CATALOG_PREFIX}${pack.id}`,
      examFormat,
      timeLimitSeconds,
      strictListening,
      immediateFeedback: false,
    },
    units,
  );

  if (isIigCbt) {
    const split = computeSplitTimers(session.questions, timeLimitSeconds);
    return {
      ...session,
      ...split,
    };
  }

  return {
    ...session,
    listeningTimeLimitSeconds: null,
    readingTimeLimitSeconds: null,
  };
}

export function buildMistakeDrill(
  mistakes: Record<string, MistakeEntry>,
  customPacks: CustomPack[],
  filterPart: PartNumber | 'all' = 'all',
): BuiltSession {
  const packById = new Map<string, CustomPack>(customPacks.map((p) => [p.id, p]));
  const entries = Object.values(mistakes)
    .filter((entry) => !entry.mastered && (filterPart === 'all' || entry.part === filterPart))
    .sort((a, b) => a.part - b.part || b.wrongCount - a.wrongCount);

  const units: SessionUnit[] = [];
  const addedKeys = new Set<string>();
  const sourcesSeen = new Set<string>();

  for (const entry of entries) {
    if (entry.source === 'custom' || entry.packId) {
      const candidatePacks = entry.packId
        ? packById.has(entry.packId)
          ? [packById.get(entry.packId)!]
          : []
        : customPacks;

      let foundPack: CustomPack | undefined;
      let foundQuestion: Question | undefined;
      for (const pack of candidatePacks) {
        const match = pack.questions.find((q) => q.id === entry.questionId);
        if (match) {
          foundPack = pack;
          foundQuestion = match;
          break;
        }
      }
      if (!foundPack || !foundQuestion) continue;

      sourcesSeen.add(`custom:${foundPack.id}`);
      const qById = Object.fromEntries(foundPack.questions.map((q) => [q.id, q]));
      const group = foundQuestion.groupId
        ? foundPack.groups.find((g) => g.id === foundQuestion.groupId)
        : undefined;

      if (group) {
        const key = `custom:${foundPack.id}:${group.id}`;
        if (addedKeys.has(key)) continue;
        addedKeys.add(key);
        const members = resolveGroupQuestions(group, qById);
        units.push({
          part: group.part,
          key,
          group,
          questions: members.length > 0 ? members : [foundQuestion],
        });
      } else {
        const key = `custom:${foundPack.id}:${foundQuestion.id}`;
        if (addedKeys.has(key)) continue;
        addedKeys.add(key);
        units.push({
          part: foundQuestion.part,
          key,
          questions: [foundQuestion],
        });
      }
      continue;
    }

    const q = QUESTION_BY_ID[entry.questionId];
    if (!q) continue;
    sourcesSeen.add('builtin');

    const group = q.groupId ? GROUP_BY_ID[q.groupId] : undefined;
    if (group) {
      const key = `builtin:${group.id}`;
      if (addedKeys.has(key)) continue;
      addedKeys.add(key);
      const members = resolveGroupQuestions(group, QUESTION_BY_ID);
      units.push({
        part: group.part,
        key,
        group,
        questions: members.length > 0 ? members : [q],
      });
    } else {
      const key = `builtin:${q.id}`;
      if (addedKeys.has(key)) continue;
      addedKeys.add(key);
      units.push({
        part: q.part,
        key,
        questions: [q],
      });
    }
  }

  const singleCustomSource =
    sourcesSeen.size === 1 && Array.from(sourcesSeen)[0].startsWith('custom:')
      ? Array.from(sourcesSeen)[0].slice('custom:'.length)
      : undefined;

  return assembleSession(
    {
      id: nextSessionId('mistake-drill'),
      title:
        filterPart === 'all'
          ? 'Ôn sổ lỗi (Tất cả Part)'
          : `Ôn sổ lỗi (Part ${filterPart})`,
      mode: 'mistake-drill',
      source: singleCustomSource ? 'custom' : 'builtin',
      packId: singleCustomSource,
      timeLimitSeconds: null,
      immediateFeedback: true,
    },
    units,
  );
}
