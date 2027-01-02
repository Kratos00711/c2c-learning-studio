'use client';

import { useRef, useState } from 'react';
import { sendWorkflow, WorkflowHttpError } from './workflow-http';
import { EvidenceDetails, RecordDetails, type Check } from './student-completion-record';

type Learner = { learnerId: string; latestIssuedVersion: number | null; latestIssuedAt: string | null; hasCurrentPolicyRecord: boolean; assignmentVersion: number; followsLatest: boolean; policyVersion: number | null };
type Roster = { learners: Learner[]; nextAfter: string | null; currentPolicyVersion: number | null };
type History = { records: { recordId: string; policyVersion: number; issuedAt: string }[]; nextBeforeVersion: number | null };
type Scope = { prefix: string; status: string };
type CoursePage = { courses: { courseId: string; title: string }[]; nextAfter: string | null };

export function StaffCompletionInsights({ orgId }: { orgId: string }) {
  const [courses,setCourses]=useState<{courseId:string;title:string}[]|null>(null),[coursesAfter,setCoursesAfter]=useState<string|null>(null),[courseId,setCourseId]=useState('');
  const [roster,setRoster]=useState<Roster|null>(null),[learnerId,setLearnerId]=useState<string|null>(null);
  const [history,setHistory]=useState<History|null>(null),[detail,setDetail]=useState<Check|null>(null);
  const [prefix,setPrefix]=useState(''),[status,setStatus]=useState('all'),[applied,setApplied]=useState<Scope>({prefix:'',status:'all'});
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');const flight=useRef(false);
  const call=<T,>(action:string,fields:object={})=>sendWorkflow<{result:T}>(`workflow/${action}`,{orgId,...fields}).then(value=>value.result);
  async function run(action:()=>Promise<void>){
    if(flight.current)return;flight.current=true;setBusy(true);setMessage('');
    try{await action();}catch(error){
      if(error instanceof WorkflowHttpError&&[401,403].includes(error.status)){setRoster(null);setLearnerId(null);setHistory(null);setDetail(null);setCourses(null);}
      if(error instanceof WorkflowHttpError&&error.status===409){setRoster(null);setDetail(null);}
      setMessage(error instanceof Error?error.message:'Completion insights are temporarily unavailable.');
    }finally{flight.current=false;setBusy(false);}
  }
  function load(more:boolean){
    if(flight.current||!courseId)return;
    const scope=more?applied:{prefix:prefix.replaceAll('-','').toLowerCase(),status};
    if(!/^[0-9a-f]{0,32}$/.test(scope.prefix)){setMessage('Use up to 32 hexadecimal characters for the student ID prefix.');return;}
    void run(async()=>{
      const result=await call<Roster>('staffCompletionLearners',{courseId,after:more?roster?.nextAfter??null:null,...scope});
      setRoster(previous=>({...result,learners:more&&previous?[...previous.learners,...result.learners.filter(item=>!previous.learners.some(old=>old.learnerId===item.learnerId))]:result.learners}));
      if(!more){setApplied(scope);setLearnerId(null);setHistory(null);setDetail(null);}
    });
  }
  function inspect(learner:Learner){
    if(flight.current||learner.policyVersion===null)return;
    setLearnerId(learner.learnerId);setHistory(null);setDetail(null);
    void run(async()=>setDetail(await call<Check>('staffCompletionStatusAssigned',{courseId,learnerId:learner.learnerId,expectedVersion:learner.policyVersion,assignmentVersion:learner.assignmentVersion})));
  }
  function loadHistory(id:string,more:boolean){
    if(flight.current)return;
    if(id!==learnerId){setHistory(null);setDetail(null);}setLearnerId(id);
    void run(async()=>{const result=await call<History>('staffCompletionHistory',{courseId,learnerId:id,beforeVersion:more?history?.nextBeforeVersion??null:null});setHistory(previous=>({...result,records:more&&previous?[...previous.records,...result.records]:result.records}));});
  }
  return <section aria-label="Staff completion insights" aria-busy={busy} className="grid gap-4">
    <h3 className="font-display text-2xl font-bold">Completion insights</h3>
    <p className="text-sm text-muted">Assigned graders can inspect active enrolled learners. Record existence is separate from current satisfaction; check each learner's released evidence. This screen cannot issue or edit a student's record.</p>
    <button className="secondary justify-self-start" type="button" disabled={busy} onClick={()=>void run(async()=>{const result=await call<CoursePage>('studioCoursePage',{after:null});setCourses(result.courses);setCoursesAfter(result.nextAfter);setCourseId('');setRoster(null);setLearnerId(null);setHistory(null);setDetail(null);})}>Load insight courses</button>
    {coursesAfter&&<button className="secondary justify-self-start" type="button" disabled={busy} onClick={()=>void run(async()=>{const result=await call<CoursePage>('studioCoursePage',{after:coursesAfter});setCourses(current=>current?[...current,...result.courses.filter(item=>!current.some(old=>old.courseId===item.courseId))]:result.courses);setCoursesAfter(result.nextAfter);})}>Load more insight courses</button>}
    {courses&&<>
      <label>Insights course<select aria-label="Insights course" disabled={busy} value={courseId} onChange={event=>{if(flight.current)return;setCourseId(event.target.value);setRoster(null);setLearnerId(null);setHistory(null);setDetail(null);setMessage('');}}><option value="">Choose a course</option>{courses.map(course=><option key={course.courseId} value={course.courseId}>{course.title}</option>)}</select></label>
      {!courses.length&&<p>No assigned courses are available.</p>}
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={event=>{event.preventDefault();load(false);}}>
        <label>Student ID prefix<input aria-label="Student ID prefix" value={prefix} maxLength={36} onChange={event=>setPrefix(event.target.value)} /></label>
        <label>Record filter<select aria-label="Record filter" value={status} onChange={event=>setStatus(event.target.value)}><option value="all">All active learners</option><option value="current">Has current-rule record</option><option value="older">Has older-rule record only</option><option value="none">No issued record</option></select></label>
        <button type="submit" disabled={busy||!courseId} className="secondary justify-self-start">Load completion learners</button>
      </form>
      <p className="text-xs text-muted">{courses.length} assigned course choices loaded · 25 per page. Filters apply on the server before learner pagination; Load more keeps the applied filters.</p>
    </>}
    {roster&&<>
      <p>Current rules: {roster.currentPolicyVersion??'none published'} · {roster.learners.length} learners loaded.</p>
      {roster.learners.length?<ul className="grid gap-3">{roster.learners.map(learner=><li key={learner.learnerId} className="grid min-w-0 gap-2 rounded-lg border border-line p-4">
        <p className="break-all font-mono text-sm">Student: {learner.learnerId}</p>
        <p>{learner.followsLatest
          ? learner.policyVersion === null ? 'Follows latest criteria; none published.' : `Follows latest completion criteria, version ${learner.policyVersion}.`
          : learner.policyVersion === null ? 'No completion criteria assigned.' : `Pinned to completion criteria version ${learner.policyVersion}.`}</p>
        <p>{learner.latestIssuedVersion===null?'No private record issued.':`Latest issue: rules version ${learner.latestIssuedVersion}. ${learner.hasCurrentPolicyRecord?'Matches the assigned criteria; validity has not been checked here.':'Does not match the assigned criteria version.'}`}</p>
        <div className="flex flex-wrap gap-2"><button type="button" className="secondary" disabled={busy||learner.policyVersion===null} onClick={()=>inspect(learner)} aria-label={`Check learner status ${learner.learnerId}`}>Check learner status</button>
        <button type="button" className="secondary" disabled={busy} onClick={()=>loadHistory(learner.learnerId,false)} aria-label={`Load learner history ${learner.learnerId}`}>Load learner history</button></div>
      </li>)}</ul>:<p>No active learners match the applied filters.</p>}
      {roster.nextAfter&&<button type="button" className="secondary justify-self-start" disabled={busy} onClick={()=>load(true)}>Load more completion learners</button>}
      <p className="text-xs text-muted">25 learners per page. This is a loaded snapshot; refresh after enrollment, policy, grading or correction changes.</p>
    </>}
    {learnerId&&<section aria-label="Selected learner completion" className="grid min-w-0 gap-3 rounded-lg border border-line p-4">
      <h4 className="break-all font-semibold">Student: {learnerId}</h4>
      {detail&&(detail.record?<RecordDetails check={detail}/>:<><p>{detail.evaluation.eligible?'Current requirements are satisfied; no record has been issued.':'Current requirements are not satisfied.'}</p><EvidenceDetails evaluation={detail.evaluation}/></>)}
      {history&&<div className="grid gap-2">{history.records.length?history.records.map(record=><button type="button" className="secondary justify-self-start" disabled={busy} key={record.recordId} onClick={()=>{if(flight.current)return;setDetail(null);void run(async()=>{const value=await call<Check|null>('staffCompletionRecord',{courseId,learnerId,policyVersion:record.policyVersion});setDetail(value);if(!value)setMessage('That record is unavailable.');});}}>Inspect learner record version {record.policyVersion}</button>):<p>No private records issued for this learner.</p>}
      {history.nextBeforeVersion!==null&&<button className="secondary justify-self-start" type="button" disabled={busy} onClick={()=>loadHistory(learnerId,true)}>Load older learner records</button>}</div>}
    </section>}
    <p role="status" className="text-sm text-muted">{message}</p>
  </section>;
}
