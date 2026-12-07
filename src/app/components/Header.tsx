import Link from "next/link";
import { TID } from "@/lib/testids";
import { getViewer } from "@/server/session";
import { logoutAction } from "@/app/login/actions";

const ROLE_LABEL = { setter: "출제자", player: "응시자" } as const;

export async function Header() {
  const viewer = await getViewer();
  return (
    <header className="site-header">
      <Link href="/" className="brand">
        퀴즈 대회
      </Link>
      <nav className="row">
        {viewer ? (
          <>
            {viewer.role ? (
              <span>
                {viewer.displayName}({ROLE_LABEL[viewer.role]})
              </span>
            ) : (
              <Link href="/onboarding">역할 정하기</Link>
            )}
            <form action={logoutAction}>
              <button type="submit" data-testid={TID.logout}>
                로그아웃
              </button>
            </form>
          </>
        ) : (
          <Link href="/login">로그인</Link>
        )}
      </nav>
    </header>
  );
}
