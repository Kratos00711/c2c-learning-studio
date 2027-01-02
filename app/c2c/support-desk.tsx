'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sendWorkflow } from '../workflow-http';

type State = 'open' | 'in_progress' | 'resolved';
type Category = 'support' | 'complaint';
type Cursor = { createdAt: string; ticketId: string } | null;
type Request = {
  ticketId: string;
  category: Category;
  title: string;
  details: string;
  state: State;
  staffResponse: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  requesterId?: string;
  organisationId?: string;
  workspace?: 'student' | 'organisation';
};
type Page = { requests: Request[]; nextAfter: Cursor };
type PendingCreate = { ticketId: string; category: Category; title: string; details: string };
type PendingResponse = { requestId: string; expectedVersion: number; state: State; response: string };

const date = (value: string) => Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Date unavailable';

export function SupportDesk({ orgId, workspace, initialTicketId = null }: { orgId: string; workspace: 'student' | 'organisation'; initialTicketId?: string | null }) {
  const [page, setPage] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [category, setCategory] = useState<Category>('support');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [pending, setPending] = useState<PendingCreate | null>(null);
  const [focusedTicketId, setFocusedTicketId] = useState<string | null>(null);
  const focusedRequestRef = useRef<HTMLElement | null>(null);
  const detailGeneration = useRef(0);

  async function load(after: Cursor = null, append = false) {
    detailGeneration.current++;
    setFocusedTicketId(null);
    setLoading(!append); setBusy(append); setError('');
    try {
      const result = (await sendWorkflow<{ result: Page }>('workflow/supportRequestPage', { orgId, workspace, after })).result;
      setPage(current => append && current
        ? { requests: [...current.requests, ...result.requests.filter(item => !current.requests.some(old => old.ticketId === item.ticketId))], nextAfter: result.nextAfter }
        : result);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Support requests are temporarily unavailable.'); }
    finally { setLoading(false); setBusy(false); }
  }
  async function loadTicket(ticketId: string) {
    const request = ++detailGeneration.current;
    setLoading(true); setBusy(false); setError(''); setNotice(''); setPage(null); setFocusedTicketId(null);
    try {
      const result = (await sendWorkflow<{ result: { request: Request | null } }>('workflow/studentSupportRequestDetail', { orgId, ticketId })).result;
      if (request !== detailGeneration.current) return;
      if (!result.request || result.request.ticketId !== ticketId) {
        setPage({ requests: [], nextAfter: null });
        setError('This support request is unavailable.');
      } else {
        setPage({ requests: [result.request], nextAfter: null });
        setFocusedTicketId(result.request.ticketId);
        setNotice('Opened support request.');
      }
    } catch (reason) {
      if (request === detailGeneration.current) {
        setPage({ requests: [], nextAfter: null });
        setError(reason instanceof Error ? reason.message : 'This support request is unavailable.');
      }
    } finally { if (request === detailGeneration.current) setLoading(false); }
  }
  useEffect(() => {
    if (initialTicketId && workspace === 'student') void loadTicket(initialTicketId);
    else void load();
    return () => { detailGeneration.current++; };
  }, [orgId, workspace, initialTicketId]);
  useEffect(() => {
    if (focusedTicketId && !loading && page?.requests.some(item => item.ticketId === focusedTicketId)) focusedRequestRef.current?.focus();
  }, [focusedTicketId, loading, page]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const request = pending ?? { ticketId: crypto.randomUUID(), category, title: title.trim(), details: details.trim() };
    setPending(request); setBusy(true); setError(''); setNotice('');
    try {
      await sendWorkflow('workflow/createSupportRequest', { orgId, workspace, ...request });
      setPending(null); setTitle(''); setDetails(''); setNotice('Your request was submitted to the platform support queue.');
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The request outcome is uncertain. Retry the same request.'); }
    finally { setBusy(false); }
  }

  return <section aria-label="Support requests" className="grid min-w-0 gap-4">
    <div><p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Help / private request</p><h3 className="mt-1 font-display text-2xl font-bold">Support and complaints</h3>
      <p className="mt-2 max-w-2xl text-sm text-muted">Your request is visible to you and platform administrators. Do not include passwords, authentication codes, API keys, or other secrets. File uploads and email notifications are not available.</p></div>
    <form onSubmit={submit} className="grid max-w-2xl gap-3 rounded-[10px] border border-line bg-surface p-4">
      <h4 className="font-display text-lg font-bold">Open a request</h4>
      <label>Request type<select value={category} disabled={busy || !!pending} onChange={event => setCategory(event.target.value as Category)}><option value="support">Product support</option><option value="complaint">Complaint</option></select></label>
      <label>Short title<input value={title} required maxLength={120} disabled={busy || !!pending} onChange={event => setTitle(event.target.value)} /></label>
      <label>What happened?<textarea value={details} required maxLength={4000} disabled={busy || !!pending} onChange={event => setDetails(event.target.value)} /></label>
      <p className="text-xs text-muted">{details.length} / 4,000 characters. This request is saved in the platform database; no email is sent.</p>
      <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy || (!pending && (!title.trim() || !details.trim()))}>{busy ? 'Submitting…' : pending ? 'Retry same request' : 'Submit request'}</button>
        {pending && <button type="button" className="secondary" disabled={busy} onClick={() => { setPending(null); setError(''); }}>Discard retry and edit</button>}</div>
      {pending && <p className="text-xs text-muted">The previous submission may have reached support. Retry uses the same request ID to avoid duplicates.</p>}
    </form>
    {error && <p role="alert">{error}</p>}{notice && <p role="status" aria-live="polite">{notice}</p>}
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-display text-lg font-bold">Your requests</h4><button type="button" className="secondary" disabled={loading || busy} onClick={() => void load()}>Refresh requests</button></div>
      {loading && <p role="status">Loading support requests…</p>}
      {!loading && !page?.requests.length && <p className="text-sm text-muted">You have no support requests in this workspace.</p>}
      {page?.requests.map(item => <article key={item.ticketId} ref={item.ticketId === focusedTicketId ? focusedRequestRef : undefined}
        tabIndex={item.ticketId === focusedTicketId ? -1 : undefined}
        aria-label={item.ticketId === focusedTicketId ? `Support request: ${item.title}` : undefined}
        className="grid min-w-0 gap-2 rounded-[10px] border border-line bg-surface p-4">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs text-muted">{item.category === 'complaint' ? 'Complaint' : 'Product support'} · Opened {date(item.createdAt)}</p><h5 className="mt-1 font-semibold">{item.title}</h5></div><span className="rounded-md border border-line px-2 py-1 text-sm">{item.state.replace('_', ' ')}</span></div>
        <p className="whitespace-pre-wrap break-words text-sm">{item.details}</p>
        {item.staffResponse && <div className="rounded-md border border-line bg-bg p-3"><p className="text-xs font-semibold text-accent-text">Platform support · {date(item.updatedAt)}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm">{item.staffResponse}</p></div>}
      </article>)}
      {page?.nextAfter && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void load(page.nextAfter, true)}>{busy ? 'Loading…' : 'Load older requests'}</button>}
    </div>
  </section>;
}

export function AdminSupportQueue() {
  const [page, setPage] = useState<Page | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [states, setStates] = useState<Record<string, State>>({});
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Record<string, PendingResponse>>({});

  async function load(after: Cursor = null, append = false) {
    setLoading(!append); setBusy(append); setError('');
    try {
      const result = (await sendWorkflow<{ result: Page }>('workflow/adminSupportRequestPage', { after })).result;
      setPage(current => append && current
        ? { requests: [...current.requests, ...result.requests.filter(item => !current.requests.some(old => old.ticketId === item.ticketId))], nextAfter: result.nextAfter }
        : result);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The support queue is temporarily unavailable.'); }
    finally { setLoading(false); setBusy(false); }
  }
  useEffect(() => { void load(); }, []);

  async function respond(item: Request) {
    if (busy) return;
    const request = pending[item.ticketId] ?? {
      requestId: crypto.randomUUID(), expectedVersion: item.version,
      state: states[item.ticketId] ?? (item.state === 'resolved' ? 'in_progress' : 'resolved'),
      response: responses[item.ticketId] ?? '',
    };
    setPending(current => ({ ...current, [item.ticketId]: request })); setBusy(true); setError(''); setNotice('');
    try {
      await sendWorkflow('workflow/respondSupportRequest', { ticketId: item.ticketId, ...request });
      setPending(current => { const next = { ...current }; delete next[item.ticketId]; return next; });
      setNotice('Support response saved.');
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'The response outcome is uncertain. Retry the same response or refresh.'); }
    finally { setBusy(false); }
  }

  return <section aria-label="Platform support queue" className="grid min-w-0 gap-4 border-t border-line pt-6">
    <div className="flex flex-wrap items-end justify-between gap-2"><div><p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Platform admin / operations</p><h2 className="mt-1 font-display text-2xl font-bold">Support queue</h2></div><button type="button" className="secondary" disabled={loading || busy} onClick={() => void load()}>Refresh queue</button></div>
    <p className="text-sm text-muted">Requests are private to the requester and platform admins. Responses appear in the requester’s workspace; this queue does not send email.</p>
    {error && <p role="alert">{error}</p>}{notice && <p role="status" aria-live="polite">{notice}</p>}
    {loading && <p role="status">Loading support queue…</p>}
    {!loading && !page?.requests.length && <p className="text-sm text-muted">No requests are waiting.</p>}
    {page?.requests.map(item => {
      const isPending = !!pending[item.ticketId];
      return <article key={item.ticketId} className="grid min-w-0 gap-3 rounded-[10px] border border-line bg-surface p-4">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs text-muted">{item.category === 'complaint' ? 'Complaint' : 'Product support'} · {item.workspace} workspace · {date(item.createdAt)}</p><h3 className="mt-1 font-semibold">{item.title}</h3><p className="break-all font-mono text-xs text-muted">Request {item.ticketId} · Organisation {item.organisationId}</p></div><span className="rounded-md border border-line px-2 py-1 text-sm">{item.state.replace('_', ' ')} · v{item.version}</span></div>
        <p className="whitespace-pre-wrap break-words text-sm">{item.details}</p>
        <label>Visible response<textarea value={responses[item.ticketId] ?? item.staffResponse} maxLength={2000} readOnly={isPending || busy} onChange={event => setResponses(current => ({ ...current, [item.ticketId]: event.target.value }))} /></label>
        <label>Request state<select value={states[item.ticketId] ?? (item.state === 'resolved' ? 'in_progress' : 'resolved')} disabled={isPending || busy} onChange={event => setStates(current => ({ ...current, [item.ticketId]: event.target.value as State }))}><option value="in_progress">In progress</option><option value="resolved">Resolved</option></select></label>
        <div className="flex flex-wrap gap-2"><button type="button" disabled={busy || (item.state === (states[item.ticketId] ?? (item.state === 'resolved' ? 'in_progress' : 'resolved')) && item.staffResponse === (responses[item.ticketId] ?? item.staffResponse) && !isPending)} onClick={() => void respond(item)}>{isPending ? 'Retry same response' : 'Save response'}</button>
          {isPending && <button type="button" className="secondary" disabled={busy} onClick={() => { setPending(current => { const next = { ...current }; delete next[item.ticketId]; return next; }); setError(''); }}>Discard retry</button>}</div>
      </article>;
    })}
    {page?.nextAfter && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void load(page.nextAfter, true)}>{busy ? 'Loading…' : 'Load older requests'}</button>}
  </section>;
}
