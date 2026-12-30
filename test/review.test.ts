import { buildInvokeBody, buildMeaningPrompt, buildReviewPrompt, parseMeaningCheck, parseSentenceReview, responseText, REVIEW_EFFORT } from '../src/lib/bedrock';

describe('문장 검수 프롬프트', () => {
  it('주어진 것만 넣는다', () => {
    expect(buildReviewPrompt({ answer: 'I goes.' })).toBe('학습자 답: I goes.\n\nJSON으로만 답하라.');
    const full = buildReviewPrompt({ answer: 'i goes', korean: '나는 간다.', reference: 'I go.', spoken: true });
    expect(full).toContain('학습자 답 (말로 한 답): i goes');
    expect(full).toContain('의도한 뜻: 나는 간다.');
    expect(full).toContain('참고 문장: I go.');
  });
});

describe('parseSentenceReview', () => {
  const input = { answer: ' I goes to school. ', korean: '나는 학교에 간다.' };

  it('고친 곳과 판정을 읽는다', () => {
    const r = parseSentenceReview(
      '설명 {"verdict":"Minor","corrected":"I go to school.","korean":"나는 학교에 간다.","fixes":[{"from":"goes","to":"go","why":"1인칭"}],"comment":""}',
      input
    );
    expect(r).toEqual({ verdict: 'minor', corrected: 'I go to school.', korean: '나는 학교에 간다.', fixes: [{ from: 'goes', to: 'go', why: '1인칭' }], comment: undefined });
  });

  it('correct면 답 그대로 두고 fixes를 비운다', () => {
    const r = parseSentenceReview('{"verdict":"correct","corrected":"Something else.","korean":"","fixes":[{"from":"a","to":"b","why":"x"}]}', input);
    expect(r.corrected).toBe('I goes to school.');
    expect(r.fixes).toEqual([]);
    expect(r.korean).toBe('나는 학교에 간다.');
  });

  it('쓸모없는 fix는 버리고 5개까지만', () => {
    const fixes = [{ from: 'a', to: 'a', why: '' }, null, 'x', ...Array.from({ length: 6 }, (_, i) => ({ from: `f${i}`, to: `t${i}`, why: 'w' }))];
    const r = parseSentenceReview(JSON.stringify({ verdict: 'wrong', corrected: '', korean: '뜻', fixes }), input);
    expect(r.fixes.map((f) => f.from)).toEqual(['f0', 'f1', 'f2', 'f3', 'f4']);
    expect(r.corrected).toBe('I goes to school.');
  });

  it('더 나은 영작(better)과 이유를 읽는다', () => {
    const r = parseSentenceReview(
      JSON.stringify({ verdict: 'minor', corrected: 'I go to school.', korean: '뜻', fixes: [], better: 'I head to school.', betterWhy: '이유', comment: '요점' }),
      input
    );
    expect(r.better).toBe('I head to school.');
    expect(r.betterWhy).toBe('이유');
    expect(r.comment).toBe('요점');
  });

  it('corrected·답과 사실상 같은 better는 버린다 (띄어쓰기·문장부호만 다른 것 포함)', () => {
    const same = parseSentenceReview(JSON.stringify({ verdict: 'minor', corrected: 'I go to school.', korean: '뜻', fixes: [], better: 'i go to school', betterWhy: 'x' }), input);
    expect(same.better).toBeUndefined();
    expect(same.betterWhy).toBeUndefined();
    const spaced = parseSentenceReview(
      JSON.stringify({ verdict: 'correct', corrected: '', korean: '뜻', fixes: [], better: 'I have class at 8:30 PM.' }),
      { answer: 'I have class at 8:30PM' }
    );
    expect(spaced.better).toBeUndefined();
  });

  it('판정을 못 읽으면 throw', () => {
    expect(() => parseSentenceReview('{"verdict":"maybe"}', input)).toThrow();
    expect(() => parseSentenceReview('no json', input)).toThrow();
  });
});

describe('responseText', () => {
  it('thinking 블록이 먼저 와도 text만 이어 붙인다', () => {
    expect(responseText({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] })).toBe('{"a":1}');
    expect(responseText({ content: [{ type: 'text', text: 'hi' }] })).toBe('hi');
    expect(responseText({})).toBe('');
    expect(responseText(undefined)).toBe('');
  });
});

describe('Bedrock 요청 본문 — 생각의 깊이', () => {
  it('effort를 주면 output_config에 넣고, 안 주면 넣지 않는다 (옛 모델은 effort를 받지 않는다)', () => {
    expect(buildInvokeBody('sys', 'hi', 100, 'high')).toMatchObject({ max_tokens: 100, output_config: { effort: 'high' } });
    expect(buildInvokeBody('sys', 'hi', 100)).not.toHaveProperty('output_config');
  });

  it('영작 검수는 high로 깊게 생각시킨다 (사용자 결정 2026-12-15)', () => {
    expect(REVIEW_EFFORT).toBe('high');
  });
});

describe('해석 검수 (단어 복습)', () => {
  it('표현·단어장의 뜻·학습자 해석을 넣는다', () => {
    const p = buildMeaningPrompt({ text: 'alleviate', kind: 'word', meaning: '완화하다', answer: '줄이다' });
    expect(p).toBe('표현 (단어/표현): alleviate\n단어장의 뜻: 완화하다\n학습자 해석: 줄이다\n\nJSON으로만 답하라.');
    expect(buildMeaningPrompt({ text: 'It rains.', kind: 'sentence', answer: '비가 온다' })).not.toContain('단어장의 뜻');
  });

  it('판정과 한 줄 설명을 읽고, 판정을 못 읽으면 throw', () => {
    expect(parseMeaningCheck('{"verdict":"Partial","comment":" 뉘앙스 "}')).toEqual({ verdict: 'partial', comment: '뉘앙스' });
    expect(parseMeaningCheck('{"verdict":"correct","comment":""}')).toEqual({ verdict: 'correct', comment: undefined });
    expect(() => parseMeaningCheck('{"verdict":"minor"}')).toThrow();
  });
});
