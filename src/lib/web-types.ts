import type { Mission, MissionSettings, DaySummary } from '../domain/missions';
import type { TechArticle } from './study-store';
import type { MeaningCheck, SentenceReview, VocabEntry, WritingEntry } from './types';
import type { Lang, LangEntry, LangLesson } from '../domain/lang';
import type { AddTarget, ListeningEntry } from '../domain/listening';

/** 웹 API 응답 형식 — WebFn(src/handlers/web)과 프론트(web/src)가 같이 쓴다. 타입만 둔다. */

export interface DayCell extends DaySummary {
  date: string;
}

export interface TodayPayload {
  date: string;
  missions: Mission[];
  summary: DaySummary;
  streak: { current: number; best: number; todayDone: boolean };
  /** 최근 126일(18주), 오래된 날 먼저 — 달력용 */
  history: DayCell[];
  settings: MissionSettings;
  book?: { done: boolean; memo?: string };
  /** 오늘 복습할 차례인 표현 (오래 밀린 순) */
  dueIds: string[];
  /** Writing 출제 순서 (오늘 웹에서 이미 쓴 문장 제외, 다시 쓸 날이 된 문장 → 덜 나온 것 순) */
  quizIds: string[];
  /** 그중 다시 쓸 날이 된 문장 (지난번에 틀린 것) — quizIds 앞부분과 같다 */
  retryIds: string[];
  /** 오늘 읽음으로 표시한 글 */
  techIds: string[];
}

export interface LibraryPayload {
  vocab: VocabEntry[];
  writing: WritingEntry[];
  /** 듣기 문장 (등록순) */
  listening: ListeningEntry[];
}

export interface TechLesson {
  /** 읽음 표시에 쓰는 id (`lesson:<레슨 id>:<발송일>`) */
  id: string;
  title: string;
  track: string;
  sentDate: string;
  refs: string[];
}

export interface TechPayload {
  articles: TechArticle[];
  lesson?: TechLesson;
}

export interface AddOutcome {
  input: string;
  ok: boolean;
  /** 이미 있던 표현 */
  repeated?: boolean;
  /** "✏️ 철자 교정: a → b" 또는 Writing에서 고친 내용 */
  note?: string;
  error?: string;
  vocab?: VocabEntry;
  writing?: WritingEntry;
  listening?: ListeningEntry;
}

/** `POST /api/extract` 응답 — 캡처(이미지)에서 뽑은 줄. 저장하지 않는다: 등록 창에 넣어 확인한 뒤 `/api/add`로 보낸다. */
export interface ExtractPayload {
  lines: string[];
  /** 오늘 남은 횟수 */
  remaining: number;
}

/** `POST /api/review` 응답 */
export interface ReviewPayload {
  review: SentenceReview;
  /** 오늘 남은 AI 검수 횟수 */
  remaining: number;
  /** `record: true`로 Writing 문장을 판정했을 때 — 다시 쓰기 일정이 반영된 문장 */
  entry?: WritingEntry;
}

/** `POST /api/vocab/check` 응답 — 복습 중 직접 쓴 해석의 판정. 저장하지 않는다. */
export interface VocabCheckPayload {
  check: MeaningCheck;
  /** 오늘 남은 AI 검수 횟수 */
  remaining: number;
}

/** `GET /api/lang/<lang>` — 외국어 쓰기 연습 화면 한 벌. 바꾸는 요청도 응답의 `lang`에 이걸 돌려준다. */
export interface LangPayload {
  lang: Lang;
  /** 등록순 */
  entries: LangEntry[];
  /** 출제 순서 (오늘 이미 쓴 문장 제외): 다시 쓸 날이 된 것 → 안 써 본 것(내 문장 먼저) → 나머지 */
  quizIds: string[];
  /** 그중 다시 쓸 날이 된 문장 */
  retryIds: string[];
  /** 오늘 써 본 문장 수와 하루 목표 */
  doneToday: number;
  goal: number;
  /** 마지막으로 받은 문법 설명 */
  lesson?: LangLesson;
  /** 내 일상 소개 */
  about?: string;
  /** 오늘 문제를 더 만들 수 있는지 (하루 상한) */
  canGenerate: boolean;
}

export type { Lang, LangEntry, LangLesson, AddTarget, ListeningEntry };
export type { MeaningCheck, SentenceReview, TechArticle, Mission, MissionSettings, DaySummary, VocabEntry, WritingEntry };
