import { checkAuthConnection } from '../server/auth.ts';
import { checkDatabaseConnection } from '../server/database.ts';

const checks = [
  { label: 'Supabase Auth endpoint', run: checkAuthConnection },
  { label: 'PostgreSQL gateway role and grants', run: checkDatabaseConnection },
];
const results = await Promise.allSettled(checks.map(check => check.run()));
for (const [index, result] of results.entries()) {
  const label = checks[index].label;
  if (result.status === 'fulfilled') console.log(label + ' reachable');
  else {
    console.error(label + ' check failed. Review the synthetic project settings and .env.local.');
    process.exitCode = 1;
  }
}
