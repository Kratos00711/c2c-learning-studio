# Checkpoint v6.54 — hosted MFA enrollment regression

Builds on [v6.53](CHECKPOINT_v6_53.md). Fixed the hosted Supabase Auth TOTP enrollment response validation and extended the synthetic regression harness to exercise the app's self-service route end to end.

## Implemented

- Aligned enrollment parsing with the installed Supabase Auth response contract: factor creation returns `type: "totp"`, and its response does not include a factor `status`. User factor listings still provide status for ownership and pending-factor checks.
- Updated the synthetic smoke harness to enroll and verify through `/api/auth/mfa`, then sign in through the real app with a fresh TOTP code. It begins only if the designated synthetic test account has zero factors and removes/verifies absence of all TOTP factors created by the test in `finally` cleanup.
- Added bounded safe diagnostics for authenticator route failures without recording setup secrets or request payloads.

## Verification

- `npm test`: **56 passed, 0 failed**.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- `npm run smoke:synthetic`: exited 0. It covered hosted password access, RLS/tenant boundaries, real app-route MFA enrollment and verification, MFA sign-in, admin authorization, revocation, and synthetic cleanup.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run smoke:synthetic -- --workflow`: exited 0. It additionally covered course/lesson/quiz/lab flows, reviews and grade correction, revisions, completions, cohorts, timetable, support, concurrency-sensitive permissions, and disposable fixture cleanup. The harness waited for its own synthetic per-user rate-limit windows when required.
- Supabase Auth factor cleanup reported verified; the dedicated synthetic user started with zero factors and ended with zero factors. No production system was accessed.

## Remaining hosted gate

Real password recovery email delivery and password update still require a synthetic mailbox and configured callback URL. The hosted MFA setup and sign-in path is now verified against the synthetic project.
