import { diffEdits, diffWords, type DiffOp } from '../src/domain/text-diff';

const show = (ops: DiffOp[]) => ops.map((o) => (o.op === 'same' ? o.text : o.op === 'del' ? `[-${o.text}]` : `[+${o.text}]`)).join(' ');
const mineOf = (ops: DiffOp[]) => ops.filter((o) => o.op !== 'ins').map((o) => o.text).join(' ');
const fixedOf = (ops: DiffOp[]) => ops.filter((o) => o.op !== 'del').map((o) => o.text).join(' ');

describe('diffEdits — 내 문장에서 고쳐야 할 곳', () => {
  it('바뀐 단어는 내 것(del) 다음에 고친 것(ins)', () => {
    expect(show(diffEdits('I go to school yesterday.', 'I went to school yesterday.'))).toBe('I [-go] [+went] to school yesterday.');
  });

  it('빠진 단어는 ins만, 필요 없는 단어는 del만', () => {
    expect(show(diffEdits('She is teacher.', 'She is a teacher.'))).toBe('She is [+a] teacher.');
    expect(show(diffEdits('I am very agree.', 'I agree.'))).toBe('I [-am] [-very] agree.');
  });

  it('대소문자·문장부호도 고친 곳이면 보인다', () => {
    expect(show(diffEdits('i like it', 'I like it.'))).toBe('[-i] [+I] like [-it] [+it.]');
  });

  it('애매한 띄어쓰기(8:30 PM / e-mail)는 틀린 곳이 아니다', () => {
    expect(diffEdits('We meet at 8:30 PM.', 'We meet at 8:30PM.').every((o) => o.op === 'same')).toBe(true);
    expect(diffEdits('Send an e-mail.', 'Send an email.').every((o) => o.op === 'same')).toBe(true);
  });

  it('내 문장·고친 문장을 그대로 되살린다', () => {
    const mine = 'Yesterday I have went to the the park with my friend';
    const fixed = 'Yesterday, I went to the park with my friends.';
    const ops = diffEdits(mine, fixed);
    expect(mineOf(ops)).toBe(mine);
    expect(fixedOf(ops)).toBe(fixed);
  });

  it('빈 답', () => {
    expect(show(diffEdits('', 'Hello.'))).toBe('[+Hello.]');
  });
});

describe('diffWords — 정답 문장과 비교 (대소문자·문장부호 무시)', () => {
  it('정답에서 빠뜨린 단어만 hit=false', () => {
    const d = diffWords('i go to school', 'I went to school.');
    expect(d.model.filter((w) => !w.hit).map((w) => w.text)).toEqual(['went']);
    expect(d.mine.filter((w) => !w.hit).map((w) => w.text)).toEqual(['go']);
  });
});
