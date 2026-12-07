// 화면 아래쪽 표시 (공고 2.6.9항)
export const SUBMITTER = "1996 황지원";

export function buildSha(sha: string | undefined): string {
  return sha ? sha.slice(0, 7) : "local";
}
