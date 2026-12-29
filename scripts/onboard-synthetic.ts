import { Client } from 'pg';
import { syntheticAdminConfig } from './synthetic-config.ts';
import { onboard } from './onboarding-operations.ts';

const [orgId, email, role] = process.argv.slice(2);
let db: Client | undefined;
try {
  if (!orgId || !email || !role || process.argv.length !== 5) throw new Error('Provide organisation ID, synthetic email and member or author');
  db = new Client(syntheticAdminConfig());
  await db.connect();
  const { rows: [marker] } = await db.query("SELECT obj_description(to_regclass('venture_audit.onboarding_events'),'pg_class') AS value");
  if (marker.value !== 'venture synthetic operator onboarding 20261216204339') throw new Error('Onboarding migration is missing');
  const result = await onboard(db, orgId, email, role);
  console.log('Synthetic onboarding completed:', JSON.stringify(result));
} catch (error) {
  const diagnostic = error as { code?: string; message?: string };
  console.error('Synthetic onboarding failed:', diagnostic.code ?? diagnostic.message);
  process.exitCode = 1;
} finally { await db?.end(); }
