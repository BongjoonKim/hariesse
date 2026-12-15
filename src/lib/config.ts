import { SSMClient, GetParametersCommand } from '@aws-sdk/client-ssm';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { ENV, SSM, SECRETS, DEFAULTS } from './constants';

/**
 * SSM/Secrets에서 설정·시크릿을 1회 로드해 콜드스타트 동안 캐시.
 * 테이블/버킷 이름은 Lambda 환경변수에서 직접 읽는다.
 */

const region = process.env.AWS_REGION ?? DEFAULTS.BEDROCK_REGION;
const ssm = new SSMClient({ region });
const secretsClient = new SecretsManagerClient({ region });

export interface AppConfig {
  sourcesTable: string;
  articlesTable: string;
  profileTable: string;
  rawBucket: string;
  bedrockModelId: string;
  bedrockRegion: string;
  explorationRatio: number;
  notionDatabaseId: string;
  telegramChatId: string;
  /** 큐레이션 프롬프트용 사용자 소개. 빈 문자열이면 생략. */
  userPersona: string;
  dailyBedrockCap: number;
  dailyCurateCap: number;
  /** 다이제스트 최대 건수 */
  digestSize: number;
  digestMinSize: number;
  digestMinScore: number;
  /** TOEFL 단어장 Notion DB. 비어 있으면 단어장 기능 꺼짐. */
  vocabNotionDatabaseId: string;
  vocabReviewSize: number;
  /** TOEFL Writing Notion DB. 비어 있으면 Writing 연습 꺼짐. */
  writingNotionDatabaseId: string;
  writingQuizSize: number;
  /** Writing 교정(enrichWriting)·영작 검수(reviewSentence) 모델 */
  writingModelId: string;
}

/** SSM GetParameters 1회 호출당 이름 개수 상한 (AWS API 제약). */
const SSM_GET_PARAMETERS_MAX = 10;

let cachedConfig: AppConfig | undefined;
const secretCache = new Map<string, string>();

function envOrThrow(key: string): string {
  const v = process.env[key];
  if (!v) throw new Error(`Missing required env var: ${key}`);
  return v;
}

function num(value: string | undefined, fallback: number): number {
  const n = value === undefined ? NaN : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export async function getConfig(): Promise<AppConfig> {
  if (cachedConfig) return cachedConfig;

  const names = [
    SSM.BEDROCK_MODEL_ID,
    SSM.BEDROCK_REGION,
    SSM.EXPLORATION_RATIO,
    SSM.NOTION_DATABASE_ID,
    SSM.TELEGRAM_CHAT_ID,
    SSM.USER_PERSONA,
    SSM.DAILY_BEDROCK_CAP,
    SSM.DAILY_CURATE_CAP,
    SSM.DIGEST_SIZE,
    SSM.DIGEST_MIN_SIZE,
    SSM.DIGEST_MIN_SCORE,
    SSM.VOCAB_NOTION_DATABASE_ID,
    SSM.VOCAB_REVIEW_SIZE,
    SSM.WRITING_NOTION_DATABASE_ID,
    SSM.WRITING_QUIZ_SIZE,
    SSM.WRITING_MODEL_ID,
  ];

  // GetParameters는 한 번에 최대 10개 — 넘으면 ValidationException. 10개씩 나눠 조회한다.
  const p: Record<string, string> = {};
  for (let i = 0; i < names.length; i += SSM_GET_PARAMETERS_MAX) {
    const res = await ssm.send(new GetParametersCommand({ Names: names.slice(i, i + SSM_GET_PARAMETERS_MAX) }));
    for (const param of res.Parameters ?? []) {
      if (param.Name && param.Value !== undefined) p[param.Name] = param.Value;
    }
  }

  cachedConfig = {
    sourcesTable: envOrThrow(ENV.SOURCES_TABLE),
    articlesTable: envOrThrow(ENV.ARTICLES_TABLE),
    profileTable: envOrThrow(ENV.PROFILE_TABLE),
    rawBucket: envOrThrow(ENV.RAW_BUCKET),
    bedrockModelId: p[SSM.BEDROCK_MODEL_ID] ?? DEFAULTS.BEDROCK_MODEL_ID,
    bedrockRegion: p[SSM.BEDROCK_REGION] ?? DEFAULTS.BEDROCK_REGION,
    explorationRatio: num(p[SSM.EXPLORATION_RATIO], DEFAULTS.EXPLORATION_RATIO),
    notionDatabaseId: p[SSM.NOTION_DATABASE_ID] ?? '',
    telegramChatId: p[SSM.TELEGRAM_CHAT_ID] ?? '',
    userPersona: p[SSM.USER_PERSONA] ?? '',
    dailyBedrockCap: num(p[SSM.DAILY_BEDROCK_CAP], DEFAULTS.DAILY_BEDROCK_CAP),
    dailyCurateCap: num(p[SSM.DAILY_CURATE_CAP], DEFAULTS.DAILY_CURATE_CAP),
    digestSize: num(p[SSM.DIGEST_SIZE], DEFAULTS.DIGEST_SIZE),
    digestMinSize: num(p[SSM.DIGEST_MIN_SIZE], DEFAULTS.DIGEST_MIN_SIZE),
    digestMinScore: num(p[SSM.DIGEST_MIN_SCORE], DEFAULTS.DIGEST_MIN_SCORE),
    vocabNotionDatabaseId: p[SSM.VOCAB_NOTION_DATABASE_ID] ?? '',
    vocabReviewSize: num(p[SSM.VOCAB_REVIEW_SIZE], DEFAULTS.VOCAB_REVIEW_SIZE),
    writingNotionDatabaseId: p[SSM.WRITING_NOTION_DATABASE_ID] ?? '',
    writingQuizSize: num(p[SSM.WRITING_QUIZ_SIZE], DEFAULTS.WRITING_QUIZ_SIZE),
    writingModelId: p[SSM.WRITING_MODEL_ID] ?? DEFAULTS.WRITING_MODEL_ID,
  };
  return cachedConfig;
}

/** Secrets Manager에서 시크릿을 캐시와 함께 로드. */
export async function getSecret(name: string): Promise<string> {
  const cached = secretCache.get(name);
  if (cached !== undefined) return cached;
  const res = await secretsClient.send(new GetSecretValueCommand({ SecretId: name }));
  const value = res.SecretString ?? '';
  secretCache.set(name, value);
  return value;
}

export const getTelegramBotToken = () => getSecret(SECRETS.TELEGRAM_BOT_TOKEN);
export const getNotionToken = () => getSecret(SECRETS.NOTION_TOKEN);
export const getTelegramWebhookSecret = () => getSecret(SECRETS.TELEGRAM_WEBHOOK_SECRET);
export const getWebPassword = () => getSecret(SECRETS.WEB_PASSWORD);
