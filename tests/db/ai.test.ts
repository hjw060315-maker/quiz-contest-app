import { afterAll, describe, expect, it } from "vitest";
import type { QuestionDraft } from "@/lib/approval";
import { AI_INFLIGHT_SEC, finishAiCall, insertAiDrafts, prepareAiSource, reserveAiCall } from "@/server/ai";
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

describe.skipIf(!HAS_DB)("reserveAiCall: 겹치는 AI 초안 요청만 막고 횟수는 제한하지 않음 (공고 2.5절 2번)", () => {
  afterAll(closeTestPool);

  it("앞 요청이 끝나기 전의 두 번째 요청은 막고, 끝나면 바로 다시 허용한다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      expect(await reserveAiCall(db, setter(s), c)).toBeNull();
      expect(await reserveAiCall(db, setter(s), c)).toMatch(/만드는 중/);
      await finishAiCall(db, setter(s));
      expect(await reserveAiCall(db, setter(s), c)).toBeNull();
    }));

  it("횟수 제한이 없다: 25번 연달아 눌러도 모두 허용한다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      for (let i = 0; i < 25; i++) {
        expect(await reserveAiCall(db, setter(s), c)).toBeNull();
        await finishAiCall(db, setter(s));
      }
    }));

  it("끝 표시 없이 오래된 요청(서버가 도중에 멈춘 경우)은 막지 않는다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      expect(await reserveAiCall(db, setter(s), c)).toBeNull();
      await db.query("UPDATE qz_ai_requests SET requested_at = requested_at - make_interval(secs => $1)", [AI_INFLIGHT_SEC + 1]);
      expect(await reserveAiCall(db, setter(s), c)).toBeNull();
    }));

  it("다른 출제자의 대회, 시작한 대회는 막는다. 다른 출제자의 진행 중 요청과는 무관하다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const other = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const c2 = await makeContest(db, other);
      expect(await reserveAiCall(db, setter(other), c)).toMatch(/출제자만/);
      expect(await reserveAiCall(db, setter(s), c)).toBeNull();
      expect(await reserveAiCall(db, setter(other), c2)).toBeNull();
      const c3 = await makeContest(db, s);
      await startContestNow(db, c3);
      expect(await reserveAiCall(db, setter(s), c3)).toMatch(/시작/);
    }));
});

describe.skipIf(!HAS_DB)("prepareAiSource (rules-reviewer 지적 5)", () => {
  afterAll(closeTestPool);

  it("자료 칸이 빈 채로 AI 초안을 누르면 실패만 알리고, 승인 문항과 자료는 그대로 둔다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      await addQuestions(db, c, 2, true);
      const r = await prepareAiSource(db, setter(s), c, "   ");
      expect(r.ok).toBe(false);
      expect(r.message.startsWith("실패")).toBe(true);
      expect(r.message).toContain("손으로");
      const n = (await db.query("SELECT count(*) FILTER (WHERE approved)::int n FROM qz_questions WHERE contest_id = $1", [c])).rows[0].n;
      expect(n).toBe(2);
      const src = (await db.query("SELECT source_text FROM qz_contests WHERE id = $1", [c])).rows[0].source_text;
      expect(src).toBe("자료 문장 하나. 자료 문장 둘.");
    }));

  it("자료가 있으면 저장하고 ok", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const r = await prepareAiSource(db, setter(s), c, "새 자료 문장.");
      expect(r.ok).toBe(true);
      const src = (await db.query("SELECT source_text FROM qz_contests WHERE id = $1", [c])).rows[0].source_text;
      expect(src).toBe("새 자료 문장.");
    }));
});
