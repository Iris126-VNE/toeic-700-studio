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
import {
  clearCloudConfig,
  connectGitHubSync,
  consumePairingHash,
  loadCloudConfig,
  pullCloudState,
  pushCloudState,
  saveCloudConfig,
  type CloudSyncConfig,
} from '../lib/cloudSync';
import { mergeUserStates } from '../lib/mergeState';
import { reviewSrsCard } from '../lib/srs';
import {
  STORAGE_KEY,
  createDefaultUserState,
  fetchLanInfo,
  listCustomPacks,
  loadUserState,
  saveUserState,
  type SyncMode,
} from '../lib/storage';
import type {
  AttemptRecord,
  BuiltSession,
  CustomPack,
  MistakeEntry,
  SrsRating,
  UserState,
} from '../types/toeic';

export type NavTab = 'library' | 'roadmap' | 'flashcards' | 'analytics' | 'settings';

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
  selectedTestId: string | null;
  setSelectedTestId: (id: string | null) => void;
  customPacks: CustomPack[];
  syncMode: SyncMode;
  cloudConfig: CloudSyncConfig | null;
  cloudError: string | null;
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
  connectCloud: (token: string) => Promise<{ ok: boolean; error?: string; created?: boolean }>;
  syncCloudNow: () => Promise<{ ok: boolean; error?: string }>;
  disconnectCloud: () => void;
}

const SAVE_DEBOUNCE_MS = 400;

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<UserState>(() => createDefaultUserState());
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<NavTab>('library');
  const [selectedTestId, setSelectedTestId] = useState<string | null>(null);
  const [customPacks, setCustomPacks] = useState<CustomPack[]>([]);
  const [syncMode, setSyncMode] = useState<SyncMode>('local');
  const [cloudConfig, setCloudConfig] = useState<CloudSyncConfig | null>(() => loadCloudConfig());
  const [cloudError, setCloudError] = useState<string | null>(null);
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
  const lanInfoRef = useRef<LanInfo | null>(lanInfo);

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);

  useEffect(() => {
    lanInfoRef.current = lanInfo;
  }, [lanInfo]);

  const clearPendingSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const persistState = useCallback(
    async (snapshot: UserState, seq: number, overwriteRemote = false) => {
      try {
        const result = await saveUserState(
          snapshot,
          undefined,
          overwriteRemote ? { overwriteRemote: true } : undefined,
        );
        if (!mountedRef.current || seq !== saveSeqRef.current) return;
        dirtyRef.current = false;
        if (result.mergedState) {
          const merged = result.mergedState;
          const changed =
            merged.updatedAt !== snapshot.updatedAt ||
            merged.attempts.length !== snapshot.attempts.length ||
            merged.completedRoadmapDays.length !== snapshot.completedRoadmapDays.length ||
            Object.keys(merged.mistakes).length !== Object.keys(snapshot.mistakes).length ||
            Object.keys(merged.srs).length !== Object.keys(snapshot.srs).length ||
            JSON.stringify(merged) !== JSON.stringify(snapshot);
          if (changed) {
            latestStateRef.current = merged;
            flushedStateRef.current = merged;
            setState(merged);
          }
        }
        setSyncMode(result.syncMode);
        setCloudConfig(loadCloudConfig());
        setCloudError(result.cloudError ?? null);
        setSaveStatus('saved');
      } catch {
        if (!mountedRef.current || seq !== saveSeqRef.current) return;
        setSaveStatus('error');
      }
    },
    [],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPendingSaveTimer();
    };
  }, [clearPendingSaveTimer]);

  // Hydrate user state (consuming any #sync= pairing link first), custom packs, and LAN info on startup.
  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const paired = consumePairingHash();
      if (paired && !cancelled) {
        setCloudConfig(paired);
      }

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
      lanInfoRef.current = info;
      setState(loaded.state);
      setSyncMode(loaded.syncMode);
      setCloudConfig(loadCloudConfig());
      setCloudError(loaded.cloudError ?? null);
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
      if (typeof fetch === 'function' && lanInfoRef.current !== null) {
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

  // Refresh cloud or LAN state when returning to an idle clean tab so stale tabs never overwrite newer progress.
  useEffect(() => {
    let syncInFlight = false;

    const syncFromRemoteIfNeeded = async () => {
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
        const activeCloud = loadCloudConfig();
        const loaded = await loadUserState();
        if (
          !mountedRef.current ||
          dirtyRef.current ||
          activeSessionRef.current !== null
        ) {
          return;
        }

        if (activeCloud) {
          setCloudConfig(loadCloudConfig());
          setCloudError(loaded.cloudError ?? null);
          setSyncMode(loaded.syncMode);
          if (loaded.syncMode === 'cloud') {
            latestStateRef.current = loaded.state;
            flushedStateRef.current = loaded.state;
            setState(loaded.state);
          }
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
        void syncFromRemoteIfNeeded();
      }
    };
    const onFocus = () => {
      void syncFromRemoteIfNeeded();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const mutateState = useCallback(
    (
      updater: (prev: UserState) => UserState,
      immediate = false,
      overwriteRemote = false,
    ) => {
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
        void persistState(next, seq, overwriteRemote);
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
      true,
    );
  }, [mutateState]);

  const mirrorToLocalAndLan = useCallback(async (snapshot: UserState) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage quota errors.
    }
    if (lanInfoRef.current !== null && typeof fetch === 'function') {
      try {
        await fetch('/api/state', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(snapshot),
        });
      } catch {
        // Ignore best-effort LAN mirror failure.
      }
    }
  }, []);

  const connectCloud = useCallback(
    async (token: string): Promise<{ ok: boolean; error?: string; created?: boolean }> => {
      setSaveStatus('saving');
      try {
        const result = await connectGitHubSync(token, latestStateRef.current);
        saveCloudConfig(result.config);
        clearPendingSaveTimer();
        dirtyRef.current = false;
        latestStateRef.current = result.state;
        flushedStateRef.current = result.state;
        await mirrorToLocalAndLan(result.state);
        if (mountedRef.current) {
          setCloudConfig(result.config);
          setCloudError(null);
          setState(result.state);
          setSyncMode('cloud');
          setSaveStatus('saved');
        }
        return { ok: true, created: result.created };
      } catch (err) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : 'Không thể kết nối GitHub Gist.';
        if (mountedRef.current) {
          setCloudError(message);
          setSaveStatus('saved');
        }
        return { ok: false, error: message };
      }
    },
    [clearPendingSaveTimer, mirrorToLocalAndLan],
  );

  const syncCloudNow = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const cfg = loadCloudConfig();
    if (!cfg) {
      return { ok: false, error: 'Chưa kết nối GitHub Gist.' };
    }
    setSaveStatus('saving');
    const pulled = await pullCloudState(cfg);
    if (!pulled.ok) {
      if (mountedRef.current) {
        setCloudError(pulled.error);
        setSaveStatus('saved');
      }
      return { ok: false, error: pulled.error };
    }

    const merged = mergeUserStates(latestStateRef.current, pulled.state);
    const pushed = await pushCloudState(cfg, merged);
    if (!pushed.ok) {
      if (mountedRef.current) {
        setCloudError(pushed.error);
        setSaveStatus('saved');
      }
      return { ok: false, error: pushed.error };
    }

    const updatedCfg: CloudSyncConfig = { ...cfg, lastSyncedAt: pushed.syncedAt };
    saveCloudConfig(updatedCfg);
    clearPendingSaveTimer();
    dirtyRef.current = false;
    latestStateRef.current = merged;
    flushedStateRef.current = merged;
    await mirrorToLocalAndLan(merged);

    if (mountedRef.current) {
      setCloudConfig(updatedCfg);
      setCloudError(null);
      setState(merged);
      setSyncMode('cloud');
      setSaveStatus('saved');
    }
    return { ok: true };
  }, [clearPendingSaveTimer, mirrorToLocalAndLan]);

  const disconnectCloud = useCallback(() => {
    clearCloudConfig();
    setCloudConfig(null);
    setCloudError(null);
    setSyncMode(lanInfoRef.current ? 'lan' : 'local');
  }, []);

  const value = useMemo<AppContextValue>(
    () => ({
      state,
      loading,
      activeTab,
      setActiveTab,
      selectedTestId,
      setSelectedTestId,
      customPacks,
      syncMode,
      cloudConfig,
      cloudError,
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
      connectCloud,
      syncCloudNow,
      disconnectCloud,
    }),
    [
      state,
      loading,
      activeTab,
      selectedTestId,
      customPacks,
      syncMode,
      cloudConfig,
      cloudError,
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
      connectCloud,
      syncCloudNow,
      disconnectCloud,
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
