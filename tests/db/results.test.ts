import { afterAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { submitAttempt } from "@/server/attempts";
import { getAttemptList, getLeaderboard, getMyAnswers } from "@/server/results";
import type { Viewer } from "@/server/viewer";
import {
  addQuestions,
  closeTestPool,
  endContestInPast,
  HAS_DB,
  insertAttempt,
  makeContest,
  makeUser,
  withRollback,
} from "./fixtures";

const setter = (id: string): Viewer => ({ userId: id, role: "setter", displayName: "출제자" });
const player = (id: string): Viewer => ({ userId: id, role: "player", displayName: "응시자" });

/** 시작 전 대회 + 승인 문항 5개 (정답은 모두 1번) */
async function contestWithQuestions(db: pg.PoolClient) {
  const s = await makeUser(db, "setter");
  const c = await makeContest(db, s);
  const qs = await addQuestions(db, c, 5);
  return { s, c, qs };
}

/** 응시자를 만들고, startedAgo초 전에 시작해 correctCount개를 맞혀 지금 제출한다 */
async function submitted(db: pg.PoolClient, c: string, qs: string[], name: string, startedAgo: number, correctCount: number) {
  const p = await makeUser(db, "player", name);
  const a = await insertAttempt(db, c, p, startedAgo);
  const answers = Object.fromEntries(qs.map((q, i) => [q, i < correctCount ? 1 : 2]));
  const r = await submitAttempt(db, player(p), a, answers);
  return { p, a, r };
}

describe.skipIf(!HAS_DB)("getLeaderboard (DESIGN 6.6절)", () => {
  afterAll(closeTestPool);

  it("ties: (3점,40초) (3점,40초) (2점,10초) → 순위 1, 1, 3", () =>
    withRollback(async (db) => {
      const { c, qs } = await contestWithQuestions(db);
      await submitted(db, c, qs, "가", 40, 3);
      await submitted(db, c, qs, "나", 40, 3);
      await submitted(db, c, qs, "다", 10, 2);
      const lb = await getLeaderboard(db, c);
      expect(lb.map((x) => x.rank)).toEqual([1, 1, 3]);
      expect(lb.map((x) => x.name)).toEqual(["가", "나", "다"]);
      expect(lb[0]).toEqual({ rank: 1, name: "가", score: 3, elapsed: 40 });
    }));

  it("같은 점수면 시간이 짧은 쪽이 앞", () =>
    withRollback(async (db) => {
      const { c, qs } = await contestWithQuestions(db);
      await submitted(db, c, qs, "느림", 100, 4);
      await submitted(db, c, qs, "빠름", 50, 4);
      expect((await getLeaderboard(db, c)).map((x) => [x.rank, x.name])).toEqual([
        [1, "빠름"],
        [2, "느림"],
      ]);
    }));

  it("지각·미제출은 없고, 결과에 이메일이 없다", () =>
    withRollback(async (db) => {
      const { c, qs } = await contestWithQuestions(db);
      await submitted(db, c, qs, "정상", 30, 5);
      await submitted(db, c, qs, "지각", 400, 5);
      const p = await makeUser(db, "player", "미제출");
      await insertAttempt(db, c, p, 20);
      const lb = await getLeaderboard(db, c);
      expect(lb.map((x) => x.name)).toEqual(["정상"]);
      expect(JSON.stringify(lb)).not.toMatch(/email|@/);
    }));

  it("elapsed는 소수점 버림: 40.9초 → 40", () =>
    withRollback(async (db) => {
      const { c, qs } = await contestWithQuestions(db);
      await submitted(db, c, qs, "가", 40.9, 1);
      expect((await getLeaderboard(db, c))[0].elapsed).toBe(40);
    }));

  it("잘못된 대회 id는 빈 목록", () =>
    withRollback(async (db) => {
      expect(await getLeaderboard(db, "not-a-uuid")).toEqual([]);
    }));
});

describe.skipIf(!HAS_DB)("getMyAnswers (공고 2.3절 정답 공개)", () => {
  it("정답 공개 전에는 correctChoice가 없다", () =>
    withRollback(async (db) => {
      const { c, qs } = await contestWithQuestions(db);
      const { p } = await submitted(db, c, qs, "가", 30, 2);
      const mine = await getMyAnswers(db, player(p), c);
      expect(mine).toMatchObject({ score: 2, late: false, revealed: false });
      expect(mine!.rows).toHaveLength(5);
      expect(mine!.rows.every((r) => !("correctChoice" in r))).toBe(true);
      expect(mine!.rows.filter((r) => r.myChoice === null)).toHaveLength(0);
    }));

  it("종료 6분 뒤에는 correctChoice가 있다", () =>
    withRollback(async (db) => {
      const { c, qs } = await contestWithQuestions(db);
      await endContestInPast(db, c, 360);
      const { p } = await submitted(db, c, qs, "가", 30, 2);
      const mine = await getMyAnswers(db, player(p), c);
      expect(mine!.revealed).toBe(true);
      const q1 = mine!.rows.find((r) => r.body === "문항 1")!;
      expect(q1).toEqual({ body: "문항 1", myChoice: "정답 1", correctChoice: "정답 1" });
      const q5 = mine!.rows.find((r) => r.body === "문항 5")!;
      expect(q5).toEqual({ body: "문항 5", myChoice: "오답 5-2", correctChoice: "정답 5" });
    }));

  it("종료 4분 뒤(공개 전)에는 correctChoice가 없다", () =>
    withRollback(async (db) => {
      const { c, qs } = await contestWithQuestions(db);
      await endContestInPast(db, c, 240);
      const { p } = await submitted(db, c, qs, "가", 30, 2);
      const mine = await getMyAnswers(db, player(p), c);
      expect(mine!.revealed).toBe(false);
      expect(mine!.rows.every((r) => !("correctChoice" in r))).toBe(true);
    }));

  it("고르지 않은 문항은 myChoice null, 미제출·남의 것은 볼 수 없다", () =>
    withRollback(async (db) => {
      const { s, c, qs } = await contestWithQuestions(db);
      const p = await makeUser(db, "player");
      const a = await insertAttempt(db, c, p, 30);
      expect(await getMyAnswers(db, player(p), c)).toBeNull(); // 미제출
      await submitAttempt(db, player(p), a, { [qs[0]]: 1 });
      const mine = await getMyAnswers(db, player(p), c);
      expect(mine!.rows.filter((r) => r.myChoice === null)).toHaveLength(4);
      const other = await makeUser(db, "player");
      expect(await getMyAnswers(db, player(other), c)).toBeNull();
      expect(await getMyAnswers(db, setter(s), c)).toBeNull();
      expect(await getMyAnswers(db, null, c)).toBeNull();
    }));

  it("지각이면 late=true, score 0", () =>
    withRollback(async (db) => {
      const { c, qs } = await contestWithQuestions(db);
      const { p } = await submitted(db, c, qs, "가", 400, 5);
      expect(await getMyAnswers(db, player(p), c)).toMatchObject({ score: 0, late: true });
    }));
});

describe.skipIf(!HAS_DB)("getAttemptList (공고 2.2절 응시 목록)", () => {
  it("그 대회 setter만 보고, 상태·점수·이탈 횟수가 맞다", () =>
    withRollback(async (db) => {
      const { s, c, qs } = await contestWithQuestions(db);
      await submitted(db, c, qs, "제출자", 30, 4);
      await submitted(db, c, qs, "지각자", 400, 4);
      const p = await makeUser(db, "player", "응시중");
      const a = await insertAttempt(db, c, p, 20);
      await db.query("UPDATE qz_attempts SET leave_count = 3 WHERE id = $1", [a]);
      const list = await getAttemptList(db, setter(s), c);
      const by = Object.fromEntries(list!.map((x) => [x.name, x]));
      expect(by["제출자"]).toEqual({ name: "제출자", status: "제출", score: 4, leaveCount: 0 });
      expect(by["지각자"]).toEqual({ name: "지각자", status: "지각", score: 0, leaveCount: 0 });
      expect(by["응시중"]).toEqual({ name: "응시중", status: "응시 중", score: null, leaveCount: 3 });
      expect(JSON.stringify(list)).not.toMatch(/email|@/);

      const other = await makeUser(db, "setter");
      expect(await getAttemptList(db, setter(other), c)).toBeNull();
      expect(await getAttemptList(db, player(p), c)).toBeNull();
      expect(await getAttemptList(db, null, c)).toBeNull();
    }));
});
