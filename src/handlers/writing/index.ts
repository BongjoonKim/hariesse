import { getConfig, type AppConfig } from '../../lib/config';
import { enrichWriting } from '../../lib/bedrock';
import { listWriting, updateEntry } from '../../lib/study-store';
import { needsWritingEnrichment, applyWritingEnrichment } from '../../domain/writing';
import { DEFAULTS, ENV } from '../../lib/constants';
import type { WritingEntry } from '../../lib/types';

/**
 * TOEFL Writing 빈 칸 채우기 Lambda — 매일 1번 (EventBridge), Telegram에는 아무것도 보내지 않는다.
 * 원본 저장소는 학습 테이블(DynamoDB, pk='WRITING') — 문장은 앱·웹에서 쓴다.
 * 쓸 때(WebFn `addWriting`) Bedrock이 실패해 한국어가 빈 채 저장된 행을 다시 채운다 (한국어 뜻 = 문제, 메모 = 무엇을 고쳤나).
 * 문법·철자를 고친 문장은 `문장`에 **덮어쓴다** (오류는 타이핑 실수라 원문을 따로 두지 않는다 — 사용자 결정 2026-11-13).
 * 사용자가 직접 쓴 한국어·메모는 안 덮는다.
 *
 * 2026-12-15까지는 이 Lambda가 매일 12:00 KST에 Telegram으로 5문장을 출제했다(/writing 포함).
 * 연습은 iOS 앱이 하게 되어 Telegram 출제는 없앴다 (사용자 결정 2026-12-15) — 되살리지 말 것.
 */

interface WritingResult {
  enriched: number;
  reason?: string;
}

export const handler = async (): Promise<WritingResult> => {
  const cfg = await getConfig();
  const table = process.env[ENV.STUDY_TABLE];
  if (!table) {
    console.log('writing: 학습 테이블 미설정 → 건너뜀');
    return { enriched: 0, reason: 'no-database' };
  }
  const enriched = await enrichPending(cfg, table);
  console.log(`writing: 채움 ${enriched}`);
  return { enriched };
};

/**
 * 채우기에 실패했던 행(상태 '새로 추가')과 한국어가 빈 행을 채운다. 사용자가 직접 쓴 한국어·메모는 안 덮는다.
 * Bedrock이 고친 문장이 쓴 것과 다르면 `text`·`key`를 고친 문장으로 바꾼다 (applyWritingEnrichment).
 */
async function enrichPending(cfg: AppConfig, table: string): Promise<number> {
  let pending: WritingEntry[];
  try {
    pending = (await listWriting(table))
      .filter((e) => e.text.trim() !== '' && needsWritingEnrichment(e))
      .sort((a, b) => ((a.createdDate ?? '') < (b.createdDate ?? '') ? -1 : 1))
      .slice(0, DEFAULTS.WRITING_ENRICH_CAP);
  } catch (err) {
    console.warn(`채울 행 조회 실패: ${(err as Error).message}`);
    return 0;
  }

  let done = 0;
  for (const entry of pending) {
    if (!needsWritingEnrichment(entry)) continue;
    let e;
    try {
      e = await enrichWriting(cfg.writingModelId, cfg.bedrockRegion, entry.text, entry.korean);
    } catch (err) {
      console.warn(`writing enrich 실패 "${entry.text}": ${(err as Error).message}`);
      continue;
    }
    // 상태는 '출제 중'으로 — '새로 추가'로 두면 다음 실행 때 또 채우기 대상이 되어 Bedrock을 반복 호출한다 (2026-11-08 실측 버그)
    const fields = applyWritingEnrichment(entry, e);
    try {
      await updateEntry<WritingEntry>(table, 'WRITING', entry.pageId, fields);
      if (fields.text) console.log(`writing 교정: "${entry.text}" → "${fields.text}"`);
      done++;
    } catch (err) {
      console.warn(`채우기 저장 실패 "${entry.text}": ${(err as Error).message}`);
    }
  }
  return done;
}
