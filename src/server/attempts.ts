import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { blocked, done, type ActionResult } from "@/lib/result";
import { shuffled } from "@/lib/shuffle";
import { ATTEMPT_LIMIT_SEC } from "@/lib/time";
import { isUuid } from "./contests";
import type { Db } from "./db";
import type { Viewer } from "./viewer";

export const MIN_QUESTIONS = 5;
export const MAX_QUESTIONS = 20;

export type MyAttempt = { id: string; startedAt: Date; submittedAt: Date | null; deadline: Date; leaveCount: number };
export type SheetQuestion = { questionId: string; body: string; choices: { value: 1 | 2 | 3 | 4; text: string }[] };
export type AttemptSheet = {
  attemptId: string;
  deadline: Date;
  leaveCount: number;
  submitted: boolean;
  questions: SheetQuestion[];
};

/** 응시를 시작할 수 없는 이유. 시작할 수 있으면 null. (대회 행을 공유 잠금해 출제자의 진행 중인 변경과 줄 세운다) */
export async function whyCannotStart(db: Db, viewer: Viewer | null, contestId: string): Promise<string | null> {
  if (!viewer) return "로그인이 필요합니다.";
  if (viewer.role !== "player") return "응시자만 응시할 수 있습니다.";
  if (!isUuid(contestId)) return "대회를 찾을 수 없습니다.";
  // 대회 행을 공유 잠금한다. 출제자가 문항을 바꾸는 중(FOR UPDATE)이면 커밋까지 기다린다.
  // 검사는 다음 문장에서 해야 커밋된 문항 상태를 본다 (READ COMMITTED는 문장마다 새 스냅숏).
  await db.query("SELECT 1 FROM qz_contests WHERE id = $1 FOR SHARE", [contestId]);
  const r = await db.query<{ before: boolean; ended: boolean; approved: number; mine: boolean }>(
    `SELECT now() < c.starts_at AS before, now() >= c.ends_at AS ended,
            (SELECT count(*)::int FROM qz_questions q WHERE q.contest_id = c.id AND q.approved) AS approved,
            EXISTS (SELECT 1 FROM qz_attempts a WHERE a.contest_id = c.id AND a.player_id = $2) AS mine
     FROM qz_contests c WHERE c.id = $1`,
    [contestId, viewer.userId],
  );
  const c = r.rows[0];
  if (!c) return "대회를 찾을 수 없습니다.";
  if (c.mine) return "이미 응시한 대회입니다.";
  if (c.before) return "아직 시작하지 않은 대회입니다.";
  if (c.ended) return "이미 끝난 대회입니다.";
  if (c.approved < MIN_QUESTIONS || c.approved > MAX_QUESTIONS) {
    return `승인한 문항이 ${c.approved}개라 응시할 수 없습니다 (5~20개 필요).`;
  }
  return null;
}

export async function startAttempt(
  db: Db,
  viewer: Viewer | null,
  contestId: string,
  randInt: (maxExclusive: number) => number = randomInt,
): Promise<ActionResult & { attemptId?: string }> {
  const reason = await whyCannotStart(db, viewer, contestId);
  if (reason) return blocked(reason);

  // UNIQUE(contest_id, player_id)가 동시에 두 번 눌러도 한 번만 들어가게 한다
  const a = await db.query<{ id: string }>(
    `INSERT INTO qz_attempts (contest_id, player_id) VALUES ($1, $2)
     ON CONFLICT (contest_id, player_id) DO NOTHING RETURNING id`,
    [contestId, viewer!.userId],
  );
  if (!a.rows[0]) return blocked("이미 응시한 대회입니다.");
  const attemptId = a.rows[0].id;

  const qs = await db.query<{ id: string }>("SELECT id FROM qz_questions WHERE contest_id = $1 AND approved ORDER BY id", [
    contestId,
  ]);
  const order = shuffled(
    qs.rows.map((q) => q.id),
    randInt,
  );
  const choiceOrders = order.map((): number[] => shuffled([1, 2, 3, 4], randInt));
  await db.query(
    `INSERT INTO qz_attempt_questions (attempt_id, question_id, position, choice_order)
     SELECT $1, q, p::smallint, ARRAY[c1, c2, c3, c4]::smallint[]
     FROM unnest($2::uuid[], $3::int[], $4::int[], $5::int[], $6::int[], $7::int[]) AS t(q, p, c1, c2, c3, c4)`,
    [
      attemptId,
      order,
      order.map((_, i) => i + 1),
      ...[0, 1, 2, 3].map((k) => choiceOrders.map((co) => co[k])),
    ],
  );
  return { ...done("시작: 응시를 시작했습니다. 제한 시간은 5분입니다."), attemptId };
}

export async function getMyAttempt(db: Db, viewer: Viewer | null, contestId: string): Promise<MyAttempt | null> {
  if (!viewer || viewer.role !== "player" || !isUuid(contestId)) return null;
  const r = await db.query(
    `SELECT id, started_at, submitted_at, leave_count, started_at + make_interval(secs => $3) AS deadline
     FROM qz_attempts WHERE contest_id = $1 AND player_id = $2`,
    [contestId, viewer.userId, ATTEMPT_LIMIT_SEC],
  );
  const x = r.rows[0];
  if (!x) return null;
  return { id: x.id, startedAt: x.started_at, submittedAt: x.submitted_at, deadline: x.deadline, leaveCount: x.leave_count };
}

/** 본인 응시의 문항지. 섞인 순서 그대로, 정답 정보 없이. 선택지 value는 섞기 전 번호. */
export async function getAttemptSheet(db: Db, viewer: Viewer | null, contestId: string): Promise<AttemptSheet | null> {
  const mine = await getMyAttempt(db, viewer, contestId);
  if (!mine) return null;
  // correct_choice는 일부러 가져오지 않는다 (DESIGN 6.3절)
  const r = await db.query(
    `SELECT q.id, q.body, q.choices, aq.choice_order
     FROM qz_attempt_questions aq JOIN qz_questions q ON q.id = aq.question_id
     WHERE aq.attempt_id = $1 ORDER BY aq.position`,
    [mine.id],
  );
  return {
    attemptId: mine.id,
    deadline: mine.deadline,
    leaveCount: mine.leaveCount,
    submitted: mine.submittedAt !== null,
    questions: r.rows.map((x) => ({
      questionId: x.id,
      body: x.body,
      choices: (x.choice_order as number[]).map((v) => ({ value: v as 1 | 2 | 3 | 4, text: x.choices[v - 1] })),
    })),
  };
}

/** 화면 이탈 +1. 본인의 미제출 응시만. 새 횟수를 돌려주고, 아니면 null. */
export async function recordLeave(db: Db, viewer: Viewer | null, attemptId: string): Promise<number | null> {
  if (!viewer || viewer.role !== "player" || !isUuid(attemptId)) return null;
  const r = await db.query<{ leave_count: number }>(
    `UPDATE qz_attempts SET leave_count = leave_count + 1
     WHERE id = $1 AND player_id = $2 AND submitted_at IS NULL RETURNING leave_count`,
    [attemptId, viewer.userId],
  );
  return r.rows[0]?.leave_count ?? null;
}

const Answers = z.record(z.string().regex(/^[0-9a-f-]{36}$/i), z.number().int().min(1).max(4));

/**
 * 답안 제출 (DESIGN 6절 표): 응시 잠금 → 검사 → 답안 INSERT → 응시 UPDATE. 한 트랜잭션 안에서.
 * answers: { 문항 id: 섞기 전 선택지 번호 }. 고르지 않은 문항은 빠져도 된다.
 */
export async function submitAttempt(
  db: Db,
  viewer: Viewer | null,
  attemptId: string,
  answers: Record<string, number>,
): Promise<ActionResult> {
  if (!viewer) return blocked("로그인이 필요합니다.");
  if (viewer.role !== "player") return blocked("응시자만 제출할 수 있습니다.");
  if (!isUuid(attemptId)) return blocked("응시를 찾을 수 없습니다.");

  const a = await db.query<{ player_id: string; submitted: boolean; late: boolean }>(
    `SELECT player_id, submitted_at IS NOT NULL AS submitted, now() > started_at + make_interval(secs => $2) AS late
     FROM qz_attempts WHERE id = $1 FOR UPDATE`,
    [attemptId, ATTEMPT_LIMIT_SEC],
  );
  const att = a.rows[0];
  if (!att || att.player_id !== viewer.userId) return blocked("본인의 응시만 제출할 수 있습니다.");
  if (att.submitted) return blocked("이미 제출한 응시입니다.");

  const parsed = Answers.safeParse(answers);
  if (!parsed.success) return blocked("답은 문항마다 1~4번 중 하나여야 합니다.");
  const entries = Object.entries(parsed.data).filter(([q]) => isUuid(q));
  if (entries.length !== Object.keys(parsed.data).length) return blocked("이 응시에 없는 문항이 있습니다.");

  const assigned = await db.query<{ question_id: string }>("SELECT question_id FROM qz_attempt_questions WHERE attempt_id = $1", [
    attemptId,
  ]);
  const allowed = new Set(assigned.rows.map((x) => x.question_id.toLowerCase()));
  if (entries.some(([q]) => !allowed.has(q.toLowerCase()))) return blocked("이 응시에 없는 문항이 있습니다.");

  if (entries.length > 0) {
    await db.query(
      `INSERT INTO qz_responses (attempt_id, question_id, choice)
       SELECT $1, q, c::smallint FROM unnest($2::uuid[], $3::int[]) AS t(q, c)`,
      [attemptId, entries.map(([q]) => q), entries.map(([, c]) => c)],
    );
  }

  const correct = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM qz_responses r JOIN qz_questions q ON q.id = r.question_id
     WHERE r.attempt_id = $1 AND r.choice = q.correct_choice`,
    [attemptId],
  );
  const score = att.late ? 0 : correct.rows[0].n;
  await db.query("UPDATE qz_attempts SET submitted_at = now(), score = $2, is_late = $3 WHERE id = $1", [
    attemptId,
    score,
    att.late,
  ]);

  if (att.late) return { ok: true, message: "지각: 제한 시간(5분)이 지나 0점으로 처리했습니다." };
  return { ok: true, message: `제출: ${assigned.rows.length}문항 중 ${score}문항을 맞혔습니다.` };
}
