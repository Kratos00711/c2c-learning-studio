'use client';

import { useEffect, useRef, useState } from 'react';
import { sendWorkflow } from '../workflow-http';

type Notification = { id: string; occurredAt: string; read: boolean } & (
  | { type: 'lab_grade_released' | 'lab_grade_corrected' | 'quiz_grade_released'; courseId: string; courseTitle: string; labTitle: string | null; quizTitle: string | null }
  | { type: 'support_response'; supportTitle: string }
);
type Cursor = { occurredAt: string; id: string; type: Notification['type'] } | null;
type Page = { notifications: Notification[]; nextAfter: Cursor; unreadCount: number };
type NotificationDestination = 'feedback' | 'practice' | 'support';

function label(item: Notification) {
  if (item.type === 'quiz_grade_released') return 'Quiz grade released';
  if (item.type === 'lab_grade_released') return 'Lab grade released';
  if (item.type === 'lab_grade_corrected') return 'Lab grade correction approved';
  return 'Support request answered';
}

function subject(item: Notification) {
  return item.type === 'support_response' ? item.supportTitle : item.quizTitle ?? item.labTitle;
}

function destination(item: Notification): NotificationDestination {
  return item.type === 'quiz_grade_released' ? 'practice' : item.type === 'support_response' ? 'support' : 'feedback';
}

function actionLabel(item: Notification) {
  const target = destination(item);
  return target === 'practice' ? 'Open Practice' : target === 'support' ? 'Open Support' : 'Open Feedback';
}

function Time({ value }: { value: string }) { return <time dateTime={value}>{new Date(value).toLocaleString()}</time>; }

export function StudentNotifications({ orgId, onOpenDestination }: { orgId: string; onOpenDestination: (destination: NotificationDestination) => void }) {
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState(0);
  const request = useRef(0);
  useEffect(() => {
    let active = true; const current = ++request.current;
    setData(null); setError('');
    void sendWorkflow<{ result: Page }>('workflow/studentNotificationsPage', { orgId, after: null }).then(value => { if (active) setData(value.result); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Notifications are temporarily unavailable.'); });
    return () => { active = false; if (request.current === current) request.current++; };
  }, [orgId, generation]);

  async function loadMore() {
    if (!data?.nextAfter || busy) return;
    setBusy(true); setError(''); const current = request.current;
    try {
      const next = (await sendWorkflow<{ result: Page }>('workflow/studentNotificationsPage', { orgId, after: data.nextAfter })).result;
      if (current === request.current) setData(previous => previous ? { ...next, notifications: [...previous.notifications, ...next.notifications.filter(item => !previous.notifications.some(old => old.id === item.id && old.type === item.type))] } : next);
    } catch (reason) { if (current === request.current) setError(reason instanceof Error ? reason.message : 'More notifications are temporarily unavailable.'); }
    finally { if (current === request.current) setBusy(false); }
  }

  async function markAllRead() {
    if (busy || !data?.unreadCount) return;
    setBusy(true); setError('');
    try { await sendWorkflow('workflow/markStudentNotificationsRead', { orgId }); if (request.current) setGeneration(value => value + 1); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not mark notifications as read.'); }
    finally { setBusy(false); }
  }

  return <section aria-label="Student notifications" className="grid gap-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-display text-xl font-bold">Notifications</h3><p className="text-sm text-muted">Released quiz and lab grades, approved lab grade corrections, and platform support responses in this organisation.</p></div><div className="flex items-center gap-2"><span aria-live="polite" className="text-sm text-muted">{data ? `${data.unreadCount} unread` : 'Loading unread count…'}</span><button type="button" className="secondary" disabled={busy || !data?.unreadCount} onClick={() => void markAllRead()}>Mark all read</button></div></div>
    {!data && !error && <p role="status">Loading notifications…</p>}
    {error && <div role="alert" className="rounded-[10px] border border-line bg-bg p-4"><p>{error}</p><button className="secondary mt-2" type="button" onClick={() => { setError(''); setGeneration(value => value + 1); }}>Try again</button></div>}
    {data && !data.notifications.length && <p>No notifications yet.</p>}
    {data && data.notifications.length > 0 && <ul className="grid gap-3">{data.notifications.map(item => <li key={`${item.type}:${item.id}`} className={`rounded-[10px] border border-line p-4 ${item.read ? 'bg-surface' : 'bg-bg'}`}>
      <p className="font-semibold">{label(item)}</p><p className="mt-1">{subject(item)}</p>{item.type !== 'support_response' && <p className="text-sm text-muted">{item.courseTitle}</p>}<p className="mt-2 text-xs text-muted"><Time value={item.occurredAt} /> · {item.read ? 'Read' : 'Unread'}</p>
      <button type="button" className="secondary mt-3" onClick={() => onOpenDestination(destination(item))}>
        {actionLabel(item)}
      </button>
    </li>)}</ul>}
    {data?.nextAfter && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void loadMore()}>{busy ? 'Loading…' : 'Load more notifications'}</button>}
  </section>;
}
