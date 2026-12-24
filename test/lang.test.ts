import {
  FR_GRAMMAR,
  ZH_GRAMMAR,
  GRAMMAR,
  LANGS,
  sameReading,
  matchesLangEntry,
  LANG_GENERATE_DAILY_CAP,
  topicForToday,
  pickLangEntries,
  isFreshOrDue,
  sessionSize,
  needsLangBatch,
  sameLangAnswer,
  koreanKey,
  type LangEntry,
  type LangState,
} from '../src/domain/lang';
import { buildLangBatchPrompt, parseLangBatch, parseLangCompose, parseLangReview, buildLangReviewPrompt, langReviewSystemPrompt, langBatchSystemPrompt, langComposeSystemPrompt } from '../src/lib/bedrock-lang';
import { diffWords, diffEdits, diffJoiner } from '../src/domain/text-diff';

const TODAY = '2026-12-15';
const entry = (n: number, f: Partial<LangEntry> = {}): LangEntry => ({
  pageId: String(n).padStart(32, '0'), lang: 'fr', origin: 'ai', text: `Phrase ${n}.`, korean: `문장 ${n}`, quizCount: 0, status: 'active', createdDate: TODAY, ...f,
});
const lesson = (date: string) => ({ date, topicId: 'x', title: 't', explain: 'e', examples: [] });

describe('문법 주제 진도', () => {
  it('목차 id는 겹치지 않는다', () => {
    expect(new Set(FR_GRAMMAR.map((t) => t.id)).size).toBe(FR_GRAMMAR.length);
  });

  it('처음엔 1번, 같은 날은 그대로, 날이 바뀌면 다음 주제', () => {
    expect(topicForToday({}, FR_GRAMMAR, TODAY)).toMatchObject({ index: 0, round: 0, isNew: true, topic: { id: 'fr-01' } });
    const same: LangState = { topicIndex: 3, lesson: lesson(TODAY) };
    expect(topicForToday(same, FR_GRAMMAR, TODAY)).toMatchObject({ index: 3, isNew: false, topic: { id: 'fr-04' } });
    const next: LangState = { topicIndex: 3, lesson: lesson('2026-12-14') };
    expect(topicForToday(next, FR_GRAMMAR, TODAY)).toMatchObject({ index: 4, isNew: true, topic: { id: 'fr-05' } });
  });

  it('목차를 다 돌면 처음부터 다음 바퀴', () => {
    const last: LangState = { topicIndex: FR_GRAMMAR.length - 1, lesson: lesson('2026-12-14') };
    expect(topicForToday(last, FR_GRAMMAR, TODAY)).toMatchObject({ index: FR_GRAMMAR.length, round: 1, topic: { id: 'fr-01' } });
  });
});

describe('출제 순서', () => {
  it('다시 쓸 날이 된 것 → 안 써 본 내 문장 → 안 써 본 AI 문제 → 써 본 것 → 아직 날이 안 된 것', () => {
    const list = [
      entry(1, { quizCount: 2, lastQuizzed: '2026-12-10' }),
      entry(2),
      entry(3, { origin: 'mine' }),
      entry(4, { quizCount: 1, box: 1, nextReview: TODAY }),
      entry(5, { quizCount: 1, box: 2, nextReview: '2026-12-20' }),
      entry(6, { status: 'excluded' }),
    ];
    expect(pickLangEntries(list, TODAY).map((e) => Number(e.pageId))).toEqual([4, 3, 2, 1, 5]);
  });

  it('바로 낼 수 있는 문장 = 다시 쓸 날이 됐거나 한 번도 안 써 본 것', () => {
    expect(isFreshOrDue(entry(1), TODAY)).toBe(true);
    expect(isFreshOrDue(entry(1, { quizCount: 1 }), TODAY)).toBe(false);
    expect(isFreshOrDue(entry(1, { quizCount: 1, nextReview: TODAY }), TODAY)).toBe(true);
    expect(isFreshOrDue(entry(1, { quizCount: 1, nextReview: '2026-12-16' }), TODAY)).toBe(false);
    expect(isFreshOrDue(entry(1, { status: 'excluded' }), TODAY)).toBe(false);
  });

  it('오늘 남은 만큼만, 다 했으면 한 묶음 더 / 모자라면 만들되 하루 상한까지', () => {
    expect(sessionSize(5, 0)).toBe(5);
    expect(sessionSize(5, 3)).toBe(2);
    expect(sessionSize(5, 5)).toBe(5);
    expect(needsLangBatch(1, 5, 0)).toBe(true);
    expect(needsLangBatch(5, 5, 0)).toBe(false);
    expect(needsLangBatch(0, 5, LANG_GENERATE_DAILY_CAP)).toBe(false);
  });
});

describe('sameLangAnswer', () => {
  it('악센트·대소문자·문장부호·아포스트로피 모양은 보지 않는다', () => {
    expect(sameLangAnswer("j'ai ete fatigue", 'J’ai été fatigué.')).toBe(true);
    expect(sameLangAnswer('Ca va bien, merci. Et vous?', 'Ça va bien, merci. Et vous ?')).toBe(true);
    expect(sameLangAnswer('ma soeur', 'Ma sœur')).toBe(true);
  });

  it('단어가 다르면 다르다, 빈 답은 틀림', () => {
    expect(sameLangAnswer('Je ai un chat', 'J’ai un chat.')).toBe(false);
    expect(sameLangAnswer('J’ai une chat', 'J’ai un chat.')).toBe(false);
    expect(sameLangAnswer('  ', 'Oui.')).toBe(false);
  });

  it('한국어 문제 키는 띄어쓰기·문장부호를 뺀다', () => {
    expect(koreanKey('나는  커피를 마셔요!')).toBe(koreanKey('나는 커피를 마셔요.'));
  });
});

describe('프랑스어 비교 (text-diff)', () => {
  it('악센트가 다르면 다른 단어로 표시하고, 떨어진 물음표는 앞 단어에 붙인다', () => {
    const d = diffWords('Ca va ?', 'Ça va ?');
    expect(d.model).toEqual([{ text: 'Ça', hit: false }, { text: 'va ?', hit: true }]);
    expect(diffWords('Tu es ou?', 'Tu es où ?').model.map((w) => w.hit)).toEqual([true, true, false]);
  });

  it('고친 문장 비교에서 물음표 앞 띄어쓰기는 고친 것으로 치지 않는다', () => {
    expect(diffEdits('Et vous?', 'Et vous ?').every((o) => o.op === 'same')).toBe(true);
  });
});

describe('문제 만들기 프롬프트·파서', () => {
  const base = { lang: 'fr' as const, topic: FR_GRAMMAR[0], round: 0, recent: [], count: 5, withLesson: true };

  it('주제·개수·소개·최근 문제를 넣는다', () => {
    const p = buildLangBatchPrompt({ ...base, about: ' 서울 개발자 ', recent: ['나는 학생이에요.'] });
    expect(p).toContain('오늘의 문법 주제: être — 나는 ~이다');
    expect(p).toContain('문장 문제 3개, 대화 문제 2개');
    expect(p).toContain('학습자 소개: 서울 개발자');
    expect(p).toContain('- 나는 학생이에요.');
    expect(p).toContain('lesson: 만든다');
    const again = buildLangBatchPrompt({ ...base, round: 1, withLesson: false });
    expect(again).toContain('lesson: 만들지 않는다');
    expect(again).toContain('조금 길게');
    expect(again).not.toContain('학습자 소개');
  });

  it('문제와 문법 설명을 읽고, 빈 문제는 버린다', () => {
    const b = parseLangBatch(
      JSON.stringify({
        lesson: { explain: ' 설명 ', examples: [{ text: 'Je suis là.', ko: '나 여기 있어.' }, { text: '', ko: 'x' }] },
        items: [
          { korean: '나는 학생이에요.', answer: 'Je suis étudiant.', note: '메모' },
          { korean: '', answer: 'x' },
          { korean: '네.', answer: 'Oui.', context: 'Ça va ?', contextKo: '잘 지내?' },
          { korean: '뜻만', answer: 'Non.', contextKo: '문맥 없는 뜻은 버린다' },
        ],
      }),
      5
    );
    expect(b.lesson).toEqual({ explain: '설명', examples: [{ text: 'Je suis là.', ko: '나 여기 있어.' }] });
    expect(b.items).toEqual([
      { korean: '나는 학생이에요.', answer: 'Je suis étudiant.', note: '메모', context: undefined, contextKo: undefined },
      { korean: '네.', answer: 'Oui.', note: undefined, context: 'Ça va ?', contextKo: '잘 지내?' },
      { korean: '뜻만', answer: 'Non.', note: undefined, context: undefined, contextKo: undefined },
    ]);
  });

  it('개수를 넘기면 자르고, 쓸 문제가 없으면 throw', () => {
    const items = Array.from({ length: 8 }, (_, i) => ({ korean: `k${i}`, answer: `a${i}` }));
    expect(parseLangBatch(JSON.stringify({ items }), 5).items).toHaveLength(5);
    expect(parseLangBatch(JSON.stringify({ items }), 5).lesson).toBeUndefined();
    expect(() => parseLangBatch('{"items": []}', 5)).toThrow();
  });

  it('모범 문장 응답', () => {
    expect(parseLangCompose('{"answer": " Je bois un café. ", "note": ""}')).toEqual({ answer: 'Je bois un café.', note: undefined });
    expect(() => parseLangCompose('{"answer": ""}')).toThrow();
  });
});

describe('검수 프롬프트·파서', () => {
  const input = { lang: 'fr' as const, answer: ' Je suis etudiant ', korean: '나는 학생이에요.' };

  it('대화 문맥·참고 문장을 넣고, 악센트만 틀린 것은 correct라고 알려 준다', () => {
    const p = buildLangReviewPrompt({ ...input, reference: 'Je suis étudiant.', context: 'Tu fais quoi ?' });
    expect(p).toBe('상대가 한 말: Tu fais quoi ?\n학습자 답:  Je suis etudiant \n의도한 뜻: 나는 학생이에요.\n참고 문장: Je suis étudiant.\n\nJSON으로만 답하라.');
    expect(langReviewSystemPrompt('fr')).toContain('악센트');
  });

  it('correct여도 악센트만 바로잡은 문장과 fixes는 남긴다', () => {
    const r = parseLangReview(
      JSON.stringify({ verdict: 'correct', corrected: 'Je suis étudiant.', korean: '', fixes: [{ from: 'etudiant', to: 'étudiant', why: '악센트' }] }),
      input
    );
    expect(r).toMatchObject({ verdict: 'correct', corrected: 'Je suis étudiant.', korean: '나는 학생이에요.', fixes: [{ from: 'etudiant', to: 'étudiant', why: '악센트' }] });
  });

  it('correct인데 단어까지 바꾼 corrected는 버린다', () => {
    const r = parseLangReview(JSON.stringify({ verdict: 'correct', corrected: 'Je suis élève.', fixes: [{ from: 'etudiant', to: 'élève', why: 'x' }] }), input);
    expect(r.corrected).toBe('Je suis etudiant');
    expect(r.fixes).toEqual([]);
  });

  it('minor는 고친 문장·fixes·better를 읽고, 판정이 없으면 throw', () => {
    const r = parseLangReview(
      JSON.stringify({ verdict: 'Minor', corrected: 'Je suis étudiant.', korean: '뜻', fixes: [{ from: 'a', to: 'a', why: '' }, { from: '', to: 'étudiant', why: '빠짐' }], better: 'Je suis etudiant.', comment: '요점' }),
      { ...input, answer: 'Je étudiant' }
    );
    expect(r).toEqual({ verdict: 'minor', corrected: 'Je suis étudiant.', korean: '뜻', fixes: [{ from: '', to: 'étudiant', why: '빠짐' }], comment: '요점' });
    expect(() => parseLangReview('{"verdict": "great"}', input)).toThrow();
  });
});

describe('중국어', () => {
  it('모든 언어에 문법 목차가 있고 id는 언어 코드로 시작하며 겹치지 않는다', () => {
    for (const lang of LANGS) {
      const ids = GRAMMAR[lang].map((t) => t.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.every((x) => x.startsWith(`${lang}-`))).toBe(true);
    }
    expect(ZH_GRAMMAR).toHaveLength(30);
    expect(topicForToday({}, ZH_GRAMMAR, TODAY).topic.id).toBe('zh-01');
  });

  it('한자 답은 문장부호·띄어쓰기를 보지 않는다', () => {
    expect(sameLangAnswer('我是学生', '我是学生。')).toBe(true);
    expect(sameLangAnswer('你好 吗?', '你好吗？')).toBe(true);
    expect(sameLangAnswer('我是老师', '我是学生。')).toBe(false);
    expect(sameLangAnswer('。', '好。')).toBe(false);
  });

  it('병음으로 쓴 답은 성조 표시가 없어도 맞다 (한자가 섞이면 병음으로 보지 않는다)', () => {
    const entry = { text: '我是学生。', reading: 'wǒ shì xuésheng' };
    expect(sameReading('wo shi xuesheng', entry.reading)).toBe(true);
    expect(sameReading('Wǒ shì xué sheng.', entry.reading)).toBe(true);
    expect(sameReading('nv peng you', 'nǚ péngyou')).toBe(true);
    expect(sameReading('wo shi laoshi', entry.reading)).toBe(false);
    expect(sameReading('我 shi xuesheng', entry.reading)).toBe(false);
    expect(sameReading('', entry.reading)).toBe(false);
    expect(sameReading('wo shi xuesheng', undefined)).toBe(false);
    expect(matchesLangEntry('wo shi xuesheng', entry)).toBe(true);
    expect(matchesLangEntry('我是学生', entry)).toBe(true);
    // 읽는 법이 없는 언어(프랑스어)는 그대로
    expect(matchesLangEntry('je suis la', { text: 'Je suis là.' })).toBe(true);
  });

  it('비교는 한 글자씩, 문장부호는 앞 글자에 붙이고 붙여서 보여 준다', () => {
    const d = diffWords('我去公司明天', '我明天去公司。');
    expect(d.model.map((w) => w.text)).toEqual(['我', '明', '天', '去', '公', '司。']);
    expect(d.model.filter((w) => !w.hit).map((w) => w.text)).toEqual(['明', '天']);
    expect(d.mine.filter((w) => !w.hit).map((w) => w.text)).toEqual(['明', '天']);
    expect(diffEdits('我是学生', '我是学生。').every((o) => o.op === 'same')).toBe(false); // 빠진 마침표는 고친 곳
    expect(diffEdits('我不有猫', '我没有猫').map((o) => `${o.op}:${o.text}`)).toEqual(['same:我', 'del:不', 'ins:没', 'same:有', 'same:猫']);
    expect(diffJoiner('我是学生。')).toBe('');
    expect(diffJoiner('Je suis là.')).toBe(' ');
    // 프랑스어·영어는 그대로 단어 단위
    expect(diffWords('I go', 'I went').model.map((w) => w.text)).toEqual(['I', 'went']);
  });

  it('프롬프트: 중국어만 병음 칸을 달라고 한다', () => {
    expect(langBatchSystemPrompt('zh')).toContain('"reading": ""');
    expect(langBatchSystemPrompt('zh')).toContain('"contextReading": ""');
    expect(langBatchSystemPrompt('zh')).toContain('간체자');
    expect(langComposeSystemPrompt('zh')).toContain('{"answer": "", "note": "", "reading": ""}');
    expect(langReviewSystemPrompt('zh')).toContain('"betterReading": ""');
    expect(langReviewSystemPrompt('zh')).toContain('병음으로 쓴 답');
    for (const p of [langBatchSystemPrompt('fr'), langComposeSystemPrompt('fr'), langReviewSystemPrompt('fr')]) {
      expect(p).not.toContain('reading');
      expect(p).not.toContain('병음');
    }
    expect(langComposeSystemPrompt('fr')).toContain('{"answer": "", "note": ""}');
  });

  it('문제·모범 문장 파서가 병음을 읽는다 (대화가 아니면 contextReading은 버린다)', () => {
    const b = parseLangBatch(
      JSON.stringify({
        lesson: { explain: '설명', examples: [{ text: '我是韩国人。', ko: '나는 한국 사람이에요.', reading: 'wǒ shì Hánguó rén' }] },
        items: [
          { korean: '나는 학생이에요.', answer: '我是学生。', reading: 'wǒ shì xuésheng', contextReading: 'x' },
          { korean: '네, 맞아요.', answer: '是的。', reading: 'shì de', context: '你是学生吗？', contextKo: '학생이에요?', contextReading: 'nǐ shì xuésheng ma' },
        ],
      }),
      5
    );
    expect(b.lesson?.examples[0].reading).toBe('wǒ shì Hánguó rén');
    expect(b.items[0]).toMatchObject({ reading: 'wǒ shì xuésheng', contextReading: undefined });
    expect(b.items[1]).toMatchObject({ context: '你是学生吗？', contextReading: 'nǐ shì xuésheng ma' });
    expect(parseLangCompose('{"answer":"我喝咖啡。","note":"喝: 마시다","reading":"wǒ hē kāfēi"}')).toEqual({ answer: '我喝咖啡。', note: '喝: 마시다', reading: 'wǒ hē kāfēi' });
  });

  it('검수: 병음으로 쓴 맞는 답은 한자로 옮긴 문장을 보여 주고, 참고 문장에 병음을 붙여 보낸다', () => {
    const input = { lang: 'zh' as const, answer: 'wo shi xuesheng', korean: '나는 학생이에요.', reference: '我是学生。', referenceReading: 'wǒ shì xuésheng' };
    expect(buildLangReviewPrompt(input)).toContain('참고 문장: 我是学生。 (wǒ shì xuésheng)');
    const ok = parseLangReview(JSON.stringify({ verdict: 'correct', corrected: '我是学生。', reading: 'wǒ shì xuésheng', fixes: [{ from: 'wo shi xuesheng', to: '我是学生', why: '병음 → 한자' }] }), input);
    expect(ok).toMatchObject({ verdict: 'correct', corrected: '我是学生。', reading: 'wǒ shì xuésheng', fixes: [{ to: '我是学生' }] });
    // correct인데 다른 문장으로 바꾼 corrected는 버리고, 그 병음도 버린다
    const other = parseLangReview(JSON.stringify({ verdict: 'correct', corrected: '我是老师。', reading: 'wǒ shì lǎoshī' }), input);
    expect(other.corrected).toBe('wo shi xuesheng');
    expect(other.reading).toBeUndefined();
    const wrong = parseLangReview(
      JSON.stringify({ verdict: 'minor', corrected: '我没有猫。', reading: 'wǒ méiyǒu māo', fixes: [{ from: '不', to: '没', why: '有의 부정은 没' }], better: '我没养猫。', betterWhy: 'w', betterReading: 'wǒ méi yǎng māo' }),
      { lang: 'zh', answer: '我不有猫' }
    );
    expect(wrong).toMatchObject({ verdict: 'minor', corrected: '我没有猫。', reading: 'wǒ méiyǒu māo', better: '我没养猫。', betterReading: 'wǒ méi yǎng māo' });
  });
});
