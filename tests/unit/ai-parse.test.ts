import { describe, expect, it } from "vitest";
import { parseDrafts } from "@/server/ai";

const item = (k: number) => ({
  body: `문항 ${k}`,
  choices: ["가", "나", "다", "라"],
  correct: 2,
  criterion: "",
  evidence: "자료 문장.",
  evidence_source: "자료 1문단",
});

describe("parseDrafts (DESIGN 7절)", () => {
  it("정상 JSON 배열 → 개수와 값이 맞다", () => {
    const out = parseDrafts(JSON.stringify([item(1), item(2), item(3)]));
    expect(out).toHaveLength(3);
    expect(out[0]).toEqual({
      body: "문항 1",
      choices: ["가", "나", "다", "라"],
      correct: 2,
      criterion: "",
      evidence: "자료 문장.",
      evidenceSource: "자료 1문단",
    });
  });

  it("```json 코드 블록으로 감싼 응답도 읽는다", () => {
    const out = parseDrafts("여기 있습니다.\n```json\n" + JSON.stringify([item(1)]) + "\n```\n");
    expect(out).toHaveLength(1);
  });

  it("{questions: [...]} 형태도 읽는다", () => {
    expect(parseDrafts(JSON.stringify({ questions: [item(1), item(2)] }))).toHaveLength(2);
  });

  it("선택지 3개짜리, 정답 번호가 틀린 항목은 빠진다", () => {
    const bad1 = { ...item(2), choices: ["가", "나", "다"] };
    const bad2 = { ...item(3), correct: 5 };
    expect(parseDrafts(JSON.stringify([item(1), bad1, bad2]))).toHaveLength(1);
  });

  it("JSON이 아니면 빈 배열", () => {
    expect(parseDrafts("죄송합니다, 만들 수 없습니다.")).toEqual([]);
    expect(parseDrafts("")).toEqual([]);
    expect(parseDrafts("null")).toEqual([]);
  });

  it("최대 10개까지만 받는다", () => {
    const many = Array.from({ length: 15 }, (_, k) => item(k));
    expect(parseDrafts(JSON.stringify(many))).toHaveLength(10);
  });
});
