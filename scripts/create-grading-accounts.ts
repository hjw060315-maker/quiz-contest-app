/**
 * 채점용 계정 5개를 만든다 (공고 4.2절 1번). 로컬에서 사용자가 직접 실행한다.
 *   npx tsx --env-file=.env.local scripts/create-grading-accounts.ts
 * - 비밀번호는 계정마다 터미널에서 입력받고, 화면·파일·저장소에 남기지 않는다.
 * - 이메일 확인 없이 바로 로그인되도록 email_confirm: true 로 만든다.
 * - 이미 있는 계정은 비밀번호를 바꾸지 않고 건너뛰며, 프로필(역할·표시 이름)만 확인한다.
 */
import { createInterface } from "node:readline";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";

const ACCOUNTS = [
  { email: "haewoong150+setter1@gmail.com", displayName: "출제자1", role: "setter" },
  { email: "haewoong150+setter2@gmail.com", displayName: "출제자2", role: "setter" },
  { email: "haewoong150+player1@gmail.com", displayName: "응시자1", role: "player" },
  { email: "haewoong150+player2@gmail.com", displayName: "응시자2", role: "player" },
  { email: "haewoong150+player3@gmail.com", displayName: "응시자3", role: "player" },
] as const;

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    let muted = false;
    const r = rl as unknown as { _writeToOutput: (s: string) => void; output: NodeJS.WriteStream };
    const original = r._writeToOutput.bind(rl);
    r._writeToOutput = (s: string) => (muted ? r.output.write(s.includes("\n") ? "\n" : "*") : original(s));
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
    muted = true;
  });
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret || !process.env.DATABASE_URL) {
    throw new Error(".env.local에 NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, DATABASE_URL이 필요합니다.");
  }
  const admin = createClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false } });
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();

  const { data: list, error: listError } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (listError) throw listError;

  for (const acc of ACCOUNTS) {
    let userId = list.users.find((u) => u.email?.toLowerCase() === acc.email)?.id;
    if (userId) {
      console.log(`[건너뜀] ${acc.email} 계정이 이미 있습니다 (비밀번호는 바꾸지 않음).`);
    } else {
      const password = await askHidden(`${acc.displayName} (${acc.email}) 비밀번호: `);
      if (!password) throw new Error("비밀번호가 비어 있습니다.");
      const { data, error } = await admin.auth.admin.createUser({ email: acc.email, password, email_confirm: true });
      if (error || !data.user) throw error ?? new Error("계정을 만들지 못했습니다.");
      userId = data.user.id;
      console.log(`[만듦] ${acc.email}`);
    }

    const r = await db.query(
      `INSERT INTO qz_profiles (user_id, display_name, role) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO NOTHING RETURNING user_id`,
      [userId, acc.displayName, acc.role],
    );
    const p = (await db.query("SELECT display_name, role FROM qz_profiles WHERE user_id = $1", [userId])).rows[0];
    const okProfile = p.display_name === acc.displayName && p.role === acc.role;
    console.log(
      `  프로필: ${p.display_name} / ${p.role} ${r.rowCount ? "(새로 넣음)" : "(이미 있음)"} ${okProfile ? "OK" : "← 표와 다름! 확인 필요"}`,
    );
  }
  await db.end();
  console.log("\n끝. 이제 앱에서 5개 계정으로 로그인해 확인하세요.");
}

main().catch((e) => {
  console.error("오류:", e instanceof Error ? e.message : e);
  process.exit(1);
});
