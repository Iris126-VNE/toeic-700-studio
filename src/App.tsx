import { AppShell } from './components/AppShell';
import { SessionRunner } from './components/SessionRunner';
import { AppProvider, useApp } from './context/AppContext';
import { ReviewHubView } from './views/ReviewHubView';
import { SettingsPacksView } from './views/SettingsPacksView';
import { TestDetailView } from './views/TestDetailView';
import { TestLibraryView } from './views/TestLibraryView';
import { TodayView } from './views/TodayView';

function AppContent() {
  const { loading, activeTab, selectedTestId, activeSession } = useApp();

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
      ) : activeTab === 'library' ? (
        selectedTestId ? <TestDetailView key={selectedTestId} /> : <TestLibraryView />
      ) : activeTab === 'roadmap' ? (
        <TodayView />
      ) : activeTab === 'flashcards' ? (
        <ReviewHubView key="study" initialSubtab="srs" mode="study" />
      ) : activeTab === 'analytics' ? (
        <ReviewHubView key="analytics" initialSubtab="analytics" mode="analytics" />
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
