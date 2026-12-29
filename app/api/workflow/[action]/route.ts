import { workflow } from '../../../../server/workflow';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ action: string }> }) {
  return workflow(request, (await context.params).action);
}
