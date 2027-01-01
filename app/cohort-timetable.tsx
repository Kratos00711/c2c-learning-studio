'use client';

import {useEffect,useRef,useState} from 'react';
import {sendWorkflow,WorkflowHttpError} from './workflow-http';
import {localSessionTime,sessionTimeInput,validSessionRange} from './cohort-time';
export type TimetableCohort={cohortId:string;title:string;active:boolean;version:number};
type Session={sessionId:string;title:string;notes:string;startsAt:string;endsAt:string;cancelled:boolean;version:number};
type Timetable={cohort:TimetableCohort;sessions:Session[];nextAfter:string|null;serverTime:string};
type Command={orgId:string;courseId:string;cohortId:string;sessionId:string;expectedVersion:number;expectedCohortVersion:number;requestId:string;action:'create'|'update'|'cancel'|'restore';title:string|null;notes:string|null;startsAt:string|null;endsAt:string|null};
type Props={orgId:string;courseId:string;cohort:TimetableCohort;staff?:boolean;blocked?:boolean;onSync?:(cohort:TimetableCohort)=>void;onDenied?:()=>void;onDirty?:(dirty:boolean)=>void;onPending?:(pending:boolean)=>void};
const denied=(reason:unknown)=>reason instanceof WorkflowHttpError&&[401,403].includes(reason.status);

export function CohortTimetable({orgId,courseId,cohort,staff=false,blocked=false,onSync,onDenied,onDirty,onPending}:Props){
 const [page,setPage]=useState<Timetable|null>(null),[filter,setFilter]=useState(staff?'all':'upcoming'),[applied,setApplied]=useState(staff?'all':'upcoming');
 const [editing,setEditing]=useState<Session|null>(null),[title,setTitle]=useState(''),[notes,setNotes]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState('');
 const [pending,setPending]=useState<Command|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');const flight=useRef(false);
 const formDirty=title!==(editing?.title??'')||notes!==(editing?.notes??'')||start!==(editing?sessionTimeInput(editing.startsAt):'')||end!==(editing?sessionTimeInput(editing.endsAt):'');
 const dirty=formDirty||!!editing||!!pending,unavailable=busy||blocked||!!pending;
 useEffect(()=>{onDirty?.(dirty);},[dirty,onDirty]);useEffect(()=>{onPending?.(!!pending);},[pending,onPending]);
 useEffect(()=>()=>{onDirty?.(false);onPending?.(false);},[onDirty,onPending]);
 // Preserve an unchanged instant, including seconds and the later DST-fold offset.
 const startsAt=editing&&start===sessionTimeInput(editing.startsAt)?new Date(editing.startsAt).toISOString():localSessionTime(start),endsAt=editing&&end===sessionTimeInput(editing.endsAt)?new Date(editing.endsAt).toISOString():localSessionTime(end);
 function reset(){setEditing(null);setTitle('');setNotes('');setStart('');setEnd('');}
 function accept(value:Timetable,more:boolean){
  setPage(previous=>more&&previous?{...value,sessions:[...previous.sessions,...value.sessions.filter(item=>!previous.sessions.some(old=>old.sessionId===item.sessionId))]}:value);onSync?.(value.cohort);
 }
 function failure(reason:unknown){
  if(denied(reason)){setPage(null);reset();onDenied?.();}
  else if(reason instanceof WorkflowHttpError&&reason.status===409)setPage(null);
  setMessage(reason instanceof Error?reason.message:'Timetable is temporarily unavailable.');
 }
 async function load(more=false){
  if(flight.current||blocked||formDirty||!!editing||!!pending||(more&&!page?.nextAfter))return;flight.current=true;setBusy(true);setMessage('');const status=more?applied:filter;
  try{const {result}=await sendWorkflow<{result:Timetable}>('workflow/'+(staff?'cohortTimetable':'studentCohortTimetable'),{orgId,courseId,cohortId:cohort.cohortId,after:more?page!.nextAfter:null,expectedCohortVersion:more?page!.cohort.version:null,status});accept(result,more);setApplied(status);}
  catch(reason){failure(reason);}finally{flight.current=false;setBusy(false);}
 }
 async function send(command:Command){
  if(flight.current||blocked)return;flight.current=true;setBusy(true);setPending(command);setMessage('');let confirmed=false;
  try{
   const {result}=await sendWorkflow<{result:{session:Session;cohortVersion:number}}>('workflow/manageCohortSession',command);confirmed=true;setPending(null);reset();onSync?.({...cohort,version:result.cohortVersion});
   const {result:current}=await sendWorkflow<{result:Timetable}>('workflow/cohortTimetable',{orgId,courseId,cohortId:cohort.cohortId,after:null,expectedCohortVersion:null,status:applied});accept(current,false);setFilter(applied);setMessage('Session change confirmed.');
  }catch(reason){
   if(confirmed){setPage(null);if(denied(reason)){reset();onDenied?.();}setMessage('Session change confirmed, but timetable refresh failed. Reload the timetable.');}
   else if(reason instanceof WorkflowHttpError&&[400,401,403,409,429].includes(reason.status)){setPending(null);failure(reason);}
   else setMessage('We could not confirm this session change. Retry the same request before making another change.');
  }finally{flight.current=false;setBusy(false);}
 }
 function change(action:Command['action'],session:Session|null=editing){
  if(unavailable||!page)return;const details=action==='create'||action==='update';
  if(details&&(!title.trim()||!validSessionRange(startsAt,endsAt))){setMessage('Use valid local times. End must follow start, within 24 hours.');return;}
  void send({orgId,courseId,cohortId:cohort.cohortId,sessionId:session?.sessionId??crypto.randomUUID(),expectedVersion:session?.version??0,expectedCohortVersion:page.cohort.version,requestId:crypto.randomUUID(),action,title:details?title.trim():null,notes:details?notes:null,startsAt:details?startsAt:null,endsAt:details?endsAt:null});
 }
 return <section aria-label={staff?'Cohort timetable editor':'My cohort timetable'} className="grid min-w-0 gap-3 rounded-[10px] border border-line p-4">
  <h4 className="break-words font-display text-lg font-bold">{staff?'Cohort timetable':cohort.title+' timetable'}</h4>
  <p className="text-sm text-muted">Times use your device timezone. UTC timestamps are shown for clarity. Sessions do not set assessment deadlines or record attendance.</p>
  <label>Timetable filter<select aria-label="Timetable filter" value={filter} disabled={unavailable||formDirty} onChange={event=>setFilter(event.target.value)}>{(staff?['all','scheduled','cancelled']:['upcoming','all']).map(value=><option key={value} value={value}>{value}</option>)}</select></label>
  <button type="button" className="secondary justify-self-start" disabled={unavailable||formDirty} onClick={()=>void load()}>Load timetable</button>
  {page&&<><p className="text-xs text-muted">{page.sessions.length} sessions loaded · applied filter: {applied} · 25 per page · cohort version {page.cohort.version}</p><p className="break-all text-xs text-muted">Server time: {page.serverTime}</p>
   {page.sessions.length?<ul className="grid gap-3">{page.sessions.map(item=><li key={item.sessionId} className="min-w-0 rounded-[10px] border border-line p-3">
    <h5 className="break-words font-semibold">{item.title}</h5><p className="text-sm">{item.cancelled?'Cancelled':'Scheduled'} · session version {item.version}</p>
    <p className="break-words text-sm">{new Date(item.startsAt).toLocaleString()} – {new Date(item.endsAt).toLocaleString()} ({Intl.DateTimeFormat().resolvedOptions().timeZone})</p><p className="break-all font-mono text-xs text-muted">UTC: {item.startsAt} – {item.endsAt}</p><p className="whitespace-pre-wrap break-words text-sm">{item.notes}</p>
    {staff&&<div className="mt-2 flex flex-wrap gap-2"><button type="button" className="secondary" aria-label={`Edit session ${item.title} ${item.sessionId}`} disabled={unavailable||formDirty||!page.cohort.active||item.cancelled} onClick={()=>{setEditing(item);setTitle(item.title);setNotes(item.notes);setStart(sessionTimeInput(item.startsAt));setEnd(sessionTimeInput(item.endsAt));}}>Edit session</button><button type="button" className="secondary" aria-label={`${item.cancelled?'Restore':'Cancel'} session ${item.title} ${item.sessionId}`} disabled={unavailable||formDirty||(item.cancelled&&!page.cohort.active)} onClick={()=>change(item.cancelled?'restore':'cancel',item)}>{item.cancelled?'Restore session':'Cancel session'}</button></div>}
   </li>)}</ul>:<p>No sessions match this timetable filter.</p>}
   {page.nextAfter&&<button type="button" className="secondary justify-self-start" disabled={unavailable||formDirty} onClick={()=>void load(true)}>Load more sessions</button>}
   {staff&&<form className="grid min-w-0 gap-3 border-t border-line pt-3" onSubmit={event=>{event.preventDefault();change(editing?'update':'create');}}>
    <h5 className="font-semibold">{editing?'Edit scheduled session':'New session'}</h5><fieldset disabled={unavailable||!page.cohort.active} className="grid min-w-0 gap-3"><label>Session title<input value={title} maxLength={120} required onChange={event=>setTitle(event.target.value)}/></label><label>Session notes<textarea value={notes} maxLength={2000} onChange={event=>setNotes(event.target.value)}/></label><div className="grid min-w-0 gap-3 sm:grid-cols-2"><label className="min-w-0">Session start (device local)<input className="min-w-0 max-w-full" type="datetime-local" step="0.001" value={start} required onChange={event=>setStart(event.target.value)}/></label><label className="min-w-0">Session end (device local)<input className="min-w-0 max-w-full" type="datetime-local" step="0.001" value={end} required onChange={event=>setEnd(event.target.value)}/></label></div><p className="break-all text-xs text-muted">UTC preview: {startsAt??'choose valid start'} – {endsAt??'choose valid end'}</p><button className="secondary justify-self-start" disabled={unavailable||!page.cohort.active||!formDirty||!title.trim()||!validSessionRange(startsAt,endsAt)}>{editing?'Save session changes':'Create session'}</button></fieldset>
   </form>}
  </>}
  {staff&&(formDirty||editing)&&!pending&&<button type="button" className="secondary justify-self-start" disabled={busy||blocked} onClick={()=>{if(!formDirty||window.confirm('Discard unsaved session changes?'))reset();}}>Discard session changes</button>}
  {pending&&<div role="alert"><p>The session change is unconfirmed. Resolve it before leaving this cohort.</p><button type="button" className="secondary" disabled={busy||blocked} onClick={()=>void send(pending)}>Retry same session change</button></div>}
  {busy&&<p role="status">Loading timetable…</p>}<p role="status" className="text-sm text-muted">{message}</p>
 </section>;
}

type GroupPage={cohorts:TimetableCohort[];nextAfter:string|null};
export function StudentCohortTimetable({orgId,courseId}:{orgId:string;courseId:string}){
 const [groups,setGroups]=useState<GroupPage|null>(null),[selected,setSelected]=useState<TimetableCohort|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');const flight=useRef(false);
 async function load(more=false){
  if(flight.current||(more&&!groups?.nextAfter))return;flight.current=true;setBusy(true);setMessage('');
  try{const {result}=await sendWorkflow<{result:GroupPage}>('workflow/studentCohorts',{orgId,courseId,after:more?groups!.nextAfter:null});setGroups(previous=>more&&previous?{...result,cohorts:[...previous.cohorts,...result.cohorts.filter(item=>!previous.cohorts.some(old=>old.cohortId===item.cohortId))]}:result);if(!more)setSelected(null);}
  catch(reason){if(denied(reason)){setGroups(null);setSelected(null);}setMessage(reason instanceof Error?reason.message:'Groups are temporarily unavailable.');}finally{flight.current=false;setBusy(false);}
 }
 return <section aria-label="My course groups" className="mt-4 grid gap-3 border-t border-line pt-4"><h4 className="font-display text-lg font-bold">My groups and timetable</h4><p className="text-sm text-muted">Only your active groups in this enrolled course are shown. Other learners and staff rosters remain private.</p><button type="button" className="secondary justify-self-start" disabled={busy} onClick={()=>void load()}>Load my groups</button>
  {groups&&<><p className="text-xs text-muted">{groups.cohorts.length} groups loaded · 25 per page</p>{groups.cohorts.length?<ul className="grid gap-2">{groups.cohorts.map(group=><li key={group.cohortId} className="min-w-0"><button type="button" className="secondary max-w-full whitespace-normal break-words" disabled={busy} aria-label={`Open my group ${group.title} ${group.cohortId}`} onClick={()=>setSelected(group)}>Open my group {group.title}</button></li>)}</ul>:<p>You are not assigned to any active groups in this course.</p>}{groups.nextAfter&&<button type="button" className="secondary justify-self-start" disabled={busy} onClick={()=>void load(true)}>Load more my groups</button>}</>}
  {selected&&<CohortTimetable key={selected.cohortId} orgId={orgId} courseId={courseId} cohort={selected} onDenied={()=>{setSelected(null);setGroups(null);setMessage('Group access changed. Reload your groups.');}}/>}
  <p role="status" className="text-sm text-muted">{message}</p>
 </section>;
}
