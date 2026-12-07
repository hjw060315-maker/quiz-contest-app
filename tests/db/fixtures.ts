// DB 시험 도우미. 시험마다 BEGIN → ... → ROLLBACK 하므로 DB에 아무것도 남지 않는다.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import pg from "pg";

if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");

export const HAS_DB = Boolean(process.env.DATABASE_URL);

let pool: pg.Pool | null = null;
function getTestPool(): pg.Pool {
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 2 });
  return pool;
}

export async function closeTestPool(): Promise<void> {
  await pool?.end();
  pool = null;
}

export async function withRollback(fn: (db: pg.PoolClient) => Promise<void>): Promise<void> {
  const db = await getTestPool().connect();
  try {
    await db.query("BEGIN");
    await fn(db);
  } finally {
    await db.query("ROLLBACK").catch(() => {});
    db.release();
  }
}

/** 오류가 나야 하는 SQL. 트랜잭션이 깨지지 않게 SAVEPOINT 안에서 실행하고 오류 메시지를 돌려준다. */
export async function dbError(db: pg.PoolClient, sql: string, params: unknown[] = []): Promise<string | null> {
  await db.query("SAVEPOINT t");
  try {
    await db.query(sql, params);
    await db.query("RELEASE SAVEPOINT t");
    return null;
  } catch (e) {
    await db.query("ROLLBACK TO SAVEPOINT t");
    return (e as Error).message;
  }
}

export async function makeUser(
  db: pg.PoolClient,
  role: "setter" | "player" | null,
  name = role === "setter" ? "출제자" : "응시자",
): Promise<string> {
  const id = randomUUID();
  await db.query("INSERT INTO auth.users (id, email, aud, role) VALUES ($1, $2, 'authenticated', 'authenticated')", [
    id,
    `test-${id}@example.test`,
  ]);
  if (role) {
    await db.query("INSERT INTO qz_profiles (user_id, display_name, role) VALUES ($1, $2, $3)", [id, name, role]);
  }
  return id;
}

export async function makeContest(
  db: pg.PoolClient,
  setterId: string,
  opts: { startsInSec?: number; lengthSec?: number; source?: string } = {},
): Promise<string> {
  const { startsInSec = 60, lengthSec = 600, source = "자료 문장 하나. 자료 문장 둘." } = opts;
  const r = await db.query(
    `INSERT INTO qz_contests (setter_id, title, starts_at, ends_at, source_text)
     VALUES ($1, '시험 대회', now() + make_interval(secs => $2), now() + make_interval(secs => $2 + $3), $4)
     RETURNING id`,
    [setterId, startsInSec, lengthSec, source],
  );
  return r.rows[0].id;
}

/** 문항 n개. 정답은 모두 1번, 선택지는 "정답 k", "오답 k-2" 등. */
export async function addQuestions(db: pg.PoolClient, contestId: string, n: number, approved = true): Promise<string[]> {
  const ids: string[] = [];
  for (let k = 1; k <= n; k++) {
    const r = await db.query(
      `INSERT INTO qz_questions (contest_id, body, choices, correct_choice, approved, evidence, evidence_source)
       VALUES ($1, $2, $3, 1, $4, '자료 문장 하나.', '시험 자료') RETURNING id`,
      [contestId, `문항 ${k}`, [`정답 ${k}`, `오답 ${k}-2`, `오답 ${k}-3`, `오답 ${k}-4`], approved],
    );
    ids.push(r.rows[0].id);
  }
  return ids;
}

/** 대회를 시작시킨다 (시작 1분 전으로). 바꾸기 전 값이 미래라 트리거가 허용한다. */
export async function startContestNow(db: pg.PoolClient, contestId: string): Promise<void> {
  await db.query("UPDATE qz_contests SET starts_at = now() - interval '1 minute' WHERE id = $1", [contestId]);
}
