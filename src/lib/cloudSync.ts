import type { UserState } from '../types/toeic';
import { mergeUserStates, normalizeUserState } from './mergeState';

export const CLOUD_CONFIG_KEY = 'toeic700_cloud_config_v1';
export const GIST_FILENAME = 'toeic-700-studio-state.json';
export const GIST_DESCRIPTION = 'TOEIC 700 Studio — Private Progress Sync';

const GITHUB_API = 'https://api.github.com';

export type CloudSyncConfig = {
  token: string;
  gistId: string;
  login?: string;
  lastSyncedAt?: string;
};

type GistFile = {
  content?: string;
  truncated?: boolean;
  raw_url?: string;
};

type GistSummary = {
  id?: string;
  files?: Record<string, GistFile>;
};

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

function getFetch(fetchImpl?: typeof fetch): typeof fetch {
  const fn = fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : undefined);
  if (typeof fn !== 'function') {
    throw new Error('Trình duyệt hiện tại không hỗ trợ kết nối mạng (fetch).');
  }
  return fn;
}

function githubHeaders(token: string, hasJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

function formatGitHubError(status: number, context: 'auth' | 'list' | 'pull' | 'push' | 'create'): string {
  if (status === 401) {
    return 'Token GitHub không hợp lệ hoặc đã hết hạn.';
  }
  if (status === 403) {
    if (context === 'create' || context === 'push') {
      return 'Token GitHub cần có quyền "gist" để tạo và cập nhật Private Gist (HTTP 403).';
    }
    return 'Token GitHub bị từ chối quyền truy cập hoặc vượt giới hạn API (HTTP 403).';
  }
  if (status === 404) {
    if (context === 'create') {
      return 'Token GitHub thiếu quyền "gist" hoặc endpoint không khả dụng (HTTP 404).';
    }
    return 'Không tìm thấy Private Gist đồng bộ (HTTP 404).';
  }
  if (context === 'auth') return `Không thể xác thực tài khoản GitHub (HTTP ${status}).`;
  if (context === 'list') return `Không thể đọc danh sách Gist từ GitHub (HTTP ${status}).`;
  if (context === 'pull') return `Không thể tải dữ liệu từ GitHub Gist (HTTP ${status}).`;
  if (context === 'push') return `Không thể lưu dữ liệu lên GitHub Gist (HTTP ${status}).`;
  return `Không thể tạo Private Gist trên GitHub (HTTP ${status}).`;
}

export function loadCloudConfig(): CloudSyncConfig | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(CLOUD_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CloudSyncConfig> | null;
    if (
      !parsed ||
      typeof parsed.token !== 'string' ||
      !parsed.token.trim() ||
      typeof parsed.gistId !== 'string' ||
      !parsed.gistId.trim()
    ) {
      return null;
    }
    return {
      token: parsed.token.trim(),
      gistId: parsed.gistId.trim(),
      ...(typeof parsed.login === 'string' && parsed.login.trim()
        ? { login: parsed.login.trim() }
        : {}),
      ...(typeof parsed.lastSyncedAt === 'string' && parsed.lastSyncedAt.trim()
        ? { lastSyncedAt: parsed.lastSyncedAt.trim() }
        : {}),
    };
  } catch {
    return null;
  }
}

export function saveCloudConfig(config: CloudSyncConfig): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota or private-mode security errors cleanly.
  }
}

export function clearCloudConfig(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(CLOUD_CONFIG_KEY);
  } catch {
    // Ignore storage errors cleanly.
  }
}

async function readGistStateContent(
  gist: GistSummary,
  fetchFn: typeof fetch,
): Promise<{ ok: true; state: UserState } | { ok: false; error: string }> {
  const file = gist.files?.[GIST_FILENAME];
  if (!file) {
    return {
      ok: false,
      error: `Gist không chứa tệp dữ liệu "${GIST_FILENAME}".`,
    };
  }

  let content = typeof file.content === 'string' ? file.content : '';
  if (file.truncated && typeof file.raw_url === 'string' && file.raw_url) {
    try {
      // Omit Authorization when fetching raw_url on another host so the PAT is never forwarded.
      const rawRes = await fetchFn(file.raw_url, { cache: 'no-store' });
      if (!rawRes.ok) {
        return {
          ok: false,
          error: `Không thể tải đầy đủ nội dung Gist (HTTP ${rawRes.status}).`,
        };
      }
      content = await rawRes.text();
    } catch {
      return {
        ok: false,
        error: 'Không thể tải đầy đủ nội dung Gist do lỗi kết nối mạng.',
      };
    }
  }

  try {
    const parsed: unknown = JSON.parse(content);
    return { ok: true, state: normalizeUserState(parsed) };
  } catch {
    return {
      ok: false,
      error: 'Dữ liệu JSON trong GitHub Gist bị lỗi định dạng.',
    };
  }
}

export async function pullCloudState(
  config: CloudSyncConfig,
  fetchImpl?: typeof fetch,
): Promise<{ ok: true; state: UserState } | { ok: false; error: string; status?: number }> {
  let fetchFn: typeof fetch;
  try {
    fetchFn = getFetch(fetchImpl);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi mạng.' };
  }

  let res: Response;
  try {
    res = await fetchFn(`${GITHUB_API}/gists/${encodeURIComponent(config.gistId)}`, {
      method: 'GET',
      headers: githubHeaders(config.token),
      cache: 'no-store',
    });
  } catch {
    return {
      ok: false,
      error: 'Không thể kết nối GitHub để tải tiến độ. Vui lòng kiểm tra mạng.',
    };
  }

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: formatGitHubError(res.status, 'pull'),
    };
  }

  let gist: GistSummary;
  try {
    gist = (await res.json()) as GistSummary;
  } catch {
    return { ok: false, error: 'Phản hồi từ GitHub Gist không hợp lệ.' };
  }

  return readGistStateContent(gist, fetchFn);
}

export async function pushCloudState(
  config: CloudSyncConfig,
  state: UserState,
  fetchImpl?: typeof fetch,
): Promise<{ ok: true; syncedAt: string } | { ok: false; error: string; status?: number }> {
  let fetchFn: typeof fetch;
  try {
    fetchFn = getFetch(fetchImpl);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lỗi mạng.' };
  }

  const normalized = normalizeUserState(state);
  let res: Response;
  try {
    res = await fetchFn(`${GITHUB_API}/gists/${encodeURIComponent(config.gistId)}`, {
      method: 'PATCH',
      headers: githubHeaders(config.token, true),
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(normalized, null, 2),
          },
        },
      }),
    });
  } catch {
    return {
      ok: false,
      error: 'Không thể kết nối GitHub để đồng bộ. Dữ liệu vẫn đã lưu trên máy.',
    };
  }

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: formatGitHubError(res.status, 'push'),
    };
  }

  return { ok: true, syncedAt: new Date().toISOString() };
}

export async function connectGitHubSync(
  token: string,
  initialState: UserState,
  fetchImpl?: typeof fetch,
): Promise<{ config: CloudSyncConfig; state: UserState; created: boolean }> {
  const cleanToken = token.trim();
  if (!cleanToken) {
    throw new Error('Vui lòng nhập GitHub Personal Access Token.');
  }

  const fetchFn = getFetch(fetchImpl);
  const normalizedInitial = normalizeUserState(initialState);

  let userRes: Response;
  try {
    userRes = await fetchFn(`${GITHUB_API}/user`, {
      method: 'GET',
      headers: githubHeaders(cleanToken),
      cache: 'no-store',
    });
  } catch {
    throw new Error('Không thể kết nối GitHub. Vui lòng kiểm tra kết nối mạng.');
  }
  if (!userRes.ok) {
    throw new Error(formatGitHubError(userRes.status, 'auth'));
  }

  let login: string | undefined;
  try {
    const userJson = (await userRes.json()) as { login?: unknown };
    if (typeof userJson.login === 'string' && userJson.login.trim()) {
      login = userJson.login.trim();
    }
  } catch {
    login = undefined;
  }

  let listRes: Response;
  try {
    listRes = await fetchFn(`${GITHUB_API}/gists?per_page=100`, {
      method: 'GET',
      headers: githubHeaders(cleanToken),
      cache: 'no-store',
    });
  } catch {
    throw new Error('Không thể tải danh sách Gist từ GitHub. Vui lòng kiểm tra mạng.');
  }
  if (!listRes.ok) {
    throw new Error(formatGitHubError(listRes.status, 'list'));
  }

  const gists = (await listRes.json()) as GistSummary[];
  const existing = Array.isArray(gists)
    ? gists.find(
        (g) =>
          g &&
          typeof g.id === 'string' &&
          g.files &&
          Object.prototype.hasOwnProperty.call(g.files, GIST_FILENAME),
      )
    : undefined;

  if (existing && typeof existing.id === 'string') {
    const tempConfig: CloudSyncConfig = {
      token: cleanToken,
      gistId: existing.id,
      ...(login ? { login } : {}),
    };

    const pulled = await pullCloudState(tempConfig, fetchFn);
    if (!pulled.ok) {
      throw new Error(pulled.error);
    }
    const merged = mergeUserStates(normalizedInitial, pulled.state);

    const pushed = await pushCloudState(tempConfig, merged, fetchFn);
    if (!pushed.ok) {
      throw new Error(pushed.error);
    }

    return {
      config: { ...tempConfig, lastSyncedAt: pushed.syncedAt },
      state: merged,
      created: false,
    };
  }

  let createRes: Response;
  try {
    createRes = await fetchFn(`${GITHUB_API}/gists`, {
      method: 'POST',
      headers: githubHeaders(cleanToken, true),
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        public: false,
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(normalizedInitial, null, 2),
          },
        },
      }),
    });
  } catch {
    throw new Error('Không thể kết nối GitHub để tạo Private Gist.');
  }
  if (!createRes.ok) {
    throw new Error(formatGitHubError(createRes.status, 'create'));
  }

  const createdGist = (await createRes.json()) as { id?: unknown };
  if (typeof createdGist.id !== 'string' || !createdGist.id.trim()) {
    throw new Error('GitHub không trả về mã Gist hợp lệ.');
  }

  return {
    config: {
      token: cleanToken,
      gistId: createdGist.id.trim(),
      ...(login ? { login } : {}),
      lastSyncedAt: new Date().toISOString(),
    },
    state: normalizedInitial,
    created: true,
  };
}

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64Url(encoded: string): string | null {
  if (!encoded || !/^[A-Za-z0-9\-_+=]+$/.test(encoded)) {
    return null;
  }
  try {
    const standard = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (standard.length % 4)) % 4;
    const binary = atob(standard + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

export function buildPairingLink(baseHref: string, config: CloudSyncConfig): string {
  const cleanBase = baseHref.split('#')[0].split('?')[0];
  const payload: { t: string; g: string; l?: string } = {
    t: config.token,
    g: config.gistId,
  };
  if (config.login) {
    payload.l = config.login;
  }
  return `${cleanBase}#sync=${encodeBase64Url(JSON.stringify(payload))}`;
}

export function parsePairingHash(hash: string): CloudSyncConfig | null {
  if (!hash || typeof hash !== 'string') return null;
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!trimmed.startsWith('sync=')) return null;
  const encoded = trimmed.slice('sync='.length);
  const decoded = decodeBase64Url(encoded);
  if (!decoded) return null;

  try {
    const parsed = JSON.parse(decoded) as { t?: unknown; g?: unknown; l?: unknown } | null;
    if (
      !parsed ||
      typeof parsed.t !== 'string' ||
      !parsed.t.trim() ||
      typeof parsed.g !== 'string' ||
      !parsed.g.trim()
    ) {
      return null;
    }
    return {
      token: parsed.t.trim(),
      gistId: parsed.g.trim(),
      ...(typeof parsed.l === 'string' && parsed.l.trim()
        ? { login: parsed.l.trim() }
        : {}),
    };
  } catch {
    return null;
  }
}

export function consumePairingHash(): CloudSyncConfig | null {
  if (typeof window === 'undefined' || !window.location || !window.location.hash) {
    return null;
  }
  const config = parsePairingHash(window.location.hash);
  if (!config) return null;

  saveCloudConfig(config);
  try {
    const cleanUrl = `${window.location.pathname ?? '/'}${window.location.search ?? ''}`;
    window.history?.replaceState(null, '', cleanUrl);
  } catch {
    // Ignore history API errors in restricted environments.
  }
  return config;
}
