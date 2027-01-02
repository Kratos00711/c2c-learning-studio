# Development checkpoint v6.78 — responsive portal accessibility baseline

The signed-in synthetic student, organisation and platform-admin portals now have a repeatable desktop, tablet and mobile browser baseline. The capture checks each current navigation screen for horizontal overflow, visible unfinished loading states and WCAG 2.1 A/AA accessibility findings.

## Evidence

- `npm run capture:portal-baselines`: passed 42 role-screen-viewport combinations across 14 portal screens and three viewport sizes (1440×900, 768×1024 and 390×844).
- Playwright used headless Microsoft Edge and axe-core tags `wcag2a`, `wcag2aa`, `wcag21a` and `wcag21aa`. All 42 scans reported zero violations and all 42 pages fit their viewport width.
- Captures were taken only after visible loading/working/updating statuses settled. A 20-second UI settling wait prevents an in-flight course request from being mistaken for a finished screen.
- The run found an invalid definition-list grouping on Student Account. The eligibility explanation is now inside its corresponding `<dd>` and the screen passes axe.
- Screenshot and measurement output is generated under ignored local `evidence/v678-portal-visual-baselines/`; it contains synthetic account state and is not committed.
- `npm run preview:verify`: passed real synthetic sign-in, role checks, course/lab visibility, draft save/discard/version conflicts, source submission, cross-tenant denial and exact fixture cleanup.
- `npm test`: 66/66 passed. `npm run typecheck` and `npm run build` passed.

## Limits

This is a browser and accessibility baseline for the currently implemented portals, not proof of complete Figma visual parity, screen-reader usability, touch-target quality, keyboard coverage of every workflow, real-user acceptance, security certification or launch readiness. The synthetic project only was used; no production database or paid infrastructure was touched.
