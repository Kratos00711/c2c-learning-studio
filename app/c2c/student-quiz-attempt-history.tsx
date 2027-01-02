'use client';

import { useState } from 'react';
import { sendWorkflow, WorkflowHttpError } from '../workflow-http';

type Attempt = {
  attemptId: string;
  quizId: string;
  title: string;
  courseTitle: string | null;
  deadline: string;
  submittedAt: string | null;
  status: 'in_progress' | 'closed' | 'submitted';
  receipt: string | null;
};
type Cursor = { deadline: string; attemptId: string } | null;
type Page = { attempts: Attempt[]; nextAfter: Cursor };

function read(orgId: string, after: Cursor) {
  return sendWorkflow<{ result: Page }>('workflow/studentQuizAttemptHistoryPage', {
    orgId,
    afterDeadline: after?.deadline ?? null,
    afterAttemptId: after?.attemptId ?? null,
  }).then(response => response.result);
}

function DisplayTime({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString()}</time>;
}

export function StudentQuizAttemptHistory({ orgId }: { orgId: string }) {
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [nextAfter, setNextAfter] = useState<Cursor>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function clearDenied() {
    setAttempts([]);
    setNextAfter(null);
    setLoaded(false);
  }

  async function loadHistory() {
    setBusy(true);
    setError('');
    setAttempts([]);
    setNextAfter(null);
    setLoaded(false);
    try {
      const page = await read(orgId, null);
      setAttempts(page.attempts);
      setNextAfter(page.nextAfter);
      setLoaded(true);
    } catch (cause) {
      if (cause instanceof WorkflowHttpError && [401, 403].includes(cause.status)) clearDenied();
      setError(cause instanceof Error ? cause.message : 'Quiz attempt history is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    if (!nextAfter || busy) return;
    setBusy(true);
    setError('');
    try {
      const page = await read(orgId, nextAfter);
      setAttempts(current => [...current, ...page.attempts.filter(item => !current.some(existing => existing.attemptId === item.attemptId))]);
      setNextAfter(page.nextAfter);
    } catch (cause) {
      if (cause instanceof WorkflowHttpError && [401, 403].includes(cause.status)) clearDenied();
      setError(cause instanceof Error ? cause.message : 'More quiz attempts are temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return <section aria-label="Quiz attempt history" className="grid gap-3 border-t border-line pt-4">
    <div>
      <h3 className="font-display text-xl font-bold">Quiz attempt history</h3>
      <p className="text-sm text-muted">Your own attempts in this organisation, newest first. Correct answers and unreleased grades are never shown here.</p>
    </div>
    <button className="secondary justify-self-start" disabled={busy} type="button" onClick={() => void loadHistory()}>
      {loaded ? 'Reload quiz history' : 'Load quiz history'}
    </button>
    {busy && <p role="status">Loading quiz history…</p>}
    {error && <p role="alert">{error}</p>}
    {loaded && !attempts.length && !error && <p>No quiz attempts were found in this organisation.</p>}
    {attempts.map(attempt => <article key={attempt.attemptId} aria-label={`Quiz attempt: ${attempt.title}`} className="grid gap-1 border-t border-line pt-3">
      <h4 className="font-semibold">{attempt.title}</h4>
      {attempt.courseTitle && <p className="text-sm text-muted">{attempt.courseTitle}</p>}
      <p className="text-sm text-muted">{attempt.status === 'submitted' ? 'Submitted' : attempt.status === 'closed' ? 'Closed without submission' : 'In progress'}
        {attempt.submittedAt && <> · Submitted <DisplayTime value={attempt.submittedAt} /></>}
      </p>
      {attempt.status === 'in_progress' && <p className="text-sm text-muted">Attempt closes <DisplayTime value={attempt.deadline} /></p>}
      {attempt.receipt && <p className="break-all text-xs text-muted">Receipt: {attempt.receipt}</p>}
    </article>)}
    {nextAfter && <button className="secondary justify-self-start" disabled={busy} type="button" onClick={() => void loadMore()}>
      {busy ? 'Loading more attempts…' : 'Load more attempts'}
    </button>}
    {attempts.length > 0 && <p className="text-xs text-muted">{attempts.length} attempts loaded · 25 per page.</p>}
  </section>;
}
