import type { FirebaseApp } from 'firebase/app';
import type { User } from 'firebase/auth';
import {
  BAKED_FIREBASE_CONFIG,
  type FirebaseWebConfig,
} from '../config/firebaseConfig';
import type { UserState } from '../types/toeic';
import { normalizeUserState } from './mergeState';

type FirebaseModules = {
  app: typeof import('firebase/app');
  auth: typeof import('firebase/auth');
  firestore: typeof import('firebase/firestore');
};

let firebaseModulesPromise: Promise<FirebaseModules> | null = null;

function loadFirebaseModules(): Promise<FirebaseModules> {
  if (!firebaseModulesPromise) {
    firebaseModulesPromise = Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
      import('firebase/firestore'),
    ])
      .then(([app, auth, firestore]) => ({ app, auth, firestore }))
      .catch((err) => {
        firebaseModulesPromise = null;
        throw err;
      });
  }
  return firebaseModulesPromise;
}

export const FIREBASE_CONFIG_STORAGE_KEY = 'toeic700_firebase_config_v1';
export const MAX_FIRESTORE_STATE_BYTES = 950_000;

export const FIRESTORE_SECURITY_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}`;

export type AuthUser = {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
};

export type FirebaseConfigSource = 'baked' | 'runtime' | 'none';

const REQUIRED_KEYS: readonly (keyof FirebaseWebConfig)[] = [
  'apiKey',
  'authDomain',
  'projectId',
  'appId',
];

function getStorage(): Storage | null {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage
    ) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function stripJsComments(source: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        i += 1;
      }
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function extractBalancedObjectFrom(source: string, start: number): string | null {
  if (start < 0 || source[start] !== '{') return null;

  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\' && i + 1 < source.length) {
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  return null;
}

function extractConfigObjectLiteral(source: string): string | null {
  const firebaseConfigMatch = /\bfirebaseConfig\s*=\s*\{/.exec(source);
  if (firebaseConfigMatch) {
    const braceIndex = firebaseConfigMatch.index + firebaseConfigMatch[0].length - 1;
    return extractBalancedObjectFrom(source, braceIndex);
  }

  const assignmentMatch = /=\s*\{/.exec(source);
  if (assignmentMatch) {
    const braceIndex = assignmentMatch.index + assignmentMatch[0].length - 1;
    return extractBalancedObjectFrom(source, braceIndex);
  }

  const firstBrace = source.indexOf('{');
  return firstBrace === -1 ? null : extractBalancedObjectFrom(source, firstBrace);
}

function singleQuotedToJsonString(source: string, startIndex: number): { value: string; nextIndex: number } | null {
  let out = '"';
  let i = startIndex + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\' && i + 1 < source.length) {
      const next = source[i + 1];
      if (next === "'") {
        out += "'";
      } else {
        out += `\\${next}`;
      }
      i += 2;
      continue;
    }
    if (ch === '"') {
      out += '\\"';
      i += 1;
      continue;
    }
    if (ch === "'") {
      out += '"';
      return { value: out, nextIndex: i + 1 };
    }
    if (ch === '\n' || ch === '\r') {
      return null;
    }
    out += ch;
    i += 1;
  }
  return null;
}

function jsObjectLiteralToJson(objectSource: string): string | null {
  let out = '';
  let i = 0;
  let lastSigChar = '';

  const peekNextNonWs = (from: number): string => {
    let j = from;
    while (j < objectSource.length && /\s/.test(objectSource[j])) {
      j += 1;
    }
    return objectSource[j] ?? '';
  };

  while (i < objectSource.length) {
    const ch = objectSource[i];

    if (/\s/.test(ch)) {
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      let j = i + 1;
      let str = '"';
      while (j < objectSource.length) {
        const sc = objectSource[j];
        str += sc;
        if (sc === '\\' && j + 1 < objectSource.length) {
          str += objectSource[j + 1];
          j += 2;
          continue;
        }
        if (sc === '"') {
          j += 1;
          break;
        }
        j += 1;
      }
      out += str;
      lastSigChar = '"';
      i = j;
      continue;
    }

    if (ch === "'") {
      const converted = singleQuotedToJsonString(objectSource, i);
      if (!converted) return null;
      out += converted.value;
      lastSigChar = '"';
      i = converted.nextIndex;
      continue;
    }

    if (ch === ',') {
      const next = peekNextNonWs(i + 1);
      if (next === '}' || next === ']') {
        i += 1;
        continue;
      }
      out += ch;
      lastSigChar = ch;
      i += 1;
      continue;
    }

    if ((lastSigChar === '{' || lastSigChar === ',') && /[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < objectSource.length && /[A-Za-z0-9_$]/.test(objectSource[j])) {
        j += 1;
      }
      if (peekNextNonWs(j) === ':') {
        const key = objectSource.slice(i, j);
        out += JSON.stringify(key);
        lastSigChar = '"';
        i = j;
        continue;
      }
    }

    out += ch;
    lastSigChar = ch;
    i += 1;
  }

  return out;
}

function validateConfigObject(
  candidate: unknown,
): { ok: true; config: FirebaseWebConfig } | { ok: false; error: string } {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return {
      ok: false,
      error: 'Cấu hình Firebase phải là một đối tượng chứa apiKey, authDomain, projectId và appId.',
    };
  }

  const obj = candidate as Record<string, unknown>;
  const missing = REQUIRED_KEYS.filter(
    (key) => typeof obj[key] !== 'string' || !obj[key].trim(),
  );
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Thiếu trường bắt buộc trong firebaseConfig: ${missing.join(', ')}.`,
    };
  }

  const config: FirebaseWebConfig = {
    apiKey: (obj.apiKey as string).trim(),
    authDomain: (obj.authDomain as string).trim(),
    projectId: (obj.projectId as string).trim(),
    appId: (obj.appId as string).trim(),
  };

  if (/^https?:\/\//i.test(config.authDomain) || /\s/.test(config.authDomain)) {
    return {
      ok: false,
      error:
        'Trường authDomain không hợp lệ (chỉ nhập tên miền như demo.firebaseapp.com, không có http(s):// hoặc khoảng trắng).',
    };
  }
  if (/^https?:\/\//i.test(config.projectId) || /\s/.test(config.projectId)) {
    return {
      ok: false,
      error:
        'Trường projectId không hợp lệ (không được chứa http(s):// hoặc khoảng trắng).',
    };
  }

  if (typeof obj.storageBucket === 'string' && obj.storageBucket.trim()) {
    config.storageBucket = obj.storageBucket.trim();
  }
  if (typeof obj.messagingSenderId === 'string' && obj.messagingSenderId.trim()) {
    config.messagingSenderId = obj.messagingSenderId.trim();
  }

  return { ok: true, config };
}

export function parseFirebaseConfigInput(
  rawText: string,
): { ok: true; config: FirebaseWebConfig } | { ok: false; error: string } {
  const trimmed = typeof rawText === 'string' ? rawText.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      error: 'Vui lòng dán đoạn cấu hình firebaseConfig hoặc JSON hợp lệ từ Firebase Console.',
    };
  }

  // Fast path: strict JSON
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return validateConfigObject(parsed);
  } catch {
    // Fall through to Firebase Console JS snippet parser.
  }

  const uncommented = stripJsComments(trimmed);
  const objectLiteral = extractConfigObjectLiteral(uncommented);
  if (!objectLiteral) {
    return {
      ok: false,
      error:
        'Không tìm thấy đối tượng cấu hình { ... }. Hãy dán đúng đoạn const firebaseConfig = { ... } từ Firebase Project Settings.',
    };
  }

  const normalizedJson = jsObjectLiteralToJson(objectLiteral);
  if (!normalizedJson) {
    return {
      ok: false,
      error:
        'Không thể chuyển đổi đoạn firebaseConfig sang định dạng hợp lệ. Vui lòng kiểm tra dấu ngoặc kép/đơn.',
    };
  }

  try {
    const parsed: unknown = JSON.parse(normalizedJson);
    return validateConfigObject(parsed);
  } catch {
    return {
      ok: false,
      error:
        'Định dạng firebaseConfig không hợp lệ. Vui lòng sao chép nguyên khối const firebaseConfig = { ... } hoặc JSON chuẩn.',
    };
  }
}

export function getActiveFirebaseConfig(): {
  config: FirebaseWebConfig | null;
  source: FirebaseConfigSource;
} {
  if (BAKED_FIREBASE_CONFIG) {
    const validated = validateConfigObject(BAKED_FIREBASE_CONFIG);
    if (validated.ok) {
      return { config: validated.config, source: 'baked' };
    }
  }

  const storage = getStorage();
  if (!storage) {
    return { config: null, source: 'none' };
  }

  try {
    const raw = storage.getItem(FIREBASE_CONFIG_STORAGE_KEY);
    if (!raw) return { config: null, source: 'none' };
    const parsed = parseFirebaseConfigInput(raw);
    if (parsed.ok) {
      return { config: parsed.config, source: 'runtime' };
    }
  } catch {
    // Ignore storage read errors cleanly.
  }

  return { config: null, source: 'none' };
}

let activeApp: FirebaseApp | null = null;
let activeConfigKey: string | null = null;
let appCounter = 0;

function resetActiveFirebaseApp(): void {
  const prev = activeApp;
  activeApp = null;
  activeConfigKey = null;
  if (prev && firebaseModulesPromise) {
    void firebaseModulesPromise
      .then(({ app }) => app.deleteApp(prev))
      .catch(() => {
        // Ignore cleanup errors when swapping runtime config.
      });
  }
}

export function saveRuntimeFirebaseConfig(config: FirebaseWebConfig): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(FIREBASE_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore quota or private-mode security errors cleanly.
  }
  resetActiveFirebaseApp();
}

export function clearRuntimeFirebaseConfig(): void {
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(FIREBASE_CONFIG_STORAGE_KEY);
    } catch {
      // Ignore storage errors cleanly.
    }
  }
  resetActiveFirebaseApp();
}

export function hasMeaningfulProgress(state: UserState): boolean {
  return (
    state.attempts.length > 0 ||
    state.completedRoadmapDays.length > 0 ||
    Object.keys(state.mistakes).length > 0 ||
    Object.keys(state.srs).length > 0 ||
    (state.customSrsCards?.length ?? 0) > 0
  );
}

async function getOrCreateFirebaseContext(): Promise<{
  firebaseApp: FirebaseApp;
  modules: FirebaseModules;
} | null> {
  const { config } = getActiveFirebaseConfig();
  if (!config) {
    resetActiveFirebaseApp();
    return null;
  }

  const modules = await loadFirebaseModules();
  const nextKey = JSON.stringify(config);
  if (activeApp && activeConfigKey === nextKey) {
    return { firebaseApp: activeApp, modules };
  }

  resetActiveFirebaseApp();
  appCounter += 1;
  activeApp = modules.app.initializeApp(config, `toeic700-app-${appCounter}`);
  activeConfigKey = nextKey;
  return { firebaseApp: activeApp, modules };
}

function toAuthUser(user: User): AuthUser {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
  };
}

function getErrorCode(err: unknown): string | null {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return null;
}

export function formatFirebaseAuthError(err: unknown): string {
  const code = getErrorCode(err);
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.';
    case 'auth/cancelled-popup-request':
      return 'Yêu cầu đăng nhập trước đó đã bị hủy. Vui lòng bấm lại.';
    case 'auth/unauthorized-domain':
      return 'Tên miền hiện tại chưa được thêm vào Authentication → Settings → Authorized domains trên Firebase Console.';
    case 'auth/network-request-failed':
      return 'Lỗi kết nối mạng khi đăng nhập Google. Vui lòng kiểm tra Internet.';
    case 'auth/invalid-api-key':
      return 'API key Firebase không hợp lệ. Vui lòng kiểm tra lại cấu hình firebaseConfig.';
    case 'auth/operation-not-allowed':
      return 'Đăng nhập bằng Google chưa được bật trong Firebase Console (Authentication → Sign-in method → Google).';
    case 'auth/popup-blocked':
      return 'Trình duyệt đã chặn cửa sổ bật lên (popup) đăng nhập Google.';
    default:
      if (err instanceof Error && err.message) {
        return err.message;
      }
      return 'Không thể đăng nhập bằng Google. Vui lòng thử lại.';
  }
}

export function validateFirestoreStateSize(
  state: UserState,
): { ok: true; bytes: number } | { ok: false; error: string } {
  const payloadJson = JSON.stringify(state);
  const bytes = new TextEncoder().encode(payloadJson).byteLength;
  if (bytes > MAX_FIRESTORE_STATE_BYTES) {
    return {
      ok: false,
      error:
        'Dữ liệu học vượt giới hạn lưu trữ đám mây (1 MB). Hãy xuất file sao lưu JSON trong Cài đặt và đặt lại lịch sử cũ.',
    };
  }
  return { ok: true, bytes };
}

function formatFirestoreError(err: unknown, action: 'pull' | 'push'): string {
  const code = getErrorCode(err);
  if (code === 'permission-denied') {
    return 'Firestore từ chối quyền truy cập (permission-denied). Hãy kiểm tra lại Security Rules trong Firebase Console.';
  }
  if (code === 'unauthenticated') {
    return 'Phiên đăng nhập Google đã hết hạn. Vui lòng đăng nhập lại.';
  }
  if (code === 'unavailable') {
    return 'Không thể kết nối Firestore (đang ngoại tuyến). Dữ liệu vẫn được lưu riêng trên máy.';
  }
  if (code === 'resource-exhausted') {
    return 'Đã chạm giới hạn dung lượng hoặc hạn mức miễn phí của Firestore (resource-exhausted). Hãy thử lại sau hoặc xuất sao lưu JSON.';
  }
  if (code === 'invalid-argument') {
    return 'Dữ liệu gửi lên Firestore không hợp lệ hoặc vượt giới hạn kích thước tài liệu (1 MB).';
  }
  if (action === 'pull') {
    return 'Không thể tải dữ liệu từ Firestore. Đang dùng bản lưu cục bộ của tài khoản.';
  }
  return 'Không thể đồng bộ lên Firestore. Dữ liệu vẫn được lưu riêng trên máy.';
}

export function subscribeGoogleAuth(
  callback: (user: AuthUser | null) => void,
  onAuthError?: (message: string) => void,
): () => void {
  // Never download the Firebase SDK for guest users when no Firebase config is active.
  if (!getActiveFirebaseConfig().config) {
    callback(null);
    return () => {};
  }

  let cancelled = false;
  let innerUnsubscribe: (() => void) | null = null;

  void getOrCreateFirebaseContext()
    .then((ctx) => {
      if (cancelled) return;
      if (!ctx) {
        callback(null);
        return;
      }
      const auth = ctx.modules.auth.getAuth(ctx.firebaseApp);
      void ctx.modules.auth.getRedirectResult(auth).catch((err) => {
        if (!cancelled && onAuthError) {
          onAuthError(formatFirebaseAuthError(err));
        }
      });
      innerUnsubscribe = ctx.modules.auth.onAuthStateChanged(auth, (fbUser) => {
        if (!cancelled) {
          callback(fbUser ? toAuthUser(fbUser) : null);
        }
      });
    })
    .catch((err) => {
      if (cancelled) return;
      if (onAuthError) {
        onAuthError(formatFirebaseAuthError(err));
      }
      callback(null);
    });

  return () => {
    cancelled = true;
    innerUnsubscribe?.();
    innerUnsubscribe = null;
  };
}

export async function signInWithGoogleAccount(options?: {
  forceAccountPicker?: boolean;
}): Promise<{ user: AuthUser | null; redirecting: boolean }> {
  const ctx = await getOrCreateFirebaseContext();
  if (!ctx) {
    throw new Error('Chưa cấu hình Firebase. Vui lòng dán firebaseConfig trong mục Cài đặt.');
  }

  const { auth: authMod } = ctx.modules;
  const auth = authMod.getAuth(ctx.firebaseApp);
  const provider = new authMod.GoogleAuthProvider();
  if (options?.forceAccountPicker !== false) {
    provider.setCustomParameters({ prompt: 'select_account' });
  }

  try {
    const cred = await authMod.signInWithPopup(auth, provider);
    return { user: toAuthUser(cred.user), redirecting: false };
  } catch (err) {
    const code = getErrorCode(err);
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await authMod.signInWithRedirect(auth, provider);
      return { user: null, redirecting: true };
    }
    throw new Error(formatFirebaseAuthError(err));
  }
}

export async function signOutGoogleAccount(): Promise<void> {
  if (!activeApp) return;
  const modules = await loadFirebaseModules();
  const auth = modules.auth.getAuth(activeApp);
  await modules.auth.signOut(auth);
}

export async function pullFirestoreUserState(
  uid: string,
): Promise<{ ok: true; state: UserState | null } | { ok: false; error: string }> {
  const ctx = await getOrCreateFirebaseContext();
  if (!ctx) {
    return { ok: false, error: 'Chưa cấu hình Firebase.' };
  }

  try {
    const { doc, getDoc, getFirestore } = ctx.modules.firestore;
    const db = getFirestore(ctx.firebaseApp);
    const snap = await getDoc(doc(db, 'users', uid, 'toeic700', 'state'));
    if (!snap.exists()) {
      return { ok: true, state: null };
    }
    const data = snap.data() as { state?: unknown } | undefined;
    if (!data || data.state === undefined || data.state === null) {
      return { ok: true, state: null };
    }
    return { ok: true, state: normalizeUserState(data.state) };
  } catch (err) {
    return { ok: false, error: formatFirestoreError(err, 'pull') };
  }
}

export async function pushFirestoreUserState(
  uid: string,
  state: UserState,
  email?: string | null,
): Promise<{ ok: true; syncedAt: string } | { ok: false; error: string }> {
  const ctx = await getOrCreateFirebaseContext();
  if (!ctx) {
    return { ok: false, error: 'Chưa cấu hình Firebase.' };
  }

  const normalized = normalizeUserState(state);
  // Strip undefined properties (e.g. optional packId) because Firestore rejects undefined values.
  const firestoreSafeState = JSON.parse(JSON.stringify(normalized)) as UserState;
  const sizeCheck = validateFirestoreStateSize(firestoreSafeState);
  if (!sizeCheck.ok) {
    return { ok: false, error: sizeCheck.error };
  }
  const syncedAt = new Date().toISOString();

  try {
    const { doc, getFirestore, setDoc } = ctx.modules.firestore;
    const db = getFirestore(ctx.firebaseApp);
    await setDoc(doc(db, 'users', uid, 'toeic700', 'state'), {
      state: firestoreSafeState,
      updatedAt: firestoreSafeState.updatedAt,
      email: email ?? null,
      syncedAt,
    });
    return { ok: true, syncedAt };
  } catch (err) {
    return { ok: false, error: formatFirestoreError(err, 'push') };
  }
}
