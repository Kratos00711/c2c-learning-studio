'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LabCodeEditor } from './lab-code-editor';
import { QuizOptionFields } from './quiz-option-fields';
import { sendWorkflow as send, WorkflowHttpError } from './workflow-http';
import { lessonRevisionsEnabled } from './lesson-revisions';
import { LessonRevisionEditor } from './lesson-revision-editor';
import { QuizRevisionEditor } from './quiz-revision-editor';
import { LabRevisionEditor } from './lab-revision-editor';
import { CompletionPolicyEditor } from './completion-policy';
import { EnrollmentCompletionAssignment } from './enrollment-completion-assignment';
import { QuizGradeReview } from './quiz-grade-results';
import { StudentLabSubmissionHistory } from './c2c/student-lab-submission-history';
import { StudentQuizAttemptHistory } from './c2c/student-quiz-attempt-history';
import type { LabLanguage } from './lab-syntax';
import { effectiveQuizStatus, localQuizDeadline, type QuizStatus } from './quiz-clock';

type Course = { courseId: string; title: string };
type StudioCoursePage = { courses: Course[]; nextAfter: string | null };
type Lesson = { lessonId: string; title: string; content: string; courseTitle: string | null; completed: boolean; version?: number };
type StudioLesson = { lessonId: string; title: string; content: string };
type StudioLessonCursor = { unpositioned: boolean; outlinePosition: number | null; createdAt: string; lessonId: string };
type StudioLessonPage = { lessons: StudioLesson[]; nextAfter: StudioLessonCursor | null };
type StudioQuiz = { quizId: string; title: string; published: boolean; rootQuizId?: string; edition?: number };
type StudioLab = { labId: string; title: string; instructions: string; rootLabId?: string; edition?: number };
type StudioQuizPage = { quizzes: StudioQuiz[]; nextAfter: { title: string; quizId: string } | null };
type StudioLabPage = { labs: StudioLab[]; nextAfter: { title: string; labId: string } | null };
type CourseProgress = { courseId: string; courseTitle: string | null; lessonCount: number; completedCount: number };
type CourseProgressPage = { courses: CourseProgress[]; nextAfter: string | null };
type StudentLessonPage = { lessons: Omit<Lesson, 'courseTitle'>[]; nextAfter: string | null; focusedLesson: Omit<Lesson, 'courseTitle'> | null };
type Candidate = { studentId: string; status: 'available' | 'enrolled' | 'inactive' };
type CandidateFilter = Candidate['status'] | 'all';
type CandidatePage = { members: Candidate[]; nextAfter: string | null };
type Lab = { labId: string; title: string; instructions: string; courseTitle: string | null; submitted: boolean; rootLabId?: string; edition?: number };
type LabSubmission = { submissionId: string; content: string; submittedAt: string | null };
type LabDraft = { version: number; content: string | null; updatedAt: string | null; current: string };
type RubricCriterion = { id: string; label: string; description: string; maxPoints: number };
type RubricScore = RubricCriterion & { score: number };
type LabStarter = { language: LabLanguage; starterCode: string; rubric: RubricCriterion[] };
type LabCase = { label: string; input: string; expected: string; visibility: 'sample' | 'private' };
type PublishedLabCase = LabCase & { position: number };
type SampleLabCase = Pick<LabCase, 'label' | 'input' | 'expected'>;
type Review = { submissionId: string; labTitle: string; studentId: string; content: string; score: number | null; feedback: string | null; released: boolean; labId?: string; rootLabId?: string; edition?: number; rubric?: RubricCriterion[]; rubricScores?: RubricScore[] };
type ReviewPage = { submissions: Review[]; nextAfter: string | null };
type Grade = { labId: string; title: string; courseTitle: string | null; edition: number; score: number; feedback: string; releasedAt: string; rubricScores?: RubricScore[] };
type StudentQuizPage = { quizzes: QuizWire[]; nextAfter: string | null };
type StudentLabPage = { labs: Lab[]; nextAfter: string | null };
type StudentLabGradePage = { grades: Grade[]; nextAfter: string | null };
type Correction = { correctionId: string; proposedBy: string; score: number; feedback: string; reason: string; createdAt: string; approvedAt: string | null; rejectedAt: string | null; rejectionReason: string | null };
type CorrectionPage = { corrections: Correction[]; nextAfter: { createdAt: string; correctionId: string } | null };
type QuizWire = { quizId: string; title: string; courseTitle: string | null; status: QuizStatus; deadline: string | null; submittedAt: string | null; receipt: string | null; serverTime: string; rootQuizId?: string; edition?: number; maxAttempts?: number | null; attemptsUsed?: number; attemptsRemaining?: number | null };
type Quiz = QuizWire & { localDeadline: number | null };
type Attempt = {
  attemptId: string; prompt: string; deadline: string; serverTime: string; localDeadline: number | null; submitted: boolean;
  options: { optionId: string; label: string }[];
};

export type StudentWorkflowView = 'all' | 'learn' | 'practice' | 'feedback';
export type StudioWorkflowView = 'all' | 'build' | 'people' | 'review';

export function WorkflowPanel({ orgId, author, view = 'all', onUnsavedChange }: { orgId: string; author: boolean; view?: StudentWorkflowView | StudioWorkflowView; onUnsavedChange?: (unsaved: boolean) => void }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [coursesAfter, setCoursesAfter] = useState<string | null>(null);
  const [quizOptionCount, setQuizOptionCount] = useState(2);
  const [quizCorrect, setQuizCorrect] = useState('');
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [studioLessons, setStudioLessons] = useState<StudioLesson[]>([]);
  const [studioLessonsAfter, setStudioLessonsAfter] = useState<StudioLessonCursor | null>(null);
  const [lessonOrderCourse, setLessonOrderCourse] = useState<string | null>(null);
  const [editingLesson, setEditingLesson] = useState<string | null>(null);
  const [revisionDirty, setRevisionDirty] = useState(false);
  const [editingQuiz, setEditingQuiz] = useState<string | null>(null);
  const [quizRevisionDirty, setQuizRevisionDirty] = useState(false);
  const [editingLab, setEditingLab] = useState<string | null>(null);
  const [labRevisionDirty, setLabRevisionDirty] = useState(false);
  const [completionDirty, setCompletionDirty] = useState(false);
  const [completionAssignmentDirty, setCompletionAssignmentDirty] = useState(false);
  const [quizReleasePending, setQuizReleasePending] = useState(false);
  const [studioQuizzes, setStudioQuizzes] = useState<StudioQuiz[]>([]);
  const [studioLabs, setStudioLabs] = useState<StudioLab[]>([]);
  const [studioAssessmentCourse, setStudioAssessmentCourse] = useState<string | null>(null);
  const [studioQuizAfter, setStudioQuizAfter] = useState<StudioQuizPage['nextAfter']>(null);
  const [studioLabAfter, setStudioLabAfter] = useState<StudioLabPage['nextAfter']>(null);
  const [progress, setProgress] = useState<CourseProgress[]>([]);
  const [progressAfter, setProgressAfter] = useState<string | null>(null);
  const [lessonsCourseId, setLessonsCourseId] = useState<string | null>(null);
  const [lessonsAfter, setLessonsAfter] = useState<string | null>(null);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [quizzesAfter, setQuizzesAfter] = useState<string | null>(null);
  const [labs, setLabs] = useState<Lab[]>([]);
  const [labsAfter, setLabsAfter] = useState<string | null>(null);
  const [labSubmissions, setLabSubmissions] = useState<Record<string, LabSubmission>>({});
  const [labDrafts, setLabDrafts] = useState<Record<string, LabDraft>>({});
  const [labStarters, setLabStarters] = useState<Record<string, LabStarter>>({});
  const [studioLabStarters, setStudioLabStarters] = useState<Record<string, LabStarter>>({});
  const [labCases, setLabCases] = useState<LabCase[]>([]);
  const [studioLabCases, setStudioLabCases] = useState<Record<string, PublishedLabCase[]>>({});
  const [sampleLabCases, setSampleLabCases] = useState<Record<string, SampleLabCase[]>>({});
  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewCourse, setReviewCourse] = useState<string | null>(null);
  const [reviewAfter, setReviewAfter] = useState<string | null>(null);
  const [reviewQueueStatus, setReviewQueueStatus] = useState('all');
  const [reviewQueueQuery, setReviewQueueQuery] = useState('');
  const [reviewAppliedSearch, setReviewAppliedSearch] = useState({ status: 'all', query: '' });
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, boolean>>({});
  const [reviewFilter, setReviewFilter] = useState<'all' | 'needs_review' | 'awaiting_release' | 'released'>('all');
  const [reviewSearch, setReviewSearch] = useState('');
  const [grades, setGrades] = useState<Grade[]>([]);
  const [gradesAfter, setGradesAfter] = useState<string | null>(null);
  const [corrections, setCorrections] = useState<Record<string, Correction[]>>({});
  const [correctionAfter, setCorrectionAfter] = useState<Record<string, CorrectionPage['nextAfter']>>({});
  const [correctionRequests, setCorrectionRequests] = useState<Record<string, string>>({});
  const [rejectionRequests, setRejectionRequests] = useState<Record<string, string>>({});
  const [enrollmentCourse, setEnrollmentCourse] = useState('');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [candidatePrefix, setCandidatePrefix] = useState('');
  const [candidateFilter, setCandidateFilter] = useState<CandidateFilter>('all');
  const [candidateAfter, setCandidateAfter] = useState<string | null>(null);
  const [selection, setSelection] = useState<{ quizId: string; attempt: Attempt } | null>(null);
  const [attemptNow, setAttemptNow] = useState(() => Date.now());
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const hasUnsavedReview = Object.values(reviewDrafts).some(Boolean);
  const hasUnsavedDraft = quizReleasePending || completionDirty || completionAssignmentDirty || revisionDirty || quizRevisionDirty || labRevisionDirty || hasUnsavedReview || labCases.length > 0 || Object.values(labDrafts).some(draft => draft.current !== (draft.content ?? ''));

  useEffect(() => { onUnsavedChange?.(hasUnsavedDraft); }, [hasUnsavedDraft, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange?.(false), [onUnsavedChange]);
  useEffect(() => {
    if (!hasUnsavedDraft) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedDraft]);
  useEffect(() => {
    const deadlines = quizzes.filter(item => item.status === 'in_progress' && item.localDeadline !== null).map(item => item.localDeadline!);
    if (selection?.attempt.localDeadline !== null && selection?.attempt.localDeadline !== undefined) deadlines.push(selection.attempt.localDeadline);
    if (!deadlines.length) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function tick() {
      const now = Date.now();
      setAttemptNow(now);
      const next = deadlines.filter(deadline => deadline > now).sort((a, b) => a - b)[0];
      if (next !== undefined) timer = setTimeout(tick, Math.min(next - now + 10, 2_147_483_647));
    }
    tick();
    return () => { if (timer) clearTimeout(timer); };
  }, [quizzes, selection]);

  async function run(action: () => Promise<string>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setStatus('');
    try {
      setStatus(await action());
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Request failed.');
    } finally { inFlight.current = false; setBusy(false); }
  }

  const workflow = <T,>(action: string, inputs: object = {}) =>
    send<{ result: T }>('workflow/' + action, { orgId, ...inputs }).then(response => response.result);

  function loadCorrections(submissionId: string, after: CorrectionPage['nextAfter'] = null, append = false) {
    void run(async () => {
      let page: CorrectionPage;
      try { page = await workflow<CorrectionPage>('correctionPage', { submissionId, after }); }
      catch (error) {
        if (error instanceof WorkflowHttpError && [401,403].includes(error.status)) {
          setCorrections(current => ({ ...current, [submissionId]: [] }));
          setCorrectionAfter(current => ({ ...current, [submissionId]: null }));
        }
        throw error;
      }
      setCorrections(current => ({
        ...current,
        [submissionId]: append
          ? [...(current[submissionId] ?? []), ...page.corrections.filter(item => !(current[submissionId] ?? []).some(old => old.correctionId === item.correctionId))]
          : page.corrections,
      }));
      setCorrectionAfter(current => ({ ...current, [submissionId]: page.nextAfter }));
      return page.corrections.length ? (append ? 'More corrections loaded.' : 'Corrections loaded.') : (append ? 'No more corrections.' : 'No corrections proposed.');
    });
  }

  function loadCourseProgress() {
    setProgress([]); setProgressAfter(null); setLessons([]); setLessonsCourseId(null); setLessonsAfter(null);
    void run(async () => {
      if (lessonRevisionsEnabled) {
        const page = await workflow<CourseProgressPage>('courseProgressPageV2', { after: null, query: '' });
        setProgress(page.courses); setProgressAfter(page.nextAfter);
        return page.courses.length ? `Loaded ${page.courses.length} enrolled courses.` : 'No enrolled courses found.';
      }
      const items = await workflow<CourseProgress[]>('courseProgress');
      setProgress(items);
      return items.length ? 'Course progress loaded. The legacy view shows at most 100 courses.' : 'No enrolled courses found.';
    });
  }

  function loadMoreCourseProgress() {
    if (!lessonRevisionsEnabled || !progressAfter) return;
    void run(async () => {
      const page = await workflow<CourseProgressPage>('courseProgressPageV2', { after: progressAfter, query: '' });
      setProgress(current => [...current, ...page.courses.filter(item => !current.some(old => old.courseId === item.courseId))]);
      setProgressAfter(page.nextAfter);
      return page.courses.length ? `Loaded ${page.courses.length} more enrolled courses.` : 'No more enrolled courses.';
    });
  }

  function loadCourseLessons(courseId: string) {
    setLessons([]); setLessonsCourseId(null); setLessonsAfter(null);
    void run(async () => {
      const courseTitle = progress.find(item => item.courseId === courseId)?.courseTitle ?? null;
      let loaded = 0;
      if (lessonRevisionsEnabled) {
        const page = await workflow<StudentLessonPage>('studentCourseLessonSearchPageV1', { courseId, after: null, focus: null, query: '', progress: 'all' });
        setLessons(page.lessons.map(item => ({ ...item, courseTitle }))); setLessonsAfter(page.nextAfter);
        loaded = page.lessons.length;
      } else {
        const items = await workflow<Omit<Lesson, 'courseTitle'>[]>('studentCourseLessons', { courseId });
        setLessons(items.map(item => ({ ...item, courseTitle }))); setLessonsAfter(null);
        loaded = items.length;
      }
      setLessonsCourseId(courseId);
      return loaded ? `Loaded ${loaded} lessons for ${courseTitle ?? 'this course'}.` : 'No lessons are available in this course.';
    });
  }

  function loadMoreCourseLessons() {
    if (!lessonRevisionsEnabled || !lessonsCourseId || !lessonsAfter) return;
    void run(async () => {
      const page = await workflow<StudentLessonPage>('studentCourseLessonSearchPageV1', { courseId: lessonsCourseId, after: lessonsAfter, focus: null, query: '', progress: 'all' });
      const courseTitle = progress.find(item => item.courseId === lessonsCourseId)?.courseTitle ?? null;
      setLessons(current => [...current, ...page.lessons.filter(item => !current.some(old => old.lessonId === item.lessonId)).map(item => ({ ...item, courseTitle }))]);
      setLessonsAfter(page.nextAfter);
      return page.lessons.length ? `Loaded ${page.lessons.length} more lessons.` : 'No more lessons in this course.';
    });
  }

  function createCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get('title')).trim();
    void run(async () => {
      const courseId = await workflow<string>('createCourse', { title });
      setCourses(current => [...current, { courseId, title }]);
      form.reset();
      return 'Course created.';
    });
  }

  function createQuiz(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const options = fields.getAll('option').map(value => String(value).trim());
    if (new Set(options).size !== options.length) { setStatus('Use distinct answer options.'); return; }
    void run(async () => {
      await workflow<string>('createQuiz', {
        courseId: fields.get('courseId'), title: fields.get('title'), prompt: fields.get('prompt'),
        options, correctIndex: Number(fields.get('correct')),
      });
      setStudioQuizzes([]);
      setStudioQuizAfter(null);
      setQuizOptionCount(2);
      setQuizCorrect('');
      form.reset();
      return 'Quiz published for enrolled students.';
    });
  }

  function createLab(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const starterCode = String(fields.get('starterCode') ?? '');
    const language = String(fields.get('language') ?? 'text');
    if (new TextEncoder().encode(starterCode).length > 65536) { setStatus('Starter code must be at most 65,536 UTF-8 bytes.'); return; }
    const encoder = new TextEncoder();
    if (labCases.some(item => !item.label.trim() || encoder.encode(item.input).length > 4096 || encoder.encode(item.expected).length > 4096) ||
        labCases.reduce((total, item) => total + encoder.encode(item.input).length + encoder.encode(item.expected).length, 0) > 32768) {
      setStatus('Check case labels and UTF-8 byte limits.'); return;
    }
    void run(async () => {
      const base = { courseId: fields.get('courseId'), title: fields.get('title'), instructions: fields.get('instructions') };
      const action = labCases.length ? 'createCodeLabWithCases' : language === 'text' && !starterCode ? 'createLab' : 'createCodeLab';
      await workflow<string>(action, labCases.length ? { ...base, language, starterCode, cases: labCases } :
        action === 'createLab' ? base : { ...base, language, starterCode });
      setStudioLabs([]);
      setStudioLabAfter(null);
      setStudioLabStarters({});
      setStudioLabCases({});
      setLabCases([]);
      form.reset();
      return 'Lab published for enrolled students.';
    });
  }

  function submitLab(event: FormEvent<HTMLFormElement>, labId: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const content = new FormData(form).get('content');
    const draft = labDrafts[labId];
    if (!draft) { setStatus('Load your draft before submitting.'); return; }
    void run(async () => {
      const receipt = await workflow<string>('submitVersionedLab', { labId, content, version: draft.version });
      setLabSubmissions(current => ({ ...current, [labId]: { submissionId: receipt, content: String(content), submittedAt: null } }));
      setLabDrafts(current => { const next = { ...current }; delete next[labId]; return next; });
      setLabs(current => current.map(lab => lab.labId === labId ? { ...lab, submitted: true } : lab));
      form.reset();
      return 'Lab submitted. Receipt ' + receipt;
    });
  }

  function reviewLab(event: FormEvent<HTMLFormElement>, item: Review) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const feedback = String(fields.get('feedback') ?? '');
    void run(async () => {
      let score:number,rubricScores:RubricScore[]=[];
      const rubric=item.rubric??[];
      if(rubric.length){
        const inputs=rubric.map(criterion=>({criterionId:criterion.id,score:Number(fields.get(`rubric-${criterion.id}`))}));
        const result=await workflow<{score:number;rubricScores:RubricScore[]}>('reviewLabWithRubric',{submissionId:item.submissionId,rubricScores:inputs,feedback});
        score=result.score;rubricScores=result.rubricScores;
      }else{
        score=Number(fields.get('score'));
        await workflow<string>('reviewLab',{submissionId:item.submissionId,score,feedback});
      }
      setReviewDrafts(current => ({ ...current, [item.submissionId]: false }));
      setReviews(current => current.map(review => review.submissionId === item.submissionId ? { ...review, score, feedback, rubricScores } : review));
      return 'Review saved. Release it when ready.';
    });
  }

  function proposeCorrection(event: FormEvent<HTMLFormElement>, submissionId: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const correctionId = correctionRequests[submissionId] ?? crypto.randomUUID();
    setCorrectionRequests(current => ({ ...current, [submissionId]: correctionId }));
    void run(async () => {
      await workflow<string>('proposeCorrection', {
        submissionId, correctionId, score: Number(fields.get('score')),
        feedback: String(fields.get('feedback') ?? ''), reason: String(fields.get('reason') ?? ''),
      });
      const page = await workflow<CorrectionPage>('correctionPage', { submissionId, after: null });
      setCorrections(current => ({ ...current, [submissionId]: page.corrections }));
      setCorrectionAfter(current => ({ ...current, [submissionId]: page.nextAfter }));
      setCorrectionRequests(current => {
        const next = { ...current };
        delete next[submissionId];
        return next;
      });
      setReviewDrafts(current => ({ ...current, [`proposal:${submissionId}`]: false }));
      form.reset();
      return 'Correction proposed for independent approval.';
    });
  }

  function trackReviewForm(key: string, form: HTMLFormElement) {
    const fields = new FormData(form);
    setReviewDrafts(current => ({ ...current, [key]: Array.from(fields.values()).some(value => String(value).length > 0) }));
  }

  function resetDirectory() {
    setCandidates([]);
    setCandidateAfter(null);
  }

  function loadDirectory(after: string | null) {
    const courseId = enrollmentCourse || courses[0]?.courseId;
    if (!courseId || inFlight.current) return;
    const prefix = candidatePrefix.trim().toLowerCase().replaceAll('-', '');
    if (!/^[0-9a-f]{0,32}$/.test(prefix)) { setStatus('Enter a member ID or the beginning of one.'); return; }
    void run(async () => {
      let page: CandidatePage;
      try {
        page = await workflow<CandidatePage>('candidatePage', { courseId, prefix, status: candidateFilter, after });
      } catch (error) {
        // Previously loaded members may no longer be authorized or current.
        resetDirectory();
        throw error;
      }
      setCandidates(current => after ? [...current, ...page.members] : page.members);
      setCandidateAfter(page.nextAfter);
      return page.members.length ? `Loaded ${page.members.length} organisation members.` : after ? 'No more matching members.' : 'No eligible members match these filters.';
    });
  }

  function enroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    void run(async () => {
      const result = await workflow<string>('enroll', { courseId: fields.get('courseId'), studentId: fields.get('studentId') });
      setCandidates(current => candidateFilter === 'available' ? current.filter(candidate => candidate.studentId !== fields.get('studentId'))
        : current.map(candidate => candidate.studentId === fields.get('studentId') ? { ...candidate, status: 'enrolled' } : candidate));
      const student = form.elements.namedItem('studentId');
      if (student instanceof HTMLSelectElement) student.value = '';
      return result === 'already_enrolled' ? 'Student is already enrolled.' : 'Student enrolled.';
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection) return;
    const { quizId, attempt } = selection;
    if (attempt.localDeadline === null || attempt.localDeadline <= Date.now()) { setAttemptNow(Date.now()); setStatus('This quiz attempt has closed or its timing could not be verified.'); return; }
    const optionId = new FormData(event.currentTarget).get('option');
    void run(async () => {
      const { receipt } = await send<{ receipt: string }>('quiz/submissions', { orgId, attemptId: attempt.attemptId, optionId });
      setQuizzes(current => current.map(quiz => quiz.quizId === quizId ? { ...quiz, status: 'submitted', receipt, submittedAt: null } : quiz));
      setSelection(null);
      return 'Answer submitted. Receipt ' + receipt;
    });
  }

  return (
    <section className="mt-7 grid gap-4 border-t border-slate-200 pt-6" aria-label={author ? 'Course studio' : 'Enrolled quizzes'}>
      <h2 className="text-xl font-semibold">{author ? 'Course studio' : view === 'all' ? 'Enrolled quizzes' : view === 'learn' ? 'Learn' : view === 'practice' ? 'Practice' : 'Feedback'}</h2>
      {author ? <>
        <div hidden={view !== 'all' && view !== 'build'} className={view !== 'all' && view !== 'build' ? 'hidden' : 'grid gap-4'}>
        <form method="post" className="grid gap-3" onSubmit={createCourse}>
          <h3 className="text-lg font-semibold">Create course</h3>
          <label>New course title<input name="title" required maxLength={120} /></label>
          <button disabled={busy} type="submit" className="justify-self-start">Create course</button>
        </form>
        </div>
        <button className="secondary justify-self-start" disabled={busy} type="button" onClick={() => void run(async () => {
          const available = await workflow<StudioCoursePage>('studioCoursePage', { after: null });
          setCourses(available.courses);
          setCoursesAfter(available.nextAfter);
          return available.courses.length ? 'Courses loaded.' : 'No courses assigned to you.';
        })}>Load my courses</button>
        {coursesAfter && <button className="secondary justify-self-start" disabled={busy} type="button" onClick={() => void run(async () => {
          const next = await workflow<StudioCoursePage>('studioCoursePage', { after: coursesAfter });
          setCourses(current => [...current, ...next.courses.filter(course => !current.some(item => item.courseId === course.courseId))]);
          setCoursesAfter(next.nextAfter);
          return 'More assigned courses loaded.';
        })}>Load more assigned courses</button>}
        {courses.length === 0 && <p className="text-sm text-slate-600">Load assigned courses to manage people, content and reviews.</p>}
        <div hidden={view !== 'all' && view !== 'people'} className={view !== 'all' && view !== 'people' ? 'hidden' : 'grid gap-4'}>
        {courses.length > 0 && <form method="post" className="grid gap-3" onSubmit={enroll}>
          <h3 className="text-lg font-semibold">Enroll students</h3>
          <label>Course<select name="courseId" required disabled={busy} value={enrollmentCourse || courses[0].courseId} onChange={event => {
            setEnrollmentCourse(event.target.value);
            resetDirectory();
          }}>
            {courses.map(course => <option key={course.courseId} value={course.courseId}>{course.title}</option>)}
          </select></label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label>Member ID or prefix<input type="search" maxLength={36} value={candidatePrefix} disabled={busy}
              onChange={event => { setCandidatePrefix(event.target.value); resetDirectory(); }} onKeyDown={event => {
                if (event.key === 'Enter') { event.preventDefault(); loadDirectory(null); }
              }} /></label>
            <label>Enrollment status<select value={candidateFilter} disabled={busy} onChange={event => {
              setCandidateFilter(event.target.value as CandidateFilter); resetDirectory();
            }}><option value="all">All statuses</option><option value="available">Available</option><option value="enrolled">Enrolled</option><option value="inactive">Inactive</option></select></label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="secondary" disabled={busy} type="button" onClick={() => loadDirectory(null)}>Load eligible members</button>
            {candidateAfter && <button className="secondary" disabled={busy} type="button" onClick={() => loadDirectory(candidateAfter)}>Load more members</button>}
          </div>
          {candidates.length > 0 && <>
            <label>Student<select name="studentId" required defaultValue="" disabled={busy}>
              <option value="" disabled>Choose an available student</option>
              {candidates.map(candidate => <option key={candidate.studentId} value={candidate.studentId} disabled={candidate.status !== 'available'}>
                {candidate.studentId} ({candidate.status})
              </option>)}
            </select></label>
            <button disabled={busy || !candidates.some(candidate => candidate.status === 'available')} type="submit" className="justify-self-start">Enroll student</button>
          </>}
        </form>}
        </div>
        <div hidden={view !== 'all' && view !== 'build'} className={view !== 'all' && view !== 'build' ? 'hidden' : 'grid gap-4'}>
        {courses.length > 0 && <form method="post" className="grid gap-3" onSubmit={createQuiz}>
          <h3 className="text-lg font-semibold">Publish quiz</h3>
          <label>Course<select name="courseId" required>
            {courses.map(course => <option key={course.courseId} value={course.courseId}>{course.title}</option>)}
          </select></label>
          <label>Quiz title<input name="title" required maxLength={120} /></label>
          <label>Question<input name="prompt" required maxLength={500} /></label>
          <QuizOptionFields count={quizOptionCount} setCount={setQuizOptionCount} correct={quizCorrect} setCorrect={setQuizCorrect} busy={busy} />
          <button disabled={busy} type="submit" className="justify-self-start">Publish quiz</button>
        </form>}
        {courses.length > 0 && <form className="grid gap-3" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          void run(async () => {
            await workflow<string>('createLesson', { courseId: fields.get('courseId'), title: fields.get('title'), content: fields.get('content') });
            setStudioLessons([]);
            setStudioLessonsAfter(null);
            form.reset();
            return 'Lesson published.';
          });
        }}>
          <h3 className="text-lg font-semibold">Publish lesson</h3>
          <label>Course<select name="courseId" required>{courses.map(course => <option key={course.courseId} value={course.courseId}>{course.title}</option>)}</select></label>
          <label>Lesson title<input name="title" required maxLength={120} /></label>
          <label>Lesson content<textarea className="rounded-md border border-slate-400 p-2" name="content" required maxLength={4000} /></label>
          <button disabled={busy || revisionDirty} type="submit" className="justify-self-start">Publish lesson</button>
        </form>}
        {courses.length > 0 && <form className="grid gap-3" onSubmit={event => {
          event.preventDefault();
          const courseId = new FormData(event.currentTarget).get('courseId');
          void run(async () => {
            const page = await workflow<StudioLessonPage>('studioLessonPage', { courseId, after: null });
            setEditingLesson(null);
            setStudioLessons(page.lessons);
            setStudioLessonsAfter(page.nextAfter);
            setLessonOrderCourse(String(courseId));
            return page.lessons.length ? 'Published lessons loaded.' : 'No lessons found for this course.';
          });
        }}>
          <h3 className="text-lg font-semibold">Published lessons</h3>
          <label>Course<select name="courseId" required disabled={busy || revisionDirty} onChange={() => { setEditingLesson(null); setStudioLessons([]); setStudioLessonsAfter(null); setLessonOrderCourse(null); }}>
            {courses.map(course => <option key={course.courseId} value={course.courseId}>{course.title}</option>)}
          </select></label>
          <button disabled={busy || revisionDirty} type="submit" className="secondary justify-self-start">Load published lessons</button>
        </form>}
        {studioLessons.map((lesson, index) => <section key={lesson.lessonId} className="grid gap-2 border-t border-slate-200 pt-4">
          <h4 className="font-semibold">{lesson.title}{lessonRevisionsEnabled && ' (original version)'}</h4>
          <div className="flex flex-wrap gap-2" role="group" aria-label={`Outline position ${index + 1}`}>
            {([-1, 1] as const).map(offset => {
              const neighbor = studioLessons[index + offset];
              const direction = offset === -1 ? 'up' : 'down';
              return <button key={offset} type="button" className="secondary" aria-label={`Move ${direction} for ${lesson.title}`}
                disabled={!neighbor || !lessonOrderCourse || busy || revisionDirty} onClick={() => {
                  if (!neighbor || !lessonOrderCourse) return;
                  void run(async () => {
                    try {
                      const page = await workflow<StudioLessonPage>('swapCourseLessonPair', {
                        courseId: lessonOrderCourse,
                        earlierLessonId: offset === -1 ? neighbor.lessonId : lesson.lessonId,
                        laterLessonId: offset === -1 ? lesson.lessonId : neighbor.lessonId,
                      });
                      setStudioLessons(page.lessons);
                      setStudioLessonsAfter(page.nextAfter);
                      return 'Student lesson order updated. The list returned to its first page.';
                    } catch (error) {
                      setLessonOrderCourse(null);
                      throw error;
                    }
                  });
                }}>Move {direction}</button>;
            })}
          </div>
          <p className="whitespace-pre-wrap break-words">{lesson.content}</p>
          {lessonRevisionsEnabled && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => {
            if (revisionDirty && !window.confirm('Discard unsaved revision changes and switch lessons?')) return;
            setEditingLesson(current => current === lesson.lessonId ? null : lesson.lessonId);
          }}>{editingLesson === lesson.lessonId ? 'Close revision editor' : 'Edit new version'}</button>}
          {lessonRevisionsEnabled && editingLesson === lesson.lessonId && <LessonRevisionEditor orgId={orgId} lessonId={lesson.lessonId} onUnsavedChange={setRevisionDirty} />}
        </section>)}
        {studioLessonsAfter && <button type="button" className="secondary justify-self-start" disabled={busy || revisionDirty || !lessonOrderCourse} onClick={() => void run(async () => {
          if (!lessonOrderCourse || !studioLessonsAfter) return 'Load a course lesson list first.';
          const page = await workflow<StudioLessonPage>('studioLessonPage', { courseId: lessonOrderCourse, after: studioLessonsAfter });
          setStudioLessons(items => [...items, ...page.lessons]);
          setStudioLessonsAfter(page.nextAfter);
          return 'More published lessons loaded.';
        })}>Load more lessons</button>}
        {courses.length > 0 && <form className="grid gap-3" onSubmit={event => {
          event.preventDefault();
          const courseId = new FormData(event.currentTarget).get('courseId');
          if (quizRevisionDirty || labRevisionDirty) return;
          setEditingQuiz(null);
          setEditingLab(null);
          setStudioAssessmentCourse(String(courseId));
          setStudioQuizzes([]);
          setStudioLabs([]);
          setStudioQuizAfter(null);
          setStudioLabAfter(null);
          void run(async () => {
            const [quizzes, labs] = await Promise.all([
              workflow<StudioQuizPage>('studioQuizCatalogPage', { courseId, after: null }),
              workflow<StudioLabPage>('studioLabCatalogPage', { courseId, after: null }),
            ]);
            setStudioQuizzes(quizzes.quizzes);
            setStudioLabs(labs.labs);
            setStudioQuizAfter(quizzes.nextAfter);
            setStudioLabAfter(labs.nextAfter);
            return quizzes.quizzes.length || labs.labs.length ? 'Assessments loaded.' : 'No assessments found for this course.';
          });
        }}>
          <h3 className="text-lg font-semibold">Course assessments</h3>
          <label>Course<select name="courseId" required disabled={busy || quizRevisionDirty || labRevisionDirty} onChange={event => { setStudioAssessmentCourse(event.target.value); setStudioQuizzes([]); setStudioLabs([]); setStudioQuizAfter(null); setStudioLabAfter(null); setEditingQuiz(null); setEditingLab(null); }}>
            {courses.map(course => <option key={course.courseId} value={course.courseId}>{course.title}</option>)}
          </select></label>
          <button disabled={busy || quizRevisionDirty || labRevisionDirty} type="submit" className="secondary justify-self-start">Load quizzes and labs</button>
        </form>}
        {courses.length > 0 && <CompletionPolicyEditor orgId={orgId} courses={courses} onUnsavedChange={setCompletionDirty} />}
        {courses.length > 0 && <EnrollmentCompletionAssignment orgId={orgId} courses={courses} onUnsavedChange={setCompletionAssignmentDirty} />}
        {studioQuizzes.map(quiz => <section key={quiz.quizId} className="grid gap-2 border-t border-line pt-3">
          <h4 className="break-words font-semibold">Quiz: {quiz.title}</h4><p>Edition {quiz.edition ?? 1} · {quiz.published ? 'published' : 'unpublished'}</p>
          <button type="button" className="secondary justify-self-start" disabled={busy} aria-label={`Edit quiz editions ${quiz.title} ${quiz.quizId}`} onClick={() => {
            if (quizRevisionDirty && !window.confirm('Discard unsaved quiz revision inputs and close or switch editors?')) return;
            const root = quiz.rootQuizId ?? quiz.quizId;
            setEditingQuiz(current => current === root ? null : root);
          }}>Edit quiz editions</button>
        </section>)}
        {studioQuizAfter && <button type="button" className="secondary justify-self-start" disabled={busy || quizRevisionDirty || !studioAssessmentCourse} onClick={() => void run(async () => {
          if (!studioAssessmentCourse || !studioQuizAfter) return 'Select a course and load its quizzes first.';
          const page = await workflow<StudioQuizPage>('studioQuizCatalogPage', { courseId: studioAssessmentCourse, after: studioQuizAfter });
          setStudioQuizzes(current => [...current, ...page.quizzes]);
          setStudioQuizAfter(page.nextAfter);
          return `Loaded ${page.quizzes.length} more quizzes.`;
        })}>Load more quizzes</button>}
        {studioQuizzes.length > 0 && <p role="status" className="text-sm text-muted">{studioQuizzes.length} quizzes loaded · 25 per page.</p>}
        {editingQuiz && <QuizRevisionEditor key={editingQuiz} orgId={orgId} quizId={editingQuiz} onUnsavedChange={setQuizRevisionDirty} />}
        {studioLabs.map(lab => <section key={lab.labId} className="grid gap-2 border-t border-slate-200 pt-4">
          <h4 className="font-semibold">Lab: {lab.title}</h4>
          <p className="text-sm">Edition {lab.edition ?? 1}</p>
          <p className="whitespace-pre-wrap break-words">{lab.instructions}</p>
          <button type="button" className="secondary justify-self-start" disabled={busy} aria-label={`Edit lab editions ${lab.title} ${lab.labId}`} onClick={()=>{
            if (labRevisionDirty && !window.confirm('Discard unsaved lab revision inputs and close or switch editors?')) return;
            const root=lab.rootLabId??lab.labId;setEditingLab(current=>current===root?null:root);
          }}>Edit lab editions</button>
          <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void run(async () => {
            const starter = await workflow<LabStarter | null>('studioLabStarter', { labId: lab.labId });
            if (!starter) return 'Starter configuration is unavailable for this assignment.';
            setStudioLabStarters(existing => ({ ...existing, [lab.labId]: starter }));
            return 'Starter configuration loaded.';
          })}>Load lab starter</button>
          {studioLabStarters[lab.labId] && <div><p>Starter language: {studioLabStarters[lab.labId].language}</p><pre className="whitespace-pre-wrap break-words">{studioLabStarters[lab.labId].starterCode || 'No starter code.'}</pre></div>}
          <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void run(async () => {
            const cases = await workflow<PublishedLabCase[] | null>('studioLabCases', { labId: lab.labId });
            if (!cases) return 'Test cases are unavailable for this assignment.';
            setStudioLabCases(existing => ({ ...existing, [lab.labId]: cases }));
            return 'Published test cases loaded.';
          })}>Load lab test cases</button>
          {studioLabCases[lab.labId] && <section aria-label="Published lab test cases" className="grid gap-2">
            {studioLabCases[lab.labId].length ? studioLabCases[lab.labId].map(item => <details key={item.position} className="rounded-md border border-line p-3">
              <summary>{item.label} · {item.visibility}</summary><p className="mt-2 text-sm">Input</p><pre className="whitespace-pre-wrap break-words">{item.input}</pre><p className="mt-2 text-sm">Expected output</p><pre className="whitespace-pre-wrap break-words">{item.expected}</pre>
            </details>) : <p>No test cases were published for this lab.</p>}
          </section>}
        </section>)}
        {studioLabAfter && <button type="button" className="secondary justify-self-start" disabled={busy || labRevisionDirty || !studioAssessmentCourse} onClick={() => void run(async () => {
          if (!studioAssessmentCourse || !studioLabAfter) return 'Select a course and load its labs first.';
          const page = await workflow<StudioLabPage>('studioLabCatalogPage', { courseId: studioAssessmentCourse, after: studioLabAfter });
          setStudioLabs(current => [...current, ...page.labs]);
          setStudioLabAfter(page.nextAfter);
          return `Loaded ${page.labs.length} more labs.`;
        })}>Load more labs</button>}
        {studioLabs.length > 0 && <p role="status" className="text-sm text-muted">{studioLabs.length} labs loaded · 25 per page.</p>}
        {editingLab && <LabRevisionEditor key={editingLab} orgId={orgId} labId={editingLab} onUnsavedChange={setLabRevisionDirty} />}
        {courses.length > 0 && <form method="post" className="grid gap-3" onSubmit={createLab}>
          <h3 className="text-lg font-semibold">Publish text lab</h3>
          <label>Course<select name="courseId" required>
            {courses.map(course => <option key={course.courseId} value={course.courseId}>{course.title}</option>)}
          </select></label>
          <label>Lab title<input name="title" required maxLength={120} /></label>
          <label>Instructions<textarea className="rounded-md border border-slate-400 p-2" name="instructions" required maxLength={2000} /></label>
          <label>Starter language<select name="language" defaultValue="text"><option value="text">Plain text</option><option value="javascript">JavaScript</option><option value="python">Python</option><option value="sql">SQL</option></select></label>
          <label>Starter code (optional)<textarea className="rounded-md border border-slate-400 p-2" name="starterCode" maxLength={65536} /></label>
          <p className="text-sm">Starter code is published with the lab. It is not executed; maximum 65,536 UTF-8 bytes.</p>
          <div className="grid gap-3">
            <h4 className="font-semibold">Test cases (optional)</h4>
            <p className="text-sm">Sample cases are visible to enrolled students; private cases are visible only to assigned staff. Cases are stored as data and are not run. Up to 20 cases; each input and expected output is at most 4,096 UTF-8 bytes, with 32,768 bytes combined.</p>
            {labCases.map((item, index) => <fieldset key={index} className="grid gap-2 rounded-md border border-line p-3" disabled={busy}>
              <legend>Test case {index + 1}</legend>
              <label>Case label<input required maxLength={120} value={item.label} onChange={event => setLabCases(current => current.map((value, i) => i === index ? { ...value, label: event.target.value } : value))} /></label>
              <label>Case input<textarea className="rounded-md border border-line p-2" maxLength={4096} value={item.input} onChange={event => setLabCases(current => current.map((value, i) => i === index ? { ...value, input: event.target.value } : value))} /></label>
              <label>Expected output<textarea className="rounded-md border border-line p-2" maxLength={4096} value={item.expected} onChange={event => setLabCases(current => current.map((value, i) => i === index ? { ...value, expected: event.target.value } : value))} /></label>
              <label>Case visibility<select value={item.visibility} onChange={event => setLabCases(current => current.map((value, i) => i === index ? { ...value, visibility: event.target.value as LabCase['visibility'] } : value))}><option value="sample">Sample — visible to students</option><option value="private">Private — staff only</option></select></label>
              <button type="button" className="secondary justify-self-start" onClick={() => setLabCases(current => current.filter((_, i) => i !== index))}>Remove case {index + 1}</button>
            </fieldset>)}
            <button type="button" className="secondary justify-self-start" disabled={busy || labCases.length >= 20} onClick={() => setLabCases(current => [...current, { label: '', input: '', expected: '', visibility: 'sample' }])}>Add test case</button>
          </div>
          <button disabled={busy} type="submit" className="justify-self-start">Publish text lab</button>
        </form>}
        </div>
        <div hidden={view !== 'all' && view !== 'review'} className={view !== 'all' && view !== 'review' ? 'hidden' : 'grid gap-4'}>
        {courses.length > 0 && <QuizGradeReview orgId={orgId} courses={courses} onUnsavedChange={setQuizReleasePending} />}
        {courses.length > 0 && <form className="grid gap-3" onSubmit={event => {
          event.preventDefault();
          if (hasUnsavedReview && !window.confirm('Reloading submissions discards unsaved review inputs. Continue?')) return;
          const courseId = String(new FormData(event.currentTarget).get('courseId'));
          const scope = { status: reviewQueueStatus, query: reviewQueueQuery.trim() };
          void run(async () => {
            try {
              const page = await workflow<ReviewPage>('reviewSearchPageV2', { courseId, after: null, ...scope });
              setReviews(page.submissions);
              if (scope.status !== reviewAppliedSearch.status || scope.query !== reviewAppliedSearch.query) {
                setReviewFilter('all'); setReviewSearch('');
              }
              setReviewAppliedSearch(scope);
              setReviewCourse(courseId);
              setReviewAfter(page.nextAfter);
              setCorrections({});
              setCorrectionAfter({});
              setReviewDrafts({});
              setCorrectionRequests({});
              setRejectionRequests({});
              return page.submissions.length ? 'Submissions loaded.' : 'No submissions match this queue search.';
            } catch (error) {
              setReviews([]);
              setReviewCourse(null);
              setReviewAfter(null);
              setCorrections({});
              setCorrectionAfter({});
              setReviewDrafts({});
              setCorrectionRequests({});
              setRejectionRequests({});
              throw error;
            }
          });
        }}>
          <h3 className="text-lg font-semibold">Lab reviews</h3>
          <label>Course<select name="courseId" required disabled={busy || hasUnsavedReview} onChange={() => { setReviews([]); setReviewCourse(null); setReviewAfter(null); setCorrections({}); setCorrectionAfter({}); setReviewDrafts({}); }}>
            {courses.map(course => <option key={course.courseId} value={course.courseId}>{course.title}</option>)}
          </select></label>
          <label>Search status<select aria-label="Search status" value={reviewQueueStatus} disabled={busy} onChange={event => setReviewQueueStatus(event.target.value)}>
            <option value="all">All submissions</option><option value="needs_review">Needs review</option><option value="awaiting_release">Awaiting release</option><option value="released">Released</option>
          </select></label>
          <label>Search all lab titles or student IDs<input type="search" maxLength={120} value={reviewQueueQuery} disabled={busy} onChange={event => setReviewQueueQuery(event.target.value)} /></label>
          <p className="text-sm text-muted">Search the whole course queue. Press Load submissions to apply; unsaved review inputs require confirmation before replacing results.</p>
          <button disabled={busy} type="submit" className="secondary justify-self-start">Load submissions</button>
        </form>}
        {reviews.length > 0 && <div className="grid gap-2 sm:grid-cols-2">
          <p className="text-sm text-muted sm:col-span-2">Filter loaded results below. Applied queue search: {reviewAppliedSearch.status.replaceAll('_', ' ')}{reviewAppliedSearch.query ? ` · ${reviewAppliedSearch.query}` : ' · all lab titles and students'}.</p>
          <label>Review status<select value={reviewFilter} onChange={event => setReviewFilter(event.target.value as typeof reviewFilter)}>
            <option value="all">All submissions</option><option value="needs_review">Needs review</option><option value="awaiting_release">Awaiting release</option><option value="released">Released</option>
          </select></label>
          <label>Search lab or student ID<input type="search" maxLength={120} value={reviewSearch} onChange={event => setReviewSearch(event.target.value)} /></label>
          <p role="status" className="text-sm text-muted sm:col-span-2">Showing {reviews.filter(item => {
            const status = item.score === null ? 'needs_review' : item.released ? 'released' : 'awaiting_release';
            return (reviewFilter === 'all' || reviewFilter === status) && `${item.labTitle} ${item.studentId}`.toLowerCase().includes(reviewSearch.trim().toLowerCase());
          }).length} of {reviews.length} loaded submissions. Search and filters apply to loaded submissions. Load more to see later submissions in chronological order.</p>
        </div>}
        {reviewAfter && reviewCourse && <button type="button" disabled={busy} className="secondary justify-self-start" onClick={() => void run(async () => {
          // No cursor advance on failure; preserve typed reviews for an explicit retry.
          try {
            const page = await workflow<ReviewPage>('reviewSearchPageV2', { courseId: reviewCourse, after: reviewAfter, ...reviewAppliedSearch });
            setReviews(current => [...current, ...page.submissions.filter(item => !current.some(existing => existing.submissionId === item.submissionId))]);
            setReviewAfter(page.nextAfter);
            return 'More submissions loaded.';
          } catch (error) {
            if (error instanceof WorkflowHttpError && (error.status === 401 || error.status === 403)) {
              setReviews([]); setReviewCourse(null); setReviewAfter(null); setCorrections({}); setCorrectionAfter({});
              setReviewDrafts({}); setCorrectionRequests({}); setRejectionRequests({});
            }
            throw error;
          }
        })}>Load more submissions</button>}
        {reviews.map(item => {
          const reviewStatus = item.score === null ? 'needs_review' : item.released ? 'released' : 'awaiting_release';
          const visible = (reviewFilter === 'all' || reviewFilter === reviewStatus) && `${item.labTitle} ${item.studentId}`.toLowerCase().includes(reviewSearch.trim().toLowerCase());
          return <section key={item.submissionId} hidden={!visible} className={visible ? 'grid gap-2 border-t border-slate-200 pt-4' : 'hidden'}>
          <h4 className="font-semibold">{item.labTitle}</h4>
          <p className="text-sm">Edition {item.edition ?? 1}</p>
          <p className="text-sm text-slate-600">Student {item.studentId}</p>
          <p className="text-sm">{reviewStatus === 'needs_review' ? 'Needs review' : reviewStatus === 'awaiting_release' ? 'Awaiting release' : 'Released'}</p>
          <pre className="whitespace-pre-wrap break-words rounded bg-slate-100 p-3">{item.content}</pre>
          {item.score === null ? <form className="grid gap-2" onSubmit={event => reviewLab(event, item)} onChange={event => trackReviewForm(item.submissionId, event.currentTarget)}>
            {item.rubric?.length ? <fieldset className="grid gap-2 rounded border border-slate-300 p-3"><legend>Rubric score · 100 points</legend>
              {item.rubric.map(criterion=><label key={criterion.id}>{criterion.label} (0–{criterion.maxPoints})<input type="number" name={`rubric-${criterion.id}`} min={0} max={criterion.maxPoints} step={1} required/><span className="block text-xs text-slate-600">{criterion.description}</span></label>)}
              <p className="text-sm text-slate-600">The saved grade is the sum of criterion points.</p>
            </fieldset> : <label>Score out of 100<input type="number" name="score" min={0} max={100} step={1} required /></label>}
            <label>Feedback<textarea className="rounded-md border border-slate-400 p-2" name="feedback" maxLength={2000} /></label>
            <button disabled={busy} type="submit" className="justify-self-start">Save review</button>
          </form> : <>
            <p>Score {item.score}/100</p>{(item.rubricScores??[]).map(criterion=><p key={criterion.id} className="text-sm">{criterion.label}: {criterion.score}/{criterion.maxPoints}</p>)}<p className="whitespace-pre-wrap">{item.feedback}</p>
            <button className="justify-self-start" disabled={busy || item.released} type="button" onClick={() => void run(async () => {
              await workflow<string>('releaseLab', { submissionId: item.submissionId });
              setReviews(current => current.map(review => review.submissionId === item.submissionId ? { ...review, released: true } : review));
              return 'Grade released.';
            })}>{item.released ? 'Released' : 'Release grade'}</button>
            {item.released && <>
              <button className="secondary justify-self-start" disabled={busy} type="button" onClick={() => {
                if (Object.entries(reviewDrafts).some(([key, dirty]) => dirty && key.startsWith(`rejection:${item.submissionId}:`)) &&
                    !window.confirm('Reloading corrections discards unsaved rejection reasons. Continue?')) return;
                void run(async () => {
                let page: CorrectionPage;
                try { page = await workflow<CorrectionPage>('correctionPage', { submissionId: item.submissionId, after: null }); }
                catch (error) {
                  if (error instanceof WorkflowHttpError && [401,403].includes(error.status)) {
                    setCorrections(current => ({ ...current, [item.submissionId]: [] }));
                    setCorrectionAfter(current => ({ ...current, [item.submissionId]: null }));
                  }
                  throw error;
                }
                setCorrections(current => ({ ...current, [item.submissionId]: page.corrections }));
                setCorrectionAfter(current => ({ ...current, [item.submissionId]: page.nextAfter }));
                setReviewDrafts(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(`rejection:${item.submissionId}:`))));
                setRejectionRequests(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(`${item.submissionId}:`))));
                return page.corrections.length ? 'Corrections loaded.' : 'No corrections proposed.';
              });
              }}>Load corrections</button>
              {correctionAfter[item.submissionId] && <button className="secondary justify-self-start" type="button" disabled={busy} onClick={() => loadCorrections(item.submissionId, correctionAfter[item.submissionId], true)}>Load more corrections</button>}
              {(corrections[item.submissionId] ?? []).map(correction => <div key={correction.correctionId} className="grid gap-1 rounded border border-slate-200 p-3">
                <p>Proposed score {correction.score}/100</p>
                <p className="whitespace-pre-wrap">{correction.feedback}</p>
                <p className="whitespace-pre-wrap">Reason: {correction.reason}</p>
                <p className="text-sm text-slate-600">Proposed by {correction.proposedBy}</p>
                <button type="button" className="justify-self-start" disabled={busy || !!correction.approvedAt || !!correction.rejectedAt || !!reviewDrafts[`rejection:${item.submissionId}:${correction.correctionId}`]} onClick={() => void run(async () => {
                  await workflow<string>('approveCorrection', { submissionId: item.submissionId, correctionId: correction.correctionId });
                  setCorrections(current => ({ ...current, [item.submissionId]: (current[item.submissionId] ?? []).map(value => value.correctionId === correction.correctionId ? { ...value, approvedAt: new Date().toISOString() } : value) }));
                  return 'Correction approved and released.';
                })}>{correction.approvedAt ? 'Approved' : correction.rejectedAt ? 'Rejected' : 'Approve correction'}</button>
                {correction.rejectedAt ? <p className="whitespace-pre-wrap">Rejection reason: {correction.rejectionReason}</p> :
                  !correction.approvedAt && <form className="grid gap-2" onChange={event => trackReviewForm(`rejection:${item.submissionId}:${correction.correctionId}`, event.currentTarget)} onSubmit={event => {
                    event.preventDefault();
                    if (inFlight.current) return;
                    const requestKey = `${item.submissionId}:${correction.correctionId}`;
                    const reason = rejectionRequests[requestKey] ?? String(new FormData(event.currentTarget).get('reason') ?? '');
                    setRejectionRequests(current => ({ ...current, [requestKey]: reason }));
                    void run(async () => {
                      await workflow<string>('rejectCorrection', { submissionId: item.submissionId, correctionId: correction.correctionId, reason });
                      setCorrections(current => ({ ...current, [item.submissionId]: (current[item.submissionId] ?? []).map(value => value.correctionId === correction.correctionId ? { ...value, rejectedAt: new Date().toISOString(), rejectionReason: reason } : value) }));
                      setReviewDrafts(current => ({ ...current, [`rejection:${item.submissionId}:${correction.correctionId}`]: false }));
                      setRejectionRequests(current => { const next = { ...current }; delete next[requestKey]; return next; });
                      return 'Correction rejected.';
                    });
                  }}>
                    <label>Reason for rejection<textarea className="rounded-md border border-slate-400 p-2" name="reason" maxLength={500} required readOnly={!!rejectionRequests[`${item.submissionId}:${correction.correctionId}`]} /></label>
                    <button className="secondary justify-self-start" disabled={busy} type="submit">{rejectionRequests[`${item.submissionId}:${correction.correctionId}`] ? 'Retry same rejection' : 'Reject correction'}</button>
                    {rejectionRequests[`${item.submissionId}:${correction.correctionId}`] && <p className="text-sm">The rejection needs confirmation. Retry the same request or reload corrections to inspect it.</p>}
                  </form>}
              </div>)}
              <form className="grid gap-2" onSubmit={event => proposeCorrection(event, item.submissionId)} onChange={event => trackReviewForm(`proposal:${item.submissionId}`, event.currentTarget)}>
                <label>Corrected score<input type="number" name="score" min={0} max={100} step={1} required readOnly={!!correctionRequests[item.submissionId]} /></label>
                <label>Corrected feedback<textarea className="rounded-md border border-slate-400 p-2" name="feedback" maxLength={2000} readOnly={!!correctionRequests[item.submissionId]} /></label>
                <label>Reason for correction<textarea className="rounded-md border border-slate-400 p-2" name="reason" maxLength={500} required readOnly={!!correctionRequests[item.submissionId]} /></label>
                <button disabled={busy} type="submit" className="justify-self-start">{correctionRequests[item.submissionId] ? 'Retry same correction' : 'Propose correction'}</button>
                {correctionRequests[item.submissionId] && <p className="text-sm">The correction needs confirmation. Retry the same request or reload submissions to inspect it.</p>}
              </form>
            </>}
          </>}
        </section>})}
        </div>
      </> : <>
        <div hidden={view !== 'all' && view !== 'learn'} className={view !== 'all' && view !== 'learn' ? 'hidden' : 'grid gap-4'}>
        <button className="secondary justify-self-start" disabled={busy} type="button" onClick={loadCourseProgress}>Load course progress</button>
        {progress.length > 0 && <section aria-label="Course progress" className="grid gap-2">
          <h3 className="font-semibold">Course progress</h3>
          {progress.map(course => <div key={course.courseId} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2">
            <p>{course.courseTitle ?? 'Untitled course'}: {course.completedCount} of {course.lessonCount} lessons marked complete</p>
            <button className="secondary" type="button" disabled={busy} onClick={() => loadCourseLessons(course.courseId)}>Load lessons</button>
          </div>)}
        </section>}
        {lessonRevisionsEnabled && progressAfter && <button className="secondary justify-self-start" disabled={busy} type="button" onClick={loadMoreCourseProgress}>Load more courses</button>}
        {progress.length > 0 && <p role="status" className="text-xs text-muted">{lessonRevisionsEnabled ? `${progress.length} courses loaded · 25 per page.` : 'The legacy course progress view shows at most 100 courses.'}</p>}
        {lessonsCourseId && <section aria-label="My lessons" className="grid gap-3 border-t border-slate-200 pt-4">
          <h3 className="font-semibold">Lessons in {progress.find(course => course.courseId === lessonsCourseId)?.courseTitle ?? 'selected course'}</h3>
          {lessons.length ? lessons.map(lesson => <article key={lesson.lessonId} className="grid gap-2 border-t border-slate-200 pt-4">
            <h4 className="font-semibold">{lesson.title}</h4>
            {lessonRevisionsEnabled && <p className="text-sm text-slate-600">Published version {lesson.version}</p>}
            <p className="whitespace-pre-wrap break-words">{lesson.content}</p>
            <button className="justify-self-start" disabled={busy || lesson.completed} type="button" onClick={() => void run(async () => {
              await workflow<string>(lessonRevisionsEnabled ? 'completeLessonRevision' : 'completeLesson', lessonRevisionsEnabled ? { lessonId: lesson.lessonId, version: lesson.version } : { lessonId: lesson.lessonId });
              setLessons(current => current.map(item => item.lessonId === lesson.lessonId ? { ...item, completed: true } : item));
              if (lessonsCourseId) setProgress(current => current.map(course => course.courseId === lessonsCourseId ? { ...course, completedCount: Math.min(course.lessonCount, course.completedCount + 1) } : course));
              return 'Lesson marked complete.';
            })}>{lesson.completed ? 'Completed' : 'Mark complete'}</button>
          </article>) : <p className="text-sm text-muted">No lessons are available in this course.</p>}
          {lessonRevisionsEnabled && lessonsAfter && <button className="secondary justify-self-start" disabled={busy} type="button" onClick={loadMoreCourseLessons}>Load more lessons</button>}
          <p role="status" className="text-xs text-muted">{lessonRevisionsEnabled ? `${lessons.length} lessons loaded · 25 per page.` : 'The legacy lesson view shows at most 100 lessons.'}</p>
        </section>}
        </div>
        <div hidden={view !== 'all' && view !== 'practice'} className={view !== 'all' && view !== 'practice' ? 'hidden' : 'grid gap-4'}>
        <button className="secondary justify-self-start" disabled={busy} type="button" onClick={() => {
          setQuizzes([]); setQuizzesAfter(null); setSelection(null);
          void run(async () => {
            const available = await workflow<StudentQuizPage>('studentQuizPage', { after: null });
            const receivedAt = Date.now();
            setAttemptNow(receivedAt);
            setQuizzes(available.quizzes.map(item => ({ ...item, localDeadline: localQuizDeadline(item.deadline, item.serverTime, receivedAt) })));
            setQuizzesAfter(available.nextAfter);
            return available.quizzes.length ? 'Quizzes loaded.' : 'No published quizzes in your enrolled courses.';
          });
        }}>Load my quizzes</button>
        {quizzesAfter && <button className="secondary justify-self-start" disabled={busy} type="button" onClick={() => void run(async () => {
          const available = await workflow<StudentQuizPage>('studentQuizPage', { after: quizzesAfter });
          const receivedAt = Date.now(); setAttemptNow(receivedAt);
          setQuizzes(current => [...current, ...available.quizzes.filter(item => !current.some(existing => existing.quizId === item.quizId)).map(item => ({ ...item, localDeadline: localQuizDeadline(item.deadline, item.serverTime, receivedAt) }))]);
          setQuizzesAfter(available.nextAfter);
          return 'More quizzes loaded.';
        })}>Load more quizzes</button>}
        <ul className="grid gap-2">
          {quizzes.map(quiz => { const phase = effectiveQuizStatus(quiz.status, quiz.localDeadline, attemptNow); const familyLimited = quiz.maxAttempts !== null && quiz.maxAttempts !== undefined; const exhausted = familyLimited && quiz.attemptsRemaining === 0 && phase === 'not_started'; return <li className="flex flex-wrap items-center justify-between gap-2" key={quiz.quizId}>
            <span>{quiz.title}<small className="block text-muted">Edition {quiz.edition ?? 1} · {familyLimited ? `${quiz.attemptsUsed ?? 0} of ${quiz.maxAttempts} family attempts used` : 'one attempt per edition'}</small>{familyLimited && <small className="block text-slate-600">{exhausted ? 'Family attempt limit reached' : `${quiz.attemptsRemaining ?? quiz.maxAttempts} attempts remaining across editions`}</small>}{quiz.courseTitle && <small className="block text-slate-600">{quiz.courseTitle}</small>}
              <small className="block text-slate-600">{phase === 'not_started' ? 'Not started' : phase === 'in_progress' ? 'In progress' : phase === 'closed' ? 'Closed without submission' : phase === 'submitted' ? 'Submitted' : 'Status unavailable'}{quiz.deadline && phase === 'in_progress' && <> · Closes <time dateTime={quiz.deadline}>{new Date(quiz.deadline).toLocaleString()}</time></>}{quiz.submittedAt && phase === 'submitted' && <> · Submitted <time dateTime={quiz.submittedAt}>{new Date(quiz.submittedAt).toLocaleString()}</time></>}</small>
              {phase === 'submitted' && quiz.receipt && <small className="block break-all text-slate-600">Receipt: {quiz.receipt}</small>}</span>
            <button disabled={busy || phase === 'submitted' || phase === 'closed' || phase === 'unknown' || exhausted} type="button" onClick={() => void run(async () => {
              const result = await workflow<Omit<Attempt, 'localDeadline'>>('startQuizV2', { quizId: quiz.quizId });
              const receivedAt = Date.now();
              const attempt = { ...result, localDeadline: localQuizDeadline(result.deadline, result.serverTime, receivedAt) };
              setAttemptNow(receivedAt);
              setQuizzes(current => current.map(item => item.quizId === quiz.quizId ? { ...item,
                status: attempt.submitted ? 'submitted' : 'in_progress', deadline: attempt.deadline,
                serverTime: attempt.serverTime, localDeadline: attempt.localDeadline, receipt: attempt.submitted ? attempt.attemptId : null } : item));
              setSelection({ quizId: quiz.quizId, attempt });
              return '';
            })}>{phase === 'submitted' ? 'Submitted' : phase === 'closed' ? 'Closed' : phase === 'unknown' ? 'Unavailable' : exhausted ? 'Limit reached' : 'Open quiz'}</button>
          </li>; })}
        </ul>
        {quizzes.length > 0 && <p className="text-xs text-muted">{quizzes.length} quizzes loaded · 25 per page. Attempt availability follows each quiz’s policy; the server determines each attempt deadline.</p>}
        {selection && <div className="grid gap-3" key={selection.attempt.attemptId}>
          <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => setSelection(null)}>Close quiz</button>
          {selection.attempt.submitted ? <p role="status">Your answer has already been submitted.</p> :
            selection.attempt.localDeadline === null ? <p role="status">The attempt timing could not be verified. Reload the quiz before submitting.</p> :
            selection.attempt.localDeadline <= attemptNow
              ? <p role="status">This quiz attempt has closed. You can no longer submit an answer.</p> :
          <form method="post" className="grid gap-3" onSubmit={submit}>
          <fieldset className="grid gap-2">
            <legend className="font-semibold">{selection.attempt.prompt}</legend>
            <p className="text-sm text-slate-600">Closes {new Date(selection.attempt.deadline).toLocaleString()}</p>
            {selection.attempt.options.map(option => <label className="flex items-center gap-2" key={option.optionId}>
              <input className="w-auto" type="radio" name="option" value={option.optionId} required />{option.label}
            </label>)}
          </fieldset>
          <button disabled={busy} type="submit" className="justify-self-start">Submit answer</button>
          </form>}
        </div>}
        {!author && <StudentQuizAttemptHistory orgId={orgId} />}
        <h3 className="text-lg font-semibold">Text labs</h3>
        <button className="secondary justify-self-start" disabled={busy} type="button" onClick={() => void run(async () => {
          const available = await workflow<StudentLabPage>('studentLabPage', { after: null });
          setLabs(available.labs); setLabsAfter(available.nextAfter);
          return available.labs.length ? 'Labs loaded.' : 'No labs in your enrolled courses.';
        })}>Load my labs</button>
        {labsAfter && <button className="secondary justify-self-start" disabled={busy} type="button" onClick={() => void run(async () => {
          const available = await workflow<StudentLabPage>('studentLabPage', { after: labsAfter });
          setLabs(current => [...current, ...available.labs.filter(item => !current.some(existing => existing.labId === item.labId))]);
          setLabsAfter(available.nextAfter);
          return 'More labs loaded.';
        })}>Load more labs</button>}
        {labs.length > 0 && <p className="text-xs text-muted">{labs.length} labs loaded · 25 per page.</p>}
        {labs.map(lab => <form key={lab.labId} method="post" className="grid gap-2 border-t border-slate-200 pt-4" onSubmit={event => submitLab(event, lab.labId)}>
          <h4 className="font-semibold">{lab.title}</h4>
          <p className="text-sm text-muted">Edition {lab.edition ?? 1} · one final submission per edition</p>
          <p className="whitespace-pre-wrap">{lab.instructions}</p>
          {labStarters[lab.labId]?.rubric?.length>0&&<section aria-label="Published review rubric" className="grid gap-2 rounded border border-line p-3"><h5 className="font-semibold">Review rubric · 100 points</h5>{labStarters[lab.labId]?.rubric?.map(item=><div key={item.id}><p className="font-semibold">{item.label} · {item.maxPoints} points</p><p className="text-sm text-muted">{item.description}</p></div>)}</section>}
          <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void run(async () => {
            const cases = await workflow<SampleLabCase[] | null>('studentLabSamples', { labId: lab.labId });
            if (!cases) return 'Sample cases are unavailable for the current enrollment.';
            setSampleLabCases(existing => ({ ...existing, [lab.labId]: cases }));
            return 'Sample cases loaded.';
          })}>Load sample test cases</button>
          {sampleLabCases[lab.labId] && <section aria-label="Sample test cases" className="grid gap-2">
            <p className="text-sm">Examples only; cases are not executed.</p>
            {sampleLabCases[lab.labId].length ? sampleLabCases[lab.labId].map((item, index) => <details key={index} className="rounded-md border border-line p-3">
              <summary>{item.label}</summary><p className="mt-2 text-sm">Input</p><pre className="whitespace-pre-wrap break-words">{item.input}</pre><p className="mt-2 text-sm">Expected output</p><pre className="whitespace-pre-wrap break-words">{item.expected}</pre>
            </details>) : <p>No sample cases were published for this lab.</p>}
          </section>}
          {lab.submitted && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void run(async () => {
            const submission = await workflow<LabSubmission | null>('labSubmission', { labId: lab.labId });
            if (!submission) return 'This submission is not available for the current enrollment.';
            setLabSubmissions(current => ({ ...current, [lab.labId]: submission }));
            return 'Your submitted work was loaded.';
          })}>Load my submitted work</button>}
          {labSubmissions[lab.labId] && <p className="text-sm">Receipt: {labSubmissions[lab.labId].submissionId}
            {labSubmissions[lab.labId].submittedAt && <> · Submitted <time dateTime={labSubmissions[lab.labId].submittedAt!}>{new Date(labSubmissions[lab.labId].submittedAt!).toLocaleString()}</time></>}
          </p>}
          {!lab.submitted && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => {
            const current = labDrafts[lab.labId];
            if (current && current.current !== (current.content ?? '') && !window.confirm('Reloading replaces unsaved editor changes. Continue?')) return;
            void run(async () => {
              const draft = await workflow<Omit<LabDraft, 'current'> | null>('labDraft', { labId: lab.labId });
              if (!draft) return 'The draft is unavailable for the current enrollment or the lab was submitted.';
              let starter: LabStarter | null;
              let starterUnavailable = false;
              try { starter = await workflow<LabStarter | null>('studentLabStarter', { labId: lab.labId }); }
              catch (error) {
                if (!(error instanceof Error) || error.message !== 'The development service is temporarily unavailable.') throw error;
                starter = { language: 'text', starterCode: '', rubric: [] };
                starterUnavailable = true;
              }
              if (!draft || !starter) return 'The draft is unavailable for the current enrollment or the lab was submitted.';
              setLabStarters(existing => ({ ...existing, [lab.labId]: starter }));
              setLabDrafts(existing => ({ ...existing, [lab.labId]: { ...draft, current: draft.content ?? '' } }));
              return starterUnavailable ? 'Editor ready, but starter code is temporarily unavailable. Reload to try again.' : draft.content === null ? 'No saved draft; editor ready.' : 'Saved draft loaded.';
            });
          }}>{labDrafts[lab.labId] ? 'Reload saved draft' : 'Open editor / load draft'}</button>}
          {!lab.submitted && labDrafts[lab.labId] && labStarters[lab.labId]?.starterCode && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => {
            const current = labDrafts[lab.labId];
            if (current.current && !window.confirm('Replace the current editor content with the published starter code?')) return;
            setLabDrafts(existing => ({ ...existing, [lab.labId]: { ...existing[lab.labId], current: labStarters[lab.labId].starterCode } }));
          }}>Insert starter code</button>}
          {(lab.submitted || labDrafts[lab.labId]) && <LabCodeEditor key={`${lab.labId}:${labStarters[lab.labId]?.language ?? 'text'}:${lab.submitted ? 'submitted' : 'draft'}`} submitted={lab.submitted} busy={busy} defaultLanguage={labStarters[lab.labId]?.language}
            content={lab.submitted ? (labSubmissions[lab.labId]?.content ?? '') : labDrafts[lab.labId].current}
            onChange={value => setLabDrafts(existing => ({ ...existing, [lab.labId]: { ...existing[lab.labId], current: value } }))}
            onSave={() => void run(async () => {
              const current = labDrafts[lab.labId];
              const saved = await workflow<Omit<LabDraft, 'current'>>('saveLabDraft', { labId: lab.labId, content: current.current, version: current.version });
              setLabDrafts(existing => ({ ...existing, [lab.labId]: { ...saved, current: saved.content ?? '' } }));
              return 'Draft saved.';
            })}
            onDiscard={() => {
              if (!window.confirm('Discard the saved draft and clear this editor?')) return;
              void run(async () => {
                const current = labDrafts[lab.labId];
                const saved = await workflow<Omit<LabDraft, 'current'>>('discardLabDraft', { labId: lab.labId, version: current.version });
                setLabDrafts(existing => ({ ...existing, [lab.labId]: { ...saved, current: '' } }));
                return 'Draft discarded.';
              });
            }} />}
          <button className="justify-self-start" disabled={busy || lab.submitted || !labDrafts[lab.labId]} type="submit">{lab.submitted ? 'Submitted' : 'Submit lab'}</button>
        </form>)}
        </div>
        <div hidden={view !== 'all' && view !== 'feedback'} className={view !== 'all' && view !== 'feedback' ? 'hidden' : 'grid gap-4'}>
        <button className="secondary justify-self-start" disabled={busy} type="button" onClick={() => void run(async () => {
          const released = await workflow<StudentLabGradePage>('studentLabGradePage', { after: null });
          setGrades(released.grades); setGradesAfter(released.nextAfter);
          return released.grades.length ? 'Released grades loaded.' : 'No released lab grades.';
        })}>Load released lab grades</button>
        {grades.map(grade => <section key={grade.labId} className="grid gap-1 border-t border-slate-200 pt-4">
          <p className="font-semibold">{grade.title} — {grade.score}/100</p>
          {grade.courseTitle && <p className="text-sm text-muted">{grade.courseTitle} · edition {grade.edition}</p>}
          {(grade.rubricScores??[]).map(item=><p key={item.id} className="text-sm">{item.label}: {item.score}/{item.maxPoints}</p>)}
          <p className="whitespace-pre-wrap">{grade.feedback}</p>
        </section>)}
        {gradesAfter && <button type="button" className="secondary justify-self-start" disabled={busy} onClick={() => void run(async () => {
          const next = await workflow<StudentLabGradePage>('studentLabGradePage', { after: gradesAfter });
          setGrades(current => [...current, ...next.grades.filter(item => !current.some(existing => existing.labId === item.labId))]);
          setGradesAfter(next.nextAfter);
          return 'More released lab grades loaded.';
        })}>Load more released lab grades</button>}
        {grades.length > 0 && <p className="text-xs text-muted">{grades.length} released grades loaded · 25 per page.</p>}
        {(view === 'all' || view === 'feedback') && <StudentLabSubmissionHistory key={orgId} orgId={orgId} />}
        </div>
      </>}
      <p role="status" className="text-sm text-slate-700">{busy ? 'Working…' : status}</p>
    </section>
  );
}
