# v6.42 verification summary

v6.42 shows the learner the latest lab grade correction status while preserving release privacy and the prior grade until approval.

## Verification performed

- Local disposable Docker PostgreSQL: **986 pgTAP assertions passed** (17 new status assertions included).
- Local concurrency suite: **92 passed**.
- Logical backup/restore regression: passed.
- `npm test`: **44 passed**.
- `npm run typecheck`: passed.
- `npm run build` with `NEXT_PUBLIC_LESSON_REVISIONS=true`: passed.
- Synthetic migration runner: v6.42 migration applied and verified on `venture-synthetic-dev` (`rqkdjrgeiykuftpykakq`).
- Preview browser: passed after the initial rate-limited attempt; covered student Feedback's pending, approved and rejected states and mobile accessibility, along with the full home/student/organisation/admin walkthrough.
- Full synthetic workflow smoke: passed (exit 0), including exact pending/approved/rejected grade-page status and score checks, hidden proposal/rejection details, tenant/forged-input checks and fixture cleanup.

No production project was contacted or changed. No paid infrastructure was created.
