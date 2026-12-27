import { ArrowLeft, BookMarked, ClipboardCheck, Layers, Settings } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { AppProvider, useApp } from './context/AppContext';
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

function SessionPlaceholder() {
  const { activeSession, exitSession } = useApp();
  if (!activeSession) return null;

  const limitMinutes = activeSession.timeLimitSeconds
    ? Math.round(activeSession.timeLimitSeconds / 60)
    : null;

  return (
    <div className="mx-auto flex min-h-screen max-w-[820px] flex-col justify-center px-6 py-12">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-7 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md bg-[var(--accent-soft)] px-2.5 py-1 font-score text-[11.5px] font-semibold text-[var(--accent)]">
            Chế độ tập trung (Focus Mode)
          </span>
          <span className="rounded-md bg-[var(--surface-subtle)] px-2.5 py-1 font-score text-[11.5px] font-medium text-[var(--muted)]">
            {activeSession.mode}
          </span>
        </div>

        <h1 className="mt-4 text-[22px] font-bold tracking-tight text-[var(--ink)]">
          {activeSession.title}
        </h1>

        <p className="mt-2 study-text text-[var(--muted)]">
          Phiên học đã sẵn sàng với{' '}
          <span className="font-score font-semibold text-[var(--ink)]">
            {activeSession.questions.length}
          </span>{' '}
          câu hỏi
          {limitMinutes !== null ? (
            <>
              {' '}
              trong <span className="font-score font-semibold text-[var(--ink)]">{limitMinutes}</span> phút
            </>
          ) : (
            ' (không giới hạn thời gian)'
          )}
          . Trình chạy bài thi chi tiết sẽ được kết nối ở bước tiếp theo.
        </p>

        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            onClick={exitSession}
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[13.5px] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--surface-subtle)] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.8} />
            Thoát phiên học
          </button>
        </div>
      </div>
    </div>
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
        <SessionPlaceholder />
      ) : activeTab === 'today' ? (
        <TodayView />
      ) : activeTab === 'drills' ? (
        <TabPlaceholder
          icon={Layers}
          title="Luyện Part"
          description="Khu vực luyện chuyên sâu từng Part 1–7 theo dạng bẫy và giọng đọc (US / UK / AU / CA) sẽ được kết nối ở Task 8."
        />
      ) : activeTab === 'exams' ? (
        <TabPlaceholder
          icon={ClipboardCheck}
          title="Thi thử"
          description="Khu vực Mini-Test 50, Mini-Test 100, Full Mock 200 và đề nạp riêng kèm bấm giờ chuẩn ETS sẽ được kết nối ở Task 8."
        />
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
