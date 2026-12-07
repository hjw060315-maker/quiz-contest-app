import "server-only";
import { z } from "zod";
import { blocked, done, type ActionResult } from "@/lib/result";
import type { Db } from "./db";

const RoleInput = z.object({
  role: z.enum(["setter", "player"]),
  displayName: z.string().trim().min(1).max(30),
});

/** 역할과 표시 이름을 처음 한 번만 정한다 (공고 2.1절). 이미 있으면 막힘. */
export async function chooseRole(
  db: Db,
  userId: string,
  input: { role: string; displayName: string },
): Promise<ActionResult> {
  const parsed = RoleInput.safeParse(input);
  if (!parsed.success) {
    return blocked("역할(출제자 또는 응시자)을 고르고, 표시 이름을 1~30자로 넣어 주세요.");
  }
  const r = await db.query(
    `INSERT INTO qz_profiles (user_id, display_name, role) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO NOTHING RETURNING user_id`,
    [userId, parsed.data.displayName, parsed.data.role],
  );
  if (r.rowCount === 0) return blocked("역할은 이미 정했습니다. 바꿀 수 없습니다.");
  return done("저장: 역할을 정했습니다.");
}
