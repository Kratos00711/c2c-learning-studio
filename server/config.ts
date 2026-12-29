import 'server-only';

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const accessToken = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
export const loopback = (host: string) => host === 'localhost' || host === '127.0.0.1';

export function appOrigin() {
  const origin = process.env.VENTURE_ORIGIN;
  if (!origin) return null;
  const url = new URL(origin);
  if (url.origin !== origin ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url.hostname)))) {
    throw new Error('Invalid VENTURE_ORIGIN');
  }
  return origin;
}
