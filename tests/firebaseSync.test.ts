import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FIREBASE_CONFIG_STORAGE_KEY,
  FIRESTORE_SECURITY_RULES,
  MAX_FIRESTORE_STATE_BYTES,
  clearRuntimeFirebaseConfig,
  getActiveFirebaseConfig,
  hasMeaningfulProgress,
  parseFirebaseConfigInput,
  saveRuntimeFirebaseConfig,
  validateFirestoreStateSize,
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

  it('parseFirebaseConfigInput extracts firebaseConfig from full official Firebase Console Web SDK snippet', () => {
    const fullSnippet = `
      // Import the functions you need from the SDKs you need
      import { initializeApp } from "firebase/app";
      import { getAnalytics } from "firebase/analytics";
      // TODO: Add SDKs for Firebase products that you want to use
      // https://firebase.google.com/docs/web/setup#available-libraries

      // Your web app's Firebase configuration
      const firebaseConfig = {
        apiKey: "AIzaSyOfficialCopy",
        authDomain: "official-proj.firebaseapp.com",
        projectId: "official-proj",
        storageBucket: "official-proj.firebasestorage.app",
        messagingSenderId: "9876543210",
        appId: "1:9876543210:web:deadbeef1234",
        measurementId: "G-ABCDEF12"
      };

      // Initialize Firebase
      const app = initializeApp(firebaseConfig);
      const analytics = getAnalytics(app);
    `;

    const parsed = parseFirebaseConfigInput(fullSnippet);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.config).toEqual({
        apiKey: 'AIzaSyOfficialCopy',
        authDomain: 'official-proj.firebaseapp.com',
        projectId: 'official-proj',
        storageBucket: 'official-proj.firebasestorage.app',
        messagingSenderId: '9876543210',
        appId: '1:9876543210:web:deadbeef1234',
      });
    }
  });

  it('parseFirebaseConfigInput rejects protocol prefixes or whitespace in authDomain and projectId', () => {
    const withProtocol = parseFirebaseConfigInput(
      JSON.stringify({
        apiKey: 'AIzaTest',
        authDomain: 'https://demo.firebaseapp.com',
        projectId: 'demo',
        appId: '1:123:web:abc',
      }),
    );
    expect(withProtocol.ok).toBe(false);
    if (!withProtocol.ok) {
      expect(withProtocol.error).toContain('authDomain');
    }

    const withSpace = parseFirebaseConfigInput(
      JSON.stringify({
        apiKey: 'AIzaTest',
        authDomain: 'demo.firebaseapp.com',
        projectId: 'my demo project',
        appId: '1:123:web:abc',
      }),
    );
    expect(withSpace.ok).toBe(false);
    if (!withSpace.ok) {
      expect(withSpace.error).toContain('projectId');
    }
  });

  it('validateFirestoreStateSize blocks payloads exceeding 950 KB before Firestore setDoc', () => {
    expect(MAX_FIRESTORE_STATE_BYTES).toBe(950_000);
    const fresh = createDefaultUserState();
    const okResult = validateFirestoreStateSize(fresh);
    expect(okResult.ok).toBe(true);

    const hugeState: UserState = {
      ...fresh,
      attempts: Array.from({ length: 40 }, (_, idx) => ({
        id: `huge-${idx}`,
        createdAt: '2026-12-27T00:00:00.000Z',
        mode: 'full-200' as const,
        title: 'X'.repeat(25_000),
        source: 'builtin' as const,
        durationSeconds: 3600,
        answers: [],
      })),
    };
    const errResult = validateFirestoreStateSize(hugeState);
    expect(errResult.ok).toBe(false);
    if (!errResult.ok) {
      expect(errResult.error).toContain('1 MB');
    }
  });

  it('uses baked Firebase config by default and supports runtime override + clear via localStorage', () => {
    const initial = getActiveFirebaseConfig();
    expect(initial.source).toBe('baked');
    expect(initial.config?.projectId).toBe('toeic-700-studio');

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
    const reverted = getActiveFirebaseConfig();
    expect(reverted.source).toBe('baked');
    expect(reverted.config?.projectId).toBe('toeic-700-studio');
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
