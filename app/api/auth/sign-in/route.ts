import { NextResponse } from 'next/server';
import { sessionCookie, signIn } from '../../../../server/auth';
import { appOrigin } from '../../../../server/config';
import { quizCommands } from '../../../../server/database';
import { boundedJson, rejectRequest, reply } from '../../../../server/http';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const rejection = rejectRequest(request);
    if (rejection) return rejection;
    const body = await boundedJson(request);
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some(key => !['email', 'password', 'code'].includes(key)) ||
        !('email' in body) || typeof body.email !== 'string' || body.email.length > 254 || !body.email.includes('@') ||
        !('password' in body) || typeof body.password !== 'string' || !body.password || body.password.length > 1024 ||
        ('code' in body && (typeof body.code !== 'string' || !/^[0-9]{6}$/.test(body.code)))) {
      return reply(400, { error: 'invalid_input' });
    }
    if (!await quizCommands.takeBudget('preauth', null)) return reply(429, { error: 'rate_limited' });
    const session = await signIn(body.email, body.password, 'code' in body ? body.code as string : undefined);
    if (!session) return reply(401, { error: 'unauthorized' });
    const response = NextResponse.json({ signedIn: true }, { headers: { 'Cache-Control': 'no-store' } });
    response.cookies.set(sessionCookie, session.token, {
      httpOnly: true, secure: appOrigin()?.startsWith('https://'), sameSite: 'strict', path: '/',
      maxAge: Math.max(0, Math.min(900, session.expiresAt - Math.floor(Date.now() / 1000))),
    });
    return response;
  } catch (error) {
    // Report a bounded classification without logging credentials or request data.
    const detail = error as { name?: unknown; code?: unknown; status?: unknown };
    const name = typeof detail?.name === 'string' && /^[A-Za-z]{1,40}$/.test(detail.name) ? detail.name : 'Error';
    const code = typeof detail?.code === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(detail.code) ? detail.code : undefined;
    const status = typeof detail?.status === 'number' ? detail.status : undefined;
    console.error('Sign-in service failure', { name, code, status });
    return reply(503, { error: 'temporarily_unavailable' });
  }
}
