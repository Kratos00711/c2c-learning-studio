'use client';

import { WorkspaceForm } from '../workspace-form';
import { useState } from 'react';
import { Brand } from './ui';
import { ThemeToggle, WaterLayer, useWaterTheme } from './theme';

export function StudioShell() {
  const water = useWaterTheme();
  const [inWorkspace, setInWorkspace] = useState(false);
  return <div className="c2c-shell">
    <a href="#studio-main" className="fixed top-2 left-2 z-[110] -translate-y-28 rounded-[10px] bg-surface p-3 focus:translate-y-0">Skip to content</a>
    <header className="flex min-h-[72px] items-center justify-between gap-4 border-b border-line bg-bg px-4 sm:px-8">
      <a href="/" aria-label="c2c home" className="inline-flex min-h-11 items-center text-ink"><Brand /></a>
      <ThemeToggle water={water} />
    </header>
    <main id="studio-main" tabIndex={-1} className={`mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-8 lg:gap-12 lg:py-16 ${inWorkspace ? '' : 'lg:grid-cols-[0.8fr_1.2fr]'}`}>
      {!inWorkspace && <div>
        <p className="font-mono text-sm tracking-[.075em] text-accent-text uppercase">c2c / learning studio</p>
        <h1 className="mt-4 max-w-md font-display text-4xl leading-tight font-bold sm:text-5xl">Learn by building real things.</h1>
        <p className="mt-5 max-w-md text-muted">Sign in to access your student, organisation or platform admin workspace.</p>
        <p className="mt-5 max-w-md text-sm text-muted">Synthetic development preview · Workspace features appear after access is confirmed.</p>
      </div>}
      <div className="c2c-auth min-w-0"><WorkspaceForm portal onActiveChange={value => setInWorkspace(value !== null)} /></div>
    </main>
    <WaterLayer wave={water.wave} />
  </div>;
}
