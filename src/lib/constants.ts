/**
 * CDK와 런타임이 공유하는 상수: 환경변수 키, SSM/Secrets 경로.
 * 값(토큰 등)은 여기 두지 않는다 — 이름만.
 *
 * stage: 같은 AWS 계정에 hariesse를 여러 벌 올리기 위한 접두어.
 *   - stage 없음(기본, 내 것): 스택 `Hariesse*`, SSM `/hariesse/*`, Secrets `hariesse/*`
 *   - stage=design:            스택 `HariesseDesign*`, SSM `/hariesse-design/*`, Secrets `hariesse-design/*`
 * CDK는 `configPrefix(stage)`로 이름을 만들고, Lambda에는 ENV.STAGE로 넘긴다.
 * 런타임은 ENV.STAGE를 읽어 같은 규칙으로 SSM/SECRETS 경로를 만든다.
 */

// Lambda 환경변수 키 (CDK가 주입, 런타임이 읽음)
export const ENV = {
  SOURCES_TABLE: 'SOURCES_TABLE',
  ARTICLES_TABLE: 'ARTICLES_TABLE',
  PROFILE_TABLE: 'PROFILE_TABLE',
  RAW_BUCKET: 'RAW_BUCKET',
  /** 배포 stage (없으면 기본 배포). SSM/Secrets 접두어를 정한다. */
  STAGE: 'HARIESSE_STAGE',
  /** Feedback Lambda → TOEFL 단어장 Lambda 비동기 호출용. 없으면 단어장 꺼짐. */
  VOCAB_FUNCTION_NAME: 'VOCAB_FUNCTION_NAME',
  /** Feedback Lambda → TOEFL Writing Lambda 비동기 호출용(/writing). 없으면 Writing 연습 꺼짐. */
  WRITING_FUNCTION_NAME: 'WRITING_FUNCTION_NAME',
  /** 학습 테이블 — 단어장·Writing 문장의 원본 + 일별 미션 기록. WebFn·VocabFn·WritingFn·Feedback이 쓴다. 없으면 단어장·Writing 꺼짐. */
  STUDY_TABLE: 'STUDY_TABLE',
} as const;

/** stage → SSM/Secrets 접두어. stage가 없거나 빈 문자열이면 기존 이름 그대로. */
export function configPrefix(stage?: string): { ssm: string; secrets: string } {
  const s = (stage ?? '').trim();
  const base = s ? `hariesse-${s}` : 'hariesse';
  return { ssm: `/${base}`, secrets: base };
}

/** stage → 스택 이름 접두어 (`Hariesse` / `HariesseDesign`). */
export function stackPrefix(stage?: string): string {
  const s = (stage ?? '').trim();
  if (!s) return 'Hariesse';
  return `Hariesse${s[0].toUpperCase()}${s.slice(1)}`;
}

/** SSM Parameter Store 경로 (비-시크릿 설정값) */
export function ssmPaths(prefix: string) {
  return {
    BEDROCK_MODEL_ID: `${prefix}/bedrock-model-id`,
    BEDROCK_REGION: `${prefix}/bedrock-region`,
    EXPLORATION_RATIO: `${prefix}/exploration-ratio`,
    NOTION_DATABASE_ID: `${prefix}/notion-database-id`,
    TELEGRAM_CHAT_ID: `${prefix}/telegram-chat-id`,
    /** 큐레이션 프롬프트에 넣을 사용자 소개(한두 문장). 없으면 생략. */
    USER_PERSONA: `${prefix}/user-persona`,
    // 가드레일
    DAILY_BEDROCK_CAP: `${prefix}/daily-bedrock-cap`,
    DAILY_CURATE_CAP: `${prefix}/daily-curate-cap`,
    DIGEST_SIZE: `${prefix}/digest-size`,
    DIGEST_MIN_SIZE: `${prefix}/digest-min-size`,
    DIGEST_MIN_SCORE: `${prefix}/digest-min-score`,
    // TOEFL 단어장
    VOCAB_NOTION_DATABASE_ID: `${prefix}/vocab-notion-database-id`,
    VOCAB_REVIEW_SIZE: `${prefix}/vocab-review-size`,
    // TOEFL Writing 문장 연습
    WRITING_NOTION_DATABASE_ID: `${prefix}/writing-notion-database-id`,
    WRITING_QUIZ_SIZE: `${prefix}/writing-quiz-size`,
    /** Writing 교정·영작 피드백 전용 모델. 다이제스트(bedrock-model-id)보다 좋은 모델을 쓴다. */
    WRITING_MODEL_ID: `${prefix}/writing-model-id`,
  } as const;
}

/** Secrets Manager 시크릿 이름 (민감 토큰) */
export function secretNames(prefix: string) {
  return {
    TELEGRAM_BOT_TOKEN: `${prefix}/telegram-bot-token`,
    NOTION_TOKEN: `${prefix}/notion-token`,
    TELEGRAM_WEBHOOK_SECRET: `${prefix}/telegram-webhook-secret`,
    /** 웹 로그인 비밀번호 — WebStack이 만들고(무작위 초기값) 사용자가 바꿔 쓴다. */
    WEB_PASSWORD: `${prefix}/web-password`,
  } as const;
}

// 런타임용: Lambda 환경변수의 stage로 결정된 경로. (CDK 합성 시에는 stage 미설정 → 기본 경로지만, CDK는 이 객체를 쓰지 않는다.)
const runtimePrefix = configPrefix(process.env[ENV.STAGE]);
export const SSM = ssmPaths(runtimePrefix.ssm);
export const SECRETS = secretNames(runtimePrefix.secrets);

// 기본값 (SSM 미설정 시 폴백)
export const DEFAULTS = {
  BEDROCK_REGION: 'ap-northeast-2',
  // 서울 리전은 교차리전 추론 프로파일(apac.*)로 호출. 가용성은 배포 전 콘솔에서 확인.
  BEDROCK_MODEL_ID: 'apac.anthropic.claude-sonnet-4-20250514-v1:0',
  EXPLORATION_RATIO: 0.3,
  DAILY_BEDROCK_CAP: 50,
  DAILY_CURATE_CAP: 40,
  // 다이제스트 건수: 점수 >= DIGEST_MIN_SCORE 인 글 수를 [DIGEST_MIN_SIZE, DIGEST_SIZE]로 클램프
  DIGEST_SIZE: 4,
  DIGEST_MIN_SIZE: 2,
  DIGEST_MIN_SCORE: 70,
  ARTICLE_TTL_DAYS: 30,
  // 전달된 글은 보낼 때마다 TTL을 다시 잡는다 — 버튼을 누를 수 있어야 하고, 피드에 남은 글이 새 글로 재수집되지 않게.
  DELIVERED_TTL_DAYS: 90,
  // 읽음 표시가 없는 글 재전송: 마지막 전송 후 N일 지나면, 다이제스트 1회에 M건까지
  RESEND_AFTER_DAYS: 3,
  RESEND_PER_DIGEST: 1,
  // TOEFL 단어장: 하루 복습 퀴즈 수 / 복습 실행 1회당 뜻 채우기(Bedrock) 상한
  VOCAB_REVIEW_SIZE: 10,
  VOCAB_ENRICH_CAP: 20,
  // TOEFL Writing: 하루 문제 수 / 실행 1회당 한국어·교정 채우기(Bedrock) 상한
  WRITING_QUIZ_SIZE: 5,
  WRITING_ENRICH_CAP: 30,
  // Writing 교정·영작 피드백 모델 — 하루 몇 번뿐이라 비용보다 설명의 질을 본다 (2026-12-15, Sonnet 4.5 → Opus 5.5)
  WRITING_MODEL_ID: 'global.anthropic.claude-opus-5-5',
} as const;
