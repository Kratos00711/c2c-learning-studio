'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Icon, overline } from './ui'
import { reduced, type Water } from './theme'

export const chapters=[
  {name:'Prologue',tab:'start.py',range:[0,.12],y:-24,x:8,s:.8,code:['# c2c / field notes','', 'def start():','    print("Learn by building.")','','start()']},
  {name:'History',tab:'history.py',range:[.12,.30],y:-8,x:4,s:.88,code:['# c2c field notes','', '# Timeline coming after verification','prototype()','learn()','iterate()']},
  {name:'Teach',tab:'teach.py',range:[.30,.50],y:14,x:-4,s:.89,code:['# The learning loop','lesson()  >  quiz()','lab()     >  review()','release()']},
  {name:'How it works',tab:'roles.py',range:[.50,.68],y:0,x:0,s:1.1,code:['class Student:','    learn(); practise(); read_feedback()','class Studio:','    build(); review(); release_grade()','class Admin:','    manage_orgs(); support(); audit()']},
  {name:'Proof',tab:'proof.py',range:[.68,.82],y:6,x:2,s:.9,code:['# Portfolio placeholders','print("we have done this work")']},
  {name:'About',tab:'about.md',range:[.82,.92],y:-7,x:3,s:.6,code:['# The c2c principle','Build something useful.','Give feedback that helps.','Leave the next step clear.']},
  {name:'Contact',tab:'terminal',range:[.92,1],y:0,x:0,s:.83,code:['$ contact --us','> name:','> email:','> message:','_']}
];
export const chapterAt=(p:number)=>chapters.reduce((active,c,i)=>p>=c.range[0]?i:active,0);
export function jumpChapter(i:number){
  const story=document.getElementById('venture-story');
  if(story){const [a,b]=chapters[i].range;window.scrollTo({top:story.getBoundingClientRect().top+window.scrollY+(story.offsetHeight-window.innerHeight)*(a+b)/2,behavior:reduced()?'instant':'smooth'})}
}
function Syntax({line,reverse=false}:{line:string,reverse?:boolean}) {
  if(line.trimStart().startsWith('#'))return <span className={reverse?'text-code-comment':'text-muted'}>{line}</span>;
  return <>{line.split(/("[^"]*"?|\b(?:def|class|return|print|True|None)\b)/g).map((part,i)=><span key={i} className={part.startsWith('"')?'rounded-sm bg-code-bg text-highlight':i%2?(reverse?'text-code-key':'text-accent-text'):undefined}>{part}</span>)}</>;
}
export function Console({tab,lines,children,hero=false}:{tab:string,lines:string[],children?:ReactNode,hero?:boolean}) {
  return <div className={`flex w-full flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-[9px_9px_0_var(--hard-shadow)] ${hero?'min-h-[270px] lg:min-h-[400px]':''}`}>
    <div className="flex min-h-11 items-center justify-between gap-2 border-b border-line bg-surface px-3 sm:px-4">
      <div className="flex shrink-0 gap-1.5" aria-hidden="true"><i className="size-2.5 rounded-full bg-ink"/><i className="size-2.5 rounded-full bg-muted"/><i className="size-2.5 rounded-full bg-line"/></div>
      <span className="truncate font-mono text-sm text-muted">c2c / workspace</span><span aria-hidden="true" className="font-mono text-sm text-muted">···</span>
    </div>
    <div className="flex min-h-9 items-stretch border-b border-line bg-bg font-mono text-sm">
      <span className="flex min-w-0 items-center gap-2 border-r border-line bg-surface px-3 text-accent-text"><Icon name="works" size={15}/><span className="truncate">{tab}</span></span>
      <span className="hidden items-center px-3 text-muted sm:flex">README.md</span>
    </div>
    <div className="flex-1 px-3 py-4 sm:px-5 sm:py-6">
      {lines.map((line,i)=><div className="grid grid-cols-[24px_minmax(0,1fr)] gap-2 font-mono text-[12px] leading-[19px] sm:grid-cols-[28px_minmax(0,1fr)] sm:gap-4 sm:text-[15px] sm:leading-6" key={i}><span className="select-none text-muted" aria-hidden="true">{String(i+1).padStart(2,'0')}</span><code className="min-w-0 whitespace-pre-wrap break-words"><Syntax line={line}/>{i===lines.length-1&&<span aria-hidden="true" className="ml-0.5 inline-block h-[1em] w-[.52em] translate-y-0.5 animate-[caret_1.1s_steps(1,end)_infinite] bg-accent-text"/>}</code></div>)}
      {children}
    </div>
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-2 border-t border-line bg-bg px-3 font-mono text-xs text-muted sm:px-4"><span className="inline-flex items-center gap-2"><Icon name="branch" size={13}/>main</span><span>Ln 12, Col 4 · UTF-8 · c2c.studio</span></div>
  </div>
}
export function GeometricArt({index=0,label}:{index?:number,label?:string}) {
  return <div className="overflow-hidden rounded-[10px] border border-line bg-bg"><svg aria-hidden="true" viewBox="0 0 160 100" className="block h-auto w-full"><path d="M0 50H160 M80 0V100 M0 25H160 M0 75H160 M40 0V100 M120 0V100" stroke="var(--line)"/>{index%3===0?<><circle cx="80" cy="50" r="33" fill="var(--accent)"/><rect x="72" y="32" width="42" height="42" fill="var(--ink)"/></>:index%3===1?<><path d="M39 70a41 41 0 0 1 82 0z" fill="var(--highlight)"/><circle cx="80" cy="49" r="14" fill="var(--ink)"/></>:<><rect x="48" y="18" width="64" height="64" rx="5" fill="var(--ink)" transform="rotate(12 80 50)"/><circle cx="80" cy="50" r="27" fill="none" stroke="var(--accent)" strokeWidth="10"/></>}</svg>{label&&<div className="border-t border-line px-2 py-1 font-mono text-xs">{label}</div>}</div>
}
const narratives=[
  ['THE LEARNING STUDIO','Learn by building real things.','c2c is a learning studio where organisations teach, students practise, and staff can review work.'],
  ['01 / HISTORY','Built one commit at a time.','A small idea: make the work of learning feel more like the work itself. The project timeline will be added when verified.'],
  ['02 / TEACH','From lesson to release.','A short lesson starts the loop. A quiz checks understanding. Then the lab gives learners something real to make.'],
  ['03 / HOW IT WORKS','Three roles. One workflow.','Students make things. Studios teach and review. Administrators look after the workspace.'],
  ['04 / PROOF','Show the work.','A space for real examples, with three replaceable previews for now.'],
  ['05 / ABOUT','A studio, not a streaming service.',"We’re building a place for practice, useful feedback, and a clear next step."],
  ['06 / CONTACT','Open a line.','Ask about a cohort, the platform, or how your organisation can teach with c2c.'],
];
export function Footer() {
  return <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-5 text-sm text-muted"><span className="font-mono">c2c / LEARNING STUDIO</span><span>Policies and support are being prepared.</span></footer>
}
export default function HomeStory({go,onChapter,wave}:{go:(path:string)=>void,onChapter:(i:number)=>void,wave:Water['wave']}) {
  const ref=useRef<HTMLElement>(null);
  const [p,setP]=useState(0);
  const [flat,setFlat]=useState(true), [motionReduced,setMotionReduced]=useState(true);
  useEffect(()=>{
    let id=0;
    const measure=()=>{id=0;const el=ref.current;if(!el)return;const next=Math.min(1,Math.max(0,-el.getBoundingClientRect().top/Math.max(1,el.offsetHeight-innerHeight)));setP(next);onChapter(chapterAt(next))};
    const schedule=()=>{if(!id)id=requestAnimationFrame(measure)};
    const resize=()=>{const noMotion=reduced();setMotionReduced(noMotion);setFlat(innerWidth<768||noMotion);schedule()};
    const media=matchMedia('(prefers-reduced-motion: reduce)'); media.addEventListener('change',resize);
    resize();measure();addEventListener('scroll',schedule,{passive:true});addEventListener('resize',resize);
    return ()=>{cancelAnimationFrame(id);removeEventListener('scroll',schedule);removeEventListener('resize',resize);media.removeEventListener('change',resize)};
  },[onChapter]);
  const i=chapterAt(p), c=chapters[i], next=chapters[Math.min(i+1,6)], f=(p-c.range[0])/(c.range[1]-c.range[0]), mix=Math.max(0,(f-.75)*4);
  const camera=(k:'x'|'y'|'s')=>c[k]+(next[k]-c[k])*mix;
  const [label,title,copy]=narratives[i];
  const text=c.code.join('\n'), firstBeat=c.code.slice(0,4).join('\n').length, reveal=i===0?Math.round(firstBeat+(text.length-firstBeat)*f):Math.round(text.length*f);
  const t=wave&&!wave.reduced?wave.ms/1200:0, bob=t>0?Math.sin(t*4*Math.PI)*Math.sin(t*Math.PI)*14:0;
  return <>
    <section ref={ref} id="venture-story" aria-label="c2c scroll story" className="relative h-[600dvh]">
      <div className="sticky top-0 isolate flex h-dvh min-h-[510px] flex-col justify-between overflow-hidden pt-[72px]">
        <div className="relative mx-auto grid min-h-0 w-full max-w-[1600px] flex-1 items-center px-6 sm:px-10 lg:grid-cols-[.92fr_1.08fr] lg:gap-2 lg:px-[5.6%] 2xl:px-[6.3%]">
          <div className="relative z-10 self-end pt-3 lg:self-center lg:pt-0">
            <div className={`${overline} mb-4 flex items-center gap-2.5 text-accent-text sm:mb-6`}><span className="size-2.5 bg-accent" aria-hidden="true"/>{label}</div>
            {i===0?<h1 className="font-display text-[clamp(43px,8vw,58px)] leading-[.99] tracking-[-.065em] lg:text-[clamp(62px,6.05vw,96px)]"><span className="block">Learn by</span><span className="block">building</span><span className="block text-accent-text">real things.</span></h1>:<h2 className="max-w-[12ch] text-[clamp(40px,5.2vw,76px)] leading-[1.02] tracking-[-.06em]">{title}</h2>}
            <p className="mt-4 max-w-[365px] text-[15px] leading-[22px] text-muted sm:text-[17px] sm:leading-7 lg:mt-7">{copy}</p>
            <div className="mt-4 flex flex-wrap gap-2 lg:mt-7">
              {i===0?<><Button onClick={()=>go('/studio')}>Open workspace <Icon name="diagonal" size={16}/></Button><Button kind="plain" onClick={()=>jumpChapter(3)}>How it works <Icon name="down" size={16}/></Button></>:i===5?<Button onClick={()=>go('/about')}>About c2c <Icon name="diagonal" size={16}/></Button>:i===6?<><p className="max-w-[365px] text-sm text-muted">For private learner or organisation support, sign in to your workspace and send a request there.</p><Button aria-label="Open workspace to contact support" onClick={()=>go('/contact')}>Open workspace to contact support <Icon name="diagonal" size={16}/></Button><Button kind="plain" onClick={()=>go('/studio')}>Open workspace</Button></>:null}
            </div>
          </div>
          <div className="relative isolate mt-5 grid min-h-0 place-items-center self-center pb-4 lg:mt-0 lg:pb-0 [perspective:1400px]">
            <svg aria-hidden="true" viewBox="0 0 680 570" className="pointer-events-none absolute top-1/2 left-1/2 z-[-1] w-[112%] max-w-none -translate-1/2 overflow-visible">
              <path d="M20 100H660M20 170H660M20 240H660M20 310H660M20 380H660M20 450H660M20 520H660M60 70V530M130 70V530M200 70V530M270 70V530M340 70V530M410 70V530M480 70V530M550 70V530M620 70V530" fill="none" stroke="var(--line)" strokeDasharray="2 8"/>
              <circle cx="431" cy="253" r="196" fill="none" stroke="var(--line)" strokeWidth="30" transform={`translate(0 ${flat?0:-p*104})`}/>
              <rect x="141" y="178" width="307" height="278" rx="10" fill="var(--line)" transform={`translate(0 ${flat?0:p*72}) rotate(-12 294 317)`}/>
              <path d="M360 469a121 121 0 0 1 242 0z" fill="var(--surface)" stroke="var(--line)" transform={`translate(0 ${flat?0:-p*52}) rotate(-14 481 469)`}/>
              <circle cx="550" cy="105" r="53" fill="var(--surface)" stroke="var(--line)" transform={`translate(0 ${flat?0:p*94})`}/>
              <path d="M571 79v27m-13-13h26M67 409v30m-15-15h30M562 485v24m-12-12h24" fill="none" stroke="var(--accent-text)" strokeWidth="1.5"/>
              <rect x="592" y="392" width="13" height="13" fill="var(--highlight)" transform="rotate(14 599 399)"/>
            </svg>
            <div className="relative w-full max-w-[760px] origin-center will-change-transform" style={{transform:motionReduced?'none':`translate(${i===5&&!flat?20:0}px, ${bob}px) rotateY(${camera('y')*(flat?.22:1)}deg) rotateX(${camera('x')*(flat?.2:1)}deg) rotateZ(${bob/7}deg) scale(${flat?1:Math.min(1.06,camera('s')*1.17)})`}}>
              <Console hero tab={c.tab} lines={text.slice(0,reveal).split('\n')}>
                {i===0&&<div className="mt-4 border-t border-dashed border-line pl-2 pt-3 font-mono text-xs leading-5 text-muted sm:pl-11 sm:text-sm"><span className="text-accent-text">›</span> output <span className="ml-2 text-ink">Hello, builder.</span></div>}
                {(i===2||i===4)&&f>.28&&<div className="mt-2 grid grid-cols-3 gap-2 transition-transform duration-300" style={{transform:`translateY(${flat?0:Math.max(0,(.65-f)*26)}px)`}}>{[0,1,2].map(n=><GeometricArt index={n} key={n} label={i===4?`[preview ${n+1}]`:undefined}/>)}</div>}
              </Console>
              {i===0&&<span className="absolute -right-2 -bottom-3 hidden items-center gap-2 rounded-md border border-ink bg-highlight px-3 py-1.5 font-mono text-xs text-on-accent sm:inline-flex"><span className="size-1.5 rounded-full bg-on-accent"/> HUMAN REVIEW WORKFLOWS</span>}
            </div>
          </div>
        </div>
        <div className="relative z-10 mx-6 grid min-h-[57px] shrink-0 grid-cols-[1fr_auto] items-center gap-3 border-t border-line font-mono text-xs sm:mx-10 lg:mx-[5.6%] lg:grid-cols-[1fr_auto_1fr]">
          <span className="flex items-center gap-2"><span className="text-accent-text">0{i+1} / 07</span><span className="hidden uppercase text-muted sm:inline">{chapters[i].name}</span></span><button onClick={()=>i<6?jumpChapter(i+1):window.scrollTo({top:document.body.scrollHeight,behavior:reduced()?'instant':'smooth'})} className="flex min-h-11 items-center gap-2 bg-transparent p-0 text-ink uppercase hover:bg-transparent"><Icon name="down" size={16}/> Scroll to explore</button><span className="hidden justify-self-end text-muted lg:inline">EST. FOR THE CURIOUS <span className="ml-2 text-accent-text">[ + ]</span></span>
        </div>
        <div aria-hidden="true" className="absolute top-[96px] right-2 bottom-[72px] w-px bg-line lg:right-4"><div className="w-px bg-accent-text" style={{height:`${p*100}%`}}/></div>
      </div>
    </section>
    <div className="mx-auto max-w-[1520px] px-6 sm:px-10 lg:px-[5.6%]"><section className="my-12 flex flex-wrap items-center justify-between gap-5 rounded-2xl bg-accent px-6 py-10 text-on-accent sm:px-10"><div><p className={overline}>END OF FIELD NOTES</p><h2 className="text-[clamp(40px,6vw,72px)] leading-none tracking-tight">Ready to build?</h2></div><Button kind="secondary" onClick={()=>go('/studio')}>Open workspace <Icon name="diagonal" size={16}/></Button></section><Footer/></div>
  </>
}
