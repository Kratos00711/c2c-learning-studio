# Checkpoint v6.57 — public About and Contact routes

Builds on [v6.56](CHECKPOINT_v6_56.md). This checkpoint finishes the public About and Contact destinations from the imported c2c design and connects the landing page's About and Contact chapters to those routes.

## Implemented

- Added `/about` with truthful descriptions of the learner, organisation, and platform-admin workspaces, current learning and review flows, and the distinction between self-marked lesson progress and verified course completion.
- Added `/contact` with the existing private workspace support path and accurate account-access guidance. The page does not promise anonymous contact or public email support that the prototype does not provide.
- Connected the home story's About and Contact actions to their public routes, and connected the Contact page to the signed-in workspace.
- Fixed the home story navigation callback to honor its requested destination; previously it sent every action to `/studio`.
- Extended the real-browser preview regression to exercise both routes and their navigation, and run WCAG 2.1 AA axe checks on both pages and the home Contact section.

## Verification

- `npm test`: **56 passed, 0 failed**.
- `npm run typecheck`: passed.
- `NEXT_PUBLIC_LESSON_REVISIONS=true npm run build`: passed; `/about` and `/contact` are generated as static routes.
- `npm run preview:browser`: passed against the synthetic preview configuration. It verified About and Contact navigation, axe checks for both public pages and the Contact chapter, and the route from Contact to `/studio`, then continued through the existing full student, organisation, and platform-admin browser regression.
- The browser regression used synthetic credentials only. It did not write production data or create paid resources.

## Scope and limits

This adds public product information and directions to existing support. Password-recovery email delivery still needs a synthetic mailbox and callback URL, as recorded in v6.56. This checkpoint does not claim the broader launch-readiness objective is complete.
