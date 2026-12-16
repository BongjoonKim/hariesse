import { normalizeVocabKey } from './vocab';

/**
 * 듣기 문장 + 캡처에서 글 뽑기 (순수함수, 테스트 대상).
 * 듣기 = 내가 적거나 캡처에서 뽑은 영어 문장을 기기가 읽어 준다(브라우저 음성 합성). 저장하는 건 글뿐이다 — 소리는 저장하지 않는다.
 */

/** 등록 창 종류 — 단어·표현 / Writing 문장 / 듣기 */
export type AddTarget = 'vocab' | 'writing' | 'listening';
export const isAddTarget = (v: unknown): v is AddTarget => v === 'vocab' || v === 'writing' || v === 'listening';

/** 듣기 문장 한 건 (학습 테이블 `LISTENING` 파티션). */
export interface ListeningEntry {
  /** 32자 hex */
  pageId: string;
  /** 읽어 줄 영어 문장 */
  text: string;
  key?: string;
  /** 어디서 온 문장인지 (예: "Web", "캡처") */
  source?: string;
  /** KST YYYY-MM-DD */
  createdDate?: string;
  /** 등록 순서 (id가 무작위라 따로 둔다) — 캡처에서 가져온 대화가 나온 순서대로 들리게 */
  seq?: number;
}

/** 등록순(오래된 것 먼저). seq가 없는 행은 날짜로. */
export function byListeningOrder(a: ListeningEntry, b: ListeningEntry): number {
  return (a.createdDate ?? '').localeCompare(b.createdDate ?? '') || (a.seq ?? 0) - (b.seq ?? 0);
}

/** 듣기는 줄마다 AI를 부르지 않아 한 번에 많이 받는다 */
export const LISTENING_MAX_LINES = 30;
export const LISTENING_TEXT_MAX = 600;

export const normalizeListeningKey = normalizeVocabKey;

/** 캡처 1장에서 가져오는 줄 수 상한 */
export const EXTRACT_MAX_LINES = 30;
/** 캡처에서 글 뽑기 하루 횟수 — 호출마다 Bedrock 1회 */
export const EXTRACT_DAILY_CAP = 40;
/** 받는 이미지 크기 (base64 글자 수). Function URL 요청 상한(6MB)보다 넉넉히 작게 — 프론트가 줄여서 보낸다 */
export const EXTRACT_MAX_BASE64 = 4_000_000;
export const EXTRACT_MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export type ExtractMediaType = (typeof EXTRACT_MEDIA_TYPES)[number];
export const isExtractMediaType = (v: unknown): v is ExtractMediaType => (EXTRACT_MEDIA_TYPES as readonly unknown[]).includes(v);

/**
 * 모델이 돌려준 줄 목록을 등록 창에 넣을 수 있게 다듬는다:
 * 글자가 아닌 것·영어가 없는 줄은 버리고, 줄 안의 줄바꿈은 공백으로, 앞의 번호·글머리표는 떼고, 같은 줄은 한 번만.
 */
export function cleanExtractedLines(raw: unknown, max = EXTRACT_MAX_LINES): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const line = item
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(?:[-•*·▪◦]|\(?\d{1,3}[.)])\s+/, '')
      .slice(0, LISTENING_TEXT_MAX);
    if (!/[A-Za-z]/.test(line)) continue;
    const key = normalizeListeningKey(line.split('::')[0]);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length >= max) break;
  }
  return out;
}
