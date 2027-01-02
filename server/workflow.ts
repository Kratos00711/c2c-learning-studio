import 'server-only';
import { createHash } from 'node:crypto';
import { verifyIdentity } from './auth';
import { appOrigin, uuid } from './config';
import { quizCommands, query } from './database';
import { authorization, boundedJson, rejectRequest, reply } from './http';
import { lessonRevisionsEnabled } from '../app/lesson-revisions';
import { normalizeLabRevision } from '../app/lab-revision-content';
import { normalizeCompletionRules } from '../app/completion-rules';

const commands = {
  cohortTimetable: 'SELECT venture_cmd.cohort_timetable($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::int,$7::text) AS result',
  manageCohortSession: 'SELECT venture_cmd.manage_cohort_session($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::int,$7::int,$8::uuid,$9::text,$10::text,$11::text,$12::timestamptz,$13::timestamptz) AS result',
  studentCohorts: 'SELECT venture_cmd.student_course_cohorts($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS result',
  studentCohortTimetable: 'SELECT venture_cmd.student_cohort_timetable($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::int,$7::text) AS result',
  cohortPage: 'SELECT venture_cmd.course_cohort_page($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text) AS result',
  cohortMembers: 'SELECT venture_cmd.course_cohort_members($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid) AS result',
  manageCohort: 'SELECT venture_cmd.manage_course_cohort($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::int,$6::uuid,$7::text,$8::text,$9::uuid) AS result',
  courseStaffPage: 'SELECT venture_cmd.course_staff_page($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS result',
  courseStaffCandidatePage: 'SELECT venture_cmd.course_staff_candidate_page($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS result',
  courseStaffHistoryPage: 'SELECT venture_cmd.course_staff_history_page($1::uuid,$2::uuid,$3::uuid,$4::timestamptz,$5::uuid) AS result',
  manageCourseStaff: 'SELECT venture_cmd.manage_course_staff($1::uuid,$2::uuid,$3::uuid,$4::int,$5::uuid,$6::text,$7::uuid,$8::boolean) AS result',
  createCohortInvitation: 'SELECT venture_cmd.create_cohort_invitation($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::int,$7::bytea,$8::uuid) AS result',
  cohortInvitationPage: 'SELECT venture_cmd.cohort_invitation_page($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid) AS result',
  revokeCohortInvitation: 'SELECT venture_cmd.revoke_cohort_invitation($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::uuid) AS result',
  acceptCohortInvitation: 'SELECT venture_cmd.accept_cohort_invitation($1::uuid,$2::bytea) AS result',
  studentCourseLessonPageV2: 'SELECT venture_cmd.student_course_lesson_page($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid) AS result',
  courseProgressPageV2: 'SELECT venture_cmd.student_course_progress_page($1::uuid,$2::uuid,$3::uuid,$4::text) AS result',
  staffCompletionLearners: 'SELECT venture_cmd.staff_completion_learners($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::text) AS result',
  staffCompletionStatus: 'SELECT venture_cmd.staff_completion_status($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::int) AS result',
  staffCompletionStatusAssigned: 'SELECT venture_cmd.staff_completion_status_assigned($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::int,$6::int) AS result',
  staffCompletionRecord: 'SELECT venture_cmd.staff_completion_record($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::int) AS result',
  staffCompletionHistory: 'SELECT venture_cmd.staff_completion_history($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::int) AS result',
  completionStatus: 'SELECT venture_cmd.completion_status($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  completionStatusAssigned: 'SELECT venture_cmd.completion_status_assigned($1::uuid,$2::uuid,$3::uuid,$4::int,$5::int) AS result',
  issueCompletion: 'SELECT venture_cmd.issue_completion_record($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  issueCompletionAssigned: 'SELECT venture_cmd.issue_completion_record_assigned($1::uuid,$2::uuid,$3::uuid,$4::int,$5::int) AS result',
  completionRecord: 'SELECT venture_cmd.completion_record($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  completionRecordHistory: 'SELECT venture_cmd.completion_record_history($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  quizGradeReviewPage: 'SELECT venture_cmd.quiz_grade_review_page($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS result',
  releaseQuizGrade: 'SELECT venture_cmd.release_quiz_grade($1::uuid,$2::uuid,$3::uuid) AS result',
  studentQuizGradePage: 'SELECT venture_cmd.student_quiz_grade_page($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS result',
  completionPolicy: 'SELECT venture_cmd.course_completion_policy($1::uuid,$2::uuid,$3::uuid) AS result',
  publishCompletionPolicy: 'SELECT venture_cmd.publish_completion_policy($1::uuid,$2::uuid,$3::uuid,$4::int,$5::uuid,$6::jsonb) AS result',
  completionPolicyHistory: 'SELECT venture_cmd.completion_policy_history($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  studentCompletionPolicy: 'SELECT venture_cmd.student_completion_policy($1::uuid,$2::uuid,$3::uuid) AS result',
  studentCompletionAssignment: 'SELECT venture_cmd.student_completion_policy_assignment($1::uuid,$2::uuid,$3::uuid) AS result',
  completionPolicyAssignment: 'SELECT venture_cmd.completion_policy_assignment($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS result',
  assignCompletionPolicy: 'SELECT venture_cmd.assign_enrollment_completion_policy($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::int,$6::int,$7::uuid) AS result',
  adminOrganisations: 'SELECT venture_cmd.admin_organisations($1::uuid) AS result',
  adminOrganisationPage: 'SELECT venture_cmd.admin_organisation_page($1::uuid,$2::uuid) AS result',
  adminSetOrganisationApproval: 'SELECT venture_cmd.admin_set_organisation_approval($1::uuid,$2::uuid,$3::text,$4::uuid,$5::text) AS result',
  adminOrganisationApprovalHistoryPage: 'SELECT venture_cmd.admin_organisation_approval_history_page($1::uuid,$2::uuid,$3::timestamptz,$4::uuid) AS result',
  adminPersonAccessPage: 'SELECT venture_cmd.admin_person_access_page($1::uuid,$2::uuid) AS result',
  adminRevokePersonAccess: 'SELECT venture_cmd.admin_revoke_person_access($1::uuid,$2::uuid,$3::uuid,$4::text) AS result',
  adminRenewPersonEligibility: 'SELECT venture_cmd.admin_renew_person_eligibility($1::uuid,$2::uuid,$3::uuid,$4::int,$5::text) AS result',
  studioCoursePage: 'SELECT venture_cmd.studio_course_page($1::uuid,$2::uuid,$3::uuid) AS result',
  studentDashboardLessonPage: 'SELECT venture_cmd.student_dashboard_lesson_page($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS result',
  studentCourseLessonSearchPageV1: 'SELECT venture_cmd.student_course_lesson_search_page($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::text) AS result',
  studentQuizPage: 'SELECT venture_cmd.student_quiz_page($1::uuid,$2::uuid,$3::uuid) AS result',
  studentQuizAttemptHistoryPage: 'SELECT venture_cmd.student_quiz_attempt_history_page($1::uuid,$2::uuid,$3::timestamptz,$4::uuid) AS result',
  studentLabPage: 'SELECT venture_cmd.student_lab_page($1::uuid,$2::uuid,$3::uuid) AS result',
  studentLabSubmissionHistoryPage: 'SELECT venture_cmd.student_lab_submission_history_page($1::uuid,$2::uuid,$3::timestamptz,$4::uuid) AS result',
  studentAccountSummary: 'SELECT venture_cmd.student_account_summary($1::uuid,$2::uuid) AS result',
  studentLabGradePage: 'SELECT venture_cmd.student_lab_grade_page($1::uuid,$2::uuid,$3::uuid) AS result',
  studentNotificationsPage: 'SELECT venture_cmd.student_notifications_page($1::uuid,$2::uuid,$3::timestamptz,$4::uuid,$5::text) AS result',
  markStudentNotificationsRead: 'SELECT venture_cmd.mark_student_notifications_read($1::uuid,$2::uuid) AS result',
  adminStatusHistory: 'SELECT venture_cmd.admin_status_history($1::uuid,$2::uuid,$3::uuid) AS result',
  adminSetOrganisationStatus: 'SELECT venture_cmd.admin_set_organisation_status($1::uuid,$2::uuid,$3::boolean,$4::uuid,$5::text) AS result',
  courses: 'SELECT venture_cmd.studio_courses($1::uuid,$2::uuid) AS result',
  createCourse: 'SELECT venture_cmd.create_course($1::uuid,$2::uuid,$3::text) AS result',
  createQuiz: 'SELECT venture_cmd.create_studio_quiz($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text[],$7::int) AS result',
  quizRevisionState: 'SELECT venture_cmd.quiz_revision_state($1::uuid,$2::uuid,$3::uuid) AS result',
  quizAttemptPolicyState: 'SELECT venture_cmd.quiz_attempt_policy_state($1::uuid,$2::uuid,$3::uuid) AS result',
  saveQuizAttemptPolicy: 'SELECT venture_cmd.save_quiz_attempt_policy($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  quizRevisionEdition: 'SELECT venture_cmd.quiz_revision_edition($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  saveQuizRevisionDraft: 'SELECT venture_cmd.save_quiz_revision_draft($1::uuid,$2::uuid,$3::uuid,$4::int,$5::text,$6::text,$7::text[],$8::int) AS result',
  publishQuizRevision: 'SELECT venture_cmd.publish_quiz_revision($1::uuid,$2::uuid,$3::uuid,$4::int,$5::uuid) AS result',
  quizRevisionHistory: 'SELECT venture_cmd.quiz_revision_history($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  studioQuizzesV2: 'SELECT venture_cmd.studio_quiz_catalog_v2($1::uuid,$2::uuid,$3::uuid) AS result',
  studioQuizCatalogPage: 'SELECT venture_cmd.studio_quiz_catalog_page($1::uuid,$2::uuid,$3::uuid,$4::text,$5::uuid) AS result',
  quizzesV3: 'SELECT venture_cmd.student_quiz_attempt_status_v3($1::uuid,$2::uuid) AS result',
  labRevisionState: 'SELECT venture_cmd.lab_revision_state($1::uuid,$2::uuid,$3::uuid) AS result',
  labRevisionEdition: 'SELECT venture_cmd.lab_revision_edition($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  saveLabRevisionDraft: 'SELECT venture_cmd.save_lab_revision_draft($1::uuid,$2::uuid,$3::uuid,$4::int,$5::jsonb) AS result',
  publishLabRevision: 'SELECT venture_cmd.publish_lab_revision($1::uuid,$2::uuid,$3::uuid,$4::int,$5::uuid) AS result',
  labRevisionHistory: 'SELECT venture_cmd.lab_revision_history($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  studioLabsV2: 'SELECT venture_cmd.studio_lab_catalog_v2($1::uuid,$2::uuid,$3::uuid) AS result',
  studioLabCatalogPage: 'SELECT venture_cmd.studio_lab_catalog_page($1::uuid,$2::uuid,$3::uuid,$4::text,$5::uuid) AS result',
  labsV2: 'SELECT venture_cmd.enrolled_text_labs_v2($1::uuid,$2::uuid) AS result',
  reviewSearchPageV2: 'SELECT venture_cmd.lab_review_search_page_v2($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::text) AS result',
  quizzes: 'SELECT venture_cmd.enrolled_quizzes($1::uuid,$2::uuid) AS result',
  quizzesV2: 'SELECT venture_cmd.student_quiz_attempt_status($1::uuid,$2::uuid) AS result',
  start: 'SELECT venture_cmd.start_studio_quiz($1::uuid,$2::uuid,$3::uuid) AS result',
  startQuizV2: 'SELECT venture_cmd.start_studio_quiz_v2($1::uuid,$2::uuid,$3::uuid) AS result',
  enroll: 'SELECT venture_cmd.enroll_student($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS result',
  candidates: 'SELECT venture_cmd.enrollment_candidates($1::uuid,$2::uuid,$3::uuid) AS result',
  candidatePage: 'SELECT venture_cmd.enrollment_candidate_page($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::uuid) AS result',
  createLab: 'SELECT venture_cmd.create_text_lab($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS result',
  createCodeLab: 'SELECT venture_cmd.create_code_lab($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::text) AS result',
  createCodeLabWithCases: 'SELECT venture_cmd.create_code_lab_with_cases($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::text,$8::jsonb) AS result',
  studentLabStarter: 'SELECT venture_cmd.student_lab_starter($1::uuid,$2::uuid,$3::uuid) AS result',
  studioLabStarter: 'SELECT venture_cmd.studio_lab_starter($1::uuid,$2::uuid,$3::uuid) AS result',
  studentLabSamples: 'SELECT venture_cmd.student_lab_sample_cases($1::uuid,$2::uuid,$3::uuid) AS result',
  studioLabCases: 'SELECT venture_cmd.studio_lab_test_cases($1::uuid,$2::uuid,$3::uuid) AS result',
  createLesson: 'SELECT venture_cmd.create_lesson($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text) AS result',
  studioLessons: 'SELECT venture_cmd.studio_lessons($1::uuid,$2::uuid,$3::uuid) AS result',
  studioLessonPage: 'SELECT venture_cmd.studio_lesson_page($1::uuid,$2::uuid,$3::uuid,$4::boolean,$5::integer,$6::timestamptz,$7::uuid) AS result',
  swapCourseLessons: 'SELECT venture_cmd.swap_course_lessons($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid) AS result',
  swapCourseLessonPair: 'SELECT venture_cmd.swap_course_lesson_pair_v2($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid) AS result',
  studioQuizzes: 'SELECT venture_cmd.studio_quiz_catalog($1::uuid,$2::uuid,$3::uuid) AS result',
  studioLabs: 'SELECT venture_cmd.studio_lab_catalog($1::uuid,$2::uuid,$3::uuid) AS result',
  lessons: 'SELECT venture_cmd.enrolled_lessons($1::uuid,$2::uuid) AS result',
  studentCourseLessons: 'SELECT venture_cmd.student_course_lessons($1::uuid,$2::uuid,$3::uuid) AS result',
  courseProgress: 'SELECT venture_cmd.student_course_progress($1::uuid,$2::uuid) AS result',
  completeLesson: 'SELECT venture_cmd.complete_lesson($1::uuid,$2::uuid,$3::uuid) AS result',
  lessonRevisionState: 'SELECT venture_cmd.lesson_revision_state($1::uuid,$2::uuid,$3::uuid) AS result',
  lessonRevisionHistory: 'SELECT venture_cmd.lesson_revision_history($1::uuid,$2::uuid,$3::uuid) AS result',
  lessonRevisionHistoryPage: 'SELECT venture_cmd.lesson_revision_history_page($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  saveLessonRevisionDraft: 'SELECT venture_cmd.save_lesson_revision_draft($1::uuid,$2::uuid,$3::uuid,$4::int,$5::int,$6::text,$7::text) AS result',
  publishLessonRevision: 'SELECT venture_cmd.publish_lesson_revision($1::uuid,$2::uuid,$3::uuid,$4::int,$5::int,$6::uuid) AS result',
  studentCourseLessonsV2: 'SELECT venture_cmd.student_course_lessons_v2($1::uuid,$2::uuid,$3::uuid) AS result',
  studentLessonsV2: 'SELECT venture_cmd.student_lessons_v2($1::uuid,$2::uuid) AS result',
  courseProgressV2: 'SELECT venture_cmd.student_course_progress_v2($1::uuid,$2::uuid) AS result',
  completeLessonRevision: 'SELECT venture_cmd.complete_lesson_revision($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  labs: 'SELECT venture_cmd.enrolled_text_labs($1::uuid,$2::uuid) AS result',
  submitLab: 'SELECT venture_cmd.submit_text_lab($1::uuid,$2::uuid,$3::uuid,$4::text) AS result',
  submitVersionedLab: 'SELECT venture_cmd.submit_versioned_text_lab($1::uuid,$2::uuid,$3::uuid,$4::text,$5::int) AS result',
  labSubmission: 'SELECT venture_cmd.student_lab_submission($1::uuid,$2::uuid,$3::uuid) AS result',
  labDraft: 'SELECT venture_cmd.student_lab_draft($1::uuid,$2::uuid,$3::uuid) AS result',
  saveLabDraft: 'SELECT venture_cmd.save_lab_draft($1::uuid,$2::uuid,$3::uuid,$4::text,$5::int) AS result',
  discardLabDraft: 'SELECT venture_cmd.discard_lab_draft($1::uuid,$2::uuid,$3::uuid,$4::int) AS result',
  reviewQueue: 'SELECT venture_cmd.lab_review_queue($1::uuid,$2::uuid,$3::uuid) AS result',
  reviewPage: 'SELECT venture_cmd.lab_review_page($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS result',
  reviewSearchPage: 'SELECT venture_cmd.lab_review_search_page($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text,$6::text) AS result',
  reviewLab: 'SELECT venture_cmd.review_text_lab($1::uuid,$2::uuid,$3::uuid,$4::int,$5::text) AS result',
  reviewLabWithRubric: 'SELECT venture_cmd.review_text_lab_with_rubric($1::uuid,$2::uuid,$3::uuid,$4::jsonb,$5::text) AS result',
  createSupportRequest: 'SELECT venture_cmd.create_support_request($1::uuid,$2::uuid,$3::text,$4::uuid,$5::text,$6::text,$7::text) AS result',
  supportRequestPage: 'SELECT venture_cmd.support_request_page($1::uuid,$2::uuid,$3::text,$4::timestamptz,$5::uuid) AS result',
  studentSupportRequestDetail: 'SELECT venture_cmd.student_support_request_detail($1::uuid,$2::uuid,$3::uuid) AS result',
  adminSupportRequestPage: 'SELECT venture_cmd.admin_support_request_page($1::uuid,$2::timestamptz,$3::uuid) AS result',
  respondSupportRequest: 'SELECT venture_cmd.respond_support_request($1::uuid,$2::uuid,$3::int,$4::uuid,$5::text,$6::text) AS result',
  releaseLab: 'SELECT venture_cmd.release_lab_grade($1::uuid,$2::uuid,$3::uuid) AS result',
  labGrades: 'SELECT venture_cmd.released_lab_grades($1::uuid,$2::uuid) AS result',
  corrections: 'SELECT venture_cmd.lab_correction_queue($1::uuid,$2::uuid,$3::uuid) AS result',
  correctionPage: 'SELECT venture_cmd.lab_correction_page($1::uuid,$2::uuid,$3::uuid,$4::timestamptz,$5::uuid) AS result',
  proposeCorrection: 'SELECT venture_cmd.propose_lab_correction($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::int,$6::text,$7::text) AS result',
  approveCorrection: 'SELECT venture_cmd.approve_lab_correction($1::uuid,$2::uuid,$3::uuid,$4::uuid) AS result',
  rejectCorrection: 'SELECT venture_cmd.reject_lab_correction($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::text) AS result',
} as const;
const authorRevisionCommands = new Set<keyof typeof commands>(['lessonRevisionState', 'lessonRevisionHistory', 'lessonRevisionHistoryPage', 'saveLessonRevisionDraft', 'publishLessonRevision']);
const completionAuthorCommands = new Set<keyof typeof commands>(['cohortTimetable','manageCohortSession','cohortPage','cohortMembers','manageCohort','createCohortInvitation','cohortInvitationPage','revokeCohortInvitation','completionPolicy', 'publishCompletionPolicy', 'completionPolicyHistory', 'completionPolicyAssignment', 'assignCompletionPolicy', 'staffCompletionLearners', 'staffCompletionStatus', 'staffCompletionStatusAssigned', 'staffCompletionRecord', 'staffCompletionHistory']);
const authorQuizRevisionCommands = new Set<keyof typeof commands>(['quizRevisionState', 'quizAttemptPolicyState', 'saveQuizAttemptPolicy', 'quizRevisionEdition', 'saveQuizRevisionDraft', 'publishQuizRevision', 'quizRevisionHistory', 'studioQuizzesV2', 'studioQuizCatalogPage']);
const authorLabRevisionCommands = new Set<keyof typeof commands>(['labRevisionState', 'labRevisionEdition', 'saveLabRevisionDraft', 'publishLabRevision', 'labRevisionHistory', 'studioLabsV2', 'studioLabCatalogPage', 'reviewSearchPageV2']);
const revisionCommands = new Set<keyof typeof commands>([...authorRevisionCommands, 'studentCourseLessonsV2', 'studentLessonsV2', 'courseProgressV2', 'courseProgressPageV2', 'studentCourseLessonPageV2', 'studentCourseLessonSearchPageV1', 'completeLessonRevision']);

const id = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
const label = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max && !value.includes('\u0000');
const version = (value: unknown, min: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value < 2147483647;

const utcTime=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&value>='2000-01-01T00:00:00.000Z'&&value<'2100-01-01T00:00:00.000Z'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const correctionCursorTime=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)&&value>='2000-01-01T00:00:00.000000Z'&&value<'2100-01-01T00:00:00.000000Z'&&Number.isFinite(Date.parse(value))&&new Date(Date.parse(value)).toISOString().slice(0,19)===value.slice(0,19);
const notificationCursorTime=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)&&value>='2000-01-01T00:00:00.000000Z'&&value<'2100-01-01T00:00:00.000000Z'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,23)===value.slice(0,23);

function invitationTokenHash(value: unknown): Buffer | null {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== value) return null;
  return createHash('sha256').update(bytes).digest();
}

function fields(command: keyof typeof commands, value: unknown): unknown[] | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const body = value as Record<string, unknown>;
  const count = Object.keys(body).length;
  if (command === 'adminOrganisations') return count === 0 ? [] : null;
  if (command === 'studentNotificationsPage') {
    const cursor=body.after;
    if(count!==2||!id(body.orgId)||!(cursor===null||(cursor&&typeof cursor==='object'&&!Array.isArray(cursor)&&Object.keys(cursor).length===3&&notificationCursorTime((cursor as Record<string,unknown>).occurredAt)&&id((cursor as Record<string,unknown>).id)&&['lab_grade_released','lab_grade_corrected','quiz_grade_released','support_response'].includes(String((cursor as Record<string,unknown>).type)))))return null;
    return cursor===null?[body.orgId,null,null,null]:[body.orgId,(cursor as {occurredAt:string}).occurredAt,(cursor as {id:string}).id,(cursor as {type:string}).type];
  }
  if (command === 'markStudentNotificationsRead') return count===1&&id(body.orgId)?[body.orgId]:null;
  if (command === 'adminSupportRequestPage') {
    const cursor=body.after;
    if(count!==1||!(cursor===null||(cursor&&typeof cursor==='object'&&!Array.isArray(cursor)&&Object.keys(cursor).length===2&&utcTime((cursor as Record<string,unknown>).createdAt)&&id((cursor as Record<string,unknown>).ticketId))))return null;
    return cursor===null?[null,null]:[(cursor as {createdAt:string}).createdAt,(cursor as {ticketId:string}).ticketId];
  }
  if (command === 'respondSupportRequest') {
    return count===5&&id(body.ticketId)&&version(body.expectedVersion,1)&&id(body.requestId)&&['in_progress','resolved'].includes(String(body.state))&&typeof body.response==='string'&&body.response.length<=2000&&!body.response.includes('\u0000')
      ? [body.ticketId,body.expectedVersion,body.requestId,body.state,body.response]:null;
  }
  if (command === 'supportRequestPage') {
    const cursor=body.after;
    if(count!==3||!id(body.orgId)||!['student','organisation'].includes(String(body.workspace))||!(cursor===null||(cursor&&typeof cursor==='object'&&!Array.isArray(cursor)&&Object.keys(cursor).length===2&&utcTime((cursor as Record<string,unknown>).createdAt)&&id((cursor as Record<string,unknown>).ticketId))))return null;
    return [body.orgId,body.workspace,cursor===null?null:(cursor as {createdAt:string}).createdAt,cursor===null?null:(cursor as {ticketId:string}).ticketId];
  }
  if (command === 'studentSupportRequestDetail')
    return count===2&&id(body.orgId)&&id(body.ticketId)?[body.orgId,body.ticketId]:null;
  if (command === 'createSupportRequest') {
    if(count!==6||!id(body.orgId)||!['student','organisation'].includes(String(body.workspace))||!id(body.ticketId)||!['support','complaint'].includes(String(body.category))||!label(body.title,120)||typeof body.details!=='string'||!body.details.trim()||body.details.length>4000||body.details.includes('\u0000'))return null;
    return [body.orgId,body.workspace,body.ticketId,body.category,body.title.trim(),body.details.trim()];
  }
  if (command === 'acceptCohortInvitation') {
    const tokenHash = invitationTokenHash(body.token);
    return count===1&&tokenHash ? [tokenHash] : null;
  }
  if (command === 'adminOrganisationPage') return count === 1 && (body.after === null || id(body.after)) ? [body.after] : null;
  if (command === 'adminPersonAccessPage') return count === 1 && (body.after === null || id(body.after)) ? [body.after] : null;
  if (command === 'adminRevokePersonAccess') return count === 3 && id(body.personId) && id(body.requestId) && label(body.reason, 500)
    ? [body.personId, body.requestId, body.reason.trim()] : null;
  if (command === 'adminRenewPersonEligibility') return count === 4 && id(body.personId) && id(body.requestId) && version(body.days, 1) && body.days <= 365 && label(body.reason, 500)
    ? [body.personId, body.requestId, body.days, body.reason.trim()] : null;
  if (command === 'studioCoursePage') return count === 2 && id(body.orgId) && (body.after === null || id(body.after)) ? [body.orgId,body.after] : null;
  if (command === 'studentDashboardLessonPage') {
    const cursor=body.after;
    if(count!==2||!id(body.orgId)||!(cursor===null||(cursor&&typeof cursor==='object'&&!Array.isArray(cursor)&&Object.keys(cursor).length===2&&id((cursor as Record<string,unknown>).courseId)&&id((cursor as Record<string,unknown>).lessonId))))return null;
    return cursor===null?[body.orgId,null,null]:[body.orgId,(cursor as {courseId:string}).courseId,(cursor as {lessonId:string}).lessonId];
  }
  if(command==='correctionPage'){
    const cursor=body.after;
    if(count!==3||!id(body.orgId)||!id(body.submissionId)||!(cursor===null||(cursor&&typeof cursor==='object'&&!Array.isArray(cursor)&&Object.keys(cursor).length===2&&correctionCursorTime((cursor as Record<string,unknown>).createdAt)&&id((cursor as Record<string,unknown>).correctionId))))return null;
    return cursor===null?[body.orgId,body.submissionId,null,null]:[body.orgId,body.submissionId,(cursor as {createdAt:string}).createdAt,(cursor as {correctionId:string}).correctionId];
  }
  if(command==='studentLabSubmissionHistoryPage'){
    const afterSubmittedAt=body.afterSubmittedAt,afterSubmissionId=body.afterSubmissionId;
    const firstPage=afterSubmittedAt===null&&afterSubmissionId===null;
    return count===3&&id(body.orgId)&&(firstPage||(correctionCursorTime(afterSubmittedAt)&&id(afterSubmissionId)))
      ?[body.orgId,firstPage?null:afterSubmittedAt,firstPage?null:afterSubmissionId]:null;
  }
  if(command==='studentQuizAttemptHistoryPage'){
    const afterDeadline=body.afterDeadline,afterAttemptId=body.afterAttemptId;
    const firstPage=afterDeadline===null&&afterAttemptId===null;
    return count===3&&id(body.orgId)&&(firstPage||(correctionCursorTime(afterDeadline)&&id(afterAttemptId)))
      ?[body.orgId,firstPage?null:afterDeadline,firstPage?null:afterAttemptId]:null;
  }
  if (command === 'studentQuizPage' || command === 'studentLabPage' || command === 'studentLabGradePage') return count===2&&id(body.orgId)&&(body.after===null||id(body.after))?[body.orgId,body.after]:null;
  if (!id(body.orgId)) return null;
  switch (command) {
    case 'studentAccountSummary': return count===1 ? [body.orgId] : null;
    case 'studentCohorts': return count===3&&id(body.courseId)&&(body.after===null||id(body.after))?[body.orgId,body.courseId,body.after]:null;
    case 'courseStaffPage':
    case 'courseStaffCandidatePage':
      return count===3&&id(body.courseId)&&(body.after===null||id(body.after))
        ?[body.orgId,body.courseId,body.after]:null;
    case 'courseStaffHistoryPage': {
      const first=body.afterAt===null&&body.afterEventId===null;
      return count===4&&id(body.courseId)&&(first||(utcTime(body.afterAt)&&id(body.afterEventId)))
        ?[body.orgId,body.courseId,first?null:body.afterAt,first?null:body.afterEventId]:null;
    }
    case 'manageCourseStaff': {
      if(count!==7||!id(body.courseId)||!version(body.expectedVersion,1)||!id(body.requestId)||!id(body.targetPersonId)||typeof body.action!=='string')return null;
      if(body.action==='add'||body.action==='remove')return body.value===null
        ?[body.orgId,body.courseId,body.expectedVersion,body.requestId,body.action,body.targetPersonId,null]:null;
      if(body.action==='set_grade'||body.action==='set_manager')return typeof body.value==='boolean'
        ?[body.orgId,body.courseId,body.expectedVersion,body.requestId,body.action,body.targetPersonId,body.value]:null;
      return null;
    }
    case 'cohortTimetable':
    case 'studentCohortTimetable': {
      const statuses=command==='cohortTimetable'?['all','scheduled','cancelled']:['all','upcoming'];
      return count===6&&id(body.courseId)&&id(body.cohortId)&&(body.after===null?body.expectedCohortVersion===null:id(body.after)&&version(body.expectedCohortVersion,1))&&typeof body.status==='string'&&statuses.includes(body.status)?[body.orgId,body.courseId,body.cohortId,body.after,body.expectedCohortVersion,body.status]:null;
    }
    case 'manageCohortSession': {
      if(count!==12||!id(body.courseId)||!id(body.cohortId)||!id(body.sessionId)||!version(body.expectedVersion,0)||!version(body.expectedCohortVersion,1)||!id(body.requestId)||typeof body.action!=='string')return null;
      const details=['create','update'].includes(body.action);
      if(!details&&!['cancel','restore'].includes(body.action))return null;
      if(details?(!label(body.title,120)||typeof body.notes!=='string'||body.notes.length>2000||body.notes.includes('\u0000')||!utcTime(body.startsAt)||!utcTime(body.endsAt)):(body.title!==null||body.notes!==null||body.startsAt!==null||body.endsAt!==null))return null;
      return [body.orgId,body.courseId,body.cohortId,body.sessionId,body.expectedVersion,body.expectedCohortVersion,body.requestId,body.action,details?(body.title as string).trim():null,body.notes,body.startsAt,body.endsAt];
    }
    case 'cohortPage': return count===4 && id(body.courseId) && (body.after===null||id(body.after)) && typeof body.status==='string' && ['all','active','archived'].includes(body.status) ? [body.orgId,body.courseId,body.after,body.status] : null;
    case 'cohortMembers': return count===4 && id(body.courseId) && id(body.cohortId) && (body.after===null||id(body.after)) ? [body.orgId,body.courseId,body.cohortId,body.after] : null;
    case 'manageCohort': {
      if(count!==8||!id(body.courseId)||!id(body.cohortId)||!version(body.expectedVersion,0)||!id(body.requestId)||typeof body.action!=='string')return null;
      const titled=['create','rename'].includes(body.action),member=['add','remove'].includes(body.action),state=['archive','restore'].includes(body.action);
      if(!(titled||member||state)||!(titled?label(body.title,120):body.title===null)||!(member?id(body.learnerId):body.learnerId===null))return null;
      return [body.orgId,body.courseId,body.cohortId,body.expectedVersion,body.requestId,body.action,titled?(body.title as string).trim():null,body.learnerId];
    }
    case 'createCohortInvitation': {
      const tokenHash = invitationTokenHash(body.token);
      return count===7&&id(body.courseId)&&id(body.cohortId)&&id(body.learnerId)&&version(body.expectedCohortVersion,1)&&id(body.requestId)&&tokenHash
        ? [body.orgId,body.courseId,body.cohortId,body.learnerId,body.expectedCohortVersion,tokenHash,body.requestId] : null;
    }
    case 'cohortInvitationPage':
      return count===4&&id(body.courseId)&&id(body.cohortId)&&(body.after===null||id(body.after))
        ? [body.orgId,body.courseId,body.cohortId,body.after] : null;
    case 'revokeCohortInvitation':
      return count===5&&id(body.courseId)&&id(body.cohortId)&&id(body.inviteId)&&id(body.requestId)
        ? [body.orgId,body.courseId,body.cohortId,body.inviteId,body.requestId] : null;
    case 'studentCourseLessonPageV2':
      return count===4 && id(body.courseId) && (body.after===null||id(body.after)) && (body.focus===null||id(body.focus)) && (body.after===null||body.focus===null) ? [body.orgId,body.courseId,body.after,body.focus] : null;
    case 'studentCourseLessonSearchPageV1':
      return count===6 && id(body.courseId) && (body.after===null||id(body.after)) && (body.focus===null||id(body.focus)) && (body.after===null||body.focus===null) && typeof body.query==='string' && body.query.length<=120 && !body.query.includes('\u0000') && typeof body.progress==='string' && ['all','unfinished','complete'].includes(body.progress)
        ? [body.orgId,body.courseId,body.after,body.focus,body.query.trim(),body.progress] : null;
    case 'courseProgressPageV2':
      return count===3 && (body.after===null||id(body.after)) && typeof body.query==='string' && body.query.length<=120 && !body.query.includes('\u0000') ? [body.orgId,body.after,body.query.trim()] : null;
    case 'staffCompletionLearners':
      return count === 5 && id(body.courseId) && (body.after === null || id(body.after)) && typeof body.prefix === 'string' && /^[0-9a-f]{0,32}$/.test(body.prefix) && typeof body.status === 'string' && ['all','current','older','none'].includes(body.status)
        ? [body.orgId,body.courseId,body.after,body.prefix,body.status] : null;
    case 'staffCompletionStatus':
    case 'staffCompletionRecord': {
      const value = command === 'staffCompletionStatus' ? body.expectedVersion : body.policyVersion;
      return count === 4 && id(body.courseId) && id(body.learnerId) && version(value,1) ? [body.orgId,body.courseId,body.learnerId,value] : null;
    }
    case 'staffCompletionStatusAssigned':
      return count === 5 && id(body.courseId) && id(body.learnerId) && version(body.expectedVersion,1) && version(body.assignmentVersion,0)
        ? [body.orgId,body.courseId,body.learnerId,body.expectedVersion,body.assignmentVersion] : null;
    case 'staffCompletionHistory':
      return count === 4 && id(body.courseId) && id(body.learnerId) && (body.beforeVersion === null || version(body.beforeVersion,1)) ? [body.orgId,body.courseId,body.learnerId,body.beforeVersion] : null;
    case 'completionStatus':
    case 'issueCompletion':
      return count === 3 && id(body.courseId) && version(body.expectedVersion, 1) ? [body.orgId, body.courseId, body.expectedVersion] : null;
    case 'completionStatusAssigned':
    case 'issueCompletionAssigned':
      return count === 4 && id(body.courseId) && version(body.expectedVersion,1) && version(body.assignmentVersion,0)
        ? [body.orgId,body.courseId,body.expectedVersion,body.assignmentVersion] : null;
    case 'completionRecord':
      return count === 3 && id(body.courseId) && version(body.policyVersion, 1) ? [body.orgId, body.courseId, body.policyVersion] : null;
    case 'completionRecordHistory':
      return count === 3 && id(body.courseId) && (body.beforeVersion === null || version(body.beforeVersion, 1)) ? [body.orgId, body.courseId, body.beforeVersion] : null;
    case 'quizGradeReviewPage':
    case 'studentQuizGradePage':
      return count === 3 && id(body.courseId) && (body.after === null || id(body.after)) ? [body.orgId, body.courseId, body.after] : null;
    case 'releaseQuizGrade':
      return count === 2 && id(body.attemptId) ? [body.orgId, body.attemptId] : null;
    case 'completionPolicy':
    case 'studentCompletionPolicy':
      return count === 2 && id(body.courseId) ? [body.orgId, body.courseId] : null;
    case 'studentCompletionAssignment':
      return count === 2 && id(body.courseId) ? [body.orgId,body.courseId] : null;
    case 'completionPolicyAssignment':
      return count === 3 && id(body.courseId) && id(body.learnerId) ? [body.orgId,body.courseId,body.learnerId] : null;
    case 'assignCompletionPolicy':
      return count === 6 && id(body.courseId) && id(body.learnerId) && version(body.expectedAssignmentVersion,0) &&
        (body.policyVersion === null || version(body.policyVersion,1)) && id(body.requestId)
        ? [body.orgId,body.courseId,body.learnerId,body.expectedAssignmentVersion,body.policyVersion,body.requestId] : null;
    case 'completionPolicyHistory':
      return count === 3 && id(body.courseId) && (body.beforeVersion === null || version(body.beforeVersion, 1))
        ? [body.orgId, body.courseId, body.beforeVersion] : null;
    case 'publishCompletionPolicy': {
      if (count !== 5 || !id(body.courseId) || !version(body.expectedVersion, 0) || !id(body.requestId)) return null;
      const rules = normalizeCompletionRules(body.rules);
      return rules ? [body.orgId, body.courseId, body.expectedVersion, body.requestId, JSON.stringify(rules)] : null;
    }
    case 'courses':
    case 'quizzes':
    case 'quizzesV2':
    case 'quizzesV3':
    case 'labs':
    case 'labsV2':
    case 'labGrades':
    case 'lessons':
    case 'courseProgress':
    case 'studentLessonsV2':
    case 'courseProgressV2':
      return count === 1 ? [body.orgId] : null;
    case 'start':
    case 'startQuizV2':
      return count === 2 && id(body.quizId) ? [body.orgId, body.quizId] : null;
    case 'completeLesson':
    case 'lessonRevisionState':
    case 'lessonRevisionHistory':
      return count === 2 && id(body.lessonId) ? [body.orgId, body.lessonId] : null;
    case 'lessonRevisionHistoryPage':
      return count === 3 && id(body.lessonId) && (body.beforeVersion === null || version(body.beforeVersion, 1))
        ? [body.orgId, body.lessonId, body.beforeVersion] : null;
    case 'completeLessonRevision':
      return count === 3 && id(body.lessonId) && version(body.version, 1) ? [body.orgId, body.lessonId, body.version] : null;
    case 'quizRevisionState':
      return count === 2 && id(body.quizId) ? [body.orgId, body.quizId] : null;
    case 'quizAttemptPolicyState':
      return count === 2 && id(body.rootQuizId) ? [body.orgId, body.rootQuizId] : null;
    case 'saveQuizAttemptPolicy':
      return count === 3 && id(body.rootQuizId) && (body.maxAttempts === null || (version(body.maxAttempts, 1) && body.maxAttempts <= 20))
        ? [body.orgId, body.rootQuizId, body.maxAttempts] : null;
    case 'quizRevisionEdition':
      return count === 3 && id(body.quizId) && version(body.version,1) ? [body.orgId,body.quizId,body.version] : null;
    case 'labRevisionEdition':
      return count === 3 && id(body.labId) && version(body.version,1) ? [body.orgId,body.labId,body.version] : null;
    case 'labRevisionState':
      return count === 2 && id(body.labId) ? [body.orgId, body.labId] : null;
    case 'labRevisionHistory':
      return count === 3 && id(body.labId) && (body.beforeVersion === null || version(body.beforeVersion,1))
        ? [body.orgId,body.labId,body.beforeVersion] : null;
    case 'publishLabRevision':
      return count === 4 && id(body.labId) && version(body.expectedVersion,1) && id(body.requestId)
        ? [body.orgId,body.labId,body.expectedVersion,body.requestId] : null;
    case 'saveLabRevisionDraft': {
      if (count!==4 || !id(body.labId) || !version(body.expectedVersion,0)) return null;
      const content=normalizeLabRevision(body.content);
      return content ? [body.orgId,body.labId,body.expectedVersion,JSON.stringify(content)] : null;
    }
    case 'quizRevisionHistory':
      return count === 3 && id(body.quizId) && (body.beforeVersion === null || version(body.beforeVersion, 1))
        ? [body.orgId, body.quizId, body.beforeVersion] : null;
    case 'publishQuizRevision':
      return count === 4 && id(body.quizId) && version(body.expectedVersion, 1) && id(body.requestId)
        ? [body.orgId, body.quizId, body.expectedVersion, body.requestId] : null;
    case 'saveQuizRevisionDraft': {
      const { quizId, expectedVersion, title, prompt, options, correctIndex } = body;
      if (count !== 7 || !id(quizId) || !version(expectedVersion, 0) || !label(title, 120) || !label(prompt, 500)
        || !Array.isArray(options) || options.length < 2 || options.length > 4 || !options.every(option => label(option, 120))
        || typeof correctIndex !== 'number' || !Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) return null;
      const normalized = options.map(option => (option as string).trim());
      return new Set(normalized).size === normalized.length ? [body.orgId, quizId, expectedVersion, title.trim(), prompt.trim(), normalized, correctIndex] : null;
    }
    case 'saveLessonRevisionDraft':
      return count === 6 && id(body.lessonId) && version(body.baseVersion, 1) && version(body.draftVersion, 0) && label(body.title, 120) && label(body.content, 4000)
        ? [body.orgId, body.lessonId, body.baseVersion, body.draftVersion, body.title.trim(), body.content.trim()] : null;
    case 'publishLessonRevision':
      return count === 5 && id(body.lessonId) && version(body.baseVersion, 1) && version(body.draftVersion, 1) && id(body.requestId)
        ? [body.orgId, body.lessonId, body.baseVersion, body.draftVersion, body.requestId] : null;
    case 'enroll':
      return count === 3 && id(body.courseId) && id(body.studentId) ? [body.orgId, body.courseId, body.studentId] : null;
    case 'adminStatusHistory':
      return count === 2 && (body.beforeRequest === null || id(body.beforeRequest)) ? [body.orgId, body.beforeRequest] : null;
    case 'adminSetOrganisationStatus':
      return count === 4 && typeof body.active === 'boolean' && id(body.requestId) && label(body.reason, 500)
        ? [body.orgId, body.active, body.requestId, body.reason.trim()] : null;
    case 'adminSetOrganisationApproval':
      return count === 4 && ['pending','approved','rejected'].includes(String(body.state)) && id(body.requestId) && label(body.reason, 500)
        ? [body.orgId, body.state, body.requestId, body.reason.trim()] : null;
    case 'adminOrganisationApprovalHistoryPage': {
      const cursor=body.before;
      const validCursor=cursor===null||(cursor!==null&&typeof cursor==='object'&&!Array.isArray(cursor)
        &&Object.keys(cursor).length===2&&notificationCursorTime((cursor as Record<string,unknown>).occurredAt)
        &&id((cursor as Record<string,unknown>).requestId));
      return count===2&&validCursor
        ? [body.orgId,cursor===null?null:(cursor as Record<string,unknown>).occurredAt,cursor===null?null:(cursor as Record<string,unknown>).requestId] : null;
    }
    case 'swapCourseLessons':
      return count === 4 && id(body.courseId) && id(body.earlierLessonId) && id(body.laterLessonId) && body.earlierLessonId !== body.laterLessonId
        ? [body.orgId, body.courseId, body.earlierLessonId, body.laterLessonId] : null;
    case 'swapCourseLessonPair':
      return count === 4 && id(body.courseId) && id(body.earlierLessonId) && id(body.laterLessonId) && body.earlierLessonId !== body.laterLessonId
        ? [body.orgId, body.courseId, body.earlierLessonId, body.laterLessonId] : null;
    case 'candidatePage':
      return count === 5 && id(body.courseId) && typeof body.prefix === 'string' && /^[0-9a-f]{0,32}$/.test(body.prefix)
        && (body.status === 'all' || body.status === 'available' || body.status === 'enrolled' || body.status === 'inactive')
        && (body.after === null || id(body.after)) ? [body.orgId, body.courseId, body.prefix, body.status, body.after] : null;
    case 'studioQuizCatalogPage':
      return count === 3 && id(body.courseId) && (body.after === null || (body.after !== undefined && typeof body.after === 'object' && !Array.isArray(body.after)
        && Object.keys(body.after).length === 2 && label((body.after as Record<string, unknown>).title, 120) && id((body.after as Record<string, unknown>).quizId)))
        ? [body.orgId, body.courseId, body.after === null ? null : (body.after as { title: string }).title.trim(), body.after === null ? null : (body.after as { quizId: string }).quizId] : null;
    case 'studioLabCatalogPage':
      return count === 3 && id(body.courseId) && (body.after === null || (body.after !== undefined && typeof body.after === 'object' && !Array.isArray(body.after)
        && Object.keys(body.after).length === 2 && label((body.after as Record<string, unknown>).title, 120) && id((body.after as Record<string, unknown>).labId)))
        ? [body.orgId, body.courseId, body.after === null ? null : (body.after as { title: string }).title.trim(), body.after === null ? null : (body.after as { labId: string }).labId] : null;
    case 'studioLessonPage': {
      const after = body.after;
      if (count !== 3 || !id(body.courseId)) return null;
      if (after === null) return [body.orgId, body.courseId, null, null, null, null];
      if (after === undefined || typeof after !== 'object' || Array.isArray(after)) return null;
      const cursor = after as Record<string, unknown>;
      const keys = Object.keys(cursor).sort().join(',');
      const unpositioned = cursor.unpositioned;
      const position = cursor.outlinePosition;
      const createdAt = cursor.createdAt;
      if (keys !== 'createdAt,lessonId,outlinePosition,unpositioned' || typeof unpositioned !== 'boolean' || !id(cursor.lessonId)
        || typeof createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(createdAt)
        || (unpositioned ? position !== null : !Number.isInteger(position) || (position as number) < 1)) return null;
      return [body.orgId, body.courseId, unpositioned, position, createdAt, cursor.lessonId];
    }
    case 'candidates':
    case 'studioLessons':
    case 'studentCourseLessons':
    case 'studentCourseLessonsV2':
    case 'studioQuizzes':
    case 'studioQuizzesV2':
    case 'studioLabs':
    case 'studioLabsV2':
    case 'reviewQueue':
      return count === 2 && id(body.courseId) ? [body.orgId, body.courseId] : null;
    case 'reviewPage':
      return count === 3 && id(body.courseId) && (body.after === null || id(body.after))
        ? [body.orgId, body.courseId, body.after] : null;
    case 'reviewSearchPage':
    case 'reviewSearchPageV2':
      return count === 5 && id(body.courseId) && (body.after === null || id(body.after))
        && typeof body.status === 'string' && ['all', 'needs_review', 'awaiting_release', 'released'].includes(body.status)
        && typeof body.query === 'string' && body.query.length <= 120 && !body.query.includes('\u0000')
        ? [body.orgId, body.courseId, body.after, body.status, body.query.trim()] : null;
    case 'reviewLab':
      return count === 4 && id(body.submissionId) && Number.isInteger(body.score) &&
        typeof body.score === 'number' && body.score >= 0 && body.score <= 100 &&
        typeof body.feedback === 'string' && body.feedback.length <= 2000 && !body.feedback.includes('\u0000')
        ? [body.orgId, body.submissionId, body.score, body.feedback] : null;
    case 'reviewLabWithRubric': {
      if (count !== 4 || !id(body.submissionId) || !Array.isArray(body.rubricScores) || body.rubricScores.length < 1 || body.rubricScores.length > 10 ||
          typeof body.feedback !== 'string' || body.feedback.length > 2000 || body.feedback.includes('\u0000')) return null;
      const scores: { criterionId: string; score: number }[] = [];
      const seen = new Set<string>();
      for (const value of body.rubricScores) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        const item = value as Record<string, unknown>;
        if (Object.keys(item).length !== 2 || !id(item.criterionId) || !Number.isInteger(item.score) || typeof item.score !== 'number' || item.score < 0 || item.score > 100 || seen.has(item.criterionId)) return null;
        seen.add(item.criterionId);
        scores.push({ criterionId: item.criterionId, score: item.score });
      }
      return [body.orgId, body.submissionId, JSON.stringify(scores), body.feedback];
    }
    case 'releaseLab':
    case 'corrections':
      return count === 2 && id(body.submissionId) ? [body.orgId, body.submissionId] : null;
    case 'approveCorrection':
      return count === 3 && id(body.submissionId) && id(body.correctionId) ? [body.orgId, body.submissionId, body.correctionId] : null;
    case 'rejectCorrection':
      return count === 4 && id(body.submissionId) && id(body.correctionId) && label(body.reason, 500)
        ? [body.orgId, body.submissionId, body.correctionId, body.reason.trim()] : null;
    case 'proposeCorrection':
      return count === 6 && id(body.submissionId) && id(body.correctionId) && typeof body.score === 'number'
        && Number.isInteger(body.score) && body.score >= 0 && body.score <= 100
        && typeof body.feedback === 'string' && body.feedback.length <= 2000 && !body.feedback.includes('\u0000')
        && label(body.reason, 500)
        ? [body.orgId, body.submissionId, body.correctionId, body.score, body.feedback, body.reason.trim()] : null;
    case 'createLab':
      return count === 4 && id(body.courseId) && label(body.title, 120) && label(body.instructions, 2000)
        ? [body.orgId, body.courseId, body.title.trim(), body.instructions.trim()] : null;
    case 'createCodeLab':
      return count === 6 && id(body.courseId) && label(body.title, 120) && label(body.instructions, 2000) &&
        typeof body.language === 'string' && ['text', 'javascript', 'python', 'sql'].includes(body.language) &&
        typeof body.starterCode === 'string' && !body.starterCode.includes('\u0000') && Buffer.byteLength(body.starterCode, 'utf8') <= 65536
        ? [body.orgId, body.courseId, body.title.trim(), body.instructions.trim(), body.language, body.starterCode] : null;
    case 'createCodeLabWithCases': {
      if (count !== 7 || !id(body.courseId) || !label(body.title, 120) || !label(body.instructions, 2000) ||
          typeof body.language !== 'string' || !['text', 'javascript', 'python', 'sql'].includes(body.language) ||
          typeof body.starterCode !== 'string' || body.starterCode.includes('\u0000') || Buffer.byteLength(body.starterCode, 'utf8') > 65536 ||
          !Array.isArray(body.cases) || body.cases.length < 1 || body.cases.length > 20) return null;
      let total = 0;
      const cases: { label: string; input: string; expected: string; visibility: string }[] = [];
      for (const value of body.cases) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        const item = value as Record<string, unknown>;
        if (Object.keys(item).length !== 4 || !label(item.label, 120) || typeof item.input !== 'string' || item.input.includes('\u0000') ||
            typeof item.expected !== 'string' || item.expected.includes('\u0000') ||
            (item.visibility !== 'sample' && item.visibility !== 'private')) return null;
        const inputBytes = Buffer.byteLength(item.input, 'utf8'), expectedBytes = Buffer.byteLength(item.expected, 'utf8');
        if (inputBytes > 4096 || expectedBytes > 4096) return null;
        total += inputBytes + expectedBytes;
        if (total > 32768) return null;
        cases.push({ label: item.label.trim(), input: item.input, expected: item.expected, visibility: item.visibility });
      }
      return [body.orgId, body.courseId, body.title.trim(), body.instructions.trim(), body.language, body.starterCode, JSON.stringify(cases)];
    }
    case 'createLesson':
      return count === 4 && id(body.courseId) && label(body.title, 120) && label(body.content, 4000)
        ? [body.orgId, body.courseId, body.title.trim(), body.content.trim()] : null;
    case 'submitLab':
      return count === 3 && id(body.labId) && typeof body.content === 'string' && !body.content.includes('\u0000')
        && body.content.trim().length > 0 && Buffer.byteLength(body.content, 'utf8') <= 65536
        ? [body.orgId, body.labId, body.content] : null;
    case 'labSubmission':
    case 'labDraft':
    case 'studentLabStarter':
    case 'studioLabStarter':
    case 'studentLabSamples':
    case 'studioLabCases':
      return count === 2 && id(body.labId) ? [body.orgId, body.labId] : null;
    case 'saveLabDraft':
      return count === 4 && id(body.labId) && typeof body.content === 'string' && !body.content.includes('\u0000') &&
        Buffer.byteLength(body.content, 'utf8') <= 65536 && typeof body.version === 'number' && Number.isInteger(body.version) && body.version >= 0 && body.version < 2147483647
        ? [body.orgId, body.labId, body.content, body.version] : null;
    case 'submitVersionedLab':
      return count === 4 && id(body.labId) && typeof body.content === 'string' && !body.content.includes('\u0000') &&
        body.content.trim().length > 0 && Buffer.byteLength(body.content, 'utf8') <= 65536 && typeof body.version === 'number' &&
        Number.isInteger(body.version) && body.version >= 0 && body.version < 2147483647
        ? [body.orgId, body.labId, body.content, body.version] : null;
    case 'discardLabDraft':
      return count === 3 && id(body.labId) && typeof body.version === 'number' && Number.isInteger(body.version) && body.version >= 0 && body.version < 2147483647
        ? [body.orgId, body.labId, body.version] : null;
    case 'createCourse':
      return count === 2 && label(body.title, 120) ? [body.orgId, body.title.trim()] : null;
    case 'createQuiz': {
      const { courseId, title, prompt, options, correctIndex } = body;
      if (count !== 6 || !id(courseId) || !label(title, 120) || !label(prompt, 500) ||
          !Array.isArray(options) || options.length < 2 || options.length > 4 ||
          !options.every(option => label(option, 120)) ||
          typeof correctIndex !== 'number' || !Number.isInteger(correctIndex) ||
          correctIndex < 0 || correctIndex >= options.length) return null;
      const choices = options.map(option => String(option).trim());
      return new Set(choices).size === choices.length
        ? [body.orgId, courseId, title.trim(), prompt.trim(), choices, correctIndex]
        : null;
    }
  }
}

export async function workflow(request: Request, action: string) {
  try {
    const rejection = rejectRequest(request);
    if (rejection) return rejection;
    if (!Object.hasOwn(commands, action)) return reply(404, { error: 'not_found' });
    const command = action as keyof typeof commands;
    // Never allow publication while the deployed learner views still use v1.
    if (revisionCommands.has(command) && !lessonRevisionsEnabled) return reply(404, { error: 'not_found' });
    const body = await boundedJson(request, command === 'saveLabRevisionDraft' || command === 'createCodeLabWithCases' ? 640000 : command === 'submitLab' || command === 'submitVersionedLab' || command === 'saveLabDraft' || command === 'createCodeLab' ? 397312 : command === 'publishCompletionPolicy' || command === 'createLesson' || command === 'saveLessonRevisionDraft' ? 32768 : 4096);
    const params = fields(command, body);
    if (!params) return reply(400, { error: command==='manageCohortSession'?'session_invalid':'invalid_input' });
    const token = (await authorization(request))?.match(/^Bearer ([A-Za-z0-9._-]{1,8192})$/)?.[1];
    if (!token) return reply(401, { error: 'unauthorized' });
    if (!await quizCommands.takeBudget('preauth', null)) return reply(429, { error: 'rate_limited' });
    const actor = await verifyIdentity(token);
    if (!actor) return reply(401, { error: 'unauthorized' });
    const authorCommand = command === 'adminOrganisations' || command === 'adminOrganisationPage' || command === 'adminPersonAccessPage' || command === 'adminRevokePersonAccess' || command === 'adminRenewPersonEligibility' || command === 'adminSupportRequestPage' || command === 'respondSupportRequest' || command === 'studioCoursePage' || command === 'adminSetOrganisationStatus' || command === 'courses' || command === 'createCourse' || command === 'createQuiz' || command === 'enroll' || command === 'candidates' || command === 'createLab' || command === 'createLesson' || command === 'studioLessons' || command === 'studioLessonPage' || command === 'studioQuizzes' || command === 'studioLabs' || command === 'reviewQueue' || command === 'reviewPage' || command === 'reviewSearchPage' || command === 'reviewLab' || command === 'reviewLabWithRubric' || command === 'releaseLab' || command === 'corrections' || command === 'proposeCorrection' || command === 'approveCorrection' || command === 'rejectCorrection' || command === 'courseStaffPage' || command === 'courseStaffCandidatePage' || command === 'courseStaffHistoryPage' || command === 'manageCourseStaff';
    const approvalAdminCommand = command === 'adminSetOrganisationApproval' || command === 'adminOrganisationApprovalHistoryPage';
    const approvalAdminWrite = command === 'adminSetOrganisationApproval';
    if ((command === 'quizGradeReviewPage' || command === 'releaseQuizGrade' || command === 'correctionPage' || completionAuthorCommands.has(command) || authorCommand || approvalAdminCommand || command === 'candidatePage' || command === 'adminStatusHistory' || command === 'swapCourseLessons' || command === 'swapCourseLessonPair' || command === 'createCodeLab' || command === 'createCodeLabWithCases' || command === 'studioLabStarter' || command === 'studioLabCases' || authorRevisionCommands.has(command) || authorQuizRevisionCommands.has(command) || authorLabRevisionCommands.has(command)) && !actor.mfa) return reply(403, { error: 'mfa_required' });
    // Attempt start uses the read budget so starting a quiz cannot consume its last submission slot.
    const budget = command === 'adminSetOrganisationStatus' || command === 'adminRevokePersonAccess' || command === 'adminRenewPersonEligibility' || command === 'createSupportRequest' || command === 'respondSupportRequest' || command === 'createCourse' || command === 'createQuiz' || command === 'enroll' || command === 'createLab' || command === 'createLesson' || command === 'completeLesson' || command === 'submitLab' || command === 'submitVersionedLab' || command === 'saveLabDraft' || command === 'discardLabDraft' || command === 'reviewLab' || command === 'reviewLabWithRubric' || command === 'releaseLab' || command === 'proposeCorrection' || command === 'approveCorrection' || command === 'rejectCorrection' || command === 'manageCourseStaff' || command === 'markStudentNotificationsRead' ? 'submit' : 'read';
    const revisionWrite = command === 'saveLabRevisionDraft' || command === 'publishLabRevision' || command === 'saveQuizRevisionDraft' || command === 'publishQuizRevision' || command === 'saveQuizAttemptPolicy' || command === 'swapCourseLessons' || command === 'swapCourseLessonPair' || command === 'createCodeLab' || command === 'createCodeLabWithCases' || command === 'saveLessonRevisionDraft' || command === 'publishLessonRevision' || command === 'completeLessonRevision';
    if (!await quizCommands.takeBudget(revisionWrite || approvalAdminWrite || command === 'manageCohortSession' || command === 'manageCohort' || command === 'createCohortInvitation' || command === 'revokeCohortInvitation' || command === 'acceptCohortInvitation' || command === 'issueCompletion' || command === 'issueCompletionAssigned' || command === 'assignCompletionPolicy' || command === 'releaseQuizGrade' || command === 'publishCompletionPolicy' ? 'submit' : budget, actor.subject)) return reply(429, { error: 'rate_limited' });
    const { rows } = await query(commands[command], [actor.subject, ...params]);
    if (command === 'studentAccountSummary') return reply(200, { result: { ...rows[0].result, email: actor.email } });
    if (command === 'createCohortInvitation') {
      const rawToken = (body as Record<string, unknown>).token as string;
      const inviteUrl = `${appOrigin()}/studio#cohort-invite=${rawToken}`;
      return reply(200, { result: { ...rows[0].result, inviteUrl } });
    }
    return reply(200, { result: rows[0].result });
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === '42501') return reply(403, { error: 'not_permitted' });
    if (code === '22023') return reply(400, { error: action==='manageCohortSession'?'session_invalid':'invalid_input' });
    if (code === 'P6321') return reply(409, { error: 'completion_policy_changed' });
    if (code === 'P6322') return reply(409, { error: 'completion_requirements_unmet' });
    if (code === 'P6323') return reply(409, { error: 'completion_assignment_changed' });
    if (code === 'P6401') return reply(409, { error: 'quiz_attempt_limit_reached' });
    if (code === 'P6371') return reply(409, {error:'timetable_changed'});
    if ((code === '55000'||code==='23505') && action==='manageCohortSession') return reply(409,{error:'session_conflict'});
    if ((code === '55000' || code === '23505') && action === 'manageCohort') return reply(409, { error: 'cohort_conflict' });
    if ((code === '55000' || code === '23505') && action === 'manageCourseStaff') return reply(409, { error: 'course_staff_conflict' });
    if ((code === '55000' || code === '23505') && (action === 'createCohortInvitation' || action === 'revokeCohortInvitation')) return reply(409, { error: 'cohort_invitation_conflict' });
    if (code === '55000' && (action === 'reviewLab' || action === 'reviewLabWithRubric')) return reply(409, { error: 'review_conflict' });
    if (code === '55000' && (action === 'createSupportRequest' || action === 'respondSupportRequest')) return reply(409, { error: 'support_request_conflict' });
    if (code === '55000' && action === 'publishCompletionPolicy') return reply(409, { error: 'completion_policy_conflict' });
    if (code === '55000' && action === 'assignCompletionPolicy') return reply(409, { error: 'completion_policy_conflict' });
    if (code === '55000' && action === 'releaseQuizGrade') return reply(409, { error: 'quiz_grade_unavailable' });
    if (code === '55000' && (action === 'saveLabRevisionDraft' || action === 'publishLabRevision')) return reply(409, { error: 'lab_revision_conflict' });
    if (code === '55000' && (action === 'saveQuizRevisionDraft' || action === 'publishQuizRevision')) return reply(409, { error: 'quiz_revision_conflict' });
    if (code === '55000' && action === 'saveQuizAttemptPolicy') return reply(409, { error: 'quiz_attempt_policy_conflict' });
    if (code === '55000' && action === 'swapCourseLessons') return reply(409, { error: 'lesson_order_conflict' });
    if (code === '55000' && action === 'swapCourseLessonPair') return reply(409, { error: 'lesson_order_conflict' });
    if (code === '55000') return reply(409, { error: action === 'saveLessonRevisionDraft' || action === 'publishLessonRevision' || action === 'completeLessonRevision' ? 'revision_conflict' : action === 'adminSetOrganisationApproval' ? 'approval_conflict' : action === 'adminSetOrganisationStatus' ? 'status_conflict' : action === 'adminRevokePersonAccess' ? 'access_conflict' : action === 'adminRenewPersonEligibility' ? 'eligibility_conflict' : action === 'enroll' ? 'enrollment_unavailable' : action === 'saveLabDraft' || action === 'discardLabDraft' || action === 'submitVersionedLab' ? 'draft_conflict' : 'submission_unavailable' });
    const detail = error as { name?: unknown; code?: unknown; status?: unknown };
    const safe = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(value) ? value : undefined;
    console.error('Workflow service failure', JSON.stringify({ action: Object.hasOwn(commands, action) ? action : 'unknown',
      name: safe(detail?.name), code: safe(detail?.code), status: typeof detail?.status === 'number' ? detail.status : undefined }));
    return reply(503, { error: 'temporarily_unavailable' });
  }
}
