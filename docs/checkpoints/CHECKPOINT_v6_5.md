# v6.5 — lab starter source and language

This incremental checkpoint builds on `CHECKPOINT_v6_4.md` and applies to synthetic development only. The full product and launch-readiness objective remain open.

## Behavior

- Assigned MFA-authenticated authors can publish a lab with optional starter source and an author-selected highlighting language: plain text, JavaScript, Python or SQL. The starter is stored as immutable published configuration; it is not executed. Existing text labs remain compatible and default to an empty plain-text starter.
- Assigned staff can inspect the published starter. An enrolled student can load the editor with the configured language and explicitly insert the starter. Inserting over existing editor content requires confirmation. The starter does not silently create or replace a saved draft; draft, submission and review behavior remain separate.
- A temporary starter-read service failure leaves an otherwise accessible draft usable with a visible warning. Authentication and permission failures are not treated as a successful fallback. Code execution and file upload remain disabled.
- The additive migration uses restricted server-side commands, tenant and enrollment checks, immutable table privileges, bounded UTF-8 source and the existing author lifecycle locks. A published lab and its starter commit together.

## Executed evidence

- Fresh disposable Docker: 302 pgTAP assertions passed (`evidence/postgresql-lab-starter-boundary.tap`). The suite includes 28 starter assertions, multibyte size boundaries, tenant/role isolation and saved-draft preservation. All 20 local concurrency tests passed (`evidence/postgresql-lab-starter-boundary-concurrency.tap`), including publication versus author revocation.
- The additive migration was applied and its marker verified on the pinned synthetic project (`evidence/supabase-lab-starter-migration.log`). Feature-enabled build, TypeScript and 29 Node tests passed (`evidence/lab-starter-build.log`, `evidence/lab-starter-node.tap`).
- The synthetic end-to-end browser workflow passed (`evidence/supabase-lab-starter-browser-final.log`): staff published and inspected a Python starter; student explicitly inserted it, retained edited source after a cancelled overwrite, saved and reloaded the draft, submitted it and restored the receipt. The starter-read 503 and 401 were deliberately simulated to test different failure handling. The dedicated fixtures were removed.
- Full hosted synthetic regression passed 184 checks (`evidence/supabase-lab-starter-regression.log`), including MFA denial for the new staff commands. The wider student/staff/admin browser regression passed on diagnostic rerun (`evidence/supabase-lab-starter-general-browser-diagnose.log`), including scoped accessibility scans.
- Earlier browser attempts failed during student navigation/editor loading (`evidence/supabase-lab-starter-browser.log`, `evidence/supabase-lab-starter-general-browser.log`); their root cause is not established. Later runs passed and no failed attempt is presented as a pass.
- Independent post-test audit found zero disposable workflow users, browser labs, lessons, quizzes, revision lessons and organisations (`evidence/supabase-lab-starter-fixture-audit.log`). The preview and smoke accounts remain intentional synthetic fixtures. The local preview served HTTP 200.

## Remaining

Authors cannot yet define structured test cases or revise published labs. Actual code execution requires a separately designed and tested isolation, abuse-control and cost model. Quiz/lab revisions, larger-list pagination, formal course completion, additional student/studio/admin workflows and independent security/operational launch gates remain open. No production database or paid infrastructure was used.
