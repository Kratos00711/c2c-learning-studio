import { effectiveQuizStatus, localQuizDeadline } from './quiz-clock.ts';

export type PracticeQuiz = { status: string; deadline: string | null; serverTime: string };

export function summarizePractice(quizzes: PracticeQuiz[], labs: { submitted: boolean }[], receivedAt: number, now: number) {
  let open = labs.filter(lab => !lab.submitted).length;
  let closed = 0;
  let unknown = 0;
  let nextDeadline: number | null = null;

  for (const quiz of quizzes) {
    const deadline = localQuizDeadline(quiz.deadline, quiz.serverTime, receivedAt);
    const status = effectiveQuizStatus(quiz.status, deadline, now);
    if (status === 'not_started' || status === 'in_progress') open++;
    if (status === 'closed') closed++;
    if (status === 'unknown') unknown++;
    if (status === 'in_progress' && deadline !== null && (nextDeadline === null || deadline < nextDeadline)) {
      nextDeadline = deadline;
    }
  }

  return { open, closed, unknown, nextDeadline };
}
