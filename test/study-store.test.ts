import { buildUpdateExpression, newEntryId } from '../src/lib/study-store';
import { missingRows } from '../scripts/import-notion-to-study';

describe('buildUpdateExpression', () => {
  it('값이 있으면 SET, undefined면 REMOVE', () => {
    expect(buildUpdateExpression({ box: 2, nextReview: undefined, tags: [] })).toEqual({
      UpdateExpression: 'SET #f0 = :v0, #f2 = :v2 REMOVE #f1',
      ExpressionAttributeNames: { '#f0': 'box', '#f1': 'nextReview', '#f2': 'tags' },
      ExpressionAttributeValues: { ':v0': 2, ':v2': [] },
    });
  });

  it('지우기만 하면 값 맵이 없다 (DynamoDB는 빈 맵을 거절한다)', () => {
    expect(buildUpdateExpression({ note: undefined })).toEqual({ UpdateExpression: 'REMOVE #f0', ExpressionAttributeNames: { '#f0': 'note' } });
  });

  it('키는 바꾸지 않고, 바꿀 게 없으면 undefined', () => {
    expect(buildUpdateExpression({ pk: 'X', sk: 'Y', pageId: 'Z' })).toBeUndefined();
    expect(buildUpdateExpression({})).toBeUndefined();
  });
});

describe('newEntryId', () => {
  it('Telegram 버튼 callback_data에 들어가는 32자 hex', () => {
    expect(newEntryId()).toMatch(/^[0-9a-f]{32}$/);
    expect(newEntryId()).not.toBe(newEntryId());
  });
});

describe('Notion 가져오기', () => {
  it('학습 테이블에 없는 행만, 제목이 빈 행은 빼고', () => {
    const fresh = [{ pageId: 'a', text: 'one' }, { pageId: 'b', text: 'two' }, { pageId: 'c', text: ' ' }];
    expect(missingRows([{ pageId: 'a' }], fresh)).toEqual([{ pageId: 'b', text: 'two' }]);
    expect(missingRows([], [])).toEqual([]);
  });
});
