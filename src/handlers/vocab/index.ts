import { getConfig, getTelegramBotToken, type AppConfig } from '../../lib/config';
import { getVocabReviewState, updateVocabReviewState } from '../../lib/dynamo';
import { reviseVocab, classifyVocabMessage } from '../../lib/bedrock';
import { captureExpression, tryEnrich } from '../../lib/vocab-capture';
import { findVocabByKey, getEntry, updateEntry, listVocab, type VocabFields } from '../../lib/study-store';
import {
  sendMessage,
  sendReply,
  formatVocabCard,
  formatVocabError,
  formatReviewHeader,
  formatReviewItem,
  buildVocabSavedKeyboard,
  buildReviewKeyboard,
  VOCAB_CORRECTION_TARGET_MISSING,
} from '../../lib/telegram';
import {
  kstDate,
  addDays,
  parseVocabMessage,
  normalizeVocabKey,
  detectKind,
  fillFromEnrichment,
  detectSpellingCorrection,
  stripSpellingNote,
  spellingOfRevision,
  applyRevision,
  classifyVocabMessageLocally,
  fallbackVocabIntent,
  appendToEntry,
  isWithinCorrectionWindow,
  pickDueEntries,
  needsEnrichment,
  BOX_INTERVAL_DAYS,
  type RevisedFields,
} from '../../domain/vocab';
import { DEFAULTS, ENV } from '../../lib/constants';
import type { VocabEntry, VocabIntentResult } from '../../lib/types';

/**
 * TOEFL 단어장 Lambda. 원본 저장소는 학습 테이블(DynamoDB, pk='VOCAB') — 웹·앱과 같은 테이블이다 (2026-12-14까지는 Notion DB였다).
 * - capture: Feedback Lambda가 Telegram 메시지를 받아 비동기로 넘긴다 (Bedrock 호출이 webhook 응답을 막지 않게).
 *   한 줄 = 표현 1건 → 뜻·번역 채워서 저장 → 카드로 답장. 이미 있는 표현이면 헷갈린 횟수 +1.
 *   입력에 확실한 오타가 있으면 Bedrock이 고친 철자로 저장한다 — 원문은 어디에도 남기지 않고 카드에만 "✏️ 철자 교정: a → b" 한 줄
 *   (고친 철자가 이미 있으면 그 카드의 헷갈린 횟수 +1). 수정·이어 붙이기 결과에도 같은 교정이 적용된다.
 * - 수정: 카드(저장·복습 메시지)에 답장으로 쓰거나, 답장 없이 한국어로 "~라는 뜻이야"라고 보내면
 *   그 표현(답장 없으면 마지막으로 저장한 표현)의 카드를 요청대로 다시 쓴다. 새 표현으로 저장하지 않는다.
 * - 의도 분류: 한글이 섞인 메시지는 새 표현(new) / 수정(revise) / 마지막 카드에 이어 붙이기(append) 중 하나다.
 *   한글이 영문보다 많으면 revise 빠른 경로, 영어만이면 분류 없이 바로 저장(Bedrock 호출 수 그대로),
 *   그 사이("아까 문장에 추가로 which offers …")만 Bedrock 분류(`classifyVocabMessage`)를 거친다.
 *   append는 대상 카드의 표현을 "기존 + 새 절"로 합치고 키를 다시 계산한 뒤 번역·예문을 다시 쓴다 (복습 상태 유지).
 * - review: 매일 21:00 KST (EventBridge) 또는 /review 명령.
 *   ① 뜻 채우기에 실패했던 행을 채우고 ② 복습할 차례인 표현을 퀴즈로 보낸다.
 *   정기 실행은 같은 KST 날짜에 1번만 (Profile 테이블 pk='VOCAB'). `{"type":"review","force":true}`는 언제든.
 * - 비동기 재시도는 끈다(CDK retryAttempts 0) — 재시도되면 같은 표현이 '또 헷갈림'으로 집계된다.
 */

export type VocabEvent =
  | {
      type: 'capture';
      text: string;
      messageId?: number;
      /** 사용자가 단어장 카드에 답장으로 보냈으면 그 카드의 id → 수정 요청 */
      replyToPageId?: string;
    }
  | { type: 'review'; force?: boolean }
  // EventBridge 스케줄 이벤트 (type 없음) → 정기 복습
  | { type?: undefined; source?: string };

interface VocabResult {
  type: 'capture' | 'review';
  saved?: number;
  repeated?: number;
  corrected?: number;
  appended?: number;
  failed?: number;
  enriched?: number;
  sent?: number;
  reason?: string;
}

export const handler = async (event: VocabEvent = {}): Promise<VocabResult> => {
  const cfg = await getConfig();
  if (event.type === 'capture') return capture(cfg, event.text, event.messageId, event.replyToPageId);
  return review(cfg, event.type === 'review' && Boolean(event.force));
};

// ---------------------------------------------------------------- capture

async function capture(cfg: AppConfig, text: string, messageId?: number, replyToPageId?: string): Promise<VocabResult> {
  const botToken = await getTelegramBotToken();
  const result: VocabResult = { type: 'capture', saved: 0, repeated: 0, corrected: 0, appended: 0, failed: 0 };
  const table = process.env[ENV.STUDY_TABLE];
  if (!table) {
    await sendReply(botToken, cfg.telegramChatId, '⚠️ 단어장 저장소가 아직 준비되지 않았어요.', messageId);
    return { ...result, reason: 'no-database' };
  }
  const today = kstDate();

  // 의도: 영어만 → 바로 저장(답장이면 수정). 한글이 섞였으면 빠른 경로(한글>영문 = 수정) 아니면 Bedrock 분류.
  let decision = classifyVocabMessageLocally(text, Boolean(replyToPageId));
  // 수정·이어 붙이기 대상: 답장한 카드, 아니면 24시간 안에 마지막으로 저장·수정한 표현
  let targetPageId = replyToPageId;
  let target: VocabEntry | undefined;
  if (!decision || decision.intent !== 'new') {
    if (!targetPageId) {
      const state = await getVocabReviewState(cfg.profileTable);
      if (isWithinCorrectionWindow(state?.lastCaptureAt)) targetPageId = state?.lastCapturePageId;
    }
    if (targetPageId) target = await getEntry<VocabEntry>(table, 'VOCAB', targetPageId);
  }
  if (!decision) decision = await classify(cfg, text, target);

  if (decision.intent !== 'new') {
    if (!targetPageId || !target) {
      await sendReply(
        botToken,
        cfg.telegramChatId,
        target === undefined && targetPageId ? '✏️ 고치려는 표현이 이미 삭제됐어요.' : VOCAB_CORRECTION_TARGET_MISSING,
        messageId
      );
      return { ...result, reason: 'no-correction-target' };
    }
    const ok =
      decision.intent === 'append'
        ? await append(cfg, table, botToken, target, decision, messageId)
        : await correct(cfg, table, botToken, target, decision.instruction || text, messageId);
    if (ok) result[decision.intent === 'append' ? 'appended' : 'corrected']!++;
    else result.failed!++;
    return result;
  }

  let lastPageId: string | undefined;
  const deps = { modelId: cfg.bedrockModelId, region: cfg.bedrockRegion, table };
  for (const input of parseVocabMessage(decision.english)) {
    try {
      const out = await captureExpression(deps, input, today, 'telegram');
      await sendReply(
        botToken,
        cfg.telegramChatId,
        formatVocabCard(out.entry, { repeated: out.repeated, spelling: out.spelling }),
        messageId,
        buildVocabSavedKeyboard(out.entry.pageId)
      );
      if (out.repeated) result.repeated!++;
      else result.saved!++;
      lastPageId = out.entry.pageId;
    } catch (err) {
      console.error(`vocab capture 실패 "${input.text}": ${(err as Error).message}`);
      result.failed!++;
      try {
        await sendReply(botToken, cfg.telegramChatId, formatVocabError(input.text, (err as Error).message), messageId);
      } catch (replyErr) {
        console.warn(`실패 안내 전송 실패: ${(replyErr as Error).message}`);
      }
    }
  }

  if (lastPageId) await rememberLastCapture(cfg, lastPageId);
  console.log(`vocab capture: 저장 ${result.saved}, 중복 ${result.repeated}, 실패 ${result.failed}`);
  return result;
}

/**
 * 한글이 섞인 메시지의 의도를 Bedrock에 묻는다. 실패하면 접두어를 떼어 내는 규칙 기반 추정으로 대신한다 —
 * 어느 쪽이든 한국어 지시가 표현 텍스트에 섞여 저장되지는 않는다.
 */
async function classify(cfg: AppConfig, text: string, target: VocabEntry | undefined): Promise<VocabIntentResult> {
  try {
    const decision = await classifyVocabMessage(cfg.bedrockModelId, cfg.bedrockRegion, text, target);
    console.log(`vocab intent: ${decision.intent} (bedrock) english="${decision.english.slice(0, 60)}"`);
    return decision;
  } catch (err) {
    const decision = fallbackVocabIntent(text);
    console.warn(`vocab 의도 분류 실패 → 규칙 추정 ${decision.intent}: ${(err as Error).message}`);
    return decision;
  }
}

/**
 * 이어 붙이기: 대상 카드의 표현 뒤에 영어 절을 붙여 한 문장으로 만들고, 바뀐 문장에 맞춰 번역·예문·핵심 표현을 다시 쓴다.
 * 표현·키·종류는 코드가 정하고(Bedrock이 철자를 고치지 않게), 복습 상태는 건드리지 않는다.
 */
async function append(
  cfg: AppConfig,
  table: string,
  botToken: string,
  entry: VocabEntry,
  decision: VocabIntentResult,
  messageId?: number
): Promise<boolean> {
  const clause = decision.english.trim();
  try {
    if (!clause) {
      await sendReply(botToken, cfg.telegramChatId, '➕ 이어 붙일 영어 문장을 찾지 못했어요. 영어 부분을 같이 보내 주세요.', messageId);
      return false;
    }
    const joined = appendToEntry(entry, clause);
    if (joined.key === entry.key) {
      await sendReply(botToken, cfg.telegramChatId, '➕ 이미 그 문장이 들어 있어요.', messageId);
      return false;
    }
    const clash = await findVocabByKey(table, joined.key);
    if (clash && clash.pageId !== entry.pageId) {
      await sendReply(botToken, cfg.telegramChatId, '➕ 이어 붙인 문장이 이미 다른 카드로 있어요.', messageId);
      return false;
    }
    const instruction = `표현 뒤에 "${clause}"를 이어 붙여 한 문장이 됐다${
      decision.instruction ? ` (사용자 요청: ${decision.instruction})` : ''
    }. 바뀐 전체 문장에 맞춰 번역·예문·핵심 표현을 다시 써라. text는 확실한 오타의 철자 교정 외에는 그대로 두라.`;
    const revision = await reviseVocab(cfg.bedrockModelId, cfg.bedrockRegion, { ...entry, ...joined }, instruction);
    // 표현·키·종류는 코드가 정한 joined가 기본. Bedrock이 철자만 고쳤으면(spellingOfRevision) 그 교정본으로 저장한다.
    const revised = applyRevision({ ...entry, ...joined }, revision);
    const fields: RevisedFields = { ...joined, ...revised, note: stripSpellingNote(revised.note) };
    let spelling = spellingOfRevision(joined.text, revised);
    if (!spelling) Object.assign(fields, joined);
    else {
      const clash = await findVocabByKey(table, fields.key!);
      if (clash && clash.pageId !== entry.pageId) {
        // 고친 철자가 이미 다른 카드면 표현은 친 그대로 두고 번역만 반영
        Object.assign(fields, joined);
        spelling = undefined;
      }
    }
    await updateEntry<VocabEntry>(table, 'VOCAB', entry.pageId, fields);
    await rememberLastCapture(cfg, entry.pageId);
    const card = formatVocabCard({ ...entry, ...fields }, { repeated: false, appended: true, spelling: spelling?.label });
    await sendReply(botToken, cfg.telegramChatId, card, messageId, buildVocabSavedKeyboard(entry.pageId));
    console.log(`vocab append: ${entry.pageId} +"${clause.slice(0, 40)}"`);
    return true;
  } catch (err) {
    console.error(`vocab append 실패 ${entry.pageId}: ${(err as Error).message}`);
    try {
      await sendReply(botToken, cfg.telegramChatId, formatVocabError(clause, (err as Error).message), messageId);
    } catch (replyErr) {
      console.warn(`실패 안내 전송 실패: ${(replyErr as Error).message}`);
    }
    return false;
  }
}

/** 답장 없이 온 한국어 수정 요청이 향할 표현. 실패해도 저장은 끝난 뒤라 경고만. */
async function rememberLastCapture(cfg: AppConfig, pageId: string): Promise<void> {
  try {
    const now = new Date().toISOString();
    await updateVocabReviewState(cfg.profileTable, { lastCapturePageId: pageId, lastCaptureAt: now, updatedAt: now });
  } catch (err) {
    console.warn(`마지막 저장 표현 기록 실패: ${(err as Error).message}`);
  }
}

/**
 * 수정 요청 반영: 현재 카드 + 요청을 Bedrock에 주고 다시 쓴 카드로 덮어쓴다.
 * (enrich와 달리 사용자가 직접 고쳐 달라고 한 것이라 채워진 칸도 바꾼다. 복습 상태는 건드리지 않는다.)
 */
async function correct(
  cfg: AppConfig,
  table: string,
  botToken: string,
  entry: VocabEntry,
  instruction: string,
  messageId?: number
): Promise<boolean> {
  const { pageId } = entry;
  try {
    const revision = await reviseVocab(cfg.bedrockModelId, cfg.bedrockRegion, entry, instruction);
    const fields = applyRevision(entry, revision);
    fields.note = stripSpellingNote(fields.note);
    if (fields.key && fields.key !== entry.key) {
      // 고친 표현이 이미 다른 행에 있으면 표현은 그대로 두고 뜻만 고친다
      const clash = await findVocabByKey(table, fields.key);
      if (clash && clash.pageId !== pageId) {
        delete fields.text;
        delete fields.key;
        delete fields.kind;
      }
    }
    // 요청과 무관하게 Bedrock이 확실한 오타를 고쳤으면 카드에 한 줄로 알린다 (교정본만 저장한다)
    const spelling = spellingOfRevision(entry.text, fields)?.label;
    await updateEntry<VocabEntry>(table, 'VOCAB', pageId, fields);
    await rememberLastCapture(cfg, pageId);
    const card = formatVocabCard({ ...entry, ...fields }, { repeated: false, corrected: true, spelling });
    await sendReply(botToken, cfg.telegramChatId, card, messageId, buildVocabSavedKeyboard(pageId));
    console.log(`vocab correct: ${pageId} text=${fields.text ? 'changed' : 'kept'}`);
    return true;
  } catch (err) {
    console.error(`vocab correct 실패 ${pageId}: ${(err as Error).message}`);
    try {
      await sendReply(botToken, cfg.telegramChatId, formatVocabError(instruction, (err as Error).message), messageId);
    } catch (replyErr) {
      console.warn(`실패 안내 전송 실패: ${(replyErr as Error).message}`);
    }
    return false;
  }
}

// ---------------------------------------------------------------- review

async function review(cfg: AppConfig, force: boolean): Promise<VocabResult> {
  const table = process.env[ENV.STUDY_TABLE];
  if (!table) {
    console.log('vocab review: 학습 테이블 미설정 → 건너뜀');
    return { type: 'review', sent: 0, reason: 'no-database' };
  }
  const today = kstDate();
  const now = new Date().toISOString();

  if (!force) {
    const state = await getVocabReviewState(cfg.profileTable);
    if (state?.lastReviewDate === today) {
      console.log(`vocab review: 오늘(${today}) 이미 보냄 → 건너뜀`);
      return { type: 'review', sent: 0, reason: 'already-sent-today' };
    }
  }

  const enriched = await enrichPending(cfg, table, today);

  // 채운 결과까지 반영된 지금 상태에서 고른다
  const due = pickDueEntries(await listVocab(table), today, Number.MAX_SAFE_INTEGER);
  const picked = due.slice(0, cfg.vocabReviewSize);
  const botToken = await getTelegramBotToken();

  if (picked.length > 0) {
    await sendMessage(botToken, cfg.telegramChatId, formatReviewHeader(picked.length, due.length - picked.length));
    for (let i = 0; i < picked.length; i++) {
      await sendMessage(
        botToken,
        cfg.telegramChatId,
        formatReviewItem(picked[i], i, picked.length),
        buildReviewKeyboard(picked[i].pageId),
        true
      );
    }
  } else if (force) {
    await sendMessage(botToken, cfg.telegramChatId, '🎉 지금 복습할 표현이 없어요.');
  }

  // 정기 실행만 기록 — /review로 미리 봤다고 저녁 복습이 빠지면 안 된다
  if (!force) await updateVocabReviewState(cfg.profileTable, { lastReviewDate: today, updatedAt: now });

  console.log(`vocab review: 뜻 채움 ${enriched}, 복습 대상 ${due.length}, 발송 ${picked.length}`);
  return { type: 'review', enriched, sent: picked.length };
}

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
    console.warn(`뜻 채울 행 조회 실패 (복습은 계속): ${(err as Error).message}`);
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
