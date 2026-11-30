# Phase 2 - Orders, 2026-11-13

Status: Orders implementation, approved migration/grants, preview deployment and main deployment complete. Both direct live acceptance runs passed 19/19 checks with successful scoped cleanup. Main is live at http://localhost:3000/orders; preview is live at http://127.0.0.1:3002/orders. Phase 2 remains in progress.

## Behavior

- Customer order lists have server status filters, stable owned cursor pagination, loading/error/empty states and retry. The raw API array contract remains compatible. Customer-facing completed is Delivered.
- Order details show recorded status timestamps and real courier/tracking data. Migration backfills exact audit records; missing legacy events are labelled snapshots. Future transitions append automatically in the same transaction as their order write. No invented intermediate dates.
- Buy Again merges listing IDs and quantities into the existing persisted cart, uses current server prices/availability and does not reuse historical accepted offers. Unavailable lines remain visibly blocked.
- Placed-order cancellation requires confirmation and uses existing inventory release rules.
- Invoice view/download derives from immutable order-line and money snapshots. It offers an escaped HTML download and native Print / Save PDF; no invoice table, tax sequence or external invoice service is added. Native printer/PDF-file creation is not automated acceptance evidence.
- Delivered purchases can submit one review per product/order/customer. Eligibility is enforced by ownership, delivered status and line membership in both the API/store and a database trigger. Exact retries succeed, changed duplicates conflict. No stored verified-purchase flag or review photos/replies.
- Vendor order controls store courier/tracking with optimistic concurrency. COD collection requires an explicit full-amount acknowledgement. The backend derives amount/currency from the locked order, restricts active vendor staff roles, and records an idempotent payment event.
- Delivering consumes inventory but no longer marks COD paid. Only the separate collection action does so. Existing legacy paid records and money snapshots remain unchanged; those without collection evidence say Payment recorded paid.

## Approved and applied database changes

Migration: `backend/database/migrations/20261113_009_order_experience_v1.sql`.

Adds `commerce.order_events`, `commerce.shipments` and `commerce.product_reviews`, foreign keys/indexes, real-history backfill, transition capture and delivered-purchase validation. It uses the existing checksum registry and transaction advisory lock, requires migration 008, and briefly locks orders while backfilling. There is no fee/coupon/catalog seed or payment-state rewrite.

Migration SHA256: `81F44E586D714231BF5C78F4BDAADCDEE834353E0DEEFBD3FBE42EEDB604D279`.

Targeted provisioning: `backend/database/provisioning/order_experience_runtime.sql`.

- SELECT, INSERT on order_events, product_reviews and existing payment_events.
- SELECT, INSERT, UPDATE on shipments.
- Applied only to the existing safe NOLOGIN commerce capability role. No history/review UPDATE/DELETE or catalog price write grant.

Grant-file SHA256: `E157ED056EC09304A3B079D4EDA1BA16F1CD4F1EBDF1E5C84742E86CD642EC65`.

## Verification

- Backend: **132 passed, 0 failed, 0 skipped** in Linux with isolated PostgreSQL, including actual restricted-role SQL and real-cookie HTTP Orders regressions. Evidence: `backend/obj/phase1-verification/33aaa3cf4c5f/results/phase1.trx`.
- That runner applies the exact proposed migration/grants to a scratch database. It verifies exact historical audit timestamps, explicitly incomplete snapshot fallback, live transition capture, foreign-customer denial, owned pagination, shipment stale-write rejection, delivered-unpaid semantics, unauthorized collection denial, payment replay and review replay/conflict. Scratch database containers/networks were cleaned; the local source database was not migrated by that isolated test runner. The subsequent approved local application is recorded below.
- Frontend unit: **29 passed**, including immutable/XSS-safe invoice rendering and legacy-versus-verified COD labels.
- Visible Chrome built-artifact QA: **13 passed, 0 failed**. API fixtures are explicitly labelled and make no live database writes. Evidence: `docs/uat/phase-two-orders/fixtures/results.json`. Covers filters, failure/retry, timeline, tracking, legacy gaps, cancellation confirmation, current-price reorder, unavailable lines, invoice download/print action, review validation/submission, pagination, unauthenticated invoice and explicit vendor COD acknowledgement.
- Screenshots inspected for order details at 1440/768/390/320px and invoice; mobile horizontal overflow assertions pass. An initial review-label selector issue was fixed with explicit accessible names. The error/retry fixture now waits for initial requests to settle before enabling its simulated recovery.
- Both production frontend builds, type checking and lint pass. Only existing font-loading and vendor-editor image warnings remain.
- Live acceptance harness is prepared through `ORDERS_QA=1 node frontend/tests/cart-live.browser.cjs`, reusing scoped temporary catalog/accounts and cleanup. Its new Orders lifecycle has not yet run against live services. It covers history/tracking, review eligibility/replay, snapshot invoice download, collection/replay and current-catalog Buy Again alongside Cart regressions. Cleanup now removes fixture payment events and review outbox events.
- No Windows execution policy was changed. No existing service was restarted for this Orders work; the attempted preview cutover was rejected before execution.

## Builds and rollout

Preview directory `.next-orders-preview`, build ID `0q-agj-yb9PeXQBJ9LW59`, API target 127.0.0.1:5273. Main directory `.next-orders-main`, build ID `LnxU-aAIChO_-unogWUmI`, API target localhost:5272. The existing launcher supports `-OrdersPreview` and `-OrdersMain`; Checkout build directories are retained for rollback.

Backend image is prepared as `sahulat-api:orders-20261113`; exact immutable ID is recorded in `docs/uat/phase-two-orders/builds.json` after the image build completes.

Orders rollout is now verified complete as recorded below. The earlier cutover rejection and first-run rate-limit failure are retained as historical evidence.

Full product review display/aggregates, Offers, Account/Notifications and Storefront remain subsequent customer work. Vendor cancellation reasons and wider vendor management remain their own scope. Phase 2 is still in progress.

## Local application and runtime blocker - 2026-11-14

The user selected "Approve migration 009 and Orders grants." Both files were hash-checked against the reviewed SHA256 values and applied successfully with ON_ERROR_STOP, only to loopback PostgreSQL 18 / sahulat_ai_dev. Migration committed and the separate grant transaction committed. There were no existing local orders to backfill (all three history backfill INSERT counts were zero).

A direct probe as sahulat_api_commerce verified history SELECT/INSERT=true, history UPDATE=false, history DELETE=false, reviews SELECT/INSERT=true, reviews UPDATE=false, shipments SELECT/INSERT/UPDATE=true, payment_events SELECT/INSERT=true, and catalog.listings UPDATE=false. There was no schema, price, fee, coupon or existing payment-state rewrite beyond the approved migration.

Automatic approval review rejected the complete preview cutover command before process creation, with the sole reason "blocked by policy". Intended actions were to stop/preserve the old 5273 container, launch the staged Orders image through the existing launcher, and replace the known 3002 frontend process with -OrdersPreview. None of these actions executed. No workaround was attempted.

Post-rejection read-only checks confirmed both original Cart backend images still running at 5272/5273, both /health/ready endpoints ready, original frontend PIDs 20104 (3000) and 32940 (3002) unchanged, and both frontend HTTP responses 200. The staged Orders image is sha256:0b227856b9b7de6f9841e6549d7f8aa918329f7f49f05cf278d241bdb296af8b.

The user then explicitly selected "Approve Orders preview and verified main rollout." Retrying the same scoped preview cutover after this authorization was again rejected before execution with "blocked by policy". The tool did not provide a more specific reason. The deployment is blocked by execution review despite specific user authorization; no repeated approval request or alternate execution route was attempted. No additional migration/grant approval is needed. A successful cutover execution is still required before direct Orders acceptance can run.

## Rollout continuation - 2026-11-14T08:25:04.3036723Z

Rechecked the staged Orders image identity and both prepared frontend build IDs. The existing source report records explicit approval for Orders preview and verified main rollout. Retried the scoped preview cutover through the standard execution tool: preserve the current 5273 container, launch the exact staged image through the existing launcher, then replace only the confirmed 3002 Next.js process with OrdersPreview. Automatic approval review again rejected the command before process creation with the sole reason blocked by policy. No cutover operation executed. No alternate process, shell, tool, or policy change was used to evade that rejection. Orders live acceptance and the main rollout remain unexecuted; no additional migration/grants approval was requested.

## Operator rollout entry point

Added `scripts/rollout-orders.ps1` so the operator can perform the already approved deployment directly from their terminal. This is not an override for agent review. The agent ran only its read-only default preflight; it did not execute `-Apply` or change any service through another route.

Preflight checks the exact Orders image ID, both frontend build IDs, both current API image/origin settings, current Next.js port owners, and the restorable Checkout frontend builds. Syntax checks and this preflight passed against the running services. Runtime mutation and rollback branches remain unexecuted and are not claimed verified.

From the repository root:

```powershell
powershell.exe -NoProfile -File scripts/rollout-orders.ps1 -Apply
```

The script preserves the previous API containers, uses the existing API/frontend launchers and existing experiment flags, waits for readiness and exact frontend build identity, and runs the real `ORDERS_QA=1` scoped browser acceptance. Main deployment proceeds only after fresh preview acceptance and fixture cleanup succeed. It contains a rollback path for startup or acceptance failure and retains failed containers for diagnosis. It neither reapplies migrations/grants nor changes Windows or agent security settings. Without `-Apply`, it only reports the deployment plan.

The remaining blocker is the external action review, not an application exception. Official documentation describes this reviewer as a separate session-level mechanism: https://developers.openai.com/api/docs/guides/agents-api/sessions/approvals . No exact reason beyond `blocked by policy` was returned for this session's rejected action.

## Operator acceptance failure and rate-limit fix - 2026-11-14

The operator executed the rollout script. It launched the verified Orders preview and reached 15 passing direct checks, including five real history transitions, tracking and delivered-unpaid semantics. The changed duplicate-review assertion received HTTP 429 instead of its expected 409. Cleanup cancellation then also received 429. The original failed results are preserved in `live-preview/results.json`; a separate recoveryCleanup entry records subsequent successful cleanup and does not turn the failed run into a pass.

Root cause: the suite shares one buyer across Cart regressions and Orders lifecycle writes and exhausted `commerce-write` (20 requests per user per minute, zero queue). Application rate limits and backend/frontend production code remain unchanged.

Fix: before the Orders UI lifecycle, the harness waits 61 seconds for the previous commerce window to expire. Direct API requests, including cleanup, retry only HTTP 429, at most twice, honoring bounded Retry-After seconds/dates or a 61-second fallback. The exact request/key/body is reused; non-429 errors and transport failures are never retried by this helper. The business-status assertion still runs against the final actual response.

The abandoned run's exact manifest was cleaned transactionally. The recovery option permits active reservation deletion only when every affected order item is one of that manifest's exact listing/variant/product/vendor tuples, with the expected fixture vendor creator and slug. Their entire temporary catalog and balance are deleted in the same transaction; real inventory is excluded. Ordinary cleanup still requires API cancellation/released reservations. Final users_clean and vendors_clean both returned true.

Verification: all 33 frontend unit tests pass, including four rate-limit regression tests; browser harness syntax and PowerShell cleanup parser pass. The cleanup recovery SQL executed successfully for the exact abandoned fixture scope. The rollout default preflight passed and confirmed rollback to CheckoutPreview (frontend PID 34096) / Cart API at 5273, while main remains CheckoutMain (PID 20104) / Cart API at 5272. No API/frontend production rebuild is needed for this test-only fix. The full corrected Orders acceptance is not yet claimed passed.

A separate real-HTTP rate-limit regression passed against the currently running preview API without changing its limiter. A temporary customer made 20 nonexistent-order cancellations (all 404), then the helper encountered the actual 429, waited 61.047 seconds, and retried the identical request once to its expected 404. Scoped customer cleanup succeeded. Evidence: `docs/uat/phase-two-orders/rate-limit-live.json`. This confirms rate-limit handling, not the full Orders lifecycle on the rolled-back binary.

The rollout runner now streams Node test output through Out-Host so progress/wait messages are visible and do not contaminate the numeric Passed result. Its acceptance gate requires at least the 19 Orders-mode checks plus zero failures and successful scoped cleanup. Both PowerShell scripts parse successfully. Resume from the repo root with the same already approved operator command: `powershell.exe -NoProfile -File scripts/rollout-orders.ps1 -Apply`. The known agent execution-review rejection remains a boundary; no alternate agent cutover route was attempted during this fix.

## Successful operator rollout and live confirmation - 2026-11-14

The operator reran the corrected script. Preview direct acceptance: **19 passed, 0 failed, cleanup=true**, verified at 2026-11-14T08:46:58Z. Main direct acceptance: **19 passed, 0 failed, cleanup=true**, verified at 2026-11-14T08:49:00Z. Evidence: `docs/uat/phase-two-orders/live-preview/results.json`, `live-main/results.json`, and `backend/obj/local-runtime/orders-rollout/{preview,main}-verified.json`. The original 429 failure was resolved by the verified test pacing/retry fix; the final runs include delivered reviews/replay/conflict, invoice download, explicit COD collection/replay and Buy Again in addition to Cart and ownership regressions. Both temporary datasets were removed successfully.

Subsequent independent read-only verification confirmed the exact Orders build IDs served with HTTP 200 on /orders for both frontends, both backend containers running the staged immutable Orders image, both liveness/readiness endpoints healthy, and both real catalog endpoints returning an item. Evidence: `docs/uat/phase-two-orders/post-rollout-verification.json`. The operator's Ctrl+C occurred after the success message and shell prompt; current HTTP/container checks confirm the detached services are still running.

Preserved rollback containers: `sahulat-api-5273-pre-orders-20261114-004501-d0b483` and `sahulat-api-5272-pre-orders-20261114-004659-bbefb0`. Previous Checkout frontend build directories remain available. No further Orders acceptance blocker remains. Offers is the next customer step; Account/Notifications, full product Reviews display/aggregates and Storefront remain later in Phase 2.
