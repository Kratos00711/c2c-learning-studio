'use client';

import { useEffect, useRef, useState } from 'react';
import { sendWorkflow, WorkflowHttpError } from './workflow-http';

type StaffMember = {
  personId: string;
  canGrade: boolean;
  canManageStaff: boolean;
  active: boolean;
  eligible: boolean;
  membershipActive: boolean;
};
type Roster = { version: number; actorCanManageStaff: boolean; members: StaffMember[]; nextAfter: string | null };
type CandidatePage = { members: { personId: string }[]; nextAfter: string | null };
type HistoryEvent = {
  eventId: string;
  requestId: string;
  actorPersonId: string;
  targetPersonId: string;
  action: 'add' | 'remove' | 'set_grade' | 'set_manager';
  oldCanGrade: boolean | null;
  newCanGrade: boolean | null;
  oldCanManageStaff: boolean | null;
  newCanManageStaff: boolean | null;
  version: number;
  occurredAt: string;
};
type HistoryPage = { events: HistoryEvent[]; nextAfter: { occurredAt: string; eventId: string } | null };
type Change = {
  orgId: string;
  courseId: string;
  expectedVersion: number;
  requestId: string;
  action: 'add' | 'remove' | 'set_grade' | 'set_manager';
  targetPersonId: string;
  value: boolean | null;
};

function denied(error: unknown) {
  return error instanceof WorkflowHttpError && [401, 403].includes(error.status);
}

export function CourseStaffManager({ orgId, courseId, onPendingChange }: {
  orgId: string;
  courseId: string;
  onPendingChange: (pending: boolean) => void;
}) {
  const [roster, setRoster] = useState<Roster | null>(null);
  const [candidates, setCandidates] = useState<CandidatePage | null>(null);
  const [history, setHistory] = useState<HistoryPage | null>(null);
  const [pending, setPending] = useState<Change | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const flight = useRef(false);

  useEffect(() => { onPendingChange(!!pending); }, [onPendingChange, pending]);
  useEffect(() => () => onPendingChange(false), [onPendingChange]);

  function clearProtected() {
    setRoster(null);
    setCandidates(null);
    setHistory(null);
    setPending(null);
  }

  async function fetchRoster(after: string | null = null) {
    const response = await sendWorkflow<{ result: Roster }>('workflow/courseStaffPage', { orgId, courseId, after });
    return response.result;
  }

  async function loadRoster() {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage('');
    try {
      setRoster(await fetchRoster());
      setCandidates(null);
      setHistory(null);
    } catch (error) {
      if (denied(error)) clearProtected();
      setMessage(error instanceof Error ? error.message : 'Course team is temporarily unavailable.');
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }

  useEffect(() => { void loadRoster(); /* keyed by organisation and course */ }, [orgId, courseId]);

  async function loadMoreRoster() {
    if (!roster?.nextAfter || flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage('');
    try {
      const page = await fetchRoster(roster.nextAfter);
      if (page.version !== roster.version) {
        setRoster(await fetchRoster());
        setCandidates(null);
        setHistory(null);
        setMessage('The course team changed while paging. The roster was refreshed.');
      } else {
        setRoster(current => current ? {
          ...page,
          members: [...current.members, ...page.members.filter(item => !current.members.some(old => old.personId === item.personId))],
        } : page);
      }
    } catch (error) {
      if (denied(error)) clearProtected();
      setMessage(error instanceof Error ? error.message : 'More course staff are temporarily unavailable.');
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }

  async function loadCandidates(after: string | null = null) {
    if (!roster?.actorCanManageStaff || flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage('');
    try {
      const response = await sendWorkflow<{ result: CandidatePage }>('workflow/courseStaffCandidatePage', { orgId, courseId, after });
      setCandidates(current => after && current ? {
        ...response.result,
        members: [...current.members, ...response.result.members.filter(item => !current.members.some(old => old.personId === item.personId))],
      } : response.result);
    } catch (error) {
      if (denied(error)) clearProtected();
      setMessage(error instanceof Error ? error.message : 'Eligible course authors are temporarily unavailable.');
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }

  async function loadHistory(after: HistoryPage['nextAfter'] = null) {
    if (!roster || flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage('');
    try {
      const response = await sendWorkflow<{ result: HistoryPage }>('workflow/courseStaffHistoryPage', {
        orgId, courseId, afterAt: after?.occurredAt ?? null, afterEventId: after?.eventId ?? null,
      });
      setHistory(current => after && current ? {
        ...response.result,
        events: [...current.events, ...response.result.events.filter(item => !current.events.some(old => old.eventId === item.eventId))],
      } : response.result);
    } catch (error) {
      if (denied(error)) clearProtected();
      setMessage(error instanceof Error ? error.message : 'Course team history is temporarily unavailable.');
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }

  async function send(change: Change) {
    if (flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage('');
    setPending(change);
    let committed = false;
    try {
      await sendWorkflow('workflow/manageCourseStaff', change);
      committed = true;
      setPending(null);
      setRoster(await fetchRoster());
      setCandidates(null);
      setHistory(null);
      setMessage('Course team change saved.');
    } catch (error) {
      if (committed) {
        setPending(null);
        setCandidates(null);
        setHistory(null);
        if (denied(error)) clearProtected();
        setMessage('The change was saved, but the roster could not be refreshed. Reload the roster.');
        return;
      }
      if (denied(error)) clearProtected();
      if (error instanceof WorkflowHttpError && [400, 401, 403, 409, 429].includes(error.status)) {
        setPending(null);
        if (error.status === 409) {
          try { setRoster(await fetchRoster()); } catch { if (denied(error)) clearProtected(); }
          setCandidates(null);
          setHistory(null);
          setMessage('Another manager changed this course team. The roster was refreshed; review it before trying again.');
          return;
        }
        setMessage(error.message);
      } else {
        setMessage('The result is not confirmed. Retry the exact same course team change before sending another.');
      }
    } finally {
      flight.current = false;
      setBusy(false);
    }
  }

  function change(action: Change['action'], targetPersonId: string, value: boolean | null = null) {
    if (!roster || pending || busy) return;
    const target = roster.members.find(item => item.personId === targetPersonId);
    const label = targetPersonId.slice(0, 8);
    if (action === 'remove' && !window.confirm(`Remove course author ${label} from this course?`)) return;
    if (action === 'set_manager' && target?.canManageStaff && !window.confirm(`Remove course manager access from ${label}?`)) return;
    void send({ orgId, courseId, expectedVersion: roster.version, requestId: crypto.randomUUID(), action, targetPersonId, value });
  }

  function retryPending() { if (pending) void send(pending); }

  return <section aria-label="Course staff management" className="mt-6 grid gap-4 border-t border-line pt-5">
    <div>
      <p className="font-mono text-xs uppercase text-accent-text">Studio / people / course team</p>
      <h3 className="font-display text-xl font-bold">Course team</h3>
      <p className="mt-1 text-sm text-muted">Course authors can build this course. Grading and team-management permissions are separate.</p>
    </div>
    {!roster && !message && <p role="status">Loading course team…</p>}
    {message && <p role="alert" className="rounded-[10px] border border-line bg-bg p-3">{message}</p>}
    {roster && <>
      <p className="text-xs text-muted">Roster version {roster.version} · {roster.members.length} loaded · 25 per page</p>
      <ul aria-label="Assigned course authors" className="grid gap-2">
        {roster.members.map(member => <li key={member.personId} className="grid gap-2 rounded-[10px] border border-line bg-surface p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="min-w-0">
            <code className="break-all text-xs" title={member.personId}>{member.personId}</code>
            <p className="mt-1 text-xs text-muted">{member.canManageStaff ? 'Course manager' : 'Course author'} · {member.canGrade ? 'Can review and grade' : 'No grading access'}</p>
            {(!member.active || !member.eligible || !member.membershipActive) && <p className="mt-1 text-xs text-muted">Account, eligibility or organisation membership is inactive; protected actions are denied.</p>}
          </div>
          {roster.actorCanManageStaff && <div className="flex flex-wrap gap-2">
            <button type="button" className="secondary" disabled={busy || !!pending}
              onClick={() => change('set_grade', member.personId, !member.canGrade)}>
              {member.canGrade ? 'Revoke grading' : 'Grant grading'}
            </button>
            <button type="button" className="secondary" disabled={busy || !!pending}
              onClick={() => change('set_manager', member.personId, !member.canManageStaff)}>
              {member.canManageStaff ? 'Remove manager' : 'Make manager'}
            </button>
            <button type="button" className="secondary" disabled={busy || !!pending}
              onClick={() => change('remove', member.personId)}>
              Remove from course
            </button>
          </div>}
        </li>)}
      </ul>
      {!roster.members.length && <p>No authors are assigned to this course.</p>}
      {roster.nextAfter && <button type="button" className="secondary justify-self-start" disabled={busy || !!pending} onClick={() => void loadMoreRoster()}>Load more course authors</button>}
      {roster.actorCanManageStaff && <section aria-label="Add an eligible organisation author" className="grid gap-2 rounded-[10px] border border-line p-3">
        <h4 className="font-semibold">Add an eligible organisation author</h4>
        {!candidates && <button type="button" className="secondary justify-self-start" disabled={busy || !!pending} onClick={() => void loadCandidates()}>Load eligible authors</button>}
        {candidates && <>
          {!candidates.members.length && <p className="text-sm text-muted">No unassigned eligible authors are available.</p>}
          <ul className="grid gap-2">{candidates.members.map(member => <li key={member.personId} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
            <code className="break-all text-xs" title={member.personId}>{member.personId}</code>
            <button type="button" className="secondary" disabled={busy || !!pending} onClick={() => change('add', member.personId)}>Add as course author</button>
          </li>)}</ul>
          {candidates.nextAfter && <button type="button" className="secondary justify-self-start" disabled={busy || !!pending} onClick={() => void loadCandidates(candidates.nextAfter)}>Load more eligible authors</button>}
        </>}
      </section>}
      <section aria-label="Course team change history" className="grid gap-2 border-t border-line pt-3">
        <h4 className="font-semibold">Course team history</h4>
        {!history && <button type="button" className="secondary justify-self-start" disabled={busy || !!pending} onClick={() => void loadHistory()}>Load team history</button>}
        {history && <>
          {!history.events.length && <p className="text-sm text-muted">No course team changes recorded since this feature was enabled.</p>}
          <ol className="grid gap-2">{history.events.map(event => <li key={event.eventId} className="border-t border-line pt-2 text-sm">
            <p><strong>{event.action.replaceAll('_', ' ')}</strong> · version {event.version} · <time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString()}</time></p>
            <p className="text-xs text-muted">Actor <code>{event.actorPersonId}</code> · target <code>{event.targetPersonId}</code></p>
          </li>)}</ol>
          {history.nextAfter && <button type="button" className="secondary justify-self-start" disabled={busy || !!pending} onClick={() => void loadHistory(history.nextAfter)}>Load older team history</button>}
        </>}
      </section>
    </>}
    {pending && <div role="alert" className="rounded-[10px] border border-line p-3">
      <p>Course team change is unconfirmed. Retry the same request to find out whether it was saved.</p>
      <button type="button" className="secondary mt-2" disabled={busy} onClick={retryPending}>Retry same course team change</button>
    </div>}
    {busy && <p role="status">Updating course team…</p>}
    <button type="button" className="secondary justify-self-start" disabled={busy || !!pending} onClick={() => void loadRoster()}>Reload course team</button>
  </section>;
}

