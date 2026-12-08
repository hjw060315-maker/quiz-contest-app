/**
 * 「답안 제출」을 같은 순간에 두 번 눌러도 화면에 제출 결과가 보이는지 확인한다 (동시 사용 시험에서 찾은 버그).
 *   (먼저 다른 창에서 npx next start -p 3000)
 *   npx tsx --env-file=.env.local tests/e2e/double-submit.mts [앱 주소, 기본 http://localhost:3000]
 * 시험용 계정은 .superpowers/e2e/accounts.json (git 제외)의 setter, p1. 대회는 DB에 바로 만들고 끝나면 지운다.
 */
import { readFileSync } from "node:fs";
import pg from "pg";
import { chromium } from "playwright-core";

const BASE = process.argv[2] ?? "http://localhost:3000";
const ACC = JSON.parse(readFileSync(".superpowers/e2e/accounts.json", "utf8")) as Record<string, { email: string; password: string }>;
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await db.connect();
const uid = async (k: string) => (await db.query("SELECT id FROM auth.users WHERE email = $1", [ACC[k].email])).rows[0].id as string;

const contestId = (await db.query(
  `INSERT INTO qz_contests (setter_id, title, starts_at, ends_at, source_text)
   VALUES ($1, '두 번 제출 시험', now() + interval '1 hour', now() + interval '2 hours', '자료 문장 하나.') RETURNING id`,
  [await uid("setter")],
)).rows[0].id as string;
for (let k = 1; k <= 5; k++)
  await db.query(
    `INSERT INTO qz_questions (contest_id, body, choices, correct_choice, approved, evidence, evidence_source)
     VALUES ($1, $2, $3, 1, true, '자료 문장 하나.', '자료')`,
    [contestId, `문항 ${k}`, [`정답${k}`, `오답${k}a`, `오답${k}b`, `오답${k}c`]],
  );
await db.query("UPDATE qz_contests SET starts_at = now() - interval '5 seconds' WHERE id = $1", [contestId]);

let code = 1;
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const p = await (await browser.newContext()).newPage();
  await p.goto(`${BASE}/login`);
  await p.fill('[data-testid="login-email"]', ACC.p1.email);
  await p.fill('[data-testid="login-password"]', ACC.p1.password);
  await p.click('[data-testid="login-submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
  await p.goto(`${BASE}/contests/${contestId}`);
  await p.click('[data-testid="start-attempt"]');
  await p.waitForURL(/\/attempt$/, { timeout: 20000 });
  const qs = p.locator('[data-testid="attempt-question"]');
  for (let i = 0; i < 5; i++) await qs.nth(i).getByText(`정답${(await qs.nth(i).locator("p").first().textContent())!.trim().split(" ")[1]}`).click();

  // 단추가 꺼지기 전에 같은 순간 두 번 누른다
  await p.evaluate(() => {
    const btn = document.querySelector<HTMLButtonElement>('[data-testid="submit-answers"]')!;
    btn.click();
    btn.click();
  });
  await p.waitForTimeout(4000);
  const shown = ((await p.locator('[data-testid="result"]').last().textContent()) ?? "").trim();
  const row = (await db.query("SELECT score, (SELECT count(*)::int FROM qz_responses r WHERE r.attempt_id = a.id) n FROM qz_attempts a WHERE contest_id = $1", [contestId])).rows[0];
  console.log(`화면 result: ${shown}`);
  console.log(`DB: score=${row.score}, 응답 ${row.n}개`);
  const good = shown === "제출: 5문항 중 5문항을 맞혔습니다." && row.score === 5 && row.n === 5;
  console.log(good ? "[OK]   두 번 눌러도 제출 결과가 보임" : "[FAIL] 두 번 누르면 제출 결과 대신 다른 글이 보임");
  code = good ? 0 : 1;
} finally {
  await browser.close();
  await db.query("DELETE FROM qz_attempts WHERE contest_id = $1", [contestId]);
  await db.query("BEGIN");
  await db.query("ALTER TABLE qz_questions DISABLE TRIGGER qz_questions_locked_after_start");
  await db.query("DELETE FROM qz_contests WHERE id = $1", [contestId]);
  await db.query("ALTER TABLE qz_questions ENABLE TRIGGER qz_questions_locked_after_start");
  await db.query("COMMIT");
  await db.end();
}
process.exit(code);
