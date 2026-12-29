import { useState, type FormEvent } from 'react'
import { Button, Field, Icon, field, overline, panel } from './ui'
import { Console, Footer, GeometricArt } from './story'

type Go=(path:string)=>void;
const loop=[
  ['Lesson','Start with a focused explanation and an example you can take apart.'],
  ['Quiz','Check the concept before moving on to the work.'],
  ['Lab','Make something with the concept and explain your decisions.'],
  ['Human review','A reviewer reads the submission and writes specific feedback.'],
  ['Grade release','The Studio releases its reviewed score and feedback together.'],
];
const faqs=[
  ['Who can use c2c?', 'The prototype is built for students and organisations that run hands-on learning programmes.'],
  ['Is it invite-only?', 'Yes. Accounts are invite-only during development. The invite form demonstrates the flow but does not send a request.'],
  ['Who reviews my work?', 'In the intended workflow, an organisation’s reviewers read each lab submission. This prototype uses local sample records.'],
  ['Are student profiles public?', 'No. Student profiles are private by default.'],
  ['Can I upload files or run code?', 'Not yet. Text submissions are the only available lab format in the prototype.'],
  ['Does c2c issue credentials?', 'No. Formal completion, credentials, public verification and hiring are not available.']
];
export function AboutPage({go}:{go:Go}) {
  return <div className="mx-auto max-w-6xl px-5 sm:px-10">
    <header className="border-b border-line pb-10 pt-12 sm:pb-16 sm:pt-20"><p className={`${overline} text-accent-text`}>05 / About c2c</p><h1 className="mt-4 max-w-[15ch] text-[clamp(45px,8vw,92px)] leading-[.98] tracking-[-.055em]">Good learning leaves something behind<span className="text-accent-text">.</span></h1></header>
    <div className="grid gap-4 border-b border-line py-10 sm:grid-cols-[1fr_2.8fr]"><p className={`${overline} text-muted`}>01 / Our story</p><div className="max-w-[680px] space-y-4"><p>c2c is a learning studio for people who would rather make something than watch another hour of video.</p><p>Organisations bring the lessons and reviewers. Students bring their curiosity and practise on real briefs. We make the route from a first attempt to useful feedback easier to follow.</p></div></div>
    <section className="border-b border-line py-10"><h2 className="mb-5 text-[32px] leading-[38px]">Principles</h2>{['Make before you memorise.','Feedback belongs to the learner.','Human judgement matters.','Be clear about what works and what doesn’t.'].map((s,i)=><p className="flex gap-5 border-t border-line py-4 font-mono text-sm" key={s}><span className="text-accent-text">0{i+1}</span>{s}</p>)}</section>
    <section className="grid gap-4 border-b border-line py-10 sm:grid-cols-[1fr_2.8fr]"><p className={`${overline} text-muted`}>02 / How we teach</p><ol className="grid gap-3">{loop.map(([title,copy],i)=><li key={title} className="flex gap-4"><span className="font-mono text-sm text-accent-text">0{i+1}</span><div><h3 className="text-[22px] leading-7">{title}</h3><p className="text-muted">{copy}</p></div></li>)}</ol></section>
    <section className="border-b border-line py-10"><h2 className="mb-5 text-[32px] leading-[38px]">The people behind the studio</h2><div className="grid grid-cols-2 gap-4 sm:grid-cols-3">{[0,1,2].map(i=><figure key={i}><GeometricArt index={i}/><figcaption className="mt-3 font-mono text-sm">[name] <span className="text-muted">[role]</span></figcaption></figure>)}</div></section>
    <section className="py-10"><h2 className="mb-5 text-[32px] leading-[38px]">Questions we get</h2>{faqs.map(([q,a])=><div className="border-t border-line" key={q}><Faq q={q} a={a}/></div>)}</section>
    <section id="privacy" className={`${panel} scroll-mt-24`}><h2 className="text-[22px]">Privacy and safety</h2><p>Student profiles are private by default. This prototype uses mock records; do not enter real credentials or private submissions.</p></section>
    <section id="terms" className="scroll-mt-24 py-8"><h2 className="text-[22px]">Prototype terms</h2><p>This is a demonstration, not a live learning, certification, or hiring service.</p></section><Footer go={go}/>
  </div>
}
function Faq({q,a}:{q:string,a:string}) {
  const [open,set]=useState(false),id=`faq-${q.replace(/\W+/g,'-')}`;
  return <><button aria-expanded={open} aria-controls={id} className="flex min-h-[52px] w-full items-center justify-between gap-4 text-left font-semibold" onClick={()=>set(!open)}>{q}<span className="font-mono text-accent-text">{open?'−':'+'}</span></button><div id={id} aria-hidden={!open} className={`grid transition-[grid-template-rows] duration-300 ${open?'grid-rows-[1fr]':'grid-rows-[0fr]'}`}><div className="overflow-hidden"><p className="pb-4 text-muted">{a}</p></div></div></>
}
const validEmail=(email:string)=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const wait=()=>new Promise(resolve=>setTimeout(resolve,550));
const initialContact={name:'',email:'',topic:'',message:''};
export function ContactPage({go}:{go:Go}) {
  const [values,set]=useState(initialContact),[errors,setErrors]=useState<Partial<typeof initialContact>>({}),[status,setStatus]=useState('');
  const update=(k:keyof typeof values,v:string)=>{set({...values,[k]:v});setErrors({...errors,[k]:undefined});if(status==='done')setStatus('')};
  const submit=async(e:FormEvent)=>{
    e.preventDefault();if(status==='sending')return;
    const errors={name:values.name.trim()?'':'Enter your name.',email:validEmail(values.email)?'':'Enter a valid email address.',topic:values.topic?'':'Select a topic.',message:values.message.trim()?'':'Enter a message.'};setErrors(errors);
    if(Object.values(errors).some(Boolean))return;setStatus('sending');await wait();setStatus('done');
  };
  return <div className="mx-auto max-w-6xl px-5 sm:px-10"><header className="border-b border-line py-12"><p className={`${overline} text-accent-text`}>06 / Open a line</p><h1 className="mt-3 text-[clamp(42px,7vw,76px)] leading-none tracking-[-.05em]">Contact c2c.</h1></header>
    <div className="grid gap-8 py-8 lg:grid-cols-2"><form noValidate onSubmit={submit} className="grid content-start gap-4">
      <Field label="Name" error={errors.name}><input className={field} value={values.name} aria-invalid={!!errors.name} onChange={e=>update('name',e.target.value)} autoComplete="name"/></Field>
      <Field label="Email" error={errors.email}><input className={field} type="email" value={values.email} aria-invalid={!!errors.email} onChange={e=>update('email',e.target.value)} autoComplete="email"/></Field>
      <Field label="Topic" error={errors.topic}><select className={field} value={values.topic} aria-invalid={!!errors.topic} onChange={e=>update('topic',e.target.value)}><option value="">Choose a topic</option><option>Learning</option><option>Teaching with c2c</option><option>Support</option><option>Something else</option></select></Field>
      <Field label="Message" error={errors.message} help={`${values.message.length} / 1000 characters`}><textarea className={field} rows={6} maxLength={1000} value={values.message} aria-invalid={!!errors.message} onChange={e=>update('message',e.target.value)}/></Field>
      <p className="text-sm text-muted">Prototype only. No email is sent.</p><Button type="submit" disabled={status==='sending'} className="justify-self-start">{status==='sending'?'Sending…':'Send'} <Icon name="arrow" size={16}/></Button>
      {status==='done'&&<p role="status" className="text-accent-text">Thanks, we will reply soon. <span className="text-muted">(Demo confirmation only.)</span></p>}
    </form><div className="space-y-5"><div className={`${panel} font-mono text-sm leading-7`}><p className="text-accent-text">// contact card</p><p>email: [email]<br/>city: [city]<br/>response: [response time]</p><p>Replies within [x] working days</p></div><Console tab="terminal" lines={['$ contact --us',`> name: ${values.name}`,`> email: ${values.email}`,`> topic: ${values.topic}`,`> message: ${values.message}`]}/></div></div><Footer go={go}/></div>
}
export const authErrors=['Sign in with an invited account.','Sign in with your authenticator code for staff or admin access.','Too many requests. Try again in a minute.','The development service is temporarily unavailable.','Sign in again to continue.'];
export function AuthPage({go,invite,error,clearError,signIn,signOut}:{go:Go,invite:boolean,error:string,clearError:()=>void,signIn:(email:string)=>void,signOut:()=>void}) {
  const [name,setName]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[code,setCode]=useState(''),[role,setRole]=useState('Student'),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[local,setLocal]=useState(''),[done,setDone]=useState(false);
  const submit=async(e:FormEvent)=>{
    e.preventDefault();if(busy)return;clearError();setDone(false);
    if(!validEmail(email)||(!invite&&!password)|| (invite&&!name.trim())) {setLocal(invite?'Enter your name and a valid email.':authErrors[0]);return}
    if(!invite&&((/(staff|admin)/i.test(email)||code)&&code.length!==6)){setLocal(authErrors[1]);return}
    setLocal('');setBusy(true);await wait();setBusy(false);if(invite)setDone(true);else signIn(email);
  };
  return <div className="mx-auto grid max-w-6xl items-start gap-8 px-5 py-12 sm:px-10 lg:grid-cols-[1fr_.9fr] lg:gap-14">
    <div className="order-2 lg:order-1"><p className={`${overline} mb-4 text-accent-text`}>c2c / AUTH CONSOLE</p><Console tab="auth.py" lines={invite?['def request_invite():',`    name = "${name}"`,`    email = "${email}"`,`    role = "${role}"`]:['def login():',`    email = "${email}"`,`    password = "${'•'.repeat(Math.min(password.length,20))}"`,`    authenticator = "${'•'.repeat(code.length)}"`,'    return studio_shell()']}/></div>
    <section className="order-1 lg:order-2"><p className={`${overline} text-accent-text`}>Prototype access</p><h1 className="mb-4 mt-2 text-[48px] leading-[1.04] tracking-tight">{invite?'Request invite.':'Log in.'}</h1>
      <div aria-label="Account views" className="mb-5 flex gap-2" role="group">{['Log in','Request invite'].map((tab,i)=><Button key={tab} aria-pressed={invite===(i===1)} kind={invite===(i===1)?'primary':'secondary'} disabled={busy} onClick={()=>{clearError();setLocal('');setDone(false);go(i===1?'/auth?tab=invite':'/auth')}}>{tab}</Button>)}</div>
      <form onSubmit={submit} noValidate className="grid gap-4">
        {invite&&<Field label="Name"><input className={field} value={name} onChange={e=>setName(e.target.value)} autoComplete="name"/></Field>}
        <Field label="Email"><input className={field} type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" placeholder="learner@example.com"/></Field>
        {invite?<><Field label="I am a"><select className={field} value={role} onChange={e=>setRole(e.target.value)}><option>Student</option><option>Organisation</option></select></Field><Field label="Short message"><textarea className={field} rows={3} maxLength={500} value={message} onChange={e=>setMessage(e.target.value)}/></Field><p className="text-sm text-muted">Accounts are invite-only during development.</p></>:<><Field label="Password"><input className={field} type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password"/></Field><Field label="Authenticator code for staff and admins" help="Only needed for staff and admin accounts"><input className={field} inputMode="numeric" value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,6))} autoComplete="one-time-code"/></Field><p className="text-sm text-muted">Mock sign-in: use a sample email and any demo password. Do not enter real credentials.</p></>}
        {(error||local)&&<p className="rounded-[10px] border border-muted bg-surface p-3 text-sm" role="alert" aria-live="assertive">{error||local}</p>}{done&&<p role="status" className="text-accent-text">Invite request preview complete. Nothing was sent.</p>}
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy?'Working…':invite?'Request invite':'Log in'}</Button>{!invite&&<Button kind="secondary" onClick={()=>{setPassword('');setCode('');signOut();setLocal(authErrors[4])}}>Sign out</Button>}</div>
      </form>
    </section>
  </div>
}
