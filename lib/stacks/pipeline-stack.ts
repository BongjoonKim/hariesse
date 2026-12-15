import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as path from 'path';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction, OutputFormat } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import { ENV, configPrefix, ssmPaths, secretNames } from '../../src/lib/constants';

export interface PipelineStackProps extends cdk.StackProps {
  sourcesTable: dynamodb.Table;
  articlesTable: dynamodb.Table;
  profileTable: dynamodb.Table;
  rawBucket: s3.Bucket;
  /** 배포 stage (없으면 기본 배포). SSM/Secrets 접두어와 Lambda 환경변수에 쓰인다. */
  stage?: string;
  /** 학습 트랙(LearnFn + 20:00 KST 스케줄) 배포 여부. 기본 true. */
  learning?: boolean;
  /** TOEFL 단어장·Writing 빈 칸 채우기(VocabFn·WritingFn, 매일 1번, Telegram 발송 없음) 배포 여부. 기본 true. */
  vocab?: boolean;
  /** 단어장·Writing 원본 테이블(WebStack). 없으면(-c web=false) VocabFn·WritingFn은 '저장소 없음'으로 아무것도 안 한다. */
  studyTable?: dynamodb.ITable;
}

const SRC = path.join(__dirname, '..', '..', 'src', 'handlers');

export class PipelineStack extends cdk.Stack {
  /** 운영자 IAM 정책 범위용 — 이 stage의 함수들 */
  readonly functions: lambda.IFunction[];
  readonly stateMachine: sfn.StateMachine;
  readonly learnFn?: lambda.IFunction;

  constructor(scope: Construct, id: string, props: PipelineStackProps) {
    super(scope, id, props);

    const { sourcesTable, articlesTable, profileTable, rawBucket, stage } = props;
    const learning = props.learning ?? true;
    const vocab = props.vocab ?? true;
    const prefix = configPrefix(stage);
    const SSM = ssmPaths(prefix.ssm);
    const SECRETS = secretNames(prefix.secrets);

    const commonEnv: Record<string, string> = {
      [ENV.SOURCES_TABLE]: sourcesTable.tableName,
      [ENV.ARTICLES_TABLE]: articlesTable.tableName,
      [ENV.PROFILE_TABLE]: profileTable.tableName,
      [ENV.RAW_BUCKET]: rawBucket.bucketName,
      ...(stage ? { [ENV.STAGE]: stage } : {}),
    };

    const bundling = {
      externalModules: ['@aws-sdk/*'], // 런타임에 포함됨
      nodeModules: ['jsdom', '@mozilla/readability', 'rss-parser'], // 번들 대신 설치 (jsdom 호환)
      format: OutputFormat.CJS,
      target: 'node20',
    };

    const makeFn = (name: string, entry: string, timeoutMin: number, memory: number) =>
      new NodejsFunction(this, name, {
        entry: path.join(SRC, entry, 'index.ts'),
        handler: 'handler',
        runtime: lambda.Runtime.NODEJS_20_X,
        architecture: lambda.Architecture.ARM_64,
        timeout: cdk.Duration.minutes(timeoutMin),
        memorySize: memory,
        reservedConcurrentExecutions: 2, // 동시성 제한 (가드레일)
        environment: commonEnv,
        bundling,
      });

    // YouTube/Reddit 소스가 늘면서 소스당 fetch + 본문 추출 시간이 길어졌다.
    const collectFn = makeFn('CollectFn', 'collect', 14, 1024);
    const curateFn = makeFn('CurateFn', 'curate', 15, 512);
    const deliverFn = makeFn('DeliverFn', 'deliver', 5, 512);
    // 학습 레슨 — Bedrock 1회 + Telegram/Notion. 다이제스트 파이프라인과 독립. (-c learning=false 로 끌 수 있음)
    const learnFn = learning ? makeFn('LearnFn', 'learn', 3, 512) : undefined;
    // TOEFL 단어장·Writing 빈 칸 채우기 — 앱·웹에서 등록할 때 Bedrock이 실패한 행을 하루 1번 다시 채운다. Telegram 발송 없음.
    // 등록·복습·출제는 iOS 앱(웹)이 한다 — Telegram 등록·21:00 복습·12:00 출제는 2026-12-15에 없앴다. (-c vocab=false 로 끌 수 있음)
    // 실행 1회에 Bedrock 최대 VOCAB_ENRICH_CAP / WRITING_ENRICH_CAP건이라 넉넉히.
    const vocabFn = vocab ? makeFn('VocabFn', 'vocab', 5, 512) : undefined;
    const writingFn = vocab ? makeFn('WritingFn', 'writing', 10, 512) : undefined;
    const studyFns = [vocabFn, writingFn].filter((fn): fn is NodejsFunction => fn !== undefined);
    const bedrockFns = [curateFn, ...(learnFn ? [learnFn] : []), ...studyFns];
    const secretFns = [deliverFn, ...(learnFn ? [learnFn] : [])];
    const allFns = [collectFn, curateFn, deliverFn, ...(learnFn ? [learnFn] : []), ...studyFns];

    // ---- IAM (최소권한) ----
    // SSM 파라미터 읽기
    const ssmStmt = new iam.PolicyStatement({
      actions: ['ssm:GetParameters', 'ssm:GetParameter'],
      resources: [
        `arn:aws:ssm:${this.region}:${this.account}:parameter${prefix.ssm}/*`,
      ],
    });
    allFns.forEach((fn) => fn.addToRolePolicy(ssmStmt));

    // DynamoDB
    sourcesTable.grantReadWriteData(collectFn);
    articlesTable.grantReadWriteData(collectFn);
    rawBucket.grantPut(collectFn);

    articlesTable.grantReadWriteData(curateFn);
    profileTable.grantReadData(curateFn);
    rawBucket.grantRead(curateFn);

    articlesTable.grantReadWriteData(deliverFn);

    if (learnFn) {
      profileTable.grantReadWriteData(learnFn); // 진도 = pk 'LEARNING'
      articlesTable.grantReadData(learnFn); // 관련 글 찾기
    }

    for (const fn of studyFns) {
      if (!props.studyTable) continue;
      fn.addEnvironment(ENV.STUDY_TABLE, props.studyTable.tableName);
      props.studyTable.grantReadWriteData(fn);
    }

    // Bedrock (curate, learn) — foundation model + 교차리전 추론 프로파일
    const bedrockStmt = new iam.PolicyStatement({
      actions: ['bedrock:InvokeModel'],
      resources: [
        'arn:aws:bedrock:*::foundation-model/*',
        `arn:aws:bedrock:*:${this.account}:inference-profile/*`,
      ],
    });
    bedrockFns.forEach((fn) => fn.addToRolePolicy(bedrockStmt));

    // Secrets (deliver, learn) — Telegram + Notion 토큰
    const secretsStmt = new iam.PolicyStatement({
      actions: ['secretsmanager:GetSecretValue'],
      resources: [
        `arn:aws:secretsmanager:${this.region}:${this.account}:secret:${SECRETS.TELEGRAM_BOT_TOKEN}-*`,
        `arn:aws:secretsmanager:${this.region}:${this.account}:secret:${SECRETS.NOTION_TOKEN}-*`,
      ],
    });
    secretFns.forEach((fn) => fn.addToRolePolicy(secretsStmt));

    // ---- Step Functions: Collect → Curate → Deliver ----
    const collectTask = new tasks.LambdaInvoke(this, 'Collect', {
      lambdaFunction: collectFn,
      payloadResponseOnly: true,
    });
    const curateTask = new tasks.LambdaInvoke(this, 'Curate', {
      lambdaFunction: curateFn,
      payloadResponseOnly: true,
    });
    const deliverTask = new tasks.LambdaInvoke(this, 'Deliver', {
      lambdaFunction: deliverFn,
      payloadResponseOnly: true,
    });

    const definition = collectTask.next(curateTask).next(deliverTask);

    const stateMachine = new sfn.StateMachine(this, 'DailyPipeline', {
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      timeout: cdk.Duration.minutes(45),
      stateMachineType: sfn.StateMachineType.STANDARD,
    });

    // ---- 매일 07:00 KST (= 22:00 UTC) ----
    new events.Rule(this, 'DailySchedule', {
      schedule: events.Schedule.cron({ minute: '0', hour: '22' }),
      targets: [new targets.SfnStateMachine(stateMachine)],
    });

    // ---- 학습 레슨: 매일 20:00 KST (= 11:00 UTC) — 아침 다이제스트와 겹치지 않게 저녁에 ----
    if (learnFn) {
      new events.Rule(this, 'DailyLearningSchedule', {
        schedule: events.Schedule.cron({ minute: '0', hour: '11' }),
        targets: [new targets.LambdaFunction(learnFn)],
      });
      new cdk.CfnOutput(this, 'LearnFunctionName', { value: learnFn.functionName });
    }

    // ---- TOEFL 단어장·Writing 빈 칸 채우기: 매일 04:00 KST (= 19:00 UTC) — 조용한 시간에, Telegram 발송 없음 ----
    // (예전 'DailyVocabReviewSchedule' 21:00 복습 · 'DailyWritingQuizSchedule' 12:00 출제를 대신한다)
    if (vocabFn) {
      new events.Rule(this, 'DailyVocabEnrichSchedule', {
        schedule: events.Schedule.cron({ minute: '0', hour: '19' }),
        targets: [new targets.LambdaFunction(vocabFn)],
      });
      new cdk.CfnOutput(this, 'VocabFunctionName', { value: vocabFn.functionName });
    }
    if (writingFn) {
      new events.Rule(this, 'DailyWritingEnrichSchedule', {
        schedule: events.Schedule.cron({ minute: '10', hour: '19' }),
        targets: [new targets.LambdaFunction(writingFn)],
      });
      new cdk.CfnOutput(this, 'WritingFunctionName', { value: writingFn.functionName });
    }

    // ⚠️ 임시(2026-12-15): ApiStack이 예전에 VocabFn·WritingFn 이름·ARN을 import했다(Telegram 메시지 → 비동기 호출).
    // import를 없앤 첫 배포에서 export까지 지우면 "Export ... in use" 로 Pipeline 업데이트가 실패하므로 한 번 더 남겨 둔다.
    // 이 변경이 Prod에 배포된 뒤 다음 PR에서 아래 블록을 지울 것 (HANDOFF.md 참고).
    for (const fn of studyFns) {
      this.exportValue(fn.functionName);
      this.exportValue(fn.functionArn);
    }

    this.functions = allFns;
    this.stateMachine = stateMachine;
    this.learnFn = learnFn;

    new cdk.CfnOutput(this, 'CollectFunctionName', { value: collectFn.functionName });
    new cdk.CfnOutput(this, 'CurateFunctionName', { value: curateFn.functionName });
    new cdk.CfnOutput(this, 'DeliverFunctionName', { value: deliverFn.functionName });
    new cdk.CfnOutput(this, 'StateMachineArn', { value: stateMachine.stateMachineArn });
    new cdk.CfnOutput(this, 'SsmPrefix', { value: `${prefix.ssm}/` });
    new cdk.CfnOutput(this, 'SecretsPrefix', { value: `${prefix.secrets}/` });
    new cdk.CfnOutput(this, 'NotionDbParam', { value: SSM.NOTION_DATABASE_ID });
  }
}
