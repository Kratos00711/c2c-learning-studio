'use client';

import { useEffect, useRef, useState } from 'react';
import { WorkflowPanel, type StudentWorkflowView } from '../workflow-panel';
import { sendWorkflow } from '../workflow-http';
import { Icon } from './ui';
import { StudentLearn } from './student-learn';
import { StudentFeedback } from './student-feedback';
import { StudentNotifications } from './student-notifications';
import { StudentAccount } from './student-account';
import { SupportDesk } from './support-desk';
import { WorkspaceSearch } from './workspace-search';
import { summarizePractice, type PracticeQuiz } from '../practice-summary';

type CourseProgress = { courseId: string; courseTitle: string | null; lessonCount: number; completedCount: number };
type Lesson = { lessonId: string; courseId?: string; title: string; courseTitle: string | null; completed: boolean };
type Assignment = { labId: string; submitted: boolean };
type Grade = { labId: string; score: number; feedback: string; releasedAt: string };
type CoursePage = { courses: CourseProgress[]; nextAfter: string | null };
type NextLesson = { courseId: string; courseTitle: string | null; lessonId: string; title: string };
type LessonPage = { lessons: Lesson[]; nextAfter: { courseId: string; lessonId: string } | null; nextUnfinished: NextLesson | null };
type DashboardQuiz = PracticeQuiz & { quizId: string };
type QuizPage = { quizzes: DashboardQuiz[]; nextAfter: string | null };
type LabPage = { labs: Assignment[]; nextAfter: string | null };
type GradePage = { grades: Grade[]; nextAfter: string | null };
type DashboardValues = { courses: CoursePage; lessons: LessonPage; quizzes: QuizPage; labs: LabPage; grades: GradePage };
type Remote<T> = { status: 'loading' } | { status: 'ready'; value: T; receivedAt: number } | { status: 'error'; message: string };
type Dashboard = { [K in keyof DashboardValues]: Remote<DashboardValues[K]> };
type Page = 'today' | 'notifications' | 'support' | 'account' | Exclude<StudentWorkflowView, 'all'>;

const pages: { id: Page; label: string; icon: string; keywords: string }[] = [
  { id: 'today', label: 'Today', icon: 'home', keywords: 'dashboard progress overview' },
  { id: 'learn', label: 'Learn', icon: 'teach', keywords: 'courses lessons' },
  { id: 'practice', label: 'Practice', icon: 'works', keywords: 'quiz quizzes labs drafts assignment' },
  { id: 'feedback', label: 'Feedback', icon: 'contact', keywords: 'released grades score receipt submission history' },
  { id: 'notifications', label: 'Notifications', icon: 'bell', keywords: 'unread grade released correction support response activity' },
  { id: 'support', label: 'Support', icon: 'contact', keywords: 'help complaint platform request support ticket' },
  { id: 'account', label: 'Account', icon: 'user', keywords: 'account email eligibility access settings' },
];

export function StudentPortal({ orgId, onUnsavedChange }: { orgId: string; onUnsavedChange?: (unsaved: boolean) => void }) {
  const [page, setPage] = useState<Page>('today');
  const [supportTicketId, setSupportTicketId] = useState<string | null>(null);
  const [data, setData] = useState<Dashboard | null>(null);
  const [reload, setReload] = useState(0);
  const [clock, setClock] = useState(0);
  const [practiceDirty, setPracticeDirty] = useState(false), [completionPending, setCompletionPending] = useState(false);
  useEffect(() => { onUnsavedChange?.(practiceDirty || completionPending); }, [practiceDirty, completionPending, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(false), [onUnsavedChange]);
  const [initialLesson, setInitialLesson] = useState<{ courseId: string; lessonId: string | null; courseTitle: string | null } | null>(null);
  const [pageBusy,setPageBusy]=useState(false),[pageError,setPageError]=useState('');
  const generation=useRef(0);

  function openPage(next: Page, ticketId?: string) {
    if (completionPending && next !== page) return;
    if (next === 'learn' && page !== 'learn') setInitialLesson(null);
    setSupportTicketId(next === 'support' ? ticketId ?? null : null);
    setPage(next);
  }

  useEffect(() => {
    if (page !== 'today') return;
    let current = true;
    const request=++generation.current;
    setPageBusy(false);setPageError('');
    setData({ courses: { status: 'loading' }, lessons: { status: 'loading' }, quizzes: { status: 'loading' }, labs: { status: 'loading' }, grades: { status: 'loading' } });
    function read<K extends keyof DashboardValues>(key: K, action: string, fields: object = {}) {
      void sendWorkflow<{ result: DashboardValues[K] }>(`workflow/${action}`, { orgId,...fields }).then(value => {
        const receivedAt = Date.now();
        if (current) setData(previous => previous && { ...previous, [key]: { status: 'ready', value: value.result, receivedAt } });
      }).catch((reason: unknown) => {
        const message = reason instanceof Error ? reason.message : '';
        if (current) setData(previous => previous && { ...previous, [key]: { status: 'error', message } });
      });
    }
    read('courses', 'courseProgressPageV2',{after:null,query:''});
    read('lessons', 'studentDashboardLessonPage',{after:null});
    read('quizzes', 'studentQuizPage',{after:null}); read('labs', 'studentLabPage',{after:null}); read('grades', 'studentLabGradePage',{after:null});
    return () => { current = false; if(generation.current===request)generation.current++; };
  }, [orgId, page, reload]);

  const openLesson = data?.lessons.status === 'ready' ? data.lessons.value.nextUnfinished : undefined;
  const practice = data?.quizzes.status === 'ready' && data.labs.status === 'ready'
    ? summarizePractice(data.quizzes.value.quizzes, data.labs.value.labs, data.quizzes.receivedAt, Math.max(clock, data.quizzes.receivedAt, data.labs.receivedAt))
    : null;
  const nextDeadline = practice?.nextDeadline;
  useEffect(() => {
    if (page !== 'today' || nextDeadline == null) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.min(2_147_483_647, Math.max(0, nextDeadline - Date.now()) + 10));
    return () => window.clearTimeout(timer);
  }, [nextDeadline, page]);
  const failures = data ? Object.values(data).filter(item => item.status === 'error') : [];
  const reasons = failures.map(item => item.message);
  const error = reasons.some(message => message === 'Sign in again to continue.') ? 'Sign in again to continue.' :
    reasons.some(message => message === 'You do not have permission for this action.') ? 'Your access may have changed. Check your workspace or sign in again.' :
    reasons.some(message => message === 'Too many requests. Try again in a minute.') ? 'Too many requests. Try again in a minute.' :
    failures.length ? 'Some dashboard information is temporarily unavailable.' : null;
  async function loadMore(key:'courses'|'lessons'|'quizzes'|'labs'|'grades'){
    if(pageBusy||!data)return;
    const remote=data[key];if(remote.status!=='ready'||!remote.value.nextAfter)return;
    const request=generation.current,cursor=remote.value.nextAfter;
    setPageBusy(true);setPageError('');
    try{
      if(key==='courses'){
        const next=(await sendWorkflow<{result:CoursePage}>('workflow/courseProgressPageV2',{orgId,after:cursor,query:''})).result;
        if(request===generation.current)setData(previous=>{const current=previous?.courses;if(!previous||current?.status!=='ready')return previous;return {...previous,courses:{...current,value:{courses:[...current.value.courses,...next.courses.filter(item=>!current.value.courses.some(old=>old.courseId===item.courseId))],nextAfter:next.nextAfter}}};});
      }else if(key==='lessons'){
        const next=(await sendWorkflow<{result:LessonPage}>('workflow/studentDashboardLessonPage',{orgId,after:cursor})).result;
        if(request===generation.current)setData(previous=>{const current=previous?.lessons;if(!previous||current?.status!=='ready')return previous;return {...previous,lessons:{...current,value:{...current.value,lessons:[...current.value.lessons,...next.lessons.filter(item=>!current.value.lessons.some(old=>old.lessonId===item.lessonId))],nextAfter:next.nextAfter}}};});
      }else if(key==='quizzes'){
        const next=(await sendWorkflow<{result:QuizPage}>('workflow/studentQuizPage',{orgId,after:cursor})).result;
        if(request===generation.current)setData(previous=>{const current=previous?.quizzes;if(!previous||current?.status!=='ready')return previous;return {...previous,quizzes:{...current,value:{quizzes:[...current.value.quizzes,...next.quizzes.filter(item=>!current.value.quizzes.some(old=>old.quizId===item.quizId))],nextAfter:next.nextAfter}}};});
      }else if(key==='labs'){
        const next=(await sendWorkflow<{result:LabPage}>('workflow/studentLabPage',{orgId,after:cursor})).result;
        if(request===generation.current)setData(previous=>{const current=previous?.labs;if(!previous||current?.status!=='ready')return previous;return {...previous,labs:{...current,value:{labs:[...current.value.labs,...next.labs.filter(item=>!current.value.labs.some(old=>old.labId===item.labId))],nextAfter:next.nextAfter}}};});
      }else{
        const next=(await sendWorkflow<{result:GradePage}>('workflow/studentLabGradePage',{orgId,after:cursor})).result;
        if(request===generation.current)setData(previous=>{const current=previous?.grades;if(!previous||current?.status!=='ready')return previous;return {...previous,grades:{...current,value:{grades:[...current.value.grades,...next.grades.filter(item=>!current.value.grades.some(old=>old.labId===item.labId))],nextAfter:next.nextAfter}}};});
      }
    }catch(error){if(request===generation.current)setPageError(error instanceof Error?error.message:'Dashboard page is temporarily unavailable.');}
    finally{if(request===generation.current)setPageBusy(false);}
  }

  const numberShown = (field:Remote<unknown>,count:number|undefined) => field.status === 'ready' ? count : field.status === 'loading' ? '…' : '—';
  return <section aria-label="Student portal" className="mt-7 border-t border-line pt-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Student workspace</p><h2 className="mt-1 font-display text-2xl font-bold">Your learning</h2></div>
      <WorkspaceSearch screens={pages} onSelect={openPage} />
    </div>
    <div className="mt-5 grid gap-5 lg:grid-cols-[12rem_minmax(0,1fr)]">
    <nav aria-label="Student workspace navigation" className="flex flex-wrap content-start gap-2 border-b border-line pb-3 lg:flex-col lg:border-r lg:border-b-0 lg:pr-3">
      {pages.map(item => <button key={item.id} type="button" aria-current={page === item.id ? 'page' : undefined}
        className={page === item.id ? 'c2c-nav-item c2c-nav-active' : 'c2c-nav-item'} disabled={completionPending && page !== item.id} onClick={() => openPage(item.id)}>
        <Icon name={item.icon} size={16} />{item.label}
      </button>)}
    </nav>
    <div className="min-w-0">
    {page === 'today' && <div className="mt-5 grid gap-4">
      <div><p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Today / overview</p><h3 className="mt-1 font-display text-2xl font-bold">Keep building.</h3></div>
      {!data && <p role="status" aria-live="polite">Loading your workspace…</p>}
      {error && <div role="alert" className="rounded-[10px] border border-line bg-bg p-4"><p>{error}</p><button className="secondary mt-3" type="button" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
      {data && <>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-[10px] border border-line bg-bg p-4"><p className="font-mono text-xs text-muted uppercase">Courses loaded</p><p className="mt-2 font-display text-3xl font-bold">{numberShown(data.courses,data.courses.status==='ready'?data.courses.value.courses.length:undefined)}</p></div>
          <section aria-label="Practice summary" className="rounded-[10px] border border-line bg-bg p-4">
            <p className="font-mono text-xs text-muted uppercase">Available practice</p>
            <p className="mt-2 font-display text-3xl font-bold" aria-live="polite">{practice?.open ?? (data.quizzes.status === 'loading' || data.labs.status === 'loading' ? '…' : '—')}</p>
            <p className="text-xs text-muted">Open quizzes and unsubmitted labs in loaded pages</p>
            {practice && practice.closed > 0 && <p className="mt-2 text-xs text-muted">Closed quizzes: {practice.closed}</p>}
            {practice && practice.unknown > 0 && <p className="mt-2 text-xs text-muted">Quiz status unavailable: {practice.unknown}</p>}
            {data.quizzes.status==='ready'&&data.quizzes.value.nextAfter&&<button type="button" className="secondary mt-2" disabled={pageBusy} onClick={()=>void loadMore('quizzes')}>Load more dashboard quizzes</button>}
            {data.labs.status==='ready'&&data.labs.value.nextAfter&&<button type="button" className="secondary mt-2" disabled={pageBusy} onClick={()=>void loadMore('labs')}>Load more dashboard labs</button>}
            <button type="button" className="secondary mt-3" onClick={() => setPage('practice')}>Open Practice</button>
          </section>
          <div className="rounded-[10px] border border-line bg-bg p-4"><p className="font-mono text-xs text-muted uppercase">Released lab grades loaded</p><p className="mt-2 font-display text-3xl font-bold">{numberShown(data.grades,data.grades.status==='ready'?data.grades.value.grades.length:undefined)}</p><button type="button" className="secondary mt-3" onClick={() => setPage('feedback')}>Open Feedback</button>{data.grades.status==='ready'&&data.grades.value.nextAfter&&<button type="button" className="secondary mt-2" disabled={pageBusy} onClick={()=>void loadMore('grades')}>Load more dashboard grades</button>}</div>
        </div>
        <div className="rounded-[10px] border border-line bg-surface p-4">
          <h4 className="font-display text-lg font-bold">Your courses</h4>
          {data.courses.status === 'loading' ? <p role="status" className="mt-2 text-sm text-muted">Loading courses…</p> : data.courses.status === 'error' ? <p className="mt-2 text-sm text-muted">Courses are temporarily unavailable.</p> : data.courses.value.courses.length ? <ul className="mt-2 divide-y divide-line">{data.courses.value.courses.map(course => <li key={course.courseId} className="py-3"><p className="font-semibold">{course.courseTitle ?? 'Untitled course'}</p><p className="text-sm text-muted">{course.completedCount} of {course.lessonCount} lessons self-marked complete</p><button type="button" className="secondary mt-2" aria-label={`Open course ${course.courseTitle ?? 'Untitled course'} ${course.courseId}`} onClick={() => {
            setInitialLesson({ courseId: course.courseId, lessonId: null, courseTitle: course.courseTitle }); setPage('learn');
          }}>Open course</button></li>)}</ul> : <p className="mt-2 text-sm text-muted">No enrolled courses are available in this organisation.</p>}
          {data.courses.status==='ready'&&data.courses.value.nextAfter&&<button type="button" className="secondary mt-2" disabled={pageBusy} onClick={()=>void loadMore('courses')}>Load more dashboard courses</button>}
          <button type="button" className="secondary mt-2" onClick={() => { setInitialLesson(null); setPage('learn'); }}>Open Learn</button>
        </div>
        <div className="rounded-[10px] border border-line bg-surface p-4">
          <h4 className="font-display text-lg font-bold">Continue learning</h4>
          {data.lessons.status === 'loading' ? <p role="status" className="mt-2 text-sm text-muted">Loading lessons…</p> : data.lessons.status === 'error' ? <p className="mt-2 text-sm text-muted">Lessons are temporarily unavailable.</p> : openLesson ? <><p className="mt-2 font-semibold">{openLesson.title}</p>{openLesson.courseTitle && <p className="text-sm text-muted">{openLesson.courseTitle}</p>}
            {openLesson.courseId && <button type="button" className="secondary mt-3" onClick={() => {
              setInitialLesson({ courseId: openLesson.courseId, lessonId: openLesson.lessonId, courseTitle: openLesson.courseTitle }); setPage('learn');
            }}>Continue lesson</button>}</> : <p className="mt-2 text-sm text-muted">No unfinished lesson is available in this organisation.</p>}
          {data.lessons.status==='ready'&&data.lessons.value.nextAfter&&<button type="button" className="secondary mt-2" disabled={pageBusy} onClick={()=>void loadMore('lessons')}>Load more dashboard lessons</button>}
        </div>
        <p className="text-xs text-muted">Dashboard lists load 25 items per page and can continue through the full tenant-scoped result. Lesson progress is self-marked; check published requirements and private completion records inside Learn.</p>
        {pageError&&<p role="alert">{pageError}</p>}
      </>}
    </div>}
    {completionPending && <p role="status" className="text-sm text-muted">Resolve the unconfirmed completion request in Learn before leaving this screen.</p>}
    {page === 'learn' && <StudentLearn orgId={orgId} initialLesson={initialLesson} onUnsavedChange={setCompletionPending} />}
    {page === 'feedback' && <StudentFeedback orgId={orgId} />}
    {page === 'notifications' && <StudentNotifications orgId={orgId} onOpenDestination={(destination, ticketId) => openPage(destination, ticketId)} />}
    {page === 'support' && <SupportDesk orgId={orgId} workspace="student" initialTicketId={supportTicketId} />}
    {page === 'account' && <StudentAccount key={orgId} orgId={orgId} />}
    <div hidden={page !== 'practice'} className={page !== 'practice' ? 'hidden' : ''}>
      <WorkflowPanel orgId={orgId} author={false} view="practice" onUnsavedChange={setPracticeDirty} />
    </div>
    </div>
    </div>
  </section>;
}
