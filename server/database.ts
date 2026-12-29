import 'server-only';
import { Pool } from 'pg';
import { databaseCommands } from '../gateway/adapters.ts';
import { loopback } from './config.ts';

let pool: Pool | undefined;

function gatewayPool() {
  if (pool) return pool;
  const url = new URL(process.env.VENTURE_DATABASE_URL ?? '');
  const user = decodeURIComponent(url.username);
  const database = decodeURIComponent(url.pathname.slice(1));
  const local = loopback(url.hostname);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.search || url.hash ||
      !/^venture_gateway(?:\.[a-z0-9]+)?$/.test(user) || !url.password || !database ||
      (local && database !== 'venture_test_local')) throw new Error('Invalid gateway database configuration');
  pool = new Pool({
    host: url.hostname,
    port: Number(url.port || 5432),
    user,
    password: decodeURIComponent(url.password),
    database,
    ssl: local ? false : { rejectUnauthorized: true, ca: process.env.VENTURE_DATABASE_CA },
    max: 2,
    connectionTimeoutMillis: local ? 2_000 : 6_000,
    idleTimeoutMillis: 10_000,
    ...(local ? { statement_timeout: 2_000 } : {}),
    query_timeout: 3_000,
  });
  pool.on('error', () => { console.error('Venture idle database connection closed unexpectedly'); });
  return pool;
}

export async function query(sql: string, parameters: unknown[]) {
  const client = await gatewayPool().connect();
  let discard = false;
  try {
    const identity = await client.query('SELECT current_user AS role, session_user AS login');
    if (identity.rows[0]?.role !== 'venture_gateway' || identity.rows[0]?.login !== 'venture_gateway') {
      throw new Error('Unexpected database role');
    }
    // Each query runs in its own autocommit transaction.
    return await client.query(sql, parameters);
  } catch (error) {
    const code = (error as { code?: string }).code;
    discard = !code || !/^[0-9A-Z]{5}$/.test(code) || code.startsWith('08');
    throw error;
  } finally {
    client.release(discard);
  }
}

export const quizCommands = databaseCommands(query);

export async function checkDatabaseConnection() {
  const hosted = !loopback(new URL(process.env.VENTURE_DATABASE_URL ?? '').hostname);
  try {
    const { rows } = await query(`
      SELECT
        NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolinherit)
        AND current_setting('statement_timeout') = '2s'
        AND (NOT $1::boolean OR coalesce((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_backend_pid()), false))
        AND NOT has_schema_privilege(current_user, 'venture_data', 'USAGE')
        AND NOT has_schema_privilege(current_user, 'venture_secret', 'USAGE')
        AND NOT has_schema_privilege(current_user, 'venture_audit', 'USAGE')
        AND NOT has_schema_privilege(current_user, 'venture_limits', 'USAGE')
        AND NOT has_schema_privilege(current_user, 'venture_cmd', 'CREATE')
        AND has_function_privilege(current_user, 'venture_cmd.take_budget(text,uuid)', 'EXECUTE')
        AND has_function_privilege(current_user, 'venture_cmd.read_options(uuid,uuid,uuid,uuid)', 'EXECUTE')
        AND has_function_privilege(current_user, 'venture_cmd.submit_answer(uuid,uuid,uuid,uuid)', 'EXECUTE')
        AND has_function_privilege(current_user, 'venture_cmd.has_workspace_access(uuid,text,uuid)', 'EXECUTE')
        AS allowed
      FROM pg_catalog.pg_roles WHERE rolname = current_user
    `, [hosted]);
    if (rows[0]?.allowed !== true) throw new Error('Gateway role grants are incomplete');
  } finally {
    await pool?.end();
    pool = undefined;
  }
}

export async function hasWorkspaceAccess(subject: string, workspace: string, organisation: string | null) {
  const result = await query(
    'SELECT venture_cmd.has_workspace_access($1::uuid,$2::text,$3::uuid) AS allowed',
    [subject, workspace, organisation],
  );
  return result.rows[0]?.allowed === true;
}
