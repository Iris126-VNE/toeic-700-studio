import type {
  Accent,
  AudioTurn,
  ChoiceKey,
  CustomPack,
  GraphicSpec,
  PartNumber,
  PassageItem,
  Question,
  QuestionGroup,
  QuestionPool,
  TrapType,
} from '../types/toeic';

const VALID_PARTS = new Set<number>([1, 2, 3, 4, 5, 6, 7]);
const VALID_GROUP_PARTS = new Set<number>([3, 4, 6, 7]);
const VALID_ACCENTS = new Set<string>(['US', 'UK', 'AU', 'CA']);
const VALID_POOLS = new Set<string>(['mock', 'drill', 'custom']);
const VALID_CHOICES = new Set<string>(['A', 'B', 'C', 'D']);
const VALID_GRAPHIC_KINDS = new Set<string>(['table', 'schedule', 'chart', 'map', 'image']);
const VALID_DOC_TYPES = new Set<string>([
  'email',
  'chat',
  'notice',
  'article',
  'review',
  'invoice',
  'form',
  'memo',
]);
const VALID_TRAP_TYPES = new Set<string>([
  'active-vs-passive',
  'object-mismatch',
  'indirect-answer',
  'wh-trap',
  'word-repeat',
  'paraphrase',
  'graphic-link',
  'speaker-intent',
  'three-speaker',
  'collocation',
  'word-family',
  'grammar-tense',
  'connector-prep',
  'sentence-insertion',
  'cohesion',
  'chat-chain',
  'cross-inference',
  'not-exception',
  'detail-scan',
]);

const DEFAULT_TARGET_SECONDS: Record<PartNumber, number> = {
  1: 10,
  2: 10,
  3: 20,
  4: 20,
  5: 20,
  6: 30,
  7: 55,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function slugifyId(name: string): string {
  const ascii = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || 'custom-pack';
}

function isSafePackId(id: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(id);
}

function extractLocalMediaName(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) {
    return null;
  }
  if (/^(https?:|data:|blob:)/i.test(trimmed)) {
    return null;
  }
  const withoutQuery = trimmed.split(/[?#]/)[0];
  const segments = withoutQuery.split(/[\\/]/).filter(Boolean);
  return segments.length > 0 ? segments[segments.length - 1] : null;
}

function validateAudioTurns(
  rawTurns: unknown,
  contextLabel: string,
  errors: string[],
  checkMedia: (url: string, label: string) => void,
): AudioTurn[] | undefined {
  if (rawTurns === undefined) {
    return undefined;
  }
  if (!Array.isArray(rawTurns)) {
    errors.push(`${contextLabel}: audioTurns phải là một mảng.`);
    return undefined;
  }
  const result: AudioTurn[] = [];
  rawTurns.forEach((turn, idx) => {
    if (!isRecord(turn)) {
      errors.push(`${contextLabel}: audioTurns[${idx}] phải là một object.`);
      return;
    }
    if (typeof turn.text !== 'string') {
      errors.push(`${contextLabel}: audioTurns[${idx}].text phải là chuỗi văn bản.`);
      return;
    }
    const speaker = isNonEmptyString(turn.speaker) ? turn.speaker.trim() : `Speaker ${idx + 1}`;
    const voice = isNonEmptyString(turn.voice) ? turn.voice.trim() : 'default';
    let accent: Accent = 'US';
    if (turn.accent !== undefined) {
      if (typeof turn.accent === 'string' && VALID_ACCENTS.has(turn.accent)) {
        accent = turn.accent as Accent;
      } else {
        errors.push(
          `${contextLabel}: audioTurns[${idx}].accent "${String(turn.accent)}" không hợp lệ (chỉ chấp nhận US, UK, AU, CA).`,
        );
      }
    }
    let audioUrl: string | undefined;
    if (turn.audioUrl !== undefined) {
      if (typeof turn.audioUrl === 'string') {
        audioUrl = turn.audioUrl.trim();
        if (audioUrl) {
          checkMedia(audioUrl, `${contextLabel} (audioTurns[${idx}])`);
        }
      } else {
        errors.push(`${contextLabel}: audioTurns[${idx}].audioUrl phải là chuỗi.`);
      }
    }
    const evidenceFor =
      Array.isArray(turn.evidenceFor) && turn.evidenceFor.every((x) => typeof x === 'string')
        ? (turn.evidenceFor as string[])
        : undefined;
    result.push({ speaker, voice, accent, text: turn.text, audioUrl, evidenceFor });
  });
  return result;
}

export function validateCustomPack(
  rawJson: unknown,
  uploadedMediaNames?: string[],
): { valid: boolean; pack?: CustomPack; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isRecord(rawJson)) {
    return {
      valid: false,
      errors: ['Dữ liệu bộ đề phải là một đối tượng JSON hợp lệ.'],
      warnings,
    };
  }

  const hasMediaList = uploadedMediaNames !== undefined;
  const normalizedUploaded = new Set<string>(
    (uploadedMediaNames ?? [])
      .map((name) => extractLocalMediaName(name)?.toLowerCase() ?? name.trim().toLowerCase())
      .filter(Boolean),
  );
  const referencedMedia = new Set<string>();
  const warnedMedia = new Set<string>();

  const checkMedia = (url: string, label: string) => {
    const fileName = extractLocalMediaName(url);
    if (!fileName) {
      return;
    }
    referencedMedia.add(fileName);
    if (hasMediaList && !normalizedUploaded.has(fileName.toLowerCase())) {
      const warnKey = `${fileName.toLowerCase()}::${label}`;
      if (!warnedMedia.has(warnKey)) {
        warnedMedia.add(warnKey);
        warnings.push(
          `Thiếu tệp media "${fileName}" được tham chiếu bởi ${label} — ứng dụng sẽ dùng chế độ dự phòng (TTS hoặc mô tả).`,
        );
      }
    }
  };

  if (!isNonEmptyString(rawJson.name)) {
    errors.push('Thiếu tên bộ đề ("name") hoặc tên bộ đề đang để trống.');
  }
  const packName = isNonEmptyString(rawJson.name) ? rawJson.name.trim() : '';

  let packId = slugifyId(packName || 'custom-pack');
  if (rawJson.id !== undefined) {
    if (!isNonEmptyString(rawJson.id) || !isSafePackId(rawJson.id.trim())) {
      errors.push(
        `Mã bộ đề ("id") không hợp lệ: "${String(rawJson.id)}". Chỉ dùng chữ cái, số, dấu gạch ngang (-) hoặc gạch dưới (_).`,
      );
    } else {
      packId = rawJson.id.trim();
    }
  }

  let description: string | undefined;
  if (rawJson.description !== undefined) {
    if (typeof rawJson.description === 'string') {
      description = rawJson.description.trim();
    } else {
      errors.push('Trường mô tả ("description") phải là chuỗi văn bản.');
    }
  }

  let createdAt = new Date().toISOString();
  if (rawJson.createdAt !== undefined) {
    if (typeof rawJson.createdAt === 'string' && !Number.isNaN(Date.parse(rawJson.createdAt))) {
      createdAt = rawJson.createdAt;
    } else {
      errors.push(`Trường "createdAt" không phải ngày ISO hợp lệ: "${String(rawJson.createdAt)}".`);
    }
  }

  // Validate groups first so questions can verify groupId references.
  const groups: QuestionGroup[] = [];
  const groupsById = new Map<string, QuestionGroup>();

  if (rawJson.groups !== undefined) {
    if (!Array.isArray(rawJson.groups)) {
      errors.push('Trường "groups" phải là một mảng.');
    } else {
      rawJson.groups.forEach((rawGroup, idx) => {
        const gLabel = `Nhóm câu hỏi #${idx + 1}`;
        if (!isRecord(rawGroup)) {
          errors.push(`${gLabel} phải là một đối tượng JSON.`);
          return;
        }
        if (!isNonEmptyString(rawGroup.id)) {
          errors.push(`${gLabel}: thiếu mã nhóm ("id").`);
          return;
        }
        const gId = rawGroup.id.trim();
        if (groupsById.has(gId)) {
          errors.push(`${gLabel}: mã nhóm "${gId}" bị trùng lặp.`);
          return;
        }
        if (
          typeof rawGroup.part !== 'number' ||
          !Number.isInteger(rawGroup.part) ||
          !VALID_GROUP_PARTS.has(rawGroup.part)
        ) {
          errors.push(
            `${gLabel} ("${gId}"): Part ${String(rawGroup.part)} không hợp lệ cho nhóm câu hỏi (chỉ chấp nhận Part 3, 4, 6 hoặc 7).`,
          );
          return;
        }
        const gPart = rawGroup.part as 3 | 4 | 6 | 7;
        if (!isNonEmptyString(rawGroup.title)) {
          errors.push(`${gLabel} ("${gId}"): thiếu tiêu đề nhóm ("title").`);
        }

        let gPool: QuestionPool = 'custom';
        if (rawGroup.pool !== undefined) {
          if (typeof rawGroup.pool === 'string' && VALID_POOLS.has(rawGroup.pool)) {
            gPool = rawGroup.pool as QuestionPool;
          } else {
            errors.push(`${gLabel} ("${gId}"): pool "${String(rawGroup.pool)}" không hợp lệ.`);
          }
        }

        let gAccent: Accent | undefined;
        if (rawGroup.accent !== undefined) {
          if (typeof rawGroup.accent === 'string' && VALID_ACCENTS.has(rawGroup.accent)) {
            gAccent = rawGroup.accent as Accent;
          } else {
            errors.push(`${gLabel} ("${gId}"): accent "${String(rawGroup.accent)}" không hợp lệ.`);
          }
        }

        const audioTurns = validateAudioTurns(
          rawGroup.audioTurns,
          `nhóm "${gId}"`,
          errors,
          checkMedia,
        );

        let graphic: GraphicSpec | undefined;
        if (rawGroup.graphic !== undefined) {
          if (!isRecord(rawGroup.graphic)) {
            errors.push(`nhóm "${gId}": graphic phải là đối tượng JSON.`);
          } else if (
            typeof rawGroup.graphic.kind !== 'string' ||
            !VALID_GRAPHIC_KINDS.has(rawGroup.graphic.kind) ||
            !isNonEmptyString(rawGroup.graphic.title)
          ) {
            errors.push(`nhóm "${gId}": graphic thiếu kind hợp lệ hoặc title.`);
          } else {
            if (typeof rawGroup.graphic.imageUrl === 'string' && rawGroup.graphic.imageUrl.trim()) {
              checkMedia(rawGroup.graphic.imageUrl, `nhóm "${gId}" (graphic)`);
            }
            graphic = rawGroup.graphic as unknown as GraphicSpec;
          }
        }

        let passages: PassageItem[] | undefined;
        if (rawGroup.passages !== undefined) {
          if (!Array.isArray(rawGroup.passages)) {
            errors.push(`nhóm "${gId}": passages phải là một mảng.`);
          } else {
            const validPassages: PassageItem[] = [];
            rawGroup.passages.forEach((p, pIdx) => {
              if (!isRecord(p)) {
                errors.push(`nhóm "${gId}": passages[${pIdx}] phải là đối tượng JSON.`);
                return;
              }
              if (
                !isNonEmptyString(p.id) ||
                typeof p.docType !== 'string' ||
                !VALID_DOC_TYPES.has(p.docType) ||
                !isNonEmptyString(p.title)
              ) {
                errors.push(
                  `nhóm "${gId}": passages[${pIdx}] thiếu id, title hoặc docType hợp lệ.`,
                );
                return;
              }
              if (typeof p.imageUrl === 'string' && p.imageUrl.trim()) {
                checkMedia(p.imageUrl, `nhóm "${gId}" (passage "${p.id}")`);
              }
              validPassages.push(p as unknown as PassageItem);
            });
            passages = validPassages;
          }
        }

        let questionIds: string[] = [];
        if (rawGroup.questionIds !== undefined) {
          if (!Array.isArray(rawGroup.questionIds)) {
            errors.push(`nhóm "${gId}": questionIds phải là một mảng.`);
          } else if (!rawGroup.questionIds.every((id) => isNonEmptyString(id))) {
            errors.push(`nhóm "${gId}": mọi phần tử trong questionIds phải là chuỗi không rỗng.`);
          } else {
            questionIds = rawGroup.questionIds.map((id) => (id as string).trim());
          }
        }

        const group: QuestionGroup = {
          id: gId,
          part: gPart,
          pool: gPool,
          title: isNonEmptyString(rawGroup.title) ? rawGroup.title.trim() : '',
          accent: gAccent,
          audioTurns,
          graphic,
          passages,
          questionIds,
        };
        groups.push(group);
        groupsById.set(gId, group);
      });
    }
  }

  // Validate questions.
  const questions: Question[] = [];
  const seenQuestionIds = new Set<string>();
  const groupAssignedIds = new Map<string, string[]>();

  if (!Array.isArray(rawJson.questions) || rawJson.questions.length === 0) {
    errors.push('Bộ đề phải có mảng "questions" chứa ít nhất 1 câu hỏi.');
  } else {
    rawJson.questions.forEach((rawQ, idx) => {
      const qLabel = `Câu hỏi #${idx + 1}`;
      if (!isRecord(rawQ)) {
        errors.push(`${qLabel} phải là một đối tượng JSON.`);
        return;
      }

      if (!isNonEmptyString(rawQ.id)) {
        errors.push(`${qLabel}: thiếu mã câu hỏi ("id").`);
        return;
      }
      const qId = rawQ.id.trim();
      if (seenQuestionIds.has(qId)) {
        errors.push(`${qLabel}: mã câu hỏi "${qId}" bị trùng lặp trong bộ đề.`);
        return;
      }
      seenQuestionIds.add(qId);

      if (
        typeof rawQ.part !== 'number' ||
        !Number.isInteger(rawQ.part) ||
        !VALID_PARTS.has(rawQ.part)
      ) {
        errors.push(
          `Câu hỏi "${qId}": giá trị Part "${String(rawQ.part)}" không hợp lệ (chỉ chấp nhận số nguyên từ 1 đến 7).`,
        );
        return;
      }
      const qPart = rawQ.part as PartNumber;

      if (!isNonEmptyString(rawQ.prompt)) {
        errors.push(`Câu hỏi "${qId}": thiếu nội dung câu hỏi ("prompt").`);
      }

      let qPool: QuestionPool = 'custom';
      if (rawQ.pool !== undefined) {
        if (typeof rawQ.pool === 'string' && VALID_POOLS.has(rawQ.pool)) {
          qPool = rawQ.pool as QuestionPool;
        } else {
          errors.push(`Câu hỏi "${qId}": pool "${String(rawQ.pool)}" không hợp lệ.`);
        }
      }

      // Choices
      const choices: { key: ChoiceKey; text: string }[] = [];
      const choiceKeys = new Set<ChoiceKey>();
      if (!Array.isArray(rawQ.choices)) {
        errors.push(`Câu hỏi "${qId}": trường "choices" phải là một mảng.`);
      } else {
        const minChoices = qPart === 2 ? 3 : 4;
        if (rawQ.choices.length < minChoices || rawQ.choices.length > 4) {
          errors.push(
            `Câu hỏi "${qId}": Part ${qPart} cần ${minChoices === 3 ? '3 hoặc 4' : '4'} lựa chọn (hiện có ${rawQ.choices.length}).`,
          );
        }
        rawQ.choices.forEach((c, cIdx) => {
          if (!isRecord(c) || typeof c.key !== 'string' || !VALID_CHOICES.has(c.key)) {
            errors.push(
              `Câu hỏi "${qId}": lựa chọn [${cIdx}] có key không hợp lệ (chỉ chấp nhận A, B, C, D).`,
            );
            return;
          }
          const key = c.key as ChoiceKey;
          if (choiceKeys.has(key)) {
            errors.push(`Câu hỏi "${qId}": lựa chọn "${key}" bị trùng lặp.`);
            return;
          }
          if (!isNonEmptyString(c.text)) {
            errors.push(`Câu hỏi "${qId}": nội dung lựa chọn "${key}" đang để trống.`);
            return;
          }
          choiceKeys.add(key);
          choices.push({ key, text: c.text.trim() });
        });
      }

      // Answer
      let answer: ChoiceKey = 'A';
      if (typeof rawQ.answer !== 'string' || !VALID_CHOICES.has(rawQ.answer)) {
        errors.push(
          `Câu hỏi "${qId}": đáp án "${String(rawQ.answer)}" không hợp lệ (chỉ chấp nhận A, B, C hoặc D).`,
        );
      } else {
        answer = rawQ.answer as ChoiceKey;
        if (choiceKeys.size > 0 && !choiceKeys.has(answer)) {
          errors.push(
            `Câu hỏi "${qId}": đáp án "${answer}" không khớp với danh sách lựa chọn.`,
          );
        }
      }

      // Trap type (optional, defaults to detail-scan for hand-authored custom packs)
      let trapType: TrapType = 'detail-scan';
      if (rawQ.trapType !== undefined) {
        if (typeof rawQ.trapType === 'string' && VALID_TRAP_TYPES.has(rawQ.trapType)) {
          trapType = rawQ.trapType as TrapType;
        } else {
          errors.push(
            `Câu hỏi "${qId}": loại bẫy trapType "${String(rawQ.trapType)}" không hợp lệ.`,
          );
        }
      }

      // Accent
      let accent: Accent | undefined;
      if (rawQ.accent !== undefined) {
        if (typeof rawQ.accent === 'string' && VALID_ACCENTS.has(rawQ.accent)) {
          accent = rawQ.accent as Accent;
        } else {
          errors.push(`Câu hỏi "${qId}": accent "${String(rawQ.accent)}" không hợp lệ.`);
        }
      }

      // Target seconds
      let targetSeconds = DEFAULT_TARGET_SECONDS[qPart];
      if (rawQ.targetSeconds !== undefined) {
        if (
          typeof rawQ.targetSeconds === 'number' &&
          Number.isFinite(rawQ.targetSeconds) &&
          rawQ.targetSeconds > 0
        ) {
          targetSeconds = rawQ.targetSeconds;
        } else {
          errors.push(`Câu hỏi "${qId}": targetSeconds phải là số dương.`);
        }
      }

      // Group link validation
      let groupId: string | undefined;
      if (rawQ.groupId !== undefined) {
        if (!isNonEmptyString(rawQ.groupId)) {
          errors.push(`Câu hỏi "${qId}": groupId không hợp lệ.`);
        } else {
          groupId = rawQ.groupId.trim();
          const group = groupsById.get(groupId);
          if (!group) {
            errors.push(
              `Câu hỏi "${qId}": groupId "${groupId}" không tồn tại trong danh sách groups.`,
            );
          } else {
            if (group.part !== qPart) {
              errors.push(
                `Câu hỏi "${qId}" (Part ${qPart}) tham chiếu groupId "${groupId}" thuộc Part ${group.part}.`,
              );
            }
            const assigned = groupAssignedIds.get(groupId) ?? [];
            assigned.push(qId);
            groupAssignedIds.set(groupId, assigned);
          }
        }
      }

      // Media checks on question
      let imageUrl: string | undefined;
      if (rawQ.imageUrl !== undefined) {
        if (typeof rawQ.imageUrl === 'string') {
          imageUrl = rawQ.imageUrl.trim();
          if (imageUrl) {
            checkMedia(imageUrl, `câu hỏi "${qId}" (imageUrl)`);
          }
        } else {
          errors.push(`Câu hỏi "${qId}": imageUrl phải là chuỗi.`);
        }
      }

      const audioTurns = validateAudioTurns(
        rawQ.audioTurns,
        `câu hỏi "${qId}"`,
        errors,
        checkMedia,
      );

      const vnExplanation = typeof rawQ.vnExplanation === 'string' ? rawQ.vnExplanation : '';

      const question: Question = {
        id: qId,
        part: qPart,
        pool: qPool,
        groupId,
        numberInGroup:
          typeof rawQ.numberInGroup === 'number' ? rawQ.numberInGroup : undefined,
        prompt: isNonEmptyString(rawQ.prompt) ? rawQ.prompt.trim() : '',
        choices,
        answer,
        trapType,
        accent,
        targetSeconds,
        vnExplanation,
        paraphrasePairs: Array.isArray(rawQ.paraphrasePairs)
          ? (rawQ.paraphrasePairs as { source: string; target: string }[])
          : undefined,
        collocations: Array.isArray(rawQ.collocations)
          ? (rawQ.collocations as string[])
          : undefined,
        imageUrl,
        sceneDescription:
          typeof rawQ.sceneDescription === 'string' ? rawQ.sceneDescription : undefined,
        audioTurns,
      };
      questions.push(question);
    });
  }

  // Verify group.questionIds integrity and populate missing questionIds lists.
  for (const group of groups) {
    if (group.questionIds.length === 0) {
      group.questionIds = groupAssignedIds.get(group.id) ?? [];
    } else {
      for (const qId of group.questionIds) {
        if (!seenQuestionIds.has(qId)) {
          errors.push(
            `Nhóm "${group.id}": questionId "${qId}" không tồn tại trong danh sách questions.`,
          );
        }
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors, warnings };
  }

  const declaredMedia = Array.isArray(rawJson.mediaFiles)
    ? rawJson.mediaFiles.filter((m): m is string => isNonEmptyString(m)).map((m) => m.trim())
    : [];
  const mergedMedia = Array.from(new Set([...declaredMedia, ...referencedMedia]));

  const pack: CustomPack = {
    id: packId,
    name: packName,
    description,
    createdAt,
    questions,
    groups,
    mediaFiles: mergedMedia.length > 0 ? mergedMedia : undefined,
  };

  return { valid: true, pack, errors: [], warnings };
}

export function createCustomPackTemplate(): CustomPack {
  return {
    id: 'mau-de-toeic-tu-nhap',
    name: 'Bộ đề TOEIC mẫu (có thể chỉnh sửa)',
    description: 'Mẫu JSON chuẩn cho câu hỏi Part 1, Part 2, Part 5 và nhóm đọc hiểu Part 7.',
    createdAt: '2026-12-27T00:00:00.000Z',
    groups: [
      {
        id: 'tpl-g-p7-1',
        part: 7,
        pool: 'custom',
        title: 'Email thông báo lịch họp dự án',
        passages: [
          {
            id: 'tpl-psg-1',
            docType: 'email',
            title: 'Rescheduled Project Review',
            meta: {
              From: 'minh.nguyen@harborbuild.com',
              To: 'design-team@harborbuild.com',
              Date: 'May 12',
              Subject: 'Updated meeting time',
            },
            paragraphs: [
              'Please note that our quarterly design review has been moved from Tuesday at 10:00 A.M. to Thursday at 2:00 P.M. in Room 4B.',
              'All team leads should upload their slide decks to the shared folder before noon on Thursday.',
            ],
          },
        ],
        questionIds: ['tpl-p7-q1'],
      },
    ],
    questions: [
      {
        id: 'tpl-p1-q1',
        part: 1,
        pool: 'custom',
        prompt: 'Look at the picture and select the statement that best describes what you see.',
        choices: [
          { key: 'A', text: 'An engineer is reviewing plans on a desk.' },
          { key: 'B', text: 'Several boxes are stacked against a fence.' },
          { key: 'C', text: 'People are boarding a commuter train.' },
          { key: 'D', text: 'Some workers are painting the ceiling.' },
        ],
        answer: 'A',
        trapType: 'active-vs-passive',
        accent: 'US',
        targetSeconds: 10,
        sceneDescription: 'Một kỹ sư đang xem bản vẽ kỹ thuật trải rộng trên bàn làm việc.',
        vnExplanation:
          'Đáp án A mô tả đúng hành động đang diễn ra; các lựa chọn B, C, D không khớp bối cảnh.',
      },
      {
        id: 'tpl-p2-q1',
        part: 2,
        pool: 'custom',
        prompt: 'When does the training workshop start?',
        choices: [
          { key: 'A', text: 'It begins next Monday morning.' },
          { key: 'B', text: 'In the third-floor auditorium.' },
          { key: 'C', text: 'Yes, I attended the workshop.' },
        ],
        answer: 'A',
        trapType: 'wh-trap',
        accent: 'UK',
        targetSeconds: 10,
        vnExplanation:
          'Câu hỏi When cần mốc thời gian; đáp án B trả lời địa điểm và C sai kiểu Yes/No.',
      },
      {
        id: 'tpl-p5-q1',
        part: 5,
        pool: 'custom',
        prompt: 'The marketing team will launch the new campaign _____ receiving final approval.',
        choices: [
          { key: 'A', text: 'after' },
          { key: 'B', text: 'because' },
          { key: 'C', text: 'although' },
          { key: 'D', text: 'unless' },
        ],
        answer: 'A',
        trapType: 'connector-prep',
        targetSeconds: 20,
        vnExplanation:
          'Sau chỗ trống là V-ing ("receiving final approval") nên cần giới từ "after".',
        collocations: ['launch a campaign', 'final approval'],
      },
      {
        id: 'tpl-p7-q1',
        part: 7,
        pool: 'custom',
        groupId: 'tpl-g-p7-1',
        numberInGroup: 1,
        prompt: 'What are team leads asked to do before noon on Thursday?',
        choices: [
          { key: 'A', text: 'Reserve Room 4B' },
          { key: 'B', text: 'Upload their presentation slides' },
          { key: 'C', text: 'Invite external clients' },
          { key: 'D', text: 'Cancel Tuesday meetings' },
        ],
        answer: 'B',
        trapType: 'paraphrase',
        targetSeconds: 55,
        vnExplanation:
          'Email ghi rõ "upload their slide decks to the shared folder before noon on Thursday".',
        paraphrasePairs: [
          { source: 'upload their slide decks', target: 'upload their presentation slides' },
        ],
      },
    ],
  };
}
