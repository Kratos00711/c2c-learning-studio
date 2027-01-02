'use client';

import {useRef,useState} from 'react';
import {sendWorkflow,WorkflowHttpError} from './workflow-http';

type CohortRef={cohortId:string;version:number;active:boolean};
type Candidates={members:{studentId:string;status:string}[];nextAfter:string|null};
type Invitation={inviteId:string;learnerId:string;createdAt:string;expiresAt:string;status:string};
type InvitationPage={invitations:Invitation[];nextAfter:string|null};
type CreateBody={orgId:string;courseId:string;cohortId:string;learnerId:string;expectedCohortVersion:number;requestId:string;token:string};
type CreateResult={inviteId:string;expiresAt:string;status:string;inviteUrl:string};
type RevokeBody={orgId:string;courseId:string;cohortId:string;inviteId:string;requestId:string};

function opaqueToken(){
 const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);
 let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
 return btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}

export function CohortInvitations({orgId,courseId,cohort}:{orgId:string;courseId:string;cohort:CohortRef}){
 const [prefix,setPrefix]=useState(''),[appliedPrefix,setAppliedPrefix]=useState(''),[candidates,setCandidates]=useState<Candidates|null>(null),[candidateAfter,setCandidateAfter]=useState<string|null>(null),[learnerId,setLearnerId]=useState('');
 const [page,setPage]=useState<InvitationPage|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [pendingCreate,setPendingCreate]=useState<CreateBody|null>(null),[pendingRevoke,setPendingRevoke]=useState<RevokeBody|null>(null),[created,setCreated]=useState<CreateResult|null>(null),[copied,setCopied]=useState(false);
 const flight=useRef(false);
 const denied=(reason:unknown)=>reason instanceof WorkflowHttpError&&[401,403].includes(reason.status);
 async function loadCandidates(more=false){
  const query=more?appliedPrefix:prefix.trim().toLowerCase().replaceAll('-','');
  if(!/^[0-9a-f]{0,32}$/.test(query)){setMessage('Use a learner UUID prefix (hexadecimal characters).');return;}
  if(flight.current)return;flight.current=true;setBusy(true);setMessage('');
  try{const {result}=await sendWorkflow<{result:Candidates}>('workflow/candidatePage',{orgId,courseId,prefix:query,status:'enrolled',after:more?candidateAfter:null});
   setAppliedPrefix(query);setCandidateAfter(result.nextAfter);setCandidates(current=>more&&current?{...result,members:[...current.members,...result.members.filter(item=>!current.members.some(old=>old.studentId===item.studentId))]}:result);
  }catch(reason){if(denied(reason)){setLearnerId('');setCandidates(null);setCandidateAfter(null);}setMessage(reason instanceof Error?reason.message:'Enrolled learners are temporarily unavailable.');}
  finally{flight.current=false;setBusy(false);}
 }
 async function loadInvitations(more=false){
  if(flight.current)return;flight.current=true;setBusy(true);setMessage('');
  try{const {result}=await sendWorkflow<{result:InvitationPage}>('workflow/cohortInvitationPage',{orgId,courseId,cohortId:cohort.cohortId,after:more?page?.nextAfter??null:null});
   setPage(current=>more&&current?{invitations:[...current.invitations,...result.invitations.filter(item=>!current.invitations.some(old=>old.inviteId===item.inviteId))],nextAfter:result.nextAfter}:result);
  }catch(reason){if(denied(reason))setPage(null);setMessage(reason instanceof Error?reason.message:'Cohort invitations are temporarily unavailable.');}
  finally{flight.current=false;setBusy(false);}
 }
 function startCreate(){
  if(!learnerId||!cohort.active||busy||pendingCreate||pendingRevoke)return;
  setCreated(null);setCopied(false);setMessage('');
  const body:CreateBody={orgId,courseId,cohortId:cohort.cohortId,learnerId,expectedCohortVersion:cohort.version,requestId:crypto.randomUUID(),token:opaqueToken()};
  setPendingCreate(body);void sendCreate(body);
 }
 async function sendCreate(body:CreateBody){
  if(flight.current)return;flight.current=true;setBusy(true);setMessage('');
  let refresh=false;
  try{const {result}=await sendWorkflow<{result:CreateResult}>('workflow/createCohortInvitation',body);setPendingCreate(null);setCreated(result);setCopied(false);setMessage('Invitation created. Copy the one-time link now; it cannot be retrieved again.');refresh=true;}
  catch(reason){if(reason instanceof WorkflowHttpError&&[400,401,403,409].includes(reason.status)){setPendingCreate(null);if(denied(reason))setLearnerId('');setMessage(reason.message);}else setMessage(reason instanceof Error?'Creation outcome is unconfirmed. Retry the same invitation request.':'Creation outcome is unconfirmed. Retry the same invitation request.');}
  finally{flight.current=false;setBusy(false);if(refresh)void loadInvitations();}
 }
 async function sendRevoke(body:RevokeBody){
  if(flight.current)return;flight.current=true;setBusy(true);setMessage('');setPendingRevoke(body);
  let refresh=false;
  try{await sendWorkflow('workflow/revokeCohortInvitation',body);setPendingRevoke(null);setMessage('Invitation revoked.');refresh=true;}
  catch(reason){if(reason instanceof WorkflowHttpError&&[400,401,403,409].includes(reason.status)){setPendingRevoke(null);setMessage(reason.message);}else setMessage('Revocation outcome is unconfirmed. Retry the same request.');}
  finally{flight.current=false;setBusy(false);if(refresh)void loadInvitations();}
 }
 async function copyLink(){
  if(!created)return;
  try{await navigator.clipboard.writeText(created.inviteUrl);setCopied(true);setMessage('Invitation link copied.');}
  catch{setCopied(false);setMessage('Clipboard access is unavailable. Select and copy the link from the field below.');}
 }
 function revoke(inviteId:string){
  if(busy||pendingCreate||pendingRevoke||!cohort.active)return;
  const body:RevokeBody={orgId,courseId,cohortId:cohort.cohortId,inviteId,requestId:crypto.randomUUID()};void sendRevoke(body);
 }

 return <section aria-label="Cohort invitations" className="grid gap-3 border-t border-line pt-4">
  <div><h5 className="font-semibold">Invite enrolled learner</h5><p className="mt-1 text-sm text-muted">Creates a one-time link for this cohort only. No email is sent, and the invitation does not grant course enrollment.</p></div>
  <label>Enrolled learner ID prefix<input aria-label="Invitation learner ID prefix" value={prefix} maxLength={36} disabled={busy||!!pendingCreate||!!pendingRevoke} onChange={event=>setPrefix(event.target.value)}/></label>
  <button type="button" className="secondary justify-self-start" disabled={busy||!!pendingCreate||!!pendingRevoke||!cohort.active} onClick={()=>void loadCandidates()}>Find enrolled learners for invitation</button>
  {candidates&&<><p className="text-xs text-muted">{candidates.members.length} learners loaded · applied prefix: {appliedPrefix||'all'} · 25 per page</p>
   {candidates.members.length?<label>Learner to invite<select aria-label="Learner to invite" value={learnerId} disabled={busy||!!pendingCreate||!!pendingRevoke||!cohort.active} onChange={event=>setLearnerId(event.target.value)}><option value="">Choose an enrolled learner</option>{candidates.members.map(item=><option key={item.studentId} value={item.studentId}>{item.studentId}</option>)}</select></label>:<p>No enrolled learners match this prefix.</p>}
   {candidates.nextAfter&&<button type="button" className="secondary justify-self-start" disabled={busy||!!pendingCreate||!!pendingRevoke} onClick={()=>void loadCandidates(true)}>Load more enrolled learners</button>}
  </>}
  <button type="button" className="secondary justify-self-start" disabled={busy||!!pendingCreate||!!pendingRevoke||!learnerId||!cohort.active} onClick={startCreate}>Create invitation link</button>
  {pendingCreate&&<div role="alert" className="rounded-[10px] border border-line p-3"><p>Invitation creation is unconfirmed. Retry this same request to avoid creating a second link.</p><button type="button" className="secondary mt-2" disabled={busy} onClick={()=>void sendCreate(pendingCreate)}>Retry same invitation request</button></div>}
  {created&&<div className="grid gap-2 rounded-[10px] border border-line p-3"><p className="text-sm">Status: {created.status} · expires {created.expiresAt}</p><button type="button" className="secondary justify-self-start" onClick={()=>void copyLink()}>{copied?'Copy link again':'Copy invitation link'}</button><label>One-time invitation link<input aria-label="One-time invitation link" readOnly value={created.inviteUrl} onFocus={event=>event.currentTarget.select()}/></label><p className="text-xs text-muted">This link is shown only in this open panel and is not included in invitation history.</p></div>}
  <div className="flex flex-wrap items-center gap-2"><h5 className="font-semibold">Invitation history</h5><button type="button" className="secondary" disabled={busy||!!pendingCreate||!!pendingRevoke} onClick={()=>void loadInvitations()}>Load invitations</button></div>
  {page&&<><p className="text-xs text-muted">{page.invitations.length} invitation records loaded · 25 per page</p>{page.invitations.length?<ul className="grid gap-2">{page.invitations.map(item=><li key={item.inviteId} className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-line p-2"><span className="grid gap-1"><span className="break-all font-mono text-xs">Learner {item.learnerId}</span><span className="text-xs text-muted">{item.status} · created {item.createdAt} · expires {item.expiresAt}</span></span>{item.status==='pending'&&<button type="button" className="secondary" disabled={busy||!!pendingCreate||!!pendingRevoke||!cohort.active} onClick={()=>revoke(item.inviteId)}>Revoke invitation</button>}</li>)}</ul>:<p>No invitations found for this cohort.</p>}{page.nextAfter&&<button type="button" className="secondary justify-self-start" disabled={busy||!!pendingCreate||!!pendingRevoke} onClick={()=>void loadInvitations(true)}>Load more invitations</button>}</>}
  {pendingRevoke&&<div role="alert" className="rounded-[10px] border border-line p-3"><p>Revocation is unconfirmed. Retry the same request before starting another.</p><button type="button" className="secondary mt-2" disabled={busy} onClick={()=>void sendRevoke(pendingRevoke)}>Retry same revocation</button></div>}
  {busy&&<p role="status">Working with cohort invitations…</p>}<p role="status" className="text-sm text-muted">{message}</p>
 </section>;
}
