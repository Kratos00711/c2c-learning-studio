'use client';

import { useEffect, useRef, useState } from 'react';
import { sendWorkflow, WorkflowHttpError } from './workflow-http';

type Evidence = { assessmentId: string; title: string; edition: number; minimumScore: number; status: string; score: number | null; evidenceId: string | null; gradedAt: string | null; correctionId: string | null };
type Evaluation = { policyVersion: number; checkedAt: string; eligible: boolean; quizzes: Evidence[]; labs: Evidence[] };
type Issued = { recordId: string; courseId: string; courseTitle: string | null; policyVersion: number; issuedAt: string; evidence: Evaluation };
export type Check = { record: Issued | null; evaluation: Evaluation; isCurrentPolicy: boolean };
type History = { records: Pick<Issued, 'recordId' | 'policyVersion' | 'issuedAt'>[]; nextBeforeVersion: number | null };
const labels: Record<string, string> = { satisfied: 'Satisfied', below_minimum: 'Below minimum', awaiting_release: 'Awaiting staff release', not_submitted: 'Not submitted', unavailable: 'Assessment unavailable' };

export function EvidenceDetails({ evaluation }: { evaluation: Evaluation }) {
  return <div className="grid gap-2">
    <p className="text-xs text-muted">Checked <time dateTime={evaluation.checkedAt}>{new Date(evaluation.checkedAt).toLocaleString()}</time> · rules version {evaluation.policyVersion}</p>
    {(['quizzes', 'labs'] as const).map(kind => evaluation[kind].length > 0 && <ul key={kind} aria-label={kind === 'quizzes' ? 'Quiz completion evidence' : 'Lab completion evidence'} className="grid gap-2">
      {evaluation[kind].map(item => <li key={item.assessmentId} className="min-w-0 rounded border border-line p-3">
        <p className="break-words font-semibold">{item.title} · edition {item.edition}</p>
        <p>{labels[item.status] ?? 'Unavailable'} · minimum {item.minimumScore}%{item.score !== null && ` · released score ${item.score}%`}</p>
        <p className="break-all text-xs text-muted">Assessment: {item.assessmentId}</p>
        {item.evidenceId && <p className="break-all text-xs text-muted">Evidence: {item.evidenceId}</p>}
        {item.correctionId && <p className="break-all text-xs text-muted">Approved correction: {item.correctionId}</p>}
      </li>)}
    </ul>)}
  </div>;
}

export function RecordDetails({ check }: { check: Check }) {
  if (!check.record) return null;
  return <article aria-label={`Private completion record version ${check.record.policyVersion}`} className="grid gap-3 rounded border border-line p-3">
    <h5 className="font-semibold">Private record · rules version {check.record.policyVersion}</h5>
    <p className="break-all text-xs text-muted">Record: {check.record.recordId}</p>
    <p className="text-sm">Issued <time dateTime={check.record.issuedAt}>{new Date(check.record.issuedAt).toLocaleString()}</time></p>
    <p>{check.isCurrentPolicy ? 'Uses the currently assigned criteria.' : 'Uses criteria that are no longer assigned; this does not prove the current assignment is satisfied.'}</p>
    <p className="font-semibold">{check.evaluation.eligible ? 'Currently satisfies the recorded requirements.' : 'No longer satisfies the recorded requirements.'}</p>
    <EvidenceDetails evaluation={check.evaluation} />
    <details><summary className="cursor-pointer">Original issuance evidence</summary><div className="mt-3"><EvidenceDetails evaluation={check.record.evidence} /></div></details>
  </article>;
}

export function StudentCompletionRecord({ orgId, courseId, policyVersion, assignmentVersion, onPendingChange }: {
  orgId: string; courseId: string; policyVersion: number; assignmentVersion: number; onPendingChange: (pending: boolean) => void;
}) {
  const [current, setCurrent] = useState<Check | null>(null), [selected, setSelected] = useState<Check | null>(null);
  const [history, setHistory] = useState<History | null>(null), [pending, setPending] = useState<number | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const inFlight = useRef(false);
  useEffect(() => { onPendingChange(pending !== null); }, [pending, onPendingChange]);
  useEffect(() => () => onPendingChange(false), [onPendingChange]);
  const call = <T,>(action: string, fields: object) => sendWorkflow<{ result: T }>(`workflow/${action}`, { orgId, courseId, ...fields }).then(value => value.result);
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage('');
    try { await action(); } catch (error) {
      if (error instanceof WorkflowHttpError) {
        if ([401, 403].includes(error.status)) { setCurrent(null); setSelected(null); setHistory(null); setPending(null); }
        if (error.status === 409) { setCurrent(null); setPending(null); }
      }
      setMessage(error instanceof Error ? error.message : 'Completion records are temporarily unavailable.');
    } finally { inFlight.current = false; setBusy(false); }
  }
  function refresh() {
    if (inFlight.current) return;
    if (pending !== null && !window.confirm('Check current status and clear the unconfirmed request? An existing record will be preserved.')) return;
    setCurrent(null);
    void run(async () => { setCurrent(await call<Check>('completionStatusAssigned', { expectedVersion: policyVersion, assignmentVersion })); setPending(null); });
  }
  function issue() {
    if (inFlight.current || (pending === null && !current?.evaluation.eligible)) return;
    if (pending === null && !window.confirm('Create a private completion record from the current released evidence? This is not a public credential.')) return;
    const expectedVersion = pending ?? policyVersion;
    setPending(expectedVersion);
    void run(async () => {
      try {
        setCurrent(await call<Check>('issueCompletionAssigned', { expectedVersion, assignmentVersion })); setPending(null); setHistory(null);
        setMessage('Private completion record available. Review current validity below.');
      } catch (error) { if (error instanceof WorkflowHttpError) setPending(null); throw error; }
    });
  }
  function historyPage(more: boolean) {
    void run(async () => {
      const result = await call<History>('completionRecordHistory', { beforeVersion: more ? history?.nextBeforeVersion ?? null : null });
      setHistory(previous => ({ ...result, records: more && previous ? [...previous.records, ...result.records.filter(item => !previous.records.some(old => old.recordId === item.recordId))] : result.records }));
    });
  }
  return <section aria-label="Private course completion" aria-busy={busy} className="grid gap-3 border-t border-line pt-4">
    <h5 className="font-semibold">Private completion record</h5>
    <p className="text-sm text-muted">Check exact assigned criteria version {policyVersion} using released results. Status is a snapshot; refresh after grading or corrections. Lessons are self-marked and do not award completion.</p>
    <button type="button" className="secondary justify-self-start" disabled={busy} onClick={refresh}>Check completion status</button>
    {current && <div className="grid gap-3">
      {current.record ? <RecordDetails check={current} /> : <><p className="font-semibold">{current.evaluation.eligible ? 'All current requirements are satisfied.' : 'Requirements are not yet satisfied.'}</p><EvidenceDetails evaluation={current.evaluation} /></>}
      {pending === null && !current.record && <button type="button" disabled={busy || !current.evaluation.eligible} className="justify-self-start" onClick={issue}>Create private completion record</button>}
    </div>}
    {pending !== null && <button type="button" disabled={busy} className="justify-self-start" onClick={issue}>Retry same completion request</button>}
    <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => historyPage(false)}>Load private completion history</button>
    {history && <div aria-label="Private completion history" className="grid gap-2">
      {history.records.length ? history.records.map(item => <button key={item.recordId} type="button" className="secondary justify-self-start" disabled={busy} onClick={() => {
        setSelected(null); void run(async () => { const value = await call<Check | null>('completionRecord', { policyVersion: item.policyVersion }); setSelected(value); if (!value) setMessage('That record is no longer available.'); });
      }}>Inspect private record version {item.policyVersion}</button>) : <p>No private completion records have been issued.</p>}
      {history.nextBeforeVersion !== null && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => historyPage(true)}>Load older private records</button>}
    </div>}
    {selected && <div aria-label="Historical private completion"><RecordDetails check={selected} /><button type="button" className="secondary mt-2" onClick={() => setSelected(null)}>Close historical record</button></div>}
    <p role="status" className="text-sm text-muted">{message}</p>
    <p className="text-xs text-muted">Private to your active enrollment. A later approved correction may change current satisfaction without changing the original issue evidence. New issuance uses the criteria assigned to this enrollment; older records retain the criteria snapshot from when they were issued. Public certificates and verification are unavailable.</p>
  </section>;
}
