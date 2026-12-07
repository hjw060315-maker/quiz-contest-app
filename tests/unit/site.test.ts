import { describe, expect, it } from "vitest";
import { buildSha, SUBMITTER } from "@/lib/site";

describe("buildSha", () => {
  it("커밋 번호의 앞 7자리를 돌려준다", () => {
    expect(buildSha("0123456789abcdef")).toBe("0123456");
  });

  it("커밋 번호가 없으면 local", () => {
    expect(buildSha(undefined)).toBe("local");
    expect(buildSha("")).toBe("local");
  });
});

describe("SUBMITTER", () => {
  it("학번 끝 4자리와 이름", () => {
    expect(SUBMITTER).toBe("1996 황지원");
  });
});
