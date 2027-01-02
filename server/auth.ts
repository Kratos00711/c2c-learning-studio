import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { accessToken, appOrigin, loopback, uuid } from './config.ts';
import { retryAuthRead } from './auth-retry.ts';

export const sessionCookie = 'venture-session';

function authConfiguration() {
  const url = new URL(process.env.VENTURE_SUPABASE_URL ?? '');
  const key = process.env.VENTURE_SUPABASE_PUBLISHABLE_KEY ?? '';
  if (!key.startsWith('sb_publishable_') || url.origin !== url.href.slice(0, -1) ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url.hostname)))) {
    throw new Error('Invalid Supabase Auth configuration');
  }
  return { origin: url.origin, key };
}

export function authProviderConfiguration() {
  return authConfiguration();
}

function authProvider() {
  const { origin, key } = authConfiguration();
  const { auth } = createClient(origin, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(8000) }) },
  });
  return { auth, issuer: origin + '/auth/v1' };
}

export async function checkAuthConnection() {
  const { origin, key } = authConfiguration();
  const response = await fetch(origin + '/auth/v1/health', {
    headers: { apikey: key },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Supabase Auth health check failed');
}

export async function verifyIdentity(token: string) {
  if (token.length > 8192 || !accessToken.test(token)) return null;
  const { auth, issuer } = authProvider();
  // The provider verifies the complete token before we use any of its claims.
  const { data, error } = await retryAuthRead(() => auth.getUser(token));
  if (error) {
    if (error.status && error.status < 500 && error.status !== 429) return null;
    throw error;
  }
  if (!data.user || data.user.is_anonymous) return null;

  const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  if (claims.iss !== issuer || claims.aud !== 'authenticated' ||
      claims.sub !== data.user.id || !uuid.test(claims.sub) ||
      typeof claims.session_id !== 'string' || !uuid.test(claims.session_id) ||
      claims.session_id === '00000000-0000-0000-0000-000000000000' ||
      typeof claims.exp !== 'number' || claims.exp <= Date.now() / 1000) return null;
  return { subject: data.user.id, email: data.user.email ?? null, mfa: claims.aal === 'aal2' };
}

export async function signIn(email: string, password: string, code?: string) {
  const { auth } = authProvider();
  const { data, error } = await auth.signInWithPassword({ email, password });
  if (error) {
    if (error.status && error.status < 500 && error.status !== 429) return null;
    throw error;
  }
  if (!data.session || !data.session.expires_at || data.user?.is_anonymous) return null;
  let token = data.session.access_token;
  let expiresAt = data.session.expires_at;
  if (code) {
    const factor = data.user?.factors?.find(item => item.factor_type === 'totp' && item.status === 'verified');
    if (!factor) return null;
    const verified = await auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (verified.error) {
      if (verified.error.status && verified.error.status < 500 && verified.error.status !== 429) return null;
      throw verified.error;
    }
    token = verified.data.access_token;
    expiresAt = Math.floor(Date.now() / 1000) + verified.data.expires_in;
  }
  if (token.length > 3700 || !accessToken.test(token)) return null;
  return { token, expiresAt };
}

export async function requestPasswordRecovery(email: string) {
  const { auth } = authProvider();
  const origin = appOrigin();
  if (!origin) throw new Error('Invalid app origin');
  const { error } = await auth.resetPasswordForEmail(email, { redirectTo: origin + '/reset-password' });
  if (error) throw error;
}

export async function completePasswordRecovery(access: string, refresh: string, password: string) {
  const { auth } = authProvider();
  const established = await auth.setSession({ access_token: access, refresh_token: refresh });
  if (established.error?.status === 429 || (established.error?.status && established.error.status >= 500)) throw established.error;
  if (established.error || !established.data.session) return { ok: false as const, reason: 'link' as const };
  const changed = await auth.updateUser({ password });
  if (changed.error) {
    if (changed.error.status === 429 || (changed.error.status && changed.error.status >= 500)) throw changed.error;
    return { ok: false as const, reason: 'password' as const };
  }
  const revoked = await auth.signOut({ scope: 'global' });
  if (revoked.error) throw revoked.error;
  return { ok: true as const };
}

export async function revokeSession(token: string, scope: 'local' | 'global' = 'local') {
  const { auth } = authProvider();
  const { error } = await auth.admin.signOut(token, scope);
  if (!error || error.status === 401 || error.status === 404) return;
  // Auth can report a dangling session foreign key when a prior sign-out or
  // factor cleanup already removed the session. Treat that as success only
  // after the same token fails the normal user verification path.
  if (error.code === '23503') {
    const { data, error: verification } = await auth.getUser(token);
    if (verification && verification.status && verification.status < 500 && verification.status !== 429) return;
    if (!verification && !data.user) return;
  }
  throw error;
}
