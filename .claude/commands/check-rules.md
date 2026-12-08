---
description: 제출 전 점검 — 시험·린트·빌드를 돌리고, 표지 점검 절차와 공고 규칙 대조를 한 번에 한다
---

제출 전 점검을 아래 순서로 하고, 단계마다 **실행한 명령과 출력의 끝부분**을 보여 줘. 실행하지 않은 것을 「통과했다」고 말하지 마.

1. `npx vitest run` — 시험 전체. 실패가 있으면 이름과 메시지.
2. `npm run lint`, `npx tsc --noEmit -p .` — 오류·경고 수.
3. `npm run build` — 성공 여부와 경고 (OneDrive에서 EPERM이 나면 `.next`를 지우고 다시).
4. `git status --short` — 커밋하지 않은 변경, 그리고 `.env*`·`session-export-*.zip`·`.superpowers/`가 git에 안 들어갔는지 `git ls-files`로 확인.
5. `testid-check` 스킬의 절차로 화면별 표지를 점검 (로컬 서버와 시험 계정 사용. 채점용 계정 비밀번호는 쓰지 않음).
6. `rules-reviewer` 서브에이전트로 공고 2장·2.6절·2.7절 대조. 지적은 그대로 믿지 말고, 화면이나 시험으로 직접 재현한 것만 문제로 보고해.
7. 마지막에 한 표로: 항목 / 결과(통과·실패·못 함) / 근거(명령 출력이나 화면).

인자 `$ARGUMENTS`에 `deploy`가 있으면 5번을 배포 앱(https://quiz-contest-app-navy.vercel.app)에서 외부인 화면만 한다 (배포 앱에는 시험 계정 비밀번호를 넣지 않는다).
