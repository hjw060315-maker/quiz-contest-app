"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { QuestionDraft } from "@/lib/approval";
import { failed, type ActionResult } from "@/lib/result";
import { withTx, type Db } from "@/server/db";
import {
  approveQuestion,
  deleteQuestion,
  saveQuestion,
  saveSource,
  unapproveQuestion,
} from "@/server/questions";
import { getViewer } from "@/server/session";
import type { Viewer } from "@/server/viewer";

/** 로그인 사용자를 서버에서 다시 확인하고, 한 트랜잭션 안에서 동작을 돌린다. 예기치 않은 오류는 「실패」로. */
async function run(contestId: string, fn: (db: Db, viewer: Viewer | null) => Promise<ActionResult>): Promise<ActionResult> {
  try {
    const viewer = await getViewer();
    const result = await withTx((db) => fn(db, viewer));
    revalidatePath(`/contests/${contestId}`);
    return result;
  } catch (e) {
    console.error("setter action failed", (e as Error).message);
    return failed("저장하지 못했습니다. 잠시 뒤 다시 해 주세요.");
  }
}

function draftFrom(form: FormData): QuestionDraft {
  const s = (k: string) => String(form.get(k) ?? "");
  return {
    body: s("body"),
    choices: [s("choice1"), s("choice2"), s("choice3"), s("choice4")],
    correct: Number(s("correct")),
    criterion: s("criterion"),
    evidence: s("evidence"),
    evidenceSource: s("evidenceSource"),
  };
}

export async function saveSourceAction(contestId: string, form: FormData): Promise<ActionResult> {
  return run(contestId, (db, v) => saveSource(db, v, contestId, String(form.get("source") ?? "")));
}

export async function addQuestionAction(contestId: string, form: FormData): Promise<ActionResult> {
  return run(contestId, (db, v) => saveQuestion(db, v, contestId, draftFrom(form)));
}

/** 고치기 화면에서 저장. 성공하면 대회 화면으로 돌아간다. */
export async function editQuestionAction(contestId: string, questionId: string, form: FormData): Promise<ActionResult> {
  const r = await run(contestId, (db, v) => saveQuestion(db, v, contestId, draftFrom(form), questionId));
  if (r.ok) redirect(`/contests/${contestId}`);
  return r;
}

export async function approveAction(contestId: string, questionId: string): Promise<ActionResult> {
  return run(contestId, (db, v) => approveQuestion(db, v, questionId));
}

export async function unapproveAction(contestId: string, questionId: string): Promise<ActionResult> {
  return run(contestId, (db, v) => unapproveQuestion(db, v, questionId));
}

export async function deleteAction(contestId: string, questionId: string): Promise<ActionResult> {
  return run(contestId, (db, v) => deleteQuestion(db, v, questionId));
}
