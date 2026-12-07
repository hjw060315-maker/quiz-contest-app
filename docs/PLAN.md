# 구현 계획: 공정한 온라인 퀴즈 대회 웹 앱

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 공고의 규칙을 서버와 DB에서 지키는 퀴즈 대회 웹 앱을 만들어 Vercel에 배포한다.

**Architecture:** Next.js 서버가 모든 DB 접근을 맡는다(A 방식). 서버는 `pg`로 Supabase Postgres에 접속하고, 요청마다 Supabase Auth 세션으로 사용자를 확인한 뒤 규칙을 검사한다. `qz_` 테이블은 RLS를 켜고 권한을 회수해 브라우저의 직접 요청을 막고, 핵심 규칙은 DB 트리거로 한 번 더 막는다.

**Tech Stack:** Next.js 16 (App Router), TypeScript, React 19, `pg`, `@supabase/ssr`, `@supabase/supabase-js`, `zod`, `vitest`, 오픈라우터, Vercel

**Spec:** `docs/PRD.md`, `docs/DESIGN.md` (둘 다 읽고 시작한다)

## Global Constraints

- 표지 이름은 `src/lib/testids.ts`의 상수만 쓴다. 값은 공고 2.6절과 철자까지 같다 (DESIGN 5.3절 표, 45개 + `question-unapprove`).
- 테이블과 열 이름은 DESIGN 3.1절 그대로. 공고 2.7.3항의 이름은 절대 바꾸지 않는다.
- 키(`DATABASE_URL`, `OPENROUTER_API_KEY`, `SUPABASE_SECRET_KEY`)를 읽는 파일은 첫 줄에 `import "server-only";`. `NEXT_PUBLIC_` 접두사 금지.
- 판단에 쓰는 "지금"은 SQL `now()`. 브라우저가 보낸 시각, 사용자 번호, 역할, 점수는 쓰지 않는다.
- 제한 시간 `300`초, 정답 공개 = `ends_at + 300초`, 대회 길이 `6분 이상 24시간 이하`, 승인 문항 `5개 이상 20개 이하`.
- `result` 글은 「제출」, 「지각」, 「막힘」, 「실패」 가운데 하나로 시작한다 (그 밖의 성공은 「저장」, 「승인」 등).
- 화면에 보이는 시각은 `Asia/Seoul`, 형식 `YYYY-MM-DD HH:mm`.
- 모든 문서와 화면 글은 한국어.
- 커밋은 작업마다. rebase, amend, force push 금지.

## Review Focus

1. **제출 단추를 두 번 누름 / 동시에 두 번 제출** → 두 번째는 「막힘: 이미 제출한 응시입니다」, 점수와 답안은 첫 제출 그대로. (Task 8 시험 `submit twice`)
2. **응시에 없는 문항 번호나 선택 0·5를 섞어 보냄** → 「막힘」, 아무것도 저장되지 않음. (Task 8 시험 `foreign question / bad choice`)
3. **4분 59초에 새로 고침한 뒤 5분 15초에 제출** → 새로 고침과 상관없이 `started_at` 기준으로 지각. (Task 8 시험 `late after reload`)
4. **점수와 시간이 같은 두 사람** → 순위 1, 1, 3. (Task 9 시험 `ties`)
5. **근거 문장의 줄바꿈·공백이 자료와 다름** → 승인됨. **글자 하나가 다름** → 막힘. (Task 2 시험 `whitespace`, `one char`)

---

## 파일 지도

```
src/lib/testids.ts      표지 이름 상수                         (Task 1)
src/lib/site.ts         SUBMITTER, buildSha()                   (Task 1)
src/lib/result.ts       ActionResult와 문구 도우미              (Task 2)
src/lib/time.ts         시각 읽기·표시·검사                     (Task 2)
src/lib/approval.ts     승인 조건 검사                          (Task 2)
src/lib/shuffle.ts      섞기                                    (Task 2)
db/schema.sql           테이블, 제약, 트리거, RLS, 권한          (Task 3)
src/server/db.ts        pg 풀, withTx                           (Task 4)
src/server/supabase.ts  @supabase/ssr 서버 클라이언트           (Task 4)
src/server/session.ts   getViewer                               (Task 4)
src/middleware.ts       세션 갱신, /onboarding 보내기           (Task 4)
src/server/profiles.ts  역할 정하기                             (Task 5)
src/server/contests.ts  대회 개최, 목록, 대회 정보              (Task 6)
src/server/questions.ts 자료, 문항, 승인                        (Task 7)
src/server/ai.ts        오픈라우터 호출, AI 초안               (Task 7b)
src/server/attempts.ts  응시 시작, 이탈 기록, 제출              (Task 8)
src/server/results.ts   내 답안, 순위표, 응시 목록              (Task 9)
src/app/**              화면과 서버 동작 (각 Task에서)
scripts/create-grading-accounts.ts                              (Task 5)
tests/unit/*.test.ts    순수 함수 시험 (DB 없음)
tests/db/*.test.ts      실제 DB 시험 (트랜잭션 후 ROLLBACK)
tests/db/fixtures.ts    시험용 사용자·대회·문항 만들기          (Task 3)
```

### 서버 함수의 공통 모양

`src/server/*`의 쓰기 함수는 모두 아래 모양이다. 화면의 서버 동작(`"use server"`)은 `getViewer()` → `withTx(db => fn(db, viewer, …))` → 반환값을 `result`에 그리기만 한다. 그래서 규칙은 전부 `src/server/*`에 있고, DB 시험으로 바로 부를 수 있다.

```ts
type Db = { query: PoolClient["query"] };
type Viewer = { userId: string; role: "setter" | "player" | null; displayName: string | null };
type ActionResult = { ok: boolean; message: string };   // message가 result에 그대로 보임
```

### DB 시험 방법

- `tests/db/*`는 `.env.local`의 `DATABASE_URL`로 실제 Supabase DB에 접속한다.
- 시험마다 `BEGIN` → 준비 → 검사 → `ROLLBACK`. DB에 아무것도 남지 않는다.
- 시각 조작: 대회를 미래 시작으로 만들고 문항을 넣은 뒤 `UPDATE qz_contests SET starts_at = now() - interval '1 minute'`로 시작시킨다 (트리거는 바꾸기 **전** 값이 미래면 허용). 지각은 미제출 응시의 `started_at`을 과거로 옮겨 만든다.
- 실행: `npm run test:db` (DATABASE_URL 없으면 건너뜀), `npm run test:unit`.

---

### Task 0: 준비물 확인 (사용자와 함께)

**목적:** 코드를 짜기 전에 외부 준비를 끝낸다. 코드 변경 없음.

- [ ] **Step 1:** Supabase 프로젝트를 정한다 (새 프로젝트 또는 기존 프로젝트). 리전은 서울(`ap-northeast-2`) 권장.
- [ ] **Step 2:** 사용자가 `.env.local`을 직접 만든다. 변수 이름은 `.env.example`(Task 1)과 같다. Claude는 값을 읽지 않는다.
- [ ] **Step 3:** 사용자에게 `submitter` 글(학번 끝 4자리와 이름)을 받는다.
- [ ] **Step 4:** Vercel 프로젝트가 이 저장소(`main`)와 연결되어 있는지 Vercel 화면에서 확인한다.

---

### Task 1: Next.js 뼈대, 표지 상수, 화면 아래 표시, 첫 배포

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.mts`, `.env.example`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`, `src/lib/testids.ts`, `src/lib/site.ts`
- Test: `tests/unit/testids.test.ts`, `tests/unit/site.test.ts`

**Interfaces:**
- Produces: `TID` (표지 상수 객체, 예: `TID.loginEmail === "login-email"`, `TID.questionChoice(n: 1|2|3|4)`), `SUBMITTER: string`, `buildSha(env?: string): string`

- [ ] **Step 1:** 빈 임시 폴더에 `npx create-next-app@latest` (TypeScript, App Router, `src/`, ESLint, Tailwind 없음)로 만든 뒤 파일을 이 저장소로 옮긴다 (`docs/`, `CLAUDE.md`, `README.md`는 덮어쓰지 않음). `npm i pg @supabase/ssr @supabase/supabase-js zod server-only`, `npm i -D vitest @types/pg tsx`.
- [ ] **Step 2:** `package.json` 스크립트: `test:unit` = `vitest run tests/unit`, `test:db` = `vitest run tests/db`, `typecheck` = `tsc --noEmit`.
- [ ] **Step 3:** 실패하는 시험 작성 — `tests/unit/testids.test.ts`: `Object.values(TID)`(함수 제외)와 `TID.questionChoice(1..4)`를 모은 집합이 공고 2.6.11항 `ALL` 45개 + `question-unapprove`와 **정확히 같다** (배열을 시험 파일에 그대로 복사해 비교).
- [ ] **Step 4:** `tests/unit/site.test.ts`: `buildSha("0123456789abcdef")` → `"0123456"`, `buildSha(undefined)` → `"local"`.
- [ ] **Step 5:** `npm run test:unit` → 실패 확인.
- [ ] **Step 6:** `src/lib/testids.ts`, `src/lib/site.ts` 구현. `SUBMITTER`는 Task 0 Step 3에서 받은 글.
- [ ] **Step 7:** `layout.tsx`: 위쪽 머리글(앱 이름 링크), 아래쪽 `<footer>`에 `<span data-testid={TID.buildSha}>{buildSha(process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA)}</span> · <span data-testid={TID.submitter}>{SUBMITTER}</span>`. `page.tsx`는 「대회 목록」 제목만.
- [ ] **Step 8:** `.env.example`에 DESIGN 2.1절 변수 이름만 (값 비움).
- [ ] **Step 9:** `npm run test:unit`, `npm run typecheck`, `npm run build` 모두 통과.
- [ ] **Step 10:** 커밋 `feat: Next.js 뼈대와 표지 상수, 화면 아래 표시`, 푸시.
- [ ] **Step 11:** Vercel 배포 주소의 첫 화면 아래에 커밋 앞 7자리와 제출자가 보이는지 확인 (`build-sha`가 `local`이면 Vercel의 시스템 환경 변수 노출 설정 확인).

---

### Task 2: 순수 규칙 함수 (시각, 승인 조건, 섞기, 결과 문구)

**Files:**
- Create: `src/lib/result.ts`, `src/lib/time.ts`, `src/lib/approval.ts`, `src/lib/shuffle.ts`
- Test: `tests/unit/time.test.ts`, `tests/unit/approval.test.ts`, `tests/unit/shuffle.test.ts`

**Interfaces:**
- Produces:
  - `type ActionResult = { ok: boolean; message: string }`; `done(message: string): ActionResult` (ok true); `blocked(reason: string): ActionResult` → `{ ok:false, message:"막힘: "+reason }`; `failed(reason: string): ActionResult` → `"실패: "+reason`
  - `ATTEMPT_LIMIT_SEC = 300`, `REVEAL_DELAY_SEC = 300`, `MIN_CONTEST_SEC = 360`, `MAX_CONTEST_SEC = 86400`
  - `parseContestTime(raw: string): Date | null`
  - `formatKst(d: Date): string`
  - `checkContestWindow(starts: Date, ends: Date, now: Date): string | null` (막힌 이유 또는 null)
  - `SUPERLATIVES = ["가장","최초","최고","제일","최대","최소"]`
  - `normalizeText(s: string): string`
  - `type QuestionDraft = { body: string; choices: string[]; correct: number; criterion: string; evidence: string; evidenceSource: string }`
  - `checkApproval(q: QuestionDraft, sourceText: string): string | null`
  - `shuffled<T>(items: readonly T[], randInt: (maxExclusive: number) => number): T[]`

- [ ] **Step 1: 시험 작성** `tests/unit/time.test.ts`
  - `parseContestTime("2026-12-15T09:00")?.toISOString()` → `"2026-12-15T00:00:00.000Z"`
  - `parseContestTime("2026-12-15T09:00:00")` → 같은 값
  - `parseContestTime("2026-12-15T09:00:00+09:00")` → 같은 값
  - `parseContestTime("2026-12-15T00:00:00Z")` → 같은 값
  - `parseContestTime("2026/12/15 09:00")`, `""`, `"2026-13-40T99:99"` → `null`
  - `formatKst(new Date("2026-12-15T00:00:00Z"))` → `"2026-12-15 09:00"`
  - `now = 2026-12-15T09:00:30+09:00`일 때 `checkContestWindow`:
    - 시작 `09:00`, 종료 `09:06` → `null` (분 단위 허용, 정확히 6분)
    - 시작 `08:59` → 이유 있음 (과거)
    - 시작 `09:00`, 종료 `09:05:59` → 이유 있음 (6분 미만)
    - 시작 `09:00`, 다음날 `09:00` → `null` (정확히 24시간)
    - 시작 `09:00`, 다음날 `09:01` → 이유 있음
- [ ] **Step 2: 시험 작성** `tests/unit/approval.test.ts` (자료 `S = "서울은 대한민국의 수도이다.\n인구는 약 940만 명이다."`, 기본 문항 `ok`는 모든 조건을 지킴)
  - `ok` → `null`
  - 본문에 「가장」, 판단 기준 `""` → 이유 있음 / 판단 기준 `"2024년 인구 기준"` → `null`
  - 선택지 하나에 「최소」, 판단 기준 공백 `"  "` → 이유 있음
  - 근거 `"인구는 약 940만 명이다."` → `null`
  - `whitespace`: 근거 `"서울은 대한민국의\n수도이다."` → `null`
  - `one char`: 근거 `"서울은 대한민국의 수도다."` → 이유 있음
  - 근거 `""` → 이유 있음 / 출처 `"  "` → 이유 있음 / 출처 `"위키백과 서울 문서"` → `null` (숫자 없어도 통과)
  - 선택지 `["A","B","A","C"]` → 이유 있음 / `["A","B"," ","C"]` → 이유 있음 / `["A","a","B","C"]` → `null` (대소문자 다르면 다른 것)
- [ ] **Step 3: 시험 작성** `tests/unit/shuffle.test.ts`: 결과 길이와 원소 집합이 입력과 같음, 입력 배열은 바뀌지 않음, `randInt`를 고정값으로 주면 결과가 정해짐 (피셔-예이츠: `for i = n-1..1: j = randInt(i+1); swap(i, j)`), `randInt = () => 0`일 때 `[1,2,3,4]` → `[2,3,4,1]`.
- [ ] **Step 4:** `npm run test:unit` → 실패 확인.
- [ ] **Step 5:** 구현. `normalizeText` = NFC 정규화 + `/\s+/g` → `" "` + trim. `checkApproval`은 DESIGN 6.1절 순서대로 첫 번째로 걸린 이유를 돌려준다.
- [ ] **Step 6:** `npm run test:unit` 통과, 커밋 `feat: 시각·승인 조건·섞기 규칙 함수`.

---

### Task 3: DB 스키마와 DB 안전장치

**Files:**
- Create: `db/schema.sql`, `tests/db/fixtures.ts`, `tests/db/schema.test.ts`, `tests/db/setup.ts`

**Interfaces:**
- Produces: DESIGN 3.1절 테이블 6개, 3.3절 안전장치. 시험 도우미:
  - `withRollback(fn: (db: PoolClient) => Promise<void>): Promise<void>`
  - `makeUser(db, role: "setter"|"player"|null, name?: string): Promise<string>` (`auth.users`에 id·email만 넣고, role이 있으면 `qz_profiles`도)
  - `makeContest(db, setterId, opts?: { startsInSec?: number; lengthSec?: number; source?: string }): Promise<string>` (기본: 60초 뒤 시작, 길이 600초)
  - `addQuestions(db, contestId, n: number, approved = true): Promise<string[]>` (정답은 모두 1번)
  - `startContestNow(db, contestId): Promise<void>` (시작 시각을 1분 전으로)

- [ ] **Step 1: 시험 작성** `tests/db/schema.test.ts` (모두 `withRollback` 안)
  - 역할 UPDATE → 오류
  - 대회 길이 5분 INSERT → 오류
  - 같은 대회·같은 응시자 응시 두 번 INSERT → 오류
  - `correct_choice = 5`, `choices` 3개 → 오류
  - 시작한 대회에 문항 INSERT / 문항 UPDATE / DELETE / `approved` 변경 → 모두 오류
  - 시작한 대회의 `starts_at` UPDATE → 오류
  - 시작 전 대회는 문항 INSERT·UPDATE 성공
  - 제출한 응시의 `score` UPDATE, 그 응시의 `qz_responses` INSERT → 오류
  - `SET LOCAL ROLE anon; SELECT * FROM qz_questions` → 권한 오류 (`authenticated`도 같음, 테이블 6개 모두)
  - `pg_class.relrowsecurity`가 `qz_` 테이블 6개 모두 `true`
- [ ] **Step 2:** `db/schema.sql` 작성 (DESIGN 3.1절, 3.3절). 트리거 함수 이름은 `qz_` 접두사. 시간 비교는 `now()`.
- [ ] **Step 3:** Supabase MCP의 마이그레이션 적용 또는 SQL 편집기로 `db/schema.sql`을 적용한다. 적용 결과(성공 메시지)를 대화에 남긴다.
- [ ] **Step 4:** `npm run test:db` → 통과. (스키마 적용 전 실행해 실패하는 것도 한 번 보인다.)
- [ ] **Step 5:** Supabase MCP로 RLS 상태와 `anon`/`authenticated` 권한을 조회해 결과를 남긴다 (보고서 3.3절 4번 캡처용).
- [ ] **Step 6:** 커밋 `feat: DB 스키마, 트리거, RLS와 권한 회수`.

---

### Task 4: 서버 기반 (DB 풀, 세션, 미들웨어)

**Files:**
- Create: `src/server/db.ts`, `src/server/supabase.ts`, `src/server/session.ts`, `src/middleware.ts`
- Test: `tests/db/session.test.ts`

**Interfaces:**
- Consumes: Task 3 테이블
- Produces:
  - `getPool(): Pool` (전역 1개, `max: 3`, `ssl: { rejectUnauthorized: false }`)
  - `withTx<T>(fn: (db: PoolClient) => Promise<T>): Promise<T>`
  - `createServerSupabase(): Promise<SupabaseClient>` (`cookies()` 사용)
  - `loadViewer(db: Db, userId: string): Promise<Viewer>` (프로필 없으면 role·displayName null)
  - `getViewer(): Promise<Viewer | null>` (`auth.getUser()`로 확인, 실패하면 null)

- [ ] **Step 1: 시험** `tests/db/session.test.ts`: 프로필 있는 사용자 → `{role:"setter", displayName:"출제자"}`, 프로필 없는 사용자 → `{role:null, displayName:null}`.
- [ ] **Step 2:** 실패 확인 → 구현 → 통과.
- [ ] **Step 3:** `middleware.ts`: `@supabase/ssr` 공식 방식으로 세션 쿠키를 갱신한다. 경로 검사는 하지 않는다 (역할 없는 사용자 보내기는 각 화면의 `requireViewer`가 함, Task 5).
- [ ] **Step 4:** `npm run typecheck`, `npm run build` 통과. 커밋 `feat: DB 풀, 세션 확인, 미들웨어`.

---

### Task 5: 로그인, 로그아웃, 역할 정하기, 채점용 계정

**Files:**
- Create: `src/app/login/page.tsx`, `src/app/login/actions.ts`, `src/app/auth/callback/route.ts`, `src/app/onboarding/page.tsx`, `src/app/onboarding/actions.ts`, `src/app/components/Header.tsx`, `src/app/components/Result.tsx`, `src/server/profiles.ts`, `scripts/create-grading-accounts.ts`
- Modify: `src/app/layout.tsx` (머리글)
- Test: `tests/db/profiles.test.ts`, `tests/unit/redirect.test.ts`

**Interfaces:**
- Consumes: `getViewer`, `withTx`, `blocked`, `done`, `TID`
- Produces:
  - `chooseRole(db, userId: string, input: { role: string; displayName: string }): Promise<ActionResult>`
  - `safeNext(next: string | null): string` (`/`로 시작하고 `//`로 시작하지 않으면 그대로, 아니면 `"/"`)
  - `requireViewer(): Promise<Viewer>` (로그인 안 했으면 `/login`, 역할 없으면 `/onboarding`으로 redirect) — `src/server/session.ts`에 추가
  - `<Result value={ActionResult | null} />` (`data-testid="result"`, `role="status"`)

- [ ] **Step 1: 시험** `tests/db/profiles.test.ts`: 처음 `chooseRole(player, "응시자A")` → ok, 다시 `chooseRole(setter)` → `막힘`, 역할 그대로 player. `role:"admin"` → `막힘`. `displayName` 빈 값·31자 → `막힘`.
- [ ] **Step 2: 시험** `tests/unit/redirect.test.ts`: `safeNext("/contests/1")` → 그대로, `safeNext("//evil.com")`, `safeNext("https://evil.com")`, `safeNext(null)` → `"/"`.
- [ ] **Step 3:** 실패 확인 → `profiles.ts`, `safeNext` 구현 → 통과.
- [ ] **Step 4:** `/login`: DESIGN 8절. 이메일 폼(`login-email`, `login-password`, `login-submit`) + 깃허브 단추(`login-github`, 서버 동작에서 `signInWithOAuth` 후 받은 주소로 redirect). `redirectTo`의 origin은 요청 헤더(`x-forwarded-host`, `x-forwarded-proto`)에서 만든다. 실패하면 `<Result>`에 `막힘: …`.
- [ ] **Step 5:** `/auth/callback`: `exchangeCodeForSession` → 프로필 없으면 `/onboarding`, 있으면 `safeNext(next)`.
- [ ] **Step 6:** `/onboarding`: 역할 라디오(출제자/응시자), 표시 이름 입력, 「한 번 정하면 바꿀 수 없습니다」 안내. 이미 역할이 있으면 `/`로.
- [ ] **Step 7:** 머리글: 로그인 상태면 `표시 이름(출제자|응시자)`와 `logout` 단추(서버 동작 `signOut` → `/`), 아니면 「로그인」 링크.
- [ ] **Step 8:** `scripts/create-grading-accounts.ts` (DESIGN 9절): 비밀번호는 `readline`으로 계정마다 입력 받음, 화면에 표시하지 않음. 실행: `npx tsx --env-file=.env.local scripts/create-grading-accounts.ts`. **사용자가 직접 실행**한다.
- [ ] **Step 9:** 로컬(`npm run dev`)에서 채점용 출제자 계정으로 로그인 → 머리글에 「출제자1(출제자)」, 로그아웃 → 「로그인」 링크. 이 확인을 대화에 남긴다.
- [ ] **Step 10:** 커밋 `feat: 로그인, 역할 선택, 채점용 계정 스크립트`.

---

### Task 6: 대회 개최와 대회 목록

**Files:**
- Create: `src/server/contests.ts`, `src/app/contests/new/page.tsx`, `src/app/contests/new/actions.ts`, `src/app/contests/[id]/page.tsx` (정보 영역만)
- Modify: `src/app/page.tsx`
- Test: `tests/db/contests.test.ts`

**Interfaces:**
- Produces:
  - `createContest(db, viewer, input: { title: string; starts: string; ends: string }): Promise<ActionResult & { contestId?: string }>`
  - `listContests(db): Promise<ContestSummary[]>` — `ContestSummary = { id, title, startsAt: Date, endsAt: Date, status: "before"|"running"|"ended" }`, 시작 시각 늦은 순, **개수 제한 없음**
  - `getContest(db, id: string): Promise<(ContestSummary & { setterId: string; revealAt: Date; sourceText: string }) | null>` (status는 SQL `now()`로 계산)
  - `statusLabel(s): "시작 전"|"진행 중"|"끝남"` (`src/lib/time.ts`에 추가)

- [ ] **Step 1: 시험** `tests/db/contests.test.ts`: player가 만들면 `막힘`, 로그인 안 함(viewer null) → `막힘`, 잘못된 시각 형식 → `막힘`, 정상 → ok + `contestId`, 저장된 `starts_at`이 KST로 읽혔는지(`"2030-01-01T09:00"` → `2030-01-01T00:00:00Z`), 제목 101자 → `막힘`. `listContests`가 55개를 모두 돌려줌.
- [ ] **Step 2:** 실패 확인 → 구현 → 통과. 시각 검사는 `checkContestWindow(starts, ends, now)`에 DB의 `now()`를 넣어 부른다.
- [ ] **Step 3:** `/contests/new`: setter가 아니면 「막힘: 출제자만 대회를 개최할 수 있습니다」만 보임. 폼 표지 `contest-title/starts/ends/save`. 성공하면 대회 화면으로 redirect.
- [ ] **Step 4:** 첫 화면: 대회마다 `contest-link`(이름) · 상태 · 시각. setter에게만 `contest-new` 링크.
- [ ] **Step 5:** 대회 화면 정보 영역: 이름, 상태, 시작·종료·정답 공개 시각. 없는 id → `notFound()`.
- [ ] **Step 6:** 로컬에서 출제자로 개최 → 목록에 나옴 → 대회 화면 시각이 입력과 같음. 커밋 `feat: 대회 개최와 목록`.

---

### Task 7: 자료, 문항 넣기·고치기·삭제, 승인

**Files:**
- Create: `src/server/questions.ts`, `src/app/contests/[id]/SetterPanel.tsx`, `src/app/contests/[id]/setter-actions.ts`, `src/app/contests/[id]/questions/[qid]/edit/page.tsx`
- Test: `tests/db/questions.test.ts`

**Interfaces:**
- Consumes: `checkApproval`, `getContest`
- Produces:
  - `saveSource(db, viewer, contestId, text: string): Promise<ActionResult>`
  - `saveQuestion(db, viewer, contestId, input: QuestionDraft, questionId?: string): Promise<ActionResult>` (고치면 `approved=false`)
  - `deleteQuestion(db, viewer, questionId): Promise<ActionResult>`
  - `approveQuestion(db, viewer, questionId): Promise<ActionResult>`
  - `unapproveQuestion(db, viewer, questionId): Promise<ActionResult>`
  - `listQuestionsForSetter(db, viewer, contestId): Promise<SetterQuestion[] | null>` (그 대회 setter가 아니면 null)
  - `assertSetterBeforeStart(db, viewer, contestId): Promise<string | null>` (막힌 이유)

- [ ] **Step 1: 시험** `tests/db/questions.test.ts`
  - 다른 setter가 문항 저장·승인·삭제 → `막힘`, player → `막힘`
  - 승인 조건 위반 문항 승인 → `막힘`, `approved` 그대로 false
  - 정상 문항 승인 → ok / 승인한 문항 고치기 → `approved=false`
  - 이미 승인한 문항 다시 승인 → `막힘`
  - 시작한 대회에서 저장·고치기·삭제·승인·승인 취소·자료 저장 → 모두 `막힘` (서버 검사에서 막혀야 함, 트리거 오류 메시지가 그대로 나가면 안 됨)
  - `listQuestionsForSetter`를 다른 사용자로 부르면 null
- [ ] **Step 2:** 실패 확인 → 구현 → 통과.
- [ ] **Step 3:** `SetterPanel`(그 대회 setter에게만): 시작 전이면 `source-text`+`source-save`+`ai-draft`(Task 7b에서 연결, 지금은 자리만), 문항 넣기 폼(DESIGN 5.3절 표지), 초안 카드(본문 `<p>`, 선택지, 정답, 기준·근거·출처, `question-approve`, 고치기 링크, 삭제), 승인한 문항 카드(`question-unapprove`, 승인 표지 없음), 「승인 n개 (5~20개 필요)」. 시작 뒤면 문항 읽기만.
- [ ] **Step 4:** 고치기 화면: 같은 표지의 폼, 저장하면 대회 화면으로.
- [ ] **Step 5:** 로컬에서 자료 저장 → 문항 5개 넣기 → 승인, 근거가 자료에 없는 문항 승인 → `막힘` 확인. 커밋 `feat: 자료와 문항, 승인 조건 검사`.

### Task 7b: AI 문항 초안

**Files:**
- Create: `src/server/ai.ts`
- Modify: `src/app/contests/[id]/setter-actions.ts`, `SetterPanel.tsx`
- Test: `tests/unit/ai-parse.test.ts`

**Interfaces:**
- Produces:
  - `parseDrafts(content: string): QuestionDraft[]` (코드 블록 감싸기 허용, `zod`로 검사, 형식이 맞는 것만)
  - `callOpenRouter(messages, opts: { timeoutMs: number }): Promise<string>` (실패 시 `AiError` throw, 1차 → 2차 모델)
  - `createAiDrafts(db, viewer, contestId, sourceText: string): Promise<ActionResult>` (자료 저장 + 초안 INSERT `origin='ai'`, 실패하면 `failed("AI 초안을 만들지 못했습니다. 아래 칸에 손으로 문항을 넣어 주세요.")`)

- [ ] **Step 1: 시험** `ai-parse.test.ts`: 정상 JSON 배열 → 개수 일치, ```` ```json ```` 로 감싼 응답 → 파싱됨, 선택지 3개짜리 항목은 빠짐, JSON 아님 → `[]`.
- [ ] **Step 2:** 실패 확인 → 구현 → 통과. 모델 이름은 구현 때 오픈라우터 무료 모델 목록에서 확인해 `src/server/ai.ts` 상수로 둔다. 전체 제한 40초, 서버 동작 `export const maxDuration = 60`.
- [ ] **Step 3:** 로컬에서 ① 키 있음 → 초안 생김 ② `OPENROUTER_API_KEY`를 일부러 틀린 값으로 바꾼 상태 → `result`가 「실패」로 시작하고 손으로 넣는 칸 안내. 두 결과를 대화에 남긴다.
- [ ] **Step 4:** 커밋 `feat: AI 문항 초안과 실패 처리`.

---

### Task 8: 응시 시작, 응시 화면, 화면 이탈, 제출

**Files:**
- Create: `src/server/attempts.ts`, `src/app/contests/[id]/attempt/page.tsx`, `src/app/contests/[id]/attempt/AttemptForm.tsx` (client), `src/app/contests/[id]/attempt/actions.ts`, `src/app/api/attempts/[id]/leave/route.ts`, `src/app/contests/[id]/PlayerPanel.tsx`
- Test: `tests/db/attempts.test.ts`

**Interfaces:**
- Consumes: `shuffled`, `ATTEMPT_LIMIT_SEC`, fixtures
- Produces:
  - `startAttempt(db, viewer, contestId, randInt = crypto.randomInt): Promise<ActionResult & { attemptId?: string }>`
  - `getMyAttempt(db, viewer, contestId): Promise<{ id, startedAt, submittedAt, deadline: Date, leaveCount } | null>`
  - `getAttemptSheet(db, viewer, contestId): Promise<{ attemptId, deadline: Date, leaveCount, submitted: boolean, questions: { questionId, body, choices: { value: 1|2|3|4; text: string }[] }[] } | null>` (본인 응시만, 정답 번호 없음)
  - `recordLeave(db, viewer, attemptId): Promise<number | null>`
  - `submitAttempt(db, viewer, attemptId, answers: Record<string, number>): Promise<ActionResult>`

- [ ] **Step 1: 시험** `tests/db/attempts.test.ts`
  - 시작 전 대회 / 끝난 대회 → `막힘`; 승인 4개, 21개 → `막힘`; setter → `막힘`; 로그인 안 함 → `막힘`
  - 정상 시작 → ok, `qz_attempt_questions`가 승인 문항 수만큼, 초안 문항은 없음
  - 두 번째 시작 → `막힘`
  - `getAttemptSheet`: 섞인 순서가 저장된 `position` 순서와 같고, 두 번 불러도 같음, 다른 응시자가 부르면 null, 결과 JSON 문자열에 `correct` 글자 없음
  - `recordLeave`: +1씩 증가, 다른 사람 응시 → null, 제출 뒤 → null
  - 제출: 정답 3개 맞힘 → `제출`로 시작, score 3, `is_late=false`
  - `submit twice`: 두 번째 → `막힘`, score 그대로
  - `foreign question / bad choice`: 응시에 없는 question id 또는 choice 5 → `막힘`, `qz_responses` 0행, `submitted_at` NULL
  - `late after reload`: `started_at`을 315초 전으로 옮긴 뒤 제출 → `지각`으로 시작, score 0, `is_late=true`
  - 종료 시각 지난 뒤라도 제한 시간 안이면 → `제출` (대회 종료를 과거로, `started_at`은 60초 전)
  - 다른 사람의 attemptId로 제출 → `막힘`
- [ ] **Step 2:** 실패 확인 → 구현 → 통과. 제출 순서는 DESIGN 6절 표대로 (`FOR UPDATE` → 검사 → `qz_responses` INSERT → `qz_attempts` UPDATE).
- [ ] **Step 3:** `PlayerPanel`(player에게): 응시 없음 + 진행 중 + 승인 5~20 → `start-attempt` 단추 (서버 동작 → 응시 화면으로 redirect). 시작 못 하는 상황이면 단추 대신 이유 글. 미제출 응시 있음 → 「이어 풀기」 링크 (표지 없음).
- [ ] **Step 4:** 응시 화면: 본인 응시 없으면 대회 화면으로. 문항 전체를 한 화면에 (`attempt-question` 안에 `answer-choice` 라벨 4개), 남은 시간(서버 `deadline` 기준, 0이 되어도 문항·제출 단추 유지), 이탈 안내 문구, `submit-answers`, `<Result>`. 제출 뒤에는 결과와 「대회 화면으로」 링크.
- [ ] **Step 5:** `AttemptForm`: DESIGN 6.4절 이탈 감지, 6.5절 `localStorage` 보관.
- [ ] **Step 6:** `/api/attempts/[id]/leave`: POST만, `getViewer` → `recordLeave` → `{ leaveCount }` 또는 403.
- [ ] **Step 7:** 로컬에서 응시자 계정으로 시작 → 새로 고침해도 같은 순서 → 다른 탭 다녀오기 → 횟수 1 증가 → 제출 → `제출: …`. 커밋 `feat: 응시, 화면 이탈 기록, 제출`.

---

### Task 9: 내 답안, 순위표, 출제자 응시 목록

**Files:**
- Create: `src/server/results.ts`, `src/app/contests/[id]/MyAnswers.tsx`, `src/app/contests/[id]/Leaderboard.tsx`, `src/app/contests/[id]/AttemptList.tsx`
- Modify: `src/app/contests/[id]/page.tsx`
- Test: `tests/db/results.test.ts`

**Interfaces:**
- Produces:
  - `getMyAnswers(db, viewer, contestId): Promise<{ score: number; late: boolean; revealed: boolean; rows: { body: string; myChoice: string | null; correctChoice?: string }[] } | null>` (`correctChoice`는 `now() >= ends_at + 300초`일 때만 채움)
  - `getLeaderboard(db, contestId): Promise<{ rank: number; name: string; score: number; elapsed: number }[]>` (DESIGN 6.6절 SQL)
  - `getAttemptList(db, viewer, contestId): Promise<{ name: string; status: "응시 중"|"제출"|"지각"; score: number | null; leaveCount: number }[] | null>` (그 대회 setter만)

- [ ] **Step 1: 시험** `tests/db/results.test.ts`
  - `ties`: 3명 — (3점, 40초), (3점, 40초), (2점, 10초) → rank `[1,1,3]`
  - 같은 점수면 시간 짧은 쪽이 앞
  - 지각·미제출은 순위표에 없음 / 결과에 이메일 키 없음
  - elapsed 소수점 버림: 40.9초 → 40
  - 정답 공개 전 `getMyAnswers` → `correctChoice` 없음, `revealed=false`; `ends_at`을 6분 전으로 옮긴 뒤 → 있음
  - 다른 응시자의 답안은 `getMyAnswers`로 볼 수 없음 (자기 것만 나옴)
  - `getAttemptList`: 그 대회 setter → 목록, 다른 setter·player → null
- [ ] **Step 2:** 실패 확인 → 구현 → 통과.
- [ ] **Step 3:** 대회 화면 조립: `MyAnswers`(`my-answers`, `my-score`, `my-answer-row`, `my-choice`, `correct-choice`; 공개 전에는 행 안에 「정답·오답·맞음·틀림·✓」 글이 없게. 지각이면 「지각 제출(0점)」 안내는 행 **밖**에), `Leaderboard`(외부인도, `leaderboard-row`, `rank`, `name`, `score`, `elapsed` 숫자만), `AttemptList`(제목 「응시 목록」, 행마다 `leave-count`. `score`/`name` 표지는 쓰지 않음).
- [ ] **Step 4:** 로컬에서 로그아웃 상태로 첫 화면 → 대회 → 순위표가 보임. 커밋 `feat: 내 답안, 순위표, 응시 목록`.

---

### Task 10: 배포 설정과 배포 앱 시험

**Files:**
- Modify: 없음 (설정 작업). 필요하면 버그 수정 커밋.

- [ ] **Step 1:** Vercel 환경 변수에 DESIGN 2.1절 값 넣기 (사용자). `SUPABASE_SECRET_KEY`는 넣지 않음.
- [ ] **Step 2:** 깃허브 OAuth 앱 만들기 → Supabase 깃허브 공급자 켜기 → Supabase Site URL·Redirect URL에 배포 주소 (사용자, Claude가 단계 안내). 과정을 캡처 (보고서 3.3절 7번).
- [ ] **Step 3:** Supabase의 「Confirm email」 켜짐 확인.
- [ ] **Step 4:** 사용자가 채점용 계정 스크립트 실행 → 5개 계정 로그인 확인.
- [ ] **Step 5:** 배포 주소에서 Playwright MCP로 채점 흐름 전체를 돈다: 출제자 개최(2분 뒤 시작, 10분) → 자료 → 문항 5개 저장·승인 → 시작 대기 → 응시자1 응시·제출 → `제출` → 내 답안 → 순위표 → 로그아웃 상태 순위표 → 응시자2 시작 후 315초 뒤 제출 → `지각`, 순위표에 없음 → 출제자 응시 목록 `leave-count`. AI 초안 단추 1회.
- [ ] **Step 6:** 화면마다 공고 2.6.11항 표지 점검 코드 실행, 결과 저장.
- [ ] **Step 7:** 깃허브 계정으로 로그인 → 역할 선택 → 앱 사용 화면 캡처 (보고서 3.3절 7번).

---

### Task 11: 허점 점검과 리뷰

**Files:**
- Create: `scripts/attack/*.ts` 또는 `tests/attack/*` (시험 계획에서 정함)

- [ ] **Step 1:** `docs/TEST-PLAN.md`의 허점 시험을 배포 앱에 직접 요청으로 실행한다 (publishable 키로 Supabase REST 직접, 로그인 없이 서버 동작 호출, 다른 사용자 id로 요청 등). **명령과 출력 원문**을 남긴다.
- [ ] **Step 2:** 리뷰어 에이전트(`.claude/agents/`)로 보안 검토 → 지적마다 **직접 실행해 확인**한 뒤 받아들일지 정한다.
- [ ] **Step 3:** 찾은 문제는 **고치기 전에 커밋 상태를 남기고 사용자에게 알린다** (보고서 3.3절 5번 증거). 그다음 고쳐서 커밋.

---

### Task 12: 제출 문서와 마감 정리

**Files:**
- Create: `.claude/agents/security-reviewer.md`, `.claude/agents/rules-reviewer.md`, `.claude/skills/testid-check/SKILL.md`, `.claude/commands/check-rules.md`, `report/`
- Modify: `README.md`, `db/schema.sql`

- [ ] **Step 1:** 서브에이전트 2개(보안 검토, 공고 규칙 대조), 스킬 1개(표지 점검 절차), 커스텀 명령어 1개 이상. (Task 11 전에 만들어 써도 됨)
- [ ] **Step 2:** `README.md`: PRD 8절 체크리스트 항목 모두 (앱 주소, 역할별 쓰는 법, 접근 제한 방식 = 「2가지 방식을 함께 씀」 또는 「강의 7장 방식」 중 실제와 맞는 것, 더한 열과 테이블 목록).
- [ ] **Step 3:** Supabase MCP로 현재 테이블·제약·정책을 SQL로 내보내 `db/schema.sql`을 갱신 (공고 2.7.2항).
- [ ] **Step 4:** 마감 전 DB 상태 확인, `git status` 깨끗한지 확인, `git tag final`, `git push origin main --tags`, 공고 4.1절 4번 방식으로 zip 만들고 `.git/HEAD` 확인.
