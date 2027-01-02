'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sendWorkflow } from '../workflow-http';

type Account = { accountId: string; active: boolean; eligibleUntil: string; platformAdmin: boolean; isSelf: boolean };
type Page = { accounts: Account[]; nextAfter: string | null };
type Pending = { personId: string; requestId: string; reason: string };
type PendingEligibility = { personId: string; requestId: string; days: number; reason: string };

export function AdminAccountAccess() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [after, setAfter] = useState<string | null>(null);
  const [target, setTarget] = useState<Account | null>(null);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);
  const [eligibilityTarget, setEligibilityTarget] = useState<Account | null>(null);
  const [eligibilityDays, setEligibilityDays] = useState(90);
  const [eligibilityPending, setEligibilityPending] = useState<PendingEligibility | null>(null);
  const eligibilityPendingRef = useRef<PendingEligibility | null>(null);
  const [eligibilityReason, setEligibilityReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let current = true;
    setAccounts(null);
    setAfter(null);
    setError('');
    sendWorkflow<{ result: Page }>('workflow/adminPersonAccessPage', { after: null }).then(({ result }) => {
      if (current) { setAccounts(result.accounts); setAfter(result.nextAfter); }
    }).catch(failure => { if (current) setError(failure instanceof Error ? failure.message : 'Account access could not be loaded.'); });
    return () => { current = false; };
  }, [reload]);

  async function loadMore() {
    if (!after || busy) return;
    setBusy(true); setError('');
    try {
      const { result } = await sendWorkflow<{ result: Page }>('workflow/adminPersonAccessPage', { after });
      setAccounts(previous => previous ? [...previous, ...result.accounts.filter(item => !previous.some(old => old.accountId === item.accountId))] : result.accounts);
      setAfter(result.nextAfter);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'More accounts could not be loaded.'); }
    finally { setBusy(false); }
  }

  async function revoke(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || busy || !reason.trim()) return;
    const request = pendingRef.current ?? { personId: target.accountId, requestId: crypto.randomUUID(), reason: reason.trim() };
    pendingRef.current = request; setPending(request); setBusy(true); setMessage(''); setError('');
    try {
      const { result } = await sendWorkflow<{ result: { accountId: string; active: boolean; platformAdmin: boolean; changed: boolean } }>('workflow/adminRevokePersonAccess', request);
      pendingRef.current = null; setPending(null); setTarget(null); setReason('');
      setAccounts(previous => previous?.map(item => item.accountId === result.accountId ? { ...item, active: result.active, platformAdmin: result.platformAdmin } : item) ?? previous);
      setMessage(result.changed ? 'Account access revoked and recorded.' : 'Account already had no active access.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Revocation could not be confirmed. Retry the same request.'); }
    finally { setBusy(false); }
  }

  async function renewEligibility(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!eligibilityTarget || busy || !eligibilityReason.trim()) return;
    const request = eligibilityPendingRef.current ?? {
      personId: eligibilityTarget.accountId, requestId: crypto.randomUUID(), days: eligibilityDays, reason: eligibilityReason.trim(),
    };
    eligibilityPendingRef.current = request;
    setEligibilityPending(request);
    setBusy(true); setMessage(''); setError('');
    try {
      const { result } = await sendWorkflow<{ result: { accountId: string; eligibleUntil: string; changed: boolean } }>('workflow/adminRenewPersonEligibility', request);
      eligibilityPendingRef.current = null; setEligibilityPending(null); setEligibilityTarget(null); setEligibilityReason('');
      setAccounts(previous => previous?.map(item => item.accountId === result.accountId ? { ...item, eligibleUntil: result.eligibleUntil } : item) ?? previous);
      setMessage(result.changed ? `Eligibility renewed through ${new Date(result.eligibleUntil).toLocaleDateString()}.` : 'Eligibility already extends at least that far.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Eligibility renewal could not be confirmed. Retry the same request.'); }
    finally { setBusy(false); }
  }

  return <section aria-labelledby="admin-account-access-heading" className="mt-6 grid gap-3 border-t border-line pt-5">
    <div><p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Platform admin / security</p><h2 id="admin-account-access-heading" className="mt-1 font-display text-xl font-bold">Account access</h2><p className="mt-1 text-sm text-muted">Review synthetic account identifiers, eligibility expiry and platform admin status. Email addresses are not displayed.</p></div>
    {accounts === null && !error && <p role="status">Loading account access…</p>}
    {error && <div role="alert" className="rounded-[10px] border border-line bg-bg p-3 text-sm">{error}<button type="button" className="secondary ml-2" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
    {accounts && <div className="rounded-[10px] border border-line bg-bg p-3">
      {accounts.length ? <ul className="divide-y divide-line">{accounts.map(account => <li key={account.accountId} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0"><p className="break-all font-mono text-xs">{account.accountId}</p><p className="mt-1 text-xs text-muted">{account.active ? 'Active' : 'Inactive'} · eligible until {new Date(account.eligibleUntil).toLocaleDateString()} · {account.platformAdmin ? 'Platform admin' : 'No platform admin role'}</p></div>
        {account.isSelf ? <span className="rounded-md border border-line px-2 py-1 text-xs text-muted">Current admin</span> : <div className="flex flex-wrap gap-2">
          {account.active && <button type="button" className="secondary" disabled={busy || !!target || !!eligibilityTarget} onClick={() => { setEligibilityTarget(account); setEligibilityDays(90); setEligibilityReason(''); setError(''); setMessage(''); }}>Renew eligibility</button>}
          <button type="button" className="secondary" disabled={busy || !account.active || target?.accountId === account.accountId || !!eligibilityTarget} onClick={() => { setTarget(account); setReason(''); setError(''); setMessage(''); }}>Revoke access</button>
        </div>}
      </li>)}</ul> : <p className="text-sm text-muted">No accounts are available.</p>}
      {after && <button type="button" className="secondary mt-3" disabled={busy} onClick={() => void loadMore()}>{busy ? 'Loading…' : 'Load more accounts'}</button>}
      <p className="mt-2 text-xs text-muted">25 accounts per page. Your own access cannot be revoked from this screen.</p>
    </div>}
    {target && <form onSubmit={revoke} className="grid gap-3 rounded-[10px] border border-line bg-bg p-3">
      <h3 className="font-display font-bold">Confirm account access revocation</h3><p className="break-all font-mono text-xs">{target.accountId}</p><p className="text-sm text-muted">This disables the account and removes its platform admin role. Existing sessions will fail their next access check.</p>
      <label>Reason<textarea required maxLength={500} value={reason} readOnly={!!pending} disabled={busy} onChange={event => setReason(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy}>{busy ? 'Saving…' : pending ? 'Retry same request' : 'Confirm revocation'}</button><button type="button" className="secondary" disabled={busy} onClick={() => { setTarget(null); setPending(null); pendingRef.current = null; }}>Cancel</button></div>
      {pending && <p className="text-xs text-muted">If the response was interrupted, retry with the same request to safely confirm its outcome.</p>}
    </form>}
    {eligibilityTarget && <form onSubmit={renewEligibility} className="grid gap-3 rounded-[10px] border border-line bg-bg p-3">
      <h3 className="font-display font-bold">Renew account eligibility</h3><p className="break-all font-mono text-xs">{eligibilityTarget.accountId}</p>
      <p className="text-sm text-muted">This extends platform access eligibility for this active account. It does not reactivate an account or grant organisation membership. Maximum renewal is 365 days.</p>
      <label>Renew for<select aria-label="Renew eligibility for" value={eligibilityPending?.days ?? eligibilityDays} disabled={busy || !!eligibilityPending} onChange={event => setEligibilityDays(Number(event.target.value))}>
        {[30, 90, 180, 365].map(days => <option key={days} value={days}>{days} days</option>)}
      </select></label>
      <label>Reason<textarea required maxLength={500} value={eligibilityPending?.reason ?? eligibilityReason} readOnly={!!eligibilityPending} disabled={busy} onChange={event => setEligibilityReason(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy}>{busy ? 'Saving…' : eligibilityPending ? 'Retry same request' : 'Confirm renewal'}</button><button type="button" className="secondary" disabled={busy || !!eligibilityPending} onClick={() => { setEligibilityTarget(null); setEligibilityReason(''); }}>Cancel</button></div>
      {eligibilityPending && <p className="text-xs text-muted">Retry uses the same request ID and renewal details so an interrupted response cannot apply a second extension.</p>}
    </form>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
