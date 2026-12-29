# v6.20 — protect unsaved lab review input

Builds on [v6.19](CHECKPOINT_v6_19.md). Entering a score or feedback marks a lab review form as unsaved. Reloading the queue or leaving the workspace asks for confirmation, and switching the selected review course is disabled until the input is saved or cleared. Filtering the queue keeps those forms mounted. Successful review saves clear the corresponding unsaved state.

The [build](../../evidence/v620-review-build.log), [Node tests](../../evidence/v620-review-node.tap) and [synthetic browser run](../../evidence/v620-review-browser.log) passed. The browser dismissed reload and sign-out confirmations, verified the review text remained, and completed the real review and release workflow. The [audit](../../evidence/v620-review-audit.log) records fixture cleanup. This guard covers new review score and feedback forms. Correction proposal and rejection inputs require further work.
