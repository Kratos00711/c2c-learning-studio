# Venture v4.5 course enrollment

The synthetic Course Studio lets an MFA-authenticated author enroll an active, eligible organisation member into an assigned course using the student's person ID. An operator provisions people, organisation memberships and author permissions. Existing inactive enrollments require an administrator to review them.

Enrollment is atomic with an audit event. Retrying an active enrollment returns an already-enrolled result. Cross-tenant, self-enrollment, unauthorised and unassigned-course requests are denied.

The versioned migration has been applied only to the Free synthetic project. The Next.js build and 20 gateway tests passed. The hosted two-user workflow passed 37 HTTP checks, including enrollment, duplicate retry, quiz submission and denied access. The test resets its synthetic author rate bucket between phases. [Hosted test output](../../evidence/supabase-enrollment-smoke.txt)

Release gates remain closed. See [v4.4](CHECKPOINT_v4_4.md) for the existing course and quiz workflow.
