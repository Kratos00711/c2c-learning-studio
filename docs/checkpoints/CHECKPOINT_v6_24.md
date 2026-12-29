# v6.24 — disposable local backup/restore drill

Builds on [v6.23](CHECKPOINT_v6_23.md). No application or hosted migration changes.

`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-local-restore.ps1` starts a uniquely named disposable Compose cluster, runs the SQL harness, and invokes the local-only restore script. It accepts no database URL. Its `finally` block tears down only the generated project, including on failure.

The drill persists two synthetic organisations, people, memberships and courses, captures fingerprints for every venture table, and creates a custom-format PostgreSQL backup. It changes one source course after the backup, then restores into a separate database using a single transaction and exit-on-error. It compares all venture table counts and ordered row fingerprints, plus full schema dumps (function definitions, policies, owners, grants and defaults). Only pg_dump's randomly generated restrict/unrestrict markers are excluded from the schema comparison. It verifies the post-backup write is absent and direct private-table reads remain denied for venture_gateway, anon and authenticated.

[Executed evidence](../../evidence/v624-local-restore.log), [exit status](../../evidence/v624-local-restore.exit): **424 PostgreSQL assertions passed; all restore checks passed; disposable container/network removed.** Docker Desktop had been stopped and was started with `docker desktop start`. No hosted connection, production access, new infrastructure or paid service was used.

Limits: both databases share existing cluster roles; role provisioning into a lost/new cluster is untested. This verifies logical database restoration with small synthetic fixtures, not Supabase Auth/Storage restoration, point-in-time recovery, encrypted off-site backup, large-data recovery time, or a complete disaster-recovery plan. Stored code remains unexecuted. Earlier browser/hosted evidence is recorded in its own checkpoint; those suites were not rerun for this script-only change.

References used for this implementation: [PostgreSQL 16 pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html), [pg_restore](https://www.postgresql.org/docs/16/app-pgrestore.html). pg_dump covers one database; cluster roles require separate recovery planning. The restore retains ownership and ACLs; it does not use no-owner/no-acl options.
