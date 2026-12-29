# v6.16 — lesson-to-lesson navigation

Builds on [v6.15](CHECKPOINT_v6_15.md). Students can move between adjacent lessons from the lesson screen using Previous and Next. The controls follow the loaded course order, disable at the ends of the list and while progress is being saved, and preserve each lesson's existing self-marked progress behavior. The course outline remains limited to the existing first 100 lessons.

The [build](../../evidence/v616-navigation-build.log) and [Node tests](../../evidence/v616-navigation-node.tap) passed. The first [browser attempt](../../evidence/v616-navigation-browser.log) failed earlier in the dashboard retry check. The [browser rerun](../../evidence/v616-navigation-browser-rerun.log) passed the full suite, including previous/next navigation and boundary states using simulated course responses, and real synthetic student, staff and admin access. No database migration was required.
