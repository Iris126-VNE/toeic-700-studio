import type {
  AudioTurn,
  CustomPack,
  CustomPackSummary,
  UserState,
} from '../types/toeic';

import {
  loadCloudConfig,
  pullCloudState,
  pushCloudState,
  saveCloudConfig,
} from './cloudSync';
import {
  hasMeaningfulProgress,
  pullFirestoreUserState,
  pushFirestoreUserState,
} from './firebaseSync';
import {
  createDefaultUserState,
  mergeUserStates,
  normalizeUserState,
} from './mergeState';

export { createDefaultUserState };

export type SyncMode = 'google' | 'cloud' | 'lan' | 'local';

export const STORAGE_KEY = 'toeic700_state_v1';
const PACKS_CACHE_KEY = 'toeic700_custom_packs_v1';

export function getStateStorageKey(uid?: string | null): string {
  return uid ? `toeic700_state_v1_u_${uid}` : STORAGE_KEY;
}

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function readJsonStorage<T>(key: string): T | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJsonStorage(key: string, value: unknown): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode security errors cleanly.
  }
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',')}}`;
}

function getFetch(fetchImpl?: typeof fetch): typeof fetch | null {
  const fn = fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined);
  return typeof fn === 'function' ? fn : null;
}

export function readLocalUserState(uid?: string | null): UserState {
  return normalizeUserState(readJsonStorage<unknown>(getStateStorageKey(uid)));
}

export function writeLocalUserState(state: UserState, uid?: string | null): void {
  writeJsonStorage(getStateStorageKey(uid), normalizeUserState(state));
}

export type RemotePullFn = (
  uid: string,
) => Promise<{ ok: true; state: UserState | null } | { ok: false; error: string }>;

export type RemotePushFn = (
  uid: string,
  state: UserState,
  email?: string | null,
) => Promise<{ ok: true; syncedAt: string } | { ok: false; error: string }>;

export type LoadUserStateOptions = {
  uid?: string | null;
  email?: string | null;
  pullRemote?: RemotePullFn;
  pushRemote?: RemotePushFn;
};

export type SaveUserStateOptions = {
  overwriteRemote?: boolean;
  uid?: string | null;
  email?: string | null;
  pullRemote?: RemotePullFn;
  pushRemote?: RemotePushFn;
};

export async function loadUserState(
  fetchImpl?: typeof fetch,
  options?: LoadUserStateOptions,
): Promise<{
  state: UserState;
  syncMode: SyncMode;
  cloudError?: string;
  remoteExisted?: boolean;
}> {
  const uid = options?.uid ? options.uid.trim() : '';
  if (uid) {
    const localUidState = readLocalUserState(uid);
    const pullFn = options?.pullRemote ?? pullFirestoreUserState;
    const pushFn = options?.pushRemote ?? pushFirestoreUserState;

    const pulled = await pullFn(uid);
    if (!pulled.ok) {
      return {
        state: localUidState,
        syncMode: 'local',
        cloudError: pulled.error,
        remoteExisted: false,
      };
    }

    if (pulled.state !== null) {
      const merged = mergeUserStates(localUidState, pulled.state);
      writeLocalUserState(merged, uid);

      if (stableStringify(merged) !== stableStringify(pulled.state)) {
        const pushed = await pushFn(uid, merged, options?.email);
        if (!pushed.ok) {
          return {
            state: merged,
            syncMode: 'google',
            cloudError: pushed.error,
            remoteExisted: true,
          };
        }
      }

      return { state: merged, syncMode: 'google', remoteExisted: true };
    }

    if (hasMeaningfulProgress(localUidState)) {
      const pushed = await pushFn(uid, localUidState, options?.email);
      if (!pushed.ok) {
        return {
          state: localUidState,
          syncMode: 'google',
          cloudError: pushed.error,
          remoteExisted: false,
        };
      }
    }

    return { state: localUidState, syncMode: 'google', remoteExisted: false };
  }

  const fetchFn = getFetch(fetchImpl);
  let baseState: UserState | null = null;
  let baseMode: 'lan' | 'local' = 'local';
  let lanAvailable = false;

  if (fetchFn) {
    try {
      const res = await fetchFn('/api/state');
      if (res.ok) {
        lanAvailable = true;
        baseMode = 'lan';
        const data = (await res.json()) as { state?: unknown };
        if (data && data.state !== null && data.state !== undefined) {
          baseState = normalizeUserState(data.state);
          writeJsonStorage(STORAGE_KEY, baseState);
        } else {
          baseState = normalizeUserState(readJsonStorage<unknown>(STORAGE_KEY));
        }
      }
    } catch {
      // Network error or static open -> seamless localStorage fallback.
    }
  }

  if (!baseState) {
    baseState = normalizeUserState(readJsonStorage<unknown>(STORAGE_KEY));
  }

  const cloudConfig = loadCloudConfig();
  if (!cloudConfig) {
    return { state: baseState, syncMode: baseMode };
  }

  const pulled = await pullCloudState(cloudConfig, fetchImpl);
  if (!pulled.ok) {
    return { state: baseState, syncMode: baseMode, cloudError: pulled.error };
  }

  const merged = mergeUserStates(baseState, pulled.state);
  writeJsonStorage(STORAGE_KEY, merged);

  if (lanAvailable && fetchFn) {
    try {
      await fetchFn('/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(merged),
      });
    } catch {
      // Ignore best-effort LAN mirror failure.
    }
  }

  let syncedAt = new Date().toISOString();
  if (stableStringify(merged) !== stableStringify(pulled.state)) {
    const pushed = await pushCloudState(cloudConfig, merged, fetchImpl);
    if (pushed.ok) {
      syncedAt = pushed.syncedAt;
    } else {
      return { state: merged, syncMode: 'cloud', cloudError: pushed.error };
    }
  }

  saveCloudConfig({ ...cloudConfig, lastSyncedAt: syncedAt });
  return { state: merged, syncMode: 'cloud' };
}

export async function saveUserState(
  state: UserState,
  fetchImpl?: typeof fetch,
  options?: SaveUserStateOptions,
): Promise<{ syncMode: SyncMode; mergedState?: UserState; cloudError?: string }> {
  const normalized = normalizeUserState(state);
  const uid = options?.uid ? options.uid.trim() : '';

  if (uid) {
    writeLocalUserState(normalized, uid);
    const pullFn = options?.pullRemote ?? pullFirestoreUserState;
    const pushFn = options?.pushRemote ?? pushFirestoreUserState;

    let stateToPush = normalized;
    let mergedState: UserState | undefined;

    if (!options?.overwriteRemote) {
      const pulled = await pullFn(uid);
      if (!pulled.ok) {
        return {
          syncMode: 'local',
          cloudError: pulled.error,
        };
      }
      if (pulled.state !== null) {
        stateToPush = mergeUserStates(normalized, pulled.state);
        mergedState = stateToPush;
        writeLocalUserState(stateToPush, uid);
      }
    }

    const pushed = await pushFn(uid, stateToPush, options?.email);
    if (pushed.ok) {
      return {
        syncMode: 'google',
        ...(mergedState ? { mergedState } : {}),
      };
    }

    return {
      syncMode: 'local',
      ...(mergedState ? { mergedState } : {}),
      cloudError: pushed.error,
    };
  }

  writeJsonStorage(STORAGE_KEY, normalized);

  let lanOk = false;
  const fetchFn = getFetch(fetchImpl);
  if (fetchFn) {
    try {
      const res = await fetchFn('/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(normalized),
      });
      if (res.ok) {
        lanOk = true;
      }
    } catch {
      // Static host or offline -> state is already persisted in localStorage.
    }
  }

  const cloudConfig = loadCloudConfig();
  if (cloudConfig) {
    let stateToPush = normalized;
    let mergedState: UserState | undefined;

    if (!options?.overwriteRemote) {
      const pulled = await pullCloudState(cloudConfig, fetchImpl);
      if (!pulled.ok) {
        return {
          syncMode: lanOk ? 'lan' : 'local',
          cloudError: pulled.error,
        };
      }
      stateToPush = mergeUserStates(normalized, pulled.state);
      mergedState = stateToPush;
      writeJsonStorage(STORAGE_KEY, stateToPush);

      if (lanOk && fetchFn) {
        try {
          await fetchFn('/api/state', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(stateToPush),
          });
        } catch {
          // Ignore best-effort LAN mirror failure after merge.
        }
      }
    }

    const pushed = await pushCloudState(cloudConfig, stateToPush, fetchImpl);
    if (pushed.ok) {
      saveCloudConfig({ ...cloudConfig, lastSyncedAt: pushed.syncedAt });
      return {
        syncMode: 'cloud',
        ...(mergedState ? { mergedState } : {}),
      };
    }
    return {
      syncMode: lanOk ? 'lan' : 'local',
      ...(mergedState ? { mergedState } : {}),
      cloudError: pushed.error,
    };
  }

  return { syncMode: lanOk ? 'lan' : 'local' };
}

export async function fetchLanInfo(
  fetchImpl?: typeof fetch,
): Promise<{ port: number; lanUrls: string[]; dataDir: string } | null> {
  const fetchFn = getFetch(fetchImpl);
  if (!fetchFn) return null;
  try {
    const res = await fetchFn('/api/info');
    if (!res.ok) return null;
    const data = (await res.json()) as {
      port?: unknown;
      lanUrls?: unknown;
      dataDir?: unknown;
    };
    if (
      typeof data.port === 'number' &&
      Array.isArray(data.lanUrls) &&
      typeof data.dataDir === 'string'
    ) {
      return {
        port: data.port,
        lanUrls: data.lanUrls.filter((u): u is string => typeof u === 'string'),
        dataDir: data.dataDir,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function readCachedPacks(): CustomPack[] {
  const cached = readJsonStorage<unknown>(PACKS_CACHE_KEY);
  return Array.isArray(cached) ? (cached as CustomPack[]) : [];
}

function upsertCachedPack(pack: CustomPack): void {
  const existing = readCachedPacks().filter((p) => p.id !== pack.id);
  writeJsonStorage(PACKS_CACHE_KEY, [pack, ...existing]);
}

function removeCachedPack(packId: string): void {
  const remaining = readCachedPacks().filter((p) => p.id !== packId);
  writeJsonStorage(PACKS_CACHE_KEY, remaining);
}

export async function listCustomPacks(fetchImpl?: typeof fetch): Promise<CustomPack[]> {
  const fetchFn = getFetch(fetchImpl);
  if (fetchFn) {
    try {
      const res = await fetchFn('/api/packs');
      if (res.ok) {
        const data = (await res.json()) as { packs?: CustomPackSummary[] };
        if (Array.isArray(data.packs)) {
          const fullPacks: CustomPack[] = [];
          for (const summary of data.packs) {
            if (!summary || typeof summary.id !== 'string') continue;
            const detailRes = await fetchFn(`/api/packs/${encodeURIComponent(summary.id)}`);
            if (detailRes.status === 404) continue;
            if (!detailRes.ok) throw new Error(`Failed to fetch pack ${summary.id}`);
            const detail = (await detailRes.json()) as { pack?: CustomPack };
            if (detail?.pack) {
              fullPacks.push(detail.pack);
            }
          }
          writeJsonStorage(PACKS_CACHE_KEY, fullPacks);
          return fullPacks;
        }
      }
    } catch {
      // Offline or API error -> return cached packs.
    }
  }

  return readCachedPacks();
}

function getBasename(rawPath: string): string | null {
  const withoutQuery = rawPath.split(/[?#]/)[0];
  const segments = withoutQuery.split(/[\\/]/).filter(Boolean);
  return segments.length > 0 ? segments[segments.length - 1] : null;
}

function sanitizeMediaFilename(rawName: string, usedSafeLower: Set<string>): string {
  const basename = getBasename(rawName.trim()) ?? 'media';
  const dotIdx = basename.lastIndexOf('.');
  const rawStem = dotIdx > 0 ? basename.slice(0, dotIdx) : basename;
  const rawExt = dotIdx > 0 ? basename.slice(dotIdx) : '';

  const normalizedExt = rawExt
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 15);
  const ext = normalizedExt ? `.${normalizedExt}` : '';

  const normalizedStem = rawStem
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-._]+|[-._]+$/g, '');
  const baseStem = normalizedStem || 'media';

  const maxTotal = 120;
  let candidate = `${baseStem.slice(0, Math.max(1, maxTotal - ext.length))}${ext}`;
  let counter = 2;
  while (usedSafeLower.has(candidate.toLowerCase())) {
    const suffix = `-${counter}`;
    const maxStemLen = Math.max(1, maxTotal - ext.length - suffix.length);
    candidate = `${baseStem.slice(0, maxStemLen).replace(/-+$/g, '') || 'media'}${suffix}${ext}`;
    counter += 1;
  }

  usedSafeLower.add(candidate.toLowerCase());
  return candidate;
}

function rewriteLocalMediaUrl(
  url: string | undefined,
  packId: string,
  uploadedNamesByLower: Map<string, string>,
): string | undefined {
  if (!url) return url;
  const trimmed = url.trim();
  if (!trimmed) return url;
  if (/^(https?:|data:|blob:)/i.test(trimmed) || trimmed.startsWith('/api/packs/')) {
    return trimmed;
  }
  const basename = getBasename(trimmed);
  if (!basename) return trimmed;
  const matchedSafeName = uploadedNamesByLower.get(basename.toLowerCase());
  if (trimmed.startsWith('/')) {
    if (!matchedSafeName) return trimmed;
    return `/api/packs/${encodeURIComponent(packId)}/media/${encodeURIComponent(matchedSafeName)}`;
  }
  const targetName = matchedSafeName ?? basename;
  return `/api/packs/${encodeURIComponent(packId)}/media/${encodeURIComponent(targetName)}`;
}

function rewriteTurnsMedia(
  turns: AudioTurn[] | undefined,
  packId: string,
  uploadedNamesByLower: Map<string, string>,
): AudioTurn[] | undefined {
  if (!turns) return undefined;
  return turns.map((turn) => ({
    ...turn,
    audioUrl: rewriteLocalMediaUrl(turn.audioUrl, packId, uploadedNamesByLower),
  }));
}

function rewritePackMediaUrls(
  pack: CustomPack,
  filenameMap: Map<string, string>,
): CustomPack {
  const uploadedNamesByLower = new Map<string, string>();
  const safeUploadedList: string[] = [];
  for (const [original, safe] of filenameMap.entries()) {
    uploadedNamesByLower.set(original.toLowerCase(), safe);
    safeUploadedList.push(safe);
  }

  const mappedExistingMedia = (pack.mediaFiles ?? []).map((entry) => {
    const basename = getBasename(entry);
    if (!basename) return entry;
    return uploadedNamesByLower.get(basename.toLowerCase()) ?? entry;
  });
  const mergedMediaFiles = Array.from(new Set([...mappedExistingMedia, ...safeUploadedList]));

  return {
    ...pack,
    mediaFiles: mergedMediaFiles.length > 0 ? mergedMediaFiles : pack.mediaFiles,
    questions: pack.questions.map((q) => ({
      ...q,
      imageUrl: rewriteLocalMediaUrl(q.imageUrl, pack.id, uploadedNamesByLower),
      audioTurns: rewriteTurnsMedia(q.audioTurns, pack.id, uploadedNamesByLower),
    })),
    groups: pack.groups.map((g) => ({
      ...g,
      audioTurns: rewriteTurnsMedia(g.audioTurns, pack.id, uploadedNamesByLower),
      graphic: g.graphic
        ? {
            ...g.graphic,
            imageUrl: rewriteLocalMediaUrl(g.graphic.imageUrl, pack.id, uploadedNamesByLower),
          }
        : undefined,
      passages: g.passages?.map((p) => ({
        ...p,
        imageUrl: rewriteLocalMediaUrl(p.imageUrl, pack.id, uploadedNamesByLower),
      })),
    })),
  };
}

async function readServerErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown } | null;
    if (body && typeof body.error === 'string' && body.error.trim().length > 0) {
      return `${fallback} (${body.error.trim()})`;
    }
  } catch {
    // Non-JSON error body; keep fallback Vietnamese message.
  }
  return `${fallback} (HTTP ${res.status})`;
}

export async function saveCustomPack(
  pack: CustomPack,
  mediaFiles: File[] = [],
  fetchImpl?: typeof fetch,
): Promise<{ ok: boolean; syncMode: 'lan' | 'local'; pack: CustomPack; error?: string }> {
  const fetchFn = getFetch(fetchImpl);
  if (fetchFn) {
    const usedSafeLower = new Set<string>();
    const filenameMap = new Map<string, string>();
    const uploadQueue = mediaFiles.map((file) => {
      const originalBasename = getBasename(file.name) ?? file.name;
      const safeName = sanitizeMediaFilename(originalBasename, usedSafeLower);
      filenameMap.set(originalBasename, safeName);
      return { file, safeName };
    });

    const uploadedCountRef = { count: 0 };
    const cleanupPartialPack = async () => {
      if (uploadedCountRef.count === 0) return;
      try {
        await fetchFn(`/api/packs/${encodeURIComponent(pack.id)}`, { method: 'DELETE' });
      } catch {
        // Best-effort cleanup only.
      }
    };

    try {
      for (const { file, safeName } of uploadQueue) {
        const res = await fetchFn(
          `/api/packs/${encodeURIComponent(pack.id)}/media/${encodeURIComponent(safeName)}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': file.type || 'application/octet-stream' },
            body: file,
          },
        );
        if (!res.ok) {
          const message = await readServerErrorMessage(
            res,
            `Máy chủ từ chối tệp media "${file.name}"`,
          );
          await cleanupPartialPack();
          return { ok: false, syncMode: 'lan', pack, error: message };
        }
        uploadedCountRef.count += 1;
      }

      const rewrittenPack = rewritePackMediaUrls(pack, filenameMap);
      const saveRes = await fetchFn('/api/packs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pack: rewrittenPack }),
      });
      if (!saveRes.ok) {
        const message = await readServerErrorMessage(
          saveRes,
          'Máy chủ không thể lưu bộ đề JSON',
        );
        await cleanupPartialPack();
        return { ok: false, syncMode: 'lan', pack, error: message };
      }

      upsertCachedPack(rewrittenPack);
      return { ok: true, syncMode: 'lan', pack: rewrittenPack };
    } catch {
      // Only fall back cleanly to local cache when the LAN server is unreachable.
    }
  }

  upsertCachedPack(pack);
  return { ok: true, syncMode: 'local', pack };
}

export async function deleteCustomPack(
  packId: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  removeCachedPack(packId);
  const fetchFn = getFetch(fetchImpl);
  if (!fetchFn) return;
  try {
    await fetchFn(`/api/packs/${encodeURIComponent(packId)}`, { method: 'DELETE' });
  } catch {
    // Ignore offline error; local cache entry has already been removed.
  }
}
