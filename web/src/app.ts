import type { Lang, LangEntry, LangPayload, LibraryPayload, ListeningEntry, TechPayload, TodayPayload, VocabEntry, WritingEntry } from '../../src/lib/web-types';

/** 앱 상태 + API 호출. 화면(views)은 여기 상태를 읽어 그리고, 바꾸고 나면 rerender()를 부른다. */

export interface State {
  authed?: boolean;
  today?: TodayPayload;
  lib?: LibraryPayload;
  tech?: TechPayload;
  /** 외국어 쓰기 연습 — 그 탭을 처음 열 때 불러온다 */
  langs: Partial<Record<Lang, LangPayload>>;
}

export const state: State = { langs: {} };

let renderFn: () => void = () => undefined;
export function setRenderer(fn: () => void): void {
  renderFn = fn;
}
export function rerender(): void {
  renderFn();
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'content-type': 'application/json', 'x-hariesse': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, '네트워크에 연결하지 못했어요');
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') {
      state.authed = false;
      rerender();
    }
    throw new ApiError(res.status, data.error ?? `오류 (${res.status})`);
  }
  return data as T;
}

let toastTimer: number | undefined;
export function toast(message: string): void {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = message;
  document.body.append(el);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.remove(), 2600);
}

/**
 * 변경 요청. 응답에 today가 있으면 미션 상태를 갱신한다. 실패하면 토스트를 띄우고 undefined.
 */
export async function act<T extends { today?: TodayPayload; lang?: LangPayload }>(path: string, body: unknown): Promise<T | undefined> {
  try {
    const res = await api<T>(path, body);
    if (res.today) state.today = res.today;
    if (res.lang) state.langs[res.lang.lang] = res.lang;
    return res;
  } catch (err) {
    toast((err as Error).message);
    return undefined;
  }
}

export function vocabById(id: string): VocabEntry | undefined {
  return state.lib?.vocab.find((e) => e.pageId === id);
}
export function writingById(id: string): WritingEntry | undefined {
  return state.lib?.writing.find((e) => e.pageId === id);
}

export function langById(lang: Lang, id: string): LangEntry | undefined {
  return state.langs[lang]?.entries.find((e) => e.pageId === id);
}
export function upsertLang(entry: LangEntry): void {
  const list = state.langs[entry.lang]?.entries;
  if (!list) return;
  const i = list.findIndex((e) => e.pageId === entry.pageId);
  if (i === -1) list.push(entry);
  else list[i] = entry;
}

export function upsertVocab(entry: VocabEntry): void {
  if (!state.lib) return;
  const i = state.lib.vocab.findIndex((e) => e.pageId === entry.pageId);
  if (i === -1) state.lib.vocab.push(entry);
  else state.lib.vocab[i] = entry;
}
export function upsertWriting(entry: WritingEntry): void {
  if (!state.lib) return;
  const i = state.lib.writing.findIndex((e) => e.pageId === entry.pageId);
  if (i === -1) state.lib.writing.push(entry);
  else state.lib.writing[i] = entry;
}
/** 듣기 문장 (등록순) */
export function listeningList(): ListeningEntry[] {
  return state.lib?.listening ?? [];
}
export function upsertListening(entry: ListeningEntry): void {
  if (!state.lib) return;
  const list = (state.lib.listening ??= []);
  const i = list.findIndex((e) => e.pageId === entry.pageId);
  if (i === -1) list.push(entry);
  else list[i] = entry;
}
export function removeListening(id: string): void {
  if (state.lib) state.lib.listening = listeningList().filter((e) => e.pageId !== id);
}
export function removeVocab(id: string): void {
  if (state.lib) state.lib.vocab = state.lib.vocab.filter((e) => e.pageId !== id);
}

export async function load(): Promise<void> {
  try {
    const [today, lib] = await Promise.all([api<TodayPayload>('/today'), api<LibraryPayload>('/library')]);
    state.today = today;
    state.lib = lib;
    state.authed = true;
  } catch (err) {
    if ((err as ApiError).status === 401) state.authed = false;
    else toast((err as Error).message);
  }
  rerender();
}

export function go(hash: string): void {
  if (location.hash === hash) rerender();
  else location.hash = hash;
}
