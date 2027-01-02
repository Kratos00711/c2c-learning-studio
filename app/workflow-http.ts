const errors: Record<string, string> = {
  session_invalid: 'Check the session title, notes and times. End must follow start, within 24 hours.',
  timetable_changed: 'The cohort or timetable changed. Reload the timetable before continuing.',
  session_conflict: 'The session or request changed. Reload the timetable before making another change.',
  cohort_conflict: 'Cohort changed or this request conflicts with an earlier change. Reload the cohort before trying again.',
  course_staff_conflict: 'The course team changed or this request conflicts with an earlier change. Reload the team before trying again.',
  cohort_invitation_conflict: 'The cohort changed or this learner already has an active invitation. Reload invitations before trying again.',
  cohort_invitation_unavailable: 'This cohort invitation is unavailable. Ask the organisation to send a new link.',
  completion_policy_changed: 'Completion criteria changed. Reload the published criteria before checking or issuing a record.',
  completion_assignment_changed: 'This learner’s completion assignment changed. Reload the assignment before continuing.',
  completion_requirements_unmet: 'The requirements are not currently satisfied. Refresh completion status to see what is missing.',
  quiz_grade_unavailable: 'This quiz has not been submitted or its grade is unavailable. Reload the quiz review queue.',
  completion_policy_conflict: 'Completion criteria or assignment changed, or the request was reused. Reload the current state before trying again.',
  quiz_revision_conflict: 'The quiz draft or publish request changed. Reload the shared quiz draft before editing again.',
  quiz_attempt_policy_conflict: 'The quiz attempt policy changed. Reload it before trying again.',
  quiz_attempt_limit_reached: 'The attempt limit for this quiz family has been reached. Contact your organisation if you need another attempt.',
  lab_revision_conflict: 'The lab draft or publish request changed. Reload the shared lab draft before editing again.',
  unauthorized: 'Sign in again to continue.',
  mfa_required: 'Sign in with your authenticator code.',
  not_permitted: 'You do not have permission for this action.',
  invalid_input: 'Check your fields and use distinct answer options.',
  submission_unavailable: 'This attempt has closed or was already submitted.',
  rate_limited: 'Too many requests. Try again in a minute.',
  enrollment_unavailable: 'This enrollment is inactive and needs an administrator.',
  draft_conflict: 'The draft changed elsewhere or the lab was submitted. Reload the saved draft before trying again.',
  status_conflict: 'This request conflicts with an earlier status change. Refresh the organisation list.',
  eligibility_conflict: 'This request conflicts with an earlier eligibility renewal. Refresh account access before continuing.',
  support_request_conflict: 'This support request changed elsewhere or the request ID was reused. Refresh the queue before starting another response.',
  revision_conflict: 'The lesson or draft changed. Reload it before trying again.',
  lesson_order_conflict: 'The lesson order changed. Load published lessons again before moving anything.',
};
const writePaths = new Set([
  'workflow/manageCohortSession',
  'workflow/manageCohort',
  'workflow/manageCourseStaff',
  'workflow/issueCompletion',
  'workflow/issueCompletionAssigned',
  'workflow/assignCompletionPolicy',
  'workflow/createCohortInvitation',
  'workflow/revokeCohortInvitation',
  'workflow/acceptCohortInvitation',
  'workflow/releaseQuizGrade',
  'workflow/publishCompletionPolicy',
  'workflow/saveQuizRevisionDraft', 'workflow/publishQuizRevision', 'workflow/saveQuizAttemptPolicy',
  'workflow/saveLabRevisionDraft', 'workflow/publishLabRevision',
  'quiz/submissions', 'workflow/createCourse', 'workflow/createQuiz', 'workflow/start', 'workflow/enroll',
  'workflow/createLab', 'workflow/createLesson', 'workflow/completeLesson', 'workflow/submitLab', 'workflow/submitVersionedLab', 'workflow/saveLabDraft', 'workflow/discardLabDraft',
  'workflow/startQuizV2',
  'workflow/reviewLab', 'workflow/releaseLab', 'workflow/proposeCorrection', 'workflow/approveCorrection', 'workflow/rejectCorrection', 'workflow/adminSetOrganisationStatus', 'workflow/adminRenewPersonEligibility',
  'workflow/saveLessonRevisionDraft', 'workflow/publishLessonRevision', 'workflow/completeLessonRevision',
  'workflow/markStudentNotificationsRead',
  'workflow/createSupportRequest', 'workflow/respondSupportRequest',
  'workflow/createCodeLab',
  'workflow/createCodeLabWithCases', 'workflow/swapCourseLessons',
]);
const unknownWrite = 'We could not confirm whether this was saved. Check before trying again.';
const unavailable = 'The development service is temporarily unavailable.';

export class WorkflowHttpError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export async function sendWorkflow<T>(path: string, body: object): Promise<T> {
  const uncertain = writePaths.has(path) ? unknownWrite : unavailable;
  let response: Response;
  let payload: { error?: string };
  try {
    response = await fetch('/api/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Venture-Request': '1' },
      body: JSON.stringify(body),
    });
    payload = await response.json();
  } catch { throw new Error(uncertain); }
  if (!response.ok) {
    if (response.status >= 500) throw new Error(uncertain);
    throw new WorkflowHttpError((payload && typeof payload.error === 'string' && errors[payload.error]) || unavailable, response.status);
  }
  return payload as T;
}
