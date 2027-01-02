const indent = '  ';

export function indentCodeSelection(source: string, selectionStart: number, selectionEnd: number) {
  const start = Math.max(0, Math.min(source.length, selectionStart));
  const end = Math.max(start, Math.min(source.length, selectionEnd));
  if (start === end) {
    return {
      value: source.slice(0, start) + indent + source.slice(end),
      selectionStart: start + indent.length,
      selectionEnd: start + indent.length,
    };
  }

  const firstLine = source.lastIndexOf('\n', start - 1) + 1;
  let lastLine = source.lastIndexOf('\n', end - 1) + 1;
  if (lastLine === end && source[end - 1] === '\n') lastLine = source.lastIndexOf('\n', end - 2) + 1;
  const starts: number[] = [];
  for (let line = firstLine; line <= lastLine; ) {
    starts.push(line);
    const newline = source.indexOf('\n', line);
    if (newline < 0 || newline + 1 > lastLine) break;
    line = newline + 1;
  }

  let value = '';
  let copied = 0;
  for (const line of starts) {
    value += source.slice(copied, line) + indent;
    copied = line;
  }
  value += source.slice(copied);
  const movedStart = start + starts.filter(line => line < start).length * indent.length;
  const movedEnd = end + starts.filter(line => line < end).length * indent.length;
  return { value, selectionStart: movedStart, selectionEnd: movedEnd };
}
