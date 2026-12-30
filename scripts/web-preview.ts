/**
 * 웹 프론트 미리보기 — AWS 없이 가짜 데이터로 화면만 본다.
 *   npm run web:preview   →  http://localhost:4173  (비밀번호: preview)
 * API는 메모리 안의 가짜지만 미션·복습 계산은 실제 도메인 함수를 쓴다. 저장은 서버를 끄면 사라진다.
 * 실제 API(src/handlers/web)의 동작 검증은 test/web-handler.test.ts가 한다.
 */
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import { buildWebAssets } from '../lib/stacks/web-stack';
import { kstDate, addDays, applyReview, pickDueEntries, normalizeVocabKey, sameMeaning } from '../src/domain/vocab';
import { applyQuizSent, pickQuizEntries, normalizeWritingKey, sameWritingAnswer, applyWritingResult, isWritingRetryDue } from '../src/domain/writing';
import { buildMissions, summarize, computeStreak, lastDays, normalizeSettings, emptyDay, DEFAULT_SETTINGS, type DayRecord } from '../src/domain/missions';
import { GRAMMAR, isLang, matchesLangEntry, pickLangEntries, isFreshOrDue, sessionSize, sameLangAnswer, type Lang, type LangEntry, type LangLesson } from '../src/domain/lang';
import { byListeningOrder, type ListeningEntry } from '../src/domain/listening';
import type { VocabEntry, WritingEntry } from '../src/lib/types';

const PORT = Number(process.env.PORT ?? 4173);
const today = kstDate();
const id = (n: number) => n.toString(16).padStart(32, '0');

const WORDS: [string, string, string][] = [
  ['ubiquitous', '어디에나 있는', 'Smartphones have become ubiquitous in modern life.\n→ 스마트폰은 현대 생활 어디에나 있다.'],
  ['mitigate', '완화하다', 'Trees help mitigate the effects of urban heat.\n→ 나무는 도시 열섬 효과를 완화한다.'],
  ['take into account', '~을 고려하다', 'You should take into account the cost of living.\n→ 생활비를 고려해야 한다.'],
  ['plausible', '그럴듯한', 'That is a plausible explanation for the decline.\n→ 그것은 감소에 대한 그럴듯한 설명이다.'],
  ['deteriorate', '악화되다', 'Air quality continued to deteriorate.\n→ 공기 질이 계속 악화되었다.'],
  ['The findings contradict the earlier hypothesis.', '그 결과는 이전 가설과 모순된다.', ''],
  ['scrutinize', '면밀히 조사하다', 'Researchers scrutinized the data.\n→ 연구자들은 데이터를 면밀히 조사했다.'],
  ['inherent', '내재된, 고유의', 'There are risks inherent in any investment.\n→ 모든 투자에는 내재된 위험이 있다.'],
  ['on the verge of', '~하기 직전인', 'The species is on the verge of extinction.\n→ 그 종은 멸종 직전이다.'],
  ['albeit', '비록 ~이지만', 'It was a success, albeit a modest one.\n→ 소소하긴 했지만 성공이었다.'],
  ['proliferate', '급증하다', 'Online courses have proliferated.\n→ 온라인 강좌가 급증했다.'],
  ['compelling', '설득력 있는', 'She made a compelling argument.\n→ 그녀는 설득력 있는 주장을 했다.'],
];
let vocab: VocabEntry[] = WORDS.map(([text, meaning, example], i) => ({
  pageId: id(i + 1),
  text,
  key: normalizeVocabKey(text),
  kind: text.split(' ').length > 4 ? 'sentence' : 'word',
  meaning,
  example: example || undefined,
  pos: text.includes(' ') ? undefined : i % 2 ? 'adjective' : 'verb',
  synonyms: i % 3 === 0 ? 'omnipresent, pervasive' : undefined,
  note: i % 4 === 0 ? 'TOEFL Reading에서 기술·환경 지문에 자주 나온다.' : undefined,
  tags: i % 5 === 0 ? ['reading'] : [],
  box: i % 6,
  missCount: i % 4 === 1 ? 3 : 0,
  status: i === 11 ? 'mastered' : 'learning',
  nextReview: i === 11 ? undefined : addDays(today, i < 6 ? -(i % 3) : i - 4),
  createdDate: addDays(today, -i * 2),
  origin: 'telegram',
}));
let writing: WritingEntry[] = [
  ['The meeting has been finalized for next Monday.', '회의가 다음 주 월요일로 확정되었다.', 'Power Test 2 (p70)'],
  ['I appreciate your prompt response.', '빠른 답변에 감사드립니다.', 'Power Test 2 (p70)'],
  ['Had I known about the delay, I would have left earlier.', '지연을 알았더라면 더 일찍 출발했을 것이다.', 'Check-up (p82)'],
  ['The number of applicants has risen sharply.', '지원자 수가 급격히 늘었다.', 'Check-up (p82)'],
  ['It is essential that every student submit the form.', '모든 학생이 양식을 제출하는 것이 필수다.', 'Check-up (p92)'],
  ['Not only did she finish the report, but she also presented it.', '그녀는 보고서를 끝냈을 뿐 아니라 발표도 했다.', 'Check-up (p92)'],
].map(([text, korean, source], i) => ({
  pageId: id(100 + i), text, key: normalizeWritingKey(text), korean, source, order: i + 1, status: 'active', quizCount: i % 2,
  note: i === 1 ? "I'm appreciate → I appreciate (동사 원형)" : undefined, createdDate: addDays(today, -10),
  // 두 번째 문장은 어제 틀려서 오늘 다시 쓸 문장 (다시 쓰기 미리보기)
  ...(i === 1 ? { box: 1, nextReview: today, missCount: 1, lastAttempted: addDays(today, -1), lastResult: 'wrong' as const } : {}),
}));
let listening: ListeningEntry[] = [
  'The lecture will focus on the migration patterns of monarch butterflies.',
  'Could you tell me where the registrar\'s office is?',
  'I was wondering if I could get an extension on the paper.',
].map((text, i) => ({ pageId: id(500 + i), text, key: text.toLowerCase(), source: 'Web', createdDate: addDays(today, -1), seq: i }));
const days = new Map<string, DayRecord>();
for (const n of [1, 2, 3, 5, 6, 8, 9, 10, 11, 14, 20, 21, 22, 30]) days.set(addDays(today, -n), { ...emptyDay(addDays(today, -n)), done: 5, total: 5, complete: true });
for (const n of [4, 7, 15]) days.set(addDays(today, -n), { ...emptyDay(addDays(today, -n)), done: 2, total: 5, complete: false });
let settings = { ...DEFAULT_SETTINGS, bookTitle: '클린 아키텍처' };
const day = (): DayRecord => days.get(today) ?? emptyDay(today);

function todayPayload() {
  const d = day();
  const due = pickDueEntries(vocab, today, 1e9);
  const quizAll = pickQuizEntries(writing, 1e9, today);
  const missions = buildMissions(settings, d, {
    vocabDue: due.length,
    vocabReviewedToday: vocab.filter((e) => e.lastReviewed === today).length,
    addedToday: [...vocab, ...writing, ...listening].filter((e) => e.createdDate === today).length,
    writingAvailable: quizAll.length,
  });
  const summary = summarize(missions);
  days.set(today, { ...d, ...summary });
  return {
    date: today, missions, summary,
    streak: computeStreak([...days.values()].filter((x) => x.complete).map((x) => x.date), today),
    history: lastDays(today, 126).map((date) => ({ date, done: days.get(date)?.done ?? 0, total: days.get(date)?.total ?? 0, complete: Boolean(days.get(date)?.complete) })),
    settings, book: d.book, dueIds: due.map((e) => e.pageId),
    quizIds: quizAll.filter((e) => !d.writingIds.includes(e.pageId)).map((e) => e.pageId),
    retryIds: quizAll.filter((e) => !d.writingIds.includes(e.pageId) && isWritingRetryDue(e, today)).map((e) => e.pageId),
    techIds: d.techIds,
  };
}

// ---- 외국어 쓰기 (미리보기: 프랑스어·중국어) — 실제로는 Bedrock이 문제를 만들고 답을 본다
type Sample = [korean: string, answer: string, note: string, context?: string, contextKo?: string, reading?: string, contextReading?: string];
const SAMPLES: Record<Lang, Sample[]> = {
  fr: [
    ['나는 개발자예요.', 'Je suis développeur.', '직업 앞에는 관사를 쓰지 않는다. développeur: 개발자'],
    ['나는 서울에 살아요.', 'J’habite à Séoul.', 'je + 모음 → j’. 도시 앞에는 à'],
    ['나는 피곤해요.', 'Je suis fatigué.', 'fatigué: 피곤한 (여성이면 fatiguée)'],
    ['잘 지내요, 고마워요. 당신은요? (존댓말)', 'Ça va bien, merci. Et vous ?', 'Et vous ?: 당신은요?', 'Bonjour ! Ça va ?', '안녕하세요! 잘 지내요?'],
    ['네, 저는 한국 사람이에요.', 'Oui, je suis coréen.', 'coréen: 한국인 (여성이면 coréenne)', 'Vous êtes coréen ?', '한국 분이세요?'],
  ],
  zh: [
    ['나는 개발자예요.', '我是程序员。', '是는 명사를 이을 때 쓴다. 程序员(chéngxùyuán): 개발자', undefined, undefined, 'wǒ shì chéngxùyuán'],
    ['나는 서울에 살아요.', '我住在首尔。', '住在 + 장소: ~에 살다. 首尔(Shǒu’ěr): 서울', undefined, undefined, 'wǒ zhù zài Shǒu’ěr'],
    ['이건 내 휴대폰이에요.', '这是我的手机。', '我的: 나의. 手机(shǒujī): 휴대폰', undefined, undefined, 'zhè shì wǒ de shǒujī'],
    ['저는 잘 지내요, 고마워요.', '我很好，谢谢。', '형용사 앞에는 是가 아니라 很', '你好吗？', '잘 지내요?', 'wǒ hěn hǎo, xièxie', 'nǐ hǎo ma'],
    ['네, 저는 한국 사람이에요.', '是的，我是韩国人。', '韩国人(Hánguó rén): 한국 사람', '你是韩国人吗？', '한국 사람이에요?', 'shì de, wǒ shì Hánguó rén', 'nǐ shì Hánguó rén ma'],
  ],
};
const PREVIEW_LESSON: Record<Lang, Pick<LangLesson, 'explain' | 'examples'>> = {
  fr: {
    explain: '(미리보기) être는 "~이다"예요.\nje suis · tu es · il/elle est · nous sommes · vous êtes · ils/elles sont\n직업을 말할 때는 관사 없이: Je suis étudiant.',
    examples: [{ text: 'Je suis coréen.', ko: '나는 한국 사람이에요.' }, { text: 'Elle est médecin.', ko: '그녀는 의사예요.' }],
  },
  zh: {
    explain: '(미리보기) 是(shì)는 "~이다"예요. 주어가 바뀌어도 모양이 그대로예요.\n我是 · 你是 · 他/她是 · 我们是\n부정은 不是. 형용사 앞에는 是를 쓰지 않아요(我很忙).',
    examples: [{ text: '我是韩国人。', ko: '나는 한국 사람이에요.', reading: 'wǒ shì Hánguó rén' }, { text: '他不是老师。', ko: '그는 선생님이 아니에요.', reading: 'tā bú shì lǎoshī' }],
  },
};
const PREVIEW_MINE: Record<Lang, Pick<LangEntry, 'text' | 'note' | 'reading'>> = {
  fr: { text: 'Je bois un café le matin.', note: '(미리보기) le matin: 아침에' },
  zh: { text: '我早上喝咖啡。', note: '(미리보기) 시간(早上)은 동사 앞에', reading: 'wǒ zǎoshang hē kāfēi' },
};
const langGoalOf = (lang: Lang): number => (lang === 'fr' ? settings.frenchGoal : settings.chineseGoal);
let langSeq = 0;
const langDb: Record<Lang, { about?: string; lesson?: LangLesson; entries: LangEntry[] }> = {
  fr: {
    about: '서울에 사는 개발자. 아침엔 커피, 주말엔 여행.',
    entries: [
      {
        pageId: id(900), lang: 'fr', origin: 'ai', text: 'J’ai un chat.', korean: '나는 고양이가 한 마리 있어요.', note: 'avoir: j’ai. chat는 남성 명사라 un',
        quizCount: 1, status: 'active', createdDate: addDays(today, -1), lastQuizzed: addDays(today, -1),
        box: 1, nextReview: today, missCount: 1, lastAttempted: addDays(today, -1), lastResult: 'wrong',
      },
    ],
  },
  zh: {
    entries: [
      {
        pageId: id(950), lang: 'zh', origin: 'ai', text: '我有一只猫。', reading: 'wǒ yǒu yì zhī māo', korean: '나는 고양이가 한 마리 있어요.', note: '有: 있다. 고양이의 양사는 只',
        quizCount: 1, status: 'active', createdDate: addDays(today, -1), lastQuizzed: addDays(today, -1),
        box: 1, nextReview: today, missCount: 1, lastAttempted: addDays(today, -1), lastResult: 'wrong',
      },
    ],
  },
};
function langGenerate(lang: Lang): void {
  const topic = GRAMMAR[lang][0];
  langDb[lang].lesson = { date: today, topicId: topic.id, title: topic.title, ...PREVIEW_LESSON[lang] };
  for (const [korean, text, note, context, contextKo, reading, contextReading] of SAMPLES[lang]) {
    const n = langSeq++;
    const again = langDb[lang].entries.some((x) => x.korean === korean);
    langDb[lang].entries.push({ pageId: id(1000 + n), lang, origin: 'ai', text, korean: again ? `${korean} (${n})` : korean, note, context, contextKo, reading, contextReading, grammar: topic.id, source: topic.title, quizCount: 0, status: 'active', createdDate: today });
  }
}
function langPayload(lang: Lang) {
  const db = langDb[lang];
  const attempted = new Set(day().langIds?.[lang] ?? []);
  const queue = pickLangEntries(db.entries, today).filter((e) => !attempted.has(e.pageId));
  return {
    lang, entries: db.entries, quizIds: queue.map((e) => e.pageId), retryIds: queue.filter((e) => isWritingRetryDue(e, today)).map((e) => e.pageId),
    doneToday: attempted.size, goal: langGoalOf(lang), lesson: db.lesson, about: db.about, canGenerate: true,
  };
}
function langRoute(lang: Lang, action: string, body: Record<string, any>): [number, unknown] {
  const db = langDb[lang];
  const e = db.entries.find((x) => x.pageId === body.pageId);
  switch (action) {
    case '': return [200, langPayload(lang)];
    case 'prepare': {
      const attempted = new Set(day().langIds?.[lang] ?? []);
      const size = sessionSize(langGoalOf(lang) || 5, attempted.size);
      if (db.entries.filter((x) => !attempted.has(x.pageId) && isFreshOrDue(x, today)).length < size) langGenerate(lang);
      return [200, { lang: langPayload(lang), size }];
    }
    case 'attempt': {
      if (!e) return [404, { error: '없는 문장이에요' }];
      const answer = String(body.answer ?? '');
      const match = matchesLangEntry(answer, e);
      if (e.lastQuizzed !== today) Object.assign(e, applyQuizSent(e, today));
      if (match || !answer.trim()) Object.assign(e, applyWritingResult(e, match, today) ?? {});
      const d = day();
      const ids = d.langIds?.[lang] ?? [];
      if (!ids.includes(e.pageId)) days.set(today, { ...d, langIds: { ...d.langIds, [lang]: [...ids, e.pageId] } });
      return [200, { entry: e, match, lang: langPayload(lang), today: todayPayload() }];
    }
    case 'review': {
      if (!e) return [404, { error: '없는 문장이에요' }];
      // 가짜 판정: 모범 문장의 첫 단어(중국어는 첫 글자)로 시작하면 correct, 아니면 minor
      const answer = String(body.answer ?? '').trim();
      const first = (x: string) => (lang === 'zh' ? [...x][0] : x.split(/\s+/)[0]) ?? '';
      const verdict = sameLangAnswer(first(answer), first(e.text)) ? 'correct' : 'minor';
      Object.assign(e, applyWritingResult(e, verdict === 'correct', today) ?? {});
      return [200, {
        entry: e,
        review: verdict === 'correct' ? { verdict, corrected: answer, korean: e.korean, fixes: [] } : {
          verdict, corrected: e.text, korean: e.korean, reading: e.reading,
          fixes: [{ from: first(answer), to: first(e.text), why: lang === 'zh' ? '(미리보기) 주어가 먼저 온다' : '(미리보기) je 뒤 모음은 j’로 줄인다' }],
          comment: lang === 'zh' ? '(미리보기) 시간은 동사 앞에' : '(미리보기) 명사의 성에 맞는 관사 고르기',
        },
        remaining: 149,
      }];
    }
    case 'add': {
      const entry: LangEntry = { pageId: id(2000 + langSeq++), lang, origin: 'mine', ...PREVIEW_MINE[lang], korean: String(body.korean).trim(), source: '내 문장', quizCount: 0, status: 'active', createdDate: today };
      db.entries.push(entry);
      return [200, { entry, repeated: false, lang: langPayload(lang) }];
    }
    case 'profile': db.about = String(body.about ?? '').trim() || undefined; return [200, { lang: langPayload(lang) }];
    case 'update': db.entries = db.entries.filter((x) => x.pageId !== body.pageId); return [200, { lang: langPayload(lang) }];
    default: return [404, { error: '없는 주소예요' }];
  }
}

const TECH = {
  lesson: { id: `lesson:k8s-03:${today}`, title: 'Deployment와 롤링 업데이트', track: '☸️ Kubernetes', sentDate: today, refs: ['https://kubernetes.io/docs/concepts/workloads/controllers/deployment/'] },
  articles: [
    { articleId: 'a1', url: 'https://example.com/1', title: 'DynamoDB 단일 테이블 설계를 다시 생각한다', category: 'cloud', score: 88, summary: '액세스 패턴이 바뀔 때 단일 테이블이 주는 비용과, 테이블을 나누는 기준을 사례로 정리한 글.', aiOpinion: 'hariesse 학습 테이블처럼 작은 서비스에는 pk/sk 한 벌이면 충분하다는 점을 확인해 준다.', deliveredAt: new Date().toISOString() },
    { articleId: 'a2', url: 'https://example.com/2', title: 'LLM 에이전트 평가: 무엇을, 어떻게 잴 것인가', category: 'dev-ai', score: 81, summary: '에이전트 평가를 과제 성공률·비용·안정성 세 축으로 나눠 설명한다.', discussionUrl: 'https://example.com/d', deliveredAt: new Date().toISOString() },
  ],
};

type Body = Record<string, any>;
function route(method: string, url: string, body: Body, authed: boolean): [number, unknown, string?] {
  if (url === '/api/login') return body.password === 'preview' ? [200, { ok: true }, 'hs=preview; Path=/; HttpOnly'] : [401, { error: '비밀번호가 달라요 (미리보기: preview)' }];
  if (url === '/api/logout') return [200, { ok: true }, 'hs=; Path=/; Max-Age=0'];
  if (!authed) return [401, { error: '로그인이 필요해요' }];
  const langUrl = /^\/api\/lang\/([a-z]{2})(?:\/([a-z]+))?$/.exec(url);
  if (langUrl) return isLang(langUrl[1]) ? langRoute(langUrl[1], langUrl[2] ?? '', body) : [404, { error: '아직 없는 언어예요' }];
  const v = () => vocab.find((e) => e.pageId === body.pageId)!;
  const w = () => writing.find((e) => e.pageId === body.pageId)!;
  switch (`${method} ${url}`) {
    case 'GET /api/today': return [200, todayPayload()];
    case 'GET /api/library': return [200, { vocab, writing, listening: [...listening].sort(byListeningOrder) }];
    case 'GET /api/tech': return [200, TECH];
    case 'POST /api/vocab/review': {
      const e = v();
      const due = e.status !== 'mastered' && e.nextReview !== undefined && e.nextReview <= today;
      if (!due && body.result === 'know') return [200, { entry: e, changed: false, ack: '연습으로만 봤어요 (복습 일정은 그대로)', today: todayPayload() }];
      const r = applyReview(e, body.result, today);
      Object.assign(e, r.fields);
      return [200, { entry: e, changed: r.changed, ack: r.ack, today: todayPayload() }];
    }
    case 'POST /api/vocab/check': {
      // 미리보기용 가짜 판정 — 실제로는 Bedrock이 해석을 본다. 뜻의 첫 두 글자가 들어 있으면 partial, 아니면 wrong
      const e = v();
      const answer = String(body.answer ?? '').trim();
      if (sameMeaning(answer, e.meaning)) return [200, { check: { verdict: 'correct' }, remaining: 150 }];
      const near = (e.meaning ?? '').slice(0, 2) !== '' && answer.includes((e.meaning ?? '').slice(0, 2));
      return [200, {
        check: near
          ? { verdict: 'partial', comment: '(미리보기) 방향은 맞아요. 다만 "줄이다"보다 "누그러뜨리다" 쪽 뉘앙스가 빠졌어요.' }
          : { verdict: 'wrong', comment: '(미리보기) 그 뜻은 다른 단어예요. 카드의 뜻과 비교해 보세요.' },
        remaining: 149,
      }];
    }
    case 'POST /api/vocab/update': {
      const e = v();
      Object.assign(e, body.fields ?? {}, body.action === 'master' ? { status: 'mastered', nextReview: undefined } : body.action === 'relearn' ? { status: 'learning', box: 1, nextReview: addDays(today, 1) } : {});
      return [200, { entry: e, today: todayPayload() }];
    }
    case 'POST /api/vocab/delete': vocab = vocab.filter((e) => e.pageId !== body.pageId); return [200, { ok: true, today: todayPayload() }];
    case 'POST /api/writing/attempt': {
      const e = w();
      const answer = String(body.answer ?? '');
      const match = sameWritingAnswer(answer, e.text);
      if (e.lastQuizzed !== today) Object.assign(e, applyQuizSent(e, today));
      if (match || !answer.trim()) Object.assign(e, applyWritingResult(e, match, today) ?? {});
      const d = day();
      if (!d.writingIds.includes(e.pageId)) days.set(today, { ...d, writingIds: [...d.writingIds, e.pageId] });
      return [200, { entry: e, match, today: todayPayload() }];
    }
    case 'POST /api/review': {
      // 미리보기용 가짜 AI 피드백 — 실제로는 Bedrock이 답을 본다.
      // 정답 문장의 단어를 전부 쓰면 correct, 아니면 minor (다시 쓰기 흐름을 볼 수 있게)
      const answer = String(body.answer ?? '').trim();
      const words = (s: string) => s.toLowerCase().match(/[a-z0-9']+/g) ?? [];
      const mine = new Set(words(answer));
      const verdict = w() && words(w().text).every((x) => mine.has(x)) ? 'correct' : 'minor';
      const entry = body.record === true && w() ? Object.assign(w(), applyWritingResult(w(), verdict === 'correct', today) ?? {}) : undefined;
      return [200, {
        entry,
        review: verdict === 'correct' ? { verdict, corrected: answer, korean: w()?.korean ?? '', fixes: [] } : {
          verdict,
          corrected: w()?.text ?? answer,
          korean: w()?.korean ?? '',
          fixes: [{ from: answer.split(' ')[0] ?? '', to: (w()?.text ?? '').split(' ')[0] ?? '', why: '(미리보기) 주어가 3인칭 단수라 동사에 -s' }],
          better: 'I have dance class at 8:30 tonight.',
          betterWhy: '(미리보기) 수업이 정해진 일정이면 관사 없이 dance class도 자연스러워요.',
          comment: '(미리보기) 셀 수 있는 단수 명사 앞에는 관사를 챙기기',
        },
        remaining: 149,
      }];
    }
    case 'POST /api/writing/update': {
      const e = w();
      Object.assign(e, body.fields ?? {}, body.action === 'exclude' ? { status: 'excluded' } : body.action === 'include' ? { status: 'active' } : {});
      return [200, { entry: e, today: todayPayload() }];
    }
    case 'POST /api/add': {
      const outcomes = String(body.text).split('\n').map((l) => l.trim()).filter(Boolean).map((input, i) => {
        if (/[가-힣]/.test(input.split('::')[0])) return { input, ok: false, error: '영어만 적어 주세요. 뜻을 같이 적으려면 "표현 :: 뜻"' };
        const pageId = id(Date.now() % 1e9 + i);
        if (body.target === 'listening') {
          const e: ListeningEntry = { pageId, text: input, source: 'Web', createdDate: today, seq: Date.now() * 100 + i };
          listening.push(e);
          return { input, ok: true, listening: e };
        }
        if (body.target === 'writing') {
          const e: WritingEntry = { pageId, text: input, korean: '(미리보기) 한국어 문제', quizCount: 0, status: 'active', source: 'Web', createdDate: today };
          writing.push(e);
          return { input, ok: true, writing: e };
        }
        const e: VocabEntry = { pageId, text: input.split('::')[0].trim(), meaning: input.split('::')[1]?.trim() ?? '(미리보기) 뜻', tags: [], box: 0, missCount: 0, status: 'learning', nextReview: addDays(today, 1), createdDate: today, origin: 'web' };
        vocab.push(e);
        return { input, ok: true, vocab: e };
      });
      return [200, { outcomes, today: todayPayload() }];
    }
    case 'POST /api/extract':
      // 미리보기용 가짜 — 실제로는 Bedrock이 캡처를 읽는다
      if (typeof body.image !== 'string' || !body.image) return [400, { error: '이미지가 필요해요' }];
      return [200, {
        lines: body.target === 'vocab'
          ? ['meticulous :: 꼼꼼한', 'come up with', 'substantial', 'in the long run', 'feasible', 'account for', 'prevalent']
          : ['The professor explains how coral reefs form.', 'Students are expected to submit their proposals by Friday.', 'What does the woman imply about the library?'],
        remaining: 39,
      }];
    case 'POST /api/listening/update': {
      const e = listening.find((x) => x.pageId === body.pageId);
      if (!e) return [404, { error: '없는 문장이에요' }];
      if (body.action === 'delete') {
        listening = listening.filter((x) => x.pageId !== body.pageId);
        return [200, { ok: true, today: todayPayload() }];
      }
      e.text = String(body.text ?? '').trim() || e.text;
      return [200, { entry: e, today: todayPayload() }];
    }
    case 'POST /api/checkin': {
      const d = day();
      if (body.kind === 'book') days.set(today, { ...d, book: { done: body.done !== false, memo: body.memo } });
      else days.set(today, { ...d, techIds: body.done === false ? d.techIds.filter((x) => x !== body.id) : [...new Set([...d.techIds, body.id])] });
      return [200, { today: todayPayload() }];
    }
    case 'POST /api/settings': settings = { ...normalizeSettings(body, settings), bookTitle: body.bookTitle || undefined } as typeof settings; return [200, { today: todayPayload() }];
    default: return [404, { error: '없는 주소예요' }];
  }
}

const dist = buildWebAssets();
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json; charset=utf-8' };

http
  .createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0];
    if (url.startsWith('/api/')) {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const [status, data, cookie] = route(req.method ?? 'GET', url, raw ? JSON.parse(raw) : {}, /hs=preview/.test(req.headers.cookie ?? ''));
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...(cookie ? { 'set-cookie': cookie } : {}) });
        res.end(JSON.stringify(data));
      });
      return;
    }
    const file = path.join(dist, url === '/' ? 'index.html' : path.basename(url));
    if (!fs.existsSync(file)) return void res.writeHead(404).end('not found');
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(PORT, () => console.log(`hariesse web preview: http://localhost:${PORT}  (비밀번호: preview)`));
