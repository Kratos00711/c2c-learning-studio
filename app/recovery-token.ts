export type RecoverySessionTokens = { accessToken: string; refreshToken: string };
export type RecoveryPasswordIssue = 'too_short' | 'too_long' | 'contains_null' | 'mismatch';
const accessTokenFormat = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function parseRecoveryFragment(fragment: string): RecoverySessionTokens | null {
  if (fragment.length > 16384) return null;
  const parameters = new URLSearchParams(fragment.startsWith('#') ? fragment.slice(1) : fragment);
  const access = parameters.getAll('access_token');
  const refresh = parameters.getAll('refresh_token');
  const type = parameters.getAll('type');
  if (access.length !== 1 || refresh.length !== 1 || type.length !== 1 || type[0] !== 'recovery' ||
      access[0].length > 8192 || !accessTokenFormat.test(access[0]) || !/^[A-Za-z0-9._~-]{20,4096}$/.test(refresh[0])) return null;
  return { accessToken: access[0], refreshToken: refresh[0] };
}

export function recoveryPasswordIssue(password: string, confirmation: string): RecoveryPasswordIssue | null {
  if (password.length < 12) return 'too_short';
  if (password.length > 1024) return 'too_long';
  if (password.includes('\u0000')) return 'contains_null';
  if (password !== confirmation) return 'mismatch';
  return null;
}
