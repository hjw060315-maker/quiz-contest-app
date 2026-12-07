"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { blocked, failed, type ActionResult } from "@/lib/result";
import { createServerSupabase } from "@/server/supabase";

const Credentials = z.object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(200) });

export async function loginWithPassword(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const parsed = Credentials.safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success) return blocked("이메일과 비밀번호를 넣어 주세요.");

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return blocked("이메일 또는 비밀번호가 틀렸습니다.");
  // 머리글(이름·로그아웃)이 바로 바뀌게 모든 화면의 틀을 새로 그린다
  revalidatePath("/", "layout");
  redirect("/");
}

/** 요청이 들어온 주소(배포 주소)를 만든다. 깃허브 인증 뒤 이 주소로 돌아온다. */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function loginWithGithub(): Promise<ActionResult> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: `${await requestOrigin()}/auth/callback` },
  });
  if (error || !data.url) return failed("깃허브 로그인을 시작하지 못했습니다.");
  redirect(data.url);
}

export async function logoutAction(): Promise<void> {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/");
}
