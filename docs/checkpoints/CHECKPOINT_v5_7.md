# Venture v5.7 workspace discovery

Students can discover their active enrolled organisations and organisation members with MFA can discover their active memberships, avoiding a manually entered organisation ID. Discovery is bound to the verified subject, excludes inactive organisations and unrelated tenants, uses the existing restricted database role, and is limited to 100 organisations. IDs remain the display labels because organisation names are not yet modelled. The original manual ID path remains available.

The fresh disposable Docker harness passed 104 pgTAP assertions, including five workspace-discovery checks; all seven database concurrency tests passed. The 20 gateway tests, TypeScript check and Next.js build passed. [Docker evidence](../../evidence/postgresql-v57-docker.tap), [concurrency evidence](../../evidence/postgresql-v57-concurrency.tap)

A focused synthetic hosted run completed 22 checks, covering real sign-in, MFA, discovery isolation and revocation. [Hosted evidence](../../evidence/supabase-v57-discovery.txt) Two attempts at the full hosted regression were interrupted by connection reset and network EACCES respectively, and are not counted as passing runs. Their identified synthetic fixtures and disposable MFA factors were removed; a subsequent focused run completed its cleanup. The prior v5.6 full hosted workflow passed 109 checks. The smoke script now handles an idle owner connection error and attempts cleanup using a new connection; forced-disconnect cleanup has not been separately tested.

No production database was changed and no paid infrastructure was provisioned. The Supabase security advisor connector was unavailable; the work is not an independent security audit.
