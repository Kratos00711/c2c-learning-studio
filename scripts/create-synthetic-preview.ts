// Creates one isolated preview identity in the hard-pinned synthetic project.
// Local credentials are never printed and are only suitable for development.
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { appendFile, unlink, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { Client } from 'pg';
import { syntheticAdminConfig, syntheticAuthOrigin, syntheticGatewayPassword } from './synthetic-config.ts';

const credentialFile = '.env.preview.local';
const adminConfig = syntheticAdminConfig();
syntheticGatewayPassword(process.env.VENTURE_DATABASE_URL ?? '');
const key = process.env.VENTURE_SUPABASE_PUBLISHABLE_KEY;
if (!key?.startsWith('sb_publishable_')) throw new Error('Missing synthetic publishable key');
const subject = randomUUID();
const person = randomUUID();
const org = randomUUID();
const course = randomUUID();
const email = `preview-${randomUUID()}@example.test`;
const password = randomBytes(24).toString('base64url');
await writeFile(credentialFile, `# Synthetic development preview only; keep private.\nVENTURE_PREVIEW_EMAIL=${email}\nVENTURE_PREVIEW_PASSWORD=${password}\nVENTURE_PREVIEW_ORG=${org}\nVENTURE_PREVIEW_SUBJECT=${subject}\n`, { flag: 'wx', mode: 0o600 });

const owner = new Client(adminConfig);
let committed = false;
let stage = 'database setup';
try {
  await owner.connect();
  await owner.query('BEGIN');
  await owner.query(`INSERT INTO auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,
    confirmation_token,recovery_token,email_change_token_new,email_change,raw_app_meta_data,created_at,updated_at)
    VALUES ('00000000-0000-0000-0000-000000000000',$1,'authenticated','authenticated',$2,
    extensions.crypt($3,extensions.gen_salt('bf',10)),now(),'','','','',
    '{"provider":"email","providers":["email"]}',now(),now())`, [subject, email, password]);
  await owner.query(`INSERT INTO auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at)
    VALUES ($1::text,$1::uuid,jsonb_build_object('sub',$1::text,'email',$2::text,'email_verified',true),'email',now(),now())`, [subject, email]);
  await owner.query("INSERT INTO venture_data.people VALUES ($1,$2,true,now()+interval '30 days')", [person, subject]);
  await owner.query('INSERT INTO venture_data.organizations VALUES ($1,true)', [org]);
  await owner.query('INSERT INTO venture_data.org_members(org_id,person_id,active,can_author) VALUES ($1,$2,true,true)', [org, person]);
  await owner.query("INSERT INTO venture_data.courses(org_id,course_id,title) VALUES ($1,$2,'Getting started with c2c')", [org, course]);
  await owner.query('INSERT INTO venture_data.course_staff(org_id,course_id,person_id,can_grade) VALUES ($1,$2,$3,true)', [org, course, person]);
  await owner.query('INSERT INTO venture_data.enrollments(org_id,course_id,person_id,active) VALUES ($1,$2,$3,true)', [org, course, person]);
  await owner.query('INSERT INTO venture_data.platform_admins(person_id,active) VALUES ($1,true)', [person]);
  await owner.query('COMMIT');
  committed = true;

  // Function execution stays on the existing restricted gateway login.
  stage = 'gateway content';
  const url = new URL(process.env.VENTURE_DATABASE_URL!);
  const gateway = new Client({ host: url.hostname, port: Number(url.port), user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password), database: 'postgres', ssl: { ca: process.env.VENTURE_DATABASE_CA, rejectUnauthorized: true },
    connectionTimeoutMillis: 6000, query_timeout: 10000 });
  try {
    await gateway.connect();
    const identity = await gateway.query('SELECT current_user AS role,session_user AS login');
    assert.deepEqual(identity.rows[0], { role: 'venture_gateway', login: 'venture_gateway' });
    await gateway.query("SELECT venture_cmd.create_lesson($1,$2,$3,'Your first lesson','Welcome to the synthetic development preview. Mark this lesson complete to explore progress.')", [subject, org, course]);
    await gateway.query("SELECT venture_cmd.create_studio_quiz($1,$2,$3,'Check your understanding','What is this workspace?',ARRAY['A synthetic development preview','A production account'],0)", [subject, org, course]);
    await gateway.query("SELECT venture_cmd.create_text_lab($1,$2,$3,'Introduce your project','Write a short description of something you would like to build.')", [subject, org, course]);
  } finally { await gateway.end().catch(() => {}); }

  stage = 'MFA setup';
  const { auth } = createClient(syntheticAuthOrigin, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(6000) }) } });
  const signIn = await auth.signInWithPassword({ email, password });
  assert.ok(!signIn.error, `Preview sign-in failed (${signIn.error?.code ?? 'unknown'})`);
  const factor = await auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Synthetic preview' });
  assert.ok(!factor.error, `Preview MFA enrollment failed (${factor.error?.code ?? 'unknown'})`);
  const secret = factor.data.totp.secret;
  await appendFile(credentialFile, `VENTURE_PREVIEW_TOTP_SECRET=${secret}\n`);
  if (Date.now() % 30000 > 25000) await delay(30000 - Date.now() % 30000 + 250);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let value = 0, bits = 0;
  const bytes: number[] = [];
  for (const character of secret.toUpperCase().replace(/=+$/, '')) {
    const index = alphabet.indexOf(character); assert.ok(index >= 0);
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255); }
  }
  const input = Buffer.alloc(8); input.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(input).digest();
  const offset = digest[digest.length - 1] & 15;
  const code = String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
  const verified = await auth.mfa.challengeAndVerify({ factorId: factor.data.id, code });
  assert.ok(!verified.error, `Preview MFA verification failed (${verified.error?.code ?? 'unknown'})`);
  await auth.signOut({ scope: 'local' });
  console.log('Synthetic preview identity, workspace, course and MFA created. Credentials are in .env.preview.local.');
} catch (error) {
  await owner.query('ROLLBACK').catch(() => {});
  if (!committed) await unlink(credentialFile).catch(() => {});
  console.error(`Preview setup failed at ${stage}; ${committed ? 'the ignored credential file and synthetic records were retained for recovery' : 'database transaction was rolled back'}.`, (error as { code?: string }).code ?? '');
  process.exitCode = 1;
} finally { await owner.end().catch(() => {}); }
