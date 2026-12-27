import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOUD_CONFIG_KEY,
  GIST_DESCRIPTION,
  GIST_FILENAME,
  buildPairingLink,
  clearCloudConfig,
  connectGitHubSync,
  consumePairingHash,
  loadCloudConfig,
  parsePairingHash,
  pullCloudState,
  pushCloudState,
  saveCloudConfig,
  type CloudSyncConfig,
} from '../src/lib/cloudSync';
import { mergeUserStates } from '../src/lib/mergeState';
import type { AttemptRecord, SrsCard, UserState } from '../src/types/toeic';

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

function makeState(overrides: Partial<UserState> = {}): UserState {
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
    updatedAt: '2026-12-20T08:00:00.000Z',
    ...overrides,
  };
}

function makeAttempt(id: string, createdAt: string, answerCount = 1): AttemptRecord {
  return {
    id,
    createdAt,
    mode: 'daily-sprint',
    title: `Attempt ${id}`,
    source: 'builtin',
    durationSeconds: 120,
    answers: Array.from({ length: answerCount }, (_, i) => ({
      questionId: `q-${id}-${i}`,
      part: 5 as const,
      trapType: 'word-family' as const,
      selected: 'A' as const,
      correct: true,
      secondsSpent: 20,
      source: 'builtin' as const,
    })),
  };
}

describe('mergeUserStates', () => {
  it('unions completedRoadmapDays and attempts from PC and phone without dropping either', () => {
    const pc = makeState({
      completedRoadmapDays: [1, 3, 2],
      attempts: [
        makeAttempt('att-pc', '2026-12-21T09:00:00.000Z', 2),
        makeAttempt('att-shared', '2026-12-20T10:00:00.000Z', 1),
      ],
      updatedAt: '2026-12-21T09:05:00.000Z',
    });
    const phone = makeState({
      completedRoadmapDays: [2, 4, 5],
      attempts: [
        makeAttempt('att-phone', '2026-12-22T07:30:00.000Z', 3),
        makeAttempt('att-shared', '2026-12-20T10:05:00.000Z', 4),
      ],
      updatedAt: '2026-12-22T07:35:00.000Z',
    });

    const merged = mergeUserStates(pc, phone);
    expect(merged.completedRoadmapDays).toEqual([1, 2, 3, 4, 5]);
    expect(merged.attempts.map((a) => a.id)).toEqual(['att-shared', 'att-pc', 'att-phone']);
    expect(merged.attempts[0].answers).toHaveLength(4);
    expect(merged.updatedAt).toBe('2026-12-22T07:35:00.000Z');
  });

  it('picks newer mistakes and srs entries per key with deterministic tie-breakers', () => {
    const local = makeState({
      mistakes: {
        q1: {
          questionId: 'q1',
          part: 5,
          trapType: 'word-family',
          source: 'builtin',
          wrongCount: 2,
          consecutiveCorrect: 0,
          mastered: false,
          lastSeenAt: '2026-12-20T08:00:00.000Z',
        },
        q2: {
          questionId: 'q2',
          part: 6,
          trapType: 'cohesion',
          source: 'builtin',
          wrongCount: 3,
          consecutiveCorrect: 2,
          mastered: true,
          lastSeenAt: '2026-12-21T10:00:00.000Z',
        },
        qLocalOnly: {
          questionId: 'qLocalOnly',
          part: 2,
          trapType: 'wh-trap',
          source: 'builtin',
          wrongCount: 1,
          consecutiveCorrect: 0,
          mastered: false,
          lastSeenAt: '2026-12-19T10:00:00.000Z',
        },
      },
      srs: {
        c1: {
          cardId: 'c1',
          repetitions: 2,
          intervalDays: 4,
          easeFactor: 2.5,
          dueDate: '2026-12-25T00:00:00.000Z',
        },
        c2: {
          cardId: 'c2',
          repetitions: 3,
          intervalDays: 10,
          easeFactor: 2.6,
          dueDate: '2026-12-28T00:00:00.000Z',
        },
      },
    });

    const remote = makeState({
      mistakes: {
        q1: {
          questionId: 'q1',
          part: 5,
          trapType: 'word-family',
          source: 'builtin',
          wrongCount: 2,
          consecutiveCorrect: 2,
          mastered: true,
          lastSeenAt: '2026-12-22T08:00:00.000Z',
        },
        q2: {
          questionId: 'q2',
          part: 6,
          trapType: 'cohesion',
          source: 'builtin',
          wrongCount: 3,
          consecutiveCorrect: 0,
          mastered: false,
          lastSeenAt: '2026-12-21T10:00:00.000Z',
        },
        qRemoteOnly: {
          questionId: 'qRemoteOnly',
          part: 7,
          trapType: 'detail-scan',
          source: 'builtin',
          wrongCount: 1,
          consecutiveCorrect: 0,
          mastered: false,
          lastSeenAt: '2026-12-22T09:00:00.000Z',
        },
      },
      srs: {
        c1: {
          cardId: 'c1',
          repetitions: 3,
          intervalDays: 9,
          easeFactor: 2.6,
          dueDate: '2026-12-30T00:00:00.000Z',
        },
        c2: {
          cardId: 'c2',
          repetitions: 4,
          intervalDays: 12,
          easeFactor: 2.6,
          dueDate: '2026-12-28T00:00:00.000Z',
        },
        cRemoteOnly: {
          cardId: 'cRemoteOnly',
          repetitions: 1,
          intervalDays: 1,
          easeFactor: 2.5,
          dueDate: '2026-12-23T00:00:00.000Z',
        },
      },
    });

    const merged = mergeUserStates(local, remote);
    expect(merged.mistakes.q1.mastered).toBe(true);
    expect(merged.mistakes.q2.mastered).toBe(true);
    expect(merged.mistakes.qLocalOnly).toBeDefined();
    expect(merged.mistakes.qRemoteOnly).toBeDefined();
    expect(merged.srs.c1.dueDate).toBe('2026-12-30T00:00:00.000Z');
    expect(merged.srs.c2.repetitions).toBe(4);
    expect(merged.srs.cRemoteOnly).toBeDefined();
  });

  it('picks theme and fontSize preferences from whichever snapshot has the newer updatedAt', () => {
    const older = makeState({
      theme: 'light',
      fontSize: 15,
      updatedAt: '2026-12-20T08:00:00.000Z',
    });
    const newer = makeState({
      theme: 'dark',
      fontSize: 19,
      updatedAt: '2026-12-22T08:00:00.000Z',
    });

    const merged = mergeUserStates(older, newer);
    expect(merged.theme).toBe('dark');
    expect(merged.fontSize).toBe(19);

    const tied = mergeUserStates(
      makeState({ theme: 'dark', fontSize: 15, updatedAt: '2026-12-22T08:00:00.000Z' }),
      makeState({ theme: 'light', fontSize: 19, updatedAt: '2026-12-22T08:00:00.000Z' }),
    );
    expect(tied.theme).toBe('dark');
    expect(tied.fontSize).toBe(15);
  });

  it('unions customSrsCards across devices without duplicates', () => {
    const cardA: SrsCard = {
      id: 'custom_1',
      category: 'collocation',
      front: 'in compliance with',
      back: 'in accordance with',
      vnMeaning: 'tuân thủ theo',
      exampleEn: 'All shipments must be in compliance with safety regulations.',
      partFocus: [5, 7],
    };
    const cardSharedLocal: SrsCard = {
      id: 'custom_shared',
      category: 'paraphrase',
      front: 'postpone',
      back: 'push back',
      vnMeaning: 'hoãn lại',
      exampleEn: 'We postponed the launch.',
      partFocus: [3, 7],
    };
    const cardSharedRemote: SrsCard = {
      ...cardSharedLocal,
      vnMeaning: 'dời lịch sang ngày khác',
    };
    const cardB: SrsCard = {
      id: 'custom_2',
      category: 'paraphrase',
      front: 'reimburse',
      back: 'refund / pay back',
      vnMeaning: 'hoàn tiền chi phí',
      exampleEn: 'The company will reimburse travel expenses.',
      partFocus: [4, 7],
    };

    const pc = makeState({
      customSrsCards: [cardA, cardSharedLocal],
      updatedAt: '2026-12-21T08:00:00.000Z',
    });
    const phone = makeState({
      customSrsCards: [cardSharedRemote, cardB],
      updatedAt: '2026-12-22T08:00:00.000Z',
    });

    const merged = mergeUserStates(pc, phone);
    expect(merged.customSrsCards).toHaveLength(3);
    expect(merged.customSrsCards?.map((c) => c.id)).toEqual([
      'custom_1',
      'custom_shared',
      'custom_2',
    ]);
    // Newer snapshot wins on conflicting custom card metadata
    expect(merged.customSrsCards?.find((c) => c.id === 'custom_shared')?.vnMeaning).toBe(
      'dời lịch sang ngày khác',
    );
  });

  it('prevents deleted custom flashcards from resurrecting when merging with remote snapshot', () => {
    const deletedCard: SrsCard = {
      id: 'custom_del_1',
      category: 'collocation',
      front: 'subject to approval',
      back: 'pending authorization',
      vnMeaning: 'tùy thuộc vào phê duyệt',
      exampleEn: 'The budget is subject to approval.',
      partFocus: [5, 7],
    };
    const keptCard: SrsCard = {
      id: 'custom_keep_1',
      category: 'paraphrase',
      front: 'relocate',
      back: 'move to a new site',
      vnMeaning: 'chuyển địa điểm',
      exampleEn: 'The firm will relocate next spring.',
      partFocus: [3, 7],
    };

    const localDeleted = makeState({
      customSrsCards: [keptCard],
      deletedCustomSrsCardIds: {
        custom_del_1: '2026-12-27T12:00:00.000Z',
      },
      updatedAt: '2026-12-27T12:00:00.000Z',
    });

    const remoteStale = makeState({
      customSrsCards: [deletedCard, keptCard],
      deletedCustomSrsCardIds: {
        custom_old_del: '2026-12-20T09:00:00.000Z',
      },
      updatedAt: '2026-12-26T12:00:00.000Z',
    });

    const merged = mergeUserStates(localDeleted, remoteStale);
    expect(merged.customSrsCards?.map((c) => c.id)).toEqual(['custom_keep_1']);
    expect(merged.deletedCustomSrsCardIds).toEqual({
      custom_del_1: '2026-12-27T12:00:00.000Z',
      custom_old_del: '2026-12-20T09:00:00.000Z',
    });

    // Reverse order (stale remote as local, newer tombstone on remote)
    const mergedReverse = mergeUserStates(remoteStale, localDeleted);
    expect(mergedReverse.customSrsCards?.map((c) => c.id)).toEqual(['custom_keep_1']);
    expect(mergedReverse.deletedCustomSrsCardIds?.custom_del_1).toBe('2026-12-27T12:00:00.000Z');
  });
});

describe('cloudSync', () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memoryStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves, loads, and clears cloud config cleanly in localStorage', () => {
    expect(loadCloudConfig()).toBeNull();
    const cfg: CloudSyncConfig = {
      token: 'ghp_exampletoken123',
      gistId: 'abc123def456',
      login: 'Iris126-VNE',
      lastSyncedAt: '2026-12-27T10:00:00.000Z',
    };
    saveCloudConfig(cfg);
    expect(JSON.parse(memoryStorage.getItem(CLOUD_CONFIG_KEY)!)).toEqual(cfg);
    expect(loadCloudConfig()).toEqual(cfg);
    clearCloudConfig();
    expect(loadCloudConfig()).toBeNull();
  });

  it('connectGitHubSync finds an existing Gist, merges remote with local, and patches it back', async () => {
    const local = makeState({
      completedRoadmapDays: [1, 2],
      attempts: [makeAttempt('pc-1', '2026-12-21T09:00:00.000Z')],
      updatedAt: '2026-12-21T09:00:00.000Z',
    });
    const remote = makeState({
      completedRoadmapDays: [2, 3],
      attempts: [makeAttempt('phone-1', '2026-12-22T09:00:00.000Z')],
      theme: 'dark',
      updatedAt: '2026-12-22T09:00:00.000Z',
    });

    let patchedBody: { files: Record<string, { content: string }> } | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === 'https://api.github.com/user' && method === 'GET') {
        return new Response(JSON.stringify({ login: 'Iris126-VNE' }), { status: 200 });
      }
      if (url === 'https://api.github.com/gists?per_page=100' && method === 'GET') {
        return new Response(
          JSON.stringify([
            { id: 'other-gist', files: { 'notes.txt': {} } },
            { id: 'gist-existing-42', files: { [GIST_FILENAME]: {} } },
          ]),
          { status: 200 },
        );
      }
      if (url === 'https://api.github.com/gists/gist-existing-42' && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'gist-existing-42',
            files: { [GIST_FILENAME]: { content: JSON.stringify(remote) } },
          }),
          { status: 200 },
        );
      }
      if (url === 'https://api.github.com/gists/gist-existing-42' && method === 'PATCH') {
        patchedBody = JSON.parse(String(init?.body)) as { files: Record<string, { content: string }> };
        return new Response(JSON.stringify({ id: 'gist-existing-42' }), { status: 200 });
      }
      return new Response('Unexpected', { status: 500 });
    });

    const result = await connectGitHubSync('ghp_validtoken', local, fetchMock);
    expect(result.created).toBe(false);
    expect(result.config.gistId).toBe('gist-existing-42');
    expect(result.config.login).toBe('Iris126-VNE');
    expect(result.state.completedRoadmapDays).toEqual([1, 2, 3]);
    expect(result.state.attempts.map((a) => a.id)).toEqual(['pc-1', 'phone-1']);
    expect(result.state.theme).toBe('dark');
    expect(patchedBody).toBeDefined();
    expect(JSON.parse(patchedBody!.files[GIST_FILENAME].content).completedRoadmapDays).toEqual([1, 2, 3]);
  });

  it('connectGitHubSync creates a new secret (public: false) Gist when none exists', async () => {
    const initial = makeState({ completedRoadmapDays: [1] });
    const captured: {
      payload?: { public?: boolean; description?: string; files?: Record<string, { content: string }> };
    } = {};

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url === 'https://api.github.com/user') {
        return new Response(JSON.stringify({ login: 'Iris126-VNE' }), { status: 200 });
      }
      if (url === 'https://api.github.com/gists?per_page=100') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url === 'https://api.github.com/gists' && method === 'POST') {
        captured.payload = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ id: 'new-secret-gist-99' }), { status: 201 });
      }
      return new Response('Unexpected', { status: 500 });
    });

    const result = await connectGitHubSync('ghp_newtoken', initial, fetchMock);
    expect(result.created).toBe(true);
    expect(result.config.gistId).toBe('new-secret-gist-99');
    expect(captured.payload?.public).toBe(false);
    expect(captured.payload?.description).toBe(GIST_DESCRIPTION);
    expect(JSON.parse(captured.payload!.files![GIST_FILENAME].content).completedRoadmapDays).toEqual([1]);
  });

  it('connectGitHubSync throws a clear Vietnamese error on 401 unauthorized token', async () => {
    const fetchMock = vi.fn(async () => new Response('Bad credentials', { status: 401 }));
    await expect(connectGitHubSync('ghp_bad', makeState(), fetchMock)).rejects.toThrow(
      'Token GitHub không hợp lệ hoặc đã hết hạn.',
    );
  });

  it('pullCloudState and pushCloudState roundtrip and handle 401/404/truncated/network errors', async () => {
    const config: CloudSyncConfig = {
      token: 'ghp_test',
      gistId: 'gist-123',
      login: 'Iris126-VNE',
    };
    let storedContent = '';

    const roundtripFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'PATCH' && url === 'https://api.github.com/gists/gist-123') {
        const body = JSON.parse(String(init.body)) as { files: Record<string, { content: string }> };
        storedContent = body.files[GIST_FILENAME].content;
        return new Response(JSON.stringify({ id: 'gist-123' }), { status: 200 });
      }
      if (url === 'https://api.github.com/gists/gist-123') {
        return new Response(
          JSON.stringify({
            id: 'gist-123',
            files: { [GIST_FILENAME]: { content: storedContent, truncated: false } },
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const state = makeState({ completedRoadmapDays: [1, 4, 7], theme: 'dark' });
    const pushed = await pushCloudState(config, state, roundtripFetch);
    expect(pushed.ok).toBe(true);

    const pulled = await pullCloudState(config, roundtripFetch);
    expect(pulled.ok).toBe(true);
    if (pulled.ok) {
      expect(pulled.state.completedRoadmapDays).toEqual([1, 4, 7]);
      expect(pulled.state.theme).toBe('dark');
    }

    // Truncated raw_url handling (>1MB Gist file)
    const truncatedFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === 'https://api.github.com/gists/gist-123') {
        return new Response(
          JSON.stringify({
            files: {
              [GIST_FILENAME]: {
                truncated: true,
                raw_url: 'https://gist.githubusercontent.com/raw/state.json',
                content: '',
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url === 'https://gist.githubusercontent.com/raw/state.json') {
        return new Response(JSON.stringify(state), { status: 200 });
      }
      return new Response('Missing', { status: 404 });
    });
    const pulledTrunc = await pullCloudState(config, truncatedFetch);
    expect(pulledTrunc.ok).toBe(true);
    if (pulledTrunc.ok) {
      expect(pulledTrunc.state.completedRoadmapDays).toEqual([1, 4, 7]);
    }

    // Error handling
    const unauth = await pullCloudState(
      config,
      vi.fn(async () => new Response('Unauthorized', { status: 401 })),
    );
    expect(unauth.ok).toBe(false);
    if (!unauth.ok) {
      expect(unauth.status).toBe(401);
      expect(unauth.error).toContain('Token GitHub không hợp lệ');
    }

    const notFound = await pullCloudState(
      config,
      vi.fn(async () => new Response('Not Found', { status: 404 })),
    );
    expect(notFound.ok).toBe(false);
    if (!notFound.ok) expect(notFound.status).toBe(404);

    const offline = await pushCloudState(
      config,
      state,
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    expect(offline.ok).toBe(false);
  });

  it('buildPairingLink and parsePairingHash roundtrip cleanly and reject malformed hashes', () => {
    const config: CloudSyncConfig = {
      token: 'ghp_abc_123+XYZ/456',
      gistId: '9f8e7d6c5b4a',
      login: 'Iris126-VNE',
    };
    const link = buildPairingLink('https://iris126-vne.github.io/toeic-700-studio/?foo=1#old', config);
    expect(link.startsWith('https://iris126-vne.github.io/toeic-700-studio/#sync=')).toBe(true);
    expect(link).not.toContain('?foo=1');
    expect(link).not.toContain(config.token);

    const hash = link.slice(link.indexOf('#'));
    expect(parsePairingHash(hash)).toEqual({
      token: config.token,
      gistId: config.gistId,
      login: config.login,
    });

    expect(parsePairingHash('')).toBeNull();
    expect(parsePairingHash('#other=123')).toBeNull();
    expect(parsePairingHash('#sync=!!!not-base64!!!')).toBeNull();
    expect(parsePairingHash('#sync=' + btoa(JSON.stringify({ t: 'only-token' })))).toBeNull();
    expect(parsePairingHash('#sync=' + btoa('not-json'))).toBeNull();
  });

  it('consumePairingHash saves valid config and strips #sync= from window location immediately', () => {
    const config: CloudSyncConfig = {
      token: 'ghp_phone_pair_token',
      gistId: 'gist-phone-77',
      login: 'Iris126-VNE',
    };
    const link = buildPairingLink('https://iris126-vne.github.io/toeic-700-studio/', config);
    const hash = link.slice(link.indexOf('#'));
    const replaceState = vi.fn();

    vi.stubGlobal('window', {
      location: {
        hash,
        pathname: '/toeic-700-studio/',
        search: '',
      },
      history: { replaceState },
    });

    const consumed = consumePairingHash();
    expect(consumed).toEqual(config);
    expect(loadCloudConfig()).toEqual(config);
    expect(replaceState).toHaveBeenCalledWith(null, '', '/toeic-700-studio/');
  });
});
