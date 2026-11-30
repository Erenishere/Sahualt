# Authentication and recovery - 2026-11-15

Status: implementation and isolated verification complete. The user approved
migration 012, grants and verified Auth rollout. SQL/grants are committed and
runtime privileges verified. Preview and main now run the Auth release; each
passed 24/24 direct checks with cleanup=true. Email recovery remains disabled. Gmail still
rejects authentication (SMTP 535), including the retest after the user reported
updating the local credential. External email delivery is not verified.

## Behavior

- `/login`, `/signup`, `/forgot-password` and `/reset-password` use the existing
  Sahulat design with responsive layouts, field errors and explicit failure states.
- Login accepts legacy passwords; new passwords require 12-128 characters and
  matching confirmation. Errors preserve input. Remember email stores only email,
  not passwords or an invented persistent-login session. Safe return paths survive
  navigation; recovery/auth routes cannot become redirect loops.
- Recovery availability is read from the actual API. Disabled delivery and failed
  capability checks remain visible. Eligible and unknown accounts receive identical
  generic accepted responses without account details or reset tokens.
- Tokens have 256 random bits. Only SHA256 digests are stored, one outstanding
  token per user, expiring after 30 minutes. Database locks and rechecks enforce
  one-use completion, replacement and a 60-second account request cooldown.
- Passwords remain Argon2id. Successful reset or another authorized password change
  invalidates outstanding reset links. Password-hash fingerprints in authenticated
  cookies revoke older sessions on subsequent requests. Cookies without the new
  fingerprint require sign-in again after rollout.
- Email links use the validated configured frontend origin, not Host headers.
  Tokens use fragments, are removed immediately from browser history and never
  enter browser storage/query strings. Existing origin protection remains; reset
  routes have request limits and no-store responses. SMTP requires STARTTLS and
  normal certificate verification, with bounded cancellation.
- Signup uses the existing Development-only registration endpoint. Public production
  registration and automatic email verification are not silently enabled.

## Executed verification

- **144 backend tests passed; 0 failed, 0 skipped** in isolated Linux/.NET and
  PostgreSQL 18: `backend/obj/phase1-verification/c4972ae96792/results/phase1.trx`.
  New tests cover expiry, cooldown/replacement, competing one-use resets, external
  password changes, narrow grants, real-cookie revocation, generic known/unknown
  responses, limits, replay and delivery failure. Mail is captured in process;
  these tests send no external email.
- **40 frontend unit tests passed**: `node --no-warnings --test tests/*.test.mjs`.
- **16/16 visible Chrome fixture checks passed** against `.next-auth-preview`.
  Report/screenshots: `docs/uat/auth-2026-11-15/fixtures/`. All four pages checked
  at widths 1440, 768, 390 and 320. Covers validation, failure/retry, signup/sign-in,
  password visibility, return paths, remembered email, unavailable recovery,
  fragment removal and reset completion. No fixture check counts as live SMTP.
- Both production Next.js builds and the Linux API image build passed. Existing
  vendor-image lint warnings remain. PowerShell/JavaScript syntax and read-only
  Auth rollout preflight passed. Account main/preview were identified as restorable before the approved cutover.

The initial baseline exposed production-origin fixtures using HTTP and an existing
shared-database race: notification dispatch could expire another test's deliberately
expired offer. Production fixtures now use HTTPS; PostgreSQL integration classes
share a non-parallel collection because random IDs cannot isolate a database-wide
consumer. The final 144-test run passed. A subsequent analyzer-only Assert.Single
cleanup preserves the same assertion.

## SMTP blocker and local configuration

The credential is stored in Git-ignored `backend/.local-smtp.json`, encrypted with
Windows current-user protection and excluded from Docker image context. Only a
verified/enabled configuration is decrypted into the launcher's private process
environment. Source, browser configuration, reports and image layers contain no
SMTP credential.

STARTTLS succeeded but Gmail rejected LOGIN authentication with 535. The user
reported updating the credential; the retest was also rejected. No external email
was sent. Local SMTP stays disabled until authentication succeeds. Sanitized
status: `docs/uat/auth-2026-11-15/smtp-check.json`.

Configure the correct sender account's app credential locally, not in chat:

```powershell
powershell.exe -NoProfile -File scripts/configure-local-smtp.ps1
powershell.exe -NoProfile -File scripts/test-local-smtp.ps1
```

The first command hides input and encrypts the value. The second authenticates
without sending mail and enables the local SMTP flag only on success. Gmail app
passwords require 2-Step Verification and can be revoked after a Google password
change: [Google instructions](https://support.google.com/accounts/answer/185833).
Transport reference: [.NET STARTTLS](https://learn.microsoft.com/en-us/dotnet/api/system.net.mail.smtpclient.enablessl?view=net-10.0).

## Database and rollout review

Specifically approved and applied to local `sahulat_ai_dev`:

- `20261115_012_password_recovery_v1.sql`, SHA256
  `14e2b056fa7cde49dc5cae617dd6fbc2e70c37a2f00d0eb6b019e5ebfbb753eb`.
- `auth_recovery_runtime.sql`, SHA256
  `e9edc9457a135a299ca762574d4b9e9932526218f1911418e1ea4e6958f07f84`.

Migration adds only the hashed reset-token table and security-definer functions/
trigger with fixed search paths and public execution revoked. Existing passwords
are not rewritten. The identity capability gets EXECUTE on issue/complete/revoke
only, not general password UPDATE or direct reset-table access. Migration/grants
passed in the disposable database and are now committed on the validated local
target after approval. The API never migrates on startup.

Prepared artifacts:

- API `sahulat-api:auth-20261115`, image ID
  `sha256:3d6c4e998b36a3e620301d3317e6c84d7c76f1554c4380aede6e73c23e1b866f`.
- Preview `.next-auth-preview`: `xGfXg16kkBVM3N5AxCwSN`.
- Main `.next-auth-main`: `QH_cpVXIG8fMv3DUXB0iF`.
- Metadata: `docs/uat/auth-2026-11-15/builds.json`.

After approval the existing operator runner supports:

```powershell
powershell.exe -NoProfile -File scripts/rollout-orders.ps1 -Feature Auth -Apply
```

The **24-check direct acceptance gate passed on preview and main**: 13 Cart/checkout,
eight Account and three Auth checks. Auth QA issues a hashed token through the real
function for its exact temporary customer, then verifies the real UI/API reset,
single use, old-session rejection and sign-in with the new password. This sends no
external email and is explicitly distinguished from SMTP delivery. Passwords and
tokens are redacted from failure evidence; scoped users/tokens are cleaned.

Preview acceptance/cleanup must pass before main rollout. Stable container names,
rollback on failure and one stopped rollback per port remain in use. Login/signup
can roll out while email recovery stays visibly unavailable. Actual external email
delivery still needs valid provider authentication and authorized real-mail QA.

## Approved database application

User approval: "Approve migration 012, grants and verified Auth rollout".
Both reviewed file digests were rechecked before applying the exact SQL through
psql with ON_ERROR_STOP to validated loopback PostgreSQL 18/sahulat_ai_dev.
Migration registry checksum was verified before applying grants. Evidence:
`docs/uat/auth-2026-11-15/database-application.json`.

The actual `sahulat_api_identity` login can execute only the intended issue,
complete and revoke reset functions. Direct token SELECT/INSERT, direct password
UPDATE, trigger-helper execution and public reset execution remain denied.
Evidence: `docs/uat/auth-2026-11-15/runtime-privileges.json`.

## Successful approved runtime rollout

Preview passed **24/24**, and main passed **24/24**, each with zero failures and
cleanup=true. Deployment receipts are
`backend/obj/local-runtime/auth-rollout/{preview,main}-verified.json`; real-service
reports are `docs/uat/phase-two-auth/live-{preview,main}/results.json`. Metadata has
the exact completion times and retained rollback container names.

The first preview attempt stopped when its browser page closed during the
rate-window wait. Thirteen Cart checks had passed; cleanup succeeded, automatic
rollback restored Account preview and main remained untouched. The failed report
is preserved at `docs/uat/auth-2026-11-15/failed-preview-browser-closed.json`.
The authorized retry passed the full gates on both stages. No application failure
was suppressed or counted as a pass.

Real Auth acceptance verified failed-login handling and password visibility, reset
through the real UI/API using a scoped database-issued QA token, one-use replay
rejection, prior-cookie rejection, old-password rejection and new-password sign-in.
No success responses were mocked and no external email was sent. The actual
`recovery-options` endpoint returns false on both stages, so Gmail failure is
visible rather than represented as working delivery.

Final HTTP probes confirmed both exact Auth builds at `/login`, `/signup`,
`/forgot-password` and `/reset-password`; both exact API images; liveness, readiness
and catalog contracts; disabled recovery capability; and stopped Account-image
rollbacks. Both exact successful test scopes passed idempotent committed-state
cleanup again. Evidence:
`docs/uat/auth-2026-11-15/post-rollout-verification.json` and
`docs/uat/auth-2026-11-15/cleanup-commit-verification.json`.

Final container retention is **two running Auth APIs plus two stopped Account
rollbacks**, one per port. Failed/obsolete disposable API copies were removed only
after passing acceptance. Main reused the existing FashionCLIP encoder; no database
volume, image or media data was pruned.

Once a valid local app credential passes `test-local-smtp.ps1`, an authorized
`-Feature Auth -Apply` run also detects SMTP configuration changes and recreates
the API even when its image ID is unchanged. It compares private configuration in
memory without printing credentials, preserves the old environment in the stopped
rollback, and retains the same verification gates. This prevents a corrected
credential from silently leaving the old disabled container environment active.
The final read-only preflight reports no pending configuration reload while SMTP
remains disabled.

Remaining blocker: Gmail authentication still returns 535. The implementation,
local secure reset lifecycle and deployment are verified; actual recovery-email
sending/inbox receipt is not verified and remains unavailable until that is fixed.
