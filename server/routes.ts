import 'server-only';
import { handle, type Route } from '../gateway/core.ts';
import { verifyIdentity } from './auth';
import { appOrigin, uuid } from './config';
import { hasWorkspaceAccess, query, quizCommands } from './database';
import { authorization, boundedJson, rejectRequest, reply } from './http';

export async function quizRequest(request: Request, route: Route) {
  try {
    const rejection = rejectRequest(request);
    if (rejection) return rejection;
    const response = await handle({
      route,
      method: request.method,
      origin: request.headers.get('origin'),
      authorization: await authorization(request),
      body: await boundedJson(request),
    }, {
      ...quizCommands,
      authenticate: async token => (await verifyIdentity(token))?.subject ?? null,
    }, appOrigin() ?? '');
    return reply(response.status, response.body, response.headers);
  } catch {
    return reply(503, { error: 'temporarily_unavailable' });
  }
}

export async function workspaceRequest(request: Request, workspace: 'student' | 'organisation' | 'admin', org: string | null) {
  try {
    const rejection = rejectRequest(request);
    if (rejection) return rejection;
    if (workspace !== 'admin' && (!org || !uuid.test(org))) return reply(400, { error: 'invalid_input' });
    const token = (await authorization(request))?.match(/^Bearer ([A-Za-z0-9._-]{1,8192})$/)?.[1];
    if (!token) return reply(401, { error: 'unauthorized' });
    if (!await quizCommands.takeBudget('preauth', null)) return reply(429, { error: 'rate_limited' });
    const actor = await verifyIdentity(token);
    if (!actor) return reply(401, { error: 'unauthorized' });
    if (workspace !== 'student' && !actor.mfa) return reply(403, { error: 'mfa_required' });
    if (!await hasWorkspaceAccess(actor.subject, workspace, org)) return reply(403, { error: 'not_permitted' });
    if (!await quizCommands.takeBudget('read', actor.subject)) return reply(429, { error: 'rate_limited' });
    return reply(200, { workspace, organisationId: org, email: actor.email, mfaVerified: actor.mfa });
  } catch {
    return reply(503, { error: 'temporarily_unavailable' });
  }
}

export async function workspaceListRequest(request: Request) {
  try {
    const rejection = rejectRequest(request);
    if (rejection) return rejection;
    const body = await boundedJson(request);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return reply(400, { error: 'invalid_input' });
    }
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some(key => key !== 'workspace' && key !== 'after') ||
        (input.workspace !== 'student' && input.workspace !== 'organisation') ||
        (input.after !== undefined && input.after !== null && (typeof input.after !== 'string' || !uuid.test(input.after)))) return reply(400, { error: 'invalid_input' });
    const token = (await authorization(request))?.match(/^Bearer ([A-Za-z0-9._-]{1,8192})$/)?.[1];
    if (!token) return reply(401, { error: 'unauthorized' });
    if (!await quizCommands.takeBudget('preauth', null)) return reply(429, { error: 'rate_limited' });
    const actor = await verifyIdentity(token);
    if (!actor) return reply(401, { error: 'unauthorized' });
    if (input.workspace === 'organisation' && !actor.mfa) return reply(403, { error: 'mfa_required' });
    if (!await quizCommands.takeBudget('read', actor.subject)) return reply(429, { error: 'rate_limited' });
    const { rows } = await query('SELECT venture_cmd.list_workspaces_page($1::uuid,$2::text,$3::uuid) AS result', [actor.subject, input.workspace, input.after ?? null]);
    return reply(200, rows[0].result);
  } catch {
    return reply(503, { error: 'temporarily_unavailable' });
  }
}
