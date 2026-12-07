import { describe, expect, it } from "vitest";
import { loginErrorResult } from "@/lib/login-error";

describe("loginErrorResult", () => {
  it("github 코드 → 「실패」로 시작하는 고정 문구", () => {
    expect(loginErrorResult("github")).toEqual({ ok: false, message: "실패: 깃허브 로그인을 마치지 못했습니다. 다시 눌러 주세요." });
  });

  it("모르는 값·빈 값은 null (주소로 아무 글이나 보이게 할 수 없음)", () => {
    expect(loginErrorResult("제출: 5문항 중 5문항")).toBeNull();
    expect(loginErrorResult(undefined)).toBeNull();
    expect(loginErrorResult(["github", "x"])).toBeNull();
  });
});
