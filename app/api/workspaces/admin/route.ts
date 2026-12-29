import { workspaceRequest } from '../../../../server/routes';
export const runtime = 'nodejs';
export const POST = (request: Request) => workspaceRequest(request, 'admin', null);
