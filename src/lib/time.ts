// 시각 규칙 (공고 2.2절 3·5번, 2.3절 1번, 2.6.10항)
export const ATTEMPT_LIMIT_SEC = 300; // 응시 제한 시간 5분
export const REVEAL_DELAY_SEC = 300; // 정답 공개 = 종료 시각 + 제한 시간
export const MIN_CONTEST_SEC = 360; // 대회 길이 6분 이상
export const MAX_CONTEST_SEC = 86_400; // 24시간 이하

const KST_OFFSET_MIN = 9 * 60;
const TIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/;

/** 시각 칸 값을 읽는다. 오프셋이 없으면 한국 시각(+09:00)으로 본다. 형식이 틀리면 null. */
export function parseContestTime(raw: string): Date | null {
  const m = TIME_RE.exec(raw.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s = "0", tz] = m;
  const parts = [y, mo, d, h, mi, s].map(Number) as [number, number, number, number, number, number];
  const [Y, M, D, H, MI, S] = parts;

  // 날짜가 실제로 있는지 (예: 2월 30일 거부) 확인
  const naive = new Date(Date.UTC(Y, M - 1, D, H, MI, S));
  if (
    naive.getUTCFullYear() !== Y || naive.getUTCMonth() !== M - 1 || naive.getUTCDate() !== D ||
    naive.getUTCHours() !== H || naive.getUTCMinutes() !== MI || naive.getUTCSeconds() !== S
  ) return null;

  let offsetMin = KST_OFFSET_MIN;
  if (tz === "Z") offsetMin = 0;
  else if (tz) {
    const sign = tz.startsWith("-") ? -1 : 1;
    const [oh, om] = tz.slice(1).split(":").map(Number);
    if (oh > 14 || om > 59) return null;
    offsetMin = sign * (oh * 60 + om);
  }
  return new Date(naive.getTime() - offsetMin * 60_000);
}

/** 한국 시각으로 "YYYY-MM-DD HH:mm" */
export function formatKst(d: Date): string {
  const k = new Date(d.getTime() + KST_OFFSET_MIN * 60_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}

/** 대회 시각 검사. 막히면 이유, 통과하면 null. now는 DB 시각을 넣는다. */
export function checkContestWindow(starts: Date, ends: Date, now: Date): string | null {
  // 지금이 속한 분의 시작보다 이르면 과거로 본다 (분 단위 입력 허용, DESIGN 4절)
  const minuteStart = Math.floor(now.getTime() / 60_000) * 60_000;
  if (starts.getTime() < minuteStart) return "시작 시각은 지금 이후여야 합니다.";
  const lengthSec = (ends.getTime() - starts.getTime()) / 1000;
  if (lengthSec < MIN_CONTEST_SEC) return "대회 길이는 6분 이상이어야 합니다.";
  if (lengthSec > MAX_CONTEST_SEC) return "대회 길이는 24시간 이하여야 합니다.";
  return null;
}

export function statusLabel(s: "before" | "running" | "ended"): "시작 전" | "진행 중" | "끝남" {
  return s === "before" ? "시작 전" : s === "running" ? "진행 중" : "끝남";
}
