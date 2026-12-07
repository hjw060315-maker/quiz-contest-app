"use server";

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
  redirect("/");
}
