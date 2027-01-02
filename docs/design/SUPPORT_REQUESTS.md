# Private support requests

## Product flow

An authenticated student or organisation member can open a private support request or complaint from the active workspace. The request stays in that workspace's tenant context. The requester can see their own request, its state, and the platform team's in-app response. An MFA-verified platform administrator can page the global queue, move a request between `open`, `in_progress`, and `resolved`, and save a response. The requester sees the response the next time the page loads.

The interface is available in the student and organisation portals and in the platform admin portal. It explains that request text is stored in the platform database, that email is not sent, and that file uploads are not available. It asks users not to include passwords, authentication codes, API keys, or other secrets.

## Data and access boundaries

- `venture_data.support_requests` stores the requester, tenant, workspace, category, title, details, state, response, response author, version, and timestamps.
- `venture_audit.support_request_events` stores lifecycle transitions and idempotency keys. It stores an MD5 fingerprint of response text for change detection; it does not duplicate response text in the audit row.
- Both tables use forced row-level security. Browser roles have no direct table access. Calls go through fixed, parameterised gateway commands and restricted `SECURITY DEFINER` functions.
- Request submission rechecks the authenticated identity, active person, active organisation, and either current enrollment or organisation membership for the selected workspace.
- Requester pages return only requests owned by that person in the selected organisation and workspace. Platform-wide queue and response functions require an active platform-admin record; the HTTP layer additionally requires verified MFA.
- Request writes use stable request IDs and versions. Repeating the exact request is safe; reusing an ID with changed content or replying from a stale version is rejected. Admin responses and state changes are audited.
- Responses are shown only inside the product. There is no mailer, upload, third-party support system, or new paid service.

## Limits and follow-up

Request title is limited to 120 characters, request details to 4,000 characters, and a staff response to 2,000 characters. The current queue and requester view are paginated. This feature does not yet define retention or deletion periods, attachment handling, email notifications, service-level targets, or an external escalation route. Those need explicit product and privacy decisions before real-user launch.

## Verification

The support migration has 35 pgTAP assertions in `tests/035_support_requests.sql`. The Docker restore harness also exercises concurrent idempotent submissions and competing administrator responses. The hosted synthetic regression verifies real password and TOTP authentication, membership/workspace checks, request creation and retry, MFA enforcement, admin response, and requester visibility. The browser regression submits a request from the organisation portal, responds in the platform queue, and confirms the response in the organisation portal.
