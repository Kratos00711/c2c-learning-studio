'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { sendWorkflow } from '../workflow-http';
import { StudentLabSubmissionHistory } from './student-lab-submission-history';

type RubricScore = { id: string; label: string; description: string; maxPoints: number; score: number };
type Grade = { labId: string; title: string; courseTitle: string | null; edition: number; score: number; feedback: string; releasedAt: string; rubricScores?: RubricScore[]; correctionStatus?: 'none' | 'pending' | 'approved' | 'rejected'; correctionUpdatedAt?: string | null };
type Submission = { submissionId: string; submittedAt: string | null; content: string };
type GradePage = { grades: Grade[]; nextAfter: string | null };
type FeedbackState = GradePage;

function read<T>(action: string, body: object) {
  return sendWorkflow<{ result: T }>(`workflow/${action}`, body).then(response => response.result);
}

function DisplayTime({ value }: { value: string }) {
  return <time dateTime={value}>{new Date(value).toLocaleString()}</time>;
}

function SubmittedWork({ orgId, labId }: { orgId: string; labId: string }) {
  const [state, setState] = useState<{ submission: Submission | null } | { error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    read<Submission | null>('labSubmission', { orgId, labId }).then(submission => {
      if (current) setState({ submission });
    }).catch((error: Error) => {
      if (current) setState({ error: error.message });
    });
    return () => { current = false; };
  }, [orgId, labId, attempt]);

  if (!state) return <p role="status">Loading submitted work…</p>;
  if ('error' in state) return <div><p role="alert">{state.error}</p><button className="secondary mt-2" type="button" onClick={() => {
    setState(null);
    setAttempt(value => value + 1);
  }}>Try loading submitted work again</button></div>;
  if (!state.submission) return <p role="status">This submission is no longer available.</p>;
  const { submissionId, submittedAt, content } = state.submission;
  return <div className="min-w-0 space-y-2">
    <p className="break-all">Receipt: {submissionId}</p>
    {submittedAt && <p>Submitted <DisplayTime value={submittedAt} /></p>}
    <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line p-3"><code>{content}</code></pre>
  </div>;
}

function FeedbackCard({ orgId, grade }: { orgId: string; grade: Grade }) {
  const [expanded, setExpanded] = useState(false);
  const submissionPanel = useId();
  return <li className="min-w-0 space-y-2 rounded-[10px] border border-line bg-surface p-4">
    <h4 className="break-words font-display text-lg font-bold">{grade.title}</h4>
    <p className="text-sm text-muted">Edition {grade.edition}</p>
    {grade.courseTitle && <p className="break-words text-sm text-muted">{grade.courseTitle}</p>}
    {grade.correctionStatus && grade.correctionStatus !== 'none' && <div className="rounded-md border border-line bg-bg p-3" aria-label="Grade correction status">
      <p className="font-semibold">Correction: {grade.correctionStatus === 'pending' ? 'Pending independent review' : grade.correctionStatus === 'approved' ? 'Approved' : 'Rejected'}</p>
      {grade.correctionUpdatedAt && <p className="mt-1 text-sm text-muted">Updated <DisplayTime value={grade.correctionUpdatedAt} /></p>}
      <p className="mt-1 text-sm text-muted">{grade.correctionStatus === 'pending' ? 'Your currently released grade stays in effect until the request is decided.' : grade.correctionStatus === 'rejected' ? 'The most recently approved grade remains in effect.' : 'This released grade includes the approved correction.'}</p>
    </div>}
    <p className="font-semibold">Score {grade.score}/100</p>
    {grade.rubricScores?.length ? <section aria-label="Released rubric breakdown" className="grid gap-1 rounded border border-line bg-bg p-3"><h5 className="font-semibold">Rubric breakdown</h5>{grade.rubricScores.map(item=><div key={item.id}><p className="font-semibold">{item.label}: {item.score}/{item.maxPoints}</p><p className="text-sm text-muted">{item.description}</p></div>)}</section> : null}
    <p className="text-sm text-muted">Last updated <DisplayTime value={grade.releasedAt} /></p>
    <p className="whitespace-pre-wrap break-words">{grade.feedback}</p>
    <button type="button" className="secondary" aria-expanded={expanded} aria-controls={submissionPanel} onClick={() => setExpanded(value => !value)}>
      {expanded ? 'Hide submitted work' : 'View submitted work'}
    </button>
    <div id={submissionPanel} hidden={!expanded}>{expanded && <SubmittedWork orgId={orgId} labId={grade.labId} />}</div>
  </li>;
}

export function StudentFeedback({ orgId }: { orgId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<FeedbackState | { error: string } | null>(null);
  const [loadingMore,setLoadingMore]=useState(false);
  const generation=useRef(0);

  useEffect(() => {
    let current = true;
    const request=++generation.current;
    async function load() {
      try {
        const result = await read<GradePage>('studentLabGradePage', { orgId, after: null });
        if (!current) return;
        setState(result);
      } catch (error) {
        if (current) setState({ error: error instanceof Error ? error.message : 'Feedback is temporarily unavailable.' });
      }
    }
    void load();
    return () => { current = false; if(generation.current===request)generation.current++; };
  }, [orgId, attempt]);

  async function loadMore(){
    if(!state||'error' in state||!state.nextAfter||loadingMore)return;
    const request=generation.current,cursor=state.nextAfter;
    setLoadingMore(true);
    try{
      const result=await read<GradePage>('studentLabGradePage',{orgId,after:cursor});
      if(generation.current===request)setState(previous=>previous&&!('error' in previous)?{...result,grades:[...previous.grades,...result.grades.filter(item=>!previous.grades.some(old=>old.labId===item.labId))]}:result);
    }catch(error){if(generation.current===request)setState({error:error instanceof Error?error.message:'Feedback is temporarily unavailable.'});}
    finally{if(generation.current===request)setLoadingMore(false);}
  }

  function refresh() {
    setState(null);
    setAttempt(value => value + 1);
  }

  return <section aria-label="Released lab feedback" className="grid gap-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-display text-xl font-bold">Released lab feedback</h3>
      <button type="button" className="secondary" disabled={!state||loadingMore} onClick={refresh}>{state && 'error' in state ? 'Try again' : 'Refresh feedback'}</button>
    </div>
    {!state ? <p role="status">Loading feedback…</p> : 'error' in state ? <p role="alert">{state.error}</p> : !state.grades.length ? (
      <p>No lab feedback has been released for you in this organisation.</p>
    ) : <ul className="grid gap-3">{state.grades.map(grade => <FeedbackCard key={grade.labId} orgId={orgId} grade={grade} />)}</ul>}
    {state&&!('error' in state)&&state.nextAfter&&<button type="button" className="secondary justify-self-start" disabled={loadingMore} onClick={()=>void loadMore()}>{loadingMore?'Loading more feedback…':'Load more released feedback'}</button>}
    {state&&!('error' in state)&&state.grades.length>0&&<p className="text-xs text-muted">{state.grades.length} released lab grades loaded · 25 per page.</p>}
    <StudentLabSubmissionHistory key={orgId} orgId={orgId} />
  </section>;
}
