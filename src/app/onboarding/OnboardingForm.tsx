"use client";

import { useActionState } from "react";
import { Result } from "@/app/components/Result";
import { chooseRoleAction } from "./actions";

export function OnboardingForm({ suggestedName }: { suggestedName: string }) {
  const [result, action, pending] = useActionState(chooseRoleAction, null);
  return (
    <form action={action} className="panel">
      <fieldset>
        <legend>역할</legend>
        <label>
          <input type="radio" name="role" value="setter" required /> 출제자 (대회를 열고 문항을 냅니다)
        </label>
        <label>
          <input type="radio" name="role" value="player" /> 응시자 (대회에 응시합니다)
        </label>
      </fieldset>
      <label htmlFor="displayName">표시 이름 (순위표에 보입니다, 1~30자)</label>
      <input id="displayName" name="displayName" type="text" maxLength={30} required defaultValue={suggestedName} />
      <p className="muted">역할은 한 번 정하면 바꿀 수 없습니다.</p>
      <button type="submit" className="primary" disabled={pending}>
        저장
      </button>
      <Result value={result} />
    </form>
  );
}
