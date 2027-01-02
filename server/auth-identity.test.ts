import test from 'node:test';
import assert from 'node:assert/strict';
import { isVerifiedIdentityClaims } from './auth-claims.ts';

const identity = {
  issuer: 'https://synthetic.example/auth/v1',
  subject: 'a0000000-0000-4000-8000-000000000001',
};
const validClaims = {
  iss: identity.issuer,
  aud: 'authenticated',
  sub: identity.subject,
  session_id: 'b0000000-0000-4000-8000-000000000002',
  exp: 101,
  aal: 'aal2',
};

test('verified identity claims accept expiry strictly after the current second', () => {
  assert.equal(isVerifiedIdentityClaims({ ...validClaims, exp: 101 }, identity, 100), true);
});

test('verified identity claims reject expiry just before or exactly at the current second', () => {
  assert.equal(isVerifiedIdentityClaims({ ...validClaims, exp: 99 }, identity, 100), false);
  assert.equal(isVerifiedIdentityClaims({ ...validClaims, exp: 100 }, identity, 100), false);
});

test('verified identity claims reject a different issuer, audience, or subject', () => {
  assert.equal(isVerifiedIdentityClaims({ ...validClaims, iss: 'https://other.example/auth/v1' }, identity, 100), false);
  assert.equal(isVerifiedIdentityClaims({ ...validClaims, aud: 'other' }, identity, 100), false);
  assert.equal(isVerifiedIdentityClaims({ ...validClaims, sub: 'c0000000-0000-4000-8000-000000000003' }, identity, 100), false);
});

test('verified identity claims reject missing, malformed, or empty session identifiers', () => {
  const missingSession: Record<string, unknown> = { ...validClaims };
  delete missingSession.session_id;
  assert.equal(isVerifiedIdentityClaims(missingSession, identity, 100), false);
  assert.equal(isVerifiedIdentityClaims({ ...validClaims, session_id: 'not-a-uuid' }, identity, 100), false);
  assert.equal(isVerifiedIdentityClaims({ ...validClaims, session_id: '00000000-0000-0000-0000-000000000000' }, identity, 100), false);
});
