import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveQuizStatus, localQuizDeadline } from './quiz-clock.ts';
import { summarizePractice } from './practice-summary.ts';

test('quiz deadline uses server-relative time despite initial device clock skew', () => {
  const received = Date.parse('2030-01-01T12:00:00Z');
  const deadline = localQuizDeadline('2026-01-01T00:30:00Z', '2026-01-01T00:00:00Z', received);
  assert.equal(deadline, received + 30 * 60 * 1000);
  assert.equal(effectiveQuizStatus('in_progress', deadline, received + 1000), 'in_progress');
  assert.equal(effectiveQuizStatus('in_progress', deadline, deadline!), 'closed');
  const alreadyClosed = localQuizDeadline('2025-12-31T23:59:59Z', '2026-01-01T00:00:00Z', received);
  assert.equal(effectiveQuizStatus('in_progress', alreadyClosed, received), 'closed');
});

test('invalid clock data fails closed and never invents an attempt', () => {
  assert.equal(localQuizDeadline('invalid', '2026-01-01T00:00:00Z', 100), null);
  assert.equal(effectiveQuizStatus('in_progress', null, 100), 'unknown');
  assert.equal(effectiveQuizStatus('new_server_state', 200, 100), 'unknown');
  assert.equal(effectiveQuizStatus('submitted', null, 100), 'submitted');
  assert.equal(effectiveQuizStatus('not_started', null, 100), 'not_started');
});

test('Today counts actionable quizzes and labs separately from closed or unknown quiz states', () => {
  const serverTime = '2026-01-01T00:00:00Z';
  const receivedAt = 1_000_000;
  const quizzes = [
    { status: 'not_started', deadline: null, serverTime },
    { status: 'in_progress', deadline: '2026-01-01T00:01:00Z', serverTime },
    { status: 'in_progress', deadline: null, serverTime },
    { status: 'closed', deadline: null, serverTime },
    { status: 'submitted', deadline: null, serverTime },
  ];
  const labs = [{ submitted: false }, { submitted: true }];
  assert.deepEqual(summarizePractice(quizzes, labs, receivedAt, receivedAt),
    { open: 3, closed: 1, unknown: 1, nextDeadline: receivedAt + 60_000 });
  assert.deepEqual(summarizePractice(quizzes, labs, receivedAt, receivedAt + 60_000),
    { open: 2, closed: 2, unknown: 1, nextDeadline: null });
});
