# Venture v5.5 workflow lifecycle coordination

Course creation, quiz and lab publication, enrolment, quiz start and quiz submission now lock the relevant organisation, people, membership, staff, enrolment and quiz rows and recheck authorization after waiting. Quiz submission retains its attempt lock and existing idempotent grading and audit behavior. Synthetic operator onboarding also locks the Auth user while checking confirmation, deletion and ban status. The functions retain restricted owner roles, private schemas and tenant checks.

The final synthetic hosted end-to-end run passed 96 checks, including races against Auth user bans, author permission removal, student membership or enrolment revocation, and quiz unpublication. It also exercised lab submission, review, release and correction workflows, MFA and tenant isolation. [Hosted evidence](../../evidence/supabase-v55-lifecycle.txt)

The fresh disposable Docker harness passed 89 pgTAP assertions and applied all migrations; the separate database concurrency suite passed seven tests. The 20 gateway tests and TypeScript check passed. [Docker evidence](../../evidence/postgresql-v55-docker.tap), [concurrency evidence](../../evidence/postgresql-v55-concurrency.tap). Synthetic fixtures were cleaned up. The Supabase security advisor was unavailable because its connector was not signed in.

The tests establish the covered interleavings, not every possible race. Administrative multi-row mutations must follow compatible lock ordering; transactionally coordinating external Auth session revocation with an already authorized in-flight database command remains outside this checkpoint. Only the designated synthetic development project was changed; production was not touched and no paid infrastructure was provisioned.
