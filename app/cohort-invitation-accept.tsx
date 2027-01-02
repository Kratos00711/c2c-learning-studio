'use client';

import { useEffect, useState } from 'react';
import { sendWorkflow, WorkflowHttpError } from './workflow-http';

type AcceptedInvitation = { inviteId: string; cohortId: string; courseId: string; cohortTitle: string; status: string; cohortVersion: number };

function clearInvitationFragment() {
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

export function CohortInvitationAccept() {
  const [token, setToken] = useState<string | null>(null);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState<AcceptedInvitation | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    function readFragment() {
      const parameters = new URLSearchParams(window.location.hash.slice(1));
      const value = parameters.get('cohort-invite');
      if (value === null) {
        setToken(null);
        setAvailable(false);
        return;
      }
      if (!/^[A-Za-z0-9_-]{43}$/.test(value)) {
        clearInvitationFragment();
        setToken(null);
        setAvailable(false);
        setMessage('This cohort invitation is unavailable. Ask the organisation to send a new link.');
        return;
      }
      setAccepted(null);
      setMessage('');
      setToken(value);
      setAvailable(true);
    }
    readFragment();
    window.addEventListener('hashchange', readFragment);
    return () => window.removeEventListener('hashchange', readFragment);
  }, []);

  async function accept() {
    if (!token || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const { result } = await sendWorkflow<{ result: AcceptedInvitation }>('workflow/acceptCohortInvitation', { token });
      setAccepted(result);
      setToken(null);
      setAvailable(false);
      clearInvitationFragment();
      setMessage(`Invitation accepted for ${result.cohortTitle}. Refresh your course to check current access.`);
    } catch (error) {
      if (error instanceof WorkflowHttpError && [400, 403, 409].includes(error.status)) {
        setToken(null);
        setAvailable(false);
        clearInvitationFragment();
        setMessage('This cohort invitation is unavailable. Ask the organisation to send a new link.');
      } else {
        setMessage('The invitation could not be confirmed. Retry this same link before requesting another invitation.');
      }
    } finally {
      setBusy(false);
    }
  }

  if (!available && !accepted && !message) return null;
  return <section aria-label="Cohort invitation" aria-busy={busy} className="mb-5 grid gap-3 rounded-[10px] border border-line bg-surface p-4">
    <h2 className="font-display text-lg font-bold">Cohort invitation</h2>
    {available && <>
      <p className="text-sm text-muted">This one-time link can add your signed-in account to an existing cohort in a course where you are already enrolled. It does not create course enrollment.</p>
      <button type="button" disabled={busy} onClick={() => void accept()}>{busy ? 'Accepting invitation…' : 'Accept cohort invitation'}</button>
    </>}
    {accepted && <p className="text-sm">Invitation accepted for {accepted.cohortTitle}. Refresh your course to check current access.</p>}
    {message && <p role="status" className="text-sm text-muted">{message}</p>}
  </section>;
}
