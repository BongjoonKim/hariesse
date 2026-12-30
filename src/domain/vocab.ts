import type { VocabEnrichment, VocabEntry, VocabKind, VocabStatus } from '../lib/types';

/**
 * TOEFL 단어장 도메인 로직 (순수함수, 테스트 대상).
 * - 입력: 한 줄 = 표현 1건 (웹·앱 등록). `표현 :: 내가 아는 뜻 #태그` 형식은 선택.
 * - 복습: Leitner 박스. ✅ 알아요 → 박스 +1 (간격 1·3·7·14·30일), ❌ 몰라요 → 박스 1 (내일 다시).
 *   박스 5에서 또 ✅면 '외움'으로 졸업 → 복습 목록에서 빠진다.
 * - 원본 저장소는 학습 테이블(DynamoDB, lib/study-store.ts). Telegram 등록·수정·이어 붙이기는 2026-12-15에 없앴다.
 */

export const MAX_BOX = 5;
/** 박스 b에 들어간 뒤 다음 복습까지의 일수. 박스 0 = 새로 추가 → 다음 날 첫 복습. */
export const BOX_INTERVAL_DAYS = [1, 1, 3, 7, 14, 30] as const;
/** 한 메시지에서 받는 최대 표현 수 — Bedrock 호출 폭주 방지 */
export const MAX_INPUTS_PER_MESSAGE = 10;
/** 이 단어 수 이하이고 문장부호로 끝나지 않으면 단어·표현으로 본다 ("take into account" 등) */
const WORD_MAX_TOKENS = 4;

// ---------------------------------------------------------------- 날짜 (KST YYYY-MM-DD)

export function kstDate(at: Date = new Date()): string {
  // en-CA 로케일은 YYYY-MM-DD 형식
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "2026-10-18" → "10/18" */
export function shortDate(date: string): string {
  const [, m, d] = date.split('-');
  return `${Number(m)}/${Number(d)}`;
}

// ---------------------------------------------------------------- 입력 파싱

export interface VocabInput {
  text: string;
  /** `::` 뒤에 직접 쓴 뜻 — 있으면 Bedrock 뜻보다 우선 */
  meaning?: string;
  tags: string[];
  kind: VocabKind;
}

const TAG_RE = /(^|\s)#([\p{L}\p{N}_-]+)/gu;

/** dedup 키: 소문자 + 공백 하나로 + 앞뒤 따옴표·문장부호 제거. "Ubiquitous." == "ubiquitous" */
export function normalizeVocabKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'(\[]+|["')\].,!?;:]+$/g, '')
    .trim();
}

export function detectKind(text: string): VocabKind {
  const t = text.trim();
  if (/[.?!]["')\]]?$/.test(t)) return 'sentence';
  return t.split(/\s+/).length <= WORD_MAX_TOKENS ? 'word' : 'sentence';
}

/** 메시지 한 줄 → 표현 1건. 빈 줄은 무시, 최대 MAX_INPUTS_PER_MESSAGE건. */
export function parseVocabMessage(message: string): VocabInput[] {
  const inputs: VocabInput[] = [];
  for (const rawLine of message.split(/\r?\n/)) {
    const tags: string[] = [];
    const line = rawLine
      .replace(TAG_RE, (_m, lead: string, tag: string) => {
        tags.push(tag.toLowerCase());
        return lead;
      })
      .trim();
    if (!line) continue;

    const sep = line.indexOf('::');
    const text = (sep === -1 ? line : line.slice(0, sep)).trim();
    const meaning = sep === -1 ? undefined : line.slice(sep + 2).trim() || undefined;
    if (!text) continue;

    inputs.push({ text, meaning, tags: [...new Set(tags)], kind: detectKind(text) });
    if (inputs.length >= MAX_INPUTS_PER_MESSAGE) break;
  }
  return inputs;
}

export type EnrichedFields = Pick<VocabEntry, 'meaning' | 'pos' | 'pronunciation' | 'example' | 'synonyms' | 'note'>;

// ---------------------------------------------------------------- 철자 교정

export interface SpellingCorrection {
  /** 저장할 표현(철자를 고친 것) */
  text: string;
  key: string;
  kind: VocabKind;
  /** Telegram 카드에 한 줄로 보여줄 안내 — Notion에는 저장하지 않는다 (원문은 어디에도 남기지 않기로 함, 2026-10-18). */
  label: string;
}

const SPELLING_NOTE_RE = /^철자 확인:[^\n]*\n?/;

/**
 * Bedrock이 철자를 고쳐 줬으면(correctedText) 그 표현으로 저장하기 위한 값. 순수함수.
 * 대소문자·문장부호만 다른 건(단어별 dedup 키가 전부 같은 건) 교정으로 치지 않고 사용자가 쓴 그대로 둔다.
 * 단어 수가 같으면 바뀐 단어만 "원래 → 고침"으로, 다르면("alot" → "a lot") 전체를 라벨에 쓴다.
 */
export function detectSpellingCorrection(original: string, e: Pick<VocabEnrichment, 'correctedText'>): SpellingCorrection | undefined {
  const text = e.correctedText?.trim();
  if (!text) return undefined;
  const key = normalizeVocabKey(text);
  if (!key || key === normalizeVocabKey(original)) return undefined;

  const before = original.trim().split(/\s+/);
  const after = text.split(/\s+/);
  const sameLength = before.length === after.length;
  const changed = sameLength
    ? before.map((w, i) => [w, after[i]] as const).filter(([a, b]) => normalizeVocabKey(a) !== normalizeVocabKey(b))
    : [];
  // 단어 수가 같은데 바뀐 단어가 없다 = 문장부호·대소문자만 다름 → 교정 아님
  if (sameLength && changed.length === 0) return undefined;
  const label = changed.length
    ? `✏️ 철자 교정: ${changed.map(([a, b]) => `${a} → ${b}`).join(', ')}`
    : `✏️ 철자 교정: ${original.trim()} → ${text}`;
  return { text, key, kind: detectKind(text), label };
}

/** 모델이 예전 형식대로 메모에 쓴 "철자 확인:" 줄은 뺀다 — 교정 기록은 Notion에 남기지 않는다. 순수함수. */
export function stripSpellingNote(note: string | undefined): string | undefined {
  const rest = (note ?? '').replace(SPELLING_NOTE_RE, '').trim();
  return rest || undefined;
}

// ---------------------------------------------------------------- 한국어 섞임 판별 (웹 등록이 영어만 받는다)

const HANGUL_RE = /[\uac00-\ud7a3]/;

/** `표현 :: 뜻`의 뜻 부분과 #태그를 뺀 본문. 한글 판별은 이 본문으로만 한다. */
function instructionBody(message: string): string {
  return message
    .split(/\r?\n/)
    .map((line) => (line.includes('::') ? line.slice(0, line.indexOf('::')) : line).replace(TAG_RE, '$1'))
    .join('\n');
}

/** 본문에 한글이 하나라도 있으면 영어 입력이 아니다 (웹 등록은 이런 줄을 거절한다). */
export function hasKoreanInstruction(message: string): boolean {
  return HANGUL_RE.test(instructionBody(message));
}

/**
 * Bedrock 결과로 빈 칸만 채운다. 사용자가 직접 쓴 뜻·예문 등은 절대 덮어쓰지 않는다
 * (Telegram `::` 뜻, Notion에 손으로 적은 칸). 순수함수.
 */
export function fillFromEnrichment(current: EnrichedFields, e: VocabEnrichment): EnrichedFields {
  const example = e.example ? (e.exampleKo ? `${e.example}\n→ ${e.exampleKo}` : e.example) : undefined;
  const pick = (mine: string | undefined, theirs: string | undefined) => mine?.trim() || theirs;
  return {
    meaning: pick(current.meaning, e.meaning),
    pos: pick(current.pos, e.pos),
    pronunciation: pick(current.pronunciation, e.pronunciation),
    example: pick(current.example, example),
    synonyms: pick(current.synonyms, e.synonyms.length ? e.synonyms.join(', ') : undefined),
    note: pick(current.note, e.note),
  };
}

// ---------------------------------------------------------------- Leitner 복습

export type ReviewResult = 'know' | 'forgot';

/** 복습으로 바뀌는 필드만 */
export type ReviewFields = Pick<VocabEntry, 'box' | 'nextReview' | 'lastReviewed' | 'status' | 'missCount'>;

/**
 * 복습 필드만 골라낸다. VocabEntry 전체를 넘겨도 결과에 뜻·예문 등이 섞이지 않아야
 * Notion PATCH가 사용자가 손댄 칸(서식 포함)을 다시 쓰지 않는다.
 */
export function reviewFieldsOf(e: ReviewFields): ReviewFields {
  return { box: e.box, nextReview: e.nextReview, lastReviewed: e.lastReviewed, status: e.status, missCount: e.missCount };
}

/** 처음 들어온 표현의 복습 상태: 박스 0, 다음 날 첫 복습. */
export function initialReview(createdDate: string): ReviewFields {
  return {
    box: 0,
    nextReview: addDays(createdDate, BOX_INTERVAL_DAYS[0]),
    status: 'learning',
    missCount: 0,
  };
}

/**
 * 복습 버튼 효과. 같은 KST 날짜에 이미 반영했으면 changed=false (버튼 중복 클릭 / 이전 퀴즈 재클릭).
 */
export function applyReview(
  entry: ReviewFields,
  result: ReviewResult,
  today: string
): { fields: ReviewFields; changed: boolean; ack: string } {
  if (entry.lastReviewed === today) {
    return { fields: reviewFieldsOf(entry), changed: false, ack: '오늘은 이미 반영했어요' };
  }

  if (result === 'forgot') {
    return {
      fields: {
        box: 1,
        nextReview: addDays(today, BOX_INTERVAL_DAYS[1]),
        lastReviewed: today,
        status: 'learning',
        missCount: entry.missCount + 1,
      },
      changed: true,
      ack: '❌ 괜찮아요, 내일 다시 나와요',
    };
  }

  const box = Math.min(Math.max(entry.box, 0) + 1, MAX_BOX + 1);
  if (box > MAX_BOX) {
    return {
      fields: { ...reviewFieldsOf(entry), box: MAX_BOX, nextReview: undefined, lastReviewed: today, status: 'mastered' },
      changed: true,
      ack: '🎉 외웠어요! 복습 목록에서 뺄게요',
    };
  }
  const days = BOX_INTERVAL_DAYS[box];
  const nextReview = addDays(today, days);
  return {
    fields: { ...reviewFieldsOf(entry), box, nextReview, lastReviewed: today, status: 'learning' },
    changed: true,
    ack: `✅ 다음 복습 ${shortDate(nextReview)} (${days}일 뒤)`,
  };
}

/**
 * 이미 있는 표현을 또 보냈다 = 또 헷갈렸다는 신호. 헷갈린 횟수 +1,
 * 외운 걸로 처리됐던 표현이면 박스 1로 되살려 내일 다시 복습.
 */
export function applyRepeatCapture(entry: ReviewFields, today: string): ReviewFields {
  const missCount = entry.missCount + 1;
  if (entry.status === 'mastered') {
    return { ...reviewFieldsOf(entry), box: 1, nextReview: addDays(today, BOX_INTERVAL_DAYS[1]), status: 'learning', missCount };
  }
  return { ...reviewFieldsOf(entry), missCount };
}

/** 해석 비교용: 괄호 설명·문장부호·띄어쓰기를 뺀다. */
function meaningKey(s: string): string {
  return s
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[\s.,!?~'"“”‘’·…-]/g, '')
    .toLowerCase();
}

/**
 * 직접 쓴 해석이 카드의 뜻과 그대로 같은지 (AI를 부르지 않고 맞음으로 칠 수 있는 경우). 순수함수.
 * 뜻이 여러 개면("완화하다, 경감하다") 그중 하나만 써도, 전부 써도 같다고 본다. 낱말이 다른 해석은 여기서 판정하지 않는다(AI가 본다).
 */
export function sameMeaning(answer: string, meaning: string | undefined): boolean {
  const mine = meaningKey(answer);
  if (!mine || !meaning) return false;
  if (mine === meaningKey(meaning)) return true;
  return meaning.split(/[,;/\n]/).some((part) => meaningKey(part) === mine);
}

/** 오늘 복습할 표현: 다음 복습일이 오늘 이전이고 외우지 않은 것. 오래 밀린 순 → 많이 헷갈린 순. */
export function pickDueEntries(entries: VocabEntry[], today: string, limit: number): VocabEntry[] {
  return entries
    .filter((e) => e.status !== 'mastered' && e.nextReview !== undefined && e.nextReview <= today)
    .sort((a, b) => (a.nextReview! < b.nextReview! ? -1 : a.nextReview! > b.nextReview! ? 1 : b.missCount - a.missCount))
    .slice(0, Math.max(0, limit));
}

/** 뜻을 채워야 하는 행: 상태가 비었거나(Notion에 직접 입력) '새로 추가'. 제목이 빈 행은 건너뛴다. */
export function needsEnrichment(entry: Pick<VocabEntry, 'text' | 'status'>): boolean {
  return entry.text.trim() !== '' && (entry.status === undefined || entry.status === 'new');
}

// ---------------------------------------------------------------- 버튼 (callback_data)

export type VocabAction = 'know' | 'forgot' | 'delete';

const VOCAB_PREFIX = 't1';
const ACTION_CODE: Record<VocabAction, string> = { know: 'k', forgot: 'f', delete: 'x' };
const CODE_ACTION: Record<string, VocabAction> = { k: 'know', f: 'forgot', x: 'delete' };

/** Notion page id는 하이픈을 빼서 32자로 — "t1|k|<32>" = 37바이트, 64바이트 제한 안쪽. */
export function compactPageId(pageId: string): string {
  return pageId.replace(/-/g, '');
}

export function encodeVocabCallback(action: VocabAction, pageId: string): string {
  return `${VOCAB_PREFIX}|${ACTION_CODE[action]}|${compactPageId(pageId)}`;
}

export function decodeVocabCallback(
  data: string | undefined
): { action: VocabAction; pageId: string } | undefined {
  if (!data) return undefined;
  const parts = data.split('|');
  if (parts.length !== 3) return undefined;
  const [prefix, code, pageId] = parts;
  if (prefix !== VOCAB_PREFIX || !/^[0-9a-f]{32}$/i.test(pageId)) return undefined;
  const action = CODE_ACTION[code];
  return action ? { action, pageId } : undefined;
}

// ---------------------------------------------------------------- 라벨

export const STATUS_LABEL: Record<VocabStatus, string> = {
  new: '새로 추가',
  learning: '학습 중',
  mastered: '외움',
};
export const KIND_LABEL: Record<VocabKind, string> = { word: '단어', sentence: '문장' };
