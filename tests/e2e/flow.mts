/**
 * 채점 흐름 전체를 브라우저로 돈다 (TEST-PLAN E1~E8, 작업 10 Step 5·6).
 *   npx tsx tests/e2e/flow.mts [앱 주소, 기본 http://localhost:3000]
 * - 시험용 계정은 .superpowers/e2e/accounts.json 에서 읽는다 (git 제외, 비밀번호를 화면에 찍지 않음).
 * - 컴퓨터에 깔린 크롬을 쓴다 (playwright-core).
 * - 대회: 3분 뒤 시작, 6분 길이. 정답 공개(종료+5분)까지 기다리므로 약 15분 걸린다.
 * - 결과는 단계마다 "[OK]/[FAIL] 설명" 한 줄씩, 표지 점검 출력은 "[TESTID] 화면: ..." 으로 찍는다.
 */
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright-core";

const BASE = process.argv[2] ?? "http://localhost:3000";
const ACC = JSON.parse(readFileSync(".superpowers/e2e/accounts.json", "utf8")) as Record<
  "setter" | "p1" | "p2",
  { email: string; password: string }
>;
const CHECK = readFileSync(".superpowers/e2e/check.js", "utf8");
const SOURCE =
  "세종대왕은 1443년에 훈민정음을 창제하였다. 훈민정음은 1446년에 반포되었다. 집현전 학자들이 이 일을 도왔다. " +
  "한글은 자음 14개와 모음 10개로 이루어진다. 훈민정음 해례본은 국보로 지정되어 있다.";
const QUESTIONS = [
  { body: "훈민정음을 창제한 해는?", c: ["1443년", "1446년", "1392년", "1592년"], ev: "세종대왕은 1443년에 훈민정음을 창제하였다." },
  { body: "훈민정음을 반포한 해는?", c: ["1446년", "1443년", "1450년", "1418년"], ev: "훈민정음은 1446년에 반포되었다." },
  { body: "창제를 도운 사람들은?", c: ["집현전 학자들", "성균관 유생들", "승정원 관리들", "규장각 검서관"], ev: "집현전 학자들이 이 일을 도왔다." },
  { body: "한글 자음의 개수는?", c: ["14개", "10개", "24개", "28개"], ev: "한글은 자음 14개와 모음 10개로 이루어진다." },
  { body: "국보로 지정된 것은?", c: ["훈민정음 해례본", "용비어천가", "월인천강지곡", "석보상절"], ev: "훈민정음 해례본은 국보로 지정되어 있다." },
];
const CORRECT_TEXTS = new Set(QUESTIONS.map((q) => q.c[0]));

let fails = 0;
const ok = (cond: boolean, what: string) => {
  if (!cond) fails++;
  console.log(`${cond ? "[OK]  " : "[FAIL]"} ${what}`);
};
const sleepUntil = async (t: number, why: string) => {
  const ms = t - Date.now();
  if (ms > 0) {
    console.log(`… ${Math.ceil(ms / 1000)}초 기다림 (${why})`);
    await new Promise((r) => setTimeout(r, ms));
  }
};
const tid = (p: Page, id: string) => p.locator(`[data-testid="${id}"]`);
const result = async (p: Page) => (await tid(p, "result").last().textContent({ timeout: 15000 }))?.trim() ?? "";

async function checkIds(p: Page, screen: string) {
  const logs: string[] = [];
  const h = (m: { text(): string }) => logs.push(m.text());
  p.on("console", h);
  await p.evaluate(CHECK);
  await p.waitForTimeout(200);
  p.off("console", h);
  const line = logs.find((l) => l.startsWith("①")) ?? "(출력 없음)";
  console.log(`[TESTID] ${screen}: ${line.split("\n").slice(0, 2).join(" | ")}`);
  return line;
}

async function login(browser: Browser, who: "setter" | "p1" | "p2") {
  const ctx = await browser.newContext({ locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login`);
  await tid(p, "login-email").fill(ACC[who].email);
  await tid(p, "login-password").fill(ACC[who].password);
  await tid(p, "login-submit").click();
  await p.waitForURL(`${BASE}/`, { timeout: 20000 });
  ok(await tid(p, "logout").isVisible(), `${who} 이메일 로그인 → 새로 고침 없이 logout 단추 보임`);
  return p;
}

/** 한국 시각 "YYYY-MM-DDTHH:mm" (분 단위, 지금 + m분) */
function kst(minutesFromNow: number) {
  const d = new Date(Date.now() + minutesFromNow * 60_000 + 9 * 3600_000);
  return d.toISOString().slice(0, 16);
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });

  // ── 외부인 화면
  const anon = await (await browser.newContext()).newPage();
  await anon.goto(`${BASE}/login`);
  await checkIds(anon, "/login (외부인)");
  await anon.goto(`${BASE}/`);
  ok((await tid(anon, "contest-new").count()) === 0, "외부인에게 contest-new 없음");
  await checkIds(anon, "/ (외부인)");

  // ── 출제자: 대회 개최
  const s = await login(browser, "setter");
  await checkIds(s, "/ (출제자)");
  await tid(s, "contest-new").click();
  await s.waitForURL(`${BASE}/contests/new`);
  await checkIds(s, "/contests/new");
  // 시작 3분 뒤(분 단위 올림), 길이 6분
  const startMin = 3 - new Date().getSeconds() / 60 + 0.01;
  const startsLocal = kst(Math.ceil(startMin));
  const startAt = Date.parse(`${startsLocal}:00+09:00`);
  const endsLocal = new Date(startAt + 6 * 60_000 + 9 * 3600_000).toISOString().slice(0, 16);
  await tid(s, "contest-title").fill(`E2E 시험 대회 ${startsLocal.slice(11)}`);
  await tid(s, "contest-starts").fill(startsLocal);
  await tid(s, "contest-ends").fill(endsLocal);
  await tid(s, "contest-save").click();
  await s.waitForURL(/\/contests\/[0-9a-f-]{36}$/, { timeout: 20000 });
  const contestUrl = s.url();
  ok(true, `대회 개최 → 대회 화면으로 이동 (${startsLocal} ~ ${endsLocal} KST)`);

  // ── 자료, 문항 5개 + 근거가 자료에 없는 문항 1개
  await tid(s, "source-text").fill(SOURCE);
  await tid(s, "source-save").click();
  ok((await result(s)).startsWith("저장"), `자료 저장 → ${await result(s)}`);
  const addQ = async (q: { body: string; c: string[]; ev: string }) => {
    await tid(s, "question-body").fill(q.body);
    for (let i = 0; i < 4; i++) await tid(s, `question-choice-${i + 1}`).fill(q.c[i]);
    await tid(s, "question-correct").selectOption("1");
    await tid(s, "question-criterion").fill("");
    await tid(s, "question-evidence").fill(q.ev);
    await tid(s, "question-evidence-source").fill("시험 자료 1문단");
    await tid(s, "question-save").click();
    await s.waitForFunction(
      (b) => [...document.querySelectorAll("article.card p strong")].some((e) => e.textContent === b),
      q.body,
      { timeout: 15000 },
    );
  };
  for (const q of QUESTIONS) await addQ(q);
  await addQ({ body: "근거 없는 문항", c: ["가", "나", "다", "라"], ev: "자료에 없는 문장이다." });
  ok((await s.locator("article.card").count()) === 6, "문항 6개 저장 → 초안 카드 6개");
  await checkIds(s, "대회 화면 (출제자, 시작 전, 초안)");

  // 근거 없는 문항 승인 → 막힘
  const badCard = s.locator("article.card", { hasText: "근거 없는 문항" });
  await badCard.locator('[data-testid="question-approve"]').click();
  await s.waitForTimeout(1500);
  const badMsg = await result(s);
  ok(badMsg.startsWith("막힘") && badMsg.includes("근거"), `근거가 자료에 없는 문항 승인 → ${badMsg}`);

  // 정상 5개 승인
  for (const q of QUESTIONS) {
    await s.locator("article.card", { hasText: q.body }).locator('[data-testid="question-approve"]').click();
    await s.locator("article.card", { hasText: q.body }).locator('[data-testid="question-unapprove"]').waitFor({ timeout: 15000 });
  }
  ok((await tid(s, "question-unapprove").count()) === 5, "5개 승인 → 승인 카드 5개 (question-unapprove 5개)");
  ok(
    (await s.locator("article.card", { has: s.locator('[data-testid="question-unapprove"]') }).locator('[data-testid="question-approve"]').count()) === 0,
    "승인한 카드에는 question-approve 없음",
  );
  await checkIds(s, "대회 화면 (출제자, 시작 전, 승인 뒤)");

  // AI 초안 1회 (성공이면 저장, 실패면 실패 문구)
  await tid(s, "ai-draft").click();
  await s.waitForFunction(() => !document.querySelector('[data-testid="ai-draft"]')?.hasAttribute("disabled"), null, {
    timeout: 70000,
  });
  const aiMsg = await result(s);
  ok(aiMsg.startsWith("저장") || aiMsg.startsWith("실패"), `AI 초안 → ${aiMsg}`);

  // ── 응시자: 시작 전에는 응시 단추 없음
  const p1 = await login(browser, "p1");
  const p2 = await login(browser, "p2");
  await p1.goto(contestUrl);
  ok((await tid(p1, "start-attempt").count()) === 0, "시작 전 대회 → start-attempt 없음");
  await checkIds(p1, "대회 화면 (응시자, 시작 전)");
  ok(!(await p1.content()).includes(QUESTIONS[0].body), "응시 전 응시자에게 문항 본문이 안 보임");

  await sleepUntil(startAt + 3000, "대회 시작");

  // ── 응시자2: 먼저 시작해 두고 315초 뒤 제출 (지각)
  await p2.goto(contestUrl);
  await tid(p2, "start-attempt").click();
  await p2.waitForURL(/\/attempt$/, { timeout: 20000 });
  const p2StartedAt = Date.now();
  ok((await tid(p2, "attempt-question").count()) === 5, "응시자2 응시 시작 → 문항 5개");

  // ── 응시자1: 응시, 순서 유지, 화면 이탈, 제출
  await p1.goto(contestUrl);
  await checkIds(p1, "대회 화면 (응시자, 진행 중, 응시 전)");
  await tid(p1, "start-attempt").click();
  await p1.waitForURL(/\/attempt$/, { timeout: 20000 });
  const order1 = await tid(p1, "attempt-question").allTextContents();
  ok(order1.length === 5 && (await tid(p1, "answer-choice").count()) === 20, "응시 화면: 문항 5개, 선택지 20개");
  ok(!(await p1.content()).includes("correct"), "응시 화면 HTML에 correct 글자 없음");
  await checkIds(p1, "응시 화면");
  await p1.reload();
  ok(JSON.stringify(await tid(p1, "attempt-question").allTextContents()) === JSON.stringify(order1), "새로 고침해도 문항·선택지 순서 같음");
  await p1.goto(contestUrl);
  ok((await tid(p1, "start-attempt").count()) === 0 && (await p1.getByText("이어 풀기").count()) === 1, "응시 중 → 이어 풀기 링크, start-attempt 없음");
  await p1.getByText("이어 풀기").click();
  await p1.waitForURL(/\/attempt$/);

  // 화면 이탈 2번 (blur → focus를 두 번)
  for (let k = 0; k < 2; k++) {
    await p1.evaluate(() => window.dispatchEvent(new Event("blur")));
    await p1.waitForTimeout(1500);
    await p1.evaluate(() => window.dispatchEvent(new Event("focus")));
    await p1.waitForTimeout(300);
  }
  ok((await p1.getByText("응시 화면을 2번 벗어났습니다").count()) === 1, "화면 이탈 2번 → 「2번 벗어났습니다」");

  // 정답 4개 + 오답 1개
  const qs = tid(p1, "attempt-question");
  // 같은 글(예: 1443년)이 어떤 문항에선 정답, 다른 문항에선 오답이라 문항 본문으로 그 문항의 정답을 찾는다
  for (let i = 0; i < 5; i++) {
    const body = ((await qs.nth(i).locator("p").first().textContent()) ?? "").trim();
    const right = QUESTIONS.find((q) => q.body === body)!.c[0];
    const labels = qs.nth(i).locator('[data-testid="answer-choice"]');
    const texts = (await labels.allTextContents()).map((t) => t.trim());
    const want = i < 4 ? texts.indexOf(right) : texts.findIndex((t) => t !== right);
    await labels.nth(want).click();
  }
  await p1.reload(); // localStorage 보관 확인
  ok((await p1.locator('input[type="radio"]:checked').count()) === 5, "새로 고침해도 고른 답 5개 유지 (localStorage)");
  await tid(p1, "submit-answers").click();
  await p1.waitForTimeout(2500);
  const sub = await result(p1);
  ok(sub.startsWith("제출") && sub.includes("4문항"), `응시자1 제출 → ${sub}`);
  await tid(p1, "submit-answers").click({ force: true }).catch(() => {});
  ok(await tid(p1, "submit-answers").isDisabled(), "제출 뒤 제출 단추 꺼짐");

  // 내 답안 (공개 전)
  await p1.goto(contestUrl);
  ok((await tid(p1, "my-score").textContent())?.trim() === "4", "my-score = 4");
  ok((await tid(p1, "my-answer-row").count()) === 5, "my-answer-row 5개");
  ok((await tid(p1, "correct-choice").count()) === 0, "정답 공개 전 correct-choice 없음");
  const rowsText = (await tid(p1, "my-answer-row").allTextContents()).join(" ");
  ok(!/정답|오답|맞음|틀림|✓/.test(rowsText.replace(/훈민정음/g, "")), "공개 전 행 안에 정답·오답·맞음·틀림·✓ 글 없음");
  await checkIds(p1, "대회 화면 (응시자, 제출 뒤)");

  // 순위표 (로그인 사용자, 외부인)
  const lb = async (p: Page): Promise<string[][]> => {
    const rows: string[][] = [];
    for (const r of await tid(p, "leaderboard-row").all()) {
      const cells: string[] = [];
      for (const k of ["rank", "name", "score", "elapsed"]) {
        cells.push(((await r.locator(`[data-testid="${k}"]`).textContent()) ?? "").trim());
      }
      rows.push(cells);
    }
    return rows;
  };
  const lb1 = await lb(p1);
  ok(lb1.length === 1 && lb1[0][0] === "1" && lb1[0][1] === "시험응시자1" && lb1[0][2] === "4" && /^\d+$/.test(lb1[0][3]!), `순위표 ${JSON.stringify(lb1)}`);
  await anon.goto(contestUrl);
  ok(JSON.stringify(await lb(anon)) === JSON.stringify(lb1), "로그아웃 상태에서도 같은 순위표");
  ok(!(await anon.content()).includes(QUESTIONS[0].body), "외부인에게 문항 본문 안 보임");
  await checkIds(anon, "대회 화면 (외부인)");

  // 출제자: 시작 뒤 수정 단추 없음, 응시 목록
  await s.goto(contestUrl);
  ok((await tid(s, "question-approve").count()) === 0 && (await tid(s, "source-save").count()) === 0, "시작 뒤 출제자 화면에 승인·자료 저장 없음");
  const leaves = (await tid(s, "leave-count").allTextContents()).map((t) => t.trim()).sort();
  ok(JSON.stringify(leaves) === JSON.stringify(["0", "2"]), `응시 목록 leave-count = ${JSON.stringify(leaves)}`);
  await checkIds(s, "대회 화면 (출제자, 시작 뒤)");

  // ── 응시자2: 시작 315초 뒤 제출 → 지각
  await sleepUntil(p2StartedAt + 315_000, "응시자2 지각 만들기");
  await p2.locator('[data-testid="answer-choice"]').first().click();
  await tid(p2, "submit-answers").click();
  await p2.waitForTimeout(2500);
  const late = await result(p2);
  ok(late.startsWith("지각"), `응시자2 315초 뒤 제출 → ${late}`);
  await anon.reload();
  ok((await lb(anon)).every((r) => r[1] !== "시험응시자2"), "지각한 응시자2는 순위표에 없음");

  // ── 정답 공개 (종료 + 5분)
  await sleepUntil(startAt + 11 * 60_000 + 5000, "정답 공개 (종료 + 5분)");
  await p1.reload();
  const cc = await tid(p1, "correct-choice").allTextContents();
  ok(cc.length === 5 && cc.every((t) => CORRECT_TEXTS.has(t.trim())), "공개 뒤 correct-choice 5개, 모두 정답 글");
  await checkIds(p1, "대회 화면 (응시자, 정답 공개 뒤)");

  console.log(`\n끝: 실패 ${fails}개. 대회 주소 ${contestUrl}`);
  await browser.close();
  process.exit(fails ? 1 : 0);
}

main().catch((e) => {
  console.error("[ERROR]", e instanceof Error ? e.message.split("\n")[0] : e);
  process.exit(2);
});
