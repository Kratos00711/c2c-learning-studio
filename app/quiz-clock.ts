export type QuizStatus = 'not_started' | 'in_progress' | 'closed' | 'submitted' | 'unknown';

// Server time offsets the device's initial clock skew. The database still
// decides whether a submission is timely; network delay can affect this estimate.
export function localQuizDeadline(deadline: string | null, serverTime: string | null, receivedAt: number): number | null {
  if (!deadline || !serverTime || !Number.isFinite(receivedAt)) return null;
  const end = Date.parse(deadline), server = Date.parse(serverTime);
  if (!Number.isFinite(end) || !Number.isFinite(server)) return null;
  const local = receivedAt + Math.max(0, end - server);
  return Number.isFinite(local) ? local : null;
}

export function effectiveQuizStatus(status: string, localDeadline: number | null, now: number): QuizStatus {
  if (status === 'in_progress') {
    if (localDeadline === null || !Number.isFinite(now)) return 'unknown';
    return localDeadline <= now ? 'closed' : 'in_progress';
  }
  return status === 'not_started' || status === 'closed' || status === 'submitted' ? status : 'unknown';
}
