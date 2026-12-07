import { TID } from "@/lib/testids";
import type { ActionResult } from "@/lib/result";

/** 결과 안내 (공고 2.6.6항 result). 글은 「제출」「지각」「막힘」「실패」 등으로 시작한다. */
export function Result({ value }: { value: ActionResult | null | undefined }) {
  if (!value) return null;
  return (
    <p data-testid={TID.result} role="status" className={`result ${value.ok ? "good" : "bad"}`}>
      {value.message}
    </p>
  );
}
