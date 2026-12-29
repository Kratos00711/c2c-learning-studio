import { useCallback, useEffect, useState } from 'react'
import HomeStory, { chapters, jumpChapter } from './story'
import { AboutPage, AuthPage, ContactPage, authErrors } from './public'
import StudioPortal, { commonStates, nav, useStudioData, type Workspace } from './portal'
import { ThemeToggle, WaterLayer, reduced, useWaterTheme } from './theme'
import { Badge, Brand, Button, Icon, Modal, field, overline } from './ui'

const publicNav=[{label:'Home',icon:'home',chapter:0},{label:'History',icon:'history',chapter:1},{label:'Teach',icon:'teach',chapter:2},{label:'How it works',icon:'works',chapter:3},{label:'About',icon:'about',path:'/about',chapter:5},{label:'Contact',icon:'contact',path:'/contact',chapter:6}];
const readPath=()=>window.location.pathname+window.location.search+window.location.hash;
const mockEmail='alex@example.com';
type Action=(path:string)=>void;
function NavAnchor({path,go,children,className='',label}:{path:string,go:Action,children:React.ReactNode,className?:string,label?:string}){
  return <a href={path} aria-label={label} className={className} onClick={e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();go(path)}}}>{children}</a>
}
function TopBar({portal,scrolled,go,water,workspace,switchWorkspace,email,signOut,command,drawer,menu,slashSearch,setSlashSearch}:{portal:boolean,scrolled:boolean,go:Action,water:ReturnType<typeof useWaterTheme>,workspace:Workspace,switchWorkspace:(w:Workspace)=>void,email:string,signOut:()=>void,command:()=>void,drawer:boolean,menu:()=>void,slashSearch:boolean,setSlashSearch:(enabled:boolean)=>void}){
  const [popover,setPopover]=useState('');
  return <header className={`fixed inset-x-0 top-0 z-40 flex h-[72px] items-center justify-between gap-2 border-b px-3 sm:px-7 lg:px-8 ${scrolled||portal?'border-line bg-bg':'border-transparent bg-bg/0'}`}>
    <div className="flex min-w-0 items-center gap-2"><button className="grid size-11 shrink-0 place-items-center rounded-[10px] hover:bg-surface md:hidden" aria-label={drawer?'Close menu':'Open menu'} aria-expanded={drawer} aria-controls="venture-sidebar" onClick={menu}><Icon name={drawer?'close':'menu'} size={21}/></button><NavAnchor path="/" go={go} label="c2c home" className="inline-flex min-h-11 items-center"><Brand compact={portal}/></NavAnchor>{!portal&&<span className="ml-4 hidden rounded-md border border-line px-2 py-0.5 font-mono text-xs uppercase text-muted lg:inline-flex"> PUBLIC BETA </span>}</div>
    {!portal?<div className="flex shrink-0 items-center gap-1 sm:gap-3"><NavAnchor className="hidden min-h-11 items-center rounded-[10px] px-3 text-sm font-bold hover:bg-surface min-[440px]:inline-flex" go={go} path="/auth">Log in</NavAnchor><NavAnchor className="inline-flex min-h-11 items-center rounded-[10px] bg-accent px-2.5 text-sm font-bold text-on-accent sm:px-4" go={go} path="/auth?tab=invite">Request invite</NavAnchor><ThemeToggle water={water}/></div>:<div className="flex min-w-0 items-center gap-1 sm:gap-2">
      <label className="flex min-h-11 items-center gap-1 rounded-[10px] border border-line bg-surface px-1.5 sm:px-2"><Icon name="branch" size={16}/><select aria-label="Workspace" className="max-w-[86px] bg-surface text-sm" value={workspace} onChange={e=>switchWorkspace(e.target.value as Workspace)}>{Object.keys(nav).map(w=><option key={w}>{w}</option>)}</select></label>
      <button className="flex size-11 items-center justify-center gap-2 rounded-[10px] hover:bg-surface sm:w-auto sm:px-2" aria-label="Search Studio screens" aria-keyshortcuts={slashSearch?'/':undefined} onClick={command}><Icon name="search" size={19}/><span className="hidden text-sm lg:inline">Search</span>{slashSearch&&<kbd aria-hidden="true" className="hidden rounded-md border border-line bg-surface px-2 py-0.5 font-mono text-sm sm:inline">/</kbd>}</button>
      <div className="relative"><button className="hidden size-11 place-items-center rounded-[10px] hover:bg-surface sm:grid" aria-label="Notifications" aria-expanded={popover==='notifications'} onClick={()=>setPopover(popover==='notifications'?'':'notifications')}><Icon name="bell" size={20}/></button>{popover==='notifications'&&<div className="absolute right-0 mt-1 w-60 rounded-[10px] border border-line bg-surface p-3 text-sm">No new notifications. <Badge>Mock</Badge></div>}</div>
      <div className="relative"><button className="grid size-11 place-items-center rounded-[10px] hover:bg-surface" aria-label="User menu" aria-expanded={popover==='user'} onClick={()=>setPopover(popover==='user'?'':'user')}><Icon name="user" size={20}/></button>{popover==='user'&&<div className="absolute right-0 mt-1 grid w-60 gap-2 break-words rounded-[10px] border border-line bg-surface p-3 text-sm"><strong>{email===mockEmail?'Alex Morgan':'Demo learner'}</strong><span>{email}</span><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={slashSearch} onChange={e=>setSlashSearch(e.target.checked)}/> Use / to open search</label><Button kind="secondary" onClick={()=>{setPopover('');signOut();go('/auth')}}>Sign out</Button></div>}</div><ThemeToggle water={water}/>
    </div>}
  </header>
}
function AnimatedSidebar({expanded,setExpanded,portal,workspace,screen,path,chapter,openScreen,go,chapterJump}:{expanded:boolean,setExpanded:(v:boolean)=>void,portal:boolean,workspace:Workspace,screen:string,path:string,chapter:number,openScreen:(s:string)=>void,go:Action,chapterJump:(i:number)=>void}){
  const row=(label:string,icon:string,index:number,active:boolean,action:()=>void)=><button key={label} aria-label={label} aria-current={active?'page':undefined} onClick={action} className={`group flex min-h-11 w-full items-center gap-4 whitespace-nowrap rounded-[10px] pl-[11px] text-left text-base font-medium hover:bg-surface ${active?'bg-surface text-accent-text':'text-muted hover:text-ink'}`}><span className="transition-transform group-hover:translate-x-0.5"><Icon name={icon}/></span><span className={`transition-[opacity,transform] duration-200 ${expanded?'translate-x-0 opacity-100':'-translate-x-2 opacity-0'}`} style={{transitionDelay:expanded?`${index*40}ms`:undefined}}>{label}</span></button>;
  return <>
    {expanded&&<button tabIndex={-1} aria-label="Dismiss navigation" onClick={()=>setExpanded(false)} className="fixed inset-x-0 top-[72px] bottom-0 z-20 bg-ink/25 md:hidden"/>}
    <aside id="venture-sidebar" className={`fixed top-[72px] bottom-0 left-0 z-30 flex flex-col overflow-x-hidden overflow-y-auto border-r border-line bg-bg px-3 py-3 transition-[width,transform,visibility] duration-[420ms] ease-[cubic-bezier(.2,.8,.2,1)] ${expanded?'visible w-72 translate-x-0':'invisible w-0 -translate-x-full md:visible md:w-[72px] md:translate-x-0'}`} onMouseEnter={()=>{if(matchMedia('(hover: hover) and (min-width: 768px)').matches)setExpanded(true)}} onMouseLeave={()=>{if(matchMedia('(hover: hover) and (min-width: 768px)').matches&&!document.activeElement?.matches(':focus-visible'))setExpanded(false)}} onFocus={e=>{if(e.target.matches(':focus-visible'))setExpanded(true)}} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)&&innerWidth>=768)setExpanded(false)}}>
      <button className="mb-4 grid size-11 shrink-0 place-items-center rounded-[10px] text-muted hover:bg-surface hover:text-ink" aria-label={expanded?'Collapse sidebar':'Expand sidebar'} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><Icon name={expanded?'close':'menu'} size={22}/></button>
      <nav aria-label={portal?`${workspace} screens`:'Public pages'} className="flex flex-col gap-1">
        {portal?nav[workspace].map(([label,icon],i)=>row(label,icon,i,screen===label,()=>{openScreen(label);setExpanded(false)})):publicNav.map(({label,icon,chapter:i,path:target},n)=>row(label,icon,n,target?path===target:path==='/'&&(chapter===i||(i===0&&chapter===4)),()=>{if(target)go(target);else chapterJump(i);if(innerWidth<768)setExpanded(false)}))}
        {!portal&&<div className="min-[440px]:hidden">{row('Log in','user',6,path==='/auth',()=>go('/auth'))}</div>}
      </nav>
      {!portal&&<nav aria-label="Story chapters" className="relative mt-6 flex flex-col border-t border-line pt-3"><span aria-hidden="true" className="pointer-events-none absolute top-[34px] bottom-[22px] left-[21px] w-0.5 bg-line"/>{chapters.map((c,i)=><button key={c.name} aria-label={`Chapter ${i+1}: ${c.name}`} aria-current={path==='/'&&chapter===i?'step':undefined} onClick={()=>{chapterJump(i);if(innerWidth<768)setExpanded(false)}} className="relative flex min-h-11 items-center gap-5 whitespace-nowrap rounded-[10px] pl-4 hover:bg-surface"><span className={`size-3 shrink-0 rounded-full border-2 ${path==='/'&&chapter===i?'border-accent-text bg-accent':path==='/'&&chapter>i?'border-muted bg-muted':'border-muted bg-bg'}`}/><span className={`font-mono text-sm transition-opacity ${expanded?'opacity-100':'opacity-0'}`}>{String(i+1).padStart(2,'0')} / {c.name}</span></button>)}</nav>}
      {portal&&<div className="mt-auto flex flex-col gap-1 pt-4" aria-label="Coming later">{['Jobs','Events','Credentials'].map(x=><span className="relative block" key={x} title="Coming later"><button aria-label={`${x}, coming later`} disabled className="flex min-h-11 w-full items-center gap-4 pl-[11px] text-muted"><Icon name="lock"/><span className={expanded?'':'opacity-0'}>{x}</span></button></span>)}</div>}
    </aside>
  </>
}
function DevPanel({water,setExpanded,chapterJump,go,showError,switchWorkspace,setState}:{water:ReturnType<typeof useWaterTheme>,setExpanded:(b:boolean)=>void,chapterJump:(i:number)=>void,go:Action,showError:(s:string)=>void,switchWorkspace:(w:Workspace)=>void,setState:(s:string)=>void}){
  const [open,setOpen]=useState(false);
  const line=(actions:[string,()=>void][])=> <div className="flex flex-wrap gap-1">{actions.map(([label,action])=><Button key={label} kind="secondary" onClick={action} className="px-2 font-mono">{label}</Button>)}</div>;
  return <div className="pointer-events-none fixed bottom-3 left-3 z-50 grid max-w-[calc(100vw-24px)] justify-items-start gap-1.5"><div id="dev-controls" hidden={!open} className="pointer-events-auto max-h-[74dvh] w-[475px] max-w-full space-y-2 overflow-auto rounded-2xl border border-line bg-surface p-3 shadow-[6px_6px_0_var(--hard-shadow)]">
    {line([['Light',()=>water.instant('light')],['Dark',()=>water.instant('dark')],['Sidebar open',()=>setExpanded(true)],['Sidebar closed',()=>setExpanded(false)]])}
    {line([...[0,25,50,75,100].map((n):[string,()=>void]=>[`Wave ${n}%`,()=>water.freeze(n/100)]),['Play wave',water.play]])}
    {line(chapters.map((_,i)=>[`Chapter ${i+1}`,()=>{if(i===0&&document.getElementById('venture-story'))jumpChapter(0);else chapterJump(i)}]))}
    {line([['About',()=>go('/about')],['Contact',()=>go('/contact')],['Auth (log in)',()=>go('/auth')],['Auth (request invite)',()=>go('/auth?tab=invite')]])}
    <label className="grid gap-1 font-mono text-sm">Auth error<select className={field} value="" onChange={e=>showError(e.target.value)}><option value="">Choose an error to show</option>{authErrors.map(x=><option key={x}>{x}</option>)}</select></label>
    {line((Object.keys(nav) as Workspace[]).map(w=>[w,()=>{go('/portal');switchWorkspace(w)}]))}
    <label className="grid gap-1 font-mono text-sm">States<select className={field} value="" onChange={e=>{go('/portal');setState(e.target.value)}}><option value="">Preview a screen state</option>{commonStates.map(x=><option key={x}>{x}</option>)}</select></label>
  </div><button aria-expanded={open} aria-controls="dev-controls" onClick={()=>setOpen(!open)} className="pointer-events-auto inline-flex h-11 items-center gap-1.5 rounded-[10px] border border-line bg-surface px-2 font-mono text-xs font-bold text-muted hover:text-ink"><span className="size-1.5 bg-accent-text"/>DEV <span aria-hidden="true">{open?'−':'+'}</span></button></div>
}
function CommandPalette({close,choose}:{close:()=>void,choose:(workspace:Workspace,screen:string)=>void}){
  const [query,setQuery]=useState('');
  const results=(Object.keys(nav) as Workspace[]).flatMap(w=>nav[w].map(([name,icon])=>({w,name,icon}))).filter(r=>`${r.w} ${r.name}`.toLowerCase().includes(query.toLowerCase()));
  return <Modal title="Search Studio screens" close={close}><input className={field} autoFocus aria-label="Search screens" placeholder="Try Feedback or Review…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&results[0])choose(results[0].w,results[0].name)}}/><ul className="mt-3">{results.map(r=><li key={`${r.w}-${r.name}`}><Button kind="plain" className="w-full justify-start" onClick={()=>choose(r.w,r.name)}><Icon name={r.icon} size={17}/>{r.name}<span className="ml-auto font-mono text-xs text-muted">{r.w}</span></Button></li>)}</ul>{!results.length&&<p className="mt-4">No matching screens.</p>}</Modal>
}
export default function App(){
  const [url,setUrl]=useState(readPath),[scrolled,setScrolled]=useState(scrollY>40),[expanded,setExpanded]=useState(false),[chapter,setChapter]=useState(0),[email,setEmail]=useState(''),[workspace,setWorkspace]=useState<Workspace>('Student'),[screen,setScreen]=useState('Today'),[devState,setDevState]=useState('Default'),[authError,setAuthError]=useState(''),[command,setCommand]=useState(false);
  const [slashSearch,setSlashSearch]=useState(true);
  const water=useWaterTheme(), data=useStudioData();
  const path=url.split(/[?#]/)[0],portal=path==='/portal';
  const go=useCallback((target:string)=>{
    if(readPath()!==target)history.pushState({},'',target);
    setUrl(target);setExpanded(false);
    if(target.includes('#'))requestAnimationFrame(()=>document.getElementById(target.split('#')[1])?.scrollIntoView());
    else window.scrollTo({top:0,behavior:'instant'});
  },[]);
  useEffect(()=>{
    const pop=()=>{setUrl(readPath());setExpanded(false)}, scroll=()=>setScrolled(scrollY>40);
    addEventListener('popstate',pop);addEventListener('scroll',scroll,{passive:true});
    return()=>{removeEventListener('popstate',pop);removeEventListener('scroll',scroll)};
  },[]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'&&!command)setExpanded(false);
      if(!portal||!slashSearch||command||e.key!=='/'||e.ctrlKey||e.metaKey||e.altKey||e.defaultPrevented||e.isComposing||e.repeat)return;
      const target=e.target;
      if(target instanceof HTMLElement&&(target.isContentEditable||target.closest('input, textarea, select, [role="textbox"], [role="combobox"]')))return;
      if(document.querySelector('dialog[open]'))return;
      e.preventDefault();setCommand(true);
    };addEventListener('keydown',key);return()=>removeEventListener('keydown',key);
  },[portal,command,slashSearch]);
  const switchWorkspace=(w:Workspace)=>{setWorkspace(w);setScreen(nav[w][0][0]);setDevState('Default');window.scrollTo({top:0,behavior:'instant'})};
  const openScreen=(s:string)=>{setScreen(s);setDevState('Default');window.scrollTo({top:0,behavior:'instant'})};
  const chapterJump=(i:number)=>{if(path!=='/'){go('/');requestAnimationFrame(()=>requestAnimationFrame(()=>jumpChapter(i)))}else if(i===0)window.scrollTo({top:0,behavior:reduced()?'instant':'smooth'});else jumpChapter(i)};
  const signOut=()=>{setEmail('');setCommand(false);switchWorkspace('Student')};
  return <>
    <a href="#main-content" className="fixed top-2 left-2 z-[110] -translate-y-28 rounded-[10px] bg-surface p-3 focus:translate-y-0">Skip to content</a>
    <TopBar {...{portal,scrolled,go,water,workspace,switchWorkspace,signOut,slashSearch,setSlashSearch}} email={email||mockEmail} command={()=>setCommand(true)} drawer={expanded} menu={()=>setExpanded(!expanded)}/>
    <AnimatedSidebar {...{expanded,setExpanded,portal,workspace,screen,path,chapter,openScreen,go,chapterJump}}/>
    <main id="main-content" tabIndex={-1} className={`min-h-dvh md:ml-[72px] ${path==='/'?'':'pt-[72px]'}`}>
      {path==='/about'?<AboutPage go={go}/>:path==='/contact'?<ContactPage go={go}/>:path==='/auth'?<AuthPage go={go} invite={url.includes('tab=invite')} error={authError} clearError={()=>setAuthError('')} signIn={e=>{setEmail(e);switchWorkspace('Student');go('/portal')}} signOut={signOut}/>:portal?<StudioPortal {...{workspace,screen,data}} email={email||mockEmail} state={devState} reset={()=>setDevState('Default')} open={openScreen}/>:<HomeStory go={go} onChapter={setChapter} wave={water.wave}/>}
    </main>
    {portal&&command&&<CommandPalette close={()=>setCommand(false)} choose={(w,s)=>{switchWorkspace(w);openScreen(s);setCommand(false)}}/>}
    <DevPanel {...{water,setExpanded,chapterJump,go,switchWorkspace}} showError={e=>{go('/auth');setAuthError(e)}} setState={setDevState}/>
    <WaterLayer wave={water.wave}/>
  </>
}
