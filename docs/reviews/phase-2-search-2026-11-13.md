# Phase 2 search contract and UI refinement

Date: 2026-11-13. Screen: customer `/search`. Phase 2 remains in progress. This is a verified search increment, not completion of every Search MVP dependency.

## Changes

- Removed sorting over the loaded frontend array. The catalog API now accepts only `relevance`, `price_asc`, `price_desc`, and `newest`. Prices and public publication time are ordered across the complete eligible set with product UUID tie-breaks; subsequent pages use that same order. `relevance` preserves the existing UUID catalog order and is labelled **Catalog order**, without asserting measured semantic relevance.
- Added `totalCount` and `appliedSort` response fields. The count includes the complete filtered set before pagination, including empty pages. Query/filter eligibility, count and page are evaluated in one PostgreSQL statement. Price filters and representative listing selection use the requested currency, so a cheaper USD listing cannot hide an eligible PKR listing.
- Search requires published products, active vendors/variants/listings and confirmed positive available stock. Ranked image/semantic summaries also exclude unknown, zero, preorder and unavailable stock while preserving incoming retrieval order. Product details retain their separate unknown-stock handling.
- Applied category, min/max price, repeated controlled attributes and sorting live in the URL. Reload and browser Back restore them; changes reset pagination while retaining query, vendor and reviewed-voice provenance. Invalid links offer a clear recovery action before requesting results.
- Price inputs remain drafts until Apply, with positive/range validation. Accessible native shortcuts cover Rs. 500–15,000; numeric inputs support other API-valid prices. Category changes clear incompatible attributes. Categories and attribute definitions have independent loading, error and retry states.
- Load-more errors preserve existing cards. Request generations discard stale responses after navigation. Duplicate products and disappeared cursors surface a refresh notice rather than silently corrupting the result set/count.
- Cached image/voice results must match the requested modality. Missing/expired results cannot reuse another modality's cache. Missing product photographs show an explicit placeholder instead of a different product's photograph.
- Preserved existing design tokens, dark navigation, responsive filters and routed components. Search product imagery uses 4:5 proportions. No new package, migration, alternate application or route was added.

## Runtime boundary

The frontend increment was initially published against the previously running Windows API, with its honest compatibility state described below. The user subsequently authorized backend preview and verified rollout. A freshly built Linux API has now replaced that Windows process on port 5272; live exact counts and price/newest sorting are active. Windows policy was not changed, and no cached binary is presented as fresh evidence. See `docs/reviews/phase-2-backend-rollout-2026-11-13.md` for image identity, real API/browser acceptance and runtime details.

Frontend compatibility is deliberate: the older API can still serve catalog order and filters. The UI shows “Total count unavailable” and disables additional sorting when the API does not confirm support. An explicit price/newest link against that API shows an actionable unavailable error; it never silently sorts the loaded page. Experimental retrieval retains its returned order and does not advertise a complete-set price sort or exact count.

The approved frontend update preserves the existing main-site flags: live FashionCLIP catalog and experimental Pashto remain disabled on port 3000. Port 3002 is the separately approved isolated frontend preview. Current browser fixtures are labelled and confined to disposable Chrome contexts; none were inserted into the source database.

The frontend was rebuilt and reloaded on port 3000 after preview acceptance. Its previous production build is preserved at `frontend/.next-rollback-search-906034a5`. Backend PID 3988, created on November 9, remained unchanged during the frontend-only increment and was retired during the subsequently authorized fresh backend rollout.

## Verification

- **VERIFIED:** 18 frontend regression tests pass, covering URL state/validation, API sort/cursor/filter forwarding, older-API compatibility, semantic routing, reviewed-voice authority, homepage eligibility and role routing.
- **VERIFIED:** TypeScript, targeted ESLint and production builds pass. Existing external-font/vendor-editor-image lint warnings remain unrelated.
- **VERIFIED:** Fresh Linux full backend suite: **110 passed, 0 skipped**, artifact `backend/obj/phase1-verification/42d2a8476d90/results/phase1.trx`. After the final currency and HTTP assertions, the relevant search/publication suite passed **5/5, 0 skipped**, artifact `backend/obj/phase1-verification/f76c7b309157/results/phase1.trx`. These include real isolated PostgreSQL tests, not mocked SQL.
- **VERIFIED:** Visible Chrome acceptance: **19/19 on the isolated frontend preview**, then **19/19 on the updated port 3000 frontend**. Eighteen cases in each run use labelled browser-only API fixtures; one uses the real existing API. These cover server ordering and exact/loaded counts, paging, URL reload/Back, price validation, malformed links, failed/stale/duplicate pagination, category/attribute retry, old API behavior, stock eligibility, missing photos, modality-cache isolation, loading/empty/error states and 1440/768/390/320px layouts. Reports: `docs/uat/phase-two-search/results-preview.json` and `results-main.json`.
- **VERIFIED:** The existing visible homepage regression suite also passed **16/16** against the latest preview build after the shared card/cache changes; its report remains `docs/uat/phase-two-home/results.json`. This includes the reviewed voice/image/text fixture contract, without claiming live ML inference.
- **VERIFIED:** The PostgreSQL test runner's readiness race was reproduced: the image's temporary initialization server accepts Unix-socket connections before final startup. Readiness now checks TCP inside the scratch container. A subsequent targeted run passed and the runner cleaned its containers/network. The source database supplied schema/taxonomy through reads only.

The harness initially had an over-specific category label selector and an empty-page fixture cursor bug. Both were corrected; final acceptance reports contain the completed successful runs. Screenshots labelled `fixture-*` use synthetic browser-only data; `live-search-existing-api.png` uses the real existing API and explicitly exercises the compatibility state.

## Remaining Search MVP dependencies

The runtime dependency is resolved by the subsequent authorized backend rollout: the updated frontend now receives the real sorting/count contract from port 5272. The compatibility state remains covered for older APIs and retrieval modes without that contract.

Category result counts, vendor/location discovery facets, rating aggregates/filter/sort, persisted wishlist actions and Quick View/Add to Cart workflows remain pending their stored contracts and shared commerce/review work. Pieces/stitched taxonomy seed changes require a reviewed migration and separate application approval. No fake counts, reviews, city, wishlist, sale badge or disabled mock commerce action was added. The price slider is a bounded shortcut, not an inferred catalog price distribution. No full RRF composition, retrieval evaluation, live voice accuracy or ML readiness is claimed.

Counts/order are consistent for a stable catalog and within each database statement; this is not a session-long inventory snapshot. Stock/price changes between pages can change membership and require refresh. Load testing and ranking telemetry are not established by these checks. Existing query semantics were preserved; this increment does not introduce new relevance ranking.
