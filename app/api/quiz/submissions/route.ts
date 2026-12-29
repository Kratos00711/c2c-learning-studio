import { quizRequest } from '../../../../server/routes';
export const runtime = 'nodejs';
export const POST = (request: Request) => quizRequest(request, 'submit');
