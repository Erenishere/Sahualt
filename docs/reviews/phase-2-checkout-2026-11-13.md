# Phase 2 — Checkout, 2026-11-13

Status: Checkout implementation, preview/main deployment and direct acceptance complete. The updated frontend is live on 3000 and 3002. The separately approved owner-ID read grant is applied; ordinary and negotiated purchases/replays are verified. Phase 2 remains in progress.

## Changes

- Preserved the existing Address → Payment → Review COD flow, per-vendor server totals and independently idempotent checkout.
- Profile failures are visible with retry and manual address entry. A late or retried profile response does not overwrite edited delivery fields. Default/saved addresses and Back navigation remain supported.
- Delivery validation now reports field-specific errors inline, focuses the first invalid field, trims required values and normalizes empty optional fields to null before submission. Step transitions focus the current heading.
- Recovery storage is validated before reusing a checkout. A malformed or mismatched recovery record blocks new order submission and directs the customer to their orders. Requests are persisted before sending; uncertain failures retain their original key and payload.
- A definite HTTP 400 rejection restores address editing. Successful orders remain confirmed if browser recovery cleanup fails, with a visible warning instead of presenting the order as failed. Checkout state is keyed by account and vendor to avoid sharing state between customer sessions.
- The summary identifies an applied accepted offer. Receipt totals continue to come from the server.
- Narrow-screen step labels are arranged vertically, and summary variants have their own line. No payment integration, delivery fee, coupon or schema migration was introduced.

## Verification

- Frontend unit tests: **27 passed**, including delivery boundaries, normalization and recovery corruption/mismatch guards.
- Built-SPA visible browser tests: **17 passed**, covering eight Cart regressions plus validation/focus, default addresses, profile failure/retry, delayed profile responses, corrupted recovery, storage failure before submit, storage cleanup after order confirmation, rejected validation and duplicate-submit prevention. Evidence: `docs/uat/phase-two-checkout/fixtures/results-artifact.json`. These are API fixtures, not live service acceptance. The final mobile CSS and step-label bounding checks passed at 768/390/320px; screenshots were inspected.
- Direct preview acceptance: **16 passed, 0 failed; cleanup succeeded**, against 3002/5273. Evidence: `docs/uat/phase-two-checkout/live-preview/results.json`.
- Direct main acceptance: **16 passed, 0 failed; cleanup succeeded**, against 3000/5272. Evidence: `docs/uat/phase-two-checkout/live-main/results.json`.
- Both direct runs use real HTTP/database services and clearly labelled temporary local catalog fixtures, with no mocked successful API responses. Each verifies guest merge, persistence, account isolation, paused stock, server totals, two vendor orders, exact-key replay after deliberately dropping a real order response, saved default address, field validation, explicit profile-network failure/manual recovery, and owned accepted-offer checkout. A real customer creates an offer, the temporary owner accepts it, and the buyer checks out for the server-derived PKR 800 total (PKR 1,000 subtotal less PKR 200 agreed discount). Replaying the same request returns the existing order. These are fixture prices, not a merchandising or discount promise.
- Test orders were cancelled through the real API before scoped cleanup. Temporary users, addresses, vendor memberships, catalog rows, carts, orders, offers and associated events were removed. Existing catalog inventory, real shipping policies and coupons were not changed.
- Both production builds, type checks and lint passed; only the existing external-font/vendor-editor-image warnings remain. Frontend-only changes did not require a backend image rebuild or API restart.
- During initial direct QA, negotiated purchase stopped at offer creation with HTTP 500. The root cause and narrowly approved fix are recorded below; final direct runs passed after application.
- The runtime SQL error was `42501: permission denied for table vendors`. Existing `CreateOfferAsync` checks `catalog.vendors.created_by_user_id` to reject self-offers, but the commerce capability role lacks SELECT on that column. A direct read-only privilege probe with the actual commerce login confirmed owner-ID SELECT=false and public display-name SELECT=true.

## Approved and applied targeted grant

File: `backend/database/provisioning/commerce_offer_owner_read.sql`.

```sql
GRANT SELECT (created_by_user_id) ON catalog.vendors TO sahulat_commerce_runtime;
```

The file verifies the existing capability role remains NOLOGIN and non-privileged, and adds only this column read. It adds no write permission. The base `commerce_runtime.sql` was also corrected for future provisioning.

Tested in isolated PostgreSQL using that exact targeted grant: **130 backend tests passed, 0 skipped**. The Cart regression role now has column-level vendor reads instead of a blanket vendor-table SELECT, and the real-login HTTP regression creates an offer successfully through this restricted login. Evidence: `backend/obj/phase1-verification/a16018ac3061/results/phase1.trx`.

The user explicitly selected “Approve owner-ID read grant.” Only `commerce_offer_owner_read.sql` was applied to local `sahulat_ai_dev`. A post-application probe through `sahulat_api_commerce` verified owner-ID SELECT=true and catalog-listing UPDATE=false. No backend binary, API restart, migration, fee or coupon seed was needed.

## Builds and deployment

Checkout builds use `.next-checkout-preview` and `.next-checkout-main`, selected by `SAHULAT_CHECKOUT_PREVIEW=1` and `SAHULAT_CHECKOUT_MAIN=1`. The existing launcher supports `-CheckoutPreview` and `-CheckoutMain`, preserving the served Cart builds for rollback. Main frontend experiment flags remain disabled.

Main build ID: `GDbxnZC8mpU152dHOfYUC`. Preview build ID: `907gl2iVM1Zfv1kJfmo7w`. The main frontend was replaced only after preview acceptance, using the existing approved reload scope and `-CheckoutMain` launcher (launcher PID 30304). `/`, `/cart` and `/checkout` returned HTTP 200 with the expected main build ID; backend readiness remained ready. Port 3002 was verified against the preview build. Exact IDs and endpoints are also recorded in `docs/uat/phase-two-checkout/builds.json`. Prior `.next-cart-main`, `.next-cart-preview` and PDP builds are retained for rollback.

No Checkout acceptance blocker remains. Orders is the next customer step; this report does not claim the entire customer phase is finished.

Orders, Offers, Account/Notifications, Reviews and Storefront remain after this Checkout step in Phase 2.
