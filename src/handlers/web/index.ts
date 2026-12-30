import { getConfig, getWebPassword, type AppConfig } from '../../lib/config';
import { ENV } from '../../lib/constants';
import { getLearningProgress } from '../../lib/dynamo';
import { enrichWriting, reviewSentence, checkMeaning } from '../../lib/bedrock';
import { generateLangBatch, composeLangSentence, reviewLangSentence } from '../../lib/bedrock-lang';
import { extractLinesFromImage } from '../../lib/bedrock-vision';
import { captureExpression } from '../../lib/vocab-capture';
import {
  listVocab,
  listWriting,
  getEntry,
  updateEntry,
  trashEntry,
  createWriting,
  getDay,
  putDay,
  listDaysSince,
  getMeta,
  putMeta,
  listDeliveredSince,
  listLang,
  createLang,
  listListening,
  createListening,
  type VocabFields,
  type WritingFields,
} from '../../lib/study-store';
import {
  kstDate,
  addDays,
  parseVocabMessage,
  hasKoreanInstruction,
  normalizeVocabKey,
  detectKind,
  applyReview,
  pickDueEntries,
  sameMeaning,
  MAX_BOX,
  BOX_INTERVAL_DAYS,
  type ReviewResult,
} from '../../domain/vocab';
import { normalizeWritingKey, applyWritingEnrichment, applyQuizSent, pickQuizEntries, sameWritingAnswer, applyWritingResult, isWritingRetryDue } from '../../domain/writing';
import {
  buildMissions,
  summarize,
  computeStreak,
  lastDays,
  normalizeSettings,
  DEFAULT_SETTINGS,
  type DayRecord,
  type MissionSettings,
} from '../../domain/missions';
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  checkPassword,
  sessionKey,
  signSession,
  verifySession,
  parseCookies,
  sessionCookie,
  bearerToken,
  sessionExpiry,
  loginGate,
  nextLoginState,
  type LoginState,
} from '../../domain/web-auth';
import {
  GRAMMAR,
  LANG_SPEC,
  LANG_BATCH_SIZE,
  LANG_GENERATE_DAILY_CAP,
  LANG_ABOUT_MAX,
  LANG_KOREAN_MAX,
  isLang,
  langPartition,
  langMetaKey,
  topicForToday,
  generatedToday,
  pickLangEntries,
  isFreshOrDue,
  sessionSize,
  needsLangBatch,
  matchesLangEntry,
  koreanKey,
  hasHangul,
  type Lang,
  type LangEntry,
  type LangState,
} from '../../domain/lang';
import {
  LISTENING_MAX_LINES,
  LISTENING_TEXT_MAX,
  EXTRACT_DAILY_CAP,
  EXTRACT_MAX_BASE64,
  isAddTarget,
  isExtractMediaType,
  normalizeListeningKey,
  byListeningOrder,
  type ListeningEntry,
} from '../../domain/listening';
import { CURRICULUM } from '../../domain/curriculum';
import { findLesson } from '../../domain/learning';
import type { AddOutcome, ExtractPayload, LangPayload, LibraryPayload, ReviewPayload, TechPayload, TodayPayload, VocabCheckPayload } from '../../lib/web-types';
import type { VocabEntry, WritingEntry } from '../../lib/types';

/**
 * 웹 API Lambda — CloudFront `/api/*` 뒤의 Function URL.
 * - 인증: 비밀번호 1개(Secrets `web-password`) → 서명된 세션 쿠키. `/api/login` 말고는 전부 세션이 있어야 한다.
 *   앱(iOS)은 `client: "app"`으로 로그인해 같은 토큰을 본문으로 받고 `Authorization: Bearer`(또는 `x-hariesse-token`)로 보낸다.
 * - 단어장·Writing 문장의 원본은 학습 테이블(DynamoDB)이다. 여기서 읽고 여기에 쓴다 — Notion에는 쓰지 않는다
 *   (2026-12-14 전환. Telegram의 VocabFn·WritingFn·Feedback도 같은 테이블을 쓴다).
 * - 변경 요청(POST)은 `x-hariesse` 헤더가 있어야 한다 — 다른 사이트의 폼 전송으로는 붙일 수 없는 헤더(CSRF 방지).
 */

interface UrlEvent {
  requestContext?: { http?: { method: string } };
  rawPath?: string;
  headers?: Record<string, string | undefined>;
  cookies?: string[];
  body?: string;
  isBase64Encoded?: boolean;
  type?: string;
}

interface UrlResponse {
  statusCode: number;
  headers: Record<string, string>;
  cookies?: string[];
  body: string;
}

class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}

const json = (statusCode: number, body: unknown, cookies?: string[]): UrlResponse => ({
  statusCode,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  ...(cookies ? { cookies } : {}),
  body: JSON.stringify(body),
});

/** 한 번에 등록하는 줄 수 — 줄마다 Bedrock 1회라 응답 시간(60초) 안에 끝나게 */
const ADD_MAX_LINES = 5;
const FIELD_MAX = 1900;
const HISTORY_DAYS = 126;
/** AI 검수 답 길이·하루 횟수 상한 — 호출마다 Bedrock 1회 */
const REVIEW_MAX_CHARS = 600;
const REVIEW_DAILY_CAP = 150;
/** 단어 복습에서 직접 쓰는 해석 길이 */
const MEANING_MAX_CHARS = 300;

export const handler = async (event: UrlEvent = {}): Promise<UrlResponse> => {
  const cfg = await getConfig();
  const table = process.env[ENV.STUDY_TABLE];
  if (!table) throw new Error(`Missing required env var: ${ENV.STUDY_TABLE}`);

  // 예전엔 스케줄·수동 호출이 Notion → 사본 동기화였다. 이제 DB가 원본이라 동기화는 없다 (돌리면 DB를 옛 Notion 내용으로 덮는다).
  if (!event.requestContext?.http) {
    console.warn('web: HTTP가 아닌 호출은 무시한다 (Notion 동기화는 없어졌다)');
    return json(400, { error: 'HTTP 요청만 받아요' });
  }

  const method = event.requestContext.http.method;
  const path = (event.rawPath ?? '').replace(/\/+$/, '');
  try {
    const body = parseBody(event);
    const password = await getWebPassword();

    if (path === '/api/login' && method === 'POST') return await login(table, password, body);
    if (path === '/api/logout' && method === 'POST') return json(200, { ok: true }, [sessionCookie('', 0)]);

    const cookies = parseCookies([...(event.cookies ?? []), event.headers?.cookie ?? ''].join('; '));
    // 앱은 헤더 토큰, 웹은 쿠키 — 같은 서명 토큰이다
    const appToken = bearerToken(event.headers);
    if (!verifySession(sessionKey(password), appToken ?? cookies[SESSION_COOKIE], Date.now())) throw new HttpError(401, '로그인이 필요해요');
    if (method === 'POST' && !event.headers?.['x-hariesse']) throw new HttpError(403, '잘못된 요청이에요');

    // 외국어 쓰기 연습 — /api/lang/<lang>[/<동작>]. 위의 세션·CSRF 검증을 지난 뒤다.
    const langPath = /^\/api\/lang\/([a-z]{2})(?:\/([a-z]+))?$/.exec(path);
    if (langPath) {
      if (!isLang(langPath[1])) throw new HttpError(404, '아직 없는 언어예요');
      return json(200, await langRoute(cfg, table, method, langPath[1], langPath[2] ?? '', body));
    }

    const route = `${method} ${path}`;
    switch (route) {
      case 'POST /api/session/refresh':
        return issueSession(password, Date.now(), appToken !== undefined);
      case 'POST /api/review':
        return json(200, await review(cfg, table, body));
      case 'GET /api/today':
        return json(200, await today(cfg, table));
      case 'GET /api/library':
        return json(200, await library(table));
      case 'GET /api/tech':
        return json(200, await tech(cfg));
      case 'POST /api/vocab/review':
        return json(200, await reviewVocab(cfg, table, body));
      case 'POST /api/vocab/check':
        return json(200, await checkVocab(cfg, table, body));
      case 'POST /api/vocab/update':
        return json(200, await updateVocab(cfg, table, body));
      case 'POST /api/vocab/delete':
        return json(200, await deleteVocab(cfg, table, body));
      case 'POST /api/writing/attempt':
        return json(200, await attemptWriting(cfg, table, body));
      case 'POST /api/writing/update':
        return json(200, await updateWriting(cfg, table, body));
      case 'POST /api/add':
        return json(200, await add(cfg, table, body));
      case 'POST /api/extract':
        return json(200, await extract(cfg, table, body));
      case 'POST /api/listening/update':
        return json(200, await updateListening(cfg, table, body));
      case 'POST /api/checkin':
        return json(200, await checkin(cfg, table, body));
      case 'POST /api/settings':
        await putMeta(table, 'settings', normalizeSettings(body, await loadSettings(table)));
        return json(200, { today: await today(cfg, table) });
      default:
        throw new HttpError(404, '없는 주소예요');
    }
  } catch (err) {
    if (err instanceof HttpError) return json(err.status, { error: err.message, ...err.extra });
    console.error(`web ${method} ${path} 실패: ${(err as Error).stack ?? err}`);
    return json(500, { error: '처리하지 못했어요. 잠시 후 다시 해 주세요.' });
  }
};

type Body = Record<string, unknown>;

function parseBody(event: UrlEvent): Body {
  if (!event.body) return {};
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Body) : {};
  } catch {
    throw new HttpError(400, '요청 형식이 잘못됐어요');
  }
}

function pageIdOf(body: Body): string {
  const id = body.pageId;
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/i.test(id)) throw new HttpError(400, 'pageId가 필요해요');
  return id;
}

// ---------------------------------------------------------------- 로그인

async function login(table: string, password: string, body: Body): Promise<UrlResponse> {
  const now = Date.now();
  const state = await getMeta<LoginState>(table, 'login');
  const gate = loginGate(state, now);
  if (!gate.allowed) {
    throw new HttpError(429, `여러 번 틀려서 잠겼어요. ${Math.ceil(gate.retryAfterSec / 60)}분 뒤에 다시 해 주세요.`);
  }
  const ok = checkPassword(body.password, password);
  if (!ok || (state?.fails ?? 0) > 0) await putMeta(table, 'login', nextLoginState(state, ok, now));
  if (!ok) throw new HttpError(401, '비밀번호가 달라요');
  return issueSession(password, now, body.client === 'app');
}

/** 새 세션 토큰. 앱에는 본문으로(쿠키 없음 — 키체인에 둔다), 웹에는 HttpOnly 쿠키로만 준다(스크립트가 못 읽게). */
function issueSession(password: string, now: number, forApp: boolean): UrlResponse {
  const token = signSession(sessionKey(password), now);
  if (forApp) return json(200, { ok: true, token, expiresAt: sessionExpiry(token) });
  return json(200, { ok: true }, [sessionCookie(token, Math.floor(SESSION_TTL_MS / 1000))]);
}

// ---------------------------------------------------------------- 오늘의 미션

async function loadSettings(table: string): Promise<MissionSettings> {
  return normalizeSettings(await getMeta<MissionSettings>(table, 'settings'), DEFAULT_SETTINGS);
}

async function today(_cfg: AppConfig, table: string): Promise<TodayPayload> {
  const date = kstDate();
  const [vocab, writing, listening, day, settings, days] = await Promise.all([
    listVocab(table),
    listWriting(table),
    listListening(table),
    getDay(table, date),
    loadSettings(table),
    listDaysSince(table, '2000-01-01'),
  ]);

  const due = pickDueEntries(vocab, date, Number.MAX_SAFE_INTEGER);
  const attempted = new Set(day.writingIds);
  const quizAll = pickQuizEntries(writing, Number.MAX_SAFE_INTEGER, date);
  const missions = buildMissions(settings, day, {
    vocabDue: due.length,
    vocabReviewedToday: vocab.filter((e) => e.lastReviewed === date).length,
    addedToday: [...vocab, ...writing, ...listening].filter((e) => e.createdDate === date).length,
    writingAvailable: quizAll.length,
  });
  const summary = summarize(missions);

  // 연속 기록·달력이 읽을 수 있게 오늘 결과를 남긴다 (바뀌었을 때만)
  if (day.done !== summary.done || day.total !== summary.total || day.complete !== summary.complete) {
    await putDay(table, { ...day, ...summary });
  }

  const byDate = new Map(days.map((d) => [d.date, d]));
  byDate.set(date, { ...day, ...summary });
  const completeDates = [...byDate.values()].filter((d) => d.complete).map((d) => d.date);
  return {
    date,
    missions,
    summary,
    streak: computeStreak(completeDates, date),
    history: lastDays(date, HISTORY_DAYS).map((d) => {
      const rec = byDate.get(d);
      return { date: d, done: rec?.done ?? 0, total: rec?.total ?? 0, complete: Boolean(rec?.complete) };
    }),
    settings,
    book: day.book,
    dueIds: due.map((e) => e.pageId),
    quizIds: quizAll.filter((e) => !attempted.has(e.pageId)).map((e) => e.pageId),
    // 다시 쓸 날이 된 문장 (오늘 아직 안 쓴 것) — quizIds 맨 앞에 같은 순서로 있다
    retryIds: quizAll.filter((e) => !attempted.has(e.pageId) && isWritingRetryDue(e, date)).map((e) => e.pageId),
    techIds: day.techIds,
  };
}

async function library(table: string): Promise<LibraryPayload> {
  const [vocab, writing, listening] = await Promise.all([listVocab(table), listWriting(table), listListening(table)]);
  return { vocab, writing, listening: listening.sort(byListeningOrder) };
}

async function tech(cfg: AppConfig): Promise<TechPayload> {
  const since = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const [articles, progress] = await Promise.all([
    listDeliveredSince(cfg.articlesTable, ['dev-ai', 'cloud', 'design', 'travel'], since),
    getLearningProgress(cfg.profileTable),
  ]);
  const found = progress?.lastLessonId ? findLesson(CURRICULUM, progress.lastLessonId) : undefined;
  const sentDate = progress?.lastSentDate;
  // 이틀 넘은 레슨은 '오늘 읽을 것'에서 뺀다
  const lesson =
    found && sentDate && sentDate >= addDays(kstDate(), -1)
      ? {
          id: `lesson:${found.lesson.id}:${sentDate}`,
          title: found.lesson.title,
          track: `${found.track.emoji} ${found.track.name}`,
          sentDate,
          refs: found.lesson.refs,
        }
      : undefined;
  return { articles, lesson };
}

// ---------------------------------------------------------------- 단어장

/**
 * 복습 답. 복습할 차례인 표현이면 Telegram 버튼과 똑같이 Leitner 박스를 옮긴다.
 * 차례가 아닌 표현(자유 복습)은 '몰라요'만 반영한다 — '알아요'로 간격을 당겨 올리면 간격 반복이 무너진다.
 */
async function reviewVocab(cfg: AppConfig, table: string, body: Body) {
  const pageId = pageIdOf(body);
  const result = body.result;
  if (result !== 'know' && result !== 'forgot') throw new HttpError(400, 'result는 know 또는 forgot');
  const entry = await getEntry<VocabEntry>(table, 'VOCAB', pageId);
  if (!entry) throw new HttpError(404, '삭제된 표현이에요');
  const date = kstDate();
  const due = entry.status !== 'mastered' && entry.nextReview !== undefined && entry.nextReview <= date;
  if (!due && result === 'know') {
    return { entry, changed: false, ack: '연습으로만 봤어요 (복습 일정은 그대로)', today: await today(cfg, table) };
  }
  const r = applyReview(entry, result as ReviewResult, date);
  const merged = (r.changed ? await updateEntry<VocabEntry>(table, 'VOCAB', pageId, r.fields) : undefined) ?? { ...entry, ...r.fields };
  return { entry: merged, changed: r.changed, ack: r.ack, today: await today(cfg, table) };
}

/**
 * 복습 중 직접 쓴 해석이 맞는지. 판정만 한다 — 답도 판정도 저장하지 않고 복습 일정도 안 바꾼다(알아요/몰라요는 사용자가 누른다).
 * 카드의 뜻과 그대로 같으면 AI를 부르지 않는다. 그 밖에는 Bedrock 1회 — 영작 검수와 하루 상한(`REVIEW_DAILY_CAP`)을 같이 쓴다.
 */
async function checkVocab(cfg: AppConfig, table: string, body: Body): Promise<VocabCheckPayload> {
  const pageId = pageIdOf(body);
  const answer = optionalText(body.answer, MEANING_MAX_CHARS + 1);
  if (!answer) throw new HttpError(400, '해석을 써 주세요');
  if (answer.length > MEANING_MAX_CHARS) throw new HttpError(400, `해석은 ${MEANING_MAX_CHARS}자까지예요`);
  const entry = await getEntry<VocabEntry>(table, 'VOCAB', pageId);
  if (!entry) throw new HttpError(404, '삭제된 표현이에요');

  const date = kstDate();
  const used = (await getDay(table, date)).aiReviews ?? 0;
  if (sameMeaning(answer, entry.meaning)) return { check: { verdict: 'correct' }, remaining: Math.max(0, REVIEW_DAILY_CAP - used) };
  if (used >= REVIEW_DAILY_CAP) throw new HttpError(429, '오늘 AI 검수 횟수를 다 썼어요. 내일 다시 해 주세요.');

  const check = await checkMeaning(cfg.writingModelId, cfg.bedrockRegion, { text: entry.text, kind: entry.kind ?? detectKind(entry.text), meaning: entry.meaning, answer });
  // 검수하는 동안 다른 요청이 하루 기록을 바꿨을 수 있어 다시 읽고 센다
  const day = await getDay(table, date);
  await putDay(table, { ...day, aiReviews: (day.aiReviews ?? 0) + 1 });
  return { check, remaining: Math.max(0, REVIEW_DAILY_CAP - (day.aiReviews ?? 0) - 1) };
}

/** 문자열 칸: 빈 문자열이면 지운다(undefined). 본문에 없는 키는 건드리지 않는다. */
function pickText<K extends string>(src: Body, keys: readonly K[]): Partial<Record<K, string | undefined>> {
  const out: Partial<Record<K, string | undefined>> = {};
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
    const v = src[k];
    if (v !== null && typeof v !== 'string') throw new HttpError(400, `${k}는 글자여야 해요`);
    out[k] = v?.trim().slice(0, FIELD_MAX) || undefined;
  }
  return out;
}

async function updateVocab(cfg: AppConfig, table: string, body: Body) {
  const pageId = pageIdOf(body);
  const entry = await getEntry<VocabEntry>(table, 'VOCAB', pageId);
  if (!entry) throw new HttpError(404, '없는 표현이에요');
  const date = kstDate();
  const src = (body.fields && typeof body.fields === 'object' ? body.fields : {}) as Body;
  const fields: VocabFields = pickText(src, ['meaning', 'pos', 'pronunciation', 'example', 'synonyms', 'note'] as const);

  if (typeof src.text === 'string' && src.text.trim() && src.text.trim() !== entry.text) {
    const text = src.text.trim().slice(0, FIELD_MAX);
    const key = normalizeVocabKey(text);
    const clash = (await listVocab(table)).find((e) => e.key === key && e.pageId !== pageId);
    if (!key || clash) throw new HttpError(409, '같은 표현이 이미 있어요');
    Object.assign(fields, { text, key, kind: detectKind(text) });
  }
  if (Array.isArray(src.tags)) {
    fields.tags = [...new Set(src.tags.filter((t): t is string => typeof t === 'string').map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 10);
  }
  if (body.action === 'master') Object.assign(fields, { status: 'mastered', box: MAX_BOX, nextReview: undefined });
  else if (body.action === 'relearn') {
    Object.assign(fields, { status: 'learning', box: 1, nextReview: addDays(date, BOX_INTERVAL_DAYS[1]) });
  } else if (body.action !== undefined) throw new HttpError(400, '모르는 action');
  if (Object.keys(fields).length === 0) throw new HttpError(400, '바꿀 내용이 없어요');

  const merged = await updateEntry<VocabEntry>(table, 'VOCAB', pageId, fields);
  if (!merged) throw new HttpError(404, '없는 표현이에요');
  return { entry: merged, today: await today(cfg, table) };
}

async function deleteVocab(cfg: AppConfig, table: string, body: Body) {
  const pageId = pageIdOf(body);
  // 바로 지우지 않고 TRASH 파티션으로 옮긴다 (운영에서 되살릴 수 있다)
  await trashEntry(table, 'VOCAB', pageId);
  return { ok: true, today: await today(cfg, table) };
}

// ---------------------------------------------------------------- Writing

/**
 * 영작 1회. 정답 문장과 같으면(대소문자·문장부호·띄어쓰기만 다른 것 포함) 맞음, 빈 답(모르겠어요)은 틀림으로 다시 쓰기 일정에 반영한다.
 * 그 밖의 답은 여기서 판정하지 않는다 — 웹이 이어서 `/review`(record)로 AI 판정을 받아 그쪽에서 반영한다.
 * 같은 문장을 같은 날 다시 써도(다시 쓰기) 출제 횟수는 한 번만 센다.
 */
async function attemptWriting(cfg: AppConfig, table: string, body: Body) {
  const pageId = pageIdOf(body);
  const entry = await getEntry<WritingEntry>(table, 'WRITING', pageId);
  if (!entry) throw new HttpError(404, '없는 문장이에요');
  const answer = typeof body.answer === 'string' ? body.answer : '';
  const date = kstDate();
  const match = sameWritingAnswer(answer, entry.text);
  // 출제 기록은 Telegram 출제와 같은 칸을 쓴다 — 웹에서 써 본 문장은 Telegram에서도 뒤로 밀린다
  const sent = entry.lastQuizzed === date ? {} : applyQuizSent(entry, date);
  const result = match || answer.trim() === '' ? applyWritingResult(entry, match, date) : undefined;
  const fields = { ...sent, ...result };
  const merged = Object.keys(fields).length
    ? (await updateEntry<WritingEntry>(table, 'WRITING', pageId, fields)) ?? { ...entry, ...fields }
    : entry;

  const day = await getDay(table, date);
  if (!day.writingIds.includes(pageId)) await putDay(table, { ...day, writingIds: [...day.writingIds, pageId] });
  return { entry: merged, match, today: await today(cfg, table) };
}

async function updateWriting(cfg: AppConfig, table: string, body: Body) {
  const pageId = pageIdOf(body);
  const entry = await getEntry<WritingEntry>(table, 'WRITING', pageId);
  if (!entry) throw new HttpError(404, '없는 문장이에요');
  const src = (body.fields && typeof body.fields === 'object' ? body.fields : {}) as Body;
  const fields: WritingFields = pickText(src, ['korean', 'note', 'source'] as const);
  if (typeof src.text === 'string' && src.text.trim() && src.text.trim() !== entry.text) {
    const text = src.text.trim().slice(0, FIELD_MAX);
    Object.assign(fields, { text, key: normalizeWritingKey(text) });
  }
  if (body.action === 'exclude') fields.status = 'excluded';
  else if (body.action === 'include') fields.status = 'active';
  else if (body.action !== undefined) throw new HttpError(400, '모르는 action');
  if (Object.keys(fields).length === 0) throw new HttpError(400, '바꿀 내용이 없어요');

  const merged = await updateEntry<WritingEntry>(table, 'WRITING', pageId, fields);
  if (!merged) throw new HttpError(404, '없는 문장이에요');
  return { entry: merged, today: await today(cfg, table) };
}

// ---------------------------------------------------------------- AI 검수 (영작 · 말하기 · 새 문장 쓰기)

function optionalText(v: unknown, max: number): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
}

/**
 * 사용자가 직접 만든 영어 문장을 Bedrock이 판정한다. 답은 저장하지 않는다 — 판정만.
 * `pageId`(Writing 문장)를 주면 그 문장의 한국어·영어를 의도/참고로 쓴다. `spoken`이면 음성 인식 결과로 본다.
 * `record: true`와 `pageId`를 같이 주면 판정(correct = 맞음, minor·wrong = 틀림)을 그 문장의 다시 쓰기 일정에 반영하고
 * 바뀐 문장을 `entry`로 돌려준다 — 그날의 첫 판정만 반영된다(applyWritingResult).
 */
async function review(cfg: AppConfig, table: string, body: Body): Promise<ReviewPayload> {
  const answer = optionalText(body.answer, REVIEW_MAX_CHARS + 1);
  if (!answer || !/[A-Za-z]/.test(answer)) throw new HttpError(400, '영어로 쓴 답이 필요해요');
  if (answer.length > REVIEW_MAX_CHARS) throw new HttpError(400, `답은 ${REVIEW_MAX_CHARS}자까지예요`);

  let korean = optionalText(body.korean, REVIEW_MAX_CHARS);
  let reference: string | undefined;
  let entry: WritingEntry | undefined;
  if (body.pageId !== undefined) {
    entry = await getEntry<WritingEntry>(table, 'WRITING', pageIdOf(body));
    if (!entry) throw new HttpError(404, '없는 문장이에요');
    korean = korean ?? entry.korean;
    reference = entry.text;
  }

  const date = kstDate();
  const used = (await getDay(table, date)).aiReviews ?? 0;
  if (used >= REVIEW_DAILY_CAP) throw new HttpError(429, '오늘 AI 검수 횟수를 다 썼어요. 내일 다시 해 주세요.');

  const result = await reviewSentence(cfg.writingModelId, cfg.bedrockRegion, { answer, korean, reference, spoken: body.spoken === true });
  // 검수하는 동안 다른 요청이 하루 기록을 바꿨을 수 있어 다시 읽고 센다
  const day = await getDay(table, date);
  await putDay(table, { ...day, aiReviews: (day.aiReviews ?? 0) + 1 });
  const remaining = Math.max(0, REVIEW_DAILY_CAP - (day.aiReviews ?? 0) - 1);
  if (body.record === true && entry) {
    const fields = applyWritingResult(entry, result.verdict === 'correct', date);
    const updated = fields ? (await updateEntry<WritingEntry>(table, 'WRITING', entry.pageId, fields)) ?? { ...entry, ...fields } : entry;
    return { review: result, remaining, entry: updated };
  }
  return { review: result, remaining };
}

// ---------------------------------------------------------------- 외국어 쓰기 연습 (프랑스어)

/** 하루에 등록할 수 있는 "하고 싶은 말" 수 — 등록마다 Bedrock 1회 */
const LANG_ADD_DAILY_CAP = 20;
/** 문제를 만들 때 겹치지 않게 알려 주는 최근 문제 수 */
const LANG_RECENT = 40;

function langGoal(settings: MissionSettings, lang: Lang): number {
  switch (lang) {
    case 'fr':
      return settings.frenchGoal;
    case 'zh':
      return settings.chineseGoal;
  }
}

async function langRoute(cfg: AppConfig, table: string, method: string, lang: Lang, action: string, body: Body): Promise<unknown> {
  switch (`${method} ${action}`) {
    case 'GET ':
      return langPayload(table, lang);
    case 'POST prepare':
      return prepareLang(cfg, table, lang);
    case 'POST attempt':
      return attemptLang(cfg, table, lang, body);
    case 'POST review':
      return reviewLang(cfg, table, lang, body);
    case 'POST add':
      return addLang(cfg, table, lang, body);
    case 'POST profile':
      return profileLang(table, lang, body);
    case 'POST update':
      return updateLang(table, lang, body);
    default:
      throw new HttpError(404, '없는 주소예요');
  }
}

async function langPayload(table: string, lang: Lang): Promise<LangPayload> {
  const date = kstDate();
  const [entries, day, state, settings] = await Promise.all([
    listLang(table, lang),
    getDay(table, date),
    getMeta<LangState>(table, langMetaKey(lang)),
    loadSettings(table),
  ]);
  const attempted = new Set(day.langIds?.[lang] ?? []);
  const queue = pickLangEntries(entries, date).filter((e) => !attempted.has(e.pageId));
  return {
    lang,
    entries,
    quizIds: queue.map((e) => e.pageId),
    retryIds: queue.filter((e) => isWritingRetryDue(e, date)).map((e) => e.pageId),
    doneToday: attempted.size,
    goal: langGoal(settings, lang),
    lesson: state?.lesson?.explain ? state.lesson : undefined,
    about: state?.about,
    canGenerate: generatedToday(state ?? {}, date) < LANG_GENERATE_DAILY_CAP,
  };
}

/**
 * 연습을 시작하기 전에 부른다. 바로 낼 문장(다시 쓸 날이 된 것 + 안 써 본 것)이 이번 분량보다 적으면 문제 한 묶음을 만든다 —
 * 그날의 문법 주제 1개 + 일상 소개에 맞춘 문장·대화. 하루 `LANG_GENERATE_DAILY_CAP`번까지(만들 때마다 Bedrock 1회).
 * 만들지 못해도 풀 문장이 남아 있으면 그걸로 연습한다.
 */
async function prepareLang(cfg: AppConfig, table: string, lang: Lang) {
  const date = kstDate();
  const [entries, day, state, settings] = await Promise.all([
    listLang(table, lang),
    getDay(table, date),
    getMeta<LangState>(table, langMetaKey(lang)).then((s) => s ?? {}),
    loadSettings(table),
  ]);
  const attempted = new Set(day.langIds?.[lang] ?? []);
  const ready = entries.filter((e) => !attempted.has(e.pageId) && isFreshOrDue(e, date)).length;
  const size = sessionSize(langGoal(settings, lang) || LANG_BATCH_SIZE, attempted.size);

  let failed = false;
  if (needsLangBatch(ready, size, generatedToday(state, date))) {
    try {
      await generateLang(cfg, table, lang, entries, state, date);
    } catch (err) {
      failed = true;
      console.error(`lang ${lang} 문제 만들기 실패: ${(err as Error).stack ?? err}`);
    }
  }
  const payload = await langPayload(table, lang);
  if (payload.quizIds.length === 0) {
    throw failed
      ? new HttpError(502, '문제를 만들지 못했어요. 잠시 후 다시 해 주세요.')
      : new HttpError(409, '오늘 낼 문제를 다 풀었어요. 하고 싶은 말을 직접 등록해 보세요.');
  }
  return { lang: payload, size };
}

async function generateLang(cfg: AppConfig, table: string, lang: Lang, entries: LangEntry[], state: LangState, date: string): Promise<void> {
  const { topic, index, round, isNew } = topicForToday(state, GRAMMAR[lang], date);
  const batch = await generateLangBatch(cfg.writingModelId, cfg.bedrockRegion, {
    lang,
    topic,
    round,
    about: state.about,
    recent: entries.slice(-LANG_RECENT).map((e) => e.korean ?? '').filter(Boolean),
    count: LANG_BATCH_SIZE,
    withLesson: isNew || !state.lesson?.explain,
  });
  const known = new Set(entries.map((e) => koreanKey(e.korean ?? '')));
  for (const item of batch.items) {
    const key = koreanKey(item.korean);
    if (known.has(key)) continue;
    known.add(key);
    await createLang(
      table,
      lang,
      {
        text: item.answer,
        korean: item.korean,
        note: item.note,
        context: item.context,
        contextKo: item.contextKo,
        reading: item.reading,
        contextReading: item.contextReading,
        grammar: topic.id,
        origin: 'ai',
        source: topic.title,
      },
      date
    );
  }
  // 문제를 만드는 동안 일상 소개가 바뀌었을 수 있어 다시 읽고 진도만 고친다
  const latest = (await getMeta<LangState>(table, langMetaKey(lang))) ?? {};
  const kept = isNew ? undefined : state.lesson;
  await putMeta(table, langMetaKey(lang), {
    ...latest,
    topicIndex: index,
    lesson: {
      date,
      topicId: topic.id,
      title: topic.title,
      explain: batch.lesson?.explain ?? kept?.explain ?? '',
      examples: batch.lesson?.examples ?? kept?.examples ?? [],
    },
    generated: { date, count: generatedToday(latest, date) + 1 },
  });
}

async function getLangEntry(table: string, lang: Lang, body: Body): Promise<LangEntry> {
  const entry = await getEntry<LangEntry>(table, langPartition(lang), pageIdOf(body));
  if (!entry) throw new HttpError(404, '없는 문장이에요');
  return entry;
}

/** 쓰기 1회 — Writing 영작(`attemptWriting`)과 같은 규칙. 모범 문장과 같으면(악센트·문장부호 차이, 중국어는 병음으로 쓴 것 포함) 맞음, 빈 답은 틀림. */
async function attemptLang(cfg: AppConfig, table: string, lang: Lang, body: Body) {
  const entry = await getLangEntry(table, lang, body);
  const answer = typeof body.answer === 'string' ? body.answer : '';
  const date = kstDate();
  const match = matchesLangEntry(answer, entry);
  const sent = entry.lastQuizzed === date ? {} : applyQuizSent(entry, date);
  const result = match || answer.trim() === '' ? applyWritingResult(entry, match, date) : undefined;
  const fields = { ...sent, ...result };
  const merged = Object.keys(fields).length
    ? (await updateEntry<LangEntry>(table, langPartition(lang), entry.pageId, fields)) ?? { ...entry, ...fields }
    : entry;

  const day = await getDay(table, date);
  const ids = day.langIds?.[lang] ?? [];
  if (!ids.includes(entry.pageId)) await putDay(table, { ...day, langIds: { ...day.langIds, [lang]: [...ids, entry.pageId] } });
  return { entry: merged, match, lang: await langPayload(table, lang), today: await today(cfg, table) };
}

/** AI 검수 — 영어 `/api/review`와 하루 상한(`REVIEW_DAILY_CAP`)을 같이 쓴다. 판정은 그 문장의 다시 쓰기 일정에 반영한다(그날 첫 판정만). */
async function reviewLang(cfg: AppConfig, table: string, lang: Lang, body: Body): Promise<ReviewPayload> {
  const answer = optionalText(body.answer, REVIEW_MAX_CHARS + 1);
  if (!answer || !/\p{L}/u.test(answer)) throw new HttpError(400, `${LANG_SPEC[lang].name}로 쓴 답이 필요해요`);
  if (answer.length > REVIEW_MAX_CHARS) throw new HttpError(400, `답은 ${REVIEW_MAX_CHARS}자까지예요`);
  const entry = await getLangEntry(table, lang, body);

  const date = kstDate();
  const used = (await getDay(table, date)).aiReviews ?? 0;
  if (used >= REVIEW_DAILY_CAP) throw new HttpError(429, '오늘 AI 검수 횟수를 다 썼어요. 내일 다시 해 주세요.');

  const result = await reviewLangSentence(cfg.writingModelId, cfg.bedrockRegion, {
    lang,
    answer,
    korean: entry.korean,
    reference: entry.text,
    referenceReading: entry.reading,
    context: entry.context,
  });
  const day = await getDay(table, date);
  await putDay(table, { ...day, aiReviews: (day.aiReviews ?? 0) + 1 });
  const remaining = Math.max(0, REVIEW_DAILY_CAP - (day.aiReviews ?? 0) - 1);
  const fields = applyWritingResult(entry, result.verdict === 'correct', date);
  const updated = fields ? (await updateEntry<LangEntry>(table, langPartition(lang), entry.pageId, fields)) ?? { ...entry, ...fields } : entry;
  return { review: result, remaining, entry: updated };
}

/** "하고 싶은 말"(한국어) 등록 — AI가 모범 문장을 붙여 문제로 넣는다. 다음 연습에서 먼저 나온다. */
async function addLang(cfg: AppConfig, table: string, lang: Lang, body: Body) {
  const korean = optionalText(body.korean, LANG_KOREAN_MAX + 1)?.replace(/\s+/g, ' ');
  if (!korean || !hasHangul(korean)) throw new HttpError(400, '하고 싶은 말을 한국어로 적어 주세요');
  if (korean.length > LANG_KOREAN_MAX) throw new HttpError(400, `${LANG_KOREAN_MAX}자까지 적을 수 있어요`);
  const date = kstDate();
  const entries = await listLang(table, lang);
  const same = entries.find((e) => koreanKey(e.korean ?? '') === koreanKey(korean));
  if (same) return { entry: same, repeated: true, lang: await langPayload(table, lang) };
  if (entries.filter((e) => e.origin === 'mine' && e.createdDate === date).length >= LANG_ADD_DAILY_CAP) {
    throw new HttpError(429, `하루에 ${LANG_ADD_DAILY_CAP}문장까지 등록할 수 있어요`);
  }
  const made = await composeLangSentence(cfg.writingModelId, cfg.bedrockRegion, lang, korean);
  const entry = await createLang(table, lang, { text: made.answer, korean, note: made.note, reading: made.reading, origin: 'mine', source: '내 문장' }, date);
  return { entry, repeated: false, lang: await langPayload(table, lang) };
}

async function profileLang(table: string, lang: Lang, body: Body) {
  if (body.about !== undefined && typeof body.about !== 'string') throw new HttpError(400, 'about은 글자여야 해요');
  const state = (await getMeta<LangState>(table, langMetaKey(lang))) ?? {};
  await putMeta(table, langMetaKey(lang), { ...state, about: optionalText(body.about, LANG_ABOUT_MAX) });
  return { lang: await langPayload(table, lang) };
}

async function updateLang(table: string, lang: Lang, body: Body) {
  const entry = await getLangEntry(table, lang, body);
  if (body.action === 'delete') await trashEntry(table, langPartition(lang), entry.pageId);
  else if (body.action === 'exclude' || body.action === 'include') {
    await updateEntry<LangEntry>(table, langPartition(lang), entry.pageId, { status: body.action === 'exclude' ? 'excluded' : 'active' });
  } else throw new HttpError(400, '모르는 action');
  return { lang: await langPayload(table, lang) };
}

// ---------------------------------------------------------------- 등록

async function add(cfg: AppConfig, table: string, body: Body) {
  const text = typeof body.text === 'string' ? body.text : '';
  const target = isAddTarget(body.target) ? body.target : 'vocab';
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) throw new HttpError(400, '등록할 내용을 적어 주세요');
  if (target === 'listening') return addListening(cfg, table, lines);
  if (lines.length > ADD_MAX_LINES) throw new HttpError(400, `한 번에 ${ADD_MAX_LINES}줄까지 등록할 수 있어요`);
  const date = kstDate();
  const outcomes: AddOutcome[] = [];
  const known = target === 'writing' ? await listWriting(table) : [];
  const source = typeof body.source === 'string' && body.source.trim() ? body.source.trim().slice(0, 90) : 'Web';

  for (const line of lines) {
    try {
      // 영어 학습 자료만 받는다. 한국어 뜻은 `표현 :: 뜻` 형식으로만 (Telegram과 같은 규칙).
      if (hasKoreanInstruction(line)) {
        outcomes.push({ input: line, ok: false, error: '영어만 적어 주세요. 뜻을 같이 적으려면 "표현 :: 뜻"' });
        continue;
      }
      if (target === 'vocab') {
        const [input] = parseVocabMessage(line);
        if (!input) continue;
        const out = await captureExpression({ modelId: cfg.bedrockModelId, region: cfg.bedrockRegion, table }, input, date, 'web');
        outcomes.push({ input: line, ok: true, repeated: out.repeated, note: out.spelling, vocab: out.entry });
      } else {
        const entry = await addWriting(cfg, table, line, source, date, known);
        if (!entry) {
          outcomes.push({ input: line, ok: true, repeated: true });
          continue;
        }
        known.push(entry);
        outcomes.push({ input: line, ok: true, note: entry.text !== line ? `✏️ ${entry.text}` : undefined, writing: entry });
      }
    } catch (err) {
      console.error(`web add 실패 "${line}": ${(err as Error).message}`);
      outcomes.push({ input: line, ok: false, error: '저장하지 못했어요' });
    }
  }
  return { outcomes, today: await today(cfg, table) };
}

/** Writing 문장 1건 저장. 이미 있는 문장이면 undefined. 채우기에 실패하면 '새로 추가'로 두고 매일 04:00 KST WritingFn이 다시 채운다. */
async function addWriting(
  cfg: AppConfig,
  table: string,
  text: string,
  source: string,
  date: string,
  known: WritingEntry[]
): Promise<WritingEntry | undefined> {
  const isKnown = (key: string) => known.some((e) => (e.key ?? normalizeWritingKey(e.text)) === key);
  if (isKnown(normalizeWritingKey(text))) return undefined;

  let fields: WritingFields & { text: string } = { text, key: normalizeWritingKey(text), status: 'new', quizCount: 0, source };
  try {
    const e = await enrichWriting(cfg.writingModelId, cfg.bedrockRegion, text);
    const update = applyWritingEnrichment({ text, quizCount: 0 }, e);
    if (update.text && isKnown(update.key!)) return undefined; // 고친 문장이 이미 있다
    fields = { ...fields, ...update, text: update.text ?? text };
  } catch (err) {
    console.warn(`writing enrich 실패 "${text}": ${(err as Error).message}`);
  }
  return createWriting(table, fields, date);
}

// ---------------------------------------------------------------- 듣기 · 캡처에서 가져오기

/**
 * 듣기 문장 등록. 글만 저장한다 — 읽어 주는 건 기기(브라우저 음성 합성)라 줄마다 AI를 부르지 않는다. 그래서 한 번에 더 많이 받는다.
 */
async function addListening(cfg: AppConfig, table: string, lines: string[]) {
  if (lines.length > LISTENING_MAX_LINES) throw new HttpError(400, `한 번에 ${LISTENING_MAX_LINES}줄까지 등록할 수 있어요`);
  const date = kstDate();
  const known = await listListening(table);
  const keys = new Map(known.map((e) => [e.key ?? normalizeListeningKey(e.text), e]));
  const outcomes: AddOutcome[] = [];
  const seqBase = Date.now() * 100;
  for (const [i, line] of lines.entries()) {
    try {
      if (hasKoreanInstruction(line) || !/[A-Za-z]/.test(line)) {
        outcomes.push({ input: line, ok: false, error: '읽어 줄 영어 문장만 적어 주세요' });
        continue;
      }
      if (line.length > LISTENING_TEXT_MAX) {
        outcomes.push({ input: line, ok: false, error: `한 줄은 ${LISTENING_TEXT_MAX}자까지예요` });
        continue;
      }
      const key = normalizeListeningKey(line);
      const same = keys.get(key);
      if (same) {
        outcomes.push({ input: line, ok: true, repeated: true, listening: same });
        continue;
      }
      const entry = await createListening(table, { text: line, key, source: 'Web', seq: seqBase + i }, date);
      keys.set(key, entry);
      outcomes.push({ input: line, ok: true, listening: entry });
    } catch (err) {
      console.error(`web add(listening) 실패 "${line}": ${(err as Error).message}`);
      outcomes.push({ input: line, ok: false, error: '저장하지 못했어요' });
    }
  }
  return { outcomes, today: await today(cfg, table) };
}

async function updateListening(cfg: AppConfig, table: string, body: Body) {
  const pageId = pageIdOf(body);
  const entry = await getEntry<ListeningEntry>(table, 'LISTENING', pageId);
  if (!entry) throw new HttpError(404, '없는 문장이에요');
  if (body.action === 'delete') {
    await trashEntry(table, 'LISTENING', pageId);
    return { ok: true, today: await today(cfg, table) };
  }
  if (body.action !== undefined) throw new HttpError(400, '모르는 action');
  const text = optionalText(body.text, LISTENING_TEXT_MAX + 1)?.replace(/\s+/g, ' ');
  if (!text || !/[A-Za-z]/.test(text) || hasKoreanInstruction(text)) throw new HttpError(400, '읽어 줄 영어 문장을 적어 주세요');
  if (text.length > LISTENING_TEXT_MAX) throw new HttpError(400, `한 줄은 ${LISTENING_TEXT_MAX}자까지예요`);
  const key = normalizeListeningKey(text);
  if ((await listListening(table)).some((e) => e.pageId !== pageId && (e.key ?? normalizeListeningKey(e.text)) === key)) {
    throw new HttpError(409, '같은 문장이 이미 있어요');
  }
  const merged = await updateEntry<ListeningEntry>(table, 'LISTENING', pageId, { text, key });
  if (!merged) throw new HttpError(404, '없는 문장이에요');
  return { entry: merged, today: await today(cfg, table) };
}

/**
 * 캡처(이미지)에서 등록할 영어를 뽑는다. 저장하지 않는다 — 줄 목록만 돌려주고, 웹·앱이 등록 창에 넣어 사용자가 확인한 뒤 `/api/add`로 보낸다.
 * 이미지도 어디에 남기지 않는다(로그에도 찍지 않는다). 하루 `EXTRACT_DAILY_CAP`번까지 — 호출마다 Bedrock 1회.
 */
async function extract(cfg: AppConfig, table: string, body: Body): Promise<ExtractPayload> {
  const target = isAddTarget(body.target) ? body.target : 'vocab';
  if (!isExtractMediaType(body.mediaType)) throw new HttpError(400, 'JPEG·PNG·WebP·GIF 이미지만 받아요');
  const data = typeof body.image === 'string' ? body.image : '';
  if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new HttpError(400, '이미지가 필요해요');
  if (data.length > EXTRACT_MAX_BASE64) throw new HttpError(413, '이미지가 너무 커요');

  const date = kstDate();
  const used = (await getDay(table, date)).extracts ?? 0;
  if (used >= EXTRACT_DAILY_CAP) throw new HttpError(429, '오늘 캡처 가져오기 횟수를 다 썼어요. 내일 다시 해 주세요.');

  let lines: string[];
  try {
    lines = await extractLinesFromImage(cfg.writingModelId, cfg.bedrockRegion, { data, mediaType: body.mediaType, target });
  } catch (err) {
    console.error(`web extract 실패: ${(err as Error).message}`);
    throw new HttpError(502, '캡처를 읽지 못했어요. 잠시 후 다시 해 주세요.');
  } finally {
    // 실패해도 Bedrock은 불렀다 — 읽는 동안 다른 요청이 하루 기록을 바꿨을 수 있어 다시 읽고 센다
    const day = await getDay(table, date);
    await putDay(table, { ...day, extracts: (day.extracts ?? 0) + 1 });
  }
  return { lines, remaining: Math.max(0, EXTRACT_DAILY_CAP - used - 1) };
}

// ---------------------------------------------------------------- 체크인 (기술 글 · 독서)

async function checkin(cfg: AppConfig, table: string, body: Body) {
  const date = kstDate();
  const day: DayRecord = await getDay(table, date);
  const done = body.done !== false;
  if (body.kind === 'book') {
    const memo = typeof body.memo === 'string' && body.memo.trim() ? body.memo.trim().slice(0, 300) : undefined;
    await putDay(table, { ...day, book: { done, memo } });
  } else if (body.kind === 'tech') {
    const id = typeof body.id === 'string' ? body.id.slice(0, 120) : '';
    if (!id) throw new HttpError(400, 'id가 필요해요');
    const rest = day.techIds.filter((x) => x !== id);
    await putDay(table, { ...day, techIds: done ? [...rest, id] : rest });
  } else {
    throw new HttpError(400, '모르는 kind');
  }
  return { today: await today(cfg, table) };
}
