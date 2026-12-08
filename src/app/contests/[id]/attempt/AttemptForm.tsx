"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Result } from "@/app/components/Result";
import type { ActionResult } from "@/lib/result";
import { TID } from "@/lib/testids";
import type { SheetQuestion } from "@/server/attempts";
import { submitAnswersAction } from "./actions";

type Props = {
  contestId: string;
  attemptId: string;
  deadline: string;
  serverNow: string;
  initialLeaveCount: number;
  questions: SheetQuestion[];
};

const storageKey = (attemptId: string) => `qz-attempt:${attemptId}`;

// localStorage에 둔 답은 바깥 저장소이므로 useSyncExternalStore로 읽는다 (서버 렌더에서는 빈 답).
// 값을 바꿀 때는 아래 picked 상태도 함께 바꾸므로 따로 구독할 필요가 없다.
const noSubscribe = () => () => {};
function readStored(attemptId: string): string {
  try {
    return localStorage.getItem(storageKey(attemptId)) ?? "{}";
  } catch {
    return "{}";
  }
}
function parseAnswers(raw: string): Record<string, number> {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {}; // 저장된 값이 깨졌으면 무시
  }
}

function formatLeft(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function AttemptForm({ contestId, attemptId, deadline, serverNow, initialLeaveCount, questions }: Props) {
  // 6.5절: 고른 답을 localStorage에서 되살린다
  const stored = useSyncExternalStore(noSubscribe, () => readStored(attemptId), () => "{}");
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [sent, setSent] = useState<Record<string, number> | null>(null);
  const answers = useMemo(() => sent ?? { ...parseAnswers(stored), ...picked }, [sent, stored, picked]);
  const [leaveCount, setLeaveCount] = useState(initialLeaveCount);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [pending, startTransition] = useTransition();
  const [left, setLeft] = useState<number | null>(null);
  const away = useRef(false);
  const submittedRef = useRef(false);
  const sendingRef = useRef(false);

  // 남은 시간: 서버 시각 기준 (브라우저 시계가 틀려도 서버 마감에 맞춘다)
  useEffect(() => {
    const offset = new Date(serverNow).getTime() - Date.now();
    const end = new Date(deadline).getTime();
    const tick = () => setLeft(end - (Date.now() + offset));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [deadline, serverNow]);

  // 6.4절: 화면 이탈 감지. 벗어난 상태가 아닐 때만 1번 센다.
  useEffect(() => {
    const url = `/api/attempts/${attemptId}/leave`;
    // 새로 고침·다른 주소로 이동처럼 페이지를 떠나는 중에 생기는 숨김은 이탈로 세지 않는다.
    // 순서: beforeunload → pagehide → visibilitychange(hidden)
    let unloading = false;
    const onUnload = () => {
      unloading = true;
    };
    const onPageShow = () => {
      unloading = false; // 뒤로 가기 캐시에서 돌아온 경우
    };
    const leave = () => {
      if (unloading || away.current || submittedRef.current) return;
      away.current = true;
      fetch(url, { method: "POST", keepalive: true, credentials: "same-origin" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (j && typeof j.leaveCount === "number") setLeaveCount(j.leaveCount);
        })
        .catch(() => {
          // fetch가 안 되면 sendBeacon으로라도 서버에 알린다
          navigator.sendBeacon?.(url);
        });
    };
    const back = () => {
      away.current = false;
    };
    const onVisibility = () => (document.visibilityState === "hidden" ? leave() : back());
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", onUnload);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", onUnload);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [attemptId]);

  function choose(questionId: string, value: number) {
    if (submitted) return;
    const next = { ...answers, [questionId]: value };
    setPicked((p) => ({ ...p, [questionId]: value }));
    try {
      localStorage.setItem(storageKey(attemptId), JSON.stringify(next));
    } catch {
      /* 저장 공간이 없어도 응시는 계속 */
    }
  }

  function submit() {
    // 보내는 중이거나 이미 낸 뒤의 누름은 무시한다. 단추는 다시 그려진 뒤에야 꺼지므로,
    // 같은 순간 두 번 누르면 요청이 2개 가고 늦게 온 「막힘」이 제출 결과를 덮어쓴다.
    if (sendingRef.current || submittedRef.current) return;
    sendingRef.current = true;
    startTransition(async () => {
      const r = await submitAnswersAction(contestId, attemptId, answers).finally(() => {
        sendingRef.current = false;
      });
      setResult(r);
      if (r.ok) {
        submittedRef.current = true;
        setSubmitted(true);
        setSent(answers); // 저장소를 지운 뒤에도 낸 답을 그대로 보여 준다
        try {
          localStorage.removeItem(storageKey(attemptId));
        } catch {}
      }
    });
  }

  return (
    <div>
      <p>
        남은 시간: <strong>{left === null ? "--:--" : formatLeft(left)}</strong>
        {left !== null && left <= 0 && <span className="muted"> (제한 시간이 지났습니다. 지금 제출하면 0점입니다.)</span>}
      </p>
      <p className="muted">응시 화면을 {leaveCount}번 벗어났습니다. 이 횟수는 출제자에게 보입니다.</p>

      <ol>
        {questions.map((q) => (
          <li key={q.questionId} data-testid={TID.attemptQuestion} className="card">
            <p>{q.body}</p>
            {q.choices.map((c) => (
              <label key={c.value} data-testid={TID.answerChoice} style={{ fontWeight: "normal" }}>
                <input
                  type="radio"
                  name={`q-${q.questionId}`}
                  value={c.value}
                  checked={answers[q.questionId] === c.value}
                  onChange={() => choose(q.questionId, c.value)}
                  disabled={submitted}
                />{" "}
                {c.text}
              </label>
            ))}
          </li>
        ))}
      </ol>

      <button type="button" className="primary" onClick={submit} disabled={pending || submitted} data-testid={TID.submitAnswers}>
        답안 제출
      </button>
      <Result value={result} />
      {submitted && (
        <p>
          <Link href={`/contests/${contestId}`}>대회 화면으로</Link>
        </p>
      )}
    </div>
  );
}
