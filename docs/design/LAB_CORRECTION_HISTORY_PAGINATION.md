# Lab correction history pagination

The organisation review screen exposes proposed score corrections only to the authorised course reviewer with a valid MFA session. A submission may accumulate more than 100 proposals over time, so the full correction history is now a 25-row keyset page rather than a truncated array.

`POST /api/workflow/correctionPage` accepts `{ orgId, submissionId, after }`. `after` is null for the first page or the last row's UTC `createdAt` and correction UUID. The server validates the exact cursor shape, verifies identity and MFA, and calls `venture_cmd.lab_correction_page` through the fixed restricted gateway. SQL verifies current reviewer authority against the released submission, orders newest first by `(created_at, correction_id)`, returns at most 25 corrections, and emits a lookahead cursor only when another page exists.

The page includes proposal details and any approval/rejection timestamps needed by the authorised review UI. It does not grant direct table access to the gateway or browser. A revoked reviewer cannot load another page; the UI clears protected correction data on 401/403. Appending a page deduplicates by correction ID and retains older rendered entries. Proposal creation refreshes the first page so the new proposal appears at the top.

The old unpaged `corrections` command remains for compatibility, but the current review UI uses `correctionPage`. The index supports `(org_id, submission_id, created_at DESC, correction_id DESC)` pagination. Docker pgTAP covers 30 corrections, timestamp ties, cursor precision, final-page exhaustion, approval/rejection state and role/tenant denial.
