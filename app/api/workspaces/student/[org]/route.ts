import { workspaceRequest } from '../../../../../server/routes';
export const runtime = 'nodejs';
export async function POST(request: Request, context: { params: Promise<{ org: string }> }) {
  return workspaceRequest(request, 'student', (await context.params).org);
}
