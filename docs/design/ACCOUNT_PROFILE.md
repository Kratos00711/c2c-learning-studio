# Signed-in account summary

## Scope

The Account and workspace disclosure shows the email Supabase Auth verified for the current account, the workspace the user just entered, and whether the verified session satisfied the staff/admin MFA check. It is a read-only account summary, not a profile editor or account recovery flow.

## Trust and privacy

- The browser receives these fields only in the successful workspace-access response, after the server verifies the Supabase identity and confirms access to that specific workspace. Failed or unauthorized workspace checks return no account summary.
- The email is read from Supabase Auth's verified user object. Browser-provided claims, the selected workspace control, and display labels do not grant access.
- `mfaVerified` reflects the verified access-token assurance level for this access check. Organisation and platform-admin workspace checks still require MFA server-side. Student access does not require staff MFA.
- No database row or browser persistence is added. The account summary remains in component memory and disappears when the workspace is left or the user signs out.
- Each later command continues to verify the current identity, role, eligibility, enrollment and tenant scope independently. The summary is informational only.

## Explicitly out of scope

This screen does not edit a name or email, change credentials, enroll or remove MFA, revoke other sessions, submit support requests, or promise identity recovery. Those flows need provider, abuse, retention and support-owner decisions. No recovery email or paid service is invoked.

## Verification

The hosted synthetic browser regression checks that a student receives their own verified email and a non-MFA student-session state, while an MFA-authenticated admin receives their own email and an MFA-verified state. It also runs the existing student, organisation and admin browser journeys. No production data is used.
