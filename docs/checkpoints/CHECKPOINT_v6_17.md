# v6.17 — open a course from Today

Builds on [v6.16](CHECKPOINT_v6_16.md). Students can open a specific enrolled course from its Today dashboard card. The course ID selects the existing authorised outline endpoint, including when course titles match. Back to courses opens the normal enrolled-course list.

The [build](../../evidence/v617-course-build.log) and [Node tests](../../evidence/v617-course-node.tap) passed. An [isolated browser check](../../evidence/v617-course-isolated-browser.log) verified duplicate-title course selection and return navigation using simulated responses. Two full synthetic browser attempts did not reach the new check: the [first](../../evidence/v617-course-browser.log) failed during dashboard recovery and the [second](../../evidence/v617-course-browser-rerun.log) received a 503 during the admin MFA-denial check. No database migration was made.

The subsequent [browser run](../../evidence/v617-course-browser-final.log) reached the new check and found a test setup error: the dashboard was already active, so the mocked course list was not reloaded. After fixing that setup, the [full browser rerun](../../evidence/v617-course-browser-fixed.log) passed with real synthetic student, staff and admin authentication. Its duplicate-title course navigation uses simulated course responses. One transient labs-read 503 was logged during the otherwise successful run.
