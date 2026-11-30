# Phase 2 product-detail core refinement

Date: 2026-11-13. Customer screen: product detail, following the verified homepage/search work. Status: **core implemented and verified against the isolated build; main deployment blocked by automatic approval review. Phase 2 is not complete.**

## Implemented

- Extended the existing public product response with an ordered gallery and a restricted specification projection. Active, unarchived photos are returned primary-first, then by stored sort order and UUID. Storage keys and other private media metadata are not exposed. No gallery photo is manufactured from the primary image.
- Specifications use active category mappings/definitions/options and public product/variant values. Raw proposals, unconfirmed AI suggestions and provenance/verification fields stay private. Variant specifications require a public listing. Selected-variant values override product-level values; SKU, colour, size and product ID come from the actual record. No care, neckline or per-piece data is inferred from descriptions.
- Added thumbnail selection, keyboard photo navigation, enlarged photos, modal focus containment/restoration, missing/broken-photo states and responsive gallery sizing. The main photograph no longer inherits the old thumbnail image height. No unrelated garment image replaces a missing photograph.
- Kept the existing forest/coral/ivory palette, dark header, serif headings, two-column gallery/buy-box pattern and routed product screen. Added accessible Description / Specifications / Vendor Details tabs, with keyboard navigation and honest empty content.
- Tightened required variant/size selection, including URL/reload restoration on both UUID route shapes. Unavailable/preorder listings cannot be treated as purchasable merely because a stock number is positive. Unknown, zero, negative or invalid stock is blocked. Quantity respects confirmed stock and the API's 100-unit order-line limit; the existing checkout editor now uses that same limit.
- Added Buy Now using the existing draft and checkout flow, with no automatic order placement. Add to Cart, Buy Now and opening an offer re-fetch the exact listing first. Changed price/quantity requires review; failed or stale requests cannot silently write a draft or navigate after the user leaves.
- Guest purchase intent keeps the exact variant/price/quantity in the existing session draft before redirecting to sign-in with the cart/checkout destination. This does not claim the later persisted guest-cart merge contract is implemented.
- Preserved own-store offer exclusion. The offer sheet now has native modal behavior, manual amount entry, validation aligned to the existing API, explicit review/confirmation, duplicate-submit prevention and retained input on failure. It never submits an offer automatically. Existing offer policy/version/history implementation was not replaced in this PDP increment.
- Until the multi-line cart step, adding another product or overwriting an accepted-offer draft is blocked with an Open Cart action. Existing cart intent is preserved instead of silently replacing it. This temporary safeguard is not presented as the required multi-line cart.

## Executed verification

| Check | Result | Evidence |
|---|---|---|
| Frontend regression tests | 21 passed | `node --no-warnings --test tests/*.test.mjs` |
| TypeScript and targeted ESLint | Passed | Existing frontend toolchain; no new package |
| Production preview builds | Passed | `.next-preview`; existing external-font/vendor-image warnings remain |
| Fresh Linux backend suite | 119 passed, 0 failed, 0 skipped | `backend/obj/phase1-verification/0a9939c5b968/results/phase1.trx` |
| Earlier targeted PostgreSQL/HTTP checks | 6 passed, 0 skipped | `backend/obj/phase1-verification/01a04a5e0077/results/phase1.trx` |
| Visible Chrome PDP fixture acceptance | 24 passed | `docs/uat/phase-two-product/results-preview.json` |
| Visible Chrome/read-only existing-catalog acceptance | 5 passed | `docs/uat/phase-two-product/live-preview/results.json` |

The final full backend run covers the final public projection, including exclusion of a variant without a public listing. Its PostgreSQL regression checks gallery ordering/archive exclusion, confirmed product/variant specifications, private raw/AI values, draft-product isolation and suspended-vendor isolation. Source database schema/grants were not changed. The scratch runner cleaned its database/container/network.

Visible fixtures cover gallery/zoom focus, required size, stock bounds, unavailable variants, URL identity, tabs/spec overrides, Buy Now, retained guest intent, stale price/quantity/stock, late responses/navigation, not-found/API/offline/empty states, invalid variant links, missing photos, own-store offers, explicit offer confirmation/failure/retry, existing-cart preservation and 1440/768/390/320px layouts. Successful business responses in that suite are synthetic only inside labelled disposable browser contexts. No real order or offer was submitted.

The separate real-catalog suite uses the actual local development records and API, with no successful response substitution. It checks the public projection across the current catalog, actual image reads, selected listing/price, zoom/tabs, responsive layouts and guest Buy Now sign-in intent without placing an order. The selected real product had one stored photograph and no public specification values; populated multi-photo/spec states are established by the isolated SQL/browser fixtures, not invented live data. These local UAT records do not certify production data quality.

Screenshots were visually inspected against the supplied Frame 02 structure and the existing brand. This is structural/interaction verification, not a claim of pixel-identical reconstruction. Real and fixture screenshots are labelled separately. The first browser pass exposed a native modal Tab-cycle gap; an explicit focus loop fixed it. Visual inspection also caught the pre-existing global thumbnail rule shrinking the new main photo; scoped sizing and a rendered-size regression fixed it.

## Runtime and deployment status

The verified PDP image is `sahulat-api:pdp-20261113`, immutable image ID `sha256:5ed87e32b13f4efc42abfffa70a89584efd47b0e8a62e1c0c713c28efdac4f8a`. It is running as the isolated API preview on port 5273. The main API remains the previously verified Search image on 5272; the main frontend on 3000 also remains unchanged.

The successful browser runs used the existing acceptance harness pattern: the disposable browser kept origin `localhost:3000` while reading the isolated frontend build and, for real PDP checks, the API preview. They did not replace the user's main frontend/backend processes.

After the main cutover was rejected, a directly usable preview profile was prepared: frontend `http://127.0.0.1:3002` with `NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:5273`, API `Frontend:Origin=http://127.0.0.1:3002`, and normal frontend experiment flags disabled. Using the IPv4 host keeps preview cookies separate from the main `localhost` site. The existing launcher now accepts this explicitly allowlisted preview origin on port 5273 and refuses changing the main 5272 origin. The API's CORS response and public contract were verified for that origin.

**The direct frontend preview is not running:** automatic approval review rejected its start, so direct-browser acceptance for this final address/profile could not run. The earlier 24+5 successful cases establish the same PDP application code through the isolated browser harness. Do not describe the new direct preview URL or main PDP deployment as live until their service actions are permitted. Sanitized current state is in `docs/uat/phase-two-product/runtime.json`.

Automatic approval review rejected the necessary main API stop/preserve/start cutover command and later the isolated frontend start command. The tool supplied only “blocked by policy” as its stated reason. No alternative routing was applied to the production frontend, and no attempt was made to bypass either rejection. Windows policy, live database schema/grants, existing orders/products/stock and main services were left unchanged. The tested frontend build, PDP image, source and screenshots are ready for review and an explicitly approved rollout.

The user then explicitly approved “PDP preview and main rollout.” A fresh attempt to start the direct preview was still rejected by the execution tool with “blocked by policy.” This is an execution-tool rejection, not a new Windows Application Control result; further user confirmation is not being requested. The agent did not attempt an alternative tool or wrapper to execute the rejected action.

For operator use, the existing frontend launcher now has `-PdpPreview`. It starts only the already prepared build on `127.0.0.1:3002`, using API preview 5273, and refuses an occupied port or changed experiment flags. Its syntax and build prerequisites were checked; the agent did **not** execute it after the rejection. From the repository root, the operator can run:

```powershell
powershell -NoProfile -File .\scripts\run-local-frontend.ps1 -PdpPreview
```

Main deployment remains unperformed. It should follow direct-preview acceptance once service execution is permitted. No new approval request is required from the user for the already authorized scope.

## Remaining MVP dependencies

- Main deployment and the final direct-preview restart/acceptance are pending the blocked service actions.
- Canonical product slugs and UUID redirects need the planned slug persistence/migration. Existing UUID routes remain supported; no guessed slug mapping was added.
- Persisted multi-line/guest-merge cart and Get-the-Look depend on the next Cart step. The current draft is still one item; this increment protects it from silent replacement.
- Delivered-purchase reviews, stored aggregates and the Reviews tab depend on the Reviews workflow. No fabricated zero count, stars or review action was added.
- Per-piece/care data, real vendor city, delivery fees/thresholds/ETA and sale metadata require their actual stored contracts. No shipping, authenticity certification, discount, returns or delivery-price promise was invented. Related recommendations were omitted because no measured recommendation contract exists.

These are MVP work still to complete, not a reclassification as deferred scope. Cart/checkout/offers/reviews and the rest of the customer phase remain in the approved build order.

## Files changed in this step

1. `backend/src/SahulatAI.Application/Features/Marketplace/MarketplaceContracts.cs`
2. `backend/src/SahulatAI.Infrastructure/Persistence/PostgresPublicCatalogReader.cs`
3. `backend/tests/SahulatAI.UnitTests/PublicProductDetailsTests.cs` (new)
4. `frontend/src/types/marketplace.ts`
5. `frontend/src/lib/product-presentation.ts` (new)
6. `frontend/src/lib/dialog-focus.ts` (new)
7. `frontend/src/components/product-gallery.tsx` (new)
8. `frontend/src/components/product-information.tsx` (new)
9. `frontend/src/components/customer-shop.tsx`
10. `frontend/src/app/design-system.css`
11. `frontend/src/app/[...slug]/page.tsx`
12. `frontend/tests/product-presentation.test.mjs` (new)
13. `frontend/tests/product-detail.browser.cjs` (new)
14. `frontend/tests/product-detail-live.browser.cjs` (new)
15. `scripts/run-local-vendor-api.ps1` (preview-origin option)
16. `scripts/run-local-frontend.ps1` (operator-only PDP preview option)
17. This report and `docs/uat/phase-two-product/` evidence.

No commit, branch, schema migration or production rollout was created by this step.
