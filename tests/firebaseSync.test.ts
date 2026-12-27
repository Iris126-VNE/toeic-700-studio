import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FIREBASE_CONFIG_STORAGE_KEY,
  FIRESTORE_SECURITY_RULES,
  clearRuntimeFirebaseConfig,
  getActiveFirebaseConfig,
  hasMeaningfulProgress,
  parseFirebaseConfigInput,
  saveRuntimeFirebaseConfig,
} from '../src/lib/firebaseSync';
import { createDefaultUserState } from '../src/lib/mergeState';
import type { UserState } from '../src/types/toeic';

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

describe('firebaseSync helpers', () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memoryStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exports strict per-UID Firestore security rules', () => {
    expect(FIRESTORE_SECURITY_RULES).toContain("rules_version = '2'");
    expect(FIRESTORE_SECURITY_RULES).toContain('match /users/{userId}/{document=**}');
    expect(FIRESTORE_SECURITY_RULES).toContain('request.auth != null && request.auth.uid == userId');
  });

  it('parseFirebaseConfigInput parses strict JSON cleanly', () => {
    const raw = JSON.stringify({
      apiKey: 'AIzaSyDemoKey123',
      authDomain: 'toeic-demo.firebaseapp.com',
      projectId: 'toeic-demo',
      storageBucket: 'toeic-demo.firebasestorage.app',
      messagingSenderId: '123456789',
      appId: '1:123456789:web:abcdef123456',
    });

    const parsed = parseFirebaseConfigInput(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.config).toEqual({
        apiKey: 'AIzaSyDemoKey123',
        authDomain: 'toeic-demo.firebaseapp.com',
        projectId: 'toeic-demo',
        storageBucket: 'toeic-demo.firebasestorage.app',
        messagingSenderId: '123456789',
        appId: '1:123456789:web:abcdef123456',
      });
    }
  });

  it('parseFirebaseConfigInput parses Firebase Console JS snippet with unquoted keys, single quotes, comments, and trailing commas', () => {
    const snippet = `
      // Your web app's Firebase configuration
      /* Multi-line
         comment */
      const firebaseConfig = {
        apiKey: "AIzaSySnippetKey",
        authDomain: 'demo.firebaseapp.com', // inline comment with https://example.com
        projectId: "demo",
        storageBucket: 'https://demo.firebasestorage.app',
        appId: "1:123:web:abc",
      };
    `;

    const parsed = parseFirebaseConfigInput(snippet);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.config).toEqual({
        apiKey: 'AIzaSySnippetKey',
        authDomain: 'demo.firebaseapp.com',
        projectId: 'demo',
        storageBucket: 'https://demo.firebasestorage.app',
        appId: '1:123:web:abc',
      });
    }
  });

  it('parseFirebaseConfigInput rejects incomplete config missing projectId or appId with clear Vietnamese error', () => {
    const missingProjectId = parseFirebaseConfigInput(
      JSON.stringify({
        apiKey: 'AIzaTest',
        authDomain: 'demo.firebaseapp.com',
        appId: '1:123:web:abc',
      }),
    );
    expect(missingProjectId.ok).toBe(false);
    if (!missingProjectId.ok) {
      expect(missingProjectId.error).toContain('projectId');
      expect(missingProjectId.error.toLowerCase()).toContain('thiếu');
    }

    const missingAppId = parseFirebaseConfigInput(
      `const firebaseConfig = { apiKey: "AIzaTest", authDomain: "demo.firebaseapp.com", projectId: "demo", };`,
    );
    expect(missingAppId.ok).toBe(false);
    if (!missingAppId.ok) {
      expect(missingAppId.error).toContain('appId');
    }

    const empty = parseFirebaseConfigInput('   ');
    expect(empty.ok).toBe(false);
  });

  it('saves, reads, and clears runtime Firebase config via localStorage', () => {
    expect(getActiveFirebaseConfig()).toEqual({ config: null, source: 'none' });

    const cfg = {
      apiKey: 'AIzaRuntime',
      authDomain: 'runtime.firebaseapp.com',
      projectId: 'runtime-proj',
      appId: '1:999:web:xyz',
    };
    saveRuntimeFirebaseConfig(cfg);
    expect(memoryStorage.getItem(FIREBASE_CONFIG_STORAGE_KEY)).toBeTruthy();
    expect(getActiveFirebaseConfig()).toEqual({ config: cfg, source: 'runtime' });

    clearRuntimeFirebaseConfig();
    expect(getActiveFirebaseConfig()).toEqual({ config: null, source: 'none' });
  });

  it('hasMeaningfulProgress detects fresh default vs populated user progress', () => {
    const fresh: UserState = createDefaultUserState();
    expect(hasMeaningfulProgress(fresh)).toBe(false);

    expect(
      hasMeaningfulProgress({
        ...fresh,
        completedRoadmapDays: [1],
      }),
    ).toBe(true);

    expect(
      hasMeaningfulProgress({
        ...fresh,
        attempts: [
          {
            id: 'att-1',
            createdAt: '2026-12-27T00:00:00.000Z',
            mode: 'daily-sprint',
            title: 'Sprint 1',
            source: 'builtin',
            durationSeconds: 60,
            answers: [],
          },
        ],
      }),
    ).toBe(true);

    expect(
      hasMeaningfulProgress({
        ...fresh,
        mistakes: {
          q1: {
            questionId: 'q1',
            part: 5,
            trapType: 'word-family',
            source: 'builtin',
            wrongCount: 1,
            consecutiveCorrect: 0,
            mastered: false,
            lastSeenAt: '2026-12-27T00:00:00.000Z',
          },
        },
      }),
    ).toBe(true);

    expect(
      hasMeaningfulProgress({
        ...fresh,
        srs: {
          c1: {
            cardId: 'c1',
            repetitions: 1,
            intervalDays: 1,
            easeFactor: 2.5,
            dueDate: '2026-12-28T00:00:00.000Z',
          },
        },
      }),
    ).toBe(true);
  });
});
