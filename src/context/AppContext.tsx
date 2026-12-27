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
import {
  clearExamDraft,
  loadExamDraft,
  type ExamDraft,
} from '../lib/examDraft';
import {
  clearRuntimeFirebaseConfig,
  getActiveFirebaseConfig,
  hasMeaningfulProgress,
  parseFirebaseConfigInput,
  pullFirestoreUserState,
  pushFirestoreUserState,
  saveRuntimeFirebaseConfig,
  signInWithGoogleAccount,
  signOutGoogleAccount,
  subscribeGoogleAuth,
  type AuthUser,
  type FirebaseConfigSource,
} from '../lib/firebaseSync';
import { mergeUserStates } from '../lib/mergeState';
import { reviewSrsCard } from '../lib/srs';
import {
  createDefaultUserState,
  fetchLanInfo,
  getStateStorageKey,
  listCustomPacks,
  loadUserState,
  readLocalUserState,
  saveUserState,
  writeLocalUserState,
  type SyncMode,
} from '../lib/storage';
import type {
  AttemptRecord,
  BuiltSession,
  CustomPack,
  MistakeEntry,
  SrsCard,
  SrsRating,
  UserState,
} from '../types/toeic';

export type NavTab = 'library' | 'roadmap' | 'flashcards' | 'analytics' | 'settings';

export type ToastTone = 'ok' | 'info' | 'warn';

export type ToastState = {
  id: number;
  message: string;
  tone: ToastTone;
};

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
  authUser: AuthUser | null;
  authBusy: boolean;
  authError: string | null;
  firebaseConfigSource: FirebaseConfigSource;
  googleLastSyncedAt: string | null;
  guestHasProgressToImport: boolean;
  saveStatus: 'saved' | 'saving' | 'error';
  lanInfo: LanInfo | null;
  activeSession: BuiltSession | null;
  activeDraft: ExamDraft | null;
  savedDraft: ExamDraft | null;
  toast: ToastState | null;
  showToast: (message: string, tone?: ToastTone) => void;
  dismissToast: () => void;
  startSession: (session: BuiltSession) => void;
  resumeSavedDraft: () => void;
  discardSavedDraft: () => void;
  refreshSavedDraft: () => void;
  exitSession: () => void;
  recordAttempt: (attempt: AttemptRecord, roadmapDay?: number) => void;
  toggleTheme: () => void;
  setFontSize: (size: 15 | 17 | 19) => void;
  recordSrsReview: (cardId: string, rating: SrsRating) => void;
  addCustomSrsCard: (card: Omit<SrsCard, 'id'>) => SrsCard;
  deleteCustomSrsCard: (cardId: string) => void;
  refreshPacks: () => Promise<void>;
  replaceState: (next: UserState) => void;
  resetProgress: () => void;
  connectCloud: (token: string) => Promise<{ ok: boolean; error?: string; created?: boolean }>;
  syncCloudNow: () => Promise<{ ok: boolean; error?: string }>;
  disconnectCloud: () => void;
  signInWithGoogle: () => Promise<{ ok: boolean; error?: string }>;
  switchGoogleAccount: () => Promise<{ ok: boolean; error?: string }>;
  signOutGoogle: () => Promise<void>;
  importGuestProgressToAccount: () => Promise<void>;
  dismissGuestImport: () => void;
  applyFirebaseConfigInput: (rawText: string) => Promise<{ ok: boolean; error?: string }>;
  removeRuntimeFirebaseConfig: () => Promise<void>;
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
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [firebaseConfigSource, setFirebaseConfigSource] = useState<FirebaseConfigSource>(
    () => getActiveFirebaseConfig().source,
  );
  const [firebaseConfigVersion, setFirebaseConfigVersion] = useState(0);
  const [googleLastSyncedAt, setGoogleLastSyncedAt] = useState<string | null>(null);
  const [guestHasProgressToImport, setGuestHasProgressToImport] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [lanInfo, setLanInfo] = useState<LanInfo | null>(null);
  const [activeSession, setActiveSession] = useState<BuiltSession | null>(null);
  const [activeDraft, setActiveDraft] = useState<ExamDraft | null>(null);
  const [savedDraft, setSavedDraft] = useState<ExamDraft | null>(() => loadExamDraft(null));
  const [toast, setToast] = useState<ToastState | null>(null);

  const mountedRef = useRef(true);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastSeqRef = useRef(0);
  const hydratedRef = useRef(false);
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveSeqRef = useRef(0);
  const authLoadSeqRef = useRef(0);
  const latestStateRef = useRef<UserState>(state);
  const flushedStateRef = useRef<UserState | null>(null);
  const activeSessionRef = useRef<BuiltSession | null>(activeSession);
  const lanInfoRef = useRef<LanInfo | null>(lanInfo);
  const authUserRef = useRef<AuthUser | null>(authUser);
  const dismissedGuestImportUidsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    activeSessionRef.current = activeSession;
  }, [activeSession]);

  useEffect(() => {
    lanInfoRef.current = lanInfo;
  }, [lanInfo]);

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  const clearPendingSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const persistState = useCallback(
    async (
      snapshot: UserState,
      seq: number,
      overwriteRemote = false,
      targetUser: AuthUser | null = authUserRef.current,
    ) => {
      try {
        const result = await saveUserState(snapshot, undefined, {
          ...(overwriteRemote ? { overwriteRemote: true } : {}),
          ...(targetUser ? { uid: targetUser.uid, email: targetUser.email } : {}),
        });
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
        if (targetUser) {
          if (result.syncMode === 'google' && !result.cloudError) {
            setGoogleLastSyncedAt(new Date().toISOString());
          }
        } else {
          setCloudConfig(loadCloudConfig());
        }
        setCloudError(result.cloudError ?? null);
        setSaveStatus('saved');
      } catch {
        if (!mountedRef.current || seq !== saveSeqRef.current) return;
        setSaveStatus('error');
      }
    },
    [],
  );

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearToastTimer();
    if (mountedRef.current) {
      setToast(null);
    }
  }, [clearToastTimer]);

  const showToast = useCallback(
    (message: string, tone: ToastTone = 'ok') => {
      clearToastTimer();
      const nextId = ++toastSeqRef.current;
      if (mountedRef.current) {
        setToast({ id: nextId, message, tone });
      }
      toastTimerRef.current = setTimeout(() => {
        toastTimerRef.current = null;
        if (mountedRef.current) {
          setToast((prev) => (prev?.id === nextId ? null : prev));
        }
      }, 2600);
    },
    [clearToastTimer],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPendingSaveTimer();
      clearToastTimer();
    };
  }, [clearPendingSaveTimer, clearToastTimer]);

  // Hydrate custom packs and LAN info independently on startup.
  useEffect(() => {
    let cancelled = false;

    async function hydrateMeta() {
      const [packs, info] = await Promise.all([listCustomPacks(), fetchLanInfo()]);
      if (cancelled) return;
      lanInfoRef.current = info;
      setCustomPacks(packs);
      setLanInfo(info);
    }

    void hydrateMeta();

    return () => {
      cancelled = true;
    };
  }, []);

  // Synchronously wipe active account memory/session so previous account data never flashes or leaks.
  const resetToAccountScope = useCallback(
    (targetUser: AuthUser | null) => {
      hydratedRef.current = false;
      dirtyRef.current = false;
      clearPendingSaveTimer();
      saveSeqRef.current += 1;
      activeSessionRef.current = null;
      setActiveSession(null);
      setActiveDraft(null);
      setSavedDraft(loadExamDraft(targetUser?.uid ?? null));

      const immediateLocal = readLocalUserState(targetUser?.uid ?? null);
      latestStateRef.current = immediateLocal;
      flushedStateRef.current = immediateLocal;
      setState(immediateLocal);
      setGuestHasProgressToImport(false);
      setGoogleLastSyncedAt(null);
      setCloudError(null);
      setSaveStatus('saved');
      setLoading(true);
    },
    [clearPendingSaveTimer],
  );

  // Load state strictly scoped to the active Google UID (or Guest mode when null).
  const loadScopedState = useCallback(
    async (targetUser: AuthUser | null) => {
      const reqSeq = ++authLoadSeqRef.current;
      resetToAccountScope(targetUser);

      if (!targetUser) {
        const paired = consumePairingHash();
        if (paired && mountedRef.current) {
          setCloudConfig(paired);
        }
        const loaded = await loadUserState();
        if (!mountedRef.current || reqSeq !== authLoadSeqRef.current) return;
        hydratedRef.current = true;
        dirtyRef.current = false;
        latestStateRef.current = loaded.state;
        flushedStateRef.current = loaded.state;
        setState(loaded.state);
        setSyncMode(loaded.syncMode);
        setCloudConfig(loadCloudConfig());
        setCloudError(loaded.cloudError ?? null);
        setGuestHasProgressToImport(false);
        setGoogleLastSyncedAt(null);
        setSaveStatus('saved');
        setLoading(false);
        return;
      }

      const loaded = await loadUserState(undefined, {
        uid: targetUser.uid,
        email: targetUser.email,
      });
      if (!mountedRef.current || reqSeq !== authLoadSeqRef.current) return;

      hydratedRef.current = true;
      dirtyRef.current = false;
      latestStateRef.current = loaded.state;
      flushedStateRef.current = loaded.state;
      setState(loaded.state);
      setSyncMode(loaded.syncMode);
      setCloudError(loaded.cloudError ?? null);
      if (loaded.syncMode === 'google' && !loaded.cloudError) {
        setGoogleLastSyncedAt(new Date().toISOString());
      } else {
        setGoogleLastSyncedAt(null);
      }

      const guestLocal = readLocalUserState(null);
      const shouldOfferGuestImport =
        loaded.syncMode === 'google' &&
        !loaded.cloudError &&
        !loaded.remoteExisted &&
        !hasMeaningfulProgress(loaded.state) &&
        hasMeaningfulProgress(guestLocal) &&
        !dismissedGuestImportUidsRef.current.has(targetUser.uid);
      setGuestHasProgressToImport(shouldOfferGuestImport);

      setSaveStatus('saved');
      setLoading(false);
    },
    [resetToAccountScope],
  );

  // Subscribe to Firebase Google Auth and re-subscribe whenever runtime Firebase config changes.
  useEffect(() => {
    const activeSource = getActiveFirebaseConfig().source;
    setFirebaseConfigSource(activeSource);

    let receivedFirst = false;
    const unsubscribe = subscribeGoogleAuth(
      (nextUser) => {
        const prevUser = authUserRef.current;
        const accountChanged = prevUser?.uid !== nextUser?.uid;

        // Flush dirty state synchronously into the PREVIOUS account's local namespace before switching.
        if (hydratedRef.current && dirtyRef.current && accountChanged) {
          try {
            writeLocalUserState(latestStateRef.current, prevUser?.uid ?? null);
          } catch {
            // Ignore storage errors during account transition.
          }
        }

        authUserRef.current = nextUser;
        if (mountedRef.current) {
          setAuthUser(nextUser);
          if (nextUser) {
            setAuthError(null);
          }
        }

        if (!receivedFirst || accountChanged) {
          receivedFirst = true;
          if (accountChanged) {
            resetToAccountScope(nextUser);
          }
          void loadScopedState(nextUser);
        }
      },
      (message) => {
        if (mountedRef.current) {
          setAuthError(message);
        }
      },
    );

    return () => {
      unsubscribe();
    };
  }, [firebaseConfigVersion, loadScopedState, resetToAccountScope]);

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
    const targetUser = authUserRef.current;
    setSaveStatus('saving');

    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      flushedStateRef.current = state;
      void persistState(state, seq, false, targetUser);
    }, SAVE_DEBOUNCE_MS);
  }, [state, clearPendingSaveTimer, persistState]);

  // Best-effort synchronous per-UID localStorage (+ keepalive LAN flush ONLY in guest mode) when tab hides or unloads.
  useEffect(() => {
    const flushOnUnload = () => {
      if (!hydratedRef.current || !dirtyRef.current) return;
      const snapshot = latestStateRef.current;
      const activeUser = authUserRef.current;
      try {
        window.localStorage.setItem(
          getStateStorageKey(activeUser?.uid ?? null),
          JSON.stringify(snapshot),
        );
      } catch {
        // Ignore storage errors during unload.
      }
      if (!activeUser && typeof fetch === 'function' && lanInfoRef.current !== null) {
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

  // Refresh Firestore (when signed in) or Gist/LAN state (when guest) when returning to an idle clean tab.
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
        const activeUser = authUserRef.current;
        if (activeUser) {
          const loaded = await loadUserState(undefined, {
            uid: activeUser.uid,
            email: activeUser.email,
          });
          if (
            !mountedRef.current ||
            dirtyRef.current ||
            activeSessionRef.current !== null ||
            authUserRef.current?.uid !== activeUser.uid
          ) {
            return;
          }
          setCloudError(loaded.cloudError ?? null);
          setSyncMode(loaded.syncMode);
          if (loaded.syncMode === 'google') {
            latestStateRef.current = loaded.state;
            flushedStateRef.current = loaded.state;
            setState(loaded.state);
            if (!loaded.cloudError) {
              setGoogleLastSyncedAt(new Date().toISOString());
            }
          }
          return;
        }

        const activeCloud = loadCloudConfig();
        const loaded = await loadUserState();
        if (
          !mountedRef.current ||
          dirtyRef.current ||
          activeSessionRef.current !== null ||
          authUserRef.current !== null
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
      if (!hydratedRef.current) {
        return;
      }

      const next = updater(latestStateRef.current);
      latestStateRef.current = next;
      dirtyRef.current = true;
      const seq = ++saveSeqRef.current;
      setState(next);

      if (immediate) {
        clearPendingSaveTimer();
        flushedStateRef.current = next;
        setSaveStatus('saving');
        void persistState(next, seq, overwriteRemote, authUserRef.current);
      }
    },
    [clearPendingSaveTimer, persistState],
  );

  const refreshSavedDraft = useCallback(() => {
    if (mountedRef.current) {
      setSavedDraft(loadExamDraft(authUserRef.current?.uid ?? null));
    }
  }, []);

  const startSession = useCallback((session: BuiltSession) => {
    setActiveDraft(null);
    activeSessionRef.current = session;
    setActiveSession(session);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const resumeSavedDraft = useCallback(() => {
    const draft = loadExamDraft(authUserRef.current?.uid ?? null);
    if (!draft) {
      setSavedDraft(null);
      showToast('Không còn bản nháp hợp lệ để tiếp tục.', 'warn');
      return;
    }
    setActiveDraft(draft);
    activeSessionRef.current = draft.session;
    setActiveSession(draft.session);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [showToast]);

  const discardSavedDraft = useCallback(() => {
    clearExamDraft(authUserRef.current?.uid ?? null);
    setSavedDraft(null);
    showToast('Đã hủy bản nháp bài thi.', 'info');
  }, [showToast]);

  const exitSession = useCallback(() => {
    activeSessionRef.current = null;
    setActiveSession(null);
    setActiveDraft(null);
    setSavedDraft(loadExamDraft(authUserRef.current?.uid ?? null));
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

  const addCustomSrsCard = useCallback(
    (cardInput: Omit<SrsCard, 'id'>): SrsCard => {
      const newCard: SrsCard = {
        ...cardInput,
        id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        front: cardInput.front.trim(),
        back: cardInput.back.trim(),
        vnMeaning: cardInput.vnMeaning.trim(),
        exampleEn: cardInput.exampleEn.trim(),
        partFocus: cardInput.partFocus.length > 0 ? cardInput.partFocus : [5, 7],
      };
      const nowIso = new Date().toISOString();
      mutateState((prev) => ({
        ...prev,
        customSrsCards: [newCard, ...(prev.customSrsCards ?? [])],
        updatedAt: nowIso,
      }));
      return newCard;
    },
    [mutateState],
  );

  const deleteCustomSrsCard = useCallback(
    (cardId: string) => {
      const nowIso = new Date().toISOString();
      mutateState((prev) => {
        const nextCards = (prev.customSrsCards ?? []).filter((c) => c.id !== cardId);
        const nextSrs = { ...prev.srs };
        delete nextSrs[cardId];
        const nextTombstones = {
          ...(prev.deletedCustomSrsCardIds ?? {}),
          [cardId]: nowIso,
        };
        return {
          ...prev,
          customSrsCards: nextCards.length > 0 ? nextCards : undefined,
          deletedCustomSrsCardIds: nextTombstones,
          srs: nextSrs,
          updatedAt: nowIso,
        };
      });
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
    writeLocalUserState(snapshot, null);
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
      if (authUserRef.current !== null) {
        return {
          ok: false,
          error:
            'Đang đăng nhập bằng Gmail. Vui lòng đăng xuất Google trước khi kết nối đồng bộ GitHub Gist.',
        };
      }
      setSaveStatus('saving');
      try {
        const result = await connectGitHubSync(token, latestStateRef.current);
        saveCloudConfig(result.config);
        clearPendingSaveTimer();
        saveSeqRef.current += 1;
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
    const activeUser = authUserRef.current;
    if (activeUser) {
      setSaveStatus('saving');
      const pulled = await pullFirestoreUserState(activeUser.uid);
      if (!pulled.ok) {
        if (mountedRef.current) {
          setCloudError(pulled.error);
          setSyncMode('local');
          setSaveStatus('saved');
        }
        return { ok: false, error: pulled.error };
      }

      const merged = pulled.state
        ? mergeUserStates(latestStateRef.current, pulled.state)
        : latestStateRef.current;
      const pushed = await pushFirestoreUserState(activeUser.uid, merged, activeUser.email);
      if (!pushed.ok) {
        if (mountedRef.current) {
          setCloudError(pushed.error);
          setSyncMode('local');
          setSaveStatus('saved');
        }
        return { ok: false, error: pushed.error };
      }

      clearPendingSaveTimer();
      saveSeqRef.current += 1;
      dirtyRef.current = false;
      latestStateRef.current = merged;
      flushedStateRef.current = merged;
      writeLocalUserState(merged, activeUser.uid);

      if (mountedRef.current && authUserRef.current?.uid === activeUser.uid) {
        setState(merged);
        setCloudError(null);
        setSyncMode('google');
        setGoogleLastSyncedAt(pushed.syncedAt);
        setSaveStatus('saved');
      }
      return { ok: true };
    }

    const cfg = loadCloudConfig();
    if (!cfg) {
      return { ok: false, error: 'Chưa kết nối tài khoản đồng bộ đám mây.' };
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
    if (authUserRef.current !== null) {
      return;
    }
    clearCloudConfig();
    setCloudConfig(null);
    setCloudError(null);
    setSyncMode(lanInfoRef.current ? 'lan' : 'local');
  }, []);

  const flushActiveUserBeforeAuthChange = useCallback(async () => {
    const prevUser = authUserRef.current;
    if (!prevUser || !hydratedRef.current) return;
    if (saveTimerRef.current !== null || dirtyRef.current) {
      clearPendingSaveTimer();
      saveSeqRef.current += 1;
      const snapshot = latestStateRef.current;
      flushedStateRef.current = snapshot;
      dirtyRef.current = false;
      try {
        await saveUserState(snapshot, undefined, {
          uid: prevUser.uid,
          email: prevUser.email,
        });
      } catch {
        writeLocalUserState(snapshot, prevUser.uid);
      }
    }
  }, [clearPendingSaveTimer]);

  const signInWithGoogle = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (getActiveFirebaseConfig().source === 'none') {
      const msg = 'Chưa cấu hình Firebase. Vui lòng dán firebaseConfig trong mục Cài đặt.';
      setAuthError(msg);
      return { ok: false, error: msg };
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      await flushActiveUserBeforeAuthChange();
      const result = await signInWithGoogleAccount({ forceAccountPicker: true });
      if (result.redirecting) {
        return { ok: true };
      }
      return { ok: true };
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Không thể đăng nhập bằng Google. Vui lòng thử lại.';
      if (mountedRef.current) {
        setAuthError(message);
      }
      return { ok: false, error: message };
    } finally {
      if (mountedRef.current) {
        setAuthBusy(false);
      }
    }
  }, [flushActiveUserBeforeAuthChange]);

  const switchGoogleAccount = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    return signInWithGoogle();
  }, [signInWithGoogle]);

  const signOutGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await flushActiveUserBeforeAuthChange();
      if (activeSessionRef.current) {
        activeSessionRef.current = null;
        setActiveSession(null);
      }
      await signOutGoogleAccount();
      // If auth listener didn't fire (e.g. missing app), manually restore guest state cleanly.
      if (!authUserRef.current && mountedRef.current) {
        setGuestHasProgressToImport(false);
        setGoogleLastSyncedAt(null);
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Không thể đăng xuất lúc này. Vui lòng thử lại.';
      if (mountedRef.current) {
        setAuthError(message);
      }
    } finally {
      if (mountedRef.current) {
        setAuthBusy(false);
      }
    }
  }, [flushActiveUserBeforeAuthChange]);

  const importGuestProgressToAccount = useCallback(async () => {
    const activeUser = authUserRef.current;
    if (!activeUser) return;

    const guestState = readLocalUserState(null);
    const merged: UserState = {
      ...mergeUserStates(latestStateRef.current, guestState),
      updatedAt: new Date().toISOString(),
    };

    clearPendingSaveTimer();
    const seq = ++saveSeqRef.current;
    latestStateRef.current = merged;
    flushedStateRef.current = merged;
    dirtyRef.current = false;
    setState(merged);
    setGuestHasProgressToImport(false);
    setSaveStatus('saving');

    await persistState(merged, seq, false, activeUser);
  }, [clearPendingSaveTimer, persistState]);

  const dismissGuestImport = useCallback(() => {
    const activeUser = authUserRef.current;
    if (activeUser) {
      dismissedGuestImportUidsRef.current.add(activeUser.uid);
    }
    setGuestHasProgressToImport(false);
  }, []);

  const applyFirebaseConfigInput = useCallback(
    async (rawText: string): Promise<{ ok: boolean; error?: string }> => {
      const parsed = parseFirebaseConfigInput(rawText);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }
      if (authUserRef.current) {
        await signOutGoogle();
      }
      saveRuntimeFirebaseConfig(parsed.config);
      setAuthError(null);
      setFirebaseConfigSource(getActiveFirebaseConfig().source);
      setFirebaseConfigVersion((v) => v + 1);
      return { ok: true };
    },
    [signOutGoogle],
  );

  const removeRuntimeFirebaseConfig = useCallback(async () => {
    if (authUserRef.current) {
      await signOutGoogle();
    }
    clearRuntimeFirebaseConfig();
    setAuthError(null);
    setGoogleLastSyncedAt(null);
    setGuestHasProgressToImport(false);
    setFirebaseConfigSource(getActiveFirebaseConfig().source);
    setFirebaseConfigVersion((v) => v + 1);
  }, [signOutGoogle]);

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
      authUser,
      authBusy,
      authError,
      firebaseConfigSource,
      googleLastSyncedAt,
      guestHasProgressToImport,
      saveStatus,
      lanInfo,
      activeSession,
      activeDraft,
      savedDraft,
      toast,
      showToast,
      dismissToast,
      startSession,
      resumeSavedDraft,
      discardSavedDraft,
      refreshSavedDraft,
      exitSession,
      recordAttempt,
      toggleTheme,
      setFontSize,
      recordSrsReview,
      addCustomSrsCard,
      deleteCustomSrsCard,
      refreshPacks,
      replaceState,
      resetProgress,
      connectCloud,
      syncCloudNow,
      disconnectCloud,
      signInWithGoogle,
      switchGoogleAccount,
      signOutGoogle,
      importGuestProgressToAccount,
      dismissGuestImport,
      applyFirebaseConfigInput,
      removeRuntimeFirebaseConfig,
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
      authUser,
      authBusy,
      authError,
      firebaseConfigSource,
      googleLastSyncedAt,
      guestHasProgressToImport,
      saveStatus,
      lanInfo,
      activeSession,
      activeDraft,
      savedDraft,
      toast,
      showToast,
      dismissToast,
      startSession,
      resumeSavedDraft,
      discardSavedDraft,
      refreshSavedDraft,
      exitSession,
      recordAttempt,
      toggleTheme,
      setFontSize,
      recordSrsReview,
      addCustomSrsCard,
      deleteCustomSrsCard,
      refreshPacks,
      replaceState,
      resetProgress,
      connectCloud,
      syncCloudNow,
      disconnectCloud,
      signInWithGoogle,
      switchGoogleAccount,
      signOutGoogle,
      importGuestProgressToAccount,
      dismissGuestImport,
      applyFirebaseConfigInput,
      removeRuntimeFirebaseConfig,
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
