'use client';

import { useState } from 'react';
import { sendWorkflow, WorkflowHttpError } from '../workflow-http';

type SubmissionHistoryItem = {
  submissionId: string;
  labId: string;
  rootLabId: string;
  edition: number;
  title: string;
  courseTitle: string | null;
  submittedAt: string;
};
type SubmissionHistoryPage = {
  submissions: SubmissionHistoryItem[];
  nextAfter: { submittedAt: string; submissionId: string } | null;
};
type Submission = { submissionId: string; submittedAt: string | null; content: string };

function read<T>(orgId: string, after: SubmissionHistoryPage['nextAfter']) {
  return sendWorkflow<{ result: T }>('workflow/studentLabSubmissionHistoryPage', {
    orgId,
    afterSubmittedAt: after?.submittedAt ?? null,
    afterSubmissionId: after?.submissionId ?? null,
  }).then(response => response.result);
}

function DisplayTime({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString()}</time>;
}

export function StudentLabSubmissionHistory({ orgId }: { orgId: string }) {
  const [items, setItems] = useState<SubmissionHistoryItem[]>([]);
  const [nextAfter, setNextAfter] = useState<SubmissionHistoryPage['nextAfter']>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sourceBySubmission, setSourceBySubmission] = useState<Record<string, Submission>>({});
  const [sourceLoading, setSourceLoading] = useState<string | null>(null);

  function clearForDeniedAccess() {
    setItems([]);
    setNextAfter(null);
    setLoaded(false);
    setSourceBySubmission({});
  }

  async function loadHistory() {
    setBusy(true);
    setError('');
    setItems([]);
    setNextAfter(null);
    setLoaded(false);
    setSourceBySubmission({});
    try {
      const page = await read<SubmissionHistoryPage>(orgId, null);
      setItems(page.submissions);
      setNextAfter(page.nextAfter);
      setLoaded(true);
    } catch (cause) {
      if (cause instanceof WorkflowHttpError && [401, 403].includes(cause.status)) clearForDeniedAccess();
      setError(cause instanceof Error ? cause.message : 'Submission history is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  async function loadMore() {
    if (!nextAfter || busy) return;
    setBusy(true);
    setError('');
    try {
      const page = await read<SubmissionHistoryPage>(orgId, nextAfter);
      setItems(current => [
        ...current,
        ...page.submissions.filter(item => !current.some(existing => existing.submissionId === item.submissionId)),
      ]);
      setNextAfter(page.nextAfter);
    } catch (cause) {
      if (cause instanceof WorkflowHttpError && [401, 403].includes(cause.status)) clearForDeniedAccess();
      setError(cause instanceof Error ? cause.message : 'More submissions are temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleSource(item: SubmissionHistoryItem) {
    if (sourceBySubmission[item.submissionId]) {
      setSourceBySubmission(current => { const next = { ...current }; delete next[item.submissionId]; return next; });
      return;
    }
    setSourceLoading(item.submissionId);
    setError('');
    try {
      const response = await sendWorkflow<{ result: Submission | null }>('workflow/labSubmission', { orgId, labId: item.labId });
      const submission = response.result;
      if (!submission || submission.submissionId !== item.submissionId) {
        setError('This submission is no longer available for your current enrollment.');
        return;
      }
      setSourceBySubmission(current => ({ ...current, [item.submissionId]: submission }));
    } catch (cause) {
      if (cause instanceof WorkflowHttpError && [401, 403].includes(cause.status)) clearForDeniedAccess();
      setError(cause instanceof Error ? cause.message : 'Submitted work is temporarily unavailable.');
    } finally {
      setSourceLoading(null);
    }
  }

  return <section aria-label="Previous lab submissions" className="grid gap-3 border-t border-line pt-4">
    <div>
      <h3 className="font-display text-xl font-bold">Previous lab submissions</h3>
      <p className="text-sm text-muted">Your submitted editions in currently enrolled courses, newest first. Submitted source is available only to you.</p>
    </div>
    <button className="secondary justify-self-start" disabled={busy || sourceLoading !== null} type="button" onClick={() => void loadHistory()}>
      {loaded ? 'Reload submission history' : 'Load submission history'}
    </button>
    {busy && <p role="status">Loading submission history…</p>}
    {error && <p role="alert">{error}</p>}
    {loaded && !items.length && !error && <p>No submitted lab work was found in this organisation.</p>}
    {items.map(item => {
      const submission = sourceBySubmission[item.submissionId];
      const sourcePending = sourceLoading === item.submissionId;
      const sourcePanelId = `lab-submitted-source-${item.submissionId}`;
      return <article key={item.submissionId} aria-label={`Lab submission: ${item.title}, edition ${item.edition}`} className="grid gap-2 border-t border-line pt-3">
        <h4 className="font-semibold">{item.title}</h4>
        {item.courseTitle && <p className="text-sm text-muted">{item.courseTitle}</p>}
        <p className="text-sm text-muted">Edition {item.edition} · Submitted <DisplayTime value={item.submittedAt} /></p>
        <p className="break-all text-xs text-muted">Receipt: {item.submissionId}</p>
        <button className="secondary justify-self-start" disabled={busy || sourceLoading !== null} type="button"
          aria-controls={sourcePanelId} aria-expanded={!!submission} aria-label={`${submission ? 'Hide' : 'View'} submitted work for ${item.title}, edition ${item.edition}`}
          onClick={() => void toggleSource(item)}>
          {sourcePending ? 'Loading submitted work…' : submission ? 'Hide submitted work' : 'View submitted work'}
        </button>
        <div id={sourcePanelId} hidden={!submission}>
          {submission && <pre tabIndex={0} aria-label={`Submitted source for ${item.title}, edition ${item.edition}`}
            className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded border border-line bg-bg p-3 font-mono text-sm">{submission.content}</pre>}
        </div>
      </article>;
    })}
    {nextAfter && <button className="secondary justify-self-start" disabled={busy || sourceLoading !== null} type="button" onClick={() => void loadMore()}>
      {busy ? 'Loading more submissions…' : 'Load more previous submissions'}
    </button>}
    {items.length > 0 && <p className="text-xs text-muted">{items.length} submissions loaded · 25 per page.</p>}
  </section>;
}
