import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { attachSafeDiagnostics } from './safe-test-server-diagnostics.ts';

test('test-server diagnostics expose only bounded classifications, never raw output', () => {
  const stderr = new PassThrough();
  const messages: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { messages.push(args.join(' ')); };
  try {
    attachSafeDiagnostics({ stderr } as unknown as ChildProcess);
    stderr.write('unrelated password=private-value\nSign-in service fail');
    stderr.write("ure { name: 'AuthError', status: 503 } token=private-value\n");
    stderr.write('Workflow service failure {"action":"courses","name":"Error","code":"08006","status":503,"password":"private-value"}\n');
    stderr.write('Workflow service failure {"action":"private-value!","name":"Error","status":503}\n');
    assert.deepEqual(messages, [
      'Synthetic server sign-in classification: AuthError, status 503',
      'Synthetic server workflow classification: courses, Error, 08006, status 503',
      'Synthetic server workflow classification: unknown, Error, unknown, status 503',
    ]);
    assert.ok(!messages.join(' ').includes('private-value'));
  } finally { console.error = original; stderr.destroy(); }
});
