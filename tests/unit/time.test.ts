import { describe, expect, it } from "vitest";
import { checkContestWindow, formatKst, parseContestTime, statusLabel } from "@/lib/time";

const NINE_KST_ISO = "2026-12-15T00:00:00.000Z";

describe("parseContestTime (공고 2.6.10항: 한국 시각으로 읽기)", () => {
  it("오프셋 없는 datetime-local 값은 한국 시각", () => {
    expect(parseContestTime("2026-12-15T09:00")?.toISOString()).toBe(NINE_KST_ISO);
  });
  it("초까지 있는 값도 한국 시각", () => {
    expect(parseContestTime("2026-12-15T09:00:00")?.toISOString()).toBe(NINE_KST_ISO);
  });
  it("+09:00 오프셋 글 칸 값", () => {
    expect(parseContestTime("2026-12-15T09:00:00+09:00")?.toISOString()).toBe(NINE_KST_ISO);
  });
  it("Z 오프셋 값은 그대로", () => {
    expect(parseContestTime("2026-12-15T00:00:00Z")?.toISOString()).toBe(NINE_KST_ISO);
  });
  it("앞뒤 공백은 무시", () => {
    expect(parseContestTime(" 2026-12-15T09:00 ")?.toISOString()).toBe(NINE_KST_ISO);
  });
  it("형식이 다르거나 없는 날짜는 null", () => {
    expect(parseContestTime("2026/12/15 09:00")).toBeNull();
    expect(parseContestTime("")).toBeNull();
    expect(parseContestTime("2026-13-40T99:99")).toBeNull();
    expect(parseContestTime("2026-02-30T09:00")).toBeNull();
  });
});

describe("formatKst", () => {
  it("한국 시각 YYYY-MM-DD HH:mm", () => {
    expect(formatKst(new Date(NINE_KST_ISO))).toBe("2026-12-15 09:00");
    expect(formatKst(new Date("2026-12-15T15:30:00Z"))).toBe("2026-12-16 00:30");
  });
});

describe("checkContestWindow (공고 2.2절 3번)", () => {
  const now = new Date("2026-12-15T09:00:30+09:00");
  const t = (s: string) => new Date(s);

  it("지금이 속한 분의 시작이면 허용, 정확히 6분", () => {
    expect(checkContestWindow(t("2026-12-15T09:00:00+09:00"), t("2026-12-15T09:06:00+09:00"), now)).toBeNull();
  });
  it("과거 시작은 막힘", () => {
    expect(checkContestWindow(t("2026-12-15T08:59:00+09:00"), t("2026-12-15T09:10:00+09:00"), now)).toEqual(expect.any(String));
  });
  it("6분 미만은 막힘", () => {
    expect(checkContestWindow(t("2026-12-15T09:00:00+09:00"), t("2026-12-15T09:05:59+09:00"), now)).toEqual(expect.any(String));
  });
  it("정확히 24시간은 허용", () => {
    expect(checkContestWindow(t("2026-12-15T09:00:00+09:00"), t("2026-12-16T09:00:00+09:00"), now)).toBeNull();
  });
  it("24시간 초과는 막힘", () => {
    expect(checkContestWindow(t("2026-12-15T09:00:00+09:00"), t("2026-12-16T09:01:00+09:00"), now)).toEqual(expect.any(String));
  });
  it("먼 미래 시작도 허용", () => {
    expect(checkContestWindow(t("2030-01-01T09:00:00+09:00"), t("2030-01-01T10:00:00+09:00"), now)).toBeNull();
  });
});

describe("statusLabel", () => {
  it("상태를 한국어로", () => {
    expect([statusLabel("before"), statusLabel("running"), statusLabel("ended")]).toEqual(["시작 전", "진행 중", "끝남"]);
  });
});
