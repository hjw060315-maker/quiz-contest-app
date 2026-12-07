"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { blocked, type ActionResult } from "@/lib/result";
import { withTx } from "@/server/db";
import { chooseRole } from "@/server/profiles";
import { getViewer } from "@/server/session";

export async function chooseRoleAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const viewer = await getViewer();
  if (!viewer) return blocked("로그인이 필요합니다.");
  const result = await withTx((db) =>
    chooseRole(db, viewer.userId, {
      role: String(form.get("role") ?? ""),
      displayName: String(form.get("displayName") ?? ""),
    }),
  );
  if (!result.ok) return result;
  // 모든 화면이 함께 쓰는 머리글(이름·로그아웃)을 새로 그리게 한다
  revalidatePath("/", "layout");
  redirect("/");
}
