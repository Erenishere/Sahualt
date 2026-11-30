# Sahulat Codex pack: repository gap review

Review date: 2026-11-13. Input: `C:\Users\LENOVO\Downloads\sahulat-codex-pack.zip`, containing `sahulat-design.md`, `sahulat-product-spec.md`, and `sahulat-schema.md`.

The pack is a useful product target, but it is not an accurate implementation baseline for this checkout. Keep the existing application and reconcile the contracts before implementing the missing experience. Replacing the schema, authentication, or connected commerce screens with the pack's proposed baseline would discard working foundations.

## Evidence and limits

- **VERIFIED / source:** inspected the current working tree, including uncommitted application changes, migrations, controllers, contracts, frontend routes, services, and relevant ML integration code. A route or SQL definition establishes implementation evidence, not successful deployment.
- **VERIFIED / execution:** frontend route tests and TypeScript checks passed; the selected backend tests produced 74 passes and 1 failure. Details appear below.
- **LIKELY:** consequences inferred from a traced code path where an authenticated database/browser reproduction was not performed. These are explicitly marked.
- No live database inspection, migrations, fixture writes, model inference, service launches/restarts, or browser visual acceptance were performed. Applied migrations, real inventory, current model readiness, and complete purchase/fulfillment behavior remain unverified.
- The pack refers to a proposal, a 24-screen mockup set, and `research_notes/sahulat-vendor-product-tags-20261112-1635/report.md`. Those source artifacts were not supplied in the ZIP or found in the reviewed project paths. Their claims were evaluated as statements in the pack, not independently verified research.
- This review adds only this report. Application behavior and specifications were not changed.

Source references below use repository-relative `path:line` locations. Pack references use document section/frame names.

## 1. Decisions to reconcile before implementation

| Area | Pack position | Current repository evidence | Practical disposition |
| --- | --- | --- | --- |
| Frontend baseline | Next.js 14; Design §2 says local/demo state and no backend | Next.js 15.5, React 19, Tailwind 4; real .NET service adapters (`frontend/package.json:13`, `frontend/src/services/marketplace-api.ts`) | Retain the installed stack and connected flows. Use demo data only in an explicitly isolated fixture/demo context. |
| Database baseline | PostgreSQL 16; an empty three-table database and `001_pgvector_schema.sql` | PG18 image `pgvector/pgvector:0.8.6-pg18` (`docker-compose.yml:4`); checksum-managed migration chain 001–007 across ML/backend directories; canonical 001 uses `uuidv7()` | Rebase the schema document onto the existing migrations. Do not replay its proposed schema or downgrade PostgreSQL. Repository evidence does not establish which migrations are applied locally. |
| Identity | ASP.NET Core Identity tables plus JWT | Argon2id in `iam.users`, HttpOnly cookie authentication, active-role/membership SQL checks (`backend/src/SahulatAI.Api/Program.cs:220`, `backend/src/SahulatAI.Api/Controllers/AuthController.cs:103`) | Treat this as an architecture conflict, not missing authentication. Keep the current mechanism unless a separate migration is deliberately chosen. |
| Vendor ownership | Exactly one shop per vendor user | Separate vendor entities and owner/manager/staff/viewer memberships; multiple memberships and store switching | Preserve team access and multiple memberships. A one-store self-service signup limit need not remove the existing model. |
| Vendor activation | Product §1.4/L26 proposes automatic activation after name + city, marked for confirmation | Development-only registration creates pending user/vendor/owner membership; admin activation exists (`PostgresVendorRegistrationWriter.cs:9`, `AuthController.cs:70`, `AdminController.cs:63`) | Decide approval versus self-activation explicitly. Real verification and recovery are still missing either way. |
| Product lifecycle | Draft/published/archived; unpublish means draft; archive can restore to draft | Draft/published/**paused**/archived; restore supports paused → draft; archive is terminal in the exposed lifecycle (`backend/src/SahulatAI.Application/Features/Catalog/VendorProductOperationsContracts.cs:16`) | Agree the public terminology and archive recovery behavior; retain data/history and existing pause behavior during transition. |
| Customer cart | Persistent multi-line, multi-vendor cart and grouped checkout | One `sessionStorage` checkout draft; API supports multiple lines but requires one vendor/currency per order | A multi-vendor cart can create separate vendor orders, but grouping, fees, partial failure, and idempotency need an explicit contract. |
| Assistant | Sales/order/performance tools, analytics-page conversation, per-request persisted events | Stateless deterministic **Vendor Business Assistant**, catalog/stock/publication only; sales/order intents intentionally refused | This is a later release extension with a data/evaluation gate. Do not present the current assistant as a sales assistant. |
| Messaging | Product §5 requests linked threads; Design prohibits chat; L4 marks approval pending | No conversation/message subsystem found | Defer pending the pack's own scope decision; do not classify it as an accidentally omitted MVP feature. |
| Admin | Product L13 says admin screens are out of scope | Existing role-gated admin users/vendors UI and APIs | Preserve the implemented admin surfaces. Category/review/promo moderation is a separate missing capability. |

The pack also contains unresolved internal rules: two versus three offer rounds (L2), draft/publication tag requirements versus the initial soft-warning period (§3.1/§3.2), return promises versus excluded refund operations (G8), and claimed product slug URLs without a product-slug field in its proposed product table. Resolve these as product contracts rather than inferring behavior from example copy.

## 2. Highest-priority findings

### P1 — Reviewed voice text is not authoritative in multimodal search

**VERIFIED / source.** `LiveSearchComposer` combines typed text with the edited transcript, then sends that query **and the original recording**. The backend transcribes the recording again and appends that new transcript before embedding. A corrected query can therefore contain the original error again, or repeat the same transcript.

Evidence: `frontend/src/components/customer-shop.tsx:317`, `backend/src/SahulatAI.Infrastructure/Persistence/PostgresFashionClipCatalogSearchService.cs:14`, and `backend/src/SahulatAI.Infrastructure/ML/FashionClipFusion.cs:5`. The existing `ml-pipeline/docs/VOICE-PASHTO-EXPERIMENTAL.md` also acknowledges this behavior.

This violates Product §1.1/Frame 09's review-before-search contract. Make confirmed text authoritative, with one transcription boundary; retain modality provenance separately. Add a regression using deliberately different raw and corrected transcripts. Actual ranking impact was not measured here.

### P1 — Buyer contact masking is absent before vendor confirmation

**VERIFIED / source.** Vendor order reads include placed orders and return the complete phone and address without checking acceptance status. The vendor screen displays them unconditionally. Product Frame 10 and Schema §6.4 require masking before acceptance.

Evidence: `backend/src/SahulatAI.Infrastructure/Persistence/PostgresCommerceStore.cs:399` and `:642`; `frontend/src/components/vendor-workspace.tsx:575`.

Apply the masking rule in the server response, then reflect it in the UI. A CSS-only mask would still leak the payload. This is a confirmed source-level discrepancy; no live customer's data was accessed.

### P1 — Vendor offer expiry maintenance runs before vendor authorization

**VERIFIED / source; LIKELY unauthorized side effect.** `GetVendorOffersAsync` reaches `ReadOffersAsync`, which first calls `ExpireOffersAsync` with the URL's vendor ID. `DecideOfferAsync` does the same before its guarded mutation. The expiry UPDATE contains no user/membership predicate. Controller authentication resolves a user ID but does not authorize that vendor before invoking the store.

Evidence: `backend/src/SahulatAI.Infrastructure/Persistence/PostgresCommerceStore.cs:119`, `:133`, `:551`, `:593`; `backend/src/SahulatAI.Api/Controllers/VendorCommerceController.cs:41` and `:98`.

The eventual result query is scoped, but the maintenance write is not. With configured commerce access and expired rows, an authenticated non-member appears able to trigger another vendor's expiry processing. This does not establish a cross-tenant data read, and no exploit was executed. Authorize before maintenance or include the same membership predicate in the write; add a database regression proving a denied call changes no rows.

### P1 — Controlled offers do not implement the specified policy

**VERIFIED / source.** Existing offers support create, vendor accept/reject/counter, buyer acceptance of a counter, withdrawal, expiry, and conversion to an order. However:

- Creation uses **7 days**, not 24 hours (`PostgresCommerceStore.cs:47`). Countering does not reset expiry, and accepted checkout uses the original expiry.
- There is one stored counter amount; no round number, buyer counter-again endpoint, or round-limit enforcement exists.
- No versioned floor/auto-accept/review-band rules, rule snapshots, or default 60% auto-decline policy were found.
- No dedicated append-only offer event history exists; the public record exposes only current state and timestamps.
- The one-open-offer constraint is per buyer + **listing**, while the pack says buyer + **product**.
- Acceptance is redeemed using an owned accepted-offer ID, expiry, locking, and a converted state; it does not issue the pack's separate checkout token. Single-use enforcement has a foundation already and should be extended deliberately.

Evidence: `backend/database/migrations/20261011_005_commerce_foundation_v1.sql:117`, `backend/src/SahulatAI.Application/Features/Marketplace/MarketplaceContracts.cs:130`, and `PostgresCommerceStore.cs:133`, `:263`, `:358`.

The create SQL also has no exclusion for the buyer's own vendor memberships. **LIKELY:** an account with both customer and vendor capabilities can offer on its own listing, contrary to Schema V-O1. Verify with a dual-role regression before claiming the restriction is enforced. Resolve L2's round count first; withdrawal is already implemented and needs no new status migration.

### P2 — Product deactivation is only partly connected to downstream behavior

**VERIFIED / source.** Owner/manager pause/archive and paused-to-draft restore exist, with an audit record. Archived products are excluded from vendor catalog reads, with no archive tab/recovery API. Public detail returns no product once it is no longer published. Deactivation does not immediately expire open offers or notify either party.

Evidence: `backend/src/SahulatAI.Infrastructure/Persistence/PostgresVendorProductOperations.cs:63`, `PostgresVendorCatalogReader.cs:56`, `PostgresPublicCatalogReader.cs:232`, and `frontend/src/components/customer-shop.tsx:1386`.

Product §3.4 instead calls for a stable unavailable page, blocked retained cart/wishlist lines, immediate offer expiry, and preserved placed orders. Agree the lifecycle contract, then implement its effects together.

## 3. Customer and vendor experience coverage

“Partial” means a useful implementation exists but does not meet the whole pack. “Missing” means no complete corresponding application path was found in the inspected routes, services, contracts, and migrations.

| Pack surface | State | Confirmed coverage and gap |
| --- | --- | --- |
| Home / Frame 00 | Partial | Live catalog/category/store-derived sections and search exist. No persisted Follow, authoritative city/rating metadata, or configured sale-window/countdown workflow. Do not fill these with synthetic live statistics. |
| Search / Frame 01 | Partial | Text, category, price, confirmed-stock, and controlled attribute filters exist. Attribute seeds cover color/size/fabric/embroidery/fit/occasion; pieces and stitched fields are not seeded. Rating/location facets, rating/newest sort, and exact total counts are absent. |
| Search sorting | Partial | Price sorting runs over loaded `items`, not the complete paginated result set (`customer-shop.tsx:1005`). A globally sorted API contract is needed for correct cross-page ordering. |
| Search ranking | Partial / different implementation | The ordinary semantic/hybrid path reads PostgreSQL lexical `ts_rank_cd`; the experimental live FashionCLIP path uses a fused text/image vector. This is not the pack's lexical + dense + visual RRF ranking. Existing ML prototypes are not proof of that deployed orchestration. |
| Multimodal search / Frame 09 | Partial | Recording, transcript review, image selection/removal, combined inputs, loading/errors, and feature gates exist. Correct the double transcription above. Experimental Pashto is separately gated; equal language accuracy and production readiness are not established. |
| Product cards | Partial | Real price, vendor, availability, image, and offer eligibility exist. No review aggregates, actual sold counts, compare-at/discount fields, wishlist persistence, quick-view gallery, or BNPL integration. Never convert similarity scores into uncalibrated match percentages. |
| Product detail / Frame 02 | Partial | Variant/size gating, quantity, stock guards, Add to cart, Make an Offer, and store link exist. Public contract has only a primary image ID: no full gallery, reviews/specification tabs, recommendations, or Get-the-Look selector. |
| Cart / Frame 03 | Major gap | One browser-session draft replaces the previous item. No cart-row persistence, guest-cart merge, multiple lines, vendor grouping, coupon workflow, or wishlist move exists (`marketplace-api.ts`, `CheckoutPage`). |
| Checkout / Frame 07 | Partial | Three gated steps, saved address selection, COD, server price/stock checks, idempotency, snapshots, and reservations exist. Delivery is always zero; no configurable delivery/free-delivery threshold or promo calculation. API rejects multiple vendors in an order. |
| My Orders / Frame 04 | Partial | Own orders, detail, cancellation, receipt-like totals and current-stage timeline exist. No historical event timeline, courier/tracking workflow, Buy Again, review submission, or dedicated printable/downloadable invoice action. Existing receipt data can support an MVP invoice without a new table. |
| Customer offers / Frame 08, M3 | Partial | List/detail/countdown, vendor counter acceptance, withdrawal, and negotiated checkout exist. Missing rules/rounds/history are listed above. |
| Wishlist / M4 | Missing | No wishlist page, API, or persisted wishlist table found. |
| Customer profile / M5 | Partial | Name/phone and address management exist. No followed-store list, messages, wishlist, password recovery, or verified public account lifecycle. |
| Vendor storefront / Frame 11 | Partial | `/shop/[slug]` has authoritative profile lookup, unavailable/empty/error states, server-scoped filters, and pagination. Profile holds only name/slug/description/offer acceptance: city, real logo/banner, policies, ratings/reviews/About tabs and follow counts are missing. |
| Storefront editor / M6 | Missing dedicated flow | Existing `/vendor/settings` edits a limited profile and links to storefront preview. `/vendor/shop` and a live branded preview editor do not exist. |
| Vendor catalog / Frame 05 | Partial | Paginated table, draft creation, readiness diagnostics, and separate detail editor exist. Missing catalog search/status tabs including Archived, richer row data, and editing drawer. |
| Product authoring / Frame 12 | Partial | Category, variants/listings, attributes, image upload/primary selection, inventory, lifecycle actions and guarded publication exist in the current detail page. No shared five-step `/vendor/products/new` flow, autosaved step progress, compare-at field, multilingual product copy, or tag editor. |
| Publication validation | Different contract | Description API permits 1–5000 characters, not the pack's publish-time 120–500 rule. Publisher checks category/image/default variant/commercial data/attributes, but not the pack's tag rules, five-image maximum, or confirmed inventory requirement. Uploads enforce 5 MB and JPG/PNG, but the writer does not cap image count at five. |
| Tags / Product §3.2 | Missing | No canonical tag/concept/synonym storage, controlled tag suggestions, multilingual normalization, quality rules, tag telemetry, or soft-warning rollout exists. Controlled attributes already exist and should be reused. |
| AI product copy suggestions | Missing / capability mismatch | No suggestion workflow found. FashionCLIP provides embeddings; the current adapter does not generate descriptions. Define the suggestion source and evaluate it rather than describing embedding retrieval as generation. |
| Vendor dashboard / Frame 06 | Partial | Catalog readiness and operational summaries exist with section-level service errors. No 30-day daily chart, month-over-month comparison, or embedded assistant conversation. |
| Vendor analytics / M8 | Partial | Owner/manager reporting over 7/30/90 days, separate currency totals, orders, offers and top products exist. No search-source attribution, view-to-order conversion denominator, daily series, or period comparisons. Current revenue selects completed + paid orders by placement date; COD completion sets paid, so this is not proof of courier remittance or net revenue. |
| Vendor assistant / §7 | Intentionally narrower | `/vendor/assistant` supports deterministic, tenant-scoped catalog facts with evidence. `/vendor/analytics` has no full assistant thread; no six-tool sales interface or `assistant_events` persistence exists. Preserve refusal behavior until the extension is validated. |
| Vendor offers | Partial | Connected accept/counter/reject queue exists; versioned rules, rounds, complete event history, and robust list pagination remain gaps. |
| Vendor orders / Frame 10 | Partial | Connected confirmation/processing/shipping/completion/cancellation transitions exist. Missing tracking/courier fields, cancellation reasons, historical timestamps, separate COD collection/reconciliation, and pre-acceptance masking. Backend uses `completed`; the pack uses `delivered`. |
| Vendor settings / M10 | Partial | Profile and offer on/off setting exist. No persisted payout account/schedule, delivery policy, configurable round/floor rules, or notification preferences. |
| Team / admin | Existing beyond pack | Owner-controlled invitations, membership roles, store switching, and admin users/vendors management exist. Keep them. Broader category/product/review/promo moderation described by the pack is missing. |
| Reviews / Frame 14, §6 | Missing | No delivered-purchase review API/table/UI, public aggregates, storefront review list, rating filters, reports, or moderation flow. The pack's assertion that review eligibility is already implemented describes its proposed schema, not this checkout. |
| Notifications | Missing user workflow | Generic outbox infrastructure exists; it is not a persisted notifications inbox, preferences, unread state, or delivery worker for the pack's events. |
| Messaging / Frame 13 | Deferred decision | No linked thread/inbox/read/moderation subsystem. The pack itself makes this approval-dependent. |
| Returns, payouts, external payments | Deferred / absent workflows | No operational returns or payout workflow. COD and payment/refund event tables exist; those tables alone do not provide provider settlement, returns, or vendor payouts. Avoid advertising an unsupported seven-day return/BNPL promise. |

Principal evidence: `frontend/src/components/customer-shop.tsx`, `frontend/src/components/vendor-workspace.tsx`, `frontend/src/app/vendor/catalog/page.tsx`, `frontend/src/app/vendor/[vendorId]/products/[productId]/page.tsx`, `backend/src/SahulatAI.Application/Features/Marketplace/MarketplaceContracts.cs`, `StoreContracts.cs`, `backend/src/SahulatAI.Infrastructure/Persistence/PostgresPublicCatalogReader.cs`, `PostgresProductPublisher.cs`, `PostgresProductImageStore.cs`, `PostgresCommerceStore.cs`, and migrations 001/005/006/007.

## 4. Routes, design, and accessibility

- **Product routes:** `/product/{uuid}` and `/products/{uuid}` are accepted; human-readable product slugs and `/products/[slug]/reviews` are not (`frontend/src/app/[...slug]/page.tsx:16`). A slug contract is a backend/data change, not just a folder rename. Keep compatibility links if canonical URLs change.
- **Vendor routes:** dashboard currently lives at `/vendor`, not `/vendor/dashboard`; assistant lives at `/vendor/assistant`, not inside analytics. `/vendor/shop`, `/vendor/products/new`, `/vendor/messages`, and a vendor reviews page are absent. Add aliases or evolve the existing routes rather than duplicating implementations.
- **Design tokens:** pack green/orange/cream are `#0B3527` / `#E85A32` / `#FAF6F0`; current values are `#073a30` / `#ed704e` / `#f8f5ed` (`frontend/src/app/design-system.css:3`). Main CTA classes use green, while the pack calls for orange. Playfair Display + DM Sans and dark customer/vendor headers already have implementation support.
- **Localization:** root HTML is fixed to `lang="en"`; isolated `dir="auto"` text fields and an Urdu font selector are present, but no EN/Urdu UI toggle, translation dictionaries, persisted locale, or application-wide RTL direction was found. Voice-language selection is not UI localization.
- **Components:** the pack's reusable component system is only partial; customer flows remain concentrated in a large `customer-shop.tsx`. Extract components when implementing a shared behavior, without a wholesale rewrite for naming parity.
- **Responsive/accessibility:** labels, visible focus CSS, responsive rules, variant button states, and loading/error states already exist. Mobile bottom navigation, every dialog's keyboard/focus behavior, exact visual fidelity, contrast, and all responsive acceptance checks remain unverified without browser inspection. Do not label those checks passed from stylesheet evidence.
- **Failure states:** many lists distinguish unavailable/empty/loading, but this is not universal. For example, checkout suppresses profile-load failure (`customer-shop.tsx:1826`) and orders can show an error plus an empty business state. Field-specific validation is incomplete compared with the pack's requirements.

## 5. Reclassifying the pack's G1–G14 schema gaps

The pack's gap list compares the product spec with its own proposed schema. It is not a migration inventory of the repository.

| Pack item | Correct repository interpretation |
| --- | --- |
| G1 Messaging | Missing and explicitly approval-dependent; defer until scope is agreed. |
| G2 Review photos | Missing; basic reviews are also missing. Photos are excluded from the pack's MVP. |
| G3 Store follows | Missing end to end; not covered by product wishlist pointers. |
| G4 Vendor review reply | Missing; basic reviews first, replies excluded from MVP. |
| G5 Payouts | Missing operating workflow; outside current COD foundation. Define settlement before storing payout details. |
| G6 Sale windows | Missing data-driven feature. Use truthful configured marketing only if needed; a new table is not automatically required. |
| G7 Bundles | No curated look membership or selector. Ordinary separate cart lines need not require a bundle entity; multi-vendor checkout semantics must be resolved first. |
| G8 Returns | Missing workflow and unresolved refund/return policy. Existing refund event storage is not a returns implementation. |
| G9 Invoice storage | Not inherently required. Existing stored order-line/money snapshots can supply a simple receipt/invoice view; printing/export is an experience gap. |
| G10 Verified-purchase flag | Premature: review storage/eligibility is not implemented. When reviews are added, derive eligibility from the delivered purchase; a redundant boolean is not required. |
| G11 Public contact fields | Missing preference/profile data. Hide contact by default; separately fix premature buyer contact exposure. |
| G12 Product sourcing requests | Missing, optional. Do not add a dead-end “Ask AI to find it” action. |
| G13 Product transition guard/history | Partially covered already: service-level transition allowlist and audit writes exist for pause/archive/restore. Archive recovery is absent and publication does not use that same audit path. Do not create a second lifecycle merely to match a table name. |
| G14 Offer extras | **Withdrawal already exists**, including its DB status and API/UI. Rules/rounds/history need work. Accepted-offer conversion already exists; a new `ORDER CREATED` state is unnecessary. |

Additional missing persistence not captured adequately by that list: cart/wishlist, versioned offer rules and append-only offer history, historical order/shipment events, user notifications/preferences, query/result/click telemetry, daily/product analytics aggregates, tags/concepts/synonyms, and assistant request audit metadata. Some can reuse existing outbox/audit or query underlying transactions; none should be added solely for table-name parity.

## 6. Verification performed

| Check | Result | Meaning |
| --- | --- | --- |
| `npm.cmd run test:routes` in `frontend` | **7 passed** | Current route audience and safe-return-path policy passes its tests. Does not establish missing slug routes or visual fidelity. |
| `frontend/node_modules/.bin/tsc.cmd --noEmit --incremental false` | **Passed**, exit 0 | Current frontend TypeScript checks pass; no production bundle/browser acceptance inferred. |
| Targeted backend command below | **74 passed, 1 failed, 0 skipped** | Application/test projects compiled; selected commerce/store/assistant/attribute/fusion/voice tests ran. No database integration test was selected. |

```powershell
dotnet test backend/tests/SahulatAI.UnitTests/SahulatAI.UnitTests.csproj --no-restore --output backend/tests/SahulatAI.UnitTests/bin/spec-gap-review --filter "FullyQualifiedName~CommerceRulesTests|FullyQualifiedName~StorePlatformTests|FullyQualifiedName~VendorAssistantServiceTests|FullyQualifiedName~VendorAssistantApiTests|FullyQualifiedName~CatalogAttributeRulesTests|FullyQualifiedName~FashionClipFusionTests|FullyQualifiedName~VoiceTranscriptTests" --verbosity minimal
```

The existing failure is `VoiceTranscriptTests.InvalidRecordingNeverCallsInference(mediaType: "audio/wav", language: "ps", length: 44)` at `backend/tests/SahulatAI.UnitTests/VoiceTranscriptTests.cs:19`: the test expects HTTP 400, but the current transcription controller accepts `ps` and returns an OK result from the stub. The test and experimental Pashto contract disagree. Decide the supported/gated backend behavior, then align tests; no application or test code was changed in this review.

The .NET command also emitted NU1900 because NuGet vulnerability metadata could not be fetched. Compilation and tests continued; this run does not establish a successful dependency vulnerability audit.

## 7. Recommended implementation sequence

1. **Reconcile the contract:** keep the installed stack, canonical migrations, cookie identity, membership model, and connected APIs. Record decisions for vendor approval, lifecycle/recovery, offer rounds/expiry, multi-vendor cart grouping, and deferred messaging/returns/payments.
2. **Correct existing behavior:** authoritative reviewed transcripts, pre-acceptance contact masking, authorized expiry maintenance, own-store offer exclusion, and the Pashto test/contract mismatch. Add targeted regression coverage before extending the flows.
3. **Complete one commerce journey:** multi-line persisted cart with explicit vendor grouping; server-derived delivery/promo totals; versioned offer rules/history and agreed expiry; order tracking, receipt action, and collection semantics. Verify real stock, concurrent checkout, retries, cancellation, and negotiated checkout together.
4. **Complete vendor authoring and identity:** shared stepped editor using existing endpoints, archive access/recovery, tag concepts/suggestions, compare-at fields, storefront city/branding/policies and preview. Preserve permission/readiness checks.
5. **Add trust and engagement:** delivered-purchase reviews, honest aggregates, wishlist, store follows, and persisted in-app notifications. Keep photos/replies/messaging behind their agreed scope.
6. **Expand intelligence using measured data:** search telemetry and agreed retrieval composition, relevant holdout evaluation, and only then commerce-backed assistant tools with explicit period/currency/status definitions. Add an LLM only if an evaluated requirement warrants it.
7. **Match the supplied design:** exact shared tokens, EN/Urdu localization and RTL, complete route aliases, responsive/accessibility acceptance, and visible browser checks across customer/vendor/admin pages.

Do not apply the pack's SQL wholesale or seed its synthetic ratings/sales as real business facts. Missing capability should be implemented as a focused extension of the existing owners and contracts, with explicit additive migrations where necessary.
