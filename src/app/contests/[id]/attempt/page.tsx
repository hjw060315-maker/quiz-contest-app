import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getAttemptSheet } from "@/server/attempts";
import { dbNow, getContest } from "@/server/contests";
import { withDb } from "@/server/db";
import { requireViewer } from "@/server/session";
import { AttemptForm } from "./AttemptForm";

export default async function AttemptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requireViewer();
  const data = await withDb(async (db) => {
    const contest = await getContest(db, id);
    if (!contest) return null;
    return { contest, sheet: await getAttemptSheet(db, viewer, contest.id), now: await dbNow(db) };
  });
  if (!data) notFound();
  const { contest, sheet, now } = data;
  // 본인 응시가 없으면 대회 화면으로
  if (!sheet) redirect(`/contests/${contest.id}`);

  return (
    <section>
      <h1>{contest.title}</h1>
      {sheet.submitted ? (
        <p>
          이미 제출한 응시입니다. <Link href={`/contests/${contest.id}`}>대회 화면으로</Link>
        </p>
      ) : (
        <AttemptForm
          contestId={contest.id}
          attemptId={sheet.attemptId}
          deadline={sheet.deadline.toISOString()}
          serverNow={now.toISOString()}
          initialLeaveCount={sheet.leaveCount}
          questions={sheet.questions}
        />
      )}
    </section>
  );
}
