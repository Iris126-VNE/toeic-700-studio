import type { BuiltSession, ChoiceKey } from '../types/toeic';

export const DRAFT_STORAGE_PREFIX = 'toeic700_draft_v1';
export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type ExamDraftIigStage = 'briefing' | 'listening' | 'transition' | 'reading';

export type ExamDraft = {
  version: 1;
  savedAt: string;
  session: BuiltSession;
  screenIdx: number;
  iigStage: ExamDraftIigStage;
  answers: Record<string, ChoiceKey>;
  flagged: string[];
  remainingSeconds: number | null;
  elapsedSeconds: number;
  strictPlayedKeys: string[];
};

const VALID_STAGES = new Set<ExamDraftIigStage>([
  'briefing',
  'listening',
  'transition',
  'reading',
]);

const VALID_CHOICES = new Set<ChoiceKey>(['A', 'B', 'C', 'D']);

function getStorage(): Storage | null {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage
    ) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function getDraftStorageKey(uid?: string | null): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean ? `${DRAFT_STORAGE_PREFIX}_u_${clean}` : DRAFT_STORAGE_PREFIX;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function saveExamDraft(draft: ExamDraft, uid?: string | null): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(getDraftStorageKey(uid), JSON.stringify(draft));
  } catch {
    // Ignore storage quota or private-mode security errors cleanly.
  }
}

export function clearExamDraft(uid?: string | null): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(getDraftStorageKey(uid));
  } catch {
    // Ignore storage removal errors cleanly.
  }
}

export function loadExamDraft(uid?: string | null): ExamDraft | null {
  const storage = getStorage();
  if (!storage) return null;

  const key = getDraftStorageKey(uid);
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearExamDraft(uid);
    return null;
  }

  if (!isPlainObject(parsed) || parsed.version !== 1) {
    return null;
  }

  if (typeof parsed.savedAt !== 'string') {
    return null;
  }
  const savedMs = Date.parse(parsed.savedAt);
  if (Number.isNaN(savedMs)) {
    return null;
  }
  if (Date.now() - savedMs > DRAFT_MAX_AGE_MS) {
    clearExamDraft(uid);
    return null;
  }

  if (
    !isPlainObject(parsed.session) ||
    typeof parsed.session.id !== 'string' ||
    typeof parsed.session.title !== 'string' ||
    !Array.isArray(parsed.session.questions) ||
    parsed.session.questions.length === 0 ||
    !isPlainObject(parsed.session.groupsById)
  ) {
    return null;
  }

  const stage = parsed.iigStage;
  if (typeof stage !== 'string' || !VALID_STAGES.has(stage as ExamDraftIigStage)) {
    return null;
  }

  const answers: Record<string, ChoiceKey> = {};
  if (isPlainObject(parsed.answers)) {
    for (const [qId, val] of Object.entries(parsed.answers)) {
      if (typeof val === 'string' && VALID_CHOICES.has(val as ChoiceKey)) {
        answers[qId] = val as ChoiceKey;
      }
    }
  }

  const flagged = Array.isArray(parsed.flagged)
    ? parsed.flagged.filter((item): item is string => typeof item === 'string')
    : [];

  const strictPlayedKeys = Array.isArray(parsed.strictPlayedKeys)
    ? parsed.strictPlayedKeys.filter((item): item is string => typeof item === 'string')
    : [];

  const rawScreenIdx = typeof parsed.screenIdx === 'number' && Number.isFinite(parsed.screenIdx)
    ? Math.max(0, Math.floor(parsed.screenIdx))
    : 0;

  const rawElapsed =
    typeof parsed.elapsedSeconds === 'number' && Number.isFinite(parsed.elapsedSeconds)
      ? Math.max(0, Math.floor(parsed.elapsedSeconds))
      : 0;

  const rawRemaining =
    parsed.remainingSeconds === null
      ? null
      : typeof parsed.remainingSeconds === 'number' && Number.isFinite(parsed.remainingSeconds)
        ? Math.max(0, Math.floor(parsed.remainingSeconds))
        : null;

  return {
    version: 1,
    savedAt: parsed.savedAt,
    session: parsed.session as unknown as BuiltSession,
    screenIdx: rawScreenIdx,
    iigStage: stage as ExamDraftIigStage,
    answers,
    flagged,
    remainingSeconds: rawRemaining,
    elapsedSeconds: rawElapsed,
    strictPlayedKeys,
  };
}
