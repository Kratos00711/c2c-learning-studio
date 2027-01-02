'use client';

import { useEffect, useRef, useState } from 'react';
import { normalizeCompletionRules, type CompletionRules, type CompletionRequirement } from './completion-rules';
import { sendWorkflow, WorkflowHttpError } from './workflow-http';
import { StudentCompletionRecord } from './student-completion-record';

type Criterion = CompletionRequirement & { title: string; edition: number };
export type Policy = { version: number; publishedAt: string; quizzes: Criterion[]; labs: Criterion[] };
export type CompletionAssignment = { assignmentVersion: number; followsLatest: boolean; policyVersion: number | null; policy: Policy | null };
type History = { policies: Policy[]; nextBeforeVersion: number | null };
type Choice = { assessmentId: string; title: string; edition: number };
type QuizCatalogPage = { quizzes: { quizId: string; title: string; published: boolean; edition: number }[]; nextAfter: { title: string; quizId: string } | null };
type LabCatalogPage = { labs: { labId: string; title: string; edition: number }[]; nextAfter: { title: string; labId: string } | null };
const empty = (): CompletionRules => ({ quizzes: [], labs: [] });
const rulesOf = (policy: Policy | null): CompletionRules => policy ? {
  quizzes: policy.quizzes.map(({ assessmentId, minimumScore }) => ({ assessmentId, minimumScore })),
  labs: policy.labs.map(({ assessmentId, minimumScore }) => ({ assessmentId, minimumScore })),
} : empty();

export function PolicyDetails({ policy }: { policy: Policy }) {
  return <div className="grid gap-2 break-words">
    <p className="font-semibold">Completion rules version {policy.version}</p>
    <p className="text-xs text-muted">Published {new Date(policy.publishedAt).toLocaleString()}</p>
    {(['quizzes', 'labs'] as const).map(kind => <div key={kind}><h5 className="font-semibold">Required {kind}</h5>
      {policy[kind].length ? <ul className="list-inside list-disc">{policy[kind].map(item => <li key={item.assessmentId}>
        {item.title} · edition {item.edition} · minimum {item.minimumScore}%<span className="block font-mono text-xs text-muted">{item.assessmentId}</span>
      </li>)}</ul> : <p className="text-sm text-muted">None required.</p>}
    </div>)}
  </div>;
}

export function CompletionPolicyEditor({ orgId, courses, onUnsavedChange }: {
  orgId: string; courses: { courseId: string; title: string }[]; onUnsavedChange: (dirty: boolean) => void;
}) {
  const [courseId, setCourseId] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [form, setForm] = useState<CompletionRules>(empty);
  const [choices, setChoices] = useState<{ quizzes: Choice[]; labs: Choice[] }>({ quizzes: [], labs: [] });
  const [quizAfter, setQuizAfter] = useState<QuizCatalogPage['nextAfter']>(null);
  const [labAfter, setLabAfter] = useState<LabCatalogPage['nextAfter']>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [pending, setPending] = useState<{ expectedVersion: number; requestId: string; rules: CompletionRules } | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const inFlight = useRef(false);
  const dirty = !!pending || JSON.stringify(form) !== JSON.stringify(rulesOf(policy));
  const locked = busy || !!pending;
  useEffect(() => { onUnsavedChange(dirty); }, [dirty, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange(false), [onUnsavedChange]);
  const call = <T,>(action: string, fields: object = {}) => sendWorkflow<{ result: T }>(`workflow/${action}`, { orgId, courseId, ...fields }).then(value => value.result);
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage('');
    try { await action(); } catch (error) {
      if (error instanceof WorkflowHttpError && [401, 403].includes(error.status)) {
        setLoaded(false); setPolicy(null); setForm(empty()); setChoices({ quizzes: [], labs: [] }); setQuizAfter(null); setLabAfter(null); setPending(null); setHistory(null);
      }
      setMessage(error instanceof Error ? error.message : 'Completion rules are temporarily unavailable.');
    } finally { inFlight.current = false; setBusy(false); }
  }
  function load() {
    if (!courseId || inFlight.current) return;
    if (dirty && !window.confirm('Reload discards local criteria and clears unconfirmed requests. Check published history before publishing again. Continue?')) return;
    void run(async () => {
      const [latest, quizzes, labs] = await Promise.all([
        call<Policy | null>('completionPolicy'),
        call<QuizCatalogPage>('studioQuizCatalogPage', { after: null }),
        call<LabCatalogPage>('studioLabCatalogPage', { after: null }),
      ]);
      setPolicy(latest); setForm(rulesOf(latest)); setPending(null); setHistory(null); setLoaded(true);
      setChoices({ quizzes: quizzes.quizzes.filter(item => item.published).map(item => ({ assessmentId: item.quizId, title: item.title, edition: item.edition ?? 1 })),
        labs: labs.labs.map(item => ({ assessmentId: item.labId, title: item.title, edition: item.edition ?? 1 })) });
      setQuizAfter(quizzes.nextAfter); setLabAfter(labs.nextAfter);
    });
  }
  function moreQuizzes() {
    if (!courseId || !quizAfter) return;
    void run(async () => {
      const page = await call<QuizCatalogPage>('studioQuizCatalogPage', { after: quizAfter });
      setChoices(current => ({ ...current, quizzes: [...current.quizzes, ...page.quizzes.filter(item => item.published)
        .map(item => ({ assessmentId: item.quizId, title: item.title, edition: item.edition ?? 1 }))] }));
      setQuizAfter(page.nextAfter);
    });
  }
  function moreLabs() {
    if (!courseId || !labAfter) return;
    void run(async () => {
      const page = await call<LabCatalogPage>('studioLabCatalogPage', { after: labAfter });
      setChoices(current => ({ ...current, labs: [...current.labs, ...page.labs
        .map(item => ({ assessmentId: item.labId, title: item.title, edition: item.edition ?? 1 }))] }));
      setLabAfter(page.nextAfter);
    });
  }
  function publish() {
    if (inFlight.current || !loaded) return;
    const rules = normalizeCompletionRules(form);
    if (!rules) { setMessage('Select 1–100 assessments with whole-number minimum scores from 1 to 100.'); return; }
    if (!pending && !window.confirm('Publish immutable completion criteria for this course? New editions will not replace the selected assessment IDs automatically. This does not issue completion records.')) return;
    const request = pending ?? { expectedVersion: policy?.version ?? 0, requestId: crypto.randomUUID(), rules };
    setPending(request);
    void run(async () => {
      try {
        const result = await call<Policy>('publishCompletionPolicy', request);
        setPolicy(result); setForm(rulesOf(result)); setPending(null); setHistory(null);
        setMessage(`Completion rules version ${result.version} published. No completion record has been issued.`);
      } catch (error) {
        if (error instanceof WorkflowHttpError) setPending(null);
        throw error;
      }
    });
  }
  function historyPage(more: boolean) {
    void run(async () => {
      const page = await call<History>('completionPolicyHistory', { beforeVersion: more ? history?.nextBeforeVersion ?? null : null });
      setHistory(previous => ({ ...page, policies: more && previous ? [...previous.policies, ...page.policies] : page.policies }));
    });
  }
  return <section aria-label="Completion criteria editor" aria-busy={busy} className="grid gap-3 rounded-lg border border-line p-4">
    <h3 className="text-lg font-semibold">Course completion criteria</h3>
    <p className="text-sm text-muted">Select exact published quiz/lab editions and minimum percentages. Lessons stay self-marked. Criteria alone do not issue a private completion record or credential.</p>
    <label>Completion course<select aria-label="Completion course" value={courseId} disabled={busy || dirty} onChange={event => {
      setCourseId(event.target.value); setLoaded(false); setPolicy(null); setForm(empty()); setHistory(null); setChoices({ quizzes: [], labs: [] }); setQuizAfter(null); setLabAfter(null); setMessage('');
    }}><option value="">Choose a course</option>{courses.map(item => <option key={item.courseId} value={item.courseId}>{item.title}</option>)}</select></label>
    <button type="button" className="secondary justify-self-start" disabled={busy || !courseId} onClick={load}>{loaded ? 'Reload completion criteria' : 'Load completion criteria'}</button>
    {loaded && <>
      {policy ? <PolicyDetails policy={policy} /> : <p>No completion criteria have been published.</p>}
      <form className="grid gap-3" onSubmit={event => { event.preventDefault(); publish(); }}>
        {(['quizzes', 'labs'] as const).map(kind => {
          // Preserve selected older IDs even when they are beyond the currently loaded pages.
          const available = [...choices[kind], ...(policy?.[kind].filter(item => !choices[kind].some(choice => choice.assessmentId === item.assessmentId)) ?? [])];
          return <fieldset key={kind} disabled={locked} className="grid gap-2"><legend className="font-semibold">Choose required {kind}</legend>
            {available.length ? available.map(item => {
              const selected = form[kind].find(row => row.assessmentId === item.assessmentId);
              return <div key={item.assessmentId} className="grid gap-2 rounded border border-line p-3">
                <label className="flex items-start gap-2"><input type="checkbox" className="w-auto" aria-label={`Require ${kind === 'quizzes' ? 'quiz' : 'lab'} ${item.title} edition ${item.edition}`} checked={!!selected} onChange={event => setForm(current => ({ ...current,
                  [kind]: event.target.checked ? [...current[kind], { assessmentId: item.assessmentId, minimumScore: kind === 'quizzes' ? 100 : 60 }].sort((a,b) => a.assessmentId.localeCompare(b.assessmentId, 'en')) : current[kind].filter(row => row.assessmentId !== item.assessmentId),
                }))} /><span className="min-w-0 break-words">{item.title} · edition {item.edition}<span className="block font-mono text-xs text-muted">{item.assessmentId}</span></span></label>
                {selected && <label>Minimum score (%)<input aria-label={`Minimum score for ${item.assessmentId}`} type="number" required min={1} max={100} step={1} value={selected.minimumScore} onChange={event => setForm(current => ({ ...current,
                  [kind]: current[kind].map(row => row.assessmentId === item.assessmentId ? { ...row, minimumScore: Number(event.target.value) } : row),
                }))} /></label>}
              </div>;
          }) : <p className="text-sm text-muted">No published {kind} loaded yet.</p>}
            {kind === 'quizzes' && quizAfter && <button type="button" className="secondary justify-self-start" disabled={locked} onClick={moreQuizzes}>Load more quizzes</button>}
            {kind === 'labs' && labAfter && <button type="button" className="secondary justify-self-start" disabled={locked} onClick={moreLabs}>Load more labs</button>}
            <p className="text-xs text-muted">{choices[kind].length} published {kind} loaded{(kind === 'quizzes' ? quizAfter : labAfter) ? ' · more available' : ''}.</p>
          </fieldset>;
        })}
        <p className="text-xs text-muted">Catalogs load 25 quizzes or labs at a time. Selections stay checked when you load another page, and previously published criteria stay visible. Current quizzes have one question: any positive minimum requires a correct answer. These inputs are local until publication.</p>
        {pending ? <button type="button" disabled={busy} onClick={publish}>Retry same criteria publication</button> : <button disabled={busy || !dirty} type="submit">Publish completion criteria</button>}
      </form>
      <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => historyPage(false)}>Load completion criteria history</button>
      {history && <div aria-label="Completion criteria history" className="grid gap-3">{history.policies.map(item => <section key={item.version} className="rounded border border-line p-3"><PolicyDetails policy={item} /></section>)}
        {!history.policies.length && <p>No published versions.</p>}
        {history.nextBeforeVersion !== null && <button type="button" className="secondary" disabled={busy} onClick={() => historyPage(true)}>Load older completion criteria</button>}
      </div>}
    </>}
    <p role="status" className="text-sm text-muted">{message}</p>
  </section>;
}

export function StudentCompletionPolicy({ orgId, courseId, onUnsavedChange }: { orgId: string; courseId: string; onUnsavedChange?: (pending: boolean) => void }) {
  const [state, setState] = useState<CompletionAssignment | null>(null), [error, setError] = useState(''), [reload, setReload] = useState(0);
  const [pending, setPending] = useState(false);
  useEffect(() => { onUnsavedChange?.(pending); }, [pending, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(false), [onUnsavedChange]);
  useEffect(() => {
    let current = true; setState(null); setError('');
    void sendWorkflow<{ result: CompletionAssignment }>('workflow/studentCompletionAssignment', { orgId, courseId }).then(value => {
      if (current) setState(value.result);
    }).catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : 'Completion criteria are temporarily unavailable.'); });
    return () => { current = false; };
  }, [orgId, courseId, reload]);
  return <section aria-label="Course completion criteria" className="grid gap-2 rounded-lg border border-line p-4">
    <h4 className="font-semibold">Completion criteria</h4>
    <button type="button" className="secondary justify-self-start" disabled={pending} onClick={() => setReload(value => value + 1)}>Reload published completion criteria</button>
    {error ? <div role="alert"><p>{error}</p><button className="secondary mt-2" type="button" onClick={() => setReload(value => value + 1)}>Retry completion criteria</button></div> : !state ? <p role="status">Loading completion criteria…</p> : state.policy ? <>
      <p className="text-sm font-semibold">{state.followsLatest ? `Follows latest published completion criteria (version ${state.policy.version}).` : `Assigned completion criteria version ${state.policy.version}.`}</p>
      <PolicyDetails policy={state.policy} />
    </> : <p>{state.followsLatest ? 'Follows latest published completion criteria; none have been published for this course yet.' : 'No completion criteria are assigned to this enrollment.'}</p>}
    {state?.policy && <StudentCompletionRecord key={`${courseId}:${state.assignmentVersion}:${state.policy.version}`} orgId={orgId} courseId={courseId} policyVersion={state.policy.version} assignmentVersion={state.assignmentVersion} onPendingChange={setPending} />}
    <p className="text-sm text-muted">These criteria are selected for your active enrollment. Self-marking lessons does not award completion. An older private record keeps the criteria version from when it was issued.</p>
  </section>;
}
