import { randomUUID } from 'crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  DeleteCommand,
  QueryCommand,
  UpdateCommand,
  BatchWriteCommand,
} from '@aws-sdk/lib-dynamodb';
import { DEFAULTS } from './constants';
import { normalizeVocabKey } from '../domain/vocab';
import { emptyDay, type DayRecord, type MissionSettings } from '../domain/missions';
import type { LoginState } from '../domain/web-auth';
import { langPartition, type Lang, type LangEntry, type LangState } from '../domain/lang';
import type { ListeningEntry } from '../domain/listening';
import type { Article, Category, VocabEntry, WritingEntry } from './types';

/**
 * 학습 테이블 (pk, sk) — 단어장·Writing 문장의 **원본 저장소** (2026-12-14 결정. 그 전엔 Notion이 원본이고 여기는 사본이었다).
 *   VOCAB   / <id>          표현·문장 한 건
 *   WRITING / <id>          Writing 문장 한 건
 *   LISTENING / <id>        듣기 문장 한 건 (글만 — 소리는 기기가 읽는다. src/domain/listening.ts)
 *   LANG#fr / <id>          외국어 쓰기 연습 문제 한 건 (프랑스어 — src/domain/lang.ts)
 *   TRASH   / <KIND>#<id>   삭제한 행 (되살릴 수 있게 옮겨 둔다)
 *   DAY     / <YYYY-MM-DD>  하루치 미션 기록 (KST)
 *   META    / settings | login | sync(마지막 Notion 가져오기 기록) | lang-fr(문법 진도·오늘의 문법·일상 소개)
 * 웹(WebFn)·앱·Telegram(VocabFn·WritingFn·Feedback)이 모두 여기에 읽고 쓴다. Notion에는 쓰지 않는다.
 * id는 하이픈 없는 32자 hex — Notion에서 옮겨 온 행은 옛 page id 그대로라 필드 이름이 `pageId`다
 * (Telegram 버튼 callback_data에 이 id가 들어가므로 형식을 바꾸지 말 것).
 */

const region = process.env.AWS_REGION ?? DEFAULTS.BEDROCK_REGION;
const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), {
  marshallOptions: { removeUndefinedValues: true },
});

export type MirrorKind = 'VOCAB' | 'WRITING';

function strip<T>(item: Record<string, unknown>): T {
  const { pk: _pk, sk: _sk, ...rest } = item;
  return rest as T;
}

async function queryPartition<T>(table: string, pk: string, fromSk?: string): Promise<T[]> {
  const items: T[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await doc.send(
      new QueryCommand({
        TableName: table,
        KeyConditionExpression: fromSk ? 'pk = :pk AND sk >= :from' : 'pk = :pk',
        ExpressionAttributeValues: fromSk ? { ':pk': pk, ':from': fromSk } : { ':pk': pk },
        ExclusiveStartKey: startKey,
      })
    );
    items.push(...(res.Items ?? []).map((i) => strip<T>(i)));
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return items;
}

// ---- 단어장 · Writing (원본) ----

export type EntryKind = 'VOCAB' | 'WRITING' | 'LISTENING' | `LANG#${Lang}`;
export type VocabFields = Partial<Omit<VocabEntry, 'pageId' | 'createdDate'>>;
export type WritingFields = Partial<Omit<WritingEntry, 'pageId' | 'createdDate'>>;

/** 새 행의 id — 옛 Notion page id와 같은 모양(32자 hex). */
export const newEntryId = (): string => randomUUID().replace(/-/g, '');

export const listVocab = (table: string) => queryPartition<VocabEntry>(table, 'VOCAB');
export const listWriting = (table: string) => queryPartition<WritingEntry>(table, 'WRITING');

export async function getEntry<T>(table: string, kind: EntryKind, id: string): Promise<T | undefined> {
  const res = await doc.send(new GetCommand({ TableName: table, Key: { pk: kind, sk: id } }));
  return res.Item ? strip<T>(res.Item) : undefined;
}

/** 새 행 저장. 같은 id가 이미 있으면 실패한다 (덮어쓰지 않는다). */
export async function createEntry<T extends VocabEntry | WritingEntry | ListeningEntry>(table: string, kind: EntryKind, entry: T): Promise<T> {
  await doc.send(
    new PutCommand({ TableName: table, Item: { ...entry, pk: kind, sk: entry.pageId }, ConditionExpression: 'attribute_not_exists(pk)' })
  );
  return entry;
}

/**
 * 부분 갱신식. 값이 있는 키는 SET, undefined인 키는 REMOVE. 키(pk·sk·pageId)는 바꾸지 않는다. 바꿀 게 없으면 undefined. 순수함수.
 */
export function buildUpdateExpression(fields: Record<string, unknown>):
  | { UpdateExpression: string; ExpressionAttributeNames: Record<string, string>; ExpressionAttributeValues?: Record<string, unknown> }
  | undefined {
  const sets: string[] = [];
  const removes: string[] = [];
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  Object.entries(fields).forEach(([key, value], i) => {
    if (key === 'pk' || key === 'sk' || key === 'pageId') return;
    names[`#f${i}`] = key;
    if (value === undefined) removes.push(`#f${i}`);
    else {
      sets.push(`#f${i} = :v${i}`);
      values[`:v${i}`] = value;
    }
  });
  if (sets.length === 0 && removes.length === 0) return undefined;
  return {
    UpdateExpression: [sets.length ? `SET ${sets.join(', ')}` : '', removes.length ? `REMOVE ${removes.join(', ')}` : ''].filter(Boolean).join(' '),
    ExpressionAttributeNames: names,
    ...(sets.length ? { ExpressionAttributeValues: values } : {}),
  };
}

/**
 * 준 칸만 고친다 (값이 undefined인 키는 그 칸을 지운다). 다른 칸은 건드리지 않으므로
 * Telegram 버튼과 웹·앱이 같은 행을 거의 동시에 고쳐도 서로의 칸을 덮지 않는다. 없는 행이면 undefined.
 */
export async function updateEntry<T extends VocabEntry | WritingEntry | ListeningEntry>(
  table: string,
  kind: EntryKind,
  id: string,
  fields: Partial<Omit<T, 'pageId'>>
): Promise<T | undefined> {
  const expr = buildUpdateExpression(fields);
  if (!expr) return getEntry<T>(table, kind, id);
  try {
    const res = await doc.send(
      new UpdateCommand({
        TableName: table,
        Key: { pk: kind, sk: id },
        ...expr,
        ConditionExpression: 'attribute_exists(pk)',
        ReturnValues: 'ALL_NEW',
      })
    );
    return res.Attributes ? strip<T>(res.Attributes) : undefined;
  } catch (err) {
    if ((err as { name?: string }).name === 'ConditionalCheckFailedException') return undefined;
    throw err;
  }
}

/** 삭제 = TRASH 파티션으로 옮긴다 (실수로 지운 것을 운영에서 되살릴 수 있게). 없는 행이면 false. */
export async function trashEntry(table: string, kind: EntryKind, id: string): Promise<boolean> {
  const res = await doc.send(new GetCommand({ TableName: table, Key: { pk: kind, sk: id } }));
  if (!res.Item) return false;
  await doc.send(
    new PutCommand({ TableName: table, Item: { ...res.Item, pk: 'TRASH', sk: `${kind}#${id}`, deletedAt: new Date().toISOString() } })
  );
  await doc.send(new DeleteCommand({ TableName: table, Key: { pk: kind, sk: id } }));
  return true;
}

/** 같은 표현(dedup 키)이 이미 있는지. Notion에 직접 적었던 옛 행은 키가 비어 있을 수 있어 표현에서 다시 계산한다. */
export async function findVocabByKey(table: string, key: string): Promise<VocabEntry | undefined> {
  if (!key) return undefined;
  return (await listVocab(table)).find((e) => (e.key ?? normalizeVocabKey(e.text)) === key);
}

export async function createVocab(table: string, fields: VocabFields & { text: string }, today: string): Promise<VocabEntry> {
  return createEntry<VocabEntry>(table, 'VOCAB', { tags: [], box: 0, missCount: 0, ...fields, pageId: newEntryId(), createdDate: today });
}

export async function createWriting(table: string, fields: WritingFields & { text: string }, today: string): Promise<WritingEntry> {
  return createEntry<WritingEntry>(table, 'WRITING', { quizCount: 0, ...fields, pageId: newEntryId(), createdDate: today });
}

// ---- 듣기 ----

export const listListening = (table: string) => queryPartition<ListeningEntry>(table, 'LISTENING');

export async function createListening(table: string, fields: Omit<ListeningEntry, 'pageId' | 'createdDate'>, today: string): Promise<ListeningEntry> {
  return createEntry<ListeningEntry>(table, 'LISTENING', { ...fields, pageId: newEntryId(), createdDate: today });
}

// ---- 외국어 쓰기 연습 ----

export type LangFields = Partial<Omit<LangEntry, 'pageId' | 'createdDate' | 'lang'>>;

export const listLang = (table: string, lang: Lang) => queryPartition<LangEntry>(table, langPartition(lang));

export async function createLang(
  table: string,
  lang: Lang,
  fields: LangFields & Pick<LangEntry, 'text' | 'korean' | 'origin'>,
  today: string
): Promise<LangEntry> {
  return createEntry<LangEntry>(table, langPartition(lang), { quizCount: 0, status: 'active', ...fields, lang, pageId: newEntryId(), createdDate: today });
}

/** 여러 행을 한꺼번에 넣는다 (Notion 가져오기 스크립트용). 같은 id가 있으면 덮어쓴다 — 호출하는 쪽이 없는 행만 골라 줄 것. */
export async function putEntries(table: string, kind: EntryKind, entries: (VocabEntry | WritingEntry)[]): Promise<void> {
  await batchWrite(table, entries.map((e) => ({ PutRequest: { Item: { ...e, pk: kind, sk: e.pageId } } })));
}

async function batchWrite(table: string, requests: Record<string, unknown>[]): Promise<void> {
  for (let i = 0; i < requests.length; i += 25) {
    let pending: Record<string, unknown>[] | undefined = requests.slice(i, i + 25);
    for (let attempt = 0; pending?.length; attempt++) {
      if (attempt > 5) throw new Error('DynamoDB BatchWrite: 미처리 항목이 남았다');
      if (attempt > 0) await new Promise((r) => setTimeout(r, 200 * attempt));
      const res = await doc.send(new BatchWriteCommand({ RequestItems: { [table]: pending } }));
      pending = res.UnprocessedItems?.[table] as Record<string, unknown>[] | undefined;
    }
  }
}

/** 마지막 Notion 가져오기 기록 (META/sync). 전환 뒤에는 스크립트가 남기는 참고용일 뿐이다. */
export interface SyncResult {
  at: string;
  vocab?: { total: number; changed: number; removed: number };
  writing?: { total: number; changed: number; removed: number };
}

// ---- 하루 기록 ----

export async function getDay(table: string, date: string): Promise<DayRecord> {
  const res = await doc.send(new GetCommand({ TableName: table, Key: { pk: 'DAY', sk: date } }));
  return res.Item ? { ...emptyDay(date), ...strip<DayRecord>(res.Item) } : emptyDay(date);
}

export async function putDay(table: string, day: DayRecord): Promise<void> {
  await doc.send(new PutCommand({ TableName: table, Item: { ...day, pk: 'DAY', sk: day.date } }));
}

export const listDaysSince = (table: string, fromDate: string) => queryPartition<DayRecord>(table, 'DAY', fromDate);

// ---- META ----

export type MetaKey = 'sync' | 'settings' | 'login' | `lang-${Lang}`;

export async function getMeta<T>(table: string, sk: MetaKey): Promise<T | undefined> {
  const res = await doc.send(new GetCommand({ TableName: table, Key: { pk: 'META', sk } }));
  return res.Item ? strip<T>(res.Item) : undefined;
}

export async function putMeta(
  table: string,
  sk: MetaKey,
  value: SyncResult | MissionSettings | LoginState | LangState
): Promise<void> {
  await doc.send(new PutCommand({ TableName: table, Item: { ...value, pk: 'META', sk } }));
}

// ---- 기술 글 (Articles 테이블, 읽기 전용) ----

export type TechArticle = Pick<
  Article,
  'articleId' | 'url' | 'title' | 'category' | 'score' | 'summary' | 'aiOpinion' | 'tags' | 'discussionUrl' | 'deliveredAt'
>;

/** since(ISO) 이후 다이제스트로 나간 글. 최근 것 먼저. */
export async function listDeliveredSince(articlesTable: string, categories: Category[], since: string): Promise<TechArticle[]> {
  const pages = await Promise.all(
    categories.map((category) =>
      doc.send(
        new QueryCommand({
          TableName: articlesTable,
          IndexName: 'category-deliveredAt-index',
          KeyConditionExpression: 'category = :c AND deliveredAt >= :since',
          ExpressionAttributeValues: { ':c': category, ':since': since },
          ScanIndexForward: false,
          Limit: 30,
        })
      )
    )
  );
  return pages
    .flatMap((p) => (p.Items ?? []) as Article[])
    .map(({ articleId, url, title, category, score, summary, aiOpinion, tags, discussionUrl, deliveredAt }) => ({
      articleId, url, title, category, score, summary, aiOpinion, tags, discussionUrl, deliveredAt,
    }))
    .sort((a, b) => ((a.deliveredAt ?? '') < (b.deliveredAt ?? '') ? 1 : -1));
}
