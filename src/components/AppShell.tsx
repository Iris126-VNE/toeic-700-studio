import { useMemo, type ReactNode } from 'react';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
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

export function AppShell({ children }: { children: ReactNode }) {
  const {
    state,
    activeTab,
    setActiveTab,
    setSelectedTestId,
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

  // Focus Mode: hide navigation chrome completely so the study/exam canvas gets full width.
  if (activeSession !== null) {
    return (
      <main className="min-h-screen w-full bg-[var(--bg)] text-[var(--ink)]">
        {children}
      </main>
    );
  }

  const isDark = state.theme === 'dark';

  const handleNavigate = (tab: NavTab) => {
    setActiveTab(tab);
    if (tab === 'library') {
      setSelectedTestId(null);
    }
  };

  const syncShortLabel =
    saveStatus === 'saving'
      ? 'Đang lưu...'
      : saveStatus === 'error'
        ? 'Lỗi lưu'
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

  const syncTitle = cloudError ? `${syncFullLabel} — ${cloudError}` : syncFullLabel;

  const badgeTotal = unresolvedMistakes + dueSrsCount;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      {/* Study4-style sticky top white horizontal navbar */}
      <header className="sticky top-0 z-30 h-16 border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-2 px-4 sm:px-6">
          {/* Left: Brand mark */}
          <button
            type="button"
            onClick={() => handleNavigate('library')}
            aria-label="Về trang Thư viện đề thi TOEIC 700"
            className="flex shrink-0 items-center gap-2.5 rounded-lg py-1 pr-2 text-left transition-opacity hover:opacity-90 cursor-pointer"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] font-score text-[13px] font-bold tracking-tight text-[var(--accent-ink)]">
              700
            </div>
            <div className="min-w-0 leading-tight">
              <div className="text-[15.5px] font-extrabold tracking-tight text-[var(--ink)] whitespace-nowrap">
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
            className="hidden md:flex h-full items-center gap-0.5 lg:gap-1"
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
                  className={`relative flex h-full items-center gap-1.5 whitespace-nowrap px-2.5 lg:px-3.5 text-[13px] lg:text-[13.5px] transition-colors cursor-pointer ${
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

          {/* Far-Right: Compact Utility Controls */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Sync Status Pill (clickable to Settings) */}
            <button
              type="button"
              onClick={() => handleNavigate('settings')}
              title={syncTitle}
              aria-label={syncFullLabel}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border px-2 sm:px-2.5 text-[11.5px] font-semibold transition-opacity hover:opacity-85 cursor-pointer"
              style={
                saveStatus === 'error'
                  ? {
                      backgroundColor: 'var(--err-bg)',
                      borderColor: 'var(--err-border)',
                      color: 'var(--err-text)',
                    }
                  : syncMode === 'cloud' && !cloudError && saveStatus === 'saved'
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
              {syncMode === 'cloud' && saveStatus === 'saved' && !cloudError ? (
                <Cloud className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              ) : (
                <span
                  aria-hidden="true"
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: syncDotColor }}
                />
              )}
              <span className="hidden lg:inline whitespace-nowrap">{syncShortLabel}</span>
            </button>

            {/* Font size selector (15 | 17 | 19) */}
            <div
              role="group"
              aria-label="Chọn cỡ chữ học tập"
              className="hidden sm:inline-flex h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5"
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
              aria-current={activeTab === 'settings' ? 'page' : undefined}
              className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2 sm:px-2.5 lg:px-3 text-[12px] font-semibold transition-colors cursor-pointer ${
                activeTab === 'settings'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
              }`}
            >
              <Settings className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
              <span className="hidden xl:inline">Cài đặt &amp; Nạp đề</span>
              <span className="hidden md:inline xl:hidden">Cài đặt</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="pb-20 md:pb-10">
        <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6">
          {children}
        </div>
      </main>

      {/* Mobile Fixed 4-Tab Bottom Navigation Bar */}
      <nav
        aria-label="Điều hướng di động"
        className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-4 border-t border-[var(--border)] bg-[var(--surface)] md:hidden"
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
    </div>
  );
}
