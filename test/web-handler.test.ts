/**
 * WebFn 핸들러 — 인증·CSRF·라우팅과 미션 계산이 실제로 이어지는지. AWS(학습 테이블)·Bedrock은 전부 가짜.
 */
import type { VocabEntry, WritingEntry } from '../src/lib/types';
import type { LangEntry } from '../src/domain/lang';
import type { ListeningEntry } from '../src/domain/listening';
import type { DayRecord } from '../src/domain/missions';
import { kstDate, addDays } from '../src/domain/vocab';

import { randomBytes } from 'crypto';

// 실행할 때 만든다 (리터럴로 두면 시크릿 스캐너가 비밀번호로 오인한다)
const PASSWORD = randomBytes(12).toString('hex');
const TODAY = kstDate();
const id = (n: number) => String(n).padStart(32, '0');

const db = {
  vocab: [] as VocabEntry[],
  writing: [] as WritingEntry[],
  fr: [] as LangEntry[],
  listening: [] as ListeningEntry[],
  zh: [] as LangEntry[],
  days: new Map<string, DayRecord>(),
  meta: new Map<string, unknown>(),
};
const store = { updates: [] as { kind: string; pageId: string; fields: unknown }[], trashed: [] as string[] };

jest.mock('../src/lib/config', () => ({
  getConfig: async () => ({
    articlesTable: 'articles',
    profileTable: 'profile',
    bedrockModelId: 'm',
    bedrockRegion: 'r',
    vocabNotionDatabaseId: 'vdb',
    writingNotionDatabaseId: 'wdb',
    writingModelId: 'wm',
  }),
  getWebPassword: async () => PASSWORD,
}));
jest.mock('../src/lib/dynamo', () => ({ getLearningProgress: async () => undefined }));
const reviewCalls: unknown[] = [];
const ai = { verdict: 'minor' };
const meaningCalls: unknown[] = [];
jest.mock('../src/lib/bedrock', () => ({
  checkMeaning: async (_m: string, _r: string, input: unknown) => {
    meaningCalls.push(input);
    return { verdict: 'partial', comment: '뉘앙스가 달라요' };
  },
  enrichWriting: async () => ({ korean: '나는 간다.', corrected: 'I go.', note: '대문자' }),
  reviewSentence: async (_m: string, _r: string, input: { answer: string }) => {
    reviewCalls.push(input);
    return { verdict: ai.verdict, corrected: 'I go.', korean: '나는 간다.', fixes: [{ from: 'goes', to: 'go', why: '1인칭' }] };
  },
}));
const langCalls = { batch: [] as { topic: { id: string }; withLesson: boolean; about?: string; recent: string[] }[], fail: false };
jest.mock('../src/lib/bedrock-lang', () => ({
  generateLangBatch: async (_m: string, _r: string, input: { topic: { id: string }; withLesson: boolean; recent: string[]; count: number }) => {
    if (langCalls.fail) throw new Error('bedrock down');
    langCalls.batch.push(input);
    const n = langCalls.batch.length;
    return {
      ...(input.withLesson ? { lesson: { explain: '설명', examples: [{ text: 'Je suis là.', ko: '나 여기 있어.' }] } } : {}),
      items: Array.from({ length: input.count }, (_, i) => ({
        korean: `문제 ${n}-${i}`,
        answer: `Réponse ${n}-${i}.`,
        note: '메모',
        ...(i === 4 ? { context: 'Ça va ?', contextKo: '잘 지내?' } : {}),
      })),
    };
  },
  composeLangSentence: async () => ({ answer: 'Je bois un café.', note: 'boire' }),
  reviewLangSentence: async (_m: string, _r: string, input: { answer: string }) => {
    reviewCalls.push(input);
    return { verdict: ai.verdict, corrected: 'Je suis là.', korean: '나 여기 있어.', fixes: [] };
  },
}));
const vision = { calls: [] as { data: string; mediaType: string; target: string }[], fail: false };
jest.mock('../src/lib/bedrock-vision', () => ({
  extractLinesFromImage: async (_m: string, _r: string, input: { data: string; mediaType: string; target: string }) => {
    vision.calls.push(input);
    if (vision.fail) throw new Error('bedrock down');
    return ['First sentence.', 'Second sentence.'];
  },
}));
jest.mock('../src/lib/vocab-capture', () => ({
  captureExpression: async (_d: unknown, input: { text: string }, today: string) => {
    const entry = { pageId: 'f'.repeat(32), text: input.text, meaning: '뜻', tags: [], box: 0, missCount: 0, createdDate: today, status: 'learning' as const };
    db.vocab.push(entry);
    return { entry, repeated: false };
  },
}));
jest.mock('../src/lib/study-store', () => {
  const listOf = (kind: string): { pageId: string }[] =>
    kind === 'VOCAB' ? db.vocab : kind === 'LANG#fr' ? db.fr : kind === 'LANG#zh' ? db.zh : kind === 'LISTENING' ? db.listening : db.writing;
  return {
    listVocab: async () => [...db.vocab],
    listWriting: async () => [...db.writing],
    getEntry: async (_t: string, kind: string, pageId: string) => listOf(kind).find((e) => e.pageId === pageId),
    updateEntry: async (_t: string, kind: string, pageId: string, fields: Record<string, unknown>) => {
      const list = listOf(kind);
      const i = list.findIndex((e) => e.pageId === pageId);
      if (i === -1) return undefined;
      store.updates.push({ kind, pageId, fields });
      list[i] = { ...list[i], ...fields };
      return list[i];
    },
    listListening: async () => [...db.listening],
    createListening: async (_t: string, fields: Omit<ListeningEntry, 'pageId' | 'createdDate'>, today: string) => {
      const entry: ListeningEntry = { ...fields, pageId: (0xa000 + db.listening.length).toString(16).padStart(32, '0'), createdDate: today };
      db.listening.push(entry);
      return entry;
    },
    listLang: async (_t: string, lang: 'fr' | 'zh') => [...db[lang]],
    createLang: async (_t: string, lang: 'fr' | 'zh', fields: Partial<LangEntry> & { text: string; origin: 'ai' | 'mine' }, today: string) => {
      const entry: LangEntry = { quizCount: 0, status: 'active', ...fields, lang, pageId: (0xf000 + db[lang].length).toString(16).padStart(32, '0'), createdDate: today };
      db[lang].push(entry);
      return entry;
    },
    trashEntry: async (_t: string, _k: string, pageId: string) => {
      store.trashed.push(pageId);
      db.vocab = db.vocab.filter((e) => e.pageId !== pageId);
      db.fr = db.fr.filter((e) => e.pageId !== pageId);
      db.listening = db.listening.filter((e) => e.pageId !== pageId);
      return true;
    },
    createWriting: async (_t: string, fields: Partial<WritingEntry> & { text: string }, today: string) => {
      const entry: WritingEntry = { quizCount: 0, ...fields, pageId: 'e'.repeat(32), createdDate: today };
      db.writing.push(entry);
      return entry;
    },
    getDay: async (_t: string, date: string) => db.days.get(date) ?? { date, writingIds: [], techIds: [] },
    putDay: async (_t: string, day: DayRecord) => void db.days.set(day.date, day),
    listDaysSince: async () => [...db.days.values()],
    getMeta: async (_t: string, sk: string) => db.meta.get(sk),
    putMeta: async (_t: string, sk: string, v: unknown) => void db.meta.set(sk, v),
    listDeliveredSince: async () => [],
  };
});

import { handler } from '../src/handlers/web';

type Res = { statusCode: number; body: string; cookies?: string[] };

async function call(method: string, path: string, body?: unknown, opts: { cookie?: string; csrf?: boolean; headers?: Record<string, string> } = {}) {
  const res = (await handler({
    requestContext: { http: { method } },
    rawPath: path,
    headers: { ...(opts.csrf === false ? {} : { 'x-hariesse': '1' }), ...opts.headers },
    cookies: opts.cookie ? [opts.cookie] : [],
    body: body === undefined ? undefined : JSON.stringify(body),
  })) as Res;
  return { status: res.statusCode, data: JSON.parse(res.body), cookies: res.cookies };
}

async function loginCookie(): Promise<string> {
  const res = await call('POST', '/api/login', { password: PASSWORD });
  return res.cookies![0].split(';')[0];
}

const vocab = (n: number, f: Partial<VocabEntry> = {}): VocabEntry => ({
  pageId: id(n), text: `word${n}`, key: `word${n}`, meaning: `뜻${n}`, tags: [], box: 1, missCount: 0, status: 'learning', nextReview: TODAY, createdDate: addDays(TODAY, -5), ...f,
});
const sentence = (n: number, f: Partial<WritingEntry> = {}): WritingEntry => ({
  pageId: id(100 + n), text: `I wrote sentence ${n}.`, key: `i wrote sentence ${n}`, korean: `문장 ${n}`, quizCount: 0, status: 'active', createdDate: addDays(TODAY, -5), ...f,
});

beforeAll(() => {
  process.env.STUDY_TABLE = 'study';
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

beforeEach(() => {
  db.vocab = [vocab(1), vocab(2), vocab(3, { nextReview: addDays(TODAY, 3) })];
  db.writing = [sentence(1), sentence(2)];
  db.fr = [];
  db.listening = [];
  vision.calls = [];
  vision.fail = false;
  db.zh = [];
  langCalls.batch = [];
  langCalls.fail = false;
  ai.verdict = 'minor';
  db.days.clear();
  db.meta.clear();
  store.updates = [];
  store.trashed = [];
  reviewCalls.length = 0;
  meaningCalls.length = 0;
});

describe('인증', () => {
  it('세션 없이는 401, 틀린 비밀번호도 401', async () => {
    expect((await call('GET', '/api/today')).status).toBe(401);
    expect((await call('GET', '/api/library', undefined, { cookie: 'hs=v1.9999999999999.' + '0'.repeat(64) })).status).toBe(401);
    const bad = await call('POST', '/api/login', { password: 'nope' });
    expect(bad.status).toBe(401);
    expect(bad.cookies).toBeUndefined();
  });

  it('로그인하면 세션 쿠키로 API를 쓸 수 있다', async () => {
    const cookie = await loginCookie();
    expect(cookie).toMatch(/^hs=v1\.\d+\.[0-9a-f]{64}$/);
    const res = await call('GET', '/api/today', undefined, { cookie });
    expect(res.status).toBe(200);
    expect(res.data.date).toBe(TODAY);
  });

  it('5번 틀리면 맞는 비밀번호도 잠긴다', async () => {
    for (let i = 0; i < 5; i++) await call('POST', '/api/login', { password: 'nope' });
    expect((await call('POST', '/api/login', { password: PASSWORD })).status).toBe(429);
  });

  it('POST는 x-hariesse 헤더가 없으면 403 (CSRF)', async () => {
    const cookie = await loginCookie();
    const res = await call('POST', '/api/checkin', { kind: 'book' }, { cookie, csrf: false });
    expect(res.status).toBe(403);
  });

  it('없는 주소는 404, 깨진 본문은 400', async () => {
    const cookie = await loginCookie();
    expect((await call('GET', '/api/nope', undefined, { cookie })).status).toBe(404);
    const res = (await handler({ requestContext: { http: { method: 'POST' } }, rawPath: '/api/login', body: '{oops' })) as Res;
    expect(res.statusCode).toBe(400);
  });
});

describe('오늘의 미션', () => {
  it('복습할 차례인 표현과 출제 순서를 준다', async () => {
    const cookie = await loginCookie();
    const { data } = await call('GET', '/api/today', undefined, { cookie });
    expect(data.dueIds).toEqual([id(1), id(2)]);
    expect(data.quizIds).toEqual([id(101), id(102)]);
    const m = Object.fromEntries(data.missions.map((x: { id: string }) => [x.id, x]));
    expect(m.vocab).toMatchObject({ goal: 2, done: 0 });
    expect(m.writing).toMatchObject({ goal: 2, done: 0 });
    expect(data.history).toHaveLength(126);
    expect(data.history[125].date).toBe(TODAY);
  });

  it('복습 답 → 학습 테이블 갱신 + 미션 진행', async () => {
    const cookie = await loginCookie();
    const res = await call('POST', '/api/vocab/review', { pageId: id(1), result: 'know' }, { cookie });
    expect(res.status).toBe(200);
    expect(res.data.entry).toMatchObject({ box: 2, lastReviewed: TODAY, nextReview: addDays(TODAY, 3) });
    expect(store.updates).toHaveLength(1);
    expect(res.data.today.dueIds).toEqual([id(2)]);
    expect(res.data.today.missions[0]).toMatchObject({ id: 'vocab', goal: 2, done: 1 });
  });

  it('차례가 아닌 표현의 "알아요"는 일정을 바꾸지 않는다, "몰라요"는 박스 1로', async () => {
    const cookie = await loginCookie();
    const know = await call('POST', '/api/vocab/review', { pageId: id(3), result: 'know' }, { cookie });
    expect(know.data.changed).toBe(false);
    expect(store.updates).toHaveLength(0);
    const forgot = await call('POST', '/api/vocab/review', { pageId: id(3), result: 'forgot' }, { cookie });
    expect(forgot.data.entry).toMatchObject({ box: 1, missCount: 1, nextReview: addDays(TODAY, 1) });
  });

  it('Writing을 써 보면 출제 기록이 올라가고 오늘 목록에서 빠진다', async () => {
    const cookie = await loginCookie();
    const res = await call('POST', '/api/writing/attempt', { pageId: id(101), answer: 'i wrote sentence 1' }, { cookie });
    expect(res.data.match).toBe(true);
    expect(res.data.entry).toMatchObject({ quizCount: 1, lastQuizzed: TODAY });
    expect(res.data.today.quizIds).toEqual([id(102)]);
    const wrong = await call('POST', '/api/writing/attempt', { pageId: id(102), answer: 'something else' }, { cookie });
    expect(wrong.data.match).toBe(false);
    expect(wrong.data.today.missions.find((m: { id: string }) => m.id === 'writing')).toMatchObject({ done: 2, complete: true });
  });

  it('전부 끝내면 하루 완료 + 연속 1일', async () => {
    db.vocab = [];
    db.writing = [];
    db.meta.set('settings', { vocabGoal: 10, writingGoal: 0, frenchGoal: 0, chineseGoal: 0, addGoal: 1, techGoal: 1, bookEnabled: true });
    const cookie = await loginCookie();
    await call('POST', '/api/add', { text: 'ubiquitous' }, { cookie });
    await call('POST', '/api/checkin', { kind: 'tech', id: 'article-1' }, { cookie });
    const res = await call('POST', '/api/checkin', { kind: 'book', memo: '3장까지' }, { cookie });
    expect(res.data.today.summary).toEqual({ done: 4, total: 4, complete: true });
    expect(res.data.today.streak).toMatchObject({ current: 1, todayDone: true });
    expect(db.days.get(TODAY)).toMatchObject({ complete: true, book: { done: true, memo: '3장까지' } });
  });
});

describe('등록 · 수정', () => {
  it('한국어가 섞인 줄은 거절하고 나머지는 저장', async () => {
    const cookie = await loginCookie();
    const { data } = await call('POST', '/api/add', { text: 'serendipity\n이건 뭐야 hello' }, { cookie });
    expect(data.outcomes.map((o: { ok: boolean }) => o.ok)).toEqual([true, false]);
    expect(db.vocab.some((e) => e.text === 'serendipity')).toBe(true);
  });

  it('Writing 문장은 고친 문장으로 저장하고 같은 문장은 다시 만들지 않는다', async () => {
    const cookie = await loginCookie();
    const first = await call('POST', '/api/add', { text: 'i go', target: 'writing' }, { cookie });
    expect(first.data.outcomes[0].writing).toMatchObject({ text: 'I go.', korean: '나는 간다.', status: 'active' });
    const again = await call('POST', '/api/add', { text: 'I go.', target: 'writing' }, { cookie });
    expect(again.data.outcomes[0]).toMatchObject({ ok: true, repeated: true });
  });

  it('6줄 이상은 400', async () => {
    const cookie = await loginCookie();
    expect((await call('POST', '/api/add', { text: 'a\nb\nc\nd\ne\nf' }, { cookie })).status).toBe(400);
  });

  it('뜻 수정은 넘긴 칸만 바꾸고, 같은 표현으로 바꾸면 409', async () => {
    const cookie = await loginCookie();
    const res = await call('POST', '/api/vocab/update', { pageId: id(1), fields: { meaning: ' 새 뜻 ', note: '' } }, { cookie });
    expect(res.data.entry).toMatchObject({ meaning: '새 뜻', text: 'word1' });
    expect(store.updates[0]).toEqual({ kind: 'VOCAB', pageId: id(1), fields: { meaning: '새 뜻', note: undefined } });
    expect((await call('POST', '/api/vocab/update', { pageId: id(1), fields: { text: 'Word2' } }, { cookie })).status).toBe(409);
  });

  it('외움 처리 · 삭제', async () => {
    const cookie = await loginCookie();
    const res = await call('POST', '/api/vocab/update', { pageId: id(1), action: 'master' }, { cookie });
    expect(res.data.entry.status).toBe('mastered');
    expect(res.data.today.dueIds).toEqual([id(2)]);
    await call('POST', '/api/vocab/delete', { pageId: id(2) }, { cookie });
    expect(store.trashed).toEqual([id(2)]);
    expect(db.vocab.map((e) => e.pageId)).not.toContain(id(2));
  });
});

describe('듣기 · 캡처에서 가져오기', () => {
  const PNG = Buffer.from('fake image bytes').toString('base64');

  it('듣기 문장은 AI 없이 글만 저장하고(5줄 넘게도), 등록 순서를 남긴다', async () => {
    const cookie = await loginCookie();
    const lines = Array.from({ length: 7 }, (_, i) => `Listening line number ${i}.`);
    const res = await call('POST', '/api/add', { text: lines.join('\n'), target: 'listening' }, { cookie });
    expect(res.status).toBe(200);
    expect(res.data.outcomes.map((o: { ok: boolean }) => o.ok)).toEqual(Array(7).fill(true));
    expect(db.listening.map((e) => e.text)).toEqual(lines);
    expect(db.listening[1].seq! - db.listening[0].seq!).toBe(1);
    // 새 표현 등록 미션에 잡힌다
    expect(res.data.today.missions.find((m: { id: string }) => m.id === 'add').done).toBeGreaterThan(0);
    const lib = await call('GET', '/api/library', undefined, { cookie });
    expect(lib.data.listening).toHaveLength(7);
  });

  it('같은 문장은 다시 만들지 않고, 한국어 줄·31줄 이상은 거절', async () => {
    const cookie = await loginCookie();
    await call('POST', '/api/add', { text: 'Could you repeat that?', target: 'listening' }, { cookie });
    const res = await call('POST', '/api/add', { text: 'could you repeat that\n다시 말해 줄래요?', target: 'listening' }, { cookie });
    expect(res.data.outcomes[0]).toMatchObject({ ok: true, repeated: true });
    expect(res.data.outcomes[1].ok).toBe(false);
    expect(db.listening).toHaveLength(1);
    const many = Array.from({ length: 31 }, (_, i) => `Line ${i}.`).join('\n');
    expect((await call('POST', '/api/add', { text: many, target: 'listening' }, { cookie })).status).toBe(400);
  });

  it('듣기 문장 고치기 · 삭제(TRASH로)', async () => {
    const cookie = await loginCookie();
    await call('POST', '/api/add', { text: 'Teh lecture begins at nine.', target: 'listening' }, { cookie });
    const pageId = db.listening[0].pageId;
    const fixed = await call('POST', '/api/listening/update', { pageId, text: 'The lecture begins at nine.' }, { cookie });
    expect(fixed.data.entry).toMatchObject({ text: 'The lecture begins at nine.', key: 'the lecture begins at nine' });
    expect((await call('POST', '/api/listening/update', { pageId, text: '한국어' }, { cookie })).status).toBe(400);
    expect((await call('POST', '/api/listening/update', { pageId, action: 'delete' }, { cookie })).status).toBe(200);
    expect(store.trashed).toEqual([pageId]);
  });

  it('캡처를 읽어 줄만 돌려준다 — 저장하지 않는다', async () => {
    expect((await call('POST', '/api/extract', { image: PNG, mediaType: 'image/png', target: 'writing' })).status).toBe(401);
    const cookie = await loginCookie();
    const res = await call('POST', '/api/extract', { image: PNG, mediaType: 'image/png', target: 'writing' }, { cookie });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ lines: ['First sentence.', 'Second sentence.'], remaining: 39 });
    expect(vision.calls).toEqual([{ data: PNG, mediaType: 'image/png', target: 'writing' }]);
    expect(db.writing).toHaveLength(2);
    expect(db.listening).toHaveLength(0);
    expect(db.days.get(TODAY)?.extracts).toBe(1);
  });

  it('이미지가 아니거나 형식이 다르면 Bedrock을 부르지 않고 400', async () => {
    const cookie = await loginCookie();
    expect((await call('POST', '/api/extract', { image: PNG, mediaType: 'application/pdf' }, { cookie })).status).toBe(400);
    expect((await call('POST', '/api/extract', { image: 'data:image/png;base64,AAAA', mediaType: 'image/png' }, { cookie })).status).toBe(400);
    expect((await call('POST', '/api/extract', { mediaType: 'image/png' }, { cookie })).status).toBe(400);
    expect(vision.calls).toHaveLength(0);
  });

  it('하루 상한을 넘으면 429, 읽기에 실패해도 횟수는 센다', async () => {
    const cookie = await loginCookie();
    vision.fail = true;
    expect((await call('POST', '/api/extract', { image: PNG, mediaType: 'image/jpeg' }, { cookie })).status).toBe(502);
    expect(db.days.get(TODAY)?.extracts).toBe(1);
    db.days.set(TODAY, { date: TODAY, writingIds: [], techIds: [], extracts: 40 });
    vision.calls = [];
    expect((await call('POST', '/api/extract', { image: PNG, mediaType: 'image/jpeg' }, { cookie })).status).toBe(429);
    expect(vision.calls).toHaveLength(0);
  });
});

describe('동기화 호출', () => {
  it('HTTP가 아닌 이벤트(옛 동기화 스케줄)는 아무것도 바꾸지 않고 거절한다', async () => {
    const res = (await handler({ type: 'sync' })) as Res;
    expect(res.statusCode).toBe(400);
    expect(store.updates).toHaveLength(0);
  });

  it('/api/sync 는 없어졌다', async () => {
    expect((await call('POST', '/api/sync', {}, { cookie: await loginCookie() })).status).toBe(404);
  });
});

describe('앱 토큰', () => {
  const appLogin = async () => (await call('POST', '/api/login', { password: PASSWORD, client: 'app' })).data as { token: string; expiresAt: number };

  it('client=app 로그인은 쿠키 없이 토큰을 본문으로 준다', async () => {
    const res = await call('POST', '/api/login', { password: PASSWORD, client: 'app' });
    expect(res.status).toBe(200);
    expect(res.cookies).toBeUndefined();
    expect(res.data.token).toMatch(/^v1\.\d+\.[0-9a-f]{64}$/);
    expect(res.data.expiresAt).toBeGreaterThan(Date.now());
  });

  it('웹 로그인 응답 본문에는 토큰이 없다', async () => {
    const res = await call('POST', '/api/login', { password: PASSWORD });
    expect(res.data.token).toBeUndefined();
  });

  it('Authorization: Bearer 와 x-hariesse-token 둘 다 받는다', async () => {
    const { token } = await appLogin();
    expect((await call('GET', '/api/today', undefined, { headers: { authorization: `Bearer ${token}` } })).status).toBe(200);
    expect((await call('GET', '/api/today', undefined, { headers: { 'x-hariesse-token': token } })).status).toBe(200);
    expect((await call('GET', '/api/today', undefined, { headers: { authorization: 'Bearer v1.9999999999999.' + '0'.repeat(64) } })).status).toBe(401);
  });

  it('토큰으로 불러도 POST는 x-hariesse 헤더가 필요하다', async () => {
    const { token } = await appLogin();
    const res = await call('POST', '/api/session/refresh', {}, { csrf: false, headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(403);
  });

  it('refresh는 앱에 새 토큰을, 웹에 새 쿠키를 준다', async () => {
    const { token } = await appLogin();
    const app = await call('POST', '/api/session/refresh', {}, { headers: { authorization: `Bearer ${token}` } });
    expect(app.status).toBe(200);
    expect(app.data.token).toMatch(/^v1\./);
    expect(app.cookies).toBeUndefined();
    const web = await call('POST', '/api/session/refresh', {}, { cookie: await loginCookie() });
    expect(web.data.token).toBeUndefined();
    expect(web.cookies![0]).toMatch(/^hs=v1\./);
  });
});

describe('AI 검수', () => {
  it('로그인 없이는 401', async () => {
    expect((await call('POST', '/api/review', { answer: 'I goes.' })).status).toBe(401);
  });

  it('답을 판정하고 오늘 횟수를 센다', async () => {
    const cookie = await loginCookie();
    const res = await call('POST', '/api/review', { answer: ' I goes. ', korean: '나는 간다.', spoken: true }, { cookie });
    expect(res.status).toBe(200);
    expect(res.data.review.verdict).toBe('minor');
    expect(res.data.remaining).toBe(149);
    expect(reviewCalls[0]).toEqual({ answer: 'I goes.', korean: '나는 간다.', reference: undefined, spoken: true });
    expect(db.days.get(TODAY)!.aiReviews).toBe(1);
  });

  it('pageId를 주면 저장된 문장의 한국어·영어를 기준으로 삼는다', async () => {
    const cookie = await loginCookie();
    await call('POST', '/api/review', { answer: 'I wrote a sentence.', pageId: id(101) }, { cookie });
    expect(reviewCalls[0]).toEqual({ answer: 'I wrote a sentence.', korean: '문장 1', reference: 'I wrote sentence 1.', spoken: false });
    expect((await call('POST', '/api/review', { answer: 'Hi.', pageId: id(999) }, { cookie })).status).toBe(404);
  });

  it('영어가 없거나 너무 긴 답은 Bedrock을 부르지 않고 400', async () => {
    const cookie = await loginCookie();
    expect((await call('POST', '/api/review', { answer: '안녕하세요' }, { cookie })).status).toBe(400);
    expect((await call('POST', '/api/review', { answer: 'a'.repeat(601) }, { cookie })).status).toBe(400);
    expect(reviewCalls).toHaveLength(0);
  });

  it('하루 상한을 넘으면 429', async () => {
    const cookie = await loginCookie();
    db.days.set(TODAY, { date: TODAY, writingIds: [], techIds: [], aiReviews: 150 });
    expect((await call('POST', '/api/review', { answer: 'I go.' }, { cookie })).status).toBe(429);
    expect(reviewCalls).toHaveLength(0);
  });
});

describe('단어 해석 확인', () => {
  it('로그인 없이는 401', async () => {
    expect((await call('POST', '/api/vocab/check', { pageId: id(1), answer: '뜻' })).status).toBe(401);
  });

  it('카드의 뜻과 같으면 AI를 부르지 않고 맞음 — 횟수도 안 센다', async () => {
    const cookie = await loginCookie();
    db.vocab[0] = vocab(1, { meaning: '완화하다, 경감하다' });
    const res = await call('POST', '/api/vocab/check', { pageId: id(1), answer: ' 경감하다. ' }, { cookie });
    expect(res.status).toBe(200);
    expect(res.data).toEqual({ check: { verdict: 'correct' }, remaining: 150 });
    expect(meaningCalls).toHaveLength(0);
    expect(db.days.get(TODAY)?.aiReviews).toBeUndefined();
  });

  it('다르게 쓴 해석은 AI가 판정하고 횟수를 센다 — 복습 일정은 그대로', async () => {
    const cookie = await loginCookie();
    const res = await call('POST', '/api/vocab/check', { pageId: id(1), answer: '줄이다' }, { cookie });
    expect(res.data).toEqual({ check: { verdict: 'partial', comment: '뉘앙스가 달라요' }, remaining: 149 });
    expect(meaningCalls[0]).toEqual({ text: 'word1', kind: 'word', meaning: '뜻1', answer: '줄이다' });
    expect(db.days.get(TODAY)!.aiReviews).toBe(1);
    expect(store.updates).toHaveLength(0);
  });

  it('빈 답·너무 긴 답은 400, 없는 표현은 404, 하루 상한을 넘으면 429', async () => {
    const cookie = await loginCookie();
    expect((await call('POST', '/api/vocab/check', { pageId: id(1), answer: '  ' }, { cookie })).status).toBe(400);
    expect((await call('POST', '/api/vocab/check', { pageId: id(1), answer: '가'.repeat(301) }, { cookie })).status).toBe(400);
    expect((await call('POST', '/api/vocab/check', { pageId: id(999), answer: '뜻' }, { cookie })).status).toBe(404);
    db.days.set(TODAY, { date: TODAY, writingIds: [], techIds: [], aiReviews: 150 });
    expect((await call('POST', '/api/vocab/check', { pageId: id(1), answer: '줄이다' }, { cookie })).status).toBe(429);
    // 상한을 넘어도 카드의 뜻과 같은 답은 판정해 준다 (AI를 안 부르므로)
    expect((await call('POST', '/api/vocab/check', { pageId: id(1), answer: '뜻1' }, { cookie })).data.check.verdict).toBe('correct');
    expect(meaningCalls).toHaveLength(0);
  });
});

describe('영작 다시 쓰기 (간격 반복)', () => {
  beforeEach(() => {
    ai.verdict = 'minor';
    reviewCalls.length = 0;
  });

  it('AI가 틀렸다고 하면(record) 내일 다시 쓸 문장이 되고, 같은 날 다시 써서 맞혀도 일정은 그대로', async () => {
    const cookie = await loginCookie();
    await call('POST', '/api/writing/attempt', { pageId: id(101), answer: 'I write sentence one.' }, { cookie });
    const first = await call('POST', '/api/review', { answer: 'I write sentence one.', pageId: id(101), record: true }, { cookie });
    expect(first.data.entry).toMatchObject({ box: 1, nextReview: addDays(TODAY, 1), missCount: 1, lastResult: 'wrong' });

    // 다시 쓰기: 출제 횟수는 한 번만, AI가 correct여도 오늘 첫 판정(틀림)이 남는다
    ai.verdict = 'correct';
    const again = await call('POST', '/api/writing/attempt', { pageId: id(101), answer: 'I wrote sentence 1 again.' }, { cookie });
    expect(again.data.entry.quizCount).toBe(1);
    const second = await call('POST', '/api/review', { answer: 'I wrote sentence 1 again.', pageId: id(101), record: true }, { cookie });
    expect(second.data.review.verdict).toBe('correct');
    expect(second.data.entry).toMatchObject({ box: 1, nextReview: addDays(TODAY, 1), lastResult: 'wrong' });
  });

  it('record 없이 부르면 판정만 하고 일정은 안 바꾼다 (앱·새 문장 검수)', async () => {
    const cookie = await loginCookie();
    const res = await call('POST', '/api/review', { answer: 'I write.', pageId: id(101) }, { cookie });
    expect(res.data.entry).toBeUndefined();
    expect(store.updates).toHaveLength(0);
  });

  it('정답과 같으면 맞음, 모르겠어요(빈 답)는 틀림으로 바로 반영 — AI를 부르지 않는다', async () => {
    const cookie = await loginCookie();
    const blank = await call('POST', '/api/writing/attempt', { pageId: id(102), answer: '' }, { cookie });
    expect(blank.data.entry).toMatchObject({ box: 1, nextReview: addDays(TODAY, 1), lastResult: 'wrong' });
    db.writing[0] = { ...db.writing[0], box: 1, nextReview: TODAY, lastAttempted: addDays(TODAY, -1) };
    const same = await call('POST', '/api/writing/attempt', { pageId: id(101), answer: 'I wrote sentence 1' }, { cookie });
    expect(same.data.entry).toMatchObject({ box: 2, nextReview: addDays(TODAY, 3), lastResult: 'correct' });
    expect(reviewCalls).toHaveLength(0);
  });

  it('다시 쓸 날이 된 문장은 오늘 목록 맨 앞에 오고 retryIds로 따로 알려 준다', async () => {
    db.writing = [sentence(1), sentence(2, { quizCount: 4, box: 1, nextReview: addDays(TODAY, -2) }), sentence(3, { box: 2, nextReview: addDays(TODAY, 2) })];
    const cookie = await loginCookie();
    const res = await call('GET', '/api/today', undefined, { cookie });
    expect(res.data.quizIds).toEqual([id(102), id(101), id(103)]);
    expect(res.data.retryIds).toEqual([id(102)]);
  });
});

describe('프랑스어 쓰기', () => {
  it('세션 없이는 401, 없는 언어는 404', async () => {
    expect((await call('GET', '/api/lang/fr')).status).toBe(401);
    const cookie = await loginCookie();
    expect((await call('GET', '/api/lang/ja', undefined, { cookie })).status).toBe(404);
    expect((await call('POST', '/api/lang/fr/prepare', {}, { cookie, csrf: false })).status).toBe(403);
  });

  it('시작하면 오늘의 문법 1개 + 문제 5개를 만들고, 같은 날 또 불러도 다시 만들지 않는다', async () => {
    const cookie = await loginCookie();
    await call('POST', '/api/lang/fr/profile', { about: ' 서울 사는 개발자 ' }, { cookie });
    const res = await call('POST', '/api/lang/fr/prepare', {}, { cookie });
    expect(res.status).toBe(200);
    expect(res.data.size).toBe(5);
    expect(res.data.lang.quizIds).toHaveLength(5);
    expect(res.data.lang).toMatchObject({ doneToday: 0, goal: 5, about: '서울 사는 개발자', lesson: { date: TODAY, topicId: 'fr-01', explain: '설명' } });
    expect(langCalls.batch[0]).toMatchObject({ topic: { id: 'fr-01' }, withLesson: true, about: '서울 사는 개발자' });
    expect(db.fr[4]).toMatchObject({ origin: 'ai', grammar: 'fr-01', context: 'Ça va ?', quizCount: 0 });

    await call('POST', '/api/lang/fr/prepare', {}, { cookie });
    expect(langCalls.batch).toHaveLength(1);
  });

  it('날이 바뀌면 다음 문법 주제로 넘어가고 최근 문제를 알려 준다', async () => {
    const cookie = await loginCookie();
    db.meta.set('lang-fr', { topicIndex: 0, lesson: { date: addDays(TODAY, -1), topicId: 'fr-01', title: 't', explain: 'e', examples: [] }, generated: { date: addDays(TODAY, -1), count: 3 } });
    db.fr = [{ pageId: id(900), lang: 'fr', origin: 'ai', text: 'Je suis là.', korean: '어제 문제', quizCount: 1, lastResult: 'correct', createdDate: addDays(TODAY, -1) }];
    await call('POST', '/api/lang/fr/prepare', {}, { cookie });
    expect(langCalls.batch[0]).toMatchObject({ topic: { id: 'fr-02' }, withLesson: true, recent: ['어제 문제'] });
    expect(db.meta.get('lang-fr')).toMatchObject({ topicIndex: 1, generated: { date: TODAY, count: 1 }, lesson: { topicId: 'fr-02' } });
  });

  it('문제를 못 만들어도 풀 문장이 있으면 그걸로, 하나도 없으면 502', async () => {
    const cookie = await loginCookie();
    langCalls.fail = true;
    expect((await call('POST', '/api/lang/fr/prepare', {}, { cookie })).status).toBe(502);
    db.fr = [{ pageId: id(900), lang: 'fr', origin: 'ai', text: 'Je suis là.', korean: '옛 문제', quizCount: 2, createdDate: addDays(TODAY, -3) }];
    const res = await call('POST', '/api/lang/fr/prepare', {}, { cookie });
    expect(res.status).toBe(200);
    expect(res.data.lang.quizIds).toEqual([id(900)]);
  });

  it('악센트 없이 써도 맞음, 써 본 문장이 미션에 잡힌다', async () => {
    const cookie = await loginCookie();
    db.fr = [{ pageId: id(900), lang: 'fr', origin: 'ai', text: 'J’ai été fatigué.', korean: '피곤했어요.', quizCount: 0, createdDate: TODAY }];
    const res = await call('POST', '/api/lang/fr/attempt', { pageId: id(900), answer: "j'ai ete fatigue" }, { cookie });
    expect(res.data.match).toBe(true);
    expect(res.data.entry).toMatchObject({ quizCount: 1, lastQuizzed: TODAY, lastResult: 'correct' });
    expect(res.data.lang).toMatchObject({ doneToday: 1, quizIds: [] });
    expect(res.data.today.missions.find((m: { id: string }) => m.id === 'french')).toMatchObject({ done: 1, goal: 5 });
    expect(db.days.get(TODAY)?.langIds).toEqual({ fr: [id(900)] });
  });

  it('AI가 틀렸다고 하면 내일 다시 나온다 (모범 문장·대화 문맥을 같이 넘긴다)', async () => {
    const cookie = await loginCookie();
    db.fr = [{ pageId: id(900), lang: 'fr', origin: 'ai', text: 'Je suis là.', korean: '나 여기 있어.', context: 'Tu es où ?', quizCount: 0, createdDate: TODAY }];
    await call('POST', '/api/lang/fr/attempt', { pageId: id(900), answer: 'Je est la' }, { cookie });
    const res = await call('POST', '/api/lang/fr/review', { pageId: id(900), answer: 'Je est la' }, { cookie });
    expect(res.status).toBe(200);
    expect(reviewCalls[0]).toMatchObject({ lang: 'fr', answer: 'Je est la', korean: '나 여기 있어.', reference: 'Je suis là.', context: 'Tu es où ?' });
    expect(res.data.entry).toMatchObject({ box: 1, nextReview: addDays(TODAY, 1), missCount: 1, lastResult: 'wrong' });
    expect(db.days.get(TODAY)?.aiReviews).toBe(1);
    expect((await call('POST', '/api/lang/fr/review', { pageId: id(900), answer: '   ' }, { cookie })).status).toBe(400);
  });

  it('중국어: 병음으로 써도 맞고, 프랑스어와 따로 세며 미션 chinese에 잡힌다', async () => {
    const cookie = await loginCookie();
    db.zh = [
      { pageId: id(910), lang: 'zh', origin: 'ai', text: '我是学生。', reading: 'wǒ shì xuésheng', korean: '나는 학생이에요.', quizCount: 0, createdDate: TODAY },
      { pageId: id(911), lang: 'zh', origin: 'ai', text: '我很忙。', reading: 'wǒ hěn máng', korean: '나는 바빠요.', quizCount: 0, createdDate: TODAY },
    ];
    const hanzi = await call('POST', '/api/lang/zh/attempt', { pageId: id(910), answer: '我是学生' }, { cookie });
    expect(hanzi.data.match).toBe(true);
    const pinyin = await call('POST', '/api/lang/zh/attempt', { pageId: id(911), answer: 'wo hen mang' }, { cookie });
    expect(pinyin.data.match).toBe(true);
    expect(pinyin.data.lang).toMatchObject({ lang: 'zh', doneToday: 2, goal: 5 });
    expect(pinyin.data.today.missions.find((m: { id: string }) => m.id === 'chinese')).toMatchObject({ done: 2, goal: 5 });
    expect(pinyin.data.today.missions.find((m: { id: string }) => m.id === 'french')).toMatchObject({ done: 0 });
    expect(db.days.get(TODAY)?.langIds).toEqual({ zh: [id(910), id(911)] });

    // 틀린 답은 AI에게 — 병음을 같이 넘긴다
    db.zh.push({ pageId: id(912), lang: 'zh', origin: 'ai', text: '我明天去公司。', reading: 'wǒ míngtiān qù gōngsī', korean: '나는 내일 회사에 가요.', quizCount: 0, createdDate: TODAY });
    await call('POST', '/api/lang/zh/attempt', { pageId: id(912), answer: '我去公司明天' }, { cookie });
    const res = await call('POST', '/api/lang/zh/review', { pageId: id(912), answer: '我去公司明天' }, { cookie });
    expect(res.status).toBe(200);
    expect(reviewCalls.at(-1)).toMatchObject({ lang: 'zh', reference: '我明天去公司。', referenceReading: 'wǒ míngtiān qù gōngsī' });
  });

  it('중국어 문제는 zh 목차로 만들고 병음을 같이 저장한다', async () => {
    const cookie = await loginCookie();
    const res = await call('POST', '/api/lang/zh/prepare', {}, { cookie });
    expect(res.status).toBe(200);
    expect(langCalls.batch[0]).toMatchObject({ lang: 'zh', topic: { id: 'zh-01' }, withLesson: true });
    expect(db.zh).toHaveLength(5);
    expect(db.fr).toHaveLength(0);
    expect(db.meta.get('lang-zh')).toMatchObject({ topicIndex: 0, lesson: { topicId: 'zh-01' } });
    expect((await call('GET', '/api/lang/ja', undefined, { cookie })).status).toBe(404);
  });

  it('하고 싶은 말은 한국어로만 등록하고, 내 문장이 AI 문제보다 먼저 나온다', async () => {
    const cookie = await loginCookie();
    db.fr = [{ pageId: id(900), lang: 'fr', origin: 'ai', text: 'Je suis là.', korean: 'AI 문제', quizCount: 0, createdDate: TODAY }];
    expect((await call('POST', '/api/lang/fr/add', { korean: 'I drink coffee' }, { cookie })).status).toBe(400);
    const res = await call('POST', '/api/lang/fr/add', { korean: '나는  아침에 커피를 마셔요' }, { cookie });
    expect(res.data).toMatchObject({ repeated: false, entry: { origin: 'mine', korean: '나는 아침에 커피를 마셔요', text: 'Je bois un café.' } });
    expect(res.data.lang.quizIds).toEqual([res.data.entry.pageId, id(900)]);
    const again = await call('POST', '/api/lang/fr/add', { korean: '나는 아침에 커피를 마셔요!' }, { cookie });
    expect(again.data.repeated).toBe(true);
    expect(db.fr).toHaveLength(2);

    const del = await call('POST', '/api/lang/fr/update', { pageId: res.data.entry.pageId, action: 'delete' }, { cookie });
    expect(del.data.lang.entries).toHaveLength(1);
  });
});
