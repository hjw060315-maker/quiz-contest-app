import "server-only";
import { withDb } from "./db";
import { createServerSupabase } from "./supabase";
import { loadViewer, type Viewer } from "./viewer";

export type { Viewer, Role } from "./viewer";

/**
 * 지금 요청의 사용자. 브라우저가 보낸 사용자 번호나 역할은 쓰지 않고,
 * 세션 토큰을 Supabase Auth에 확인(getUser)한 뒤 역할은 DB에서 읽는다.
 */
export async function getViewer(): Promise<Viewer | null> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return withDb((db) => loadViewer(db, data.user.id));
}
