import test from 'node:test';
import assert from 'node:assert/strict';
import { retryAuthRead } from './auth-retry.ts';

test('a transient auth read is retried once and returns the provider result', async () => {
  let calls = 0;
  const result = await retryAuthRead(async () => ++calls === 1 ? { error: { status: 0 } } : { error: null }, async () => {});
  assert.equal(calls, 2);
  assert.equal(result.error, null);
});

test('authentication denial and rate limiting are not retried', async () => {
  for (const status of [401, 403, 429]) {
    let calls = 0;
    const result = await retryAuthRead(async () => { calls++; return { error: { status } }; }, async () => {});
    assert.equal(calls, 1);
    assert.equal(result.error?.status, status);
  }
});

test('a repeated provider failure remains a failure after one retry', async () => {
  let calls = 0;
  const result = await retryAuthRead(async () => { calls++; return { error: { status: 503 } }; }, async () => {});
  assert.equal(calls, 2);
  assert.equal(result.error?.status, 503);
});

test('a denial after a transient error is returned rather than treated as verified', async () => {
  let calls = 0;
  const result = await retryAuthRead(async () => ({ error: { status: ++calls === 1 ? 503 : 401 } }), async () => {});
  assert.equal(calls, 2);
  assert.equal(result.error?.status, 401);
});
