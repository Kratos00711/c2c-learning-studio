import test from 'node:test';
import assert from 'node:assert/strict';
import { sendWorkflow, WorkflowHttpError } from './workflow-http.ts';

test('uncertain write outcomes tell the user to check before retrying', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('connection failed'); };
    await assert.rejects(sendWorkflow('workflow/createCourse', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/courses', {}), /temporarily unavailable/);
    globalThis.fetch = async () => Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
    await assert.rejects(sendWorkflow('workflow/submitLab', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/submitVersionedLab', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/saveLabDraft', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/adminSetOrganisationStatus', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/adminRenewPersonEligibility', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/createCodeLab', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/createCodeLabWithCases', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/createSupportRequest', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/respondSupportRequest', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/manageCourseStaff', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/startQuizV2', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/saveQuizRevisionDraft', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/publishQuizRevision', {}), /could not confirm.*Check before trying again/);
    await assert.rejects(sendWorkflow('workflow/saveQuizAttemptPolicy', {}), /could not confirm.*Check before trying again/);
    for (const action of ['saveLessonRevisionDraft', 'publishLessonRevision', 'completeLessonRevision','manageCohort']) {
      await assert.rejects(sendWorkflow(`workflow/${action}`, {}), /could not confirm.*Check before trying again/);
    }
    globalThis.fetch = async () => Response.json({error:'cohort_conflict'},{status:409});
    await assert.rejects(sendWorkflow('workflow/manageCohort',{}),/Cohort changed.*Reload/);
    globalThis.fetch = async () => Response.json({ error: 'revision_conflict' }, { status: 409 });
    await assert.rejects(sendWorkflow('workflow/publishLessonRevision', {}), /lesson or draft changed/);
    globalThis.fetch = async () => Response.json({ error: 'status_conflict' }, { status: 409 });
    await assert.rejects(sendWorkflow('workflow/adminSetOrganisationStatus', {}), /conflicts.*Refresh/);
    globalThis.fetch = async () => Response.json({ error: 'support_request_conflict' }, { status: 409 });
    await assert.rejects(sendWorkflow('workflow/respondSupportRequest', {}), /support request changed elsewhere.*Refresh/);
    globalThis.fetch = async () => Response.json({ error: 'quiz_attempt_policy_conflict' }, { status: 409 });
    await assert.rejects(sendWorkflow('workflow/saveQuizAttemptPolicy', {}), /attempt policy changed.*Reload/);
    globalThis.fetch = async () => Response.json({ error: 'course_staff_conflict' }, { status: 409 });
    await assert.rejects(sendWorkflow('workflow/manageCourseStaff', {}), /course team changed.*Reload/);
    globalThis.fetch = async () => Response.json({ error: 'quiz_attempt_limit_reached' }, { status: 409 });
    await assert.rejects(sendWorkflow('workflow/startQuizV2', {}), /attempt limit.*reached/);
    globalThis.fetch = async () => Response.json({ error: 'not_permitted' }, { status: 403 });
    await assert.rejects(sendWorkflow('workflow/submitLab', {}), /do not have permission/);
    await assert.rejects(sendWorkflow('workflow/reviewPage', {}), error => error instanceof WorkflowHttpError && error.status === 403);
    globalThis.fetch = async () => Response.json({ result: 'ok' });
    assert.deepEqual(await sendWorkflow('workflow/submitLab', {}), { result: 'ok' });
  } finally { globalThis.fetch = original; }
});
