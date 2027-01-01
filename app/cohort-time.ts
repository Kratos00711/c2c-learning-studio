// datetime-local values describe the device timezone, never an implicit UTC time.
export function localSessionTime(value:string):string|null {
 const parts=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value);
 if(!parts)return null;
 const date=new Date(value);
 if(!Number.isFinite(date.getTime()))return null;
 const pad=(n:number)=>String(n).padStart(2,'0');
 const roundtrip=`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${String(date.getMilliseconds()).padStart(3,'0')}`;
 // Reject invalid dates and daylight-saving gaps rather than silently normalizing.
 if(roundtrip!==`${parts[1]}:${parts[2]??'00'}.${(parts[3]??'').padEnd(3,'0')}`)return null;
 const utc=date.toISOString();
 return utc>='2000-01-01T00:00:00.000Z'&&utc<'2100-01-01T00:00:00.000Z'?utc:null;
}
export function sessionTimeInput(value:string):string {
 const date=new Date(value),pad=(n:number)=>String(n).padStart(2,'0');
 return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${String(date.getMilliseconds()).padStart(3,'0')}`;
}
export function validSessionRange(start:string|null,end:string|null):boolean {
 return !!start&&!!end&&Date.parse(end)>Date.parse(start)&&Date.parse(end)-Date.parse(start)<=86_400_000;
}
