# Workspace discovery pagination

The signed-in workspace picker uses `POST /api/workspaces/list` to show organisations where the current identity has an active student enrollment or an active organisation membership. The API accepts:

```json
{"workspace":"student","after":null}
```

`workspace` is `student` or `organisation`. `after` is `null` for the first page or the last visible organisation UUID for the next page. The response keeps the existing `workspaces` array and adds a nullable `nextAfter` cursor:

```json
{"workspaces":[{"organisationId":"…"}],"nextAfter":"…"}
```

Pages contain at most 25 organisations. PostgreSQL orders by organisation UUID and fetches 26 rows to determine whether another page exists. The cursor is exclusive, so the next request starts strictly after the last displayed organisation. The UI appends and deduplicates page results.

The route verifies the Supabase access token before it calls PostgreSQL. Organisation workspace discovery still requires an MFA-verified session. The database command independently verifies that the identity maps to an active, eligible Venture person, filters inactive organisations and memberships/enrollments, and only returns the selected workspace type. The browser receives organisation identifiers only; the restricted database connection remains server-side. Direct execution is denied to `anon` and `authenticated` roles and granted to `venture_gateway`.

The older two-argument SQL function remains for compatibility with the earlier SQL contract. The HTTP route now uses `venture_cmd.list_workspaces_page(uuid,text,uuid)`. Both `/access` and the c2c `/studio` shell share the paginated picker. This is pagination for the current user's own visible organisations; it does not expose a global organisation directory.
