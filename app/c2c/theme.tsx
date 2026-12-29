'use client';

import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './ui'

type Theme = 'light'|'dark'
const clamp = (n:number)=>Math.max(0,Math.min(1,n))
const smooth = (n:number)=>{const p=clamp(n);return p*p*(3-2*p)}
export const reduced = ()=>matchMedia('(prefers-reduced-motion: reduce)').matches
export function useWaterTheme() {
  const [theme,setTheme]=useState<Theme>('light');
  const [wave,setWave]=useState<{ms:number,to:Theme,reduced:boolean}|null>(null);
  const frame=useRef(0), current=useRef(theme), locked=useRef(false), source=useRef<Theme>(theme);
  const apply=useCallback((next:Theme,save=false)=>{
    if(current.current!==next){current.current=next; document.documentElement.dataset.theme=next; setTheme(next)}
    if(save) try{localStorage.setItem('venture-theme',next)}catch{/* unavailable storage */}
  },[]);
  const instant=(next:Theme)=>{cancelAnimationFrame(frame.current);locked.current=false;setWave(null);apply(next,true)};
  useEffect(()=>{
    let next:Theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
    try { const saved=localStorage.getItem('venture-theme'); if(saved==='dark'||saved==='light')next=saved; } catch { /* unavailable storage */ }
    document.documentElement.dataset.theme=next;
    current.current=next;
    setTheme(next);
  },[]);
  const play=()=>{
    if(locked.current)return;
    locked.current=true;
    const from=current.current, to=from==='light'?'dark':'light', noMotion=reduced(), duration=noMotion?200:1200;
    const start=performance.now(); setWave({ms:0,to,reduced:noMotion});
    const tick=(now:number)=>{
      const ms=Math.min(duration,now-start);
      if(ms>=(noMotion?100:600))apply(to);
      if(ms>=duration){apply(to,true);locked.current=false;setWave(null);return}
      setWave({ms,to,reduced:noMotion});frame.current=requestAnimationFrame(tick)
    };
    frame.current=requestAnimationFrame(tick);
  };
  const frozen=useRef(false);
  const capture=(p:number)=>{if(!frozen.current)source.current=current.current;frozen.current=true;cancelAnimationFrame(frame.current);locked.current=false;const to=source.current==='light'?'dark':'light';const ms=p*1200;apply(ms>=600?to:source.current);setWave({ms,to,reduced:reduced()})};
  useEffect(()=>()=>cancelAnimationFrame(frame.current),[]);
  return {theme,wave,instant:(next:Theme)=>{frozen.current=false;instant(next)},play:()=>{frozen.current=false;play()},freeze:capture,busy:locked.current};
}
export type Water = ReturnType<typeof useWaterTheme>;
export function ThemeToggle({water}:{water:Water}) {
  const {wave,theme}=water;
  const ms=wave&&!wave.reduced?wave.ms:0;
  const moving=wave&&!wave.reduced;
  const pop=ms>0&&ms<180?1+.4*Math.sin(Math.PI*ms/180)+.09*Math.sin(4*Math.PI*ms/180):1;
  const travel=smooth(ms/250), offset=moving?28*(wave.to==='dark'?travel:1-travel):theme==='dark'?28:0;
  const iconTheme=moving?(ms<90?(wave.to==='dark'?'light':'dark'):wave.to):theme;
  const spin=ms<90?90*smooth(ms/90):-90*(1-smooth((ms-90)/90));
  return <button aria-label="Dark mode" aria-pressed={theme==='dark'} disabled={water.busy} onClick={water.play} className="relative grid h-11 w-14 shrink-0 place-items-center bg-transparent p-0 text-ink hover:bg-transparent"><span className="relative block h-7 w-14 rounded-full border-2 border-ink"><span className="absolute top-px left-px grid size-[22px] place-items-center rounded-full bg-ink text-bg" style={{transform:`translateX(${offset}px) scale(${pop})`}}><span style={{transform:`rotateY(${spin}deg)`}}><Icon name={iconTheme==='dark'?'moon':'sun'} size={15}/></span></span>{ms>0&&ms<420&&[120,220].map((r,i)=>{const p=clamp((ms-i*35)/385);return <span key={r} aria-hidden="true" className="pointer-events-none absolute top-1/2 -translate-1/2 rounded-full border-2 border-ink" style={{left:12+28*(wave?.to==='dark'?0:1),width:2*r*smooth(p),height:2*r*smooth(p),opacity:(1-p)**2}}/>})}</span></button>
}
export function WaterLayer({wave}:{wave:Water['wave']}) {
  if(!wave)return null;
  const {ms,to}=wave;
  const fill=`var(--${to}-bg)`, accent=`var(--${to}-accent)`;
  if(wave.reduced)return <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[100]" style={{background:'var(--wave-fill)',opacity:smooth(1-Math.abs(ms-100)/100),'--wave-fill':fill} as React.CSSProperties}/>;
  const w=window.innerWidth,h=window.innerHeight;
  // Both edges finish above the viewport before the theme token swap at 600ms.
  const crest=(x:number,t:number)=>{
    const progress=clamp((t-120)/472);
    const tilt=80*(x/w-.5)*Math.sin(progress*Math.PI);
    const rise=smooth((t-120-tilt)/472);
    return h+48-(h+106)*rise+40*Math.sin(x*2*Math.PI/480+t/145);
  };
  const drain=(x:number)=>h+32-(h+110)*smooth((ms-630)/552)+18*Math.sin(x*2*Math.PI/480+ms/150);
  const path=(time:number,foam=false)=>{
    const xs=Array.from({length:Math.ceil(w/16)+1},(_,i)=>Math.min(i*16,w));
    const top=xs.map(x=>`${x},${crest(x,time).toFixed(1)}`).join(' L');
    const bottom=xs.reverse().map(x=>`${x},${(foam?crest(x,time)+10:Math.max(crest(x,time),drain(x))).toFixed(1)}`).join(' L');
    return `M${top} L${bottom} Z`
  };
  return <svg aria-hidden="true" className="pointer-events-none fixed inset-0 z-[100] h-dvh w-full" viewBox={`0 0 ${w} ${h}`} style={{'--wave-fill':fill,'--wave-accent':accent} as React.CSSProperties}>
    {ms>=120&&ms<1200&&<><path d={path(ms)} fill="var(--wave-fill)"/><path d={path(ms-60,true)} fill="var(--wave-accent)"/></>}
    {Array.from({length:14},(_,i)=>{
      const start=180+i*26, age=ms-start, x=w*(.03+((i*7)%17)/18);
      if(age<0||age>600)return null;
      return <circle key={i} cx={x+((i%2?1:-1)*(18+i%4*9))*age/600} cy={crest(x,start)-(95+i%4*20)*age/600+195*(age/600)**2} r={2+i%6} opacity={smooth(age/70)*smooth((600-age)/180)} fill={['var(--wave-accent)','var(--highlight)','var(--wave-fill)'][i%3]}/>
    })}
  </svg>
}
