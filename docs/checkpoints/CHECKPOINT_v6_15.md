# v6.15 — enrollment directory recovery

Builds on [v6.14](CHECKPOINT_v6_14.md). When a directory page request fails, Studio clears the previously loaded members and paging cursor. Authors can reload the directory after access or service recovery. After enrollment, only the student selection resets, retaining the entered search and filter.

The [Next.js build](../../evidence/v615-directory-build.log) and [Node tests](../../evidence/v615-directory-node.tap) passed. The first [synthetic browser attempt](../../evidence/v615-directory-browser.log) failed while browsing; its disposable organisation was removed. The [rerun](../../evidence/v615-directory-browser-rerun.log) passed a simulated 403, cleared results, reloaded, and completed real paging and enrollment. The [fixture audit](../../evidence/v615-directory-audit-rerun.log) records cleanup.
