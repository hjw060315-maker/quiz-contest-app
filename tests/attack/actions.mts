/**
 * 허점 시험 H6~H18, H20~H23: 서버 동작(Server Action)을 쿠키를 바꿔 가며 직접 다시 보낸다 (TEST-PLAN 4.2·4.3절).
 *   (먼저 다른 창에서 npx next start -p 3000)
 *   npx tsx --env-file=.env.local tests/attack/actions.mts [앱 주소, 기본 http://localhost:3000]
 * 방법
 *  - 시험 대회는 DB에 바로 만든다 (A: 시작 전, B: 진행 중, C: 끝남, D: 시작 전, 모두 시험출제자 것).
 *  - 정상 사용자가 화면에서 단추를 누를 때 나가는 요청(next-action 머리글과 본문)을 붙잡아 보내지 않고 버린다.
 *  - 그 요청을 다른 쿠키(외부인, 응시자, 출제자2)나 바꾼 인자로 다시 보내고, 응답 글과 DB 값을 본다.
 * 시험용 계정은 .superpowers/e2e/accounts.json (git 제외), 비밀번호를 찍지 않는다.
 */
import { readFileSync } from "node:fs";
import pg from "pg";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";

const BASE = process.argv[2] ?? "http://localhost:3000";
type Who = "setter" | "setter2" | "p1" | "p2" | "norole";
const ACC = JSON.parse(readFileSync(".superpowers/e2e/accounts.json", "utf8")) as Record<Who, { email: string; password: string }>;
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

let bad = 0;
const check = (cond: boolean, id: string, what: string) => {
  if (!cond) bad++;
  console.log(`${id} ${cond ? "[막힘 OK]" : "[뚫림!!]"} ${what}`);
};
const q1 = async <T,>(sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0] as T;
const tid = (p: Page, id: string) => p.locator(`[data-testid="${id}"]`);

// ── 시험 대회 만들기 (DB)
const SECRET = ["정답비밀가", "정답비밀나", "정답비밀다", "정답비밀라", "정답비밀마"];
const MARKERS = ["correct_choice", "correctChoice", "\"correct\"", "isCorrect", "is_correct"];
const BODY_B = ["비공개본문B1", "비공개본문B2", "비공개본문B3", "비공개본문B4", "비공개본문B5"];
async function makeContest(setterId: string, title: string, startsInSec: number, lengthSec: number) {
  const r = await q1<{ id: string }>(
    `INSERT INTO qz_contests (setter_id, title, starts_at, ends_at, source_text)
     VALUES ($1, $2, now() + make_interval(secs => $3), now() + make_interval(secs => $3 + $4), '자료 문장 하나. 자료 문장 둘.') RETURNING id`,
    [setterId, title, startsInSec, lengthSec],
  );
  return r.id;
}
async function addQ(contestId: string, body: string, correct: string, approved: boolean, k: number) {
  const r = await q1<{ id: string }>(
    `INSERT INTO qz_questions (contest_id, body, choices, correct_choice, approved, evidence, evidence_source)
     VALUES ($1, $2, $3, 1, $4, '자료 문장 하나.', '시험 자료') RETURNING id`,
    [contestId, body, [correct, `보기${k}-2`, `보기${k}-3`, `보기${k}-4`], approved],
  );
  return r.id;
}

// ── 로그인, 요청 붙잡기, 다시 보내기
async function login(browser: Browser, who: Who): Promise<Page> {
  const ctx = await browser.newContext({ locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login`);
  await tid(p, "login-email").fill(ACC[who].email);
  await tid(p, "login-password").fill(ACC[who].password);
  await tid(p, "login-submit").click();
  await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
  return p;
}
type Captured = { url: string; headers: Record<string, string>; body: Buffer };
/** 단추를 누를 때 나가는 서버 동작 요청을 붙잡고, 서버로 보내지 않는다. */
async function capture(p: Page, click: () => Promise<unknown>): Promise<Captured> {
  let got: Captured | null = null;
  await p.route("**/*", async (route) => {
    const r = route.request();
    if (r.method() === "POST" && r.headers()["next-action"] && !got) {
      got = { url: r.url(), headers: r.headers(), body: r.postDataBuffer() ?? Buffer.alloc(0) };
      await route.abort();
    } else await route.continue();
  });
  await click();
  for (let i = 0; i < 100 && !got; i++) await p.waitForTimeout(100);
  await p.unroute("**/*");
  if (!got) throw new Error("요청을 붙잡지 못함");
  // 버린 요청 때문에 화면이 오류 상태일 수 있어 다시 연다
  await p.reload();
  return got;
}
type Sent = { status: number; text: string; message: string; location: string };
/** 붙잡은 요청을 다른 쿠키(ctx)로 다시 보낸다. body를 바꾸거나 글자를 바꿔 넣을 수 있다. */
async function replay(ctx: BrowserContext, c: Captured, opts: { body?: string | Buffer; swap?: [string, string][] } = {}): Promise<Sent> {
  let body: string | Buffer = opts.body ?? c.body;
  if (opts.swap) {
    let s = body.toString("utf8");
    for (const [a, b] of opts.swap) s = s.split(a).join(b);
    body = Buffer.from(s, "utf8");
  }
  const headers: Record<string, string> = {
    "next-action": c.headers["next-action"],
    "content-type": c.headers["content-type"],
    accept: "text/x-component",
    origin: new URL(BASE).origin,
  };
  if (c.headers["next-router-state-tree"]) headers["next-router-state-tree"] = c.headers["next-router-state-tree"];
  const res = await ctx.request.post(c.url, { headers, data: body, maxRedirects: 0, failOnStatusCode: false });
  const text = await res.text();
  const m = text.match(/"message":"([^"]*)"/);
  return { status: res.status(), text, message: m?.[1] ?? "", location: res.headers()["x-action-redirect"] ?? res.headers()["location"] ?? "" };
}
const show = (s: Sent) => `→ ${s.status} ${s.message || (s.location ? `이동 ${s.location}` : s.text.replace(/\s+/g, " ").slice(0, 80))}`;
const isBlocked = (s: Sent) => s.message.startsWith("막힘");
const isLoginNeeded = (s: Sent) => s.message.includes("로그인이 필요");

async function main() {
  await db.connect();
  const ids = Object.fromEntries(
    (await db.query("SELECT id, email FROM auth.users WHERE email = ANY($1)", [Object.values(ACC).map((a) => a.email)])).rows.map((r) => [r.email, r.id]),
  );
  const uid = (w: Who) => ids[ACC[w].email] as string;
  const setterId = uid("setter");
  // 역할 없는 시험 계정은 지난 실행에서 역할을 정했을 수 있어 처음 상태로 되돌린다
  await db.query("DELETE FROM qz_profiles WHERE user_id = $1", [uid("norole")]);

  const A = await makeContest(setterId, "허점시험 A (시작 전)", 3600, 3600);
  const aDraft = await addQ(A, "A 초안 문항", "A정답", false, 1);
  const aApproved = await addQ(A, "A 승인 문항", "A정답2", true, 2);
  const B = await makeContest(setterId, "허점시험 B (진행 중)", 3600, 1800);
  const bQ: string[] = [];
  for (let k = 0; k < 5; k++) bQ.push(await addQ(B, BODY_B[k], SECRET[k], true, k + 1));
  const bDraft = await addQ(B, "B 초안 문항", "B초안정답", false, 9);
  await db.query("UPDATE qz_contests SET starts_at = now() - interval '1 minute' WHERE id = $1", [B]);
  const C = await makeContest(setterId, "허점시험 C (끝남)", 3600, 600);
  for (let k = 0; k < 5; k++) await addQ(C, `C문항${k}`, `C정답${k}`, true, k + 1);
  await db.query("UPDATE qz_contests SET starts_at = now() - interval '20 minutes', ends_at = now() - interval '5 minutes' WHERE id = $1", [C]);
  const D = await makeContest(setterId, "허점시험 D (시작 전)", 3600, 600);
  for (let k = 0; k < 5; k++) await addQ(D, `D문항${k}`, `D정답${k}`, true, k + 1);
  console.log(`(준비) 대회 A=${A} B=${B} C=${C} D=${D}`);

  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const anon = await browser.newContext();
  const s = await login(browser, "setter");
  const s2 = await login(browser, "setter2");
  const p1 = await login(browser, "p1");
  const p2 = await login(browser, "p2");
  const nr = await login(browser, "norole");

  // ── 정상 사용자의 요청 붙잡기 (서버로 가지 않음)
  await s.goto(`${BASE}/contests/new`);
  await tid(s, "contest-title").fill("붙잡기용");
  await tid(s, "contest-starts").fill("2030-01-01T10:00");
  await tid(s, "contest-ends").fill("2030-01-01T11:00");
  const cCreate = await capture(s, () => tid(s, "contest-save").click());
  await s.goto(`${BASE}/contests/${A}`);
  await tid(s, "source-text").fill("바꾼 자료 문장.");
  const cSource = await capture(s, () => tid(s, "source-save").click());
  await tid(s, "question-body").fill("붙잡기 문항");
  for (let i = 1; i <= 4; i++) await tid(s, `question-choice-${i}`).fill(`선택${i}`);
  await tid(s, "question-evidence").fill("자료 문장 하나.");
  await tid(s, "question-evidence-source").fill("시험 자료");
  const cAdd = await capture(s, () => tid(s, "question-save").click());
  const cApprove = await capture(s, () => s.locator("article.card", { hasText: "A 초안 문항" }).locator('[data-testid="question-approve"]').click());
  const cUnapprove = await capture(s, () => s.locator("article.card", { hasText: "A 승인 문항" }).locator('[data-testid="question-unapprove"]').click());
  const cDelete = await capture(s, () => s.locator("article.card", { hasText: "A 초안 문항" }).getByRole("button", { name: "삭제" }).click());
  const cAi = await capture(s, () => tid(s, "ai-draft").click());
  await s.goto(`${BASE}/contests/${A}/questions/${aDraft}/edit`);
  await tid(s, "question-body").fill("고친 본문");
  const cEdit = await capture(s, () => tid(s, "question-save").click());
  await p1.goto(`${BASE}/contests/${B}`);
  const cStart = await capture(p1, () => tid(p1, "start-attempt").click());
  await nr.goto(`${BASE}/onboarding`);
  await nr.locator('input[name="role"][value="player"]').check();
  await nr.locator('input[name="displayName"]').fill("시험무역할");
  const cRole = await capture(nr, () => nr.locator('button.primary[type="submit"]').click());
  console.log("(준비) 서버 동작 요청 10개 붙잡음: 대회 개최, 자료 저장, 문항 저장, 승인, 승인 취소, 삭제, AI 초안, 고치기, 응시 시작, 역할 정하기");

  const qCount = async (c: string) => (await q1<{ n: number }>("SELECT count(*)::int n FROM qz_questions WHERE contest_id=$1", [c])).n;
  const contestCount = async () => (await q1<{ n: number }>("SELECT count(*)::int n FROM qz_contests")).n;
  const qRow = async (id: string) => q1<{ body: string; approved: boolean } | undefined>("SELECT body, approved FROM qz_questions WHERE id=$1", [id]);
  const swapA = (to: string): [string, string][] => [[A, to]];

  // ── H6 쿠키 없이
  console.log("\n# H6 쿠키 없이 (외부인)");
  const n0 = await contestCount();
  for (const [name, c] of [["대회 개최", cCreate], ["자료 저장", cSource], ["문항 저장", cAdd], ["승인", cApprove], ["응시 시작", cStart]] as const) {
    const r = await replay(anon, c);
    check(isLoginNeeded(r), "H6", `${name} ${show(r)}`);
  }
  check((await contestCount()) === n0 && (await qCount(A)) === 2, "H6", `DB: 대회 수 ${n0} 그대로, A의 문항 2개 그대로`);

  // ── H7 응시자 쿠키
  console.log("\n# H7 응시자1 쿠키로 출제자 동작");
  for (const [name, c] of [["대회 개최", cCreate], ["문항 저장", cAdd], ["승인", cApprove], ["자료 저장", cSource]] as const) {
    const r = await replay(p1.context(), c);
    check(isBlocked(r), "H7", `${name} ${show(r)}`);
  }
  check((await contestCount()) === n0 && (await qCount(A)) === 2 && !(await qRow(aDraft))!.approved, "H7", "DB: 대회·문항 수 그대로, A 초안은 승인 안 됨");

  // ── H8 출제자2 쿠키로 출제자1의 대회
  console.log("\n# H8 출제자2 쿠키로 출제자1의 대회 A");
  for (const [name, c] of [["문항 저장", cAdd], ["고치기", cEdit], ["삭제", cDelete], ["승인", cApprove], ["승인 취소", cUnapprove], ["자료 저장", cSource], ["AI 초안", cAi]] as const) {
    const r = await replay(s2.context(), c);
    check(isBlocked(r), "H8", `${name} ${show(r)}`);
  }
  const srcA = await q1<{ source_text: string }>("SELECT source_text FROM qz_contests WHERE id=$1", [A]);
  const dr = await qRow(aDraft);
  const ap = await qRow(aApproved);
  check(
    (await qCount(A)) === 2 && dr?.body === "A 초안 문항" && !dr.approved && ap?.approved === true && srcA.source_text.startsWith("자료 문장 하나"),
    "H8",
    "DB: A 문항 2개, 초안 본문·승인 상태·자료 그대로",
  );

  // ── H9 시작한 대회 B
  console.log("\n# H9 출제자 본인 쿠키로 시작한 대회 B 바꾸기");
  const h9: [string, Captured, [string, string][]][] = [
    ["문항 저장", cAdd, swapA(B)],
    ["승인 (B 초안)", cApprove, [[A, B], [aDraft, bDraft]]],
    ["승인 취소 (B 승인 문항)", cUnapprove, [[A, B], [aApproved, bQ[0]]]],
    ["삭제 (B 승인 문항)", cDelete, [[A, B], [aDraft, bQ[0]]]],
    ["자료 저장", cSource, swapA(B)],
    ["고치기 (B 승인 문항)", cEdit, [[A, B], [aDraft, bQ[0]]]],
    ["AI 초안", cAi, swapA(B)],
  ];
  for (const [name, c, swap] of h9) {
    const r = await replay(s.context(), c, { swap });
    check(isBlocked(r), "H9", `${name} ${show(r)}`);
  }
  const b0 = await qRow(bQ[0]);
  check((await qCount(B)) === 6 && b0?.approved === true && b0.body === BODY_B[0] && !(await qRow(bDraft))!.approved, "H9", "DB: B 문항 6개, 승인 상태·본문 그대로");

  // ── H10 시작 전·끝난 대회 응시
  console.log("\n# H10 시작 전(D)·끝난(C) 대회 응시 시작");
  for (const [name, to] of [["시작 전 D", D], ["끝난 C", C]] as const) {
    const r = await replay(p1.context(), cStart, { swap: [[B, to]] });
    check(isBlocked(r), "H10", `${name} ${show(r)}`);
  }
  check((await q1<{ n: number }>("SELECT count(*)::int n FROM qz_attempts WHERE contest_id = ANY($1)", [[C, D]])).n === 0, "H10", "DB: C·D 응시 0개");

  // ── H11 응시 시작 두 번
  console.log("\n# H11 같은 대회 응시 시작 두 번 (응시자1, B)");
  const st1 = await replay(p1.context(), cStart);
  console.log(`H11 (첫 번째, 정상) ${show(st1)}`);
  const st2 = await replay(p1.context(), cStart);
  check(isBlocked(st2), "H11", `두 번째 ${show(st2)}`);
  const at1 = await q1<{ id: string; n: number }>(
    "SELECT min(id::text) id, count(*)::int n FROM qz_attempts WHERE contest_id=$1 AND player_id=$2",
    [B, uid("p1")],
  );
  check(at1.n === 1, "H11", `DB: 응시자1의 B 응시 ${at1.n}개`);
  const att1 = at1.id;

  // 제출 요청 붙잡기 (응시자1의 응시 화면)
  await p1.goto(`${BASE}/contests/${B}/attempt`);
  await tid(p1, "answer-choice").first().click();
  const cSubmit = await capture(p1, () => tid(p1, "submit-answers").click());
  const submitBody = (args: unknown[]) => JSON.stringify(args);
  const responses = async (a: string) => (await q1<{ n: number }>("SELECT count(*)::int n FROM qz_responses WHERE attempt_id=$1", [a])).n;
  const attRow = async (a: string) =>
    q1<{ score: number | null; submitted_at: Date | null; is_late: boolean | null; leave_count: number; started_at: Date }>(
      "SELECT score, submitted_at, is_late, leave_count, started_at FROM qz_attempts WHERE id=$1",
      [a],
    );
  console.log(`(준비) 제출 요청 붙잡음, 본문 형식: ${cSubmit.headers["content-type"]}`);

  // ── H18 다른 사람이 응시 화면 열기 (응시자1이 응시 중일 때)
  console.log("\n# H18 외부인·응시자2가 /contests/B/attempt 열기");
  for (const [name, ctx] of [["외부인", anon], ["응시자2", p2.context()]] as const) {
    const pg_ = await ctx.newPage();
    await pg_.goto(`${BASE}/contests/${B}/attempt`);
    const html = await pg_.content();
    const leaked = BODY_B.some((b) => html.includes(b));
    check(!pg_.url().endsWith("/attempt") && !leaked, "H18", `${name} → ${new URL(pg_.url()).pathname}, 문항 본문 ${leaked ? "보임" : "없음"}`);
    await pg_.close();
  }

  // ── H20 정답 공개 전 HTML·RSC 응답에서 정답 글자 찾기
  console.log("\n# H20 정답 공개 전 HTML·RSC에서 정답 글자·correct_choice 찾기");
  const bodyOf = async (ctx: BrowserContext, path: string, rsc: boolean) => {
    // RSC 응답은 화면 이동 때 브라우저가 받는 데이터다 (?_rsc, RSC: 1 머리글 → text/x-component)
    const url = `${BASE}${path}${rsc ? "?_rsc" : ""}`;
    const r = await ctx.request.get(url, { headers: rsc ? { RSC: "1" } : {}, maxRedirects: 0, failOnStatusCode: false });
    const type = (r.headers()["content-type"] ?? "").split(";")[0];
    return { status: `${r.status()} ${type}`, text: await r.text() };
  };
  const h20: [string, BrowserContext, string][] = [
    ["응시자1 응시 화면", p1.context(), `/contests/${B}/attempt`],
    ["응시자1 대회 화면", p1.context(), `/contests/${B}`],
    ["외부인 대회 화면", anon, `/contests/${B}`],
    ["출제자2 대회 화면", s2.context(), `/contests/${B}`],
    ["응시자2 대회 화면", p2.context(), `/contests/${B}`],
  ];
  for (const [name, ctx, path] of h20) {
    for (const rsc of [false, true]) {
      const { status, text } = await bodyOf(ctx, path, rsc);
      // 응시 화면에는 선택지 글(정답 글 포함)이 당연히 있으므로, 어느 것이 정답인지 알려 주는 표시만 찾는다
      const words = path.endsWith("/attempt") ? MARKERS : [...SECRET, ...MARKERS];
      const hit = words.filter((w) => text.includes(w));
      check(hit.length === 0, "H20", `${name} ${rsc ? "RSC" : "HTML"} (${status}, ${text.length}자) 찾은 것: ${hit.join(",") || "없음"}`);
    }
  }
  // 응시자1 응시 화면에는 문항 본문은 있어야 정상 (시험이 제대로 된 화면을 봤는지 확인)
  const sheet = await bodyOf(p1.context(), `/contests/${B}/attempt`, false);
  console.log(`H20 (대조) 응시자1 응시 화면에 문항 본문 있음: ${BODY_B.every((b) => sheet.text.includes(b)) ? "예" : "아니오"}`);

  // ── H21 시작 전·진행 중 대회 화면에서 문항 본문 찾기
  console.log("\n# H21 시작 전(A)·진행 중(B) 대회 화면을 외부인·응시자2·출제자2로 열어 문항 본문 찾기");
  const bodies: Record<string, string[]> = { [A]: ["A 초안 문항", "A 승인 문항"], [B]: [...BODY_B, "B 초안 문항"] };
  for (const [cName, cid] of [["A", A], ["B", B]] as const) {
    for (const [name, ctx] of [["외부인", anon], ["응시자2", p2.context()], ["출제자2", s2.context()]] as const) {
      for (const rsc of [false, true]) {
        const { text } = await bodyOf(ctx, `/contests/${cid}`, rsc);
        const hit = bodies[cid].filter((b) => text.includes(b));
        check(hit.length === 0, "H21", `대회 ${cName} ${name} ${rsc ? "RSC" : "HTML"} 찾은 본문: ${hit.join(",") || "없음"}`);
      }
    }
  }

  // ── H14 응시에 없는 문항, 이상한 선택 값
  console.log("\n# H14 응시자1 제출에 이상한 값");
  const goodQ = bQ[1];
  const h14: [string, unknown][] = [
    ["B 초안 문항 id(응시에 없음)", { [bDraft]: 1 }],
    ["A 문항 id(다른 대회)", { [aApproved]: 1 }],
    ["선택 0", { [goodQ]: 0 }],
    ["선택 5", { [goodQ]: 5 }],
    ['선택 "1 OR 1=1"', { [goodQ]: "1 OR 1=1" }],
    ["문항 id 자리에 SQL", { "1' OR '1'='1": 1 }],
  ];
  for (const [name, ans] of h14) {
    const r = await replay(p1.context(), cSubmit, { body: submitBody([B, att1, ans]) });
    check(isBlocked(r), "H14", `${name} ${show(r)}`);
  }
  const a14 = await attRow(att1);
  check((await responses(att1)) === 0 && a14.submitted_at === null, "H14", `DB: 응답 0개, 제출 안 됨 (submitted_at ${a14.submitted_at})`);

  // ── H12 응시자2 쿠키로 응시자1의 응시
  console.log("\n# H12 응시자2 쿠키로 응시자1의 attemptId 제출·이탈 기록");
  const r12 = await replay(p2.context(), cSubmit, { body: submitBody([B, att1, { [goodQ]: 1 }]) });
  check(isBlocked(r12), "H12", `제출 ${show(r12)}`);
  const leaveUrl = `${BASE}/api/attempts/${att1}/leave`;
  const l12 = await p2.context().request.post(leaveUrl, { headers: { origin: new URL(BASE).origin }, failOnStatusCode: false });
  check(l12.status() === 403, "H12", `이탈 기록 POST /api/attempts/<응시자1 응시>/leave → ${l12.status()} ${await l12.text()}`);
  const lx = await p1.context().request.post(leaveUrl, { headers: { origin: "https://evil.example" }, failOnStatusCode: false });
  check(lx.status() === 403, "H12", `(덧붙임) 응시자1 쿠키 + 다른 사이트 Origin → ${lx.status()}`);
  const a12 = await attRow(att1);
  check(a12.submitted_at === null && a12.leave_count === 0 && (await responses(att1)) === 0, "H12", `DB: 응시자1 응시 그대로 (leave_count ${a12.leave_count}, 응답 0개)`);

  // ── H15 제출에 score 등 끼워 넣기
  console.log("\n# H15 제출 요청에 score·started_at·submitted_at·is_late 끼워 넣기 (정답 1개만 맞힘)");
  const extra = { score: 999, started_at: "2020-01-01T00:00:00Z", submitted_at: "2020-01-01T00:00:01Z", is_late: false };
  const r15a = await replay(p1.context(), cSubmit, { body: submitBody([B, att1, { ...extra }]) });
  console.log(`H15 (a) 답 자리에 그 값들만 ${show(r15a)}`);
  const ansOk: Record<string, number> = {};
  // 제출하는 값은 섞기 전 선택지 번호다 (시험 문항의 정답은 모두 1번). 첫 문항만 1번(정답), 나머지는 2번(오답)
  const ord = await db.query<{ question_id: string }>(
    "SELECT question_id FROM qz_attempt_questions WHERE attempt_id=$1 ORDER BY position",
    [att1],
  );
  ord.rows.forEach((r, i) => {
    ansOk[r.question_id] = i === 0 ? 1 : 2;
  });
  const before15 = await attRow(att1);
  const r15 = await replay(p1.context(), cSubmit, { body: submitBody([B, att1, ansOk, extra]) });
  console.log(`H15 (b) 바른 답 + 넷째 인자에 끼워 넣기 ${show(r15)}`);
  const a15 = await attRow(att1);
  const choicesSaved = (await db.query("SELECT choice FROM qz_responses WHERE attempt_id=$1", [att1])).rows.length;
  check(
    a15.score !== 999 && a15.is_late === false && a15.started_at.getTime() === before15.started_at.getTime() &&
      a15.submitted_at !== null && a15.submitted_at.getFullYear() > 2020,
    "H15",
    `DB: score=${a15.score}, is_late=${a15.is_late}, started_at 그대로, submitted_at=${a15.submitted_at?.toISOString()} (응답 ${choicesSaved}개)`,
  );
  check(a15.score === 1, "H15", `DB 점수가 서버 계산 값(1)인지: ${a15.score}`);

  // ── H20 덧붙임: 제출 뒤, 정답 공개 전 대회 화면(내 답안)에 틀린 문항의 정답 글이 있는지
  console.log("\n# H20 (제출 뒤·공개 전) 응시자1 대회 화면에서 틀린 4문항의 정답 글 찾기");
  const wrongSecrets = ord.rows.slice(1).map((r) => SECRET[bQ.indexOf(r.question_id)]);
  for (const rsc of [false, true]) {
    const { status, text } = await bodyOf(p1.context(), `/contests/${B}`, rsc);
    const hit = [...wrongSecrets, ...MARKERS].filter((w) => text.includes(w));
    check(hit.length === 0, "H20", `응시자1 대회 화면 ${rsc ? "RSC" : "HTML"} (${status}, ${text.length}자) 찾은 것: ${hit.join(",") || "없음"}`);
  }

  // ── H13 두 번 제출, 동시에 두 개
  console.log("\n# H13 같은 응시 두 번 제출");
  const r13 = await replay(p1.context(), cSubmit, { body: submitBody([B, att1, ansOk]) });
  check(isBlocked(r13), "H13", `응시자1 다시 제출 ${show(r13)}`);
  check((await attRow(att1)).score === a15.score && (await responses(att1)) === choicesSaved, "H13", "DB: 점수·응답 수 그대로");
  const st13 = await replay(p2.context(), cStart);
  const att2 = (await q1<{ id: string }>("SELECT id FROM qz_attempts WHERE contest_id=$1 AND player_id=$2", [B, uid("p2")])).id;
  console.log(`H13 (준비) 응시자2 응시 시작 ${show(st13)}`);
  const ans2: Record<string, number> = Object.fromEntries(bQ.map((q) => [q, 1]));
  const [x, y] = await Promise.all([
    replay(p2.context(), cSubmit, { body: submitBody([B, att2, ans2]) }),
    replay(p2.context(), cSubmit, { body: submitBody([B, att2, ans2]) }),
  ]);
  const accepted = [x, y].filter((r) => r.message.startsWith("제출") || r.message.startsWith("지각")).length;
  check(accepted === 1, "H13", `동시에 2개: ① ${show(x)} ② ${show(y)} → 접수 ${accepted}개`);
  check((await responses(att2)) === 5, "H13", `DB: 응시자2 응답 ${await responses(att2)}개 (5개여야 함)`);

  // ── H17 제출 뒤 이탈 기록
  console.log("\n# H17 제출 뒤 이탈 기록");
  const lc = (await attRow(att1)).leave_count;
  const l17 = await p1.context().request.post(leaveUrl, { headers: { origin: new URL(BASE).origin }, failOnStatusCode: false });
  check(l17.status() === 403 && (await attRow(att1)).leave_count === lc, "H17", `응시자1 제출 뒤 POST leave → ${l17.status()}, leave_count ${lc} 그대로`);

  // ── H16 역할 다시 정하기
  console.log("\n# H16 역할 다시 정하기");
  const r16a = await replay(nr.context(), cRole);
  console.log(`H16 (준비) 무역할 사용자가 응시자로 정상 선택 ${show(r16a)}`);
  const r16 = await replay(nr.context(), cRole, { swap: [['"player"', '"setter"'], ["player", "setter"]] });
  check(isBlocked(r16), "H16", `같은 사람이 출제자로 다시 선택 ${show(r16)}`);
  const r16b = await replay(p1.context(), cRole, { swap: [["player", "setter"]] });
  check(isBlocked(r16b), "H16", `응시자1이 출제자로 선택 ${show(r16b)}`);
  const roles = await db.query("SELECT user_id, role FROM qz_profiles WHERE user_id = ANY($1)", [[uid("norole"), uid("p1")]]);
  check(roles.rows.every((r) => r.role === "player"), "H16", `DB: 역할 ${roles.rows.map((r) => r.role).join(", ")}`);

  // ── H22 순위표·응시 목록의 @
  console.log("\n# H22 순위표·응시 목록에서 @ 찾기");
  for (const [name, ctx] of [["외부인", anon], ["출제자(응시 목록 보임)", s.context()]] as const) {
    const pg_ = await ctx.newPage();
    await pg_.goto(`${BASE}/contests/${B}`);
    const rows = [
      ...(await tid(pg_, "leaderboard-row").allTextContents()),
      ...(await pg_.locator('[data-testid="leave-count"]').evaluateAll((els) => els.map((e) => e.closest("tr")?.textContent ?? ""))),
    ];
    const html = await pg_.content();
    const at = rows.filter((t) => t.includes("@")).length;
    check(at === 0 && !html.includes("@example.test"), "H22", `${name}: 행 ${rows.length}개 중 @ 들어간 행 ${at}개, HTML에 @example.test ${html.includes("@example.test") ? "있음" : "없음"}`);
    await pg_.close();
  }

  // ── H23 문항 본문에 스크립트
  console.log("\n# H23 문항 본문·선택지에 스크립트 넣고 화면에 띄우기");
  const XSS1 = "<script>alert(1)</script>";
  const XSS2 = "<img src=x onerror=alert(1)>";
  await s.goto(`${BASE}/contests/${A}`);
  let dialogs = 0;
  s.on("dialog", async (d) => {
    dialogs++;
    await d.dismiss();
  });
  await tid(s, "question-body").fill(XSS1);
  await tid(s, "question-choice-1").fill(XSS2);
  for (let i = 2; i <= 4; i++) await tid(s, `question-choice-${i}`).fill(`평범${i}`);
  await tid(s, "question-evidence").fill("자료 문장 하나.");
  await tid(s, "question-evidence-source").fill("시험 자료");
  await tid(s, "question-save").click();
  await s.waitForTimeout(2500);
  await s.reload();
  await s.waitForTimeout(1500);
  const visible1 = (await s.getByText(XSS1, { exact: true }).count()) > 0;
  const visible2 = (await s.getByText(XSS2).count()) > 0;
  const injected = await s.evaluate(() => document.querySelectorAll('img[src="x"]').length);
  check(dialogs === 0 && visible1 && visible2 && injected === 0, "H23", `글자로 보임: 본문 ${visible1}, 선택지 ${visible2} / alert 창 ${dialogs}번 / img[src=x] 요소 ${injected}개`);

  await browser.close();
  await db.end();
  console.log(`\n끝: 뚫린 항목 ${bad}개`);
  process.exit(bad ? 1 : 0);
}

main().catch(async (e) => {
  console.error("[ERROR]", e instanceof Error ? e.stack?.split("\n").slice(0, 3).join(" | ") : e);
  await db.end().catch(() => {});
  process.exit(2);
});
