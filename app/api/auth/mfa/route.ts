import { NextResponse } from 'next/server';
import {
  authProviderConfiguration,
  sessionCookie,
  verifyIdentity,
} from '../../../../server/auth';
import { appOrigin } from '../../../../server/config';
import { quizCommands } from '../../../../server/database';
import {
  beginTotpSetup,
  cancelTotpSetup,
  MfaProviderError,
  verifyTotpSetup,
} from '../../../../server/mfa-protocol';
import { authorization, boundedJson, rejectRequest, reply } from '../../../../server/http';

export const runtime = 'nodejs';

function bearerToken(value: string | null) {
  if (!value?.startsWith('Bearer ')) return null;
  const token = value.slice(7);
  return token.length <= 8192 ? token : null;
}

export async function POST(request: Request) {
  try {
    const rejection = rejectRequest(request);
    if (rejection) return rejection;
    const token = bearerToken(await authorization(request));
    if (!token) return reply(401, { error: 'unauthorized' });
    const identity = await verifyIdentity(token);
    if (!identity) return reply(401, { error: 'unauthorized' });
    if (!await quizCommands.takeBudget('submit', identity.subject)) return reply(429, { error: 'rate_limited' });

    const body = await boundedJson(request);
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof (body as Record<string, unknown>).action !== 'string') {
      return reply(400, { error: 'invalid_input' });
    }
    const input = body as Record<string, unknown>;
    const config = authProviderConfiguration();
    if (input.action === 'begin') {
      if (Object.keys(input).length !== 1) return reply(400, { error: 'invalid_input' });
      const result = await beginTotpSetup(config, token);
      return reply(200, result);
    }
    if (input.action === 'cancel') {
      if (Object.keys(input).length !== 2 || typeof input.factorId !== 'string') return reply(400, { error: 'invalid_input' });
      await cancelTotpSetup(config, token, input.factorId);
      return reply(200, { cancelled: true });
    }
    if (input.action === 'verify') {
      if (Object.keys(input).length !== 3 || typeof input.factorId !== 'string' ||
          typeof input.code !== 'string' || !/^[0-9]{6}$/.test(input.code)) return reply(400, { error: 'invalid_input' });
      const session = await verifyTotpSetup(config, token, input.factorId, input.code);
      const verifiedIdentity = await verifyIdentity(session.accessToken);
      if (!verifiedIdentity || verifiedIdentity.subject !== identity.subject || !verifiedIdentity.mfa) {
        return reply(503, { error: 'temporarily_unavailable' });
      }
      const response = NextResponse.json({ verified: true }, { headers: { 'Cache-Control': 'no-store' } });
      response.cookies.set(sessionCookie, session.accessToken, {
        httpOnly: true, secure: appOrigin()?.startsWith('https://'), sameSite: 'strict', path: '/',
        maxAge: Math.max(0, Math.min(900, session.expiresAt - Math.floor(Date.now() / 1000))),
      });
      return response;
    }
    return reply(400, { error: 'invalid_input' });
  } catch (error) {
    const status = error instanceof MfaProviderError ? error.status : (error as { status?: unknown })?.status;
    if (status === 429) return reply(429, { error: 'rate_limited' });
    if (status === 400 || status === 422) return reply(400, { error: 'invalid_code' });
    if (status === 403 || status === 404) return reply(403, { error: 'factor_unavailable' });
    if (status === 409) return reply(409, { error: 'factor_conflict' });
    console.error('Authenticator setup service failure', { status: typeof status === 'number' ? status : undefined });
    return reply(503, { error: 'temporarily_unavailable' });
  }
}
