import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Cloud,
  Info,
  Layers,
  LogOut,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  AlertTriangle,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useApp, type NavTab } from '../context/AppContext';
import { SRS_DECK } from '../data/srsDeck';
import { getDueSrsCards } from '../lib/srs';

interface PrimaryNavItem {
  id: Exclude<NavTab, 'settings'>;
  label: string;
  mobileLabel: string;
  icon: LucideIcon;
}

const PRIMARY_TABS: readonly PrimaryNavItem[] = [
  {
    id: 'library',
    label: 'Thư viện đề thi',
    mobileLabel: 'Thư viện',
    icon: BookOpen,
  },
  {
    id: 'roadmap',
    label: 'Lộ trình 700',
    mobileLabel: 'Lộ trình',
    icon: CalendarDays,
  },
  {
    id: 'flashcards',
    label: 'Flashcards & Sổ lỗi',
    mobileLabel: 'Flashcards',
    icon: Layers,
  },
  {
    id: 'analytics',
    label: 'Thống kê',
    mobileLabel: 'Thống kê',
    icon: BarChart3,
  },
];

const FONT_SIZES: readonly (15 | 17 | 19)[] = [15, 17, 19];

function GoogleGMark({ className = 'h-3.5 w-3.5' }: { className?: string }) {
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

function getShortUserLabel(displayName: string | null, email: string | null): string {
  const cleanName = displayName?.trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/);
    return parts[parts.length - 1] || cleanName;
  }
  const cleanEmail = email?.trim();
  if (cleanEmail) {
    return cleanEmail.split('@')[0] || cleanEmail;
  }
  return 'Tài khoản';
}

function getUserInitials(displayName: string | null, email: string | null): string {
  const source = displayName?.trim() || email?.trim() || 'G';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function AppShell({ children }: { children: ReactNode }) {
  const {
    state,
    activeTab,
    setActiveTab,
    setSelectedTestId,
    syncMode,
    cloudError,
    authUser,
    authBusy,
    firebaseConfigSource,
    guestHasProgressToImport,
    saveStatus,
    activeSession,
    toast,
    dismissToast,
    toggleTheme,
    setFontSize,
    signInWithGoogle,
    switchGoogleAccount,
    signOutGoogle,
    syncCloudNow,
    importGuestProgressToAccount,
    dismissGuestImport,
  } = useApp();

  const [menuOpen, setMenuOpen] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [syncingMenu, setSyncingMenu] = useState(false);
  const [importingGuest, setImportingGuest] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!loginModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLoginModalOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [loginModalOpen]);

  useEffect(() => {
    setAvatarFailed(false);
    setMenuOpen(false);
  }, [authUser?.uid, authUser?.photoURL]);

  useEffect(() => {
    if (!menuOpen) return;

    const handleOutside = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const unresolvedMistakes = useMemo(
    () => Object.values(state.mistakes).filter((m) => !m.mastered).length,
    [state.mistakes],
  );

  const dueSrsCount = useMemo(
    () =>
      getDueSrsCards(
        [...(state.customSrsCards ?? []), ...SRS_DECK],
        state.srs,
        new Date().toISOString(),
      ).length,
    [state.customSrsCards, state.srs],
  );

  const renderToast = () => {
    if (!toast) return null;
    const toneStyle =
      toast.tone === 'warn'
        ? {
            backgroundColor: 'var(--warn-bg)',
            borderColor: 'var(--warn-border)',
            color: 'var(--warn-text)',
          }
        : toast.tone === 'info'
          ? {
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--accent)',
              color: 'var(--accent)',
            }
          : {
              backgroundColor: 'var(--ok-bg)',
              borderColor: 'var(--ok-border)',
              color: 'var(--ok-text)',
            };
    const ToastIcon =
      toast.tone === 'warn' ? AlertTriangle : toast.tone === 'info' ? Info : CheckCircle2;

    return (
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed bottom-20 right-4 z-[60] max-w-[360px] lg:bottom-5 lg:right-5"
      >
        <div
          style={toneStyle}
          className="pointer-events-auto flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px] font-semibold shadow-lg"
        >
          <ToastIcon className="h-4 w-4 shrink-0" strokeWidth={2.1} />
          <span className="leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Đóng thông báo"
            className="ml-1 rounded p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        </div>
      </div>
    );
  };

  // Focus Mode: hide navigation chrome completely so the study/exam canvas gets full width.
  if (activeSession !== null) {
    return (
      <main className="min-h-screen w-full bg-[var(--bg)] text-[var(--ink)]">
        {children}
        {renderToast()}
      </main>
    );
  }

  const isDark = state.theme === 'dark';

  const handleNavigate = (tab: NavTab) => {
    setActiveTab(tab);
    setMenuOpen(false);
    if (tab === 'library') {
      setSelectedTestId(null);
    }
  };

  const handleOpenFirebaseSetup = () => {
    handleNavigate('settings');
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        const el = document.getElementById('firebase-auth-settings');
        el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const handleLoginClick = () => {
    if (firebaseConfigSource === 'none') {
      setLoginModalOpen(true);
      return;
    }
    void signInWithGoogle();
  };

  const handleMenuSyncNow = async () => {
    setSyncingMenu(true);
    try {
      await syncCloudNow();
    } finally {
      setSyncingMenu(false);
      setMenuOpen(false);
    }
  };

  const handleImportGuest = async () => {
    setImportingGuest(true);
    try {
      await importGuestProgressToAccount();
    } finally {
      setImportingGuest(false);
    }
  };

  const isCloudSynced =
    (syncMode === 'google' || syncMode === 'cloud') &&
    !cloudError &&
    saveStatus === 'saved';

  const syncShortLabel =
    saveStatus === 'saving'
      ? 'Đang lưu...'
      : saveStatus === 'error'
        ? 'Lỗi lưu'
        : syncMode === 'google'
          ? 'Google'
          : syncMode === 'cloud'
            ? 'Đám mây'
            : syncMode === 'lan'
              ? 'LAN'
              : 'Cục bộ';

  const syncFullLabel =
    saveStatus === 'saving'
      ? 'Đang lưu...'
      : saveStatus === 'error'
        ? 'Lỗi lưu dữ liệu'
        : syncMode === 'google'
          ? 'Đã đồng bộ Google'
          : syncMode === 'cloud'
            ? 'Đã đồng bộ Đám mây'
            : syncMode === 'lan'
              ? 'Đã đồng bộ LAN'
              : 'Chế độ cục bộ';

  const syncDotColor =
    saveStatus === 'error'
      ? 'var(--err-text)'
      : saveStatus === 'saving'
        ? 'var(--warn-text)'
        : cloudError
          ? 'var(--warn-text)'
          : syncMode === 'google' || syncMode === 'cloud' || syncMode === 'lan'
            ? 'var(--ok-text)'
            : 'var(--muted)';

  const syncTitle = cloudError ? `${syncFullLabel} — ${cloudError}` : syncFullLabel;

  const badgeTotal = unresolvedMistakes + dueSrsCount;
  const shortUserLabel = authUser
    ? getShortUserLabel(authUser.displayName, authUser.email)
    : '';
  const userInitials = authUser
    ? getUserInitials(authUser.displayName, authUser.email)
    : '';

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      {/* Study4-style sticky top white horizontal navbar */}
      <header className="sticky top-0 z-30 h-16 border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-2 px-3 sm:px-6">
          {/* Left: Brand mark */}
          <button
            type="button"
            onClick={() => handleNavigate('library')}
            aria-label="Về trang Thư viện đề thi TOEIC 700"
            className="flex shrink-0 items-center gap-1.5 sm:gap-2.5 rounded-lg py-1 pr-1 sm:pr-2 text-left transition-opacity hover:opacity-90 cursor-pointer"
          >
            <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] font-score text-[12px] sm:text-[13px] font-bold tracking-tight text-[var(--accent-ink)]">
              700
            </div>
            <div className="min-w-0 leading-tight">
              <div className="text-[14px] sm:text-[15.5px] font-extrabold tracking-tight text-[var(--ink)] whitespace-nowrap">
                TOEIC 700
              </div>
              <div className="hidden xl:block text-[10.5px] font-medium text-[var(--muted)] whitespace-nowrap">
                Study4 × IIG CBT
              </div>
            </div>
          </button>

          {/* Center-Right: Desktop Horizontal Navigation Links */}
          <nav
            aria-label="Điều hướng chính"
            className="hidden lg:flex h-full items-center gap-0.5 xl:gap-1"
          >
            {PRIMARY_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              const isFlashcards = tab.id === 'flashcards';

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleNavigate(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative flex h-full items-center gap-1.5 whitespace-nowrap px-2.5 xl:px-3.5 text-[13px] xl:text-[13.5px] transition-colors cursor-pointer ${
                    isActive
                      ? 'font-semibold text-[var(--accent)]'
                      : 'font-medium text-[var(--muted)] hover:bg-[var(--surface-subtle)]/60 hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {isFlashcards && badgeTotal > 0 && (
                    <span
                      title={`${unresolvedMistakes} câu lỗi chưa thuộc · ${dueSrsCount} thẻ SRS đến hạn`}
                      className={`inline-flex items-center justify-center rounded-full px-1.5 py-0.5 font-score text-[10.5px] font-bold leading-none ${
                        unresolvedMistakes > 0
                          ? 'bg-[var(--err-bg)] text-[var(--err-text)]'
                          : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      }`}
                    >
                      {unresolvedMistakes > 0 ? unresolvedMistakes : dueSrsCount}
                    </span>
                  )}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-2 bottom-0 h-[2.5px] rounded-t-full bg-[var(--accent)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Far-Right: Utility Controls + Study4 Google Login / Account Switcher */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            {/* Sync Status Pill (clickable to Settings) */}
            <button
              type="button"
              onClick={() => handleNavigate('settings')}
              title={syncTitle}
              aria-label={syncFullLabel}
              className="inline-flex h-8 w-8 xl:w-auto items-center justify-center gap-1.5 rounded-full border px-0 xl:px-2.5 text-[11.5px] font-semibold transition-opacity hover:opacity-85 cursor-pointer"
              style={
                saveStatus === 'error'
                  ? {
                      backgroundColor: 'var(--err-bg)',
                      borderColor: 'var(--err-border)',
                      color: 'var(--err-text)',
                    }
                  : isCloudSynced
                    ? {
                        backgroundColor: 'var(--ok-bg)',
                        borderColor: 'var(--ok-border)',
                        color: 'var(--ok-text)',
                      }
                    : syncMode === 'lan' && saveStatus === 'saved'
                      ? {
                          backgroundColor: 'var(--ok-bg)',
                          borderColor: 'var(--ok-border)',
                          color: 'var(--ok-text)',
                        }
                      : {
                          backgroundColor: 'var(--surface-subtle)',
                          borderColor: 'var(--border)',
                          color: 'var(--muted)',
                        }
              }
            >
              {isCloudSynced ? (
                <Cloud className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              ) : (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: syncDotColor }}
                />
              )}
              <span className="hidden xl:inline whitespace-nowrap">{syncShortLabel}</span>
            </button>

            {/* Font size selector (15 | 17 | 19) */}
            <div
              role="group"
              aria-label="Chọn cỡ chữ học tập"
              className="hidden xl:inline-flex h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5"
            >
              {FONT_SIZES.map((size) => {
                const selected = state.fontSize === size;
                return (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setFontSize(size)}
                    aria-pressed={selected}
                    title={`Cỡ chữ ${size}px`}
                    className={`h-full rounded-md px-1.5 font-score text-[11px] font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {size}
                  </button>
                );
              })}
            </div>

            {/* Light/Dark Icon Button */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
              title={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              {isDark ? (
                <Moon className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.9} />
              ) : (
                <Sun className="h-4 w-4 text-[var(--muted)]" strokeWidth={1.9} />
              )}
            </button>

            {/* Settings & Pack Importer Button */}
            <button
              type="button"
              onClick={() => handleNavigate('settings')}
              aria-label="Cài đặt & Nạp đề"
              title="Cài đặt & Nạp đề"
              aria-current={activeTab === 'settings' ? 'page' : undefined}
              className={`inline-flex h-8 w-8 xl:w-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-0 xl:px-2.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                activeTab === 'settings'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
              }`}
            >
              <Settings className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              <span className="hidden xl:inline">Cài đặt</span>
            </button>

            {/* Study4-style Login Button OR Signed-In Account Switcher */}
            {!authUser ? (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleLoginClick}
                aria-label="Đăng nhập bằng tài khoản Google"
                title={
                  firebaseConfigSource === 'none'
                    ? 'Thiết lập Firebase để bật đăng nhập Gmail'
                    : 'Đăng nhập bằng Gmail để lưu tiến độ riêng'
                }
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent)] px-2.5 sm:px-3.5 text-[12px] sm:text-[12.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              >
                <GoogleGMark className="h-3.5 w-3.5" />
                <span>{authBusy ? 'Đang mở...' : 'Đăng nhập'}</span>
              </button>
            ) : (
              <div ref={menuContainerRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label={`Tài khoản ${authUser.email ?? shortUserLabel}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] pl-1 pr-2.5 text-[12px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] cursor-pointer"
                >
                  {authUser.photoURL && !avatarFailed ? (
                    <img
                      src={authUser.photoURL}
                      alt={authUser.displayName ?? authUser.email ?? 'Google avatar'}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="h-6 w-6 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] font-score text-[10px] font-bold text-[var(--accent-ink)]"
                    >
                      {userInitials}
                    </span>
                  )}
                  <span className="max-w-[68px] sm:max-w-[96px] xl:max-w-[120px] truncate">
                    {shortUserLabel}
                  </span>
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    aria-label="Menu tài khoản Google"
                    className="absolute right-0 top-10 z-50 w-72 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg"
                  >
                    {/* Header */}
                    <div className="rounded-lg bg-[var(--bg)] p-3 space-y-1.5">
                      <div className="truncate text-[13.5px] font-bold text-[var(--ink)]">
                        {authUser.displayName || shortUserLabel}
                      </div>
                      {authUser.email && (
                        <div className="truncate font-score text-[11.5px] text-[var(--muted)]">
                          {authUser.email}
                        </div>
                      )}
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                        style={
                          syncMode === 'google' && !cloudError
                            ? { backgroundColor: 'var(--ok-bg)', color: 'var(--ok-text)' }
                            : { backgroundColor: 'var(--warn-bg)', color: 'var(--warn-text)' }
                        }
                      >
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full"
                          style={{
                            backgroundColor:
                              syncMode === 'google' && !cloudError
                                ? 'var(--ok-text)'
                                : 'var(--warn-text)',
                          }}
                        />
                        {syncMode === 'google' && !cloudError
                          ? 'Bộ nhớ riêng • Đã đồng bộ Google'
                          : cloudError
                            ? 'Bộ nhớ riêng • Lỗi đồng bộ'
                            : 'Bộ nhớ riêng • Đang ngoại tuyến'}
                      </span>
                    </div>

                    <div className="my-1.5 space-y-0.5">
                      <button
                        type="button"
                        role="menuitem"
                        disabled={syncingMenu}
                        onClick={() => {
                          void handleMenuSyncNow();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw
                          className={`h-4 w-4 text-[var(--accent)] ${syncingMenu ? 'animate-spin' : ''}`}
                          strokeWidth={1.9}
                        />
                        {syncingMenu ? 'Đang đồng bộ...' : 'Đồng bộ ngay'}
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        disabled={authBusy}
                        onClick={() => {
                          setMenuOpen(false);
                          void switchGoogleAccount();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-50 cursor-pointer"
                      >
                        <ArrowLeftRight className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.9} />
                        Đổi tài khoản Gmail
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNavigate('settings')}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
                      >
                        <Settings className="h-4 w-4 text-[var(--muted)]" strokeWidth={1.9} />
                        Cài đặt &amp; Nạp đề
                      </button>
                    </div>

                    <div className="border-t border-[var(--border)] pt-1.5">
                      <button
                        type="button"
                        role="menuitem"
                        disabled={authBusy}
                        onClick={() => {
                          setMenuOpen(false);
                          void signOutGoogle();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-semibold transition-colors hover:bg-[var(--err-bg)] disabled:opacity-50 cursor-pointer"
                        style={{ color: 'var(--err-text)' }}
                      >
                        <LogOut className="h-4 w-4" strokeWidth={2} />
                        Đăng xuất
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Optional Guest Progress Import Banner */}
      {authUser && guestHasProgressToImport && (
        <div
          role="region"
          aria-label="Chuyển tiến độ từ chế độ khách"
          className="border-b border-[var(--warn-border)] bg-[var(--warn-bg)]"
        >
          <div className="mx-auto flex max-w-[1280px] flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--warn-text)' }}>
              Tài khoản{' '}
              <strong className="font-score font-bold">
                {authUser.email ?? authUser.displayName ?? authUser.uid}
              </strong>{' '}
              chưa có dữ liệu trên mây, nhưng máy này đang có tiến độ học ở chế độ khách. Bạn có muốn chuyển vào bộ nhớ riêng của tài khoản này không?
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={importingGuest}
                onClick={() => {
                  void handleImportGuest();
                }}
                className="rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-[12.5px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60 cursor-pointer"
              >
                {importingGuest ? 'Đang chuyển...' : 'Chuyển vào tài khoản'}
              </button>
              <button
                type="button"
                disabled={importingGuest}
                onClick={dismissGuestImport}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-[12.5px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
              >
                Bắt đầu mới (để trống)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <main className="pb-20 lg:pb-10">
        <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6">
          {children}
        </div>
      </main>

      {/* Mobile & Tablet Fixed 4-Tab Bottom Navigation Bar */}
      <nav
        aria-label="Điều hướng di động"
        className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-4 border-t border-[var(--border)] bg-[var(--surface)] lg:hidden"
      >
        {PRIMARY_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const isFlashcards = tab.id === 'flashcards';

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleNavigate(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={tab.label}
              className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer ${
                isActive ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-5 top-0 h-[2px] rounded-b-full bg-[var(--accent)]"
                />
              )}
              <span className="relative">
                <Icon className="h-[19px] w-[19px]" strokeWidth={isActive ? 2.1 : 1.7} />
                {isFlashcards && unresolvedMistakes > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full bg-[var(--err-text)]"
                  />
                )}
              </span>
              <span
                className={`truncate max-w-full text-[11px] ${
                  isActive ? 'font-semibold' : 'font-medium'
                }`}
              >
                {tab.mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>
      {/* Friendly Non-Intimidating Login Choice Modal */}
      {loginModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="login-choice-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div
            aria-hidden="true"
            onClick={() => setLoginModalOpen(false)}
            className="absolute inset-0"
          />
          <div className="relative w-full max-w-[460px] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2
                  id="login-choice-title"
                  className="text-[17px] font-bold text-[var(--ink)]"
                >
                  Đăng nhập &amp; Đồng bộ tiến độ
                </h2>
                <p className="text-[13px] text-[var(--muted)]">
                  Hiện bạn vẫn đang học bình thường ở chế độ khách (lưu ngay trên máy này).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLoginModalOpen(false)}
                aria-label="Đóng hộp thoại đăng nhập"
                className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-4.5 w-4.5" strokeWidth={2} />
              </button>
            </div>

            <div className="space-y-3">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                    <GoogleGMark className="h-4.5 w-4.5" />
                  </div>
                  <div className="text-[14px] font-bold text-[var(--ink)]">
                    Đăng nhập Gmail (Bộ nhớ riêng từng tài khoản)
                  </div>
                </div>
                <p className="text-[12.5px] leading-relaxed text-[var(--muted)]">
                  Tách biệt hoàn toàn lịch sử làm bài, thẻ Flashcards và bản nháp theo từng tài khoản Google — đăng nhập ở điện thoại hay máy tính đều thấy ngay.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setLoginModalOpen(false);
                    handleOpenFirebaseSetup();
                  }}
                  className="w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 text-[13px] font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
                >
                  Mở hướng dẫn gắn Firebase (2 phút)
                </button>
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-[13.5px] font-bold text-[var(--ink)]">
                  <Cloud className="h-4 w-4 text-[var(--accent)]" strokeWidth={2} />
                  Hoặc dùng Đồng bộ GitHub Gist / Sao lưu JSON ngay
                </div>
                <p className="text-[12.5px] leading-relaxed text-[var(--muted)]">
                  Không cần tạo Firebase — sao lưu nhanh bằng file JSON hoặc đồng bộ tự động qua Private GitHub Gist.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setLoginModalOpen(false);
                    handleNavigate('settings');
                  }}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-[13px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] cursor-pointer"
                >
                  Mở Đồng bộ &amp; Sao lưu
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {renderToast()}
    </div>
  );
}
