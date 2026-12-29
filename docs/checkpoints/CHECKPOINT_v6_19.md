# v6.19 — review queue filters

Builds on [v6.18](CHECKPOINT_v6_18.md). Reviewers can filter loaded submissions by review state and search the lab title or student ID. Hidden cards remain mounted, so changing filters preserves a review form's unsaved values. The interface reports the number shown out of the loaded queue, which retains its existing 100-submission limit.

The [build](../../evidence/v619-review-build.log), [Node tests](../../evidence/v619-review-node.tap), and [synthetic browser run](../../evidence/v619-review-browser.log) passed. The browser exercised real staff and separate learner accounts, filtering, preserved unsaved input, review, release and student feedback. The [audit](../../evidence/v619-review-audit.log) records fixture cleanup. No migration was required.
