<div align="center">
  <img src="docs/handoff/brand-banner.svg" alt="c2c Learning Studio — learn by building useful things" width="100%">
  <h1>c2c / Venture Learning Studio</h1>
  <p><strong>Learn by building. Practice with feedback. Grow through real work.</strong></p>
  <p>
    <a href="docs/handoff/VENTURE_TEAM_HANDOFF_v6_73.pdf">Visual team handoff (PDF)</a>
    · <a href="docs/architecture/ARCHITECTURE.md">Architecture notes</a>
    · <a href="docs/checkpoints/README.md">Versioned checkpoints</a>
    · <a href="CONTRIBUTING.md">Contributing</a>
  </p>
</div>

> **Development prototype.** The default branch is at checkpoint v6.32. The newer v6.37–v6.73 product work and the visual page refresh are under review in [PR #9](https://github.com/Kratos00711/c2c-learning-studio/pull/9). The screenshots and PDF below show that review-branch preview, not the current default-branch build. No production deployment or production data is involved.

## Product preview

The agreed Figma direction uses a warm paper and charcoal palette, bright green accents, code-editor typography, a responsive workspace sidebar and restrained motion.

<div align="center">
  <img src="docs/handoff/assets/c2c-home-desktop.png" alt="Public c2c landing page in the synthetic preview" width="32%">
  <img src="docs/handoff/assets/c2c-student-portal.png" alt="Student workspace with learning and practice navigation" width="32%">
  <img src="docs/handoff/assets/c2c-organisation-portal.png" alt="Organisation workspace with course building and review navigation" width="32%">
</div>

These are synthetic preview captures. They contain no production learner records.

## Architecture at a glance

![Architecture showing browser requests passing through the Next.js server and fixed workflow commands to restricted PostgreSQL functions, with Supabase Auth verifying identity. Database credentials stay server-side.](docs/handoff/architecture.svg)

**Tenant isolation rule:** a selected organisation is only request context. The server and database verify the signed-in actor, active membership or enrollment, role, organisation state and workflow permissions on each protected operation. The browser never receives database credentials.

## What the product is building

| Learner | Organisation staff | Platform operations |
|---|---|---|
| Learn from published lessons, practice with quizzes and text labs, and see released feedback | Author versioned courses and assessments, enroll learners, organise cohorts, review work and release grades | Review organisation status, revoke access and handle scoped support workflows |

Course completion is a private assessment-based record; self-marked lesson progress alone is not treated as completion. Lab code is stored and reviewed as text: **code execution and file uploads are not available**.

The default branch checkpoint index records v6.32. The pending [PR #9](https://github.com/Kratos00711/c2c-learning-studio/pull/9) contains later implementation and verification evidence. Read the checkpoint records for exact scope; a green test run does not establish production readiness.

## Stack and development

- **Web app:** Next.js, React and TypeScript.
- **Identity:** Supabase Auth; server-side verification and MFA gates for privileged workflows.
- **Database:** PostgreSQL through fixed server-only workflow commands and restricted functions.
- **Local verification:** Docker Desktop for disposable PostgreSQL and pgTAP, Node tests, TypeScript checks, browser regression and GitHub Actions.
- **Cost boundary:** synthetic project and local Docker only during this phase; no production database, paid infrastructure, Cloudflare or Kubernetes.

Start with the [architecture notes](docs/architecture/ARCHITECTURE.md), [checkpoint index](docs/checkpoints/README.md), [documentation map](docs/README.md), [security policy](SECURITY.md) and [synthetic preview guide](docs/development/SYNTHETIC_PREVIEW.md).

Project-owned source is licensed under [GNU GPL v3.0](LICENSE) (`GPL-3.0-only`). Third-party terms are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
