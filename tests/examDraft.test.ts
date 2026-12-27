import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DRAFT_MAX_AGE_MS,
  clearExamDraft,
  getDraftStorageKey,
  loadExamDraft,
  saveExamDraft,
  type ExamDraft,
} from '../src/lib/examDraft';
import type { BuiltSession } from '../src/types/toeic';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function makeSession(id = 'sess-1'): BuiltSession {
  return {
    id,
    title: 'ETS 2026 Full Test 01',
    mode: 'full-200',
    source: 'builtin',
    examFormat: 'iig-cbt',
    timeLimitSeconds: 7200,
    listeningTimeLimitSeconds: 2700,
    readingTimeLimitSeconds: 4500,
    strictListening: true,
    immediateFeedback: false,
    questions: [
      {
        id: 'p5_01',
        part: 5,
        pool: 'mock',
        prompt: 'The report must be submitted ___ Friday.',
        choices: [
          { key: 'A', text: 'by' },
          { key: 'B', text: 'until' },
          { key: 'C', text: 'during' },
          { key: 'D', text: 'since' },
        ],
        answer: 'A',
        trapType: 'connector-prep',
        targetSeconds: 20,
        vnExplanation: 'Dùng "by" trước mốc thời gian hạn chót.',
      },
    ],
    groupsById: {},
  };
}

function makeDraft(overrides: Partial<ExamDraft> = {}): ExamDraft {
  return {
    version: 1,
    savedAt: new Date('2026-12-27T10:00:00.000Z').toISOString(),
    session: makeSession(),
    screenIdx: 0,
    iigStage: 'reading',
    answers: { p5_01: 'A' },
    flagged: ['p5_01'],
    remainingSeconds: 4380,
    elapsedSeconds: 120,
    strictPlayedKeys: ['sess-1:p1_m01'],
    ...overrides,
  };
}

describe('examDraft', () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memoryStorage);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-27T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('builds strictly isolated storage keys for Guest, Account A, and Account B', () => {
    expect(getDraftStorageKey()).toBe('toeic700_draft_v1');
    expect(getDraftStorageKey(null)).toBe('toeic700_draft_v1');
    expect(getDraftStorageKey('')).toBe('toeic700_draft_v1');
    expect(getDraftStorageKey('uid-alice')).toBe('toeic700_draft_v1_u_uid-alice');
    expect(getDraftStorageKey('uid-bob')).toBe('toeic700_draft_v1_u_uid-bob');
    expect(getDraftStorageKey('uid-alice')).not.toBe(getDraftStorageKey('uid-bob'));
  });

  it('saves, loads, and clears drafts with strict per-UID isolation', () => {
    const guestDraft = makeDraft({ session: makeSession('guest-s'), answers: {} });
    const aliceDraft = makeDraft({
      session: makeSession('alice-s'),
      answers: { p5_01: 'B' },
      remainingSeconds: 3200,
    });
    const bobDraft = makeDraft({
      session: makeSession('bob-s'),
      answers: { p5_01: 'C' },
      flagged: [],
    });

    saveExamDraft(guestDraft, null);
    saveExamDraft(aliceDraft, 'uid-alice');
    saveExamDraft(bobDraft, 'uid-bob');

    expect(loadExamDraft(null)?.session.id).toBe('guest-s');
    expect(loadExamDraft('uid-alice')?.session.id).toBe('alice-s');
    expect(loadExamDraft('uid-alice')?.answers).toEqual({ p5_01: 'B' });
    expect(loadExamDraft('uid-bob')?.session.id).toBe('bob-s');
    expect(loadExamDraft('uid-bob')?.answers).toEqual({ p5_01: 'C' });

    clearExamDraft('uid-alice');
    expect(loadExamDraft('uid-alice')).toBeNull();
    expect(loadExamDraft(null)?.session.id).toBe('guest-s');
    expect(loadExamDraft('uid-bob')?.session.id).toBe('bob-s');
  });

  it('rejects and removes drafts older than 7 days while keeping fresh drafts', () => {
    const nowMs = Date.now();
    const expired = makeDraft({
      savedAt: new Date(nowMs - DRAFT_MAX_AGE_MS - 1000).toISOString(),
    });
    saveExamDraft(expired, 'uid-expired');
    expect(loadExamDraft('uid-expired')).toBeNull();
    expect(memoryStorage.getItem(getDraftStorageKey('uid-expired'))).toBeNull();

    const fresh = makeDraft({
      savedAt: new Date(nowMs - DRAFT_MAX_AGE_MS + 60_000).toISOString(),
    });
    saveExamDraft(fresh, 'uid-fresh');
    expect(loadExamDraft('uid-fresh')?.session.id).toBe('sess-1');
  });

  it('handles corrupt JSON and malformed draft structures safely without throwing', () => {
    const key = getDraftStorageKey('uid-corrupt');
    memoryStorage.setItem(key, '{not valid json');
    expect(loadExamDraft('uid-corrupt')).toBeNull();

    memoryStorage.setItem(key, JSON.stringify({ version: 2, savedAt: new Date().toISOString() }));
    expect(loadExamDraft('uid-corrupt')).toBeNull();

    memoryStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        savedAt: 'not-a-date',
        session: { id: 'x', questions: [] },
      }),
    );
    expect(loadExamDraft('uid-corrupt')).toBeNull();

    memoryStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        savedAt: new Date().toISOString(),
        session: makeSession(),
        screenIdx: 0,
        iigStage: 'invalid-stage',
        answers: {},
        flagged: [],
        remainingSeconds: null,
        elapsedSeconds: 0,
        strictPlayedKeys: [],
      }),
    );
    expect(loadExamDraft('uid-corrupt')).toBeNull();
  });

  it('rejects drafts with zero questions and sanitizes optional arrays/fields', () => {
    const emptySession = { ...makeSession(), questions: [] };
    saveExamDraft(makeDraft({ session: emptySession }), 'uid-empty');
    expect(loadExamDraft('uid-empty')).toBeNull();

    const valid = makeDraft({
      screenIdx: 99,
      elapsedSeconds: -5,
      answers: { p5_01: 'D', p5_bad: 'Z' as unknown as 'A' },
    });
    saveExamDraft(valid, 'uid-clean');
    const loaded = loadExamDraft('uid-clean');
    expect(loaded).not.toBeNull();
    expect(loaded?.elapsedSeconds).toBe(0);
    expect(loaded?.answers).toEqual({ p5_01: 'D' });
  });
});
