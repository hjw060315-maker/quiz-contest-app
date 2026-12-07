import { redirect } from "next/navigation";
import { getViewer } from "@/server/session";
import { LoginForms } from "./LoginForms";

export default async function LoginPage() {
  if (await getViewer()) redirect("/");
  return (
    <section>
      <h1>로그인</h1>
      <LoginForms />
    </section>
  );
}
