import { afterAll, describe, expect, it } from "vitest";
import type { QuestionDraft } from "@/lib/approval";
import {
  approveQuestion,
  deleteQuestion,
  listQuestionsForSetter,
  saveQuestion,
  saveSource,
  unapproveQuestion,
} from "@/server/questions";
import type { Viewer } from "@/server/viewer";
import { addQuestions, closeTestPool, HAS_DB, makeContest, makeUser, startContestNow, withRollback } from "./fixtures";

const setter = (id: string): Viewer => ({ userId: id, role: "setter", displayName: "출제자" });
const player = (id: string): Viewer => ({ userId: id, role: "player", displayName: "응시자" });

const good: QuestionDraft = {
  body: "자료에 나온 첫 문장은?",
  choices: ["하나", "둘", "셋", "넷"],
  correct: 1,
  criterion: "",
  evidence: "자료 문장 하나.",
  evidenceSource: "시험 자료 1문단",
};

async function approvedOf(db: { query: (s: string, p: unknown[]) => Promise<{ rows: { approved: boolean }[] }> }, id: string) {
  return (await db.query("SELECT approved FROM qz_questions WHERE id = $1", [id])).rows[0]?.approved;
}

describe.skipIf(!HAS_DB)("문항과 승인 (공고 2.2절, 2.5절)", () => {
  afterAll(closeTestPool);

  it("선택지나 본문이 빈 문항은 저장하지 않고 막힘을 알린다 (rules-reviewer 지적 3, 공고 2.4절)", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const r1 = await saveQuestion(db, setter(s), c, { ...good, choices: ["하나", "둘", "셋", "  "] });
      const r2 = await saveQuestion(db, setter(s), c, { ...good, body: " " });
      expect(r1.ok).toBe(false);
      expect(r1.message.startsWith("막힘")).toBe(true);
      expect(r2.message.startsWith("막힘")).toBe(true);
      const n = (await db.query("SELECT count(*)::int n FROM qz_questions WHERE contest_id = $1", [c])).rows[0].n;
      expect(n).toBe(0);
    }));

  it("대회 setter는 문항을 저장하고, 조건을 지킨 문항을 승인할 수 있다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const r = await saveQuestion(db, setter(s), c, good);
      expect(r.ok).toBe(true);
      const id = (await db.query("SELECT id FROM qz_questions WHERE contest_id = $1", [c])).rows[0].id;
      expect(await approvedOf(db, id)).toBe(false);
      expect((await approveQuestion(db, setter(s), id)).ok).toBe(true);
      expect(await approvedOf(db, id)).toBe(true);
    }));

  it("다른 setter와 player는 저장·승인·삭제가 막힌다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const other = await makeUser(db, "setter");
      const p = await makeUser(db, "player");
      const c = await makeContest(db, s);
      const [q] = await addQuestions(db, c, 1, false);
      for (const v of [setter(other), player(p)]) {
        expect((await saveQuestion(db, v, c, good)).message).toMatch(/^막힘/);
        expect((await saveQuestion(db, v, c, good, q)).message).toMatch(/^막힘/);
        expect((await approveQuestion(db, v, q)).message).toMatch(/^막힘/);
        expect((await deleteQuestion(db, v, q)).message).toMatch(/^막힘/);
        expect((await saveSource(db, v, c, "새 자료")).message).toMatch(/^막힘/);
      }
      const n = (await db.query("SELECT count(*)::int AS n FROM qz_questions WHERE contest_id = $1", [c])).rows[0].n;
      expect(n).toBe(1);
      expect(await approvedOf(db, q)).toBe(false);
    }));

  it("근거가 자료에 없는 문항은 승인이 막히고 approved는 false로 남는다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      await saveQuestion(db, setter(s), c, { ...good, evidence: "자료에 없는 문장." });
      const id = (await db.query("SELECT id FROM qz_questions WHERE contest_id = $1", [c])).rows[0].id;
      const r = await approveQuestion(db, setter(s), id);
      expect(r.message).toMatch(/^막힘.*근거/);
      expect(await approvedOf(db, id)).toBe(false);
    }));

  it("최상급 표현이 있는데 판단 기준이 없으면 승인이 막힌다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      await saveQuestion(db, setter(s), c, { ...good, body: "가장 먼저 나온 문장은?" });
      const id = (await db.query("SELECT id FROM qz_questions WHERE contest_id = $1", [c])).rows[0].id;
      expect((await approveQuestion(db, setter(s), id)).message).toMatch(/^막힘.*판단 기준/);
    }));

  it("승인한 문항을 고치면 다시 초안(approved=false)이 된다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const [q] = await addQuestions(db, c, 1, true);
      const r = await saveQuestion(db, setter(s), c, { ...good, body: "고친 본문" }, q);
      expect(r.ok).toBe(true);
      const row = (await db.query("SELECT body, approved FROM qz_questions WHERE id = $1", [q])).rows[0];
      expect(row).toEqual({ body: "고친 본문", approved: false });
    }));

  it("이미 승인한 문항을 다시 승인하면 막힘, 승인 취소는 된다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const [q] = await addQuestions(db, c, 1, true);
      expect((await approveQuestion(db, setter(s), q)).message).toMatch(/^막힘/);
      expect((await unapproveQuestion(db, setter(s), q)).ok).toBe(true);
      expect(await approvedOf(db, q)).toBe(false);
      expect((await unapproveQuestion(db, setter(s), q)).message).toMatch(/^막힘/);
    }));

  it("다른 대회 id로 남의 문항을 고칠 수 없다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const other = await makeUser(db, "setter");
      const c1 = await makeContest(db, s);
      const c2 = await makeContest(db, other);
      const [q] = await addQuestions(db, c1, 1, false);
      expect((await saveQuestion(db, setter(other), c2, good, q)).message).toMatch(/^막힘/);
      expect((await db.query("SELECT body FROM qz_questions WHERE id = $1", [q])).rows[0].body).toBe("문항 1");
    }));

  it("시작한 대회에서는 모든 변경이 서버 검사에서 막힌다 (트리거 오류가 나가지 않음)", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const [a, b] = await addQuestions(db, c, 2, false);
      await db.query("UPDATE qz_questions SET approved = true WHERE id = $1", [b]);
      await startContestNow(db, c);
      const results = [
        await saveQuestion(db, setter(s), c, good),
        await saveQuestion(db, setter(s), c, good, a),
        await deleteQuestion(db, setter(s), a),
        await approveQuestion(db, setter(s), a),
        await unapproveQuestion(db, setter(s), b),
        await saveSource(db, setter(s), c, "새 자료"),
      ];
      for (const r of results) {
        expect(r.message).toMatch(/^막힘: 대회가 시작되어/);
      }
    }));

  it("자료 저장과 문항 삭제 (시작 전 setter)", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      expect((await saveSource(db, setter(s), c, "새 자료 본문")).ok).toBe(true);
      expect((await db.query("SELECT source_text FROM qz_contests WHERE id = $1", [c])).rows[0].source_text).toBe("새 자료 본문");
      const [q] = await addQuestions(db, c, 1, false);
      expect((await deleteQuestion(db, setter(s), q)).ok).toBe(true);
      expect((await db.query("SELECT count(*)::int AS n FROM qz_questions WHERE id = $1", [q])).rows[0].n).toBe(0);
    }));

  it("잘못된 입력(선택지 개수, 정답 번호, 빈 본문)은 막힘", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      expect((await saveQuestion(db, setter(s), c, { ...good, choices: ["a", "b", "c"] })).message).toMatch(/^막힘/);
      expect((await saveQuestion(db, setter(s), c, { ...good, correct: 5 })).message).toMatch(/^막힘/);
      expect((await saveQuestion(db, setter(s), c, { ...good, body: "  " })).message).toMatch(/^막힘/);
      expect((await saveQuestion(db, setter(s), "not-a-uuid", good)).message).toMatch(/^막힘/);
    }));

  it("listQuestionsForSetter: 그 대회 setter만 볼 수 있다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const other = await makeUser(db, "setter");
      const p = await makeUser(db, "player");
      const c = await makeContest(db, s);
      await addQuestions(db, c, 2, false);
      const mine = await listQuestionsForSetter(db, setter(s), c);
      expect(mine?.length).toBe(2);
      expect(mine?.find((q) => q.body === "문항 1")).toMatchObject({ body: "문항 1", correct: 1, approved: false });
      expect(await listQuestionsForSetter(db, setter(other), c)).toBeNull();
      expect(await listQuestionsForSetter(db, player(p), c)).toBeNull();
      expect(await listQuestionsForSetter(db, null, c)).toBeNull();
    }));
  it("승인한 뒤 자료에서 근거 문장을 지우면 그 문항은 승인이 풀린다 (보안 검토 1번)", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s, { source: "자료 문장 하나. 가짜 근거 문장." });
      await saveQuestion(db, setter(s), c, { ...good, evidence: "가짜 근거 문장." });
      const id = (await db.query("SELECT id FROM qz_questions WHERE contest_id = $1", [c])).rows[0].id;
      expect((await approveQuestion(db, setter(s), id)).ok).toBe(true);
      await saveQuestion(db, setter(s), c, good);
      const keep = (await db.query("SELECT id FROM qz_questions WHERE contest_id = $1 AND id <> $2", [c, id])).rows[0].id;
      expect((await approveQuestion(db, setter(s), keep)).ok).toBe(true);
      const r = await saveSource(db, setter(s), c, "자료 문장 하나.");
      expect(r.message).toMatch(/^저장:.*1개/);
      expect(await approvedOf(db, id)).toBe(false);
      expect(await approvedOf(db, keep)).toBe(true); // 근거가 남아 있는 문항은 그대로
    }));
});
