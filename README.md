<div align="center">
  <img src="docs/handoff/brand-banner.svg" alt="c2c — learn by building useful things" width="100%">
  <h1>c2c</h1>
  <p><strong>Learn by building. Practice with feedback. Grow through real work.</strong></p>
  <p>
    <a href="docs/handoff/C2C_TEAM_HANDOFF_v6_73.pdf">Visual team handoff (PDF)</a>
    · <a href="docs/architecture/ARCHITECTURE.md">Architecture notes</a>
    · <a href="docs/checkpoints/README.md">Versioned checkpoints</a>
    · <a href="CONTRIBUTING.md">Contributing</a>
  </p>
</div>

> **Development prototype.** The default branch is at checkpoint v6.32. Later product work v6.37–v6.78 is still under review in [PR #9](https://github.com/Kratos00711/c2c-learning-studio/pull/9). The preview captures and PDF below show that synthetic review-branch build, not the current default-branch build. The review branch has a signed-in browser baseline for 14 portal screens at desktop, tablet and mobile sizes. There is no production deployment or production learner data.

## Product preview

The chosen design uses warm paper and charcoal, green accents, code-editor typography, a responsive workspace sidebar and restrained motion. The same visual language appears across public pages and signed-in workspaces.

<div align="center">
  <img src="docs/handoff/assets/c2c-home-desktop.png" alt="c2c public landing page in the synthetic preview" width="32%">
  <img src="docs/handoff/assets/c2c-student-portal.png" alt="c2c student workspace with learning and practice navigation" width="32%">
  <img src="docs/handoff/assets/c2c-organisation-portal.png" alt="c2c organisation workspace with course building and review navigation" width="32%">
</div>

These are synthetic preview captures. They contain no production learner records. The latest screenshot set and handoff correspond to PR #9 and should be treated as a design/product preview until that PR is integrated.

## Product capabilities by state

c2c connects practical learning, assessment and human feedback in one course workflow. Organisations create learning material; students work through it; authorised staff review submissions and release feedback.

| Workspace | On `main` (v6.32) | Added in PR #9, still under review |
|---|---|---|
| **Student** | Enrolled-course access, published lessons and self-marked progress; quiz attempts; text-lab source submissions; released grade feedback and corrections; private assessment-based completion records. | Course cohort timetable, support-response notifications and ticket navigation, private paginated quiz-attempt history. |
| **Organisation author** | Course/lesson/quiz/lab authoring, learner enrollment, scoped submission review, rubric feedback, grade release and correction decisions. | Cohort and cohort-member workflows, scheduling, learner-history refinements. |
| **Platform administrator** | Organisation overview, active/suspended status changes and status history. | Organisation approval, account-access review/revocation, eligibility renewal, scoped support requests and response workflow. |

### Student learning loop

1. Sign in and open a course for which the account has an active enrollment.
2. Read ordered published lessons. Lesson progress is self-marked; it is not treated as an earned credential.
3. Submit quiz answers or text-based lab work. Published assessment editions and attempt receipts preserve the relevant version.
4. Read feedback after staff release it. Correction requests follow their own recorded review and decision flow.
5. If explicit versioned assessment rules are satisfied, receive a private completion record. Its current satisfaction is checked against released evidence; it is not a public certificate.

### Organisation workflow

1. An eligible organisation author creates a course and content editions.
2. Staff enrol eligible students and assign eligible authors to a course team with separate review and manager permissions. Cohort grouping, timetable scheduling and the three-viewport portal baseline are in the v6.37–v6.78 review branch.
3. Students submit work; assigned reviewers inspect submissions and apply rubric scores or feedback.
4. Staff release grades. Corrections require a separate authorised decision, and lifecycle changes are protected against stale writes and concurrent transitions.

The versioned checkpoint index is the source of truth for what has shipped on `main`. PR #9 contains the later course-cohort/timetable workflows, support notifications and ticket navigation, private paginated quiz attempt history, course-scoped staff management, c2c-only interface labels, an audited Figma source reference, and desktop/tablet/mobile public-home captures. It remains unmerged.

## Architecture and trust boundaries

![Architecture showing the browser calling the Next.js server, which validates identity and sends fixed workflow commands to restricted PostgreSQL functions. Supabase Auth verifies identity, and database credentials stay server-side.](docs/handoff/architecture.svg)

**The organisation selector is context, not permission.** The browser sends a requested workflow and organisation ID. The Next.js server verifies the Supabase Auth session, validates the request, enforces MFA for privileged commands and applies request budgets. Parameterised, allow-listed database calls then check current role, organisation state, membership, eligibility, enrollment and workflow lifecycle. The browser receives only the result needed by its screen; it never receives a database URL or privileged database key.

| Layer | Responsibility | Boundary |
|---|---|---|
| **Browser and React UI** | Display pages, collect inputs and call fixed app routes. Show loading, empty, error, conflict and confirmation states. | Does not connect directly to PostgreSQL or decide access from a selected workspace. |
| **Next.js server** | Verify Auth identity, require MFA where configured, validate exact request shapes, rate-limit and call known commands. | Does not accept an actor ID or role from a request as proof of authority; does not expose a generic SQL/RPC endpoint. |
| **PostgreSQL** | Store tenant-scoped learning records, enforce lifecycle rules and execute narrowly granted functions. | Validates organisation/course access against the signed-in actor and current records. |
| **Supabase** | Provide Auth and hosted PostgreSQL for the designated synthetic development project. | Is not a production deployment; using Supabase alone does not make the prototype launch-ready. |

The app is a modular Next.js application, not a set of independently deployed microservices. `app/` contains pages and interactive workflows; `server/` contains server-only auth/database adapters; `supabase/migrations/` defines the PostgreSQL model and commands; `tests/` and `scripts/` hold database, concurrency, smoke and browser verification.

## Stack and tools

- **Next.js, React and TypeScript:** page routing, server request handling and interactive screens.
- **Supabase Auth:** synthetic sign-in, session checks and MFA for privileged staff/admin actions.
- **PostgreSQL:** tenant data and database-enforced workflow rules. Database access is server-only.
- **Docker Desktop + PostgreSQL + pgTAP:** disposable local database tests. The harness creates and removes its own test project.
- **Node.js:** unit/gateway tests, migration checks, synthetic smoke scripts and browser test runners.
- **Playwright and accessibility checks:** local browser coverage for real sign-in flows and selected simulated UI responses. Each checkpoint identifies which parts were simulated.
- **GitHub Actions:** repository safety, application checks, Docker SQL/concurrency and restore checks.
- **Figma Make export:** visual reference for color, typography, layout and motion. The export itself uses simulated in-memory data; it is not the live backend.

No production database, Cloudflare, Kubernetes, paid infrastructure or deployment is used in this development phase. Vercel remains a possible host for an eligible non-commercial prototype only; deployment and provider terms still need review.

## Verification status

**Default branch checkpoint v6.32:** its checkpoint records 685 SQL assertions and 53 concurrency tests, 39 Node tests, a successful typecheck/build, a pinned synthetic migration, and synthetic browser/hosted regression. See [checkpoint v6.32](docs/checkpoints/CHECKPOINT_v6_32.md) and its linked evidence logs for the exact scope.

**Pending PR #9 through v6.78:** the work branch reports the Docker suite through SQL test 055, 120/120 concurrency checks and a local restore drill; 66 Node tests; typecheck/build; browser regression; hosted synthetic workflow checks; a frozen Figma export install/build and full lockfile license-metadata inventory; local public-home captures at three viewport sizes; and 42 signed-in student, organisation and admin portal captures checked for overflow, settled loading states and WCAG 2.1 A/AA axe findings. All 42 portal combinations had no measured overflow or axe findings. These are branch-specific results, not proof that those commits are in `main` or that the product is ready for real users.

### What remains before real users

- Independent security, abuse and tenant-isolation review; broad mobile, accessibility and load acceptance.
- Identity/document verification, organisation applicant intake and partner onboarding.
- Real recovery-email delivery, privacy controls, data-retention/deletion and support escalation policy.
- Monitoring, incident response and a hosted backup/restore drill.
- Lab execution and file uploads. Lab submissions currently store source text; code execution and file upload remain unavailable.
- Product and provider-terms review before any prototype deployment. No production deployment or launch-readiness claim is made.

## Run local checks

From the repository root, with the supported Node version and dependencies installed:

```powershell
npm ci
npm test
npm run typecheck
npm run build
.\scripts\test-local-restore.ps1 -WithConcurrency
```

The last command uses Docker for a disposable local PostgreSQL database, runs SQL/concurrency suites and a restore drill, then removes only that disposable project. Hosted preview/smoke commands require ignored local environment files and a synthetic project. Read the [synthetic development guide](docs/development/SYNTHETIC_PREVIEW.md) before using them; never point a test command at production.

## Read next

1. [Visual team handoff](docs/handoff/C2C_TEAM_HANDOFF_v6_73.pdf) for the screen map and team orientation.
2. [Checkpoint index](docs/checkpoints/README.md) for versioned evidence and scope.
3. [Architecture notes](docs/architecture/ARCHITECTURE.md) and [documentation map](docs/README.md) for implementation decisions.
4. [Security policy](SECURITY.md), [contributing guide](CONTRIBUTING.md) and [third-party notices](THIRD_PARTY_NOTICES.md) before changing or sharing the code.

Project-owned source is licensed under [GNU GPL v3.0](LICENSE) (`GPL-3.0-only`).
