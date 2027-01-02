<div align="center">
  <img src="docs/handoff/brand-banner.svg" alt="c2c Learning Studio: Learn by building real things" width="100%">
  <h1>c2c / Venture Learning Studio</h1>
  <p><strong>Course authoring · student practice · human review</strong></p>
  <p>
    <a href="docs/handoff/VENTURE_TEAM_HANDOFF_v6_72_WIP.pdf">Open the visual team handoff (PDF)</a>
    · <a href="docs/planning/PRODUCT_WORKFLOW_ROADMAP.md">Product roadmap</a>
    · <a href="docs/checkpoints/CHECKPOINT_v6_71.md">Latest verified checkpoint: v6.71</a>
  </p>
</div>

> **Development prototype:** v6.71 is the latest sealed checkpoint. Branch `wip/cohort-timetable` contains v6.72 work in progress for exact support-ticket navigation. It has local verification, but its hosted synthetic migration and end-to-end checks are not complete. This is not a production deployment or a production-readiness claim.

## See the product

The interface keeps c2c’s editorial code-editor style, warm paper / charcoal themes, green accents and keyboard-aware navigation.

<div align="center">
  <img src="docs/handoff/assets/c2c-home-desktop.png" alt="c2c landing page with editorial code-editor design" width="32%">
  <img src="docs/handoff/assets/c2c-student-portal.png" alt="Student dashboard with Today, Learn, Practice, Feedback and Support navigation" width="32%">
  <img src="docs/handoff/assets/c2c-organisation-portal.png" alt="Organisation overview with Build, People, Review and Insights navigation" width="32%">
</div>

These captures come from the local synthetic preview evidence in this repository. They show interface states, not production users or production data.

## How the system fits together

![Architecture: Browser → Next.js server → restricted workflow commands → synthetic Supabase Auth and PostgreSQL. The browser has no database credentials.](docs/handoff/architecture.svg)

**Core rule:** the organisation selector is context, not permission. The Next.js server verifies identity and request shape; database commands check current role, membership, enrollment, organisation state and lifecycle. Database credentials remain server-only.

## What’s implemented

| Student | Organisation | Platform admin |
|---|---|---|
| Today, Learn, Practice, Feedback, Notifications, Support and Account | Course, lesson, quiz and lab authoring; enrollment; cohorts and timetable | Organisation approval state/history, access review, revocation and private support queue |
| Published lesson editions, timed quiz attempts and saved lab-source submissions | Assigned review queues, rubric scores, grade release and correction decisions | MFA-protected, scoped operator commands and audit history |
| Released grades, correction state and private completion records | Scoped completion insights and learner progress | Internal decisions do not verify identity or documents |

Lab source is stored and reviewed as text; **code execution and file upload are not available**. Lesson progress is self-marked. Completion is a separate private assessment-based record. Exact notification-to-ticket navigation is v6.72 work in progress.

## Architecture and tools

- **UI:** Next.js, React and TypeScript. The browser sends authenticated requests and never receives database URLs or privileged keys.
- **Application boundary:** fixed API/workflow commands validate inputs, verify Supabase Auth sessions, apply MFA and rate limits, and call parameterized SQL.
- **Data boundary:** PostgreSQL functions enforce tenant scope, lifecycle, locks and audit. Restrictive roles and forced row-level security are used where documented by migrations.
- **Development:** Docker Desktop runs disposable PostgreSQL + pgTAP tests; Node runs unit and gateway checks; Playwright runs local browser regressions; GitHub Actions repeats repository, app and Docker checks.
- **Hosted checks:** only the designated synthetic Supabase project. No production DB, paid infrastructure, Cloudflare or Kubernetes is used in this phase.

## Verification status

**v6.71 evidence:** 66/66 unit tests, typecheck, production build, browser regression, Docker PostgreSQL SQL suite through test 052, 120 concurrency tests, a local restore drill, and full hosted synthetic workflow. GitHub Actions run [#52](https://github.com/Kratos00711/c2c-learning-studio/actions/runs/53301628642) passed.

**v6.72 work in progress:** the local Docker suite through test 053, 120 concurrency tests and restore drill passed; the rebuilt synthetic browser regression passed. The hosted migration applier still needs reconciliation against an already-present v6.71 support timestamp column before the v6.72 exact-ticket command can be verified. Do not claim hosted v6.72 success until that step and the exact-ticket synthetic workflow pass.

Run from the repository root:

```powershell
npm test
npm run typecheck
npm run build
.\scripts\test-local-restore.ps1 -WithConcurrency
```

The restore script creates and removes its own disposable Docker Compose project. For hosted synthetic verification, read the matching checkpoint and [synthetic development runbook](docs/operations/SYNTHETIC_DEVELOPMENT_RUNBOOK.md) first; it requires ignored local environment files. Never point these commands at production.

## What remains before real users

- Independent security, abuse and tenant-isolation review; broader mobile, accessibility and load acceptance.
- Recovery-email delivery, retention/deletion and user privacy controls.
- Monitoring, incident response, support operations and a hosted backup/restore drill.
- Organisation identity/document checks, applicant intake and partner/legal readiness.
- Product decisions and safe design for code execution and file uploads; both stay unavailable.
- Validate applicable provider terms and cost limits before any prototype deployment. No deployment is included here.

## Start here

1. Read the [visual team handoff](docs/handoff/VENTURE_TEAM_HANDOFF_v6_72_WIP.pdf).
2. Read [checkpoint v6.71](docs/checkpoints/CHECKPOINT_v6_71.md) for the latest sealed implementation evidence.
3. Follow the [workflow roadmap](docs/planning/PRODUCT_WORKFLOW_ROADMAP.md) and [documentation map](docs/README.md).
4. Use the [contribution guide](CONTRIBUTING.md), [security policy](SECURITY.md) and [public-source workflow](docs/development/PUBLICATION.md) for repository work.

Project-owned source uses the [GNU GPL v3.0](LICENSE) (`GPL-3.0-only`). Third-party terms are tracked in [notices](THIRD_PARTY_NOTICES.md). Historical v4.1 handoff text remains in the [archive](docs/archive/) and should not be used as current test evidence.
