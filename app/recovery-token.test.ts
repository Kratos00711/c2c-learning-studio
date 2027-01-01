import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRecoveryFragment, recoveryPasswordIssue } from './recovery-token.ts';

const access = 'header.payload.signature';
const refresh = 'abcdefghijklmnopqrstuvwxyz0123456789';

test('recovery token fragment accepts exactly one recovery session', () => {
  assert.deepEqual(parseRecoveryFragment(`#access_token=${access}&refresh_token=${refresh}&type=recovery&expires_in=3600`), { accessToken: access, refreshToken: refresh });
});

test('recovery token fragment rejects missing, duplicated, malformed and non-recovery credentials', () => {
  assert.equal(parseRecoveryFragment(''), null);
  assert.equal(parseRecoveryFragment(`access_token=${access}&refresh_token=${refresh}&type=signup`), null);
  assert.equal(parseRecoveryFragment(`access_token=${access}&access_token=${access}&refresh_token=${refresh}&type=recovery`), null);
  assert.equal(parseRecoveryFragment(`access_token=bad&refresh_token=${refresh}&type=recovery`), null);
  assert.equal(parseRecoveryFragment(`access_token=${access}&refresh_token=short&type=recovery`), null);
  assert.equal(parseRecoveryFragment(`access_token=${access}&refresh_token=${refresh}&type=recovery`.repeat(500)), null);
});

test('recovery password validation enforces length, null safety and confirmation', () => {
  assert.equal(recoveryPasswordIssue('short', 'short'), 'too_short');
  assert.equal(recoveryPasswordIssue('long enough password\0bad', 'long enough password\0bad'), 'contains_null');
  assert.equal(recoveryPasswordIssue('long enough password', 'different password'), 'mismatch');
  assert.equal(recoveryPasswordIssue('x'.repeat(1025), 'x'.repeat(1025)), 'too_long');
  assert.equal(recoveryPasswordIssue('a sufficiently long password', 'a sufficiently long password'), null);
});
