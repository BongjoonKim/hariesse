import { h, type Child } from './dom';
import { act, api, go, rerender, state, toast, upsertVocab, upsertWriting, vocabById, writingById } from './app';
import type { ReviewPayload, SentenceReview, TodayPayload, VocabEntry, WritingEntry } from '../../src/lib/web-types';

/** 문제 풀이 화면 — 단어 복습(플래시카드)과 Writing 영작. 한 번에 하나만 진행한다. */

interface ReviewSession {
  kind: 'review';
  title: string;
  ids: string[];
  index: number;
  revealed: boolean;
  know: number;
  forgot: number;
  busy: boolean;
}

interface WriteSession {
  kind: 'write';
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
  session = { kind: 'review', title, ids, index: 0, revealed: false, know: 0, forgot: 0, busy: false };
  go('#/session');
}

export function startWriting(ids: string[], title: string): void {
  if (ids.length === 0) return toast('연습할 문장이 없어요');
  session = {
    kind: 'write',
    title,
    ids,
    index: 0,
    answer: '',
    tries: 1,
    hints: [],
    firstTry: 0,
    retried: 0,
    retryIds: new Set(state.today?.retryIds ?? []),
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
  session = undefined;
  go('#/');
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
    h('button', { class: 'btn', onclick: close }, '오늘로 돌아가기')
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
  const reveal = () => {
    s.revealed = true;
    rerender();
  };
  return [
    top(s),
    h(
      'div',
      { class: 'card flash' },
      h('div', { class: `term${long ? ' long' : ''}`, lang: 'en' }, entry.text),
      h('div', { class: 'meta' }, [entry.pos, entry.pronunciation, entry.missCount > 0 && `헷갈림 ${entry.missCount}`].filter(Boolean).join(' · ')),
      s.revealed ? vocabAnswer(entry) : h('p', { class: 'muted small' }, '뜻을 떠올려 보고 확인하세요')
    ),
    s.revealed
      ? h(
          'div',
          { class: 'duo' },
          h('button', { class: 'btn bad', disabled: s.busy, onclick: () => void answerReview(s, entry, 'forgot') }, '❌ 몰라요'),
          h('button', { class: 'btn', disabled: s.busy, onclick: () => void answerReview(s, entry, 'know') }, '✅ 알아요')
        )
      : h('button', { class: 'btn block', style: 'margin-top:16px', onclick: reveal }, '뜻 보기'),
  ];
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

function writeCard(s: WriteSession): Child {
  const entry = writingById(s.ids[s.index]);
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
    return [
      top(s),
      h(
        'div',
        { class: 'card stack' },
        h('p', { class: 'muted small' }, entry.korean),
        h('div', { class: `verdict${s.result.match || aiCorrect ? ' good' : ''}` }, verdict),
        h('div', { class: 'model', lang: 'en' }, diff.model.map((w) => [w.hit ? w.text : h('mark', null, w.text), ' '])),
        s.answer.trim() && !s.result.match && h('div', { class: 'mine', lang: 'en' }, '내가 쓴 것: ', diff.mine.map((w) => [w.hit ? w.text : h('s', null, w.text), ' '])),
        ai && aiFeedback(ai, s.answer),
        entry.note && h('div', { class: 'answer' }, h('div', { class: 'note' }, `📒 문장 메모: ${entry.note}`)),
        schedule && h('div', { class: 'small muted' }, schedule)
      ),
      canRetry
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
    const res = await act<{ entry: WritingEntry; match: boolean; today: TodayPayload }>('/writing/attempt', { pageId: entry.pageId, answer: s.answer });
    s.busy = false;
    if (res) {
      upsertWriting(res.entry);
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
      h('div', { class: 'prompt' }, entry.korean),
      s.hints.length > 0 &&
        h('ul', { class: 'fixes small' }, s.hints.map((why) => h('li', null, `💡 ${why}`))),
      h('textarea', {
        id: 'answer',
        lang: 'en',
        rows: 3,
        placeholder: '영어로 써 보세요',
        autocapitalize: 'sentences',
        spellcheck: false,
        value: s.answer,
        oninput: (e: Event) => (s.answer = (e.target as HTMLTextAreaElement).value),
        onkeydown: (e: KeyboardEvent) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit();
        },
      })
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
    const res = await api<ReviewPayload>('/review', { pageId, answer: s.answer, record: true });
    result.ai = res.review;
    if (res.entry) {
      upsertWriting(res.entry);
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

const VERDICT_LABEL: Record<SentenceReview['verdict'], string> = {
  correct: '✅ 맞아요',
  minor: '✏️ 거의 맞아요',
  wrong: '❌ 뜻이 달라요',
};

function aiFeedback(ai: SentenceReview | 'loading' | { error: string }, answer: string): HTMLElement {
  if (ai === 'loading') return h('div', { class: 'ai-box muted small' }, '🤖 AI가 내 영작을 보는 중…');
  if (!('verdict' in ai)) return h('div', { class: 'ai-box muted small' }, `🤖 AI 피드백을 못 받았어요: ${ai.error}`);
  const fixed = ai.verdict !== 'correct' && ai.corrected.trim() !== answer.trim() ? diffWords(answer, ai.corrected) : undefined;
  return h(
    'div',
    { class: 'ai-box' },
    h('div', { class: 'ai-head' }, h('b', null, '🤖 AI 피드백'), h('span', { class: `tag ${ai.verdict}` }, VERDICT_LABEL[ai.verdict])),
    fixed && h('div', { class: 'ai-sec' }, h('div', { class: 'small muted' }, '내 문장을 고치면'), h('div', { class: 'model', lang: 'en' }, fixed.model.map((w) => [w.hit ? w.text : h('mark', null, w.text), ' ']))),
    ai.fixes.length > 0 &&
      h(
        'ul',
        { class: 'fixes' },
        ai.fixes.map((f) =>
          h(
            'li',
            null,
            h('span', { lang: 'en' }, f.from ? h('s', null, f.from) : h('span', { class: 'muted' }, '(빠짐)'), ' → ', h('b', null, f.to || '(삭제)')),
            f.why && h('div', { class: 'small muted' }, f.why)
          )
        )
      ),
    ai.better &&
      h(
        'div',
        { class: 'ai-sec' },
        h('div', { class: 'small muted' }, '✨ 이렇게 쓰면 더 자연스러워요'),
        h('div', { class: 'better', lang: 'en' }, ai.better),
        ai.betterWhy && h('div', { class: 'small' }, ai.betterWhy)
      ),
    ai.comment && h('div', { class: 'note' }, `📌 ${ai.comment}`)
  );
}

const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9']/g, '');

/** 띄어쓰기만 다른 두 단어(8:30 PM ↔ 8:30PM)를 한 덩어리로 합친다 — 애매한 띄어쓰기를 틀렸다고 표시하지 않게. */
function joinSplit(tokens: string[], other: string[]): string[] {
  const keys = new Set(other.map(norm));
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const n = tokens[i + 1];
    if (n !== undefined && !keys.has(norm(t)) && keys.has(norm(t + n))) {
      out.push(`${t} ${n}`);
      i++;
    } else out.push(t);
  }
  return out;
}

/** 단어 단위 비교 (LCS). model에서 hit=false = 내가 빠뜨리거나 다르게 쓴 단어, mine에서 hit=false = 정답에 없는 단어. */
export function diffWords(mine: string, model: string): { mine: { text: string; hit: boolean }[]; model: { text: string; hit: boolean }[] } {
  const rawA = mine.trim().split(/\s+/).filter(Boolean);
  const b = joinSplit(model.trim().split(/\s+/).filter(Boolean), rawA);
  const a = joinSplit(rawA, b);
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = norm(a[i]) === norm(b[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const hitA = new Array<boolean>(a.length).fill(false);
  const hitB = new Array<boolean>(b.length).fill(false);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (norm(a[i]) === norm(b[j])) {
      hitA[i++] = true;
      hitB[j++] = true;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  }
  return { mine: a.map((text, i) => ({ text, hit: hitA[i] })), model: b.map((text, i) => ({ text, hit: hitB[i] })) };
}

/** 복습 화면 단축키: Space/Enter = 뜻 보기, ←/1 = 몰라요, →/2 = 알아요. 영작 결과 화면에서는 Enter = 다음. */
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
  } else if (e.key === 'ArrowLeft' || e.key === '1') void answerReview(session, entry, 'forgot');
  else if (e.key === 'ArrowRight' || e.key === '2') void answerReview(session, entry, 'know');
}

export function focusSession(): void {
  if (session?.kind === 'write' && !session.result) document.getElementById('answer')?.focus();
}
