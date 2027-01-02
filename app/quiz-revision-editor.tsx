'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sendWorkflow, WorkflowHttpError } from './workflow-http';

type Content = { title: string; prompt: string; options: string[]; correct: number };
type State = { published: Content; version: number; publishedQuizId: string; draftVersion: number; draft: Content | null };
type AttemptPolicy = { maxAttempts: number | null };
type History = { versions: { version: number; quizId: string; title: string; publishedAt: string | null }[]; nextBeforeVersion: number | null };
type Save = { expectedVersion: number; content: Content };
type Publish = { expectedVersion: number; requestId: string };

export function QuizRevisionEditor({ orgId, quizId, onUnsavedChange }: { orgId: string; quizId: string; onUnsavedChange: (dirty: boolean) => void }) {
  const [state, setState] = useState<State | null>(null);
  const [attemptPolicy, setAttemptPolicy] = useState<AttemptPolicy | null>(null);
  const [attemptPolicyDraft, setAttemptPolicyDraft] = useState<number | null>(null);
  const [pendingAttemptPolicy, setPendingAttemptPolicy] = useState<number | null | undefined>(undefined);
  const [form, setForm] = useState<Content | null>(null);
  const [pendingSave, setPendingSave] = useState<Save | null>(null);
  const [pendingPublish, setPendingPublish] = useState<Publish | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [inspection,setInspection]=useState<{quizId:string;version:number;content:Content}|null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const inFlight = useRef(false);
  const baseline = state?.draft ?? state?.published;
  const edited = !!form && JSON.stringify(form) !== JSON.stringify(baseline);
  const policyEdited = !!attemptPolicy && attemptPolicyDraft !== attemptPolicy.maxAttempts;
  const dirty = edited || !!pendingSave || !!pendingPublish || policyEdited || pendingAttemptPolicy !== undefined;
  const locked = busy || !!pendingSave || !!pendingPublish;
  useEffect(() => { onUnsavedChange(dirty); }, [dirty, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange(false), [onUnsavedChange]);
  const call = <T,>(action: string, fields: object = {}) => {
    const payload = action === 'quizAttemptPolicyState' || action === 'saveQuizAttemptPolicy'
      ? { orgId, ...fields }
      : { orgId, quizId, ...fields };
    return sendWorkflow<{ result: T }>(`workflow/${action}`, payload).then(value => value.result);
  };
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage('');
    try { await action(); } catch (error) {
      if (error instanceof WorkflowHttpError && (error.status === 401 || error.status === 403)) {
        setState(null); setForm(null); setHistory(null); setPendingSave(null); setPendingPublish(null);
        setAttemptPolicy(null); setAttemptPolicyDraft(null); setPendingAttemptPolicy(undefined);
        setInspection(null);
      }
      setMessage(error instanceof Error ? error.message : 'Quiz revisions are temporarily unavailable.');
    } finally { inFlight.current = false; setBusy(false); }
  }
  async function load() {
    const [value, policy] = await Promise.all([
      call<State>('quizRevisionState'),
      call<AttemptPolicy>('quizAttemptPolicyState', { rootQuizId: quizId }),
    ]);
    setState(value); setForm(value.draft ?? value.published); setHistory(null); setInspection(null);
    setAttemptPolicy(policy); setAttemptPolicyDraft(policy.maxAttempts); setPendingAttemptPolicy(undefined);
  }
  function reload() {
    if (dirty && !window.confirm('Reload replaces unsaved inputs and clears unconfirmed requests. Check edition history before publishing again. Continue?')) return;
    void run(async () => { await load(); setPendingSave(null); setPendingPublish(null); setMessage('Latest edition and shared draft loaded.'); });
  }
  function inspect(version:number) {
    if(inFlight.current) return;
    setInspection(null);
    void run(async()=>{
      const value=await call<{quizId:string;version:number;content:Content}|null>('quizRevisionEdition',{version});
      setInspection(value);
      if(!value) setMessage('That edition is unavailable. Reload edition history.');
    });
  }
  async function save(request: Save) {
    try {
      const version = await call<number>('saveQuizRevisionDraft', { expectedVersion: request.expectedVersion, title: request.content.title, prompt: request.content.prompt, options: request.content.options, correctIndex: request.content.correct });
      setState(current => current ? { ...current, draftVersion: version, draft: request.content } : current);
      setForm(request.content); setPendingSave(null); setMessage('Quiz draft saved. Published editions are unchanged.');
    } catch (error) {
      if (error instanceof WorkflowHttpError) setPendingSave(null);
      throw error;
    }
  }
  async function savePolicy(maxAttempts: number | null) {
    try {
      const value = await call<AttemptPolicy>('saveQuizAttemptPolicy', { rootQuizId: quizId, maxAttempts });
      setAttemptPolicy(value); setAttemptPolicyDraft(value.maxAttempts); setPendingAttemptPolicy(undefined);
      setMessage(value.maxAttempts === null
        ? 'Family-wide limit removed. Each edition keeps its existing one-attempt rule.'
        : `Family-wide limit saved: ${value.maxAttempts} attempts across all editions.`);
    } catch (error) {
      if (error instanceof WorkflowHttpError) setPendingAttemptPolicy(undefined);
      throw error;
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state || !form || locked || inFlight.current) return;
    const content = { ...form, title: form.title.trim(), prompt: form.prompt.trim(), options: form.options.map(option => option.trim()) };
    if (new Set(content.options).size !== content.options.length || content.correct < 0) { setMessage('Choose distinct options and the correct answer.'); return; }
    const request = { expectedVersion: state.draftVersion, content };
    setPendingSave(request); void run(() => save(request));
  }
  function publish() {
    if (inFlight.current || !state || edited || pendingSave || policyEdited || pendingAttemptPolicy !== undefined) return;
    const request = pendingPublish ?? { expectedVersion: state.draftVersion, requestId: crypto.randomUUID() };
    if (!pendingPublish && !window.confirm('Publish a separate quiz edition with a new attempt? Existing editions and attempts stay available.')) return;
    setPendingPublish(request);
    void run(async () => {
      try {
        const result = await call<{ quizId: string; version: number }>('publishQuizRevision', request);
        await load(); setPendingPublish(null);
        setMessage(`Edition ${result.version} published. Quiz ID: ${result.quizId}.`);
      } catch (error) {
        if (error instanceof WorkflowHttpError) setPendingPublish(null);
        throw error;
      }
    });
  }

  return <section aria-label="Quiz revision editor" aria-busy={busy} className="grid gap-3 rounded-lg border border-line p-4">
    <h4 className="font-semibold">Quiz editions</h4>
    <p className="text-sm text-muted">Drafts are shared with assigned authors. Publishing creates a separate quiz and attempt; existing editions remain available.</p>
    <button type="button" className="secondary justify-self-start" disabled={busy} onClick={reload}>{state ? 'Reload quiz revision' : 'Load quiz revision'}</button>
    {state && form && <>
      <p>Latest edition {state.version} · shared draft revision {state.draftVersion}{state.draft ? ' (saved)' : ' (no saved changes)'}</p>
      {attemptPolicy && <form className="grid gap-2 rounded border border-line p-3" onSubmit={event => {
        event.preventDefault();
        if (pendingAttemptPolicy !== undefined || !policyEdited || busy || inFlight.current) return;
        const request = attemptPolicyDraft;
        setPendingAttemptPolicy(request);
        void run(() => savePolicy(request));
      }}>
        <label>Attempts across all quiz editions<select aria-label="Attempts across all quiz editions" value={attemptPolicyDraft === null ? 'per-edition' : String(attemptPolicyDraft)} disabled={locked || pendingAttemptPolicy !== undefined}
          onChange={event => setAttemptPolicyDraft(event.target.value === 'per-edition' ? null : Number(event.target.value))}>
          <option value="per-edition">One attempt per edition</option>
          {Array.from({ length: 20 }, (_, index) => index + 1).map(count => <option key={count} value={count}>{count} total attempts</option>)}
        </select></label>
        <p className="text-sm text-muted">A family limit counts starts across every published edition. Existing attempts stay in history; raising a limit never removes them.</p>
        {pendingAttemptPolicy !== undefined
          ? <button type="button" className="justify-self-start" disabled={busy} onClick={() => void run(() => savePolicy(pendingAttemptPolicy))}>Retry same attempt policy</button>
          : <button type="submit" className="justify-self-start" disabled={locked || !policyEdited}>Save attempt policy</button>}
      </form>}
      <form className="grid gap-3" onSubmit={submit}>
        <label>Revision quiz title<input required maxLength={120} value={form.title} readOnly={locked} onChange={event => setForm({ ...form, title: event.target.value })} /></label>
        <label>Revision question<textarea aria-label="Revision question" required maxLength={500} value={form.prompt} readOnly={locked} onChange={event => setForm({ ...form, prompt: event.target.value })} /></label>
        {form.options.map((option, index) => <label key={index}>Revision option {String.fromCharCode(65 + index)}<input required maxLength={120} value={option} readOnly={locked} onChange={event => setForm({ ...form, options: form.options.map((old, i) => i === index ? event.target.value : old) })} /></label>)}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="secondary" disabled={locked || form.options.length >= 4} onClick={() => setForm({ ...form, options: [...form.options, ''] })}>Add revision option</button>
          <button type="button" className="secondary" disabled={locked || form.options.length <= 2} onClick={() => setForm({ ...form, options: form.options.slice(0, -1), correct: form.correct >= form.options.length - 1 ? -1 : form.correct })}>Remove last revision option</button>
        </div>
        <label>Revision correct option<select aria-label="Revision correct option" required value={form.correct < 0 ? '' : form.correct} disabled={locked} onChange={event => setForm({ ...form, correct: Number(event.target.value) })}>
          <option value="" disabled>Choose an answer</option>{form.options.map((_, index) => <option key={index} value={index}>{String.fromCharCode(65 + index)}</option>)}
        </select></label>
        {pendingSave ? <button type="button" disabled={busy} className="justify-self-start" onClick={() => void run(() => save(pendingSave))}>Retry same quiz draft</button> : <button type="submit" disabled={locked || !edited} className="justify-self-start">Save quiz draft</button>}
      </form>
      <button type="button" disabled={busy || !!pendingSave || edited || policyEdited || pendingAttemptPolicy !== undefined || (!state.draft && !pendingPublish)} className="justify-self-start" onClick={publish}>{pendingPublish ? 'Retry same quiz publish' : 'Publish new quiz edition'}</button>
      <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void run(async () => setHistory(await call<History>('quizRevisionHistory', { beforeVersion: null })))}>Load quiz edition history</button>
      {history && <><ol className="grid gap-2">{history.versions.map(version => <li key={version.version} className="break-words">Edition {version.version}: {version.title}<code className="block break-all">{version.quizId}</code>
        <button type="button" className="secondary mt-2" disabled={busy} onClick={()=>inspect(version.version)}>Inspect quiz edition {version.version}</button></li>)}</ol>
        {history.nextBeforeVersion && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void run(async () => {
          const page = await call<History>('quizRevisionHistory', { beforeVersion: history.nextBeforeVersion });
          setHistory(current => current ? { versions: [...current.versions, ...page.versions], nextBeforeVersion: page.nextBeforeVersion } : page);
        })}>Load older quiz editions</button>}</>}
      {inspection && <section aria-label="Quiz edition preview" className="grid min-w-0 gap-2 rounded border border-line p-3">
        <h5 className="font-semibold">Published quiz edition {inspection.version}</h5>
        <p className="text-sm text-muted">Read-only published content. Your current draft is unchanged. Correct answers are shown to assigned authors.</p>
        <p className="break-words font-semibold">{inspection.content.title}</p><p className="whitespace-pre-wrap break-words">{inspection.content.prompt}</p>
        <ol>{inspection.content.options.map((option,index)=><li key={index} className="break-words">{String.fromCharCode(65+index)}. {option}{index===inspection.content.correct?' (correct answer)':''}</li>)}</ol>
        <button type="button" className="secondary justify-self-start" disabled={busy} onClick={()=>setInspection(null)}>Close quiz preview</button>
      </section>}
    </>}
    <p role="status" className="break-words text-sm" aria-live="polite">{busy ? 'Working…' : message}</p>
  </section>;
}
