export type MfaProviderConfig = { origin: string; key: string };
export type TotpFactor = { id: string; factor_type: 'totp'; status: 'verified' | 'unverified' };
export type TotpSetup = { factorId: string; qrCode: string | null; secret: string; uri: string };
export type TotpBeginResult =
  | { state: 'created'; setup: TotpSetup }
  | { state: 'already_enabled' }
  | { state: 'pending'; factorIds: string[] };

export class MfaProviderError extends Error {
  readonly status: number;
  constructor(status: number) {
    super('Authenticator service request failed');
    this.name = 'MfaProviderError';
    this.status = status;
  }
}

type ProviderFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function request<T>(config: MfaProviderConfig, token: string, path: string, method: string,
  body?: unknown, fetcher: ProviderFetch = fetch): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(new URL(`/auth/v1/${path}`, config.origin), {
      method,
      headers: {
        apikey: config.key,
        authorization: `Bearer ${token}`,
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new MfaProviderError(503);
  }
  if (!response.ok) throw new MfaProviderError(response.status);
  try { return await response.json() as T; }
  catch { throw new MfaProviderError(502); }
}

async function totpFactors(config: MfaProviderConfig, token: string, fetcher: ProviderFetch) {
  const user = await request<{ factors?: unknown }>(config, token, 'user', 'GET', undefined, fetcher);
  if (!Array.isArray(user.factors)) return [] as TotpFactor[];
  return user.factors.filter((item): item is TotpFactor => !!item && typeof item === 'object'
    && (item as Record<string, unknown>).factor_type === 'totp'
    && ((item as Record<string, unknown>).status === 'verified' || (item as Record<string, unknown>).status === 'unverified')
    && typeof (item as Record<string, unknown>).id === 'string' && uuid.test((item as Record<string, unknown>).id as string))
    .map(item => ({ id: item.id, factor_type: 'totp' as const, status: item.status }));
}

export async function beginTotpSetup(config: MfaProviderConfig, token: string, fetcher: ProviderFetch = fetch): Promise<TotpBeginResult> {
  const factors = await totpFactors(config, token, fetcher);
  if (factors.some(item => item.status === 'verified')) return { state: 'already_enabled' };
  const pending = factors.filter(item => item.status === 'unverified').map(item => item.id);
  if (pending.length) return { state: 'pending', factorIds: pending };

  const factor = await request<{ id?: unknown; status?: unknown; factor_type?: unknown; totp?: { qr_code?: unknown; secret?: unknown; uri?: unknown } }>(
    config, token, 'factors', 'POST', { factor_type: 'totp', friendly_name: 'c2c authenticator', issuer: 'c2c' }, fetcher);
  const rawQr = typeof factor.totp?.qr_code === 'string' ? factor.totp.qr_code : '';
  const secret = typeof factor.totp?.secret === 'string' ? factor.totp.secret : '';
  const uri = typeof factor.totp?.uri === 'string' ? factor.totp.uri : '';
  if (typeof factor.id !== 'string' || !uuid.test(factor.id) || factor.status !== 'unverified' || factor.factor_type !== 'totp'
      || !/^[A-Z2-7]{16,256}={0,6}$/.test(secret) || !/^otpauth:\/\/totp\/[\x21-\x7e]{1,900}$/.test(uri)) {
    throw new MfaProviderError(502);
  }
  let qrCode: string | null = null;
  if (rawQr.length > 0 && rawQr.length <= 16384 && /<svg[\s>]/i.test(rawQr) &&
      !/<(?:script|foreignObject|image|style|iframe|object|use|animate|set)\b/i.test(rawQr) &&
      !/\b(?:href|xlink:href)\s*=|url\s*\(|\bon[a-z]+\s*=|<!DOCTYPE|<!ENTITY/i.test(rawQr)) {
    qrCode = `data:image/svg+xml;utf-8,${encodeURIComponent(rawQr)}`;
  }
  return { state: 'created', setup: { factorId: factor.id, qrCode, secret, uri } };
}

export async function verifyTotpSetup(config: MfaProviderConfig, token: string, factorId: string, code: string,
  fetcher: ProviderFetch = fetch): Promise<{ accessToken: string; expiresAt: number }> {
  const factors = await totpFactors(config, token, fetcher);
  const factor = factors.find(item => item.id === factorId);
  if (!factor || factor.status !== 'unverified') throw new MfaProviderError(403);
  const challenge = await request<{ id?: unknown }>(config, token, `factors/${factorId}/challenge`, 'POST', {}, fetcher);
  if (typeof challenge.id !== 'string' || !uuid.test(challenge.id)) throw new MfaProviderError(502);
  const result = await request<{ access_token?: unknown; expires_in?: unknown }>(config, token,
    `factors/${factorId}/verify`, 'POST', { challenge_id: challenge.id, code }, fetcher);
  if (typeof result.access_token !== 'string' || result.access_token.length > 8192
      || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(result.access_token)
      || typeof result.expires_in !== 'number' || !Number.isInteger(result.expires_in) || result.expires_in < 1 || result.expires_in > 3600) {
    throw new MfaProviderError(502);
  }
  return { accessToken: result.access_token, expiresAt: Math.floor(Date.now() / 1000) + result.expires_in };
}

export async function cancelTotpSetup(config: MfaProviderConfig, token: string, factorId: string, fetcher: ProviderFetch = fetch) {
  const factors = await totpFactors(config, token, fetcher);
  const factor = factors.find(item => item.id === factorId);
  if (!factor || factor.status !== 'unverified') throw new MfaProviderError(403);
  await request(config, token, `factors/${factorId}`, 'DELETE', undefined, fetcher);
}
