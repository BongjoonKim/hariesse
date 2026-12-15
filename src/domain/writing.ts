import { normalizeVocabKey, compactPageId, addDays, BOX_INTERVAL_DAYS, MAX_BOX } from './vocab';
import type { WritingEnrichment, WritingEntry, WritingStatus } from '../lib/types';

/**
 * TOEFL Writing 문장 연습 도메인 로직 (순수함수, 테스트 대상).
 * - 사용자가 교재의 "한국어 → 영어로 쓰기" 연습을 하며 쓴 영어 문장을 Notion "TOEFL Writing" DB에 적는다.
 * - Bedrock이 ① 문제로 쓸 한국어 뜻 ② 문법·철자를 고친 문장을 만든다. 고친 문장은 `문장` 칸에 **덮어쓴다** —
 *   문장의 오류는 타이핑 실수라서 쓴 것과 고친 것을 따로 두지 않는다(사용자 결정 2026-11-13). 무엇을 고쳤는지는 `메모`에만 남는다.
 * - 매일 낮에 N문장씩 출제: 한국어만 보여 주고 영어 정답은 스포일러. 버튼·채점은 없다 — 혼자 써 보는 연습이라 그렇다.
 * - 출제 순서는 덜 나온 문장부터(출제 횟수 → 마지막 출제 → 추가 순). 전부 한 바퀴 돌면 처음부터 다시.
 * - 다시 쓰기(2026-12-15): 영작을 AI가 틀렸다고 하면 그 문장은 간격 반복에 들어간다 — 다음 날 다시, 한 번에 맞히면 3·7·14·30일.
 *   다시 낼 날이 된 문장은 웹 영작·Telegram 출제에서 다른 문장보다 먼저 나온다. 그날의 **첫 판정**만 일정에 반영한다
 *   (틀린 뒤 같은 날 다시 써서 맞혀도 내일 또 나온다 — 하루 지나서도 쓸 수 있어야 아는 것이라서).
 * - 원본 저장소는 Notion DB. 여기는 Notion 형식을 모른다 (매핑은 lib/notion-writing.ts).
 */

export { compactPageId };

/** dedup 키 — 단어장과 같은 규칙 (소문자·공백·앞뒤 문장부호 정규화) */
export const normalizeWritingKey = normalizeVocabKey;

export const WRITING_STATUS_LABEL: Record<WritingStatus, string> = {
  new: '새로 추가',
  active: '출제 중',
  excluded: '제외',
};

/**
 * 채워야 하는 행: 문장이 있고, 제외가 아니며, 상태가 비었거나(Notion에 직접 입력) '새로 추가'거나 한국어가 빈 것.
 * 채운 뒤에는 핸들러가 상태를 '출제 중'으로 바꿔야 한다 — 안 그러면 매 실행마다 같은 행을 또 채운다.
 */
export function needsWritingEnrichment(entry: Pick<WritingEntry, 'text' | 'status' | 'korean'>): boolean {
  if (entry.text.trim() === '' || entry.status === 'excluded') return false;
  return entry.status === undefined || entry.status === 'new' || !entry.korean?.trim();
}

/**
 * 고친 문장이 사용자 문장과 실제로 다른지 — 다르면 그 문장을 돌려준다(이걸로 `문장`을 덮어쓴다).
 * 대소문자·문장부호만 다른 것도 고친 것으로 친다: 어차피 한 칸에 저장하니 제대로 된 문장으로 두는 게 낫다. 순수함수.
 */
export function detectWritingCorrection(text: string, corrected: string | undefined): string | undefined {
  const c = corrected?.trim();
  if (!c || c === text.trim()) return undefined;
  // 띄어쓰기만 다른 것(8:30PM ↔ 8:30 PM)은 애매한 표기 차이라 고친 것으로 치지 않는다 (사용자 결정 2026-12-15)
  if (withoutSpaces(c) === withoutSpaces(text)) return undefined;
  return c;
}

const withoutSpaces = (s: string) => s.replace(/\s+/g, '');

/** 비교용 키: 소문자, 따옴표 통일, 영문·숫자·아포스트로피만 남긴다 — 띄어쓰기·문장부호·대소문자는 보지 않는다. */
function answerKey(s: string): string {
  return s.toLowerCase().replace(/[‘’`]/g, "'").replace(/[^a-z0-9']/g, '');
}

/**
 * 영작 답이 정답 문장과 같은지. 대소문자·문장부호·띄어쓰기 차이(8:30PM / 8:30 PM, e-mail / email)는 무시한다 —
 * 애매한 표기 차이로 '틀렸다'고 하지 않기 위해서다(사용자 결정 2026-12-15). 빈 답은 false. 순수함수.
 */
export function sameWritingAnswer(answer: string, model: string): boolean {
  const a = answerKey(answer);
  return a !== '' && a === answerKey(model);
}

export type WritingEnrichedFields = Pick<WritingEntry, 'korean' | 'note'>;

/**
 * Bedrock 결과로 빈 칸만 채운다. 사용자가 Notion에 직접 쓴 한국어·메모는 절대 덮어쓰지 않는다. 순수함수.
 */
export function fillWritingFromEnrichment(current: WritingEnrichedFields, e: Pick<WritingEnrichment, 'korean' | 'note'>): WritingEnrichedFields {
  const pick = (mine: string | undefined, theirs: string | undefined) => mine?.trim() || theirs;
  return {
    korean: pick(current.korean, e.korean),
    note: pick(current.note, e.note),
  };
}

export type WritingEnrichmentUpdate = WritingEnrichedFields & Pick<WritingEntry, 'key' | 'status' | 'quizCount'> & { text?: string };

/**
 * 채운 결과로 Notion에 쓸 필드. 고친 문장이 있으면 `문장`과 `키`를 그걸로 바꾼다(없으면 `문장`은 건드리지 않는다).
 * 상태는 '출제 중'으로 — '새로 추가'로 두면 다음 실행 때 또 채우기 대상이 된다. 순수함수.
 */
export function applyWritingEnrichment(
  entry: Pick<WritingEntry, 'text' | 'key' | 'korean' | 'note' | 'quizCount'>,
  e: WritingEnrichment
): WritingEnrichmentUpdate {
  const corrected = detectWritingCorrection(entry.text, e.corrected);
  const finalText = corrected ?? entry.text;
  return {
    ...fillWritingFromEnrichment(entry, e),
    ...(corrected ? { text: corrected } : {}),
    key: corrected ? normalizeWritingKey(finalText) : entry.key ?? normalizeWritingKey(finalText),
    status: 'active',
    quizCount: entry.quizCount,
  };
}

/**
 * 오늘 낼 문장. 한국어가 있고 제외가 아닌 것 중
 * ① 다시 쓸 날이 된 문장(`nextReview` ≤ 오늘) — 오래 밀린 것 → 박스 낮은 것 순
 * ② 다시 쓰기 일정이 없는 문장 — 출제 횟수가 적은 순 → 마지막 출제가 오래된 순(한 번도 안 나온 것 먼저) → 추가 순(입력 배열 순서)
 * ③ 다시 쓸 날이 아직 안 된 문장 — 날짜가 가까운 순. 나머지를 다 낸 뒤에만 (간격 반복을 지키려고).
 * 입력 배열은 추가일 순이라 안정 정렬에 기댄다. 순수함수.
 */
export function pickQuizEntries(entries: WritingEntry[], limit: number, today: string): WritingEntry[] {
  const group = (e: WritingEntry) => (!e.nextReview ? 1 : e.nextReview <= today ? 0 : 2);
  return entries
    .filter((e) => e.status !== 'excluded' && Boolean(e.korean?.trim()) && e.text.trim() !== '')
    .map((e, i) => ({ e, i, g: group(e) }))
    .sort((a, b) => {
      if (a.g !== b.g) return a.g - b.g;
      if (a.g !== 1) {
        if (a.e.nextReview !== b.e.nextReview) return a.e.nextReview! < b.e.nextReview! ? -1 : 1;
        if ((a.e.box ?? 0) !== (b.e.box ?? 0)) return (a.e.box ?? 0) - (b.e.box ?? 0);
        return a.i - b.i;
      }
      if (a.e.quizCount !== b.e.quizCount) return a.e.quizCount - b.e.quizCount;
      const la = a.e.lastQuizzed ?? '';
      const lb = b.e.lastQuizzed ?? '';
      if (la !== lb) return la < lb ? -1 : 1;
      return a.i - b.i;
    })
    .slice(0, Math.max(0, limit))
    .map(({ e }) => e);
}

/** 다시 쓸 날이 된 문장인지 (오늘 또는 그 전). 제외된 문장은 아니다. 순수함수. */
export function isWritingRetryDue(e: Pick<WritingEntry, 'nextReview' | 'status'>, today: string): boolean {
  return e.status !== 'excluded' && Boolean(e.nextReview) && e.nextReview! <= today;
}

export type QuizSentFields = Pick<WritingEntry, 'quizCount' | 'lastQuizzed' | 'status'>;

/** 출제했을 때 바뀌는 필드만 (Notion PATCH가 사용자가 손댄 칸을 다시 쓰지 않게). */
export function applyQuizSent(entry: Pick<WritingEntry, 'quizCount'>, today: string): QuizSentFields {
  return { quizCount: entry.quizCount + 1, lastQuizzed: today, status: 'active' };
}

export type WritingResultFields = Pick<WritingEntry, 'box' | 'nextReview' | 'missCount' | 'lastAttempted' | 'lastResult'>;

/**
 * 영작 판정 결과를 다시 쓰기 일정에 반영할 필드. 그날의 첫 판정만 반영하고, 이미 판정한 날이면 undefined(바꿀 것 없음).
 * - 틀림: 박스 1, 내일 다시, 틀린 횟수 +1.
 * - 맞음: 한 번도 틀린 적 없는 문장(박스 없음)은 일정 없이 평소 순서대로 돈다.
 *   틀린 적 있는 문장은 박스 +1 → 3·7·14·30일 뒤. 박스 5에서 또 맞히면 일정을 지우고 평소 순서로 돌려보낸다(졸업).
 * `nextReview: undefined`는 "칸을 지운다"는 뜻이다 — updateEntry가 undefined를 REMOVE로 처리해야 한다. 순수함수.
 */
export function applyWritingResult(
  entry: Pick<WritingEntry, 'box' | 'nextReview' | 'missCount' | 'lastAttempted'>,
  passed: boolean,
  today: string
): WritingResultFields | undefined {
  if (entry.lastAttempted === today) return undefined;
  if (!passed) {
    return { box: 1, nextReview: addDays(today, BOX_INTERVAL_DAYS[1]), missCount: (entry.missCount ?? 0) + 1, lastAttempted: today, lastResult: 'wrong' };
  }
  const base = { missCount: entry.missCount ?? 0, lastAttempted: today, lastResult: 'correct' as const };
  if (entry.box === undefined || entry.box < 1) return base;
  const box = entry.box + 1;
  if (box > MAX_BOX) return { ...base, box: undefined, nextReview: undefined };
  return { ...base, box, nextReview: addDays(today, BOX_INTERVAL_DAYS[box]) };
}
