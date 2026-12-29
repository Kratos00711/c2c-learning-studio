import test from 'node:test';
import assert from 'node:assert/strict';
import { highlightLabCode } from './lab-syntax.ts';

test('highlighting preserves the exact source, including markup and non-ASCII text', () => {
  const source = 'const x = "<script>"; // नमस्ते\n\tprint(x)';
  for (const language of ['text', 'javascript', 'python', 'sql'] as const) {
    assert.equal(highlightLabCode(source, language).map(token => token.value).join(''), source);
  }
});

test('highlighter distinguishes comments, strings and language keywords', () => {
  const js = highlightLabCode('const x = "if"; // return', 'javascript');
  assert.equal(js.find(token => token.value === 'const')?.kind, 'keyword');
  assert.equal(js.find(token => token.value === '"if"')?.kind, 'string');
  assert.equal(js.find(token => token.value === '// return')?.kind, 'comment');
  assert.equal(highlightLabCode('select * from t -- comment', 'sql').find(token => token.value === 'select')?.kind, 'keyword');
  assert.equal(highlightLabCode('def f(): # comment', 'python').find(token => token.value === '# comment')?.kind, 'comment');
});

test('unterminated comments remain bounded and preserve long input', () => {
  const source = '/*' + '*'.repeat(59998);
  const tokens = highlightLabCode(source, 'javascript');
  assert.deepEqual(tokens, [{ kind: 'comment', value: source }]);
});
