# v6.10 — keyboard search for workspace screens

Builds on [v6.9](CHECKPOINT_v6_9.md). After selecting a workspace, open Search or press `/` to find its live screens by name or familiar terms. Enter opens the first result. Escape closes the search and restores focus. The preference for the slash shortcut is stored in the browser, and the shortcut does not intercept typing in editable controls. Search uses the same navigation and state as the existing portal tabs, so a lab draft remains mounted during a screen change.

Student search covers Today, Learn, Practice and Feedback. Organisation search covers Overview, Build, People and Review. Admin search opens its current Organisations screen. Search filters screen links in the active workspace. Course content, other workspaces and planned screens are outside this feature.

The [Next.js build](../../evidence/v610-search-build.log), [32 Node tests](../../evidence/v610-search-node.tap) and [synthetic browser suite](../../evidence/v610-search-browser.log) passed. The browser exercised real student, staff and admin access, role-specific results, navigation, focus restoration, empty results, the shortcut preference, typing slash into a lab editor, and automated accessibility checks on the mobile search dialog. No database or hosting changes were required.
