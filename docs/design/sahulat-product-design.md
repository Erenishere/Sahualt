# Sahulat AI product and workflow design

**Design baseline · 11 December 2026**

**Audience** · Product, frontend, API, data, ML and QA

**Governing document** · [Sahulat Single Source of Truth](../../sahulat-single-source-of-truth.md)

## 1. Product decision

Sahulat is a Pakistan-focused marketplace for discovering products from local stores, buying them with cash on delivery, and negotiating on eligible listings through controlled offers. The differentiator is **one search experience for typed words, reviewed regional-language speech and photos**, connected to products a shopper can actually buy. The vendor sells through a scoped workspace for their own store. The platform admin decides who can operate a store and manages account access.

**MVP exit journey.** A vendor applies, is approved and publishes a valid stocked variant. A customer discovers it, either buys at list price or reaches an agreed offer, places a COD order, tracks fulfillment and reviews the delivered purchase. Both parties can verify what happened from their own timelines. A second vendor's order can fail independently without undoing or duplicating the first. The admin can verify the activation and account access decisions.

| Layer | Scope and user promise |
| --- | --- |
| Launch foundation | Web storefront, browse and keyword search, product variants and availability, account/recovery, a saved multi-store cart, server-priced COD checkout, offer redemption, independent vendor fulfillment, actionable failures, store operations and role controls. Public signup and recovery require working deployment controls. |
| Complete product MVP | Buyer saves, bookmark-only store follows, verified-purchase reviews, branded storefront editor, notifications/preferences, real vendor reporting, Catalog/Stock/Publication Vendor Business Assistant, responsive and accessible layouts, and the approved UI-language set. P0/P1 is build priority. Both are part of the reconciled MVP where specified. |
| Gated discovery | Reviewed voice mapped by the chosen language. Image and combined similarity search use FashionCLIP 2.0 behind a separate catalog flag and quality gate. Pashto Ghag has its own experimental gate. Keyword discovery remains the always-available baseline when a gated service is off or degraded. |
| Later scope | Six-tool sales/order assistant, independent review and catalog moderation workspaces, order-linked messaging, returns/refunds, payouts/settlement, payment providers, installments, courier integrations, review media/replies, AI-generated product copy, native apps and unsupported accreditation. Expose these only after separate approval, operating policy, and a working release. |

### Proposal reconciliation

Use the August 2026 *Sahulat AI FYP Proposal, latest revision*, for the project intent and original targets. This review read the 35-page source `Sahulat_AI_FYP_Proposal_latest (1).pdf`, especially §3.3 (PDF p. 9), §4.5–4.10 (pp. 12–14), §8–§10 (pp. 23–28) and §14.3–§15 (p. 33). Its SHA-256 is `7f00ce5f9380fe306f9e4d4b64739641febb08572999fbe5a23e49b0f71e8647`. The Single Source of Truth controls product policy. Versioned repo contracts describe existing behavior. Use SRS identifiers for traceability. Historical audits record the environments they tested.

| Proposal commitment | Product design decision |
| --- | --- |
| Multimodal query input and ranked search | One Search Composer. The confirmed text and selected filters are authoritative and photos supply visual similarity. Search, price and stock facts come from the canonical catalog. Evaluate the selected models as deployment candidates, with retrieval relevance and language evidence kept separate. |
| Deterministic offers with private vendor rules and an audit trail | Single server-owned state machine, 24-hour window reset on counter, round cap of 3, rule version pinned at creation, role/action checks, and one use of an owned accepted offer at checkout. |
| Vendor intelligence and a six-tool sales/order assistant | MVP assistant handles catalog, stock and publication facts with evidence and a supported-topic refusal. Commerce-backed reporting is a separate UI. Six sales tools and their evaluation thresholds belong to the later release. |
| Role security proposed with ASP.NET Core Identity and JWT | Use the actual cookie and Argon2id stack with platform roles and vendor memberships. The backend authorizes the actor, resource, action and active store before writes. |
| Vendor-managed listings | Use an explicit Draft → Published → Paused/Archived lifecycle, variant-level sellability and a shop page with public-only data. Created, active and searchable are separate outcomes. |
| Payment gateways and settlement excluded in the proposal | The reconciled product includes cash-on-delivery checkout and order tracking. Financial settlement and payment integrations remain later product decisions. |
| Evaluation and defense deliverables | Show a reproducible annotated retrieval comparison, language breakdown, offer rule matrix, real account-to-order demo and documented failure cases. Targets remain design gates until measured. [Decision history](../../sahulat-single-source-of-truth.md#151-fyp-proposal-sahulat_ai_fyp_proposal_latest__1pdf-is-the-source-_final_2026_27pdf-is-superseded) |

## 2. Marketplace comparisons

These comparisons use public first-party documentation checked on 11 December 2026. The right column defines Sahulat's design choice. Each pattern is adapted to the current catalog and operating policy.

| Reference | Observed behavior | Sahulat design choice |
| --- | --- | --- |
| Daraz Pakistan | Provides an order-tracking entry point and documents COD among its payment methods. | Make Orders and its timeline the primary after-purchase destination. Show the order and money status separately, and display courier/tracking only when a vendor records it. COD is the single payment choice. [Tracking](https://www.daraz.pk/track-orders-online/) · [Payment methods in the refund FAQ](https://www.daraz.pk/returns-refunds-faq) |
| Google Lens | Shoppers combine a photo with words to refine visual shopping results. | Provide one composer with a removable image and editable words. Display similar sale-eligible catalog products and retain the typed query when an image is removed. Voice adds a review step before submission. [Visual shopping](https://blog.google/products-and-platforms/products/shopping/visual-search-lens-shopping/) |
| eBay Best Offer | Buyers and sellers exchange structured offers and counters. Sellers can configure private response thresholds. eBay's documented counter window is 96 hours in the Best Offer flow. | Expose only valid next actions, current round, expiry and history. Sahulat resets a 24-hour clock per counter, caps the offer at round 3, and requires explicit COD checkout after acceptance. [Buyer flow](https://www.ebay.com/help/buying/buy-now/making-best-offer?id=4019) · [Seller rules](https://www.ebay.com/help/selling/listings/using-best-offer?id=4144) |
| Etsy | Customers favorite items or shops, and start reviews from eligible purchases. | Keep product saves and store follows separate. A follow is a bookmark. Review entitlement starts at delivered purchase, and public summaries use visible, verified-purchase reviews. [Favorites](https://help.etsy.com/hc/en-us/articles/115015439627-How-to-Keep-Track-of-Items-and-Shops-You-Love) · [Reviews](https://help.etsy.com/hc/en-us/articles/115013197687-How-to-Leave-a-Review-on-Etsy?segment=shopping) |
| Shopify | Store-level permissions cover different operational tasks. Inventory separates on-hand, committed and available quantities. Sales reports name distinct totals. | Show the active store and role on every vendor view. Distinguish on-hand, reserved, available and unknown stock. Label delivered-and-recorded-paid order totals precisely and retain separate fulfillment and cash collection actions. [Permissions](https://help.shopify.com/en/manual/your-account/users/roles/permissions/store-permissions) · [Inventory states](https://help.shopify.com/en/manual/inventory-and-locations/fundamentals/inventory-states) · [Sales reports](https://help.shopify.com/en/manual/reports-and-analytics/shopify-reports/report-types/default-reports/sales-report) |

## 3. App structure and shared behavior

### Navigation and access

| Persona | Primary navigation | Entry and boundary |
| --- | --- | --- |
| Guest | Home, Search, Stores via storefront links, Cart, Sign in | Browse public eligible items and read reviews. Keep a local cart draft. Sign in for saved items, persistent follows, offers, checkout, orders and review submission. Preserve safe intended destination after auth and merge a guest cart once. |
| Buyer | Home, Search, Cart, Orders, Account | Account links to Saved, Offers, Notifications, Addresses, and followed stores. Deep links route to an owned entity or show a safe unavailable state. Vendor tools require a separate verified membership. |
| Vendor member | Overview, Catalog, Inventory, Orders, Offers, More | Workspace header shows the store and a store switcher for eligible memberships. More links to storefront, settings, team, analytics and assistant as allowed. A store switch resets filters, cached results and request state keyed to the previous store. |
| Platform admin | Overview, Vendor applications, Vendors, Users | Application queue reuses the vendor status/admin backend. Admin sessions remain separate from the vendor workspace. Storefronts use the public projection and access to vendor operational views still requires the relevant role. |

Use the repository's canonical routes and compatibility redirects. Existing UUID product URLs resolve during the transition to a product slug. Implement missing canonical aliases through the existing handlers. The MVP vendor editor remains the existing detail page under `/vendor/[vendorId]/products/[productId]`. [Canonical inventory](../../sahulat-single-source-of-truth.md#10--routes-canonical)

### Interaction and rendering rules

- **Layout.** Start mobile-first. The dark-green header carries search on the customer surface and active-store context on the vendor surface. Use the existing `#073A30`, `#ED704E`, `#F8F5ED`, white cards, Playfair Display and DM Sans. Use green for primary actions. On narrow screens use an accessible filter sheet, one-column checkout, visible order summary access, and adaptive tables or cards. Keep focused controls visible above sticky bars. Use labels and text in addition to color. Target WCAG 2.2 AA for the proposed acceptance suite. [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- **Loading, empty, stale and failed.** Initial reads show progress in the section they affect. A successful zero-results response gets a useful empty state. A failed read shows the affected section and a retry, with prior data labeled stale if it remains visible. Keep valid input after a recoverable failure. Reset dependent selections when a parent changes. Provide independent states for dashboard cards, vendor groups, and notification pages.
- **Actions and confirmation.** One pending submission per action, preserve draft values on validation failure, put field errors under the affected control, and use the shared dismissible in-app notification for async success or failure. Associate field errors programmatically and announce relevant status without stealing focus. Confirm irreversible archiving and other high-impact actions using the entity name and consequences. Keep server conflicts actionable with refresh/review.
- **Back, reload and links.** URL state holds safe, shareable catalog query and filters. Use owner-scoped refs for account and vendor records. Preserve checkout progress only when the session and current quote still permit it. A reloaded multimodal search that lacks its image requests reattachment or offers a labeled text-only query. Keep raw images and recordings transient.
- **Localization.** Separate UI language from declared speech language. Use persisted locale, correct HTML `lang` and `dir`, logical layout, English key fallback and locale-aware date/number formatting. Maintain SKU/order IDs, PKR symbols and values in legible direction. Preserve vendor-authored text and display supplied translations with fallback. Human-review delivery, COD, cancellation and offer terms before each locale is public. D-L1 controls the public locale list.
- **Accessibility.** Every picker, upload, dialog, menu and data table has a keyboard path. Restore focus to the invoking control after dismissing a sheet or modal. Use touch targets, meaningful image alt text and a non-hover path for Quick View. Test 320/390 px and desktop for overflow, zoom, focus, announcements, LTR/RTL and readable money values. Include reduced-motion behavior for timer and transitions.

## 4. Customer surfaces

| Surface | Entry, behavior and successful outcome | Failure and recovery |
| --- | --- | --- |
| Home `/` | Lead with Search Composer, category/persona discovery and real local-store cards. Use city as a filter when available. Show offers/deals, ratings and counts only from stored authority. Configured campaign dates drive countdown. COD trust message states how payment occurs. | An empty rail is hidden or has an explicit browse path. Search stays available if a featured rail fails. Show city names until a distance feature has verified user input and calculation. |
| Search `/search` | Typed query, reviewed speech, photo or their valid combinations. Show confirmed query and removable modality chips, exact eligible count where supplied, server sort, price and category/fabric/pieces/stitching/occasion/rating/city/vendor facets. Accessible 4:5 product cards show selected listing facts, seller, genuine rating, compare-at price, save, Quick View and valid purchase action. | Validation preserves input. Empty suggests remove a facet, broaden query or browse. Unavailable inference leaves the draft and offers explicit text-only fallback where possible. Loading next page keeps prior cards. Expired or mismatched cursor restarts from page one with notice. |
| Product detail `/products/[slug]` | Gallery and zoom, title/vendor/city, variant-aware price/stock, specs, care and public review summary. Choose an applicable size/variant and quantity before Buy Now, Add to Cart or offer creation. Get-the-Look adds each selected buyable piece as its own cart line. Display provenance and lead time only when backed by configured data. | Unselected size shows a hint and directs focus. Sold-out/unknown variant is blocked. Archived products retain an unavailable detail and useful links. An unknown identity returns a real not-found state. Recheck on add after a stale availability change. |
| Store `/shop/[slug]` | Authoritative store profile, logo/banner, city, public policies, Products/Reviews/About, real visible rating and follower count. Filter and page on the server within that store. Put owner Edit Store action behind membership. | Valid empty store shows an empty catalog. Unknown/suspended stores follow the public availability policy. Failed review/feed sections remain separately retryable. |
| Saved `/account/saved` | Signed-in customer toggles the product heart across surfaces. Moving to cart selects a valid listing and preserves the saved item until the cart write succeeds. Followed stores appear in Account and can be unfollowed. | Save failure restores prior state. Unavailable or archived items remain identifiable and removable. Explain sign-in for persistence and preserve the intended action. |
| Cart `/cart` | Show actual grouping by vendor. Edit variant quantity, remove or save for later. Quote subtotal, promotion, delivery and total per group in PKR. Guest carts revalidate against the API and merge into the authenticated cart. Preserve blocked lines with reasons. | Use cart revision to handle another tab. A stale promo or changed availability triggers a fresh quote and line status. Failed merge retains the guest draft and a safe retry. One blocked group does not hide a valid group. |
| Checkout `/checkout` | Address → Payment → Review. Choose or add a valid delivery address, acknowledge COD, then review per-vendor final totals. Place vendor orders independently and show their IDs and outcome for each group. | Preserve safe input when profile or quote loading fails. Highlight changed totals/stock and require a new review. After an unclear network outcome, reconcile with the original attempt before re-submission. Use per-group retry. |
| Orders `/orders`, `/orders/[id]` | Filter and page owned orders. Show current customer state and event timeline, stored address/line/price snapshots, shipment details when present, COD state, eligible cancellation, receipt, Buy Again, and delivered-review entry. Buy Again revalidates current listings and pricing. | Missing shipment metadata shows its actual state. Return the same safe unavailable state for missing and foreign orders. Denied cancellation explains current available actions. A failed list is distinct from no orders. |
| Negotiation `/account/offers` and detail | Show status, current price, next actor, absolute expiry with local countdown, round and history. Authorized buyer counters, accepts a vendor counter, withdraws, or starts checkout with an active accepted offer. | Duplicate offer returns/refers to the existing offer. Stale version refreshes the detail. At expiry or round cap remove invalid actions and show why. Expired/closed offers remain in history. |
| Reviews `/products/[slug]/reviews` and order review action | Public list with genuine average/count, rating filter, sort and verified-purchase label. An owned delivered product can be reviewed once per buyer/product/order, with 1–5 stars and optional text up to 2,000 characters. | Explain login, not delivered, already reviewed or unavailable, without leaking another user's order. Reload eligibility on duplicate/race. Empty aggregate means no visible reviews. |
| Account `/account` | Edit verified contract fields for profile and delivery addresses, manage defaults, and link to Saved, Offers, Notifications and followed stores. Show only the signed-in user's data. | Preserve addresses on edit failure, handle expired session safely, and distinguish loading account data from an account with no saved addresses. |
| Auth `/login`, `/signup`, `/forgot-password`, `/reset-password` | Login issues a secure same-site cookie. New passwords are 12–128 chars. Recovery uses generic acknowledgement, one outstanding hashed single-use token, 30-minute expiry and 60-second request cooldown. Return to validated same-origin destination. | Invalid, used or expired reset links offer a fresh request. Successful reset revokes existing sessions as defined by the API. Public signup and recovery have separate readiness checks for production registration, HTTPS and a verified sender. Keep disabled functionality accurately labeled. |
| Inbox `/account/notifications` | Show private unread count and recent event items. Follow authorized deep links to the current order/offer view. Mark read/unread and select supported in-app category preferences. | An unavailable destination yields the current safe detail state or returns to inbox. Retain read state on refresh. If marking fails, restore server state and retry without duplicate notifications. |

## 5. Vendor and admin surfaces

| Surface | Entry, behavior and successful outcome | Failure and recovery |
| --- | --- | --- |
| Vendor application `/vendor/apply`, status `/vendor/application-status` | Collect store name/city and current supported contact fields. Use the existing registration and pending vendor record. Show submitted date, current status, next step and a safe applicant-facing decision reason when available. Only active vendors enter the operating workspace. Current `/vendor/register` is the development entry. | Validate fields before submit. Repeated submit for the same applicant/store resolves to the existing application. Keep pending distinct from rejected, suspended and request failure. Reapplication/appeal needs a recorded policy and status contract. |
| Overview `/vendor` | Lead with store setup readiness, actions requiring attention and authorized quick links. Show a 30-day daily series and month comparison only when reporting can supply the metric and denominator. Link to analytics and the catalog assistant. | Show independent read errors. A new shop sees a setup/first-product path. Definition and time zone are visible beside metrics. |
| Catalog `/vendor/catalog` | Search and cursor-page Draft, Published, Paused and Archived records. Show listing price, stock state, category/attributes and readiness blockers. Edit opens the existing product editor. Archive is discoverable as history. | Stale cursor offers refresh. Keep state/filter after a row write. A denied user sees the allowed read view or access denial. Show lifecycle conflict if another member changed the product. |
| New product and editor | The five-step sequence is Basics → Price and stock → Images → Tags and attributes → Review and publish. Validate and save draft progress without publishing. Show image previews/reorder, variant SKU/size/color, stock and compare-at, attributed taxonomy suggestions and field-level publish blockers. | Invalid or interrupted upload affects only the file in question. Reopen a saved draft to continue. Failed publish leaves draft and routes to the exact blocker. An expired session preserves only safe draft data. |
| Inventory `/vendor/inventory` | Show variant/listing rows with on-hand, reserved and available quantities, distinct Unknown, Out of stock and Low stock indicators, filter and stable cursor. Authorized edits validate against reserved quantity. Public eligibility uses confirmed positive available stock. | Concurrent checkout or edit refreshes the current numbers and preserves intended input for review. Unknown stock has a separate state and action to supply it. |
| Orders `/vendor/orders` | Queue by active store and status. Present accept, process, ship, deliver, cancel and collect-COD as server-allowed actions. Show order history and courier/tracking metadata. Collect an allowed cancellation reason where approved. Contact details appear only after the order is accepted and only in the authorized payload. | Unauthorized/foreign requests are rejected before mutation. Stale transitions re-fetch event history. A tracking or COD failure leaves the other state unchanged. |
| Offers `/vendor/offers` | Queue by active store, status and expiry. Expose accept, counter and reject on the current turn, history, round and policy version for that offer. Offer-rule edits live in Settings and affect new offers after an effective version change. | An expired/capped offer remains visible as history. Stale version rejects double action. Rule validation names conflicting bounds without exposing private thresholds to the buyer. |
| Analytics `/vendor/analytics` | Owner/manager views 7/30/90-day scoped reporting and comparisons, daily series, offer/order counts and top products. Use tracked denominators to show conversion and known attribution coverage. Report currency and business definition with each money total. | Insufficient sample/denominator gets an unavailable metric, with valid measured zero distinct. Disabled telemetry or missing coverage is explicit. Source every metric from the active store alone. |
| Assistant `/vendor/assistant` | Ask about low or unknown stock, active listings, drafts, listing facts or publication readiness. Give answer and vendor-scoped evidence with links to Inventory or the editor. Text flow is stateless, deterministic and read-only. | Unsupported periods, revenue or order requests get the supported topics and an Analytics link where permitted. Ambiguous product names require selection. A store change invalidates the previous context. |
| Store editor `/vendor/shop` | Owner/manager edits public name, slug as supported, city, description, logo/banner and public policies. Draft preview uses the same components as the public store. Save commits validated public fields. | Preview stays private until save. Invalid or conflicting slug preserves the draft and gives a field error. Reverting unsaved edits returns to the public saved state. |
| Settings `/vendor/settings` | Existing profile/account, offer eligibility/rules, delivery and operational notification preferences. Explain a setting's effective scope and date. Round cap remains the global accepted policy. Payouts stay a later capability. | Failed settings section is independently retryable. Concurrent changes require a fresh version. Delivery settings affect fresh quotes and preserve placed order snapshots. |
| Team and Invitations | Owner sends manager/staff/viewer invitations to supported existing accounts. Recipient signs in to accept or decline the exact role and store within seven days. Membership removal takes effect for authorization immediately. | Show expired or revoked state when the invitation can no longer be accepted. Only the intended account receives an actionable invitation. Store switch and direct URLs honor revocation. Protected owner membership requires its authorized administrative workflow. |
| Admin Overview `/admin` | Show authorized aggregate panels and pending vendor queue entry. Link to filtered vendors/users and display each feed's refresh state. | Distinguish zero applications from a failed fetch. Limit this screen to platform aggregates and application queue metadata. |
| Admin Vendor Applications | Filter pending applications and inspect submitted store fields, status and event history. Approve or reject after explicit review with reason permitted by policy. Approval activates the intended vendor relationship and sends the applicant to setup. Reuse `/admin/vendors` and its status actions until the application-status contract is complete. | Recheck row status atomically. A second decision shows the first result. Record the admin actor and time. Separate private note from applicant-facing status. Scoped review returns only the intended application's data. |
| Admin Vendors and Users | Search/filter canonical records, view role/status, approve/activate or suspend/archive where policy permits. Distinguish platform role from membership. Suspension blocks the affected capability and preserves historical orders, offers and audit. | Reauthorization precedes change. Validate the allowed transition and protected accounts. Refresh stale detail and report partial dashboard failures separately. Standalone product/review/promo moderation is later scope. |

**Permission design.** A buyer owns their cart, offers, orders, review entitlements and notifications. A vendor owner manages their memberships as well as manager operations. Owner/manager authorizes publication, lifecycle, settings, scoped analytics and sensitive commerce actions where the current backend policy grants them. Staff handles allowed catalog edits and operational tasks. A viewer receives scoped reads only, with resource-specific data visibility. The platform admin alone handles account/vendor status. Verify the exact action-by-role matrix from the repositories and route policies before sign-off. Do not expand write privileges from navigation visibility.

## 6. Cross-role workflows and system contracts

### 6.1 Search Composer and eligible ranking

1. **Prepare search.** Typed text is immediately editable. An image is validated, previewed and removable. Voice requires an explicit spoken language and microphone or approved upload. After the full clip returns, the customer sees a transcript and can edit, discard, re-record or press Apply to run search. Permission denied, silence, invalid format, timeout and unsupported language each have a distinct recovery message. Display progress for CPU transcription.
2. **Commit the query.** Combine typed text and the reviewed transcript once in the client. Send the resulting query and attached image, with provenance flags separated from the content. Apply results only to their corresponding current request. A user can remove a modality and re-run explicitly. Speech uses the caller's declared language and UI locale uses its own selection.
3. **Rank the valid catalog.** ASP.NET applies active store, published product, eligible listing, selected filter and confirmed positive stock checks. For visual candidates require a ready current-version embedding. PostgreSQL FTS is the lexical baseline. FashionCLIP supplies normalized 512-dimensional embeddings for text/image and a normalized sum for valid paired embeddings. Similarity is used for ranking. RRF with `k=60` is the gated lexical-plus-visual evaluation design. Production uses the lexical index. Production dense-text selection remains open. Sort and counts apply to the full eligible set for the supported path. A bounded experimental list states its window until stable continuation is accepted. Use a cursor tied to query, filter and order keys.
4. **Fail safely.** A text-capable request may use explicit labeled keyword fallback. Image-only failure gives retry, remove image or type a query. Show an empty state after a successful query with zero results. Preserve language and eligible filter text. Apply a result only for its current request. Capture search/session-safe counts, rank and click events without raw recording, query, image, identity or IP retention in the current search telemetry contract.
5. **Refine with catalog evidence.** A zero-result or low-support query can offer high-count compatible facets, removal of an active filter, or broader category searches. Each suggestion displays what would change and requires selection. Calibrate any future low-confidence trigger against reviewed queries. Use internal similarity for ranking and show grounded refinements to the shopper.

| Declared voice language | Selected adapter | Release condition |
| --- | --- | --- |
| English `en` | Whisper large-v3 | Cached pinned checkpoint and end-to-end editable English transcript |
| Urdu `ur`, Sindhi `sd` | Canopy-M greedy CTC | Separate real-language acceptance and holdout gate per language |
| Pashto `ps` | Pashto Ghag | Explicit experimental flag and pinned independent endpoint, with clear unavailable recovery |

[ML runtime guide](../../ml-pipeline/README.md) · [Telemetry contract](../architecture/search-telemetry.md)

### 6.2 From application to a sellable variant

Application submitted → admin reviews → active vendor → setup checklist → draft product and listing → validated publish → eligible browse/storefront → visual reindex when enabled. Public profile content and catalog eligibility are independent. Activation allows operating the store. Product authoring and valid stock make individual variants sellable.

| Transition | Guard and state effect |
| --- | --- |
| Draft → Published | Owner/manager checks include name, category and default variant, description 120–500 chars, price and stock checks, valid attributes and at least one image. Cap 5 images at 5 MB each, JPG/PNG. Publish reports precise readiness blockers. |
| Published → Paused → Draft | Authorized lifecycle action. Temporarily hide the product, preserve refs, and revalidate before re-publication. Existing orders show their snapshots. Block purchase of an ineligible variant. |
| Eligible state → Archived | Confirm as irreversible in MVP. Preserve the stable unavailable page, retained saved/cart references and placed orders. Expire affected open offers and notify each party through the event pipeline. |
| Change price, stock or image | Check the actor and current version before saving. Inventory cannot drop below reservations. Catalog queries reapply eligibility. Requeue invalidated image entries and permit publication only by the current versioned claim. |
| Tags before/after the approved start date | Suggest controlled concepts from taxonomy. Normalize supported vocabulary and centrally mapped Urdu/Roman Urdu synonyms. Reject duplicates, title repeats and generic filler. First 90 days soft warnings. After the approved switch date enforce 3–10 valid tags of 2–25 chars. Field state and API share the same gate. |

### 6.3 Controlled offer and negotiated checkout

| State or action | Authorized actor and conditions | Result and recovery |
| --- | --- | --- |
| Submit first offer | Signed-in eligible buyer, active available listing, quantity and price permitted, offers enabled, own-store membership exclusion, stable idempotency key | Single active offer per buyer/product, including active accepted offer until converted/expired. Store the rule version. Explicit private thresholds may accept or reject, otherwise `PENDING_REVIEW`. |
| Counter | Actor whose turn is open, expected version matches, server expiry in future, round below 3, valid amount | `COUNTERED` on the same offer, amount and next actor recorded, round increments, clock resets to 24 hours. Version conflict shows current offer. |
| Accept | Seller accepts buyer amount or buyer accepts vendor counter, in time and on correct turn | `ACCEPTED` with locked agreed terms and original accepted expiry. Show checkout entry even at the cap. Stock is validated again at order placement. |
| Reject or withdraw | Authorized party and a state that permits it within the time window | Terminal history/event. Unavailable actions disappear and the explanation remains discoverable. |
| Expire | Authorized bounded worker or scoped maintenance, server time at/after expiry | `EXPIRED`. Audit and fan out the event. A denied request changes zero rows. Preserve actual stored expiry for grandfathered offers. |
| Redeem in checkout | Buyer owns accepted-offer ID, terms match, unexpired, stock available, one vendor and an unused acceptance | Write order and conversion in the owned transaction with one-use enforcement and stable idempotency. A replay resolves the original order. On stale/expired offer return actionable review with ordinary listed-price purchase only after buyer confirmation. |

Append event actor, old/new state, amount, round and server timestamp when a transition commits. Notify appropriate recipients from the committed event. Race handlers compare the last version and enforce the server timestamp. Thresholds and private reason codes stay in the vendor domain.

### 6.4 Cart, checkout, fulfillment and review

```mermaid
flowchart LR
  C[Cart grouped by vendor] --> A[Address and cash on delivery]
  A --> Q[Review fresh quote]
  Q --> P[Place each vendor order]
  P --> S[Orders placed]
  P --> R[Group needs review]
  R --> Q
  S --> F[Accept, process and ship]
  F --> D[Record delivery]
  D --> V[Buyer can review]
  D --> K[Record COD collection separately]
```

- **Pricing contract.** Quote from server listing lines, accepted agreement if attached, valid vendor promotion, and configured delivery fee/threshold. The current calculator allows percent/fixed promos with a vendor minimum and optional cap. Apply either a negotiated discount or a promo discount, and calculate threshold eligibility from the post-discount merchandise total at or above the configured value. Round currency through the existing server money rule. Place order using the reviewed quote fingerprint and per-vendor key. Changed quote forces review. Snapshot currency, line/discount/delivery totals, agreed offer and address. Authenticated cart mutation uses expected revision. Display server total per group and sum of successful orders separately from failed/retry groups. [Cart pricing rules](../../backend/src/SahulatAI.Application/Features/Marketplace/CartContracts.cs)
- **Commit and retry.** Reserve stock atomically with the order. If two buyers request the last unit, one succeeds and the other keeps an actionable cart line. A retry after timeout first resolves the same key and body. A changed body with an existing key conflicts. A failed group stays in cart and the success group keeps its placed result/ID. When a cart finalization step fails after order creation, reconciliation recovers the completed result from the current attempt.
- **Tracking and contact.** Internally an order starts at `placed`. Vendor acceptance creates `confirmed`. Customer vocabulary follows Confirmed, Processing, Shipped, Delivered and Cancelled, with an explicit “Order placed, awaiting vendor acceptance” description at the initial stage. Before acceptance the server returns only the allowed contact projection. Shipping records courier/tracking with a timestamp. Internal `completed` maps to Delivered. Buyer cancellation is allowed from Placed or Confirmed. Authorized vendor cancellation also covers Processing. Stock release on eligible cancellation and consumption on delivery must be atomic with their events. [Order transition rules](../../backend/src/SahulatAI.Application/Features/Marketplace/MarketplaceContracts.cs)
- **COD and receipt.** Delivery and recorded collection have independent state and events. Preserve the operator, amount, order currency, and date of the authorized collection event. Replayed collect adds zero duplicate payment events. Shipment or delivery alone leaves collection unpaid. A printable receipt comes from immutable order snapshots. Label completed-and-paid figures as recorded COD, with remittance/settlement reserved for a different workflow.
- **Review.** Resolve entitlement by owned delivered order and product each time. Enforce the composite uniqueness under concurrent submission. Update public average, count and by-star list from the same set of visible reviews. Store only what the review contract requires. Derive the verified badge from the relationship, and use only public display identity.

### 6.5 Notifications, permissions and measurement

| Contract | Implementation direction and observable outcome |
| --- | --- |
| Notifications | The ten inbox event types are offer created/countered/accepted/rejected/expired, order confirmed/shipped/delivered/cancelled, low stock. Persist committed event and source identity, then consume with the existing bounded background worker. Enforce one notification per source/user, retry safely, and suppress preferences for turned-off categories. Low stock generates one event on crossing to the defined threshold (5 available units), with a future crossing after recovery eligible again. Current supported channel is `in_app`. |
| Vendor and admin boundaries | Cookie authentication establishes who is acting. ASP.NET derives ownership, active membership and capability, then SQL repeats the scope on sensitive reads/writes. Denial must occur before expiry cleanup or any other mutation. Cache keys include user, store and capability where applicable. Public views select only public columns. Log actor/entity/action/time for sensitive changes. |
| Analytics | Show status and date basis in metric labels. Report completed plus paid orders by placement date and currency as the existing recorded revenue definition. Compare equal periods in the same scope. For a proposed search conversion metric define attributed orders divided by eligible tracked search sessions before exposing it. Present denominator and coverage, including unknown source, and treat a missing denominator as unavailable. |
| Deterministic assistant | Use validated catalog and inventory read services scoped to active membership and selected store. Response includes supported answer, record links/evidence and a path to act manually. A tool can suggest opening the product editor. It cannot perform a write. Production questions about unimplemented sales tools receive the current supported scope. |

### 6.6 Later assistant design and release boundary

The proposal's analytics tools may be added after reliable order/COD measurement, role policy and dataset approval. All six tools read from allowlisted scoped query services, validate referenced IDs, return structured data and require the server to inject tenant scope. Date ranges are explicit and interpreted in the store's reporting time zone. Ambiguous periods and identifiers ask for clarification. Tool selection and performance are separately evaluated. The caller can request a defined tool. The server derives the vendor scope and executes it.

| Proposal tool | Proposed contract |
| --- | --- |
| `get_sales_summary` | Require period and currency. Return order count, delivered-and-paid amount, date basis and coverage. Explain the definition and link to the exact report. |
| `get_top_products` | Require period, approved metric and bounded limit. Return product IDs, rank and values under that measure. State ties/order and currency where relevant. |
| `get_order_summary` | Require period and allowed statuses. Return counts and an aggregate breakdown, with a scoped Orders link. |
| `get_inventory_status` | Accept authorized product/variant scope and planned flags. Return on-hand/reserved/available, unknown states and as-of time. |
| `compare_periods` | Require two date ranges, one metric, comparable status basis and currency. Return both totals plus a delta, with clear undefined percentage on zero denominator. |
| `get_product_performance` | Ask the user to disambiguate titles. Require a resolved store-owned product and period. Return published inventory context, measured order totals and any supported attribution with coverage. |

## 7. Implementation boundaries and repository evidence

### Authority by layer

| Layer | Responsibility and reuse |
| --- | --- |
| Next.js/React | Shared Search Composer, product card, sheets, form errors and toasts. Compose screens around existing route handlers and typed clients. Keep CSRF/session handling in the existing flow. Render server capability/guard results and preserve user intent on safe retries. |
| ASP.NET Core | Own commerce and vendor/admin use cases, permissions, validation, pricing, authorization before maintenance, safe errors, transactions, upload/media checks and catalog eligibility. Reuse current controller contracts. Use stable cursors and server time. |
| PostgreSQL/pgvector | Own identities/memberships, products/variants/listings, stock, persisted carts, offers, order snapshots, audit/outbox and catalog/search projections. Use the existing migration and grants system with separate runtime capabilities. Test additive migrations on an isolated DB before release. |
| Python/FastAPI | Run the pinned ASR and FashionCLIP inference. Return transcript/embeddings and verifiable identity. Keep the network boundary internal and configure timeouts based on actual model/CPU behavior. |
| Background processing | Reuse the bounded notification and catalog embedding workers. Claim/complete work idempotently, monitor queue age and failures, retry within the existing policies and surface indexing/notification staleness. Keep raw media transient for search. Evaluation datasets use consented or properly licensed inputs and separate access. |

### Current baseline and what must be proven

This baseline is source inspection plus the linked dated evidence. Runtime proof refers to the captured environment. The hierarchy for sign-off is code/contract → fixture → isolated PostgreSQL and real services → target deployment.

| Area | Evidence reviewed | Remaining product acceptance |
| --- | --- | --- |
| Search, paging and routes | Customer route handler accepts legacy and current UUID paths. Live-catalog FashionCLIP and voice endpoints exist. Phase B records first/next-page checks and the experimental cursor gap. The model cleanup verified cached embedding/voice inference locally. [Customer routes](../../frontend/src/app/%5B...slug%5D/page.tsx) · [Paging evidence](../reviews/completion-drive-phase-b-progress.md) | Verify canonical product slug and old deep links. Prove filter/sort accuracy across all pages, sticky selection, same-user repro on refresh, experimental result window semantics, and per-language microphone-to-reviewed search. Holdout and target-runtime checks remain. |
| Commerce | Migrations 008–012 and the cart/commerce controllers implement cart, quote, idempotency, checkout, audit, offers, notifications and recovery primitives. Historical cart/orders/offers reports contain isolated and main local runs. [Cart review](../reviews/phase-2-cart-2026-11-13.md) · [Orders report](../reviews/phase-2-orders-2026-11-13.md) · [Offers report](../reviews/phase-2-offers-2026-11-14.md) | Repeat a fresh multi-vendor order and negotiated checkout on the intended build. Exercise nonzero delivery configuration, quote changes, timeout/duplicate races, before-acceptance contact masking, cancellation and one COD collection. |
| Reviews, store and preview | Migration 015 adds public views/fields. November 22 evidence records scoped PostgreSQL and browser/API checks, with a fixture for unsaved preview and a pending main rollout at that time. [Migration](../../backend/database/migrations/20261122_015_public_reviews_storefront_v1.sql) · [Review/store checks](../uat/phase-two-reviews-storefront/results.json) | Verify current target migration/run, true visibility/aggregate equality, public review eligibility and unsaved preview vs saved public state. Decide the narrow admin-hide exception before exposing it. |
| Vendor/admin | Source has vendor registration, setup, authoring, lifecycle, store settings, inventory, members/invitations, vendor commerce, and admin Users/Vendors. Admin dashboard shows pending approvals. [Vendor plan](../architecture/vendor-platform-plan-v1.md) · [Admin API](../../backend/src/SahulatAI.Api/Controllers/AdminController.cs) | Validate application/status as one journey with a real applicant. Current route paths differ from the desired applications aliases. Exercise action permissions for each role, denied-ID paths, store switching, content readiness and approval/suspension history. |
| Localization and recovery | Working tree contains a four-locale switch and RTL foundations. Recovery design and historical verification exist. [Auth recovery](../reviews/auth-recovery-2026-11-15.md) · [UI inventory](implemented-ui-2026-11-15.md) | Record public locale policy. Prove full navigation, forms, errors and transactions in each enabled language with human-reviewed commerce copy. Verify SMTP and registration policies on the intended environment. |
| Analytics/assistant | Source contains versioned search telemetry migrations and the catalog-only assistant. Data and metrics boundaries are documented. [Assistant scope](../architecture/vendor-business-assistant-implementation-plan.md) · [Search telemetry](../architecture/search-telemetry.md) | Compare display values against well-defined scoped truth data. Verify no cross-tenant reads, honest missing denominators, deterministic supported answers and explicit refusal of unapproved capabilities. |

## 8. Delivery and decisions

Use the reconciled phase order. Advance only once each exit is evidenced on a named build and data environment. Product acceptance is separate from the FYP defense demo, which can use a clearly identified controlled catalog.

| Phase | Delivery slice | Exit evidence |
| --- | --- | --- |
| 0 · Reconcile | Record the currently open decisions below. Freeze route ownership, customer states, definition of money and release flags. | Approved decisions/effective dates, acceptance scenarios, prioritized ownership and authoritative source links. |
| 1 · Verify regressions | Re-run reviewed voice, contact masking, authorization before offer maintenance, own-listing exclusion and gated Pashto status. | Tests cover denied writes as well as successful paths. Note any deployed contract mismatch and fix in the same slice. |
| 2 · Commerce | Home/search/PDP → grouped cart → COD checkout → tracking/receipt. Controlled offer → agreed checkout. Account → review/store surface. Complete vendor fulfillment and admin activation links needed to close these journeys. | Two real purchase paths, from chosen listing/offer through fulfillment to verified review eligibility. Independent partial failure and duplicate retry pass. |
| 3 · Supply and identity | Application/activation, scoped setup and team, five-step editor and real inventory, lifecycle effects, brand preview/public store. | Approved vendor publishes a stocked product visible through customer search. Pause/reopen via Draft and archive end-to-end with audit, stock and eligibility correctly propagated. |
| 4 · Trust and engagement | Public review details and aggregate, saved items, follows and notifications/preferences. | Delivered buyer reviews once, public stats update, blocked wishlist item remains actionable, and replay of each covered source event produces one intended inbox item. |
| 5 · Measured intelligence | Ship accurate baseline reporting and catalog assistant within assessed capabilities. Evaluate ranking composition on holdout, opt in gated models and assess later sales assistant separately. | Dated results compare appropriate baselines with model/route flags and metrics, plus tenant/security adversarial cases and known failure modes. |
| 6 · Whole-app acceptance | Review each screen in customer, vendor and admin journeys with approved locale scope, responsive layouts, keyboard interactions and real permission states. | Signed-off screen/role/language matrix with screenshot and API/state stories, operational rollback, docs, deployment and release gates. |

**Ownership from proposal §14.3.** Adeel leads ML, model evaluation and multimodal retrieval. Adeel and Bisma share frontend integration. Bisma and Erum share ASP.NET/PostgreSQL. Erum leads catalog/offer and analytics data integrity, migrations and authorization evidence. All three share integration/security review, feedback and defense readiness. Product owner and supervisor sign off deltas to proposal deliverables. This does not replace the SPMP phase assignments.

### Policy decisions to record before affected implementation

| Decision | Manager recommendation and acceptance impact |
| --- | --- |
| D-V1 / D-V2 · Onboarding | Continue admin approval and one self-service storefront. Keep separate store memberships for team invitations. Define reject, resubmit and suspend semantics before opening public vendor acquisition. Define pending and reviewed applicant communications separately from private admin notes. |
| D-F1 · Delivery | Keep fee and threshold configured on the server. Use the current configured behavior until policy is signed off. Record public threshold (Rs. 2,500 is the suggested value), inclusive/exclusive boundary, default fee and penalty-free quote refresh when configuration changes. |
| D-O8 · Default thresholds | Maintain explicit opt-in rules and no seeded universal 60% floor. Document who may change the policy and how effective versions apply to new offers. Three rounds is already confirmed. |
| D-L1 · Public locales | Use EN/UR as the proposed initial public pack pending team confirmation. Run the same full checklist for Sindhi and Pashto before exposing them in the four-locale build. Maintain caller-selected speech support under its separate release gates. |
| D-S3 · Product links | Backfill stable title-based unique slugs additively and preserve UUID compatibility, after product approval. Document collision handling and slug stability. Verify PDP, reviews and checkout return paths. |
| Review visibility · SSOT §4.9 vs §5.9/§12 | Preserve delivered-only review and public counts. Treat case-by-case admin hide as an explicit narrow exception awaiting a decision. If approved, allow spam, abuse, off-topic and fake-purchase-claim reasons with actor/time audit and an aggregate update. Full moderation remains a later capability. |
| Archive · SSOT D-C1 vs §5.3/§14 | Use Pause → Draft as the reversible workflow. Treat Archive as terminal within MVP consistent with D-C1. Restore-from-archive needs its own audited approval before being exposed. |
| D-M1 / D-R3 · Messaging and returns | Keep messaging and returns as separate later work. Audit storefront, trust bar, localizations and defense assets to ensure displayed service promises match approved policy. |
| Runtime and defense delta | Product owner/supervisor confirm staged rollout for Pashto, image-only/combined retrieval, and B/D/E benchmark coverage with the current absence of a finalized dense-text model. Report any deferred proposal commitment explicitly in defense materials. |

## 9. Acceptance and evaluation

### Release scenarios

| Scenario | Verification and expected result |
| --- | --- |
| Browse and buy from an approved shop | Start from guest home, apply fabric/price filters and server sort, open a valid variant, add to cart, merge during sign-in, quote COD, place, track and print receipt. Confirm exact variant, store, total and order history in PostgreSQL and the mobile UI. |
| Partial multi-vendor checkout and concurrency | Use two vendor groups, a changed promo and a concurrent last-unit claim. One legal outcome per group. Successful order remains visible, failed group stays actionable, and repeating the committed key returns the same order. |
| Negotiated purchase | Drive below/at/above thresholds, disabled rules, own-store exclusion, buyer/vendor turns, expiry boundary, withdrawal, duplicate open and cap. Accept the valid price and redeem once. Verify actor/history, notifications, private threshold masking and approved order-line price. |
| Fulfillment and verified review | Compare API payloads and DB state for contact visibility before/after acceptance, ship with tracking, deliver while still unpaid, record COD once, and review one delivered product once. Replay notifications and verify recipient/unread status. Verify aggregate updates and unrelated user denial. |
| Vendor lifecycle and role matrix | Apply, approve, switch stores, invite one manager/staff/viewer and revoke scope. Save, publish, pause, return to draft and archive. Validate unknown stock separately. Confirm store preview changes public content only after save. Try other-vendor IDs on every sensitive API with zero writes on denial. |
| Search input, fallback and ranking | Use text, photo, corrected audio and combined query on a frozen holdout plus an eligible live fixture. Check independent language gating, typed fallback, zero duplicate pagination, no-result filters, stale index/stock exclusion and transient media handling. |
| Localization, recovery and accessibility | Verify session expiry, password recovery through the configured sender, reload language, RTL, field errors, toasts, and keyboard-only across all role layouts. Check real-world mobile width, focus under sticky UI, mixed-direction prices and no untranslated keys in critical paths. |
| Vendor intelligence and operations | Compare 7/30/90-day metrics to scoped source facts. Prove deterministic catalog answers, refusal of sales/write/cross-tenant requests and degraded states on API/worker outage. Verify audit, alert visibility and operator rollback of a flagged feature. |

### Measures and defense package

| Measure | Design gate |
| --- | --- |
| Retrieval relevance | Proposal target **≥10% relative nDCG@10 uplift** versus lexical-only. Freeze a real query/judgment holdout with at least two reviewers and documented adjudication. Report Precision@K, Recall@K, MRR, nDCG@K, no-result and refinement success. Preserve historical C baseline for OpenCLIP versus FashionCLIP. Report A–E individually where runnable with dataset, model, index and flags. Keep B/D/E proposal obligations visible if a dense-text model or holdout is still pending. |
| Retrieval latency | Proposal target **p95 <3 s** end-to-end search in the controlled environment and **p95 <1 s** for non-AI API operations. Define input, measurement boundary, device, sample count and cold/warm conditions. Report ASR time, correction time and post-submit search latency as separate observations. |
| Voice | WER/CER, intent preservation, correction rate and search relevance by language and noise level, including English in the product. Keep independent shopping-audio holdout and public read-speech smoke evidence separate. Publish only availability and quality supported by each test. |
| Offers and isolation | Proposal targets **100%** expected decisions and **100%** denial of cross-store attempts in the defined matrix. Include invalid transitions, same-key replay, simultaneous decisions, expiry and owner/version boundaries. Inspect DB mutations and the audit trail, including zero writes for denied actors. |
| Later assistant | Report F/G baseline comparison, tool and argument accuracy ≥90%, numerical and grounding accuracy ≥95%, unsupported claim rate ≤5%, p95 <8 s, and 100% critical safe refusal. Terms come from proposal §8.5 and apply only to the later scope. |
| Usability | Proposal target **average ≥4/5** on core customer/vendor tasks. Record task script, supported locales, evaluator sample count, task success, time and failure notes. Attach the high-risk flow evidence and page-level keyboard/mobile checks. |
| Submission | Deliver approved scope, requirements and threat model, versioned code and deployment guide, curated demo catalog/evaluation metadata, offer rule matrix, run logs, experimental report, documented sponsor feedback, user guides for all three roles, final report, poster and demo/defense materials. Retain separate evidence for implemented behavior, evaluated quality and still-gated scope. |

### SRS coverage index

These are the reconciled SRS identifiers from the Phase A audit, distinct from the proposal numbering. This index maps each requirement to a design section and a named verification surface. The [audit](../reviews/completion-drive-phase-a-audit.md) retains requirement-level historical evidence and status.

| SRS identifiers | Design coverage | Scenario |
| --- | --- | --- |
| FR-01–FR-07 | Customer Search and §6.1 | Search input, fallback and ranking |
| FR-08–FR-15 | Buyer/vendor Offers and §6.3 | Negotiated purchase |
| FR-16–FR-19 | Cart and Checkout, §6.4 | Browse and buy, partial multi-vendor checkout and concurrency |
| FR-20–FR-24 | Orders and Reviews, §6.4, review moderation decision | Fulfillment and verified review |
| FR-25–FR-26 | Saved, Store and Account | Browse and buy, trust and engagement exit |
| FR-27–FR-31 | Vendor application, Catalog, editor and Inventory, §6.2 | Vendor lifecycle and role matrix |
| FR-32–FR-33 | Vendor Orders and Offers, §6.3–6.4 | Fulfillment and verified review, negotiated purchase |
| FR-34–FR-36 | Overview, Analytics, Store editor and Settings | Vendor lifecycle and role matrix, intelligence and operations |
| FR-37–FR-38 | Inbox and §6.5 | Fulfillment and verified review, trust and engagement exit |
| FR-39–FR-40 | Assistant and Analytics, §6.5–6.6 | Vendor intelligence and operations |
| FR-41–FR-42 | Team, Admin, §6.5 and moderation decision | Vendor lifecycle and role matrix |
| FR-43–FR-44 | Interaction rules and D-L1 | Localization, recovery and accessibility |
| NFR-01–NFR-03 | §6.1, §6.4–6.5, §7 and latency gate | Search input, vendor lifecycle and role matrix, fulfillment |
| NFR-04–NFR-05 | §3, product detail and §6.3–6.4 | Localization, negotiated purchase, partial multi-vendor checkout |
| NFR-06–NFR-09 | §6.2–6.5, §7 and whole-app acceptance | Migration replay, truthful data review, checkout and audited events |

Record a build ID and flags, target URL or test environment, role/locale, date, steps, expected result, output or screenshot, and an owner for every failed or blocked story. Use stored fixtures only where the test is labeled as fixture-based. Keep test credentials, customer addresses and raw media out of shared artifacts.

### Proposal coverage index

Proposal §§9.1–9.2 use a different numbering scheme. The following disposition covers all 20 functional and 12 non-functional requirements on PDF pp. 26–27.

| Proposal identifiers | Design coverage and release disposition |
| --- | --- |
| FR-01–FR-02 | Auth, onboarding, membership and permissions. Existing cookie/Argon2id boundary and actor/store scope apply. Public account activation/recovery follow their deployment policies. |
| FR-03–FR-04 | Vendor catalog, editor, variants, images, taxonomy and lifecycle. |
| FR-05–FR-10 | Search Composer, eligibility, lexical baseline and grounded refinements. Visual and combined search are gated. Dense-text work, full evaluation baselines and individual voice-quality sign-offs stay visible as proposal delivery items. |
| FR-11–FR-14 | Controlled-offer policy, vendor response, private rules, audit and in-app notifications. |
| FR-15 | Vendor dashboard, period reporting, order history and inventory. Scoped sales/operational definitions are explicit. |
| FR-16–FR-17 | Catalog assistant in MVP under allowlisted read services. The six proposed analytics tools and F/G quality evaluation follow the later release gate. |
| FR-18 | Users, roles and vendor application controls. Category/moderation and a standalone audit-review UI remain later scope. Audit capture and targeted review evidence are required for the MVP actions. |
| FR-19–FR-20 | Audited business transitions, health/readiness, operational telemetry and evaluation log. |
| NFR-01–NFR-05 | Measured latency, scoped auth, transient media and consent, explicit inference fallback, transactions and idempotency. |
| NFR-06–NFR-09 | Task study, typed/versioned contracts and additive migrations, reproducible pinned benchmarks and capacity evidence for paging, bounded inference/index work and authorized queues. |
| NFR-10–NFR-12 | Documented Linux/Docker target, keyboard/mobile/locale validation, structured request and worker monitoring, and separate later-tool metrics. [Deployment architecture](../architecture/deployment-architecture.md) |
