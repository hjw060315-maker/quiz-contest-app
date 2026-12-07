import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/redirect";
import { withDb } from "@/server/db";
import { createServerSupabase } from "@/server/supabase";
import { loadViewer } from "@/server/viewer";

// 깃허브 인증 뒤 돌아오는 곳. 코드를 세션으로 바꾸고, 역할이 없으면 역할 선택 화면으로.
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const origin = url.origin;
  // 깃허브나 Supabase가 오류로 돌려보낸 경우에도 code가 없다
  if (!code) return NextResponse.redirect(`${origin}/login?error=github`);

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    console.error("github login exchange failed", error?.message);
    return NextResponse.redirect(`${origin}/login?error=github`);
  }

  const viewer = await withDb((db) => loadViewer(db, data.user.id));
  const next = viewer.role ? safeNext(url.searchParams.get("next")) : "/onboarding";
  return NextResponse.redirect(`${origin}${next}`);
}
