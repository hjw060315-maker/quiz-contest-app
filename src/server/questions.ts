import "server-only";
import { z } from "zod";
import { checkApproval, type QuestionDraft } from "@/lib/approval";
import { blocked, done, type ActionResult } from "@/lib/result";
import { isUuid } from "./contests";
import type { Db } from "./db";
import type { Viewer } from "./viewer";

export type SetterQuestion = QuestionDraft & { id: string; approved: boolean; origin: "manual" | "ai" };

const STARTED = "대회가 시작되어 문항과 자료를 바꿀 수 없습니다.";

const DraftInput = z.object({
  body: z.string().trim().min(1).max(1000),
  choices: z.array(z.string().trim().min(1).max(200)).length(4), // 빈 선택지는 저장 단계에서 막힘 (rules-reviewer 지적 3)
  correct: z.number().int().min(1).max(4),
  criterion: z.string().trim().max(500),
  evidence: z.string().trim().max(2000),
  evidenceSource: z.string().trim().max(500),
});

/**
 * 그 대회의 setter이고 대회가 아직 시작 전인지 확인한다. 막힌 이유를 돌려주고, 괜찮으면 null.
 * 대회 행을 잠가 같은 대회에 대한 동시 변경을 줄 세운다.
 * 시각은 트리거와 같이 clock_timestamp()(지금 실제 시각)로 본다. now()는 트랜잭션 시작 시각이라
 * 시작 직전에 시작한 트랜잭션이 시작 뒤에 문항을 바꾸는 틈이 생긴다.
 */
export async function assertSetterBeforeStart(db: Db, viewer: Viewer | null, contestId: string): Promise<string | null> {
  if (!viewer) return "로그인이 필요합니다.";
  if (viewer.role !== "setter") return "출제자만 문항을 다룰 수 있습니다.";
  if (!isUuid(contestId)) return "대회를 찾을 수 없습니다.";
  const r = await db.query<{ setter_id: string; started: boolean }>(
    "SELECT setter_id, clock_timestamp() >= starts_at AS started FROM qz_contests WHERE id = $1 FOR UPDATE",
    [contestId],
  );
  const c = r.rows[0];
  if (!c) return "대회를 찾을 수 없습니다.";
  if (c.setter_id !== viewer.userId) return "이 대회의 출제자만 문항을 다룰 수 있습니다.";
  if (c.started) return STARTED;
  return null;
}

/** 문항 id로 대회를 찾아 같은 검사를 한다. */
async function assertQuestionEditable(
  db: Db,
  viewer: Viewer | null,
  questionId: string,
): Promise<{ reason: string; contestId?: undefined } | { reason: null; contestId: string }> {
  if (!viewer) return { reason: "로그인이 필요합니다." };
  if (!isUuid(questionId)) return { reason: "문항을 찾을 수 없습니다." };
  const q = await db.query<{ contest_id: string }>("SELECT contest_id FROM qz_questions WHERE id = $1", [questionId]);
  if (!q.rows[0]) return { reason: "문항을 찾을 수 없습니다." };
  const contestId = q.rows[0].contest_id;
  const reason = await assertSetterBeforeStart(db, viewer, contestId);
  return reason ? { reason } : { reason: null, contestId };
}

export async function saveSource(db: Db, viewer: Viewer | null, contestId: string, text: string): Promise<ActionResult> {
  const reason = await assertSetterBeforeStart(db, viewer, contestId);
  if (reason) return blocked(reason);
  if (typeof text !== "string" || text.length > 20000) return blocked("자료는 20000자 이하여야 합니다.");
  await db.query("UPDATE qz_contests SET source_text = $2 WHERE id = $1", [contestId, text]);
  // 승인한 문항을 바뀐 자료로 다시 검사한다. 근거가 자료에서 사라진 문항은 승인을 푼다 (승인 조건 우회 막기)
  const approved = await db.query(
    `SELECT id, body, choices, correct_choice, criterion, evidence, evidence_source
     FROM qz_questions WHERE contest_id = $1 AND approved FOR UPDATE`,
    [contestId],
  );
  const stale = approved.rows
    .filter(
      (x) =>
        checkApproval(
          {
            body: x.body,
            choices: x.choices,
            correct: x.correct_choice,
            criterion: x.criterion,
            evidence: x.evidence,
            evidenceSource: x.evidence_source,
          },
          text,
        ) !== null,
    )
    .map((x) => x.id as string);
  if (stale.length) {
    await db.query("UPDATE qz_questions SET approved = false WHERE id = ANY($1::uuid[])", [stale]);
    return done(`저장: 자료를 저장했습니다. 근거가 자료에 없게 된 승인 문항 ${stale.length}개를 초안으로 돌렸습니다.`);
  }
  return done("저장: 자료를 저장했습니다.");
}

export async function saveQuestion(
  db: Db,
  viewer: Viewer | null,
  contestId: string,
  input: QuestionDraft,
  questionId?: string,
): Promise<ActionResult> {
  const reason = await assertSetterBeforeStart(db, viewer, contestId);
  if (reason) return blocked(reason);
  const parsed = DraftInput.safeParse(input);
  if (!parsed.success) return blocked("본문(1~1000자), 선택지 4개, 정답 번호(1~4)를 넣어 주세요.");
  const d = parsed.data;
  const values = [d.body, d.choices, d.correct, d.criterion, d.evidence, d.evidenceSource];

  if (questionId === undefined) {
    await db.query(
      `INSERT INTO qz_questions (contest_id, body, choices, correct_choice, criterion, evidence, evidence_source)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [contestId, ...values],
    );
    return done("저장: 문항을 초안으로 넣었습니다.");
  }

  if (!isUuid(questionId)) return blocked("문항을 찾을 수 없습니다.");
  // 고치면 다시 초안이 된다 (공고 2.5절). 다른 대회의 문항은 contest_id 조건으로 걸러진다.
  const r = await db.query(
    `UPDATE qz_questions
     SET body = $3, choices = $4, correct_choice = $5, criterion = $6, evidence = $7, evidence_source = $8, approved = false
     WHERE id = $1 AND contest_id = $2`,
    [questionId, contestId, ...values],
  );
  if (r.rowCount !== 1) return blocked("이 대회의 문항이 아닙니다.");
  return done("저장: 문항을 고쳤습니다. 다시 승인해야 합니다.");
}

export async function deleteQuestion(db: Db, viewer: Viewer | null, questionId: string): Promise<ActionResult> {
  const chk = await assertQuestionEditable(db, viewer, questionId);
  if (chk.reason) return blocked(chk.reason);
  await db.query("DELETE FROM qz_questions WHERE id = $1", [questionId]);
  return done("저장: 문항을 삭제했습니다.");
}

export async function approveQuestion(db: Db, viewer: Viewer | null, questionId: string): Promise<ActionResult> {
  const chk = await assertQuestionEditable(db, viewer, questionId);
  if (chk.reason) return blocked(chk.reason);
  const r = await db.query(
    `SELECT q.body, q.choices, q.correct_choice, q.criterion, q.evidence, q.evidence_source, q.approved, c.source_text
     FROM qz_questions q JOIN qz_contests c ON c.id = q.contest_id
     WHERE q.id = $1 FOR UPDATE OF q`,
    [questionId],
  );
  const x = r.rows[0];
  if (x.approved) return blocked("이미 승인한 문항입니다.");
  const why = checkApproval(
    {
      body: x.body,
      choices: x.choices,
      correct: x.correct_choice,
      criterion: x.criterion,
      evidence: x.evidence,
      evidenceSource: x.evidence_source,
    },
    x.source_text,
  );
  if (why) return blocked(why);
  await db.query("UPDATE qz_questions SET approved = true WHERE id = $1", [questionId]);
  return done("승인: 문항을 승인했습니다.");
}

export async function unapproveQuestion(db: Db, viewer: Viewer | null, questionId: string): Promise<ActionResult> {
  const chk = await assertQuestionEditable(db, viewer, questionId);
  if (chk.reason) return blocked(chk.reason);
  const r = await db.query("UPDATE qz_questions SET approved = false WHERE id = $1 AND approved", [questionId]);
  if (r.rowCount !== 1) return blocked("승인한 문항이 아닙니다.");
  return done("승인 취소: 문항을 다시 초안으로 돌렸습니다.");
}

/** 그 대회 setter에게만 문항(정답 포함)을 준다. 아니면 null. */
export async function listQuestionsForSetter(
  db: Db,
  viewer: Viewer | null,
  contestId: string,
): Promise<SetterQuestion[] | null> {
  if (!viewer || viewer.role !== "setter" || !isUuid(contestId)) return null;
  const owner = await db.query("SELECT 1 FROM qz_contests WHERE id = $1 AND setter_id = $2", [contestId, viewer.userId]);
  if (owner.rowCount !== 1) return null;
  const r = await db.query(
    `SELECT id, body, choices, correct_choice, criterion, evidence, evidence_source, approved, origin
     FROM qz_questions WHERE contest_id = $1 ORDER BY created_at, id`,
    [contestId],
  );
  return r.rows.map((x) => ({
    id: x.id,
    body: x.body,
    choices: x.choices,
    correct: x.correct_choice,
    criterion: x.criterion,
    evidence: x.evidence,
    evidenceSource: x.evidence_source,
    approved: x.approved,
    origin: x.origin,
  }));
}
