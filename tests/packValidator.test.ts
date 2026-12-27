import { describe, it, expect } from 'vitest';
import { validateCustomPack, createCustomPackTemplate } from '../src/lib/packValidator';

function makeValidPack() {
  return {
    id: 'ets-demo-pack',
    name: 'Bộ đề mẫu ETS Demo',
    description: 'Kiểm thử đa phần Part 1, 2, 5, 7',
    createdAt: '2026-12-27T10:00:00.000Z',
    groups: [
      {
        id: 'g-p7-1',
        part: 7,
        pool: 'custom',
        title: 'Email thông báo lịch bảo trì',
        passages: [
          {
            id: 'psg-1',
            docType: 'email',
            title: 'Maintenance Notice',
            meta: { From: 'admin@acme.com', To: 'all@acme.com' },
            paragraphs: ['The lobby elevator will be closed on Monday morning.'],
          },
        ],
        questionIds: ['q-p7-1'],
      },
    ],
    questions: [
      {
        id: 'q-p1-1',
        part: 1,
        pool: 'custom',
        prompt: 'Look at the picture and choose the best description.',
        choices: [
          { key: 'A', text: 'A man is typing on a laptop.' },
          { key: 'B', text: 'A woman is painting a wall.' },
          { key: 'C', text: 'Some chairs are stacked outdoors.' },
          { key: 'D', text: 'Boxes are being loaded onto a truck.' },
        ],
        answer: 'A',
        trapType: 'active-vs-passive',
        accent: 'US',
        targetSeconds: 10,
        vnExplanation: 'Mô tả đúng hành động đang diễn ra.',
        imageUrl: 'p1-office.jpg',
        audioTurns: [
          {
            speaker: 'Narrator',
            voice: 'en-US-male',
            accent: 'US',
            text: 'Look at the picture.',
            audioUrl: 'q-p1-1.mp3',
          },
        ],
      },
      {
        id: 'q-p2-1',
        part: 2,
        pool: 'custom',
        prompt: 'Where will the conference be held?',
        choices: [
          { key: 'A', text: 'At the Grand Hotel.' },
          { key: 'B', text: 'Yes, next Tuesday.' },
          { key: 'C', text: 'About fifty people.' },
        ],
        answer: 'A',
        trapType: 'wh-trap',
        accent: 'UK',
        targetSeconds: 10,
        vnExplanation: 'Câu hỏi Where trả lời bằng địa điểm.',
      },
      {
        id: 'q-p5-1',
        part: 5,
        pool: 'custom',
        prompt: 'Ms. Tran submitted the budget report _____ the deadline.',
        choices: [
          { key: 'A', text: 'before' },
          { key: 'B', text: 'while' },
          { key: 'C', text: 'although' },
          { key: 'D', text: 'because' },
        ],
        answer: 'A',
        trapType: 'connector-prep',
        targetSeconds: 20,
        vnExplanation: 'Sau chỗ trống là cụm danh từ nên chọn giới từ before.',
      },
      {
        id: 'q-p7-1',
        part: 7,
        pool: 'custom',
        groupId: 'g-p7-1',
        numberInGroup: 1,
        prompt: 'What will be closed on Monday morning?',
        choices: [
          { key: 'A', text: 'The lobby elevator' },
          { key: 'B', text: 'The cafeteria' },
          { key: 'C', text: 'The parking garage' },
          { key: 'D', text: 'The conference room' },
        ],
        answer: 'A',
        trapType: 'detail-scan',
        targetSeconds: 55,
        vnExplanation: 'Thông tin nằm ở câu đầu tiên của email.',
      },
    ],
  };
}

describe('validateCustomPack', () => {
  it('accepts a valid multi-part pack with matching media files', () => {
    const result = validateCustomPack(makeValidPack(), ['p1-office.jpg', 'q-p1-1.mp3']);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.pack).toBeDefined();
    expect(result.pack?.questions).toHaveLength(4);
    expect(result.pack?.groups).toHaveLength(1);
  });

  it('rejects missing name with a clear Vietnamese error', () => {
    const raw = makeValidPack();
    raw.name = '   ';
    const result = validateCustomPack(raw);
    expect(result.valid).toBe(false);
    expect(result.pack).toBeUndefined();
    expect(result.errors.some((e) => /tên/i.test(e))).toBe(true);
  });

  it('rejects duplicate question IDs with a clear Vietnamese error', () => {
    const raw = makeValidPack();
    raw.questions[2].id = 'q-p1-1';
    const result = validateCustomPack(raw);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /trùng/i.test(e) && e.includes('q-p1-1'))).toBe(true);
  });

  it('rejects invalid answer E with a clear Vietnamese error', () => {
    const raw = makeValidPack() as Record<string, unknown>;
    const qs = raw.questions as Array<Record<string, unknown>>;
    qs[2].answer = 'E';
    const result = validateCustomPack(raw);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('E') && /đáp án/i.test(e))).toBe(true);
  });

  it('rejects invalid part number with a clear Vietnamese error', () => {
    const raw = makeValidPack() as Record<string, unknown>;
    const qs = raw.questions as Array<Record<string, unknown>>;
    qs[2].part = 9;
    const result = validateCustomPack(raw);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /part/i.test(e) && e.includes('9'))).toBe(true);
  });

  it('rejects broken groupId references with a clear Vietnamese error', () => {
    const raw = makeValidPack();
    raw.questions[3].groupId = 'non-existent-group';
    const result = validateCustomPack(raw);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('non-existent-group'))).toBe(true);
  });

  it('passes with warnings when referenced MP3 or image files are missing from uploadedMediaNames', () => {
    const result = validateCustomPack(makeValidPack(), []);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings.length).toBeGreaterThanOrEqual(2);
    expect(result.warnings.some((w) => w.includes('p1-office.jpg'))).toBe(true);
    expect(result.warnings.some((w) => w.includes('q-p1-1.mp3'))).toBe(true);
  });

  it('provides a valid example pack from createCustomPackTemplate()', () => {
    const template = createCustomPackTemplate();
    const result = validateCustomPack(template);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.pack).toBeDefined();
    expect(result.pack!.questions.length).toBeGreaterThan(0);
  });
});
