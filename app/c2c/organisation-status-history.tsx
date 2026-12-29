'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { sendWorkflow } from '../workflow-http';

type StatusEvent = { requestId: string; actorId: string; previousActive: boolean; targetActive: boolean;
  reason: string; changed: boolean; occurredAt: string };
type HistoryPage = { events: StatusEvent[]; nextBeforeRequest: string | null };

export function OrganisationStatusHistory({ orgId, close }: { orgId: string; close: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const [data, setData] = useState<HistoryPage | null>(null);
  const [request, setRequest] = useState<{ before: string | null }>({ before: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => {
    let current = true;
    sendWorkflow<{ result: HistoryPage }>('workflow/adminStatusHistory', { orgId, beforeRequest: request.before }).then(({ result }) => {
      if (current) setData(previous => ({
        events: request.before !== null && previous ? [...previous.events, ...result.events] : result.events,
        nextBeforeRequest: result.nextBeforeRequest,
      }));
    }).catch((failure: Error) => {
      if (!current) return;
      if (['Sign in again to continue.', 'Sign in with your authenticator code.', 'You do not have permission for this action.'].includes(failure.message)) setData(null);
      setError(failure.message);
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [orgId, request]);

  function load(before: string | null) {
    if (loading) return;
    setLoading(true);
    setError('');
    if (before === null) setData(null);
    setRequest({ before });
  }

  return <section aria-labelledby={headingId} className="grid min-w-0 gap-3 rounded-[10px] border border-line bg-bg p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 ref={heading} tabIndex={-1} id={headingId} className="font-display text-lg font-bold">Organisation status history</h3>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="secondary" disabled={loading} onClick={() => load(null)}>Refresh history</button>
        <button type="button" className="secondary" onClick={close}>Close history</button>
      </div>
    </div>
    <p className="break-all font-mono text-sm">{orgId}</p>
    {error && <div><p role="alert">{error}</p><button type="button" className="secondary mt-2" onClick={() => load(data ? request.before : null)}>Try history again</button></div>}
    {data && (data.events.length ? <ol className="divide-y divide-line" aria-label="Recorded status events">{data.events.map(event => (
      <li key={event.requestId} className="grid min-w-0 gap-1 py-3">
        <h4 className="font-semibold">{event.changed ? (event.targetActive ? 'Reactivated' : 'Suspended') : 'No status change'}</h4>
        <p className="text-sm">{event.previousActive ? 'Active' : 'Inactive'} → {event.targetActive ? 'Active' : 'Inactive'}</p>
        <p className="whitespace-pre-wrap break-words">{event.reason}</p>
        <p className="text-sm text-muted"><time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString()}</time></p>
        <p className="break-all text-sm text-muted">Admin ID: <span className="font-mono">{event.actorId}</span></p>
      </li>
    ))}</ol> : <p>No status changes have been recorded for this organisation.</p>)}
    {loading && <p role="status">Loading status history…</p>}
    {data?.nextBeforeRequest && !error && <button type="button" className="secondary justify-self-start" disabled={loading}
      onClick={() => load(data.nextBeforeRequest)}>Load older events</button>}
  </section>;
}
