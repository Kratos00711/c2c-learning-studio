import type { ChildProcess } from 'node:child_process';

// Only extract bounded classifications from our own structured error logs.
// Never forward raw server output, request bodies, URLs, cookies or tokens.
export function attachSafeDiagnostics(server: ChildProcess) {
  let pending = '';
  server.stderr?.on('data', (chunk: Buffer) => {
    pending += chunk.toString('utf8');
    const lines = pending.split(/\r?\n/);
    pending = (lines.pop() ?? '').slice(-2048);
    for (const line of lines) {
      if (line.includes('Sign-in service failure')) {
        const name = /\bname:\s*'([A-Za-z]{1,40})'/.exec(line)?.[1] ?? 'Error';
        const status = /\bstatus:\s*(\d{1,3})\b/.exec(line)?.[1] ?? 'unknown';
        console.error(`Synthetic server sign-in classification: ${name}, status ${status}`);
      } else if (line.includes('Authenticator setup service failure')) {
        const status = /\bstatus:\s*(\d{1,3})\b/.exec(line)?.[1] ?? 'unknown';
        console.error(`Synthetic server authenticator classification: status ${status}`);
      } else if (line.includes('Workflow service failure')) {
        const fragment = line.slice(line.indexOf('{'));
        try {
          const data = JSON.parse(fragment) as { action?: unknown; name?: unknown; code?: unknown; status?: unknown };
          const safe = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(value) ? value : 'unknown';
          const status = typeof data.status === 'number' && Number.isInteger(data.status) && data.status >= 0 && data.status <= 999 ? data.status : 'unknown';
          console.error(`Synthetic server workflow classification: ${safe(data.action)}, ${safe(data.name)}, ${safe(data.code)}, status ${status}`);
        } catch { console.error('Synthetic server workflow classification unavailable'); }
      }
    }
  });
}
