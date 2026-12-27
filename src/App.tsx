import { Suspense, lazy } from 'react';
import { AppShell } from './components/AppShell';
import { AppProvider, useApp } from './context/AppContext';
import { TestLibraryView } from './views/TestLibraryView';

const SessionRunner = lazy(() =>
  import('./components/SessionRunner').then((m) => ({ default: m.SessionRunner })),
);
const TestDetailView = lazy(() =>
  import('./views/TestDetailView').then((m) => ({ default: m.TestDetailView })),
);
const TodayView = lazy(() =>
  import('./views/TodayView').then((m) => ({ default: m.TodayView })),
);
const ReviewHubView = lazy(() =>
  import('./views/ReviewHubView').then((m) => ({ default: m.ReviewHubView })),
);
const SettingsPacksView = lazy(() =>
  import('./views/SettingsPacksView').then((m) => ({ default: m.SettingsPacksView })),
);

function ViewSkeleton({ fullScreen = false }: { fullScreen?: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`space-y-4 ${
        fullScreen ? 'mx-auto flex min-h-screen max-w-[1040px] flex-col justify-center px-6 py-10' : 'py-2'
      }`}
    >
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4 animate-pulse">
        <div className="h-6 w-48 rounded-md bg-[var(--surface-subtle)]" />
        <div className="h-4 w-72 max-w-full rounded-md bg-[var(--surface-subtle)]" />
        <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
          <div className="h-24 rounded-xl bg-[var(--surface-subtle)]" />
          <div className="h-24 rounded-xl bg-[var(--surface-subtle)]" />
          <div className="h-24 rounded-xl bg-[var(--surface-subtle)]" />
        </div>
      </div>
      <span className="sr-only">Đang tải màn hình...</span>
    </div>
  );
}

function AppContent() {
  const { loading, activeTab, selectedTestId, activeSession, activeDraft } = useApp();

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
        <Suspense fallback={<ViewSkeleton fullScreen />}>
          <SessionRunner
            key={
              activeDraft && activeDraft.session.id === activeSession.id
                ? `${activeSession.id}-resume-${activeDraft.savedAt}`
                : activeSession.id
            }
            session={activeSession}
            initialDraft={
              activeDraft && activeDraft.session.id === activeSession.id
                ? activeDraft
                : undefined
            }
          />
        </Suspense>
      ) : activeTab === 'library' ? (
        selectedTestId ? (
          <Suspense fallback={<ViewSkeleton />}>
            <TestDetailView key={selectedTestId} />
          </Suspense>
        ) : (
          <TestLibraryView />
        )
      ) : activeTab === 'roadmap' ? (
        <Suspense fallback={<ViewSkeleton />}>
          <TodayView />
        </Suspense>
      ) : activeTab === 'flashcards' ? (
        <Suspense fallback={<ViewSkeleton />}>
          <ReviewHubView key="study" initialSubtab="srs" mode="study" />
        </Suspense>
      ) : activeTab === 'analytics' ? (
        <Suspense fallback={<ViewSkeleton />}>
          <ReviewHubView key="analytics" initialSubtab="analytics" mode="analytics" />
        </Suspense>
      ) : (
        <Suspense fallback={<ViewSkeleton />}>
          <SettingsPacksView />
        </Suspense>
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
