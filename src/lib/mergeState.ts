import type {
  AttemptRecord,
  MistakeEntry,
  PartNumber,
  SrsCard,
  SrsCardState,
  UserState,
} from '../types/toeic';

function normalizeCustomSrsCards(raw: unknown): SrsCard[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: SrsCard[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Partial<SrsCard>;
    if (
      typeof obj.id !== 'string' ||
      !obj.id.trim() ||
      (obj.category !== 'paraphrase' && obj.category !== 'collocation') ||
      typeof obj.front !== 'string' ||
      !obj.front.trim() ||
      typeof obj.back !== 'string' ||
      typeof obj.vnMeaning !== 'string' ||
      typeof obj.exampleEn !== 'string'
    ) {
      continue;
    }
    const id = obj.id.trim();
    if (seen.has(id)) continue;
    seen.add(id);
    const partFocus = Array.isArray(obj.partFocus)
      ? obj.partFocus.filter(
          (p): p is PartNumber => typeof p === 'number' && Number.isInteger(p) && p >= 1 && p <= 7,
        )
      : [];
    result.push({
      id,
      category: obj.category,
      front: obj.front.trim(),
      back: obj.back.trim(),
      vnMeaning: obj.vnMeaning.trim(),
      exampleEn: obj.exampleEn.trim(),
      partFocus: partFocus.length > 0 ? partFocus : [5, 7],
      ...(obj.trapTag ? { trapTag: obj.trapTag } : {}),
    });
  }
  return result;
}

function normalizeTombstones(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [id, ts] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof id === 'string' && id.trim() && typeof ts === 'string' && ts.trim()) {
      result[id.trim()] = ts.trim();
    }
  }
  return result;
}

export function createDefaultUserState(): UserState {
  return {
    version: 1,
    theme: 'light',
    fontSize: 17,
    targetScore: 700,
    baselineScore: 550,
    completedRoadmapDays: [],
    attempts: [],
    mistakes: {},
    srs: {},
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeUserState(raw: unknown): UserState {
  const fallback = createDefaultUserState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }
  const obj = raw as Partial<UserState>;
  const fontSize: 15 | 17 | 19 =
    obj.fontSize === 15 || obj.fontSize === 17 || obj.fontSize === 19
      ? obj.fontSize
      : fallback.fontSize;

  const customSrsCards = normalizeCustomSrsCards(obj.customSrsCards);
  const deletedCustomSrsCardIds = normalizeTombstones(obj.deletedCustomSrsCardIds);

  return {
    version: 1,
    theme: obj.theme === 'dark' ? 'dark' : 'light',
    fontSize,
    targetScore: 700,
    baselineScore: typeof obj.baselineScore === 'number' ? obj.baselineScore : 550,
    completedRoadmapDays: Array.isArray(obj.completedRoadmapDays)
      ? obj.completedRoadmapDays.filter((d): d is number => typeof d === 'number')
      : [],
    attempts: Array.isArray(obj.attempts) ? obj.attempts : [],
    mistakes:
      obj.mistakes && typeof obj.mistakes === 'object' && !Array.isArray(obj.mistakes)
        ? obj.mistakes
        : {},
    srs:
      obj.srs && typeof obj.srs === 'object' && !Array.isArray(obj.srs)
        ? obj.srs
        : {},
    ...(customSrsCards.length > 0 ? { customSrsCards } : {}),
    ...(Object.keys(deletedCustomSrsCardIds).length > 0 ? { deletedCustomSrsCardIds } : {}),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : fallback.updatedAt,
  };
}

function compareIso(a: string, b: string): number {
  const msA = Date.parse(a);
  const msB = Date.parse(b);
  if (!Number.isNaN(msA) && !Number.isNaN(msB)) {
    return msA - msB;
  }
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function pickAttempt(existing: AttemptRecord, candidate: AttemptRecord): AttemptRecord {
  const existingLen = Array.isArray(existing.answers) ? existing.answers.length : 0;
  const candidateLen = Array.isArray(candidate.answers) ? candidate.answers.length : 0;
  if (candidateLen !== existingLen) {
    return candidateLen > existingLen ? candidate : existing;
  }
  return compareIso(candidate.createdAt, existing.createdAt) > 0 ? candidate : existing;
}

function isMistakeMastered(entry: MistakeEntry): boolean {
  return entry.mastered || entry.consecutiveCorrect >= 2;
}

function pickMistake(local: MistakeEntry, remote: MistakeEntry): MistakeEntry {
  const timeCmp = compareIso(remote.lastSeenAt, local.lastSeenAt);
  if (timeCmp !== 0) {
    return timeCmp > 0 ? remote : local;
  }
  if (remote.wrongCount !== local.wrongCount) {
    return remote.wrongCount > local.wrongCount ? remote : local;
  }
  const remoteMastered = isMistakeMastered(remote);
  const localMastered = isMistakeMastered(local);
  if (remoteMastered !== localMastered) {
    return remoteMastered ? remote : local;
  }
  if (remote.consecutiveCorrect !== local.consecutiveCorrect) {
    return remote.consecutiveCorrect > local.consecutiveCorrect ? remote : local;
  }
  return local;
}

function pickSrs(local: SrsCardState, remote: SrsCardState): SrsCardState {
  const dueCmp = compareIso(remote.dueDate, local.dueDate);
  if (dueCmp !== 0) {
    return dueCmp > 0 ? remote : local;
  }
  if (remote.repetitions !== local.repetitions) {
    return remote.repetitions > local.repetitions ? remote : local;
  }
  if (remote.intervalDays !== local.intervalDays) {
    return remote.intervalDays > local.intervalDays ? remote : local;
  }
  return local;
}

/**
 * Lossless deterministic merge between local and remote UserState snapshots so
 * concurrent study on PC and phone never drops completed days, attempts, mistakes, or SRS cards.
 */
export function mergeUserStates(localInput: UserState, remoteInput: UserState): UserState {
  const local = normalizeUserState(localInput);
  const remote = normalizeUserState(remoteInput);

  const completedRoadmapDays = Array.from(
    new Set(
      [...local.completedRoadmapDays, ...remote.completedRoadmapDays].filter((d) =>
        Number.isFinite(d),
      ),
    ),
  ).sort((a, b) => a - b);

  const attemptMap = new Map<string, AttemptRecord>();
  for (const att of local.attempts) {
    if (!att || typeof att.id !== 'string') continue;
    const prev = attemptMap.get(att.id);
    attemptMap.set(att.id, prev ? pickAttempt(prev, att) : att);
  }
  for (const att of remote.attempts) {
    if (!att || typeof att.id !== 'string') continue;
    const prev = attemptMap.get(att.id);
    attemptMap.set(att.id, prev ? pickAttempt(prev, att) : att);
  }
  const attempts = Array.from(attemptMap.values()).sort((a, b) => {
    const cmp = compareIso(a.createdAt, b.createdAt);
    if (cmp !== 0) return cmp;
    return a.id.localeCompare(b.id);
  });

  const mistakes: Record<string, MistakeEntry> = {};
  const mistakeKeys = new Set([
    ...Object.keys(local.mistakes),
    ...Object.keys(remote.mistakes),
  ]);
  for (const key of mistakeKeys) {
    const l = local.mistakes[key];
    const r = remote.mistakes[key];
    if (l && r) {
      mistakes[key] = pickMistake(l, r);
    } else if (l) {
      mistakes[key] = l;
    } else if (r) {
      mistakes[key] = r;
    }
  }

  const srs: Record<string, SrsCardState> = {};
  const srsKeys = new Set([...Object.keys(local.srs), ...Object.keys(remote.srs)]);
  for (const key of srsKeys) {
    const l = local.srs[key];
    const r = remote.srs[key];
    if (l && r) {
      srs[key] = pickSrs(l, r);
    } else if (l) {
      srs[key] = l;
    } else if (r) {
      srs[key] = r;
    }
  }

  const remoteIsNewer = compareIso(remote.updatedAt, local.updatedAt) > 0;
  const prefSource = remoteIsNewer ? remote : local;

  // Merge deletion tombstones (max ISO timestamp per ID) so deleted custom cards never resurrect on sync.
  const deletedCustomSrsCardIds: Record<string, string> = {};
  const localTombstones = local.deletedCustomSrsCardIds ?? {};
  const remoteTombstones = remote.deletedCustomSrsCardIds ?? {};
  const tombstoneKeys = new Set([
    ...Object.keys(localTombstones),
    ...Object.keys(remoteTombstones),
  ]);
  for (const id of tombstoneKeys) {
    const l = localTombstones[id];
    const r = remoteTombstones[id];
    if (l && r) {
      deletedCustomSrsCardIds[id] = compareIso(r, l) > 0 ? r : l;
    } else if (l) {
      deletedCustomSrsCardIds[id] = l;
    } else if (r) {
      deletedCustomSrsCardIds[id] = r;
    }
  }

  // Union custom personal flashcards by id; newer snapshot wins on conflicting metadata; exclude tombstoned IDs.
  const customCardMap = new Map<string, SrsCard>();
  for (const card of local.customSrsCards ?? []) {
    if (deletedCustomSrsCardIds[card.id]) continue;
    customCardMap.set(card.id, card);
  }
  for (const card of remote.customSrsCards ?? []) {
    if (deletedCustomSrsCardIds[card.id]) continue;
    const existing = customCardMap.get(card.id);
    if (!existing || remoteIsNewer) {
      customCardMap.set(card.id, card);
    }
  }
  const mergedCustomCards = Array.from(customCardMap.values());

  return {
    version: 1,
    theme: prefSource.theme,
    fontSize: prefSource.fontSize,
    targetScore: prefSource.targetScore,
    baselineScore: prefSource.baselineScore,
    completedRoadmapDays,
    attempts,
    mistakes,
    srs,
    ...(mergedCustomCards.length > 0 ? { customSrsCards: mergedCustomCards } : {}),
    ...(Object.keys(deletedCustomSrsCardIds).length > 0 ? { deletedCustomSrsCardIds } : {}),
    updatedAt: prefSource.updatedAt,
  };
}
