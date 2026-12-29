# Student quiz attempt status — work in progress

Historical notes. Verification later passed and is recorded in [docs/checkpoints/CHECKPOINT_v6_7.md](../../checkpoints/CHECKPOINT_v6_7.md).

This is not a completed checkpoint. The current workflow allows one attempt per learner and quiz, with a 30-minute deadline after first start. A student-facing status view must reflect that existing rule rather than imply retakes or multiple attempts.

The planned additive read command returns only the current learner's enrolled, published quizzes and attempt metadata: not started, in progress, closed, or submitted; deadline and submission receipt where applicable. It must never expose selected options, scores, answer keys, other learners' attempts or other tenants' records. The database remains authoritative for deadlines and submissions. Existing commands and data remain unchanged.

Local Docker, multi-session lifecycle tests and synthetic HTTP/browser tests are required before this feature is treated as complete. Use only the pinned synthetic project; no production or paid infrastructure.

The additive migration has been applied only to the pinned synthetic project. The fresh local Docker suite recorded 368 pgTAP assertions and 24 concurrency tests (`evidence/postgresql-quiz-status-final.tap`, `evidence/postgresql-quiz-status-concurrency.tap`); the build and 31 Node tests passed. Browser and hosted regression verification remain in progress. The client uses a server-relative deadline estimate to reduce initial device-clock skew, while the database remains authoritative.

## Verification after moving the workspace

The working copy is now `C:\2. E Drive\Entrepreneurship`. Git reported no missing tracked files. The Figma ZIP passed its archive integrity check and both copies of the learning guide had the same hash. A fresh build and all 31 Node tests passed from the new location. Docker Desktop initially rejected the old `E:\Entrepreneurship` file share. Once the engine came up, a disposable cluster passed all 368 pgTAP assertions and the 24 lifecycle concurrency tests. See [SQL](../../../evidence/v67-relocated-docker-rerun.tap) and [concurrency](../../../evidence/v67-relocated-concurrency-rerun.tap).

Supabase Auth and the gateway role passed the connection check. The first browser run published the disposable lesson, quiz and lab as staff, then timed out around the student workspace switch and cleaned up its fixtures. The browser test now selects the configured student organisation explicitly and reports each workspace-switch step separately. The next browser run timed out earlier at staff MFA. Both logs are under `evidence/v67-relocated-browser*.log`. A current-browser pass is still required before closing v6.7.

The first full hosted run encountered a transient password sign-in fetch error. The rerun passed 49 checks, including real password and TOTP sign-in, then exited nonzero at the disposable TOTP unenrollment assertion. The subsequent read-only audit found zero factors on the smoke-test user and zero disposable browser labs, quizzes, lessons and organisations. The hosted suite still needs a clean full run. See [hosted rerun](../../../evidence/v67-relocated-hosted-rerun.log) and [fixture audit](../../../evidence/v67-relocated-fixture-audit.log).
