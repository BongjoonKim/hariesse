/**
 * 영작 비교용 단어 단위 diff (순수함수 — 웹 프론트가 번들해서 쓴다).
 *
 * - `diffWords`: 내 영작 ↔ 정답 문장. 대소문자·문장부호를 무시한다(뜻이 맞는지 보는 비교).
 * - `diffEdits`: 내 영작 ↔ AI가 고친 문장. 대소문자·문장부호도 고친 곳이면 보여 준다
 *   (`i` → `I`, 빠진 마침표). 애매한 띄어쓰기(`8:30PM`/`8:30 PM`, `e-mail`/`email`)는 둘 다 무시한다.
 */

export interface DiffWord {
  text: string;
  hit: boolean;
}

/** same = 그대로, del = 내 문장에서 고쳐야 할 말, ins = 고친 문장에 새로 들어간 말 */
export interface DiffOp {
  op: 'same' | 'del' | 'ins';
  text: string;
}

// 글자는 유니코드로 본다 — 프랑스어 연습(été, ça)도 같은 비교를 쓴다. 악센트가 다르면 다른 단어로 표시한다(어디에 악센트가 붙는지 보이게).
const loose = (w: string) => w.toLowerCase().replace(/[‘’`]/g, "'").replace(/[^\p{L}\p{N}']/gu, '');
const strict = (w: string) => w.replace(/[\s-]/g, '');

const HAN = /\p{Script=Han}/u;

/** 토막 사이에 넣을 글자: 한자로 쓴 글(중국어)은 띄어 쓰지 않으므로 붙여서 보여 준다. */
export function diffJoiner(s: string): '' | ' ' {
  return HAN.test(s) ? '' : ' ';
}

/**
 * 공백으로 나눈다. 문장부호만 있는 토막(프랑스어의 ` ?`, ` !`, ` :`)은 앞 단어에 붙인다 — 혼자 두면 '틀린 단어'로 표시된다.
 * 한자가 있는 글(중국어)은 띄어쓰기가 없어 한 글자씩 나눈다 — 문장부호는 앞 글자에 붙인다.
 */
function tokens(s: string): string[] {
  const out: string[] = [];
  if (HAN.test(s)) {
    for (const ch of s.replace(/\s+/g, '')) {
      if (out.length > 0 && !/[\p{L}\p{N}]/u.test(ch)) out[out.length - 1] += ch;
      else out.push(ch);
    }
    return out;
  }
  for (const t of s.trim().split(/\s+/).filter(Boolean)) {
    if (out.length > 0 && !/[\p{L}\p{N}]/u.test(t)) out[out.length - 1] += ` ${t}`;
    else out.push(t);
  }
  return out;
}

/** 띄어쓰기만 다른 두 단어(8:30 PM ↔ 8:30PM)를 한 덩어리로 합친다 — 애매한 띄어쓰기를 틀렸다고 표시하지 않게. */
function joinSplit(words: string[], other: string[], key: (w: string) => string): string[] {
  const keys = new Set(other.map(key));
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const t = words[i];
    const n = words[i + 1];
    if (n !== undefined && !keys.has(key(t)) && keys.has(key(t + n))) {
      out.push(`${t} ${n}`);
      i++;
    } else out.push(t);
  }
  return out;
}

/** 두 단어열의 LCS 짝 — 같은 단어로 본 (i, j) 쌍을 순서대로. */
function align(mine: string, other: string, key: (w: string) => string): { a: string[]; b: string[]; pairs: [number, number][] } {
  const rawA = tokens(mine);
  const b = joinSplit(tokens(other), rawA, key);
  const a = joinSplit(rawA, b, key);
  const ka = a.map(key);
  const kb = b.map(key);
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i][j] = ka[i] === kb[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (ka[i] === kb[j]) pairs.push([i++, j++]);
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) i++;
    else j++;
  }
  return { a, b, pairs };
}

/** 단어 단위 비교 (LCS). model에서 hit=false = 내가 빠뜨리거나 다르게 쓴 단어, mine에서 hit=false = 정답에 없는 단어. */
export function diffWords(mine: string, model: string): { mine: DiffWord[]; model: DiffWord[] } {
  const { a, b, pairs } = align(mine, model, loose);
  const hitA = new Set(pairs.map(([i]) => i));
  const hitB = new Set(pairs.map(([, j]) => j));
  return { mine: a.map((text, i) => ({ text, hit: hitA.has(i) })), model: b.map((text, j) => ({ text, hit: hitB.has(j) })) };
}

/**
 * 내 문장 → 고친 문장 편집 순서. 바뀐 구간마다 del(내가 쓴 말)을 먼저, ins(고친 말)를 뒤에 둔다.
 * 내 문장만 보려면 same+del, 고친 문장만 보려면 same+ins를 이으면 된다.
 */
export function diffEdits(mine: string, fixed: string): DiffOp[] {
  const { a, b, pairs } = align(mine, fixed, strict);
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  const gap = (toI: number, toJ: number) => {
    for (; i < toI; i++) ops.push({ op: 'del', text: a[i] });
    for (; j < toJ; j++) ops.push({ op: 'ins', text: b[j] });
  };
  for (const [pi, pj] of pairs) {
    gap(pi, pj);
    ops.push({ op: 'same', text: a[i] });
    i++;
    j++;
  }
  gap(a.length, b.length);
  return ops;
}
