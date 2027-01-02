'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sendWorkflow } from '../workflow-http';
import { WorkspaceSearch } from './workspace-search';
import { OrganisationStatusHistory } from './organisation-status-history';
import { AdminSupportQueue } from './support-desk';
import { AdminAccountAccess } from './admin-account-access';
import { AdminApprovalHistory } from './admin-approval-history';

type Organisation = { organisationId: string; active: boolean; approvalState: 'pending' | 'approved' | 'rejected' };
type OrganisationPage = { organisations: Organisation[]; nextAfter: string | null };
type StatusRequest = { orgId: string; active: boolean; reason: string; requestId: string };
const screens = [{ id: 'organisations', label: 'Organisations', icon: 'people', keywords: 'organizations admin suspend status history audit' }] as const;

export function AdminPortal() {
  const [organisations, setOrganisations] = useState<Organisation[] | null>(null);
  const [nextAfter, setNextAfter] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [pageError, setPageError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const pageGeneration = useRef(0);
  const [reload, setReload] = useState(0);
  const [target, setTarget] = useState<{ orgId: string; active: boolean } | null>(null);
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [historyOrg, setHistoryOrg] = useState<string | null>(null);
  const [approvalOrg, setApprovalOrg] = useState<string | null>(null);
  const [approvalTarget, setApprovalTarget] = useState<'pending'|'approved'|'rejected'|null>(null);
  const [approvalReason, setApprovalReason] = useState('');
  const [approvalRequest, setApprovalRequest] = useState<{orgId:string;state:'pending'|'approved'|'rejected';reason:string;requestId:string}|null>(null);
  const historyTrigger = useRef<HTMLButtonElement | null>(null);
  const statusTrigger = useRef<HTMLButtonElement | null>(null);
  const approvalTrigger = useRef<HTMLButtonElement | null>(null);
  const statusReasonControl = useRef<HTMLTextAreaElement | null>(null);
  const approvalReasonControl = useRef<HTMLTextAreaElement | null>(null);
  const approvalPanelHeading = useRef<HTMLHeadingElement | null>(null);
  const restoreStatusFocus = useRef(false);
  const restoreApprovalFocus = useRef(false);
  const pending = useRef<StatusRequest | null>(null);
  const inFlight = useRef(false);
  const organisationsHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (target) {
      if (saving) return;
      statusReasonControl.current?.focus();
      return;
    }
    if (restoreStatusFocus.current && !saving) {
      restoreStatusFocus.current = false;
      (statusTrigger.current?.isConnected ? statusTrigger.current : organisationsHeading.current)?.focus();
    }
  }, [target, saving]);
  useEffect(() => {
    if (approvalOrg) {
      if (saving) return;
      if (approvalTarget) approvalReasonControl.current?.focus();
      else approvalPanelHeading.current?.focus();
      return;
    }
    if (restoreApprovalFocus.current && !saving) {
      restoreApprovalFocus.current = false;
      (approvalTrigger.current?.isConnected ? approvalTrigger.current : organisationsHeading.current)?.focus();
    }
  }, [approvalOrg, approvalTarget, saving]);
  useEffect(() => {
    let current = true;
    const generation = ++pageGeneration.current;
    setOrganisations(null);
    setError('');
    setNextAfter(null);
    setPageError('');
    sendWorkflow<{ result: OrganisationPage }>('workflow/adminOrganisationPage', { after: null }).then(value => {
      if (current) { setOrganisations(value.result.organisations); setNextAfter(value.result.nextAfter); }
    }).catch((reason: unknown) => {
      if (current) setError(reason instanceof Error ? reason.message : 'The organisation overview is temporarily unavailable.');
    });
    return () => { current = false; };
  }, [reload]);

  async function loadMore() {
    if (!nextAfter || loadingMore || saving || pending.current) return;
    const generation = pageGeneration.current;
    setLoadingMore(true);
    setPageError('');
    try {
      const { result } = await sendWorkflow<{ result: OrganisationPage }>('workflow/adminOrganisationPage', { after: nextAfter });
      if (generation !== pageGeneration.current) return;
      setOrganisations(previous => previous ? [...previous, ...result.organisations.filter(item => !previous.some(old => old.organisationId === item.organisationId))] : result.organisations);
      setNextAfter(result.nextAfter);
    } catch (failure) {
      if (generation === pageGeneration.current) setPageError(failure instanceof Error ? failure.message : 'More organisations could not be loaded.');
    } finally { setLoadingMore(false); }
  }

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
      const { result } = await sendWorkflow<{ result: { organisationId: string; active: boolean; changed: boolean; replayed: boolean } }>('workflow/adminSetOrganisationStatus', request);
      pending.current = null;
      restoreStatusFocus.current = true;
      setTarget(null);
      setReason('');
      setOrganisations(previous => previous?.map(item => item.organisationId === result.organisationId ? { ...item, active: result.active } : item) ?? previous);
      setStatus(result.changed ? 'Organisation status updated.' : 'Organisation status was already current.');
    } catch (failure) {
      setStatus(failure instanceof Error ? failure.message : 'The status request could not be confirmed.');
    } finally { inFlight.current = false; setSaving(false); }
  }

  async function changeApproval(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if(!approvalOrg||!approvalTarget||inFlight.current)return;
    const request=approvalRequest??{orgId:approvalOrg,state:approvalTarget,reason:approvalReason.trim(),requestId:crypto.randomUUID()};
    if(!request.reason){setStatus('Enter a reason for this approval decision.');return;}
    setApprovalRequest(request);inFlight.current=true;setSaving(true);setStatus('');
    try {const {result}=await sendWorkflow<{result:{organisationId:string;state:'pending'|'approved'|'rejected';changed:boolean}}>('workflow/adminSetOrganisationApproval',request);
      setOrganisations(old=>old?.map(item=>item.organisationId===result.organisationId?{...item,approvalState:result.state}:item)??old);setApprovalRequest(null);restoreApprovalFocus.current=true;setApprovalOrg(null);setApprovalTarget(null);setApprovalReason('');setStatus(result.changed?'Organisation approval state updated.':'Organisation approval state was already current.');
    } catch(failure){setStatus(failure instanceof Error?failure.message:'Approval decision could not be confirmed.');} finally{inFlight.current=false;setSaving(false);}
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
      <span className="break-all font-mono text-sm">{org.organisationId}</span><div className="flex flex-wrap items-center gap-2"><span className="rounded-md border border-line bg-surface px-2 py-1 text-sm">{org.active ? 'Active' : 'Inactive'}</span><span className="rounded-md border border-line bg-surface px-2 py-1 text-sm">Approval: {org.approvalState}</span><button type="button" className="secondary" disabled={saving || !!pending.current} onClick={event => { statusTrigger.current = event.currentTarget; setStatus(''); setReason(''); setTarget({ orgId: org.organisationId, active: !org.active }); }}>{org.active ? 'Suspend' : 'Reactivate'}</button>
          {(['approved','rejected','pending'] as const).map(state=><button key={state} type="button" className="secondary" disabled={saving||!!approvalRequest} onClick={event=>{approvalTrigger.current=event.currentTarget;setApprovalOrg(org.organisationId);setApprovalTarget(state);setApprovalReason('');setApprovalRequest(null);}}>Set {state}</button>)}
          <button type="button" className="secondary" disabled={saving||!!approvalRequest} onClick={event=>{approvalTrigger.current=event.currentTarget;setApprovalOrg(org.organisationId);setApprovalTarget(null);setApprovalReason('');setApprovalRequest(null);}}>Approval history</button>
          <button type="button" className="secondary" aria-expanded={org.organisationId === historyOrg} onClick={event => {
            historyTrigger.current = event.currentTarget;
            setHistoryOrg(org.organisationId);
          }}>Status history</button>
        </div>
      </li>)}</ul> : <p className="text-muted">No organisations are available.</p>}
      {pageError && <p role="alert" className="mt-3 text-sm">{pageError}</p>}
      {nextAfter && <button type="button" className="secondary mt-3" disabled={loadingMore || saving || !!pending.current || !!target} onClick={() => void loadMore()}>{loadingMore ? 'Loading organisations…' : 'Load more organisations'}</button>}
      <p className="mt-3 text-xs text-muted">25 organisations per page. Approval is an internal administrative status; it does not verify identity or eligibility. Suspension is managed separately.</p>
    </div>}
    {historyOrg && !error && <OrganisationStatusHistory key={`${historyOrg}:${reload}`} orgId={historyOrg} close={() => {
      setHistoryOrg(null);
      (historyTrigger.current?.isConnected ? historyTrigger.current : organisationsHeading.current)?.focus();
    }} />}
    {target && <form aria-label="Organisation status change" onSubmit={changeStatus} className="grid gap-3 rounded-[10px] border border-line bg-bg p-4">
      <h3 className="font-display text-lg font-bold">{target.active ? 'Reactivate' : 'Suspend'} organisation</h3>
      <p className="break-all font-mono text-sm">{target.orgId}</p>
      <p className="text-sm text-muted">{target.active ? 'Eligible members regain access according to their existing roles.' : 'Active members and enrolled students lose workspace access while suspended.'}</p>
      <label>Reason for status change<textarea ref={statusReasonControl} value={reason} required maxLength={500} readOnly={!!pending.current} disabled={saving} onChange={event => setReason(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={saving}>{saving ? 'Saving…' : pending.current ? 'Retry same request' : target.active ? 'Confirm reactivation' : 'Confirm suspension'}</button><button type="button" className="secondary" disabled={saving} onClick={() => { restoreStatusFocus.current = true; refresh(); }}>Cancel and refresh</button></div>
      {pending.current && <p className="text-xs text-muted">If the outcome is uncertain, retry the same request or refresh the list before starting a different change.</p>}
    </form>}
    {approvalOrg && <section aria-label="Organisation approval" className="grid gap-3 rounded-[10px] border border-line bg-bg p-4"><h3 ref={approvalPanelHeading} tabIndex={-1} className="font-display text-lg font-bold">Organisation approval</h3><p className="text-sm text-muted">Internal approval status for a pre-provisioned organisation. This decision does not verify identity or supporting documents.</p><p className="break-all font-mono text-sm">{approvalOrg}</p>{approvalTarget&&<form onSubmit={changeApproval} className="grid gap-3"><label>Reason for setting {approvalTarget}<textarea ref={approvalReasonControl} required maxLength={500} value={approvalReason} disabled={saving||!!approvalRequest} onChange={event=>setApprovalReason(event.target.value)}/></label><button type="submit" disabled={saving}>{saving?'Saving…':approvalRequest?'Retry same decision':`Confirm ${approvalTarget}`}</button>{approvalRequest&&<p role="status" className="text-xs text-muted">Outcome is unconfirmed. Retry uses the same request ID and reason before starting another decision.</p>}</form>}<AdminApprovalHistory key={approvalOrg} orgId={approvalOrg}/><button type="button" className="secondary justify-self-start" disabled={saving||!!approvalRequest} onClick={()=>{restoreApprovalFocus.current=true;setApprovalOrg(null);setApprovalTarget(null);setApprovalRequest(null);}}>Close approval panel</button></section>}
    <AdminSupportQueue />
    <AdminAccountAccess />
    <p role="status" className="text-sm text-muted">{status}</p>
  </section>;
}
