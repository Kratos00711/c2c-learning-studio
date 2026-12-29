export type LabLanguage = 'text' | 'javascript' | 'python' | 'sql';
type Token = { value: string; kind?: 'comment' | 'string' | 'keyword' };

const keywords: Record<Exclude<LabLanguage, 'text'>, Set<string>> = {
  javascript: new Set('async await break case catch class const continue default else export false for function if import let new null return throw true try typeof undefined var while'.split(' ')),
  python: new Set('and as assert async await break class continue def elif else except False finally for from if import in is lambda None not or pass raise return True try while with yield'.split(' ')),
  sql: new Set('SELECT FROM WHERE JOIN ON AS AND OR NOT NULL INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE ORDER BY GROUP LIMIT DISTINCT'.split(' ')),
};

// These tokens are rendered as React text nodes, never interpreted as HTML.
export function highlightLabCode(text: string, language: LabLanguage): Token[] {
  if (language === 'text') return [{ value: text }];
  const result: Token[] = [];
  let index = 0, plain = 0;
  while (index < text.length) {
    const start = index;
    const character = text[index];
    const lineComment = (language === 'python' && character === '#') ||
      (language === 'sql' && text.startsWith('--', index)) ||
      (language === 'javascript' && text.startsWith('//', index));
    const blockComment = language === 'javascript' && text.startsWith('/*', index);
    let kind: Token['kind'];
    if (lineComment) {
      const end = text.indexOf('\n', index);
      index = end < 0 ? text.length : end;
      kind = 'comment';
    } else if (blockComment) {
      const end = text.indexOf('*/', index + 2);
      index = end < 0 ? text.length : end + 2;
      kind = 'comment';
    } else if (character === '"' || character === "'" || (language === 'javascript' && character === '`')) {
      index++;
      while (index < text.length) {
        if (language !== 'sql' && text[index] === '\\') { index = Math.min(index + 2, text.length); continue; }
        if (text[index] === character) {
          if (language === 'sql' && text[index + 1] === character) { index += 2; continue; }
          index++; break;
        }
        index++;
      }
      kind = 'string';
    } else if (/[A-Za-z_]/.test(character) || (language === 'javascript' && character === '$')) {
      index++;
      while (index < text.length && (/[A-Za-z0-9_]/.test(text[index]) || (language === 'javascript' && text[index] === '$'))) index++;
      const word = text.slice(start, index);
      if (keywords[language].has(language === 'sql' ? word.toUpperCase() : word)) kind = 'keyword';
    } else { index++; }
    if (kind) {
      if (start > plain) result.push({ value: text.slice(plain, start) });
      result.push({ value: text.slice(start, index), kind });
      plain = index;
    }
  }
  if (plain < text.length) result.push({ value: text.slice(plain) });
  return result;
}
