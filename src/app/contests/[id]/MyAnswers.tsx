import { TID } from "@/lib/testids";
import { formatKst } from "@/lib/time";
import type { MyAnswers as MyAnswersData } from "@/server/results";

/** 내 답안 (공고 2.6.7항). 정답 공개 전에는 행 안에 정답·채점 표시를 두지 않는다. */
export function MyAnswers({ data, revealAt }: { data: MyAnswersData; revealAt: Date }) {
  return (
    <section className="panel" data-testid={TID.myAnswers}>
      <h2>내 답안</h2>
      <p>
        내 점수: <strong data-testid={TID.myScore}>{data.score}</strong>
      </p>
      {data.late && <p className="muted">지각 제출(0점)로 처리되었습니다.</p>}
      {!data.revealed && <p className="muted">정답은 {formatKst(revealAt)}에 공개됩니다.</p>}
      <table>
        <thead>
          <tr>
            <th>문항</th>
            <th>내가 고른 답</th>
            {data.revealed && <th>정답</th>}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r, i) => (
            <tr key={i} data-testid={TID.myAnswerRow}>
              <td>{r.body}</td>
              <td data-testid={TID.myChoice}>{r.myChoice ?? "고르지 않음"}</td>
              {data.revealed && <td data-testid={TID.correctChoice}>{r.correctChoice}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
