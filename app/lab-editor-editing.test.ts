import assert from 'node:assert/strict';
import test from 'node:test';
import { indentCodeSelection } from './lab-editor-editing.ts';

test('Tab inserts two spaces at the caret without changing the surrounding source', () => {
  assert.deepEqual(indentCodeSelection('print("hi")', 6, 6), {
    value: 'print(  "hi")', selectionStart: 8, selectionEnd: 8,
  });
});

test('Tab indents each selected line and preserves the selected code', () => {
  const source = 'if ready:\n  run()\nfinish()';
  const start = source.indexOf('if');
  const end = source.indexOf('finish');
  const result = indentCodeSelection(source, start, end);
  assert.equal(result.value, '  if ready:\n    run()\nfinish()');
  assert.equal(result.value.slice(result.selectionStart, result.selectionEnd), '  if ready:\n    run()\n');
});

test('a selection ending at the next line start leaves that line unchanged', () => {
  const source = 'first\nsecond\nthird';
  const result = indentCodeSelection(source, 0, 'first\nsecond\n'.length);
  assert.equal(result.value, '  first\n  second\nthird');
  assert.equal(result.value.slice(result.selectionStart, result.selectionEnd), '  first\n  second\n');
});

test('a one-line selection indents its line and preserves the selected code', () => {
  const result = indentCodeSelection('const answer = 42;', 6, 12);
  assert.equal(result.value, '  const answer = 42;');
  assert.equal(result.value.slice(result.selectionStart, result.selectionEnd), 'answer');
});
