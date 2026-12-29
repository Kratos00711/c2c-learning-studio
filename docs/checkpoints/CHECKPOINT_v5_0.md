# Venture v5.0 synthetic text labs

An MFA-authenticated course author can publish a text lab with a title and instructions. Enrolled students can view and submit text or code up to 64 KiB. The single submission returns a receipt. Retrying identical text returns the same receipt and changed text is rejected. Each accepted submission creates one database audit event. The workflow is synthetic development only.

The hosted two-user smoke run exercised the full onboarding, course, quiz and lab workflow with real Auth and MFA. It covered cross-tenant denial, idempotent submission, changed retry, and a single audit event. The test resets its synthetic rate counters between phases. The migration has been applied only to the Free synthetic project. Next.js build and TypeScript checks passed.

No lab review, grade release, file uploads, execution, or lifecycle mutation coordination is implemented in this slice. Access changes racing with submission require further testing and coordinated database locks before live use. Release gates stay closed.

[Hosted test output](../../evidence/supabase-v5-labs.txt)
