'use client';

import { useEffect, useRef, useState } from 'react';
import { sendWorkflow, WorkflowHttpError } from './workflow-http';
import { PolicyDetails, type CompletionAssignment, type Policy } from './completion-policy';

type History = { policies: Policy[]; nextBeforeVersion: number | null };
type Learner = { learnerId: string; latestIssuedVersion: number | null; latestIssuedAt: string | null; hasCurrentPolicyRecord: boolean };
type Roster = { learners: Learner[]; nextAfter: string | null; currentPolicyVersion: number | null };
type Pending = { learnerId: string; expectedAssignmentVersion: number; policyVersion: number | null; requestId: string };

export function EnrollmentCompletionAssignment({ orgId, courses, onUnsavedChange }: {
  orgId: string;
  courses: { courseId: string; title: string }[];
  onUnsavedChange?: (dirty: boolean) => void;
}) {
  const [courseId, setCourseId] = useState('');
  const [roster, setRoster] = useState<Roster | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [learnerId, setLearnerId] = useState('');
  const [assignment, setAssignment] = useState<CompletionAssignment | null>(null);
  const [selection, setSelection] = useState('latest');
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const flight = useRef(false);
  const dirty = !!pending || (!!assignment && (selection === 'latest' ? !assignment.followsLatest : assignment.followsLatest || Number(selection) !== assignment.policyVersion));
  useEffect(() => { onUnsavedChange?.(dirty); }, [dirty, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(false), [onUnsavedChange]);

  const call = <T,>(action: string, fields: object = {}) =>
    sendWorkflow<{ result: T }>(`workflow/${action}`, { orgId, courseId, ...fields }).then(value => value.result);

  async function run(action: () => Promise<void>) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      if (error instanceof WorkflowHttpError && [401, 403].includes(error.status)) {
        setRoster(null); setHistory(null); setAssignment(null); setLearnerId(''); setSelection('latest'); setPending(null);
      }
      if (error instanceof WorkflowHttpError && error.status === 409) {
        setPending(null);
        setMessage(error.message || 'The assignment changed elsewhere. Reload the current assignment before saving again.');
      } else {
        setMessage(error instanceof Error ? error.message : 'Enrollment completion assignments are temporarily unavailable.');
      }
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }

  function load() {
    if (!courseId || flight.current) return;
    setRoster(null); setHistory(null); setAssignment(null); setLearnerId(''); setPending(null);
    void run(async () => {
      const [page, policies] = await Promise.all([
        call<Roster>('staffCompletionLearners', { after: null, prefix: '', status: 'all' }),
        call<History>('completionPolicyHistory', { beforeVersion: null }),
      ]);
      setRoster(page);
      setHistory(policies);
      setMessage(page.learners.length ? 'Enrolled learners and published policy versions loaded.' : 'No active enrolled learners are available for this course.');
    });
  }

  function loadMoreLearners() {
    if (!roster?.nextAfter || flight.current) return;
    void run(async () => {
      const page = await call<Roster>('staffCompletionLearners', { after: roster.nextAfter, prefix: '', status: 'all' });
      setRoster(previous => previous ? { ...page, learners: [...previous.learners, ...page.learners.filter(item => !previous.learners.some(old => old.learnerId === item.learnerId))] } : page);
    });
  }

  function loadMorePolicies() {
    if (history?.nextBeforeVersion == null || flight.current) return;
    void run(async () => {
      const page = await call<History>('completionPolicyHistory', { beforeVersion: history.nextBeforeVersion });
      setHistory(previous => previous ? { ...page, policies: [...previous.policies, ...page.policies.filter(item => !previous.policies.some(old => old.version === item.version))] } : page);
    });
  }

  function loadAssignment() {
    if (!courseId || !learnerId || flight.current) return;
    if (dirty && !window.confirm('Reload the saved assignment and discard the local selection or unconfirmed save request?')) return;
    setAssignment(null); setPending(null);
    void run(async () => {
      const current = await call<CompletionAssignment>('completionPolicyAssignment', { learnerId });
      setAssignment(current);
      setSelection(current.followsLatest ? 'latest' : String(current.policyVersion));
      setMessage(current.followsLatest
        ? 'This enrollment follows the latest published completion criteria.'
        : `This enrollment is pinned to completion criteria version ${current.policyVersion}.`);
    });
  }

  function save() {
    if (flight.current || !learnerId || !assignment || !dirty) return;
    const policyVersion = selection === 'latest' ? null : Number(selection);
    const request = pending ?? {
      learnerId,
      expectedAssignmentVersion: assignment.assignmentVersion,
      policyVersion,
      requestId: crypto.randomUUID(),
    };
    if (!pending && !window.confirm(policyVersion === null
      ? 'Set this enrollment to follow the latest published completion criteria? Existing private records will keep their original version.'
      : `Pin this enrollment to immutable completion criteria version ${policyVersion}? Existing private records will keep their original version.`)) return;
    setPending(request);
    void run(async () => {
      try {
        const updated = await call<CompletionAssignment>('assignCompletionPolicy', request);
        setAssignment(updated);
        setSelection(updated.followsLatest ? 'latest' : String(updated.policyVersion));
        setPending(null);
        setMessage(updated.followsLatest
          ? 'Enrollment now follows the latest published completion criteria.'
          : `Enrollment assigned to completion criteria version ${updated.policyVersion}.`);
      } catch (error) {
        if (error instanceof WorkflowHttpError) setPending(null);
        throw error;
      }
    });
  }

  const availablePolicies = [...(history?.policies ?? [])];
  if (assignment?.policy && !availablePolicies.some(policy => policy.version === assignment.policy?.version)) availablePolicies.unshift(assignment.policy);

  return <section aria-label="Enrollment completion policy assignments" aria-busy={busy} className="grid gap-3 rounded-lg border border-line p-4">
    <h3 className="text-lg font-semibold">Enrollment completion assignments</h3>
    <p className="text-sm text-muted">Choose whether an active enrollment follows the latest published course criteria or stays pinned to an immutable version. Changing an assignment does not rewrite previously issued private records.</p>
    <label>Assignment course<select aria-label="Assignment course" value={courseId} disabled={busy || dirty} onChange={event => {
      setCourseId(event.target.value); setRoster(null); setHistory(null); setLearnerId(''); setAssignment(null); setPending(null); setSelection('latest'); setMessage('');
    }}><option value="">Choose a course</option>{courses.map(course => <option key={course.courseId} value={course.courseId}>{course.title}</option>)}</select></label>
    <button type="button" className="secondary justify-self-start" disabled={busy || !courseId || dirty} onClick={load}>Load enrolled learners and policies</button>
    {roster && history && <>
      <p className="text-xs text-muted">{roster.learners.length} active learners loaded · 25 per page. {history.policies.length} published policy versions loaded{history.nextBeforeVersion !== null ? ' · more available' : ''}.</p>
      {roster.learners.length > 0 ? <>
        <label>Enrolled learner<select aria-label="Enrolled learner" value={learnerId} disabled={busy || dirty} onChange={event => { setLearnerId(event.target.value); setAssignment(null); setPending(null); setSelection('latest'); }}>
          <option value="">Choose an active enrolled learner</option>
          {roster.learners.map(item => <option key={item.learnerId} value={item.learnerId}>{item.learnerId}</option>)}
        </select></label>
        {roster.nextAfter && <button type="button" className="secondary justify-self-start" disabled={busy || dirty} onClick={loadMoreLearners}>Load more learners</button>}
      </> : <p>No active enrolled learners are available for this course.</p>}
      <div className="flex flex-wrap gap-2">
        {history.nextBeforeVersion !== null && <button type="button" className="secondary justify-self-start" disabled={busy || dirty} onClick={loadMorePolicies}>Load older published policy versions</button>}
        <button type="button" className="secondary justify-self-start" disabled={busy || !learnerId} onClick={loadAssignment}>{dirty ? 'Reload current assignment' : 'Load current assignment'}</button>
      </div>
    </>}
    {assignment && <>
      <p className="text-sm">Current assignment: {assignment.followsLatest ? 'follows latest published criteria' : `pinned to version ${assignment.policyVersion}`} · assignment revision {assignment.assignmentVersion}.</p>
      {assignment.policy && <PolicyDetails policy={assignment.policy} />}
      {!assignment.policy && <p className="text-sm text-muted">No published completion criteria are available yet.</p>}
      <label>Assigned completion criteria<select aria-label="Assigned completion criteria" disabled={busy || !!pending} value={selection} onChange={event => setSelection(event.target.value)}>
        <option value="latest">Follow latest published criteria{roster?.currentPolicyVersion ? ` (version ${roster.currentPolicyVersion})` : ''}</option>
        {availablePolicies.map(policy => <option key={policy.version} value={String(policy.version)}>Pin to version {policy.version}</option>)}
      </select></label>
      <button type="button" disabled={busy || !dirty} className="justify-self-start" onClick={save}>{pending ? 'Retry same completion assignment' : 'Save completion assignment'}</button>
    </>}
    <p role="status" className="text-sm text-muted">{message}</p>
  </section>;
}
