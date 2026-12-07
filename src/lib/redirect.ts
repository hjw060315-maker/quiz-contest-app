/** 로그인 뒤 돌아갈 주소. 앱 안 주소("/"로 시작, "//"나 "/\\"로 시작하지 않음)만 허용한다. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
