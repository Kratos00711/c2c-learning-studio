import 'server-only';
import { cookies } from 'next/headers';
import { sessionCookie } from './auth';
import { appOrigin } from './config';

export function reply(status: number, body: unknown, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('Cache-Control', 'no-store');
  if (status === 429) responseHeaders.set('Retry-After', '60');
  return Response.json(body, { status, headers: responseHeaders });
}

export function rejectRequest(request: Request) {
  const origin = appOrigin();
  if (!origin) return reply(503, { error: 'temporarily_unavailable' });
  // The exact origin and non-simple header protect cookie-backed API posts from CSRF.
  if (request.headers.get('origin') !== origin || request.headers.get('x-venture-request') !== '1') {
    return reply(403, { error: 'origin_denied' });
  }
  return null;
}

export async function authorization(request: Request) {
  const header = request.headers.get('authorization');
  if (header !== null) return header;
  const token = (await cookies()).get(sessionCookie)?.value;
  return token ? 'Bearer ' + token : null;
}

export async function boundedJson(request: Request, maxBytes = 4096): Promise<unknown> {
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return null;
  const body = request.body?.getReader();
  if (!body) return null;
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('body timeout')), 2000);
  });
  try {
    while (true) {
      const chunk = await Promise.race([body.read(), deadline]);
      if (chunk.done) return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
      if (length + chunk.value.length > bytes.length) return null;
      bytes.set(chunk.value, length);
      length += chunk.value.length;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    void body.cancel().catch(() => {});
  }
}
