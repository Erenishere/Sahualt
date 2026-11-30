# Phase 2: Account and Notifications — 2026-11-14

Status: implementation, isolated database tests, both production builds and visible
fixture QA verified. The user approved migration 011, targeted grants and preview
then verified main rollout. Migration/grants are committed and runtime privileges
verified. Preview and main are now live with 21/21 real-service checks and scoped
cleanup successful on each stage. SMTP/password
recovery was explicitly deferred by the user ("will do it later move forward").

## Implemented behavior

- Canonical `/account`; `/profile` redirects. Private profile name/phone edits,
  actual email verification status, Orders/Offers/Saved/Notifications links and
  vendor workspace access for dual-role users. Failed loading never becomes an
  empty editable profile; failed saves retain the draft.
- Saved delivery addresses support validation, edit/default, confirmed removal,
  ownership checks, optional timestamp conflict detection and default promotion.
  Archiving does not rewrite order delivery snapshots. Per-user writes serialize;
  limits are 50 active addresses and 100 followed stores.
- Follow/unfollow from storefront; the private list persists in Account. Follows
  create no messages, promotions, feed or notification subscription. Unavailable
  stores remain recognizable in the customer's list.
- `/account/notifications` works for every authenticated role. Owned inbox,
  unread-first keyset pagination, mark read/unread and per-event in-app preferences
  cover the exact ten required event types. Failed inbox/preferences reads remain
  errors rather than fabricated empty/default success states. Guests do not
  request private account data.
- A bounded API background worker consumes real offer/order/inventory outbox
  events. SQL transactions and `FOR UPDATE SKIP LOCKED`, unique source/user rows
  and separate consumer receipts prevent duplicate delivery across workers.
  Generic outbox processing state is preserved for other consumers. Delivery
  resolves current active recipients and preferences; revoked/read-only vendor
  members receive no new vendor alerts. Read/unread updates cannot edit content.
- Due offers expire without requiring a page view. Known inventory crossing the
  existing low-stock threshold (5 available units) emits one event per crossing;
  staying below the threshold does not repeat alerts. No historical low-stock or
  sample inbox data is seeded.
- Recovery remains disabled with an explicit email-unavailable message. Only the
  configured `in_app` channel is accepted; no email is sent or falsely reported.

## Verification

VERIFIED:

- 141 backend tests executed/passed, zero skipped/failed, in isolated Linux .NET
  with PostgreSQL 18/pgvector. Report:
  `backend/obj/phase1-verification/2a4ef3cba594/results/phase1.trx`.
  Five new tests cover addresses/defaults/stale edits/order snapshots, owned
  bookmarks, all ten notification types, competing workers/deduplication,
  preferences, low-stock crossings, revoked members, restricted runtime grants,
  real-cookie API boundaries, corrupt/round-trip cursors and rejection of null/zero/oversized worker batches.
- 38 frontend tests passed: `node --no-warnings --test tests/*.test.mjs`.
- 18/18 visible Chrome checks against the built preview with labelled intercepted
  HTTP fixtures; no application server or database writes. Report and screenshots:
  `docs/uat/phase-two-account/fixtures/`. Widths 1440, 768, 390 and 320 tested.
  The initial 16/18 run exposed an incorrect expected validation label and an
  assertion before the unread-filter response rendered. Both test issues were
  corrected; the final 18/18 run includes screenshots and no page runtime errors.
- Backend Docker image packaging passed; an interrupted NuGet package download retried successfully.
- Both isolated Next.js production builds passed compile, types and lint. Only
  the previously existing font/vendor-image lint warnings remain.
- Live harness JavaScript and launcher/migration PowerShell syntax checked.
  Migration applier plan inspected without `-Apply`.

VERIFIED: the 21-check direct Account rollout gate passed on preview and main
(13 existing Cart/checkout regressions plus eight real Account/inbox checks each).
Both reports have zero failures and cleanup=true. No mock-based check is counted
as direct/live acceptance.

Prepared artifact identities:

- API `sahulat-api:account-20261114`, image ID
  `sha256:2f94af541471793be65a420328297e27e951ed0940ea2b974e434dbc3a9986b0`.
- Preview `.next-account-preview`: `mAXPKcb8ALGjWsDMLQryB`.
- Main `.next-account-main`: `9vnzXCxlrPlUvxn9W6baq`.
- Machine-readable metadata: `docs/uat/phase-two-account/builds.json`.
- Read-only Account rollout preflight passed, identifying running OffersPreview
  and OffersMain as restorable. Both API liveness/readiness/catalog probes passed.
  These checks preceded the now-completed approved Account cutover.

## Database review and deployment

Approved files applied to the validated loopback `sahulat_ai_dev` target:

- `backend/database/migrations/20261114_011_account_notifications_v1.sql`
  SHA256 `5d740262ec88256ac5984e6403ab5ec5adf17a5bac13ef88b94b5c31f3dfe197`.
- `backend/database/provisioning/account_notifications_runtime.sql`
  SHA256 `47e198211e8ac225b60056433d4a0b339bf1caeff763984d57f8fddf3a28d096`.

Migration adds bookmark/inbox/preference/receipt tables, indexes, dispatcher and
low-stock trigger. Runtime grants are limited to those features, profile
verification metadata and address archive metadata. Security-definer functions
have fixed search paths and public execution revoked; the commerce capability
can execute only the bounded dispatcher. No new login, credentials or email
provider is introduced. The API never migrates on startup.

The migration runner preserves migration 010's exact already-approved historical
CRLF digest for its one known logical content; the applied SQL and registry are
not rewritten. Unexpected content still mismatches. Every migration's committed
checksum is checked immediately before allowing the next migration, because this
psql ignores the exit argument to `\quit` in SQL scripts. The scratch runner also
copies only schema/global policy and taxonomy, including the existing offer
policy and notification dictionary; no source users, catalog inventory, orders
or credentials are copied into test fixtures.

The existing `scripts/rollout-orders.ps1 -Feature Account` runner stages preview
before main, pins prepared API/build identities, gates each stage on fresh direct
acceptance plus scoped cleanup, and restores the previous runtime on failure.
Use `-Apply` only after the specific migration/grant and rollout authorization.
Repeated runs keep stable active container names and at most one stopped rollback
per port; running, writable or volume-backed containers are excluded from pruning.
Cleanup now removes exact temporary listing outbox events too, allowing their
notification/receipt cascades without leaving UAT alerts behind. Confirmed UAT
orders are cancelled through their owned API before fixture removal.

Password recovery/email stays deferred. After this rollout, product Reviews and
Storefront remain in the Phase 2 customer sequence; Phase 2 is not complete.

## Approved database application

User authorization: "Approve migration 011, grants and verified Account rollout".
Reviewed SHA256 identities were rechecked before the exact migration and grant
transactions were executed with ON_ERROR_STOP. Migration registry checksum was
verified before grants. Both transactions committed. Evidence:
`docs/uat/phase-two-account/database-application.json`.

The actual `sahulat_api_commerce` login passed all capability checks, including
profile verification read, address archive, private bookmarks, inbox read/read-state
updates, preferences and dispatcher execution. Direct inbox insertion/content
updates, outbox SELECT and execution of the trigger helper remain denied. Evidence:
`docs/uat/phase-two-account/runtime-privileges.json`.

## Successful approved rollout

The agent executed the existing `-Feature Account -Apply` rollout under the user's
explicit authorization. Preview passed 21/21 at 2026-11-14T17:48:22Z. Main passed
21/21 at 2026-11-14T17:50:05Z. Both have zero failures and cleanup=true:
`docs/uat/phase-two-account/live-{preview,main}/results.json`. Deployment receipts
are `backend/obj/local-runtime/account-rollout/{preview,main}-verified.json`.

Real verification includes profile persistence/canonical redirect, owned versioned
address edits, default promotion/archive without changing order snapshots,
private persisted bookmarks, honest deferred recovery, actual outbox-worker
notification delivery/deduplication/ownership, read/unread, supported channels and
suppression for one recipient while another receives their real event. No email
provider was configured and no recovery email was sent.

Final probes verified both exact Account frontend builds at `/account` and
`/account/notifications`, both exact API image identities, liveness, readiness and
catalog contracts. Main reused the existing FashionCLIP encoder. Evidence:
`docs/uat/phase-two-account/post-rollout-verification.json`.

Docker events show that the saved preview rollback was destroyed during acceptance
before the runner's housekeeping; the actor was not identified. The previous
verified Offers image remained available. A stopped preview rollback was restored
from that immutable image and the unchanged local runtime configuration, without
starting it or restarting either active service. The obsolete stopped Orders
preview copy was then removed after validating its exact managed name, image,
read-only root and absence of volumes. Evidence:
`docs/uat/phase-two-account/preview-rollback-restoration.json`.

Final retained state is two running Account APIs and one stopped Offers rollback
per port. Main rollback is
`sahulat-api-5272-pre-account-20261114-094823-2856b6`; preview rollback is
`sahulat-api-5273-pre-account-20261114-094630-e45d8b` (created, never started).
The retention helper now also recognizes created rollback copies and immutable-ID
API images with verified Sahulat API tags; both exact keep plans passed WhatIf.
Missing expected rollback copies produce a housekeeping warning. Running/writable
containers and volume-backed containers remain excluded.

The scoped cleanup helper now checks committed absence of its exact users/vendors
after psql completes, so an ignored `\quit` exit argument cannot masquerade as
successful cleanup. Both exact rollout manifests passed idempotent cleanup and the
new committed-state check. Evidence:
`docs/uat/phase-two-account/cleanup-commit-verification.json`. Tooling syntax checks
passed; these final housekeeping checks required no application rebuild.

No Account rollout blocker remains. SMTP/recovery stays explicitly deferred by
the user. Product Reviews and Storefront are next in Phase 2.
