export {};
const origin = 'http://localhost:3000';
const response = await fetch(`${origin}/api/auth/sign-in`, {
  method: 'POST', headers: { origin, 'content-type': 'application/json', 'x-venture-request': '1' },
  body: JSON.stringify({ email: process.env.VENTURE_PREVIEW_EMAIL, password: process.env.VENTURE_PREVIEW_PASSWORD }),
  signal: AbortSignal.timeout(10000),
});
console.log(`Local preview password sign-in HTTP ${response.status}.`);
if (response.ok) {
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  if (cookie) await fetch(`${origin}/api/auth/sign-out`, { method: 'POST', headers: { origin, 'x-venture-request': '1', cookie }, signal: AbortSignal.timeout(10000) });
} else process.exitCode = 1;
