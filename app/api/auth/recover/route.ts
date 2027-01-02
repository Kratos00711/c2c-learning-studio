import { NextResponse } from 'next/server';
import { completePasswordRecovery, requestPasswordRecovery, sessionCookie } from '../../../../server/auth';
import { appOrigin, accessToken } from '../../../../server/config';
import { quizCommands } from '../../../../server/database';
import { boundedJson, rejectRequest, reply } from '../../../../server/http';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const rejection = rejectRequest(request);
    if (rejection) return rejection;
    const body = await boundedJson(request);
    if (!body || typeof body !== 'object' || Array.isArray(body) || typeof (body as Record<string, unknown>).action !== 'string') {
      return reply(400, { error: 'invalid_input' });
    }
    const input = body as Record<string, unknown>;
    if (input.action === 'request') {
      if (Object.keys(input).length !== 2 || typeof input.email !== 'string' || input.email.length > 254 ||
          input.email.trim() !== input.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) return reply(400, { error: 'invalid_input' });
      if (!await quizCommands.takeBudget('preauth', null)) return reply(429, { error: 'rate_limited' });
      await requestPasswordRecovery(input.email);
      return reply(200, { requested: true });
    }
    if (input.action === 'complete') {
      if (Object.keys(input).length !== 4 || typeof input.accessToken !== 'string' || input.accessToken.length > 8192 || !accessToken.test(input.accessToken) ||
          typeof input.refreshToken !== 'string' || !/^[A-Za-z0-9._~-]{20,4096}$/.test(input.refreshToken) ||
          typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 1024 || input.password.includes('\u0000')) {
        return reply(400, { error: 'invalid_input' });
      }
      if (!await quizCommands.takeBudget('preauth', null)) return reply(429, { error: 'rate_limited' });
      const result = await completePasswordRecovery(input.accessToken, input.refreshToken, input.password);
      if (!result.ok) return reply(400, { error: result.reason === 'link' ? 'invalid_recovery' : 'invalid_input' });
      const response = NextResponse.json({ updated: true }, { headers: { 'Cache-Control': 'no-store' } });
      response.cookies.set(sessionCookie, '', {
        path: '/', maxAge: 0, httpOnly: true, sameSite: 'strict', secure: appOrigin()?.startsWith('https://'),
      });
      return response;
    }
    return reply(400, { error: 'invalid_input' });
  } catch (error) {
    const detail = error as { name?: unknown; code?: unknown; status?: unknown };
    const name = typeof detail?.name === 'string' && /^[A-Za-z]{1,40}$/.test(detail.name) ? detail.name : 'Error';
    const code = typeof detail?.code === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(detail.code) ? detail.code : undefined;
    const status = typeof detail?.status === 'number' ? detail.status : undefined;
    console.error('Password recovery service failure', { name, code, status });
    return reply(status === 429 ? 429 : 503, { error: status === 429 ? 'rate_limited' : 'temporarily_unavailable' });
  }
}
