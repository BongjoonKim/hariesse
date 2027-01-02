import { enterSubmits, h, md, weekday, type Child } from './dom';
import { act, go, rerender, state, toast, upsertListening, upsertVocab, upsertWriting } from './app';
import { extractFromImage, imageFrom } from './capture';
import { canSpeak, speak, speakingId, stopSpeaking } from './speak';
import { startDailyWriting, startDueReview } from './session';
import { langPreparing, startLang } from './lang';
import { settingsCard } from './pages';
import type { AddOutcome, AddTarget, Mission, TodayPayload } from '../../src/lib/web-types';

/** 오늘 화면 — 미션 목록, 진행률, 연속 기록. */

const ui = {
  addOpen: false,
  addTarget: 'vocab' as AddTarget,
  addText: '',
  adding: false,
  /** 여러 번에 나눠 보낼 때 "3/12" */
  addProgress: '',
  /** 캡처를 읽는 중 */
  extracting: false,
  outcomes: [] as AddOutcome[],
  bookMemo: undefined as string | undefined,
  /** 하루 목표(미션별 개수) 카드를 펼쳤는지 */
  goalsOpen: false,
};

export function todayView(): Child {
  const t = state.today;
  if (!t) return h('p', { class: 'boot' }, '불러오는 중…');
  const pct = t.summary.total ? Math.round((t.summary.done / t.summary.total) * 100) : 0;
  const week = t.history.slice(-7);
  return [
    h(
      'div',
      { class: 'topbar' },
      h('div', null, h('h1', null, '오늘의 미션'), h('div', { class: 'sub' }, `${md(t.date)} (${weekday(t.date)})`)),
      h('div', { class: `streak${t.streak.current > 0 ? ' on' : ''}`, title: `최고 ${t.streak.best}일` }, '🔥 ', t.streak.current, '일')
    ),
    h(
      'div',
      { class: 'card' },
      h(
        'div',
        { class: 'hero' },
        h('div', { class: 'ring', style: `--p:${pct}`, role: 'img', 'aria-label': `미션 ${t.summary.done}/${t.summary.total}` }, h('div', null, `${t.summary.done}/${t.summary.total}`)),
        h('div', null, h('h2', null, headline(t)), h('p', { class: 'muted small' }, subline(t)))
      ),
      h(
        'div',
        { class: 'week' },
        week.map((d) =>
          h(
            'div',
            { class: [d.complete ? 'done' : d.done > 0 ? 'some' : '', d.date === t.date ? 'now' : ''].join(' ') },
            h('i', null, d.complete ? '✓' : ''),
            weekday(d.date)
          )
        )
      )
    ),
    h(
      'div',
      { class: 'section-title row' },
      h('span', { class: 'grow' }, '할 일'),
      h(
        'button',
        {
          class: 'link small',
          'aria-expanded': String(ui.goalsOpen),
          onclick: () => {
            ui.goalsOpen = !ui.goalsOpen;
            rerender();
          },
        },
        ui.goalsOpen ? '닫기' : '⚙️ 개수 조절'
      )
    ),
    // 꺼 둔(0) 미션은 목록에 없으므로 여기서 다시 켤 수 있어야 한다
    ui.goalsOpen && h('div', { style: 'margin-bottom:12px' }, settingsCard(t, () => (ui.goalsOpen = false))),
    h('div', { class: 'stack' }, t.missions.map((m) => missionCard(m, t))),
    t.summary.complete && h('div', { class: 'banner', style: 'margin-top:12px' }, '🎉 오늘 미션을 다 했어요. 내일도 이어 가요!'),
  ];
}

function headline(t: TodayPayload): string {
  if (t.summary.complete) return `${t.streak.current}일 연속 달성!`;
  if (t.summary.done === 0) return t.streak.current > 0 ? `${t.streak.current}일 연속을 이어 갈 차례` : '오늘 하나만 시작해 봐요';
  return `${t.summary.total - t.summary.done}개 남았어요`;
}

function subline(t: TodayPayload): string {
  if (t.summary.complete) return `최고 기록 ${t.streak.best}일`;
  const next = t.missions.find((m) => !m.complete);
  return next ? `다음: ${next.emoji} ${next.title}` : '';
}

function missionCard(m: Mission, t: TodayPayload): HTMLElement {
  const pct = m.goal ? Math.round((m.done / m.goal) * 100) : 100;
  return h(
    'div',
    { class: `card mission${m.complete ? ' done' : ''}` },
    h('div', { class: 'emoji' }, m.complete ? '✅' : m.emoji),
    h('div', { class: 'row' }, h('h3', { class: 'grow' }, m.title), h('span', { class: 'count' }, m.goal ? `${m.done}/${m.goal}` : '완료')),
    h('div', { class: 'hint' }, m.hint),
    m.goal > 0 && m.id !== 'book' && h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })),
    h('div', { class: 'extra' }, missionAction(m, t))
  );
}

function missionAction(m: Mission, t: TodayPayload): Child {
  switch (m.id) {
    case 'vocab':
      if (t.dueIds.length === 0) return h('button', { class: 'btn ghost sm', onclick: () => go('#/vocab') }, '단어장에서 골라 복습');
      return h('button', { class: `btn sm${m.complete ? ' ghost' : ''}`, onclick: startDueReview }, m.complete ? `밀린 ${t.dueIds.length}개 더 하기` : m.done ? '이어서 복습' : '복습 시작');
    case 'writing':
      if (t.quizIds.length === 0) return h('span', { class: 'small muted' }, m.goal ? '오늘은 모든 문장을 써 봤어요' : '문장 탭에서 먼저 등록해 주세요');
      return h(
        'span',
        { class: 'row', style: 'gap:8px;align-items:center' },
        t.retryIds.length > 0 && h('span', { class: 'small muted', title: '지난번에 틀려서 오늘 다시 쓸 문장' }, `🔁 ${t.retryIds.length}`),
        h('button', { class: `btn sm${m.complete ? ' ghost' : ''}`, onclick: startDailyWriting }, m.complete ? '더 써 보기' : m.done ? '이어서 쓰기' : '영작 시작')
      );
    case 'french':
    case 'chinese': {
      const lang = m.id === 'french' ? 'fr' : 'zh';
      return h(
        'span',
        { class: 'row', style: 'gap:8px;align-items:center' },
        h('button', { class: 'link', onclick: () => go(`#/${lang}`) }, '문법·내 문장'),
        h('button', { class: `btn sm${m.complete ? ' ghost' : ''}`, disabled: langPreparing(lang), onclick: () => void startLang(lang) }, langPreparing(lang) ? '문제 만드는 중…' : m.complete ? '더 써 보기' : m.done ? '이어서 쓰기' : '시작')
      );
    }
    case 'add':
      return addForm();
    case 'tech':
      return h('button', { class: `btn sm${m.complete ? ' ghost' : ''}`, onclick: () => go('#/read') }, m.complete ? '더 읽기' : '오늘의 글 보기');
    case 'book':
      return bookForm(t);
  }
}

function bookForm(t: TodayPayload): HTMLElement {
  const done = Boolean(t.book?.done);
  const memo = ui.bookMemo ?? t.book?.memo ?? '';
  const save = async (next: boolean) => {
    await act('/checkin', { kind: 'book', done: next, memo: ui.bookMemo ?? t.book?.memo });
    ui.bookMemo = undefined;
    rerender();
  };
  return h(
    'div',
    { class: 'row' },
    h('input', {
      type: 'text',
      class: 'grow',
      placeholder: '어디까지 읽었나요? (선택)',
      'aria-label': '독서 메모',
      value: memo,
      oninput: (e: Event) => (ui.bookMemo = (e.target as HTMLInputElement).value),
    }),
    h('button', { class: `btn sm${done ? ' ghost' : ''}`, onclick: () => void save(!done) }, done ? '취소' : '읽었어요')
  );
}

const TARGET_LABEL: Record<AddTarget, string> = { vocab: '단어·표현', writing: 'Writing 문장', listening: '듣기' };
/** 서버가 한 번에 받는 줄 수 — 단어·Writing은 줄마다 AI를 불러 5줄씩, 듣기는 글만 저장해 한 번에 */
const CHUNK: Record<AddTarget, number> = { vocab: 5, writing: 5, listening: 30 };
/** 한 번에 등록할 수 있는 줄 수 (캡처 1장에서 가져오는 최대와 같다) */
const ADD_MAX_TOTAL = 30;
const PLACEHOLDER: Record<AddTarget, string> = {
  vocab: '한 줄에 하나씩 (Shift+Enter로 줄바꿈)\n예: ubiquitous\n예: take into account :: 고려하다',
  writing: '교재 연습하며 쓴 영어 문장을 한 줄에 하나씩\n(Shift+Enter로 줄바꿈 · 📷 캡처에서 가져와도 돼요)',
  listening: '듣고 싶은 영어 문장을 한 줄에 하나씩\n(Shift+Enter로 줄바꿈 · 📷 캡처에서 가져와도 돼요)',
};

const addLines = () => ui.addText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/** 새 표현·문장 등록 폼 — 오늘 화면과 단어장·문장·듣기 탭이 같이 쓴다. */
export function addForm(fixedTarget?: AddTarget): HTMLElement {
  const target = fixedTarget ?? ui.addTarget;
  if (!ui.addOpen && !fixedTarget) {
    return h(
      'button',
      {
        class: 'btn ghost sm',
        onclick: () => {
          ui.addOpen = true;
          rerender();
          document.getElementById('add-text')?.focus();
        },
      },
      '＋ 등록하기'
    );
  }
  const busy = ui.adding || ui.extracting;
  const submit = async () => {
    const lines = addLines();
    if (busy || lines.length === 0) return;
    if (lines.length > ADD_MAX_TOTAL) return toast(`한 번에 ${ADD_MAX_TOTAL}줄까지 등록할 수 있어요`);
    ui.adding = true;
    ui.outcomes = [];
    // 서버 상한에 맞춰 나눠 보낸다 (캡처에서 가져오면 5줄을 넘기 쉽다). 중간에 실패하면 못 보낸 줄은 입력창에 남는다.
    const left = [...lines];
    while (left.length > 0) {
      ui.addProgress = lines.length > CHUNK[target] ? `${lines.length - left.length}/${lines.length}` : '';
      rerender();
      const res = await act<{ outcomes: AddOutcome[]; today: TodayPayload }>('/add', { text: left.slice(0, CHUNK[target]).join('\n'), target });
      if (!res) break;
      left.splice(0, CHUNK[target]);
      ui.outcomes.push(...res.outcomes);
      for (const o of res.outcomes) {
        if (o.vocab) upsertVocab(o.vocab);
        if (o.writing) upsertWriting(o.writing);
        if (o.listening) upsertListening(o.listening);
      }
    }
    ui.adding = false;
    ui.addProgress = '';
    // 실패한 줄(과 못 보낸 줄)만 남겨 다시 고칠 수 있게
    ui.addText = [...ui.outcomes.filter((o) => !o.ok).map((o) => o.input), ...left].join('\n');
    if (left.length === 0 && ui.outcomes.every((o) => o.ok)) toast('저장했어요');
    rerender();
    // 다시 그리면 포커스가 사라진다 — 이어서 바로 다음 표현을 적을 수 있게
    document.getElementById('add-text')?.focus();
  };
  /** 캡처에서 영어를 뽑아 입력창에 넣는다 — 저장은 하지 않는다(확인하고 등록을 눌러야 저장) */
  const capture = async (file: Blob) => {
    if (busy) return;
    ui.extracting = true;
    rerender();
    try {
      const res = await extractFromImage(file, target);
      if (res.lines.length === 0) toast('캡처에서 영어를 찾지 못했어요');
      else {
        ui.addText = [...addLines(), ...res.lines].join('\n');
        toast(`${res.lines.length}줄을 가져왔어요 — 확인하고 등록을 눌러 주세요`);
      }
    } catch (err) {
      toast((err as Error).message);
    }
    ui.extracting = false;
    rerender();
  };
  const fileInput = h('input', {
    type: 'file',
    accept: 'image/*',
    hidden: true,
    onchange: (e: Event) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) void capture(file);
    },
  }) as HTMLInputElement;
  const hint = ui.extracting
    ? '캡처를 읽는 중… (몇 초)'
    : ui.adding
      ? target === 'listening'
        ? '저장 중…'
        : `뜻을 채우는 중… ${ui.addProgress || '(줄마다 몇 초)'}`
      : target === 'listening'
        ? '글만 저장하고, 들을 때 기기가 읽어 줘요'
        : '뜻·예문은 자동으로 채워져요';
  return h(
    'div',
    { class: 'stack' },
    !fixedTarget &&
      h(
        'div',
        { class: 'seg', role: 'tablist' },
        (['vocab', 'writing', 'listening'] as const).map((k) =>
          h(
            'button',
            {
              class: target === k ? 'on' : '',
              onclick: () => {
                ui.addTarget = k;
                ui.outcomes = [];
                rerender();
              },
            },
            TARGET_LABEL[k]
          )
        )
      ),
    h('textarea', {
      id: 'add-text',
      lang: 'en',
      // 안내문이 3줄이다 — 2줄이면 잘려서 스크롤이 생긴다. 캡처에서 여러 줄을 가져오면 다 보이게 늘린다
      rows: Math.min(12, Math.max(3, addLines().length + 1)),
      spellcheck: false,
      placeholder: PLACEHOLDER[target],
      value: ui.addText,
      enterkeyhint: 'send',
      oninput: (e: Event) => (ui.addText = (e.target as HTMLTextAreaElement).value),
      // Enter = 등록, 여러 줄은 Shift+Enter
      onkeydown: enterSubmits(() => void submit()),
      // 캡처를 복사해 붙여넣어도 된다 (글 붙여넣기는 그대로)
      onpaste: (e: ClipboardEvent) => {
        const file = imageFrom(e.clipboardData);
        if (!file) return;
        e.preventDefault();
        void capture(file);
      },
    }),
    fileInput,
    h(
      'div',
      { class: 'row' },
      h('span', { class: 'grow small muted' }, hint),
      h('button', { class: 'btn ghost sm', disabled: busy, title: '캡처(스크린샷)에서 영어 가져오기', onclick: () => fileInput.click() }, ui.extracting ? '읽는 중…' : '📷 캡처'),
      h('button', { class: 'btn sm', disabled: busy, onclick: () => void submit() }, ui.adding ? '저장 중…' : '등록')
    ),
    ui.outcomes.length > 0 && h('div', { class: 'outcomes' }, ui.outcomes.map(outcomeRow)),
    !fixedTarget && ui.outcomes.some((o) => o.listening) && h('button', { class: 'link', style: 'justify-self:start', onclick: () => go('#/listen') }, '🎧 듣기 목록에서 이어 듣기')
  );
}

function outcomeRow(o: AddOutcome): HTMLElement {
  if (!o.ok) return h('div', { class: 'err' }, `⚠️ ${o.input} — ${o.error}`);
  const text = o.vocab?.text ?? o.writing?.text ?? o.listening?.text ?? o.input;
  const gloss = o.vocab?.meaning ?? o.writing?.korean;
  const heard = o.listening;
  return h(
    'div',
    { class: 'ok' },
    h('b', null, o.repeated ? '↺ ' : '✓ '),
    heard && canSpeak() && playButton(heard.pageId, heard.text),
    h('span', { lang: 'en' }, text),
    gloss ? ` — ${gloss}` : '',
    o.repeated && h('span', { class: 'muted' }, ' (이미 있어요)'),
    o.note && h('div', { class: 'small muted' }, o.note)
  );
}

/** ▶ 한 문장 듣기 (읽는 중이면 ■ 멈춤) — 등록 결과와 듣기 목록이 같이 쓴다. */
export function playButton(id: string, text: string): HTMLElement {
  const on = speakingId() === id;
  return h(
    'button',
    { class: `play${on ? ' on' : ''}`, 'aria-label': on ? '멈춤' : '듣기', onclick: () => (on ? stopSpeaking() : speak({ id, text })) },
    on ? '■' : '▶'
  );
}
