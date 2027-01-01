# Project documentation

| Area | Start here |
| --- | --- |
| Architecture and security decisions | [Architecture](architecture/ARCHITECTURE.md) |
| Product workflow and remaining scope | [Roadmap](planning/PRODUCT_WORKFLOW_ROADMAP.md) |
| Versioned progress and test evidence | [Checkpoint index](checkpoints/README.md) |
| Course cohorts | [Cohort design](design/COURSE_COHORTS.md) |
| Course completion | [Completion design](design/COURSE_COMPLETION.md) |
| Immutable lesson revisions | [Lesson design](design/LESSON_REVISIONS.md) |
| Signed-in account summary | [Account profile design](design/ACCOUNT_PROFILE.md) |
| Local synthetic preview | [Preview instructions](development/SYNTHETIC_PREVIEW.md) |
| Repository hardening review | [Security review](development/REPOSITORY_SECURITY_REVIEW.md) |
| Source publication/version control | [Publication workflow](development/PUBLICATION.md) |
| Publication review | [Initial review](development/PUBLICATION_REVIEW.md) |
| Historical decisions and WIP | [Archive](archive/README.md) |
| Security reporting and repository rules | [Security policy](../SECURITY.md) |
| Contribution and testing workflow | [Contributing](../CONTRIBUTING.md) |

Application code remains in `app/`, server-only adapters in `server/`, gateway logic in `gateway/`, additive database changes in `supabase/migrations/`, original SQL in `db/`, verification in `tests/` and `scripts/`, approved evidence in `evidence/`, and the original design export in `design-reference/`. Runtime/build entry points stay at the repository root.

Documentation moves preserve content and checkpoint history. Historical references to old drive locations describe earlier runs; use the current checkout and current preview instructions for new work. Public evidence contains scoped development results, not production certification.
