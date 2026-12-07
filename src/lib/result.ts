// 서버 동작의 결과. message는 화면의 result 표지 안에 그대로 보인다.
// 공고 2.6.6항: 결과 글은 「제출」, 「지각」, 「막힘」, 「실패」 가운데 하나로 시작한다.
export type ActionResult = { ok: boolean; message: string };

export function done(message: string): ActionResult {
  return { ok: true, message };
}

export function blocked(reason: string): ActionResult {
  return { ok: false, message: `막힘: ${reason}` };
}

export function failed(reason: string): ActionResult {
  return { ok: false, message: `실패: ${reason}` };
}
