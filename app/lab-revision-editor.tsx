'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { sendWorkflow, WorkflowHttpError } from './workflow-http';

import { normalizeLabRevision, type LabRevisionContent as Content } from './lab-revision-content';
type State = { published: Content; version: number; publishedLabId: string; draftVersion: number; draft: Content | null };
type History = { versions: { version: number; labId: string; title: string; publishedAt: string | null }[]; nextBeforeVersion: number | null };
type Save = { expectedVersion: number; content: Content };
type Publish = { expectedVersion: number; requestId: string };

export function LabRevisionEditor({ orgId, labId, onUnsavedChange }: { orgId: string; labId: string; onUnsavedChange: (dirty: boolean) => void }) {
  const [state, setState] = useState<State | null>(null);
  const [form, setForm] = useState<Content | null>(null);
  const [pendingSave, setPendingSave] = useState<Save | null>(null);
  const [pendingPublish, setPendingPublish] = useState<Publish | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [inspection,setInspection]=useState<{labId:string;version:number;content:Content}|null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const inFlight = useRef(false);
  const baseline = state?.draft ?? state?.published;
  const edited = !!form && JSON.stringify(form) !== JSON.stringify(baseline);
  const dirty = edited || !!pendingSave || !!pendingPublish;
  const locked = busy || !!pendingSave || !!pendingPublish;
  useEffect(() => { onUnsavedChange(dirty); }, [dirty, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange(false), [onUnsavedChange]);
  const call = <T,>(action: string, fields: object = {}) => sendWorkflow<{ result: T }>(`workflow/${action}`, { orgId, labId, ...fields }).then(value => value.result);
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage('');
    try { await action(); } catch (error) {
      if (error instanceof WorkflowHttpError && (error.status === 401 || error.status === 403)) {
        setState(null); setForm(null); setHistory(null); setPendingSave(null); setPendingPublish(null);
        setInspection(null);
      }
      setMessage(error instanceof Error ? error.message : 'Lab revisions are temporarily unavailable.');
    } finally { inFlight.current = false; setBusy(false); }
  }
  async function load() {
    const value = await call<State>('labRevisionState');
    setState(value); setForm(value.draft ?? value.published); setHistory(null); setInspection(null);
  }
  function reload() {
    if (dirty && !window.confirm('Reload replaces unsaved inputs and clears unconfirmed requests. Check edition history before publishing again. Continue?')) return;
    void run(async () => { await load(); setPendingSave(null); setPendingPublish(null); setMessage('Latest edition and shared draft loaded.'); });
  }
  function inspect(version:number) {
    if(inFlight.current) return;
    setInspection(null);
    void run(async()=>{
      const value=await call<{labId:string;version:number;content:Content}|null>('labRevisionEdition',{version});
      setInspection(value);
      if(!value) setMessage('That edition is unavailable. Reload edition history.');
    });
  }
  async function save(request: Save) {
    try {
      const version = await call<number>('saveLabRevisionDraft', { expectedVersion: request.expectedVersion, content: request.content });
      setState(current => current ? { ...current, draftVersion: version, draft: request.content } : current);
      setForm(request.content); setPendingSave(null); setMessage('Lab draft saved. Published editions are unchanged.');
    } catch (error) {
      if (error instanceof WorkflowHttpError) setPendingSave(null);
      throw error;
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!state || !form || locked || inFlight.current) return;
    const rubricPoints=form.rubric.reduce((sum,item)=>sum+item.maxPoints,0);
    if(form.rubric.length&&rubricPoints!==100){setMessage(`Rubric maximums total ${rubricPoints}; set them to exactly 100 points.`);return;}
    const content = normalizeLabRevision(form);
    if (!content) { setMessage('Check the lab fields, Unicode text and UTF-8 byte limits.'); return; }
    const request = { expectedVersion: state.draftVersion, content };
    setPendingSave(request); void run(() => save(request));
  }
  function publish() {
    if (inFlight.current || !state || edited || pendingSave) return;
    const request = pendingPublish ?? { expectedVersion: state.draftVersion, requestId: crypto.randomUUID() };
    if (!pendingPublish && !window.confirm('Publish a separate lab edition with a new submission? Existing editions, submitted work and grades stay available.')) return;
    setPendingPublish(request);
    void run(async () => {
      try {
        const result = await call<{ labId: string; version: number }>('publishLabRevision', request);
        await load(); setPendingPublish(null);
        setMessage(`Edition ${result.version} published. Lab ID: ${result.labId}.`);
      } catch (error) {
        if (error instanceof WorkflowHttpError) setPendingPublish(null);
        throw error;
      }
    });
  }

  return <section aria-label="Lab revision editor" aria-busy={busy} className="grid gap-3 rounded-lg border border-line p-4">
    <h4 className="font-semibold">Lab editions</h4>
    <p className="text-sm text-muted">Drafts and private cases are shared with assigned authors. Publishing creates a separate lab and submission; existing editions, reviews and grades remain available. Code execution stays disabled.</p>
    <button type="button" className="secondary justify-self-start" disabled={busy} onClick={reload}>{state ? 'Reload lab revision' : 'Load lab revision'}</button>
    {state && form && <>
      <p>Latest edition {state.version} · shared draft revision {state.draftVersion}{state.draft ? ' (saved)' : ' (no saved changes)'}</p>
      <form className="grid gap-3" onSubmit={submit}>
        <label>Revision lab title<input required maxLength={120} value={form.title} readOnly={locked} onChange={event => setForm({ ...form, title: event.target.value })} /></label>
        <label>Revision instructions<textarea aria-label="Revision instructions" required maxLength={2000} value={form.instructions} readOnly={locked} onChange={event=>setForm({...form,instructions:event.target.value})} /></label>
        <label>Revision language<select aria-label="Revision language" value={form.language} disabled={locked} onChange={event=>setForm({...form,language:event.target.value as Content['language']})}>
          <option value="text">Plain text</option><option value="javascript">JavaScript</option><option value="python">Python</option><option value="sql">SQL</option>
        </select></label>
        <label>Revision starter code<textarea aria-label="Revision starter code" className="font-mono" maxLength={65536} value={form.starterCode} readOnly={locked} onChange={event=>setForm({...form,starterCode:event.target.value})} /></label>
        <p className="text-sm text-muted">Starter: {new TextEncoder().encode(form.starterCode).length}/65,536 UTF-8 bytes. Up to 20 cases; input/output each 4,096 bytes, combined 32,768 bytes. Cases are stored, not executed.</p>
        {form.cases.map((item,index)=><fieldset key={index} className="grid gap-2 rounded border border-line p-3" disabled={locked}>
          <legend>Revision case {index+1}</legend>
          <label>Case label<input aria-label={`Revision case ${index+1} label`} required maxLength={120} value={item.label} onChange={event=>setForm({...form,cases:form.cases.map((old,i)=>i===index?{...old,label:event.target.value}:old)})} /></label>
          <label>Input<textarea aria-label={`Revision case ${index+1} input`} className="font-mono" maxLength={4096} value={item.input} onChange={event=>setForm({...form,cases:form.cases.map((old,i)=>i===index?{...old,input:event.target.value}:old)})} /></label>
          <label>Expected output<textarea aria-label={`Revision case ${index+1} expected output`} className="font-mono" maxLength={4096} value={item.expected} onChange={event=>setForm({...form,cases:form.cases.map((old,i)=>i===index?{...old,expected:event.target.value}:old)})} /></label>
          <label>Visibility<select aria-label={`Revision case ${index+1} visibility`} value={item.visibility} onChange={event=>setForm({...form,cases:form.cases.map((old,i)=>i===index?{...old,visibility:event.target.value as 'sample'|'private'}:old)})}><option value="sample">Sample</option><option value="private">Private</option></select></label>
          <button type="button" className="secondary justify-self-start" onClick={()=>setForm({...form,cases:form.cases.filter((_,i)=>i!==index)})}>Remove revision case {index+1}</button>
        </fieldset>)}
        <button type="button" className="secondary justify-self-start" disabled={locked||form.cases.length>=20} onClick={()=>setForm({...form,cases:[...form.cases,{label:'',input:'',expected:'',visibility:'sample'}]})}>Add revision case</button>
        <fieldset className="grid gap-3 rounded border border-line p-3" disabled={locked}>
          <legend>Structured review rubric</legend>
          <p className="text-sm text-muted">Optional. Add up to 10 criteria. Their maximum points must total exactly 100. Published editions keep their rubric; changing it requires another lab edition.</p>
          {form.rubric.map((item,index)=><fieldset key={item.id} className="grid gap-2 rounded border border-line p-3" disabled={locked}>
            <legend>Criterion {index+1}</legend>
            <label>Criterion name<input aria-label={`Criterion ${index+1} name`} required maxLength={80} value={item.label} onChange={event=>setForm({...form,rubric:form.rubric.map(old=>old.id===item.id?{...old,label:event.target.value}:old)})}/></label>
            <label>What the reviewer checks<textarea aria-label={`Criterion ${index+1} description`} maxLength={500} value={item.description} onChange={event=>setForm({...form,rubric:form.rubric.map(old=>old.id===item.id?{...old,description:event.target.value}:old)})}/></label>
            <label>Maximum points<input aria-label={`Criterion ${index+1} maximum points`} type="number" min={1} max={100} step={1} required value={item.maxPoints} onChange={event=>setForm({...form,rubric:form.rubric.map(old=>old.id===item.id?{...old,maxPoints:Number(event.target.value)}:old)})}/></label>
            <button type="button" className="secondary justify-self-start" onClick={()=>setForm({...form,rubric:form.rubric.filter(old=>old.id!==item.id)})}>Remove criterion {index+1}</button>
          </fieldset>)}
          <p role="status" className="text-sm text-muted">{form.rubric.length ? `${form.rubric.reduce((sum,item)=>sum+item.maxPoints,0)} / 100 maximum points` : 'No rubric; reviewers use the existing score and feedback fields.'}</p>
          <button type="button" className="secondary justify-self-start" disabled={locked||form.rubric.length>=10} onClick={()=>setForm({...form,rubric:[...form.rubric,{id:crypto.randomUUID(),label:'',description:'',maxPoints:Math.max(1,100-form.rubric.reduce((sum,item)=>sum+item.maxPoints,0))}]})}>Add rubric criterion</button>
        </fieldset>
        {pendingSave ? <button type="button" disabled={busy} className="justify-self-start" onClick={() => void run(() => save(pendingSave))}>Retry same lab draft</button> : <button type="submit" disabled={locked || !edited} className="justify-self-start">Save lab draft</button>}
      </form>
      <button type="button" disabled={busy || !!pendingSave || edited || (!state.draft && !pendingPublish)} className="justify-self-start" onClick={publish}>{pendingPublish ? 'Retry same lab publish' : 'Publish new lab edition'}</button>
      <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void run(async () => setHistory(await call<History>('labRevisionHistory', { beforeVersion: null })))}>Load lab edition history</button>
      {history && <><ol className="grid gap-2">{history.versions.map(version => <li key={version.version} className="break-words">Edition {version.version}: {version.title}<code className="block break-all">{version.labId}</code>
        <button type="button" className="secondary mt-2" disabled={busy} onClick={()=>inspect(version.version)}>Inspect lab edition {version.version}</button></li>)}</ol>
        {history.nextBeforeVersion && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void run(async () => {
          const page = await call<History>('labRevisionHistory', { beforeVersion: history.nextBeforeVersion });
          setHistory(current => current ? { versions: [...current.versions, ...page.versions], nextBeforeVersion: page.nextBeforeVersion } : page);
        })}>Load older lab editions</button>}</>}
      {inspection && <section aria-label="Lab edition preview" className="grid min-w-0 gap-2 rounded border border-line p-3">
        <h5 className="font-semibold">Published lab edition {inspection.version}</h5>
        <p className="text-sm text-muted">Read-only published content. Your current draft is unchanged. Private cases are shown to assigned authors; source is not executed.</p>
        <p className="break-words font-semibold">{inspection.content.title}</p><p className="whitespace-pre-wrap break-words">{inspection.content.instructions}</p>
        <p>Language: {inspection.content.language}</p><pre tabIndex={0} className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded border border-line p-2"><code>{inspection.content.starterCode}</code></pre>
        {inspection.content.cases.length ? inspection.content.cases.map((item,index)=><div key={index} className="grid min-w-0 gap-2 border-t border-line pt-2">
          <h6 className="break-words font-semibold">Case {index+1}: {item.label} · {item.visibility}</h6>
          <p>Input</p><pre tabIndex={0} className="max-h-48 overflow-auto whitespace-pre-wrap break-words">{item.input}</pre>
          <p>Expected output</p><pre tabIndex={0} className="max-h-48 overflow-auto whitespace-pre-wrap break-words">{item.expected}</pre>
        </div>):<p>No published test cases.</p>}
        {inspection.content.rubric.length>0&&<section aria-label="Published review rubric" className="grid gap-2 border-t border-line pt-3"><h6 className="font-semibold">Published review rubric · 100 points</h6>{inspection.content.rubric.map(item=><div key={item.id} className="rounded border border-line p-2"><p className="font-semibold">{item.label} · {item.maxPoints} points</p><p className="whitespace-pre-wrap text-sm">{item.description}</p></div>)}</section>}
        <button type="button" className="secondary justify-self-start" disabled={busy} onClick={()=>setInspection(null)}>Close lab preview</button>
      </section>}
    </>}
    <p role="status" className="break-words text-sm" aria-live="polite">{busy ? 'Working…' : message}</p>
  </section>;
}
