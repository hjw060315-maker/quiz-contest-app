import "server-only";
import type { Db } from "./db";

export type Role = "setter" | "player";
export type Viewer = { userId: string; role: Role | null; displayName: string | null };

/** 사용자 번호로 역할과 표시 이름을 DB에서 읽는다. 프로필이 없으면 null들. */
export async function loadViewer(db: Db, userId: string): Promise<Viewer> {
  const r = await db.query<{ role: Role; display_name: string }>(
    "SELECT role, display_name FROM qz_profiles WHERE user_id = $1",
    [userId],
  );
  const row = r.rows[0];
  return { userId, role: row?.role ?? null, displayName: row?.display_name ?? null };
}
