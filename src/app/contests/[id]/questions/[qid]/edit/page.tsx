import Link from "next/link";
import { Result } from "@/app/components/Result";
import { blocked } from "@/lib/result";
import { getContest } from "@/server/contests";
import { withDb } from "@/server/db";
import { listQuestionsForSetter } from "@/server/questions";
import { requireViewer } from "@/server/session";
import { EditQuestionForm } from "./EditQuestionForm";

export default async function EditQuestionPage({ params }: { params: Promise<{ id: string; qid: string }> }) {
  const { id, qid } = await params;
  const viewer = await requireViewer();
  const data = await withDb(async (db) => {
    const contest = await getContest(db, id);
    const questions = contest ? await listQuestionsForSetter(db, viewer, contest.id) : null;
    return { contest, question: questions?.find((q) => q.id === qid) ?? null };
  });

  let reason: string | null = null;
  if (!data.contest || !data.question) reason = "이 대회 출제자의 문항만 고칠 수 있습니다.";
  else if (data.contest.status !== "before") reason = "대회가 시작되어 문항과 자료를 바꿀 수 없습니다.";

  return (
    <section>
      <h1>문항 고치기</h1>
      <p>
        <Link href={`/contests/${id}`}>← 대회 화면으로</Link>
      </p>
      {reason || !data.question ? (
        <Result value={blocked(reason ?? "")} />
      ) : (
        <EditQuestionForm contestId={id} questionId={qid} value={data.question} />
      )}
    </section>
  );
}
