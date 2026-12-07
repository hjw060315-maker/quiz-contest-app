import { TID } from "@/lib/testids";
import type { AttemptListRow } from "@/server/results";

/** 출제자의 응시 목록. 순위표 표지(name, score)와 섞이지 않게 leave-count만 쓴다. */
export function AttemptList({ rows }: { rows: AttemptListRow[] }) {
  return (
    <section className="panel">
      <h2>응시 목록</h2>
      {rows.length === 0 ? (
        <p className="muted">아직 응시한 사람이 없습니다.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>이름</th>
              <th>상태</th>
              <th>점수</th>
              <th>화면 이탈 횟수</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>{r.name}</td>
                <td>{r.status}</td>
                <td>{r.score ?? "-"}</td>
                <td data-testid={TID.leaveCount}>{r.leaveCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
