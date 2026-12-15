import { buildReviewPrompt, parseSentenceReview } from '../src/lib/bedrock';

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

  it('쓸모없는 fix는 버리고 4개까지만', () => {
    const fixes = [{ from: 'a', to: 'a', why: '' }, null, 'x', ...Array.from({ length: 6 }, (_, i) => ({ from: `f${i}`, to: `t${i}`, why: 'w' }))];
    const r = parseSentenceReview(JSON.stringify({ verdict: 'wrong', corrected: '', korean: '뜻', fixes }), input);
    expect(r.fixes.map((f) => f.from)).toEqual(['f0', 'f1', 'f2', 'f3']);
    expect(r.corrected).toBe('I goes to school.');
  });

  it('판정을 못 읽으면 throw', () => {
    expect(() => parseSentenceReview('{"verdict":"maybe"}', input)).toThrow();
    expect(() => parseSentenceReview('no json', input)).toThrow();
  });
});
