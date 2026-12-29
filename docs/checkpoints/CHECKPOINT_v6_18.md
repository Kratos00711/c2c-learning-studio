# v6.18 — review queue recovery

Builds on [v6.17](CHECKPOINT_v6_17.md). Changing the selected review course clears the previous course's submissions and correction data. A failed review queue refresh also clears those records so the reviewer is not left acting on stale data. The course selector is disabled while a request is running.

The [Next.js build](../../evidence/v618-review-build.log) and [Node tests](../../evidence/v618-review-node.tap) passed. The [focused browser check](../../evidence/v618-review-isolated.log) exercised course changes and an access-denied refresh with simulated responses. The [synthetic browser run](../../evidence/v618-review-browser.log) passed real lab submission, independent review, release and student feedback. The [fixture audit](../../evidence/v618-review-audit.log) records cleanup. No database migration was required.
