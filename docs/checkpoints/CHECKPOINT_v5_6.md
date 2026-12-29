# Venture v5.6 lessons and progress

Assigned authors with MFA can publish immutable text lessons to a course. Active enrolled students can view their lessons and mark them complete; completion is self-reported, not proof of attendance or course completion. Publication and completion produce separate transactional audit events. Completion retries are idempotent. Tenant checks and lifecycle locks protect authoring and completion against concurrent permission or enrolment revocation. The gateway cannot directly mutate lesson or progress tables.

The synthetic hosted end-to-end run passed 109 checks, including lesson publication, enrolment and tenant isolation, retries, audit records and concurrent revocation. [Hosted evidence](../../evidence/supabase-v56-lessons.txt)

The fresh disposable Docker PostgreSQL harness passed 99 pgTAP assertions, including ten new lesson tests; the seven database concurrency tests passed. The 20 gateway tests, TypeScript check and application build passed. [Docker evidence](../../evidence/postgresql-v56-docker.tap), [concurrency evidence](../../evidence/postgresql-v56-concurrency.tap). The local Docker VM required restoration of a missing BIOS file before the run. Synthetic fixtures and the disposable test container were cleaned up.

Lessons are bounded text and limited to 100 results per list; editing, versioned lesson revisions, pagination and formal course completion criteria are not implemented. No production database was changed and no paid infrastructure was provisioned. The Supabase security advisor connector was unavailable in the preceding checkpoint; this work is not an independent security audit.
