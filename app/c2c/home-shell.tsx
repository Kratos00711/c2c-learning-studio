'use client';

import { useEffect, useRef, useState } from 'react';
import HomeStory, { jumpChapter } from './story';
import { Brand, Icon } from './ui';
import { ThemeToggle, WaterLayer, useWaterTheme } from './theme';

const navigation = [
  { name: 'Home', icon: 'home', chapter: 0 }, { name: 'History', icon: 'history', chapter: 1 },
  { name: 'Teach', icon: 'teach', chapter: 2 }, { name: 'How it works', icon: 'works', chapter: 3 },
  { name: 'About', icon: 'about', chapter: 5 }, { name: 'Contact', icon: 'contact', chapter: 6 },
];

export function HomeShell() {
  const water = useWaterTheme();
  const [chapter, setChapter] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMenuOpen(false); menuButton.current?.focus(); }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menuOpen]);
  function jump(index: number) {
    if (menuOpen) menuButton.current?.focus();
    setMenuOpen(false);
    jumpChapter(index);
  }
  return <div className="c2c-shell">
    <a href="#home-main" className="fixed top-2 left-2 z-[110] -translate-y-28 rounded-[10px] bg-surface p-3 focus:translate-y-0">Skip to content</a>
    <header className="fixed inset-x-0 top-0 z-40 flex h-[72px] items-center justify-between gap-2 border-b border-line bg-bg px-3 sm:px-7 lg:px-8">
      <div className="flex items-center gap-2">
        <button ref={menuButton} type="button" className="grid size-11 place-items-center bg-transparent p-0 text-ink hover:bg-surface md:hidden" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} aria-controls="home-navigation" onClick={() => setMenuOpen(open => !open)}><Icon name={menuOpen ? 'close' : 'menu'} size={21} /></button>
        <a href="/" aria-label="c2c home" className="inline-flex min-h-11 items-center text-ink"><Brand /></a>
      </div>
      <div className="flex items-center gap-2"><a href="/studio" className="inline-flex min-h-11 items-center rounded-[10px] bg-accent px-4 text-sm font-bold text-on-accent">Open workspace</a><ThemeToggle water={water} /></div>
    </header>
    <nav id="home-navigation" aria-label="Home sections" className={`${menuOpen ? 'flex' : 'hidden'} fixed top-[72px] bottom-0 left-0 z-30 w-56 flex-col gap-2 border-r border-line bg-bg p-3 md:flex md:w-[72px]`}>
      {navigation.map(item => <button type="button" key={item.name} aria-label={item.name} aria-current={chapter === item.chapter ? 'location' : undefined} onClick={() => jump(item.chapter)}
        className={`flex min-h-11 items-center gap-3 rounded-[10px] bg-transparent px-3 text-left text-ink hover:bg-surface ${chapter === item.chapter ? 'text-accent-text' : 'text-muted'}`}>
        <Icon name={item.icon} size={21}/><span className="md:sr-only">{item.name}</span>
      </button>)}
    </nav>
    <main id="home-main" tabIndex={-1} className="md:ml-[72px]">
      <span className="sr-only">Learning workspaces</span>
      <HomeStory go={() => window.location.assign('/studio')} onChapter={setChapter} wave={water.wave} />
    </main>
    <WaterLayer wave={water.wave} />
  </div>;
}
