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

  it('provides a valid example pack from createCustomPackTemplate() with audioTurns on Part 1 and Part 2', () => {
    const template = createCustomPackTemplate();
    const result = validateCustomPack(template);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.pack).toBeDefined();
    expect(result.pack!.questions.length).toBeGreaterThan(0);

    const p1 = result.pack!.questions.find((q) => q.id === 'tpl-p1-q1');
    const p2 = result.pack!.questions.find((q) => q.id === 'tpl-p2-q1');
    expect(p1?.audioTurns?.length).toBeGreaterThan(0);
    expect(p2?.audioTurns?.length).toBeGreaterThan(0);
  });

  it('caps slugified pack IDs at 64 characters and rejects explicit IDs longer than 64 characters', () => {
    const noId = makeValidPack() as Record<string, unknown>;
    delete noId.id;
    noId.name = 'Bo de luyen thi TOEIC cuc ky dai de kiem tra gioi han 64 ky tu ' + 'alpha beta gamma delta';
    const slugResult = validateCustomPack(noId);
    expect(slugResult.valid).toBe(true);
    expect(slugResult.pack!.id.length).toBeLessThanOrEqual(64);
    expect(slugResult.pack!.id.endsWith('-')).toBe(false);
    expect(slugResult.pack!.id).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);

    const exact64 = makeValidPack();
    exact64.id = 'a'.repeat(64);
    expect(validateCustomPack(exact64).valid).toBe(true);

    const tooLong = makeValidPack();
    tooLong.id = 'a'.repeat(65);
    const rejected = validateCustomPack(tooLong);
    expect(rejected.valid).toBe(false);
    expect(rejected.errors.some((e) => e.includes('64'))).toBe(true);
  });

  it('accepts valid fully populated nested shapes (graphic, passage, paraphrasePairs, collocations)', () => {
    const raw = makeValidPack() as Record<string, unknown>;
    const groups = raw.groups as Array<Record<string, unknown>>;
    groups[0].graphic = {
      kind: 'schedule',
      title: 'Shuttle Timetable',
      subtitle: 'Weekdays only',
      headers: ['Route', 'Departure'],
      rows: [
        ['Lobby', '08:00'],
        ['Annex', '08:15'],
      ],
      items: [{ label: 'Note', value: 'Delayed on holidays', note: 'Call desk' }],
    };
    const passages = groups[0].passages as Array<Record<string, unknown>>;
    passages[0].messages = [{ sender: 'Linh', time: '09:10', text: 'Confirmed.' }];
    passages[0].table = {
      headers: ['Floor', 'Status'],
      rows: [['1', 'Closed']],
    };
    const qs = raw.questions as Array<Record<string, unknown>>;
    qs[3].paraphrasePairs = [{ source: 'closed', target: 'out of service' }];
    qs[3].collocations = ['lobby elevator', 'Monday morning'];

    const result = validateCustomPack(raw);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.pack?.groups[0].graphic?.rows).toEqual([
      ['Lobby', '08:00'],
      ['Annex', '08:15'],
    ]);
    expect(result.pack?.groups[0].passages?.[0].messages).toEqual([
      { sender: 'Linh', time: '09:10', text: 'Confirmed.' },
    ]);
    expect(result.pack?.questions[3].paraphrasePairs).toEqual([
      { source: 'closed', target: 'out of service' },
    ]);
    expect(result.pack?.questions[3].collocations).toEqual(['lobby elevator', 'Monday morning']);
  });

  it('rejects malformed passage.paragraphs when given a string instead of string[]', () => {
    const raw = makeValidPack() as Record<string, unknown>;
    const passages = (raw.groups as Array<Record<string, unknown>>)[0].passages as Array<
      Record<string, unknown>
    >;
    passages[0].paragraphs = 'Plain text instead of array';
    const result = validateCustomPack(raw);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /paragraphs/i.test(e))).toBe(true);
  });

  it('rejects malformed passage.messages, passage.meta, and passage.table', () => {
    const raw = makeValidPack() as Record<string, unknown>;
    const passages = (raw.groups as Array<Record<string, unknown>>)[0].passages as Array<
      Record<string, unknown>
    >;
    passages[0].messages = [{ sender: 'A', time: 915, text: null }];
    passages[0].meta = { From: 123 };
    passages[0].table = { headers: 'Floor', rows: [['1', 2]] };
    const result = validateCustomPack(raw);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /messages/i.test(e))).toBe(true);
    expect(result.errors.some((e) => /meta/i.test(e))).toBe(true);
    expect(result.errors.some((e) => /table/i.test(e))).toBe(true);
  });

  it('rejects malformed graphic.headers, graphic.rows, and graphic.items', () => {
    const raw = makeValidPack() as Record<string, unknown>;
    (raw.groups as Array<Record<string, unknown>>)[0].graphic = {
      kind: 'table',
      title: 'Broken Table',
      subtitle: 42,
      headers: ['Col A', 99],
      rows: ['not-a-row-array'],
      items: [{ label: 'Fee', value: 100 }],
    };
    const result = validateCustomPack(raw);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /subtitle/i.test(e))).toBe(true);
    expect(result.errors.some((e) => /headers/i.test(e))).toBe(true);
    expect(result.errors.some((e) => /rows/i.test(e))).toBe(true);
    expect(result.errors.some((e) => /items/i.test(e))).toBe(true);
  });

  it('rejects malformed paraphrasePairs and non-string collocations', () => {
    const raw = makeValidPack() as Record<string, unknown>;
    const qs = raw.questions as Array<Record<string, unknown>>;
    qs[2].paraphrasePairs = [{ source: 'before' }];
    qs[2].collocations = ['submit a report', 123];
    const result = validateCustomPack(raw);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /paraphrasePairs/i.test(e))).toBe(true);
    expect(result.errors.some((e) => /collocations/i.test(e))).toBe(true);
  });
});
