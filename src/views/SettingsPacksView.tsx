import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  FolderPlus,
  Layers,
  LogOut,
  Moon,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Unlink,
  Upload,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { buildPairingLink } from '../lib/cloudSync';
import { FIRESTORE_SECURITY_RULES } from '../lib/firebaseSync';
import { createCustomPackTemplate, validateCustomPack } from '../lib/packValidator';
import { deleteCustomPack, saveCustomPack } from '../lib/storage';
import type { CustomPack, PartNumber, SrsCard, UserState } from '../types/toeic';

const FONT_SIZES: readonly (15 | 17 | 19)[] = [15, 17, 19];
const GITHUB_NEW_TOKEN_URL =
  'https://github.com/settings/tokens/new?scopes=gist&description=TOEIC%20700%20Studio%20Sync';
const FIREBASE_CONSOLE_URL = 'https://console.firebase.google.com/';

function GoogleMark({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      fill="currentColor"
    >
      <path d="M21.805 10.023H12.2v3.955h5.52c-.238 1.275-.957 2.357-2.04 3.081v2.56h3.297c1.929-1.776 3.042-4.39 3.042-7.503 0-.71-.066-1.404-.214-2.093Z" />
      <path d="M12.2 22c2.753 0 5.063-.913 6.751-2.473l-3.297-2.56c-.913.613-2.083.975-3.454.975-2.658 0-4.91-1.794-5.713-4.208H3.077v2.64A10.2 10.2 0 0 0 12.2 22Z" />
      <path d="M6.487 13.734A6.135 6.135 0 0 1 6.166 11.8c0-.672.116-1.324.321-1.934v-2.64H3.077A10.2 10.2 0 0 0 2 11.8c0 1.646.394 3.204 1.077 4.574l3.41-2.64Z" />
      <path d="M12.2 5.658c1.498 0 2.842.515 3.9 1.525l2.927-2.926C17.258 2.61 14.948 1.6 12.2 1.6a10.2 10.2 0 0 0-9.123 5.626l3.41 2.64c.803-2.414 3.055-4.208 5.713-4.208Z" />
    </svg>
  );
}

function getInitials(displayName: string | null, email: string | null): string {
  const source = displayName?.trim() || email?.trim() || 'G';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function formatSyncTime(iso: string | undefined): string {
  if (!iso) return 'Chưa đồng bộ';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function validateBackupState(raw: unknown): {
  valid: boolean;
  state?: UserState;
  error?: string;
} {
  if (!isPlainObject(raw)) {
    return { valid: false, error: 'File sao lưu không phải là đối tượng JSON hợp lệ.' };
  }
  if (raw.version !== 1) {
    return {
      valid: false,
      error: `Phiên bản sao lưu không được hỗ trợ (cần version = 1, nhận được ${String(raw.version)}).`,
    };
  }
  if (raw.theme !== 'light' && raw.theme !== 'dark') {
    return { valid: false, error: 'Trường "theme" phải là "light" hoặc "dark".' };
  }
  if (raw.fontSize !== 15 && raw.fontSize !== 17 && raw.fontSize !== 19) {
    return { valid: false, error: 'Trường "fontSize" phải là 15, 17 hoặc 19.' };
  }
  if (
    !Array.isArray(raw.completedRoadmapDays) ||
    !raw.completedRoadmapDays.every((d) => typeof d === 'number' && Number.isFinite(d) && d >= 1 && d <= 56)
  ) {
    return {
      valid: false,
      error: 'Trường "completedRoadmapDays" không hợp lệ (cần mảng số từ 1 đến 56).',
    };
  }
  if (!Array.isArray(raw.attempts)) {
    return { valid: false, error: 'Trường "attempts" phải là một mảng.' };
  }
  for (const att of raw.attempts) {
    if (
      !isPlainObject(att) ||
      typeof att.id !== 'string' ||
      typeof att.createdAt !== 'string' ||
      typeof att.mode !== 'string' ||
      typeof att.title !== 'string' ||
      (att.source !== 'builtin' && att.source !== 'custom') ||
      !Array.isArray(att.answers)
    ) {
      return {
        valid: false,
        error: 'Có bản ghi trong "attempts" thiếu trường bắt buộc (id, createdAt, mode, title, source, answers).',
      };
    }
    for (const ans of att.answers) {
      if (
        !isPlainObject(ans) ||
        typeof ans.questionId !== 'string' ||
        typeof ans.part !== 'number' ||
        !Number.isInteger(ans.part) ||
        ans.part < 1 ||
        ans.part > 7 ||
        typeof ans.trapType !== 'string' ||
        (ans.selected !== null &&
          ans.selected !== 'A' &&
          ans.selected !== 'B' &&
          ans.selected !== 'C' &&
          ans.selected !== 'D') ||
        typeof ans.correct !== 'boolean' ||
        typeof ans.secondsSpent !== 'number' ||
        !Number.isFinite(ans.secondsSpent) ||
        (ans.source !== 'builtin' && ans.source !== 'custom') ||
        (ans.packId !== undefined && typeof ans.packId !== 'string')
      ) {
        return {
          valid: false,
          error: `Bản ghi câu trả lời trong lượt làm "${att.title}" không đúng cấu trúc dữ liệu.`,
        };
      }
    }
  }
  if (!isPlainObject(raw.mistakes)) {
    return { valid: false, error: 'Trường "mistakes" phải là một object hợp lệ.' };
  }
  for (const [key, entry] of Object.entries(raw.mistakes)) {
    if (
      !isPlainObject(entry) ||
      typeof entry.questionId !== 'string' ||
      typeof entry.part !== 'number' ||
      !Number.isInteger(entry.part) ||
      entry.part < 1 ||
      entry.part > 7 ||
      typeof entry.trapType !== 'string' ||
      (entry.source !== 'builtin' && entry.source !== 'custom') ||
      typeof entry.wrongCount !== 'number' ||
      !Number.isFinite(entry.wrongCount) ||
      typeof entry.consecutiveCorrect !== 'number' ||
      !Number.isFinite(entry.consecutiveCorrect) ||
      typeof entry.mastered !== 'boolean'
    ) {
      return {
        valid: false,
        error: `Mục lỗi sai "${key}" không đúng cấu trúc dữ liệu.`,
      };
    }
  }
  if (!isPlainObject(raw.srs)) {
    return { valid: false, error: 'Trường "srs" phải là một object hợp lệ.' };
  }
  for (const [key, entry] of Object.entries(raw.srs)) {
    if (
      !isPlainObject(entry) ||
      typeof entry.cardId !== 'string' ||
      typeof entry.repetitions !== 'number' ||
      typeof entry.intervalDays !== 'number' ||
      typeof entry.easeFactor !== 'number' ||
      typeof entry.dueDate !== 'string'
    ) {
      return {
        valid: false,
        error: `Trạng thái thẻ SRS "${key}" không đúng cấu trúc dữ liệu.`,
      };
    }
  }

  let validatedCustomCards: SrsCard[] | undefined;
  if (raw.customSrsCards !== undefined) {
    if (!Array.isArray(raw.customSrsCards)) {
      return {
        valid: false,
        error: 'Trường "customSrsCards" phải là một mảng hợp lệ.',
      };
    }
    const cleanCards: SrsCard[] = [];
    for (const card of raw.customSrsCards) {
      if (
        !isPlainObject(card) ||
        typeof card.id !== 'string' ||
        !card.id.trim() ||
        (card.category !== 'paraphrase' && card.category !== 'collocation') ||
        typeof card.front !== 'string' ||
        typeof card.back !== 'string' ||
        typeof card.vnMeaning !== 'string' ||
        typeof card.exampleEn !== 'string' ||
        !Array.isArray(card.partFocus) ||
        !card.partFocus.every((p) => typeof p === 'number' && Number.isInteger(p) && p >= 1 && p <= 7)
      ) {
        return {
          valid: false,
          error: 'Có thẻ cá nhân trong "customSrsCards" không đúng cấu trúc dữ liệu.',
        };
      }
      cleanCards.push({
        id: card.id.trim(),
        category: card.category,
        front: card.front.trim(),
        back: card.back.trim(),
        vnMeaning: card.vnMeaning.trim(),
        exampleEn: card.exampleEn.trim(),
        partFocus: card.partFocus as PartNumber[],
        ...(typeof card.trapTag === 'string' ? { trapTag: card.trapTag as SrsCard['trapTag'] } : {}),
      });
    }
    if (cleanCards.length > 0) {
      validatedCustomCards = cleanCards;
    }
  }

  let validatedTombstones: Record<string, string> | undefined;
  if (raw.deletedCustomSrsCardIds !== undefined) {
    if (!isPlainObject(raw.deletedCustomSrsCardIds)) {
      return {
        valid: false,
        error: 'Trường "deletedCustomSrsCardIds" phải là một object hợp lệ.',
      };
    }
    const cleanTombstones: Record<string, string> = {};
    for (const [id, ts] of Object.entries(raw.deletedCustomSrsCardIds)) {
      if (id.trim() && typeof ts === 'string' && ts.trim()) {
        cleanTombstones[id.trim()] = ts.trim();
      }
    }
    if (Object.keys(cleanTombstones).length > 0) {
      validatedTombstones = cleanTombstones;
    }
  }

  return {
    valid: true,
    state: {
      version: 1,
      theme: raw.theme,
      fontSize: raw.fontSize,
      targetScore: 700,
      baselineScore: 550,
      completedRoadmapDays: Array.from(new Set(raw.completedRoadmapDays as number[])).sort(
        (a, b) => a - b,
      ),
      attempts: raw.attempts as UserState['attempts'],
      mistakes: raw.mistakes as UserState['mistakes'],
      srs: raw.srs as UserState['srs'],
      ...(validatedCustomCards ? { customSrsCards: validatedCustomCards } : {}),
      ...(validatedTombstones ? { deletedCustomSrsCardIds: validatedTombstones } : {}),
      updatedAt:
        typeof raw.updatedAt === 'string' && !Number.isNaN(Date.parse(raw.updatedAt))
          ? raw.updatedAt
          : new Date().toISOString(),
    },
  };
}

export function SettingsPacksView() {
  const {
    state,
    customPacks,
    syncMode,
    cloudConfig,
    cloudError,
    authUser,
    authBusy,
    authError,
    firebaseConfigSource,
    googleLastSyncedAt,
    lanInfo,
    refreshPacks,
    setActiveTab,
    setSelectedTestId,
    toggleTheme,
    setFontSize,
    replaceState,
    resetProgress,
    connectCloud,
    syncCloudNow,
    disconnectCloud,
    signInWithGoogle,
    switchGoogleAccount,
    signOutGoogle,
    applyFirebaseConfigInput,
    removeRuntimeFirebaseConfig,
    showToast,
  } = useApp();

  // --- Section 0: Firebase Google Auth & Isolated Per-UID Storage ---
  const [configOpen, setConfigOpen] = useState(firebaseConfigSource === 'none');
  const [firebaseInput, setFirebaseInput] = useState('');
  const [copiedRules, setCopiedRules] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [syncingGoogle, setSyncingGoogle] = useState(false);
  const [firebaseBanner, setFirebaseBanner] = useState<{
    tone: 'ok' | 'err';
    message: string;
  } | null>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [authUser?.uid, authUser?.photoURL]);

  // --- Section 1: Custom pack importer ---
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const [jsonFileName, setJsonFileName] = useState<string>('');
  const [parsedJson, setParsedJson] = useState<unknown>(null);
  const [jsonParseError, setJsonParseError] = useState<string | null>(null);
  const [mediaFiles, setMediaFiles] = useState<File[]>([]);
  const [savingPack, setSavingPack] = useState(false);
  const [packBanner, setPackBanner] = useState<{
    tone: 'ok' | 'err';
    message: string;
    savedPackName?: string;
    savedPackId?: string;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // --- Section 2: Cloud Sync (GitHub Gist) ---
  const [tokenInput, setTokenInput] = useState('');
  const [connectingCloud, setConnectingCloud] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [copiedPairingLink, setCopiedPairingLink] = useState(false);
  const [cloudBanner, setCloudBanner] = useState<{
    tone: 'ok' | 'err';
    message: string;
  } | null>(null);

  // --- Section 3: LAN URL copy feedback ---
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  // --- Section 4: Backup & Reset ---
  const [backupFeedback, setBackupFeedback] = useState<{
    tone: 'ok' | 'err';
    message: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const validation = useMemo(() => {
    if (parsedJson === null || jsonParseError) return null;
    return validateCustomPack(
      parsedJson,
      mediaFiles.map((f) => f.name),
    );
  }, [parsedJson, jsonParseError, mediaFiles]);

  const handleDownloadTemplate = () => {
    downloadJsonFile('toeic-custom-pack-template.json', createCustomPackTemplate());
  };

  const handleJsonChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setPackBanner(null);
    if (!file) {
      setJsonFileName('');
      setParsedJson(null);
      setJsonParseError(null);
      return;
    }
    setJsonFileName(file.name);
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      setParsedJson(parsed);
      setJsonParseError(null);
    } catch {
      setParsedJson(null);
      setJsonParseError('Không thể đọc file JSON: cú pháp không hợp lệ. Vui lòng kiểm tra dấu phẩy hoặc ngoặc kép.');
    }
  };

  const handleMediaChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    setMediaFiles(files);
    setPackBanner(null);
  };

  const handleSavePack = async () => {
    if (!validation?.valid || !validation.pack) return;
    setSavingPack(true);
    setPackBanner(null);
    try {
      const result = await saveCustomPack(validation.pack, mediaFiles);
      if (!result.ok) {
        setPackBanner({
          tone: 'err',
          message:
            result.error ??
            'Lưu bộ đề thất bại. Vui lòng kiểm tra lại file và thử lại.',
        });
        return;
      }
      await refreshPacks();
      setPackBanner({
        tone: 'ok',
        savedPackName: result.pack.name,
        savedPackId: result.pack.id,
        message:
          result.syncMode === 'lan'
            ? `Đã lưu bộ đề "${result.pack.name}" (${result.pack.questions.length} câu) lên máy chủ LAN và đồng bộ thiết bị.`
            : `Đã lưu bộ đề "${result.pack.name}" (${result.pack.questions.length} câu) vào bộ nhớ trình duyệt cục bộ.`,
      });
      setJsonFileName('');
      setParsedJson(null);
      setJsonParseError(null);
      setMediaFiles([]);
      if (jsonInputRef.current) jsonInputRef.current.value = '';
      if (mediaInputRef.current) mediaInputRef.current.value = '';
    } catch {
      setPackBanner({
        tone: 'err',
        message: 'Lưu bộ đề thất bại. Vui lòng kiểm tra lại file và thử lại.',
      });
    } finally {
      setSavingPack(false);
    }
  };

  const handleConfirmDeletePack = async (pack: CustomPack) => {
    setDeletingId(pack.id);
    setPackBanner(null);
    try {
      await deleteCustomPack(pack.id);
      await refreshPacks();
      setConfirmDeleteId(null);
      setPackBanner({
        tone: 'ok',
        message: `Đã xóa bộ đề "${pack.name}".`,
      });
    } catch {
      setPackBanner({
        tone: 'err',
        message: `Không thể xóa bộ đề "${pack.name}".`,
      });
    } finally {
      setDeletingId(null);
    }
  };

  const copyTextToClipboard = async (text: string) => {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return;
    }
    const input = document.createElement('textarea');
    input.value = text;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    document.execCommand('copy');
    document.body.removeChild(input);
  };

  const handleCopyLanUrl = async (url: string) => {
    try {
      await copyTextToClipboard(url);
      setCopiedUrl(url);
      showToast('Đã sao chép địa chỉ LAN', 'ok');
      setTimeout(() => {
        setCopiedUrl((prev) => (prev === url ? null : prev));
      }, 2000);
    } catch {
      // Clipboard blocked in non-HTTPS contexts; user can still select text manually.
    }
  };

  const handleConnectCloud = async () => {
    const trimmed = tokenInput.trim();
    if (!trimmed) {
      setCloudBanner({
        tone: 'err',
        message: 'Vui lòng dán GitHub Personal Access Token (quyền gist) trước khi kết nối.',
      });
      return;
    }
    setConnectingCloud(true);
    setCloudBanner(null);
    try {
      const result = await connectCloud(trimmed);
      if (result.ok) {
        setTokenInput('');
        setCloudBanner({
          tone: 'ok',
          message: result.created
            ? 'Đã tạo Private Gist mới và đồng bộ tiến độ thành công!'
            : 'Đã kết nối lại Private Gist có sẵn và gộp tiến độ PC ↔ Điện thoại thành công!',
        });
      } else {
        setCloudBanner({
          tone: 'err',
          message: result.error ?? 'Không thể kết nối GitHub Gist.',
        });
      }
    } finally {
      setConnectingCloud(false);
    }
  };

  const handleSyncCloudNow = async () => {
    setSyncingCloud(true);
    setCloudBanner(null);
    try {
      const result = await syncCloudNow();
      if (result.ok) {
        setCloudBanner({
          tone: 'ok',
          message: 'Đã kéo, gộp không mất dữ liệu và đẩy tiến độ mới nhất lên Private Gist!',
        });
      } else {
        setCloudBanner({
          tone: 'err',
          message: result.error ?? 'Đồng bộ thất bại. Vui lòng thử lại.',
        });
      }
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleCopyPairingLink = async () => {
    if (!cloudConfig) return;
    try {
      const link = buildPairingLink(window.location.href, cloudConfig);
      await copyTextToClipboard(link);
      setCopiedPairingLink(true);
      showToast('Đã sao chép link ghép sang điện thoại', 'ok');
      setCloudBanner({
        tone: 'ok',
        message: 'Đã sao chép link ghép sang điện thoại. Hãy gửi riêng cho chính mình (Zalo/Telegram Cloud).',
      });
      window.setTimeout(() => setCopiedPairingLink(false), 2500);
    } catch {
      setCloudBanner({
        tone: 'err',
        message: 'Không thể sao chép link tự động. Vui lòng kiểm tra quyền clipboard của trình duyệt.',
      });
    }
  };

  const handleDisconnectCloud = () => {
    disconnectCloud();
    setCopiedPairingLink(false);
    setCloudBanner({
      tone: 'ok',
      message: 'Đã ngắt kết nối đám mây trên thiết bị này. Dữ liệu trên Private Gist và trình duyệt vẫn được giữ nguyên.',
    });
  };

  const handleExportBackup = () => {
    const today = new Date().toISOString().slice(0, 10);
    downloadJsonFile(`toeic-700-backup-${today}.json`, state);
    setBackupFeedback({
      tone: 'ok',
      message: `Đã xuất file sao lưu tiến độ toeic-700-backup-${today}.json.`,
    });
  };

  const handleImportBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setBackupFeedback(null);

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const checked = validateBackupState(parsed);
      if (!checked.valid || !checked.state) {
        setBackupFeedback({
          tone: 'err',
          message: checked.error ?? 'File sao lưu không hợp lệ.',
        });
        return;
      }
      replaceState(checked.state);
      setConfirmReset(false);
      setBackupFeedback({
        tone: 'ok',
        message: `Đã khôi phục tiến độ thành công (${checked.state.attempts.length} lượt làm bài, ${checked.state.completedRoadmapDays.length} ngày lộ trình, ${Object.keys(checked.state.srs).length} thẻ SRS).`,
      });
    } catch {
      setBackupFeedback({
        tone: 'err',
        message: 'Không thể đọc file sao lưu: vui lòng chọn đúng file JSON hợp lệ.',
      });
    } finally {
      if (backupInputRef.current) backupInputRef.current.value = '';
    }
  };

  const handleSetTheme = (target: 'light' | 'dark') => {
    if (state.theme !== target) {
      toggleTheme();
    }
  };

  const handleCopyRules = async () => {
    try {
      await copyTextToClipboard(FIRESTORE_SECURITY_RULES);
      setCopiedRules(true);
      showToast('Đã sao chép Firestore Security Rules', 'ok');
      window.setTimeout(() => setCopiedRules(false), 2000);
    } catch {
      setFirebaseBanner({
        tone: 'err',
        message: 'Không thể sao chép tự động. Vui lòng bôi đen đoạn Security Rules và sao chép thủ công.',
      });
    }
  };

  const handleSaveFirebaseConfig = async () => {
    setFirebaseBanner(null);
    const result = await applyFirebaseConfigInput(firebaseInput);
    if (!result.ok) {
      setFirebaseBanner({
        tone: 'err',
        message: result.error ?? 'Cấu hình Firebase không hợp lệ.',
      });
      return;
    }
    setFirebaseInput('');
    setConfigOpen(false);
    setFirebaseBanner({
      tone: 'ok',
      message: 'Đã lưu cấu hình Firebase và kích hoạt Đăng nhập Google ngay lập tức!',
    });
  };

  const handleRemoveFirebaseConfig = async () => {
    await removeRuntimeFirebaseConfig();
    setConfigOpen(true);
    setFirebaseBanner({
      tone: 'ok',
      message: 'Đã xóa cấu hình Firebase cục bộ khỏi trình duyệt này.',
    });
  };

  const handleGoogleSyncNow = async () => {
    setSyncingGoogle(true);
    setFirebaseBanner(null);
    try {
      const result = await syncCloudNow();
      if (result.ok) {
        setFirebaseBanner({
          tone: 'ok',
          message: 'Đã đồng bộ dữ liệu riêng của tài khoản Gmail với Firestore thành công!',
        });
      } else {
        setFirebaseBanner({
          tone: 'err',
          message: result.error ?? 'Không thể đồng bộ Firestore lúc này.',
        });
      }
    } finally {
      setSyncingGoogle(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="space-y-1">
        <h1 className="text-[22px] font-bold tracking-tight text-[var(--ink)]">
          Cài đặt &amp; Nạp đề
        </h1>
        <p className="text-[13.5px] text-[var(--muted)]">
          Đăng nhập Gmail để lưu bộ nhớ riêng từng tài khoản, nạp thêm bộ đề TOEIC ngoài kèm MP3/ảnh và sao lưu tiến độ học.
        </p>
      </div>

      {/* ================================================================= */}
      {/* SECTION 0: GMAIL SIGN-IN & ISOLATED PER-ACCOUNT STORAGE (FIREBASE)*/}
      {/* ================================================================= */}
      <section
        id="firebase-auth-settings"
        className="scroll-mt-20 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
              <GoogleMark className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[var(--ink)]">
                Tài khoản Gmail &amp; Bộ nhớ riêng (Firebase)
              </h2>
              <p className="mt-0.5 text-[13px] text-[var(--muted)]">
                Mỗi tài khoản Gmail có bộ nhớ đám mây và bộ nhớ cục bộ hoàn toàn tách biệt — đăng nhập trên điện thoại hay máy công ty là thấy ngay tiến độ của riêng bạn.
              </p>
            </div>
          </div>

          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold"
            style={
              authUser && syncMode === 'google' && !cloudError
                ? { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }
                : authUser && cloudError
                  ? { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }
                  : firebaseConfigSource !== 'none'
                    ? { backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }
                    : { backgroundColor: 'var(--surface-subtle)', color: 'var(--muted)' }
            }
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor:
                  authUser && syncMode === 'google' && !cloudError
                    ? 'var(--ok-text)'
                    : authUser && cloudError
                      ? 'var(--warn-text)'
                      : firebaseConfigSource !== 'none'
                        ? 'var(--accent)'
                        : 'var(--muted)',
              }}
            />
            {authUser
              ? cloudError
                ? 'Cần kiểm tra Firestore'
                : 'Bộ nhớ riêng • Đã đồng bộ'
              : firebaseConfigSource !== 'none'
                ? 'Sẵn sàng đăng nhập Google'
                : 'Chưa cấu hình Firebase'}
          </span>
        </div>

        {/* Active Signed-In Account Card */}
        {authUser && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
              {authUser.photoURL && !avatarFailed ? (
                  <img
                    src={authUser.photoURL}
                    alt={authUser.displayName ?? authUser.email ?? 'Google avatar'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-12 w-12 shrink-0 rounded-full border border-[var(--border)] object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] font-score text-[15px] font-bold text-[var(--accent-ink)]"
                  >
                    {getInitials(authUser.displayName, authUser.email)}
                  </span>
                )}
                <div className="min-w-0 space-y-0.5">
                  <div className="truncate text-[14.5px] font-bold text-[var(--ink)]">
                    {authUser.displayName || authUser.email || 'Tài khoản Google'}
                  </div>
                  {authUser.email && (
                    <div className="truncate font-score text-[12px] text-[var(--muted)]">
                      {authUser.email}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-score text-[11.5px] text-[var(--muted)]">
                    <span className="truncate">Đường dẫn riêng: users/{authUser.uid}</span>
                    <span>•</span>
                    <span>Đồng bộ: {formatSyncTime(googleLastSyncedAt ?? undefined)}</span>
                  </div>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={syncingGoogle}
                onClick={() => {
                  void handleGoogleSyncNow();
                }}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncingGoogle ? 'animate-spin' : ''}`}
                  strokeWidth={2}
                />
                {syncingGoogle ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
              </button>

              <button
                type="button"
                disabled={authBusy}
                onClick={() => {
                  void switchGoogleAccount();
                }}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-50 cursor-pointer"
              >
                <ArrowLeftRight className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                Đổi tài khoản Gmail
              </button>

              <button
                type="button"
                disabled={authBusy}
                onClick={() => {
                  void signOutGoogle();
                }}
                style={{
                  borderColor: 'var(--err-border)',
                  color: 'var(--err-text)',
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border bg-[var(--surface)] px-3.5 py-2 text-[12.5px] font-semibold transition-colors hover:bg-[var(--err-bg)] disabled:opacity-50 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={2} />
                Đăng xuất
              </button>
            </div>
          </div>
        )}

        {/* Configured & Signed-Out CTA */}
        {!authUser && firebaseConfigSource !== 'none' && (
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[13px] leading-relaxed text-[var(--muted)]">
              Đã kích hoạt cấu hình Firebase ({firebaseConfigSource === 'baked' ? 'tích hợp sẵn' : 'lưu cục bộ'}). Bấm nút bên phải để chọn tài khoản Gmail và tách riêng toàn bộ tiến độ học.
            </p>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => {
                void signInWithGoogle();
              }}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-[13.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50 cursor-pointer"
            >
              <GoogleMark className="h-4 w-4" />
              {authBusy ? 'Đang mở đăng nhập...' : 'Đăng nhập bằng Google (Gmail)'}
            </button>
          </div>
        )}

        {/* Collapsible Toggle when Already Configured */}
        {firebaseConfigSource !== 'none' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
            <button
              type="button"
              onClick={() => setConfigOpen((prev) => !prev)}
              aria-expanded={configOpen}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
            >
              {configOpen ? (
                <ChevronUp className="h-4 w-4" strokeWidth={2} />
              ) : (
                <ChevronDown className="h-4 w-4" strokeWidth={2} />
              )}
              Cấu hình Firebase ({firebaseConfigSource === 'baked' ? 'mặc định' : 'runtime'})
            </button>
            {firebaseConfigSource === 'runtime' && (
              <button
                type="button"
                onClick={() => {
                  void handleRemoveFirebaseConfig();
                }}
                className="text-[12px] font-semibold hover:underline cursor-pointer"
                style={{ color: 'var(--err-text)' }}
              >
                Xóa cấu hình cục bộ
              </button>
            )}
          </div>
        )}

        {/* 4-Step Setup & Smart Paste Panel */}
        {(firebaseConfigSource === 'none' || configOpen) && (
          <div className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 sm:p-5">
            <ol className="space-y-2.5 text-[13px] leading-relaxed text-[var(--ink)]">
              <li className="flex gap-2.5">
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-score text-[11px] font-bold text-[var(--accent)] mt-0.5">
                  1
                </span>
                <span>
                  Vào{' '}
                  <a
                    href={FIREBASE_CONSOLE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                  >
                    console.firebase.google.com
                    <ExternalLink className="h-3 w-3" strokeWidth={2} />
                  </a>{' '}
                  → Tạo dự án miễn phí (không cần thẻ thanh toán).
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-score text-[11px] font-bold text-[var(--accent)] mt-0.5">
                  2
                </span>
                <span>
                  Vào <strong>Authentication → Sign-in method → Bật Google</strong> và thêm tên miền{' '}
                  <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-score text-[12px] text-[var(--ink)]">
                    iris126-vne.github.io
                  </code>{' '}
                  vào <strong>Authentication → Settings → Authorized domains</strong>.
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-score text-[11px] font-bold text-[var(--accent)] mt-0.5">
                  3
                </span>
                <span>
                  Vào <strong>Firestore Database → Create database (Production mode)</strong> → dán bộ <strong>Security Rules</strong> bên dưới để khóa chặt mỗi Gmail chỉ đọc/ghi dữ liệu của chính mình!
                </span>
              </li>
              <li className="flex gap-2.5">
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-score text-[11px] font-bold text-[var(--accent)] mt-0.5">
                  4
                </span>
                <span>
                  Vào <strong>Project Settings → Your apps → Web (&lt;/&gt;)</strong> → sao chép đoạn{' '}
                  <code className="rounded bg-[var(--surface-subtle)] px-1 py-0.5 font-score text-[12px] text-[var(--ink)]">
                    firebaseConfig
                  </code>{' '}
                  dán vào ô bên dưới (chấp nhận cả đoạn JS lẫn JSON!) rồi bấm <strong>Lưu cấu hình Firebase</strong>.
                </span>
              </li>
            </ol>

            {/* Copyable Firestore Security Rules */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-bold text-[var(--ink)]">
                  Firestore Security Rules (bắt buộc để cách ly từng Gmail)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyRules();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
                >
                  {copiedRules ? (
                    <>
                      <Check className="h-3.5 w-3.5" style={{ color: 'var(--ok-text)' }} strokeWidth={2.2} />
                      Đã sao chép
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                      Sao chép Rules
                    </>
                  )}
                </button>
              </div>
              <pre className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 font-score text-[11.5px] leading-relaxed text-[var(--ink)]">
                <code>{FIRESTORE_SECURITY_RULES}</code>
              </pre>
            </div>

            {/* Smart Paste Textarea */}
            <div className="space-y-2">
              <label
                htmlFor="firebase-config-textarea"
                className="block text-[12.5px] font-bold text-[var(--ink)]"
              >
                Dán firebaseConfig (JS snippet hoặc JSON)
              </label>
              <textarea
                id="firebase-config-textarea"
                rows={6}
                value={firebaseInput}
                onChange={(e) => setFirebaseInput(e.target.value)}
                placeholder={`const firebaseConfig = {\n  apiKey: "...",\n  authDomain: "your-app.firebaseapp.com",\n  projectId: "your-app",\n  appId: "1:123456:web:abcdef"\n};`}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 font-score text-[12px] leading-relaxed text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
              />
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    void handleSaveFirebaseConfig();
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4" strokeWidth={2} />
                  Lưu cấu hình Firebase
                </button>
                {firebaseConfigSource === 'runtime' && (
                  <button
                    type="button"
                    onClick={() => {
                      void handleRemoveFirebaseConfig();
                    }}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[12.5px] font-semibold hover:bg-[var(--err-bg)] cursor-pointer"
                    style={{ color: 'var(--err-text)' }}
                  >
                    Xóa cấu hình cục bộ
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {(firebaseBanner || authError || (authUser && cloudError)) && (
          <div
            className="flex items-start gap-2 rounded-xl border px-4 py-3 text-[13px]"
            style={
              firebaseBanner?.tone === 'ok' && !authError && !(authUser && cloudError)
                ? {
                    backgroundColor: 'var(--ok-bg)',
                    borderColor: 'var(--ok-border)',
                    color: 'var(--ok-text)',
                  }
                : {
                    backgroundColor: 'var(--err-bg)',
                    borderColor: 'var(--err-border)',
                    color: 'var(--err-text)',
                  }
            }
          >
            {firebaseBanner?.tone === 'ok' && !authError && !(authUser && cloudError) ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
            )}
            <span>{authError ?? (authUser ? cloudError : null) ?? firebaseBanner?.message}</span>
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* SECTION 1: CUSTOM PACK IMPORTER                                   */}
      {/* ================================================================= */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
              <FolderPlus className="h-5 w-5" strokeWidth={1.9} />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[var(--ink)]">
                Nạp bộ đề ngoài (JSON + MP3 + PNG/JPG/WebP)
              </h2>
              <p className="mt-0.5 text-[13px] text-[var(--muted)]">
                Bộ đề tự nạp được lưu tách biệt hoàn toàn với 200 câu Full Mock gốc để bảo toàn độ chính xác của điểm thi thử.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
          >
            <Download className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
            Tải file JSON mẫu
          </button>
        </div>

        {/* File Pickers */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <label className="flex cursor-pointer flex-col gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-4 transition-colors hover:border-[var(--accent)]">
            <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--ink)]">
              <FileJson className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
              1. Chọn file JSON bộ đề (.json)
            </div>
            <span className="text-[12px] text-[var(--muted)]">
              {jsonFileName ? `Đã chọn: ${jsonFileName}` : 'Bắt buộc — 1 file JSON đúng mẫu'}
            </span>
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                void handleJsonChange(e);
              }}
              className="text-[12px] text-[var(--muted)] file:mr-3 file:rounded-md file:border-0 file:bg-[var(--accent-soft)] file:px-3 file:py-1.5 file:text-[12px] file:font-semibold file:text-[var(--accent)] hover:file:opacity-90"
            />
          </label>

          <label className="flex cursor-pointer flex-col gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-4 transition-colors hover:border-[var(--accent)]">
            <div className="flex items-center gap-2 text-[13px] font-bold text-[var(--ink)]">
              <Upload className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
              2. Đính kèm MP3 / ảnh minh họa (tùy chọn)
            </div>
            <span className="text-[12px] text-[var(--muted)]">
              {mediaFiles.length > 0
                ? `Đã chọn ${mediaFiles.length} tệp media`
                : 'Chọn nhiều tệp .mp3, .wav, .png, .jpg, .jpeg, .webp'}
            </span>
            <input
              ref={mediaInputRef}
              type="file"
              multiple
              accept=".mp3,.wav,.png,.jpg,.jpeg,.webp"
              onChange={handleMediaChange}
              className="text-[12px] text-[var(--muted)] file:mr-3 file:rounded-md file:border-0 file:bg-[var(--accent-soft)] file:px-3 file:py-1.5 file:text-[12px] file:font-semibold file:text-[var(--accent)] hover:file:opacity-90"
            />
          </label>
        </div>

        {/* JSON Parse Error */}
        {jsonParseError && (
          <div
            className="flex items-start gap-2.5 rounded-xl border p-4 text-[13px]"
            style={{
              backgroundColor: 'var(--err-bg)',
              borderColor: 'var(--err-border)',
              color: 'var(--err-text)',
            }}
          >
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
            <span>{jsonParseError}</span>
          </div>
        )}

        {/* Validation Preview Box */}
        {validation && (
          <div
            className="rounded-xl border p-4 space-y-3"
            style={
              validation.valid
                ? {
                    backgroundColor: 'var(--ok-bg)',
                    borderColor: 'var(--ok-border)',
                  }
                : {
                    backgroundColor: 'var(--err-bg)',
                    borderColor: 'var(--err-border)',
                  }
            }
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                {validation.valid ? (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: 'var(--ok-text)' }}
                    strokeWidth={2.1}
                  />
                ) : (
                  <XCircle
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: 'var(--err-text)' }}
                    strokeWidth={2.1}
                  />
                )}
                <div>
                  <div
                    className="text-[13.5px] font-bold"
                    style={{ color: validation.valid ? 'var(--ok-text)' : 'var(--err-text)' }}
                  >
                    {validation.valid && validation.pack
                      ? `Hợp lệ: ${validation.pack.name}`
                      : `Phát hiện ${validation.errors.length} lỗi cấu trúc JSON`}
                  </div>
                  {validation.valid && validation.pack && (
                    <p className="mt-0.5 font-score text-[12px]" style={{ color: 'var(--ok-text)' }}>
                      {validation.pack.questions.length} câu hỏi · {validation.pack.groups.length} nhóm đoạn văn/hội thoại · {validation.pack.mediaFiles?.length ?? 0} media tham chiếu · {mediaFiles.length} media đã chọn
                    </p>
                  )}
                </div>
              </div>
            </div>

            {validation.errors.length > 0 && (
              <ul
                className="list-disc space-y-1 pl-5 text-[12.5px]"
                style={{ color: 'var(--err-text)' }}
              >
                {validation.errors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            )}

            {validation.warnings.length > 0 && (
              <div
                className="rounded-lg border p-3 space-y-1.5"
                style={{
                  backgroundColor: 'var(--warn-bg)',
                  borderColor: 'var(--warn-border)',
                  color: 'var(--warn-text)',
                }}
              >
                <div className="flex items-center gap-1.5 text-[12px] font-bold">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  Cảnh báo thiếu tệp media ({validation.warnings.length})
                </div>
                <ul className="list-disc space-y-0.5 pl-5 text-[12px]">
                  {validation.warnings.slice(0, 8).map((warn, idx) => (
                    <li key={idx}>{warn}</li>
                  ))}
                  {validation.warnings.length > 8 && (
                    <li>… và {validation.warnings.length - 8} cảnh báo tương tự khác.</li>
                  )}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Save button */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!validation?.valid || savingPack}
            onClick={() => {
              void handleSavePack();
            }}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            <Upload className="h-4 w-4" strokeWidth={2} />
            {savingPack ? 'Đang lưu bộ đề...' : 'Lưu bộ đề vào kho'}
          </button>
        </div>

        {/* Save/Delete Banner */}
        {packBanner && (
          <div
            className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
            style={
              packBanner.tone === 'ok'
                ? {
                    backgroundColor: 'var(--ok-bg)',
                    borderColor: 'var(--ok-border)',
                    color: 'var(--ok-text)',
                  }
                : {
                    backgroundColor: 'var(--err-bg)',
                    borderColor: 'var(--err-border)',
                    color: 'var(--err-text)',
                  }
            }
          >
            <span className="text-[13px] font-medium">{packBanner.message}</span>
            {packBanner.savedPackName && (
              <button
                type="button"
                onClick={() => {
                  if (packBanner.savedPackId) {
                    setSelectedTestId(`custom:${packBanner.savedPackId}`);
                  }
                  setActiveTab('library');
                }}
                className="shrink-0 rounded-lg border px-3 py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer"
                style={{
                  borderColor: 'var(--ok-border)',
                  backgroundColor: 'var(--surface)',
                  color: 'var(--ink)',
                }}
              >
                Mở trong Phòng thi thử
              </button>
            )}
          </div>
        )}

        {/* Installed custom packs list */}
        <div className="border-t border-[var(--border)] pt-5 space-y-3">
          <h3 className="text-[14px] font-bold text-[var(--ink)]">
            Bộ đề tự nạp hiện có ({customPacks.length})
          </h3>

          {customPacks.length === 0 ? (
            <p className="rounded-lg bg-[var(--bg)] px-4 py-5 text-center text-[13px] text-[var(--muted)]">
              Chưa có bộ đề tự nạp nào trong kho.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--bg)]">
              {customPacks.map((pack) => {
                const confirming = confirmDeleteId === pack.id;
                const isDeleting = deletingId === pack.id;
                return (
                  <li
                    key={pack.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Layers className="h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={1.9} />
                        <span className="truncate text-[14px] font-bold text-[var(--ink)]">
                          {pack.name}
                        </span>
                      </div>
                      {pack.description && (
                        <p className="text-[12.5px] text-[var(--muted)]">{pack.description}</p>
                      )}
                      <div className="font-score text-[11.5px] text-[var(--muted)]">
                        {pack.questions.length} câu hỏi · {pack.mediaFiles?.length ?? 0} tệp media
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {confirming ? (
                        <>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => {
                              void handleConfirmDeletePack(pack);
                            }}
                            style={{
                              backgroundColor: 'var(--err-bg)',
                              borderColor: 'var(--err-border)',
                              color: 'var(--err-text)',
                            }}
                            className="rounded-lg border px-3 py-1.5 text-[12px] font-bold disabled:opacity-50 cursor-pointer"
                          >
                            {isDeleting ? 'Đang xóa...' : 'Xác nhận xóa'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ink)] cursor-pointer"
                          >
                            Hủy
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(pack.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[12px] font-semibold text-[var(--muted)] transition-colors hover:border-[var(--err-border)] hover:text-[var(--err-text)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.9} />
                          Xóa
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* ================================================================= */}
      {/* SECTION 2: CLOUD SYNC (PRIVATE GITHUB GIST — PC <-> PHONE 4G)     */}
      {/* ================================================================= */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
              <Cloud className="h-5 w-5" strokeWidth={1.9} />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[var(--ink)]">
                Tùy chọn thay thế: Đồng bộ qua GitHub Gist
              </h2>
              <p className="mt-0.5 text-[13px] text-[var(--muted)]">
                Học trên máy tính hay ngoài đường bằng 4G đều tự đồng bộ tiến độ, sổ lỗi và thẻ SRS qua Private Gist riêng tư của bạn.
              </p>
            </div>
          </div>

          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold"
            style={
              cloudConfig && !cloudError
                ? { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }
                : cloudConfig && cloudError
                  ? { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }
                  : { backgroundColor: 'var(--surface-subtle)', color: 'var(--muted)' }
            }
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor:
                  cloudConfig && !cloudError
                    ? 'var(--ok-text)'
                    : cloudConfig && cloudError
                      ? 'var(--warn-text)'
                      : 'var(--muted)',
              }}
            />
            {cloudConfig
              ? cloudError
                ? 'Cần kiểm tra đồng bộ'
                : 'Đã đồng bộ Đám mây'
              : 'Chưa kết nối'}
          </span>
        </div>

        {authUser && (
          <div
            className="flex items-start gap-2 rounded-xl border px-4 py-3 text-[13px]"
            style={{
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--border)',
              color: 'var(--ink)',
            }}
          >
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={2} />
            <span>
              Đang đăng nhập bằng Gmail (
              <strong className="font-score font-semibold">{authUser.email ?? authUser.uid}</strong>
              ) — bộ nhớ riêng đang đồng bộ qua Firebase Firestore. Hãy đăng xuất Google nếu muốn kết nối hoặc thao tác đồng bộ GitHub Gist.
            </span>
          </div>
        )}

        {!cloudConfig ? (
          <div className={`space-y-4 ${authUser ? 'opacity-60' : ''}`}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-2.5">
                <div className="text-[13px] font-bold text-[var(--ink)]">
                  Bước 1: Tạo GitHub Token (chỉ quyền Gist)
                </div>
                <p className="text-[12.5px] leading-relaxed text-[var(--muted)]">
                  Mở GitHub, cuộn xuống cuối trang bấm <strong>Generate token</strong> rồi sao chép mã bắt đầu bằng <code className="rounded bg-[var(--surface-subtle)] px-1 py-0.5 font-score text-[11.5px] text-[var(--ink)]">ghp_</code>.
                </p>
                <a
                  href={GITHUB_NEW_TOKEN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--surface-subtle)]"
                >
                  Tạo GitHub Token (chỉ quyền Gist)
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={2} />
                </a>
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-2.5">
                <label
                  htmlFor="github-gist-token-input"
                  className="block text-[13px] font-bold text-[var(--ink)]"
                >
                  Bước 2: Dán token &amp; kết nối
                </label>
                <input
                  id="github-gist-token-input"
                  type="password"
                  autoComplete="off"
                  disabled={authUser !== null}
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !connectingCloud && !authUser) {
                      void handleConnectCloud();
                    }
                  }}
                  placeholder="Dán token ghp_... vào đây"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 font-score text-[13px] text-[var(--ink)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none disabled:cursor-not-allowed"
                />
                <button
                  type="button"
                  disabled={connectingCloud || authUser !== null}
                  onClick={() => {
                    void handleConnectCloud();
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  <Cloud className="h-4 w-4" strokeWidth={2} />
                  {connectingCloud ? 'Đang kết nối...' : 'Kết nối & Đồng bộ ngay'}
                </button>
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-[var(--surface-subtle)] px-3.5 py-2.5 text-[12px] leading-relaxed text-[var(--muted)]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={2} />
              <span>
                Bảo mật riêng tư: Token chỉ lưu trong trình duyệt của bạn (localStorage), không bao giờ gửi về máy chủ bên thứ ba. Dữ liệu nằm trong <strong>Private Gist</strong> (không công khai) và tự gộp thông minh để không ghi đè lẫn nhau giữa PC và điện thoại.
              </span>
            </div>
          </div>
        ) : (
          <div className={`space-y-4 ${authUser ? 'opacity-60' : ''}`}>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4">
              <div className="space-y-0.5">
                <div className="text-[11.5px] font-medium text-[var(--muted)]">Tài khoản GitHub</div>
                <div className="font-score text-[13.5px] font-bold text-[var(--ink)] truncate">
                  {cloudConfig.login ? `@${cloudConfig.login}` : 'Đã xác thực'}
                </div>
              </div>
              <div className="space-y-0.5">
                <div className="text-[11.5px] font-medium text-[var(--muted)]">Private Gist ID</div>
                <div className="font-score text-[13.5px] font-bold text-[var(--ink)] truncate" title={cloudConfig.gistId}>
                  {cloudConfig.gistId.slice(0, 10)}…
                </div>
              </div>
              <div className="space-y-0.5">
                <div className="text-[11.5px] font-medium text-[var(--muted)]">Lần đồng bộ cuối</div>
                <div className="font-score text-[13px] font-semibold text-[var(--ink)]">
                  {formatSyncTime(cloudConfig.lastSyncedAt)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={syncingCloud || authUser !== null}
                onClick={() => {
                  void handleSyncCloudNow();
                }}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`h-4 w-4 ${syncingCloud ? 'animate-spin' : ''}`}
                  strokeWidth={2}
                />
                {syncingCloud ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
              </button>

              <button
                type="button"
                disabled={authUser !== null}
                onClick={() => {
                  void handleCopyPairingLink();
                }}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {copiedPairingLink ? (
                  <>
                    <Check className="h-4 w-4" style={{ color: 'var(--ok-text)' }} strokeWidth={2.2} />
                    Đã sao chép link ghép
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                    Sao chép link ghép sang điện thoại
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={authUser !== null}
                onClick={handleDisconnectCloud}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--muted)] transition-colors hover:border-[var(--err-border)] hover:text-[var(--err-text)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <Unlink className="h-3.5 w-3.5" strokeWidth={2} />
                Ngắt kết nối
              </button>
            </div>

            <div className="flex items-start gap-2 rounded-lg bg-[var(--surface-subtle)] px-3.5 py-2.5 text-[12px] leading-relaxed text-[var(--muted)]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" strokeWidth={2} />
              <span>
                <strong>Ghép nhanh 1 chạm:</strong> Gửi riêng link ghép cho chính mình qua Zalo/Telegram Cloud. Mã kết nối nằm sau dấu <code className="rounded bg-[var(--bg)] px-1 font-score text-[11.5px] text-[var(--ink)]">#sync=</code> nên không bao giờ đi qua máy chủ web và sẽ tự xóa khỏi thanh địa chỉ ngay khi mở trên điện thoại.
              </span>
            </div>
          </div>
        )}

        {(cloudBanner || cloudError) && (
          <div
            className="flex items-start gap-2 rounded-xl border px-4 py-3 text-[13px]"
            style={
              cloudBanner?.tone === 'ok' && !cloudError
                ? {
                    backgroundColor: 'var(--ok-bg)',
                    borderColor: 'var(--ok-border)',
                    color: 'var(--ok-text)',
                  }
                : {
                    backgroundColor: 'var(--err-bg)',
                    borderColor: 'var(--err-border)',
                    color: 'var(--err-text)',
                  }
            }
          >
            {cloudBanner?.tone === 'ok' && !cloudError ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
            )}
            <span>{cloudError ?? cloudBanner?.message}</span>
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* SECTION 3: MOBILE & LAN SYNC                                      */}
      {/* ================================================================= */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
              <Smartphone className="h-5 w-5" strokeWidth={1.9} />
            </div>
            <div>
              <h2 className="text-[16px] font-bold text-[var(--ink)]">
                Học trên điện thoại &amp; Đồng bộ LAN
              </h2>
              <p className="mt-0.5 text-[13px] text-[var(--muted)]">
                Mở đúng địa chỉ dưới đây trên điện thoại cùng mạng Wi-Fi để tự đồng bộ tiến độ, sổ lỗi và thẻ SRS.
              </p>
            </div>
          </div>

          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold"
            style={
              syncMode === 'lan' || (syncMode === 'cloud' && lanInfo)
                ? { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }
                : { backgroundColor: 'var(--surface-subtle)', color: 'var(--muted)' }
            }
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor:
                  syncMode === 'lan' || (syncMode === 'cloud' && lanInfo)
                    ? 'var(--ok-text)'
                    : 'var(--muted)',
              }}
            />
            {syncMode === 'google'
              ? lanInfo
                ? 'Google riêng · LAN sẵn sàng'
                : 'Đang dùng Google Firestore (tài khoản riêng)'
              : syncMode === 'cloud'
                ? lanInfo
                  ? 'Đám mây chính · LAN sẵn sàng'
                  : 'Đang dùng Đám mây (bản web tĩnh)'
                : syncMode === 'lan'
                  ? 'Đang đồng bộ LAN qua server.mjs'
                  : 'Chế độ cục bộ localStorage'}
          </span>
        </div>

        {lanInfo && lanInfo.lanUrls.length > 0 ? (
          <div className="space-y-2.5">
            {lanInfo.lanUrls.map((url) => {
              const copied = copiedUrl === url;
              return (
                <div
                  key={url}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <code className="break-all font-score text-[13.5px] font-semibold text-[var(--ink)]">
                    {url}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void handleCopyLanUrl(url);
                    }}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[12px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5" style={{ color: 'var(--ok-text)' }} strokeWidth={2.2} />
                        Đã sao chép
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={2} />
                        Sao chép địa chỉ
                      </>
                    )}
                  </button>
                </div>
              );
            })}
            <p className="font-score text-[11.5px] text-[var(--muted)]">
              Thư mục lưu dữ liệu trên PC: {lanInfo.dataDir}
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-4 text-[13px] leading-relaxed text-[var(--muted)]">
            Hiện ứng dụng chưa kết nối được với máy chủ đồng bộ LAN. Trên máy tính, hãy mở tệp{' '}
            <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-score text-[12px] text-[var(--ink)]">
              start-toeic700.bat
            </code>{' '}
            (hoặc chạy{' '}
            <code className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-score text-[12px] text-[var(--ink)]">
              node server.mjs
            </code>
            ) để bật địa chỉ Wi-Fi cho điện thoại.
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* SECTION 3: APPEARANCE, BACKUP & RESET                             */}
      {/* ================================================================= */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-6">
        <h2 className="text-[16px] font-bold text-[var(--ink)]">
          Giao diện &amp; Sao lưu tiến độ
        </h2>

        {/* Theme & Font size */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-[var(--ink)]">Chủ đề giao diện</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={state.theme === 'light'}
                onClick={() => handleSetTheme('light')}
                className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                  state.theme === 'light'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Sun className="h-4 w-4" strokeWidth={2} />
                Sáng (Study4)
              </button>
              <button
                type="button"
                aria-pressed={state.theme === 'dark'}
                onClick={() => handleSetTheme('dark')}
                className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                  state.theme === 'dark'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Moon className="h-4 w-4" strokeWidth={2} />
                Tối (Slate C)
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[13px] font-semibold text-[var(--ink)]">
              Cỡ chữ học tập mặc định
            </div>
            <div className="grid grid-cols-3 gap-2">
              {FONT_SIZES.map((size) => {
                const active = state.fontSize === size;
                return (
                  <button
                    key={size}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFontSize(size)}
                    className={`rounded-lg border px-3 py-2.5 font-score text-[13px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {size}px
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Backup Export / Restore */}
        <div className="border-t border-[var(--border)] pt-5 space-y-3">
          <div className="text-[13px] font-semibold text-[var(--ink)]">
            Sao lưu &amp; Khôi phục dữ liệu học
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <Download className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
              Xuất file sao lưu tiến độ (.json)
            </button>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)]">
              <Upload className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
              Khôi phục từ file sao lưu (.json)
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  void handleImportBackup(e);
                }}
                className="sr-only"
              />
            </label>
          </div>

          {backupFeedback && (
            <div
              className="rounded-lg border px-4 py-2.5 text-[13px]"
              style={
                backupFeedback.tone === 'ok'
                  ? {
                      backgroundColor: 'var(--ok-bg)',
                      borderColor: 'var(--ok-border)',
                      color: 'var(--ok-text)',
                    }
                  : {
                      backgroundColor: 'var(--err-bg)',
                      borderColor: 'var(--err-border)',
                      color: 'var(--err-text)',
                    }
              }
            >
              {backupFeedback.message}
            </div>
          )}
        </div>

        {/* Danger Zone: 2-step Reset */}
        <div className="border-t border-[var(--border)] pt-5 space-y-3">
          <div className="text-[13px] font-semibold text-[var(--ink)]">Đặt lại dữ liệu</div>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              style={{
                backgroundColor: 'var(--err-bg)',
                borderColor: 'var(--err-border)',
                color: 'var(--err-text)',
              }}
              className="inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-[13px] font-semibold transition-opacity hover:opacity-90 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" strokeWidth={2} />
              Đặt lại toàn bộ tiến độ
            </button>
          ) : (
            <div
              className="rounded-xl border p-4 space-y-3"
              style={{
                backgroundColor: 'var(--err-bg)',
                borderColor: 'var(--err-border)',
                color: 'var(--err-text)',
              }}
            >
              <div className="flex items-start gap-2 text-[13px] font-semibold">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} />
                <span>
                  Bạn chắc chắn muốn xóa toàn bộ lịch sử làm bài ({state.attempts.length} lượt), sổ lỗi ({Object.keys(state.mistakes).length} câu), tiến độ lộ trình ({state.completedRoadmapDays.length} ngày) và thẻ SRS ({Object.keys(state.srs).length} thẻ)? Hành động này không thể hoàn tác.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resetProgress();
                    setConfirmReset(false);
                    setBackupFeedback({
                      tone: 'ok',
                      message: 'Đã đặt lại toàn bộ tiến độ học về trạng thái ban đầu.',
                    });
                  }}
                  style={{
                    backgroundColor: 'var(--err-text)',
                    color: 'var(--surface)',
                  }}
                  className="rounded-lg px-4 py-2 text-[12.5px] font-bold cursor-pointer"
                >
                  Xác nhận xóa vĩnh viễn
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-[12.5px] font-semibold text-[var(--ink)] cursor-pointer"
                >
                  Hủy
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
