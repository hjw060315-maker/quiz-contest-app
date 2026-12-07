import "server-only";
import { redirect } from "next/navigation";
import { withDb } from "./db";
import { createServerSupabase } from "./supabase";
import { loadViewer, type Role, type Viewer } from "./viewer";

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

/** 로그인과 역할이 필요한 화면에서 부른다. 없으면 로그인 또는 역할 선택 화면으로 보낸다. */
export async function requireViewer(): Promise<Viewer & { role: Role; displayName: string }> {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  if (!viewer.role || !viewer.displayName) redirect("/onboarding");
  return viewer as Viewer & { role: Role; displayName: string };
}
