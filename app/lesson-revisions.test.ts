import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lessonRevisionsEnabledFor } from './lesson-revisions.ts';

test('revision-aware lessons and pagination are enabled by default', () => {
  assert.equal(lessonRevisionsEnabledFor(undefined), true);
  assert.equal(lessonRevisionsEnabledFor('true'), true);
});

test('legacy lesson APIs require an explicit rollback setting', () => {
  assert.equal(lessonRevisionsEnabledFor('false'), false);
  assert.equal(lessonRevisionsEnabledFor('0'), true);
});
