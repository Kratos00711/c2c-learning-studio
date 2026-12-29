// Adapter contract compatible with node-postgres Pool.query. No arbitrary SQL endpoint.
import type {Deps} from './core.ts';
type Query = (sql:string,params:unknown[])=>Promise<{rows:Record<string,unknown>[]} >;
export function databaseCommands(query:Query):Omit<Deps,'authenticate'> {
  return {
    async takeBudget(route,subject) {
      const {rows}=await query('SELECT venture_cmd.take_budget($1::text,$2::uuid) AS allowed',[route,subject]);
      return rows[0]?.allowed===true;
    },
    async readOptions(subject,c) {
      const {rows}=await query('SELECT option_id,label FROM venture_cmd.read_options($1::uuid,$2::uuid,$3::uuid,$4::uuid)',[subject,c.orgId,c.quizId,c.questionId]);
      return rows.map(r=>({option_id:String(r.option_id),label:String(r.label)}));
    },
    async submitAnswer(subject,c) {
      const {rows}=await query('SELECT venture_cmd.submit_answer($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS receipt',[subject,c.orgId,c.attemptId,c.optionId]);
      if(typeof rows[0]?.receipt!=='string') throw Error('missing receipt');
      return rows[0].receipt;
    }
  };
}
