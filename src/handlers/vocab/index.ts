import { getConfig, type AppConfig } from '../../lib/config';
import { tryEnrich } from '../../lib/vocab-capture';
import { updateEntry, listVocab, type VocabFields } from '../../lib/study-store';
import {
  kstDate,
  addDays,
  normalizeVocabKey,
  detectKind,
  fillFromEnrichment,
  detectSpellingCorrection,
  stripSpellingNote,
  needsEnrichment,
  BOX_INTERVAL_DAYS,
} from '../../domain/vocab';
import { DEFAULTS, ENV } from '../../lib/constants';
import type { VocabEntry } from '../../lib/types';

/**
 * TOEFL 단어장 빈 칸 채우기 Lambda — 매일 1번 (EventBridge), Telegram에는 아무것도 보내지 않는다.
 * 원본 저장소는 학습 테이블(DynamoDB, pk='VOCAB') — 표현은 앱·웹에서 등록한다.
 * 등록할 때(WebFn `captureExpression`) Bedrock이 실패해 뜻이 빈 채 저장된 행(상태 '새로 추가')을 다시 채운다.
 *
 * 2026-12-15까지는 이 Lambda가 Telegram 등록(capture·수정·이어 붙이기)과 21:00 복습 퀴즈·/review를 했다.
 * 복습은 iOS 앱이 하게 되어 Telegram 쪽은 모두 없앴다 (사용자 결정 2026-12-15) — 되살리지 말 것.
 */

interface VocabResult {
  enriched: number;
  reason?: string;
}

export const handler = async (): Promise<VocabResult> => {
  const cfg = await getConfig();
  const table = process.env[ENV.STUDY_TABLE];
  if (!table) {
    console.log('vocab: 학습 테이블 미설정 → 건너뜀');
    return { enriched: 0, reason: 'no-database' };
  }
  const enriched = await enrichPending(cfg, table, kstDate());
  console.log(`vocab: 뜻 채움 ${enriched}`);
  return { enriched };
};

/**
 * 뜻 채우기에 실패했던 행(상태 '새로 추가')과 Notion 시절에 직접 넣어 상태가 빈 행을 채운다. 오래된 것부터 VOCAB_ENRICH_CAP건.
 * 복습 일정이 없으면 추가일 다음 날로 잡아준다. 오타가 있으면 저장할 때와 똑같이 고친 철자로 표현을 바꾼다.
 */
async function enrichPending(cfg: AppConfig, table: string, today: string): Promise<number> {
  let pending: VocabEntry[];
  try {
    pending = (await listVocab(table))
      .filter((e) => e.text.trim() !== '' && (e.status === undefined || e.status === 'new'))
      .sort((a, b) => ((a.createdDate ?? '') < (b.createdDate ?? '') ? -1 : 1))
      .slice(0, DEFAULTS.VOCAB_ENRICH_CAP);
  } catch (err) {
    console.warn(`뜻 채울 행 조회 실패: ${(err as Error).message}`);
    return 0;
  }

  let done = 0;
  for (const entry of pending) {
    if (!needsEnrichment(entry)) continue;
    const kind = entry.kind ?? detectKind(entry.text);
    const e = await tryEnrich({ modelId: cfg.bedrockModelId, region: cfg.bedrockRegion }, entry.text, kind, entry.meaning);
    if (!e) continue;
    const correction = detectSpellingCorrection(entry.text, e);
    const filled = fillFromEnrichment(entry, e);
    filled.note = stripSpellingNote(filled.note);
    const fields: VocabFields = {
      ...filled,
      key: correction?.key ?? entry.key ?? normalizeVocabKey(entry.text),
      kind: correction?.kind ?? kind,
      origin: entry.origin ?? 'notion',
      status: 'learning',
    };
    if (correction) Object.assign(fields, { text: correction.text });
    if (!entry.nextReview) {
      Object.assign(fields, {
        box: 0,
        nextReview: addDays(entry.createdDate ?? today, BOX_INTERVAL_DAYS[0]),
        missCount: entry.missCount,
      });
    }
    try {
      await updateEntry<VocabEntry>(table, 'VOCAB', entry.pageId, fields);
      done++;
    } catch (err) {
      console.warn(`뜻 채우기 저장 실패 "${entry.text}": ${(err as Error).message}`);
    }
  }
  return done;
}
