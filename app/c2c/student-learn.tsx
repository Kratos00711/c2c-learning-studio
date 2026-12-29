'use client';

import { useEffect, useRef, useState } from 'react';
import { sendWorkflow } from '../workflow-http';
import { lessonRevisionsEnabled } from '../lesson-revisions';
import { StudentCompletionPolicy } from '../completion-policy';
import { StudentQuizGrades } from '../quiz-grade-results';

type Course = { courseId: string; courseTitle: string | null; lessonCount: number; completedCount: number };
type Lesson = { lessonId: string; title: string; content: string; completed: boolean; version?: number };

export function StudentLearn({ orgId, initialLesson, onUnsavedChange }: { orgId: string; initialLesson?: { courseId: string; lessonId: string | null; courseTitle: string | null } | null; onUnsavedChange?: (pending: boolean) => void }) {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [courseId, setCourseId] = useState<string | null>(initialLesson?.courseId ?? null);
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [lessonId, setLessonId] = useState<string | null>(initialLesson?.lessonId ?? null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [courseQuery, setCourseQuery] = useState('');
  const [lessonQuery, setLessonQuery] = useState('');
  const [progressFilter, setProgressFilter] = useState('all');
  const inFlight = useRef(false);
  const [completionPending, setCompletionPending] = useState(false);
  useEffect(() => { onUnsavedChange?.(completionPending); }, [completionPending, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(false), [onUnsavedChange]);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    setStatus('');
    if (courseId) {
      setLessons(null);
      sendWorkflow<{ result: Lesson[] }>(`workflow/${lessonRevisionsEnabled ? 'studentCourseLessonsV2' : 'studentCourseLessons'}`, { orgId, courseId }).then(value => {
        if (current) setLessons(value.result);
      }).catch((reason: unknown) => {
        if (current) setError(reason instanceof Error ? reason.message : 'Lessons are temporarily unavailable.');
      }).finally(() => { if (current) setLoading(false); });
    } else {
      setCourses(null);
      sendWorkflow<{ result: Course[] }>(`workflow/${lessonRevisionsEnabled ? 'courseProgressV2' : 'courseProgress'}`, { orgId }).then(value => {
        if (current) setCourses(value.result);
      }).catch((reason: unknown) => {
        if (current) setError(reason instanceof Error ? reason.message : 'Courses are temporarily unavailable.');
      }).finally(() => { if (current) setLoading(false); });
    }
    return () => { current = false; };
  }, [orgId, courseId, reload]);

  const course = courses?.find(item => item.courseId === courseId);
  const courseTitle = course?.courseTitle ?? (initialLesson?.courseId === courseId ? initialLesson.courseTitle : null) ?? 'Untitled course';
  const duplicateTitle = !!course && (courses?.filter(item => (item.courseTitle ?? 'Untitled course') === courseTitle).length ?? 0) > 1;
  const lesson = lessons?.find(item => item.lessonId === lessonId);
  const lessonIndex = lessons?.findIndex(item => item.lessonId === lessonId) ?? -1;
  const filteredCourses = courses?.filter(item => `${item.courseTitle ?? 'Untitled course'} ${item.courseId}`.toLowerCase().includes(courseQuery.trim().toLowerCase())) ?? [];
  const filteredLessons = lessons?.filter(item => item.title.toLowerCase().includes(lessonQuery.trim().toLowerCase()) &&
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
      setStatus('Lesson marked complete by you.');
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : 'The action could not be completed.');
    } finally { inFlight.current = false; setSaving(false); }
  }

  return <section aria-label="Learn" className="mt-5 grid gap-4">
    <div><p className="font-mono text-xs tracking-[.075em] text-accent-text uppercase">Student / learn</p><h3 className="mt-1 break-words font-display text-2xl font-bold">{courseId ? course || initialLesson?.courseId === courseId ? duplicateTitle ? `${courseTitle} · ${courseId}` : courseTitle : 'Course lessons' : 'Your courses'}</h3></div>
    {courseId && <button type="button" className="secondary justify-self-start" disabled={saving || completionPending} onClick={() => {
      if (lessonId) setLessonId(null); else { setLoading(true); setCourses(null); setCourseId(null); }
    }}>{lessonId ? 'Back to lessons' : 'Back to courses'}</button>}
    {loading && <p role="status">{courseId ? 'Loading lessons…' : 'Loading courses…'}</p>}
    {error && <div role="alert" className="rounded-[10px] border border-line bg-bg p-4"><p>{error}</p><button type="button" className="secondary mt-3" onClick={() => setReload(value => value + 1)}>Try again</button></div>}
    {!loading && !error && !courseId && courses && <>
      {courses.length > 0 && <label>Search loaded courses<input type="search" maxLength={120} value={courseQuery} onChange={event => setCourseQuery(event.target.value)} /></label>}
      {courses.length > 0 && !filteredCourses.length && <p role="status">No loaded courses match your search.</p>}
      {courses.length ? <ul className="grid gap-3">{filteredCourses.map(item => {
        const title = item.courseTitle ?? 'Untitled course';
        const duplicate = courses.filter(other => (other.courseTitle ?? 'Untitled course') === title).length > 1;
        const display = duplicate ? `${title} · ${item.courseId}` : title;
        return <li key={item.courseId} className="rounded-[10px] border border-line bg-bg p-4">
          <h4 className="break-words font-semibold">{display}</h4><p className="mt-1 text-sm text-muted">{item.completedCount} of {item.lessonCount} lessons self-marked complete</p>
          <button type="button" className="secondary mt-3" onClick={() => { setLoading(true); setLessons(null); setLessonId(null); setLessonQuery(''); setProgressFilter('all'); setCourseId(item.courseId); }}>Open {display}</button>
        </li>;
      })}</ul> : <p className="rounded-[10px] border border-line bg-bg p-4 text-muted">No enrolled courses are available in this organisation.</p>}
      <p className="text-xs text-muted">Showing up to 100 courses. Progress is self-marked and is not a formal completion record.</p>
    </>}
    {!loading && !error && courseId && !lessonId && lessons && <>
      <StudentCompletionPolicy key={courseId} orgId={orgId} courseId={courseId} onUnsavedChange={setCompletionPending} />
      <StudentQuizGrades key={'grades-'+courseId} orgId={orgId} courseId={courseId} />
      {lessons.length > 0 && <div className="grid gap-2 sm:grid-cols-2">
        <label>Search loaded lessons<input type="search" maxLength={120} value={lessonQuery} onChange={event => setLessonQuery(event.target.value)} /></label>
        <label>Lesson progress<select aria-label="Lesson progress" value={progressFilter} onChange={event => setProgressFilter(event.target.value)}>
          <option value="all">All lessons</option><option value="unfinished">Unfinished</option><option value="complete">Self-marked complete</option>
        </select></label>
        <p role="status" className="text-sm text-muted sm:col-span-2">{filteredLessons.length} of {lessons.length} loaded lessons match.</p>
      </div>}
      {lessons.length ? <ol className="grid gap-3">{filteredLessons.map(item => <li key={item.lessonId} className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-bg p-4">
        <div><span className="mr-2 font-mono text-sm text-accent-text">{String(lessons.findIndex(lesson => lesson.lessonId === item.lessonId) + 1).padStart(2, '0')}</span><span className="font-semibold">{item.title}</span>{item.completed && <span className="ml-2 text-xs text-muted">Self-marked complete</span>}</div>
        <button type="button" className="secondary" disabled={completionPending} onClick={() => setLessonId(item.lessonId)}>Open {item.title}</button>
      </li>)}</ol> : <p className="rounded-[10px] border border-line bg-bg p-4 text-muted">No lessons are available for this course.</p>}
      <p className="text-xs text-muted">Showing up to 100 lessons in course order.</p>
    </>}
    {!loading && !error && courseId && lessonId && lesson && <article className="rounded-[10px] border border-line bg-bg p-4 sm:p-5">
      <h4 className="font-display text-xl font-bold">{lesson.title}</h4>{lessonRevisionsEnabled && <p className="mt-1 text-xs text-muted">Published version {lesson.version}</p>}<p className="mt-4 whitespace-pre-wrap break-words">{lesson.content}</p>
      <button type="button" className="mt-5" disabled={saving || lesson.completed} onClick={() => void complete()}>{saving ? 'Saving…' : lesson.completed ? 'Self-marked complete' : 'Mark complete'}</button>
      <p className="mt-2 text-sm text-muted">This records your own progress; it does not award course completion.</p>
      <nav aria-label="Lesson navigation" className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
        <button type="button" className="secondary" disabled={saving || lessonIndex <= 0} onClick={() => {
          setStatus(''); setLessonId(lessons![lessonIndex - 1].lessonId);
        }}>Previous lesson</button>
        <button type="button" className="secondary" disabled={saving || lessonIndex < 0 || lessonIndex >= lessons!.length - 1} onClick={() => {
          setStatus(''); setLessonId(lessons![lessonIndex + 1].lessonId);
        }}>Next lesson</button>
      </nav>
    </article>}
    {!loading && !error && courseId && lessonId && lessons && !lesson && <p className="rounded-[10px] border border-line bg-bg p-4 text-muted">This lesson is no longer available in the current course list. Go back to see the available lessons.</p>}
    <p role="status" className="text-sm text-muted">{status}</p>
  </section>;
}
