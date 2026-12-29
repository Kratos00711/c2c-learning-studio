# Venture v5.1 synthetic lab review

Assigned course staff with can_grade and MFA can see eligible enrolled students' text submissions, record a score out of 100 and feedback, and release the grade separately. A student sees only their own released grades. Review and release have separate private audit events. Identical retries succeed and changed reviews are rejected. Self-review and cross-tenant access are denied.

The hosted synthetic two-user workflow passed end to end, covering permission denial, review visibility before release, retry behavior, separate release and the student's released grade. The built app and 20 gateway tests passed. The synthetic migration was applied and its markers verified. [Hosted evidence](../../evidence/supabase-v51-review.txt)

The review record is immutable. Grade corrections and revision approval, lifecycle mutation coordination and independent review remain pending. Grading permission and course assignment require operator provisioning. Review UI is reached through the author Course Studio. Release gates stay closed.

The clean build and hosted smoke test were run in a temporary directory outside OneDrive because the OneDrive build contained conflicting chunks. Temporary copies of local connection credential files remain in that directory after automatic cleanup was blocked.
