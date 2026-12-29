# v6.9 — student lab feedback and submission history

Builds on [v6.8](CHECKPOINT_v6_8.md). Today opens the Feedback workspace directly. Feedback automatically loads the learner's released lab grades and shows scores, comments and last update times. A learner can open a grade's submitted source, timestamp and receipt without leaving Feedback. Loading, empty and retry states are visible. Practice stays mounted during navigation so an unsaved lab draft is preserved.

The screen uses the existing tenant-scoped `labGrades`, `labs` and `labSubmission` reads. It requires no schema or permission changes. Approved corrections use the existing released-grade projection. Pending reviews and correction proposals remain private under that projection.

The [Next.js build](../../evidence/v69-feedback-build.log), typecheck and [32 Node tests](../../evidence/v69-feedback-node.tap) passed. A [focused mobile browser check](../../evidence/v69-feedback-isolated-browser.log) exercised navigation, retry and receipt display with simulated responses.

The [synthetic browser run](../../evidence/v69-independent-review-browser.log) used separate reviewer and learner identities. It verified that an unreleased review stayed hidden, then verified the released score, comments, submitted source, receipt and automated accessibility checks. The [fixture audit](../../evidence/v69-independent-review-audit.log) found zero disposable workflow users or browser fixtures after cleanup.

The [wider browser suite](../../evidence/v69-feedback-general-browser.log) also passed student, staff and admin flows, the mobile feedback accessibility check, and the unsaved-work guard.
