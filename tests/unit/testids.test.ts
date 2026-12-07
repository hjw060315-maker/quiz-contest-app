import { describe, expect, it } from "vitest";
import { TID } from "@/lib/testids";

// 공고 2.6.11항 표지 점검 코드의 ALL 목록을 그대로 복사했다.
const ANNOUNCEMENT_ALL = [
  "login-email", "login-password", "login-submit", "login-github", "logout", "contest-title",
  "contest-starts",
  "contest-ends", "contest-save", "contest-new", "question-body", "question-choice-1",
  "question-choice-2", "question-choice-3",
  "question-choice-4", "question-correct", "question-save", "source-text", "source-save", "ai-draft",
  "question-criterion",
  "question-evidence", "question-evidence-source", "question-approve", "contest-link", "start-attempt",
  "attempt-question",
  "answer-choice", "leave-count", "submit-answers", "result", "my-answers", "my-score", "my-answer-row",
  "my-choice",
  "correct-choice", "my-answers-link", "leaderboard-row", "rank", "name", "score", "elapsed",
  "leaderboard-link", "build-sha", "submitter",
];

describe("TID", () => {
  it("공고의 표지 45개와 승인 취소 표지 1개를 철자 그대로 담는다", () => {
    const values = (Object.values(TID) as unknown[]).filter((v): v is string => typeof v === "string");
    const choices = ([1, 2, 3, 4] as const).map((n) => TID.questionChoice(n));
    const all = new Set([...values, ...choices]);

    expect(ANNOUNCEMENT_ALL).toHaveLength(45);
    expect([...all].sort()).toEqual([...ANNOUNCEMENT_ALL, "question-unapprove"].sort());
  });

  it("선택지 표지는 번호를 붙여 만든다", () => {
    expect(TID.questionChoice(3)).toBe("question-choice-3");
  });
});
