/**
 * 영어 문장 읽어 주기 — 브라우저 음성 합성(Web Speech API). 소리는 기기가 만든다: 서버 호출도 저장도 없다.
 * 한 번에 하나만 읽는다. 여러 문장 이어 듣기는 문장 사이에 잠깐 쉰다.
 */

export interface SpeakItem {
  id: string;
  text: string;
}

const RATE_KEY = 'hs-listen-rate';
export const RATES = [0.8, 1, 1.2] as const;
const GAP_MS = 700;

let current: string | undefined;
let queue: SpeakItem[] = [];
let inQueue = false;
/** 읽는 중인 발화 — 변수로 잡아 두지 않으면 일부 브라우저가 중간에 치워 끝 이벤트가 안 온다 */
const keep: { utterance?: SpeechSynthesisUtterance } = {};
/** 새로 읽기 시작할 때마다 올린다 — 취소된 발화의 끝 이벤트를 무시하려고 */
let generation = 0;
let onChange: () => void = () => undefined;

export const canSpeak = (): boolean => typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

/** 읽기 상태가 바뀔 때(시작·끝) 부를 함수 — 화면을 다시 그린다 */
export function onSpeakChange(fn: () => void): void {
  onChange = fn;
}

export const speakingId = (): string | undefined => current;
export const speakingAll = (): boolean => inQueue;

export function speakRate(): number {
  const saved = Number(localStorage.getItem(RATE_KEY));
  return (RATES as readonly number[]).includes(saved) ? saved : 1;
}
export function nextSpeakRate(): number {
  const next = RATES[(RATES.indexOf(speakRate() as (typeof RATES)[number]) + 1) % RATES.length];
  localStorage.setItem(RATE_KEY, String(next));
  return next;
}

/** 기기에 있는 영어 목소리 중 가장 나은 것 (미국 영어 · 고품질 먼저). 없으면 undefined — lang만 주고 기기에 맡긴다. */
function pickVoice(): SpeechSynthesisVoice | undefined {
  const score = (v: SpeechSynthesisVoice) =>
    (/^en[-_]US/i.test(v.lang) ? 4 : 0) + (/natural|enhanced|premium|siri|neural/i.test(v.name) ? 3 : 0) + (/samantha|ava|allison|google us english|aria|jenny/i.test(v.name) ? 2 : 0);
  return speechSynthesis
    .getVoices()
    .filter((v) => /^en([-_]|$)/i.test(v.lang))
    .sort((a, b) => score(b) - score(a))[0];
}

function say(item: SpeakItem, done: () => void): void {
  const mine = ++generation;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(item.text);
  u.lang = 'en-US';
  const voice = pickVoice();
  if (voice) u.voice = voice;
  u.rate = speakRate();
  const finish = () => {
    if (mine !== generation) return;
    current = undefined;
    keep.utterance = undefined;
    done();
  };
  u.onend = finish;
  u.onerror = finish;
  keep.utterance = u;
  current = item.id;
  speechSynthesis.speak(u);
  onChange();
}

function playNext(): void {
  const item = queue.shift();
  if (!item) {
    inQueue = false;
    onChange();
    return;
  }
  say(item, () => {
    onChange();
    const mine = generation;
    window.setTimeout(() => {
      // 쉬는 사이에 멈추거나 다른 문장을 눌렀으면 잇지 않는다
      if (mine === generation && inQueue) playNext();
    }, GAP_MS);
  });
}

/** 한 문장 읽기. 읽던 것은 멈춘다. */
export function speak(item: SpeakItem): void {
  if (!canSpeak()) return;
  queue = [];
  inQueue = false;
  say(item, onChange);
}

/** 여러 문장을 차례로 읽기. */
export function speakAll(items: SpeakItem[]): void {
  if (!canSpeak() || items.length === 0) return;
  queue = [...items];
  inQueue = true;
  playNext();
}

export function stopSpeaking(): void {
  if (!canSpeak()) return;
  const was = current !== undefined || inQueue;
  generation++;
  queue = [];
  inQueue = false;
  current = undefined;
  keep.utterance = undefined;
  speechSynthesis.cancel();
  if (was) onChange();
}

// 목소리 목록은 늦게 온다 — 미리 불러 둔다
if (canSpeak()) speechSynthesis.getVoices();
