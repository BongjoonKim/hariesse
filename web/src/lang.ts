import { enterSubmits, h, md, type Child } from './dom';
import { act, api, rerender, state, toast } from './app';
import { startWriting } from './session';
import { LANG_SPEC } from '../../src/domain/lang';
import type { Lang, LangEntry, LangPayload } from '../../src/lib/web-types';

/**
 * 외국어 쓰기 연습 탭 (프랑스어·중국어) — 언어마다 탭이 하나씩이고 화면은 같다. TOEFL과 별개 — 내 일상을 그 언어로 직접 써 보고 AI가 봐 준다.
 * 오늘의 N문장(문법 주제 1개 + 내 생활에 맞춘 문장·짧은 대화)은 AI가 만들고, 하고 싶은 말을 한국어로 등록하면 문제로 들어간다.
 */

interface Ui {
  loading: boolean;
  /** 문제를 만드는 중 (Bedrock 10초쯤) */
  preparing: boolean;
  adding: boolean;
  addText: string;
  aboutOpen: boolean;
  /** 목록에서 모범 문장을 보일지 — 기본은 가린다(스포일러) */
  show: boolean;
}
/** 화면 상태는 언어마다 따로 — 프랑스어 탭에 쓰던 글이 중국어 탭에 보이지 않게 */
const uis: Partial<Record<Lang, Ui>> = {};
const uiOf = (lang: Lang): Ui => (uis[lang] ??= { loading: false, preparing: false, adding: false, addText: '', aboutOpen: false, show: false });

async function loadLang(lang: Lang): Promise<void> {
  const ui = uiOf(lang);
  if (ui.loading) return;
  ui.loading = true;
  try {
    state.langs[lang] = await api<LangPayload>(`/lang/${lang}`);
  } catch (err) {
    toast((err as Error).message);
  }
  ui.loading = false;
  rerender();
}

/** 오늘 분량을 시작한다. 낼 문장이 모자라면 서버가 먼저 문제를 만든다. */
export async function startLang(lang: Lang): Promise<void> {
  const ui = uiOf(lang);
  if (ui.preparing) return;
  ui.preparing = true;
  rerender();
  const res = await act<{ lang: LangPayload; size: number }>(`/lang/${lang}/prepare`, {});
  ui.preparing = false;
  if (!res) return rerender();
  startWriting(res.lang.quizIds.slice(0, res.size), `오늘의 ${LANG_SPEC[lang].name}`, lang);
}

export const langPreparing = (lang: Lang): boolean => uiOf(lang).preparing;

export function langView(lang: Lang): Child {
  const p = state.langs[lang];
  if (!p) {
    void loadLang(lang);
    return h('p', { class: 'boot' }, '불러오는 중…');
  }
  const ui = uiOf(lang);
  const name = LANG_SPEC[lang].name;
  const left = Math.max(0, p.goal - p.doneToday);
  const done = p.goal > 0 && left === 0;
  return [
    h('div', { class: 'topbar' }, h('div', null, h('h1', null, `${name} 쓰기`), h('div', { class: 'sub' }, '내 일상을 직접 써 보고 AI에게 확인받기'))),
    h(
      'div',
      { class: 'card stack' },
      h(
        'div',
        { class: 'row' },
        h('h3', { class: 'grow' }, done ? '🎉 오늘 분량을 다 썼어요' : `오늘의 ${p.goal || 5}문장`),
        p.goal > 0 && h('span', { class: 'count' }, `${Math.min(p.doneToday, p.goal)}/${p.goal}`)
      ),
      p.goal > 0 && h('div', { class: 'bar' }, h('i', { style: `width:${Math.round((Math.min(p.doneToday, p.goal) / p.goal) * 100)}%` })),
      h(
        'div',
        { class: 'row' },
        h('span', { class: 'grow small muted' }, ui.preparing ? '오늘의 문제를 만드는 중… (10초쯤)' : p.retryIds.length > 0 ? `🔁 지난번에 틀린 문장 ${p.retryIds.length}개가 먼저 나와요` : '한국어를 보고 써 보면 AI가 고쳐 줘요'),
        h('button', { class: `btn sm${done ? ' ghost' : ''}`, disabled: ui.preparing, onclick: () => void startLang(lang) }, ui.preparing ? '준비 중…' : done ? '더 써 보기' : p.doneToday ? '이어서 쓰기' : '시작')
      )
    ),
    lessonCard(p),
    h('div', { class: 'section-title' }, '내가 하고 싶은 말'),
    addCard(lang, name),
    aboutCard(lang, p),
    h('div', { class: 'section-title' }, `문장 ${p.entries.length}개`),
    listCard(lang, p),
  ];
}

function lessonCard(p: LangPayload): Child {
  const l = p.lesson;
  if (!l) return null;
  return [
    h('div', { class: 'section-title' }, `오늘의 문법 · ${md(l.date)}`),
    h(
      'div',
      { class: 'card stack' },
      h('h3', { lang: p.lang }, l.title),
      h('p', { class: 'lesson' }, l.explain),
      l.examples.length > 0 &&
        h(
          'div',
          { class: 'answer' },
          l.examples.map((x) => h('div', { class: 'ex' }, h('span', { lang: p.lang }, x.text), x.reading && h('span', { class: 'small muted' }, ` ${x.reading}`), x.ko && h('span', { class: 'small muted' }, ` — ${x.ko}`)))
        )
    ),
  ];
}

function addCard(lang: Lang, name: string): HTMLElement {
  const ui = uiOf(lang);
  const submit = async () => {
    if (ui.adding || !ui.addText.trim()) return;
    ui.adding = true;
    rerender();
    const res = await act<{ entry: LangEntry; repeated: boolean; lang: LangPayload }>(`/lang/${lang}/add`, { korean: ui.addText });
    ui.adding = false;
    if (res) {
      ui.addText = '';
      toast(res.repeated ? '이미 있는 문장이에요' : '등록했어요. 다음 연습에 먼저 나와요');
    }
    rerender();
  };
  return h(
    'div',
    { class: 'card stack' },
    h('textarea', {
      rows: 2,
      placeholder: `오늘 하고 싶었던 말을 한국어로 (예: 나는 아침에 커피를 마셔요)`,
      'aria-label': '하고 싶은 말',
      value: ui.addText,
      enterkeyhint: 'send',
      oninput: (e: Event) => (ui.addText = (e.target as HTMLTextAreaElement).value),
      onkeydown: enterSubmits(() => void submit()),
    }),
    h(
      'div',
      { class: 'row' },
      h('span', { class: 'grow small muted' }, ui.adding ? `${name} 문장을 만드는 중…` : `${name} 답은 숨겨 두고 문제로 넣어요`),
      h('button', { class: 'btn sm', disabled: ui.adding, onclick: () => void submit() }, ui.adding ? '등록 중…' : '등록')
    )
  );
}

function aboutCard(lang: Lang, p: LangPayload): HTMLElement {
  const ui = uiOf(lang);
  if (!ui.aboutOpen) {
    return h(
      'div',
      { class: 'row', style: 'margin:10px 4px 0' },
      h('span', { class: 'grow small muted' }, p.about ? `내 일상: ${p.about}` : '내 일상을 적어 두면 문제가 내 생활에 맞춰 나와요'),
      h('button', { class: 'link', onclick: () => ((ui.aboutOpen = true), rerender()) }, p.about ? '고치기' : '적기')
    );
  }
  const area = h('textarea', {
    rows: 3,
    maxlength: 600,
    placeholder: '예: 서울에 사는 개발자. 아침엔 커피, 저녁엔 운동. 주말엔 여행이나 카페. 고양이를 키운다.',
    'aria-label': '내 일상 소개',
    value: p.about ?? '',
  }) as HTMLTextAreaElement;
  const save = async () => {
    if (await act(`/lang/${lang}/profile`, { about: area.value })) {
      ui.aboutOpen = false;
      toast('저장했어요. 다음 문제부터 반영돼요');
    }
    rerender();
  };
  return h(
    'div',
    { class: 'card stack', style: 'margin-top:12px' },
    h('span', { class: 'small muted' }, '내 일상 소개 — 직업, 하루 일과, 취미, 자주 가는 곳'),
    area,
    h('div', { class: 'duo' }, h('button', { class: 'btn ghost sm', onclick: () => ((ui.aboutOpen = false), rerender()) }, '취소'), h('button', { class: 'btn sm', onclick: () => void save() }, '저장'))
  );
}

function listCard(lang: Lang, p: LangPayload): Child {
  const ui = uiOf(lang);
  if (p.entries.length === 0) return h('div', { class: 'card center muted' }, '아직 문장이 없어요. 시작을 누르면 오늘의 문제가 만들어져요.');
  const remove = async (e: LangEntry) => {
    if (!confirm(`"${e.korean}" 문제를 삭제할까요?`)) return;
    if (await act(`/lang/${lang}/update`, { pageId: e.pageId, action: 'delete' })) toast('삭제했어요');
    rerender();
  };
  // 최근에 생긴 것부터
  const rows = [...p.entries].reverse().map((e) =>
    h(
      'div',
      { class: 'item' },
      h('span', { class: 't', style: 'font-weight:600' }, e.origin === 'mine' ? '✍️ ' : '', e.context ? `🗣 ${e.korean}` : e.korean),
      h(
        'span',
        { class: 'badge' },
        e.nextReview ? `🔁 ${md(e.nextReview)}` : e.quizCount === 0 ? '새 문장' : e.lastResult === 'correct' ? '✓' : `${e.quizCount}회`,
        ' ',
        h('button', { class: 'link', 'aria-label': '삭제', onclick: () => void remove(e) }, '✕')
      ),
      // 아직 안 써 본 문장의 답은 '답 보이기'를 눌러도 가린다 — 먼저 써 보는 게 연습이라서
      h('span', { class: 'm', lang }, ui.show && e.quizCount > 0 ? `${e.text}${e.reading ? ` (${e.reading})` : ''}` : e.quizCount > 0 ? '•••' : '아직 안 써 본 문장')
    )
  );
  return [
    h(
      'div',
      { class: 'row', style: 'margin:0 2px 10px' },
      h('span', { class: 'grow small muted' }, '✍️ 내가 등록 · 🗣 대화 · 🔁 다시 쓸 날'),
      h('button', { class: 'btn ghost sm', 'aria-pressed': String(ui.show), onclick: () => ((ui.show = !ui.show), rerender()) }, ui.show ? '답 가리기' : '답 보이기')
    ),
    h('div', { class: 'card list' }, rows),
  ];
}
