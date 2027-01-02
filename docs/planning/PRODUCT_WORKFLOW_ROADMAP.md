# c2c: Figma-to-product workflow and roadmap

Status: living implementation and gap record; reviewed through checkpoint v6.78. The user-provided Figma Make export is the agreed visual direction. Checkpoint records and current source/test evidence govern feature claims; this roadmap does not certify unverified work as complete.

## 1. What was inspected

- Figma Make browser preview, project brief and source export. The user-provided `code.zip` passed an archive integrity/path/symlink check and was extracted to `design-reference/figma-make-original` without overwriting existing application code. The main source modules and package manifest received a scoped source audit; findings and limitations are in `docs/design/FIGMA_EXPORT_AUDIT.md`. This is not a full transitive dependency-license or asset-rights audit, and the export build was not rerun.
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
2. Operator records an internal approval decision for a pre-provisioned organisation, reviews member eligibility, grants a scoped role and issues an invitation. Internal approval and audit history exist; they do not verify identity or documents. Applicant intake, verification criteria, role grants and invitation policy still need product and security work.
3. User signs in; staff and admins complete MFA. Server verifies the identity, membership and current status on every protected operation. Workspace switcher shows only workspaces the user may access.
4. Author selects an assigned organisation/course, creates a course and adds ordered lessons, quizzes and labs. Drafts, publishing and immutable versioned revisions require new work. Students see only the published version they are entitled to access.
5. Organisation enrolls eligible students. A student opens Today, Learn and Practice, reads lessons and optionally marks progress; the UI labels that progress self-reported. Student submits quiz answers or lab work through server-side commands.
6. Reviewer opens only their authorised course queue, reviews a submission, records feedback and score, and releases it. Student sees only released feedback. Corrections follow propose → independent authorised approve/reject, with recorded reasons and concurrency-safe state transitions.
7. Completion is calculated from explicit versioned assessment rules, with private issue records and current satisfaction checks in v6.32; self-marked lesson progress alone is not a completion award. Credentials and public verification stay unavailable until a separate approved design exists.
8. Author and operator use scoped reports and audit views. Revocations, suspensions and corrections take effect server-side; support, retention and restore follow approved operational processes.

## 4. Existing implementation vs gaps

The latest verified development checkpoint is [v6.78](../checkpoints/CHECKPOINT_v6_78.md), on branch `wip/cohort-timetable`. The app uses Next.js, React, TypeScript, Supabase Auth/Postgres, a server-only database gateway, fixed workflow commands, restrictive database roles, tenant-scoped SQL functions and forced RLS where recorded by the migrations. Checkpoints v6.1–v6.78 are the detailed evidence trail; they are incremental synthetic-development records, not production-readiness certification.

**Implemented in the application:** the c2c public home story, theme and motion controls, accessible keyboard navigation and responsive workspace shell; public `/about` and `/contact`; student Today, Learn, Practice, Feedback, Notifications and private Support; organisation Overview, course/lesson/quiz/lab authoring, enrollment, cohorts, timetables, People and Review; platform-admin organisation status/history, account revocation, support queue and account access. Learning flows include versioned lesson/quiz/lab content, learner quiz attempts and receipts, lab drafts/submissions, review/rubrics, grade release and paged correction history, private completion policies/records, and scoped staff completion insights. Current student, staff/admin, and workspace-discovery lists have paginated paths in the newer workflow. The latest source audit found remaining `LIMIT 100` references in legacy or explicit rollback paths; `/studio` is still a prototype workspace shell, not a live customer deployment.

**Verified boundaries and remaining work:** lesson progress is learner-marked; completion is a separate private assessment-based record. Per-enrollment completion-policy assignment is implemented. One-time cohort invitations let an eligible author invite an already enrolled learner into an existing cohort; they never create course enrollment or organisation membership. The dashboard Continue lesson target searches the learner's full enrolled outline even when all lessons on its first page are complete. Revision-aware lesson APIs and pagination are default; setting `NEXT_PUBLIC_LESSON_REVISIONS=false` is a deliberate rollback path. The `/access` student screen pages enrolled course progress and lessons at 25 per page while that path is enabled; explicit legacy rollback still uses APIs capped at 100. Student Feedback has paginated history for the learner's own lab submissions and can retrieve source through the existing exact-edition scoped receipt. The student Account screen displays the verified session email and own account/eligibility/enrollment status through a fixed server command. Email changes and real password recovery delivery still need a synthetic mailbox/callback test. Lab source and test cases are stored and reviewed but code execution and file upload remain unavailable. Admin can suspend/reactivate organisations, renew another active synthetic account's eligibility with audit, revoke another application account, and set an internal approval state with an append-only history. Approval gates workspace discovery and tenant commands, but it does not verify identity/documents or implement applicant onboarding or second-person review. Identity and eligibility verification, deletion/retention controls, and recovery delivery remain incomplete. Cohort scheduling exists. Quiz editions retain one attempt each by default; authors can optionally set a 1–20 family-wide total across published editions. Student quiz attempt history is now privately paginated by the student's current organisation/enrollment and shows status and receipts without prompts, answers or grade data. Scheduled access and edition retirement remain open. Notifications cover released quiz/lab grades, approved lab corrections, and generic private support-response events with an unread watermark. v6.72 added exact requester-scoped ticket navigation; delivery channels and broader event coverage remain open. Public Contact points to signed-in support; anonymous contact/invite intake is intentionally absent. These boundaries are not simulated successes.

**Testing evidence:** local unit, gateway, Docker PostgreSQL, concurrency and restore checks are recorded in the relevant checkpoints. v6.68 passed the complete Docker SQL suite (tests 001–051), 119 concurrency tests, the local restore drill, 62 unit tests, typecheck, production build, synthetic migrations and synthetic browser regressions for workspace discovery and admin operations. v6.69 passed 62 unit tests, typecheck, production build and the synthetic preview browser regression, including notification navigation; its notification response scenarios were controlled by the browser harness. v6.70 passed 66 unit tests, typecheck, production build and the synthetic admin browser regression covering keyboard focus and admin workflows. v6.71 passed the Docker SQL suite through test 052, 120 concurrency tests and local restore; 66 unit tests, typecheck and production build; synthetic browser regression; and the full hosted synthetic workflow including the real support-response notification and fixture cleanup. v6.72 added and verified exact requester-scoped support-ticket navigation from a response notification. v6.73 passed the Docker SQL suite through test 054 (23 assertions), 120 concurrency tests and local restore; 66 unit tests, typecheck, production build, browser regression and the hosted synthetic workflow for private paginated quiz attempt history. v6.74 passed the Docker suite through test 055, 120 concurrency tests and restore; 66 unit tests, typecheck/build, browser regression and hosted course-staff workflow. v6.75 aligned all visible app brand labels to `c2c`; 66 unit tests, typecheck, production build and the complete synthetic preview browser regression passed. v6.76 built the full Figma source export from its frozen lockfile and recorded license metadata for all 104 locked package versions. v6.77 captured the Figma reference and Next.js public home at 1440×900, 768×1024 and 390×844; all six pages returned HTTP 200 with no measured horizontal overflow. v6.78 passed the local synthetic preview workflow including cross-tenant denial and disposable fixture cleanup, 66 unit tests, typecheck and production build; a real signed-in Playwright/Edge and axe-core run covered all 14 current student, organisation and admin screens at desktop/tablet/mobile (42 combinations), with no measured horizontal overflow or axe findings. Earlier checkpoint evidence remains recorded in each historical file. The preview browser regressions are not a substitute for broader device, load, recovery-email or security testing. Hosted workflows use only the designated synthetic Supabase project. No production database or paid infrastructure is allowed by the active goal.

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

- The 33-file export builds from its frozen lockfile, and version-specific license metadata is inventoried for all 104 locked package/version entries. Public-home baselines are captured at desktop/tablet/mobile with no overflow. Still verify original logo/favicon ownership and Google Fonts terms/privacy before redistribution or real-user launch; compare every portal screen and interaction at those widths. Compare Next.js versus Vite routing and keep migrating selected interactions into the existing Next.js app without importing simulated auth/data. The first c2c-themed real-login shell is available at `/studio`.
- Port tokens, typography, theme initialization, accessible wave/reduced-motion, scroll story, sidebar, navigation, `/` command search and c2c logo. Check hydration, small screens, performance and keyboard focus. Remove or gate the prototype DEV controls outside development.
- Home, About, Contact and signed-in Support are integrated. Privacy/terms material needs a factual data-flow inventory and qualified legal review; do not publish placeholder legal promises. Anonymous contact and invite request remain open pending consent, abuse, storage/delivery and retention decisions; do not show simulated success.

### Authentication and account

- Real synthetic sign-in/sign-out, MFA enrollment, session state/revocation checks, workspace discovery, support, account revocation and recovery UI/server commands exist. Continue testing expired-session and changed-role behavior and real recovery delivery. Invitation/eligibility grant semantics and operator identity verification are not complete. Never use a mock workspace switcher as authorization.

### Student

- Today/Learn/Practice/Feedback and paged course/lesson/quiz/lab/grade surfaces exist. Learn shows ordered published lessons and self-marked progress. The Today dashboard resolves its Continue lesson target across all enrolled lessons, beyond the visible first page. Quiz attempts have server deadlines, preserve one attempt per edition by default, and can use an author-configured 1–20 total across an immutable quiz family. v6.73 adds the student's own keyset-paginated quiz attempt history, including closed/submitted state and receipts while excluding answers and grade data. Recheck actual backend due-date semantics; do not imply non-existent lab deadlines.
- Labs support saved source drafts, receipts, review status and released feedback. Confirm whether the product needs multiple submission history per edition; current commands and UI must be inspected before promising it.
- Evaluate usability of the shared five-writes-per-minute per-user budget: lab draft saves, discard and final submission currently share it with other writes. Keep fail-closed protection while designing and testing appropriate separate budgets, autosave behavior and clear retry feedback; do not silently raise the limit to make tests pass.
- Feedback: released grades and correction status with no draft data leakage. Me: the v6.44 signed-in email and session MFA summary is available after workspace access; profile edits, privacy controls and account recovery still require product/provider decisions. Define and implement course completion separately.

### Organisation / Course Studio

- Overview: scoped course/enrollment/review metrics and honest empty states. Build: author course, lesson, quiz and lab forms mapped to validated current commands; add create, edit, draft/publish and version history as separately specified capabilities.
- People and course enrollment are implemented; cohort management and scheduling exist. v6.74 adds a course-scoped staff roster, eligible-author assignment, independent grading/manager permissions, concurrency checks and private audit history. The current roster displays UUIDs because safe display-name data is not modeled yet; add a privacy-scoped directory label before expecting this screen to work well for larger teams. Cohort invitations, organisation-member self-service onboarding, eligibility checks and remaining legacy list limits need scoped design and tests.
- Review: scoped queue, full submission, score and feedback, release, correction proposal, approval and rejection. Show conflicts/revocations immediately; never expose unreleased grades. Insights: vetted aggregates and privacy-safe progress. Settings: organisation settings and role management with audit.

### Platform admin and operations

- Internal organisation approval/history, suspension/reactivation, scoped support, account access review/revocation, and bounded eligibility renewal with audit exist. Approval is an operator status for pre-provisioned organisations; identity/document verification, applicant intake, and second-person review are not implemented. Eligibility verification, data deletion/retention, wider audit views, recovery delivery, incident response and operational monitoring remain open. Define roles and separation of duties before new controls.
- Document retention/deletion, backups, isolated restore tests, incident response, monitoring, rate limiting and escalation. Review every remaining first-100 list and add tenant-scoped cursor pagination, stable ordering and tests where product rules allow it; Course Studio quiz and lab catalogs are paginated in v6.45.

## 7. Labs: code editor and execution

Phase A is implemented: the accessible lab editor supports language selection, highlighting, line numbers, Tab indentation, keyboard use, preserved source text, saved drafts and submission. Language selection affects highlighting only; source goes through the existing bounded text-lab flow. Code execution and file uploads remain unavailable.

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
