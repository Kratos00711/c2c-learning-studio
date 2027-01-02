type VerifiedIdentity = { issuer: string; subject: string };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emptySessionId = '00000000-0000-0000-0000-000000000000';

export function isVerifiedIdentityClaims(
  claims: unknown,
  identity: VerifiedIdentity,
  nowSeconds = Date.now() / 1000,
): claims is Record<string, unknown> & { sub: string; session_id: string; exp: number } {
  if (claims === null || typeof claims !== 'object' || Array.isArray(claims)) return false;
  const value = claims as Record<string, unknown>;
  return value.iss === identity.issuer && value.aud === 'authenticated' &&
    value.sub === identity.subject && typeof value.sub === 'string' && uuid.test(value.sub) &&
    typeof value.session_id === 'string' && uuid.test(value.session_id) && value.session_id !== emptySessionId &&
    typeof value.exp === 'number' && value.exp > nowSeconds;
}
