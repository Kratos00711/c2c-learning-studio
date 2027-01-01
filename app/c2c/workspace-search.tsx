'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { field, Icon, Modal } from './ui';

type Screen<Id extends string> = { id: Id; label: string; icon: string; keywords?: string };
const shortcutSetting = 'c2c.workspace-search.slash';

export function WorkspaceSearch<Id extends string>({ screens, onSelect }: { screens: readonly Screen<Id>[]; onSelect: (id: Id) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [shortcut, setShortcut] = useState(true);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try { setShortcut(window.localStorage.getItem(shortcutSetting) !== 'off'); } catch { /* Storage is optional. */ }
  }, []);

  const show = useCallback(() => {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery('');
    setOpen(true);
  }, []);

  useEffect(() => {
    if (!shortcut || open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== '/' || event.defaultPrevented || event.isComposing || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      if (document.querySelector('dialog[open]') || event.composedPath().some(target => target instanceof HTMLElement &&
        (target.isContentEditable || target.matches('input, textarea, select, [role="textbox"], [role="combobox"]')))) return;
      event.preventDefault();
      show();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, shortcut, show]);

  function close() {
    setOpen(false);
    requestAnimationFrame(() => {
      const previous = previousFocus.current;
      (previous?.isConnected && previous !== document.body ? previous : trigger.current)?.focus();
    });
  }

  function select(id: Id) {
    close();
    onSelect(id);
  }

  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = screens.filter(screen => terms.every(term => `${screen.label} ${screen.keywords ?? ''}`.toLowerCase().includes(term)));

  return <>
    <button ref={trigger} type="button" className="secondary inline-flex min-h-11 items-center gap-2" onClick={show}
      aria-haspopup="dialog" aria-keyshortcuts={shortcut ? '/' : undefined} aria-label="Search workspace screens">
      <Icon name="search" size={17} /> Search {shortcut && <kbd aria-hidden="true" className="rounded border border-line bg-bg px-1.5 font-mono text-xs">/</kbd>}
    </button>
    {open && <Modal title="Search workspace screens" close={close} initialFocus={input}>
      <form onSubmit={event => { event.preventDefault(); if (matches[0]) select(matches[0].id); }}>
        <label>Search screens<input ref={input} className={field} type="search" maxLength={100} value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
          if (event.key !== 'Enter' || !matches[0]) return;
          event.preventDefault();
          select(matches[0].id);
        }} /></label>
        <p role="status" className="mt-2 text-sm text-muted">{matches.length ? `${matches.length} ${matches.length === 1 ? 'screen' : 'screens'} found.` : 'No matching screens.'}</p>
        <ul className="mt-2 grid gap-2">{matches.map(screen => <li key={screen.id}>
          <button type="button" className="secondary inline-flex min-h-11 w-full items-center gap-2 text-left" onClick={() => select(screen.id)}>
            <Icon name={screen.icon} size={17} />{screen.label}
          </button>
        </li>)}</ul>
      </form>
      <label className="mt-4 flex min-h-11 items-center gap-2">
        <input className="size-4 shrink-0" type="checkbox" checked={shortcut} onChange={event => {
          const enabled = event.target.checked;
          setShortcut(enabled);
          try { window.localStorage.setItem(shortcutSetting, enabled ? 'on' : 'off'); } catch { /* Storage is optional. */ }
        }} /> Use / to open search
      </label>
    </Modal>}
  </>;
}
