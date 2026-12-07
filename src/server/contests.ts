import "server-only";
import { z } from "zod";
import { blocked, done, type ActionResult } from "@/lib/result";
import { checkContestWindow, parseContestTime, REVEAL_DELAY_SEC } from "@/lib/time";
import type { Db } from "./db";
import type { Viewer } from "./viewer";

export type ContestStatus = "before" | "running" | "ended";
export type ContestSummary = { id: string; title: string; startsAt: Date; endsAt: Date; status: ContestStatus };
export type Contest = ContestSummary & { setterId: string; revealAt: Date; sourceText: string; revealed: boolean };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID_RE.test(s);

/** 판단에 쓰는 "지금" = DB 시각 */
export async function dbNow(db: Db): Promise<Date> {
  return (await db.query<{ now: Date }>("SELECT now() AS now")).rows[0].now;
}

const STATUS_SQL = `CASE WHEN now() < starts_at THEN 'before' WHEN now() < ends_at THEN 'running' ELSE 'ended' END`;

const ContestInput = z.object({
  title: z.string().trim().min(1).max(100),
  starts: z.string().max(40),
  ends: z.string().max(40),
});

export async function createContest(
  db: Db,
  viewer: Viewer | null,
  input: { title: string; starts: string; ends: string },
): Promise<ActionResult & { contestId?: string }> {
  if (!viewer) return blocked("로그인이 필요합니다.");
  if (viewer.role !== "setter") return blocked("출제자만 대회를 개최할 수 있습니다.");

  const parsed = ContestInput.safeParse(input);
  if (!parsed.success) return blocked("대회 이름(1~100자)과 시작·종료 시각을 넣어 주세요.");
  const starts = parseContestTime(parsed.data.starts);
  const ends = parseContestTime(parsed.data.ends);
  if (!starts || !ends) return blocked("시각 형식이 올바르지 않습니다. 예: 2026-12-15T09:00");

  const reason = checkContestWindow(starts, ends, await dbNow(db));
  if (reason) return blocked(reason);

  const r = await db.query<{ id: string }>(
    "INSERT INTO qz_contests (setter_id, title, starts_at, ends_at) VALUES ($1, $2, $3, $4) RETURNING id",
    [viewer.userId, parsed.data.title, starts, ends],
  );
  return { ...done("저장: 대회를 개최했습니다."), contestId: r.rows[0].id };
}

/** 첫 화면 대회 목록. 시작 전·진행 중·끝난 대회 모두, 개수 제한 없음 (공고 2.6.1항). */
export async function listContests(db: Db): Promise<ContestSummary[]> {
  const r = await db.query(
    `SELECT id, title, starts_at, ends_at, ${STATUS_SQL} AS status FROM qz_contests ORDER BY starts_at DESC, id`,
  );
  return r.rows.map((x) => ({ id: x.id, title: x.title, startsAt: x.starts_at, endsAt: x.ends_at, status: x.status }));
}

export async function getContest(db: Db, id: string): Promise<Contest | null> {
  if (!isUuid(id)) return null;
  const r = await db.query(
    `SELECT id, setter_id, title, starts_at, ends_at, source_text, ${STATUS_SQL} AS status,
            ends_at + make_interval(secs => $2) AS reveal_at,
            now() >= ends_at + make_interval(secs => $2) AS revealed
     FROM qz_contests WHERE id = $1`,
    [id, REVEAL_DELAY_SEC],
  );
  const x = r.rows[0];
  if (!x) return null;
  return {
    id: x.id,
    setterId: x.setter_id,
    title: x.title,
    startsAt: x.starts_at,
    endsAt: x.ends_at,
    status: x.status,
    revealAt: x.reveal_at,
    revealed: x.revealed,
    sourceText: x.source_text,
  };
}
