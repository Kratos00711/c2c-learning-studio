'use client';

import type { ReactNode } from 'react';
import { Brand, Icon, overline } from './ui';
import { ThemeToggle, WaterLayer, useWaterTheme } from './theme';

function PublicPage({ section, title, introduction, children }: {
  section: string; title: string; introduction: string; children: ReactNode;
}) {
  const water = useWaterTheme();
  return <div className="c2c-shell">
    <a href="#public-main" className="fixed top-2 left-2 z-[110] -translate-y-28 rounded-[10px] bg-surface p-3 focus:translate-y-0">Skip to content</a>
    <header className="fixed inset-x-0 top-0 z-40 flex h-[72px] items-center justify-between gap-2 border-b border-line bg-bg px-3 sm:px-7 lg:px-8">
      <a href="/" aria-label="c2c home" className="inline-flex min-h-11 items-center text-ink"><Brand /></a>
      <nav aria-label="Public pages" className="flex items-center gap-1 sm:gap-3">
        <a href="/about" className="hidden min-h-11 items-center rounded-[10px] px-3 text-sm font-semibold hover:bg-surface sm:inline-flex">About</a>
        <a href="/contact" className="hidden min-h-11 items-center rounded-[10px] px-3 text-sm font-semibold hover:bg-surface sm:inline-flex">Contact</a>
        <a href="/studio" className="inline-flex min-h-11 items-center rounded-[10px] bg-accent px-3 text-sm font-bold text-on-accent sm:px-4">Open workspace</a>
        <ThemeToggle water={water} />
      </nav>
    </header>
    <main id="public-main" tabIndex={-1} className="mx-auto max-w-6xl px-5 pb-16 pt-24 sm:px-10">
      <header className="border-b border-line py-10 sm:py-14">
        <p className={`${overline} text-accent-text`}>{section}</p>
        <h1 className="mt-4 max-w-[18ch] text-[clamp(42px,7vw,82px)] leading-[.98] tracking-[-.055em]">{title}<span className="text-accent-text">.</span></h1>
        <p className="mt-5 max-w-2xl text-lg leading-7 text-muted sm:text-xl">{introduction}</p>
      </header>
      {children}
    </main>
    <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-5 text-sm text-muted sm:px-10">
      <span className="font-mono">c2c / LEARNING STUDIO</span>
      <div className="flex flex-wrap gap-4"><a className="min-h-11 inline-flex items-center hover:text-ink" href="/about">About</a><a className="min-h-11 inline-flex items-center hover:text-ink" href="/contact">Contact</a><a className="min-h-11 inline-flex items-center hover:text-ink" href="/studio">Open workspace <Icon name="diagonal" size={14}/></a></div>
    </footer>
    <WaterLayer wave={water.wave} />
  </div>;
}

export function AboutPage() {
  return <PublicPage section="05 / About c2c" title="A learning studio for practice, feedback, and a clear next step" introduction="Organisations bring the lessons and reviewers. Students practise on real briefs and can see what to do next.">
    <section aria-labelledby="about-principles" className="grid gap-4 border-b border-line py-9 sm:grid-cols-[1fr_2.8fr]">
      <h2 id="about-principles" className={`${overline} text-muted`}>01 / Principles</h2>
      <ol className="grid gap-3">{['Make before you memorise.','Feedback belongs to the learner.','Human judgement matters.','Be clear about what works and what comes next.'].map((item,index)=><li key={item} className="flex gap-4 border-t border-line py-3 first:border-t-0"><span className="font-mono text-sm text-accent-text">0{index+1}</span><span className="font-display text-xl sm:text-2xl">{item}</span></li>)}</ol>
    </section>
    <section aria-labelledby="about-loop" className="grid gap-4 border-b border-line py-9 sm:grid-cols-[1fr_2.8fr]">
      <h2 id="about-loop" className={`${overline} text-muted`}>02 / How learning works</h2>
      <ol className="grid gap-5">{[
        ['Learn','Short, ordered lessons introduce the work.'],
        ['Check','A quiz gives the learner a clear submission receipt and, when released, a score.'],
        ['Practise','A lab gives the learner a place to save, submit, and review work. Code is edited in the browser; execution is not enabled.'],
        ['Review','Assigned staff can leave feedback, release a grade, and handle a correction through an audited workflow.'],
      ].map(([title,copy],index)=><li key={title} className="grid gap-1 border-t border-line pt-4 sm:grid-cols-[48px_1fr]"><span className="font-mono text-sm text-accent-text">0{index+1}</span><div><h3 className="font-display text-2xl">{title}</h3><p className="mt-1 text-muted">{copy}</p></div></li>)}</ol>
    </section>
    <section aria-labelledby="about-roles" className="grid gap-4 border-b border-line py-9 sm:grid-cols-[1fr_2.8fr]">
      <h2 id="about-roles" className={`${overline} text-muted`}>03 / Workspaces</h2>
      <div className="grid gap-5 sm:grid-cols-3">{[
        ['Student','See enrolled courses, lessons, practice, released feedback, progress, and private support.'],
        ['Organisation','Create and publish course material, enrol learners, plan cohorts, and review work.'],
        ['Platform admin','Manage platform support and scoped account or organisation access with audit history.'],
      ].map(([title,copy])=><article key={title} className="border-t border-line pt-3"><h3 className="font-display text-2xl">{title}</h3><p className="mt-2 text-sm leading-6 text-muted">{copy}</p></article>)}</div>
    </section>
    <section aria-labelledby="about-records" className="grid gap-4 border-b border-line py-9 sm:grid-cols-[1fr_2.8fr]">
      <h2 id="about-records" className={`${overline} text-muted`}>04 / Clear records</h2>
      <p className="max-w-2xl text-muted">Lesson progress is marked by the learner and is shown as self-marked. It is not treated as verified completion. Course completion uses separately published criteria and a private record.</p>
    </section>
    <div className="flex flex-wrap gap-2 py-8"><a href="/studio" className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-accent px-4 font-bold text-on-accent">Open workspace <Icon name="diagonal" size={16}/></a><a href="/contact" className="inline-flex min-h-11 items-center rounded-[10px] border border-line bg-surface px-4 font-bold">Contact and support</a></div>
  </PublicPage>;
}

export function ContactPage() {
  return <PublicPage section="06 / Contact c2c" title="Private support through your workspace" introduction="Support requests are tied to your signed-in learner or organisation workspace so the right team can respond without exposing your details publicly.">
    <section aria-labelledby="contact-steps" className="grid gap-4 border-b border-line py-9 sm:grid-cols-[1fr_2.8fr]">
      <h2 id="contact-steps" className={`${overline} text-muted`}>01 / Send a request</h2>
      <ol className="grid gap-4">{[
        ['Sign in','Use your invited account. Staff and platform administrators confirm their identity with an authenticator code.'],
        ['Choose a workspace','Open the student workspace for learner support, or an organisation workspace for staff support.'],
        ['Open Support','Describe the issue and choose support or complaint. The request is private to its requester and scoped staff.'],
        ['Follow the response','The response and request status appear in the workspace support panel.'],
      ].map(([title,copy],index)=><li key={title} className="grid gap-1 border-t border-line pt-4 sm:grid-cols-[48px_1fr]"><span className="font-mono text-sm text-accent-text">0{index+1}</span><div><h3 className="font-display text-2xl">{title}</h3><p className="mt-1 text-muted">{copy}</p></div></li>)}</ol>
    </section>
    <section aria-labelledby="contact-access" className="grid gap-4 border-b border-line py-9 sm:grid-cols-[1fr_2.8fr]">
      <h2 id="contact-access" className={`${overline} text-muted`}>02 / Account access</h2>
      <p className="max-w-2xl text-muted">This prototype does not publish a general contact email or accept anonymous messages. If you cannot sign in, contact your organisation’s existing support channel while account recovery is being prepared.</p>
    </section>
    <div className="flex flex-wrap gap-2 py-8"><a href="/studio" className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-accent px-4 font-bold text-on-accent">Open workspace <Icon name="diagonal" size={16}/></a><a href="/about" className="inline-flex min-h-11 items-center rounded-[10px] border border-line bg-surface px-4 font-bold">How c2c works</a></div>
  </PublicPage>;
}
