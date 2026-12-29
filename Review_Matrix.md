# v4 design review matrix

This is a self-review and action register, not a third-party security audit. Reviewer numbering is preserved (no item 5 in supplied feedback). Prior v3 findings remain requirements where relevant; conflicting architecture is replaced by v4.

| Claude finding | v4 decision | Remaining verification / owner |
|---|---|---|
| 1 Costs | Cloudflare Workers Paid + Supabase Pro $30 base; Railway Pro fallback; ₹6k monthly cash envelope, ₹8.5k monthly cohort offer; no founder salary claim | A: hosting spike/actual quote; C: signed buyer and runway, legal and reviewer costs |
| 2 Entity | Formation and partner agreements before live data; LLP proposed, CA/CS/lawyer selection; no claim incorporation mandated by DPDP itself | C: written professional approval, registration/contracts, privacy review |
| 3 Bypass | Disable Data API; server-only `pg` functions + restricted login; Edge/DO limiter outside SQL; public credential lookup off | A/B: direct hosted endpoint tests, actor/session tampering, rate/load/cost tests; Auth endpoint separate |
| 4 Mislabel | Title corrected; explicit design-only and unexecuted SQL | All: no security-ready claims until evidence and independent review |
| 6 Worker/scan | No worker or binary uploads in MVP; future dedicated LOGIN, narrow job functions; ClamAV isolated scanner later | A: worker grants/leases, scoped object capability and actual scan before upload release |
| 7 Signing premature | No public permanent credential, QR, signature or PDF engine now; partner may issue externally | C/A: domain/issuer agreement, funding and G5 later |
| 8 Pyodide CSP | Synthetic runtime spike before use; pinned assets, separate origin, no unsafe global CSP relaxation; fallback if fail | B/A: actual browser CSP and network/adversarial tests |
| 9 Offsite audit | Named private R2 checkpoint bucket + separate operator, daily digest chain and 90-day object lock, ₹250 backup/checkpoint reserve | A/C: verify storage pricing/locks, capture completeness, restore and alert; operator compromise residual |
| 10 Age | Institutional 18+ attestation with expiry; no self-declaration-only or default ID upload; minors deferred | C: verified partner protocol and legal approval; A: bypass/expiry tests |
| 11 Review capacity | 20 min primary + 20% second review + overhead; 28 h baseline, reserve 35 h, 40 h worst-case scenario; 20–30 learners | C: partner agrees hours; pilot measure actual grading time, throttle if exceeded |
| 12 Numbering/scope | Exact mapping, one vertical slice, 6h/week per founder assumption, no full marketplace/year-one feature commitments | All: weekly capacity and milestone check, G0/G4 before expansion |
| 13 Documents/DDL | 84-line compact plan plus executable reference DDL and 59 pgTAP assertions; no full schema fiction | A: execute, fix, add hosted and concurrency tests; all pending |

## Counterexample pass (design-level; not tests run)
- Direct browser Supabase RPC bypass: application schema not exposed, no anon/authenticated grant, Data API off; hosted settings can drift, so probe in G1 and before each live release.
- Gateway role stolen: can call allowed functions with fabricated actor; no raw table access, but actor impersonation remains a trust boundary. Rotate/revoke and audit, use separate owners and narrow commands. Do not claim RLS independently prevents gateway impersonation.
- Hyperdrive caches data: disabled for app configuration; test recent suspension/consent revocation. Request client closes, no stale global session variables.
- Rate counter rollback: independent Durable Object commits before DB call; no refund on failed transaction. Distributed prefilter not strict global protection; global budget first, per-key checks, caps/fail-closed. Auth provider still separately exposed.
- Nullable composite FK: required parent keys NOT NULL; tests intentionally insert null and mixed tenant IDs, including repeated quiz/course IDs across tenants.
- Definer owner policy too broad: no LOGIN or BYPASSRLS, narrow table grants and explicit command checks. Read owner cannot read keys, grading owner cannot read hidden lab tests. New functions require review and new grant tests.
- Simultaneous submit or audit failure: row lock, immutable option key assumption, same answer retry receipt and different answer rejection; injected audit collision should roll back grade + attempt. Real concurrency and eligibility mutation lock ordering remain untested and must be implemented.
- Pyodide incompatible on phones/CSP: optional only; accessible text/code submission baseline. No private datasets, no file upload, no automatic trusted grading from browser.
- Malicious upload/scanner downtime: uploads unavailable; future quarantine/scan fails closed and no execution. No paid scanner assumed in cost.
- Partner claims child is adult: institution is accountable attestor; manual escalation/reject if unreliable. Not perfect age verification, no claim of regulatory certification.
- No employer or buyer: core cohort does not depend on recruiter or networking network effects; no launch without funded agreement. Founder salaries not covered; renewals and willingness to pay remain unproven.
- Missing audit checkpoint or backup: alert/pause writes, independent operator and recovery drill; checkpoint only detects post-capture tampering, not unlogged/pre-capture events. Provider/owner compromise not impossible.
- Domain expires: no permanent QR now; future owned-domain renewal/governance gate. SMTP domain cost acknowledged before live.

## Evidence status
Local filesystem artifact structure, static assertion count and shell syntax checked when packaged. No PostgreSQL/pgTAP, Docker or Supabase hosted integration execution in this environment; package manager network access unavailable. No live credentials used. No legal review, buyer, cost quote, runtime spike, or independent security review completed. Next: run the local test harness and submit output with a commit hash before implementing additional modules.
