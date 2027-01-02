'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { parseRecoveryFragment, recoveryPasswordIssue, type RecoverySessionTokens } from '../recovery-token';

type State = { kind: 'checking' } | { kind: 'invalid' } | { kind: 'ready'; tokens: RecoverySessionTokens } | { kind: 'done' };

export default function ResetPasswordPage() {
  const [state, setState] = useState<State>({ kind: 'checking' });
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    const tokens = parseRecoveryFragment(window.location.hash);
    window.history.replaceState(null, '', '/reset-password');
    setState(tokens ? { kind: 'ready', tokens } : { kind: 'invalid' });
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.kind !== 'ready') return;
    const issue = recoveryPasswordIssue(password, confirmation);
    if (issue) {
      setStatus(issue === 'mismatch' ? 'The passwords do not match.' : 'Choose a password of at least 12 characters and no more than 1,024 characters.');
      return;
    }
    setBusy(true);
    setStatus('');
    try {
      const response = await fetch('/api/auth/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Venture-Request': '1' },
        body: JSON.stringify({ action: 'complete', accessToken: state.tokens.accessToken, refreshToken: state.tokens.refreshToken, password }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) {
        setStatus(result.error === 'invalid_recovery'
          ? 'This recovery link is expired or already used. Request a fresh link and try again.'
          : result.error === 'invalid_input'
            ? 'The password was rejected. Choose a different password and try again.'
            : 'We could not update the password right now. Try again or request a fresh link.');
        return;
      }
      setPassword('');
      setConfirmation('');
      setState({ kind: 'done' });
      setStatus('Password updated. All sessions were signed out; sign in again with the new password.');
    } catch {
      setStatus('We could not update the password right now. Try again or request a fresh link.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto grid min-h-screen max-w-3xl content-center gap-5 px-5 py-12">
    <Link href="/" className="justify-self-start text-sm underline">Back to c2c</Link>
    <section className="rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8" aria-labelledby="reset-password-title">
      <p className="font-mono text-xs uppercase tracking-widest text-accent-text">Account recovery</p>
      <h1 id="reset-password-title" className="mt-2 text-3xl font-bold">Choose a new password</h1>
      {state.kind === 'checking' && <p className="mt-4" role="status">Checking your recovery link…</p>}
      {state.kind === 'invalid' && <div className="mt-4 grid gap-3"><p role="alert">This recovery link is missing, expired, or not valid for password recovery.</p><Link className="underline" href="/">Return to sign in and request another link.</Link></div>}
      {state.kind === 'done' && <p className="mt-4" role="status">{status}</p>}
      {state.kind === 'ready' && <form className="mt-5 grid max-w-xl gap-3" onSubmit={submit}>
        <p className="text-sm text-muted">Use at least 12 characters. Saving a new password signs out existing sessions; you will need to sign in again.</p>
        <label>New password<input type="password" autoComplete="new-password" required minLength={12} maxLength={1024} value={password} onChange={event => setPassword(event.target.value)} /></label>
        <label>Confirm new password<input type="password" autoComplete="new-password" required minLength={12} maxLength={1024} value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label>
        <button type="submit" className="justify-self-start" disabled={busy}>{busy ? 'Updating password…' : 'Update password'}</button>
        {status && <p role="alert">{status}</p>}
      </form>}
    </section>
  </main>;
}
