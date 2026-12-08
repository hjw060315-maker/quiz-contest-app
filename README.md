# quiz-contest-app — 공정한 온라인 퀴즈 대회 웹 앱

데이터과학 기말 과제 (공고: `docs/기말 과제 공고 261204.pdf`)

- **앱 주소:** https://quiz-contest-app-navy.vercel.app
- **스택:** Next.js 16 (App Router) + Vercel, Supabase (Auth, Postgres), 오픈라우터 (AI 문항 초안)
- **로그인:** 깃허브 로그인, 채점용 이메일·비밀번호 로그인 (`/login`)

## 쓰는 법

**출제자**
1. 로그인 뒤 처음 한 번 역할을 「출제자」로 정한다 (역할은 바꿀 수 없음). 첫 화면의 「+ 대회 개최」에서 이름, 시작 시각(한국 시각), 종료 시각을 정한다 (길이 6분~24시간).
2. 대회 화면에서 자료를 붙여 넣고 저장한 뒤, 「AI 초안 만들기」를 누르거나 아래 칸에 문항을 손으로 넣는다. 문항은 모두 초안으로 들어간다.
3. 초안 카드의 「승인」으로 문항을 승인한다 (근거 문장이 자료에 있어야 하고, 출처·판단 기준·서로 다른 선택지 4개 필요). 승인 문항이 5~20개여야 응시가 열린다. 시작 시각이 지나면 문항·자료를 바꿀 수 없고, 대회 화면에서 응시 목록(화면 이탈 횟수)을 본다.

**응시자**
1. 로그인 뒤 처음 한 번 역할을 「응시자」로 정한다. 첫 화면 목록에서 진행 중인 대회를 열고 「응시 시작」을 누른다 (대회마다 한 번).
2. 응시 화면에서 5분 안에 답을 고르고 「답안 제출」을 누르면 점수가 바로 나온다. 새로 고침하거나 다시 들어와도 같은 응시를 이어 푼다 (5분이 지나 내면 지각, 0점).
3. 대회 화면에서 내 답안과 점수, 순위표를 본다. 정답은 종료 시각 + 5분 뒤에 보인다.

**외부인 (로그인 안 함)**
1. 첫 화면에서 모든 대회 목록(시작 전, 진행 중, 끝남)을 본다.
2. 대회 이름을 눌러 대회 화면을 열고 시작·종료 시각과 순위표를 본다.
3. 문항, 정답, 답안은 볼 수 없다.

## 접근 제한 방식: 강의 7장 방식

- 모든 DB 읽기·쓰기는 Next.js 서버 코드(Server Component, Server Action, Route Handler)가 서버 환경 변수 `DATABASE_URL`로 한다. 서버는 요청마다 로그인한 사용자와 역할을 DB에서 다시 확인하고, 그 사용자에게 보여도 되는 데이터만 골라 브라우저로 보낸다.
- Supabase는 로그인(Auth)에만 쓴다. 추가 안전장치로 모든 `qz_` 테이블에 RLS를 켜고 허용 정책을 두지 않았고(대신 `anon`·`authenticated`를 막는 RESTRICTIVE 거부 정책을 명시함), `anon`·`authenticated` 역할의 테이블 권한을 모두 회수했다. 그래서 브라우저가 publishable 키로 Supabase에 직접 요청하면 아무것도 읽거나 쓸 수 없다 (`tests/attack/LOG.md` H1~H3).
- 시각 판단(시작·종료·제한 시간·정답 공개)은 모두 DB 시각으로 한다.
- 오픈라우터 키, Supabase secret 키, DB 비밀번호는 서버 환경 변수에만 둔다.

## DB 구조 (공고 2.7.3항 목록에서 바꾼 것)

전체 정의: `db/schema.sql` (Supabase MCP로 운영 DB에서 내보냄). 2.7.3항의 테이블·열 이름은 그대로 두고 아래를 더했다. 옮기거나 나눈 테이블·열은 없다.

**더한 열**

| 테이블 | 더한 열 | 쓰임 |
|---|---|---|
| `qz_profiles` | `created_at` | 만든 시각 |
| `qz_contests` | `source_text` | 대회의 자료 (AI 초안과 근거 문장 검사에 씀, 20000자 이하) |
| `qz_contests` | `created_at` | 만든 시각 |
| `qz_questions` | `criterion` | 판단 기준 (최상급 표현이 있으면 필수) |
| `qz_questions` | `evidence` | 근거 문장 (자료에 그대로 있어야 승인) |
| `qz_questions` | `evidence_source` | 근거의 출처 |
| `qz_questions` | `origin` | `manual`(손으로 넣음) 또는 `ai`(AI 초안) |
| `qz_questions` | `created_at` | 만든 시각 |
| `qz_attempts` | `is_late` | 지각 제출 여부 (제한 시간 5분이 지난 뒤 제출) |
| `qz_attempts` | `leave_count` | 응시 화면을 벗어난 횟수 |

**더한 테이블**

| 테이블 | 열 | 쓰임 |
|---|---|---|
| `qz_attempt_questions` | `attempt_id`, `question_id`, `position`, `choice_order` | 응시마다 배정한 문항과 섞은 문항 순서·선택지 순서. 새로 고침해도 같은 순서를 보이고, 응시에 없는 문항의 답은 받지 않는다 (`qz_responses`가 이 표를 외래 키로 참조) |
| `qz_ai_requests` | `id`, `setter_id`, `contest_id`, `requested_at`, `finished_at` | AI 초안 요청 기록. 같은 출제자의 요청이 겹쳐 쌓이지 않게만 막는다 (횟수 제한 없음) |

- `qz_questions.correct_choice`와 `qz_responses.choice`는 공고대로 섞기 전 번호(1~4)다.
- DB 안전장치(트리거): 역할 변경 금지, 시작한 대회와 그 문항의 변경 금지, 제출한 응시와 답안의 변경 금지.

## 문서와 파일 위치

| 무엇 | 경로 |
|---|---|
| PRD | `docs/PRD.md` |
| 설계 | `docs/DESIGN.md` |
| 구현 계획 | `docs/PLAN.md` |
| 시험 계획 | `docs/TEST-PLAN.md` |
| 프로젝트 규칙 | `CLAUDE.md` |
| 커스텀 명령어 | `.claude/commands/check-rules.md` (`/check-rules`: 제출 전 점검) |
| 서브에이전트 | `.claude/agents/security-reviewer.md`, `.claude/agents/rules-reviewer.md` |
| 스킬 | `.claude/skills/testid-check/` (표지 점검 절차와 공고 2.6.11항 점검 코드) |
| DB 정의 | `db/schema.sql` |
| 보고서 | `report/` |
| 시험 | `tests/unit`, `tests/db` (vitest), `tests/e2e` (브라우저 흐름), `tests/attack` (허점 공격 H1~H27과 기록 `LOG.md`) |

## 개발

```bash
npm install
npm run dev            # http://localhost:3000
npx vitest run         # 단위·DB 시험 (DB 시험은 .env.local의 DATABASE_URL 필요)
npm run lint
```

환경 변수 이름은 `.env.example`에 있다 (값은 저장소에 넣지 않음).
