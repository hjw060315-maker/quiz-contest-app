import "server-only";
import { z } from "zod";
import type { QuestionDraft } from "@/lib/approval";
import { blocked, done, failed, type ActionResult } from "@/lib/result";
import type { Db } from "./db";
import { assertSetterBeforeStart, saveSource } from "./questions";
import type { Viewer } from "./viewer";

// 2026-12-07 오픈라우터 /api/v1/models의 무료 모델을 실제로 불러 보고 고른 순서 (응답 시간: 약 15초, 24초, gemma는 그때 429).
// 앞 모델이 실패하거나 시간을 넘기면 다음 모델.
export const AI_MODELS = [
  "nvidia/nemotron-3.5-super-vl:free",
  "nvidia/nemotron-3.5-lightning:free",
  "google/gemma-4-31b-it:free",
] as const;
const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
export const AI_TOTAL_MS = 40_000;
const MAX_DRAFTS = 10;
export const AI_FAILED = "AI 초안을 만들지 못했습니다. 아래 칸에 손으로 문항을 넣어 주세요.";

export class AiError extends Error {}

// AI 초안 요청이 겹치는 것만 막는다. 횟수는 제한하지 않는다 (공고 2.5절 2번 "학생이 직접 누르는 횟수에는 제한이 없음").
// 같은 출제자가 앞 요청이 끝나기 전에 또 보내면(여러 탭, 연타) 오픈라우터 호출이 겹쳐 쌓이므로 그것만 막는다.
export const AI_INFLIGHT_SEC = 70; // 이보다 오래된 미완료 요청은 서버가 도중에 멈춘 것으로 보고 무시 (AI 최대 40초, 동작 최대 60초)

/**
 * AI를 부르기 전에 권한을 확인하고, 같은 출제자의 진행 중인 요청이 없으면 기록을 남긴다.
 * 막힌 이유를 돌려주고, 괜찮으면 null. 같은 출제자의 동시 요청은 advisory 잠금으로 줄 세운다.
 */
export async function reserveAiCall(db: Db, viewer: Viewer | null, contestId: string): Promise<string | null> {
  const reason = await assertSetterBeforeStart(db, viewer, contestId);
  if (reason) return reason;
  const setterId = viewer!.userId;
  await db.query("SELECT pg_advisory_xact_lock(hashtext('qz_ai:' || $1))", [setterId]);
  const busy = await db.query(
    `SELECT 1 FROM qz_ai_requests
     WHERE setter_id = $1 AND finished_at IS NULL AND requested_at > now() - make_interval(secs => $2)`,
    [setterId, AI_INFLIGHT_SEC],
  );
  if (busy.rowCount) return "AI 초안을 만드는 중입니다. 끝난 뒤 다시 눌러 주세요.";
  await db.query("INSERT INTO qz_ai_requests (setter_id, contest_id) VALUES ($1, $2)", [setterId, contestId]);
  return null;
}

/** AI 요청이 끝났다고(성공이든 실패든) 표시한다. */
export async function finishAiCall(db: Db, viewer: Viewer | null): Promise<void> {
  if (!viewer) return;
  await db.query("UPDATE qz_ai_requests SET finished_at = now() WHERE setter_id = $1 AND finished_at IS NULL", [viewer.userId]);
}

type Message = { role: "system" | "user"; content: string };

const AiItem = z.object({
  body: z.string().trim().min(1).max(1000),
  choices: z.array(z.string().trim().min(1).max(200)).length(4),
  correct: z.coerce.number().int().min(1).max(4),
  criterion: z.string().trim().max(500).optional().default(""),
  evidence: z.string().trim().max(2000).optional().default(""),
  evidence_source: z.string().trim().max(500).optional().default(""),
});

/** AI 응답 글에서 문항 배열을 꺼낸다. 형식이 맞는 항목만, 최대 10개. 못 읽으면 []. */
export function parseDrafts(content: string): QuestionDraft[] {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let text = (fenced ? fenced[1] : content).trim();
  if (!fenced) {
    // 앞뒤 설명 글이 붙은 경우 첫 [ 또는 { 부터 마지막 ] 또는 } 까지
    const start = text.search(/[[{]/);
    const end = Math.max(text.lastIndexOf("]"), text.lastIndexOf("}"));
    if (start === -1 || end <= start) return [];
    text = text.slice(start, end + 1);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  if (data && !Array.isArray(data) && typeof data === "object" && Array.isArray((data as { questions?: unknown }).questions)) {
    data = (data as { questions: unknown[] }).questions;
  }
  if (!Array.isArray(data)) return [];

  const out: QuestionDraft[] = [];
  for (const raw of data) {
    const r = AiItem.safeParse(raw);
    if (!r.success) continue;
    const x = r.data;
    out.push({
      body: x.body,
      choices: x.choices,
      correct: x.correct,
      criterion: x.criterion,
      evidence: x.evidence,
      evidenceSource: x.evidence_source,
    });
    if (out.length >= MAX_DRAFTS) break;
  }
  return out;
}

/** 오픈라우터를 부른다. 1차 모델이 실패하면 2차. 전체 시간은 timeoutMs 안. 실패하면 AiError. */
export async function callOpenRouter(messages: Message[], opts: { timeoutMs: number }): Promise<string> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new AiError("OPENROUTER_API_KEY가 없습니다.");
  const deadline = Date.now() + opts.timeoutMs;
  let lastError = "알 수 없는 오류";

  for (const [i, model] of AI_MODELS.entries()) {
    const left = deadline - Date.now();
    if (left <= 1000) break;
    // 마지막이 아닌 모델은 남은 시간의 65%까지만 써서 다음 모델 몫을 남긴다
    const budget = i < AI_MODELS.length - 1 ? Math.floor(left * 0.65) : left;
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages, temperature: 0.3 }),
        signal: AbortSignal.timeout(budget),
      });
      if (!res.ok) {
        lastError = `${model}: HTTP ${res.status}`;
        continue;
      }
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const content = json.choices?.[0]?.message?.content;
      if (typeof content === "string" && content.trim()) return content;
      lastError = `${model}: 빈 응답`;
    } catch (e) {
      lastError = `${model}: ${(e as Error).name}`;
    }
  }
  throw new AiError(lastError);
}

export function buildMessages(sourceText: string): Message[] {
  return [
    {
      role: "system",
      content:
        "너는 퀴즈 출제를 돕는 도우미다. 주어진 자료만 근거로 4지선다 문항을 만든다. " +
        "반드시 JSON 배열만 출력하고 다른 말은 쓰지 않는다.",
    },
    {
      role: "user",
      content:
        "아래 자료로 한국어 4지선다 문항 3개를 만들어 줘.\n" +
        "각 항목 형식: {\"body\": 문항 본문, \"choices\": [선택지 4개], \"correct\": 정답 번호(1~4), " +
        "\"criterion\": 판단 기준(본문이나 선택지에 '가장', '최초', '최고', '제일', '최대', '최소'가 있으면 꼭, 없으면 빈 글), " +
        "\"evidence\": 정답의 근거가 되는 자료 속 문장을 한 글자도 바꾸지 않고 그대로, " +
        "\"evidence_source\": 근거 문장이 자료의 어디에 있는지(예: 자료 2문단)}\n" +
        "선택지 4개는 서로 달라야 한다.\n\n[자료]\n" +
        sourceText,
    },
  ];
}

/** 자료로 초안을 만든다. 실패하면 AiError. 유효한 문항이 0개여도 AiError. */
export async function generateDrafts(sourceText: string): Promise<QuestionDraft[]> {
  const content = await callOpenRouter(buildMessages(sourceText), { timeoutMs: AI_TOTAL_MS });
  const drafts = parseDrafts(content);
  if (drafts.length === 0) throw new AiError("형식에 맞는 문항이 없습니다.");
  return drafts;
}

/**
 * 만든 초안을 넣는다 (origin='ai', approved=false). 권한과 시작 전인지를 다시 확인한다.
 * AI 호출은 트랜잭션 밖에서 하고(최대 40초 동안 DB 연결을 잡지 않기 위해), 결과만 여기로 넘긴다.
 */
export async function insertAiDrafts(
  db: Db,
  viewer: Viewer | null,
  contestId: string,
  drafts: QuestionDraft[],
): Promise<ActionResult> {
  const reason = await assertSetterBeforeStart(db, viewer, contestId);
  if (reason) return blocked(reason);
  if (drafts.length === 0) return failed(AI_FAILED);
  for (const d of drafts.slice(0, MAX_DRAFTS)) {
    await db.query(
      `INSERT INTO qz_questions (contest_id, body, choices, correct_choice, criterion, evidence, evidence_source, origin)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'ai')`,
      [contestId, d.body, d.choices, d.correct, d.criterion, d.evidence, d.evidenceSource],
    );
  }
  return done(`저장: AI 초안 ${Math.min(drafts.length, MAX_DRAFTS)}개를 넣었습니다. 확인하고 승인해 주세요.`);
}

/**
 * AI 초안 전에 자료를 확인하고 저장한다. 자료가 비었으면 아무것도 저장하지 않고 실패만 알린다.
 * (빈 자료를 먼저 저장하면 승인 문항의 근거가 모두 사라져 초안으로 돌아가는 부작용이 있었다. rules-reviewer 지적 5)
 */
export async function prepareAiSource(db: Db, viewer: Viewer | null, contestId: string, source: string): Promise<ActionResult> {
  const reason = await assertSetterBeforeStart(db, viewer, contestId);
  if (reason) return blocked(reason);
  if (!source.trim()) return failed("자료가 비어 있습니다. 자료를 넣고 다시 누르거나, 아래 칸에 손으로 문항을 넣어 주세요.");
  return saveSource(db, viewer, contestId, source);
}
