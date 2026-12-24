/** 아주 작은 DOM 헬퍼 — 프레임워크 없이 화면을 통째로 다시 그린다 (혼자 쓰는 작은 앱이라 충분하다). */

export type Child = Node | string | number | null | undefined | false | Child[];
type Attrs = Record<string, unknown>;

/**
 * 입력창 keydown: Enter = 제출, Shift+Enter = 줄바꿈.
 * 글자 조합 중(한글·프랑스어 악센트)의 Enter는 조합 확정이라 건드리지 않는다(Safari는 isComposing 대신 keyCode 229).
 * 빈 칸의 Enter와 꾹 누른 반복 입력은 무시한다 — 실수로 빈 답이 제출되지 않게.
 */
export function enterSubmits(submit: () => void): (e: KeyboardEvent) => void {
  return (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (e.repeat || !(e.target as HTMLTextAreaElement).value.trim()) return;
    submit();
  };
}

export function h(tag: string, attrs?: Attrs | null, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'value') (el as HTMLInputElement).value = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}

function append(el: HTMLElement, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : String(c));
  }
}

export function mount(parent: HTMLElement, ...children: Child[]): void {
  parent.replaceChildren();
  append(parent, children);
}

/** "2026-11-22" → "11/22" */
export function md(date: string | undefined): string {
  if (!date) return '';
  const [, m, d] = date.split('-');
  return `${Number(m)}/${Number(d)}`;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
export function weekday(date: string): string {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
}
export function weekdayIndex(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}
