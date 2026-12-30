# hariesse — 인수인계 (2026-07-20)

새 세션에서 이 프로젝트를 이어받기 위한 문서.

> ✍️ **2026-12-30 단어 복습에서 해석 직접 쓰기 + AI 해석 확인 (사용자 요청) — 2026-12-30 Prod 배포 완료(#65·#66).**
> 사용자 말: "단어장 해석 관점에서 내가 직접 타이핑도 할 수 있게도 해줘. 타이핑 하는 경우는 해석이 맞는지 확인하는 기능을 넣어줄래? 웬만하면 직접 내가 해석을 작성하고 싶어. 못하는 경우는 내가 속으로 할게."
> - **무엇**: 웹 단어 복습 카드(`web/src/session.ts` `reviewCard`)에 해석 입력칸. 버튼은 `뜻 보기`(안 쓰고 속으로) / `✍️ 해석 확인`. 입력칸에 바로 포커스가 가고 Enter = 확인(빈 칸이면 뜻만 보기).
>   해석을 쓰면 뜻과 함께 "내가 쓴 해석" + AI 판정(`✅ 맞아요` / `✏️ 조금 달라요` / `❌ 뜻이 달라요`) + 한 줄 설명이 나온다. 판정이 오는 동안은 알아요/몰라요를 숨긴다.
>   판정 뒤 알아요/몰라요 중 AI 판정 쪽 버튼이 눈에 띄고, Enter = 판정대로(맞음 → 알아요, 그 밖 → 몰라요). ←/→·1/2 단축키는 그대로.
> - **결정(①은 사용자 확인 2026-12-30 — "지금처럼 두기". ②~⑤는 내가 기본값으로 정함, 확인 전)**: ① AI 판정은 **참고만** — 복습 일정은 사용자가 알아요/몰라요를 눌러야 바뀐다(AI가 틀릴 수 있어서). 자동 기록으로 바꾸지 말 것. ② 카드의 뜻과 그대로 같은 답은 AI를 안 부르고 맞음(`sameMeaning`).
>   ③ 하루 횟수는 영작 검수와 합쳐 150회(`REVIEW_DAILY_CAP`). ④ 모델은 Writing 모델(Opus), effort는 기본값 — 영작 검수(high)보다 빨리 답하게. ⑤ iOS 앱은 안 바꿨다 — `/api/vocab/check`는 앱도 쓸 수 있다.
> - **구현**: `sameMeaning`(vocab.ts) · `checkMeaning`·프롬프트·파서(bedrock.ts) · WebFn `POST /api/vocab/check`(`{pageId, answer}` → `{check: {verdict, comment?}, remaining}`, 저장 없음) · `MeaningCheck`·`VocabCheckPayload` 타입 · `session.ts`·`style.css` · `scripts/web-preview.ts`(가짜 판정). 인프라(CDK) 변경 없음.
> - **검증**: tsc, 단위테스트 342개(신규: vocab 4건·review 2건·web-handler 4건), 미리보기로 해석 쓰기 → 판정 표시 → Enter로 넘어가기 / 빈 칸 Enter → 뜻만 보기 / 카드의 뜻 그대로 → 맞아요(모바일 폭) 확인.
>   **미확인**: 실제 Bedrock 호출(판정 품질·걸리는 시간), 아이폰에서 카드마다 자판이 뜨는 느낌, 배포된 화면.
> - **배포 기록 (2026-12-30)**: #64(문서) → #65 develop 머지, develop → Prod #66 머지, GitHub Actions `Deploy` 성공. 배포된 `app.js`에 `/vocab/check` 호출·`style.css`에 새 스타일 반영, `/api/vocab/check`가 로그인 없이 401인 것까지 확인.
>   **미확인**: 로그인 후 실제 화면, 실제 Bedrock 판정(품질·걸리는 시간), 아이폰 자판.

> 🇨🇳 **2026-12-24 중국어 쓰기 연습 + 틀린 답은 AI 판정 전에 넘어가는 버튼 숨기기 (사용자 요청) — 2026-12-24 Prod 배포 완료(#61·#62·#63). 로그인 후 실제 화면·실제 Bedrock 호출은 미확인.**
> 사용자 말: "프랑스어가 구현되어 있는 것처럼, 중국어 기능도 똑같이 구현해 줄래? 그리고 답변이 처음에 틀렸으면, AI의 답변을 기다리기 전까지 끝내기나 다음 단계로 가는 버튼이 보이지 않게 해 줘."
> - **무엇**: 웹 `중국어` 탭(`#/zh`, 탭 7개가 됨 — 탭바는 개수에 맞춰 나뉜다)과 오늘의 미션 `🇨🇳 중국어 쓰기`(기본 5문장, 기록 탭 `중국어 쓰기` 목표 — 0 = 끔). **이 미션도 하루 완료·연속 기록 조건에 들어간다**(프랑스어와 같다).
>   흐름은 프랑스어와 똑같다: 시작 → 오늘의 문법 1개 + 문제 5개(문장 3 + 대화 2) → 써 보기 → AI 검수 → 다시 쓰기 → 간격 반복. "내 일상 소개"·"하고 싶은 말"·상한(문제 만들기 하루 3번, 등록 20개, 검수는 영어·프랑스어와 합쳐 150회)도 언어마다 따로 같은 규칙.
>   문법은 `ZH_GRAMMAR` 30개(HSK 1~2: 是 → 的 → 吗/不 → 很 → 有/没有 → 양사 → … → 了 → 过 → 比 → 得 → 문장 잇기).
> - **중국어라서 다른 점 (내가 기본값으로 정함 — 사용자 확인 전)**: ① **간체자**, 중국 본토 표준어. ② 모범 문장·대화의 상대 말·문법 예문·AI가 고친 문장에 **병음**을 붙여 보여 준다(`reading`·`contextReading`, `SentenceReview.reading`·`betterReading`).
>   ③ **병음으로 쓴 답도 맞음**(성조 표시 없어도 — 프랑스어의 악센트와 같은 취급). 번체자·전각/반각 문장부호·띄어쓰기도 안 본다. 서버는 병음을 모범 문장의 병음과 비교하고(`sameReading`), 그 밖의 답은 AI가 본다.
>   ④ 악센트 버튼 자리에는 전각 문장부호(。，？！)만 — 한자는 기기의 병음 자판으로 쓴다. ⑤ 🔊는 `zh-CN` 음성. ⑥ iOS 앱은 안 바꿨다(앱에는 프랑스어도 없다).
> - **틀린 답 → AI 판정 전에는 버튼 숨김**: 영작·프랑스어·중국어 공통(`web/src/session.ts`의 `waiting`). 그대로 못 쓴 답을 내면 "🤖 AI가 내 문장을 보는 중…"만 보이고 `다음`·`끝내기`가 없다가, 판정이 오면 `다음`(맞음) 또는 `넘어가기`/`✍️ 다시 쓰기`(틀림·AI 오류)가 나온다.
>   그대로 쓴 답·"모르겠어요"는 AI를 안 부르므로 바로 버튼이 보인다. 맨 위 ✕(그만하기)는 그대로. Enter(다음)도 버튼이 없는 동안은 아무 일도 안 한다.
> - **구현**: `lang.ts`(`Lang = 'fr' | 'zh'`, `ZH_GRAMMAR`, `sameReading`·`matchesLangEntry`) · `bedrock-lang.ts`(`RULES.zh`, 병음 칸은 `LANG_SPEC[lang].reading`이 있는 언어에만 — **프랑스어 프롬프트는 그대로**) ·
>   `text-diff.ts`(한자가 있으면 한 글자씩 비교, `diffJoiner`) · `missions.ts`(`chinese`, `chineseGoal`) · WebFn `langGoal` · `web/src/lang.ts`(화면 상태를 언어별로) · `today.ts`·`main.ts`·`pages.ts`·`session.ts` · `scripts/web-preview.ts`(언어별 가짜 데이터). 인프라(CDK) 변경 없음.
> - **검증**: tsc, 단위테스트 332개(듣기 브랜치 위에서. 신규: lang 7건·web-handler 2건, missions 보강), 미리보기(모바일 폭)로 중국어 탭 → 시작 → `我不有猫`(틀림) → AI 대기 중 버튼 없음 → 판정 뒤 버튼 나옴, 글자 단위 표시·병음·문법 카드 확인.
>   **미확인**: 실제 Bedrock 호출(중국어 문제·병음 품질, 병음으로 쓴 답의 검수), 아이폰의 병음 자판·`zh-CN` 음성, 배포된 화면.
>   **이 브랜치는 PR #61(듣기 + 캡처, `feat/listening-capture`) 위에 올려져 있다 — #61을 먼저 머지한 뒤 이 PR(#62)을 머지할 것.** 순서가 바뀌면 #62가 듣기 커밋까지 같이 들고 들어간다.
> - **배포 기록 (2026-12-24)**: #61(듣기 + 캡처) → develop `e477610`, #62(중국어) → develop `745f225`, Prod PR #63 → `73f8096`(#60 등록 Enter도 같이). Deploy 워크플로 성공(09:48~09:56Z).
>   스택 HariesseWeb UPDATE_COMPLETE(09:50Z), WebFn 09:50 갱신 — 다른 스택은 변경 없음. 운영 `app.js`에 `#/zh`·`chineseGoal`·"중국어"·`#/listen`·"캡처" 문구, `style.css`에 탭바 `grid-auto-columns` 확인. 로그인 없는 `/api/lang/zh`는 401.
>   **미확인**: 로그인 후 실제 화면(중국어 시작 → 문제 만들기, 캡처에서 가져오기), 실제 Bedrock 응답의 병음 품질, 아이폰 병음 자판·`zh-CN` 음성.
>
> 🎧 **2026-12-16 듣기 등록 + 캡처에서 가져오기 (사용자 요청) — 2026-12-24 Prod 배포 완료(#61·#62·#63). 로그인 후 실제 화면·실제 Bedrock 호출은 미확인.**
> 사용자 말: "지금은 새 표현 등록에 단어 표현과 writing 문장만 있는데 듣기도 추가해줄 수 있어? 듣기는 내가 직접 쓸 수도 있지만 캡쳐해주면 그 문장을 읽어주면 될 것 같아. 캡쳐 업로드는 단어표현과 writing에도 적용해줘."
> - **듣기**: 등록 창에 세 번째 갈래 `듣기`. 영어 문장을 적거나 캡처에서 가져와 등록하면 학습 테이블 `LISTENING` 파티션에 **글만** 저장한다(줄마다 AI를 안 불러 한 번에 30줄까지).
>   읽어 주는 건 기기(브라우저 음성 합성, `web/src/speak.ts`) — 서버 호출·소리 저장 없음. 문장 탭 위 갈래 `✍️ Writing | 🎧 듣기`(`#/listen`, 하단 탭은 그대로 6개).
>   듣기 화면: 글은 가린 채 ▶로 듣고, 문장을 누르면 그 줄만 보인다. `▶ 이어 듣기`(등록 순서대로), 속도 0.8×/1×/1.2×, `⋯`에서 고치기·삭제(TRASH).
>   듣기 문장도 `새 표현 등록` 미션에 센다. 듣기 전용 미션·연속 기록 조건은 없다.
> - **📷 캡처**: 등록 창(단어·표현 / Writing / 듣기 모두)의 `📷 캡처` 버튼, 또는 입력창에 이미지 붙여넣기. 기기에서 긴 변 2000px JPEG로 줄여 `POST /api/extract`로 보내면
>   Bedrock(Writing 모델, 이미지 입력)이 영어를 줄 단위로 뽑아 **입력창에 넣는다 — 저장은 안 한다**(확인·수정 후 `등록`). 이미지는 어디에도 남기지 않는다.
>   대상마다 뽑는 게 다르다: 단어장 = 표제어·표시된 단어(화면에 뜻이 있으면 `표현 :: 뜻`), Writing·듣기 = 문장(듣기는 화자 이름 빼고). 하루 40번(`EXTRACT_DAILY_CAP`, `DAY.extracts`), 1장에 30줄까지.
>   5줄이 넘으면 프론트가 5줄씩 나눠 `/api/add`를 차례로 부른다(서버의 한 번 5줄 상한은 그대로). 중간에 실패하면 못 보낸 줄이 입력창에 남는다.
> - **결정(내가 기본값으로 정함 — 사용자 확인 전)**: ① 읽어 주기는 Polly가 아니라 브라우저 음성 합성(인프라·비용 없음, 목소리는 기기 것). 품질이 아쉬우면 Polly로 바꿀 것.
>   ② 듣기 문장에 한국어 번역·AI 채우기는 없다. ③ 캡처는 바로 저장하지 않고 입력창을 거친다(잘못 읽힌 글자를 고칠 수 있게). ④ iOS 앱(`hariesse-ios`)은 안 바꿨다 — API(`/api/extract`, `/api/add` target `listening`, `/api/library`의 `listening`)는 앱도 쓸 수 있다.
> - **구현**: `src/domain/listening.ts`(순수함수) · `src/lib/bedrock-vision.ts`(프롬프트·파서) · WebFn `/api/extract`·`/api/listening/update`·`/api/add`(listening) · `web/src/{speak,capture,listening}.ts` · `today.ts` 등록 창. 인프라(CDK) 변경 없음.
> - **검증**: tsc, 단위테스트 323개(신규 `test/listening.test.ts` + web-handler 6건), 미리보기로 캡처 → 입력창 → 등록 → 듣기 목록·이어 듣기·가리기(모바일 폭 포함) 확인.
>   **미확인**: 실제 Bedrock 이미지 호출(캡처 읽기 정확도·걸리는 시간), 아이폰 홈 화면 앱에서 음성 합성이 나는지·사진 고르기가 뜨는지.
> - 이 브랜치는 #60(등록 입력창 Enter) 위에 쌓았다 — #60이 먼저 머지 안 됐으면 이 PR에 그 커밋도 같이 보인다.

> ⌨️ **2026-12-16 영작 입력창 Enter = 확인 (사용자 요청) — 2026-12-16 Prod 배포 완료(#57·#58). 배포된 `app.js` 반영 확인, 아이폰 자판에서는 미확인.**
> 사용자 말: "엔터를 치면 그냥 다음 줄로 넘어가. 나는 그게 제출의 의미였으면 좋겠어."
> - 영작·프랑스어 쓰기 답 칸(`web/src/session.ts`): Enter = 확인, Shift+Enter = 줄바꿈. 모바일 자판은 `enterkeyhint="send"`로 줄바꿈 키가 '보내기'로 보인다.
>   빈 칸의 Enter는 무시한다(실수로 '모르겠어요' = 틀림으로 기록되지 않게). 글자 조합 중(`isComposing`)의 Enter도 건드리지 않는다.
> - **2026-12-16 추가 (사용자 요청 "여기도 엔터치면 제출되게") — develop 머지, Prod 미반영**: 등록 입력창(오늘 탭 `새 표현 등록`·단어장/문장 탭 등록, 프랑스어 `하고 싶은 말`)도 Enter = 등록, 여러 줄은 Shift+Enter.
>   공용 헬퍼 `enterSubmits`(`web/src/dom.ts`) — 새 입력창에도 이걸 쓴다. 등록 뒤 포커스를 입력창에 남겨 이어서 적을 수 있다. 모바일 자판에서는 여러 줄을 한 번에 못 넣는다(한 줄씩 등록).
> - 같이 고침: 리포에 자기 자신을 가리키는 `node_modules` 심볼릭 링크가 커밋돼 있었다(`e8eb3e3`). develop을 체크아웃하면 로컬 `node_modules`가 그 링크로 바뀌어 `npm run`이 전부 죽는다 → 추적에서 뺌.
>   **받은 뒤 `npm run …`이 "Too many levels of symbolic links"로 죽으면 `rm node_modules && npm ci`.**
>
> 🇫🇷 **2026-12-15 프랑스어 쓰기 연습 (사용자 요청) — develop PR, Prod 미반영.**
> 사용자 말: "프랑스어와 중국어 중 프랑스어 먼저. 토플과 관련 없다. 듀오링고를 하는데 실제 작문이나 말을 하지 않으니 실력이 느는 것 같지 않다.
> 내 일상과 관련된 문장을 직접 써 보는 연습. 간단한 문법·쓰기 연습이 많았으면. 간단한 프랑스어 대화나 한국어 문장을 프랑스어로 써 보고 AI가 검증. 중국어도 마찬가지." + "하루에 5문장이면 좋겠다."
> - **무엇**: 웹 `프랑스어` 탭(`#/fr`, 탭 6개가 됨)과 오늘의 미션 `🇫🇷 프랑스어 쓰기`(기본 5문장, 기록 탭에서 `프랑스어 쓰기` 목표 — 0 = 끔). **이 미션도 하루 완료·연속 기록 조건에 들어간다.**
>   시작을 누르면(`POST /api/lang/fr/prepare`) 바로 낼 문장이 모자랄 때 Bedrock이 **오늘의 문법 1개 설명 + 문제 5개**(한국어 → 프랑스어 문장 3, 상대의 프랑스어 말에 답하는 대화 2)를 만든다.
>   문법은 `FR_GRAMMAR` 30개(A1: être → avoir → 관사 → -er 동사 → 부정 → … → 복합과거 → 문장 잇기)를 하루에 하나씩, 다 돌면 조금 긴 문장으로 다시.
>   "내 일상 소개"(프랑스어 탭, `META/lang-fr.about`)를 적으면 문제가 그 생활에 맞춰 나온다. "내가 하고 싶은 말"을 한국어로 등록하면 AI가 모범 문장을 붙여 문제로 넣고(답은 숨김) 다음 연습에 먼저 나온다.
>   연습 화면은 Writing 영작과 같은 것(틀린 곳 표시·다시 쓰기·내일 → 3·7·14·30일 간격 반복) + 대화 말풍선, 악센트 글자 버튼(é è ç …), 🔊 모범 문장 듣기(브라우저 음성 합성).
> - **결정(내가 기본값으로 정함 — 사용자 확인 전)**: ① 문제는 사용자가 등록하는 게 아니라 AI가 매일 만든다(입문자라 모범 문장을 스스로 못 쓰므로). ② 악센트·세디유 누락은 맞음으로 치고 바로잡아 보여 주기만 한다.
>   ③ 수준은 입문(A1) 고정. ④ 말하기(음성 인식)는 없다 — 쓰기만. ⑤ iOS 앱(`hariesse-ios`)은 안 바꿨다(앱의 `Mission.id`는 문자열이라 새 미션 `french`가 와도 깨지지 않는다).
> - **구현**: `src/domain/lang.ts`(순수함수) · `src/lib/bedrock-lang.ts`(문제·모범 문장·검수 프롬프트) · WebFn `/api/lang/<lang>/*` · 학습 테이블 `LANG#fr` 파티션 + `META/lang-fr` · `web/src/lang.ts` · `session.ts`의 영작 화면을 언어 인자로 일반화.
>   `text-diff.ts`를 유니코드 글자 기준으로 바꿨다(악센트 글자, 프랑스어의 떨어진 `?`·`!`) — 영어 비교 결과는 그대로(기존 테스트 통과). 인프라(CDK) 변경 없음 — WebFn 코드와 프론트만.
>   모델은 Writing과 같은 `writing-model-id`(Opus 5.5). 상한: 문제 만들기 하루 3번(15문장), 내 문장 등록 하루 20개, 검수는 영어와 합쳐 하루 150회.
> - **검증**: tsc, 단위테스트 308개(신규 `test/lang.test.ts` + web-handler 7건 + missions 2건), 미리보기(`npm run web:preview`)로 시작 → 틀림 → AI 피드백 → 다시 쓰기 → 대화 문제 → 프랑스어 탭(모바일 폭) 확인.
>   로컬에서 실제 Opus 5.5 호출 1회씩: 문제 5개 + 문법 설명 17초(자연스러운 A1 문장, 일상 소개 반영), 검수 5~6초(`Je suis developpeur` → correct + 악센트 안내, `Je suis un développeur` → minor "직업 앞 관사 없음"), 모범 문장 5.5초.
>   **미확인**: 배포된 WebFn에서의 실제 호출(문제 만들기 17초 — WebFn 제한 시간·CloudFront 응답 제한 안인지), 아이폰 Safari의 악센트 버튼·🔊, 다음 날 문법 주제가 넘어가는지.
> - **중국어를 추가할 때**: `Lang`·`LANGS`·`LANG_SPEC`·`GRAMMAR`(lang.ts), `RULES`(bedrock-lang.ts), `langGoal`·`MissionSettings`(목표 칸), 탭·`ACCENTS`(웹)에 `zh`를 넣는다. 병음 표시·성조 판정 기준은 그때 정할 것.

> 🖍️ **2026-12-15 영작 AI 피드백에 "내 문장에서 틀린 곳" 표시 + 검수 Opus effort high (사용자 요청) — 2026-12-15 Prod 배포 완료(#49·#50).**
> 사용자 말: "영작 피드백 시에 내 문장과 어느 부분이 잘못되었는지 알려주는 것도 있으면 좋겠다."
> - 웹 영작 AI 피드백(그대로 안 쓴 답, verdict ≠ correct)에 **내 문장**을 그대로 두고 고칠 단어는 빨간 취소선, 단어가 빠진 자리는 `‸`로 표시한 뒤
>   바로 아래 "이렇게 고치면 돼요"(AI `corrected`, 바뀐 단어 강조). 전엔 고친 문장만 보여 줬다. 서버·API 변경 없음(프론트만).
> - 비교는 순수함수 `src/domain/text-diff.ts`로 옮김 — `diffWords`(정답 비교, 대소문자·문장부호 무시, 기존 그대로) + `diffEdits`(AI 교정 비교, 대소문자·문장부호도 보이되 애매한 띄어쓰기 `8:30PM`/`8:30 PM`·`e-mail`/`email`은 무시).
> - 검증: tsc, 단위테스트 278개(신규 `test/text-diff.test.ts`), 미리보기로 `i appreciate you prompt` → `i`·`you` 취소선 + 끝에 `‸` 확인. 실제 Bedrock 응답으로는 미확인.
> - **AI 검수를 Opus `effort: high`로** (사용자 선택 — Fable 대신): `reviewSentence`가 `output_config.effort = 'high'`(`REVIEW_EFFORT`), `max_tokens` 3000 → 8000.
>   전엔 effort를 안 줘서 Opus 5.5 기본값 medium이었다. Bedrock InvokeModel이 `output_config`를 받는 것 확인. 실제 호출 1회: 6.9초, 판정·fixes 정상.
>   참고: 고친 문장이 이미 자연스러우면 `better`는 비어 있다(프롬프트 규칙 "corrected보다 실제로 나을 때만") — high로 바꿔도 이 규칙은 그대로.
>   비용 계산(2026-12-15 CloudWatch: Opus 5.5 하루 14회, 1회 평균 입력 ~1.2K·출력 ~0.4K 토큰 → 1회 약 $0.013, 공시가 기준). high는 생각 토큰만큼 출력이 조금 늘어난다.
> - **배포 기록 (2026-12-15)**: #49 → develop `841a37b`, Prod PR #50 → `53d41d9`, Deploy 워크플로 성공(10:50~10:55Z). 스택 Web·Pipeline UPDATE_COMPLETE, WebFn 10:51 갱신.
>   운영 `app.js`에 새 문구("내 문장에서 틀린 곳"·"이렇게 고치면 돼요"·`‸`), `style.css`에 `mark.bad` 확인. 로그인 후 실제 화면은 **아직 미확인**(사용자 확인 대기).
> - **검토만 하고 미구현: "✨ 더 자연스러운 영작"만 Fable 모델로** (Fable 5.2 단가 = Opus 5.5의 2배, 추가 호출 1회 약 $0.02) — 서울 Bedrock에 `global.anthropic.claude-fable-5-2`가 ACTIVE지만 호출하면
>   `data retention mode 'default' is not available for this model`. Fable은 계정(리전별) 데이터 보존 모드를 `aws_review`(또는 `provider_data_share`)로 바꿔야 쓸 수 있다
>   (`bedrock:PutAccountDataRetention`, 로컬 AWS CLI가 옛 버전이라 현재 값도 못 읽었다). 프롬프트가 AWS 검토용으로 보존되는 설정이라 사용자 결정 대기.

> 🔕 **2026-12-15 Telegram 단어장·Writing 중단 (사용자 결정): 복습·연습은 iOS 앱(`hariesse-ios`)이 하므로 Telegram 쪽을 없앴다 — 2026-12-15 Prod 배포 완료(#46·#48).**
> - **없앤 것**: 21:00 KST 단어 복습 퀴즈, 12:00 KST Writing 5문장 출제, `/review`·`/writing` 명령, Telegram 메시지로 표현 등록·뜻 수정·이어 붙이기(Bedrock 의도 분류·수정 프롬프트 포함),
>   그에 딸린 코드(카드·퀴즈 포맷, Profile 테이블 `VOCAB`·`WRITING` 발송 상태, SSM `vocab-review-size`·`writing-quiz-size` 읽기)와 테스트.
> - **남긴 것**: 앱·웹 등록할 때 Bedrock이 실패한 행의 **빈 칸 채우기** — 사용자 선택으로 Telegram 발송 없이 매일 조용히 재시도한다.
>   VocabFn = 04:00 KST(19:00 UTC), WritingFn = 04:10 KST(19:10 UTC). EventBridge 규칙 이름도 `DailyVocabEnrichSchedule`·`DailyWritingEnrichSchedule`로 바뀐다(옛 규칙 2개는 배포 때 지워진다).
>   예전에 보낸 복습 카드의 `t1|` 버튼(알아요·몰라요·삭제)은 그대로 동작. 봇에 메시지를 보내면(내 채팅만) "앱(또는 웹)에서 등록해요" 한 줄 답장.
> - **배포 기록 (2026-12-15, Mac 세션)**: #46 → develop, Prod PR #48 → `c8d2912`, Deploy 워크플로 성공(08:36~08:45Z, design 포함). HariesseApi UPDATE_COMPLETE(08:40Z).
>   (그 뒤 다른 세션의 #49·#50이 10:50Z에 Prod 배포 — 이 변경을 포함한 위에 올라감.)
>   확인한 것: EventBridge 규칙 = 22·11 UTC + `DailyVocabEnrichSchedule` 19:00·`DailyWritingEnrichSchedule` 19:10 UTC(ENABLED), 옛 21:00·12:00 규칙 없음.
>   Feedback 환경변수에 `VOCAB_FUNCTION_NAME`·`WRITING_FUNCTION_NAME` 없음. VocabFn·WritingFn 빈 payload invoke → 둘 다 `{"enriched":0}`, 오류 없음.
>   **아직 확인 못 한 것**: 봇에 메시지를 보내면 안내 한 줄이 오는지(사용자 확인), 오늘 21:00·내일 12:00에 아무것도 안 오는지.
>   **임시 export 제거**: `pipeline-stack.ts`의 `exportValue` 4개를 지웠다(Api는 08:40Z 배포부터 import하지 않음 — `HariesseApi` 템플릿에 `HariessePipeline` import 없음 확인). **2026-12-15 Prod 배포 완료(#52·#53)**: Deploy 성공(14:22~14:25Z), HariessePipeline UPDATE_COMPLETE — 스택 이벤트는 스택 자체뿐(리소스 변경 없음), `HariessePipeline:` export 0개, 스케줄 4개 그대로.
> - #43(영작 다시 쓰기, 바로 아래 블록)이 Telegram 12:00 출제에 넣은 `🔁` 표시도 출제와 같이 사라진다. 다시 쓰기 간격 반복 자체(웹 영작·`pickQuizEntries` 순서)는 그대로.
> - ⚠️ **임시 export**: ApiStack이 예전에 VocabFn·WritingFn 이름·ARN을 import했다. 첫 배포에서 export까지 지우면 CloudFormation이 "Export in use"로 Pipeline 업데이트를 막으므로
>   `pipeline-stack.ts` 끝의 `this.exportValue(...)` 4개로 남겨 두었다(합성 결과 export 이름이 예전과 같은 것 확인). → 배포 후 #52에서 지웠다(아래 배포 기록).
> - 검증: tsc, 단위테스트 271개(develop의 #43 합친 뒤), `cdk synth`(기본)·`synth -c stage=design ...`. 템플릿 비교 — Pipeline: 옛 규칙 2개·EventInvokeConfig 2개 삭제, 새 규칙 2개 추가, export 그대로 / Api: Pipeline import 없음.
>   **VocabFn·WritingFn·Feedback 핸들러는 단위테스트가 없다 — 배포 후 확인할 것**: `aws lambda invoke`로 VocabFn·WritingFn(빈 payload) → `{"enriched":N}`이고 Telegram 메시지가 안 오는지,
>   봇에 아무 메시지나 보내 안내 한 줄이 오는지, 21:00·12:00에 아무것도 안 오는지. SSM `/hariesse/vocab-review-size`·`writing-quiz-size`는 지워도 된다(남겨도 무해).

> 🔁 **2026-12-15 영작 다시 쓰기 + 틀린 문장 간격 반복 (사용자 요청) — 2026-12-15 Prod 배포 완료(#43·#44).**
> 사용자 말: "영작에서 틀렸다고 판단하면 다시 작성하기 기능이 있으면 좋겠다. 맞을 때까지 하고, 다음 날이나 언젠가 계속 반복할 수 있게 하는 게 중요하다."
> - **결정(사용자 선택)**: 맞음 기준 = AI `correct`(정답 문장과 같으면 AI 없이 맞음). 반복 = 단어장처럼 간격 반복. 범위 = 웹 + 서버(앱은 나중).
> - **화면(웹 영작)**: 틀리면 `[넘어가기] [✍️ 다시 쓰기]`. 다시 쓰기는 정답·고친 문장을 숨기고 한국어 + AI가 짚은 이유(`fixes[].why`)만 힌트로 보여 준다. `N번째 시도` 표시.
>   결과 아래에 `📅 내일 다시 써 볼게요`/`12월 18일`. 지난번에 틀린 문장은 `🔁 지난번에 틀린 문장` 표시. 끝 화면 = "한 번에 맞힌 것 X · 다시 써서 맞힌 것 Y".
>   오늘 탭 Writing 미션 옆 `🔁 N`(오늘 다시 쓸 문장 수), 문장 탭에 `🔁 틀린 문장` 칩(다시 쓸 날 순, "이 목록 영작"으로 바로 연습), 행 배지 `🔁 12/16`, 시트에 다시 쓸 날·틀린 날 수.
> - **서버**: `WritingEntry`에 `box`·`nextReview`·`missCount`·`lastAttempted`·`lastResult`(틀린 적 있는 문장에만 생긴다, 기존 행 이전 불필요).
>   `/api/writing/attempt` — 정답과 같으면 맞음, 빈 답은 틀림으로 바로 반영. 같은 날 다시 써도 출제 횟수는 한 번만. 그 밖의 답은 웹이 `/api/review`에 `record: true`로 보내 AI 판정을 반영한다(응답에 `entry`).
>   `/api/today`에 `retryIds`. Telegram 12:00 출제도 다시 쓸 문장이 먼저 나오고 `🔁 지난번에 틀린 문장` 표시(버튼·채점은 여전히 없다).
> - 검증: tsc, 단위테스트 299개(신규 `test/writing-retry.test.ts` + web-handler 4건), `cdk synth`, 미리보기(`PORT=4174 npm run web:preview`)로 틀림 → 다시 쓰기 → 맞힘 → 틀린 문장 칩 확인.
>   **미확인**: 실제 Bedrock 판정으로 다시 쓰기, 다음 날 다시 나오는지(배포 후 하루 지나 봐야 한다), Telegram 출제의 🔁 표시.
> - **배포 기록 (2026-12-15)**: #43 → develop `5b3bdc4`, Prod PR #44 → `6afb0ba`, Deploy 워크플로 성공(08:15~08:20Z). 스택 Web·Pipeline UPDATE_COMPLETE.
>   운영 `app.js`에 새 코드(`retryIds`, `record`) 확인. 로그인 후 화면·실제 Bedrock 판정·다음 날 재출제는 **아직 미확인**(사용자 확인 대기).
>   Telegram 12:00 출제의 🔁 표시는 #44로 잠깐 배포됐지만 #46(Telegram Writing 출제 중단, 위 블록)이 Prod에 가면 출제와 같이 사라진다.
> - **앱(hariesse-ios)**: 아직 안 바꿨다. 앱 영작도 반복에 넣으려면 `/api/review` 호출에 `record: true`를 붙이고, 틀리면 다시 쓰기 화면을 만들면 된다.

> ✍️ **2026-12-15 영작 피드백 강화 + 애매한 띄어쓰기 무시 (사용자 요청) — 2026-12-15 Prod 배포 완료(#41·#42).**
> - **띄어쓰기 무시**: `8:30PM`처럼 띄어쓰기만 다른 답을 틀렸다고 하지 않는다. 웹 `/api/writing/attempt`의 일치 판정은 `sameWritingAnswer`
>   (띄어쓰기·문장부호·대소문자 무시), 화면 비교(`diffWords`)는 띄어쓰기만 다른 두 단어를 한 덩어리로 본다. Writing 교정(`detectWritingCorrection`)도 띄어쓰기만 다르면 문장을 안 바꾸고,
>   교정·검수 프롬프트에 "8:30PM/8:30 PM, a.m./AM, e-mail/email, 축약형은 오류가 아니다"를 넣었다.
> - **영작 AI 피드백**: 웹 영작에서 그대로 쓰지 않은 답은 자동으로 `/api/review`를 불러 판정·고친 문장(diff)·틀린 곳마다 이유·**더 자연스러운 영작(`better`+`betterWhy`)**·기억할 요점을 보여 준다.
>   AI가 correct면 "맞게 썼어요"로 센다. 빈 답(모르겠어요)은 부르지 않는다(하루 150회 상한은 그대로).
> - **모델**: Writing 교정·검수만 SSM `/hariesse/writing-model-id`(없으면 `global.anthropic.claude-opus-5-5`)를 쓴다. 다이제스트 등은 `bedrock-model-id`(Sonnet 4.5) 그대로.
>   Opus 5.x는 응답 앞에 thinking 블록을 줄 수 있어 `invokeClaude`가 text 블록을 모두 이어 붙이게 고쳤다(`responseText`). 로컬에서 Opus 5.5로 실제 호출해 판정 2~6초 확인.
> - iOS 앱(`hariesse-ios`)의 `SentenceReview`는 새 필드(`better`·`betterWhy`)를 아직 안 보여 준다(디코딩은 그대로 된다).
> - **배포 확인(2026-12-15)**: Deploy 워크플로 성공, HariesseWeb·Pipeline·DesignPipeline UPDATE_COMPLETE, 운영 `app.js`에 AI 피드백 카드 포함. SSM `writing-model-id`는 만들지 않았다(코드 기본값 Opus 5.5).
>   **운영 웹에서 로그인 후 실제 영작 → AI 피드백이 뜨는지(WebFn 역할로 Opus 5.5 호출)는 미확인** — 첫 영작 때 확인할 것.

> 🏠 **2026-12-15 웹을 아이폰 홈 화면 아이콘으로 (사용자 결정): App Store·TestFlight 배포는 나중으로 미루고, 당분간은 Safari "홈 화면에 추가"로 쓴다.**
> `web/public`에 `apple-touch-icon.png`(180)·`icon-192/512.png`·`manifest.json` 추가, `index.html`에 링크. 아이콘은 파비콘과 같은 초록 H.
> 홈 화면 앱은 Safari와 쿠키를 따로 쓰므로 처음 한 번 다시 로그인한다(세션 30일). iOS 앱(`hariesse-ios`)에는 아직 앱 아이콘이 없다 — 배포할 때 만들 것.
> **2026-12-15 Prod 배포 완료(#38·#39)**: 운영 사이트에서 `/apple-touch-icon.png`·`/manifest.json`·`/icon-192.png`·`/icon-512.png` 200 확인. **아이폰에서 홈 화면에 추가한 모습·로그인 유지는 미확인.**

> 📱 **2026-12-14 iOS 앱 "hariesse" — 디자인 시안 + 방향 결정 (코드 없음, 구현 전).**
> 사용자 요청: Telegram으로 받던 학습을 nadeliv iOS 앱처럼 앱에서 계속 공부하고 싶다. 백엔드는 지금 것(WebFn·학습 테이블)을 쓴다.
> - **앱의 목적(사용자 말)**: TOEFL 복습을 돕는 것 + **내가 생각해서 문장을 만들고 말하는 역량**을 기르는 것. 있는 문장을 해석하는 수준이 아니라
>   일상·시험에서 쓸 말을 직접 머릿속에서 만들어 적고 **검수**받는 게 핵심. 중국어·프랑스어도 같은 맥락.
> - **탭 4개**: 기술(Telegram 기술 정보) · TOEFL · 중국어 · 프랑스어(말하기·작문). **TOEFL 탭부터 개발.**
> - **TOEFL 탭 화면**(시안): 홈(오늘의 미션: 해석 연습·영작 연습·새 문장 쓰기) / 해석 연습(영어 문장 → 탭하면 해석·핵심 표현) /
>   영작 연습(한국어만 보고 쓰기 → **AI가 맞는지 판정**, 저번에 쓴 문장과 비교) / 새 문장 쓰기(직접 쓰기·본 문장 저장·한국어만 3가지 입력 → AI 검수 → 저장하면 복습에 들어감) /
>   내 문장(모은 문장·내가 쓴 문장·표현) / 기록(연속 기록·18주 달력·박스별·하루 목표) / 로그인.
>   "단어장"이 아니라 **문장 중심**이다(사용자 정정). 입력은 앱 또는 Telegram.
> - **결정(사용자 선택, 2026-12-14): 문장의 원본은 Notion이 아니라 DB.** 지금 규칙("Notion이 원본, 학습 테이블은 사본", CLAUDE.md)은 앱 구현 때 뒤집는다 —
>   구현 PR에서 CLAUDE.md 가드레일·동기화(`syncFromNotion`)·VocabFn/WritingFn의 Notion 쓰기를 같이 바꿀 것. **아직 코드는 그대로 Notion 원본이다.**
>   **Notion은 입력 창구로도 두지 않는다(사용자 결정).** 입력은 앱과 Telegram만. Notion에 이미 있는 행(단어장 151·Writing 70, 11/22 기준)은 DB로 한 번 옮기고 끝.
> - **만들기로 한 것(사용자 결정)**: ① 영작 답을 AI가 판정하는 API. ② **말하기 연습** — 한국어만 보고 말하면 글자로 바꿔 AI가 검수, 모범 문장 듣기(시안에 화면 있음.
>   시안은 음성 인식을 기기 안에서 하는 것으로 가정 — 구현 때 확인). ③ 본 문장 → 영어+해석 저장(지금 VocabFn capture와 겹침, 문장 단위로 정리 필요).
> - **앱 리포는 따로 만든다**(nadeliv-ios처럼). 사용자가 리포를 만들어 알려 주기로 함 — 그 전에는 앱 코드를 이 리포에 두지 말 것.
> - **앱 로그인 토큰(사용자 확정 2026-12-14)**: 지금 웹은 비밀번호 → HMAC 서명 세션 토큰(30일)을 `hs` 쿠키로 준다(`web-auth.ts`). 앱은 같은 토큰을 `/api/login` 응답 본문으로 받아
>   **키체인**에 두고 `Authorization: Bearer`로 보낸다(WebFn이 쿠키와 헤더 둘 다 받게). 비밀번호 자체는 기기에 저장하지 않는다. Face ID는 키체인 항목을 여는 잠금.
>   만료 전에 쓰면 새 토큰으로 갈아 주는 방식(슬라이딩)으로 재로그인을 줄인다. 비밀번호를 바꾸면 서명 키가 바뀌어 모든 기기가 풀린다(지금과 같음).
> - **백엔드 1차 (2026-12-15 Prod 배포 완료, 아래 "배포 기록")**: ① 앱 토큰 — `/api/login` `client:"app"` → 본문 `{token, expiresAt}`, `Authorization: Bearer`/`x-hariesse-token` 인증, `POST /api/session/refresh`.
>   ② `POST /api/review` `{answer, korean?, pageId?, spoken?}` → `{review:{verdict: correct|minor|wrong, corrected, korean, fixes[], comment?}, remaining}` (판정만, 저장 안 함, 하루 150회).
>   검증: tsc, 단위테스트 275개. **배포 후 확인할 것**: CloudFront가 `Authorization` 헤더를 WebFn까지 넘기는지(안 넘기면 앱은 `x-hariesse-token`을 쓴다 — 둘 다 받게 해 둠), 실제 Bedrock 판정 품질.
>   **아직 안 한 것**: 말하기·해석 미션 집계, 본 문장(영어+해석) 저장 API, 앱(iOS) 자체.
> - **백엔드 2차 — DB 원본 전환 (2026-12-15 Prod 배포 완료, 아래 "배포 기록")**: 단어장·Writing의 원본 = 학습 테이블. `study-store.ts`에 원본 CRUD(`updateEntry`는 준 칸만 갱신, 삭제는 TRASH 파티션으로 이동, 새 id는 32자 hex).
>   WebFn·VocabFn·WritingFn·Feedback이 전부 이 테이블에 쓴다(Notion 쓰기 제거). WebStack의 30분 동기화 스케줄·`/api/sync`·웹의 "지금 동기화" 제거. bin에서 WebStack을 먼저 만들고 `studyTable`을 Pipeline·Api에 넘긴다.
>   검증: tsc, 단위테스트 277개, `cdk synth`·`synth:design`. **VocabFn·WritingFn 핸들러는 단위테스트가 없다 — 배포 후 Telegram으로 직접 확인해야 한다.**
>   ⚠️ **Prod 머지(배포) 절차 — 순서대로**:
>   1. 머지 직전에 지금 코드로 마지막 동기화: `aws lambda invoke --function-name <WebFn> --payload '{"type":"sync"}' --cli-binary-format raw-in-base64-out /dev/stdout` (Notion → 테이블. 배포 후에는 이 호출이 거절된다).
>   2. develop → Prod 머지. 배포 순서는 CDK가 Web → Pipeline → Api로 잡는다(Web이 테이블 export를 먼저 만든다).
>   3. 배포 후 `scripts/import-notion-to-study.ts`를 dry-run으로 돌려 1~2 사이에 Notion에만 생긴 행이 있는지 본다. 있으면 `--apply` (없는 id만 넣는다).
>   4. 확인: Telegram에 영어 표현 보내기 → 카드 답장 + 웹 단어장에 바로 보이는지 / `/review` → 버튼(알아요·몰라요)이 웹 박스에 반영되는지 / `/writing` 출제 / 웹에서 표현 수정·삭제.
>   5. 그 뒤로는 Notion "TOEFL Vocab"·"TOEFL Writing"에 적어도 반영되지 않는다(옛 원본, 보관용).
>   되돌리려면: Prod를 이전 커밋으로 되돌려 배포하면 Notion 원본으로 돌아가지만, 전환 뒤 DB에만 쌓인 변경은 Notion에 없다 — 첫 동기화가 그 변경을 지운다. 되돌리기 전에 테이블을 백업할 것.
> - **배포 기록 (2026-12-15, Mac 세션)**: #32·#33·#34 → develop, Prod PR #36 → `89dc1e8`, Deploy 워크플로 성공(07:04~07:10Z, Web → Pipeline → Api → Design).
>   절차 1: 머지 직전 `{"type":"sync"}` (06:59Z) → 단어장 236·Writing 70, changed 0 / removed 0. 머지 전 학습 테이블 백업 `hariesse-study-pre-db-source-20261215`(온디맨드, 되돌릴 때 쓸 스냅샷 — 안정되면 지워도 됨).
>   절차 3: `import-notion-to-study.ts` dry-run → 가져올 것 0행(Notion 237/71행 vs 테이블 236/70행 — 차이 1행씩은 제목이 빈 행으로 보임, 스크립트가 뺀다. 직접 열어 확인하지는 않음).
>   확인한 것: 옛 `{"type":"sync"}` invoke는 400 "HTTP 요청만 받아요"로 거절, 웹 `/` 200, 토큰 없는 `/api/today`·`/api/review`·`/api/session/refresh` 401, VocabFn·WritingFn에 `STUDY_TABLE` 환경변수,
>   WritingFn `{"enrichOnly":true}` → `{"enriched":0}`, 스케줄 4개(22·11·12·03 UTC) ENABLED, 30분 동기화 규칙 없음.
>   **절차 4 — 사용자 확인 완료(2026-12-15, 폰·웹)**: Telegram 표현 저장 → 웹 단어장에 바로 보임 / `/review` 알아요·몰라요 → 웹 박스 반영 / `/writing` 5문장 출제 / 웹 단어장 탭에서 표현 수정·삭제.
>   (수정·삭제는 "오늘" 탭 등록 결과 줄이 아니라 단어장 탭에서 표현을 눌러야 나온다 — 사용자가 처음에 못 찾음.)
>   **아직 확인 못 한 것**: 21:00 정기 복습 발송, 앱 토큰 로그인(`client:"app"`)과 CloudFront의 `Authorization` 전달, `/api/review` 판정 품질, iOS Release 빌드의 운영 서버 연결.
> - **앱 리포 (2026-12-15)**: `https://github.com/BongjoonKim/hariesse-ios` (`develop`). 로그인 + TOEFL 탭(해석·영작·말하기·새 문장·내 문장·기록) 첫 골격을 올림. 시뮬레이터 + 가짜 백엔드로만 확인했다.
>   #33·#34는 2026-12-15 Prod에 배포됐다(앱용 토큰·`/api/review`) — Release 빌드로 운영 서버 연결은 아직 안 해 봄. 상태·규칙은 그 리포의 `CLAUDE.md`.
> - 시안: Claude 디자인 캔버스 "hariesse 앱 디자인"(`https://claude.ai/artifact/5RXB4c4M4zdmrgGFQZCuer`, 소유자만 열림). 룩은 웹과 같은 밝은 종이색 + 초록(nadeliv 다크 세이지 아님), 영어는 세리프.

> 🌐 **2026-11-22 웹 "오늘의 미션" 증분 — 2026-11-22 배포 완료** (PR #26 → develop 095590c, Prod PR #28 → dd7d03a, Deploy 워크플로 성공).
> 배포 확인: 스택 `HariesseWeb` CREATE_COMPLETE, `WebFn` = `HariesseWeb-WebFn0533AA85-6l8F4eEQ9Lzl`, 학습 테이블 = `HariesseWeb-StudyED7BE9FA-18C7T239NKHFN`, CloudFront `d34mgdzf9157iq.cloudfront.net`.
> `https://hariesse.nadeliv.com/` 200(index·app.js·style.css), 쿠키 없는 `/api/today`·`/api/sync` 401, http → https 301. 첫 동기화 수동 invoke(`{"type":"sync"}`) → 단어장 151행·Writing 70행 사본 생성.
> (참고: 먼저 머지한 Prod PR #27은 #26이 develop에 안 들어간 상태라 변경 없이 배포됐다 — develop → Prod 전에 작업 PR이 develop에 머지됐는지 확인할 것.)
> **아직 안 한 것**: 비밀번호 변경(사용자), 로그인 후 E2E(아래 "남은 일" 1~3).
> 사용자 요청: "Telegram만으로는 영어 정보를 한 번에 보기도, 등록하기도, 원하는 복습을 하기도 어렵다. 듀오링고처럼 매일의 미션을 주는 간단한 웹.
> 크게는 기술 글·영어 공부·책 읽기 같은 내 할 일을 미루지 않게 하는 원동력." → Telegram은 그대로 두고(보조 알림) 웹을 추가한다.
> - **결정(사용자 선택)**: 백엔드 = 서버리스(nadeliv EC2 아님), 로그인 = 비밀번호 1개, 주소 = `https://hariesse.nadeliv.com`, 미션 = 단어 복습·Writing 영작·새 표현 등록 + 기술 글 읽기·책 읽기.
>   2026-10-04에 보류한 "관리자 웹"(소스·설정 운영)과는 다른 것이다 — 운영은 여전히 Claude Code 세션에서 한다.
> - **`HariesseWeb` 스택** (`lib/stacks/web-stack.ts`, 내 배포 전용 — stage 배포·`vocab=false`·`-c web=false`면 안 만든다):
>   CloudFront(`/` → S3 정적 프론트 OAC, `/api/*` → `WebFn` Function URL) + 학습 테이블(DynamoDB pk/sk, RETAIN) + Secrets `hariesse/web-password` + EventBridge 30분마다 동기화.
>   도메인은 `cdk.json` context `webDomain` — nadeliv.com 호스팅 영역(`Z07719991W3Q5C6JQ8QC2`)과 us-east-1의 기존 와일드카드 인증서(`*.nadeliv.com`, nadeliv CloudFront와 공유)를 쓴다. 새 인증서·교차 리전 스택 없음.
> - **데이터**: Notion이 여전히 원본. 학습 테이블에 단어장·Writing **사본**(`VOCAB`/`WRITING`)을 두고 웹은 사본을 읽는다(전체를 한 번에). 웹에서 바꾸면 Notion에 먼저 쓰고 사본을 같이 고친다.
>   Telegram·Notion에서 바꾼 것은 30분 동기화(또는 웹을 열 때 사본이 10분 넘었으면 자동, 기록 탭의 "지금 동기화")로 들어온다. 바뀐 행만 쓴다(`diffMirror`). Notion이 0건을 주면 사본을 지우지 않는다.
>   일별 미션 기록(`DAY`/날짜)·설정·로그인 실패 횟수(`META`)는 학습 테이블에만 있다 → 테이블 RETAIN.
> - **미션 계산** (`src/domain/missions.ts`): 단어 복습 = 미러에서 `마지막 복습`이 오늘인 표현 수(Telegram 21:00 버튼으로 답한 것도 센다), 목표 = min(설정, 차례인 것).
>   Writing = 웹에서 직접 써 본 문장만(Telegram 12:00 출제는 안 센다). 등록 = 오늘 추가된 표현+문장(어디서 넣든). 기술 글·책 = 웹에서 체크. 전부 끝내면 하루 완료 → 연속 기록 🔥.
>   차례가 아닌 표현을 골라 복습할 때 "알아요"는 일정을 안 바꾼다("몰라요"만 박스 1) — 간격 반복을 지키려고.
> - **프론트** (`web/`): 프레임워크 없는 TS + esbuild. `cdk synth` 때 `web/dist`로 빌드된다(따로 빌드 단계 없음, dist는 커밋 안 함). 탭 5개: 오늘 / 단어장 / 문장 / 읽기 / 기록.
>   `npm run web:preview` = AWS 없이 가짜 데이터로 화면 확인(http://localhost:4173, 비밀번호 `preview`).
> - 공유 리팩터: 단어 1건 저장을 `src/lib/vocab-capture.ts`(`captureExpression`)로 뺐다 — VocabFn(Telegram)과 WebFn이 같이 쓴다. `입력 경로`에 `Web` 추가.
> - 검증: `tsc`, 단위테스트 233개(신규 47: missions·web-auth·mirror·web-handler), `cdk synth` + `synth:design` 성공(디자인 stage엔 Web 스택 없음), 미리보기로 5개 화면·복습·영작 흐름 확인.
>   (배포 전 기준. 배포 후 확인은 위 "배포 확인" 줄.)
> - **남은 일 (배포됨 — 사용자 확인 대기)**:
>   1. 비밀번호 정하기 — 배포가 무작위 24자를 넣어 둔다. 바꾸려면
>      `aws secretsmanager put-secret-value --secret-id hariesse/web-password --secret-string '<8자 이상>' --region ap-northeast-2`
>      후 WebFn 콜드스타트(설정을 건드리거나 몇 분 대기) — 비밀번호를 바꾸면 기존 로그인은 전부 풀린다.
>   2. `https://hariesse.nadeliv.com` 접속 → 로그인 → 첫 동기화가 자동으로 돈다(단어장 행 수만큼 몇 초). 기록 탭에서 하루 목표·읽는 책 설정.
>   3. E2E 확인: 복습 답이 Notion 박스에 반영되는지, 등록한 표현이 Notion에 생기는지, Telegram에서 답한 복습이 동기화 뒤 미션에 잡히는지.
> - 후속 아이디어: 읽기 탭에서 레슨 본문 보기(지금은 제목+공식 문서 링크만), 독서 기록(책별 진도), Telegram 아침 메시지에 "오늘 미션 n개" 링크, 홈 화면 앱(PWA) 아이콘.

> 🔁 **2026-11-20 다이제스트: 읽음 표시 + 안 읽은 글 재전송 + 최신 글 우선 — 2026-11-23 배포 완료** (PR #25 → develop 69ac95f, Prod PR #30 → 778d3a3, Deploy 워크플로 성공).
> 배포 확인: `HariessePipeline`·`HariesseApi` UPDATE_COMPLETE(11/22 22:31Z = 11/23 07:31 KST), Collect/Curate/Deliver/Feedback Lambda LastModified 같은 시각. 웹은 그대로 200/401.
> **11/23 07:00 다이제스트는 배포 31분 전에 옛 코드로 나갔다 → 새 동작 첫 확인은 11/24 07:00**(아래 "남은 일").
> 브랜치 정리(11/23, 사용자 요청): #24·#29 머지, #12 닫음(한국어 꼬리는 #15가 대신, `punctuateQuestion`은 develop에 없음 — 끝 커밋 9051ca9), 원격 브랜치는 `Prod`·`develop`만 남김.
> 지운 미머지 브랜치: `fix/vocab-typo-and-memo` 1a3b90d(철자 교정 #13·#15로 대체), `claude/telegram-schedule-notifications-vfnklu` 8c8e0d5(9월 루틴·브리핑 + Google 로그인 웹 시도, 폐기).
> 발단: ⏭ 건너뛰기를 누르면 "이미 만료된 글이에요". 원인은 버튼이 아니라 **적체 + 수집 기준 TTL**.
> - 진단(11/20): Articles `status=unread` 813건. curate·deliver가 `status-index`(정렬키 `collectedAt`)를 **오래된 순**으로 200/300건만 봐서,
>   11/19에 큐레이션된 글이 10/26~27 수집분이었다(23일 지연). TTL은 수집 + 30일이라 전달 후 며칠~몇 시간 만에 삭제 → `getArticle` 없음 → 만료 토스트.
>   최근 12일 전달 48건 중 테이블에 남은 건 7건, 11/20 아침 다이제스트 4건은 0건. 지워진 글이 피드에 남아 있으면 새 글로 재수집됨(11/7 좋아요 → 11/12 재수집 사례).
> - 사용자 결정: ① 보냈더라도 **읽음 표시가 없으면 다시 보낸다** ② 읽음 = **아무 버튼이나**(새 `✅ 읽음` 버튼 포함) ③ **읽을 때까지 횟수 제한 없이**, 다이제스트 1회에 1건 ④ Reddit은 뺀다.
> - 구현: `src/domain/digest.ts`(순수함수 — `isRead`/`pickResends`/`newSlotCount`/TTL). 버튼 `v1|read|<id>` → status `read`, 가중치·관심사 무변동.
>   `markArticleFeedbackOnce`가 모든 액션에서 `readAt`을 찍는다. deliver: 마지막 전송(`lastSentAt`, 없으면 `deliveredAt`) 후 `RESEND_AFTER_DAYS`=3일 지난 안 읽은 글 중
>   가장 오래 기다린 `RESEND_PER_DIGEST`=1건을 새 글 뒤에 `🔁 읽음 표시가 없어 다시 보내요`로 붙이고 새 글 자리를 1 줄인다(새 글 최소 1건).
>   `markDelivered`가 TTL을 **전송 시점 + `DELIVERED_TTL_DAYS`=90일**로 다시 잡고 `lastSentAt`·`sendCount` 갱신(`deliveredAt`은 첫 전달 유지, 지워진 글은 되살리지 않음).
>   재전송 차례를 기다리는 안 읽은 글은 TTL이 7일 안에 끝나면 deliver가 연장한다. curate·deliver 모두 **최근 수집순**(`listArticlesByStatus(..., newestFirst=true)`).
>   deliver 로그에 글 ID를 남긴다(이번 진단 때 어떤 글이 나갔는지 알 수 없었음).
> - 알아둘 점: 최신순으로 바꾸면서 **쌓여 있던 800여 건은 대부분 큐레이션 없이 만료된다**(의도). 배포 전에 전달된 안 읽은 글 7건(11/15~18 전달)은 배포 후 재전송 대상.
>   `sendCount`는 이번 배포 이후 전송부터 센다.
> - 운영(11/20, Mac 세션, 사용자 승인): **내 배포 Sources의 Reddit 9개 `status=muted`**(가중치·좋아요 기록 유지, 되돌리려면 `active`). 9개 모두 수집이 `…/top/.rss?t=day -> 404`로
>   실패 중이었다(원인 미조사). 디자인 stage의 Reddit 2개(r/architecture, r/InteriorDesign)는 건드리지 않음 — 같은 404일 가능성 있음.
> - 검증: `tsc`, 단위테스트 209개(digest 신규), `cdk synth` 성공. 실제 Telegram 발송·버튼은 배포 후 확인 필요.
> - **남은 일**: Prod 배포 후 다음 07:00 다이제스트에서 ① 글이 최근 수집분인지 ② `✅ 읽음` 버튼 동작 ③ 3일 뒤 재전송이 오는지 확인.
>   LinkedIn 연동은 "본 글 링크를 봇에 보내면 요약해 Notion 저장" 방향으로 결정(피드 자동 수집은 공식 API 없음) — 미구현.

> ✍️ **2026-11-13 Writing 교정을 `문장`에 덮어쓰기 — 2026-11-13 배포 완료** (PR #21 → develop af91ddd, Prod PR #22 → 84390d8, Deploy 워크플로 08:04Z 성공, `WritingFn` LastModified 08:04:31Z 확인).
> 사용자 요청: "문장과 교정을 구분하지 말아줘. 오타는 타이핑 실수니 고쳐서 저장해 달라." → `교정` 칸 폐지.
> - `WritingEntry.corrected` 삭제, `WRITING_PROP`에서 `교정` 제거(코드가 읽지도 쓰지도 않음). Bedrock `corrected`가 쓴 것과 다르면(대소문자·문장부호만 달라도)
>   `문장`·`키`를 고친 문장으로 PATCH — `applyWritingEnrichment`(순수함수). 고칠 게 없으면 `문장`은 안 건드린다. `메모`엔 무엇을 고쳤는지만(원문은 안 남김 — 단어장과 같은 원칙).
> - Telegram 정답 스포일러 = `문장` + `💡 메모`. `✏️ 내가 쓴 것:` 줄 삭제. 프롬프트: "고친 문장이 원문을 대체해 저장되니 완전한 문장으로", 빈 문자열은 완전히 같을 때만.
> - **기존 행 마이그레이션 — 2026-11-13 실행 완료(Mac 세션, 사용자 승인)**: `교정`이 채워진 행 26건(전부 오타·문법 수정, 예 "finialized → finalized.", "I'm appreciate → I appreciate your")의
>   `문장`·`키`를 교정 문장으로 바꾸고 `교정`을 비움. 재실행 dry-run 0건, 샘플 행 확인. 다시 돌릴 일은 없지만 명령은:
>   `NOTION_TOKEN=$(aws secretsmanager get-secret-value --secret-id hariesse/notion-token --region ap-northeast-2 --query SecretString --output text) WRITING_DB=205a87eb3c20434b896d33213d051501 npx ts-node scripts/migrate-writing-corrections.ts --apply`
>   (`--apply` 없으면 dry-run). **Notion DB의 `교정` 속성은 2026-11-13 삭제함**(API PATCH `properties.교정=null`, 삭제 전 채워진 행 0건 확인). 코드는 무관.
> - 검증: `tsc`, 단위테스트 186개(Writing 테스트 갱신), `cdk synth` 성공.
> - **남은 일**: 다음 12:00 KST 발송(2026-11-14)에서 스포일러에 "내가 쓴 것" 줄이 없는지 확인.

> ✍️ **2026-11-08 TOEFL Writing 문장 연습 증분 — 2026-11-08 배포 완료** (PR #18 → develop 2ccd544, Prod PR #19 → 32059b2, Deploy 워크플로 06:05Z 성공).
> 배포 확인: `WritingFn` = `HariessePipeline-WritingFnFED0A684-NAwDDFff9EhI`(timeout 10분, 비동기 재시도 0), EventBridge `DailyWritingQuizSchedule` `cron(0 3 * * ? *)` ENABLED,
> FeedbackFn 환경변수 `WRITING_FUNCTION_NAME` 설정됨. 배포된 함수를 `{"enrichOnly":true}`로 호출 → `{"enriched":0}`(70행 모두 채워진 상태) 정상.
> **첫 정기 발송은 2026-11-09 12:00 KST.** 오늘 로컬 강제 실행으로 이미 1회(p70 #1~5) 나갔으므로 내일은 p70 #6부터.
> 목적: 사용자가 TOEFL Writing 교재("한국어 → 영어로 쓰기" 연습)를 풀며 쓴 영어 문장을 모아 두고, 매일 낮에 5문장씩
> **한국어만 보여 주고 영어로 써 보게** 하는 문제를 Telegram으로 보낸다. 영어 정답은 스포일러로 가린다. 버튼·채점은 없다(사용자 요청: 가리기만).
> - **원본 저장소 = Notion DB "TOEFL Writing"** (`205a87eb3c20434b896d33213d051501`, 데이터소스 `c27b9040-…`).
>   사용자의 원래 메모 페이지 "Haries Story / Toefl / Writing"(`40be549ed102801c9151c3633388d771`)의 문장 70개(Power Test 2 p70 ×10, Check-up p82·p92·p102 ×20)를 행으로 옮겼다.
>   처음엔 봉준 개발목록(`38de549e…`) 아래 만들었다 — hariesse Notion 연동이 거기만 접근됐고 사용자의 Toefl 페이지(`40be549ed102806f9a4ed680d0ff9ad4`)는 404였다.
>   **2026-11-08 사용자가 Toefl 페이지에 hariesse를 연결한 뒤 두 DB("TOEFL Vocab"·"TOEFL Writing")를 "Haries Story / Toefl" 아래로 옮김.** DB id는 그대로라 코드·SSM 변경 없음.
>   옮긴 뒤 Lambda 토큰으로 두 DB 조회·query 200 확인. (연결을 끊으면 단어장·Writing 둘 다 멈춘다 — Toefl 페이지의 ⋯ → 연결에 hariesse가 있어야 한다.)
> - 속성: `문장`(title, 사용자가 쓴 그대로) / `한국어`(문제) / `교정`(문법·철자 고친 모범 문장, 없으면 빈칸) / `메모`(왜 고쳤나·핵심 표현) / `출처` / `번호` / `상태`(새로 추가·출제 중·제외) / `출제 횟수` / `마지막 출제` / `키`.
>   사용자는 `문장`만 적으면 된다. `한국어`·`교정`·`메모`는 빈 칸만 채운다(직접 쓴 건 안 덮음). `제외`로 바꾸면 출제에서 빠진다.
> - `WritingFn`(`src/handlers/writing`) + EventBridge **매일 12:00 KST (03:00 UTC)**. ① `한국어`가 빈 행을 Bedrock으로 채움(1회 최대 `WRITING_ENRICH_CAP`=30)
>   ② `pickQuizEntries`: 출제 횟수 적은 순 → 마지막 출제 오래된 순(안 나온 것 먼저) → 추가 순으로 `writing-quiz-size`(SSM, 기본 5)개 → 메시지 1개(넘치면 분할)
>   ③ 보낸 행의 `출제 횟수 +1`·`마지막 출제`·`상태=출제 중`. 같은 KST 날짜엔 1번(Profile `pk='WRITING'`). `/writing` = 지금 바로(정기 기록 안 건드림), `{"enrichOnly":true}` = 채우기만(운영용).
> - 교정 판별 `detectWritingCorrection`: 대소문자·앞뒤 문장부호만 다르면 교정 아님(정답 = 쓴 그대로). 정답 스포일러 = 교정본 + `✏️ 내가 쓴 것: …` + `💡 메모`.
> - 공유 리팩터: `notion-vocab.ts`의 `notionFetch`/`queryDatabase`/속성 파서 export, `dynamo.ts`의 상태 머지 `mergeStateItem`(VOCAB·WRITING 공용).
>   Feedback Lambda 환경변수 `WRITING_FUNCTION_NAME`(없으면 `/writing` 무시). `-c vocab=false`면 WritingFn도 안 만든다(TOEFL = 내 배포 전용).
> - 실행 기록(2026-11-08, Mac, 로컬 핸들러 직접 호출 — 배포 아님): SSM `/hariesse/writing-notion-database-id` 등록.
>   `enrichOnly`로 채움(30행 1분 50초). 교정 예: "could't → couldn't", "finialized → finalized", "I'm appreciate → I appreciate", "errors has → errors have".
>   ⚠️ 처음 구현은 채운 뒤 상태를 '새로 추가'로 둬서 **매 실행마다 같은 30행을 다시 채웠다**(Bedrock 90회 낭비, 값은 빈 칸만 채우므로 안 바뀜) → 채우면 '출제 중'으로 바꾸게 고침.
>   고친 뒤 `enrichOnly` 3회(30+30+5)로 70행 전부 채움(API로 `한국어` 비어 있지 않은 행 70개 확인; 교정이 붙은 행 24개). `{"force":true}` 1회로 Telegram 문제 5건(p70 #1~5) 발송, Notion `출제 횟수=1`·`마지막 출제=2026-11-08`·`상태=출제 중` 갱신 확인.
>   내일 12:00 정기 발송은 **Prod 배포 전엔 안 온다**(Lambda가 아직 없음).
> - 검증: `tsc`, 단위테스트 184개(신규 21), `cdk synth` 성공(스케줄 cron 4개: 22·11·12·03 UTC).
> - **남은 일**: 2026-11-09 12:00 KST 정기 발송이 오는지, 폰에서 `/writing`이 동작하는지 확인. 미머지 PR #12(10/17, 단어장 물음표·한국어 꼬리)는 의도 분류(#15)와 겹쳐 2026-11-23 닫음.

> ✅ **2026-07-20 배포 완료 + E2E 성공.** §4의 배포 절차는 전부 실행됐다.
> 실제 파이프라인 1회 실행으로 Telegram 다이제스트 전송 + Notion 8건 아카이브 확인.
> 배포 중 수정한 것 (아래 §8 함정 메모에도 반영):
> - SSM `/hariesse/telegram-chat-id`: 봇 자신의 ID(8657904581)로 잘못 들어가 있어 403 발생 → 실제 대화방 ID `8500033546`으로 교체.
> - SSM `/hariesse/bedrock-model-id`: 기본값 `apac.claude-sonnet-4`가 Legacy 접근 거부 → `global.anthropic.claude-sonnet-4-5-20250929-v1:0`으로 설정.
> - 주의: `config.ts`가 SSM을 콜드스타트에 캐시하므로, SSM 값 변경 후에는 Lambda 설정을 건드려 콜드스타트를 강제해야 반영된다.
>
> **다음 할 일은 §7 로드맵의 "다음 증분"(Feedback Lambda + Telegram 버튼)이다.**

> ✅ **2026-07-20 Feedback 증분도 배포·E2E 검증 완료.**
> - `HariesseApi` 스택: Feedback Lambda + Function URL. Telegram webhook 등록됨
>   (secret_token = Secrets `hariesse/telegram-webhook-secret`, allowed_updates=callback_query).
> - 다이제스트 항목마다 버튼 4개. 액션 효과는 `src/domain/feedback.ts` 참조
>   (like: 별표+liked+weight+0.1+Profile 태그 누적 / site: weight+0.25 / save: nadeliv 체크 / skip: 스킵+weight-0.1, weight 클램프 [0.1, 3.0]).
> - idempotency: Article에 `${action}FeedbackAt` 마커 + 조건부 update. E2E로 검증됨
>   (401 인증, like 반영, 중복 무시, Notion 상태=별표 전파 확인).
> - **다음 할 일은 Phase 2 개인화** — Sources 가중치를 스코어링에 실제 반영, `isNovel` 하드코딩 교체.

> ✅ **2026-09-06 소스 확장 증분 — 배포 완료 (2026-10-04 확인).**
> `Source.type`으로 **blog / youtube / reddit** 수집을 분기한다 (`src/lib/collectors.ts`).
> - YouTube: 채널 RSS(`feeds/videos.xml?channel_id=UC...`), 본문 = 영상 설명. 페이지 추출은 안 한다(Readability로 안 나옴).
> - Reddit: 서브레딧 RSS(`r/<sub>/top/.rss?t=day`). 링크글은 **외부 원문**을 저장·추출하고
>   댓글 스레드를 `discussionUrl`로 남겨 Telegram에 `💬 토론` 줄로 보여준다. 자기글은 selftext.
> - Telegram 항목 제목에 소스 아이콘(📝/📺/👽), 큐레이션 프롬프트에 소스 특성 힌트 추가.
> - `scripts/add-source.ts` (`npm run add-source`) — 소스 1건 추가 CLI. YouTube `@handle` → 채널 ID 자동 변환,
>   저장 전 피드 생존 확인, `--dry-run` 지원.
> - seed/add-source 모두 `putSourceIfNew` — **재실행해도 기존 소스의 weight를 덮지 않는다.**
> - 실측 검증(로컬): Fireship 15건 / r/programming·r/LocalLLaMA·r/aws·r/solotravel 정상 파싱 / 토스 20건.
> - 배포일은 기록 없음 — 늦어도 9/29부터 Reddit 수집 기록이 있고 `CollectFn` 최종 갱신은 9/30. YouTube 4채널·Reddit 6개 매일 수집 중 (§3-1).

> ✅ **2026-09-30 학습 트랙 증분 — 2026-10-04 배포·E2E 검증 완료.**
> 목적: AI를 잘 쓰기 위한 기본기(cloud / backend / frontend / cicd)를 매일 조금씩. 다이제스트와 별개 메시지.
> - `LearnFn` + EventBridge **매일 20:00 KST (11:00 UTC)**. Bedrock이 레슨 1건을 JSON으로 쓰고
>   (개념 / 왜 중요한가 / 핵심 / 예제 코드 / AI에게 시킬 때 / 10분 실습 / 퀴즈(스포일러)), Telegram 전송 + Notion "학습노트" 페이지 생성.
> - 커리큘럼 `src/domain/curriculum.ts`: Kubernetes·Jenkins·Node.js·Langflow·React 5트랙 × 9레슨 = 45레슨.
>   트랙 라운드로빈 → 각 트랙은 순서대로. 다 돌면 심화 모드로 재순환. 공식 문서 링크 전부 2026-09-30 200 확인.
> - 버튼: `✅ 이해했어요`(완료 기록, 진도 표시에 반영) / `🔁 쉽게 다시`(다음 회차에 그 레슨을 쉬운 버전으로). Feedback Lambda가 `l1|` prefix로 처리.
> - 레슨에 "📎 hariesse가 모아둔 관련 글" 최대 2건 — 수집된 글 중 트랙 키워드 매칭, 점수 50+.
> - seed에 학습 연계 소스 10건 추가 (Kubernetes/CNCF/Jenkins/Node.js/Langflow/React/web.dev 블로그 + r/kubernetes·r/node·r/reactjs),
>   기존 Profile에는 없는 관심사 키만 추가(Kubernetes, Jenkins, CI/CD, Node.js, Langflow, 프론트엔드).
> - 로컬 실측: Bedrock(sonnet-4-5)으로 jk-01 생성 25초, 2.3k자 1메시지. 단위테스트 93개 통과, `cdk synth` 성공.
> - 2026-10-04 배포: `dface73`(다이제스트 2~4건) 위에 rebase 후 Prod ff-merge → `cdk deploy --all` → seed(신규 소스 10건 + 관심사 6개).
>   `LearnFn`(`HariessePipeline-LearnFn82657FAF-EATxOFghnm26`)을 `{"force":true}`로 실행 → k8s-01 Telegram 1메시지 + 관련 글 2건 + Notion 학습노트 생성 확인.
>   진도: `turn=1, next.k8s=1, lastSentDate=2026-10-04` → 당일 20:00 정기 실행은 건너뛰고 다음 날 jk-01부터.

> 🔎 **2026-10-04 운영 점검 (AWS 실측).** 상세는 §3-1.
> - 스택 3개(`HariesseData`/`HariessePipeline`/`HariesseApi`) 정상, 스케줄 2개(07:00·20:00 KST) ENABLED.
> - 소스 23개 중 22개 active (우아한형제들 muted). 매일 2개 실패하던 것 처리함 — 우아한형제들 403은 비활성화, Reddit 429는 재시도 정책 수정.
> - 학습 연계 소스 10건은 10/4 seed 직후라 아직 한 번도 수집 안 됨 → 10/5 07:00 첫 수집.

> 🧭 **2026-10-18 단어장 의도 분류 증분(새 표현 / 수정 / 이어 붙이기) — PR #15 develop 머지(22fc105), Prod PR #16 대기** (브랜치 `claude/fervent-banach-7d1908`, 철자 교정 PR #13을 합쳐 포함 → #13은 닫음).
>   잘못 생성된 Notion 행("아까 문장에 추가로 …")은 사용자 확인 후 휴지통으로 이동(2026-10-18). **Prod 머지 = 배포 → 폰 E2E가 남은 일.**
> 문제: 20:36에 "that also happens to be our Wind & appetizer Special night"를 저장하고 20:40에 "아까 문장에 추가로 which offers a 5 percent discout on all appetizers and select winds"를 보냈더니
> 영문이 한글보다 많아 `isCorrectionRequest`가 false → **한국어 접두어까지 포함한 새 카드**가 생겼다. "앞 문장에 이어 붙여라"는 의도 자체가 코드에 없었다.
> - 의도 3종 `VocabIntent = new | revise | append` (`types.ts`). 분기는 `capture()`:
>   ① 한글 없음 → 지금처럼 바로 저장(답장이면 revise). **Bedrock 호출 수 그대로.** ② 한글 > 영문(`isCorrectionRequest`) → revise 빠른 경로.
>   ③ 그 사이(한글 섞임, 영문이 더 많음) → `classifyVocabMessage`(Bedrock, 마지막 카드의 표현·뜻을 같이 줌) → `{intent, english, instruction}`.
>   분류 실패 시 `fallbackVocabIntent`: `splitKoreanInstruction`으로 양 끝 한국어를 떼고 지시어(추가/이어/붙/뒤에)로 추정 — 어느 쪽이든 한국어가 표현에 섞여 저장되지 않는다.
> - append: 대상 카드(답장 카드 또는 24시간 안 마지막 저장) 표현을 `appendToEntry`로 "기존 + 새 절" 합치고 키·종류 재계산 → `reviseVocab`으로 번역·예문·핵심 표현 다시 씀.
>   표현·키·종류는 코드가 정한다(Bedrock이 철자를 바꾸지 못하게). 복습 상태 유지. 합친 키가 다른 카드와 겹치면 안내만. 카드 머리말 `➕ 이어 붙였어요`.
> - 대상 카드가 없으면 기존 `VOCAB_CORRECTION_TARGET_MISSING` 안내. `/help`에 이어 붙이기 사용법 한 줄 추가.
> - 테스트: 스크린샷 사례를 `test/vocab.test.ts`에 고정(새 카드가 아니라 첫 카드 1장, 표현에 한글 없음, 철자 교정본으로 저장). 단위테스트 163개(신규 12), `tsc`, `cdk synth` 통과.
> - **Notion 데이터 정리(2026-10-18, 세션에서 직접)**: Wind 카드를 이어 붙인 문장(Wine/discount/wines로 교정)으로 고침. 교정·원문 메모 줄은 사용자 결정에 따라 전부 뺌(기존 `철자 확인:` 줄 3건 포함).
>   뜻이 엉뚱했던 "who is organizing the company retreat this year?"(매물 문장 번역이 들어가 있었음) 수정. 오타 제목 5건(handsout/dayh/everiything/requried/이중 공백) 교정.
>   잘못 생성된 "아까 문장에 추가로 …" 행(`3fde549ed1028130a0c5fbd7b1a0d9a1`)은 삭제 권한이 없어 **아직 남아 있음 — Telegram 카드의 🗑 삭제 또는 Notion에서 지울 것.**
> - ⚠️ **왜 철자 교정이 "적용 안 됐나"**: PR #13은 올라갔지만 머지되지 않았고, 그 사이 develop→Prod(#14, 10/18 11:31Z)가 배포됨. 코드가 아니라 머지 단계가 빠진 것.
>   **규칙: 작업이 끝나면 push + develop PR까지 올리고, 미머지 PR이 있으면 먼저 확인한다. 배포는 develop→Prod 머지로만.**
> - 남은 확인(Prod 머지 후 폰에서 E2E): 영어 문장 저장 → "아까 문장에 추가로 …" → `➕ 이어 붙였어요` 카드 1장, Notion 행 1개만. 한국어만 보낸 수정은 전처럼 `✏️ 고쳤어요`.

> 🔤 **2026-10-18 단어장 철자 자동 교정 증분 — PR #15에 포함되어 develop 머지, Prod PR #16 대기** (브랜치 `claude/english-translation-spelling-65d7fe`, PR #13은 중복으로 닫음).
> 문제: "everiything"처럼 오타가 있는 문장을 보내면 모델은 오타를 알아채고 메모에 `철자 확인: everything`이라고 쓰는데, 표현(Notion 제목)은 오타 그대로 저장됐다.
> 원인은 모델이 아니라 코드 — 저장 프롬프트가 교정을 note에만 쓰게 했고 응답 스키마에 고친 표현을 돌려줄 칸이 없었다(핸들러는 항상 `input.text`를 저장). 모델 교체로는 안 고쳐진다.
> - 단어 응답(`VocabEnrichment`)에 `correctedText` 추가. 프롬프트: 오타가 있으면 **철자만** 고친 표현 전체를 넣고(단어 선택·문법·대소문자·문장부호는 그대로), 없으면 빈 문자열. note에 철자 얘기는 쓰지 않는다.
> - `detectSpellingCorrection`(순수함수): correctedText의 dedup 키가 원래와 다르고 **바뀐 단어가 있을 때만** 교정으로 본다(대소문자·문장부호·쉼표만 다르면 사용자가 쓴 그대로). 고친 표현·키·종류 + 카드용 라벨을 돌려준다.
>   **(2026-10-18 변경, 사용자 결정 "참고 줄 필요없어") 원문은 어디에도 남기지 않는다.** 라벨 `✏️ 철자 교정: winds → wines`는 Telegram 카드에만 한 줄 표시(`formatVocabCard` `spelling`), Notion 메모에는 쓰지 않는다.
>   모델이 예전 형식대로 쓴 `철자 확인:` 줄은 `stripSpellingNote`로 뺀다. (처음 구현의 `withSpellingNote`(메모 맨 앞 기록)는 제거.)
> - Telegram 저장: 고친 철자의 키가 **이미 있는 표현이면 새 행 대신 그 카드의 헷갈린 횟수 +1**(한 번 더 조회). 사용자가 `::`로 쓴 뜻은 그대로. 교정이 없으면 동작 변화 없음.
> - Notion 빈 칸 채우기(`enrichPending`)도 똑같이 — 제목을 고친 철자로 바꾼다(메모엔 기록 없음).
> - **수정·이어 붙이기 경로에도 적용(2026-10-18)**: revise 프롬프트가 요청과 무관하게 확실한 오타는 `text`에 철자만 고쳐 넣고(고유명사·구어체·고의적 표기 제외),
>   `spellingOfRevision`이 친 문장과 비교해 교정이면 카드에 라벨. 고친 키가 다른 카드와 겹치면 친 그대로 두고 뜻만 반영. 스크린샷 사례 테스트에 Wind→Wine, discout→discount, winds→wines 저장 반영까지 고정.
> - 검증: `tsc`, 단위테스트 163개, `cdk synth` 성공. **남은 확인(E2E, 배포 후)**: 오타 문장 1건 → 카드 제목이 고쳐지고 카드에 `✏️ 철자 교정` 한 줄(Notion 메모엔 없음), 같은 문장을 바르게 다시 보내면 `이미 있는 표현`으로 집계되는지.

> ✏️ **2026-10-17 단어장 뜻 수정 증분 — 2026-10-17 배포 완료** (PR #9 → develop, PR #10 → Prod 6495cf4, Deploy 워크플로 성공. `VocabFn`·`FeedbackFn` 09:30 KST 갱신 확인).
> 문제: 카드 번역이 어색해서 "고용이 아니라 근무가 시작된다는 뜻이야"라고 보냈더니 그 한국어 문장이 **새 표현으로 저장**됐다.
> - 수정 요청 판별(`isCorrectionRequest`, 순수함수): 한글이 영문자보다 많은 메시지는 새 표현이 아니라 수정 요청. `표현 :: 뜻`·`#태그`는 세지 않는다.
> - 대상 표현: ① 카드(저장·복습 메시지)에 **답장**했으면 그 카드 — Feedback Lambda가 `reply_to_message.reply_markup`의 `t1|` callback에서 page id를 꺼내 `replyToPageId`로 넘긴다.
>   ② 답장이 없으면 **24시간 안에 마지막으로 저장·수정한 표현**(Profile `pk='VOCAB'`의 `lastCapturePageId`/`lastCaptureAt`). 둘 다 없으면 답장으로 보내 달라고 안내.
> - 반영: 현재 카드 + 요청을 Bedrock(`reviseVocab`)에 주고 카드를 다시 쓴다. enrich와 달리 채워진 칸도 덮지만 응답이 비운 칸은 원래 값 유지.
>   표현 자체를 고치면(철자 등) `text`·`키`·`종류`도 같이 바꾸되, 그 키가 이미 다른 행이면 표현은 두고 뜻만 고친다. 복습 상태(박스·다음 복습)는 안 건드림.
> - 답장 카드 `✏️ 고쳤어요` + `🗑 삭제` 버튼. `/help`류 사용법에 수정 방법 추가.
> - `putVocabReviewState` → `updateVocabReviewState`(SET 머지): 복습 발송일과 마지막 저장 표현이 서로를 지우지 않게.
> - 검증: `tsc`, 단위테스트 146개(신규 10), `cdk synth` 성공. **남은 확인(E2E, 폰에서)**: 카드 답장으로 수정 1건 + 답장 없이 한국어 수정 1건 → `✏️ 고쳤어요` 카드 + Notion 행 갱신, 한국어 요청이 새 행으로 안 생기는지.
> - 잘못 저장된 한국어 행("고용이라기 보다는…")은 그 카드의 `🗑 삭제`로 지우면 된다 (코드가 지우지 않음).

> 🆕 **2026-10-11 TOEFL 단어장 증분 — 2026-10-11 배포 완료** (브랜치 `claude/toefl-vocab-tracking-971d54` → `develop` d12e86b, Prod 미반영).
> 목적: TOEFL 공부 중 만난 단어·표현·문장을 Telegram이나 Notion에 적어 두면 뜻을 채워 주고, 간격 반복으로 복습시킨다.
> - **원본 저장소 = Notion DB "TOEFL Vocab"** (`5582e65c809b45e1b420325db9fc9adb`, 부모 페이지 `38de549e…` = hariesse Archive와 같은 위치. 그 페이지 이름이 "My secretary" → "봉준 개발목록"으로 바뀜).
>   DynamoDB에 따로 저장하지 않는다. 양쪽에서 수정되니 동기화 충돌을 피하려고 Notion 하나로 둠. 뷰: 기본 / 📅 복습 순서 / ❗ 자주 헷갈림.
> - 입력 ① Telegram: 봇에 그냥 보내면 됨. 한 줄 = 1건, `표현 :: 내 뜻 #태그`는 선택. ≤4단어이고 문장부호로 끝나지 않으면 '단어', 아니면 '문장'(번역 + 핵심 표현).
>   Feedback Lambda가 **내 채팅(SSM telegram-chat-id)만** 받아서 `VocabFn`을 **비동기 호출**하고 바로 200을 준다(Bedrock 대기로 webhook 재전송이 생기지 않게).
>   같은 표현(키 = 소문자·공백 정규화)을 또 보내면 새 행 대신 `헷갈린 횟수 +1`이고, 외운 표현이면 박스 1로 되살린다.
> - 입력 ② Notion: `표현`만 적으면 됨. 매일 복습 실행 때 `상태`가 비었거나 '새로 추가'인 행의 **빈 칸만** Bedrock으로 채운다(사용자가 적은 뜻·예문은 안 덮음, 1회 최대 20건).
> - 복습: `VocabFn` + EventBridge **매일 21:00 KST (12:00 UTC)**. 차례가 된 표현(밀린 순 → 헷갈린 순) 최대 `vocab-review-size`(기본 10)개.
>   뜻은 스포일러로 가리고 버튼 `[✅ 알아요][❌ 몰라요]`. Leitner 박스 0→5, 간격 1·1·3·7·14·30일, 박스 5에서 ✅ = '외움'.
>   같은 KST 날짜엔 1번만 반영(`마지막 복습`). 누르면 버튼이 사라진다. `/review` = 지금 바로 복습(정기 발송 기록은 안 건드림), 그 밖의 `/명령` = 사용법.
> - callback prefix `t1|k|f|x` + Notion page id(하이픈 제거 32자). 저장 카드의 `🗑 삭제` = Notion 휴지통 이동.
> - `VocabFn` 비동기 재시도 0회 (재시도되면 같은 표현이 '또 헷갈림'으로 집계됨). 정기 발송일은 Profile `pk='VOCAB'`.
> - SSM 이름이 12개가 되어 `getConfig()`를 10개씩 나눠 조회하도록 고쳤다. `fix/ssm-getparameters-limit`(2e0acab)와 같은 수정이라 합칠 때 충돌나면 한쪽만 남기면 된다.
> - 검증: `tsc`, 단위테스트 136개(신규 31), `cdk synth` 성공.
> - **배포 절차 (2026-10-11 실행함 — 재배포 시 참고)**
>   1. `aws ssm put-parameter --name /hariesse/vocab-notion-database-id --type String --value 5582e65c809b45e1b420325db9fc9adb --region ap-northeast-2`
>   2. `AWS_REGION=ap-northeast-2 npx cdk deploy --all` — 로컬 AWS 설정에 리전이 없어서 안 주면 **us-east-1로 합성된다**.
>      Windows에서 번들링이 `npm.ps1` 실행 정책에 막히면 이 프로세스에만 `PSExecutionPolicyPreference=Bypass`를 준다.
>   3. **setWebhook을 다시 등록**: `allowed_updates=["callback_query","message"]` (지금은 callback_query만 받아서 메시지가 안 온다). URL·secret_token은 기존 그대로.
>   4. Notion hariesse 연동이 새 DB에 접근되는지 확인. 부모 페이지에서 권한이 상속되는데, 안 되면 DB의 ⋯ → 연결에서 추가.
>   5. E2E: 봇에 단어 1개 + 문장 1개 → 카드 답장 + Notion 행 확인 → `/review` → 버튼 → `다음 복습` 갱신 확인.
> - 2026-10-11 실행 기록: 이 Windows PC는 기본 AWS 프로필이 없다 → `AWS_PROFILE=nadeliv`(nadeliv_adm). Git Bash에선 SSM 경로가 Windows 경로로 바뀌니 `MSYS_NO_PATHCONV=1`.
>   `cdk diff` = VocabFn·스케줄·권한 추가 + 기존 함수 코드 해시만 (삭제/교체 없음). Design 스택(`HariesseDesign*`)은 이 브랜치 `bin/app.ts`에 없어서 안 건드림.
>   setWebhook allowed_updates = `["message","callback_query"]`로 변경 확인. VocabFn = `HariessePipeline-VocabFnBDF53B75-B0nLW1kr3Orc`.
>   VocabFn capture 직접 호출(단어 corroborate + 문장 1개) → Notion 2행 + 카드 답장 OK (11초). Notion에 `mitigate`만 넣고 `{"type":"review","force":true}` → 빈 칸 채움 OK.
>   퀴즈 1건 발송 OK. **남은 확인: 실제 폰에서 메시지 보내기(webhook message 경로) + 퀴즈 버튼 누르기(t1 callback).**

> 🚧 **2026-10-14 브랜치·배포 흐름 전환 — 진행 중.** 규칙은 CLAUDE.md "브랜치 / 배포 규칙", 결정 이유는 §2.
> - 추가: `.github/workflows/ci.yml`(PR 검증), `.github/workflows/deploy.yml`(Prod push → `cdk deploy --all` + `deploy:design`),
>   `infra/github-deploy-role.yaml`(OIDC Role `hariesse-github-deploy`, Prod 브랜치 전용, CDK 부트스트랩 Role assume만 허용).
> - `develop` 생성됨 (2026-10-14, Windows) = TOEFL 단어장(d12e86b, 44ef8fa). **배포된 것과 일치 확인** (Mac, 10/14):
>   develop `cdk synth` vs 배포된 CloudFormation 템플릿 — `HariessePipeline` 27개·`HariesseApi` 7개 리소스 동일, 속성 차이는 CDKMetadata뿐
>   (Lambda 코드 해시는 빌드 머신마다 달라 비교 제외). 테스트 136개·tsc·synth 통과.
> - **아직 develop에 없는 것**: `claude/telegram-design-sharing-setup-46f864` (stage 분리 `HariesseDesign*`, 10/10 배포).
>   develop과 코드 충돌 6곳(bin/app.ts, api-stack, pipeline-stack, constants, 문서 2) — 별도 PR로 합친다.
>   **자동배포의 blocker는 아님**: Prod에 stage 코드가 없으면 `deploy:design`이 `--if-present`로 건너뛰고,
>   `cdk deploy --all`은 앱에 없는 스택을 지우지 않으므로 `HariesseDesign*`은 그대로 남는다.
>   SSM GetParameters 분할 fix(2e0acab)는 develop에 같은 수정이 이미 있다 → 충돌 시 develop 쪽 유지.
> - ✅ Role 스택 `HariesseGithubDeploy` 배포 완료 (2026-10-14, Mac). trust = `repo:BongjoonKim/hariesse:ref:refs/heads/Prod`만,
>   IAM 시뮬레이션: cdk 부트스트랩 Role assume = allowed, 그 밖의 Role(nadeliv-frontend-deploy 등) = deny.
> - 남은 순서: ① 이 브랜치(`chore/branch-flow-ci`) → develop PR → ② (Role 완료) → ③ develop → Prod 머지로 첫 자동배포 → VocabFn·다이제스트·학습 레슨 동작 확인
>   → ④ 디자인 브랜치를 develop 기준으로 충돌 해결해 PR.
> - ✅ 2026-10-14 첫 자동배포 성공 (PR #5 develop→Prod, PR #6 이 브랜치 — #6은 실수로 Prod에 바로 머지됨, develop은 이후 ff로 맞춤).
>   Deploy 약 3분, `Hariesse*` 3스택 UPDATE_COMPLETE, VocabFn 유지, 스케줄 3개 ENABLED. `HariesseDesign*`은 미변경.
> - ④ 2026-10-16 디자인 브랜치 → `feat/merge-design-stage`(develop 기준) 충돌 해결. `-c vocab=false` 추가(단어장은 내 배포 전용).
>   검증: 테스트 137·tsc·synth(양 stage) 통과. 배포된 7스택과 비교 — 리소스 추가/삭제 0, `cdk diff`(change set) = Lambda 코드 해시 +
>   Outputs 추가(Collect/Curate/Deliver/FeedbackFunctionName, SecretsPrefix)뿐, 교체 없음. `HariesseDesignPipeline`(16개)에 VocabFn 안 생김.
> - 권장: GitHub에서 Prod 브랜치 보호(PR 필수) — 실수로 Prod에 직접 push해 배포되는 것 방지.
> - CI의 리전: `bin/app.ts`가 `CDK_DEFAULT_REGION ?? 'ap-northeast-2'`이고 deploy 잡은 `aws-region: ap-northeast-2`를 준다
>   → 위 단어장 메모의 "리전 없으면 us-east-1로 합성" 문제는 CI에서 생기지 않는다.

> 🆕 **2026-10-04 stage 분리 + 디자인 배포 + 운영 전용 IAM — 2026-10-10 로컬 배포됨, 2026-10-16 develop에 합침 (`feat/merge-design-stage`).**
> 목적: 여자친구에게 **디자인 다이제스트**를 Telegram으로. AWS 관리와 배포는 내가, 설정·소스 운영은 여자친구 PC의 Claude Code가(운영 전용 IAM 사용자).
> - `bin/app.ts` 컨텍스트 `stage`: 없으면 기존 이름 그대로(내 배포, 테이블 재생성 없음), `design`이면 `HariesseDesign*` / `/hariesse-design/*` / `hariesse-design/*`.
>   `constants.ts`의 `configPrefix()`/`stackPrefix()`가 유일한 이름 규칙. Lambda 환경변수 `HARIESSE_STAGE`.
> - `-c learning=false`: LearnFn + 20:00 스케줄 생략(디자인 배포는 개발 커리큘럼이 맞지 않아 끔). `-c operator=true`: `OperatorStack`.
> - `OperatorStack`(`lib/stacks/operator-stack.ts`): IAM 사용자 `hariesse-design-operator` + 관리형 정책. 범위 = 그 stage의 SSM/Secrets 접두어, 함수 5개(호출·설정변경·로그), 상태머신, 테이블 3개 R/W, 스택 Outputs 조회, Bedrock 목록 조회. **배포 권한 없음**(`-c operatorDeploy=true`로 켤 수 있으나 bootstrap 실행 역할이 관리자라 사실상 계정 전체 배포권 → 기본 끔).
>   액세스 키는 CDK로 만들지 않는다(시크릿이 CFN에 남음). 배포 후 `aws iam create-access-key --user-name hariesse-design-operator`로 직접 발급해 전달.
> - 카테고리 `design` 추가(telegram/notion 라벨 '디자인', add-source 허용). 큐레이션 프롬프트에 SSM `user-persona` 추가(없으면 생략, 내 배포는 영향 없음).
> - `scripts/seed.ts` `SEED_SET=design`: 디자인 소스 22건(블로그 10 / YouTube 8 / Reddit 4, 2026-10-04 피드 생존 확인) + 디자인 Profile. `npm run seed:design`.
> - 운영자용 문서 `docs/OPERATOR.md` — 여자친구 PC의 Claude가 이것만 보고 봇 생성 → Secrets/SSM 입력 → webhook → seed → 수동 실행까지 하도록 썼다. Notion은 선택.
> - 검증: `tsc`, 단위테스트 97개 통과, `cdk synth` 양쪽 성공. `cdk diff`(내 스택) = Lambda 코드 해시 + Outputs 추가만, IAM/환경변수 변화 없음.
> - 2026-10-16 합칠 때 추가: `-c vocab=false` (단어장은 내 배포 전용 — 디자인 stage엔 VocabFn·21:00 스케줄 없음). `deploy:design` 스크립트에 포함.
> - **배포 명령**: ~~로컬 `npm run deploy:design`~~ → 이제 Prod 머지 시 CI가 실행. 이후 → 운영자 액세스 키 발급 → 여자친구 PC로 전달 → `docs/OPERATOR.md` §3.
>   내 스택도 코드가 바뀌었으니(persona 지원, Outputs) 다음 `npx cdk deploy --all`에서 같이 올라간다. 급하지 않음.
> - ⚠️ **bdb793c를 Prod에 머지할 때 `2e0acab`(SSM GetParameters 10개씩 나눠 조회, PR #2)도 반드시 같이 넣을 것.** 빠지면 `user-persona`로 SSM 이름이 11개가 되어 모든 Lambda의 `getConfig()`가 ValidationException으로 죽는다(design은 10/4~10/10 7회 연속 실패).

---

## 1. 프로젝트가 뭔가

개인용 서버리스 **콘텐츠 큐레이션 에이전트 `hariesse`**.
매일 인터넷에서 (1) 여행 블로그 글, (2) 개발·AI·클라우드 지식 글을 자동 수집·요약·큐레이션해서
**Telegram으로 다이제스트 푸시** + **Notion DB에 영구 아카이브**한다.

핵심 가치:
- 여행 콘텐츠 → 블로그(nadeliv.com) **글감 수집**
- 개발/AI 콘텐츠 → "개발자와 대화하며 새 지식 얻던 경험"의 AI 대체
- **좋아요 피드백으로 점점 개인화되는 학습 루프**가 이 시스템의 정체성

---

## 2. 확정된 결정 (그리고 이유)

| 결정 | 내용 | 이유 |
|---|---|---|
| 이름 | **hariesse** (원래 "My Secretary") | 사용자 요청. 코드·SSM·Secrets·Notion DB명 전부 반영 완료 |
| 알림 채널 | **Telegram** (Slack 아님) | Slack도 검토했으나, 1인용 MVP엔 봇·버튼·webhook 설정이 압도적으로 간단. Slack의 이점은 "하루 종일 거기 있다"뿐인데 결정적이지 않다고 판단 |
| IaC | **AWS CDK (TypeScript)** | 스펙 기본값 |
| 리전 | **ap-northeast-2 (서울)** | 전 리소스 동일 리전 |
| Bedrock 모델 | 기본 `apac.anthropic.claude-sonnet-4-20250514-v1:0` | 서울 ACTIVE 확인됨. SSM으로 교체 가능 |
| 빌드 방식 | **워킹 스켈레톤 먼저** | 스펙의 "단계적 빌드" 원칙. 한 줄기를 끝까지 동작시킨 뒤 확장 |
| 브랜치·배포 | **작업 브랜치 → develop PR → Prod 머지 시 GitHub Actions 자동배포** (2026-10-14). 로컬 `cdk deploy` 금지 | Mac·Windows 두 PC에서 작업하는데 Claude Code 세션·메모리는 PC 간 공유가 안 된다. Windows에서 로컬 배포한 VocabFn(10/11)이 GitHub에 없어 Mac에서 코드를 찾을 수 없었다. 배포 = GitHub Prod로 고정해 "배포된 것 = 리포에 있는 것"을 보장 |
| 관리자 웹 | **보류** (2026-10-04) — 운영은 Claude Code 세션에서 AWS CLI로 | 1인용이라 웹은 인증·유지보수 부담 대비 효용이 낮음. Phase 2에서 가중치 등 시각화할 데이터가 생기면 읽기 전용 대시보드 재검토 |

---

## 3. 최초 배포 전 상태 (2026-07-20 기록 — 이후 배포 완료, 맨 위 상태 블록 참고)

### 완료된 것

**코드** (`/Users/zayeonic/Projects/haries-work/hariesse`)
- `Collection → Curation → Delivery` 파이프라인 전체 구현
- `tsc --noEmit` 통과 / 단위테스트 **15개 전부 통과** / 양쪽 스택 `cdk synth` 성공
- Lambda 번들링 검증 완료 (jsdom을 `nodeModules`로 설치해 esbuild 이슈 회피 — **가장 위험했던 부분**)

**Notion**
- DB **"hariesse Archive"** 생성 완료, 스펙의 10개 속성 전부 반영

**시크릿·설정 — 실제 API 호출로 검증 완료**
| 검증 항목 | 결과 |
|---|---|
| Telegram 봇 | ✅ `@haries_work_bot` |
| chat_id `8657904581` | ✅ 유효 (private) |
| Notion 읽기 | ✅ HTTP 200 |
| Notion **쓰기** | ✅ create + archive 성공 |
| 속성 스키마 매핑 | ✅ `notion.ts`의 10개 속성 전부 통과 |
| Bedrock 서울 모델 | ✅ ACTIVE |

> 검증 중 만든 테스트 row는 archive 처리해서 DB는 깨끗함.

**작업 중 발견·수정한 버그**
- `src/domain/scoring.ts`: 탐험(explore) 슬롯이 `isNovel` 우선순위를 무시하고 점수로 재정렬되던 버그.
  `pickDiverse()`가 **caller의 우선순위 순서를 보존**하도록 수정. 테스트로 회귀 방지됨.

### 안 된 것
- ❌ `cdk bootstrap` / `cdk deploy` — **한 번도 실행 안 함. AWS에 리소스 없음**
- ❌ 시드 데이터 적재
- ❌ 파이프라인 실제 1회 실행

---

## 3-1. 운영 점검 (2026-10-04)

| 항목 | 상태 |
|---|---|
| CollectFn | 최종 갱신 2026-09-30. 9/30~10/3 매일 `collect 완료: 11~14건 신규 (73~91 스캔, 13 소스, 실패 2)` |
| 지속 실패 소스 | 우아한형제들 `techblog.woowahan.com/feed/` → **403** (매일) → muted. r/MachineLearning → **429** (9/30 이후 매일, 마지막 성공 9/29) → 재시도 정책 수정 |
| 미수집 소스 10건 | kubernetes.io, nodejs.org, react.dev, web.dev, cncf.io, jenkins.io, langflow.org, r/kubernetes, r/node, r/reactjs — 10/4 seed, 10/5 첫 수집 예정 |
| LearnFn | 10/4 force 실행 성공 (k8s-01). 트랙 라운드로빈이라 10/5 20:00은 **jk-01** |
| 소스 가중치 | 피드백 반영 중 — 토스 1.45, YouTube 일부 1.1~1.15, r/LocalLLaMA·r/programming 0.5 |

> **실패 소스 처리 (2026-10-04)**
> - 우아한형제들: 로컬(봇 UA 포함)에선 200, Lambda에선 매일 403 → Cloudflare가 AWS IP를 막는 것으로 판단.
>   우회(프록시 등)는 하지 않고 `status=muted`로 비활성화 (`mutedReason`/`mutedAt` 기록, weight 보존). 다시 켜려면 `status=active`.
> - Reddit 429: r/MachineLearning 고유 문제가 아니었다 (9/26~29엔 r/aws가 같은 식으로 실패). 익명 RSS는 요청 1번에
>   `x-ratelimit-remaining: 0`, `x-ratelimit-reset: ~50초`라 30초 백오프 1회로는 부족 → 백오프 `[30s, 60s]` + 서버 대기 헤더 존중(상한 90초).
>   2026-10-07 배포 (`CollectFn`만 변경). 배포 전 10/4~10/6은 Reddit 9개 중 매일 2개(r/aws, r/MachineLearning) 429.
>   로컬 실측: 9개 전부 성공, 단 첫 요청 외엔 거의 매번 429 → ~60초 대기 후 성공이라 **Reddit 구간만 ~8분**.
>   collect 전체 ~10분 예상 (타임아웃 14분). 서브레딧을 더 늘리면 타임아웃 여유부터 확인할 것.
> 상태 확인은 `aws logs filter-log-events --log-group-name /aws/lambda/<CollectFn> --filter-pattern '"collect 완료"'`.

---

## 4. 최초 배포 절차 (2026-07-20 실행 완료 — 재구축 시 참고)

```bash
cd /Users/zayeonic/Projects/haries-work/hariesse

# 1. 부트스트랩 (계정/리전 최초 1회)
npx cdk bootstrap aws://611288736262/ap-northeast-2

# 2. 배포 — DynamoDB 3개, S3, Lambda 3개, Step Functions, EventBridge
npx cdk deploy --all

# 3. 출력된 테이블 이름으로 시드 적재 (소스 3개 + 초기 Profile)
SOURCES_TABLE=<HariesseData 출력값> \
PROFILE_TABLE=<HariesseData 출력값> \
AWS_REGION=ap-northeast-2 npm run seed

# 4. 상태머신 수동 1회 실행
aws stepfunctions start-execution \
  --state-machine-arn <HariessePipeline 출력 StateMachineArn> \
  --region ap-northeast-2
```

**완료 기준**: Telegram에 다이제스트 도착 + Notion DB에 row 생성.
실패 시 CloudWatch Logs에서 `CollectFn` / `CurateFn` / `DeliverFn` 로그 확인.

> 배포는 비용이 발생한다. 개인 사용 수준이면 월 몇 달러 안쪽 (DynamoDB on-demand + Lambda 소액 + Bedrock 호출당). 최대 변수는 Bedrock이고 일일 캡 50회가 걸려 있다.

---

## 5. 주요 식별자 / 경로

| 항목 | 값 |
|---|---|
| 작업 디렉토리 | `/Users/zayeonic/Projects/haries-work/hariesse` |
| AWS 계정 / 리전 | `611288736262` / `ap-northeast-2` (IAM user `nadeliv_adm`) |
| CDK 스택 | `HariesseData`, `HariessePipeline`, `HariesseApi` |
| Notion 부모 페이지 | "봉준 개발목록"(구 "My secretary") `38de549ed10280e6af9be92c7a6bfb3f` |
| Notion DB | "hariesse Archive" `a22cbf53637840dc867d6cd8e7b2614e` / "TOEFL Vocab" `5582e65c809b45e1b420325db9fc9adb` (SSM `/hariesse/vocab-notion-database-id`) |
| Telegram 봇 | `@haries_work_bot`, chat_id `8657904581` |
| Secrets Manager | `hariesse/telegram-bot-token`, `hariesse/notion-token` |
| SSM (설정됨) | `/hariesse/telegram-chat-id`, `/hariesse/notion-database-id` |
| SSM (미설정, 코드 기본값 사용) | `bedrock-model-id`, `bedrock-region`, `exploration-ratio`, `daily-bedrock-cap`, `daily-curate-cap`, `digest-size`(최대 4), `digest-min-size`(최소 2), `digest-min-score`(70) |
| 스케줄 | 다이제스트 매일 **07:00 KST** (= 22:00 UTC) / 학습 레슨 매일 **20:00 KST** (= 11:00 UTC) / TOEFL 복습 매일 **21:00 KST** (= 12:00 UTC) |

시드 소스 23개 (`scripts/seed.ts`) — 기존 13개 + 학습 연계 10개(2026-10-04 추가):
- blog(3): AWS Architecture Blog(cloud), 우아한형제들(dev-ai), 토스(dev-ai)
- youtube(4): Fireship, Two Minute Papers, 노마드 코더(dev-ai), Amazon Web Services(cloud)
- reddit(6): r/programming, r/LocalLLaMA, r/MachineLearning(dev-ai), r/aws, r/devops(cloud), r/solotravel(travel)
- 학습 연계(10): Kubernetes·CNCF·Jenkins(cloud), Node.js·Langflow·React·web.dev(dev-ai) 블로그 + r/kubernetes(cloud)·r/node·r/reactjs(dev-ai)

신규 소스는 weight 0.8로 시작(기존 블로그 1.0보다 낮게) — 피드백으로 올라가게 둔다.

---

## 6. 유지해야 할 설계 원칙

1. **탐험 vs 활용** — 매 다이제스트를 활용 ~70% / 탐험 ~30%로 나눈다 (`EXPLORATION_RATIO`, 기본 0.3).
   좋아요 가중치만 키우면 에코챔버가 된다. **이 분배를 함부로 0으로 만들지 말 것.**
2. **콜드 스타트 부트스트랩** — 초기 관심사 시드: `PQC, 서버리스, LLM, React, 국내여행, 해외여행`.
3. **AI 의견 가미** — 단순 패턴매칭이 아니라 "취향엔 안 맞지만 알 가치가 있는지"까지 판단해 `aiOpinion`에 담는다.
4. **단계적 빌드** — 각 Phase가 독립적으로 가치를 갖게. 중간에 멈춰도 동작해야 한다.
5. **Lambda 15분 제약** — 긴 루프를 단일 Lambda에 넣지 않는다. Step Functions로 쪼갠다.

### 가드레일 (이미 구현됨)
- dedup/idempotency: `articleId = hashUrl(url)`, 조건부 put, Notion은 URL 기준 upsert
- 일일 상한: 신규 글 ≤ `dailyCurateCap`, Bedrock 호출 ≤ `dailyBedrockCap`
- Articles TTL 30일, Lambda `reservedConcurrentExecutions: 2`, DynamoDB on-demand
- 시크릿은 코드/리포에 없음 — Secrets Manager + SSM에서만 읽음

---

## 7. 이후 로드맵

### 다음 증분 (Phase 1 나머지)
- **API 스택 + Telegram webhook + Feedback Lambda**
- 다이제스트에 **인라인 버튼** 부착: `[👍 좋아요] [⭐ 사이트 좋아요] [💾 nadeliv 글감] [⏭ 건너뛰기]`
- 버튼 → Sources 가중치 ±, Profile 시그널, Notion 상태 갱신 (idempotent 처리 필수)

> 현재 스켈레톤은 **버튼 없이 텍스트+링크만** 보낸다. 핸들러가 없는 버튼은 클릭 시 멈춘 것처럼 보여서 일부러 뺐다.

### Phase 2 — 개인화
- Sources 가중치 학습 루프, Profile 패턴 학습, 탐험/활용 슬롯 실제 반영
- `deliver/index.ts`의 `isNovel: false` 하드코딩을 실제 신호(candidate 소스/미노출 도메인)로 교체

### 학습 트랙 후속 아이디어
- 완료/쉽게다시 신호로 트랙별 난이도 자동 조정, 주간 복습 퀴즈
- 트랙 추가(Docker, GitHub Actions, AWS 네트워킹 등) — `curriculum.ts` 끝에 붙이면 됨

### Phase 3 — 발견·고도화
- 신규 사이트 자동 발견(Discovery) + candidate 시범 노출
- `layoutType` 분석, AI 의견 프롬프트 고도화
- arXiv/HackerNews 소스 확장 (YouTube/Reddit은 2026-09-06 완료)
- YouTube 자막 수집 — 설명글만으로는 요약 품질에 한계가 있다

---

## 8. 함정 메모

- **"코드가 없는데 AWS엔 있다"** → 다른 PC에서 로컬 `cdk deploy`만 하고 push를 안 한 것. Claude Code 메모리·세션은 PC 간 공유되지 않는다.
  배포는 Prod 머지(GitHub Actions)로만 할 것. 확인: `aws lambda list-functions`의 LastModified vs `git log origin/Prod`.

- **Notion 403/object_not_found** → 토큰 문제가 아니라 페이지에 integration을 **Connections로 연결 안 한 것**이 1위 원인. (이번엔 연결 완료됨)
- **jsdom 번들링** → esbuild로 직접 번들하면 깨진다. `NodejsFunction`의 `nodeModules`로 설치하는 방식 유지할 것. `package-lock.json`이 있어야 동작.
- **Bedrock 모델 ID** → 서울은 교차리전 추론 프로파일(`apac.*` / `global.*`) 사용. 비용 절감하려면
  `global.anthropic.claude-haiku-4-5-20251001-v1:0`, 품질 우선이면 `global.anthropic.claude-sonnet-4-5-20250929-v1:0`로 SSM 덮어쓰기.
- **macOS 셸** → `head -n -1` 같은 GNU 전용 옵션 안 먹는다.
- **Reddit 레이트리밋** → 익명 요청은 금방 429가 나고 한 번 걸리면 수십 초 안 풀린다.
  `collectors.ts`의 `REDDIT_POLICY`(호출 간격 20초 + 백오프 30s·60s, `x-ratelimit-reset` 헤더 존중)를 줄이지 말 것.
  그래도 일부 서브레딧이 실패할 수 있는데, collect는 실패 소스를 건너뛰고 계속 간다
  (`failedSources` 카운트로 로그에 남음). `.json` 엔드포인트는 UA를 붙여도 403이라 안 쓴다.
- **YouTube 채널 ID** → `@handle`은 바뀔 수 있어 채널 ID(`UC...`)로 저장한다.
  핸들→ID 변환은 네트워크가 필요해서 런타임(Lambda)이 아니라 `scripts/add-source.ts`에서만 한다.
- **소스 재시드** → `putSourceIfNew`라 기존 소스는 그대로 둔다. 소스 설정을 **바꾸고 싶으면**
  덮어쓰기가 아니라 콘솔/CLI로 해당 항목만 수정할 것 (weight 초기화 사고 방지).
