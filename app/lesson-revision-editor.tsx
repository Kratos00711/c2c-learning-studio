'use client';

import { useEffect, useRef, useState } from 'react';
import { sendWorkflow } from './workflow-http';

type State = { publishedVersion: number; publishedTitle: string; publishedContent: string;
  draftVersion: number; draftBaseVersion: number | null; draftTitle: string | null; draftContent: string | null };
type Draft = { draftVersion: number; baseVersion: number; title: string; content: string };
type PendingPublish = { baseVersion: number; draftVersion: number; requestId: string };
type PublishedVersion = { version: number; title: string; content: string; publishedAt: string };
type HistoryPage = { versions: PublishedVersion[]; nextBeforeVersion: number | null };

export function LessonRevisionEditor({ orgId, lessonId, onUnsavedChange }: {
  orgId: string; lessonId: string; onUnsavedChange: (dirty: boolean) => void;
}) {
  const [state, setState] = useState<State | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [pending, setPending] = useState<PendingPublish | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [history, setHistory] = useState<HistoryPage | null>(null);
  const inFlight = useRef(false);
  const savedTitle = state?.draftTitle ?? state?.publishedTitle ?? '';
  const savedContent = state?.draftContent ?? state?.publishedContent ?? '';
  const dirty = !!state && (title !== savedTitle || content !== savedContent || !!pending);
  useEffect(() => { onUnsavedChange(dirty); }, [dirty, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange(false), [onUnsavedChange]);
  const call = <T,>(action: string, body: object) => sendWorkflow<{ result: T }>(`workflow/${action}`, { orgId, lessonId, ...body }).then(value => value.result);

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage('');
    try { await action(); } catch (error) { setMessage(error instanceof Error ? error.message : 'Request failed.'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function load() {
    const result = await call<State>('lessonRevisionState', {});
    setHistory(null);
    setState(result); setTitle(result.draftTitle ?? result.publishedTitle); setContent(result.draftContent ?? result.publishedContent);
  }
  function reload() {
    if (dirty && !window.confirm('Reloading replaces unsaved changes and clears any unconfirmed publish request. Continue?')) return;
    void run(async () => { await load(); setPending(null); setMessage('Latest published version and shared draft loaded.'); });
  }
  function save() {
    if (!state || pending) return;
    void run(async () => {
      const saved = await call<Draft>('saveLessonRevisionDraft', { baseVersion: state.publishedVersion, draftVersion: state.draftVersion, title, content });
      setState({ ...state, draftVersion: saved.draftVersion, draftBaseVersion: saved.baseVersion, draftTitle: saved.title, draftContent: saved.content });
      setTitle(saved.title); setContent(saved.content); setMessage('Shared draft saved. Students cannot see it until published.');
    });
  }
  function publish() {
    if (inFlight.current || !state || (!pending && (dirty || !state.draftTitle || !state.draftContent))) return;
    const request = pending ?? { baseVersion: state.publishedVersion, draftVersion: state.draftVersion, requestId: crypto.randomUUID() };
    if (!pending && !window.confirm('Publish this saved draft as a new lesson version? Students will see the new version and its progress starts unmarked.')) return;
    setPending(request);
    void run(async () => {
      const published = await call<number>('publishLessonRevision', request);
      await load(); setPending(null); setMessage(`Published version ${published}.`);
    });
  }
  function loadHistory(beforeVersion: number | null) {
    void run(async () => {
      try {
        const result = await call<HistoryPage>('lessonRevisionHistoryPage', { beforeVersion });
        setHistory(current => ({
          versions: beforeVersion !== null && current ? [...current.versions, ...result.versions] : result.versions,
          nextBeforeVersion: result.nextBeforeVersion,
        }));
        setMessage(result.versions.length ? `${result.versions.length} published versions loaded.` : 'No more published versions.');
      } catch (error) {
        if (error instanceof Error && ['Sign in again to continue.', 'You do not have permission for this action.', 'Sign in with your authenticator code.'].includes(error.message)) setHistory(null);
        throw error;
      }
    });
  }
  return <div data-testid="lesson-revision-editor" className="grid gap-3 rounded-md border border-line p-4">
    <h5 className="font-semibold">Lesson revisions</h5>
    <button type="button" className="secondary justify-self-start" disabled={busy} onClick={reload}>{state ? 'Reload published version and draft' : 'Open revision editor'}</button>
    {state && <>
      <p className="text-sm">Current published version {state.publishedVersion}. Drafts are shared with assigned authors and hidden from students.</p>
      <p className="text-sm">Published title: {state.publishedTitle}</p>
      <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => loadHistory(null)}>Load published history</button>
      {history && <section aria-label="Published lesson history" className="grid gap-2">
        <p className="text-xs">{history.versions.length} published versions shown</p>
        {history.versions.map(item => <details key={item.version} className="rounded-md border border-line p-3">
          <summary className="cursor-pointer font-semibold">Version {item.version} — {item.title}</summary>
          <p className="mt-2 text-xs">Published <time dateTime={item.publishedAt}>{new Date(item.publishedAt).toLocaleString()}</time></p>
          <p className="mt-2 whitespace-pre-wrap break-words">{item.content}</p>
        </details>)}
        {history.nextBeforeVersion === null ? <p className="text-sm">All published versions shown.</p> : (
          <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => loadHistory(history.nextBeforeVersion)}>Load older versions</button>
        )}
      </section>}
      <label>Draft title<input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} disabled={busy || !!pending} /></label>
      <label>Draft content<textarea className="rounded-md border border-line p-2" value={content} onChange={event => setContent(event.target.value)} maxLength={4000} disabled={busy || !!pending} /></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !!pending || !title.trim() || !content.trim()} onClick={save}>Save draft</button>
        <button type="button" disabled={busy || (!pending && (dirty || !state.draftTitle || !state.draftContent))} onClick={publish}>{pending ? 'Retry same publish request' : 'Publish saved draft'}</button>
      </div>
      {pending && <p className="text-sm">Publish result needs confirmation. Retry the same request or reload to inspect the published version.</p>}
    </>}
    <p role="status" className="text-sm">{message}</p>
  </div>;
}
