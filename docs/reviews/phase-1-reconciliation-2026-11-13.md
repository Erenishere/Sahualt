# Sahulat Phase 1 reconciliation

Date: 2026-11-13. Scope: audit the existing application, consolidate tokens, and correct the five P1 behaviors. No Phase 2 screen or route has been built. The working tree already contained substantial changes; the file list below identifies files touched in this task, not all existing changes.

## Authority and evidence

Applied the reconciliation patch first, then Final Requirements, the supplied Frontend Development Blueprint, design, product specification, and the schema from `sahulat-codex-pack.zip`. Repository source determines current behavior. The schema pack describes the old research database and has not been replayed. The original implementation performed no migrations, database provisioning, dependency changes, commits, or service launches/restarts. The verification follow-up below starts the frontend and isolated test containers and uses temporary browser accounts; it does not apply source database migrations.

“Exists” below means source evidence, not successful browser acceptance. Next's catch-all route does not make every path valid: it explicitly checks supported paths. The `/vendor/[vendorId]` legacy redirect also intercepts several otherwise missing vendor paths.

## Route audit against Patch section 4

| Canonical route | Current behavior and mismatch |
| --- | --- |
| `/` | Exists; existing marketplace, keep. |
| `/search` | Exists in customer catch-all. Search remains feature/config dependent; server sorting and full count/facet requirements are later work. |
| `/products/[slug]` | Missing slug lookup. Only UUID product paths are accepted. No product-slug schema/API exists. |
| `/product/{uuid}`, `/products/{uuid}` | Both render the existing product view; neither redirects to a canonical slug. Preserve compatibility until slug support exists. |
| `/products/[slug]/reviews` | Missing; rejected by customer catch-all. |
| `/shop/[slug]` | Exists. Public profile is limited; follow, city/branding/policies, real review aggregates, and richer tabs are later work. |
| `/cart` | Exists as `CheckoutPage isCart`; one sessionStorage checkout draft, not the target persisted multi-line grouped cart. |
| `/checkout` | Exists. Keep existing COD/order flow; grouped-cart and server delivery/promo extensions remain later work. |
| `/orders`, `/orders/[id]` | Exist. Historical timeline, shipment/invoice/review/Buy Again extensions remain later work. |
| `/account/offers` | Missing. `/offers` and `/offers/{uuid}` currently render offer views. `/offers` is not the required redirect. |
| `/account/saved` | Missing. `/wishlist` is also missing instead of redirecting. |
| `/account/notifications` | Missing. |
| `/account` | Missing. The existing account implementation is `/profile`; preserve and reuse it in the later canonicalization. |
| `/login`, `/signup` | Exist. `/register` also renders the signup implementation instead of redirecting. |
| `/vendor/apply` | No application implementation; legacy vendor redirect sends this path to `/shop/apply`. Existing registration is development-only `/vendor/register`. |
| `/vendor/application-status` | No status implementation; legacy redirect sends it to `/shop/application-status`. |
| `/vendor` | Exists. |
| `/vendor/dashboard` | Wrong alias target: legacy redirect sends it to `/shop/dashboard`, not `/vendor`. |
| `/vendor/catalog` | Exists. `/vendor/listings` correctly redirects here. |
| `/vendor/products/new` | Missing. Draft creation currently lives inside catalog; no separate five-step flow. `/vendor/listings/new` is missing instead of redirecting. |
| `/vendor/[vendorId]/products/[productId]` | Exists and remains the editor. No replacement editor was created. |
| `/vendor/inventory` | Exists only as a redirect to catalog, not a dedicated inventory page. Stock editing is in the product editor. |
| `/vendor/offers` | Exists. P1 refresh corrected below. Rules, rounds, history, and 24-hour policy remain Phase 2 work. |
| `/vendor/orders` | Exists. P1 payload masking corrected below. Tracking/reason extensions remain later work. |
| `/vendor/analytics` | Exists separately from the assistant. Series/attribution are later work. |
| `/vendor/assistant` | Exists; deterministic catalog/stock/publication scope and refusals preserved. |
| `/vendor/shop` | No editor; legacy redirect currently sends it to `/shop/shop`. |
| `/vendor/settings` | Exists. Current profile/offer settings retained; delivery/rules/preferences remain later work. |
| `/admin` | Exists; includes pending-vendor approval actions. |
| `/admin/vendor-applications` | No dedicated route. Existing pending-vendor workflow lives at `/admin` and `/admin/vendors` with a pending filter. Per the patch's admin exception, keep those actual routes; do not create a duplicate queue. A distinct application/status workflow remains missing. |
| `/admin/vendors`, `/admin/users` | Exist. |
| `/vendor/messages` | No messaging implementation. The generic legacy redirect currently treats `messages` as a public store slug; no messaging page has been built. |
| `/admin/catalog`, `/admin/activity` | Absent as required by the deferred scope. |

Additional existing routes to preserve: `/vendor/team`, `/vendor/invitations`, development-only `/vendor/register`, and the isolated development FashionCLIP proxy API routes. `/vendor/[vendorId]` passes its parameter directly as a store slug; a UUID is not resolved to a slug. This broad redirect is the source of the vendor alias collisions above.

Route evidence: `frontend/src/app/[...slug]/page.tsx`, `components/customer-shop.tsx`, the concrete `src/app/vendor` and `src/app/admin` pages, `src/app/shop/[slug]/page.tsx`, and `src/lib/vendor-routing.ts`. The production build confirms the concrete route inventory. Alias/new-page corrections are reported, not implemented, in this Phase 1 task.

## Component audit against Blueprint section 2.2

Partial includes inline implementations with incomplete shared behavior. Naming alone does not justify extracting or rewriting working code. No row below implies responsive or keyboard browser acceptance.

| # | Shared component | Status and evidence |
| --- | --- | --- |
| 1 | Customer Navbar | Exists: `Nav`, `NavSearch`, `SahulatBrand` in customer-shop/brand. |
| 2 | Vendor Sidebar | Partial: shared `VendorHeader` and `VendorShell` exist as top navigation; no vendor sidebar component. |
| 3 | Admin Sidebar | Partial: `AdminNav` is shared top navigation; no admin sidebar component. |
| 4 | Responsive Mobile Navigation | Partial: customer menu toggle/expanded state and responsive CSS; vendor/admin navigation wraps. No shared mobile navigation/bottom-navigation system. |
| 5 | Search Composer | Partial: `LiveSearchComposer` combines typed text, reviewed voice and image behind the live-search flag. Header `NavSearch` is text-only; ordinary search has separate dialogs. P1 authoritative query is fixed. |
| 6 | Text Search Input | Exists: `SearchBar` and `NavSearch`, labels, clear/submit/pending behavior. |
| 7 | Image Upload Dialog | Partial: `DiscoveryModal` validates file type/size, preview, replace/remove, errors and pending state. No shared focus trap/restoration equivalent to the voice dialog. |
| 8 | Voice Recording Dialog | Exists: shared `VoiceSearchDialog`, auto recording, snapshot updates, transcript correction, language gate, failure fallback, Escape/focus handling. Snapshot transcription is not true streaming; live-model/browser acceptance remains unverified. |
| 9 | Product Card | Partial: `ProductCards` is reused with real catalog data and availability; wishlist, quick view and review aggregates are missing. |
| 10 | Product Image Gallery | Partial: public product view has a single primary image; vendor editor has image controls. No shared full public gallery/zoom. |
| 11 | Category Selector | Exists inline in search and vendor editor with category API data. No extraction needed solely for name parity. |
| 12 | Filter Drawer | Partial: `SearchPage` responsive filter panel/toggle; not a reusable accessible dialog/drawer. New target facets are missing. |
| 13 | Price Input | Partial: existing amount/price controls and validation, without a shared money-field contract. |
| 14 | Offer Card | Partial: customer/vendor offer rows/cards exist; rounds and event-history contract are missing. |
| 15 | Offer Status Badge | Partial: formatters and inline status classes, plus `OfferCountdown`; no shared badge including round/history behavior. Existing expiry policy is not yet the target 24 hours. |
| 16 | Data Table | Partial: order/admin tables and catalog rows exist; no common table behavior/state component. |
| 17 | Pagination | Partial: cursor Load More in customer search/store and vendor catalog; several lists remain capped. |
| 18 | Form Field | Partial: labels/field classes and page-specific validation; no common field/error component. |
| 19 | Confirmation Dialog | Missing as a shared component. Team revocation uses native `confirm`; offer modal is an entry form. |
| 20 | Toast / Notification | Missing as a shared runtime component/inbox. Inline success/error feedback exists; `.toast` CSS alone is not a component. |
| 21 | Loading Skeleton | Partial: home category/product skeletons plus page-specific progress text; no shared skeleton component. |
| 22 | Empty State | Partial: customer notice and inline catalog/orders/vendor/admin empty states; coverage varies. |
| 23 | Error State | Partial: inline alert/error states and retries; session refresh suppresses errors, admin pending summary uses an empty fallback, and some business-empty/error states still overlap. |
| 24 | Page Header | Partial: `Section`, heading patterns and vendor/admin page heads exist; no common header API. |
| 25 | Protected Route / Access Denied | Partial: route policy, vendor/admin gates and customer notices exist. Canonical `/account` paths are now covered by policy; client gates are not server authorization. Vendor selection/loading and duplicated per-page session checks need later consolidation. |

## Auth and role shells

VERIFIED by source and route tests:

- Authentication remains Argon2id in `iam.users` and HttpOnly cookies. Production cookies use the `__Host-` name and secure policy; write-origin checking and credentialed API requests remain in place. No JWT/ASP.NET Identity migration was introduced.
- `/auth/me` obtains active users, roles and vendor memberships through SQL joining active users, active memberships and active vendors. Database `platform_admin` maps to the UI's `admin` role. Login redirects reject external/loop destinations and preserve authorized deep links.
- Customer role policy covers checkout/cart/orders/offers/profile and now all canonical `/account` paths. Dual-role customer/vendor accounts retain shopping access, with own-listing offers excluded separately.
- Vendor operations have membership/role SQL predicates. Owners/managers/staff may fulfill orders and decide offers; viewers cannot decide. Admin data operations have server-side platform-admin predicates.
- Customer shell is `Nav` plus `MarketplaceFooter`; vendor shell is `VendorShell`/`VendorHeader`; admin shell is `AdminNav` plus admin workspace. Catalog/editor/assistant have some independent session logic rather than one universal route wrapper. Sidebar/mobile parity is incomplete as listed above. Auth screens retain their existing split brand panel rather than gaining a new navigation layout.

Original unauthenticated probes against the existing API: `/health/live` and `/health/ready` returned 200. Anonymous `/api/v1/auth/me`, vendor commerce orders and `/api/v1/admin/users` returned 401. Those probes did not establish authenticated flows or whether the running API loaded these source changes. The follow-up below separately verifies authenticated routed pages with local test accounts.

## Tokens applied

`design-system.css` is the single root token definition: forest `#073A30`, coral `#ED704E`, ivory `#F8F5ED`, white `#FFFFFF`. Legacy commerce/home/blueprint/auth variables alias those tokens. Removed competing root palettes, the superseded focus color, legacy brand literals and primary-action overrides. Module CTAs use forest/hover green; coral remains an accent. Existing body/headings use DM Sans/Playfair Display. Flattened decorative vendor/admin gradients while keeping existing layout and photographic overlays.

A headless installed-Chrome check of the actual global stylesheet order verified computed forest backgrounds for customer/vendor headers, primary buttons and sign-in buttons, plus ivory page backgrounds. This is a CSS cascade check on minimal markup, not browser acceptance of routed pages, typography loading, role flows or responsive layouts.

## P1 status

| Fix | Implementation | Verification and limits |
| --- | --- | --- |
| P1-1 Voice | Composer sends one trimmed query from typed text plus the reviewed transcript. Ordinary home/search voice dialogs retain typed context and separate source/language URL metadata across reload. Search service no longer depends on a transcription client; legacy `audio` multipart field is provenance only, never read as a query source. Audio without reviewed text is rejected. UI caches the reviewed transcript and actual input modalities, not a second server transcript. | VERIFIED: `CorrectedQueryContainsNoTraceOfRawTranscript` and audio-only rejection passed in the freshly rebuilt full suite; both frontend request-body/no-fixture regressions passed again. Real ML transcription/search quality remains unverified. |
| P1-2 Masking | Vendor SQL projects masked phone, blank address line 1 and null line 2/province/postcode until confirmed/processing/shipped/completed. Name/city remain visible. Cancelled orders are conservatively masked. Customer reads retain their own contact. Per-order reads recheck the list authorization predicate. UI renders the API projection and already refreshes after acceptance; no customer-profile/contact endpoint is used by vendor orders. | VERIFIED: `VendorReadOfUnacceptedOrderReturnsNoFullContactInPayload` passed against isolated PostgreSQL, including accepted-order and own-customer positive controls. |
| P1-3 Expiry authorization | Expiry UPDATE now includes actor, active user and active vendor membership. Decisions require owner/manager/staff in that same write predicate; customer maintenance requires the active customer capability. Vendor offers refresh after successful or failed actions; a failed refresh clears stale rows and reports error. | VERIFIED: `DeniedVendorOfferCallChangesNoRows` passed against isolated PostgreSQL, including unrelated actor, viewer decision, unchanged row snapshots and authorized-read positive control. |
| P1-4 Own-listing offers | UI hides the action during session loading and for any active membership in the listing's vendor; submission also guards it. Server INSERT excludes creator/active vendor members, including dual-role customers. | VERIFIED: `DualRoleAccountCannotOfferOnOwnListing` passed against isolated PostgreSQL, including an unrelated-buyer positive control. |
| P1-5 Pashto | Decision: preserve existing opt-in experimental support. ASP.NET accepts `ps`; ML client routes it to `/api/experimental/pashto/transcriptions` under its pinned experimental identity. ML availability remains gated; failures map to 503. Frozen standard voice contract is unchanged. No frontend Pashto feature change. | VERIFIED: supported `ps`, pinned experimental client identity/path, unsupported-language and unavailable-fallback cases passed in the freshly rebuilt Linux suite. No real Pashto inference/accuracy claim. |

## Verification

- `npm run test:routes`: 7 passed.
- `node --test tests/confirmed-voice-query.test.mjs`: 2 passed.
- `npx tsc --noEmit`: passed after the final build. One concurrent build/typecheck attempt failed with missing `.next/types` files while Next regenerated them; the sequential rerun passed. This was a verification scheduling issue, not a source type error.
- `npm run build`: passed; existing custom-font and `<img>` lint warnings remain.
- Historical Windows run: 101 passed, 4 skipped before the final test addition. Windows Application Control still blocks the rebuilt Windows test DLL (`0x800711C7`), including an elevated retry. Windows policy was not changed.
- Current full backend verification: **106 passed, 0 failed, 0 skipped**, freshly compiled and executed in the official .NET 10 Linux SDK container. This includes all three Phase 1 PostgreSQL regressions, the existing marketplace integration, and the final Pashto fallback case. No stale cached application assembly was used.
- `scripts/test-phase-one-postgres.ps1` supplies both test connection variables privately to a disposable PostgreSQL 18/pgvector container. It copies only the existing local schema, migration-history rows, and controlled taxonomy; no business/user/stock/order records are copied. The local database receives no writes from this runner. A separate non-superuser test runtime has DML permissions; this does not certify production role-grant equivalence. No source migration was applied.
- Initial isolated-suite run: 105 passed, one catalog integration failed because the test runtime lacked DELETE on the two attribute-value tables. Added the same narrow DELETE permissions already present in the production catalog-writer provisioning; the complete rerun passed. No application schema or implementation change was required.
- Offline restore reuses the installed NuGet cache read-only; vulnerability auditing is not part of this offline verification.
- Routed-page browser acceptance: **27 passed, 0 failed, 0 skipped** in visible installed Chrome against actual routed pages and the existing local API. Covers guest gates/404s, mobile navigation/Escape and overflow, vendor UI login/deep link and workspaces, authenticated customer pages, and admin pages. Browser runtime errors and API 5xx responses were absent. Temporary customer/admin fixtures were removed; existing account roles and business records were unchanged. See [results and screenshots](../uat/phase-one-routes/results.json).
- Browser checks used the existing successful production frontend build, newer than frontend source. The stalled development processes started during this follow-up were replaced with production serving at `http://localhost:3000`; the existing Windows API was left running. Browser results do not prove that API process loaded the newly verified backend source, live ML quality, deferred canonical routes, or a purchase/fulfillment journey.
- Follow-up changes add two PowerShell runners, the scoped browser harness, screenshots, and sanitized UAT summaries. No dependency or application migration changes were introduced.

The pending Phase 1 execution gates are now satisfied through fresh Linux backend execution, all PostgreSQL regressions, and the scoped routed-page browser acceptance. Native Windows test execution remains blocked by OS policy; Linux is the verified alternative. Phase 2 remains stopped pending the user's go-ahead.

Repeat the checks from the repository root:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-phase-one-postgres.ps1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-phase-one-routes.ps1
```

The backend runner requires Docker Desktop, the installed .NET NuGet cache, PostgreSQL 18 client tools, and the existing private local database configuration. The browser runner requires the local frontend/API and installed Chrome. Raw backend TRX output stays under ignored `backend/obj/phase1-verification/<run>/results/`; a sanitized summary is [checked in with the UAT evidence](../uat/phase-one-backend.json). Both runners restore private environment variables and clean up their isolated resources.

Final cleanup/readiness probes confirmed zero temporary Phase 1 browser accounts, no remaining Phase 1 PostgreSQL containers or Docker networks, frontend HTTP 200, and API readiness `ready`.

## Exact files touched in this task

Pre-existing edits/untracked files in these paths were retained.

1. `backend/src/SahulatAI.Api/Controllers/FashionClipCatalogSearchController.cs`
2. `backend/src/SahulatAI.Infrastructure/Persistence/PostgresCommerceStore.cs`
3. `backend/src/SahulatAI.Infrastructure/Persistence/PostgresFashionClipCatalogSearchService.cs`
4. `backend/tests/SahulatAI.UnitTests/ConfirmedVoiceQueryTests.cs` (new)
5. `backend/tests/SahulatAI.UnitTests/PhaseOneCommerceRegressionTests.cs` (new)
6. `backend/tests/SahulatAI.UnitTests/MlInferenceClientTests.cs`
7. `backend/tests/SahulatAI.UnitTests/VoiceTranscriptTests.cs`
8. `frontend/src/app/blueprint.css`
9. `frontend/src/app/commerce.css`
10. `frontend/src/app/design-system.css`
11. `frontend/src/app/globals.css`
12. `frontend/src/app/home.css`
13. `frontend/src/app/vendor/[vendorId]/products/[productId]/product-detail.module.css`
14. `frontend/src/app/vendor/assistant/vendor-assistant.module.css`
15. `frontend/src/app/vendor/catalog/vendor-catalog.module.css`
16. `frontend/src/app/vendor/register/vendor-register.module.css`
17. `frontend/src/components/admin-workspace.module.css`
18. `frontend/src/components/customer-shop.tsx`
19. `frontend/src/components/vendor-workspace.module.css`
20. `frontend/src/components/vendor-workspace.tsx`
21. `frontend/src/lib/route-policy.ts`
22. `frontend/src/services/marketplace-api.ts`
23. `frontend/tests/route-policy.test.mjs`
24. `frontend/tests/confirmed-voice-query.test.mjs` (new)
25. `ml-pipeline/docs/VOICE-PASHTO-EXPERIMENTAL.md`
26. `docs/reviews/phase-1-reconciliation-2026-11-13.md` (new, this report)
27. `frontend/src/app/[...slug]/page.tsx`
