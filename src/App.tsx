import { BookMarked, Layers, Settings } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { SessionRunner } from './components/SessionRunner';
import { AppProvider, useApp } from './context/AppContext';
import { ExamSimulatorView } from './views/ExamSimulatorView';
import { PartDrillsView } from './views/PartDrillsView';
import { TodayView } from './views/TodayView';

function TabPlaceholder({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof Layers;
  title: string;
  description: string;
}) {
  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
        <Icon className="h-5 w-5" strokeWidth={1.8} />
      </div>
      <h1 className="mt-4 text-[18px] font-bold tracking-tight text-[var(--ink)]">
        {title}
      </h1>
      <p className="mx-auto mt-2 max-w-[46ch] text-[13.5px] leading-relaxed text-[var(--muted)]">
        {description}
      </p>
    </section>
  );
}

function AppContent() {
  const { loading, activeTab, activeSession } = useApp();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-6 text-[var(--muted)]">
        <div className="text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--accent)] font-score text-[13px] font-bold text-[var(--accent-ink)]">
            700
          </div>
          <p className="mt-3 text-[13px] font-medium">Đang tải dữ liệu học tập...</p>
        </div>
      </div>
    );
  }

  return (
    <AppShell>
      {activeSession !== null ? (
        <SessionRunner key={activeSession.id} session={activeSession} />
      ) : activeTab === 'today' ? (
        <TodayView />
      ) : activeTab === 'drills' ? (
        <PartDrillsView />
      ) : activeTab === 'exams' ? (
        <ExamSimulatorView />
      ) : activeTab === 'review' ? (
        <TabPlaceholder
          icon={BookMarked}
          title="Sổ lỗi & Từ vựng"
          description="Sổ lỗi tự động, biểu đồ tiến độ điểm 990 và bộ thẻ SRS 128 từ vựng sẽ được kết nối ở Task 9."
        />
      ) : (
        <TabPlaceholder
          icon={Settings}
          title="Cài đặt & Nạp đề"
          description="Công cụ nạp gói đề JSON/media, sao lưu tiến độ và thông tin kết nối LAN sẽ được kết nối ở Task 9."
        />
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  );
}
