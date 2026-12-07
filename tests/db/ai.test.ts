import { afterAll, describe, expect, it } from "vitest";
import type { QuestionDraft } from "@/lib/approval";
import { insertAiDrafts } from "@/server/ai";
import type { Viewer } from "@/server/viewer";
import { closeTestPool, HAS_DB, makeContest, makeUser, startContestNow, withRollback } from "./fixtures";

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
