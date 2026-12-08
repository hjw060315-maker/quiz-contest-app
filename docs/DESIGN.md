# 설계: 공정한 온라인 퀴즈 대회 웹 앱

- 기준: `docs/PRD.md`, 공고(커밋 `e28b300`의 `docs/기말 과제 공고 261204.pdf`)
- 작성일: 2026-12-07
- 이 문서는 **어떻게 만들지**를 정합니다. 무엇을 지켜야 하는지는 PRD를 따릅니다.

## 1. 전체 구조

```
브라우저 ──(쿠키 세션)──▶ Next.js 서버 (Vercel) ──(pg, DATABASE_URL)──▶ Supabase Postgres
   │                          │                                         qz_ 테이블: RLS 켬, 허용 정책 없음
   │                          └──(fetch, OPENROUTER_API_KEY)──▶ 오픈라우터 (AI 초안)
   └──(publishable 키, 로그인만)──▶ Supabase Auth (깃허브, 이메일·비밀번호)
```

### 1.1 방식 선택 (Approaches)

| 후보 | 내용 | 장단점 | 결과 |
|---|---|---|---|
| **A. 서버가 모든 DB 접근** | 서버 코드가 규칙을 검사하고 DB를 읽고 씀. DB는 브라우저에서 직접 못 엶 | 규칙이 한곳에 모여 확인하기 쉬움. 서버 코드에 실수가 있으면 그대로 뚫림 | **선택** (사용자 결정) |
| B. 서버 + 세밀한 RLS 정책 | A에 더해 RLS 정책으로 이중 방어 | 방어 두 겹. 규칙을 두 곳에 맞춰야 해서 작업량 약 2배, 정책이 꼬이면 정상 기능까지 막힘 | 7일 일정에 무리 |
| C. 브라우저가 DB 직접 + RLS만 | 8장 방식만 | 5분 제한, 정답 공개 시각, 정답 열 숨기기를 RLS만으로 처리하기 어려움 | 제외 |

### 1.2 A 방식 안에서 정한 것 (Claude 결정, 고칠 수 있음)

- **DB 연결: `pg` 라이브러리 + `DATABASE_URL`** (Supabase 연결 풀러, 트랜잭션 모드 6543 포트).
  - 이유: 강의 5장 실습(`Study_05_01`)과 같은 방식이다. 트랜잭션을 쓸 수 있어 "응시 제출" 같은 여러 단계 작업을 한 번에 처리하고, 시각을 DB의 `now()`로 정할 수 있다.
  - `postgres` 역할로 접속하므로 RLS를 거치지 않는다. 그래서 **모든 접근 제어는 서버 코드가 맡는다.**
- **로그인: `@supabase/ssr`** 로 쿠키에 세션을 둔다. 서버는 요청마다 `supabase.auth.getUser()`로 세션을 Supabase에 확인해 사용자 번호를 얻는다. 브라우저가 보낸 사용자 번호나 역할은 쓰지 않는다.
- **secret 키는 앱 실행에 쓰지 않는다.** 채점용 계정을 만드는 로컬 스크립트에서만 쓴다. Vercel에도 넣지 않는다.
- **DB 안전장치(트리거와 제약)를 최소한으로 더한다.** 서버 코드에 실수가 있어도 가장 중요한 규칙은 DB가 한 번 더 막는다 (3.3절).

## 2. 기술 스택

| 영역 | 선택 |
|---|---|
| 프레임워크 | Next.js 16 (App Router), TypeScript, React 19 |
| 서버 동작 | Server Actions (폼 제출), Route Handler (`/auth/callback`, 화면 이탈 기록) |
| DB | Supabase Postgres, `pg` |
| 로그인 | Supabase Auth, `@supabase/ssr`, `@supabase/supabase-js` |
| 입력 검증 | `zod` |
| AI | 오픈라우터 Chat Completions (`fetch`) |
| 단위 시험 | `vitest` |
| 배포 | Vercel (기본 브랜치 `main` → Production) |

### 2.1 환경 변수

| 이름 | 어디에 | 브라우저 공개 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 로컬 `.env.local`, Vercel | 공개 (제출하는 값) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 로컬, Vercel | 공개 (제출하는 값) |
| `DATABASE_URL` | 로컬, Vercel | **비공개** |
| `OPENROUTER_API_KEY` | 로컬, Vercel | **비공개** |
| `SUPABASE_SECRET_KEY` | 로컬만 (계정 스크립트용) | **비공개** |
| `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA` | Vercel이 자동으로 넣음 | 공개 |

- 비공개 값을 읽는 모듈은 맨 위에 `import "server-only"`를 둬서, 브라우저 코드에서 불러오면 빌드가 실패하게 한다.

## 3. DB 설계

공고 2.7.3항의 테이블과 열 이름을 그대로 두고, 필요한 열과 테이블 1개를 **더한다**. 더한 것은 README.md에 적는다.

### 3.1 테이블

```
qz_profiles
  user_id        uuid  PK, auth.users(id) 참조, 삭제 시 함께 삭제
  display_name   text  NOT NULL, 길이 1~30
  role           text  NOT NULL, 'setter' 또는 'player'
  created_at     timestamptz  기본 now()                       ← 더함

qz_contests
  id             uuid  PK, 기본 gen_random_uuid()
  setter_id      uuid  NOT NULL, qz_profiles(user_id) 참조
  title          text  NOT NULL, 길이 1~100
  starts_at      timestamptz NOT NULL
  ends_at        timestamptz NOT NULL
  source_text    text  NOT NULL 기본 ''   대회의 자료            ← 더함
  created_at     timestamptz 기본 now()                         ← 더함
  CHECK (ends_at - starts_at BETWEEN 6분 AND 24시간)

qz_questions
  id               uuid PK
  contest_id       uuid NOT NULL, qz_contests(id) 참조
  body             text NOT NULL, 길이 1~1000
  choices          text[] NOT NULL, 원소 정확히 4개
  correct_choice   smallint NOT NULL, 1~4 (섞기 전 번호)
  approved         boolean NOT NULL 기본 false
  criterion        text NOT NULL 기본 ''   판단 기준            ← 더함
  evidence         text NOT NULL 기본 ''   근거 문장            ← 더함
  evidence_source  text NOT NULL 기본 ''   근거의 출처          ← 더함
  origin           text NOT NULL 'manual' 또는 'ai'             ← 더함
  created_at       timestamptz 기본 now()                       ← 더함

qz_attempts
  id             uuid PK
  contest_id     uuid NOT NULL, qz_contests(id) 참조
  player_id      uuid NOT NULL, qz_profiles(user_id) 참조
  started_at     timestamptz NOT NULL 기본 now()
  submitted_at   timestamptz NULL     (NULL = 미제출)
  score          integer NULL         (제출 때 서버가 넣음)
  is_late        boolean NULL         (제출 때 서버가 넣음)      ← 더함
  leave_count    integer NOT NULL 기본 0, 0 이상                ← 더함
  UNIQUE (contest_id, player_id)      ← 한 대회 1회 응시를 DB가 보장

qz_attempt_questions   (새 테이블: 응시별로 섞인 순서를 저장)     ← 더함
  attempt_id     uuid  qz_attempts(id) 참조
  question_id    uuid  qz_questions(id) 참조
  position       smallint  화면에 보이는 문항 순서 (1부터)
  choice_order   smallint[]  화면에 보이는 선택지 순서, 예: {3,1,4,2}
  PK (attempt_id, question_id), UNIQUE (attempt_id, position)

qz_responses
  attempt_id     uuid  qz_attempts(id) 참조
  question_id    uuid  qz_questions(id) 참조
  choice         smallint NOT NULL, 1~4 (섞기 전 번호)
  PK (attempt_id, question_id)
  (attempt_id, question_id)는 qz_attempt_questions에 있어야 함 (외래 키)
```

- 고르지 않은 문항은 `qz_responses`에 행을 두지 않는다 (= 틀린 것으로 셈).
- 섞인 순서를 응시 시작 때 저장하므로, 새로 고침해도 같은 순서가 나온다.

### 3.2 관계

```
auth.users 1─1 qz_profiles 1─N qz_contests 1─N qz_questions
                    │                │
                    └─1─N qz_attempts N─1┘
                              │
                              ├─1─N qz_attempt_questions N─1 qz_questions
                              └─1─N qz_responses        (→ qz_attempt_questions)
```

### 3.3 DB 안전장치

서버 코드가 1차로 막고, 아래는 서버 코드에 실수가 있을 때를 대비한 2차 방어다.

1. **RLS**: 모든 `qz_` 테이블에 `ENABLE ROW LEVEL SECURITY`. 허용 정책은 만들지 않고, `anon`·`authenticated`를 막는 RESTRICTIVE 거부 정책(`qz_*_deny_client`)만 테이블마다 1개 둔다(2026-12-08 추가, 커밋 79d39a7).
2. **권한 회수**: 모든 `qz_` 테이블에서 `anon`, `authenticated` 역할의 권한을 `REVOKE ALL`로 거둔다.
3. **역할 고정 트리거**: `qz_profiles.role`을 바꾸는 UPDATE를 거부한다.
4. **시작 뒤 잠금 트리거**: 대회 `starts_at <= now()`이면 그 대회의 `qz_questions` INSERT·UPDATE·DELETE와 `qz_contests`의 `title`, `starts_at`, `ends_at` 변경을 거부한다.
5. **제출 뒤 잠금 트리거**: `submitted_at`이 이미 있는 `qz_attempts` 행의 `started_at`, `submitted_at`, `score`, `is_late`, `leave_count` 변경과, 그 응시의 `qz_responses` INSERT·UPDATE·DELETE를 거부한다.
6. 제약: `correct_choice`와 `choice`는 1~4, `choices`는 4개, 대회 길이 6분~24시간, `UNIQUE(contest_id, player_id)`.

## 4. 시각 처리

- 판단에 쓰는 "지금"은 **DB의 `now()`** 다. 응시 시작, 제출, 지각 판정, 정답 공개, 대회 상태를 모두 SQL 안에서 `now()`와 비교한다.
- **입력 시각 읽기** (`contest-starts`, `contest-ends`):
  - `2026-12-15T09:00` 또는 `2026-12-15T09:00:00`처럼 오프셋이 없으면 **한국 시각(+09:00)**으로 읽는다.
  - `2026-12-15T09:00:00+09:00`처럼 오프셋이 있으면 그대로 읽는다.
  - 그 밖의 형식은 거부한다.
  - 화면의 칸은 `<input type="datetime-local">`로 둔다.
- **시작 시각 검사**: 시작 시각이 **지금이 속한 분의 시작(초 버림)보다 이르면** 거부한다.
  - 이유 (Claude 결정): 채점 프로그램이 "지금 시각"을 분 단위로 넣으면 초 차이로 과거가 되어 대회 개최가 막힐 수 있다. 분 단위까지는 허용한다.
- **화면 표시**는 모두 `Asia/Seoul` 시간대로, 예: `2026-12-15 09:00`.
- **정답 공개 시각** = `ends_at + 5분`.
- **제한 시간** = `started_at + 300초`. 응시 화면의 남은 시간 표시는 서버가 보낸 마감 시각으로 계산하되, 판정은 서버가 한다.

## 5. 화면과 `data-testid` 배치

### 5.1 화면 목록

| 주소 | 화면 | 볼 수 있는 사람 |
|---|---|---|
| `/` | 첫 화면: 대회 목록, (출제자) 대회 개최 링크 | 모두 |
| `/login` | 로그인 | 모두 |
| `/auth/callback` | 깃허브 인증 뒤 돌아오는 곳 (화면 없음) | - |
| `/onboarding` | 첫 로그인 뒤 역할과 표시 이름 선택 (1회) | 역할 없는 로그인 사용자 |
| `/contests/new` | 대회 개최 | 출제자 |
| `/contests/[id]` | 대회 화면: 정보, 출제자 관리, 응시 시작, 내 답안, 응시 목록, 순위표 | 모두 (보이는 영역은 사람마다 다름) |
| `/contests/[id]/questions/[qid]/edit` | 문항 고치기 | 그 대회 출제자, 시작 전 |
| `/contests/[id]/attempt` | 응시 화면 | 그 대회 응시자 본인 |

- 모든 화면 위쪽: 앱 이름(첫 화면 링크), 로그인 상태(로그인 링크 또는 `표시 이름(역할)`과 `logout` 단추)
- 모든 화면 아래쪽: `build-sha`, `submitter`
- 역할이 없는 로그인 사용자는 `/onboarding` 말고 다른 화면에 가면 `/onboarding`으로 보낸다.

### 5.2 화면별 대략 모습

**첫 화면 `/`**
```
퀴즈 대회                                  [로그인] 또는 출제자1(출제자) [로그아웃]
[+ 대회 개최]  (출제자만)
─ 대회 목록 (시작 시각 늦은 순, 모두 표시) ─
• 한국사 퀴즈   진행 중  12-15 09:00 ~ 09:30
• 과학 퀴즈     시작 전  12-16 10:00 ~ 10:20
• 상식 퀴즈     끝남     12-10 14:00 ~ 14:10
──────────────────────────────────────────
a1b2c3d · 3017 홍길동
```

**대회 화면 `/contests/[id]`** (보는 사람에 따라 영역이 나타남)
```
한국사 퀴즈    상태: 진행 중
시작 2026-12-15 09:00 · 종료 2026-12-15 09:30 · 정답 공개 09:35

[결과 안내]  ← result

(그 대회 출제자, 시작 전)
  자료: [ 큰 글 칸 ] [자료 저장] [AI 초안 만들기]
  문항 넣기: 본문 / 선택지 1~4 / 정답 [1▼] / 판단 기준 / 근거 문장 / 근거의 출처 [저장]
  초안 목록:   ┌ 카드: 본문 글 · 선택지 · 정답 · 기준·근거·출처 · [승인] [고치기] [삭제] ┐
  승인한 문항: ┌ 카드: 본문 글 … [승인 취소] [고치기] [삭제] ┐     (승인 n개 / 5~20개 필요)

(그 대회 출제자, 시작 뒤)
  문항 목록 (읽기만), 응시 목록: 이름 · 상태 · 점수 · 화면 이탈 횟수

(응시자)
  응시 전, 진행 중, 문항 5~20개: [응시 시작]
  응시 중(미제출):              [이어 풀기]  (start-attempt 표지 없음)
  제출 뒤:                       내 답안 영역

순위표 (모두에게 보임)
  순위 · 이름 · 점수 · 시간(초)
```

**응시 화면 `/contests/[id]/attempt`**
```
한국사 퀴즈 — 남은 시간 03:12
응시 화면을 2번 벗어났습니다. 이 횟수는 출제자에게 보입니다.
1. 문항 본문 ...
   ○ 선택지   ○ 선택지   ○ 선택지   ○ 선택지
2. ...
(문항 전체가 한 화면에)
[답안 제출]
[결과 안내]
```

### 5.3 표지 45개 배치표

공고 2.6.11항 점검 코드의 `ALL` 목록 45개와 순서까지 맞춰 적었다.

| # | 표지 | 화면 | 붙이는 요소와 조건 |
|---|---|---|---|
| 1 | `login-email` | `/login` | 이메일 `<input type="email">` |
| 2 | `login-password` | `/login` | 비밀번호 `<input type="password">` |
| 3 | `login-submit` | `/login` | 이메일 로그인 `<button>` |
| 4 | `login-github` | `/login` | 깃허브 로그인 `<button>` → 깃허브 인증 화면 |
| 5 | `logout` | 모든 화면 위쪽 | 로그인했을 때만 보이는 로그아웃 `<button>` |
| 6 | `contest-title` | `/contests/new` | 대회 이름 `<input>` |
| 7 | `contest-starts` | `/contests/new` | `<input type="datetime-local">` |
| 8 | `contest-ends` | `/contests/new` | `<input type="datetime-local">` |
| 9 | `contest-save` | `/contests/new` | 저장 `<button>` → 성공 시 대회 화면으로 이동 |
| 10 | `contest-new` | `/` | 출제자에게만 보이는 「대회 개최」 링크 |
| 11 | `question-body` | 대회 화면(출제자, 시작 전), 고치기 화면 | 본문 `<textarea>` |
| 12~15 | `question-choice-1`~`question-choice-4` | 같은 곳 | 선택지 `<input>` 4개 |
| 16 | `question-correct` | 같은 곳 | 정답 `<select>` (값 1~4) |
| 17 | `question-save` | 같은 곳 | 문항 저장 `<button>` (초안으로 저장) |
| 18 | `source-text` | 대회 화면(출제자, 시작 전) | 자료 `<textarea>` (저장된 자료로 채워 둠) |
| 19 | `source-save` | 같은 곳 | 자료 저장 `<button>` |
| 20 | `ai-draft` | 같은 곳 | AI 초안 `<button>` (지금 `source-text` 칸의 글로 만들고, 그 글을 자료로도 저장) |
| 21 | `question-criterion` | 문항 넣기 칸 | 판단 기준 `<input>` |
| 22 | `question-evidence` | 문항 넣기 칸 | 근거 문장 `<textarea>` |
| 23 | `question-evidence-source` | 문항 넣기 칸 | 근거의 출처 `<input>` |
| 24 | `question-approve` | 초안 카드 안 | 초안마다 1개 `<button>`. **승인한 문항 카드에는 두지 않음.** 승인 취소 단추는 `question-unapprove` |
| 25 | `contest-link` | `/` 대회 목록 | 대회마다 `<a href="/contests/[id]">` (대회 이름 글자) |
| 26 | `start-attempt` | 대회 화면(응시자) | **새 응시 시작** `<button>`만. 「이어 풀기」 링크에는 붙이지 않음 |
| 27 | `attempt-question` | 응시 화면 | 문항마다 감싸는 요소, 보이는 순서대로 |
| 28 | `answer-choice` | 응시 화면, `attempt-question` 안 | 선택지마다 라디오를 감싼 `<label>` (누르면 선택됨). 문항마다 4개 |
| 29 | `leave-count` | 대회 화면(출제자)의 응시 목록 | 응시마다 화면 이탈 횟수 칸 (숫자만) |
| 30 | `submit-answers` | 응시 화면 | 제출 `<button>` |
| 31 | `result` | 결과를 보이는 모든 화면 | 결과 안내 요소 1개. 글은 「제출」, 「지각」, 「막힘」, 「실패」 중 하나로 시작 |
| 32 | `my-answers` | 대회 화면(제출한 응시자) | 내 답안 영역 |
| 33 | `my-score` | `my-answers` 안 | 내 점수 (숫자만) |
| 34 | `my-answer-row` | `my-answers` 안 | 문항마다 행 1개 (응시 때 보인 순서) |
| 35 | `my-choice` | `my-answer-row` 안 | 내가 고른 선택지 글 (안 골랐으면 「고르지 않음」) |
| 36 | `correct-choice` | `my-answer-row` 안 | 정답 선택지 글. **정답 공개 시각 뒤에만** HTML에 넣음 |
| 37 | `my-answers-link` | - | **두지 않음**: 내 답안이 대회 화면 안에 있으므로 |
| 38 | `leaderboard-row` | 대회 화면 순위표 | 행마다 |
| 39 | `rank` | `leaderboard-row` 안 | 순위 숫자만 |
| 40 | `name` | `leaderboard-row` 안 | `display_name` |
| 41 | `score` | `leaderboard-row` 안 | 점수 숫자만 |
| 42 | `elapsed` | `leaderboard-row` 안 | 풀이 시간 초 숫자만 |
| 43 | `leaderboard-link` | - | **두지 않음**: 순위표가 대회 화면 안에 있으므로 |
| 44 | `build-sha` | 모든 화면 아래쪽 | 커밋 앞 7자리 (로컬에서는 `local`) |
| 45 | `submitter` | 모든 화면 아래쪽 | 「학번 끝 4자리 이름」 (사용자에게 받음) |

- 응시 목록은 **대회 화면 안에** 두므로 「응시 목록」 링크는 따로 두지 않는다. 영역 제목은 「응시 목록」으로 한다.
- 공고에 없는 표지는 `question-unapprove` 하나만 쓴다 (공고 2.6.5항이 허용).

### 5.4 초안 카드 규칙 (공고 2.6.10항)

- 초안 하나 = 카드 하나. 카드 안에 **본문을 글자로** 보이고(`<p>`), 그 카드의 `question-approve`를 둔다.
- 한 카드 안에 다른 초안의 본문을 두지 않는다.
- 본문을 입력 칸 값으로만 두지 않는다. 고치기는 별도 화면에서 한다.

### 5.5 결과 안내(`result`) 문구

| 상황 | 문구 예 |
|---|---|
| 정상 제출 | `제출: 5문항 중 4문항을 맞혔습니다.` |
| 지각 제출 | `지각: 제한 시간(5분)이 지나 0점으로 처리했습니다.` |
| 금지한 동작 | `막힘: 이미 응시한 대회입니다.` / `막힘: 근거 문장이 자료에 없습니다.` 등 |
| AI 실패 | `실패: AI 초안을 만들지 못했습니다. 아래 칸에 손으로 문항을 넣어 주세요.` |
| 그 밖의 성공 | `저장: …`, `승인: …` 등 (「제출」로 시작하지 않게 함) |

- `result`는 서버 동작의 결과를 쿼리 문자열 대신 **서버 동작 반환값**으로 받아 그린다. 주소를 바꿔 「제출」을 꾸며 보이게 할 수 없게 하기 위해서다.

## 6. 서버 동작과 검사 규칙

모든 서버 동작은 아래 순서로 처리한다.

1. 세션으로 사용자 확인 (없으면 「막힘: 로그인이 필요합니다」)
2. DB에서 역할 확인
3. `zod`로 입력 형식 검사
4. 규칙 검사 (아래 표). 시각 비교는 SQL `now()`로
5. 트랜잭션 안에서 쓰기
6. 결과 문구 반환

| 동작 | 누가 | 주요 검사 |
|---|---|---|
| 역할 정하기 | 역할 없는 로그인 사용자 | 이미 프로필이 있으면 막힘 (`INSERT … ON CONFLICT DO NOTHING` 후 행 수 확인) |
| 대회 개최 | setter | 시각 형식, 시작 ≥ 지금(분 단위), 길이 6분~24시간 |
| 자료 저장 | 그 대회 setter | 시작 전 |
| 문항 저장/고치기/삭제 | 그 대회 setter | 시작 전, 선택지 4개, 정답 1~4, 길이 제한. 고치면 `approved = false` |
| 승인 | 그 대회 setter | 시작 전, 초안 상태, **승인 조건 4가지** (6.1절) |
| 승인 취소 | 그 대회 setter | 시작 전 |
| AI 초안 | 그 대회 setter | 시작 전, 자료가 비어 있지 않음 |
| 응시 시작 | player | 시작 ≤ 지금 < 종료, 승인 문항 5~20개, 기존 응시 없음 (UNIQUE로도 보장) |
| 화면 이탈 기록 | 그 응시의 player | 미제출일 때만 `leave_count = leave_count + 1` (값을 받지 않음) |
| 답안 제출 | 그 응시의 player | 미제출 (`SELECT … FOR UPDATE`로 잠금), 문항이 그 응시에 속함, 선택 1~4. 지각 = `now() > started_at + 300초`. 점수는 서버 계산, 지각이면 0. **한 트랜잭션 안에서 `qz_responses`를 먼저 넣고 그다음 `qz_attempts`에 `submitted_at`을 넣는다** (3.3절 5번 트리거가 제출 뒤 답안 쓰기를 막기 때문) |

### 6.1 승인 조건 검사 (`lib/approval.ts`, 순수 함수로 만들어 단위 시험)

1. **최상급**: 본문과 선택지 4개를 이은 글에 「가장」, 「최초」, 「최고」, 「제일」, 「최대」, 「최소」 중 하나라도 있으면 판단 기준이 공백이 아니어야 한다.
   - Claude 결정: 본문뿐 아니라 선택지도 본다. 채점 프로그램은 판단 기준 칸을 늘 채우므로 정상 문항이 막힐 위험은 낮고, 선택지에 최상급을 넣어 검사를 피하는 길은 막힌다.
2. **근거 문장**: 앞뒤 공백을 지운 근거 문장이 비어 있지 않고, 대회 자료 안에 들어 있어야 한다.
   - 비교 전 두 글 모두 유니코드 정규화(NFC)를 하고, 연속한 공백·줄바꿈을 공백 하나로 바꾼다. 그 밖의 글자는 바꾸지 않는다.
3. **근거의 출처**: 앞뒤 공백을 지운 값이 비어 있지 않아야 한다 (PRD 3.3절의 해석대로 숫자는 검사하지 않음).
4. **선택지**: 4개 모두 앞뒤 공백을 지운 값이 비어 있지 않고, 서로 달라야 한다.

검사에 걸리면 승인하지 않고 `막힘: <걸린 조건>`을 보여 준다.

### 6.2 응시 시작 때 섞기

- 승인한 문항을 모두 가져와 `crypto.randomInt`로 피셔-예이츠 섞기를 한다. 선택지 순서도 문항마다 따로 섞는다.
- 결과를 `qz_attempt_questions`에 한 번에 저장한다. 응시 화면은 이 표대로 보여 준다.

### 6.3 정답 숨김

- 응시 화면의 선택지 값은 **섞기 전 번호**이고, 정답 번호는 어디에도 싣지 않는다.
- 대회 화면 데이터는 서버에서 사람별로 골라 만든다. 출제자 본인이 아니면 `correct_choice`를 쿼리에서 아예 가져오지 않는다 (정답 공개 뒤 내 답안의 정답 표시만 예외).
- 응시자에게 문항 본문은 **자기 응시 화면과 자기 답안에서만** 보인다. 외부인과 다른 출제자는 대회 화면에서 문항을 볼 수 없다.

### 6.4 화면 이탈 감지 (응시 화면의 클라이언트 코드)

- `visibilitychange`가 `hidden`이 되거나 `window`의 `blur`가 일어나면, 「벗어난 상태」가 아닐 때만 1번 세고 「벗어난 상태」로 바꾼다. `visible`이나 `focus`가 되면 「벗어난 상태」를 푼다. 탭 전환 때 두 사건이 함께 일어나도 1번만 센다.
- 셀 때 `POST /api/attempts/[id]/leave`를 보낸다 (`navigator.sendBeacon` 우선, 본문 없음). 서버는 +1만 하고 새 횟수를 돌려준다.
- 화면에 「응시 화면을 N번 벗어났습니다. 이 횟수는 출제자에게 보입니다.」를 보여 준다. N은 서버 값이다.

### 6.5 답안 임시 보관

- 응시 중 고른 답은 브라우저 `localStorage`(키: 응시 번호)에 보관해, 새로 고침해도 고른 답이 남게 한다. 서버에는 제출 때 한 번에 보낸다.

### 6.6 순위표 쿼리

```sql
SELECT rank() OVER (ORDER BY a.score DESC, elapsed ASC) AS rank,
       p.display_name AS name, a.score,
       floor(extract(epoch FROM a.submitted_at - a.started_at))::int AS elapsed
FROM qz_attempts a JOIN qz_profiles p ON p.user_id = a.player_id
WHERE a.contest_id = $1 AND a.submitted_at IS NOT NULL AND a.is_late = false
ORDER BY rank, name;
```

- `rank()`는 같은 점수·같은 시간이면 같은 순위를 주고 다음 순위를 건너뛴다 (1, 1, 3).
- 이메일은 어떤 쿼리에서도 가져오지 않는다.

## 7. AI 문항 초안

- 강의 6장 실습(`Study_05_02/src/ai/models.ts`)과 같은 구조: 오픈라우터 엔드포인트, 1차 모델 실패 시 2차 모델, 모델마다 시간 제한.
  - 모델 이름은 구현 때 오픈라우터에서 지금 쓸 수 있는 무료 모델을 확인해 정한다.
  - 전체 시간 제한 약 40초, 서버 동작의 `maxDuration = 60`.
- 프롬프트: 자료 글을 주고, 문항 3개를 JSON 배열로 요청한다. 항목: `body`, `choices[4]`, `correct`(1~4), `criterion`, `evidence`(자료에서 그대로 따온 문장), `evidence_source`.
- 응답은 `zod`로 검사한다. 형식이 맞는 것만 **초안**으로 저장한다 (`origin = 'ai'`). 근거 문장이 자료에 없는 초안도 저장은 하되, 승인 단계에서 막힌다.
- 실패(키 없음, 시간 초과, 오류 응답, 형식 불량, 유효한 문항 0개)면 `실패: …` 문구를 보여 주고 손으로 넣는 칸을 안내한다.

## 8. 로그인 흐름

- **이메일**: `/login`의 폼 → 서버 동작에서 `signInWithPassword` → 성공 시 `/`로, 실패 시 `막힘: 이메일 또는 비밀번호가 틀렸습니다`.
- **깃허브**: `login-github` → `signInWithOAuth({ provider: 'github', redirectTo: <요청한 주소의 origin>/auth/callback })` → 깃허브 인증 → `/auth/callback`에서 코드 교환 → 프로필 없으면 `/onboarding`, 있으면 `/`.
  - `/auth/callback`의 `next` 값은 `/`로 시작하는 앱 안 주소만 받는다 (열린 리디렉션 방지).
  - Supabase 대시보드: 깃허브 공급자 켜기, Site URL과 Redirect URL에 Vercel 배포 주소 넣기.
- **가입 화면은 만들지 않는다.** Supabase의 「Confirm email」은 켜 둔다. 그래서 누가 publishable 키로 직접 가입해도 메일 확인 없이는 로그인할 수 없다. 채점용 계정은 확인된 상태로 만든다.

## 9. 채점용 계정 만들기

- `scripts/create-grading-accounts.ts` (로컬에서만 실행).
  - `SUPABASE_SECRET_KEY`로 `auth.admin.createUser({ email, password, email_confirm: true })`.
  - 비밀번호는 **실행할 때 터미널에서 입력**받는다. 파일, 저장소, 대화에 남기지 않는다.
  - 이어서 `qz_profiles`에 `display_name`, `role`을 넣는다 (PRD 8절 표).
  - 이미 있는 계정은 건너뛴다.
- 실행 뒤 5개 계정으로 실제 로그인해 확인한다.

## 10. 폴더 구조 (안)

```
src/
  app/
    layout.tsx               위쪽 머리글, 아래쪽 build-sha·submitter
    page.tsx                 대회 목록
    login/page.tsx
    onboarding/page.tsx
    auth/callback/route.ts
    contests/new/page.tsx
    contests/[id]/page.tsx
    contests/[id]/attempt/page.tsx
    contests/[id]/questions/[qid]/edit/page.tsx
    api/attempts/[id]/leave/route.ts
  server/                    "server-only": DB, 세션, 서버 동작
    db.ts  session.ts  contests.ts  questions.ts  attempts.ts  leaderboard.ts  ai.ts
  lib/                       브라우저와 서버가 함께 쓰는 순수 함수 (단위 시험 대상)
    time.ts  approval.ts  shuffle.ts  ranking.ts  testids.ts
db/
  schema.sql                 테이블, 제약, 트리거, RLS, 권한 (마감 판에서 MCP로 다시 내보냄)
scripts/
  create-grading-accounts.ts
tests/                       vitest 단위 시험
```

- `lib/testids.ts`에 표지 이름 45개를 상수로 모아, 화면 코드는 이 상수만 쓴다 (철자 실수 방지).

## 11. 시험 방향 (자세한 것은 `docs/TEST-PLAN.md`)

- **단위 시험 (vitest)**: 시각 읽기, 승인 조건, 섞기, 순위 계산, 결과 문구.
- **허점 시험 (직접 요청)**: 로그인 없이, 다른 사용자로, publishable 키로 Supabase에 직접 요청을 보내 막히는지 명령 출력으로 확인한다.
- **배포 앱 시험 (Playwright MCP)**: 채점 흐름 그대로 (대회 개최 → 자료 → 문항 5개 → 승인 → 응시 → 제출 → 내 답안 → 순위표 → 외부인 순위표 → 지각 제출).
- **표지 점검**: 공고 2.6.11항 코드를 화면마다 실행한다.
- **DB 점검 (Supabase MCP)**: RLS와 테이블 권한 확인.

## 12. 남은 일과 위험

| 항목 | 내용 |
|---|---|
| 사용자에게 받을 것 | 학번 끝 4자리와 이름 (`submitter`), 채점용 비밀번호 (스크립트 실행 때 직접 입력) |
| Supabase 프로젝트 | 새로 만들지, 기존 것에 넣을지 (무료는 활성 2개까지) |
| Vercel 연결 | 깃허브 저장소와 연결되어 있는지 첫 배포 때 확인 |
| DB 일시정지 | 무료 프로젝트는 7일 미사용 시 정지. 마감 전후로 상태 확인 |
| 연결 수 | 서버리스에서 `pg` 연결이 쌓이지 않게 풀러 주소와 작은 풀 크기 사용 |
| AI 무료 모델 | 무료 모델은 자주 바뀌거나 느림. 실패 처리가 기본 기능 ⑧의 절반이므로 실패 문구를 반드시 시험 |
