# Phase 2 - Offers, 2026-11-14

Status: Offers deployed and verified on preview and main. Both direct acceptance runs passed 20/20 checks with successful scoped cleanup. Main is live at http://localhost:3000/account/offers. Migration 010/grants are applied. Container retention is bounded and old stopped attempts are cleaned. Phase 2 remains in progress.

## Changes and policy

- Customer offers use canonical `/account/offers` and `/account/offers/{id}`. Old `/offers` URLs redirect; internal links use the canonical page. The existing page was replaced, not duplicated.
- Customer and vendor lists filter on the server and support stable owned cursor pagination. Loading, empty, error/retry, unauthorized and missing-record states are separate. Generic product fixture images were removed from real offer cards.
- New offers expire 24 hours from creation. Each vendor or buyer counter resets the clock. The user explicitly confirmed three rounds: initial proposal is round 1, each counter increments it, and counters stop at round 3. Acceptance/rejection/withdrawal remain possible at the limit. The single policy value lives in offer_policy; each offer snapshots max_rounds, and UI reads it from the API.
- Buyer counter-again includes the current updated_at version; vendor decisions and buyer acceptance support the same concurrency guard. Mutations lock the owned offer, validate role, state, amount and expiry, and append actual events transactionally. Denied tenant/vendor writes do not run another tenant's expiry maintenance.
- One active offer is enforced per buyer + product, including accepted offers. An offer row stays the same through its counters. New clients submit a stable idempotency key; exact retries return the same offer, changed payloads conflict. Legacy callers without a key remain compatible and cannot create a second active product offer.
- Rules are immutable per-vendor versions with PKR floor and auto-accept prices. The review band is the range between these thresholds; blank bounds mean manual review. No rule and no default 60-percent auto-decline are seeded. Only explicitly configured deterministic thresholds auto-accept/decline; no AI agent negotiates. These thresholds apply across that vendor's new PKR offers. Each offer snapshots rule ID/version. Buyers never receive private rule prices; owner/manager-only endpoints manage them.
- Each offer exposes its recorded actor, action, previous/new status, amount, round and timestamp history. Configured auto-decisions record creation and the actual decision separately. Legacy records receive one explicit incomplete-history snapshot at their stored updated_at; existing expiry commitments are preserved rather than silently shortened.
- Product, variant, listing and vendor deactivation expire their open offers in the catalog transaction. Product advisory locks serialize creation/deactivation. A fixed owner-executed trigger supports this without granting catalog writers general commerce writes; its search_path is fixed and public EXECUTE is revoked.
- Every transition queues an outbox event with buyer and active vendor staff recipients, including deactivation expiry. Persisted inbox/preferences and notification delivery remain the subsequent Account/Notifications step; queued events are not claimed delivered notifications.
- Acceptance uses the existing owned accepted-offer ID, agreed-price cart and single-use converted state. No checkout token was introduced. A discovered existing rollback bug on consumed/invalid accepted-offer redemption was fixed by closing its data reader before rollback; the regression now verifies clean rejection instead of an exception.
- Customer acceptance is preserved if adding to Cart fails: the refreshed offer is accepted and offers a retryable Cart action. Vendor decisions always refresh authority after success or rejection. The UI never locally declares an offer expired based only on its timer.

## Approved and applied migration and grants

Migration: `backend/database/migrations/20261114_010_controlled_offers_v1.sql`.

SHA256: `EAB700D62448483825A809A70EBF53BCBB3BA7FF676C9DF83B822A91C0C59339`.

Adds offer_policy, versioned offer_rules and append-only offer_events, product/rule/round/idempotency metadata, the product uniqueness index, event/outbox capture and catalog deactivation triggers. It requires migration 009 and uses the existing checksum/advisory-lock registry. Offers are locked briefly during backfill/index creation. Existing conflicting active product offers cause an explicit transactional failure; the migration never silently discards a customer's active negotiation. It introduces no catalogue, fee, coupon or default vendor-rule seed.

Targeted provisioning: `backend/database/provisioning/controlled_offers_runtime.sql`.

SHA256: `75D4DBB0255A2E21172B2FEC8E49416216EBDCD9BA08923F9D529AFE4E70F14F`.

The existing safe NOLOGIN commerce capability role gets policy SELECT, rules/events SELECT+INSERT, INSERT on offer idempotency columns and UPDATE on the buyer proposal amount. It gets no UPDATE/DELETE on rules or history, and no catalog price write grant.

Read-only local database preflight confirms 009 applied, 010 unapplied, zero existing offers and zero duplicate active buyer/product groups. Evidence: `docs/uat/phase-two-offers/database-preflight.json`. The migration rechecks constraints transactionally when actually applied.

## Verification

- Backend: **136 passed, 0 failed, 0 skipped** in isolated PostgreSQL/Linux. The suite includes new store and real-cookie HTTP regressions for expiry/reset, all three rounds, stale counters, private rules, immutable version snapshots, optional threshold behavior, idempotent creation, product uniqueness, owned pagination, deactivation events/recipients and accepted-price single-use checkout.
- The exact migration/grants are exercised only in scratch. An SQL migration regression preserves a seven-day legacy expiry commitment and its exact stored snapshot timestamp/amount, rejects invented historical events and verifies deactivation expiry after migration. The final runner limits offer writes to the same existing column grants plus the proposed targeted additions. Final full-suite evidence: `backend/obj/phase1-verification/9eb7a1e62795/results/phase1.trx`.
- Frontend unit tests: **35 passed**, including timer semantics, legacy expiry display, amount validation and actor-specific counter bounds.
- Visible Chrome built-artifact fixtures: **12 passed, 0 failed**. Evidence: `docs/uat/phase-two-offers/fixtures/results.json`. Covers customer/server filtering, error/retry, recorded history, buyer counter validation/CAS, accepted-state recovery after Cart failure, round-limit closure, expiry, legacy gaps, pagination, private guest deep links, vendor rule validation/versioning and authoritative refresh after rejected decisions. These are labelled fixtures, not real-service acceptance.
- Customer screenshots at 1440/768/390/320px and the vendor rule screen were inspected. Customer widths pass horizontal-overflow checks; the final browser run also checks vendor 390/320px layouts.
- Both production frontend builds pass type checking/lint. Only the pre-existing external-font and vendor-editor image warnings remain. Backend production Docker publish passed. PowerShell parser and browser-harness syntax checks pass.
- Live acceptance is prepared via `OFFERS_QA=1 node frontend/tests/cart-live.browser.cjs`: 13 Cart regressions plus seven Offers scenarios, real PDP offer submission and key replay, vendor rules/queue, three-round negotiation, agreed-price checkout, deactivation and canonical redirects, with exact temporary fixture cleanup. It respects the unchanged commerce rate limiter. This mode has not yet executed against the staged Offers runtime.

## Packages and deployment boundary

Preview: `.next-offers-preview`, build ID `izEYrZnTTsT_XnqbwNC5j`, API 127.0.0.1:5273. Main: `.next-offers-main`, build ID `7uD2WOTctO1_-gCcqjsrF`, API localhost:5272. The existing frontend launcher supports `-OffersPreview` / `-OffersMain`; Orders build directories remain intact.

Backend: `sahulat-api:offers-20261114`, immutable ID `sha256:36dd9392b936341ebc23748c6f213e2a24ad135e9389e294719350e25a4189fc`. Identities and approval state: `docs/uat/phase-two-offers/builds.json`.

Remaining: operator preview deployment with real acceptance/cleanup, then verified main rollout. Migration/grants application and actual-login probes are complete. Prior execution-review rejections are not bypassed. No service was restarted and no Windows execution policy was changed by the agent during this step.

After Offers rollout, the next customer step remains Account/Notifications, then Reviews display/aggregates and Storefront. Notification delivery is an explicit integration dependency, not a completed claim here.

## Files changed in this step

- Database: `backend/database/migrations/20261114_010_controlled_offers_v1.sql`, `backend/database/provisioning/controlled_offers_runtime.sql`, `backend/database/tests/controlled_offers_backfill.sql`.
- Application/API: `backend/src/SahulatAI.Application/Features/Marketplace/{MarketplaceContracts,ControlledOfferContracts}.cs`, `backend/src/SahulatAI.Api/Controllers/{CustomerCommerceController,VendorCommerceController}.cs`.
- Persistence/tests: `backend/src/SahulatAI.Infrastructure/Persistence/{PostgresCommerceStore,PostgresControlledOffers}.cs`, `backend/tests/SahulatAI.UnitTests/ControlledOfferTests.cs`.
- Frontend components: `frontend/src/components/{customer-shop,customer-offers,offer-details,vendor-workspace,vendor-offer-manager}.tsx`.
- Frontend contracts/presentation: `frontend/src/services/{marketplace-api,vendor-api}.ts`, `frontend/src/types/marketplace.ts`, `frontend/src/lib/offer-presentation.ts`, `frontend/src/app/{layout.tsx,offers.css}`, `frontend/src/app/[...slug]/page.tsx`.
- Build/test integration: `.gitignore`, `frontend/next.config.ts`, generated `frontend/next-env.d.ts` and `frontend/tsconfig.json`, `frontend/tests/{offer-presentation.test.mjs,offers.browser.cjs,cart-live.browser.cjs}`, `scripts/{apply-platform-migrations,test-phase-one-postgres,run-local-frontend,rollout-orders}.ps1` (the existing Orders runner now clears OFFERS_QA to keep acceptance modes isolated).
- Review/evidence: this report and intentional `docs/uat/phase-two-offers/` JSON/screenshots.

Existing unrelated dirty work was retained. No commits, branches, package installations or dependency upgrades were made.

## Local application and operator rollout - 2026-11-14

The user selected "Approve migration 010 and Offers grants." Both files were SHA256-checked against the exact reviewed values and applied with ON_ERROR_STOP to the validated loopback sahulat_ai_dev target. The migration transaction and separate grant transaction committed. No existing offer row was changed/backfilled because the table was empty. The global policy row sets the confirmed limit of 3; no vendor threshold was seeded.

A direct probe through sahulat_api_commerce verified policy limit=3, rules/events SELECT and INSERT=true, rules/events UPDATE and DELETE=false, offer idempotency INSERT=true and buyer offered_price UPDATE=true. Catalog price UPDATE and direct EXECUTE on the owner-only expiry function are false. Evidence: `docs/uat/phase-two-offers/runtime-privileges.json`.

The standard scoped agent cutover command was rejected before process creation by automatic approval review with the sole reason "blocked by policy". No service mutation executed, and no alternate agent execution path was attempted. Post-rejection checks confirmed the old Orders containers still running, both API readiness checks ready, and both original frontend process owners intact (preview PID 15116, main PID 15896).

The existing `scripts/rollout-orders.ps1` runner now accepts `-Feature Offers`; its default remains Orders. It uses exact pinned Offers image/build IDs, preserves the inspected Orders deployment for rollback, keeps existing FashionCLIP configuration, streams visible real-service QA, requires all 20 Offers-mode checks and successful fixture cleanup before main cutover, and rolls back on failure. The original Orders path retains its 19-check gate. Both feature preflights and the PowerShell parser passed. Only read-only preflight was executed by the agent; the new Offers Apply/rollback path has not run and is not claimed verified.

From the repository root, the operator can resume with:

```powershell
powershell.exe -NoProfile -File scripts/rollout-orders.ps1 -Feature Offers -Apply
```

No further SQL/grant approval is needed. The automatic review rejection is an execution blocker, not an observed Offers application failure.

## Operator preview failure: checkout selector - 2026-11-14

The operator ran the Offers rollout. Seventeen direct live checks passed, including private rules, idempotent manual submission, all three rounds and real vendor acceptance. The next scenario successfully added the accepted offer to Cart and asserted the real API group total of PKR 850 and the owned acceptedOfferId. It then timed out locating an exact button name `Checkout this store`.

Root cause: the existing Cart button accessible name includes its visible arrow (`Checkout this store →`). The Offers-mode harness added `exact:true`, unlike the already working Cart/Checkout tests. This was a test selector error, not a demonstrated pricing, stock or order-creation failure. The selector now follows the existing partial-name convention. Production frontend/backend code, build IDs, image and schema are unchanged.

Added a visible built-artifact regression that places an accepted offer into a fixture Cart, verifies its PKR 850 server quote and enabled real arrow-labelled button, clicks it and reaches the checkout screen. Final visible fixture result: **13 passed, 0 failed**, including this regression. Both browser scripts pass Node syntax checks. Evidence: `docs/uat/phase-two-offers/fixtures/results.json`. These fixture checks do not replace the still-pending full direct live acceptance.

The failed live run reported cleanup=true. Its evidence is preserved as `docs/uat/phase-two-offers/failed-preview-checkout-selector.json`. The rollout restored OrdersPreview / Orders API on 3002/5273; main remains OrdersMain / Orders API on 3000/5272. The subsequent read-only Offers preflight passed, identified preview PID 22248 and main PID 15896, and verified the same immutable target Offers image/builds. No agent cutover was attempted through another path after the known automatic-review rejection.

Resume with the same operator command:

```powershell
powershell.exe -NoProfile -File scripts/rollout-orders.ps1 -Feature Offers -Apply
```

The full 20-check gate and mandatory cleanup remain intact; no check or limiter was bypassed. No rebuild, SQL change or additional database approval is required for this harness-only fix.

## Complete checkout navigation regression - 2026-11-14

The next operator run passed the corrected Cart button and entered checkout, then timed out on exact `Continue to payment`. The previous correction only covered the first handoff and was incomplete. Source inspection confirms both Continue to payment and Review order include a decorative arrow in the real accessible name; Place order has no arrow. The earlier and new failures both occurred in test selectors, and both scoped cleanups succeeded.

The Offers live test and its visible artifact regression now import the same `frontend/tests/support/checkout-journey.cjs` helper. It uses anchored accessible-name matches that allow the real decorative arrow and drives Cart, delivery fields, Payment, Review and the final Place order control. The fixture regression was extended through an actual UI submission to Order placed, asserting the PKR 850 fixture server total, one checkout request and an emptied Cart. All 13 visible browser fixture scenarios pass, and all three changed JavaScript files pass syntax checks. This confirms every remaining checkout control in the Offers path; full direct live acceptance remains pending.

Failure screenshots are now captured from the actual customer offer/checkout page if that direct scenario fails again. The second failed live report is preserved in `docs/uat/phase-two-offers/failed-preview-checkout-navigation-selector.json`. The 20-check rollout gate remains unchanged. Read-only preflight passed after rollback: OrdersPreview PID 35408 and OrdersMain PID 15896 remain served. Application artifacts and database schema are unchanged, so no rebuild or migration rerun is needed. The existing agent cutover review block is respected; the operator resumes with the same -Feature Offers -Apply command.

## Successful Offers rollout and container retention - 2026-11-14

Corrected direct acceptance passed **20/20 on preview** (2026-11-14T16:51:10Z) and **20/20 on main** (2026-11-14T16:52:49Z), with zero failures and cleanup=true in both. This includes complete negotiated checkout, exact-key replay/single-use conversion, deactivation expiry and canonical redirect, beyond the earlier 17-check failures. Reports: `docs/uat/phase-two-offers/live-{preview,main}/results.json`; deployment receipts: `backend/obj/local-runtime/offers-rollout/{preview,main}-verified.json`.

After the user identified accumulated Docker containers, inspection confirmed that previous rollout attempts preserved every stopped failure/rollback copy. Only two API containers were running; old copies were stopped. New application images require container recreation rather than simply restarting an old image, while the active main/preview names remain stable.

The existing rollout runner now prunes only its strictly named, stopped, read-only API containers after successful QA. It retains one rollback per port. On a failed rollout it retains only the newest failed attempt for diagnosis, plus one rollback, and only prunes after restoring API readiness. Containers with volume mounts or writable roots are excluded. Docker removal uses neither force nor volume removal; running services are protected. Housekeeping failure produces a warning and does not turn successful deployment into a rollback.

PowerShell parser and read-only preflight passed. Both retention plans were inspected with WhatIf first. After both actual acceptance reports passed, targeted cleanup removed five obsolete stopped API containers. Two active Offers API containers and two stopped Orders rollback containers remain. No image, volume, local database or media bind-mount data was removed. Active services were not restarted during this cleanup.

Post-cleanup read-only verification confirmed both exact Offers frontend build IDs, HTTP 200 at /account/offers, both API liveness/readiness endpoints, and both catalog endpoints. Evidence: `docs/uat/phase-two-offers/post-rollout-verification.json`. Retained rollback containers are `sahulat-api-5272-pre-offers-20261114-085111-f7f1e4` and `sahulat-api-5273-pre-offers-20261114-084932-026590`. Historical Cart rollback container references in older reports are no longer current; the current Orders rollback is preserved for each stage.

No Offers rollout blocker remains. Account/Notifications is next; notification delivery remains that step's explicit integration work. Full product Reviews display/aggregates and Storefront follow. Phase 2 is not complete.
