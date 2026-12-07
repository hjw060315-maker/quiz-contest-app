// 초안 승인 조건 (공고 2.5절 3번, DESIGN 6.1절)
export type QuestionDraft = {
  body: string;
  choices: string[];
  correct: number;
  criterion: string;
  evidence: string;
  evidenceSource: string;
};

export const SUPERLATIVES = ["가장", "최초", "최고", "제일", "최대", "최소"] as const;

/** NFC 정규화, 연속 공백·줄바꿈을 공백 하나로, 앞뒤 공백 제거 */
export function normalizeText(s: string): string {
  return s.normalize("NFC").replace(/\s+/g, " ").trim();
}

/** 승인을 막을 이유를 돌려준다. 모든 조건을 지키면 null. */
export function checkApproval(q: QuestionDraft, sourceText: string): string | null {
  // 1. 최상급 표현 → 판단 기준
  const text = [q.body, ...q.choices].join("\n");
  const word = SUPERLATIVES.find((w) => text.includes(w));
  if (word && !q.criterion.trim()) {
    return `최상급 표현(「${word}」)이 있어 판단 기준이 필요합니다.`;
  }

  // 2. 근거 문장이 자료에 그대로 있음
  const evidence = normalizeText(q.evidence);
  if (!evidence) return "근거 문장이 비어 있습니다.";
  if (!normalizeText(sourceText).includes(evidence)) return "근거 문장이 자료에 없습니다.";

  // 3. 근거의 출처
  if (!q.evidenceSource.trim()) return "근거의 출처가 비어 있습니다.";

  // 4. 선택지 4개, 비어 있지 않고 서로 다름
  if (q.choices.length !== 4) return "선택지는 4개여야 합니다.";
  const choices = q.choices.map((c) => c.trim());
  if (choices.some((c) => !c)) return "빈 선택지가 있습니다.";
  if (new Set(choices).size !== 4) return "선택지 4개가 서로 달라야 합니다.";

  return null;
}
