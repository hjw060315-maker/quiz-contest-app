import { afterAll, describe, expect, it } from "vitest";
import { createContest, getContest, listContests } from "@/server/contests";
import type { Viewer } from "@/server/viewer";
import { closeTestPool, HAS_DB, makeContest, makeUser, startContestNow, withRollback } from "./fixtures";

const setter = (id: string): Viewer => ({ userId: id, role: "setter", displayName: "출제자" });
const player = (id: string): Viewer => ({ userId: id, role: "player", displayName: "응시자" });
const input = { title: "한국사 퀴즈", starts: "2030-01-01T09:00", ends: "2030-01-01T09:30" };

describe.skipIf(!HAS_DB)("createContest (공고 2.2절 1·3번)", () => {
  afterAll(closeTestPool);

  it("출제자는 대회를 열 수 있고, 시각은 한국 시각으로 저장된다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const r = await createContest(db, setter(s), input);
      expect(r.ok).toBe(true);
      const row = (await db.query("SELECT setter_id, title, starts_at, ends_at FROM qz_contests WHERE id = $1", [r.contestId])).rows[0];
      expect(row.setter_id).toBe(s);
      expect(row.title).toBe("한국사 퀴즈");
      expect(row.starts_at.toISOString()).toBe("2030-01-01T00:00:00.000Z");
      expect(row.ends_at.toISOString()).toBe("2030-01-01T00:30:00.000Z");
    }));

  it("응시자·로그인 안 한 사람은 막힘", () =>
    withRollback(async (db) => {
      const p = await makeUser(db, "player");
      expect((await createContest(db, player(p), input)).message).toMatch(/^막힘/);
      expect((await createContest(db, null, input)).message).toMatch(/^막힘/);
    }));

  it("역할 없는 사용자는 막힘", () =>
    withRollback(async (db) => {
      const u = await makeUser(db, null);
      expect((await createContest(db, { userId: u, role: null, displayName: null }, input)).message).toMatch(/^막힘/);
    }));

  it("시각 형식이 틀리면 막힘", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      expect((await createContest(db, setter(s), { ...input, starts: "내일 9시" })).message).toMatch(/^막힘/);
    }));

  it("과거 시작, 6분 미만, 24시간 초과는 막힘", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      expect((await createContest(db, setter(s), { ...input, starts: "2020-01-01T09:00", ends: "2020-01-01T10:00" })).message).toMatch(/^막힘/);
      expect((await createContest(db, setter(s), { ...input, ends: "2030-01-01T09:05" })).message).toMatch(/^막힘/);
      expect((await createContest(db, setter(s), { ...input, ends: "2030-01-02T09:01" })).message).toMatch(/^막힘/);
    }));

  it("제목이 비었거나 100자를 넘으면 막힘", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      expect((await createContest(db, setter(s), { ...input, title: "  " })).message).toMatch(/^막힘/);
      expect((await createContest(db, setter(s), { ...input, title: "가".repeat(101) })).message).toMatch(/^막힘/);
    }));
});

describe.skipIf(!HAS_DB)("listContests / getContest (공고 2.6.1항)", () => {
  afterAll(closeTestPool);

  it("55개를 모두 돌려준다 (개수 제한 없음)", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const before = (await listContests(db)).length;
      for (let i = 0; i < 55; i++) await makeContest(db, s, { startsInSec: 60 + i });
      expect((await listContests(db)).length).toBe(before + 55);
    }));

  it("시작 전·진행 중·끝남 상태", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const before = await makeContest(db, s);
      const running = await makeContest(db, s);
      await startContestNow(db, running);
      const ended = await makeContest(db, s);
      await db.query("UPDATE qz_contests SET starts_at = now() - interval '20 minutes', ends_at = now() - interval '10 minutes' WHERE id = $1", [ended]);
      const all = await listContests(db);
      const status = (id: string) => all.find((c) => c.id === id)?.status;
      expect([status(before), status(running), status(ended)]).toEqual(["before", "running", "ended"]);
    }));

  it("getContest: 정답 공개 시각 = 종료 + 5분, 없는 id는 null", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const got = await getContest(db, c);
      expect(got?.setterId).toBe(s);
      expect(got!.revealAt.getTime() - got!.endsAt.getTime()).toBe(300_000);
      expect(await getContest(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
      expect(await getContest(db, "not-a-uuid")).toBeNull();
    }));
});
