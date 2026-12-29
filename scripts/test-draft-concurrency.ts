import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { syntheticAdminConfig, syntheticGatewayPassword } from './synthetic-config.ts';

const subject = process.env.VENTURE_PREVIEW_SUBJECT;
const org = process.env.VENTURE_PREVIEW_ORG;
assert.ok(subject && org, 'Synthetic preview fixture required');
syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
const url = new URL(process.env.VENTURE_DATABASE_URL!);
// Use the session pooler only for this lock-observation test. The application
// continues to use the transaction pooler and its unchanged 2-second default.
const gatewayConfig = { host: url.hostname, port: 5432, database: 'postgres', user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password), ssl: { ca: process.env.VENTURE_DATABASE_CA, rejectUnauthorized: true },
  connectionTimeoutMillis: 6000, query_timeout: 15000 };
const owner = new Client(syntheticAdminConfig());
const creator = new Client(gatewayConfig), left = new Client(gatewayConfig), right = new Client(gatewayConfig);
const title = `Disposable concurrency ${randomUUID()}`;
let labId: string | undefined;
let actor: string | undefined;
try {
  await Promise.all([owner.connect(), creator.connect(), left.connect(), right.connect()]);
  for (const client of [creator, left, right]) {
    const { rows: [identity] } = await client.query("SELECT current_user AS role,session_user AS login,current_setting('statement_timeout') AS timeout");
    assert.deepEqual(identity, { role: 'venture_gateway', login: 'venture_gateway', timeout: '2s' });
  }
  // Keep the competing synthetic-only test statements waiting long enough to
  // observe both through the remote pooler; no role or application setting changes.
  await Promise.all([left.query("SET statement_timeout='12s'"), right.query("SET statement_timeout='12s'")]);
  const { rows: [fixture] } = await owner.query(`SELECT p.person_id,s.course_id FROM venture_data.people p
    JOIN venture_data.course_staff s USING(person_id) WHERE p.auth_subject=$1 AND s.org_id=$2`, [subject, org]);
  assert.ok(fixture, 'Preview author and course missing');
  actor = fixture.person_id;
  const created = await creator.query('SELECT venture_cmd.create_text_lab($1,$2,$3,$4,$5) AS id', [subject, org, fixture.course_id, title, 'Synthetic concurrency check']);
  labId = created.rows[0].id;
  assert.ok(labId);

  async function simultaneous(leftSql: string, leftParams: unknown[], rightSql: string, rightParams: unknown[]) {
    const marker = randomUUID();
    const leftMarker = `draft-test-${marker}-left`;
    const rightMarker = `draft-test-${marker}-right`;
    await owner.query('BEGIN');
    let pending: Promise<PromiseSettledResult<unknown>[]> | undefined;
    try {
      await owner.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text||':'||$2::text||':'||$3::text,0))", [org, labId, actor]);
      pending = Promise.allSettled([left.query(`${leftSql} /* ${leftMarker} */`, leftParams), right.query(`${rightSql} /* ${rightMarker} */`, rightParams)]);
      const deadline = Date.now() + 7000;
      for (;;) {
        const { rows: [waiting] } = await owner.query(`SELECT
          count(*) FILTER (WHERE position($1 IN query)>0 AND cardinality(pg_blocking_pids(pid))>0)>0 AS a,
          count(*) FILTER (WHERE position($2 IN query)>0 AND cardinality(pg_blocking_pids(pid))>0)>0 AS b
          FROM pg_stat_activity WHERE state='active'`, [leftMarker, rightMarker]);
        if (waiting.a && waiting.b) break;
        assert.ok(Date.now() < deadline, 'Both requests must wait on the shared draft lock');
        await delay(40);
      }
      await owner.query('COMMIT');
      return await pending;
    } catch (error) {
      await owner.query('ROLLBACK').catch(() => {});
      if (pending) {
        const outcomes = await pending;
        console.error('Concurrency diagnostic:', outcomes.map(item => item.status === 'fulfilled' ? 'fulfilled' :
          `rejected:${String((item.reason as { code?: string })?.code ?? 'unknown')}`).join(','));
      }
      throw error;
    }
  }

  const saves = await simultaneous('SELECT venture_cmd.save_lab_draft($1,$2,$3,$4,0)', [subject, org, labId, 'first'],
    'SELECT venture_cmd.save_lab_draft($1,$2,$3,$4,0)', [subject, org, labId, 'second']);
  assert.equal(saves.filter(item => item.status === 'fulfilled').length, 1);
  const loser = saves.find(item => item.status === 'rejected');
  assert.ok(loser?.status === 'rejected' && (loser.reason as { code?: string }).code === '55000', 'Stale save must conflict');
  await assert.rejects(creator.query('SELECT venture_cmd.submit_text_lab($1,$2,$3,$4)', [subject, org, labId, 'legacy stale']), { code: '55000' });
  const discarded = await creator.query('SELECT venture_cmd.discard_lab_draft($1,$2,$3,1) AS result', [subject, org, labId]);
  assert.equal(discarded.rows[0].result.version, 2);
  console.log('ok - concurrent conflicting saves serialize and legacy submission cannot bypass the draft');

  const [save, submission] = await simultaneous('SELECT venture_cmd.save_lab_draft($1,$2,$3,$4,2)', [subject, org, labId, 'racing draft'],
    'SELECT venture_cmd.submit_versioned_text_lab($1,$2,$3,$4,2)', [subject, org, labId, 'final submission']);
  assert.notEqual(save.status, submission.status, 'Exactly one concurrent action should win');
  if (submission.status === 'rejected') {
    assert.equal((submission.reason as { code?: string }).code, '55000');
    assert.equal(save.status, 'fulfilled');
    await creator.query('SELECT venture_cmd.submit_versioned_text_lab($1,$2,$3,$4,3)', [subject, org, labId, 'final submission']);
  } else {
    assert.equal(save.status, 'rejected');
    if (save.status === 'rejected') assert.equal((save.reason as { code?: string }).code, '55000');
  }
  const { rows: [state] } = await owner.query(`SELECT
    (SELECT count(*)::int FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2 AND person_id=$3) AS submissions,
    (SELECT count(*)::int FROM venture_data.lab_drafts WHERE org_id=$1 AND lab_id=$2 AND person_id=$3 AND content IS NOT NULL) AS remaining_drafts`, [org, labId, actor]);
  assert.deepEqual(state, { submissions: 1, remaining_drafts: 0 });
  const legacyRetry = await creator.query('SELECT venture_cmd.submit_text_lab($1,$2,$3,$4) AS receipt', [subject, org, labId, 'final submission']);
  assert.ok(legacyRetry.rows[0].receipt, 'Legacy identical retry must remain valid');
  await assert.rejects(creator.query('SELECT venture_cmd.submit_text_lab($1,$2,$3,$4)', [subject, org, labId, 'changed']), { code: '55000' });
  console.log('ok - overlapping save and versioned submission reject stale work and clear draft content');
} finally {
  await Promise.allSettled([creator.end(), left.end(), right.end()]);
  try {
    await owner.query('ROLLBACK').catch(() => {});
    await owner.query('BEGIN');
    const matches = await owner.query('SELECT lab_id FROM venture_data.text_labs WHERE org_id=$1 AND title=$2 FOR UPDATE', [org, title]);
    assert.ok(matches.rowCount !== null && matches.rowCount <= 1, 'Ambiguous concurrency fixture');
    if (matches.rowCount === 1) {
      assert.ok(actor, 'Fixture participant was not verified');
      const id = matches.rows[0].lab_id;
      const other = await owner.query(`SELECT (
        (SELECT count(*) FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2 AND person_id<>$3) +
        (SELECT count(*) FROM venture_data.lab_drafts WHERE org_id=$1 AND lab_id=$2 AND person_id<>$3))::int AS n`, [org, id, actor]);
      assert.equal(other.rows[0].n, 0, 'Unexpected participant; cleanup aborted');
      await owner.query('DELETE FROM venture_audit.text_lab_events WHERE org_id=$1 AND submission_id IN (SELECT submission_id FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2)', [org, id]);
      await owner.query('DELETE FROM venture_data.text_lab_submissions WHERE org_id=$1 AND lab_id=$2', [org, id]);
      await owner.query('DELETE FROM venture_data.lab_drafts WHERE org_id=$1 AND lab_id=$2', [org, id]);
      await owner.query('DELETE FROM venture_data.text_labs WHERE org_id=$1 AND lab_id=$2 AND title=$3', [org, id, title]);
    }
    await owner.query('COMMIT');
    console.log('ok - disposable concurrency fixture cleaned up');
  } catch (error) { await owner.query('ROLLBACK').catch(() => {}); throw error; }
  finally { await owner.end().catch(() => {}); }
}
