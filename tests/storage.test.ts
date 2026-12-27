import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearCloudConfig,
  GIST_FILENAME,
  loadCloudConfig,
  saveCloudConfig,
} from '../src/lib/cloudSync';
import {
  STORAGE_KEY,
  createDefaultUserState,
  deleteCustomPack,
  fetchLanInfo,
  getStateStorageKey,
  listCustomPacks,
  loadUserState,
  readLocalUserState,
  saveCustomPack,
  saveUserState,
  writeLocalUserState,
} from '../src/lib/storage';
import type { CustomPack, UserState } from '../src/types/toeic';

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

function makePack(): CustomPack {
  return {
    id: 'my-pack-1',
    name: 'My Pack',
    description: 'Sample',
    createdAt: '2026-12-20T00:00:00.000Z',
    questions: [
      {
        id: 'q1',
        part: 1,
        pool: 'custom',
        prompt: 'Look at the photo.',
        choices: [
          { key: 'A', text: 'A' },
          { key: 'B', text: 'B' },
          { key: 'C', text: 'C' },
          { key: 'D', text: 'D' },
        ],
        answer: 'A',
        trapType: 'active-vs-passive',
        targetSeconds: 10,
        vnExplanation: 'Giai thich ngan gon.',
        imageUrl: 'photo1.png',
        audioTurns: [
          {
            speaker: 'Narrator',
            voice: 'en-US-GuyNeural',
            accent: 'US',
            text: '(A) A (B) B (C) C (D) D',
            audioUrl: 'clip1.mp3',
          },
        ],
      },
    ],
    groups: [
      {
        id: 'g1',
        part: 7,
        pool: 'custom',
        title: 'Group 1',
        graphic: { kind: 'image', title: 'Map', imageUrl: 'map.png' },
        passages: [{ id: 'pas1', docType: 'notice', title: 'Notice', imageUrl: 'notice.png' }],
        audioTurns: [
          {
            speaker: 'Speaker',
            voice: 'en-GB-RyanNeural',
            accent: 'UK',
            text: 'Hello',
            audioUrl: 'talk.mp3',
          },
        ],
        questionIds: [],
      },
    ],
  };
}

describe('storage client', () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memoryStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates default UserState with version 1, target 700, and baseline 550', () => {
    const state = createDefaultUserState();
    expect(state.version).toBe(1);
    expect(state.targetScore).toBe(700);
    expect(state.baselineScore).toBe(550);
    expect(state.completedRoadmapDays).toEqual([]);
    expect(state.attempts).toEqual([]);
    expect(state.mistakes).toEqual({});
    expect(state.srs).toEqual({});
    expect(state.fontSize).toBe(17);
    expect(['light', 'dark']).toContain(state.theme);
  });

  it('loads and saves state via LAN API and mirrors to localStorage', async () => {
    const customState: UserState = {
      ...createDefaultUserState(),
      theme: 'dark',
      completedRoadmapDays: [1, 2],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/state' && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ state: customState }), { status: 200 });
      }
      if (url === '/api/state' && init?.method === 'PUT') {
        return new Response(JSON.stringify({ ok: true, updatedAt: '2026-12-27T00:00:00.000Z' }), {
          status: 200,
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const loaded = await loadUserState(fetchMock);
    expect(loaded.syncMode).toBe('lan');
    expect(loaded.state.theme).toBe('dark');
    expect(loaded.state.completedRoadmapDays).toEqual([1, 2]);
    expect(JSON.parse(memoryStorage.getItem(STORAGE_KEY)!).theme).toBe('dark');

    const saved = await saveUserState({ ...customState, fontSize: 19 }, fetchMock);
    expect(saved.syncMode).toBe('lan');
    expect(JSON.parse(memoryStorage.getItem(STORAGE_KEY)!).fontSize).toBe(19);
  });

  it('falls back to localStorage seamlessly on network errors without throwing (Review Focus #5)', async () => {
    const localState: UserState = {
      ...createDefaultUserState(),
      completedRoadmapDays: [1, 2, 3],
    };
    memoryStorage.setItem(STORAGE_KEY, JSON.stringify(localState));

    const offlineFetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    const loaded = await loadUserState(offlineFetch);
    expect(loaded.syncMode).toBe('local');
    expect(loaded.state.completedRoadmapDays).toEqual([1, 2, 3]);

    const updated = { ...localState, completedRoadmapDays: [1, 2, 3, 4] };
    const saved = await saveUserState(updated, offlineFetch);
    expect(saved.syncMode).toBe('local');
    expect(JSON.parse(memoryStorage.getItem(STORAGE_KEY)!).completedRoadmapDays).toEqual([1, 2, 3, 4]);
  });

  it('handles HTTP 500 or corrupt localStorage gracefully without unhandled rejection', async () => {
    memoryStorage.setItem(STORAGE_KEY, '{not valid json');
    const errorFetch = vi.fn(async () => new Response('boom', { status: 500 }));

    const loaded = await loadUserState(errorFetch);
    expect(loaded.syncMode).toBe('local');
    expect(loaded.state.version).toBe(1);
    expect(loaded.state.targetScore).toBe(700);
  });

  it('fetchLanInfo returns info on success and null when unreachable', async () => {
    const okFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({ port: 5173, lanUrls: ['http://192.168.1.10:5173'], dataDir: 'C:/data' }),
        { status: 200 },
      ),
    );
    expect(await fetchLanInfo(okFetch)).toEqual({
      port: 5173,
      lanUrls: ['http://192.168.1.10:5173'],
      dataDir: 'C:/data',
    });

    const offlineFetch = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await fetchLanInfo(offlineFetch)).toBeNull();
  });

  it('uploads media files, rewrites relative filenames to /api/packs/:id/media/:filename, and saves pack', async () => {
    const calls: { method: string; url: string; body?: unknown }[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body });
      if (method === 'PUT' && url.startsWith('/api/packs/my-pack-1/media/')) {
        return new Response(JSON.stringify({ ok: true, url }), { status: 200 });
      }
      if (method === 'POST' && url === '/api/packs') {
        return new Response(JSON.stringify({ ok: true, id: 'my-pack-1' }), { status: 200 });
      }
      if (method === 'GET' && url === '/api/packs') {
        return new Response(
          JSON.stringify({
            packs: [
              {
                id: 'my-pack-1',
                name: 'My Pack',
                createdAt: '2026-12-20T00:00:00.000Z',
                questionCount: 1,
                mediaCount: 2,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (method === 'GET' && url === '/api/packs/my-pack-1') {
        const postBody = JSON.parse(String(calls.find((c) => c.method === 'POST')!.body));
        return new Response(JSON.stringify({ pack: postBody.pack }), { status: 200 });
      }
      if (method === 'DELETE' && url === '/api/packs/my-pack-1') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const mediaFiles = [
      new File([new Uint8Array([1, 2, 3])], 'photo1.png', { type: 'image/png' }),
      new File([new Uint8Array([4, 5, 6])], 'clip1.mp3', { type: 'audio/mpeg' }),
    ];

    const result = await saveCustomPack(makePack(), mediaFiles, fetchMock);
    expect(result.ok).toBe(true);
    expect(result.syncMode).toBe('lan');
    expect(result.pack.questions[0].imageUrl).toBe('/api/packs/my-pack-1/media/photo1.png');
    expect(result.pack.questions[0].audioTurns![0].audioUrl).toBe(
      '/api/packs/my-pack-1/media/clip1.mp3',
    );
    expect(result.pack.groups[0].graphic!.imageUrl).toBe('/api/packs/my-pack-1/media/map.png');
    expect(result.pack.groups[0].passages![0].imageUrl).toBe(
      '/api/packs/my-pack-1/media/notice.png',
    );
    expect(result.pack.groups[0].audioTurns![0].audioUrl).toBe(
      '/api/packs/my-pack-1/media/talk.mp3',
    );

    expect(calls[0].method).toBe('PUT');
    expect(calls[0].url).toBe('/api/packs/my-pack-1/media/photo1.png');
    expect(calls[1].method).toBe('PUT');
    expect(calls[1].url).toBe('/api/packs/my-pack-1/media/clip1.mp3');
    expect(calls[2].method).toBe('POST');
    expect(calls[2].url).toBe('/api/packs');

    const listed = await listCustomPacks(fetchMock);
    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe('my-pack-1');

    await deleteCustomPack('my-pack-1', fetchMock);
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/packs/my-pack-1')).toBe(true);
  });

  it('caches custom packs locally and falls back cleanly when /api/packs is offline', async () => {
    const offlineFetch = vi.fn(async () => {
      throw new TypeError('Network down');
    });

    const saved = await saveCustomPack(makePack(), [], offlineFetch);
    expect(saved.ok).toBe(true);
    expect(saved.syncMode).toBe('local');

    const listed = await listCustomPacks(offlineFetch);
    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe('my-pack-1');

    await deleteCustomPack('my-pack-1', offlineFetch);
    expect(await listCustomPacks(offlineFetch)).toEqual([]);
  });

  it('normalizes unsafe media filenames, deduplicates collisions, and rewrites leading-slash media URLs', async () => {
    const uploadedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'PUT' && url.startsWith('/api/packs/my-pack-1/media/')) {
        uploadedUrls.push(url);
        return new Response(JSON.stringify({ ok: true, url }), { status: 200 });
      }
      if (init?.method === 'POST' && url === '/api/packs') {
        return new Response(JSON.stringify({ ok: true, id: 'my-pack-1' }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const pack = makePack();
    pack.questions[0].imageUrl = '/p1.png';
    pack.questions[0].audioTurns![0].audioUrl = 'Clip One (Final).mp3';
    pack.groups[0].graphic!.imageUrl = 'Map (1).png';
    pack.groups[0].passages![0].imageUrl = 'Map 1.png';
    pack.groups[0].audioTurns![0].audioUrl = '/api/packs/other/media/keep.mp3';

    const files = [
      new File([new Uint8Array([1])], 'p1.png', { type: 'image/png' }),
      new File([new Uint8Array([2])], 'Clip One (Final).mp3', { type: 'audio/mpeg' }),
      new File([new Uint8Array([3])], 'Map (1).png', { type: 'image/png' }),
      new File([new Uint8Array([4])], 'Map 1.png', { type: 'image/png' }),
    ];

    const res = await saveCustomPack(pack, files, fetchMock);
    expect(res.ok).toBe(true);
    expect(res.syncMode).toBe('lan');
    expect(uploadedUrls).toHaveLength(4);
    for (const url of uploadedUrls) {
      const seg = decodeURIComponent(url.split('/').pop()!);
      expect(seg).toMatch(/^[a-zA-Z0-9._-]{1,120}$/);
    }
    expect(new Set(uploadedUrls).size).toBe(4);
    expect(res.pack.questions[0].imageUrl).toBe('/api/packs/my-pack-1/media/p1.png');
    expect(res.pack.questions[0].audioTurns![0].audioUrl).toMatch(
      /^\/api\/packs\/my-pack-1\/media\/Clip-One-Final\.mp3$/,
    );
    expect(res.pack.groups[0].graphic!.imageUrl).toBe('/api/packs/my-pack-1/media/Map-1.png');
    expect(res.pack.groups[0].passages![0].imageUrl).toBe('/api/packs/my-pack-1/media/Map-1-2.png');
    expect(res.pack.groups[0].audioTurns![0].audioUrl).toBe('/api/packs/other/media/keep.mp3');
  });

  it('returns ok: false with server error and cleans up partial upload on HTTP 400 without caching locally', async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);
      if (method === 'PUT' && url.startsWith('/api/packs/my-pack-1/media/')) {
        return new Response(JSON.stringify({ ok: true, url }), { status: 200 });
      }
      if (method === 'POST' && url === '/api/packs') {
        return new Response(JSON.stringify({ error: 'Invalid pack id' }), { status: 400 });
      }
      if (method === 'DELETE' && url === '/api/packs/my-pack-1') {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const files = [new File([new Uint8Array([1, 2])], 'photo1.png', { type: 'image/png' })];
    const result = await saveCustomPack(makePack(), files, fetchMock);

    expect(result.ok).toBe(false);
    expect(result.syncMode).toBe('lan');
    expect(result.error).toContain('Invalid pack id');
    expect(calls).toContain('DELETE /api/packs/my-pack-1');
    expect(memoryStorage.getItem('toeic700_custom_packs_v1')).toBeNull();
  });

  it('merges local and GitHub Gist state on load and pushes to Gist on save when cloud config is active', async () => {
    saveCloudConfig({
      token: 'ghp_cloud_test',
      gistId: 'gist-cloud-1',
      login: 'Iris126-VNE',
    });

    const localState: UserState = {
      ...createDefaultUserState(),
      completedRoadmapDays: [1, 2],
      updatedAt: '2026-12-21T08:00:00.000Z',
    };
    memoryStorage.setItem(STORAGE_KEY, JSON.stringify(localState));

    const remoteState: UserState = {
      ...createDefaultUserState(),
      completedRoadmapDays: [2, 3],
      theme: 'dark',
      updatedAt: '2026-12-22T08:00:00.000Z',
    };

    let lastPatched: UserState | null = null;
    const staticHostFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/state') {
        return new Response('Not found', { status: 404 });
      }
      if (url === 'https://api.github.com/gists/gist-cloud-1' && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            id: 'gist-cloud-1',
            files: { [GIST_FILENAME]: { content: JSON.stringify(remoteState) } },
          }),
          { status: 200 },
        );
      }
      if (url === 'https://api.github.com/gists/gist-cloud-1' && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { files: Record<string, { content: string }> };
        lastPatched = JSON.parse(body.files[GIST_FILENAME].content) as UserState;
        return new Response(JSON.stringify({ id: 'gist-cloud-1' }), { status: 200 });
      }
      return new Response('Unexpected', { status: 500 });
    });

    const loaded = await loadUserState(staticHostFetch);
    expect(loaded.syncMode).toBe('cloud');
    expect(loaded.cloudError).toBeUndefined();
    expect(loaded.state.completedRoadmapDays).toEqual([1, 2, 3]);
    expect(loaded.state.theme).toBe('dark');
    expect(lastPatched).not.toBeNull();
    expect(lastPatched!.completedRoadmapDays).toEqual([1, 2, 3]);
    expect(loadCloudConfig()?.lastSyncedAt).toBeTruthy();

    const saved = await saveUserState(
      { ...loaded.state, completedRoadmapDays: [1, 2, 3, 4] },
      staticHostFetch,
    );
    expect(saved.syncMode).toBe('cloud');
    expect(lastPatched!.completedRoadmapDays).toEqual([1, 2, 3, 4]);

    clearCloudConfig();
  });

  it('falls back cleanly to local state with cloudError when cloud pull fails', async () => {
    saveCloudConfig({ token: 'ghp_expired', gistId: 'gist-401' });
    const localState: UserState = {
      ...createDefaultUserState(),
      completedRoadmapDays: [5],
    };
    memoryStorage.setItem(STORAGE_KEY, JSON.stringify(localState));

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/state') {
        return new Response('Not found', { status: 404 });
      }
      return new Response('Bad credentials', { status: 401 });
    });

    const loaded = await loadUserState(fetchMock);
    expect(loaded.syncMode).toBe('local');
    expect(loaded.state.completedRoadmapDays).toEqual([5]);
    expect(loaded.cloudError).toContain('Token GitHub không hợp lệ');

    clearCloudConfig();
  });

  it('pulls and merges concurrent remote attempts on normal saveUserState, and overwrites directly when overwriteRemote is true', async () => {
    saveCloudConfig({
      token: 'ghp_concurrent_test',
      gistId: 'gist-concurrent',
      login: 'Iris126-VNE',
    });

    const remoteHolder: { state: UserState; getCount: number } = {
      getCount: 0,
      state: {
        ...createDefaultUserState(),
        completedRoadmapDays: [9],
        attempts: [
          {
            id: 'phone-att-1',
            createdAt: '2026-12-27T10:00:00.000Z',
            mode: 'daily-sprint',
            title: 'Phone Sprint',
            source: 'builtin',
            durationSeconds: 90,
            answers: [],
          },
        ],
        updatedAt: '2026-12-27T10:05:00.000Z',
      },
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/state') {
        return new Response('Not found', { status: 404 });
      }
      if (
        url === 'https://api.github.com/gists/gist-concurrent' &&
        (!init?.method || init.method === 'GET')
      ) {
        remoteHolder.getCount += 1;
        return new Response(
          JSON.stringify({
            id: 'gist-concurrent',
            files: { [GIST_FILENAME]: { content: JSON.stringify(remoteHolder.state) } },
          }),
          { status: 200 },
        );
      }
      if (
        url === 'https://api.github.com/gists/gist-concurrent' &&
        init?.method === 'PATCH'
      ) {
        const body = JSON.parse(String(init.body)) as {
          files: Record<string, { content: string }>;
        };
        remoteHolder.state = JSON.parse(body.files[GIST_FILENAME].content) as UserState;
        return new Response(JSON.stringify({ id: 'gist-concurrent' }), { status: 200 });
      }
      return new Response('Unexpected', { status: 500 });
    });

    // (a) Normal save from PC while phone has concurrent progress in Gist
    const pcSnapshot: UserState = {
      ...createDefaultUserState(),
      completedRoadmapDays: [1, 2],
      attempts: [
        {
          id: 'pc-att-1',
          createdAt: '2026-12-27T09:00:00.000Z',
          mode: 'full-200',
          title: 'PC Exam',
          source: 'builtin',
          durationSeconds: 3600,
          answers: [],
        },
      ],
      updatedAt: '2026-12-27T10:06:00.000Z',
    };

    const normalSaved = await saveUserState(pcSnapshot, fetchMock);
    expect(normalSaved.syncMode).toBe('cloud');
    expect(normalSaved.cloudError).toBeUndefined();
    expect(remoteHolder.getCount).toBe(1);
    expect(normalSaved.mergedState?.completedRoadmapDays).toEqual([1, 2, 9]);
    expect(normalSaved.mergedState?.attempts.map((a) => a.id)).toEqual([
      'pc-att-1',
      'phone-att-1',
    ]);
    expect(remoteHolder.state.attempts.map((a) => a.id)).toEqual([
      'pc-att-1',
      'phone-att-1',
    ]);
    expect(
      JSON.parse(memoryStorage.getItem(STORAGE_KEY)!).attempts.map((a: { id: string }) => a.id),
    ).toEqual(['pc-att-1', 'phone-att-1']);

    // (b) Explicit overwrite (backup restore / reset progress) skips pull and replaces remote
    const resetState: UserState = {
      ...createDefaultUserState(),
      completedRoadmapDays: [],
      attempts: [],
      updatedAt: '2026-12-27T11:00:00.000Z',
    };

    const overwriteSaved = await saveUserState(resetState, fetchMock, {
      overwriteRemote: true,
    });
    expect(overwriteSaved.syncMode).toBe('cloud');
    expect(overwriteSaved.cloudError).toBeUndefined();
    expect(overwriteSaved.mergedState).toBeUndefined();
    expect(remoteHolder.getCount).toBe(1); // did NOT pull before PATCH
    expect(remoteHolder.state.completedRoadmapDays).toEqual([]);
    expect(remoteHolder.state.attempts).toEqual([]);

    clearCloudConfig();
  });

  it('namespaces localStorage keys strictly per Google UID vs guest mode', () => {
    expect(getStateStorageKey(null)).toBe('toeic700_state_v1');
    expect(getStateStorageKey(undefined)).toBe('toeic700_state_v1');
    expect(getStateStorageKey('uid_A')).toBe('toeic700_state_v1_u_uid_A');
    expect(getStateStorageKey('uid_B')).toBe('toeic700_state_v1_u_uid_B');
  });

  it('isolates Account A, Account B, and Guest storage completely without cross-leaking progress', async () => {
    const remoteDb = new Map<string, UserState>();
    const pullRemote = vi.fn(async (uid: string) => ({
      ok: true as const,
      state: remoteDb.has(uid) ? remoteDb.get(uid)! : null,
    }));
    const pushRemote = vi.fn(async (uid: string, state: UserState) => {
      remoteDb.set(uid, state);
      return { ok: true as const, syncedAt: '2026-12-27T12:00:00.000Z' };
    });

    // Seed Guest progress first
    writeLocalUserState(
      {
        ...createDefaultUserState(),
        completedRoadmapDays: [10],
        updatedAt: '2026-12-27T08:00:00.000Z',
      },
      null,
    );

    const forbidGuestOrLanFetch = vi.fn(async () => {
      throw new Error('Must NOT hit /api/state or GitHub Gist when signed in with Google UID');
    });

    // Save progress under user_A
    const stateA: UserState = {
      ...createDefaultUserState(),
      completedRoadmapDays: [1, 2],
      attempts: [
        {
          id: 'att-user-a',
          createdAt: '2026-12-27T09:00:00.000Z',
          mode: 'daily-sprint',
          title: 'Account A Sprint',
          source: 'builtin',
          durationSeconds: 120,
          answers: [],
        },
      ],
      updatedAt: '2026-12-27T09:05:00.000Z',
    };

    const savedA = await saveUserState(stateA, forbidGuestOrLanFetch, {
      uid: 'user_A',
      email: 'a@gmail.com',
      pullRemote,
      pushRemote,
    });
    expect(savedA.syncMode).toBe('google');
    expect(forbidGuestOrLanFetch).not.toHaveBeenCalled();

    // Load user_B -> completely empty, must NOT see user_A or Guest!
    const loadedB = await loadUserState(forbidGuestOrLanFetch, {
      uid: 'user_B',
      pullRemote,
      pushRemote,
    });
    expect(loadedB.syncMode).toBe('google');
    expect(loadedB.remoteExisted).toBe(false);
    expect(loadedB.state.completedRoadmapDays).toEqual([]);
    expect(loadedB.state.attempts).toEqual([]);
    expect(readLocalUserState('user_B').attempts).toEqual([]);
    expect(forbidGuestOrLanFetch).not.toHaveBeenCalled();

    // Load Guest -> still ONLY day 10, must NOT see user_A!
    const offlineFetch = vi.fn(async () => {
      throw new TypeError('offline');
    });
    const loadedGuest = await loadUserState(offlineFetch);
    expect(loadedGuest.syncMode).toBe('local');
    expect(loadedGuest.state.completedRoadmapDays).toEqual([10]);
    expect(loadedGuest.state.attempts).toEqual([]);
  });

  it('merges concurrent PC and phone updates on the SAME Google UID and honors overwriteRemote', async () => {
    const remoteDb = new Map<string, UserState>();
    remoteDb.set('user_A', {
      ...createDefaultUserState(),
      completedRoadmapDays: [5],
      attempts: [
        {
          id: 'phone-a-1',
          createdAt: '2026-12-27T10:00:00.000Z',
          mode: 'daily-sprint',
          title: 'Phone A Sprint',
          source: 'builtin',
          durationSeconds: 90,
          answers: [],
        },
      ],
      updatedAt: '2026-12-27T10:05:00.000Z',
    });

    const pullRemote = vi.fn(async (uid: string) => ({
      ok: true as const,
      state: remoteDb.has(uid) ? remoteDb.get(uid)! : null,
    }));
    const pushRemote = vi.fn(async (uid: string, state: UserState) => {
      remoteDb.set(uid, state);
      return { ok: true as const, syncedAt: '2026-12-27T12:00:00.000Z' };
    });

    const pcStateA: UserState = {
      ...createDefaultUserState(),
      completedRoadmapDays: [1, 2],
      attempts: [
        {
          id: 'pc-a-1',
          createdAt: '2026-12-27T09:30:00.000Z',
          mode: 'full-200',
          title: 'PC A Exam',
          source: 'builtin',
          durationSeconds: 3000,
          answers: [],
        },
      ],
      updatedAt: '2026-12-27T10:06:00.000Z',
    };

    const mergedSave = await saveUserState(pcStateA, undefined, {
      uid: 'user_A',
      pullRemote,
      pushRemote,
    });
    expect(mergedSave.syncMode).toBe('google');
    expect(pullRemote).toHaveBeenCalledTimes(1);
    expect(mergedSave.mergedState?.completedRoadmapDays).toEqual([1, 2, 5]);
    expect(mergedSave.mergedState?.attempts.map((a) => a.id)).toEqual([
      'pc-a-1',
      'phone-a-1',
    ]);
    expect(remoteDb.get('user_A')?.attempts.map((a) => a.id)).toEqual([
      'pc-a-1',
      'phone-a-1',
    ]);
    expect(readLocalUserState('user_A').attempts.map((a) => a.id)).toEqual([
      'pc-a-1',
      'phone-a-1',
    ]);

    // overwriteRemote skips pull and replaces directly without resurrecting old remote attempts
    const resetA: UserState = {
      ...createDefaultUserState(),
      completedRoadmapDays: [],
      attempts: [],
      updatedAt: '2026-12-27T11:00:00.000Z',
    };
    const overwritten = await saveUserState(resetA, undefined, {
      uid: 'user_A',
      overwriteRemote: true,
      pullRemote,
      pushRemote,
    });
    expect(overwritten.syncMode).toBe('google');
    expect(pullRemote).toHaveBeenCalledTimes(1);
    expect(remoteDb.get('user_A')?.attempts).toEqual([]);
    expect(remoteDb.get('user_A')?.completedRoadmapDays).toEqual([]);
  });

  it('persists locally inside UID namespace and returns cloudError when Firestore push/pull fails offline', async () => {
    const pullRemote = vi.fn(async () => ({
      ok: false as const,
      error: 'Mất kết nối Firestore.',
    }));
    const pushRemote = vi.fn(async () => ({
      ok: false as const,
      error: 'Không thể ghi lên Firestore.',
    }));

    const stateA: UserState = {
      ...createDefaultUserState(),
      completedRoadmapDays: [3, 4],
      updatedAt: '2026-12-27T12:00:00.000Z',
    };

    const saveRes = await saveUserState(stateA, undefined, {
      uid: 'user_A',
      pullRemote: async () => ({ ok: true as const, state: null }),
      pushRemote,
    });
    expect(saveRes.syncMode).toBe('local');
    expect(saveRes.cloudError).toContain('Firestore');
    expect(readLocalUserState('user_A').completedRoadmapDays).toEqual([3, 4]);
    expect(readLocalUserState(null).completedRoadmapDays).toEqual([]);

    const loadRes = await loadUserState(undefined, {
      uid: 'user_A',
      pullRemote,
      pushRemote,
    });
    expect(loadRes.syncMode).toBe('local');
    expect(loadRes.remoteExisted).toBe(false);
    expect(loadRes.cloudError).toContain('Firestore');
    expect(loadRes.state.completedRoadmapDays).toEqual([3, 4]);

    // Push failure during initial load (both brand-new & merged push-back) returns syncMode: 'local'
    const loadNewPushFail = await loadUserState(undefined, {
      uid: 'user_A',
      pullRemote: async () => ({ ok: true as const, state: null }),
      pushRemote,
    });
    expect(loadNewPushFail.syncMode).toBe('local');
    expect(loadNewPushFail.remoteExisted).toBe(false);
    expect(loadNewPushFail.cloudError).toContain('Firestore');

    const loadMergePushFail = await loadUserState(undefined, {
      uid: 'user_A',
      pullRemote: async () => ({
        ok: true as const,
        state: { ...createDefaultUserState(), completedRoadmapDays: [9] },
      }),
      pushRemote,
    });
    expect(loadMergePushFail.syncMode).toBe('local');
    expect(loadMergePushFail.remoteExisted).toBe(true);
    expect(loadMergePushFail.cloudError).toContain('Firestore');
    expect(loadMergePushFail.state.completedRoadmapDays).toEqual([3, 4, 9]);
  });
});
