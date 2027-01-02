'use client';

import { useEffect, useRef, useState } from 'react';
import { WorkflowPanel, type StudioWorkflowView } from '../workflow-panel';
import { sendWorkflow } from '../workflow-http';
import { Icon } from './ui';
import { WorkspaceSearch } from './workspace-search';
import {CourseCohorts} from '../course-cohorts';
import { StaffCompletionInsights } from '../staff-completion-insights';
import { SupportDesk } from './support-desk';

type Course = { courseId: string; title: string };
type CoursePage = { courses: Course[]; nextAfter: string | null };
type Page = 'overview' | 'insights' | 'support' | Exclude<StudioWorkflowView, 'all'>;
const pages: { id: Page; label: string; icon: string; keywords: string }[] = [
  { id: 'overview', label: 'Overview', icon: 'home', keywords: 'dashboard assigned courses' },
  { id: 'build', label: 'Build', icon: 'works', keywords: 'author course lessons quizzes labs publish' },
  { id: 'people', label: 'People', icon: 'people', keywords: 'students enrol enrollment members' },
  { id: 'review', label: 'Review', icon: 'contact', keywords: 'feedback grade release correction submissions' },
  { id: 'insights', label: 'Insights', icon: 'teach', keywords: 'completion records learner evidence validity' },
  { id: 'support', label: 'Support', icon: 'contact', keywords: 'help complaint platform request support ticket' },
];

export function OrganisationPortal({ orgId, onUnsavedChange }: { orgId: string; onUnsavedChange?: (unsaved: boolean) => void }) {
  const [page, setPage] = useState<Page>('overview');
  const [workflowDirty,setWorkflowDirty]=useState(false),[cohortDirty,setCohortDirty]=useState(false),[cohortPending,setCohortPending]=useState(false);
  useEffect(()=>{onUnsavedChange?.(workflowDirty||cohortDirty);},[workflowDirty,cohortDirty,onUnsavedChange]);
  useEffect(()=>()=>onUnsavedChange?.(false),[onUnsavedChange]);
  function openPage(next:Page){if(cohortPending&&next!=='people')return;setPage(next);}
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [coursesAfter, setCoursesAfter] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const courseRequest = useRef(0);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (page !== 'overview') return;
    let current = true;
    const request = ++courseRequest.current;
    setCourses(null);
    setCoursesAfter(null);
    setError('');
    sendWorkflow<{ result: CoursePage }>('workflow/studioCoursePage', { orgId, after: null }).then(value => {
      if (current) { setCourses(value.result.courses); setCoursesAfter(value.result.nextAfter); }
    }).catch((reason: unknown) => {
      if (current) setError(reason instanceof Error ? reason.message : 'Course Studio is temporarily unavailable.');
    });
    return () => { current = false; if (courseRequest.current === request) courseRequest.current++; };
  }, [orgId, page, reload]);

  async function loadMoreCourses() {
    if (!coursesAfter || loadingMore) return;
    const request = courseRequest.current;
    const cursor = coursesAfter;
    setLoadingMore(true);
    setError('');
    try {
      const value = await sendWorkflow<{ result: CoursePage }>('workflow/studioCoursePage', { orgId, after: cursor });
      if (courseRequest.current !== request) return;
      setCourses(current => current ? [...current, ...value.result.courses.filter(course => !current.some(item => item.courseId === course.courseId))] : value.result.courses);
      setCoursesAfter(value.result.nextAfter);
    } catch (reason) { if (courseRequest.current === request) setError(reason instanceof Error ? reason.message : 'Course Studio is temporarily unavailable.'); }
    finally { if (courseRequest.current === request) setLoadingMore(false); }
  }

  return <section aria-label="Organisation portal" className="mt-7 border-t border-line pt-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Organisation workspace</p><h2 className="mt-1 font-display text-2xl font-bold">Your studio</h2></div>
      <WorkspaceSearch screens={pages} onSelect={openPage} />
    </div>
    <div className="mt-5 grid gap-5 lg:grid-cols-[12rem_minmax(0,1fr)]">
    <nav aria-label="Organisation workspace navigation" className="flex flex-wrap content-start gap-2 border-b border-line pb-3 lg:flex-col lg:border-r lg:border-b-0 lg:pr-3">
      {pages.map(item => <button key={item.id} type="button" aria-current={page === item.id ? 'page' : undefined}
        className={page === item.id ? 'c2c-nav-item c2c-nav-active' : 'c2c-nav-item'} disabled={cohortPending&&item.id!=='people'} onClick={() => openPage(item.id)}>
        <Icon name={item.icon} size={16} />{item.label}
      </button>)}
    </nav>
    <div className="min-w-0">
    {page === 'overview' && <div className="mt-5 grid gap-4">
      <div><p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Studio / overview</p><h3 className="mt-1 font-display text-2xl font-bold">Build for your learners.</h3></div>
      {!courses && !error && <p role="status">Loading your assigned courses…</p>}
      {error && <div role="alert" className="rounded-[10px] border border-line bg-bg p-4"><p>{error}</p><button className="secondary mt-3" type="button" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
      {courses && <div className="rounded-[10px] border border-line bg-surface p-4">
        <h4 className="font-display text-lg font-bold">Assigned courses</h4>
        {courses.length ? <ul className="mt-2 divide-y divide-line">{courses.map(course => <li key={course.courseId} className="py-3 font-semibold">{course.title}</li>)}</ul> : <p className="mt-2 text-sm text-muted">No courses are assigned to you yet.</p>}
        <p className="mt-2 text-xs text-muted">{courses.length} assigned courses loaded · 25 per page</p>
        {coursesAfter && <button className="secondary mt-3" type="button" disabled={loadingMore} onClick={() => void loadMoreCourses()}>{loadingMore ? 'Loading courses…' : 'Load more assigned courses'}</button>}
        <button className="secondary mt-3" type="button" onClick={() => setPage('build')}>Open Build</button>
      </div>}
    </div>}
    {cohortPending&&<p role="status">Resolve the unconfirmed cohort change in People before leaving.</p>}
    <div hidden={page!=='people'}><CourseCohorts key={orgId} orgId={orgId} onUnsavedChange={setCohortDirty} onPendingChange={setCohortPending}/></div>
    {page === 'insights' && <StaffCompletionInsights key={orgId} orgId={orgId} />}
    {page === 'support' && <SupportDesk orgId={orgId} workspace="organisation" />}
    <div hidden={page === 'overview' || page === 'insights' || page === 'support'} className={page === 'overview' || page === 'insights' || page === 'support' ? 'hidden' : ''}>
      <WorkflowPanel orgId={orgId} author view={page === 'overview' || page === 'insights' || page === 'support' ? 'build' : page} onUnsavedChange={setWorkflowDirty} />
    </div>
    </div>
    </div>
  </section>;
}
