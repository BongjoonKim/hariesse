import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as path from 'path';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as iam from 'aws-cdk-lib/aws-iam';
import { ENV, configPrefix, secretNames } from '../../src/lib/constants';

export interface ApiStackProps extends cdk.StackProps {
  sourcesTable: dynamodb.Table;
  articlesTable: dynamodb.Table;
  profileTable: dynamodb.Table;
  rawBucket: s3.Bucket;
  /** 배포 stage (없으면 기본 배포). */
  stage?: string;
  /** TOEFL 단어장 Lambda (PipelineStack) — Telegram 메시지를 비동기로 넘긴다. 없으면 단어장 꺼짐. */
  vocabFn?: lambda.IFunction;
  /** TOEFL Writing Lambda (PipelineStack) — /writing 명령을 비동기로 넘긴다. 없으면 명령 무시. */
  writingFn?: lambda.IFunction;
  /** 단어장 원본 테이블(WebStack) — 복습 버튼(알아요/몰라요/삭제)이 여기에 쓴다 */
  studyTable?: dynamodb.ITable;
}

/**
 * API 스택 — Telegram webhook 수신용 Feedback Lambda + Function URL.
 * 인증은 Telegram secret_token 헤더 검증으로 처리 (API Gateway 불필요).
 * 배포 후: setWebhook으로 Function URL + secret_token 등록 필요.
 */
export class ApiStack extends cdk.Stack {
  readonly feedbackFn: lambda.IFunction;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    const { sourcesTable, articlesTable, profileTable, rawBucket, stage, vocabFn, writingFn } = props;
    const prefix = configPrefix(stage);
    const SECRETS = secretNames(prefix.secrets);

    const feedbackFn = new NodejsFunction(this, 'FeedbackFn', {
      entry: path.join(__dirname, '..', '..', 'src', 'handlers', 'feedback', 'index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      architecture: lambda.Architecture.ARM_64,
      timeout: cdk.Duration.seconds(15), // Telegram webhook 타임아웃 안쪽
      memorySize: 256,
      reservedConcurrentExecutions: 2,
      environment: {
        [ENV.SOURCES_TABLE]: sourcesTable.tableName,
        [ENV.ARTICLES_TABLE]: articlesTable.tableName,
        [ENV.PROFILE_TABLE]: profileTable.tableName,
        [ENV.RAW_BUCKET]: rawBucket.bucketName,
        ...(stage ? { [ENV.STAGE]: stage } : {}),
        ...(vocabFn ? { [ENV.VOCAB_FUNCTION_NAME]: vocabFn.functionName } : {}),
        ...(writingFn ? { [ENV.WRITING_FUNCTION_NAME]: writingFn.functionName } : {}),
        ...(props.studyTable ? { [ENV.STUDY_TABLE]: props.studyTable.tableName } : {}),
      },
      bundling: {
        externalModules: ['@aws-sdk/*'],
        format: OutputFormat.CJS,
        target: 'node20',
      },
    });

    feedbackFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameters', 'ssm:GetParameter'],
        resources: [`arn:aws:ssm:${this.region}:${this.account}:parameter${prefix.ssm}/*`],
      })
    );
    feedbackFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['secretsmanager:GetSecretValue'],
        resources: [
          `arn:aws:secretsmanager:${this.region}:${this.account}:secret:${SECRETS.TELEGRAM_BOT_TOKEN}-*`,
          `arn:aws:secretsmanager:${this.region}:${this.account}:secret:${SECRETS.NOTION_TOKEN}-*`,
          `arn:aws:secretsmanager:${this.region}:${this.account}:secret:${SECRETS.TELEGRAM_WEBHOOK_SECRET}-*`,
        ],
      })
    );

    articlesTable.grantReadWriteData(feedbackFn);
    sourcesTable.grantReadWriteData(feedbackFn);
    profileTable.grantReadWriteData(feedbackFn);
    props.studyTable?.grantReadWriteData(feedbackFn);
    vocabFn?.grantInvoke(feedbackFn);
    writingFn?.grantInvoke(feedbackFn);

    const fnUrl = feedbackFn.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE, // 인증은 핸들러의 secret_token 검증
    });

    this.feedbackFn = feedbackFn;
    new cdk.CfnOutput(this, 'FeedbackFunctionName', { value: feedbackFn.functionName });
    new cdk.CfnOutput(this, 'FeedbackUrl', { value: fnUrl.url });
  }
}
