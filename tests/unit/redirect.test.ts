import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/redirect";

describe("safeNext (열린 리디렉션 방지)", () => {
  it("앱 안 주소는 그대로", () => {
    expect(safeNext("/contests/1")).toBe("/contests/1");
    expect(safeNext("/")).toBe("/");
  });
  it("다른 사이트로 가는 주소는 /", () => {
    expect(safeNext("//evil.com")).toBe("/");
    expect(safeNext("/\\evil.com")).toBe("/");
    expect(safeNext("https://evil.com")).toBe("/");
    expect(safeNext("javascript:alert(1)")).toBe("/");
  });
  it("값이 없으면 /", () => {
    expect(safeNext(null)).toBe("/");
    expect(safeNext("")).toBe("/");
  });
});
