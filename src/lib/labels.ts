import type { AttemptRecord, CatalogTestSummary, PartNumber, TrapType } from '../types/toeic';

export const ALL_PARTS: readonly PartNumber[] = [1, 2, 3, 4, 5, 6, 7];

export const PART_META_VI: Record<
  PartNumber,
  { name: string; skill: 'Listening' | 'Reading'; skillVi: 'Nghe' | 'Đọc' }
> = {
  1: { name: 'Mô tả tranh', skill: 'Listening', skillVi: 'Nghe' },
  2: { name: 'Hỏi – Đáp', skill: 'Listening', skillVi: 'Nghe' },
  3: { name: 'Hội thoại ngắn', skill: 'Listening', skillVi: 'Nghe' },
  4: { name: 'Bài nói ngắn', skill: 'Listening', skillVi: 'Nghe' },
  5: { name: 'Hoàn thành câu', skill: 'Reading', skillVi: 'Đọc' },
  6: { name: 'Hoàn thành đoạn văn', skill: 'Reading', skillVi: 'Đọc' },
  7: { name: 'Đọc hiểu', skill: 'Reading', skillVi: 'Đọc' },
};

export const TRAP_LABELS_VI: Record<TrapType, string> = {
  'active-vs-passive': 'Chủ động – Bị động',
  'object-mismatch': 'Lệch tân ngữ / đồ vật',
  'indirect-answer': 'Trả lời gián tiếp',
  'wh-trap': 'Bẫy từ để hỏi (WH)',
  'word-repeat': 'Lặp từ / gần âm',
  paraphrase: 'Paraphrase',
  'graphic-link': 'Liên kết bảng / biểu đồ',
  'speaker-intent': 'Ý định người nói',
  'three-speaker': 'Hội thoại 3 người',
  collocation: 'Business Collocation',
  'word-family': 'Từ loại (Word family)',
  'grammar-tense': 'Thì & thể động từ',
  'connector-prep': 'Liên từ & giới từ',
  'sentence-insertion': 'Điền câu vào đoạn',
  cohesion: 'Liên kết mạch lạc',
  'chat-chain': 'Chuỗi tin nhắn',
  'cross-inference': 'Suy luận đa đoạn',
  'not-exception': 'Câu NOT / EXCEPT',
  'detail-scan': 'Quét chi tiết',
};

export function getMatchingAttemptsForTest(
  attempts: AttemptRecord[],
  test: Pick<CatalogTestSummary, 'id' | 'source' | 'packId'>,
): AttemptRecord[] {
  return attempts
    .filter((attempt) => {
      if (attempt.catalogTestId) {
        return attempt.catalogTestId === test.id;
      }
      // Clean legacy fallback for older attempts recorded before catalogTestId existed.
      if (test.id === 'ets-2026-full-01') {
        return attempt.mode === 'full-200' && attempt.source === 'builtin';
      }
      if (test.id === 'mini-test-100') {
        return attempt.mode === 'mini-100' && attempt.source === 'builtin';
      }
      if (test.id === 'mini-test-50') {
        return attempt.mode === 'mini-50' && attempt.source === 'builtin';
      }
      if (test.source === 'custom' && test.packId) {
        return attempt.source === 'custom' && attempt.packId === test.packId;
      }
      return false;
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export function formatDurationCompact(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
