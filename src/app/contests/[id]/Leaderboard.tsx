import { TID } from "@/lib/testids";
import type { LeaderboardRow } from "@/server/results";

/** 순위표 (공고 2.6.8항). 누구에게나 보인다. 칸에는 숫자만. */
export function Leaderboard({ rows }: { rows: LeaderboardRow[] }) {
  return (
    <section>
      <h2>순위표</h2>
      {rows.length === 0 ? (
        <p className="muted">아직 제출한 사람이 없습니다.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>순위</th>
              <th>이름</th>
              <th>점수</th>
              <th>시간(초)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} data-testid={TID.leaderboardRow}>
                <td data-testid={TID.rank}>{r.rank}</td>
                <td data-testid={TID.name}>{r.name}</td>
                <td data-testid={TID.score}>{r.score}</td>
                <td data-testid={TID.elapsed}>{r.elapsed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
