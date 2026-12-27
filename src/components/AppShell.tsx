import { useMemo, type ReactNode } from 'react';
import {
  BookMarked,
  CalendarDays,
  ClipboardCheck,
  Cloud,
  Layers,
  Moon,
  Settings,
  Sun,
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
    id: 'today',
    label: 'Hôm nay',
    mobileLabel: 'Hôm nay',
    icon: CalendarDays,
  },
  {
    id: 'drills',
    label: 'Luyện Part',
    mobileLabel: 'Luyện Part',
    icon: Layers,
  },
  {
    id: 'exams',
    label: 'Thi thử',
    mobileLabel: 'Thi thử',
    icon: ClipboardCheck,
  },
  {
    id: 'review',
    label: 'Sổ lỗi & Từ vựng',
    mobileLabel: 'Sổ lỗi',
    icon: BookMarked,
  },
];

const FONT_SIZES: readonly (15 | 17 | 19)[] = [15, 17, 19];

export function AppShell({ children }: { children: ReactNode }) {
  const {
    state,
    activeTab,
    setActiveTab,
    syncMode,
    cloudError,
    saveStatus,
    activeSession,
    toggleTheme,
    setFontSize,
  } = useApp();

  const unresolvedMistakes = useMemo(
    () => Object.values(state.mistakes).filter((m) => !m.mastered).length,
    [state.mistakes],
  );

  const dueSrsCount = useMemo(
    () => getDueSrsCards(SRS_DECK, state.srs, new Date().toISOString()).length,
    [state.srs],
  );

  // Focus Mode: hide navigation chrome completely so the study canvas gets full width.
  if (activeSession !== null) {
    return (
      <main className="min-h-screen w-full bg-[var(--bg)] text-[var(--ink)]">
        {children}
      </main>
    );
  }

  const isDark = state.theme === 'dark';

  const syncLabel =
    saveStatus === 'saving'
      ? 'Đang lưu...'
      : saveStatus === 'error'
        ? 'Lỗi lưu dữ liệu'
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
          : syncMode === 'cloud' || syncMode === 'lan'
            ? 'var(--ok-text)'
            : 'var(--muted)';

  const syncTitle = cloudError ? `${syncLabel} — ${cloudError}` : syncLabel;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      {/* Desktop fixed 220px sidebar */}
      <aside
        aria-label="Điều hướng chính"
        className="hidden md:fixed md:inset-y-0 md:left-0 md:z-30 md:flex md:w-[220px] md:flex-col border-r border-[var(--border)] bg-[var(--surface)]"
      >
        {/* Brand mark */}
        <div className="flex items-center gap-3 px-4 py-5 border-b border-[var(--border)]">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] font-score text-[13px] font-bold tracking-tight">
            700
          </div>
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold tracking-tight text-[var(--ink)]">
              TOEIC Studio
            </div>
            <div className="truncate text-[11px] text-[var(--muted)]">
              Lộ trình 8 tuần
            </div>
          </div>
        </div>

        {/* 4 primary navigation tabs */}
        <nav className="flex-1 space-y-1 px-2.5 py-4">
          {PRIMARY_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const isReview = tab.id === 'review';

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`group relative flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[13.5px] transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                    : 'font-medium text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--accent)]"
                  />
                )}
                <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
                <span className="truncate flex-1">{tab.label}</span>
                {isReview && (unresolvedMistakes > 0 || dueSrsCount > 0) && (
                  <span
                    className="flex shrink-0 items-center gap-1 font-score text-[10.5px]"
                    title={`${unresolvedMistakes} câu lỗi chưa vững · ${dueSrsCount} thẻ SRS đến hạn`}
                  >
                    {unresolvedMistakes > 0 && (
                      <span className="rounded px-1.5 py-0.5 bg-[var(--err-bg)] text-[var(--err-text)]">
                        {unresolvedMistakes}
                      </span>
                    )}
                    {dueSrsCount > 0 && (
                      <span className="rounded px-1.5 py-0.5 bg-[var(--surface-subtle)] text-[var(--muted)]">
                        {dueSrsCount}
                      </span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Compact sidebar footer */}
        <div className="space-y-2.5 border-t border-[var(--border)] p-3">
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            aria-current={activeTab === 'settings' ? 'page' : undefined}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                : 'font-medium text-[var(--muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
            }`}
          >
            <Settings className="h-4 w-4 shrink-0" strokeWidth={1.8} />
            <span className="truncate">Cài đặt &amp; Nạp đề</span>
          </button>

          {/* Theme toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
            className="flex w-full items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              {isDark ? (
                <Moon className="h-3.5 w-3.5 text-[var(--accent)]" strokeWidth={1.8} />
              ) : (
                <Sun className="h-3.5 w-3.5 text-[var(--muted)]" strokeWidth={1.8} />
              )}
              <span>{isDark ? 'Tối' : 'Sáng'}</span>
            </span>
            <span className="text-[11px] text-[var(--muted)]">
              Sáng / Tối
            </span>
          </button>

          {/* Study font size selector */}
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-[11.5px] font-medium text-[var(--muted)]">Cỡ chữ</span>
            <div
              role="group"
              aria-label="Chọn cỡ chữ học tập"
              className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5"
            >
              {FONT_SIZES.map((size) => {
                const selected = state.fontSize === size;
                return (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setFontSize(size)}
                    aria-pressed={selected}
                    className={`rounded px-2 py-0.5 font-score text-[11px] transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[var(--accent)] font-semibold text-[var(--accent-ink)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {size}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sync status pill */}
          <div
            title={syncTitle}
            className={`flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[11px] font-medium ${
              saveStatus === 'error'
                ? 'bg-[var(--err-bg)] text-[var(--err-text)]'
                : syncMode === 'cloud' && !cloudError
                  ? 'bg-[var(--ok-bg)] text-[var(--ok-text)]'
                  : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
            }`}
          >
            {syncMode === 'cloud' && saveStatus === 'saved' && !cloudError ? (
              <Cloud className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            ) : (
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: syncDotColor }}
              />
            )}
            <span className="truncate">{syncLabel}</span>
          </div>
        </div>
      </aside>

      {/* Mobile sticky top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 md:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-[var(--accent-ink)] font-score text-[12px] font-bold">
            700
          </div>
          <span className="truncate text-[14px] font-semibold tracking-tight text-[var(--ink)]">
            TOEIC Studio
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <span
            title={syncTitle}
            aria-label={syncLabel}
            className={`mr-1 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[10.5px] font-medium ${
              syncMode === 'cloud' && saveStatus === 'saved' && !cloudError
                ? 'bg-[var(--ok-bg)] text-[var(--ok-text)]'
                : 'bg-[var(--surface-subtle)] text-[var(--muted)]'
            }`}
          >
            {syncMode === 'cloud' && saveStatus === 'saved' && !cloudError ? (
              <Cloud className="h-3 w-3 shrink-0" strokeWidth={2} />
            ) : (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: syncDotColor }}
              />
            )}
            <span className="hidden sm:inline">{syncLabel}</span>
          </span>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] cursor-pointer"
          >
            {isDark ? (
              <Moon className="h-4 w-4 text-[var(--accent)]" strokeWidth={1.8} />
            ) : (
              <Sun className="h-4 w-4 text-[var(--muted)]" strokeWidth={1.8} />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            aria-label="Cài đặt & Nạp đề"
            aria-current={activeTab === 'settings' ? 'page' : undefined}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
              activeTab === 'settings'
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]'
            }`}
          >
            <Settings className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>
      </header>

      {/* Main content canvas */}
      <main className="md:pl-[220px] pb-20 md:pb-8">
        <div className="mx-auto w-full max-w-[1080px] px-4 py-6 sm:px-6 md:px-10 md:py-8">
          {children}
        </div>
      </main>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Điều hướng di động"
        className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-4 border-t border-[var(--border)] bg-[var(--surface)] md:hidden"
      >
        {PRIMARY_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const isReview = tab.id === 'review';

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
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
                {isReview && unresolvedMistakes > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full bg-[var(--err-text)]"
                  />
                )}
              </span>
              <span className={`truncate max-w-full text-[11px] ${isActive ? 'font-semibold' : 'font-medium'}`}>
                {tab.mobileLabel}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
