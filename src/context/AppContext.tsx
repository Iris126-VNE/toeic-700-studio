import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { reviewSrsCard } from '../lib/srs';
import {
  STORAGE_KEY,
  createDefaultUserState,
  fetchLanInfo,
  listCustomPacks,
  loadUserState,
  saveUserState,
} from '../lib/storage';
import type {
  AttemptRecord,
  BuiltSession,
  CustomPack,
  MistakeEntry,
  SrsRating,
  UserState,
} from '../types/toeic';

export type NavTab = 'today' | 'drills' | 'exams' | 'review' | 'settings';

export type LanInfo = {
  port: number;
  lanUrls: string[];
  dataDir: string;
};

export interface AppContextValue {
  state: UserState;
  loading: boolean;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  customPacks: CustomPack[];
  syncMode: 'lan' | 'local';
  saveStatus: 'saved' | 'saving' | 'error';
  lanInfo: LanInfo | null;
  activeSession: BuiltSession | null;
  startSession: (session: BuiltSession) => void;
  exitSession: () => void;
  recordAttempt: (attempt: AttemptRecord, roadmapDay?: number) => void;
  toggleTheme: () => void;
  setFontSize: (size: 15 | 17 | 19) => void;
  recordSrsReview: (cardId: string, rating: SrsRating) => void;
  refreshPacks: () => Promise<void>;
  replaceState: (next: UserState) => void;
  resetProgress: () => void;
}

const SAVE_DEBOUNCE_MS = 400;

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<UserState>(() => createDefaultUserState());
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [customPacks, setCustomPacks] = useState<CustomPack[]>([]);
  const [syncMode, setSyncMode] = useState<'lan' | 'local'>('local');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [lanInfo, setLanInfo] = useState<LanInfo | null>(null);
  const [activeSession, setActiveSession] = useState<BuiltSession | null>(null);

  const mountedRef = useRef(true);
  const hydratedRef = useRef(false);
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveSeqRef = useRef(0);
  const latestStateRef = useRef<UserState>(state);
  const flushedStateRef = useRef<UserState | null>(null);
  const activeSessionRef = useRef<BuiltSession | null>(activeSession);

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);

  const clearPendingSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const persistState = useCallback(async (snapshot: UserState, seq: number) => {
    try {
      const result = await saveUserState(snapshot);
      if (!mountedRef.current || seq !== saveSeqRef.current) return;
      dirtyRef.current = false;
      setSyncMode(result.syncMode);
      setSaveStatus('saved');
    } catch {
      if (!mountedRef.current || seq !== saveSeqRef.current) return;
      setSaveStatus('error');
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPendingSaveTimer();
    };
  }, [clearPendingSaveTimer]);

  // Hydrate user state, custom packs, and LAN info on startup.
  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const [loaded, packs, info] = await Promise.all([
        loadUserState(),
        listCustomPacks(),
        fetchLanInfo(),
      ]);

      if (cancelled) return;

      hydratedRef.current = true;
      dirtyRef.current = false;
      latestStateRef.current = loaded.state;
      flushedStateRef.current = loaded.state;
      setState(loaded.state);
      setSyncMode(loaded.syncMode);
      setCustomPacks(packs);
      setLanInfo(info);
      setSaveStatus('saved');
      setLoading(false);
    }

    void hydrate();

    return () => {
      cancelled = true;
    };
  }, []);

  // Sync theme and adjustable study font size to the document root.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = state.theme;
    root.style.colorScheme = state.theme;
    root.style.setProperty('--study-font-size', `${state.fontSize}px`);
  }, [state.theme, state.fontSize]);

  // Persist user mutations with a 400ms debounce (skipped if already flushed immediately).
  useEffect(() => {
    if (!hydratedRef.current || !dirtyRef.current) {
      return;
    }
    if (flushedStateRef.current === state) {
      return;
    }

    clearPendingSaveTimer();
    const seq = saveSeqRef.current;
    setSaveStatus('saving');

    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      flushedStateRef.current = state;
      void persistState(state, seq);
    }, SAVE_DEBOUNCE_MS);
  }, [state, clearPendingSaveTimer, persistState]);

  // Best-effort synchronous localStorage + keepalive LAN flush when tab hides or unloads.
  useEffect(() => {
    const flushOnUnload = () => {
      if (!hydratedRef.current || !dirtyRef.current) return;
      const snapshot = latestStateRef.current;
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      } catch {
        // Ignore storage errors during unload.
      }
      if (typeof fetch === 'function') {
        try {
          void fetch('/api/state', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(snapshot),
            keepalive: true,
          }).catch(() => {});
        } catch {
          // Ignore unload fetch errors.
        }
      }
    };

    window.addEventListener('pagehide', flushOnUnload);
    window.addEventListener('beforeunload', flushOnUnload);
    return () => {
      window.removeEventListener('pagehide', flushOnUnload);
      window.removeEventListener('beforeunload', flushOnUnload);
    };
  }, []);

  // Refresh server state when returning to an idle clean tab so a stale PC tab never overwrites phone progress.
  useEffect(() => {
    let syncInFlight = false;

    const syncFromServerIfNewer = async () => {
      if (
        !hydratedRef.current ||
        dirtyRef.current ||
        activeSessionRef.current !== null ||
        syncInFlight
      ) {
        return;
      }
      syncInFlight = true;
      try {
        const loaded = await loadUserState();
        if (
          !mountedRef.current ||
          dirtyRef.current ||
          activeSessionRef.current !== null
        ) {
          return;
        }
        if (loaded.syncMode !== 'lan') return;
        const serverMs = Date.parse(loaded.state.updatedAt);
        const currentMs = Date.parse(latestStateRef.current.updatedAt);
        const isNewer =
          !Number.isNaN(serverMs) && !Number.isNaN(currentMs)
            ? serverMs > currentMs
            : loaded.state.updatedAt > latestStateRef.current.updatedAt;
        if (isNewer) {
          latestStateRef.current = loaded.state;
          flushedStateRef.current = loaded.state;
          setSyncMode(loaded.syncMode);
          setState(loaded.state);
        }
      } finally {
        syncInFlight = false;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncFromServerIfNewer();
      }
    };
    const onFocus = () => {
      void syncFromServerIfNewer();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const mutateState = useCallback(
    (updater: (prev: UserState) => UserState, immediate = false) => {
      const next = updater(latestStateRef.current);
      latestStateRef.current = next;
      dirtyRef.current = true;
      const seq = ++saveSeqRef.current;
      setState(next);

      if (!hydratedRef.current) {
        return;
      }

      if (immediate) {
        clearPendingSaveTimer();
        flushedStateRef.current = next;
        setSaveStatus('saving');
        void persistState(next, seq);
      }
    },
    [clearPendingSaveTimer, persistState],
  );

  const startSession = useCallback((session: BuiltSession) => {
    activeSessionRef.current = session;
    setActiveSession(session);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const exitSession = useCallback(() => {
    activeSessionRef.current = null;
    setActiveSession(null);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const recordAttempt = useCallback(
    (attempt: AttemptRecord, roadmapDay?: number) => {
      const nowIso = new Date().toISOString();

      mutateState((prev) => {
        const nextMistakes: Record<string, MistakeEntry> = { ...prev.mistakes };

        for (const ans of attempt.answers) {
          const existing = nextMistakes[ans.questionId];
          if (!ans.correct) {
            nextMistakes[ans.questionId] = {
              questionId: ans.questionId,
              part: ans.part,
              trapType: ans.trapType,
              source: ans.source,
              packId: ans.packId,
              wrongCount: existing ? existing.wrongCount + 1 : 1,
              consecutiveCorrect: 0,
              mastered: false,
              lastSeenAt: nowIso,
            };
          } else if (existing) {
            const nextConsecutive = existing.consecutiveCorrect + 1;
            nextMistakes[ans.questionId] = {
              ...existing,
              consecutiveCorrect: nextConsecutive,
              mastered: nextConsecutive >= 2,
              lastSeenAt: nowIso,
            };
          }
        }

        let nextCompletedDays = prev.completedRoadmapDays;
        if (
          typeof roadmapDay === 'number' &&
          Number.isFinite(roadmapDay) &&
          roadmapDay >= 1 &&
          roadmapDay <= 56 &&
          !prev.completedRoadmapDays.includes(roadmapDay)
        ) {
          nextCompletedDays = [...prev.completedRoadmapDays, roadmapDay].sort((a, b) => a - b);
        }

        return {
          ...prev,
          attempts: [...prev.attempts, attempt],
          mistakes: nextMistakes,
          completedRoadmapDays: nextCompletedDays,
          updatedAt: nowIso,
        };
      }, true);
    },
    [mutateState],
  );

  const toggleTheme = useCallback(() => {
    mutateState((prev) => ({
      ...prev,
      theme: prev.theme === 'light' ? 'dark' : 'light',
      updatedAt: new Date().toISOString(),
    }));
  }, [mutateState]);

  const setFontSize = useCallback(
    (size: 15 | 17 | 19) => {
      mutateState((prev) => ({
        ...prev,
        fontSize: size,
        updatedAt: new Date().toISOString(),
      }));
    },
    [mutateState],
  );

  const recordSrsReview = useCallback(
    (cardId: string, rating: SrsRating) => {
      const nowIso = new Date().toISOString();
      mutateState((prev) => ({
        ...prev,
        srs: {
          ...prev.srs,
          [cardId]: reviewSrsCard(prev.srs[cardId], cardId, rating, nowIso),
        },
        updatedAt: nowIso,
      }));
    },
    [mutateState],
  );

  const refreshPacks = useCallback(async () => {
    const packs = await listCustomPacks();
    if (mountedRef.current) {
      setCustomPacks(packs);
    }
  }, []);

  const replaceState = useCallback(
    (next: UserState) => {
      mutateState(
        () => ({
          ...next,
          updatedAt: next.updatedAt || new Date().toISOString(),
        }),
        true,
      );
    },
    [mutateState],
  );

  const resetProgress = useCallback(() => {
    mutateState(
      (prev) => ({
        ...createDefaultUserState(),
        theme: prev.theme,
        fontSize: prev.fontSize,
        updatedAt: new Date().toISOString(),
      }),
      true,
    );
  }, [mutateState]);

  const value = useMemo<AppContextValue>(
    () => ({
      state,
      loading,
      activeTab,
      setActiveTab,
      customPacks,
      syncMode,
      saveStatus,
      lanInfo,
      activeSession,
      startSession,
      exitSession,
      recordAttempt,
      toggleTheme,
      setFontSize,
      recordSrsReview,
      refreshPacks,
      replaceState,
      resetProgress,
    }),
    [
      state,
      loading,
      activeTab,
      customPacks,
      syncMode,
      saveStatus,
      lanInfo,
      activeSession,
      startSession,
      exitSession,
      recordAttempt,
      toggleTheme,
      setFontSize,
      recordSrsReview,
      refreshPacks,
      replaceState,
      resetProgress,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside <AppProvider>');
  }
  return ctx;
}
