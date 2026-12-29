# v6.7 — student quiz attempt status

Builds on [v6.6](CHECKPOINT_v6_6.md). Students can distinguish not-started, in-progress, closed and submitted quizzes, see the deadline for an open attempt, and recover their own submission receipt after a reload. One attempt and the existing 30-minute rule remain in force. The database decides whether a submission is timely. The client estimates the deadline from the server clock.

Only active enrolled students can see their own published quiz state and receipt. The projection excludes selected options, scores, answer keys and other students' attempts. Existing quiz commands remain available. The additive migration was verified only on the pinned synthetic project.

From `C:\2. E Drive\Entrepreneurship`, the feature-enabled build and typecheck passed, as did [31 Node tests](../../evidence/v67-final-node.tap), [368 pgTAP assertions](../../evidence/v67-final-docker.tap) and [24 concurrency tests](../../evidence/v67-final-concurrency.tap).

The [synthetic browser run](../../evidence/v67-verified-browser.log) exited zero. It exercised real staff MFA, staff publication, the student workspace switch, lesson progress, quiz status and submission, lab submission, and receipt reload. The [full hosted suite](../../evidence/v67-verified-hosted.log) exited zero with 189 successful checks, including verification that the exact disposable TOTP factor was absent after cleanup. The [separate fixture audit](../../evidence/v67-verified-audit.log) reported zero disposable workflow users, smoke factors, browser labs, quizzes, lessons and organisations. Intentional preview and smoke accounts were retained.

The browser harness now selects the configured organisation explicitly and locates the workspace control by its form and role. It logs the failing stage safely. The hosted harness verifies the outcome of TOTP unenrollment by reading the exact factor, records regression errors separately from cleanup errors, and retries explicit temporary failures once for named reads or password-only sign-in. Existing application rate limits and mutation behavior remain in force.
