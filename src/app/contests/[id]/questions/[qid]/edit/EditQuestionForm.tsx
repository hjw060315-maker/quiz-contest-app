"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Result } from "@/app/components/Result";
import type { QuestionDraft } from "@/lib/approval";
import type { ActionResult } from "@/lib/result";
import { TID } from "@/lib/testids";
import { QuestionFields } from "../../../QuestionFields";
import { editQuestionAction } from "../../../setter-actions";

export function EditQuestionForm({ contestId, questionId, value }: { contestId: string; questionId: string; value: QuestionDraft }) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      // 성공하면 서버가 대회 화면으로 보낸다
      setResult(await editQuestionAction(contestId, questionId, fd));
    });
  }

  return (
    <form className="panel" onSubmit={onSubmit}>
      <QuestionFields idPrefix="edit" value={value} />
      <p className="muted">고쳐서 저장하면 다시 초안이 되고, 다시 승인해야 합니다.</p>
      <button type="submit" className="primary" disabled={pending} data-testid={TID.questionSave}>
        문항 저장
      </button>
      <Result value={result} />
    </form>
  );
}
