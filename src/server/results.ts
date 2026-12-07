import "server-only";
import { REVEAL_DELAY_SEC } from "@/lib/time";
import { isUuid } from "./contests";
import type { Db } from "./db";
import type { Viewer } from "./viewer";

export type MyAnswerRow = { body: string; myChoice: string | null; correctChoice?: string };
export type MyAnswers = { score: number; late: boolean; revealed: boolean; rows: MyAnswerRow[] };
export type LeaderboardRow = { rank: number; name: string; score: number; elapsed: number };
export type AttemptListRow = { name: string; status: "응시 중" | "제출" | "지각"; score: number | null; leaveCount: number };

/**
 * 제출한 본인 응시의 답안. 응시 때 보인 순서대로.
 * 정답은 종료 + 5분(DB 시각) 뒤에만 DB에서 꺼낸다. 그 전에는 쿼리 결과에도 없다.
 */
export async function getMyAnswers(db: Db, viewer: Viewer | null, contestId: string): Promise<MyAnswers | null> {
  if (!viewer || viewer.role !== "player" || !isUuid(contestId)) return null;
  const a = await db.query(
    `SELECT a.id, a.score, a.is_late, now() >= c.ends_at + make_interval(secs => $3) AS revealed
     FROM qz_attempts a JOIN qz_contests c ON c.id = a.contest_id
     WHERE a.contest_id = $1 AND a.player_id = $2 AND a.submitted_at IS NOT NULL`,
    [contestId, viewer.userId, REVEAL_DELAY_SEC],
  );
  const att = a.rows[0];
  if (!att) return null;
  const r = await db.query(
    `SELECT q.body, q.choices[r.choice] AS my_choice,
            CASE WHEN $2 THEN q.choices[q.correct_choice] END AS correct_choice
     FROM qz_attempt_questions aq
     JOIN qz_questions q ON q.id = aq.question_id
     LEFT JOIN qz_responses r ON r.attempt_id = aq.attempt_id AND r.question_id = aq.question_id
     WHERE aq.attempt_id = $1 ORDER BY aq.position`,
    [att.id, att.revealed],
  );
  return {
    score: att.score,
    late: att.is_late,
    revealed: att.revealed,
    rows: r.rows.map((x) =>
      att.revealed
        ? { body: x.body, myChoice: x.my_choice ?? null, correctChoice: x.correct_choice }
        : { body: x.body, myChoice: x.my_choice ?? null },
    ),
  };
}

/** 순위표: 제때 제출한 응시만. 점수 높은 순, 같으면 시간 짧은 순, 같으면 같은 순위. 이메일은 가져오지 않는다. */
export async function getLeaderboard(db: Db, contestId: string): Promise<LeaderboardRow[]> {
  if (!isUuid(contestId)) return [];
  const r = await db.query(
    `SELECT rank() OVER (ORDER BY t.score DESC, t.elapsed ASC)::int AS rank, t.name, t.score, t.elapsed
     FROM (
       SELECT p.display_name AS name, a.score,
              floor(extract(epoch FROM a.submitted_at - a.started_at))::int AS elapsed
       FROM qz_attempts a JOIN qz_profiles p ON p.user_id = a.player_id
       WHERE a.contest_id = $1 AND a.submitted_at IS NOT NULL AND a.is_late = false
     ) t
     ORDER BY rank, t.name`,
    [contestId],
  );
  return r.rows.map((x) => ({ rank: x.rank, name: x.name, score: x.score, elapsed: x.elapsed }));
}

/** 출제자의 응시 목록 (그 대회 setter만, 아니면 null). */
export async function getAttemptList(db: Db, viewer: Viewer | null, contestId: string): Promise<AttemptListRow[] | null> {
  if (!viewer || viewer.role !== "setter" || !isUuid(contestId)) return null;
  const owner = await db.query("SELECT 1 FROM qz_contests WHERE id = $1 AND setter_id = $2", [contestId, viewer.userId]);
  if (owner.rowCount !== 1) return null;
  const r = await db.query(
    `SELECT p.display_name AS name, a.submitted_at IS NOT NULL AS submitted, a.is_late, a.score, a.leave_count
     FROM qz_attempts a JOIN qz_profiles p ON p.user_id = a.player_id
     WHERE a.contest_id = $1 ORDER BY a.started_at, a.id`,
    [contestId],
  );
  return r.rows.map((x) => ({
    name: x.name,
    status: !x.submitted ? "응시 중" : x.is_late ? "지각" : "제출",
    score: x.score,
    leaveCount: x.leave_count,
  }));
}
