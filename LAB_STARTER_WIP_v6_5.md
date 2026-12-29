# Lab starter code — work in progress

This development note is superseded by `docs/checkpoints/CHECKPOINT_v6_5.md`; it is not a production-release claim. It extends immutable synthetic labs with author-selected highlighting language and optional starter source. Execution and file uploads remain unavailable.

The additive migration, gateway and interface are under development. The starter is inserted into the student's editor only on explicit request, with confirmation before replacing existing text. It does not create or overwrite a saved draft automatically. Existing plain-text labs default to an empty starter. A temporary starter-read failure leaves an existing draft accessible with a visible warning; permission and authentication failures do not use that fallback.

Local disposable Docker recorded 302 pgTAP assertions and 20 concurrency tests in `evidence/postgresql-lab-starter-boundary.tap` and `evidence/postgresql-lab-starter-boundary-concurrency.tap`. See the checkpoint for completed synthetic browser, hosted regression and cleanup evidence. All hosted operations must remain pinned to `venture-synthetic-dev`.
