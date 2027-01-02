'use client';

import { useEffect, useId, useRef, useState, type UIEvent } from 'react';
import { highlightLabCode, type LabLanguage } from './lab-syntax';
import { indentCodeSelection } from './lab-editor-editing';

export function LabCodeEditor({ submitted, busy, content, onChange, onSave, onDiscard, defaultLanguage = 'text' }: {
  submitted: boolean; busy: boolean; content: string; onChange: (content: string) => void; onSave?: () => void; onDiscard?: () => void; defaultLanguage?: LabLanguage;
}) {
  const [language, setLanguage] = useState<LabLanguage>(defaultLanguage);
  const [tabIndent, setTabIndent] = useState(false);
  const highlighted = useRef<HTMLPreElement>(null);
  const numbers = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const description = useId();
  const bytes = new TextEncoder().encode(content).length;
  const highlightingPaused = bytes > 16384 && language !== 'text';

  // Reloading or discarding changes the controlled value without an input event.
  // Keep browser validity in sync so a previously oversized draft does not
  // prevent submitting the replacement text.
  useEffect(() => {
    input.current?.setCustomValidity(bytes > 65536 ? 'Submission must be at most 65,536 UTF-8 bytes.' : '');
  }, [bytes]);

  function synchronize(event: UIEvent<HTMLTextAreaElement>) {
    if (highlighted.current) {
      highlighted.current.scrollTop = event.currentTarget.scrollTop;
      highlighted.current.scrollLeft = event.currentTarget.scrollLeft;
    }
    if (numbers.current) numbers.current.scrollTop = event.currentTarget.scrollTop;
  }

  if (submitted && !content) return <p className="text-sm">Submission recorded. Previously submitted content is not available in this view.</p>;
  return <div className="grid gap-2">
    <label>Editor language
      <select value={language} onChange={event => setLanguage(event.target.value as LabLanguage)} disabled={busy || submitted}>
        <option value="text">Plain text</option><option value="javascript">JavaScript</option>
        <option value="python">Python</option><option value="sql">SQL</option>
      </select>
    </label>
    <label className="flex items-center gap-2">
      <input className="w-auto" type="checkbox" checked={tabIndent} disabled={busy || submitted} onChange={event => setTabIndent(event.target.checked)} />
      Tab inserts two spaces (press Escape to turn off)
    </label>
    <label htmlFor={`${description}-input`}>Your submission</label>
    <div className="lab-editor">
      <div ref={numbers} className="lab-editor-numbers" aria-hidden="true">
        {Array.from({ length: content.split('\n').length }, (_, index) => index + 1).join('\n')}
      </div>
      <div className="lab-editor-content">
        <pre ref={highlighted} className="lab-editor-highlight" aria-hidden="true">{highlightLabCode(content, highlightingPaused ? 'text' : language).map((token, index) => <span key={index} className={token.kind ? `lab-token-${token.kind}` : undefined}>{token.value}</span>)}{'\n'}</pre>
        <textarea ref={input} id={`${description}-input`} className="lab-editor-input" name="content" wrap="off" spellCheck={false}
          autoCapitalize="off" autoCorrect="off" maxLength={65536} required={!submitted} readOnly={submitted} disabled={busy}
          aria-describedby={description} value={content} onScroll={synchronize} onKeyDown={event => {
            if (event.key === 'Escape' && tabIndent) { setTabIndent(false); return; }
            if (event.key !== 'Tab' || !tabIndent || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || submitted) return;
            event.preventDefault();
            const edit = indentCodeSelection(content, event.currentTarget.selectionStart, event.currentTarget.selectionEnd);
            if (edit.value.length > 65536) return;
            event.currentTarget.setCustomValidity(new TextEncoder().encode(edit.value).length > 65536 ? 'Submission must be at most 65,536 UTF-8 bytes.' : '');
            onChange(edit.value);
            requestAnimationFrame(() => input.current?.setSelectionRange(edit.selectionStart, edit.selectionEnd));
          }} onChange={event => {
            const next = event.target.value;
            event.target.setCustomValidity(new TextEncoder().encode(next).length > 65536 ? 'Submission must be at most 65,536 UTF-8 bytes.' : '');
            onChange(next);
          }} />
      </div>
    </div>
    <p id={description} className="text-sm">{bytes.toLocaleString()} / 65,536 bytes. Language affects highlighting only. Changes are saved only when you select Save draft or submit.</p>
    {highlightingPaused && <p className="text-sm">Highlighting is paused for large submissions; your source is unchanged.</p>}
    {!submitted && <div className="flex flex-wrap gap-2">
      <button type="button" className="secondary" disabled={busy || bytes > 65536} onClick={onSave}>Save draft</button>
      <button type="button" className="secondary" disabled={busy} onClick={onDiscard}>Discard draft and clear editor</button>
    </div>}
    <p className="text-sm">Code execution and file uploads are not available yet.</p>
    <button className="secondary justify-self-start" type="button" disabled>Run code — coming later</button>
  </div>;
}
