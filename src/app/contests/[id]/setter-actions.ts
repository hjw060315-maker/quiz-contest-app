"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { QuestionDraft } from "@/lib/approval";
import { blocked, failed, type ActionResult } from "@/lib/result";
import { AI_FAILED, AiError, finishAiCall, generateDrafts, insertAiDrafts, prepareAiSource, reserveAiCall } from "@/server/ai";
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
const SAVE_FAILED = "저장하지 못했습니다. 잠시 뒤 다시 해 주세요.";

async function run(contestId: string, fn: (db: Db, viewer: Viewer | null) => Promise<ActionResult>): Promise<ActionResult> {
  try {
    const viewer = await getViewer();
    const result = await withTx((db) => fn(db, viewer));
    revalidatePath(`/contests/${contestId}`);
    return result;
  } catch (e) {
    console.error("setter action failed", (e as Error).message);
    return failed(SAVE_FAILED);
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

/**
 * AI 초안: 지금 칸의 글을 자료로 저장하고(권한 검사 포함), 트랜잭션 밖에서 AI를 부른 뒤, 초안을 넣는다.
 * 어떤 실패든 「실패: … 손으로 넣어 주세요」로 알린다 (DESIGN 7절).
 */
export async function aiDraftAction(contestId: string, form: FormData): Promise<ActionResult> {
  const source = String(form.get("source") ?? "");
  // AI 경로에서 예기치 않게 실패하면 손으로 넣으라는 안내를 붙인다 (공고 2.5절, rules-reviewer 지적 5)
  const aiRun = async (fn: (db: Db, viewer: Viewer | null) => Promise<ActionResult>) => {
    const r = await run(contestId, fn);
    return r.message === failed(SAVE_FAILED).message ? failed(AI_FAILED) : r;
  };
  const saved = await aiRun((db, v) => prepareAiSource(db, v, contestId, source));
  if (!saved.ok) return saved;
  // 같은 출제자의 AI 요청이 겹치지 않게 기록을 남긴다 (횟수 제한은 없음, 공고 2.5절 2번)
  const reserved = await aiRun(async (db, v) => {
    const why = await reserveAiCall(db, v, contestId);
    return why ? blocked(why) : { ok: true, message: "" };
  });
  if (!reserved.ok) return reserved;
  try {
    let drafts;
    try {
      drafts = await generateDrafts(source);
    } catch (e) {
      console.error("ai draft failed", e instanceof AiError ? e.message : (e as Error).name);
      return failed(AI_FAILED);
    }
    return await aiRun((db, v) => insertAiDrafts(db, v, contestId, drafts));
  } finally {
    // 성공이든 실패든 끝났다고 표시해 다음 요청을 바로 받는다
    await run(contestId, async (db, v) => {
      await finishAiCall(db, v);
      return { ok: true, message: "" };
    });
  }
}
