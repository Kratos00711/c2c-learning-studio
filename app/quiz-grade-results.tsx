'use client';

import { useEffect, useRef, useState } from 'react';
import { sendWorkflow, WorkflowHttpError } from './workflow-http';

type Grade = { attemptId: string; quizId: string; title: string; edition: number; score: number; releasedAt: string | null };
type Review = Grade & { studentId: string; submittedAt: string };
type Page<T> = { nextAfter: string | null } & T;
const denied = (error: unknown) => error instanceof WorkflowHttpError && [401, 403].includes(error.status);
const call = <T,>(action: string, fields: object) => sendWorkflow<{ result: T }>(`workflow/${action}`, fields).then(value => value.result);

export function QuizGradeReview({ orgId, courses, onUnsavedChange }: { orgId: string; courses: { courseId: string; title: string }[]; onUnsavedChange: (dirty: boolean) => void }) {
  const [courseId, setCourseId] = useState('');
  const [page, setPage] = useState<Page<{ attempts: Review[] }> | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const inFlight = useRef(false);
  useEffect(() => { onUnsavedChange(!!pending); }, [pending, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange(false), [onUnsavedChange]);
  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setMessage('');
    try { await action(); } catch (error) {
      if (denied(error)) { setPage(null); setPending(null); }
      setMessage(error instanceof Error ? error.message : 'Quiz grades are temporarily unavailable.');
    } finally { inFlight.current = false; setBusy(false); }
  }
  function load(more: boolean) {
    if (!courseId || pending) return;
    void run(async () => {
      const result = await call<Page<{ attempts: Review[] }>>('quizGradeReviewPage', { orgId, courseId, after: more ? page?.nextAfter ?? null : null });
      setPage(previous => ({ ...result, attempts: more && previous ? [...previous.attempts, ...result.attempts.filter(item => !previous.attempts.some(old => old.attemptId === item.attemptId))] : result.attempts }));
    });
  }
  function release(attemptId: string) {
    if (inFlight.current || (pending && pending !== attemptId)) return;
    if (!pending && !window.confirm('Release this submitted quiz score to the student? The selected answer and answer key will remain private.')) return;
    setPending(attemptId);
    void run(async () => {
      try {
        const result = await call<{ attemptId: string; releasedAt: string }>('releaseQuizGrade', { orgId, attemptId });
        setPage(current => current ? { ...current, attempts: current.attempts.map(item => item.attemptId === result.attemptId ? { ...item, releasedAt: result.releasedAt } : item) } : null);
        setPending(null); setMessage('Quiz score released to the student.');
      } catch (error) { if (error instanceof WorkflowHttpError) setPending(null); throw error; }
    });
  }
  return <section aria-label="Quiz grade review" aria-busy={busy} className="grid gap-3 rounded-lg border border-line p-4">
    <h3 className="text-lg font-semibold">Release quiz grades</h3>
    <p className="text-sm text-muted">Only submitted scores are shown. You need current grading permission and cannot release your own score. A score stays private to the student until explicitly released.</p>
    <label>Quiz review course<select aria-label="Quiz review course" value={courseId} disabled={busy || !!pending} onChange={event => { setCourseId(event.target.value); setPage(null); setMessage(''); }}>
      <option value="">Choose a course</option>{courses.map(item => <option key={item.courseId} value={item.courseId}>{item.title}</option>)}
    </select></label>
    <button type="button" className="secondary justify-self-start" disabled={busy || !!pending || !courseId} onClick={() => load(false)}>Load quiz grade reviews</button>
    {page && <>
      {page.attempts.length ? <ul className="grid gap-3">{page.attempts.map(item => <li key={item.attemptId} className="grid min-w-0 gap-2 rounded border border-line p-3">
        <h4 className="break-words font-semibold">{item.title} · edition {item.edition}</h4>
        <p className="break-all text-sm">Student: {item.studentId}</p><p className="break-all text-xs text-muted">Attempt: {item.attemptId}</p>
        <p>Score: {item.score}%</p>
        {item.releasedAt ? <p className="text-sm text-muted">Released <time dateTime={item.releasedAt}>{new Date(item.releasedAt).toLocaleString()}</time></p> : <button type="button" className="justify-self-start" disabled={busy || !!pending} onClick={() => release(item.attemptId)} aria-label={`Release score for attempt ${item.attemptId}`}>Release score</button>}
      </li>)}</ul> : <p>No submitted quiz grades are available for review.</p>}
      {page.nextAfter && <button type="button" className="secondary justify-self-start" disabled={busy || !!pending} onClick={() => load(true)}>Load more quiz reviews</button>}
      <p className="text-xs text-muted">20 attempts per page. Refresh to see new submissions, releases or access changes.</p>
    </>}
    {pending && <button type="button" disabled={busy} onClick={() => release(pending)}>Retry same quiz grade release</button>}
    <p role="status" className="text-sm text-muted">{message}</p>
  </section>;
}

export function StudentQuizGrades({ orgId, courseId }: { orgId: string; courseId: string }) {
  const [page, setPage] = useState<Page<{ grades: Grade[] }> | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const generation = useRef(0), inFlight = useRef(false);
  useEffect(() => {
    const current = ++generation.current;
    setPage(null); setBusy(true); setMessage(''); inFlight.current = true;
    void call<Page<{ grades: Grade[] }>>('studentQuizGradePage', { orgId, courseId, after: null }).then(result => {
      if (current === generation.current) setPage(result);
    }).catch((error: unknown) => {
      if (current === generation.current) setMessage(error instanceof Error ? error.message : 'Quiz grades are temporarily unavailable.');
    }).finally(() => { if (current === generation.current) { setBusy(false); inFlight.current = false; } });
    return () => { generation.current++; };
  }, [orgId, courseId]);
  async function load(more: boolean) {
    if (inFlight.current) return;
    const current = generation.current;
    inFlight.current = true; setBusy(true); setMessage('');
    try {
      const result = await call<Page<{ grades: Grade[] }>>('studentQuizGradePage', { orgId, courseId, after: more ? page?.nextAfter ?? null : null });
      if (current === generation.current) setPage(previous => ({ ...result, grades: more && previous ? [...previous.grades, ...result.grades.filter(item => !previous.grades.some(old => old.attemptId === item.attemptId))] : result.grades }));
    } catch (error) {
      if (current === generation.current) { if (denied(error)) setPage(null); setMessage(error instanceof Error ? error.message : 'Quiz grades are temporarily unavailable.'); }
    } finally { if (current === generation.current) { setBusy(false); inFlight.current = false; } }
  }
  return <section aria-label="Released quiz grades" aria-busy={busy} className="grid gap-3 rounded-lg border border-line p-4">
    <h4 className="font-semibold">Released quiz grades</h4>
    <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void load(false)}>Refresh quiz grades</button>
    {busy && <p role="status">Loading released quiz grades…</p>}
    {message && <p role="alert">{message}</p>}
    {page && <>
      {page.grades.length ? <ul className="grid gap-3">{page.grades.map(item => <li key={item.attemptId} className="min-w-0 rounded border border-line p-3">
        <p className="break-words font-semibold">{item.title} · edition {item.edition}</p><p>Score: {item.score}%</p>
        <p className="break-all text-xs text-muted">Receipt: {item.attemptId}</p>
        <p className="text-xs text-muted">Released {item.releasedAt && <time dateTime={item.releasedAt}>{new Date(item.releasedAt).toLocaleString()}</time>}</p>
      </li>)}</ul> : <p>No quiz scores have been released for this course.</p>}
      {page.nextAfter && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void load(true)}>Load more released quiz grades</button>}
    </>}
    <p className="text-xs text-muted">Scores appear only after staff release. Current quizzes contain one question, scored 0% or 100%. A released quiz grade alone does not award course completion.</p>
  </section>;
}
