'use client';

import {useEffect,useRef,useState} from 'react';
import {sendWorkflow,WorkflowHttpError} from './workflow-http';
import {CohortTimetable} from './cohort-timetable';
import {CohortInvitations} from './cohort-invitations';
import {CourseStaffManager} from './course-staff';
type Course={courseId:string;title:string};
type CoursePage={courses:Course[];nextAfter:string|null};
type Cohort={cohortId:string;title:string;active:boolean;version:number};
type Page={cohorts:Cohort[];nextAfter:string|null};
type Members={cohort:Cohort;members:{learnerId:string}[];nextAfter:string|null};
type Candidates={members:{studentId:string;status:string}[];nextAfter:string|null};
type Action='create'|'rename'|'archive'|'restore'|'add'|'remove';
type Command={orgId:string;courseId:string;cohortId:string;expectedVersion:number;requestId:string;action:Action;title:string|null;learnerId:string|null};

export function CourseCohorts({orgId,onUnsavedChange,onPendingChange}:{orgId:string;onUnsavedChange:(value:boolean)=>void;onPendingChange:(value:boolean)=>void}){
 const [courses,setCourses]=useState<Course[]|null>(null),[coursesAfter,setCoursesAfter]=useState<string|null>(null),[courseId,setCourseId]=useState('');
 const [page,setPage]=useState<Page|null>(null),[status,setStatus]=useState('active'),[appliedStatus,setAppliedStatus]=useState('active');
 const [selected,setSelected]=useState<Cohort|null>(null),[members,setMembers]=useState<Members|null>(null),[candidates,setCandidates]=useState<Candidates|null>(null);
 const [prefix,setPrefix]=useState(''),[appliedPrefix,setAppliedPrefix]=useState(''),[newTitle,setNewTitle]=useState(''),[title,setTitle]=useState('');
 const [pending,setPending]=useState<Command|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');const flight=useRef(false);
 const nameDirty=!!selected&&title.trim()!==selected.title,createDirty=!!newTitle.trim();
 const [timetableDirty,setTimetableDirty]=useState(false),[timetablePending,setTimetablePending]=useState(false),[staffPending,setStaffPending]=useState(false);
 const dirty=!!pending||createDirty||nameDirty;
 useEffect(()=>{onUnsavedChange(dirty||timetableDirty);},[dirty,timetableDirty,onUnsavedChange]);useEffect(()=>{onPendingChange(!!pending||timetablePending||staffPending);},[pending,timetablePending,staffPending,onPendingChange]);
 useEffect(()=>()=>{onUnsavedChange(false);onPendingChange(false);},[onUnsavedChange,onPendingChange]);
 function denied(reason:unknown){return reason instanceof WorkflowHttpError&&[401,403].includes(reason.status);}
 function clearProtected(){setCourseId('');setCourses(null);setCoursesAfter(null);setPage(null);setSelected(null);setMembers(null);setCandidates(null);setTitle('');setNewTitle('');}
 async function read<T>(action:string,body:object,apply:(value:T)=>void){
  if(flight.current||pending)return;flight.current=true;setBusy(true);setMessage('');
  try{const value=await sendWorkflow<{result:T}>('workflow/'+action,body);apply(value.result);}
  catch(reason){if(denied(reason))clearProtected();setMessage(reason instanceof Error?reason.message:'Cohorts are temporarily unavailable.');}
  finally{flight.current=false;setBusy(false);}
 }
 function discard(){if(dirty&&!window.confirm('Discard unsaved cohort form changes?'))return false;setNewTitle('');return true;}
 function loadPage(more=false){if(!courseId)return;const filter=more?appliedStatus:status;void read<Page>('cohortPage',{orgId,courseId,after:more?page?.nextAfter:null,status:filter},result=>{setAppliedStatus(filter);setPage(previous=>more&&previous?{cohorts:[...previous.cohorts,...result.cohorts.filter(item=>!previous.cohorts.some(old=>old.cohortId===item.cohortId))],nextAfter:result.nextAfter}:result);});}
 function open(cohort:Cohort){if(!discard())return;void read<Members>('cohortMembers',{orgId,courseId,cohortId:cohort.cohortId,after:null},value=>{setSelected(value.cohort);setTitle(value.cohort.title);setMembers(value);setCandidates(null);});}
 function loadMembers(more=false){if(!selected)return;void read<Members>('cohortMembers',{orgId,courseId,cohortId:selected.cohortId,after:more?members?.nextAfter:null},value=>{
  if(more&&members&&value.cohort.version!==members.cohort.version){setMembers(null);setMessage('Cohort changed while paging. Reload the roster.');return;}
  setSelected(value.cohort);setTitle(value.cohort.title);setMembers(previous=>more&&previous?{...value,members:[...previous.members,...value.members.filter(item=>!previous.members.some(old=>old.learnerId===item.learnerId))]}:value);
 });}
 function loadCandidates(more=false){const query=more?appliedPrefix:prefix.trim().toLowerCase().replaceAll('-','');if(!/^[0-9a-f]{0,32}$/.test(query)){setMessage('Use a learner UUID prefix (hexadecimal characters).');return;}
  void read<Candidates>('candidatePage',{orgId,courseId,prefix:query,status:'enrolled',after:more?candidates?.nextAfter:null},value=>{setAppliedPrefix(query);setCandidates(previous=>more&&previous?{...value,members:[...previous.members,...value.members.filter(item=>!previous.members.some(old=>old.studentId===item.studentId))]}:value);});
 }
 async function send(command:Command){
  if(flight.current)return;flight.current=true;setBusy(true);setMessage('');setPending(command);let confirmed=false;
  try{
   const {result}=await sendWorkflow<{result:Cohort}>('workflow/manageCohort',command);confirmed=true;setPending(null);setSelected(result);setTitle(result.title);if(command.action==='create')setNewTitle('');setPage(null);
   const {result:roster}=await sendWorkflow<{result:Members}>('workflow/cohortMembers',{orgId,courseId:command.courseId,cohortId:command.cohortId,after:null});setSelected(roster.cohort);setTitle(roster.cohort.title);setMembers(roster);setMessage('Cohort change confirmed.');
  }catch(reason){
   if(confirmed){setMembers(null);if(denied(reason))clearProtected();setMessage('Cohort change confirmed, but roster refresh failed. Reload the cohort.');}
   else if(reason instanceof WorkflowHttpError&&[400,401,403,409,429].includes(reason.status)){setPending(null);if(denied(reason))clearProtected();setMessage(reason.message);}
   else{setMessage('We could not confirm this cohort change. Retry the same request before making another change.');}
  }finally{flight.current=false;setBusy(false);}
 }
 function change(action:Action,learnerId:string|null=null){
  if(flight.current||pending||!courseId)return;if(action==='archive'&&!window.confirm('Archive this cohort? Membership changes will be frozen. Course enrollment is unchanged.'))return;
  const cohortId=action==='create'?crypto.randomUUID():selected?.cohortId;if(!cohortId)return;
  void send({orgId,courseId,cohortId,expectedVersion:action==='create'?0:selected!.version,requestId:crypto.randomUUID(),action,title:action==='create'?newTitle.trim():action==='rename'?title.trim():null,learnerId});
 }
 return <section aria-label="Course cohorts" className="mt-6 grid gap-4 border-t border-line pt-5">
  <div><p className="font-mono text-xs uppercase text-accent-text">Studio / people / cohorts</p><h3 className="font-display text-xl font-bold">Course cohorts</h3><p className="mt-2 text-sm text-muted">Group currently enrolled organisation members. Cohorts do not grant course access or change completion rules.</p></div>
  <fieldset disabled={timetableDirty||timetablePending} className="grid min-w-0 gap-4">
  <button type="button" className="secondary justify-self-start" disabled={busy||!!pending||dirty} onClick={()=>void read<CoursePage>('studioCoursePage',{orgId,after:null},value=>{setCourses(value.courses);setCoursesAfter(value.nextAfter);setCourseId('');setPage(null);setSelected(null);setMembers(null);setCandidates(null);})}>Load cohort courses</button>
  {coursesAfter&&<button type="button" className="secondary justify-self-start" disabled={busy||!!pending||dirty} onClick={()=>void read<CoursePage>('studioCoursePage',{orgId,after:coursesAfter},value=>{setCourses(current=>current?[...current,...value.courses.filter(item=>!current.some(old=>old.courseId===item.courseId))]:value.courses);setCoursesAfter(value.nextAfter);})}>Load more assigned courses</button>}
  {courses&&<label>Cohort course<select aria-label="Cohort course" value={courseId} disabled={busy||!!pending} onChange={event=>{if(!discard())return;setCourseId(event.target.value);setPage(null);setSelected(null);setTitle('');setMembers(null);setCandidates(null);}}><option value="">Choose assigned course</option>{courses.map(course=><option key={course.courseId} value={course.courseId}>{course.title} · {course.courseId}</option>)}</select></label>}
  {courseId&&<>
   <CourseStaffManager key={`${orgId}:${courseId}`} orgId={orgId} courseId={courseId} onPendingChange={setStaffPending}/>
   <form className="grid gap-2 sm:grid-cols-[1fr_auto]" onSubmit={event=>{event.preventDefault();change('create');}}><label>New cohort name<input value={newTitle} maxLength={120} required disabled={busy||!!pending} onChange={event=>setNewTitle(event.target.value)}/></label><button className="secondary self-end" disabled={busy||!!pending||!newTitle.trim()||nameDirty}>Create cohort</button></form>
   <div className="grid gap-2 sm:grid-cols-[1fr_auto]"><label>Cohort status<select aria-label="Cohort status" value={status} disabled={busy||!!pending} onChange={event=>setStatus(event.target.value)}><option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option></select></label><button type="button" className="secondary self-end" disabled={busy||!!pending} onClick={()=>loadPage()}>Load cohorts</button></div>
   {page&&<><p className="text-xs text-muted">{page.cohorts.length} cohorts loaded · applied filter: {appliedStatus} · 25 per page</p>{page.cohorts.length?<ul className="grid gap-2">{page.cohorts.map(item=><li key={item.cohortId} className="rounded-[10px] border border-line p-3"><p className="break-words font-semibold">{item.title}</p><p className="break-all font-mono text-xs text-muted">{item.cohortId} · version {item.version} · {item.active?'active':'archived'}</p><button type="button" className="secondary mt-2" disabled={busy||!!pending} aria-label={`Open cohort ${item.title} ${item.cohortId}`} onClick={()=>open(item)}>Open cohort</button></li>)}</ul>:<p>No cohorts match this filter.</p>}{page.nextAfter&&<button type="button" className="secondary justify-self-start" disabled={busy||!!pending} onClick={()=>loadPage(true)}>Load more cohorts</button>}</>}
   {selected&&<section aria-label="Selected cohort" className="grid gap-3 rounded-[10px] border border-line p-4">
    <h4 className="break-words font-semibold">{selected.title}</h4><p className="text-xs text-muted">Version {selected.version} · {selected.active?'active':'archived'}</p>
    <form className="grid gap-2 sm:grid-cols-[1fr_auto]" onSubmit={event=>{event.preventDefault();change('rename');}}><label>Cohort name<input value={title} required maxLength={120} disabled={busy||!!pending||!selected.active} onChange={event=>setTitle(event.target.value)}/></label><button className="secondary self-end" disabled={busy||!!pending||createDirty||!selected.active||!title.trim()||title.trim()===selected.title}>Rename cohort</button></form>
    <div className="flex flex-wrap gap-2"><button type="button" className="secondary" disabled={busy||!!pending||nameDirty||createDirty} onClick={()=>change(selected.active?'archive':'restore')}>{selected.active?'Archive cohort':'Restore cohort'}</button><button type="button" className="secondary" disabled={busy||!!pending||nameDirty} onClick={()=>loadMembers()}>Reload cohort roster</button></div>
    <p className="text-sm text-muted">Only currently active, eligible members with active course enrollment appear. Revoked memberships remain stored and may reappear after access is restored.</p>
    {members&&<><p className="text-xs text-muted">{members.members.length} eligible members loaded · 25 per page</p>{members.members.length?<ul className="grid gap-2">{members.members.map(item=><li key={item.learnerId} className="flex flex-wrap items-center justify-between gap-2"><span className="break-all font-mono text-xs">{item.learnerId}</span><button type="button" className="secondary" disabled={busy||!!pending||nameDirty||createDirty||!selected.active} aria-label={`Remove cohort learner ${item.learnerId}`} onClick={()=>change('remove',item.learnerId)}>Remove cohort learner</button></li>)}</ul>:<p>No eligible members in this cohort.</p>}{members.nextAfter&&<button type="button" className="secondary justify-self-start" disabled={busy||!!pending||nameDirty} onClick={()=>loadMembers(true)}>Load more cohort members</button>}</>}
    {selected.active&&<><label>Enrolled learner ID prefix<input value={prefix} maxLength={36} disabled={busy||!!pending} onChange={event=>setPrefix(event.target.value)}/></label><button type="button" className="secondary justify-self-start" disabled={busy||!!pending} onClick={()=>loadCandidates()}>Find enrolled cohort learners</button>
     {candidates&&<><p className="text-xs text-muted">{candidates.members.length} enrolled learners loaded · applied prefix: {appliedPrefix||'all'} · 25 per page</p><ul className="grid gap-2">{candidates.members.map(item=><li key={item.studentId} className="flex flex-wrap items-center justify-between gap-2"><span className="break-all font-mono text-xs">{item.studentId}</span><button type="button" className="secondary" disabled={busy||!!pending||nameDirty||createDirty||members?.members.some(member=>member.learnerId===item.studentId)} aria-label={`Add cohort learner ${item.studentId}`} onClick={()=>change('add',item.studentId)}>Add cohort learner</button></li>)}</ul>{!candidates.members.length&&<p>No enrolled learners match this prefix.</p>}{candidates.nextAfter&&<button type="button" className="secondary justify-self-start" disabled={busy||!!pending} onClick={()=>loadCandidates(true)}>Load more enrolled cohort learners</button>}</>}
    </>}
    <CohortInvitations key={`${orgId}:${courseId}:${selected.cohortId}`} orgId={orgId} courseId={courseId} cohort={selected}/>
   </section>}
  </>}
  {dirty&&!pending&&<button type="button" className="secondary justify-self-start" disabled={busy} onClick={()=>{if(discard())setTitle(selected?.title??'');}}>Discard cohort form changes</button>}
  {pending&&<div role="alert" className="rounded-[10px] border border-line p-3"><p>The cohort change is unconfirmed. Other cohort actions are disabled.</p><button type="button" className="secondary mt-2" disabled={busy} onClick={()=>void send(pending)}>Retry same cohort change</button></div>}
  {busy&&<p role="status">Loading cohort data…</p>}<p role="status" className="text-sm text-muted">{message}</p>
  </fieldset>
  {selected&&<CohortTimetable key={selected.cohortId} orgId={orgId} courseId={courseId} cohort={selected} staff blocked={busy||createDirty||nameDirty} onDirty={setTimetableDirty} onPending={setTimetablePending} onDenied={clearProtected} onSync={value=>{if(value.version!==selected.version)setMembers(null);if(value.title!==selected.title){setSelected(value);setTitle(value.title);}else if(value.version!==selected.version||value.active!==selected.active)setSelected(value);}}/>}
 </section>;
}
