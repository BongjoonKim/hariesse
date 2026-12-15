import { applyWritingResult, pickQuizEntries, isWritingRetryDue } from '../src/domain/writing';
import { formatWritingQuiz } from '../src/lib/telegram';
import type { WritingEntry } from '../src/lib/types';

/** 영작 다시 쓰기 — 틀린 문장의 간격 반복 (2026-12-15) */

const TODAY = '2026-12-15';

function entry(over: Partial<WritingEntry> = {}): WritingEntry {
  return { pageId: 'p', text: 'I go to bed at 11 p.m.', korean: '나는 밤 11시에 잔다.', quizCount: 0, ...over };
}

describe('applyWritingResult', () => {
  test('틀리면 박스 1, 내일 다시, 틀린 횟수 +1', () => {
    expect(applyWritingResult({}, false, TODAY)).toEqual({
      box: 1,
      nextReview: '2026-12-16',
      missCount: 1,
      lastAttempted: TODAY,
      lastResult: 'wrong',
    });
    // 박스가 높아도 틀리면 처음부터
    expect(applyWritingResult({ box: 4, nextReview: TODAY, missCount: 2 }, false, TODAY)).toMatchObject({ box: 1, nextReview: '2026-12-16', missCount: 3 });
  });

  test('틀린 적 없는 문장을 맞히면 일정 없이 평소 순서대로 (박스·다시 쓸 날을 만들지 않는다)', () => {
    const f = applyWritingResult({}, true, TODAY)!;
    expect(f).toEqual({ missCount: 0, lastAttempted: TODAY, lastResult: 'correct' });
    expect('nextReview' in f).toBe(false);
    expect('box' in f).toBe(false);
  });

  test('틀린 적 있는 문장을 맞히면 박스 +1 → 3·7·14·30일 뒤', () => {
    expect(applyWritingResult({ box: 1, missCount: 1 }, true, TODAY)).toMatchObject({ box: 2, nextReview: '2026-12-18', lastResult: 'correct' });
    expect(applyWritingResult({ box: 2, missCount: 1 }, true, TODAY)).toMatchObject({ box: 3, nextReview: '2026-12-22' });
    expect(applyWritingResult({ box: 3, missCount: 1 }, true, TODAY)).toMatchObject({ box: 4, nextReview: '2026-12-29' });
    expect(applyWritingResult({ box: 4, missCount: 1 }, true, TODAY)).toMatchObject({ box: 5, nextReview: '2027-01-14' });
  });

  test('박스 5에서 또 맞히면 일정을 지운다(졸업) — undefined = 칸 삭제', () => {
    const f = applyWritingResult({ box: 5, nextReview: TODAY, missCount: 1 }, true, TODAY)!;
    expect('box' in f && f.box === undefined).toBe(true);
    expect('nextReview' in f && f.nextReview === undefined).toBe(true);
    expect(f.missCount).toBe(1);
  });

  test('그날의 첫 판정만 반영한다 — 틀린 뒤 다시 써서 맞혀도 내일 또 나온다', () => {
    const first = applyWritingResult({}, false, TODAY)!;
    expect(applyWritingResult(first, true, TODAY)).toBeUndefined();
    expect(applyWritingResult(first, false, TODAY)).toBeUndefined();
    // 다음 날은 다시 반영
    expect(applyWritingResult(first, true, '2026-12-16')).toMatchObject({ box: 2, nextReview: '2026-12-19' });
  });
});

describe('pickQuizEntries — 다시 쓸 문장 먼저', () => {
  const list = [
    entry({ pageId: 'fresh', quizCount: 0 }),
    entry({ pageId: 'later', quizCount: 3, box: 2, nextReview: '2026-12-17' }),
    entry({ pageId: 'due-new', quizCount: 2, box: 1, nextReview: TODAY }),
    entry({ pageId: 'used', quizCount: 1, lastQuizzed: '2026-12-01' }),
    entry({ pageId: 'due-old', quizCount: 5, box: 3, nextReview: '2026-12-10' }),
    entry({ pageId: 'excluded-due', quizCount: 0, nextReview: '2026-12-01', status: 'excluded' }),
  ];

  test('다시 쓸 날이 된 것(오래 밀린 순) → 일정 없는 것(덜 나온 순) → 아직 날이 안 된 것', () => {
    expect(pickQuizEntries(list, 10, TODAY).map((e) => e.pageId)).toEqual(['due-old', 'due-new', 'fresh', 'used', 'later']);
  });

  test('limit 안에서도 다시 쓸 문장이 먼저 들어간다', () => {
    expect(pickQuizEntries(list, 2, TODAY).map((e) => e.pageId)).toEqual(['due-old', 'due-new']);
  });

  test('같은 날짜면 박스가 낮은 것 먼저', () => {
    const tie = [entry({ pageId: 'b3', box: 3, nextReview: TODAY }), entry({ pageId: 'b1', box: 1, nextReview: TODAY })];
    expect(pickQuizEntries(tie, 10, TODAY).map((e) => e.pageId)).toEqual(['b1', 'b3']);
  });

  test('isWritingRetryDue: 오늘·그 전이면 true, 제외·미래·일정 없음은 false', () => {
    expect(isWritingRetryDue({ nextReview: TODAY }, TODAY)).toBe(true);
    expect(isWritingRetryDue({ nextReview: '2026-12-01' }, TODAY)).toBe(true);
    expect(isWritingRetryDue({ nextReview: '2026-12-16' }, TODAY)).toBe(false);
    expect(isWritingRetryDue({}, TODAY)).toBe(false);
    expect(isWritingRetryDue({ nextReview: TODAY, status: 'excluded' }, TODAY)).toBe(false);
  });
});

describe('Telegram 출제 — 다시 쓸 문장 표시', () => {
  test('today를 주면 다시 쓸 날이 된 문장에만 🔁', () => {
    const [msg] = formatWritingQuiz([entry({ pageId: 'a', box: 1, nextReview: TODAY }), entry({ pageId: 'b' })], TODAY);
    expect(msg.match(/🔁/g)).toHaveLength(1);
    expect(msg.indexOf('🔁')).toBeLessThan(msg.indexOf('2/2'));
  });
  test('today 없이 부르면 표시 없음 (예전 동작)', () => {
    const [msg] = formatWritingQuiz([entry({ box: 1, nextReview: TODAY })]);
    expect(msg).not.toContain('🔁');
  });
});
