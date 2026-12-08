import { afterAll, describe, expect, it } from "vitest";
import { addQuestions, closeTestPool, dbError, HAS_DB, makeContest, makeUser, startContestNow, withRollback } from "./fixtures";

const TABLES = ["qz_profiles", "qz_contests", "qz_questions", "qz_attempts", "qz_attempt_questions", "qz_responses", "qz_ai_requests"];

describe.skipIf(!HAS_DB)("DB 스키마와 안전장치 (DESIGN 3.3절)", () => {
  afterAll(closeTestPool);

  it("역할은 바꿀 수 없다", () =>
    withRollback(async (db) => {
      const u = await makeUser(db, "player");
      expect(await dbError(db, "UPDATE qz_profiles SET role = 'setter' WHERE user_id = $1", [u])).not.toBeNull();
    }));

  it("역할은 setter 또는 player만", () =>
    withRollback(async (db) => {
      const u = await makeUser(db, null);
      expect(await dbError(db, "INSERT INTO qz_profiles (user_id, display_name, role) VALUES ($1, 'x', 'admin')", [u])).not.toBeNull();
    }));

  it("대회 길이 5분은 거부", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      expect(await dbError(db, "INSERT INTO qz_contests (setter_id, title, starts_at, ends_at) VALUES ($1, 't', now() + interval '1 hour', now() + interval '65 minutes')", [s])).not.toBeNull();
    }));

  it("같은 대회에 같은 응시자가 두 번 응시할 수 없다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const p = await makeUser(db, "player");
      const c = await makeContest(db, s);
      await db.query("INSERT INTO qz_attempts (contest_id, player_id) VALUES ($1, $2)", [c, p]);
      expect(await dbError(db, "INSERT INTO qz_attempts (contest_id, player_id) VALUES ($1, $2)", [c, p])).not.toBeNull();
    }));

  it("정답 번호 5, 선택지 3개는 거부", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      expect(await dbError(db, "INSERT INTO qz_questions (contest_id, body, choices, correct_choice) VALUES ($1, 'q', '{a,b,c,d}', 5)", [c])).not.toBeNull();
      expect(await dbError(db, "INSERT INTO qz_questions (contest_id, body, choices, correct_choice) VALUES ($1, 'q', '{a,b,c}', 1)", [c])).not.toBeNull();
    }));

  it("시작 전 대회는 문항을 넣고 고칠 수 있다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const [q] = await addQuestions(db, c, 1, false);
      expect(await dbError(db, "UPDATE qz_questions SET approved = true, body = 'new' WHERE id = $1", [q])).toBeNull();
    }));

  it("시작한 대회는 문항 추가·수정·삭제·승인 변경과 시각 변경을 거부", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const c = await makeContest(db, s);
      const [q] = await addQuestions(db, c, 1, false);
      await startContestNow(db, c);
      expect(await dbError(db, "INSERT INTO qz_questions (contest_id, body, choices, correct_choice) VALUES ($1, 'q', '{a,b,c,d}', 1)", [c])).not.toBeNull();
      expect(await dbError(db, "UPDATE qz_questions SET body = 'x' WHERE id = $1", [q])).not.toBeNull();
      expect(await dbError(db, "UPDATE qz_questions SET approved = true WHERE id = $1", [q])).not.toBeNull();
      expect(await dbError(db, "DELETE FROM qz_questions WHERE id = $1", [q])).not.toBeNull();
      expect(await dbError(db, "UPDATE qz_contests SET starts_at = starts_at + interval '1 hour' WHERE id = $1", [c])).not.toBeNull();
      expect(await dbError(db, "UPDATE qz_contests SET ends_at = ends_at + interval '1 minute' WHERE id = $1", [c])).not.toBeNull();
      expect(await dbError(db, "UPDATE qz_contests SET title = 'x' WHERE id = $1", [c])).not.toBeNull();
    }));

  it("제출한 응시의 점수와 답안은 바꿀 수 없다", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const p = await makeUser(db, "player");
      const c = await makeContest(db, s);
      const [q] = await addQuestions(db, c, 1);
      await startContestNow(db, c);
      const a = (await db.query("INSERT INTO qz_attempts (contest_id, player_id) VALUES ($1, $2) RETURNING id", [c, p])).rows[0].id;
      await db.query("INSERT INTO qz_attempt_questions (attempt_id, question_id, position, choice_order) VALUES ($1, $2, 1, '{1,2,3,4}')", [a, q]);
      await db.query("UPDATE qz_attempts SET submitted_at = now(), score = 0, is_late = false WHERE id = $1", [a]);
      expect(await dbError(db, "UPDATE qz_attempts SET score = 5 WHERE id = $1", [a])).not.toBeNull();
      expect(await dbError(db, "UPDATE qz_attempts SET leave_count = 0 WHERE id = $1", [a])).not.toBeNull();
      expect(await dbError(db, "INSERT INTO qz_responses (attempt_id, question_id, choice) VALUES ($1, $2, 1)", [a, q])).not.toBeNull();
    }));

  it("답안은 그 응시에 배정된 문항에만, 선택은 1~4", () =>
    withRollback(async (db) => {
      const s = await makeUser(db, "setter");
      const p = await makeUser(db, "player");
      const c = await makeContest(db, s);
      const [q1, q2] = await addQuestions(db, c, 2);
      await startContestNow(db, c);
      const a = (await db.query("INSERT INTO qz_attempts (contest_id, player_id) VALUES ($1, $2) RETURNING id", [c, p])).rows[0].id;
      await db.query("INSERT INTO qz_attempt_questions (attempt_id, question_id, position, choice_order) VALUES ($1, $2, 1, '{1,2,3,4}')", [a, q1]);
      expect(await dbError(db, "INSERT INTO qz_responses (attempt_id, question_id, choice) VALUES ($1, $2, 1)", [a, q2])).not.toBeNull();
      expect(await dbError(db, "INSERT INTO qz_responses (attempt_id, question_id, choice) VALUES ($1, $2, 5)", [a, q1])).not.toBeNull();
      expect(await dbError(db, "INSERT INTO qz_responses (attempt_id, question_id, choice) VALUES ($1, $2, 2)", [a, q1])).toBeNull();
    }));

  it.each(["anon", "authenticated"])("%s 역할은 qz_ 테이블을 읽거나 쓸 수 없다", (role) =>
    withRollback(async (db) => {
      for (const t of TABLES) {
        expect(await dbError(db, `SET LOCAL ROLE ${role}; SELECT * FROM ${t} LIMIT 1`), `${role} SELECT ${t}`).toMatch(/permission denied/);
        await db.query("RESET ROLE");
      }
    }));

  it("qz_ 테이블 7개(공고 6개 + 추가한 qz_ai_requests) 모두 RLS가 켜져 있다", () =>
    withRollback(async (db) => {
      const r = await db.query(
        "SELECT relname, relrowsecurity FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname LIKE 'qz\\_%' ORDER BY relname",
      );
      expect(r.rows.map((x) => x.relname).sort()).toEqual([...TABLES].sort());
      expect(r.rows.every((x) => x.relrowsecurity)).toBe(true);
    }));
});
