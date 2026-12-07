"use client";

import { useActionState } from "react";
import { TID } from "@/lib/testids";
import { Result } from "@/app/components/Result";
import { createContestAction } from "./actions";

export function NewContestForm() {
  const [result, action, pending] = useActionState(createContestAction, null);
  return (
    <form action={action} className="panel">
      <label htmlFor="title">대회 이름</label>
      <input id="title" name="title" type="text" maxLength={100} required data-testid={TID.contestTitle} />
      <label htmlFor="starts">시작 시각 (한국 시각)</label>
      <input id="starts" name="starts" type="datetime-local" required data-testid={TID.contestStarts} />
      <label htmlFor="ends">종료 시각 (한국 시각)</label>
      <input id="ends" name="ends" type="datetime-local" required data-testid={TID.contestEnds} />
      <p className="muted">대회 길이는 6분 이상 24시간 이하입니다. 시작한 뒤에는 문항과 시각을 고칠 수 없습니다.</p>
      <button type="submit" className="primary" data-testid={TID.contestSave} disabled={pending}>
        저장
      </button>
      <Result value={result} />
    </form>
  );
}
