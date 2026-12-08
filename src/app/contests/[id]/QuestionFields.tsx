import type { QuestionDraft } from "@/lib/approval";
import { TID } from "@/lib/testids";

/**
 * 문항 넣기 칸과 고치기 칸이 함께 쓰는 입력들 (DESIGN 5.3절 11~23번 표지).
 * 빈 칸은 브라우저 required로 조용히 막지 않고, 서버가 「막힘:」으로 알린다 (공고 2.4절, rules-reviewer 지적 3).
 */
export function QuestionFields({ value, idPrefix }: { value?: QuestionDraft; idPrefix: string }) {
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <>
      <label htmlFor={id("body")}>본문</label>
      <textarea id={id("body")} name="body" maxLength={1000} defaultValue={value?.body} data-testid={TID.questionBody} />
      {([1, 2, 3, 4] as const).map((n) => (
        <div key={n}>
          <label htmlFor={id(`choice${n}`)}>선택지 {n}</label>
          <input
            id={id(`choice${n}`)}
            name={`choice${n}`}
            type="text"
            maxLength={200}
            defaultValue={value?.choices[n - 1]}
            data-testid={TID.questionChoice(n)}
          />
        </div>
      ))}
      <label htmlFor={id("correct")}>정답</label>
      <select id={id("correct")} name="correct" defaultValue={String(value?.correct ?? 1)} data-testid={TID.questionCorrect}>
        {[1, 2, 3, 4].map((n) => (
          <option key={n} value={n}>
            {n}번
          </option>
        ))}
      </select>
      <label htmlFor={id("criterion")}>판단 기준 (「가장」「최초」 같은 말이 있으면 꼭)</label>
      <input
        id={id("criterion")}
        name="criterion"
        type="text"
        maxLength={500}
        defaultValue={value?.criterion}
        data-testid={TID.questionCriterion}
      />
      <label htmlFor={id("evidence")}>근거 문장 (자료에 있는 문장 그대로)</label>
      <textarea
        id={id("evidence")}
        name="evidence"
        maxLength={2000}
        defaultValue={value?.evidence}
        data-testid={TID.questionEvidence}
      />
      <label htmlFor={id("evidenceSource")}>근거의 출처</label>
      <input
        id={id("evidenceSource")}
        name="evidenceSource"
        type="text"
        maxLength={500}
        defaultValue={value?.evidenceSource}
        data-testid={TID.questionEvidenceSource}
      />
    </>
  );
}
