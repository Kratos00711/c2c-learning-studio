import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginTotpSetup,
  cancelTotpSetup,
  MfaProviderError,
  verifyTotpSetup,
} from './mfa-protocol.ts';

const factorId = '123e4567-e89b-42d3-a456-426614174000';
const challengeId = '123e4567-e89b-42d3-b456-426614174001';
const config = { origin: 'https://synthetic.example', key: 'sb_publishable_test' };
const secret = 'JBSWY3DPEHPK3PXP';
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

test('TOTP enrollment returns a one-time setup secret and validated SVG QR data', async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const result = await beginTotpSetup(config, 'header.payload.signature', async (url, init) => {
    calls.push({ url: String(url), init });
    if (calls.length === 1) return response({ factors: [] });
    return response({ id: factorId, factor_type: 'totp', status: 'unverified', totp: {
      qr_code: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>',
      secret,
      uri: 'otpauth://totp/c2c%3Astudent%40example.test?secret=JBSWY3DPEHPK3PXP&issuer=c2c',
    } });
  });
  assert.equal(result.state, 'created');
  if (result.state !== 'created') return;
  assert.equal(result.setup.factorId, factorId);
  assert.equal(result.setup.secret, secret);
  assert.match(result.setup.qrCode ?? '', /^data:image\/svg\+xml;utf-8,/);
  assert.equal(calls.length, 2);
  assert.equal(new URL(calls[0].url).pathname, '/auth/v1/user');
  assert.equal(calls[0].init?.cache, 'no-store');
  assert.equal((calls[0].init?.headers as Record<string, string>).authorization, 'Bearer header.payload.signature');
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), { factor_type: 'totp', friendly_name: 'c2c authenticator', issuer: 'c2c' });
});

test('a verified TOTP factor blocks enrolling a second one', async () => {
  let calls = 0;
  const result = await beginTotpSetup(config, 'header.payload.signature', async () => {
    calls++;
    return response({ factors: [{ id: factorId, factor_type: 'totp', status: 'verified' }] });
  });
  assert.deepEqual(result, { state: 'already_enabled' });
  assert.equal(calls, 1);
});

test('an unfinished TOTP factor is returned for explicit cancellation before restart', async () => {
  const result = await beginTotpSetup(config, 'header.payload.signature', async () =>
    response({ factors: [{ id: factorId, factor_type: 'totp', status: 'unverified' }] }));
  assert.deepEqual(result, { state: 'pending', factorIds: [factorId] });
});

test('TOTP setup does not pass provider SVG with external references or active markup to the browser', async () => {
  const result = await beginTotpSetup(config, 'header.payload.signature', async (_url, init) =>
    String(init?.method) === 'GET' ? response({ factors: [] }) : response({
      id: factorId, factor_type: 'totp', status: 'unverified',
      totp: { qr_code: '<svg><image href="https://tracker.invalid/pixel"/></svg>', secret, uri: 'otpauth://totp/c2c?secret=JBSWY3DPEHPK3PXP' },
    }));
  assert.equal(result.state, 'created');
  if (result.state === 'created') assert.equal(result.setup.qrCode, null);
});

test('malformed enrollment details fail closed', async () => {
  await assert.rejects(() => beginTotpSetup(config, 'header.payload.signature', async (_url, init) =>
    String(init?.method) === 'GET' ? response({ factors: [] }) : response({
      id: factorId, factor_type: 'totp', status: 'unverified',
      totp: { secret: 'not-a-secret', uri: 'javascript:alert(1)' },
    })), MfaProviderError);
});

test('verification challenges only an owned unverified factor and returns the promoted session', async () => {
  const calls: string[] = [];
  const before = Math.floor(Date.now() / 1000);
  const result = await verifyTotpSetup(config, 'header.payload.signature', factorId, '123456', async (url, init) => {
    const path = new URL(String(url)).pathname;
    calls.push(`${init?.method} ${path}`);
    if (path.endsWith('/user')) return response({ factors: [{ id: factorId, factor_type: 'totp', status: 'unverified' }] });
    if (path.endsWith('/challenge')) return response({ id: challengeId });
    return response({ access_token: 'header.payload.signature', expires_in: 900 });
  });
  assert.deepEqual(calls, ['GET /auth/v1/user', 'POST /auth/v1/factors/123e4567-e89b-42d3-a456-426614174000/challenge', 'POST /auth/v1/factors/123e4567-e89b-42d3-a456-426614174000/verify']);
  assert.equal(result.accessToken, 'header.payload.signature');
  assert.ok(result.expiresAt >= before + 899 && result.expiresAt <= before + 901);
});

test('verified factors cannot be cancelled through the pending-setup action', async () => {
  let calls = 0;
  await assert.rejects(() => cancelTotpSetup(config, 'header.payload.signature', factorId, async () => {
    calls++;
    return response({ factors: [{ id: factorId, factor_type: 'totp', status: 'verified' }] });
  }), (error: unknown) => error instanceof MfaProviderError && error.status === 403);
  assert.equal(calls, 1);
});

test('provider failures become bounded errors without retaining provider text', async () => {
  await assert.rejects(() => beginTotpSetup(config, 'header.payload.signature', async () =>
    new Response('sensitive provider response', { status: 429 })),
  (error: unknown) => error instanceof MfaProviderError && error.status === 429 && !error.message.includes('sensitive'));
});
