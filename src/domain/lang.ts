import { pickQuizEntries } from './writing';
import type { WritingEntry } from '../lib/types';

/**
 * 외국어 쓰기 연습 (프랑스어 — 2026-12-15, 중국어는 같은 틀로 나중에) 도메인 로직. 순수함수, 테스트 대상.
 *
 * TOEFL과는 별개다. 목적(사용자 말): 듀오링고만으로는 직접 쓰거나 말하지 않아 실력이 늘지 않는다 —
 * **내 일상과 관련된 문장을 직접 써 보고 AI가 봐 주는** 연습. 쉬운 문법·쓰기 위주, 짧은 대화 포함.
 *
 * - 하루 `frenchGoal`(기본 5)문장. 문제는 AI가 만든다: 그날의 문법 주제 1개 + 사용자의 일상 소개(`about`)를 바탕으로
 *   한국어 문장(→ 목표 언어로 쓰기) 3개와 짧은 대화(상대의 말을 읽고 답하기) 2개.
 * - 사용자가 "하고 싶은 말"을 한국어로 등록하면 AI가 모범 문장을 붙여 문제로 넣는다(`origin: 'mine'`, 먼저 나온다).
 * - 판정·다시 쓰기·간격 반복은 TOEFL Writing 영작과 같은 규칙(`applyWritingResult`)을 쓴다.
 * - 저장: 학습 테이블 `LANG#<lang>` 파티션(문장), `META / lang-<lang>`(문법 진도·오늘의 문법·일상 소개).
 */

export type Lang = 'fr';

export const LANGS: readonly Lang[] = ['fr'];

export function isLang(v: unknown): v is Lang {
  return typeof v === 'string' && (LANGS as readonly string[]).includes(v);
}

export interface LangSpec {
  code: Lang;
  /** 한국어 이름 */
  name: string;
  /** 브라우저 음성·입력 언어 태그 */
  locale: string;
}

export const LANG_SPEC: Record<Lang, LangSpec> = {
  fr: { code: 'fr', name: '프랑스어', locale: 'fr-FR' },
};

/** 학습 테이블 파티션 키 */
export const langPartition = (lang: Lang): `LANG#${Lang}` => `LANG#${lang}`;
export const langMetaKey = (lang: Lang): `lang-${Lang}` => `lang-${lang}`;

/** 문제 한 건. WritingEntry와 같은 칸(korean = 문제, text = 모범 문장, note = 설명, 간격 반복)을 쓴다. */
export interface LangEntry extends WritingEntry {
  lang: Lang;
  /** ai = AI가 낸 문제, mine = 내가 등록한 "하고 싶은 말" */
  origin: 'ai' | 'mine';
  /** 대화 문제: 상대가 먼저 한 말(목표 언어)과 그 뜻 */
  context?: string;
  contextKo?: string;
  /** 문법 주제 id (GrammarTopic.id) */
  grammar?: string;
}

export interface GrammarTopic {
  /** 저장되는 id — 바꾸지 말 것 (문장·진도에 남는다). 추가는 끝에. */
  id: string;
  title: string;
  /** AI에게 주는 범위 */
  focus: string;
}

/** 프랑스어 입문(A1) 문법 순서 — 하루에 하나씩, 끝까지 가면 처음부터 조금 더 긴 문장으로 다시 돈다. */
export const FR_GRAMMAR: GrammarTopic[] = [
  { id: 'fr-01', title: 'être — 나는 ~이다', focus: 'être 현재형(je suis, tu es, il/elle est…)으로 직업·국적·상태 말하기' },
  { id: 'fr-02', title: 'avoir — 나는 ~가 있다', focus: 'avoir 현재형(j’ai, tu as…)으로 소유·나이·avoir faim/soif/sommeil 표현' },
  { id: 'fr-03', title: '관사 un/une/des · le/la/les', focus: '부정관사와 정관사 구분, 명사의 성' },
  { id: 'fr-04', title: '-er 동사 현재형', focus: 'parler, habiter, travailler, aimer, regarder 등 1군 동사 현재형' },
  { id: 'fr-05', title: '부정문 ne … pas', focus: 'ne … pas 위치, 모음 앞 n’' },
  { id: 'fr-06', title: '질문하기', focus: 'est-ce que, 억양 의문문, qu’est-ce que' },
  { id: 'fr-07', title: '형용사 성·수 일치', focus: '형용사의 여성형·복수형과 위치(petit, grand, content, fatigué…)' },
  { id: 'fr-08', title: '소유 형용사 mon/ma/mes', focus: 'mon, ma, mes, ton, ta, tes, son, sa, ses, notre, votre, leur' },
  { id: 'fr-09', title: 'aller + à — ~에 가다', focus: 'aller 현재형과 au / à la / à l’ / aux' },
  { id: 'fr-10', title: '가까운 미래 aller + 동사원형', focus: 'je vais + 동사원형으로 곧 할 일 말하기' },
  { id: 'fr-11', title: '부분관사 du/de la/des', focus: 'manger, boire, prendre와 음식·음료, du / de la / de l’ / des' },
  { id: 'fr-12', title: '부정문의 de (pas de)', focus: 'un/une/des/du/de la → pas de, il n’y a pas de' },
  { id: 'fr-13', title: 'faire 표현', focus: 'faire 현재형, faire du sport / la cuisine / les courses, 날씨 il fait beau/froid' },
  { id: 'fr-14', title: '시간·요일', focus: 'à huit heures, le lundi, ce soir, demain, le matin' },
  { id: 'fr-15', title: '대명동사 — 하루 일과', focus: 'se lever, se coucher, se doucher, s’appeler 현재형' },
  { id: 'fr-16', title: 'vouloir · pouvoir · devoir', focus: 'je veux / je peux / je dois + 동사원형, je voudrais' },
  { id: 'fr-17', title: '장소 전치사', focus: 'dans, sur, sous, devant, derrière, à côté de, chez' },
  { id: 'fr-18', title: '나라·도시와 venir de', focus: 'à Séoul, en France, au Japon, je viens de …' },
  { id: 'fr-19', title: '지시형용사 ce/cette/ces', focus: 'ce, cet, cette, ces' },
  { id: 'fr-20', title: '-ir · -re 동사', focus: 'finir, choisir, prendre, attendre, comprendre 현재형' },
  { id: 'fr-21', title: '복합과거 ① avoir', focus: 'j’ai mangé, j’ai travaillé, j’ai fait, j’ai pris — avoir + 과거분사' },
  { id: 'fr-22', title: '복합과거 ② être', focus: 'je suis allé(e), venu(e), resté(e), arrivé(e) — être + 과거분사와 성 일치' },
  { id: 'fr-23', title: '의문사', focus: 'où, quand, comment, pourquoi, combien, qui, quel(le)' },
  { id: 'fr-24', title: '비교', focus: 'plus … que, moins … que, aussi … que, meilleur, mieux' },
  { id: 'fr-25', title: '직접목적어 대명사 le/la/les', focus: 'je le vois, je l’aime, je ne les connais pas — 동사 앞 위치' },
  { id: 'fr-26', title: 'il y a · c’est · il est', focus: 'il y a, c’est + 명사, il/elle est + 형용사 구분' },
  { id: 'fr-27', title: '부탁·명령', focus: '명령형(tu/vous), s’il vous plaît, je voudrais, pouvez-vous …' },
  { id: 'fr-28', title: '빈도 부사와 ne … jamais', focus: 'souvent, toujours, parfois, tous les jours, ne … jamais, ne … plus' },
  { id: 'fr-29', title: '반과거 맛보기', focus: 'c’était, j’étais, j’avais, il faisait — 과거의 상태 묘사' },
  { id: 'fr-30', title: '문장 잇기', focus: 'parce que, mais, et, donc, quand, si + 현재' },
];

export const GRAMMAR: Record<Lang, GrammarTopic[]> = { fr: FR_GRAMMAR };

export interface LangLesson {
  /** 이 문법을 받은 날 (KST) */
  date: string;
  topicId: string;
  title: string;
  /** 한국어 설명 */
  explain: string;
  examples: { text: string; ko: string }[];
}

/** META / lang-<lang> */
export interface LangState {
  /** 내 일상 소개 — 문제를 내 생활에 맞추는 데 쓴다 */
  about?: string;
  /** 마지막으로 받은 문법 주제의 순번 (0부터, 목차를 넘어가면 다음 바퀴). 없으면 아직 시작 전 */
  topicIndex?: number;
  lesson?: LangLesson;
  /** 문제를 만든 횟수 (하루 상한용) */
  generated?: { date: string; count: number };
}

/** 한 번에 만드는 문제 수와 하루에 만들 수 있는 횟수 — 만들 때마다 Bedrock 1회 */
export const LANG_BATCH_SIZE = 5;
export const LANG_GENERATE_DAILY_CAP = 3;
export const LANG_ABOUT_MAX = 600;
export const LANG_KOREAN_MAX = 200;

/**
 * 오늘의 문법 주제. 같은 날에는 같은 주제를 쓰고(문제를 더 만들어도), 날이 바뀌면 다음 주제로 넘어간다.
 * `index`는 `LangState.topicIndex`에 저장할 값, `round`는 목차를 몇 바퀴째 도는지(0부터) — 두 번째 바퀴부터는 문장을 조금 길게 낸다.
 */
export function topicForToday(state: LangState, topics: GrammarTopic[], today: string): { topic: GrammarTopic; index: number; round: number; isNew: boolean } {
  const sameDay = state.lesson?.date === today && state.topicIndex !== undefined;
  const index = sameDay ? state.topicIndex! : state.topicIndex === undefined ? 0 : state.topicIndex + 1;
  return { topic: topics[index % topics.length], index, round: Math.floor(index / topics.length), isNew: !sameDay };
}

export function generatedToday(state: LangState, today: string): number {
  return state.generated?.date === today ? state.generated.count : 0;
}

/**
 * 출제 순서: ① 다시 쓸 날이 된 문장 ② 아직 안 써 본 문장 — 내가 등록한 것 먼저 ③ 써 본 문장(덜 나온 순) ④ 다시 쓸 날이 안 된 문장.
 * Writing과 같은 정렬(`pickQuizEntries`)에 "내 문장 먼저"만 얹는다.
 */
export function pickLangEntries<T extends LangEntry>(entries: T[], today: string): T[] {
  const mineFirst = [...entries].sort((a, b) => Number(b.origin === 'mine') - Number(a.origin === 'mine'));
  return pickQuizEntries(mineFirst, Number.MAX_SAFE_INTEGER, today) as T[];
}

/** 바로 낼 수 있는 "새 것": 다시 쓸 날이 됐거나 한 번도 안 써 본 문장 */
export function isFreshOrDue(e: LangEntry, today: string): boolean {
  if (e.status === 'excluded') return false;
  return e.nextReview ? e.nextReview <= today : e.quizCount === 0;
}

/**
 * 이번에 풀 문장 수. 오늘 목표가 남았으면 남은 만큼, 다 했으면(더 써 보기) 한 묶음.
 */
export function sessionSize(goal: number, doneToday: number): number {
  const left = goal - doneToday;
  return left > 0 ? left : LANG_BATCH_SIZE;
}

/** 새 문제를 만들어야 하는지: 바로 낼 문장이 이번 분량보다 적고, 오늘 만들 수 있는 횟수가 남았을 때. */
export function needsLangBatch(readyCount: number, size: number, generatedCount: number): boolean {
  return readyCount < size && generatedCount < LANG_GENERATE_DAILY_CAP;
}

/** 비교용 키: 소문자, 악센트 제거(é → e, ç → c), œ/æ 풀기, 글자·숫자·아포스트로피만. */
function langKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’`´]/g, "'")
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}']/gu, '');
}

/**
 * 답이 모범 문장과 같은지. 대소문자·문장부호·띄어쓰기와 **악센트 유무**는 보지 않는다 —
 * 악센트는 자판 문제일 때가 많아 틀렸다고 하지 않고, 결과 화면이 모범 문장과 나란히 보여 준다. 빈 답은 false.
 */
export function sameLangAnswer(answer: string, model: string): boolean {
  const a = langKey(answer);
  return a !== '' && a === langKey(model);
}

/** 같은 문제(한국어)가 이미 있는지 볼 때 쓰는 키 */
export function koreanKey(s: string): string {
  return s.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
}

export const hasHangul = (s: string): boolean => /[가-힣]/.test(s);
