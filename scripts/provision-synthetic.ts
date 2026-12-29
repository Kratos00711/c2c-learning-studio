import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { Client } from 'pg';
import { checkAuthConnection } from '../server/auth.ts';
import { checkDatabaseConnection } from '../server/database.ts';
import { syntheticAdminConfig, syntheticGatewayPassword, syntheticGatewayUrl } from './synthetic-config.ts';

const migrationVersion = '20261216153203';
const marker = 'venture synthetic development ' + migrationVersion;
const environmentFile = new URL('../.env.local', import.meta.url);
const recoveryFile = new URL('../.env.staging-gateway.local', import.meta.url);
const migrationFile = new URL(
  '../supabase/migrations/' + migrationVersion + '_synthetic_v42_security_foundation.sql',
  import.meta.url,
);

function scramVerifier(password: string) {
  // Send a PostgreSQL SCRAM verifier rather than the application's raw password in DDL.
  const salt = randomBytes(16);
  const rounds = 4096;
  const salted = pbkdf2Sync(password, salt, rounds, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const stored = createHash('sha256').update(clientKey).digest('base64');
  const server = createHmac('sha256', salted).update('Server Key').digest('base64');
  return 'SCRAM-SHA-256$' + rounds + ':' + salt.toString('base64') + '$' + stored + ':' + server;
}

async function recoverPassword() {
  try {
    const recovery = parseEnv(await readFile(recoveryFile, 'utf8')).VENTURE_DATABASE_URL;
    return syntheticGatewayPassword(recovery ?? '');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return null;
}

async function publishGateway(value: string, original: string) {
  if (await readFile(environmentFile, 'utf8') !== original) {
    throw new Error('Local environment changed during provisioning');
  }
  const temporary = new URL('../.env.staging-publish-' + randomBytes(8).toString('hex'), import.meta.url);
  try {
    const line = 'VENTURE_DATABASE_URL=' + value;
    const pattern = /^VENTURE_DATABASE_URL=.*$/m;
    const next = pattern.test(original) ? original.replace(pattern, line) : original.trimEnd() + '\n' + line + '\n';
    await writeFile(temporary, next, { mode: 0o600, flag: 'wx' });
    await rename(temporary, environmentFile);
  } finally {
    await unlink(temporary).catch(error => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    });
  }
}

async function prepareGateway(client: Client, current: string) {
  const { rows: [identity] } = await client.query(`
    SELECT current_user = 'postgres' AND session_user = 'postgres'
      AND current_database() = 'postgres' AND to_regclass('auth.users') IS NOT NULL AS valid,
      (SELECT rolcanlogin FROM pg_roles WHERE rolname = 'venture_gateway') AS gateway_login,
      obj_description(to_regnamespace('venture_cmd'), 'pg_namespace') AS migration_marker
  `);
  if (!identity?.valid) throw new Error('Connection is not the expected Supabase administrator');
  if (identity.migration_marker !== null && identity.migration_marker !== marker) {
    throw new Error('Unknown command schema version');
  }

  if (identity.gateway_login === true) {
    const password = current ? syntheticGatewayPassword(current) : await recoverPassword();
    if (!password || identity.migration_marker !== marker) throw new Error('Existing gateway is not managed by this bootstrap');
    return password;
  }
  if (current) throw new Error('Refusing to replace a configured application database URL');

  let password = await recoverPassword();
  if (!password) {
    password = randomBytes(32).toString('base64url');
    await writeFile(recoveryFile, 'VENTURE_DATABASE_URL=' + syntheticGatewayUrl(password) + '\n', {
      mode: 0o600, flag: 'wx',
    });
  }

  if (identity.migration_marker === null) {
    if (identity.gateway_login !== null) throw new Error('An unrecognised gateway role already exists');
    const source = await readFile(migrationFile, 'utf8');
    const body = source.match(/\bBEGIN;\n([\s\S]+)\nCOMMIT;\s*$/)?.[1];
    if (!body) throw new Error('Expected one versioned migration transaction');
    await client.query(body);
  }

  const verifier = scramVerifier(password);
  await client.query("ALTER ROLE venture_gateway LOGIN PASSWORD '" + verifier + "'");
  return password;
}

let stage = 'validate synthetic project configuration';
try {
  const config = syntheticAdminConfig();
  const original = await readFile(environmentFile, 'utf8');
  const current = parseEnv(original).VENTURE_DATABASE_URL || '';
  await checkAuthConnection();
  stage = 'connect to the synthetic session pooler with verified TLS';
  const client = new Client(config);
  let password: string;
  try {
    await client.connect();
    stage = 'apply the synthetic migration and provision the gateway';
    await client.query("BEGIN; SET LOCAL lock_timeout = '5s'; SET LOCAL statement_timeout = '15s';");
    await client.query('SELECT pg_advisory_xact_lock(426753203)');
    password = await prepareGateway(client, current);
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
  const value = syntheticGatewayUrl(password);
  process.env.VENTURE_DATABASE_URL = value;
  stage = 'verify the restricted login through the transaction pooler';
  await checkDatabaseConnection();
  stage = 'publish the verified gateway connection to the ignored local environment';
  if (current !== value) await publishGateway(value, original);
  await unlink(recoveryFile).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  });
  console.log('Synthetic gateway login, TLS and command grants verified.');
} catch (error) {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  console.error('Could not ' + stage + (code ? ' (' + code + ')' : '') + '.');
  process.exitCode = 1;
}
