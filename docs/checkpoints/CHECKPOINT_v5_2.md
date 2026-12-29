# Venture v5.2 synthetic grade corrections

A course reviewer with grading permission and MFA can propose a correction to a released lab grade, including a reason. A different eligible reviewer assigned to that course must approve it. Pending corrections do not affect the student's displayed grade. Approved corrections become the displayed grade and feedback. Every proposal and approval has a private audit event.

Corrections and approvals are immutable records. A submission has at most one pending correction. Repeating an identical proposal or the same approver's approval is idempotent. A transaction-scoped database lock serializes corrections for each submission. Cross-tenant access, student proposals and self-approval are denied.

The hosted synthetic three-account end-to-end test passed. It checked MFA, independent approval, tenant isolation, unchanged grade before approval, corrected grade after approval, retry behavior, audit records and fixture cleanup. The production build, TypeScript and 20 gateway tests passed. [Hosted evidence](../../evidence/supabase-v52-corrections.txt)

Rejection of a pending proposal and concurrent lifecycle mutation coordination remain future work. The operator must assign course grading permissions. Release gates stay closed. No production data was changed.
