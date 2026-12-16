import { h, md, type Child } from './dom';
import { act, listeningList, removeListening, rerender, state, toast, upsertListening } from './app';
import { addForm, playButton } from './today';
import { sentenceSeg, sheet, toggleAdd, ui as libUi } from './library';
import { canSpeak, nextSpeakRate, onSpeakChange, speakAll, speakRate, speakingAll, speakingId, stopSpeaking } from './speak';
import type { ListeningEntry, TodayPayload } from '../../src/lib/web-types';

/**
 * 듣기 — 내가 적거나 캡처에서 가져온 영어 문장을 기기가 읽어 준다.
 * 글은 가린 채로 먼저 듣고, 문장을 누르면 그 줄만 보여서 맞게 들었는지 확인한다.
 */

const ui = {
  q: '',
  /** 글 가리기 — 듣기 연습이라 처음엔 가린다 */
  hide: true,
  /** 가린 상태에서 눌러서 본 줄 */
  shown: new Set<string>(),
  open: undefined as string | undefined,
};

// 읽기가 시작되거나 끝나면 ▶/■ 표시를 바꾼다
onSpeakChange(rerender);

function filtered(): ListeningEntry[] {
  const q = ui.q.trim().toLowerCase();
  return listeningList().filter((e) => !q || e.text.toLowerCase().includes(q));
}

export function listeningView(): Child {
  if (!state.lib) return h('p', { class: 'boot' }, '불러오는 중…');
  const all = listeningList();
  const list = filtered();
  // 최근에 등록한 날이 위로, 같은 날 안에서는 등록한 순서(대화 순서) 그대로
  const dates = [...new Set(list.map((e) => e.createdDate ?? ''))].sort().reverse();
  const ordered = dates.flatMap((d) => list.filter((e) => (e.createdDate ?? '') === d));
  const rows: Child[] = [];
  for (const d of dates) {
    rows.push(h('div', { class: 'group' }, d ? `${md(d)} 등록` : '등록'));
    rows.push(ordered.filter((e) => (e.createdDate ?? '') === d).map(row));
  }
  const playing = speakingAll();
  return [
    h('div', { class: 'topbar' }, h('h1', null, '듣기'), toggleAdd()),
    sentenceSeg('#/listen'),
    libUi.showAdd && h('div', { class: 'card', style: 'margin-bottom:12px' }, addForm('listening')),
    !canSpeak() && h('div', { class: 'banner', style: 'margin-bottom:12px' }, '이 브라우저는 읽어 주기를 지원하지 않아요. Safari나 Chrome에서 열어 주세요.'),
    all.length > 8 &&
      h('input', {
        type: 'search',
        placeholder: '문장 검색',
        'aria-label': '듣기 문장 검색',
        value: ui.q,
        oninput: (e: Event) => {
          ui.q = (e.target as HTMLInputElement).value;
          rerender();
          // 다시 그리면 포커스가 사라진다
          const el = document.querySelector<HTMLInputElement>('input[type=search]');
          el?.focus();
          el?.setSelectionRange(ui.q.length, ui.q.length);
        },
      }),
    h(
      'div',
      { class: 'row wrap', style: 'margin:10px 2px' },
      h('span', { class: 'grow small muted' }, `${list.length}문장`),
      h(
        'button',
        {
          class: 'btn ghost sm',
          title: '읽는 속도',
          onclick: () => {
            nextSpeakRate();
            rerender();
          },
        },
        `${speakRate()}×`
      ),
      h(
        'button',
        {
          class: 'btn ghost sm',
          'aria-pressed': String(ui.hide),
          onclick: () => {
            ui.hide = !ui.hide;
            ui.shown.clear();
            rerender();
          },
        },
        ui.hide ? '글 보이기' : '글 가리기'
      ),
      h(
        'button',
        {
          class: `btn sm${playing ? ' ghost' : ''}`,
          disabled: !canSpeak() || ordered.length === 0,
          onclick: () => (playing ? stopSpeaking() : speakAll(ordered.map((e) => ({ id: e.pageId, text: e.text })))),
        },
        playing ? '■ 멈춤' : '▶ 이어 듣기'
      )
    ),
    h(
      'div',
      { class: 'card list' },
      rows.length
        ? rows
        : h('p', { class: 'muted center', style: 'padding:20px' }, all.length ? '해당하는 문장이 없어요' : '아직 듣기 문장이 없어요. ＋ 등록에서 적거나 📷 캡처로 가져와 보세요.')
    ),
    ui.open && editSheet(ui.open),
  ];
}

function row(e: ListeningEntry): HTMLElement {
  const veiled = ui.hide && !ui.shown.has(e.pageId);
  return h(
    'div',
    { class: `item listen${speakingId() === e.pageId ? ' now' : ''}` },
    playButton(e.pageId, e.text),
    h(
      'button',
      {
        class: `say${veiled ? ' veil' : ''}`,
        lang: 'en',
        'aria-label': veiled ? '문장 보기' : undefined,
        onclick: () => {
          if (!ui.hide) return;
          if (!ui.shown.delete(e.pageId)) ui.shown.add(e.pageId);
          rerender();
        },
      },
      e.text
    ),
    h(
      'button',
      {
        class: 'x',
        'aria-label': '고치기·삭제',
        onclick: () => {
          ui.open = e.pageId;
          rerender();
        },
      },
      '⋯'
    )
  );
}

function editSheet(pageId: string): Child {
  const e = listeningList().find((x) => x.pageId === pageId);
  if (!e) return null;
  const close = () => {
    ui.open = undefined;
    rerender();
  };
  const input = h('textarea', { rows: 4, lang: 'en', spellcheck: false, value: e.text, 'aria-label': '영어 문장' }) as HTMLTextAreaElement;
  const save = async () => {
    const res = await act<{ entry: ListeningEntry; today: TodayPayload }>('/listening/update', { pageId, text: input.value });
    if (res) {
      upsertListening(res.entry);
      ui.open = undefined;
      toast('고쳤어요');
    }
    rerender();
  };
  const remove = async () => {
    if (!confirm('이 문장을 삭제할까요?')) return;
    const res = await act('/listening/update', { pageId, action: 'delete' });
    if (res) {
      if (speakingId() === pageId) stopSpeaking();
      removeListening(pageId);
      ui.open = undefined;
      toast('삭제했어요');
    }
    rerender();
  };
  return sheet(
    close,
    h('div', { class: 'row' }, h('h2', { class: 'grow', style: 'font-size:18px' }, '듣기 문장'), h('button', { class: 'x', 'aria-label': '닫기', onclick: close }, '✕')),
    h('p', { class: 'small muted' }, '캡처에서 잘못 읽힌 글자가 있으면 여기서 고쳐요.'),
    input,
    h(
      'div',
      { class: 'row', style: 'margin-top:12px' },
      h('button', { class: 'btn bad sm', onclick: () => void remove() }, '삭제'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn sm', onclick: () => void save() }, '저장')
    )
  );
}
