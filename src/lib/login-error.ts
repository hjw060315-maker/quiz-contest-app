import { failed, type ActionResult } from "./result";

// 로그인 화면 주소의 ?error= 값 → 결과 안내. 정해 둔 코드만 받는다.
// 주소에 아무 글이나 넣어 「제출」 같은 글을 보이게 할 수 없도록 글 자체는 주소에서 받지 않는다 (DESIGN 5.5절).
const MESSAGES: Record<string, string> = {
  github: "깃허브 로그인을 마치지 못했습니다. 다시 눌러 주세요.",
};

export function loginErrorResult(code: string | string[] | undefined): ActionResult | null {
  if (typeof code !== "string" || !Object.hasOwn(MESSAGES, code)) return null;
  return failed(MESSAGES[code]);
}
