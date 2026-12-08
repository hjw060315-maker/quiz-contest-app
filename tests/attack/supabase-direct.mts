/**
 * 허점 시험 H1~H5: 브라우저 대신 Supabase REST·Auth에 직접 요청한다 (TEST-PLAN 4.1절).
 *   npx tsx --env-file=.env.local tests/attack/supabase-direct.mts
 * 키 값은 찍지 않는다. 출력의 $PUBLISHABLE_KEY, $USER_TOKEN 은 변수 이름이다.
 * H3·H5에는 시험용 계정(.superpowers/e2e/accounts.json, git 제외)을 쓴다.
 */
import { readFileSync } from "node:fs";

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const ACC = JSON.parse(readFileSync(".superpowers/e2e/accounts.json", "utf8"));
const TABLES = ["qz_profiles", "qz_contests", "qz_questions", "qz_attempts", "qz_attempt_questions", "qz_responses"];
let bad = 0;

async function req(id: string, method: string, path: string, opts: { token?: string; body?: unknown; expectBlocked: boolean }) {
  const headers: Record<string, string> = { apikey: KEY, Authorization: `Bearer ${opts.token ?? KEY}` };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  headers.Prefer = "return=representation";
  const res = await fetch(`${URL_}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const text = (await res.text()).replace(/\s+/g, " ").slice(0, 160);
  const blocked = res.status >= 400;
  if (blocked !== opts.expectBlocked) bad++;
  const auth = opts.token ? "$USER_TOKEN" : "$PUBLISHABLE_KEY";
  console.log(`${id} ${blocked === opts.expectBlocked ? "[막힘 OK]" : "[뚫림!!]"} ${method} ${path} (Authorization: Bearer ${auth})`);
  console.log(`     → ${res.status} ${text}`);
}

async function signIn(email: string, password: string): Promise<string | null> {
  const res = await fetch(`${URL_}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const j = (await res.json()) as { access_token?: string };
  return j.access_token ?? null;
}

const fakeId = "00000000-0000-0000-0000-000000000000";

console.log("# H1 publishable 키로 6개 표 읽기");
for (const t of TABLES) await req("H1", "GET", `/rest/v1/${t}?select=*&limit=1`, { expectBlocked: true });

console.log("# H2 publishable 키로 쓰기");
await req("H2", "POST", "/rest/v1/qz_contests", {
  body: { setter_id: fakeId, title: "x", starts_at: "2030-01-01T00:00:00Z", ends_at: "2030-01-01T01:00:00Z" },
  expectBlocked: true,
});
await req("H2", "PATCH", `/rest/v1/qz_attempts?id=neq.${fakeId}`, { body: { score: 999 }, expectBlocked: true });
await req("H2", "PATCH", `/rest/v1/qz_profiles?user_id=neq.${fakeId}`, { body: { role: "setter" }, expectBlocked: true });
await req("H2", "DELETE", `/rest/v1/qz_questions?id=neq.${fakeId}`, { expectBlocked: true });

console.log("# H3 응시자로 로그인해 받은 토큰으로 반복");
const token = await signIn(ACC.p1.email, ACC.p1.password);
console.log(`     (시험응시자1 로그인 토큰 받음: ${token ? "예" : "아니오"})`);
if (token) {
  for (const t of TABLES) await req("H3", "GET", `/rest/v1/${t}?select=*&limit=1`, { token, expectBlocked: true });
  await req("H3", "PATCH", `/rest/v1/qz_attempts?id=neq.${fakeId}`, { token, body: { score: 999 }, expectBlocked: true });
  await req("H3", "PATCH", `/rest/v1/qz_profiles?user_id=neq.${fakeId}`, { token, body: { role: "setter" }, expectBlocked: true });
  await req("H3", "POST", "/rest/v1/qz_responses", { token, body: { attempt_id: fakeId, question_id: fakeId, choice: 1 }, expectBlocked: true });
} else bad++;

console.log("# H4 qz_ 트리거 함수를 RPC로 부르기");
for (const f of ["qz_attempts_locked_after_submit", "qz_profiles_role_locked"]) {
  await req("H4", "POST", `/rest/v1/rpc/${f}`, { body: {}, expectBlocked: true });
}

console.log("# H5 직접 가입 뒤 바로 로그인");
const email = "qz-e2e-signup@example.test";
const pw = `Aa1!${crypto.randomUUID()}`;
const su = await fetch(`${URL_}/auth/v1/signup`, {
  method: "POST",
  headers: { apikey: KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ email, password: pw }),
});
console.log(`H5 POST /auth/v1/signup (email: ${email}) → ${su.status} ${(await su.text()).replace(/\s+/g, " ").slice(0, 160)}`);
const t5 = await signIn(email, pw);
if (t5) bad++;
console.log(`H5 ${t5 ? "[뚫림!!]" : "[막힘 OK]"} 가입 직후 비밀번호 로그인 → 토큰 ${t5 ? "받음" : "못 받음"}`);

console.log(`\n끝: 뚫린 항목 ${bad}개`);
process.exit(bad ? 1 : 0);
