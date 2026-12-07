"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { failed, type ActionResult } from "@/lib/result";
import { startAttempt, submitAttempt } from "@/server/attempts";
import { withTx } from "@/server/db";
import { getViewer } from "@/server/session";

export async function startAttemptAction(contestId: string): Promise<ActionResult> {
  let r: ActionResult & { attemptId?: string };
  try {
    const viewer = await getViewer();
    r = await withTx((db) => startAttempt(db, viewer, contestId));
  } catch (e) {
    console.error("start attempt failed", (e as Error).message);
    return failed("응시를 시작하지 못했습니다. 잠시 뒤 다시 해 주세요.");
  }
  revalidatePath(`/contests/${contestId}`);
  if (r.ok) redirect(`/contests/${contestId}/attempt`);
  return r;
}

export async function submitAnswersAction(
  contestId: string,
  attemptId: string,
  answers: Record<string, number>,
): Promise<ActionResult> {
  try {
    const viewer = await getViewer();
    // 브라우저가 보낸 값은 형식을 다시 검사한다 (submitAttempt 안의 zod)
    const safe = answers && typeof answers === "object" && !Array.isArray(answers) ? answers : {};
    const r = await withTx((db) => submitAttempt(db, viewer, attemptId, safe));
    revalidatePath(`/contests/${contestId}`);
    return r;
  } catch (e) {
    console.error("submit failed", (e as Error).message);
    return failed("제출하지 못했습니다. 다시 눌러 주세요.");
  }
}
