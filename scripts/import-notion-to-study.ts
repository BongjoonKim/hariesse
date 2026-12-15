/**
 * 일회성 운영 스크립트 (2026-12-14): Notion "TOEFL Vocab"·"TOEFL Writing" DB의 행을 학습 테이블(원본)로 가져온다.
 * 학습 테이블이 원본이 되면서 30분 동기화가 없어졌다 — 전환 직전 마지막 동기화 뒤에 Notion에 생긴 행을 이걸로 메운다.
 *
 *   NOTION_TOKEN=... VOCAB_DB=5582e65c809b45e1b420325db9fc9adb WRITING_DB=205a87eb3c20434b896d33213d051501 \
 *   STUDY_TABLE=<HariesseWeb.StudyTableName> AWS_REGION=ap-northeast-2 npx ts-node scripts/import-notion-to-study.ts [--apply]
 *
 * 기본은 dry-run(가져올 행만 출력). `--apply`를 줘야 쓴다.
 * **학습 테이블에 없는 id만 넣는다.** 이미 있는 행은 건드리지 않는다 — 전환 뒤에는 DB 쪽이 최신이라 Notion 값으로 덮으면 안 된다.
 * Notion에서 지워진 행을 DB에서 지우지도 않는다.
 */
import { queryDatabase, parseVocabPage } from '../src/lib/notion-vocab';
import { parseWritingPage } from '../src/lib/notion-writing';
import { listVocab, listWriting, putEntries, type EntryKind } from '../src/lib/study-store';
import type { VocabEntry, WritingEntry } from '../src/lib/types';

const ROW_LIMIT = 5000;
const BY_CREATED = [{ timestamp: 'created_time', direction: 'ascending' }];

/** Notion 행 중 학습 테이블에 아직 없는 것 (제목이 빈 행은 뺀다). */
export function missingRows<T extends { pageId: string; text: string }>(current: { pageId: string }[], fresh: T[]): T[] {
  const have = new Set(current.map((e) => e.pageId));
  return fresh.filter((e) => e.text.trim() !== '' && !have.has(e.pageId));
}

async function importKind<T extends VocabEntry | WritingEntry>(
  table: string,
  kind: EntryKind,
  label: string,
  fresh: T[],
  current: T[],
  apply: boolean
): Promise<void> {
  const missing = missingRows(current, fresh);
  console.log(`${label}: Notion ${fresh.length}행, 학습 테이블 ${current.length}행, 가져올 것 ${missing.length}행 (${apply ? 'APPLY' : 'dry-run'})`);
  for (const e of missing) console.log(`  + ${e.text.slice(0, 80)}`);
  if (apply && missing.length > 0) await putEntries(table, kind, missing);
}

async function main(): Promise<void> {
  const token = process.env.NOTION_TOKEN;
  const table = process.env.STUDY_TABLE;
  if (!token || !table) throw new Error('NOTION_TOKEN, STUDY_TABLE 환경변수가 필요하다');
  const apply = process.argv.includes('--apply');

  if (process.env.VOCAB_DB) {
    const [fresh, current] = await Promise.all([
      queryDatabase(token, process.env.VOCAB_DB, undefined, BY_CREATED, ROW_LIMIT, parseVocabPage),
      listVocab(table),
    ]);
    await importKind(table, 'VOCAB', '단어장', fresh, current, apply);
  }
  if (process.env.WRITING_DB) {
    const [fresh, current] = await Promise.all([
      queryDatabase(token, process.env.WRITING_DB, undefined, BY_CREATED, ROW_LIMIT, parseWritingPage),
      listWriting(table),
    ]);
    await importKind(table, 'WRITING', 'Writing', fresh, current, apply);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
