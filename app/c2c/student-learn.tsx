'use client';

import { useEffect, useRef, useState } from 'react';
import { sendWorkflow, WorkflowHttpError } from '../workflow-http';
import { lessonRevisionsEnabled } from '../lesson-revisions';
import { StudentCompletionPolicy } from '../completion-policy';
import { StudentQuizGrades } from '../quiz-grade-results';
import { StudentCohortTimetable } from '../cohort-timetable';

type Course = { courseId: string; courseTitle: string | null; lessonCount: number; completedCount: number };
type CoursePage = { courses: Course[]; nextAfter: string | null };
type Lesson = { lessonId: string; title: string; content: string; completed: boolean; version?: number };
type LessonPage = { lessons: Lesson[]; nextAfter: string | null; focusedLesson: Lesson | null };

export function StudentLearn({ orgId, initialLesson, onUnsavedChange }: { orgId: string; initialLesson?: { courseId: string; lessonId: string | null; courseTitle: string | null } | null; onUnsavedChange?: (pending: boolean) => void }) {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [courseId, setCourseId] = useState<string | null>(initialLesson?.courseId ?? null);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [lessonNextAfter,setLessonNextAfter]=useState<string|null>(null),[focusedLesson,setFocusedLesson]=useState<Lesson|null>(null);
  const lessonFlight=useRef(false);
  const [lessonId, setLessonId] = useState<string | null>(initialLesson?.lessonId ?? null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [courseQuery, setCourseQuery] = useState('');
  const [appliedQuery,setAppliedQuery]=useState(''),[nextAfter,setNextAfter]=useState<string|null>(null);
  const [pageBusy,setPageBusy]=useState(false),[pageError,setPageError]=useState('');
  const generation=useRef(0),catalogFlight=useRef(false);
  const [lessonQuery, setLessonQuery] = useState('');
  const [progressFilter, setProgressFilter] = useState('all');
  const [appliedLessonQuery,setAppliedLessonQuery]=useState('');
  const [appliedProgressFilter,setAppliedProgressFilter]=useState('all');
  const inFlight = useRef(false);
  const [completionPending, setCompletionPending] = useState(false);
  useEffect(() => { onUnsavedChange?.(completionPending); }, [completionPending, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(false), [onUnsavedChange]);

  useEffect(() => {
    generation.current++;catalogFlight.current=false;lessonFlight.current=false;
    let current = true;
    setPageBusy(false);setPageError('');
    setLoading(true);
    setError('');
    setStatus('');
    if (courseId) {
      setLessons(null);setLessonNextAfter(null);setFocusedLesson(null);
      const request=lessonRevisionsEnabled
        ?sendWorkflow<{result:LessonPage}>('workflow/studentCourseLessonSearchPageV1',{orgId,courseId,after:null,focus:initialLesson?.courseId===courseId?initialLesson.lessonId:null,query:appliedLessonQuery,progress:appliedProgressFilter}).then(value=>value.result)
        :sendWorkflow<{result:Lesson[]}>('workflow/studentCourseLessons',{orgId,courseId}).then(value=>({lessons:value.result,nextAfter:null,focusedLesson:null}));
      request.then(value => {
        if (current) {setLessons(value.lessons);setLessonNextAfter(value.nextAfter);setFocusedLesson(value.focusedLesson);}
      }).catch((reason: unknown) => {
        if (current) setError(reason instanceof Error ? reason.message : 'Lessons are temporarily unavailable.');
      }).finally(() => { if (current) setLoading(false); });
    } else {
      setCourses(null);
      setNextAfter(null);
      const request=lessonRevisionsEnabled
        ? sendWorkflow<{result:CoursePage}>('workflow/courseProgressPageV2',{orgId,after:null,query:appliedQuery}).then(value=>value.result)
        : sendWorkflow<{result:Course[]}>('workflow/courseProgress',{orgId}).then(value=>({courses:value.result,nextAfter:null}));
      request.then(value => {
        if (current) {setCourses(value.courses);setNextAfter(value.nextAfter);}
      }).catch((reason: unknown) => {
        if (current) setError(reason instanceof Error ? reason.message : 'Courses are temporarily unavailable.');
      }).finally(() => { if (current) setLoading(false); });
    }
    return () => { current = false; generation.current++; };
  }, [orgId, courseId, reload, appliedQuery, appliedLessonQuery, appliedProgressFilter]);

  async function moreCourses(){
    if(catalogFlight.current||!nextAfter)return;
    const current=generation.current;catalogFlight.current=true;setPageBusy(true);setPageError('');
    try{
      const {result}=await sendWorkflow<{result:CoursePage}>('workflow/courseProgressPageV2',{orgId,after:nextAfter,query:appliedQuery});
      if(current===generation.current){setCourses(previous=>[...(previous??[]),...result.courses.filter(item=>!previous?.some(old=>old.courseId===item.courseId))]);setNextAfter(result.nextAfter);}
    }catch(reason){
      if(current===generation.current){
        if(reason instanceof WorkflowHttpError&&[401,403].includes(reason.status)){setCourses(null);setNextAfter(null);setError(reason.message);}
        else setPageError(reason instanceof Error?reason.message:'Courses are temporarily unavailable.');
      }
    }finally{if(current===generation.current){catalogFlight.current=false;setPageBusy(false);}}
  }

  async function moreLessons(openNext=false){
    if(lessonFlight.current||!lessonNextAfter||!courseId)return;
    const current=generation.current;lessonFlight.current=true;setPageBusy(true);setPageError('');
    try{
      const {result}=await sendWorkflow<{result:LessonPage}>('workflow/studentCourseLessonSearchPageV1',{orgId,courseId,after:lessonNextAfter,focus:null,query:appliedLessonQuery,progress:appliedProgressFilter});
      if(current===generation.current){
        setLessons(previous=>[...(previous??[]),...result.lessons.filter(item=>!previous?.some(old=>old.lessonId===item.lessonId))]);setLessonNextAfter(result.nextAfter);
        if(openNext&&result.lessons.length){setLessonId(result.lessons[0].lessonId);setStatus('');}
      }
    }catch(reason){if(current===generation.current){
      if(reason instanceof WorkflowHttpError&&[401,403].includes(reason.status)){setLessons(null);setFocusedLesson(null);setLessonNextAfter(null);setError(reason.message);}
      else setPageError(reason instanceof Error?reason.message:'Lessons are temporarily unavailable.');
    }}finally{if(current===generation.current){lessonFlight.current=false;setPageBusy(false);}}
  }

  const course = courses?.find(item => item.courseId === courseId);
  const courseTitle = course?.courseTitle ?? (initialLesson?.courseId === courseId ? initialLesson.courseTitle : null) ?? 'Untitled course';
  const duplicateTitle = !!course && (courses?.filter(item => (item.courseTitle ?? 'Untitled course') === courseTitle).length ?? 0) > 1;
  const lesson = lessons?.find(item => item.lessonId === lessonId) ?? (focusedLesson?.lessonId===lessonId?focusedLesson:undefined);
  const lessonIndex = lessons?.findIndex(item => item.lessonId === lessonId) ?? -1;
  const filteredCourses = lessonRevisionsEnabled ? courses??[] : courses?.filter(item => `${item.courseTitle ?? 'Untitled course'} ${item.courseId}`.toLowerCase().includes(courseQuery.trim().toLowerCase())) ?? [];
  const filteredLessons = lessonRevisionsEnabled ? lessons ?? [] : lessons?.filter(item => item.title.toLowerCase().includes(lessonQuery.trim().toLowerCase()) &&
    (progressFilter === 'all' || (progressFilter === 'complete' ? item.completed : !item.completed))) ?? [];
  async function complete() {
    if (!lesson || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setStatus('');
    try {
      await sendWorkflow<{ result: string }>(`workflow/${lessonRevisionsEnabled ? 'completeLessonRevision' : 'completeLesson'}`,
        lessonRevisionsEnabled ? { orgId, lessonId: lesson.lessonId, version: lesson.version } : { orgId, lessonId: lesson.lessonId });
      setLessons(current => current?.map(item => item.lessonId === lesson.lessonId ? { ...item, completed: true } : item) ?? null);
      setFocusedLesson(current=>current?.lessonId===lesson.lessonId?{...current,completed:true}:current);
      setStatus('Lesson marked complete by you.');
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : 'The action could not be completed.');
    } finally { inFlight.current = false; setSaving(false); }
  }

  return <section aria-label="Learn" className="mt-5 grid gap-4">
    <div><p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Student / learn</p><h3 className="mt-1 break-words font-display text-2xl font-bold">{courseId ? course || initialLesson?.courseId === courseId ? duplicateTitle ? `${courseTitle} · ${courseId}` : courseTitle : 'Course lessons' : 'Your courses'}</h3></div>
    {courseId && <button type="button" className="secondary justify-self-start" disabled={saving || completionPending || pageBusy} onClick={() => {
      if (lessonId) setLessonId(null); else { setLoading(true); setCourses(null); setCourseId(null); }
    }}>{lessonId ? 'Back to lessons' : 'Back to courses'}</button>}
    {loading && <p role="status">{courseId ? 'Loading lessons…' : 'Loading courses…'}</p>}
    {error && <div role="alert" className="rounded-[10px] border border-line bg-bg p-4"><p>{error}</p><button type="button" className="secondary mt-3" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
    {!loading && !error && !courseId && courses && <>
      {lessonRevisionsEnabled ? <form className="grid gap-2 sm:grid-cols-[1fr_auto]" onSubmit={event=>{event.preventDefault();if(catalogFlight.current)return;setAppliedQuery(courseQuery.trim());setReload(value=>value+1);}}>
        <label>Search enrolled courses<input type="search" maxLength={120} value={courseQuery} onChange={event=>setCourseQuery(event.target.value)}/></label>
        <button type="submit" className="secondary self-end" disabled={pageBusy}>Search courses</button>
        <p className="text-xs text-muted sm:col-span-2">Applied search: {appliedQuery||'all enrolled courses'}. Search matches course titles and IDs.</p>
      </form> : courses.length>0&&<label>Search loaded courses<input type="search" maxLength={120} value={courseQuery} onChange={event=>setCourseQuery(event.target.value)}/></label>}
      {!lessonRevisionsEnabled&&courses.length>0&&!filteredCourses.length&&<p role="status">No loaded courses match your search.</p>}
      {courses.length ? <ul className="grid gap-3">{filteredCourses.map(item => {
        const title = item.courseTitle ?? 'Untitled course';
        const duplicate = courses.filter(other => (other.courseTitle ?? 'Untitled course') === title).length > 1;
        const display = duplicate ? `${title} · ${item.courseId}` : title;
        return <li key={item.courseId} className="rounded-[10px] border border-line bg-bg p-4">
          <h4 className="break-words font-semibold">{display}</h4><p className="mt-1 text-sm text-muted">{item.completedCount} of {item.lessonCount} lessons self-marked complete</p>
          <button type="button" className="secondary mt-3" disabled={pageBusy} onClick={() => { setLoading(true); setLessons(null); setLessonId(null); setLessonQuery(''); setProgressFilter('all'); setAppliedLessonQuery(''); setAppliedProgressFilter('all'); setCourseId(item.courseId); }}>Open {display}</button>
        </li>;
      })}</ul> : <p className="rounded-[10px] border border-line bg-bg p-4 text-muted">{lessonRevisionsEnabled&&appliedQuery?'No enrolled courses match your search.':'No enrolled courses are available in this organisation.'}</p>}
      {pageError&&<p role="alert">{pageError}</p>}
      {lessonRevisionsEnabled&&nextAfter&&<button type="button" className="secondary justify-self-start" disabled={pageBusy} onClick={()=>void moreCourses()}>{pageBusy?'Loading more courses…':'Load more courses'}</button>}
      <p className="text-xs text-muted">{lessonRevisionsEnabled?`${courses.length} courses loaded · 25 per page. Load more keeps the applied search.`:'Showing up to 100 courses.'} Progress is self-marked and is not a formal completion record.</p>
    </>}
    {!loading && !error && courseId && !lessonId && lessons && <>
      <StudentCompletionPolicy key={courseId} orgId={orgId} courseId={courseId} onUnsavedChange={setCompletionPending} />
      <StudentQuizGrades key={'grades-'+courseId} orgId={orgId} courseId={courseId} />
      <StudentCohortTimetable key={courseId} orgId={orgId} courseId={courseId}/>
      <form className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={event=>{event.preventDefault();setLoading(true);setLessonId(null);setAppliedLessonQuery(lessonQuery.trim());setAppliedProgressFilter(progressFilter);setReload(value=>value+1);}}>
        <label>{lessonRevisionsEnabled?'Search all lessons in this course':'Search loaded lessons'}<input type="search" maxLength={120} value={lessonQuery} onChange={event => setLessonQuery(event.target.value)} /></label>
        <label>Lesson progress<select aria-label="Lesson progress" value={progressFilter} onChange={event => setProgressFilter(event.target.value)}>
          <option value="all">All lessons</option><option value="unfinished">Unfinished</option><option value="complete">Self-marked complete</option>
        </select></label>
        <button type="submit" className="secondary self-end" disabled={pageBusy||completionPending}>Filter lessons</button>
      </form>
      {filteredLessons.length ? <ol className="grid gap-3">{filteredLessons.map(item => <li key={item.lessonId} className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-bg p-4">
        <div><span className="mr-2 font-mono text-sm text-accent-text">{String(lessons.findIndex(lesson => lesson.lessonId === item.lessonId) + 1).padStart(2, '0')}</span><span className="font-semibold">{item.title}</span>{item.completed && <span className="ml-2 text-xs text-muted">Self-marked complete</span>}</div>
        <button type="button" className="secondary" disabled={completionPending || pageBusy} onClick={() => setLessonId(item.lessonId)}>Open {item.title}</button>
      </li>)}</ol> : <p className="rounded-[10px] border border-line bg-bg p-4 text-muted">{(lessonRevisionsEnabled?appliedLessonQuery||appliedProgressFilter!=='all':lessonQuery||progressFilter!=='all')?'No lessons match these filters.':'No lessons are available for this course.'}</p>}
      {lessonRevisionsEnabled&&lessonNextAfter&&<button type="button" className="secondary justify-self-start" disabled={pageBusy||completionPending} onClick={()=>void moreLessons()}>{pageBusy?'Loading more lessons…':'Load more lessons'}</button>}
      <p role="status" className="text-xs text-muted">{lessonRevisionsEnabled?`${lessons.length} matching lessons loaded · 25 per page. Search and progress filters apply across this course.`:'Showing up to 100 lessons in course order. Filters apply to loaded lessons only.'}</p>
    </>}
    {!loading && !error && courseId && lessonId && lesson && <article className="rounded-[10px] border border-line bg-bg p-4 sm:p-5">
      <h4 className="font-display text-xl font-bold">{lesson.title}</h4>{lessonRevisionsEnabled && <p className="mt-1 text-xs text-muted">Published version {lesson.version}</p>}<p className="mt-4 whitespace-pre-wrap break-words">{lesson.content}</p>
      <button type="button" className="mt-5" disabled={saving || lesson.completed} onClick={() => void complete()}>{saving ? 'Saving…' : lesson.completed ? 'Self-marked complete' : 'Mark complete'}</button>
      <p className="mt-2 text-sm text-muted">This records your own progress; it does not award course completion.</p>
      <nav aria-label="Lesson navigation" className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
        <button type="button" className="secondary" disabled={saving || pageBusy || lessonIndex <= 0} onClick={() => {
          setStatus(''); setLessonId(lessons![lessonIndex - 1].lessonId);
        }}>Previous lesson</button>
        <button type="button" className="secondary" disabled={saving || pageBusy || lessonIndex < 0 || (lessonIndex >= lessons!.length - 1&&!lessonNextAfter)} onClick={() => {
          if(lessonIndex===lessons!.length-1&&lessonNextAfter){void moreLessons(true);return;}
          setStatus(''); setLessonId(lessons![lessonIndex + 1].lessonId);
        }}>{pageBusy?'Loading more lessons…':lessonIndex===lessons!.length-1&&lessonNextAfter?'Load next lessons':'Next lesson'}</button>
      </nav>
    </article>}
    {courseId&&pageError&&<p role="alert">{pageError}</p>}
    {!loading && !error && courseId && lessonId && lessons && !lesson && <p className="rounded-[10px] border border-line bg-bg p-4 text-muted">This lesson is no longer available in the current course list. Go back to see the available lessons.</p>}
    <p role="status" className="text-sm text-muted">{status}</p>
  </section>;
}
