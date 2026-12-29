import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode, type RefObject } from 'react'

const icons: Record<string,string> = {
  home:'M3 10l9-7 9 7v10H3z M9 20v-6h6v6', history:'M3 12a9 9 0 1 1 2.6 6.4 M3 5v7h7 M12 7v5l3 2', teach:'M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3z M12 7v14', works:'M8 6l-6 6 6 6 M16 6l6 6-6 6 M14 4l-4 16', about:'M12 11v6 M12 7h.01 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0', contact:'M3 5h18v14H3z M3 6l9 7 9-7', menu:'M4 7h16 M4 12h11 M4 17h16', close:'M6 6l12 12 M18 6L6 18', arrow:'M4 12h15m-6-6 6 6-6 6', down:'M12 4v15m-6-6 6 6 6-6', diagonal:'M6 18L18 6 M7 6h11v11', sun:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2', moon:'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z', branch:'M6 8v9m0-13a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm0 13a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm12-13a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM6 16c0-7 12-1 12-8', lock:'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3', search:'M16 16l5 5 M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0', bell:'M4 17h16l-2-4V9a6 6 0 0 0-12 0v4z M10 21h4', user:'M4 21v-2a8 8 0 0 1 16 0v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0', check:'M4 12l5 5L20 6', box:'M4 5h16v14H4z M4 9h16 M8 13h5', settings:'M4 7h16 M4 17h16 M8 4v6 M16 14v6', people:'M3 21v-2a6 6 0 0 1 12 0v2 M18 15c3 1 3 4 3 6 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M16 4a3 3 0 0 1 0 6'
}

export function Icon({name,size=24}:{name:string,size?:number}) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d={icons[name] || icons.box}/></svg>
}
export function Brand({compact=false}:{compact?:boolean}) {
  return <span className="inline-flex items-center gap-2.5"><svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28" className="shrink-0"><rect width="28" height="28" rx="6" fill="var(--code-bg)"/><path d="m7 9 5 5-5 5m8-1h6" fill="none" stroke="var(--code-key)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg><span className={`font-mono text-[24px] leading-none font-bold tracking-[-.055em] ${compact?'hidden sm:inline':''}`}>c2c</span></span>
}
export const overline = 'font-mono text-sm leading-5 tracking-[.075em] uppercase';
export const panel = 'rounded-2xl border border-line bg-surface p-5 sm:p-6';
export const field = 'min-h-11 w-full rounded-[10px] border border-muted/60 bg-bg px-3 py-2 text-ink text-base';
export function Button({kind='primary',className='',...props}:ButtonHTMLAttributes<HTMLButtonElement> & {kind?:'primary'|'secondary'|'plain'}) {
  const tone = {primary:'bg-accent text-on-accent hover:brightness-95',secondary:'border border-line bg-surface text-ink hover:border-muted',plain:'bg-transparent text-ink hover:bg-surface'}[kind];
  return <button type="button" {...props} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm leading-5 font-bold disabled:border-line disabled:bg-bg disabled:text-muted ${tone} ${className}`}/>;
}
export function Badge({children}:{children:ReactNode}) {return <span className="inline-flex rounded-md border border-line bg-bg px-2 py-1 font-mono text-xs leading-4">{children}</span>}
export function Field({label,error,help,children}:{label:string,error?:string,help?:string,children:ReactNode}) {
  return <label className="grid gap-1.5 text-sm font-semibold">{label}{children}{help&&<span className="font-normal text-muted">{help}</span>}{error&&<span role="alert" className="font-normal text-ink">{error}</span>}</label>
}
export function Modal({title,close,children,drawer=false,initialFocus}:{title:string,close:()=>void,children:ReactNode,drawer?:boolean,initialFocus?:RefObject<HTMLElement | null>}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current; el?.showModal(); initialFocus?.current?.focus(); return ()=>el?.close()},[initialFocus]);
  return <dialog aria-label={title} ref={ref} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget) close()}} className={`fixed max-h-[90dvh] w-[min(94vw,600px)] overflow-auto border border-line bg-surface text-ink backdrop:bg-ink/30 ${drawer?'inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh rounded-l-2xl':'inset-0 m-auto rounded-2xl'}`}><section className="p-5 sm:p-8"><header className="mb-5 flex items-center justify-between gap-3"><h2 className="text-[26px] leading-tight">{title}</h2><Button aria-label="Close dialog" kind="secondary" onClick={close}><Icon name="close" size={18}/></Button></header>{children}</section></dialog>
}
export function Table({headers,rows}:{headers:string[],rows:ReactNode[][]}) {
  return <div className="rounded-2xl border border-line bg-surface"><table className="w-full text-left text-sm leading-5 sm:table-fixed"><thead className="hidden sm:table-header-group"><tr>{headers.map(h=><th key={h} className="break-words p-3 font-mono font-medium text-muted">{h}</th>)}</tr></thead><tbody className="block sm:table-row-group">{rows.slice(0,100).map((r,i)=><tr key={i} className="block border-t border-line px-3 py-2 first:border-t-0 sm:table-row sm:first:border-t">{r.map((c,j)=><td key={j} className="grid grid-cols-[minmax(92px,1fr)_2fr] items-start gap-2 break-words py-2 sm:table-cell sm:p-3"><span className="text-muted sm:hidden">{headers[j]}</span><div className="min-w-0">{c}</div></td>)}</tr>)}</tbody></table>{!rows.length&&<p className="p-4 text-muted">No items to show yet.</p>}{rows.length>100&&<p className="p-4 text-sm">Showing the first 100 items.</p>}</div>
}
