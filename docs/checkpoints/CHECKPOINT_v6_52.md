# Checkpoint v6.52 — signed-in account settings

Builds on [v6.51](CHECKPOINT_v6_51.md). Signed-in users can reach their account email, active role, current-session MFA status, password recovery request, and sign-out from the workspace account panel.

## Implemented

- Added a reset-password action to the signed-in account panel. It pre-fills the email returned by the verified workspace access response and opens the existing generic recovery flow. No recovery email is sent until the user submits that form.
- Removed the sign-in form from an already active workspace. Sign-in and password recovery are available when signed out; active users get account actions instead.
- Sign-out now clears the visible active workspace only after the server confirms sign-out. Failed requests keep the active workspace available for retry.
- Preserved the unsaved-work confirmation before sign-out or workspace changes.
- Added a stable workspace-access form ID for browser selectors and fixed browser fixtures to close the status-history dialog before changing workspace.
- Enabled the lesson-revision feature flag for the preview regression build; the browser suite now runs against the feature set it asserts.

## Verification

- `npm test`: **48 passed, 0 failed**.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run preview:browser`: exited 0. It covered public and portal accessibility checks, desktop/mobile states, student and organisation navigation, lab editor, notifications, the signed-in account reset request with a simulated API response, unsaved-change protection, workspace access and sign-out.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run preview:admin-browser`: exited 0. It covered organisation support submission, platform-admin response, requester-visible response, organisation status history, and disposable fixture cleanup.
- Both browser tests used only synthetic preview credentials and fixtures. No recovery email was sent. The real recovery link flow remains unverified pending an explicitly authorized synthetic mailbox.

No production database or paid resource was used.
