# c2c: Figma-to-product workflow and roadmap

Status: planning baseline; 20 December 2026. The Figma Make project “Build Venture Studio” is the agreed visual direction. This document does not certify features or tests as complete.

## 1. What was inspected

- Figma Make browser preview, project brief and source export. The user-provided `code.zip` passed an archive integrity/path/symlink check and was extracted to `design-reference/figma-make-original` without overwriting existing application code. The source includes `App.tsx`, `portal.tsx`, `public.tsx`, `story.tsx`, `theme.tsx`, `ui.tsx`, `index.css` and Vite configuration. A targeted source review identified simulated login and in-memory portal data; the entire export, dependency licenses and build tooling have not been independently audited.
- The prototype identifies its portal data and login as simulated; changes reset on refresh. Its generated build/test claims have not been independently rerun here.
- Local repository: v5.9 checkpoint, v6.0 work-in-progress notes, Next.js package manifest, workflow command routing, workspace routes and migration inventory. This was a targeted review, not an exhaustive audit of every file.

## 2. Visual contract

Preserve c2c wordmark and command-prompt logo, editorial code-editor aesthetic, solid colors, asymmetric layouts, sidebar, theme wave and scroll-driven console story. No gradients, glass effects, purple, rainbow or generic feature-card grid. Maintain light/dark themes, keyboard navigation, reduced-motion behavior, responsive layout and sufficient contrast. Search shortcut is `/`, except while typing. Keep Jobs, Events and Credentials visibly unavailable until actually implemented.

| Token | Light | Dark |
|---|---|---|
| Background | `#F4F1E8` | `#0B0F0D` |
| Surface | `#FFFFFF` | `#131917` |
| Ink | `#101412` | `#EEF2EE` |
| Muted | `#5B635E` | `#98A39C` |
| Line | `#DAD5C8` | `#243029` |
| Accent | `#12B76A` | `#3DDC97` |
| Accent text | `#0A7A47` | `#3DDC97` |
| Highlight | `#FFD23F` | `#FFD23F` |

Heading font Bricolage Grotesque; body DM Sans; code JetBrains Mono. Preserve the prototype's 8-point spacing, panel/control radii, desktop/tablet/mobile behavior, smooth wave and accessible motion alternative. Verify actual source, color contrast, licensing and deployed font fallback before treating these specifications as validated implementation.

## 3. One end-to-end product workflow

1. Visitor discovers c2c on the story-driven home page, reads About and submits an invitation request when that workflow exists.
2. Operator reviews an organisation and member eligibility, grants the appropriate scoped role, and issues an invitation. These operator flows need product and security work.
3. User signs in; staff and admins complete MFA. Server verifies the identity, membership and current status on every protected operation. Workspace switcher shows only workspaces the user may access.
4. Author selects an assigned organisation/course, creates a course and adds ordered lessons, quizzes and labs. Drafts, publishing and immutable versioned revisions require new work. Students see only the published version they are entitled to access.
5. Organisation enrolls eligible students. A student opens Today, Learn and Practice, reads lessons and optionally marks progress; the UI labels that progress self-reported. Student submits quiz answers or lab work through server-side commands.
6. Reviewer opens only their authorised course queue, reviews a submission, records feedback and score, and releases it. Student sees only released feedback. Corrections follow propose → independent authorised approve/reject, with recorded reasons and concurrency-safe state transitions.
7. Completion is calculated from explicit versioned assessment rules, with private issue records and current satisfaction checks in v6.32; self-marked lesson progress alone is not a completion award. Credentials and public verification stay unavailable until a separate approved design exists.
8. Author and operator use scoped reports and audit views. Revocations, suspensions and corrections take effect server-side; support, retention and restore follow approved operational processes.

## 4. Existing implementation vs gaps

The current checkpoint is [v6.13](../checkpoints/CHECKPOINT_v6_13.md). The repository contains Next.js, React, TypeScript, Supabase Auth/Postgres, a server-only database gateway and scoped SQL commands. Existing code covers workspace discovery and screen search, authentication/MFA checks, course creation, student enrollment, quizzes with attempt status, versioned lessons and self-marked progress, text lab submission, review, release and correction proposal/approval/rejection. See the checkpoint files for executed evidence.

The synthetic preview supports student, staff and admin sign-in. See [Synthetic preview](../development/SYNTHETIC_PREVIEW.md) for login instructions. `/studio` includes student Today/Learn/Practice/Feedback plus a signed-in account summary, organisation Overview/Build/People/Review and platform admin Organisations with read-only status history. The account summary shows the verified Auth email and session MFA state after successful workspace access (v6.44); it does not edit profiles or recover accounts. Students can recover their quiz receipts and their submitted lab source and receipts from the relevant screens. Actual execution of student code and the planned Figma screens remain future work. [v6.0 work in progress](../archive/wip/WORK_IN_PROGRESS_v6_0.md) records the earlier integration phase.

Figma's Student Today/Learn/Practice/Feedback/Me and Studio Overview/Build/People/Review/Insights/Settings are presentation targets. Admin Orgs/People and eligibility/Support/Audit/Settings are explicitly planned mock screens. Compare each screen and every button to the code and actual API response before enabling it. Lesson drafts, versioned publications and an author-only history view have synthetic checkpoints in `docs/checkpoints/CHECKPOINT_v6_1.md` and `docs/checkpoints/CHECKPOINT_v6_2.md`; lesson history pagination is available in v6.11. Shared quiz drafts and immutable editions are implemented in v6.27; lab drafts and editions are implemented in v6.28. Read-only historical quiz/lab content inspection is implemented in v6.29. Explicit quiz score release and course-scoped student result pages are implemented in v6.31; attempt/receipt APIs still do not expose unreleased scores. Versioned completion criteria authoring/history and enrolled-student display are implemented in v6.30; learner evaluation, immutable private issuance and current satisfaction after approved corrections are implemented in v6.32 (see COURSE_COMPLETION_DESIGN.md). Completion criteria selection now uses paginated quiz/lab catalogs and preserves selections across pages in v6.46. Scoped staff completion insights, paginated learner search and private issue inspection are implemented in v6.33. Student Learn enrolled-course pagination and literal server title/ID search beyond the first 100 courses are implemented in v6.34; legacy dashboard lists and legacy lesson outlines retain their 100-item limits. Modern ordered lesson pagination, page-boundary reader navigation and authorized focused dashboard lessons are implemented in v6.35. Lesson search/progress filters still apply only to loaded lessons. Enrollment-specific policy assignment remains open. Edition retirement, family-wide attempt policies and other content lifecycle controls remain open. Course-level cohort create/rename/archive/restore and enrolled-member management are implemented in v6.36 (see [cohort design](../design/COURSE_COHORTS.md)). Course Studio quiz and lab catalogs have tenant-scoped, assigned-author cursor pagination in v6.45 (see [assessment catalog design](../design/STUDIO_ASSESSMENT_PAGINATION.md)); other remaining 100-item lists still need review and pagination. Contact/invite, notifications, deadlines, cohort scheduling, broader staff analytics, file upload, executable labs and many admin screens need new implementation or product decisions. Do not claim they already work.

## 5. Target technical architecture

```text
Browser: c2c design, routes, forms, accessible components
    | authenticated requests; no database credentials
    v
Next.js application: session/auth, validation, rate limits, API/BFF
    | verified actor + explicit organisation/course context
    v
Restricted server-only PostgreSQL gateway / scoped command functions
    | enforce role, membership, eligibility, tenancy and lifecycle
    v
Supabase Auth + PostgreSQL synthetic project

Optional later: isolated execution service <- job queue <- explicitly authorised lab submission
```

Keep application and privileged database access server-side; never ship DB URLs, service keys, admin credentials or private quiz answers to the browser. Make authorization decisions on trusted server/database state, not the workspace selector. Preserve restrictive DB roles, tenant-scoped keys/joins, transaction boundaries, audit and concurrency protection. Use synthetic-only fixtures for development. Avoid Cloudflare/Kubernetes or paid services in the initial phase. Vercel is only an eligible prototype deployment target after confirming applicable current terms and limits.

## 6. Screen-by-screen implementation backlog

### Foundation and public pages

- Complete the export's source/assets, dependency and license audit; capture Figma baselines and interactions at desktop/tablet/mobile and record source version. Compare Next.js versus Vite routing and migrate components into the existing Next.js app in small changes, without overwriting WIP. The first c2c-themed real-login shell is available at `/studio`.
- Port tokens, typography, theme initialization, accessible wave/reduced-motion, scroll story, sidebar, navigation, `/` command search and c2c logo. Check hydration, small screens, performance and keyboard focus. Remove or gate the prototype DEV controls outside development.
- Build Home, About, Contact, privacy/terms/support and invite request with honest placeholder copy. Contact and invite require validation, abuse controls, storage/delivery decisions and a clear retention policy; no simulated success.

### Authentication and account

- Integrate real sign-in/sign-out, session refresh, staff MFA enrollment/challenge/recovery and workspace discovery into Figma shell. Design correct expired-session, revoked membership and role-change behavior. Never use mock workspace switcher as an authority.
- Build synthetic preview identities and fixtures safely; diagnose existing 42501. Verify separate student/staff/admin paths and MFA. Implement invitation, recovery, account revocation and support workflows after their rules are decided.

### Student

- Today: real enrolled courses, continue-learning link, released feedback and only real due dates. Learn: course outline, lesson ordering, accessible reader, self-mark completion and reliable refresh.
- Practice: real quiz attempts, deadlines/attempt limits only after backend rules exist, duplicate submission handling and accurate result visibility. Labs: text submission with saved state, receipt, read-only submitted state, review status and feedback.
- Evaluate usability of the shared five-writes-per-minute per-user budget: lab draft saves, discard and final submission currently share it with other writes. Keep fail-closed protection while designing and testing appropriate separate budgets, autosave behavior and clear retry feedback; do not silently raise the limit to make tests pass.
- Feedback: released grades and correction status with no draft data leakage. Me: the v6.44 signed-in email and session MFA summary is available after workspace access; profile edits, privacy controls and account recovery still require product/provider decisions. Define and implement course completion separately.

### Organisation / Course Studio

- Overview: scoped course/enrollment/review metrics and honest empty states. Build: author course, lesson, quiz and lab forms mapped to validated current commands; add create, edit, draft/publish and version history as separately specified capabilities.
- People: authorised student lookup, enrollment and state visibility. Course-level cohort management and group/member pagination are implemented in v6.36 with assigned-author MFA, enrollment-bound membership, version checks and audited retry. Add cohort scheduling, invitations and other manageable paginated lists after their rules/permissions are agreed.
- Review: scoped queue, full submission, score and feedback, release, correction proposal, approval and rejection. Show conflicts/revocations immediately; never expose unreleased grades. Insights: vetted aggregates and privacy-safe progress. Settings: organisation settings and role management with audit.

### Platform admin and operations

- Organisation approval/suspension, eligibility, operator/member onboarding, scoped support and complaint queues, audit access, account recovery and access revocation. Define roles and separation of duties before building controls.
- Document retention/deletion, backups, isolated restore tests, incident response, monitoring, rate limiting and escalation. Review every remaining first-100 list and add tenant-scoped cursor pagination, stable ordering and tests where product rules allow it; Course Studio quiz and lab catalogs are paginated in v6.45.

## 7. Labs: code editor and execution

Phase A: replace plain textarea presentation with an accessible code-capable editor supporting language selection, indentation, line numbers, keyboard use and preserved source text. Submit source as data through the existing text lab flow only where its existing limits and semantics apply. Show clearly that code is not executed.

Phase B requires a separate design and security review before execution: supported languages and versions; author-defined exercises, visible/hidden test cases, scoring and manual review; source revision and result model; per-tenant access and retention; queue, status, cancellation and quotas; isolated ephemeral sandboxes with no access to app secrets or production data, restricted network, CPU/memory/time/output/process limits and cleanup; abuse monitoring; reproducible results and dependency policy. Do not execute untrusted code in the Next.js process, database, developer machine, or ordinary shared app container. Validate isolation with adversarial tests. Running workloads may cost money, so keep execution unavailable until a zero-cost development approach and its provider terms/quotas are verified and explicitly acceptable. File upload needs separate size/type/storage/malware/privacy controls and cost assessment.

## 8. Data and API work

Define entities and invariants before migrations: organisation and membership lifecycle; course and version snapshots; ordered lesson content; quizzes/questions/options and protected answers; enrollment/cohort; lab and submissions; review/release; correction proposal/decision; audit events; optionally notification, support, completion rule and execution job records. Preserve history and foreign-key tenant boundaries. Model all lifecycle transitions, races and idempotency; use transactional locking and database-enforced permissions as appropriate. Include forward migration, rollback/repair strategy and compatibility tests for every change. Never apply experimental migrations to production.

Document each endpoint's request, response, actor/role, organisation scope, MFA requirement, state transitions, errors, idempotency and pagination. The existing generic workflow endpoint is a fixed command allowlist, not a generic SQL API. UI must distinguish invalid input, expired auth, MFA needed, forbidden, rate limited, conflict and uncertain network outcome; do not blindly retry a potentially successful write.

## 9. Execution order and gates

1. Stabilise v6.0: inspect interrupted synthetic fixtures, safely clean only identified disposable fixtures, rerun Docker PostgreSQL/concurrency, gateway, typecheck/build and hosted regression with captured exit/cleanup. Save a checkpoint only when evidence supports it.
2. Acquire and audit full Figma source. Record design screenshots, interaction inventory and asset licenses. Create a screen/action → endpoint/DB → permission → status matrix.
3. Port shared design system and public shell to Next.js, preserving the original application behind a reversible integration. Test responsive, theme, motion, accessibility and performance.
4. Make a real synthetic login and role-gated portal shell; fix preview provisioning error and test MFA, revocation and cross-tenant denial.
5. Connect one complete student/author vertical slice: course, lesson, enrollment, quiz, text lab, review, release, corrections. Browser E2E plus Docker and synthetic hosted integration tests; verify reload persistence and permission denials.
6. Add editor and remaining screen flows, then versioned content, cohorts/scheduling, completion and admin operations in independently tested checkpoints. Build runtime execution only after the separate security/cost gate.
7. Production-readiness gates: browser/accessibility/mobile and load tests, Auth/session abuse and tenant-isolation review, dependency and independent security reviews, backup/restore and incident drills, monitoring and support, legal/privacy/partner agreements, funding and provider-terms review. Real users only after gates are explicitly satisfied.

## 10. Verification and release evidence

For each increment: typecheck/build; relevant unit and integration tests; Docker PostgreSQL and concurrency tests when DB behavior changes; browser E2E for role flows; synthetic hosted test on the designated non-production project when needed. Record commands, actual exit codes, timestamp, fixture cleanup and limitations; never equate mock demos with hosted integration or reported prior results with newly executed tests. Include negative tests for cross-tenant access, staff MFA, revocation, stale version, duplicate/racing submissions, unpublished content and unreleased grades. No production access or paid infrastructure under this plan.

## 11. Decisions still needed before corresponding features

- Definition of an eligible student/organisation, who can grant each role, whether approval requires a second person, and how suspensions affect in-flight work.
- Draft/publication/version semantics; ordering, schedules, attempt limits, grading and completion policy; correction separation of duties.
- Which programming languages, execution limits and tests are required; what zero-cost constraints are acceptable and whether source/file retention is allowed.
- Contact/invitation handling, consent, ages, data deletion, support expectations, backup/restore responsibility and legal review.
- Jobs, events, credentials and public verification remain later-scope concepts, not launch promises.
