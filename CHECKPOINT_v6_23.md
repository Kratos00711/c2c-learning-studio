# v6.23 — course and lesson filtering

Builds on [v6.22](CHECKPOINT_v6_22.md). Learn can search loaded courses by title or course ID, search lesson titles, and filter by unfinished or self-marked-complete lessons. Course IDs continue to distinguish matching titles. Filtered lessons keep their original outline numbers. Previous and Next follow the full loaded course order. Lists retain their existing 100-record limits, and the interface labels the search as applying to loaded records.

The [Node tests](evidence/v623-learn-node.tap) and [final build](evidence/v623-learn-final-build.log) passed. The [first browser run](evidence/v623-learn-browser.log) failed at a dropdown label selector. After adding the explicit accessible name, the [full browser rerun](evidence/v623-learn-browser-rerun.log) passed. Its filtering and duplicate-title checks use simulated course responses, alongside real synthetic student, staff and admin authentication and accessibility checks. No migration was needed.
