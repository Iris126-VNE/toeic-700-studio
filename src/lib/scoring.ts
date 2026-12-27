import {
  LISTENING_SCORE_TABLE,
  PART_TARGET_ACCURACY,
  READING_SCORE_TABLE,
} from '../data/scoreTable';
import type {
  AttemptRecord,
  MistakeEntry,
  PartNumber,
  PartStat,
  ScoreLever,
  ScorePoint,
  ScoreSummary,
  TrapStat,
  TrapType,
} from '../types/toeic';

const ALL_PARTS: readonly PartNumber[] = [1, 2, 3, 4, 5, 6, 7];

const PART_BLUEPRINT_WEIGHTS: Record<PartNumber, number> = {
  1: 6,
  2: 25,
  3: 39,
  4: 30,
  5: 30,
  6: 16,
  7: 54,
};

const BASELINE_LISTENING = 295;
const BASELINE_READING = 255;
const BASELINE_TOTAL = 550;
const TARGET_LISTENING = 385;
const TARGET_READING = 315;
const TARGET_TOTAL = 700;

const PART5_TARGET_SECONDS = 20;
const PART7_TARGET_SECONDS = 55;

const TRAP_LABELS_VI: Record<TrapType, string> = {
  'active-vs-passive': 'bẫy chủ động – bị động',
  'object-mismatch': 'lệch tân ngữ / danh từ trong tranh',
  'indirect-answer': 'câu trả lời gián tiếp',
  'wh-trap': 'bẫy từ để hỏi (WH)',
  'word-repeat': 'bẫy lặp từ / gần âm',
  paraphrase: 'diễn đạt tương đương (paraphrase)',
  'graphic-link': 'liên kết bảng biểu / hình vẽ',
  'speaker-intent': 'ý định / ngụ ý người nói',
  'three-speaker': 'hội thoại ba người',
  collocation: 'cụm từ cố định (collocation)',
  'word-family': 'từ loại (word family)',
  'grammar-tense': 'thì động từ / thể câu',
  'connector-prep': 'liên từ & giới từ',
  'sentence-insertion': 'chèn câu vào đoạn văn',
  cohesion: 'mạch lạc & đại từ quy chiếu',
  'chat-chain': 'chuỗi tin nhắn nhiều lượt',
  'cross-inference': 'suy luận chéo nhiều đoạn',
  'not-exception': 'câu hỏi phủ định (NOT / EXCEPT)',
  'detail-scan': 'quét chi tiết cụ thể',
};

function lookupScaledScore(
  table: readonly number[],
  rawCorrect: number,
  totalQuestions = 100,
): number {
  if (!Number.isFinite(rawCorrect) || !Number.isFinite(totalQuestions) || totalQuestions <= 0) {
    return table[0];
  }
  const clamped = Math.min(totalQuestions, Math.max(0, rawCorrect));
  const scaledIndex = Math.min(100, Math.max(0, Math.round((clamped / totalQuestions) * 100)));
  return table[scaledIndex];
}

export function rawToScaledListening(rawCorrect: number, totalQuestions = 100): number {
  return lookupScaledScore(LISTENING_SCORE_TABLE, rawCorrect, totalQuestions);
}

export function rawToScaledReading(rawCorrect: number, totalQuestions = 100): number {
  return lookupScaledScore(READING_SCORE_TABLE, rawCorrect, totalQuestions);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function safeSeconds(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function formatGainRange(lowRaw: number, highRaw: number): string {
  const low = Math.max(5, Math.round(lowRaw / 5) * 5);
  const high = Math.max(low + 5, Math.round(highRaw / 5) * 5);
  return `+${low} đến +${high} điểm`;
}

function buildEmptyPartStats(): PartStat[] {
  return ALL_PARTS.map((part) => ({
    part,
    total: 0,
    correct: 0,
    accuracyPct: 0,
    targetPct: PART_TARGET_ACCURACY[part],
    avgSeconds: 0,
  }));
}

export function computeScoreSummary(
  attempts: AttemptRecord[],
  sourceFilter: 'all' | 'builtin' | 'custom' = 'all',
): ScoreSummary {
  const filtered =
    sourceFilter === 'all' ? attempts : attempts.filter((a) => a.source === sourceFilter);

  const partAgg = new Map<PartNumber, { total: number; correct: number; sumSeconds: number }>();
  for (const part of ALL_PARTS) {
    partAgg.set(part, { total: 0, correct: 0, sumSeconds: 0 });
  }

  const trapAgg = new Map<TrapType, { total: number; correct: number }>();
  let totalAnswers = 0;

  for (const attempt of filtered) {
    for (const ans of attempt.answers) {
      totalAnswers += 1;
      const pEntry = partAgg.get(ans.part);
      if (pEntry) {
        pEntry.total += 1;
        if (ans.correct) {
          pEntry.correct += 1;
        }
        pEntry.sumSeconds += safeSeconds(ans.secondsSpent);
      }

      const tEntry = trapAgg.get(ans.trapType) ?? { total: 0, correct: 0 };
      tEntry.total += 1;
      if (ans.correct) {
        tEntry.correct += 1;
      }
      trapAgg.set(ans.trapType, tEntry);
    }
  }

  if (totalAnswers === 0) {
    return {
      hasRealData: false,
      estimatedListening: BASELINE_LISTENING,
      estimatedReading: BASELINE_READING,
      estimatedTotal: BASELINE_TOTAL,
      targetListening: TARGET_LISTENING,
      targetReading: TARGET_READING,
      targetTotal: TARGET_TOTAL,
      partStats: buildEmptyPartStats(),
      trapStats: [],
      part5AvgSeconds: null,
      part7AvgSeconds: null,
      trajectory: [],
    };
  }

  const partStats: PartStat[] = ALL_PARTS.map((part) => {
    const entry = partAgg.get(part)!;
    const accuracyPct = entry.total > 0 ? Math.round((entry.correct / entry.total) * 100) : 0;
    const avgSeconds = entry.total > 0 ? round1(entry.sumSeconds / entry.total) : 0;
    return {
      part,
      total: entry.total,
      correct: entry.correct,
      accuracyPct,
      targetPct: PART_TARGET_ACCURACY[part],
      avgSeconds,
    };
  });

  const trapStats: TrapStat[] = Array.from(trapAgg.entries())
    .map(([trapType, entry]) => ({
      trapType,
      total: entry.total,
      correct: entry.correct,
      accuracyPct: entry.total > 0 ? Math.round((entry.correct / entry.total) * 100) : 0,
    }))
    .sort((a, b) => a.accuracyPct - b.accuracyPct || b.total - a.total);

  // Blueprint-weighted section accuracy so full tests match exact raw/100 and drills remain fair.
  let listeningWeightSum = 0;
  let listeningWeightedCorrect = 0;
  let readingWeightSum = 0;
  let readingWeightedCorrect = 0;

  for (const ps of partStats) {
    if (ps.total === 0) {
      continue;
    }
    const weight = PART_BLUEPRINT_WEIGHTS[ps.part];
    const rate = ps.correct / ps.total;
    if (ps.part <= 4) {
      listeningWeightSum += weight;
      listeningWeightedCorrect += weight * rate;
    } else {
      readingWeightSum += weight;
      readingWeightedCorrect += weight * rate;
    }
  }

  const estimatedListening =
    listeningWeightSum > 0
      ? rawToScaledListening(listeningWeightedCorrect, listeningWeightSum)
      : BASELINE_LISTENING;
  const estimatedReading =
    readingWeightSum > 0
      ? rawToScaledReading(readingWeightedCorrect, readingWeightSum)
      : BASELINE_READING;

  const p5Stat = partStats.find((p) => p.part === 5)!;
  const p7Stat = partStats.find((p) => p.part === 7)!;

  const sortedAttempts = [...filtered].sort((a, b) => {
    const tA = Date.parse(a.createdAt);
    const tB = Date.parse(b.createdAt);
    if (Number.isNaN(tA) || Number.isNaN(tB)) {
      return a.createdAt.localeCompare(b.createdAt);
    }
    return tA - tB;
  });

  const trajectory: ScorePoint[] = [];
  for (const attempt of sortedAttempts) {
    if (
      attempt.answers.length === 0 &&
      attempt.scaledListening === undefined &&
      attempt.scaledReading === undefined
    ) {
      continue;
    }
    let lTotal = 0;
    let lCorrect = 0;
    let rTotal = 0;
    let rCorrect = 0;
    for (const ans of attempt.answers) {
      if (ans.part <= 4) {
        lTotal += 1;
        if (ans.correct) {
          lCorrect += 1;
        }
      } else {
        rTotal += 1;
        if (ans.correct) {
          rCorrect += 1;
        }
      }
    }

    const listening =
      attempt.scaledListening !== undefined
        ? attempt.scaledListening
        : lTotal > 0
          ? rawToScaledListening(lCorrect, lTotal)
          : BASELINE_LISTENING;
    const reading =
      attempt.scaledReading !== undefined
        ? attempt.scaledReading
        : rTotal > 0
          ? rawToScaledReading(rCorrect, rTotal)
          : BASELINE_READING;

    trajectory.push({
      date: attempt.createdAt,
      label: attempt.title,
      listening,
      reading,
      total: attempt.scaledTotal ?? listening + reading,
      mode: attempt.mode,
    });
  }

  return {
    hasRealData: true,
    estimatedListening,
    estimatedReading,
    estimatedTotal: estimatedListening + estimatedReading,
    targetListening: TARGET_LISTENING,
    targetReading: TARGET_READING,
    targetTotal: TARGET_TOTAL,
    partStats,
    trapStats,
    part5AvgSeconds: p5Stat.total > 0 ? p5Stat.avgSeconds : null,
    part7AvgSeconds: p7Stat.total > 0 ? p7Stat.avgSeconds : null,
    trajectory,
  };
}

const DEFAULT_LEVERS: readonly ScoreLever[] = [
  {
    id: 'default-p7',
    title: 'Tăng tốc đọc hiểu & suy luận chéo Part 7',
    detail:
      'Ưu tiên câu hỏi chi tiết và liên kết nhiều đoạn (email/chat/bảng biểu), giữ nhịp tối đa 55 giây/câu để đạt mục tiêu 65%.',
    part: 7,
    trapType: 'cross-inference',
    currentPct: null,
    targetPct: PART_TARGET_ACCURACY[7],
    estimatedGain: '+30 đến +45 điểm',
  },
  {
    id: 'default-p5',
    title: 'Chốt gọn từ loại & collocation Part 5',
    detail:
      'Xử lý nhanh câu hỏi ngữ pháp – từ loại trong ≤20 giây/câu để đạt ≥80% và dành thời gian cho Part 7.',
    part: 5,
    trapType: 'word-family',
    currentPct: null,
    targetPct: PART_TARGET_ACCURACY[5],
    estimatedGain: '+25 đến +40 điểm',
  },
  {
    id: 'default-p2',
    title: 'Phá bẫy trả lời gián tiếp ở Part 2',
    detail:
      'Nghe kỹ từ để hỏi WH đầu câu và cảnh giác đáp án lặp từ gần âm để nâng độ chính xác lên ≥76%.',
    part: 2,
    trapType: 'indirect-answer',
    currentPct: null,
    targetPct: PART_TARGET_ACCURACY[2],
    estimatedGain: '+20 đến +30 điểm',
  },
];

export function computeTopScoreLevers(
  attempts: AttemptRecord[],
  mistakes: Record<string, MistakeEntry>,
): ScoreLever[] {
  const summary = computeScoreSummary(attempts, 'all');
  const openMistakes = Object.values(mistakes).filter((m) => !m.mastered);

  const mistakesByPart = new Map<PartNumber, number>();
  const mistakesByPartTrap = new Map<string, { part: PartNumber; trapType: TrapType; count: number }>();

  for (const m of openMistakes) {
    mistakesByPart.set(m.part, (mistakesByPart.get(m.part) ?? 0) + m.wrongCount);
    const key = `${m.part}:${m.trapType}`;
    const prev = mistakesByPartTrap.get(key) ?? { part: m.part, trapType: m.trapType, count: 0 };
    prev.count += m.wrongCount;
    mistakesByPartTrap.set(key, prev);
  }

  // Pick the weakest observed trap per part from real attempts and open mistakes.
  const trapCountsByPart = new Map<PartNumber, Map<TrapType, { wrong: number; total: number }>>();
  for (const att of attempts) {
    for (const ans of att.answers) {
      let partMap = trapCountsByPart.get(ans.part);
      if (!partMap) {
        partMap = new Map();
        trapCountsByPart.set(ans.part, partMap);
      }
      const stat = partMap.get(ans.trapType) ?? { wrong: 0, total: 0 };
      stat.total += 1;
      if (!ans.correct) {
        stat.wrong += 1;
      }
      partMap.set(ans.trapType, stat);
    }
  }

  const weakestTrapForPart = (part: PartNumber): TrapType | undefined => {
    let bestTrap: TrapType | undefined;
    let bestScore = 0;

    const partTraps = trapCountsByPart.get(part);
    if (partTraps) {
      for (const [trap, stat] of partTraps.entries()) {
        const mistakeBoost = mistakesByPartTrap.get(`${part}:${trap}`)?.count ?? 0;
        const score = stat.wrong * 2 + mistakeBoost;
        if (score > bestScore) {
          bestScore = score;
          bestTrap = trap;
        }
      }
    }

    if (!bestTrap) {
      for (const entry of mistakesByPartTrap.values()) {
        if (entry.part === part && entry.count > bestScore) {
          bestScore = entry.count;
          bestTrap = entry.trapType;
        }
      }
    }
    return bestTrap;
  };

  interface RankedLever {
    impact: number;
    lever: ScoreLever;
  }

  const candidates: RankedLever[] = [];

  for (const ps of summary.partStats) {
    const mistakeWeight = mistakesByPart.get(ps.part) ?? 0;
    const hasData = ps.total > 0 || mistakeWeight > 0;
    if (!hasData) {
      continue;
    }

    const gap = ps.total > 0 ? Math.max(0, ps.targetPct - ps.accuracyPct) : 15;
    const isSlowP5 = ps.part === 5 && ps.total > 0 && ps.avgSeconds > PART5_TARGET_SECONDS;
    const isSlowP7 = ps.part === 7 && ps.total > 0 && ps.avgSeconds > PART7_TARGET_SECONDS;

    if (gap <= 0 && mistakeWeight === 0 && !isSlowP5 && !isSlowP7) {
      continue;
    }

    const weight = PART_BLUEPRINT_WEIGHTS[ps.part];
    const paceBonus = isSlowP5 ? 18 : isSlowP7 ? 24 : 0;
    const impact = gap * (weight / 10) + mistakeWeight * 8 + paceBonus;
    const estLow = Math.max(5, (gap * weight) / 22 + mistakeWeight * 2);
    const estHigh = estLow + Math.max(10, weight / 3.5);
    const trapType = weakestTrapForPart(ps.part);
    const trapLabel = trapType ? TRAP_LABELS_VI[trapType] : undefined;

    let title = `Cải thiện Part ${ps.part}`;
    let detail: string;

    if (isSlowP7) {
      title = `Tối ưu tốc độ & độ chính xác Part 7`;
      detail = `Tốc độ hiện tại ${ps.avgSeconds}s/câu (mục tiêu ≤55s/câu), đúng ${ps.accuracyPct}%/${ps.targetPct}%.${
        trapLabel ? ` Tập trung xử lý ${trapLabel}.` : ''
      }`;
    } else if (isSlowP5) {
      title = `Rút ngắn thời gian làm Part 5`;
      detail = `Tốc độ hiện tại ${ps.avgSeconds}s/câu (mục tiêu ≤20s/câu), đúng ${ps.accuracyPct}%/${ps.targetPct}%.${
        trapLabel ? ` Ôn kỹ dạng ${trapLabel}.` : ''
      }`;
    } else if (ps.total > 0) {
      title = trapLabel
        ? `Gỡ bẫy ${trapLabel} ở Part ${ps.part}`
        : `Nâng điểm Part ${ps.part} lên ${ps.targetPct}%`;
      detail = `Độ chính xác hiện tại ${ps.accuracyPct}% (mục tiêu ${ps.targetPct}%, còn thiếu ${gap}%).${
        mistakeWeight > 0 ? ` Có ${mistakeWeight} lượt sai chưa thành thạo trong sổ lỗi.` : ''
      }`;
    } else {
      title = `Ôn lại sổ lỗi Part ${ps.part}`;
      detail = `Đang có ${mistakeWeight} lượt sai chưa khắc phục ở Part ${ps.part}${
        trapLabel ? ` (chủ yếu ${trapLabel})` : ''
      }. Mục tiêu đạt ${ps.targetPct}%.`;
    }

    candidates.push({
      impact,
      lever: {
        id: `lever-p${ps.part}`,
        title,
        detail,
        part: ps.part,
        trapType,
        currentPct: ps.total > 0 ? ps.accuracyPct : null,
        targetPct: ps.targetPct,
        estimatedGain: formatGainRange(estLow, estHigh),
      },
    });
  }

  candidates.sort((a, b) => b.impact - a.impact);

  const selected: ScoreLever[] = [];
  const usedParts = new Set<PartNumber>();

  for (const c of candidates) {
    if (selected.length >= 3) {
      break;
    }
    if (!usedParts.has(c.lever.part)) {
      selected.push(c.lever);
      usedParts.add(c.lever.part);
    }
  }

  for (const fallback of DEFAULT_LEVERS) {
    if (selected.length >= 3) {
      break;
    }
    if (!usedParts.has(fallback.part)) {
      selected.push(fallback);
      usedParts.add(fallback.part);
    }
  }

  return selected.slice(0, 3);
}
