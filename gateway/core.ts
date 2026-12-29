// Provider-independent gateway core; no Next.js/pg runtime dependencies in tests.
// Synthetic-only development slice. A trusted adapter must enforce transport/body limits.
export type Route = 'read' | 'submit';
export type Command = {orgId:string;quizId:string;questionId:string} | {orgId:string;attemptId:string;optionId:string};
export type Deps = {
  authenticate(token:string):Promise<string|null>;
  takeBudget(route: 'preauth'|Route, subject:string|null):Promise<boolean>;
  readOptions(subject:string, command:{orgId:string;quizId:string;questionId:string}):Promise<{option_id:string;label:string}[]>;
  submitAnswer(subject:string, command:{orgId:string;attemptId:string;optionId:string}):Promise<string>;
};
export type Input = { route:Route; method:string; origin:string|null; authorization:string|null; body:unknown };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const result = (status:number, body:unknown) => ({status,body,headers:{'Cache-Control':'no-store',...(status===429?{'Retry-After':'60'}:{})}});
function parse(body:unknown, fields:string[]):Record<string,string>|null {
  if(!body || typeof body!=='object' || Array.isArray(body)) return null;
  const obj=body as Record<string,unknown>;
  if(Object.keys(obj).length!==fields.length || !fields.every(k=>Object.hasOwn(obj,k)&&typeof obj[k]==='string'&&uuid.test(obj[k] as string))) return null;
  return Object.fromEntries(fields.map(k=>[k,obj[k]])) as Record<string,string>;
}
export async function handle(input:Input,deps:Deps,allowedOrigin:string) {
  if(input.method!=='POST') return result(405,{error:'method_not_allowed'});
  if(!allowedOrigin || input.origin!==allowedOrigin) return result(403,{error:'origin_denied'});
  if(input.route!=='read' && input.route!=='submit') return result(404,{error:'not_found'});
  const fields=input.route==='read'?['orgId','quizId','questionId']:['orgId','attemptId','optionId'];
  const cmd=parse(input.body,fields);
  if(!cmd) return result(400,{error:'invalid_input'});
  const match=input.authorization?.match(/^Bearer ([A-Za-z0-9._-]{1,8192})$/);
  if(!match) return result(401,{error:'unauthorized'});
  try {
    // Each takeBudget call MUST be independently committed by the adapter.
    if(!await deps.takeBudget('preauth',null)) return result(429,{error:'rate_limited'});
    const subject=await deps.authenticate(match[1]);
    if(!subject || !uuid.test(subject)) return result(401,{error:'unauthorized'});
    if(!await deps.takeBudget(input.route,subject)) return result(429,{error:'rate_limited'});
    if(input.route==='read') {
      const rows=await deps.readOptions(subject,{orgId:cmd.orgId,quizId:cmd.quizId,questionId:cmd.questionId});
      return result(200,{options:rows.map(r=>({optionId:r.option_id,label:r.label}))});
    }
    const receipt=await deps.submitAnswer(subject,{orgId:cmd.orgId,attemptId:cmd.attemptId,optionId:cmd.optionId});
    return result(200,{receipt});
  } catch(err) {
    const code=(err as {code?:string}|null)?.code;
    if(code==='42501') return result(403,{error:'not_permitted'});
    if(code==='22023') return result(400,{error:'invalid_input'});
    if(code==='55000') return result(409,{error:'submission_unavailable'});
    return result(503,{error:'temporarily_unavailable'});
  }
}
