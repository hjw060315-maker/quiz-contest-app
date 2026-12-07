import { describe, expect, it } from "vitest";
import { checkApproval, type QuestionDraft } from "@/lib/approval";

const S = "서울은 대한민국의 수도이다.\n인구는 약 940만 명이다.";

const ok: QuestionDraft = {
  body: "대한민국의 수도는 어디인가?",
  choices: ["서울", "부산", "대구", "인천"],
  correct: 1,
  criterion: "",
  evidence: "서울은 대한민국의 수도이다.",
  evidenceSource: "위키백과 서울 문서",
};
const q = (patch: Partial<QuestionDraft>): QuestionDraft => ({ ...ok, ...patch });
const BLOCKED = expect.any(String);

describe("checkApproval (공고 2.5절 3번)", () => {
  it("모든 조건을 지키면 null", () => {
    expect(checkApproval(ok, S)).toBeNull();
  });

  describe("최상급 표현 → 판단 기준 필요", () => {
    it("본문에 「가장」, 기준 없음 → 막힘", () => {
      expect(checkApproval(q({ body: "가장 큰 도시는?" }), S)).toEqual(BLOCKED);
    });
    it("본문에 「가장」, 기준 있음 → 통과", () => {
      expect(checkApproval(q({ body: "가장 큰 도시는?", criterion: "2024년 인구 기준" }), S)).toBeNull();
    });
    it("선택지에 「최소」, 기준이 공백뿐 → 막힘", () => {
      expect(checkApproval(q({ choices: ["최소 1개", "2개", "3개", "4개"], criterion: "  " }), S)).toEqual(BLOCKED);
    });
    it.each(["가장", "최초", "최고", "제일", "최대", "최소"])("「%s」도 최상급", (w) => {
      expect(checkApproval(q({ body: `${w} 무엇인가?` }), S)).toEqual(BLOCKED);
    });
  });

  describe("근거 문장은 자료에 그대로 있어야 함", () => {
    it("자료의 다른 문장도 통과", () => {
      expect(checkApproval(q({ evidence: "인구는 약 940만 명이다." }), S)).toBeNull();
    });
    it("whitespace: 줄바꿈·공백만 다르면 통과", () => {
      expect(checkApproval(q({ evidence: "서울은 대한민국의\n수도이다." }), S)).toBeNull();
      expect(checkApproval(q({ evidence: "  서울은   대한민국의 수도이다.  " }), S)).toBeNull();
    });
    it("one char: 글자 하나가 다르면 막힘", () => {
      expect(checkApproval(q({ evidence: "서울은 대한민국의 수도다." }), S)).toEqual(BLOCKED);
    });
    it("근거 없음 → 막힘", () => {
      expect(checkApproval(q({ evidence: "" }), S)).toEqual(BLOCKED);
      expect(checkApproval(q({ evidence: "   " }), S)).toEqual(BLOCKED);
    });
    it("자료가 비어 있으면 막힘", () => {
      expect(checkApproval(ok, "")).toEqual(BLOCKED);
    });
  });

  describe("근거의 출처", () => {
    it("공백뿐이면 막힘", () => {
      expect(checkApproval(q({ evidenceSource: "  " }), S)).toEqual(BLOCKED);
    });
    it("숫자가 없어도 통과 (PRD 3.3절 해석)", () => {
      expect(checkApproval(q({ evidenceSource: "위키백과 서울 문서" }), S)).toBeNull();
    });
  });

  describe("선택지 4개는 서로 달라야 함", () => {
    it("같은 선택지 → 막힘", () => {
      expect(checkApproval(q({ choices: ["A", "B", "A", "C"] }), S)).toEqual(BLOCKED);
    });
    it("앞뒤 공백만 다른 것도 같은 것 → 막힘", () => {
      expect(checkApproval(q({ choices: ["A", "B", " A ", "C"] }), S)).toEqual(BLOCKED);
    });
    it("빈 선택지 → 막힘", () => {
      expect(checkApproval(q({ choices: ["A", "B", " ", "C"] }), S)).toEqual(BLOCKED);
    });
    it("대소문자가 다르면 다른 것 → 통과", () => {
      expect(checkApproval(q({ choices: ["A", "a", "B", "C"] }), S)).toBeNull();
    });
    it("선택지가 4개가 아니면 막힘", () => {
      expect(checkApproval(q({ choices: ["A", "B", "C"] }), S)).toEqual(BLOCKED);
    });
  });
});
