import { notFound } from "next/navigation";
import { formatKst, statusLabel } from "@/lib/time";
import { getMyAttempt, whyCannotStart } from "@/server/attempts";
import { getContest } from "@/server/contests";
import { withDb } from "@/server/db";
import { listQuestionsForSetter } from "@/server/questions";
import { getViewer } from "@/server/session";
import { PlayerPanel } from "./PlayerPanel";
import { SetterPanel } from "./SetterPanel";

// AI 초안 서버 동작이 이 화면에서 돈다 (AI 전체 제한 40초, DESIGN 7절)
export const maxDuration = 60;

export default async function ContestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await getViewer();
  const data = await withDb(async (db) => {
    const contest = await getContest(db, id);
    if (!contest) return null;
    // 그 대회 setter가 아니면 null (정답이 담긴 문항은 setter에게만)
    const setterQuestions = await listQuestionsForSetter(db, viewer, contest.id);
    const myAttempt = await getMyAttempt(db, viewer, contest.id);
    const cannotStart = viewer?.role === "player" && !myAttempt ? await whyCannotStart(db, viewer, contest.id) : null;
    return { contest, setterQuestions, myAttempt, cannotStart };
  });
  if (!data) notFound();
  const { contest, setterQuestions, myAttempt, cannotStart } = data;

  return (
    <section>
      <h1>{contest.title}</h1>
      <p>
        상태: <strong>{statusLabel(contest.status)}</strong>
      </p>
      <p>
        시작 {formatKst(contest.startsAt)} · 종료 {formatKst(contest.endsAt)} · 정답 공개 {formatKst(contest.revealAt)}
      </p>

      {setterQuestions && (
        <SetterPanel
          contestId={contest.id}
          started={contest.status !== "before"}
          sourceText={contest.sourceText}
          questions={setterQuestions}
        />
      )}

      {viewer?.role === "player" && !myAttempt?.submittedAt && (
        <PlayerPanel contestId={contest.id} cannotStart={cannotStart} inProgress={myAttempt !== null} />
      )}
    </section>
  );
}
