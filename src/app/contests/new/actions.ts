"use server";

import { redirect } from "next/navigation";
import type { ActionResult } from "@/lib/result";
import { createContest } from "@/server/contests";
import { withTx } from "@/server/db";
import { getViewer } from "@/server/session";

export async function createContestAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const viewer = await getViewer();
  const result = await withTx((db) =>
    createContest(db, viewer, {
      title: String(form.get("title") ?? ""),
      starts: String(form.get("starts") ?? ""),
      ends: String(form.get("ends") ?? ""),
    }),
  );
  if (result.ok && result.contestId) redirect(`/contests/${result.contestId}`);
  return result;
}
