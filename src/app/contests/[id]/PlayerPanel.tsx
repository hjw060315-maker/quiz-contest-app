"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Result } from "@/app/components/Result";
import type { ActionResult } from "@/lib/result";
import { TID } from "@/lib/testids";
import { startAttemptAction } from "./attempt/actions";

type Props = {
  contestId: string;
  /** 응시를 시작할 수 없는 이유. null이면 시작 단추를 보인다. */
  cannotStart: string | null;
  /** 미제출 응시가 있으면 true → 「이어 풀기」 */
  inProgress: boolean;
};

export function PlayerPanel({ contestId, cannotStart, inProgress }: Props) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  if (inProgress) {
    // 이어 풀기 링크에는 start-attempt 표지를 붙이지 않는다 (DESIGN 5.3절 26번)
    return (
      <section className="panel">
        <Link href={`/contests/${contestId}/attempt`}>이어 풀기</Link>
      </section>
    );
  }

  return (
    <section className="panel">
      {cannotStart === null ? (
        <button
          type="button"
          className="primary"
          disabled={pending}
          data-testid={TID.startAttempt}
          onClick={() => startTransition(async () => setResult(await startAttemptAction(contestId)))}
        >
          응시 시작
        </button>
      ) : (
        <p className="muted">{cannotStart}</p>
      )}
      <Result value={result} />
    </section>
  );
}
