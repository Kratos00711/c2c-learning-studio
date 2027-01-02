import { cookies } from 'next/headers';
import { revokeSession, sessionCookie } from '../../../../server/auth';
import { appOrigin } from '../../../../server/config';
import { rejectRequest, reply } from '../../../../server/http';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const rejection = rejectRequest(request);
    if (rejection) return rejection;
    const jar = await cookies();
    const token = jar.get(sessionCookie)?.value;
    if (token) {
      await revokeSession(token, 'global');
      jar.set(sessionCookie, '', {
        path: '/', maxAge: 0, httpOnly: true, sameSite: 'strict', secure: appOrigin()?.startsWith('https://'),
      });
    }
    return reply(200, { signedOut: true, scope: 'global' });
  } catch {
    return reply(503, { error: 'temporarily_unavailable' });
  }
}
