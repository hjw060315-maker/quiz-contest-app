import { redirect } from "next/navigation";
import { loginErrorResult } from "@/lib/login-error";
import { getViewer } from "@/server/session";
import { LoginForms } from "./LoginForms";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  if (await getViewer()) redirect("/");
  const { error } = await searchParams;
  return (
    <section>
      <h1>로그인</h1>
      <LoginForms initialResult={loginErrorResult(error)} />
    </section>
  );
}
