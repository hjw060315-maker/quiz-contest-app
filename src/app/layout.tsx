import type { Metadata } from "next";
import Link from "next/link";
import { TID } from "@/lib/testids";
import { buildSha, SUBMITTER } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  title: "퀴즈 대회",
  description: "공정한 온라인 퀴즈 대회",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>
        <header className="site-header">
          <Link href="/" className="brand">
            퀴즈 대회
          </Link>
        </header>
        <main className="site-main">{children}</main>
        <footer className="site-footer">
          <span data-testid={TID.buildSha}>{buildSha(process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA)}</span>
          {" · "}
          <span data-testid={TID.submitter}>{SUBMITTER}</span>
        </footer>
      </body>
    </html>
  );
}
