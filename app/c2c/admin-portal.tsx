'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sendWorkflow } from '../workflow-http';
import { WorkspaceSearch } from './workspace-search';
import { OrganisationStatusHistory } from './organisation-status-history';

type Organisation = { organisationId: string; active: boolean };
type StatusRequest = { orgId: string; active: boolean; reason: string; requestId: string };
const screens = [{ id: 'organisations', label: 'Organisations', icon: 'people', keywords: 'organizations admin suspend status history audit' }] as const;

export function AdminPortal() {
  const [organisations, setOrganisations] = useState<Organisation[] | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [target, setTarget] = useState<{ orgId: string; active: boolean } | null>(null);
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [historyOrg, setHistoryOrg] = useState<string | null>(null);
  const historyTrigger = useRef<HTMLButtonElement | null>(null);
  const pending = useRef<StatusRequest | null>(null);
  const inFlight = useRef(false);
  const organisationsHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let current = true;
    setOrganisations(null);
    setError('');
    sendWorkflow<{ result: Organisation[] }>('workflow/adminOrganisations', {}).then(value => {
      if (current) setOrganisations(value.result);
    }).catch((reason: unknown) => {
      if (current) setError(reason instanceof Error ? reason.message : 'The organisation overview is temporarily unavailable.');
    });
    return () => { current = false; };
  }, [reload]);

  function refresh() {
    if (inFlight.current) return;
    pending.current = null;
    setTarget(null);
    setReason('');
    setStatus('');
    setReload(value => value + 1);
  }

  async function changeStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || inFlight.current) return;
    const normalized = reason.trim();
    if (!normalized) { setStatus('Enter a reason for this status change.'); return; }
    const request = pending.current ?? { ...target, reason: normalized, requestId: crypto.randomUUID() };
    pending.current = request;
    inFlight.current = true;
    setSaving(true);
    setStatus('');
    try {
      await sendWorkflow<{ result: { replayed: boolean } }>('workflow/adminSetOrganisationStatus', request);
      pending.current = null;
      setTarget(null);
      setReason('');
      setStatus('Status request recorded. The organisation list is being refreshed.');
      setReload(value => value + 1);
    } catch (failure) {
      setStatus(failure instanceof Error ? failure.message : 'The status request could not be confirmed.');
    } finally { inFlight.current = false; setSaving(false); }
  }

  return <section aria-label="Platform admin portal" className="mt-7 grid gap-4 border-t border-line pt-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Platform admin / organisations</p><h2 ref={organisationsHeading} tabIndex={-1} className="mt-1 font-display text-2xl font-bold">Organisations</h2></div>
      <div className="flex flex-wrap gap-2">
        <WorkspaceSearch screens={screens} onSelect={() => requestAnimationFrame(() => organisationsHeading.current?.focus())} />
        <button type="button" className="secondary" disabled={saving || (!organisations && !error)} onClick={refresh}>Refresh</button>
      </div>
    </div>
    {!organisations && !error && <p role="status">Loading organisations…</p>}
    {error && <div role="alert" className="rounded-[10px] border border-line bg-bg p-4"><p>{error}</p><button className="secondary mt-3" type="button" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
    {organisations && <div className="rounded-[10px] border border-line bg-bg p-4">
      {organisations.length ? <ul className="divide-y divide-line">{organisations.map(org => <li key={org.organisationId} className="flex flex-wrap items-center justify-between gap-2 py-3">
        <span className="break-all font-mono text-sm">{org.organisationId}</span><div className="flex flex-wrap items-center gap-2"><span className="rounded-md border border-line bg-surface px-2 py-1 text-sm">{org.active ? 'Active' : 'Inactive'}</span><button type="button" className="secondary" disabled={saving || !!pending.current} onClick={() => { setStatus(''); setReason(''); setTarget({ orgId: org.organisationId, active: !org.active }); }}>{org.active ? 'Suspend' : 'Reactivate'}</button>
          <button type="button" className="secondary" aria-expanded={org.organisationId === historyOrg} onClick={event => {
            historyTrigger.current = event.currentTarget;
            setHistoryOrg(org.organisationId);
          }}>Status history</button>
        </div>
      </li>)}</ul> : <p className="text-muted">No organisations are available.</p>}
      <p className="mt-3 text-xs text-muted">Showing up to the first 100 organisations. Approval and organisation names are not available here yet.</p>
    </div>}
    {historyOrg && !error && <OrganisationStatusHistory key={`${historyOrg}:${reload}`} orgId={historyOrg} close={() => {
      setHistoryOrg(null);
      (historyTrigger.current?.isConnected ? historyTrigger.current : organisationsHeading.current)?.focus();
    }} />}
    {target && <form onSubmit={changeStatus} className="grid gap-3 rounded-[10px] border border-line bg-bg p-4">
      <h3 className="font-display text-lg font-bold">{target.active ? 'Reactivate' : 'Suspend'} organisation</h3>
      <p className="break-all font-mono text-sm">{target.orgId}</p>
      <p className="text-sm text-muted">{target.active ? 'Eligible members regain access according to their existing roles.' : 'Active members and enrolled students lose workspace access while suspended.'}</p>
      <label>Reason for status change<textarea value={reason} required maxLength={500} readOnly={!!pending.current} disabled={saving} onChange={event => setReason(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={saving}>{saving ? 'Saving…' : pending.current ? 'Retry same request' : target.active ? 'Confirm reactivation' : 'Confirm suspension'}</button><button type="button" className="secondary" disabled={saving} onClick={refresh}>Cancel and refresh</button></div>
      {pending.current && <p className="text-xs text-muted">If the outcome is uncertain, retry the same request or refresh the list before starting a different change.</p>}
    </form>}
    <p role="status" className="text-sm text-muted">{status}</p>
  </section>;
}
