'use client';

import { useEffect, useId, useState } from 'react';
import { sendWorkflow } from '../workflow-http';

type Grade = { labId: string; score: number; feedback: string; releasedAt: string };
type Lab = { labId: string; title: string; courseTitle: string | null; edition?: number };
type Submission = { submissionId: string; submittedAt: string | null; content: string };
type FeedbackState = { grades: Grade[]; labs: Map<string, Lab> };

function read<T>(action: string, body: object) {
  return sendWorkflow<{ result: T }>(`workflow/${action}`, body).then(response => response.result);
}

function DisplayTime({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString()}</time>;
}

function SubmittedWork({ orgId, labId }: { orgId: string; labId: string }) {
  const [state, setState] = useState<{ submission: Submission | null } | { error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    read<Submission | null>('labSubmission', { orgId, labId }).then(submission => {
      if (current) setState({ submission });
    }).catch((error: Error) => {
      if (current) setState({ error: error.message });
    });
    return () => { current = false; };
  }, [orgId, labId, attempt]);

  if (!state) return <p role="status">Loading submitted work…</p>;
  if ('error' in state) return <div><p role="alert">{state.error}</p><button className="secondary mt-2" type="button" onClick={() => {
    setState(null);
    setAttempt(value => value + 1);
  }}>Try loading submitted work again</button></div>;
  if (!state.submission) return <p role="status">This submission is no longer available.</p>;
  const { submissionId, submittedAt, content } = state.submission;
  return <div className="min-w-0 space-y-2">
    <p className="break-all">Receipt: {submissionId}</p>
    {submittedAt && <p>Submitted <DisplayTime value={submittedAt} /></p>}
    <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line p-3"><code>{content}</code></pre>
  </div>;
}

function FeedbackCard({ orgId, grade, lab }: { orgId: string; grade: Grade; lab?: Lab }) {
  const [expanded, setExpanded] = useState(false);
  const submissionPanel = useId();
  return <li className="min-w-0 space-y-2 rounded-[10px] border border-line bg-surface p-4">
    <h4 className="break-words font-display text-lg font-bold">{lab?.title ?? 'Lab feedback'}</h4>
    {lab && <p className="text-sm text-muted">Edition {lab.edition ?? 1}</p>}
    {lab?.courseTitle && <p className="break-words text-sm text-muted">{lab.courseTitle}</p>}
    <p className="font-semibold">Score {grade.score}/100</p>
    <p className="text-sm text-muted">Last updated <DisplayTime value={grade.releasedAt} /></p>
    <p className="whitespace-pre-wrap break-words">{grade.feedback}</p>
    <button type="button" className="secondary" aria-expanded={expanded} aria-controls={submissionPanel} onClick={() => setExpanded(value => !value)}>
      {expanded ? 'Hide submitted work' : 'View submitted work'}
    </button>
    <div id={submissionPanel} hidden={!expanded}>{expanded && <SubmittedWork orgId={orgId} labId={grade.labId} />}</div>
  </li>;
}

export function StudentFeedback({ orgId }: { orgId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<FeedbackState | { error: string } | null>(null);

  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const grades = await read<Grade[]>('labGrades', { orgId });
        if (!current) return;
        const labs = grades.length ? await read<Lab[]>('labsV2', { orgId }).catch(() => []) : [];
        if (current) setState({ grades, labs: new Map(labs.map(lab => [lab.labId, lab])) });
      } catch (error) {
        if (current) setState({ error: error instanceof Error ? error.message : 'Feedback is temporarily unavailable.' });
      }
    }
    void load();
    return () => { current = false; };
  }, [orgId, attempt]);

  function refresh() {
    setState(null);
    setAttempt(value => value + 1);
  }

  return <section aria-label="Released lab feedback" className="grid gap-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-display text-xl font-bold">Released lab feedback</h3>
      <button type="button" className="secondary" disabled={!state} onClick={refresh}>{state && 'error' in state ? 'Try again' : 'Refresh feedback'}</button>
    </div>
    {!state ? <p role="status">Loading feedback…</p> : 'error' in state ? <p role="alert">{state.error}</p> : !state.grades.length ? (
      <p>No lab feedback has been released for you in this organisation.</p>
    ) : <ul className="grid gap-3">{state.grades.map(grade => <FeedbackCard key={grade.labId} orgId={orgId} grade={grade} lab={state.labs.get(grade.labId)} />)}</ul>}
  </section>;
}
