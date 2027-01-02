'use client';

import { useState, type FormEvent } from 'react';
import { WorkflowPanel } from './workflow-panel';
import { StudentPortal } from './c2c/student-portal';
import { OrganisationPortal } from './c2c/organisation-portal';
import { AdminPortal } from './c2c/admin-portal';
import { CohortInvitationAccept } from './cohort-invitation-accept';

const headers = { 'Content-Type': 'application/json', 'X-Venture-Request': '1' };
const messages: Record<string, string> = {
  unauthorized: 'Sign in with an invited account.',
  mfa_required: 'Sign in with your authenticator code for staff or admin access.',
  not_permitted: 'Your account does not have access to this workspace.',
  invalid_input: 'Check the fields and try again.',
  rate_limited: 'Too many requests. Try again in a minute.',
  temporarily_unavailable: 'The development service is temporarily unavailable.',
  invalid_code: 'That authenticator code was not accepted. Check the code and try again.',
  factor_conflict: 'An authenticator is already enabled or a setup is already pending. Refresh account settings and try again.',
  factor_unavailable: 'That authenticator setup is no longer available for this account.',
};

type ActiveWorkspace = { orgId: string; author: boolean } | { admin: true };
type AccountSummary = { email: string | null; mfaVerified: boolean };
type AccountState = { status: 'ready'; value: AccountSummary } | { status: 'error' };
type TotpSetup = { factorId: string; qrCode: string | null; secret: string; uri: string };

export function WorkspaceForm({ portal = false, onActiveChange }: { portal?: boolean; onActiveChange?: (active: ActiveWorkspace | null) => void } = {}) {
  const [workspace, setWorkspace] = useState('student');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState<ActiveWorkspace | null>(null);
  const [account, setAccount] = useState<AccountState | null>(null);
  const [accountOpen, setAccountOpen] = useState(true);
  const [totpSetup, setTotpSetup] = useState<TotpSetup | null>(null);
  const [pendingTotpFactors, setPendingTotpFactors] = useState<string[]>([]);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [email, setEmail] = useState('');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [organisations, setOrganisations] = useState<{ organisationId: string }[]>([]);
  const [organisationNextAfter, setOrganisationNextAfter] = useState<string | null>(null);

  function updateActive(value: ActiveWorkspace | null) {
    setActive(value);
    setAccountOpen(!value);
    if (!value) setAccount(null);
    onActiveChange?.(value);
  }
  function allowLeavingWorkspace() {
    return !hasUnsavedChanges || window.confirm('You have unsaved changes or an unconfirmed publish request. Leave this workspace?');
  }

  async function post(path: string, success: string, body?: object) {
    setStatus('');
    setBusy(true);
    try {
      const response = await fetch(path, { method: 'POST', headers, body: body && JSON.stringify(body) });
      const payload: unknown = await response.json();
      const details = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
      setStatus(response.ok ? success : (typeof details.error === 'string' ? messages[details.error] : undefined) ?? messages.temporarily_unavailable);
      return response.ok ? details : null;
    } catch {
      setStatus(messages.temporarily_unavailable);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function loadOrganisations(after: string | null = null) {
    setBusy(true);
    setStatus('');
    try {
      const response = await fetch('/api/workspaces/list', {
        method: 'POST', headers, body: JSON.stringify({ workspace, after }),
      });
      const payload: unknown = await response.json();
      const result = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
      if (!response.ok) {
        setStatus(messages[typeof result.error === 'string' ? result.error : ''] ?? messages.temporarily_unavailable);
        return;
      }
      if (!Array.isArray(result.workspaces) || result.workspaces.some(item =>
        !item || typeof item !== 'object' || typeof (item as Record<string, unknown>).organisationId !== 'string') ||
          (result.nextAfter !== null && typeof result.nextAfter !== 'string')) {
        setStatus(messages.temporarily_unavailable);
        return;
      }
      const page = result.workspaces as { organisationId: string }[];
      setOrganisations(current => after === null ? page : [
        ...current,
        ...page.filter(item => !current.some(existing => existing.organisationId === item.organisationId)),
      ]);
      setOrganisationNextAfter(result.nextAfter as string | null);
      setStatus(after === null
        ? page.length ? 'Choose an available organisation.' : 'No organisations available for this workspace.'
        : page.length ? `Loaded ${page.length} more organisations.` : 'No more organisations are available.');
    } catch {
      setStatus(messages.temporarily_unavailable);
    } finally {
      setBusy(false);
    }
  }

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!allowLeavingWorkspace()) return;
    updateActive(null);
    setOrganisations([]);
    setOrganisationNextAfter(null);
    const form = event.currentTarget;
    const fields = new FormData(form);
    const body = { email: fields.get('email'), password: fields.get('password'), code: fields.get('code') || undefined };
    const password = form.elements.namedItem('password');
    const code = form.elements.namedItem('code');
    if (password instanceof HTMLInputElement) password.value = '';
    if (code instanceof HTMLInputElement) code.value = '';
    await post('/api/auth/sign-in', 'Signed in.', body);
  }

  async function submitRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim()) return;
    await post('/api/auth/recover', 'If an invited account matches that email, a recovery link has been sent.', { action: 'request', email: email.trim() });
  }

  async function beginTotpSetup() {
    setStatus('');
    setBusy(true);
    try {
      const response = await fetch('/api/auth/mfa', { method: 'POST', headers, body: JSON.stringify({ action: 'begin' }) });
      const payload: unknown = await response.json();
      const result = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
      if (!response.ok) { setStatus(messages[typeof result.error === 'string' ? result.error : ''] ?? messages.temporarily_unavailable); return; }
      if (result.state === 'already_enabled') {
        if (account?.status === 'ready') setAccount({ status: 'ready', value: { ...account.value, mfaVerified: true } });
        setStatus('An authenticator is already enabled for this account.');
      } else if (result.state === 'pending' && Array.isArray(result.factorIds) && result.factorIds.every(id => typeof id === 'string')) {
        setPendingTotpFactors(result.factorIds as string[]);
        setTotpSetup(null);
        setStatus('A previous setup is unfinished. Cancel it here, then start a new setup.');
      } else if (result.state === 'created' && result.setup && typeof result.setup === 'object') {
        const setup = result.setup as Record<string, unknown>;
        if (typeof setup.factorId !== 'string' || (setup.qrCode !== null && typeof setup.qrCode !== 'string') ||
            typeof setup.secret !== 'string' || typeof setup.uri !== 'string') {
          setStatus(messages.temporarily_unavailable);
          return;
        }
        setPendingTotpFactors([]);
        setTotpSetup({ factorId: setup.factorId, qrCode: setup.qrCode, secret: setup.secret, uri: setup.uri });
        setStatus('Scan the QR code or enter the setup key in your authenticator app, then verify a code.');
      } else setStatus(messages.temporarily_unavailable);
    } catch { setStatus(messages.temporarily_unavailable); }
    finally { setBusy(false); }
  }

  async function cancelTotpFactor(factorId: string) {
    setStatus('');
    setBusy(true);
    try {
      const response = await fetch('/api/auth/mfa', { method: 'POST', headers, body: JSON.stringify({ action: 'cancel', factorId }) });
      const payload: unknown = await response.json();
      const result = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
      if (!response.ok) { setStatus(messages[typeof result.error === 'string' ? result.error : ''] ?? messages.temporarily_unavailable); return; }
      setPendingTotpFactors(ids => ids.filter(id => id !== factorId));
      setTotpSetup(null);
      setTotpCode('');
      setStatus('Unfinished authenticator setup cancelled.');
    } catch { setStatus(messages.temporarily_unavailable); }
    finally { setBusy(false); }
  }

  async function verifyTotp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!totpSetup) return;
    setStatus('');
    setBusy(true);
    try {
      const response = await fetch('/api/auth/mfa', { method: 'POST', headers, body: JSON.stringify({ action: 'verify', factorId: totpSetup.factorId, code: totpCode }) });
      const payload: unknown = await response.json();
      const result = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
      if (!response.ok) { setStatus(messages[typeof result.error === 'string' ? result.error : ''] ?? messages.temporarily_unavailable); return; }
      if (account?.status === 'ready') setAccount({ status: 'ready', value: { ...account.value, mfaVerified: true } });
      setTotpSetup(null);
      setPendingTotpFactors([]);
      setTotpCode('');
      setStatus('Authenticator verified. This session now uses multi-factor authentication. Sign in again on other devices.');
    } catch { setStatus(messages.temporarily_unavailable); }
    finally { setBusy(false); }
  }

  async function signOut() {
    if (!allowLeavingWorkspace()) return;
    const result = await post('/api/auth/sign-out', 'Signed out.');
    if (!result) return;
    updateActive(null);
    setOrganisations([]);
    setWorkspace('student');
    setRecoveryMode(false);
  }

  async function signOutEverywhere() {
    if (!allowLeavingWorkspace() || !window.confirm('This will sign out this account on every device. Continue?')) return;
    const result = await post('/api/auth/sign-out-all', 'Signed out on all devices.');
    if (!result) return;
    updateActive(null);
    setOrganisations([]);
    setWorkspace('student');
    setRecoveryMode(false);
  }

  async function checkWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!allowLeavingWorkspace()) return;
    updateActive(null);
    const org = new FormData(event.currentTarget).get('organisation');
    const path = '/api/workspaces/' + workspace + (workspace === 'admin' ? '' : '/' + encodeURIComponent(String(org)));
    const result = await post(path, 'Workspace access confirmed.');
    if (result) {
      const validAccount = (typeof result.email === 'string' || result.email === null) && typeof result.mfaVerified === 'boolean';
      setAccount(validAccount
        ? { status: 'ready', value: { email: typeof result.email === 'string' ? result.email : null, mfaVerified: result.mfaVerified as boolean } }
        : { status: 'error' });
      if (workspace !== 'admin') updateActive({ orgId: String(org), author: workspace === 'organisation' });
      else if (portal) updateActive({ admin: true });
    }
  }

  return (
    <section className={`rounded-2xl border p-6 shadow-sm sm:p-8 ${portal ? 'border-line bg-surface text-ink' : 'border-slate-200 bg-white'}`} aria-label="Workspace access">
      {portal && active && <button type="button" className="secondary" aria-expanded={accountOpen} aria-controls="workspace-account-controls" onClick={() => setAccountOpen(open => !open)}>Account and workspace</button>}
      <div id="workspace-account-controls" hidden={portal && !!active && !accountOpen} className={portal && active && !accountOpen ? 'hidden' : ''}>
      {active && <section aria-label="Signed-in account details" className="mb-5 rounded-[10px] border border-line bg-bg p-4">
        <h2 className="font-display text-lg font-bold">Signed-in account</h2>
        {!account ? <p role="status" className="mt-2 text-sm text-muted">Confirm a workspace to load verified account details.</p> : account.status === 'error' ? <p role="alert" className="mt-2 text-sm text-muted">Verified account details were not returned. Check workspace access again.</p> : <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">Email</dt><dd className="break-all font-medium">{account.value.email ?? 'No email address is recorded for this account.'}</dd></div>
          <div><dt className="text-muted">Current workspace</dt><dd className="font-medium">{'admin' in active ? 'Platform admin' : active.author ? 'Organisation staff' : 'Student'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-muted">Multi-factor authentication</dt><dd className="font-medium">{account.value.mfaVerified ? 'Verified for this session' : 'Not verified for this session'}</dd></div>
        </dl>}
        <p className="mt-3 text-xs text-muted">These details came from the verified workspace access check. They do not grant workspace access; each action still checks permissions on the server.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {account?.status === 'ready' && account.value.email && <button type="button" className="secondary" disabled={busy} onClick={() => {
            setEmail(account.value.email!);
            setRecoveryMode(true);
            setStatus('');
          }}>{recoveryMode ? 'Password reset form open' : 'Reset password'}</button>}
          {account?.status === 'ready' && !account.value.mfaVerified && <button type="button" className="secondary" disabled={busy} onClick={() => void beginTotpSetup()}>Set up authenticator</button>}
          <button type="button" className="secondary" disabled={busy} onClick={() => void signOut()}>Sign out</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => void signOutEverywhere()}>Sign out on all devices</button>
        </div>
        {pendingTotpFactors.length > 0 && <div className="mt-4 grid gap-2 border-t border-line pt-4">
          <h3 className="font-display text-lg font-bold">Unfinished authenticator setup</h3>
          <p className="text-sm text-muted">The setup key is only shown once. Cancel this unfinished factor before starting over.</p>
          {pendingTotpFactors.map(id => <button key={id} type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void cancelTotpFactor(id)}>Cancel unfinished setup</button>)}
        </div>}
        {totpSetup && <form onSubmit={verifyTotp} className="mt-4 grid gap-3 border-t border-line pt-4">
          <h3 className="font-display text-lg font-bold">Set up an authenticator</h3>
          <p className="text-sm text-muted">Scan this code with your authenticator app. If scanning is unavailable, enter the setup key manually. Keep the key private.</p>
          {totpSetup.qrCode && <img src={totpSetup.qrCode} alt="Authenticator setup QR code" className="h-48 w-48 rounded-md border border-line bg-white p-2" />}
          <div><span className="block text-sm text-muted">Manual setup key</span><code className="mt-1 block break-all rounded bg-bg p-2 text-sm">{totpSetup.secret}</code></div>
          <label>6-digit authenticator code<input name="totp-code" type="text" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" required maxLength={6} value={totpCode} onChange={event => setTotpCode(event.target.value)} /></label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || totpCode.length !== 6}>Verify authenticator</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => void cancelTotpFactor(totpSetup.factorId)}>Cancel setup</button>
          </div>
        </form>}
        {recoveryMode && <form method="post" action="/api/auth/recover" onSubmit={submitRecovery} className="mt-4 grid gap-3 border-t border-line pt-4">
          <h3 className="font-display text-lg font-bold">Reset password</h3>
          <p className="text-sm text-muted">A recovery link will be sent to this email. We show the same confirmation whether or not the account can be recovered.</p>
          <label>Email<input name="email" type="email" required maxLength={254} autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} /></label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy}>Send recovery link</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => { setRecoveryMode(false); setStatus(''); }}>Close reset form</button>
          </div>
        </form>}
      </section>}
      {!active && recoveryMode ? <form method="post" action="/api/auth/recover" onSubmit={submitRecovery} className="grid gap-3">
        <h2 className="mb-1 text-xl font-semibold">Recover your account</h2>
        <p className="text-sm text-muted">Enter the email used for your invited account. We will show the same confirmation either way.</p>
        <label>Email<input name="email" type="email" required maxLength={254} autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} /></label>
        <div className="mt-1 flex flex-wrap gap-3">
          <button type="submit" disabled={busy}>Send recovery link</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => { setRecoveryMode(false); setStatus(''); }}>Back to sign in</button>
        </div>
      </form> : !active && <form method="post" action="/api/auth/sign-in" onSubmit={submitLogin} className="grid gap-3">
        <h2 className="mb-1 text-xl font-semibold">Sign in</h2>
        <label>Email<input name="email" type="email" required maxLength={254} autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} /></label>
        <label>Password<input name="password" type="password" required maxLength={1024} autoComplete="current-password" /></label>
        <label>Authenticator code for staff and admins<input name="code" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" /></label>
        <div className="mt-1 flex flex-wrap gap-3">
          <button type="submit" disabled={busy}>Sign in</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => { setStatus(''); setRecoveryMode(true); }}>Forgot password?</button>
        </div>
      </form>}
      <form id="workspace-access-form" onSubmit={checkWorkspace} className="mt-7 grid gap-3 border-t border-slate-200 pt-6">
        <h2 className="text-xl font-semibold">Check workspace access</h2>
        <label>Workspace
          <select value={workspace} disabled={busy} onChange={event => {
            if (!allowLeavingWorkspace()) return;
            updateActive(null);
            setOrganisations([]);
            setOrganisationNextAfter(null);
            setWorkspace(event.target.value);
          }}>
            <option value="student">Student</option>
            <option value="organisation">Organisation</option>
            <option value="admin">Platform admin</option>
          </select>
        </label>
        {workspace !== 'admin' && <>
          <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => {
            setOrganisations([]); setOrganisationNextAfter(null); void loadOrganisations(null);
          }}>Find my organisations</button>
          {organisations.length > 0 ? <label>Organisation<select name="organisation" required>
            {organisations.map(org => <option key={org.organisationId} value={org.organisationId}>{org.organisationId}</option>)}
          </select></label> : <label>Organisation ID<input name="organisation" required maxLength={36} /></label>}
          {organisations.length > 0 && <p className="text-xs text-slate-600">{organisations.length} organisations loaded · 25 per page.</p>}
          {organisationNextAfter && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void loadOrganisations(organisationNextAfter)}>Load more organisations</button>}
        </>}
        <button type="submit" className="justify-self-start" disabled={busy}>Check access</button>
      </form>
      <p role="status" data-account-status className="mt-3 text-sm text-slate-700">{busy ? 'Working…' : status}</p>
      </div>
      {active && !('admin' in active) && !active.author && <CohortInvitationAccept />}
      {active && ('admin' in active ? <AdminPortal /> : portal
        ? active.author ? <OrganisationPortal key={active.orgId} orgId={active.orgId} onUnsavedChange={setHasUnsavedChanges} /> : <StudentPortal key={active.orgId} orgId={active.orgId} onUnsavedChange={setHasUnsavedChanges} />
        : <WorkflowPanel key={active.orgId + active.author} {...active} onUnsavedChange={setHasUnsavedChanges} />)}
    </section>
  );
}
