---
name: testid-check
description: 화면마다 data-testid 표지를 공고 2.6절 목록과 대조하는 절차. 화면을 바꾸거나 표지를 더한 뒤, 제출 전에 쓴다.
---

# 표지 점검 (공고 2.6.11항)

채점 프로그램은 `data-testid` 표지로 화면 요소를 찾는다. 철자가 하나만 틀려도 그 뒤의 기본 기능·규칙 준수·허점 점검이 모두 실패할 수 있다 (공고 3.2절 5번).

## 절차
1. 앱을 띄운다 (배포 앱 또는 `npx next start -p 3000`).
2. 아래 화면을 차례로 연다. 역할마다 다른 계정으로 로그인한다.
   - 외부인: `/`, `/login`, 대회 화면
   - 출제자: `/`, `/contests/new`, 시작 전 대회 화면(초안 있음, 승인 문항 있음), 시작 뒤 대회 화면(응시 목록)
   - 응시자: 대회 화면(응시 전), 응시 화면, 대회 화면(제출 뒤, 정답 공개 뒤)
3. 화면마다 이 폴더의 `check.js`(공고 2.6.11항 코드 그대로)를 브라우저 콘솔에서 실행한다.
   - Playwright를 쓰면 `page.evaluate(readFileSync(".claude/skills/testid-check/check.js", "utf8"))` 후 콘솔의 ① 줄을 읽는다.
4. ① 줄을 아래 "화면별로 있어야 할 표지"와 비교하고, ② 줄(공고에 없는 이름)이 「없음」인지 본다.

## 화면별로 있어야 할 표지
| 화면 | 표지 |
|---|---|
| 모든 화면 아래 | `build-sha`, `submitter` |
| `/login` | `login-email`, `login-password`, `login-submit`, `login-github` |
| 로그인 뒤 머리글 | `logout` |
| `/` | `contest-link`(대회마다), 출제자에게 `contest-new` |
| `/contests/new` | `contest-title`, `contest-starts`, `contest-ends`, `contest-save` |
| 대회 화면(출제자, 시작 전) | `source-text`, `source-save`, `ai-draft`, `question-body`, `question-choice-1~4`, `question-correct`, `question-criterion`, `question-evidence`, `question-evidence-source`, `question-save`, 초안 카드마다 `question-approve`, `result` |
| 대회 화면(출제자, 시작 뒤) | `leave-count`(응시마다) |
| 대회 화면(응시자, 진행 중) | `start-attempt` (이어 풀기 링크에는 붙이지 않음) |
| 응시 화면 | `attempt-question`(문항마다), 그 안에 `answer-choice` 4개, `submit-answers`, `result` |
| 대회 화면(제출 뒤) | `my-answers`, `my-score`, `my-answer-row`, `my-choice`, 공개 뒤에만 `correct-choice` |
| 대회 화면(누구나) | `leaderboard-row`, 그 안에 `rank`, `name`, `score`, `elapsed` |

## 함께 확인할 규칙
- 승인한 문항 카드에는 `question-approve`가 없다 (승인 취소 단추는 다른 표지).
- 초안 카드 하나에 본문 글 하나와 `question-approve` 하나. 본문은 입력 칸 값이 아니라 글자로 보인다.
- `rank`, `score`, `elapsed` 안에는 숫자만 있다 (「3점」, 「3/5」 금지).
- 정답 공개 전 `my-answer-row` 안에 「정답」, 「오답」, 「맞음」, 「틀림」, ✓ 가 없다.
- 점검 코드는 표지만 본다. 통과해도 채점 통과를 뜻하지 않는다.
