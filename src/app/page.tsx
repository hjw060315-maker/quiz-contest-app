import Link from "next/link";
import { TID } from "@/lib/testids";
import { formatKst, statusLabel } from "@/lib/time";
import { listContests } from "@/server/contests";
import { withDb } from "@/server/db";
import { getViewer } from "@/server/session";

export default async function HomePage() {
  const [viewer, contests] = await Promise.all([getViewer(), withDb(listContests)]);
  return (
    <section>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>대회 목록</h1>
        {viewer?.role === "setter" && (
          <Link href="/contests/new" data-testid={TID.contestNew}>
            + 대회 개최
          </Link>
        )}
      </div>
      {contests.length === 0 ? (
        <p className="muted">아직 대회가 없습니다.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>대회</th>
              <th>상태</th>
              <th>시작</th>
              <th>종료</th>
            </tr>
          </thead>
          <tbody>
            {contests.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/contests/${c.id}`} data-testid={TID.contestLink}>
                    {c.title}
                  </Link>
                </td>
                <td>{statusLabel(c.status)}</td>
                <td>{formatKst(c.startsAt)}</td>
                <td>{formatKst(c.endsAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
