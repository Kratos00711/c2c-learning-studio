# Checkpoint v6.49 — quiz grade notifications

Builds on [v6.48](CHECKPOINT_v6_48.md). The student in-app notification feed now includes a quiz grade release alongside existing lab releases and approved lab grade corrections.

## Implemented

- Projects a `quiz_grade_released` event from the existing release and submitted-attempt rows. No duplicate event table or score copy was added.
- Shows the quiz and course titles, release time, and read state. The feed does not reveal the score, chosen option, answer key, prompt, reviewer feedback, or other learners.
- Keeps the read watermark, exclusive microsecond timestamp cursor, 25-item keyset page, authenticated subject check, active organisation and enrollment checks, and server-only gateway access.
- Gives the notification function owner only the attempt, release, and quiz-title columns it needs. It has no access to answer or score columns.
- Added a disposable PostgreSQL regression, hosted synthetic workflow coverage, and browser UI coverage for the new event.

## Verification

- Fresh disposable Docker PostgreSQL harness: `run_tests.sh` exited 0, including all **25** assertions in `tests/033_student_quiz_notifications.sql` and all existing SQL suites.
- `npm test`: **47 passed**.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- Applied the allowlisted v6.49 migration to `venture-synthetic-dev`; the migration runner verified the exact synthetic project reference and marker.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run smoke:synthetic -- --password --totp --workflow`: exited 0. The real hosted synthetic workflow released a quiz grade, returned its notification, rejected an unknown event cursor, and cleaned its disposable fixtures.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run preview:browser`: passed the student notification UI, mark-read behavior, mobile layout, and accessibility checks with controlled notification responses.
- `npm run preview:verify`: passed its hosted synthetic workflow and removed its disposable submission fixture.

No production database, paid infrastructure, or real-user account was used. Broader launch work remains open. The separate v6.48 password-recovery email flow still needs an explicitly authorized synthetic mailbox and hosted reset-link exercise.
