import { notFound } from "next/navigation";
import { formatKst, statusLabel } from "@/lib/time";
import { getContest } from "@/server/contests";
import { withDb } from "@/server/db";
import { getViewer } from "@/server/session";

export default async function ContestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [viewer, contest] = await Promise.all([getViewer(), withDb((db) => getContest(db, id))]);
  if (!contest) notFound();
  void viewer; // 작업 7~9에서 사람별 영역에 쓴다

  return (
    <section>
      <h1>{contest.title}</h1>
      <p>
        상태: <strong>{statusLabel(contest.status)}</strong>
      </p>
      <p>
        시작 {formatKst(contest.startsAt)} · 종료 {formatKst(contest.endsAt)} · 정답 공개 {formatKst(contest.revealAt)}
      </p>
    </section>
  );
}
