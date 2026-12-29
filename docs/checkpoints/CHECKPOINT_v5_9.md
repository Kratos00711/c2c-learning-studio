# Venture v5.9 Course Studio lesson library

An author with MFA can load published text lessons for an assigned course in Course Studio. The result contains only lesson identifiers, titles and content. Access is restricted to the current subject's active author membership and course assignment, and the listing is limited to 100 lessons. Student progress and private quiz answers are not included. Lessons remain immutable; editing and versioned revisions are not implemented by this checkpoint.

The full synthetic hosted HTTP workflow completed 124 checks. It verified assigned access, immediate author revocation, denial for students, an actual unassigned course lesson and an actual separate-tenant lesson, as well as existing quiz, lesson, lab and grade workflows. [Hosted evidence](../../evidence/supabase-v59-lessons.txt) The disposable workflow accounts and main-account test MFA factor were absent after cleanup.

A fresh local Docker PostgreSQL run passed 113 pgTAP assertions, including five studio lesson access checks, and the separate seven concurrency tests passed. The 20 gateway tests, TypeScript check and Next.js build passed. [Docker evidence](../../evidence/postgresql-v59-docker.tap), [concurrency evidence](../../evidence/postgresql-v59-concurrency.tap) The hosted workflow exercises the built HTTP application; it is not an automated browser interaction test.

Only the designated synthetic project was changed. Production was not touched and no paid infrastructure was provisioned. The Supabase security advisor connector was not signed in, so its report was unavailable. This checkpoint is not an independent security audit or a production release.
