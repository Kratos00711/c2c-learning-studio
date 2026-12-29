import { workspaceListRequest } from '../../../../server/routes';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  return workspaceListRequest(request);
}
