// 채점용 표지(data-testid) 이름. 공고 2.6절과 철자까지 같아야 한다.
// 화면 코드는 문자열을 직접 쓰지 말고 이 상수만 쓴다.
export const TID = {
  // 2.6.2 로그인
  loginEmail: "login-email",
  loginPassword: "login-password",
  loginSubmit: "login-submit",
  loginGithub: "login-github",
  logout: "logout",
  // 2.6.3 대회 개최
  contestTitle: "contest-title",
  contestStarts: "contest-starts",
  contestEnds: "contest-ends",
  contestSave: "contest-save",
  contestNew: "contest-new",
  // 2.6.4 문항 넣기
  questionBody: "question-body",
  questionChoice: (n: 1 | 2 | 3 | 4) => `question-choice-${n}` as const,
  questionCorrect: "question-correct",
  questionSave: "question-save",
  sourceText: "source-text",
  sourceSave: "source-save",
  aiDraft: "ai-draft",
  // 2.6.5 판단 기준, 근거, 승인
  questionCriterion: "question-criterion",
  questionEvidence: "question-evidence",
  questionEvidenceSource: "question-evidence-source",
  questionApprove: "question-approve",
  questionUnapprove: "question-unapprove", // 공고 2.6.5항: 승인 취소 단추는 다른 표지
  // 2.6.6 대회 링크와 응시
  contestLink: "contest-link",
  startAttempt: "start-attempt",
  attemptQuestion: "attempt-question",
  answerChoice: "answer-choice",
  leaveCount: "leave-count",
  submitAnswers: "submit-answers",
  result: "result",
  // 2.6.7 내 답안
  myAnswers: "my-answers",
  myScore: "my-score",
  myAnswerRow: "my-answer-row",
  myChoice: "my-choice",
  correctChoice: "correct-choice",
  myAnswersLink: "my-answers-link",
  // 2.6.8 순위표
  leaderboardRow: "leaderboard-row",
  rank: "rank",
  name: "name",
  score: "score",
  elapsed: "elapsed",
  leaderboardLink: "leaderboard-link",
  // 2.6.9 커밋 번호와 제출자
  buildSha: "build-sha",
  submitter: "submitter",
} as const;
