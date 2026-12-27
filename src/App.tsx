import { AppShell } from './components/AppShell';
import { SessionRunner } from './components/SessionRunner';
import { AppProvider, useApp } from './context/AppContext';
import { ExamSimulatorView } from './views/ExamSimulatorView';
import { PartDrillsView } from './views/PartDrillsView';
import { ReviewHubView } from './views/ReviewHubView';
import { SettingsPacksView } from './views/SettingsPacksView';
import { TodayView } from './views/TodayView';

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
        <ReviewHubView />
      ) : (
        <SettingsPacksView />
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
