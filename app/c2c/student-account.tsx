'use client';

import { useCallback, useEffect, useState } from 'react';
import { sendWorkflow } from '../workflow-http';

type AccountSummary = {
  email: string | null;
  active: boolean;
  eligible: boolean;
  eligibleUntil: string | null;
  activeEnrollment: boolean;
};

type State =
  | { status: 'loading' }
  | { status: 'ready'; value: AccountSummary }
  | { status: 'error'; message: string };

function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  if (message === 'Sign in again to continue.') return message;
  if (message === 'You do not have permission for this action.') return 'Your account cannot view this account summary in the selected organisation.';
  if (message === 'Too many requests. Try again in a minute.') return message;
  return 'Account details are temporarily unavailable. Try again.';
}

function readableDate(value: string | null) {
  if (!value) return 'No eligibility expiry is recorded.';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Eligibility date unavailable.';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(date) + ' UTC';
}

export function StudentAccount({ orgId }: { orgId: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [reload, setReload] = useState(0);
  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const response = await sendWorkflow<{ result: AccountSummary }>('workflow/studentAccountSummary', { orgId });
      const value = response.result;
      if (!value || (typeof value.email !== 'string' && value.email !== null) || typeof value.active !== 'boolean' ||
          typeof value.eligible !== 'boolean' || (typeof value.eligibleUntil !== 'string' && value.eligibleUntil !== null) ||
          typeof value.activeEnrollment !== 'boolean') throw new Error('Invalid account summary');
      setState({ status: 'ready', value });
    } catch (error) {
      setState({ status: 'error', message: errorMessage(error) });
    }
  }, [orgId]);

  useEffect(() => { void load(); }, [load, reload]);

  return <section aria-labelledby="student-account-title" className="mt-5 rounded-[10px] border border-line bg-surface p-4 sm:p-5">
    <p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Account</p>
    <h3 id="student-account-title" className="mt-1 font-display text-2xl font-bold">Your account</h3>
    <p className="mt-2 max-w-2xl text-sm text-muted">Account access details for this student workspace. Contact support if any status looks incorrect.</p>
    {state.status === 'loading' && <p className="mt-4 text-sm text-muted" role="status" aria-live="polite">Loading account details…</p>}
    {state.status === 'error' && <div className="mt-4 rounded-[10px] border border-line bg-bg p-4" role="alert">
      <p>{state.message}</p>
      <button type="button" className="secondary mt-3" onClick={() => setReload(value => value + 1)}>Try again</button>
    </div>}
    {state.status === 'ready' && <dl className="mt-4 grid gap-3 sm:grid-cols-2">
      <div className="rounded-[10px] border border-line bg-bg p-3">
        <dt className="font-mono text-xs text-muted uppercase">Verified email</dt>
        <dd className="mt-1 break-all font-medium">{state.value.email ?? 'No email address is recorded for this account.'}</dd>
      </div>
      <div className="rounded-[10px] border border-line bg-bg p-3">
        <dt className="font-mono text-xs text-muted uppercase">Account status</dt>
        <dd className="mt-1 font-medium">{state.value.active ? 'Active' : 'Inactive'}</dd>
      </div>
      <div className="rounded-[10px] border border-line bg-bg p-3">
        <dt className="font-mono text-xs text-muted uppercase">Eligibility</dt>
        <dd className="mt-1 font-medium">
          {state.value.eligible ? 'Eligible' : 'Not currently eligible'}
          <p className="mt-1 text-sm font-normal text-muted">Until {readableDate(state.value.eligibleUntil)}</p>
        </dd>
      </div>
      <div className="rounded-[10px] border border-line bg-bg p-3">
        <dt className="font-mono text-xs text-muted uppercase">Course enrollment</dt>
        <dd className="mt-1 font-medium">{state.value.activeEnrollment ? 'Active enrollment available' : 'No active enrollment in this organisation'}</dd>
      </div>
    </dl>}
  </section>;
}
