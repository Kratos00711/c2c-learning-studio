# Platform admin organisation pagination

## Boundary

The browser sends only `after`, either `null` for the first page or a UUID cursor. The server derives the actor from the verified session, enforces staff MFA, validates the request shape, and calls the fixed workflow command. The browser receives only each organisation UUID and its active status. It receives no membership roster, credentials, private audit details, or direct database access.

## Database read

`venture_cmd.admin_organisation_page(subject, after)` is a `SECURITY DEFINER` function with a fixed search path. It checks that the subject resolves to an active, eligible person who is an active platform administrator. The function reads the private organisation table through its restricted owner role; `venture_gateway` can execute the function but cannot select that table.

Rows are ordered by UUID. The query fetches 26 rows, returns the first 25, and sets `nextAfter` to the 25th UUID only when the lookahead row exists. A follow-up request uses `org_id > after`, so it does not repeat the boundary. A cursor beyond the last row returns an empty page with no next cursor.

## UI behavior

The admin screen loads page one on entry and appends later pages while removing duplicate UUIDs. A successful status mutation updates the visible row from the database result, preserving the current page. Explicit refresh restarts at page one. Approval and organisation names remain described as unavailable in the screen.

## Limits

The cursor stabilizes ordering, not a database snapshot. Organisations added or changed during browsing may appear with their latest active state on a later read. Search, names, total counts, approval state, and bulk operations are outside this change.
