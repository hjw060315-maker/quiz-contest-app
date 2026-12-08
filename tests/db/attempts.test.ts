import { afterAll, describe, expect, it } from "vitest";
import { getAttemptSheet, getMyAttempt, recordLeave, startAttempt, submitAttempt } from "@/server/attempts";
import type { Viewer } from "@/server/viewer";
import {
  addQuestions,
  closeTestPool,
  endContestInPast,
  HAS_DB,
  insertAttempt,
  makeContest,
  makeUser,
  startContestNow,
  withRollback,
} from "./fixtures";
import type pg from "pg";

const setter = (id: string): Viewer => ({ userId: id, role: "setter", displayName: "출제자" });
const player = (id: string): Viewer => ({ userId: id, role: "player", displayName: "응시자" });

/** 진행 중인 대회 + 승인 문항 n개 + 초안 1개 */
async function runningContest(db: pg.PoolClient, n = 5) {
  const s = await makeUser(db, "setter");
  const c = await makeContest(db, s);
  const qs = await addQuestions(db, c, n, true);
  await addQuestions(db, c, 1, false);
  await startContestNow(db, c);
  return { s, c, qs };
}

const attemptRow = async (db: pg.PoolClient, id: string) =>
  (await db.query("SELECT submitted_at, score, is_late, leave_count FROM qz_attempts WHERE id = $1", [id])).rows[0];

describe.skipIf(!HAS_DB)("startAttempt (공고 2.3절)", () => {
  afterAll(closeTestPool);

  it("정상 시작: 승인 문항 수만큼 배정되고 초안은 빠진다", () =>
    withRollback(async (db) => {
      const { c, qs } = await runningContest(db);
      const p = await makeUser(db, "player");
      const r = await startAttempt(db, player(p), c);
      expect(r.ok).toBe(true);
      const rows = (await db.query("SELECT question_id FROM qz_attempt_questions WHERE attempt_id = $1", [r.attemptId])).rows;
      expect(rows.map((x) => x.question_id).sort()).toEqual([...qs].sort());
    }));

  it("두 번째 시작은 막힘", () =>
    withRollback(async (db) => {
      const { c } = await runningContest(db);
      const p = await makeUser(db, "player");
      expect((await startAttempt(db, player(p), c)).ok).toBe(true);
      expect((await startAttempt(db, player(p), c)).message).toMatch(/^막힘/);
    }));

  it("시작 전 대회, 끝난 대회는 막힘", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const p = await makeUser(db, "player");
      const before = await makeContest(db, s);
      await addQuestions(db, before, 5);
      expect((await startAttempt(db, player(p), before)).message).toMatch(/^막힘/);
      const ended = await makeContest(db, s);
      await addQuestions(db, ended, 5);
      await endContestInPast(db, ended);
      expect((await startAttempt(db, player(p), ended)).message).toMatch(/^막힘/);
    }));

  it("승인 문항 4개, 21개면 막힘", () =>
    withRollback(async (db) => {
      const p = await makeUser(db, "player");
      for (const n of [4, 21]) {
        const { c } = await runningContest(db, n);
        expect((await startAttempt(db, player(p), c)).message).toMatch(/^막힘.*5~20/);
      }
    }));

  it("setter, 로그인 안 한 사람, 역할 없는 사람은 막힘", () =>
    withRollback(async (db) => {
      const { s, c } = await runningContest(db);
      const u = await makeUser(db, null);
      expect((await startAttempt(db, setter(s), c)).message).toMatch(/^막힘/);
      expect((await startAttempt(db, null, c)).message).toMatch(/^막힘/);
      expect((await startAttempt(db, { userId: u, role: null, displayName: null }, c)).message).toMatch(/^막힘/);
      expect((await startAttempt(db, null, "not-a-uuid")).message).toMatch(/^막힘/);
    }));
});

describe.skipIf(!HAS_DB)("getAttemptSheet / getMyAttempt", () => {
  it("저장된 position 순서대로, 두 번 불러도 같고, 정답 정보가 없다", () =>
    withRollback(async (db) => {
      const { c } = await runningContest(db);
      const p = await makeUser(db, "player");
      const r = await startAttempt(db, player(p), c);
      const sheet1 = await getAttemptSheet(db, player(p), c);
      const sheet2 = await getAttemptSheet(db, player(p), c);
      expect(sheet1).toEqual(sheet2);
      const order = (
        await db.query("SELECT question_id, choice_order FROM qz_attempt_questions WHERE attempt_id = $1 ORDER BY position", [r.attemptId])
      ).rows;
      expect(sheet1!.questions.map((q) => q.questionId)).toEqual(order.map((x) => x.question_id));
      expect(sheet1!.questions[0].choices.map((ch) => ch.value)).toEqual(order[0].choice_order);
      expect(sheet1!.submitted).toBe(false);
      expect(sheet1!.attemptId).toBe(r.attemptId);
      expect(JSON.stringify(sheet1)).not.toMatch(/correct/i);
      const mine = await getMyAttempt(db, player(p), c);
      expect(mine?.id).toBe(r.attemptId);
      expect(mine!.deadline.getTime() - mine!.startedAt.getTime()).toBe(300_000);
    }));

  it("다른 응시자나 setter가 부르면 null", () =>
    withRollback(async (db) => {
      const { s, c } = await runningContest(db);
      const p = await makeUser(db, "player");
      const other = await makeUser(db, "player");
      await startAttempt(db, player(p), c);
      expect(await getAttemptSheet(db, player(other), c)).toBeNull();
      expect(await getAttemptSheet(db, setter(s), c)).toBeNull();
      expect(await getAttemptSheet(db, null, c)).toBeNull();
      expect(await getMyAttempt(db, player(other), c)).toBeNull();
    }));
});

describe.skipIf(!HAS_DB)("recordLeave (공고 2.3절 화면 이탈)", () => {
  it("+1씩 늘고, 다른 사람 응시와 제출한 응시는 null", () =>
    withRollback(async (db) => {
      const { c } = await runningContest(db);
      const p = await makeUser(db, "player");
      const other = await makeUser(db, "player");
      const { attemptId } = await startAttempt(db, player(p), c);
      expect(await recordLeave(db, player(p), attemptId!)).toBe(1);
      expect(await recordLeave(db, player(p), attemptId!)).toBe(2);
      expect(await recordLeave(db, player(other), attemptId!)).toBeNull();
      expect(await recordLeave(db, player(p), "not-a-uuid")).toBeNull();
      await submitAttempt(db, player(p), attemptId!, {});
      expect(await recordLeave(db, player(p), attemptId!)).toBeNull();
      expect((await attemptRow(db, attemptId!)).leave_count).toBe(2);
    }));
});

describe.skipIf(!HAS_DB)("submitAttempt (공고 2.3절, 2.4절)", () => {
  it("정답 3개 → 제출, score 3, is_late=false", () =>
    withRollback(async (db) => {
      const { c, qs } = await runningContest(db);
      const p = await makeUser(db, "player");
      const { attemptId } = await startAttempt(db, player(p), c);
      const answers = { [qs[0]]: 1, [qs[1]]: 1, [qs[2]]: 1, [qs[3]]: 2, [qs[4]]: 3 };
      const r = await submitAttempt(db, player(p), attemptId!, answers);
      expect(r.message).toMatch(/^제출/);
      expect(await attemptRow(db, attemptId!)).toMatchObject({ score: 3, is_late: false });
      const n = (await db.query("SELECT count(*)::int AS n FROM qz_responses WHERE attempt_id = $1", [attemptId])).rows[0].n;
      expect(n).toBe(5);
    }));

  it("submit twice: 두 번째는 막힘, 점수 그대로", () =>
    withRollback(async (db) => {
      const { c, qs } = await runningContest(db);
      const p = await makeUser(db, "player");
      const { attemptId } = await startAttempt(db, player(p), c);
      await submitAttempt(db, player(p), attemptId!, { [qs[0]]: 1 });
      const all = Object.fromEntries(qs.map((q) => [q, 1]));
      expect((await submitAttempt(db, player(p), attemptId!, all)).message).toMatch(/^막힘/);
      expect((await attemptRow(db, attemptId!)).score).toBe(1);
    }));

  it("foreign question / bad choice: 막힘, 답안 0행, 미제출 그대로", () =>
    withRollback(async (db) => {
      const { c, qs } = await runningContest(db);
      const other = await runningContest(db);
      const p = await makeUser(db, "player");
      const { attemptId } = await startAttempt(db, player(p), c);
      for (const bad of [{ [other.qs[0]]: 1 }, { [qs[0]]: 5 }, { [qs[0]]: 0 }, { "not-a-uuid": 1 }]) {
        expect((await submitAttempt(db, player(p), attemptId!, bad)).message).toMatch(/^막힘/);
      }
      const n = (await db.query("SELECT count(*)::int AS n FROM qz_responses WHERE attempt_id = $1", [attemptId])).rows[0].n;
      expect(n).toBe(0);
      expect((await attemptRow(db, attemptId!)).submitted_at).toBeNull();
    }));

  it("late after reload: 시작 315초 뒤 제출 → 지각, 0점", () =>
    withRollback(async (db) => {
      const { c, qs } = await runningContest(db);
      const p = await makeUser(db, "player");
      const { attemptId } = await startAttempt(db, player(p), c);
      await db.query("UPDATE qz_attempts SET started_at = now() - interval '315 seconds' WHERE id = $1", [attemptId]);
      const r = await submitAttempt(db, player(p), attemptId!, Object.fromEntries(qs.map((q) => [q, 1])));
      expect(r.message).toMatch(/^지각/);
      expect(await attemptRow(db, attemptId!)).toMatchObject({ score: 0, is_late: true });
    }));

  it("대회 종료 뒤라도 제한 시간 안이면 제출", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const qs = await addQuestions(db, c, 5);
      await endContestInPast(db, c);
      const p = await makeUser(db, "player");
      const a = await insertAttempt(db, c, p, 60);
      const r = await submitAttempt(db, player(p), a, { [qs[0]]: 1 });
      expect(r.message).toMatch(/^제출/);
      expect(await attemptRow(db, a)).toMatchObject({ score: 1, is_late: false });
    }));

  it("다른 사람의 attemptId로 제출하면 막힘", () =>
    withRollback(async (db) => {
      const { c } = await runningContest(db);
      const p = await makeUser(db, "player");
      const other = await makeUser(db, "player");
      const { attemptId } = await startAttempt(db, player(p), c);
      expect((await submitAttempt(db, player(other), attemptId!, {})).message).toMatch(/^막힘/);
      expect((await submitAttempt(db, null, attemptId!, {})).message).toMatch(/^막힘/);
      expect((await attemptRow(db, attemptId!)).submitted_at).toBeNull();
    }));
});

describe.skipIf(!HAS_DB)("대회 시작 경계의 동시 변경 (보안 검토 3번)", () => {
  afterAll(closeTestPool);

  it("트리거는 트랜잭션 시작 시각이 아니라 실제 시각으로 '시작했는지'를 본다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s, { startsInSec: 1 });
      await db.query("SELECT pg_sleep(1.5)"); // 이 트랜잭션의 now()는 아직 시작 전 시각
      await db.query("SAVEPOINT t");
      const err = await addQuestions(db, c, 1, false).then(
        () => null,
        (e: Error) => e.message,
      );
      await db.query("ROLLBACK TO SAVEPOINT t");
      expect(err).toMatch(/already started/);
    }));

  it("출제자가 대회 행을 잡고 있는 동안 응시 시작은 기다렸다가 바뀐 문항 상태를 본다", async () => {
    const { default: Pg } = await import("pg");
    const mk = () => new Pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
    const [setup, sdb, pdb] = [mk(), mk(), mk()];
    await Promise.all([setup.connect(), sdb.connect(), pdb.connect()]);
    const db = setup as unknown as pg.PoolClient;
    const s = await makeUser(db, "setter");
    const p = await makeUser(db, "player");
    const c = await makeContest(db, s);
    try {
      await addQuestions(db, c, 6, true);
      await startContestNow(db, c);
      // 출제자 트랜잭션이 시작 직전에 대회 행을 잠갔다고 본다 (트리거를 거치지 않고 승인 하나를 푸는 상황을 흉내)
      await sdb.query("BEGIN");
      await sdb.query("SELECT 1 FROM qz_contests WHERE id = $1 FOR UPDATE", [c]);
      await sdb.query("ALTER TABLE qz_questions DISABLE TRIGGER qz_questions_locked_after_start");
      await sdb.query(
        "UPDATE qz_questions SET approved = false WHERE id IN (SELECT id FROM qz_questions WHERE contest_id = $1 LIMIT 2)",
        [c],
      );
      await pdb.query("BEGIN");
      let settled = false;
      const started = startAttempt(pdb as unknown as pg.PoolClient, player(p), c).finally(() => (settled = true));
      await new Promise((r) => setTimeout(r, 800));
      expect(settled).toBe(false); // 잠금이 풀릴 때까지 기다린다
      await sdb.query("ALTER TABLE qz_questions ENABLE TRIGGER qz_questions_locked_after_start");
      await sdb.query("COMMIT");
      const r = await started;
      await pdb.query("ROLLBACK");
      // 커밋된 상태(승인 4개)를 보고 막혀야 한다. 커밋 전 상태(승인 6개)를 봤다면 시작됐을 것이다.
      expect(r.message).toMatch(/^막힘.*4개/);
    } finally {
      await sdb.query("ROLLBACK").catch(() => {});
      await pdb.query("ROLLBACK").catch(() => {});
      await setup.query("BEGIN");
      await setup.query("ALTER TABLE qz_questions DISABLE TRIGGER qz_questions_locked_after_start");
      await setup.query("DELETE FROM qz_contests WHERE id = $1", [c]);
      await setup.query("ALTER TABLE qz_questions ENABLE TRIGGER qz_questions_locked_after_start");
      await setup.query("DELETE FROM qz_profiles WHERE user_id = ANY($1)", [[s, p]]);
      await setup.query("DELETE FROM auth.users WHERE id = ANY($1)", [[s, p]]);
      await setup.query("COMMIT");
      await Promise.all([setup.end(), sdb.end(), pdb.end()]);
    }
  }, 20000);
});
