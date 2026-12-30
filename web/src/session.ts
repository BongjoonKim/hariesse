import { enterSubmits, h, type Child } from './dom';
import { act, api, go, langById, rerender, state, toast, upsertLang, upsertVocab, upsertWriting, vocabById, writingById } from './app';
import type { Lang, LangEntry, LangPayload, MeaningCheck, ReviewPayload, SentenceReview, TodayPayload, VocabCheckPayload, VocabEntry, WritingEntry } from '../../src/lib/web-types';
import { LANG_SPEC } from '../../src/domain/lang';
import { diffEdits, diffJoiner, diffWords, type DiffOp } from '../../src/domain/text-diff';

/** 문제 풀이 화면 — 단어 복습(플래시카드), Writing 영작, 외국어(프랑스어·중국어) 쓰기. 한 번에 하나만 진행한다. */

interface ReviewSession {
  kind: 'review';
  title: string;
  ids: string[];
  index: number;
  revealed: boolean;
  /** 직접 쓰는 해석 (안 쓰고 속으로 해도 된다) */
  answer: string;
  /** 쓴 해석의 AI 판정 — 해석을 써서 확인했을 때만 */
  check?: { answer: string; ai: MeaningCheck | 'loading' | { error: string } };
  know: number;
  forgot: number;
  busy: boolean;
}

interface WriteSession {
  kind: 'write';
  /** 있으면 외국어 쓰기 연습 — 문장·API만 다르고 화면과 다시 쓰기 규칙은 영작과 같다 */
  lang?: Lang;
  title: string;
  ids: string[];
  index: number;
  answer: string;
  result?: { match: boolean; entry: WritingEntry; ai?: SentenceReview | 'loading' | { error: string } };
  /** 지금 문장을 몇 번째 쓰는지 (다시 쓰기마다 +1) */
  tries: number;
  /** 다시 쓸 때 보여 줄 힌트 — 지난 시도에서 AI가 짚은 이유만 (고친 답은 숨긴다) */
  hints: string[];
  /** 첫 시도에 맞힌 문장 수 */
  firstTry: number;
  /** 다시 써서 맞힌 문장 수 */
  retried: number;
  /** 시작할 때 '다시 쓸 날'이었던 문장 (지난번에 틀린 것) */
  retryIds: Set<string>;
  busy: boolean;
}

let session: ReviewSession | WriteSession | undefined;

export function startReview(ids: string[], title: string): void {
  if (ids.length === 0) return toast('복습할 표현이 없어요');
  session = { kind: 'review', title, ids, index: 0, revealed: false, answer: '', know: 0, forgot: 0, busy: false };
  go('#/session');
}

export function startWriting(ids: string[], title: string, lang?: Lang): void {
  if (ids.length === 0) return toast('연습할 문장이 없어요');
  session = {
    kind: 'write',
    lang,
    title,
    ids,
    index: 0,
    answer: '',
    tries: 1,
    hints: [],
    firstTry: 0,
    retried: 0,
    retryIds: new Set((lang ? state.langs[lang]?.retryIds : state.today?.retryIds) ?? []),
    busy: false,
  };
  go('#/session');
}

/** 오늘 미션의 남은 분량만큼 (다 했으면 밀린 것 전부). */
export function startDueReview(): void {
  const t = state.today;
  if (!t) return;
  const m = t.missions.find((x) => x.id === 'vocab');
  const left = m ? m.goal - m.done : 0;
  startReview(left > 0 ? t.dueIds.slice(0, left) : t.dueIds, '오늘의 복습');
}

export function startDailyWriting(): void {
  const t = state.today;
  if (!t) return;
  const m = t.missions.find((x) => x.id === 'writing');
  const left = m ? m.goal - m.done : 0;
  startWriting(t.quizIds.slice(0, left > 0 ? left : t.settings.writingGoal || 5), '오늘의 영작');
}

function close(): void {
  const back = session?.kind === 'write' && session.lang ? `#/${session.lang}` : '#/';
  session = undefined;
  go(back);
}

function top(s: ReviewSession | WriteSession): HTMLElement {
  return h(
    'div',
    { class: 'session-top' },
    h('button', { class: 'x', 'aria-label': '그만하기', onclick: close }, '✕'),
    h('div', { class: 'bar' }, h('i', { style: `width:${Math.round((s.index / s.ids.length) * 100)}%` })),
    h('span', { class: 'small muted' }, `${Math.min(s.index + 1, s.ids.length)} / ${s.ids.length}`)
  );
}

export function sessionView(): Child {
  if (!session) {
    return h('div', { class: 'card center stack' }, h('p', null, '진행 중인 연습이 없어요.'), h('button', { class: 'btn', onclick: close }, '오늘로'));
  }
  if (session.index >= session.ids.length) return finished(session);
  return session.kind === 'review' ? reviewCard(session) : writeCard(session);
}

function finished(s: ReviewSession | WriteSession): Child {
  const t = state.today;
  const more = s.kind === 'review' ? t?.dueIds.length ?? 0 : 0;
  return h(
    'div',
    { class: 'card center stack' },
    h('div', { style: 'font-size:56px' }, t?.summary.complete ? '🎉' : '💪'),
    h('h2', null, t?.summary.complete ? '오늘 미션 완료!' : `${s.title} 끝`),
    h(
      'p',
      { class: 'muted' },
      s.kind === 'review' ? `알아요 ${s.know} · 몰라요 ${s.forgot}` : writeSummary(s)
    ),
    s.kind === 'write' && s.ids.length - s.firstTry > 0 && h('p', { class: 'small muted' }, '🔁 한 번에 못 맞힌 문장은 내일 다시 나와요. 맞히면 3·7·14·30일 뒤로 점점 미뤄요.'),
    more > 0 && h('button', { class: 'btn ghost', onclick: () => startReview(state.today!.dueIds, '밀린 복습') }, `밀린 ${more}개 더 하기`),
    h('button', { class: 'btn', onclick: close }, s.kind === 'write' && s.lang ? '돌아가기' : '오늘로 돌아가기')
  );
}

// ---------------------------------------------------------------- 단어 복습

function reviewCard(s: ReviewSession): Child {
  const entry = vocabById(s.ids[s.index]);
  if (!entry) {
    s.index++;
    return sessionView();
  }
  const long = entry.kind === 'sentence' || entry.text.length > 28;
  // 해석을 썼으면 AI가 맞는지 봐 주고, 안 썼으면(속으로 했으면) 뜻만 보여 준다
  const confirm = () => {
    s.revealed = true;
    if (s.answer.trim()) void askMeaning(s, entry.pageId, s.answer.trim());
    rerender();
  };
  const ai = s.check?.ai;
  const verdict = meaningVerdict(s);
  return [
    top(s),
    h(
      'div',
      { class: 'card flash' },
      h('div', { class: `term${long ? ' long' : ''}`, lang: 'en' }, entry.text),
      h('div', { class: 'meta' }, [entry.pos, entry.pronunciation, entry.missCount > 0 && `헷갈림 ${entry.missCount}`].filter(Boolean).join(' · ')),
      s.revealed
        ? [s.check && meaningFeedback(s.check), vocabAnswer(entry)]
        : h('textarea', {
            id: 'answer',
            rows: 2,
            placeholder: '해석을 써 보세요 (속으로 했으면 그냥 뜻 보기)',
            spellcheck: false,
            value: s.answer,
            oninput: (e: Event) => (s.answer = (e.target as HTMLTextAreaElement).value),
            enterkeyhint: 'send',
            // Enter = 확인 (빈 칸이면 뜻만 보기), Shift+Enter = 줄바꿈. 한글 조합 중의 Enter는 조합 확정이라 건드리지 않는다
            onkeydown: (e: KeyboardEvent) => {
              if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
              e.preventDefault();
              if (!e.repeat) confirm();
            },
          })
    ),
    !s.revealed
      ? h(
          'div',
          { class: 'duo' },
          h('button', { class: 'btn ghost', onclick: () => ((s.answer = ''), confirm()) }, '뜻 보기'),
          h('button', { class: 'btn', onclick: confirm }, '✍️ 해석 확인')
        )
      : ai === 'loading'
        ? null // AI 판정이 올 때까지 넘어가는 버튼을 숨긴다 (영작과 같은 규칙)
        : h(
            'div',
            { class: 'duo' },
            // AI 판정이 있으면 그쪽 버튼을 눈에 띄게 — 누르는 건 사용자다 (판정이 틀릴 수 있다)
            h('button', { class: `btn ${verdict === 'correct' ? 'ghost' : 'bad'}`, disabled: s.busy, onclick: () => void answerReview(s, entry, 'forgot') }, '❌ 몰라요'),
            h('button', { class: `btn${verdict && verdict !== 'correct' ? ' ghost' : ''}`, disabled: s.busy, onclick: () => void answerReview(s, entry, 'know') }, '✅ 알아요')
          ),
  ];
}

/** 쓴 해석의 AI 판정 (판정 중·오류·안 썼으면 undefined) */
function meaningVerdict(s: ReviewSession): MeaningCheck['verdict'] | undefined {
  const ai = s.check?.ai;
  return typeof ai === 'object' && 'verdict' in ai ? ai.verdict : undefined;
}

const MEANING_LABEL: Record<MeaningCheck['verdict'], [tag: string, text: string]> = {
  correct: ['correct', '✅ 맞아요'],
  partial: ['minor', '✏️ 조금 달라요'],
  wrong: ['wrong', '❌ 뜻이 달라요'],
};

function meaningFeedback(check: NonNullable<ReviewSession['check']>): HTMLElement {
  const ai = check.ai;
  const judged = typeof ai === 'object' && 'verdict' in ai ? ai : undefined;
  return h(
    'div',
    { class: 'ai-box mine-meaning' },
    h(
      'div',
      { class: 'ai-head' },
      h('span', { class: 'small muted' }, '내가 쓴 해석'),
      judged && h('span', { class: `tag ${MEANING_LABEL[judged.verdict][0]}` }, MEANING_LABEL[judged.verdict][1])
    ),
    h('div', { class: 'typed' }, check.answer),
    ai === 'loading' && h('div', { class: 'muted small' }, '🤖 AI가 해석을 보는 중…'),
    typeof ai === 'object' && 'error' in ai && h('div', { class: 'muted small' }, `🤖 AI 판정을 못 받았어요: ${ai.error} — 아래 뜻과 비교해서 직접 골라 주세요.`),
    judged?.comment && h('div', { class: 'note' }, `🤖 ${judged.comment}`)
  );
}

async function askMeaning(s: ReviewSession, pageId: string, answer: string): Promise<void> {
  const check: NonNullable<ReviewSession['check']> = { answer, ai: 'loading' };
  s.check = check;
  try {
    check.ai = (await api<VocabCheckPayload>('/vocab/check', { pageId, answer })).check;
  } catch (err) {
    check.ai = { error: (err as Error).message };
  }
  // 그 사이 다음 카드로 넘어갔으면 화면을 다시 그리지 않는다
  if (s.check === check) rerender();
}

export function vocabAnswer(entry: VocabEntry): HTMLElement {
  return h(
    'div',
    { class: 'answer' },
    h('div', { class: 'meaning' }, entry.meaning ?? '(아직 뜻이 없어요)'),
    entry.example && h('div', { class: 'ex', lang: 'en' }, entry.example),
    entry.synonyms && h('div', { class: 'small muted' }, `≈ ${entry.synonyms}`),
    entry.note && h('div', { class: 'note' }, entry.note)
  );
}

async function answerReview(s: ReviewSession, entry: VocabEntry, result: 'know' | 'forgot'): Promise<void> {
  if (s.busy) return;
  s.busy = true;
  rerender();
  const res = await act<{ entry: VocabEntry; ack: string; today: TodayPayload }>('/vocab/review', { pageId: entry.pageId, result });
  s.busy = false;
  if (res) {
    upsertVocab(res.entry);
    toast(res.ack);
    s[result]++;
    s.index++;
    s.revealed = false;
    s.answer = '';
    s.check = undefined;
  }
  rerender();
}

// ---------------------------------------------------------------- Writing 영작

function writeSummary(s: WriteSession): string {
  const parts = [`${s.ids.length}문장 중 한 번에 맞힌 것 ${s.firstTry}`];
  if (s.retried) parts.push(`다시 써서 맞힌 것 ${s.retried}`);
  return parts.join(' · ');
}

/** 이번 결과가 '맞음'인지: 정답과 같거나 AI가 correct. 아직 판정 중이면 undefined. */
function passedOf(r: NonNullable<WriteSession['result']>, answer: string): boolean | undefined {
  if (r.match) return true;
  if (!answer.trim()) return false;
  if (r.ai === undefined || r.ai === 'loading') return undefined;
  if (!('verdict' in r.ai)) return undefined; // AI 오류 — 판정 못 함
  return r.ai.verdict === 'correct';
}

/** 다시 쓸 날을 사람 말로 ("내일", "12월 18일") */
function whenLabel(date: string, today: string | undefined): string {
  const days = today ? Math.round((Date.parse(date) - Date.parse(today)) / 86400000) : NaN;
  if (days === 1) return '내일';
  const [, m, d] = date.split('-').map(Number);
  return `${m}월 ${d}일`;
}

/** 모범 문장 소리 내어 듣기 (브라우저 음성 합성 — 그 언어 음성이 없는 기기에서는 버튼을 안 보인다) */
function speak(text: string, locale: string): void {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = locale;
  u.rate = 0.9;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}
const canSpeak = (): boolean => typeof window.speechSynthesis !== 'undefined';

/** 자판에 없는 글자 — 누르면 입력칸의 커서 자리에 들어간다 */
const ACCENTS: Record<Lang, string[]> = {
  fr: ['é', 'è', 'ê', 'à', 'â', 'ç', 'ù', 'û', 'î', 'ô', 'œ', '’'],
  // 중국어는 병음 자판(IME)으로 쓴다 — 자판에서 찾기 번거로운 전각 문장부호만
  zh: ['。', '，', '？', '！'],
};

function accentBar(s: WriteSession, lang: Lang): HTMLElement {
  const insert = (ch: string) => {
    const el = document.getElementById('answer') as HTMLTextAreaElement | null;
    if (!el) return;
    const at = el.selectionStart ?? el.value.length;
    el.value = el.value.slice(0, at) + ch + el.value.slice(el.selectionEnd ?? at);
    s.answer = el.value;
    el.focus();
    el.setSelectionRange(at + ch.length, at + ch.length);
  };
  return h(
    'div',
    { class: 'accents', 'aria-label': '자판에 없는 글자 넣기' },
    // mousedown을 막아 입력칸의 포커스(휴대폰 자판)가 닫히지 않게 한다
    ACCENTS[lang].map((ch) => h('button', { type: 'button', lang, onmousedown: (e: Event) => e.preventDefault(), onclick: () => insert(ch) }, ch))
  );
}

function writeCard(s: WriteSession): Child {
  const lang = s.lang;
  const entry: (WritingEntry & Partial<LangEntry>) | undefined = lang ? langById(lang, s.ids[s.index]) : writingById(s.ids[s.index]);
  const base = lang ? `/lang/${lang}` : '/writing';
  const textLang = lang ?? 'en';
  if (!entry) {
    s.index++;
    return sessionView();
  }
  const next = () => {
    s.index++;
    s.answer = '';
    s.result = undefined;
    s.tries = 1;
    s.hints = [];
    rerender();
  };
  // 다시 쓰기: 정답·고친 문장은 숨기고 한국어 + AI가 짚은 이유만 힌트로 남긴다
  const retry = () => {
    const ai = s.result?.ai;
    s.hints = typeof ai === 'object' && 'verdict' in ai ? ai.fixes.map((f) => f.why).filter(Boolean) : [];
    s.tries++;
    s.answer = '';
    s.result = undefined;
    rerender();
    document.getElementById('answer')?.focus();
  };
  if (s.result) {
    const model = s.result.entry.text;
    const ai = s.result.ai;
    const aiCorrect = typeof ai === 'object' && 'verdict' in ai && ai.verdict === 'correct';
    const passed = passedOf(s.result, s.answer);
    const diff = diffWords(s.answer, model);
    const verdict = s.result.match
      ? s.tries > 1 ? '✅ 다시 써서 맞혔어요' : '✅ 그대로 썼어요'
      : aiCorrect
        ? s.tries > 1 ? '✅ 다시 써서 맞혔어요 (표현은 달라요)' : '✅ 맞게 썼어요 (표현은 달라요)'
        : s.answer.trim() ? '👀 비교해 보세요' : '정답';
    const nextReview = s.result.entry.nextReview;
    const schedule =
      passed === undefined
        ? undefined
        : nextReview
          ? `📅 ${whenLabel(nextReview, state.today?.date)} 다시 써 볼게요`
          : passed && s.retryIds.has(entry.pageId)
            ? '🎓 이 문장은 이제 다시 쓰기 목록에서 빠져요'
            : undefined;
    const last = s.index + 1 >= s.ids.length;
    // 틀렸거나, AI 판정을 못 받았으면(오류) 다시 써 볼 수 있다
    const canRetry = passed === false || (typeof ai === 'object' && !('verdict' in ai));
    // 그대로 쓰지 못한 답은 AI 판정이 올 때까지 넘어가는 버튼을 숨긴다 — 피드백을 보기 전에 다음·끝내기를 눌러 버리지 않게 (사용자 요청 2026-12-24)
    const waiting = ai === 'loading';
    const reading = (s.result.entry as Partial<LangEntry>).reading;
    const sep = diffJoiner(model);
    return [
      top(s),
      h(
        'div',
        { class: 'card stack' },
        h('p', { class: 'muted small' }, entry.korean),
        entry.context && h('p', { class: 'small', lang: textLang }, `🗣 ${entry.context}`),
        h('div', { class: `verdict${s.result.match || aiCorrect ? ' good' : ''}` }, verdict),
        h(
          'div',
          { class: 'model', lang: textLang },
          diff.model.map((w) => [w.hit ? w.text : h('mark', null, w.text), sep]),
          sep === '' && ' ',
          lang && canSpeak() && h('button', { class: 'speak', type: 'button', 'aria-label': '모범 문장 듣기', onclick: () => speak(model, LANG_SPEC[lang].locale) }, '🔊')
        ),
        reading && h('div', { class: 'reading small muted' }, reading),
        s.answer.trim() && !s.result.match && h('div', { class: 'mine', lang: textLang }, '내가 쓴 것: ', diff.mine.map((w) => [w.hit ? w.text : h('s', null, w.text), diffJoiner(s.answer)])),
        ai && aiFeedback(ai, s.answer, textLang),
        entry.note && h('div', { class: 'answer' }, h('div', { class: 'note' }, `📒 문장 메모: ${entry.note}`)),
        schedule && h('div', { class: 'small muted' }, schedule)
      ),
      waiting
        ? null
        : canRetry
        ? h(
            'div',
            { class: 'duo', style: 'margin-top:16px' },
            h('button', { class: 'btn ghost', onclick: next }, last ? '끝내기' : '넘어가기'),
            h('button', { class: 'btn', id: 'next', onclick: retry }, '✍️ 다시 쓰기')
          )
        : h(
            'button',
            { class: 'btn block', style: 'margin-top:16px', id: 'next', onclick: next },
            last ? '끝내기' : '다음'
          ),
    ];
  }
  const submit = async () => {
    if (s.busy) return;
    s.busy = true;
    rerender();
    const res = await act<{ entry: WritingEntry; match: boolean; today: TodayPayload; lang?: LangPayload }>(`${base}/attempt`, { pageId: entry.pageId, answer: s.answer });
    s.busy = false;
    if (res) {
      if (lang) upsertLang(res.entry as LangEntry);
      else upsertWriting(res.entry);
      s.result = { match: res.match, entry: res.entry };
      if (res.match) countPass(s);
      // 그대로 쓰지 않았으면 AI가 판정하고 틀린 곳과 더 나은 영작을 알려 준다 (빈 답 = 모르겠어요는 제외)
      else if (s.answer.trim()) void askAi(s, s.result, entry.pageId);
    }
    rerender();
  };
  return [
    top(s),
    h(
      'div',
      { class: 'card stack' },
      (entry.source || s.retryIds.has(entry.pageId) || s.tries > 1) &&
        h(
          'span',
          { class: 'small muted' },
          [s.tries > 1 ? `✍️ ${s.tries}번째 시도` : s.retryIds.has(entry.pageId) ? '🔁 지난번에 틀린 문장' : '', entry.source]
            .filter(Boolean)
            .join(' · ')
        ),
      entry.context &&
        h(
          'div',
          { class: 'bubble' },
          h('div', { lang: textLang }, `🗣 ${entry.context}`),
          entry.contextReading && h('div', { class: 'reading small muted' }, entry.contextReading),
          entry.contextKo && h('div', { class: 'small muted' }, entry.contextKo)
        ),
      entry.context && h('span', { class: 'small muted' }, '이렇게 대답해 보세요'),
      h('div', { class: 'prompt' }, entry.korean),
      s.hints.length > 0 &&
        h('ul', { class: 'fixes small' }, s.hints.map((why) => h('li', null, `💡 ${why}`))),
      h('textarea', {
        id: 'answer',
        lang: textLang,
        rows: 3,
        placeholder: lang ? `${LANG_SPEC[lang].name}로 써 보세요${LANG_SPEC[lang].reading ? ` (${LANG_SPEC[lang].reading}으로 써도 돼요)` : ''}` : '영어로 써 보세요',
        autocapitalize: 'sentences',
        spellcheck: false,
        value: s.answer,
        oninput: (e: Event) => (s.answer = (e.target as HTMLTextAreaElement).value),
        // 모바일 자판의 줄바꿈 키도 '보내기'로 보이게
        enterkeyhint: 'send',
        // Enter = 확인, Shift+Enter = 줄바꿈. 빈 칸의 Enter는 무시 — '모르겠어요'(틀림)로 기록되지 않게
        onkeydown: enterSubmits(() => void submit()),
      }),
      lang && accentBar(s, lang)
    ),
    h(
      'div',
      { class: 'duo' },
      h(
        'button',
        {
          class: 'btn ghost',
          disabled: s.busy,
          onclick: () => {
            s.answer = '';
            void submit();
          },
        },
        '모르겠어요'
      ),
      h('button', { class: 'btn', disabled: s.busy, onclick: () => void submit() }, '확인')
    ),
  ];
}

async function askAi(s: WriteSession, result: NonNullable<WriteSession['result']>, pageId: string): Promise<void> {
  result.ai = 'loading';
  try {
    // record: 판정을 다시 쓰기 일정에 반영한다 (그날의 첫 판정만 — 서버가 정한다)
    const res = await api<ReviewPayload>(s.lang ? `/lang/${s.lang}/review` : '/review', { pageId, answer: s.answer, record: true });
    result.ai = res.review;
    if (res.entry) {
      if (s.lang) upsertLang(res.entry as LangEntry);
      else upsertWriting(res.entry);
      result.entry = res.entry;
    }
    if (res.review.verdict === 'correct') countPass(s);
  } catch (err) {
    result.ai = { error: (err as Error).message };
  }
  // 그 사이 다음 문제로 넘어갔으면 화면을 다시 그리지 않는다
  if (s.result === result) rerender();
}

function countPass(s: WriteSession): void {
  if (s.tries > 1) s.retried++;
  else s.firstTry++;
}

/** 내 문장 그대로 두고 고칠 단어는 빨간 줄, 단어가 빠진 자리는 ‸ 표시. */
function mineWithMistakes(edits: DiffOp[], sep: string): Child[] {
  const out: Child[] = [];
  edits.forEach((o, k) => {
    if (o.op === 'same') out.push(o.text, sep);
    else if (o.op === 'del') out.push(h('mark', { class: 'bad' }, o.text), sep);
    // 바뀐 구간에 내가 쓴 말 없이 고친 말만 있으면 = 빠뜨린 자리
    else if (edits[k - 1]?.op !== 'del' && edits[k - 1]?.op !== 'ins') out.push(h('span', { class: 'miss', title: '여기에 빠진 말이 있어요' }, '‸'), ' ');
  });
  return out;
}

const VERDICT_LABEL: Record<SentenceReview['verdict'], string> = {
  correct: '✅ 맞아요',
  minor: '✏️ 거의 맞아요',
  wrong: '❌ 뜻이 달라요',
};

function aiFeedback(ai: SentenceReview | 'loading' | { error: string }, answer: string, textLang = 'en'): HTMLElement {
  if (ai === 'loading') return h('div', { class: 'ai-box muted small' }, '🤖 AI가 내 문장을 보는 중…');
  if (!('verdict' in ai)) return h('div', { class: 'ai-box muted small' }, `🤖 AI 피드백을 못 받았어요: ${ai.error}`);
  // 프랑스어는 맞은 답(correct)에도 악센트를 바로잡은 문장이 올 수 있다 — 그것도 보여 준다 (중국어는 병음 → 한자)
  const edits = ai.corrected.trim() !== answer.trim() ? diffEdits(answer, ai.corrected) : undefined;
  const mineSep = diffJoiner(answer);
  const fixedSep = diffJoiner(ai.corrected);
  return h(
    'div',
    { class: 'ai-box' },
    h('div', { class: 'ai-head' }, h('b', null, '🤖 AI 피드백'), h('span', { class: `tag ${ai.verdict}` }, VERDICT_LABEL[ai.verdict])),
    edits &&
      edits.some((o) => o.op !== 'same') &&
      h(
        'div',
        { class: 'ai-sec' },
        h('div', { class: 'small muted' }, '내 문장에서 틀린 곳'),
        h('div', { class: 'model edits', lang: textLang }, mineWithMistakes(edits, mineSep)),
        h('div', { class: 'small muted' }, '이렇게 고치면 돼요'),
        h('div', { class: 'model', lang: textLang }, edits.filter((o) => o.op !== 'del').map((o) => [o.op === 'ins' ? h('mark', null, o.text) : o.text, fixedSep])),
        ai.reading && h('div', { class: 'reading small muted' }, ai.reading)
      ),
    ai.fixes.length > 0 &&
      h(
        'ul',
        { class: 'fixes' },
        ai.fixes.map((f) =>
          h(
            'li',
            null,
            h('span', { lang: textLang }, f.from ? h('s', null, f.from) : h('span', { class: 'muted' }, '(빠짐)'), ' → ', h('b', null, f.to || '(삭제)')),
            f.why && h('div', { class: 'small muted' }, f.why)
          )
        )
      ),
    ai.better &&
      h(
        'div',
        { class: 'ai-sec' },
        h('div', { class: 'small muted' }, '✨ 이렇게 쓰면 더 자연스러워요'),
        h('div', { class: 'better', lang: textLang }, ai.better),
        ai.betterReading && h('div', { class: 'reading small muted' }, ai.betterReading),
        ai.betterWhy && h('div', { class: 'small' }, ai.betterWhy)
      ),
    ai.comment && h('div', { class: 'note' }, `📌 ${ai.comment}`)
  );
}

/**
 * 복습 화면 단축키 (입력칸 밖에서): Space/Enter = 뜻 보기, ←/1 = 몰라요, →/2 = 알아요, 해석을 써서 판정을 받았으면 Enter = AI 판정대로.
 * 영작 결과 화면에서는 Enter = 다음.
 */
export function sessionKey(e: KeyboardEvent): void {
  if (!session || !location.hash.startsWith('#/session') || session.index >= session.ids.length) return;
  if (session.kind === 'write') {
    if (session.result && e.key === 'Enter') {
      e.preventDefault(); // 다시 쓰기로 입력칸에 포커스가 가도 줄바꿈이 들어가지 않게
      document.getElementById('next')?.click();
    }
    return;
  }
  const entry = vocabById(session.ids[session.index]);
  if (!entry) return;
  if (!session.revealed) {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      session.revealed = true;
      rerender();
    }
  } else if (session.check?.ai === 'loading') return;
  else if (e.key === 'Enter' && !e.repeat && meaningVerdict(session)) void answerReview(session, entry, meaningVerdict(session) === 'correct' ? 'know' : 'forgot');
  else if (e.key === 'ArrowLeft' || e.key === '1') void answerReview(session, entry, 'forgot');
  else if (e.key === 'ArrowRight' || e.key === '2') void answerReview(session, entry, 'know');
}

export function focusSession(): void {
  if (session?.kind === 'write' && !session.result) document.getElementById('answer')?.focus();
  // 단어 복습도 해석을 바로 쓸 수 있게 (안 쓰고 Enter를 누르면 뜻만 본다)
  if (session?.kind === 'review' && !session.revealed) document.getElementById('answer')?.focus();
}
