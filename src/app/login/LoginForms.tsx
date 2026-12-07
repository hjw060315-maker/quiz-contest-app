"use client";

import { useActionState } from "react";
import type { ActionResult } from "@/lib/result";
import { TID } from "@/lib/testids";
import { Result } from "@/app/components/Result";
import { loginWithGithub, loginWithPassword } from "./actions";

export function LoginForms({ initialResult = null }: { initialResult?: ActionResult | null }) {
  const [pwResult, pwAction, pwPending] = useActionState(loginWithPassword, null);
  const [ghResult, ghAction, ghPending] = useActionState(loginWithGithub, null);

  return (
    <>
      <form action={ghAction} className="panel">
        <h2>깃허브로 로그인</h2>
        <button type="submit" className="primary" data-testid={TID.loginGithub} disabled={ghPending}>
          {ghPending ? "깃허브로 이동 중…" : "깃허브로 로그인"}
        </button>
      </form>

      <form action={pwAction} className="panel">
        <h2>이메일로 로그인 (채점용 계정)</h2>
        <label htmlFor="email">이메일</label>
        <input id="email" name="email" type="email" autoComplete="username" required data-testid={TID.loginEmail} />
        <label htmlFor="password">비밀번호</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          data-testid={TID.loginPassword}
        />
        <p>
          <button type="submit" className="primary" data-testid={TID.loginSubmit} disabled={pwPending}>
            로그인
          </button>
        </p>
      </form>

      {/* 결과 안내는 하나만: 방금 한 동작의 결과, 없으면 주소로 받은 로그인 실패 안내 */}
      <Result value={pwResult ?? ghResult ?? initialResult} />
    </>
  );
}
