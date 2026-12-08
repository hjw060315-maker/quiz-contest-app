import { afterAll, describe, expect, it } from "vitest";
import type { QuestionDraft } from "@/lib/approval";
import { AI_COOLDOWN_SEC, AI_DAILY_LIMIT, AI_MAX_QUESTIONS, insertAiDrafts, reserveAiCall } from "@/server/ai";
import type { Viewer } from "@/server/viewer";
import { addQuestions, closeTestPool, HAS_DB, makeContest, makeUser, startContestNow, withRollback } from "./fixtures";

const setter = (id: string): Viewer => ({ userId: id, role: "setter", displayName: "출제자" });
const d: QuestionDraft = { body: "AI 문항", choices: ["a", "b", "c", "d"], correct: 3, criterion: "", evidence: "x", evidenceSource: "y" };

describe.skipIf(!HAS_DB)("insertAiDrafts", () => {
  afterAll(closeTestPool);

  it("그 대회 setter면 origin=ai, approved=false 초안으로 넣는다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const r = await insertAiDrafts(db, setter(s), c, [d, d]);
      expect(r.ok).toBe(true);
      const rows = (await db.query("SELECT origin, approved FROM qz_questions WHERE contest_id = $1", [c])).rows;
      expect(rows).toEqual([
        { origin: "ai", approved: false },
        { origin: "ai", approved: false },
      ]);
    }));

  it("다른 setter, 시작한 대회는 막힘", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const other = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      expect((await insertAiDrafts(db, setter(other), c, [d])).message).toMatch(/^막힘/);
      await startContestNow(db, c);
      expect((await insertAiDrafts(db, setter(s), c, [d])).message).toMatch(/^막힘/);
      expect((await db.query("SELECT count(*)::int AS n FROM qz_questions WHERE contest_id = $1", [c])).rows[0].n).toBe(0);
    }));
});

describe.skipIf(!HAS_DB)("reserveAiCall: AI 초안 호출 횟수 제한 (보안 검토 2번)", () => {
  afterAll(closeTestPool);
  const backdate = (db: { query: (s: string, p?: unknown[]) => Promise<unknown> }, sec: number) =>
    db.query("UPDATE qz_ai_requests SET requested_at = requested_at - make_interval(secs => $1)", [sec]);

  it("처음은 허용하고 기록을 남기며, 쉬는 시간 안의 두 번째는 막는다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      expect(await reserveAiCall(db, setter(s), c)).toBeNull();
      expect((await db.query("SELECT count(*)::int AS n FROM qz_ai_requests WHERE setter_id = $1", [s])).rows[0].n).toBe(1);
      expect(await reserveAiCall(db, setter(s), c)).toMatch(/초 뒤/);
      await backdate(db, AI_COOLDOWN_SEC + 1);
      expect(await reserveAiCall(db, setter(s), c)).toBeNull();
    }));

  it("하루 한도를 넘으면 막고, 다른 출제자는 따로 센다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const other = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const c2 = await makeContest(db, other);
      await db.query(
        `INSERT INTO qz_ai_requests (setter_id, contest_id, requested_at)
         SELECT $1, $2, now() - make_interval(secs => $3 + g) FROM generate_series(1, $4) g`,
        [s, c, AI_COOLDOWN_SEC, AI_DAILY_LIMIT],
      );
      expect(await reserveAiCall(db, setter(s), c)).toMatch(/하루/);
      expect(await reserveAiCall(db, setter(other), c2)).toBeNull();
    }));

  it("문항이 너무 많은 대회, 다른 출제자의 대회, 시작한 대회는 막는다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const other = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      expect(await reserveAiCall(db, setter(other), c)).toMatch(/출제자만/);
      await addQuestions(db, c, AI_MAX_QUESTIONS, false);
      expect(await reserveAiCall(db, setter(s), c)).toMatch(/문항이 이미/);
      const c3 = await makeContest(db, s);
      await startContestNow(db, c3);
      expect(await reserveAiCall(db, setter(s), c3)).toMatch(/시작/);
    }));
});
