# v6.8 — available practice on the student dashboard

Builds on [v6.7](CHECKPOINT_v6_7.md). Today now counts quizzes that can be started or resumed and labs awaiting submission. It shows closed quizzes separately, flags unknown timing, and opens the Practice workspace directly. An open quiz leaves the count when its estimated deadline passes. The database makes the final submission decision.

The dashboard reuses the existing signed-in, tenant-scoped quiz status endpoint and lab list. The displayed counts cover the records returned by those existing list limits. This change required no database migration, deployment or new service.

The feature-enabled [Next.js build](../../evidence/v68-practice-build.log) and [32 Node tests](../../evidence/v68-practice-node.tap) passed. The [wider synthetic browser suite](../../evidence/v68-practice-browser.log) exited zero. It used real student, staff and admin access and ran accessibility checks. Its mixed quiz/lab summary and deadline scenarios used controlled browser responses. The underlying quiz submission and receipt flow passed with real synthetic records at v6.7.
