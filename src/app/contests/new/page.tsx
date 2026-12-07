import { Result } from "@/app/components/Result";
import { blocked } from "@/lib/result";
import { requireViewer } from "@/server/session";
import { NewContestForm } from "./NewContestForm";

export default async function NewContestPage() {
  const viewer = await requireViewer();
  return (
    <section>
      <h1>대회 개최</h1>
      {viewer.role === "setter" ? <NewContestForm /> : <Result value={blocked("출제자만 대회를 개최할 수 있습니다.")} />}
    </section>
  );
}
