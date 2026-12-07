"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { Result } from "@/app/components/Result";
import type { ActionResult } from "@/lib/result";
import { TID } from "@/lib/testids";
import type { SetterQuestion } from "@/server/questions";
import { QuestionFields } from "./QuestionFields";
import { addQuestionAction, aiDraftAction, approveAction, deleteAction, saveSourceAction, unapproveAction } from "./setter-actions";

type Props = { contestId: string; started: boolean; sourceText: string; questions: SetterQuestion[] };

export function SetterPanel({ contestId, started, sourceText, questions }: Props) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const approved = questions.filter((q) => q.approved);
  const drafts = questions.filter((q) => !q.approved);

  /** 결과 안내는 화면에 하나뿐이라(공고 2.6.6항) 모든 동작이 같은 칸에 결과를 쓴다. */
  function act(fn: () => Promise<ActionResult>, onOk?: () => void) {
    startTransition(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) onOk?.();
    });
  }

  function onSubmit(e: FormEvent<HTMLFormElement>, fn: (fd: FormData) => Promise<ActionResult>, resetOnOk = false) {
    e.preventDefault(); // 실패해도 입력이 지워지지 않게 직접 보낸다
    const form = e.currentTarget;
    const fd = new FormData(form);
    act(() => fn(fd), resetOnOk ? () => form.reset() : undefined);
  }

  return (
    <section>
      <Result value={result} />
      <p>
        <strong>
          승인 {approved.length}개 <span className="muted">(응시를 시작하려면 5~20개 필요)</span>
        </strong>
      </p>

      {!started && (
        <>
          <form className="panel" onSubmit={(e) => onSubmit(e, (fd) => saveSourceAction(contestId, fd))}>
            <label htmlFor="source">자료</label>
            <textarea id="source" name="source" defaultValue={sourceText} maxLength={20000} data-testid={TID.sourceText} />
            <div className="row">
              <button type="submit" disabled={pending} data-testid={TID.sourceSave}>
                자료 저장
              </button>
              <button
                type="button"
                disabled={pending}
                data-testid={TID.aiDraft}
                onClick={(e) => {
                  const fd = new FormData(e.currentTarget.form!);
                  act(() => aiDraftAction(contestId, fd));
                }}
              >
                {pending ? "처리 중…" : "AI 초안 만들기"}
              </button>
            </div>
          </form>

          <form className="panel" onSubmit={(e) => onSubmit(e, (fd) => addQuestionAction(contestId, fd), true)}>
            <h2>문항 넣기</h2>
            <QuestionFields idPrefix="new" />
            <p>
              <button type="submit" className="primary" disabled={pending} data-testid={TID.questionSave}>
                문항 저장
              </button>
            </p>
          </form>
        </>
      )}

      <h2>초안 ({drafts.length})</h2>
      {drafts.length === 0 && <p className="muted">초안이 없습니다.</p>}
      {drafts.map((q) => (
        <QuestionCard key={q.id} q={q}>
          {!started && (
            <div className="row">
              <button type="button" disabled={pending} data-testid={TID.questionApprove} onClick={() => act(() => approveAction(contestId, q.id))}>
                승인
              </button>
              <Link href={`/contests/${contestId}/questions/${q.id}/edit`}>고치기</Link>
              <button type="button" disabled={pending} onClick={() => act(() => deleteAction(contestId, q.id))}>
                삭제
              </button>
            </div>
          )}
        </QuestionCard>
      ))}

      <h2>승인한 문항 ({approved.length})</h2>
      {approved.length === 0 && <p className="muted">승인한 문항이 없습니다.</p>}
      {approved.map((q) => (
        <QuestionCard key={q.id} q={q}>
          {!started && (
            <div className="row">
              <button type="button" disabled={pending} data-testid={TID.questionUnapprove} onClick={() => act(() => unapproveAction(contestId, q.id))}>
                승인 취소
              </button>
              <Link href={`/contests/${contestId}/questions/${q.id}/edit`}>고치기</Link>
              <button type="button" disabled={pending} onClick={() => act(() => deleteAction(contestId, q.id))}>
                삭제
              </button>
            </div>
          )}
        </QuestionCard>
      ))}
    </section>
  );
}

/** 초안 하나 = 카드 하나. 본문은 글자로 보인다 (공고 2.6.10항). */
function QuestionCard({ q, children }: { q: SetterQuestion; children: React.ReactNode }) {
  return (
    <article className="card">
      <p>
        <strong>{q.body}</strong> {q.origin === "ai" && <span className="muted">(AI 초안)</span>}
      </p>
      <ol>
        {q.choices.map((c, i) => (
          <li key={i}>
            {c} {i + 1 === q.correct && <strong>← 정답</strong>}
          </li>
        ))}
      </ol>
      <p className="muted">
        판단 기준: {q.criterion || "(없음)"} · 근거: {q.evidence || "(없음)"} · 출처: {q.evidenceSource || "(없음)"}
      </p>
      {children}
    </article>
  );
}
