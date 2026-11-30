# Sahulat — Final Requirements v1.0

**Date:** 2026-11-13
**Status:** FINAL for build — this document is the single source of truth for implementation. Where it conflicts with any earlier document, **this document wins**.
**Product:** Sahulat — a Pakistani multi-vendor marketplace (fashion: kurtas, lawn, home goods, plants, ceramics) with one unified search bar (text + voice in Urdu/Sindhi/Pashto + image), controlled offers, and a read-only vendor analytics assistant. Currency PKR. Language EN + Urdu.

## How to read this document

- **LOCKED** — decided by the working repository. Do not re-decide; implement against it.
- **DECIDED** — decided by this document, reconciling pack vs repository. Implement as written.
- **OPEN** — team must answer before the affected work starts. A recommendation is given; the team confirms or overturns it. **Do not build either option silently.**
- **DEFERRED** — explicitly out of the current build. Do not build it, do not advertise it.
- **Sources:** (A) `sahulat-design.md` — UI spec, 11 frames; (B) `sahulat-product-spec.md` — product behaviour; (C) `sahulat-schema.md` — data model (written against the research-phase DB — see §2); (D) Repository gap review 2026-11-13 — the actual working repo on the team's machine; (E) FYP proposal. Pack-side claims in this document were re-verified against A/B/C. Repository facts are per (D) and are labelled **[REPO]** — they were not independently re-verified by Muse (the repo lives on the team's PC).

**Precedence:** this document > product-spec (B) > design.md (A) > schema.md (C) for *what to build*. For *what exists today*, the repository (D) wins over all documents.

---

## §1 — Product vision and MVP scope

1.1 Sahulat is a **real product**. The FYP is one scope of it, not the whole product. "Final standard" means: complete, consistent, shippable, honest — a definition, not a claim about the current state.

1.2 **MVP = the complete commerce journey, end to end:** a customer can discover a product (search / storefront), buy it (cart → COD checkout → order tracking), or negotiate it (controlled offer), and review it after delivery. A vendor can list products, manage orders and offers, and see their own performance. Everything in this document marked MVP is in scope. Everything marked DEFERRED is not.

1.3 **Honesty rules (binding, all phases):**
- Never present demo/synthetic data (ratings, "X sold", review counts, sale counts) as real business facts. Demo data lives only in an explicitly isolated fixture/demo context.
- Never claim an AI capability that is not implemented and measured. FashionCLIP produces embeddings; it does **not** generate descriptions. AI description/tag drafting needs an explicit captioning/VLM component + taxonomy mapping — it does not exist today.
- Never advertise a promise with no workflow behind it: no "7-day easy return", no BNPL/instalment line, no "AI-powered search" claim beyond the retrieval that actually runs.
- Derived values (discount %, instalment, "X sold", average rating, % vs last month, cart totals) are computed at read time, never stored as facts.

---

## §2 — Baseline (LOCKED — the repository wins)

The pack was written against the research-phase database (3 tables, 0 rows). The working repo has moved past it. **Rebase onto the repo; do not replay the pack's schema and do not downgrade anything.**

| Area | LOCKED baseline [REPO] | Pack position (superseded) |
|---|---|---|
| Frontend | **Next.js 15.5, React 19, Tailwind 4** | Next.js 14 |
| Backend | **ASP.NET Core Web API** — system of record and authority for identity, catalog, offers, orders, vendor analytics, administration, notifications, audit. **Python FastAPI internal-only** ML service (transcription, normalisation, embeddings, scoring, assistant orchestration). FastAPI never writes to the commerce schema directly. | Same (unchanged) |
| Database | **PostgreSQL 18 + pgvector 0.8.6** (`pgvector/pgvector:0.8.6-pg18`). **Checksum-managed migration chain 001–007** across ML/backend directories is canonical; canonical 001 uses `uuidv7()`. Which migrations are applied locally is unverified — verify before writing the next migration. | PostgreSQL 16; empty 3-table DB + `001_pgvector_schema.sql` |
| Identity | **Argon2id in `iam.users`, HttpOnly cookie authentication, active-role/membership SQL checks.** Keep this mechanism. | ASP.NET Core Identity tables + short-lived JWT — **superseded, do not migrate to it** unless a separate migration is deliberately chosen by the team |
| Vendor model | **Separate vendor entities + owner/manager/staff/viewer memberships; multiple memberships per user; store switching.** Preserve team access. | Exactly one shop per vendor user — **superseded as a hard rule** (see §3, D-V1) |
| Vendor activation | **Development-only registration creates pending user/vendor/owner membership; admin activation exists.** | Auto-activation after name + city (spec L26, DECISION with no source) — **superseded pending §3 decision D-V2** |
| Product lifecycle | **Draft / published / paused / archived.** Restore supports paused → draft. Archive is terminal in the exposed lifecycle. Owner/manager pause/archive + audit record exist. | Draft / published / archived only; unpublish = draft — **superseded** (see §3, D-C1) |
| Cart | **One `sessionStorage` checkout draft** today. API supports multiple lines but requires **one vendor/currency per order**. | Persistent multi-line, multi-vendor cart — **target, not current state** (see §5.4) |
| Assistant | **Stateless deterministic Vendor Business Assistant: catalog/stock/publication facts only; sales/order intents intentionally refused.** | Six-tool sales/order/performance assistant on `/vendor/analytics` — **later release** (see §6.6) |
| Admin | **Role-gated admin users/vendors UI and APIs exist.** Preserve them. | Admin screens "out of scope" (spec L13) — **superseded** |
| Routes (current) | `/product/{uuid}` and `/products/{uuid}` accepted. Dashboard at `/vendor` (not `/vendor/dashboard`). Assistant at `/vendor/assistant` (not inside analytics). | `/products/[slug]`, `/vendor/dashboard`, assistant inside analytics — **targets** (see §11) |
| Design tokens (current) | Green `#073a30`, orange `#ed704e`, cream `#f8f5ed`; main CTA classes use green | Pack tokens `#0B3527` / `#E85A32` / `#FAF6F0`, orange primary CTA — **adopt pack tokens** (see §11) |

---

## §3 — Decisions register (reconciled)

### 3.1 Decisions already settled by this document (DECIDED)

| ID | Decision | Rationale |
|---|---|---|
| D-S1 | Stack, DB, auth, membership model = §2 LOCKED baseline. Schema doc (C) is **rebased** onto migrations 001–007 as additive migrations, never replayed. | Working foundations must not be discarded. |
| D-O1 | Offer expiry = **24 hours**; each counter resets the clock (`expires_at = now + 24h`). | Pack D2 is the only quantified rule; repo's 7 days contradicts the pack's visible 24h timer. |
| D-O2 | One offer row + append-only `offer_events` audit table. A counter is a state transition on the same offer, not a new offer. Status enum: `PENDING_REVIEW, COUNTERED, ACCEPTED, REJECTED, EXPIRED`. | Pack D3; repo has no event history — add it. |
| D-O3 | One active offer per **buyer + product** (partial unique index on `buyer_id, product_id` where active). Repo's per buyer + **listing** scope is aligned to product. | Pack §2.4 index `uq_offers_one_active`. |
| D-O4 | **Withdrawal already exists** (DB status + API + UI). No new `WITHDRAWN` status migration. | Repo review §5/G14. The pack's G14 suggestion to add it is withdrawn. |
| D-O5 | Accepted-offer redemption keeps the repo mechanism (owned accepted-offer ID + expiry + locking + converted state). **No separate checkout token is introduced.** Single-use enforcement is extended deliberately on the existing foundation. | Repo review §2/P1. The pack's `checkout_token` is superseded. |
| D-O6 | A vendor **cannot offer on their own listing** (spec V-O1). Enforce server-side + dual-role regression test. | Pack rule; repo currently has no exclusion (LIKELY gap per review — verify with the regression). |
| D-C1 | Lifecycle = **draft / published / paused / archived**. "Paused" is a real state (temporarily hidden, recoverable to draft). "Archived" is terminal in the exposed lifecycle (recoverable only via an explicit admin/vendor restore path if the team later adds one — not in MVP). "Deactivated" = archived, same word everywhere. | Repo reality + pack L8. |
| D-C2 | Publication validation at publish time: description **120–500 chars** (pack rule), category, ≥1 image, default variant, commercial data (price/stock), attributes. Image cap: **max 5 images, ≤5 MB each, JPG/PNG**. Tag rules apply per §6.3. | Reconciles pack 120–500 vs repo API 1–5000 (API range stays; publish-time rule is 120–500). |
| D-R1 | Reviews: eligibility is **derived from a delivered order** (`reviews.order_id` + delivered order + `UNIQUE(product_id, order_id, buyer_id)`). **No stored verified-purchase flag column.** The "Verified purchase" badge is shown because the rule guarantees it. | Repo review §5/G10 reclassification. Pack's G10 "COVERED" label applied to its proposed schema, not the repo. |
| D-R2 | Invoices: **no new table.** MVP invoice/receipt is derived from stored order-line + money snapshots, with a printable/downloadable action. Add a table only if sequential numbers/tax fields are later required. | Repo review §5/G9. |
| D-B1 | Bundles ("Get-the-Look"): **no bundle entity.** A look is separate cart lines from different vendors. Multi-vendor checkout semantics (§5.4) are resolved first. | Repo review §5/G7. |
| D-S2 | Sale windows: **no `sales` table in MVP.** Sale hero/countdown is configured marketing copy only, and only with truthful dates. A data-driven sale table is added only if a configured campaign is needed. | Repo review §5/G6. |
| D-P1 | Payments: **COD-only MVP. No card data ever stored or sent to the backend.** `payments` holds method + status + gateway ref + amount only. Card/Easypaisa/JazzCash UI fields are removed or marked demo-only. | Pack D1. |
| D-P2 | Order statuses (customer-facing): **confirmed / processing / shipped / delivered / cancelled.** Repo's internal `completed` maps to customer-facing `delivered`. | Pack L20 + repo note. One vocabulary everywhere the customer can see it. |
| D-T1 | Design tokens = **repository live values**: green `#073A30`, coral `#ED704E`, cream `#F8F5ED`, white cards. **Primary CTA is green** (not orange). Fonts Playfair Display + DM Sans. Dark-green header on every page (a white header is a bug). | Amended 2026-11-13 by the Blueprint Reconciliation Patch (R-01): pack tokens `#0B3527` / `#E85A32` / `#FAF6F0` superseded; live CSS + Blueprint login reference are the source. |
| D-A1 | Assistant stays **catalog/stock/publication-only with refusals** until the §6.6 extension is validated. Never present it as a sales assistant. | Repo reality + pack §7 scope. |

### 3.2 Decisions the team must answer (OPEN — with recommendations)

| ID | Question | Recommendation | Blocks |
|---|---|---|---|
| D-V2 | Vendor activation: keep **admin activation** (exists) or switch to **auto-activation** after shop setup (pack L26)? | **Keep admin activation.** It is built, it is safer, and auto-activation was a decision with no source. Real verification/recovery is missing either way — add it later, do not block MVP on it. | Vendor onboarding (§6.1) |
| D-O7 | Offer counter rounds: **2 or 3**? (Mockup settings say 2; pack/schema say max 3.) | **3 rounds**, with `round_no` capped at 3 and a buyer counter-again endpoint. | Offer implementation (§8) |
| D-O8 | Auto-decline floor: is there a default **60% auto-decline**? | **No default in MVP.** 60% is a mockup example, not a decided rule. Vendor sets their own floor; no auto-decline runs until the team sets a default with data. | Offer rules (§8) |
| D-V1 | One-store self-service signup limit: may one vendor user open only one storefront at signup, while the membership model still allows multiple memberships? | **Yes — one storefront per vendor at self-service signup;** additional stores/memberships only via admin or invitation. Keeps the pack's "one vendor = one shop" for the signup flow without removing the repo's team model. | Vendor onboarding (§6.1) |
| D-F1 | Delivery fee + free-delivery threshold values. Spec says free delivery over **Rs. 2,500**; fee itself is per-order configuration (pack L7 — neither Rs. 150 nor Rs. 250 is hardcoded). | **Adopt Rs. 2,500 threshold; delivery fee as per-order/vendor configuration, default 0 until the team sets a fee.** Checkout must show the fee from the server, never a hardcoded number. | Checkout (§5.5) |
| D-M1 | Messaging (order/offer-linked threads): approve for MVP or defer? | **Defer.** The pack itself marks it TEAM DECISION. Do not build it, do not show a "Message store" button. | Messaging (§12) |
| D-R3 | Returns: honour the "7-day easy return" promise (needs a returns workflow + refund policy) or remove the promise? | **Remove the promise from all UI copy until a returns workflow exists.** No returns workflow in MVP. | PDP trust row, §12 |
| D-L1 | Localisation scope for MVP: EN-first with Urdu toggle at launch, or full EN/Urdu from day one? | **EN UI at MVP launch with the Urdu toggle shipped** (dictionaries + persisted locale + RTL) — do not ship a half-translated UI. Voice-language selection is not UI localisation. | §11 |
| D-S3 | Product slug backfill: existing products have UUID URLs today. When `products.slug` is added, how are slugs generated for existing rows (from title, with collision handling)? | **Generate from title, slugified, unique-suffixed on collision; keep UUID URLs working as compatibility redirects.** | §10, §11 |

---

## §4 — Cross-cutting rules (apply everywhere)

4.1 **Tenancy & authorisation.** Every vendor query filters by the caller's own `vendor_id`/membership. Authorisation happens **before** any maintenance write (see P1-3). A denied call must change no rows (DB regression required).
4.2 **Masking is a server-side read rule.** A vendor view of a not-yet-accepted order returns a masked phone and no delivery address. The full value is selected only in the same request that writes the accept event. A CSS-only mask is not masking — it leaks the payload.
4.3 **Idempotency.** Checkout and offer creation are idempotent (idempotency key; a repeat with the same key returns the existing order/offer or a 409, never a duplicate).
4.4 **Validation.** Field-specific errors inline under the field, never alert boxes. Every list has an empty state; every async action has a loading state.
4.5 **Money.** All money math computes live (cart totals, bundle totals, instalment = price ÷ 3 rounded, promo 10% off subtotal). Never hardcode a total. Server re-checks price + stock at checkout.
4.6 **State changes are audited.** Every order/offer/product-lifecycle transition writes an event/history row (append-only where specified). No silent status change.
4.7 **No synthetic live statistics.** Ratings, sold counts, review counts, "trending" labels: shown only when computed from real stored data; otherwise absent — never invented.
4.8 **Language.** UI copy EN + Urdu (see D-L1). Voice input languages (Urdu/Sindhi/Pashto) are input modalities, not UI localisation.

---

## §5 — Customer experience

### 5.1 Home — Frame 00 `/`

**Exists [REPO]:** live catalog/category/store-derived sections + search.
**Required (MVP):** trust bar (COD-fraud warning — "Sahulat never asks for advance payment on WhatsApp" — + configured delivery fee, never hardcoded); sale hero with countdown **only for a real configured campaign** (see D-S2); AI finder input with suggestion chips + voice/image buttons; persona rails (Men / Women / Home & Living / Gifts); "Local stores near you" rail (store cards: name, city, rating, product count, Follow button — Follow is bookmark-only, §5.8); category tiles; flash-deals grid (same product card as Frame 01); "Why Sahulat" strip (Support Local / Secure COD / Easy Returns / AI Search — the "Easy Returns" item is removed until D-R3 is resolved in favour of a returns workflow).
**Missing:** persisted Follow; authoritative city/rating metadata on store cards; configured sale-window/countdown workflow.
**Acceptance:** every section renders from live data or is absent; no section shows invented counts; empty states exist for every rail.

### 5.2 Search — Frame 01 `/search`

**Exists [REPO]:** text search; category, price, confirmed-stock and controlled-attribute filters (colour/size/fabric/embroidery/fit/occasion); variant/size gating on cards.
**Required (MVP):**
- Filters: category with counts; fabric-first facets (Fabric, Pieces 1/2/3, Stitched/Unstitched, Occasion, Rating 4★ & up); price slider Rs. 500–15,000 with min/max inputs; location; vendor; sort (Relevance, price low→high, price high→low, Rating, Newest).
- **Seed the missing attributes:** pieces and stitched fields must be seeded in data (they exist as facets but are not seeded today).
- **Sorting is a server contract:** sorting runs over the complete result set via the API, never over loaded `items` on the client (today price sorting runs over loaded items only — fix).
- **Exact total counts** in the results header ("N results for …").
- Rating/location facets, rating/newest sort, exact counts: build in MVP.
- Only `published` + `available` listings are searchable or buyable.
- Product card: image 4:5, badge, wishlist heart, vendor + city, stars + count (real only), 2-line title, fabric/occasion line, price + strikethrough + % OFF (real `compare_at_price_pkr` only), "X sold" (real only), instalment line **only if a BNPL integration exists** (none today — omit), free-delivery note (per D-F1), Add to Cart, Quick View on hover (gallery + variants + Add to Cart).
- No results → Frame 09 no-results state, never a silent empty page.
**Acceptance:** a filtered/sorted search returns the same order across pages; counts match the result set; no card shows a rating, sold count or discount that has no stored source.

### 5.3 Product detail — Frame 02 `/products/[slug]`

**Exists [REPO]:** variant/size gating, quantity, stock guards, Add to Cart, Make an Offer, store link. Route today is `/products/{uuid}`.
**Required (MVP):**
- Canonical route `/products/[slug]` once `products.slug` exists (§10); UUID URLs keep working as compatibility redirects.
- Gallery: large image + thumbnails + zoom (today the public contract carries only a primary image ID — add the full gallery).
- Buy box: "Local Vendor" badge; title; "by {vendor} · {category} · {city}"; stars + review count (real only); price, was-price, % OFF (real only); quantity stepper; **size-gated CTA** — Add to Cart stays disabled with hint "Select a size first" until a size is picked (an order line must reference a variant); "Make an Offer" (secondary → Frame 08); "Buy Now" shortcut (add to cart and go straight to checkout); "In stock — Ships in 2–3 days"; trust row (free delivery over Rs. 2,500 / authentic local products — **no "7 days easy return" until D-R3**).
- Per-piece specs table (Top/Bottom/Dupatta: fabric, fit, neckline) + Product ID, SKU, care instructions.
- Tabs: Description / Specifications / Reviews (count) / Vendor Details.
- Get-the-Look bundle: checkbox list of 2–3 items from different vendors, running total, "Add look to bag" — implemented as **separate cart lines, no bundle record** (D-B1).
- "You might also like" (4 cards, real recommendations or absent).
**Acceptance:** size-gated CTA blocks add-to-cart without a variant; gallery shows all product images; no trust claim without a backing workflow.

### 5.4 Cart — Frame 03 (MAJOR GAP — build in MVP)

**Exists [REPO]:** one `sessionStorage` checkout draft that replaces the previous item. API supports multiple lines but one vendor/currency per order.
**Required (MVP):** persisted multi-line cart (server-side, per user; **guest-cart merge** on sign-in); vendor grouping in the UI; **multi-vendor checkout = separate vendor orders** (one order per vendor, one currency — the API's one-vendor-per-order rule is kept, the cart groups lines into per-vendor orders explicitly); coupon/promo workflow with server-computed discount; move-to-wishlist; quantity/stock re-validation on view; retained lines for a deactivated product are **blocked with a clear state** (not silently removed, not purchasable).
**Acceptance:** two vendors' items coexist in the cart and check out as two orders; a guest cart survives sign-in; a promo code changes the server-computed total; a paused/archived product's line is blocked, not buyable.

### 5.5 Checkout — Frame 07 `/checkout`

**Exists [REPO]:** three gated steps (Address → Payment → Review), saved address selection, COD, server price/stock checks, idempotency, order snapshots, stock reservations. Delivery is always zero today; API rejects multiple vendors in an order.
**Required (MVP):** keep the three steps and all existing guards. Add: **server-derived delivery fee + free-delivery threshold** (D-F1) and **server-computed promo totals**; per-vendor order creation from a grouped cart (§5.4); partial-failure handling (one vendor's order failing must not silently drop or duplicate the others; each per-vendor order is independently idempotent and its outcome is shown).
**Acceptance:** the total the customer sees equals the server-computed total including delivery and promo; a failed per-vendor order is reported, not lost; retrying checkout creates no duplicate order.

### 5.6 My Orders — Frame 04 `/orders`

**Exists [REPO]:** own orders, detail, cancellation, receipt-like totals, current-stage timeline.
**Required (MVP):** keep, and add — **historical event timeline** (every status change with timestamp, from `order_events`); courier/tracking display (from `shipments`); **Buy Again**; **review submission** entry point (only for delivered orders, §5.9); **printable/downloadable invoice** action (derived from snapshots, D-R2).
**Acceptance:** an order shows its full history, not just its current stage; a delivered order offers review + Buy Again + invoice download.

### 5.7 Customer offers — Frame 08 + M3 `/account/offers`

**Exists [REPO]:** list/detail/countdown, vendor counter acceptance, withdrawal, negotiated checkout.
**Required (MVP):** keep, and implement the reconciled offer policy (§8): 24h expiry with reset on counter, round counter + limit (D-O7), versioned rules, append-only history, one-open-offer per buyer + product, own-listing exclusion.
**Acceptance:** an offer shows its round number, its live 24h timer, and its full history; a second open offer on the same product is refused; an expired offer cannot be accepted.

### 5.8 Wishlist — M4 (MISSING — build in MVP)

**Required (MVP):** wishlist page, API, persisted wishlist table. Heart on product cards toggles it; wishlist lines can move to cart. No wishlist persistence exists today — this is new persistence (§10).
**Acceptance:** a wishlisted product survives sign-out/sign-in; moving it to cart removes it from the wishlist or marks it moved.

### 5.9 Reviews — Frame 14 `/products/[slug]/reviews` (MISSING — build in MVP)

**Required (MVP):** delivered-purchase-only reviews: 1–5 stars + optional text ≤ 2,000 chars; **one review per buyer per product per order**; "Write a review" enabled only for the signed-in buyer of a delivered order of this product, otherwise explains why it is disabled; review list with star filter (5→1) and sort; average + count computed live from visible reviews; "Verified purchase" badge shown on every review (the rule guarantees it — D-R1); admin-only hide for 4 defined reasons (spam, abuse, off-topic, fake purchase claim).
**Explicitly NOT in MVP:** review photos (G2), vendor reply to a review (G4), review headline, edit/delete by the buyer.
**Acceptance:** a review cannot be submitted without a delivered `order_id`; aggregates change only when a real review is added/hidden; no review shows a badge it did not earn.

### 5.10 Customer profile — M5 `/profile`

**Exists [REPO]:** name/phone and address management.
**Required (MVP):** keep, and add — followed-store list (bookmark-only follows, §5.1); wishlist link; **password recovery** (missing today); verified public account lifecycle (what is shown publicly vs privately).
**Not in MVP:** a messages inbox (deferred with messaging, D-M1).

### 5.11 Vendor storefront — Frame 11 `/shop/[slug]`

**Exists [REPO]:** authoritative profile lookup, unavailable/empty/error states, server-scoped filters, pagination. Profile holds only name/slug/description/offer acceptance.
**Required (MVP):** add — city, real logo/banner, policies, ratings/reviews/About tabs, follow counts (Follow = bookmark-only). The vendor sees their own storefront exactly as a customer does, plus an "Edit store" entry point to `/vendor/shop`. Draft/archived listings never appear here; neither does any other vendor's private data.
**Acceptance:** a storefront shows only public, real data; an unavailable store shows the unavailable state, not an error page.

---

## §6 — Vendor experience

### 6.1 Vendor onboarding & identity

**Exists [REPO]:** registration creates pending user/vendor/owner membership; admin activation exists.
**Required (MVP):** signup → shop setup (store name + city are required) → **admin activation** (D-V2 recommendation) → dashboard. One storefront per vendor at self-service signup (D-V1); further stores/memberships via admin/invitation only. Role assignment is admin-only — a user cannot self-assign `vendor` or `admin`.
**Acceptance:** a vendor cannot sell before activation; a vendor cannot grant themselves another role; store switching works for users with multiple memberships.

### 6.2 Vendor dashboard — Frame 06 `/vendor`

**Exists [REPO]:** catalog readiness + operational summaries, section-level service errors. Route is `/vendor` (keep it; `/vendor/dashboard` becomes an alias, §11).
**Required (MVP):** keep, and add — **30-day daily sales chart** (from daily aggregates, real data only), month-over-month comparison, dashboard card linking to the assistant (§6.6). No invented figures.
**Acceptance:** every number on the dashboard traces to stored orders/products; an empty store shows empty states, not zeros presented as performance.

### 6.3 Vendor catalog & authoring — Frames 05 + 12

**Exists [REPO]:** paginated catalog table, draft creation, readiness diagnostics, separate detail editor; category, variants/listings, attributes, image upload/primary selection, inventory, lifecycle actions, guarded publication in the detail page.
**Required (MVP):**
- Catalog table: search + status tabs incl. **Archived** (today archived products are excluded from vendor catalog reads with no archive tab/recovery API — add both); richer row data (stock state, price, status, readiness); edit opens the drawer (not a page navigation).
- **Shared 5-step `/vendor/products/new` flow:** 1 Basics → 2 Price & stock → 3 Images → 4 Tags & attributes → 5 Review; autosaved step progress; editing an existing product stays a drawer on `/vendor/catalog`.
- **Tags (MISSING — build):** canonical tag/concept/synonym storage; controlled tag suggestions (≥2 from taxonomy); multilingual normalisation (Urdu/Roman-Urdu variants mapped centrally, never vendor-supplied variants); quality rules (reject duplicates, title-repeats, generic filler words, brands/competitor terms); tag telemetry; rollout = **soft warning for the first 90 days, then hard requirement** (min 3 tags, max 10, 2–25 chars). Reuse the controlled attributes that already exist; tags buy recall, not rank. *Note the tension the review caught: during the 90-day soft period, publication cannot hard-require tags — the publish-time check enforces tags only after the soft period ends.*
- **AI product-copy suggestions (MISSING):** no suggestion workflow exists. The suggestion source must be defined and evaluated (captioning/VLM + taxonomy mapping) before it is built. **Do not describe embedding retrieval as generation.**
- Compare-at price field: wire the existing `compare_at_price_pkr` (schema) into the authoring flow; a strikethrough price with no stored compare-at value is never shown.
- Multilingual product copy: title/description fields for EN + UR (SD/PS where the vendor supplies them).
- Publication validation per D-C2 (120–500-char description, category, ≥1 image, default variant, commercial data, attributes, tag rules after soft period, max 5 images, confirmed inventory requirement).
- Deactivation effects (implement together, §6.4): a deactivated product gets a stable unavailable page (not a 404), retained cart/wishlist lines are blocked, open offers expire immediately with both parties notified, placed orders are preserved.
**Acceptance:** a product can be created through the 5-step flow and published only when every publish-time check passes; an archived product is findable and recoverable from the catalog; a tag that duplicates the title or a taxonomy concept is rejected with a reason.

### 6.4 Vendor orders — Frame 10 `/vendor/orders`

**Exists [REPO]:** confirmation/processing/shipping/completion/cancellation transitions; vendor order reads return full phone + address (see P1-2).
**Required (MVP):** keep transitions (customer-facing statuses per D-P2), and add — **pre-acceptance contact masking (P1-2, server-side)**; tracking/courier fields on ship; **cancellation reasons** (required dropdown); historical timestamps per transition (from `order_events`); separate **COD collection/reconciliation** state (an order marked delivered/completed is not proof of courier remittance or net revenue — label it honestly).
**Acceptance:** a vendor cannot see a buyer's phone/address before accepting the order, in the UI or the payload; every transition is timestamped and reasoned where required.

### 6.5 Vendor offers — `/vendor/offers`

**Exists [REPO]:** connected accept/counter/reject queue.
**Required (MVP):** implement the reconciled offer policy (§8) in full: versioned rules, round counter + limit, append-only history, robust list pagination, expiry handling per P1-3.
**Acceptance:** the queue shows rules version, round, timer and history per offer; pagination is correct across the full list.

### 6.6 Vendor analytics + assistant — M8 + §7

**Exists [REPO]:** owner/manager reporting over 7/30/90 days, separate currency totals, orders, offers, top products; assistant at `/vendor/assistant` — deterministic, tenant-scoped catalog facts with evidence; sales/order intents refused.
**Required (MVP):** keep both. Add to analytics — search-source attribution, view-to-order conversion denominator, daily series, period comparisons. Revenue is reported as **completed + paid orders by placement date, labelled as such** — it is not courier remittance or net revenue.
**Later release (NOT MVP):** the six-tool sales/order/performance assistant with `assistant_events` persistence, on `/vendor/analytics` with a dashboard card. It needs measured data and an evaluation gate first (see §13 Phase 5). **Do not present the current assistant as a sales assistant.**
**Acceptance:** every analytics figure states its period, currency and status definition; the assistant refuses out-of-scope questions instead of estimating numbers.

### 6.7 Vendor settings — M10 `/vendor/settings`

**Exists [REPO]:** profile + offer on/off setting.
**Required (MVP):** keep, and add — delivery policy (fee configuration, D-F1), configurable round/floor rules (§8), notification preferences.
**Not in MVP:** payout account/schedule (no payout workflow exists — G5; define settlement before storing payout details).

### 6.8 Storefront editor — M6 `/vendor/shop` (MISSING dedicated flow — build in MVP)

**Exists [REPO]:** `/vendor/settings` edits a limited profile and links to a storefront preview.
**Required (MVP):** dedicated `/vendor/shop` editor with live branded preview of `/shop/[slug]` (name, slug, city, description, logo, banner, policies). Store Settings keeps its Payouts / Delivery / Offer rules / Notifications / Account tabs.
**Acceptance:** a change in the editor is visible in the live preview before saving; the public storefront updates only on save.

### 6.9 Team & admin

**Exists [REPO]:** owner-controlled invitations, membership roles, store switching, admin users/vendors management. **Keep all of it.**
**Missing (separate capability, after MVP):** category/product/review/promo moderation.
**Acceptance:** an invitation grants exactly the role invited; a staff member sees only their own store's data.

---

## §7 — Notifications (MISSING user workflow — build in MVP)

**Exists [REPO]:** generic outbox infrastructure only.
**Required (MVP):** persisted notifications inbox (per user), unread state, notification preferences (which events, which channel), and a delivery worker for the pack's events (offer created/countered/accepted/rejected/expired, order confirmed/shipped/delivered/cancelled, low stock). The `notifications.type` set is: `offer_created, offer_countered, offer_accepted, offer_rejected, offer_expired, order_confirmed, order_shipped, order_delivered, order_cancelled, low_stock`.
**Acceptance:** every event above creates exactly one inbox row for the right recipient; marking read/unread works; preferences suppress the events the user turned off.

---

## §8 — Controlled offers (reconciled policy)

8.1 **Lifecycle:** create → vendor review → accept / counter / reject; buyer accepts a counter, withdraws, or the offer expires. One row per offer; every transition writes `offer_events` (actor, previous status, new status, amount, timestamp) and a notification (§7).
8.2 **Expiry:** 24h from creation; **each counter resets the clock** (D-O1). Accepted checkout uses the original acceptance + expiry (repo mechanism, D-O5).
8.3 **Rounds:** `round_no` starts at 1, increments on each counter, capped at the decided limit (D-O7 — recommend 3). A buyer counter-again endpoint exists. No further counter is accepted past the limit.
8.4 **Rules (versioned):** per-vendor floor price, auto-accept threshold, review band. Rules are versioned; each offer snapshots `rule_id` + `rule_version` at creation. The buyer never sees the floor. **No default 60% auto-decline in MVP** (D-O8).
8.5 **One open offer:** per buyer + product (D-O3). A second create while one is active returns the existing offer or a 409 — never a second active row.
8.6 **Exclusions:** a vendor cannot offer on their own listing (D-O6, enforced + tested). An offer on an unpublished/unavailable product is refused.
8.7 **Deactivation:** deactivating a product immediately expires its open offers and notifies both parties (§6.3).
8.8 **Acceptance → order:** acceptance is redeemed via the owned accepted-offer ID with expiry, locking and a converted state (D-O5); the order line price is the agreed price; the token/acceptance is single-use.

---

## §9 — Search, multimodal & ML

9.1 **One transcription boundary (P1-1 — fix before any new search work).** The frontend sends typed text + the **reviewed/corrected transcript**; the backend must treat the confirmed text as authoritative. The backend must **not** re-transcribe the recording and append a second transcript — a corrected query must never contain the original error again. Modality provenance (typed vs voice vs image) is retained separately from the query text.
9.2 **Review-before-search contract.** Voice is transcribed and the transcript is shown for correction **before** any search runs. An uncertain transcript is never treated as a confirmed query.
9.3 **Retrieval (target composition).** Lexical (`ts_rank_cd`) + dense-text + visual, fused with RRF (k=60). The ordinary path today reads PostgreSQL lexical ranking; the experimental live FashionCLIP path uses a fused text/image vector. **The pack's full RRF orchestration is a target, not the current deployment** — it is claimed only after search telemetry (§10) and a holdout evaluation exist. Tag field weight: title A, attributes B, description C (tags as a separate `tsvector` field, weight B); synonym expansion at query time; facets only from attributes + canonical tag concepts, never raw free-form tags.
9.4 **Languages.** Voice input: English, Urdu, Sindhi, Pashto. Experimental Pashto is separately gated; **equal language accuracy is not claimed** and production readiness is not established. Verified model state (do not re-benchmark): Canopy-M is the strongest verified Urdu+Sindhi pick (Urdu WER 0.4020, Sindhi 0.2984 on FLEURS test); Pashto Ghag 48.17% WER on FLEURS ps_af; whisper-small fails on Pashto/Urdu/Sindhi. Per-language ASR under one search bar.
9.5 **Embeddings.** Keyed by `(product_id, modality, model, model_version)` with HNSW; re-indexing is driven by `embedding_jobs`. Never expose an embedding.
9.6 **Telemetry (required for §9.3):** every search writes `query_log` + one `search_results` row per returned product; clicks write `search_clicks`. No telemetry, no ranking claim.

---

## §10 — Data model (reconciled deltas)

**Rule:** additive migrations on the canonical 001–007 chain only. No replay, no downgrade, no wholesale replacement. Verify which migrations are applied locally before writing the next one. DDL is tested on a scratch DB before it touches any shared DB.

**Add (MVP):**
| Change | Why |
|---|---|
| `products.slug` — `TEXT UNIQUE`, URL-safe, lowercase | **Confirmed pack defect:** spec adopts `/products/[slug]` but the schema's products table has no slug. Backfill per D-S3. |
| Persisted cart: `carts` + `cart_items` (per user, guest merge on sign-in) | §5.4 |
| `wishlists` (`user_id`, `product_id`, unique pair) | §5.8 |
| `store_follows` (`user_id`, `vendor_id`, unique pair; bookmark-only) | §5.1, §5.11 |
| `offer_rules` (versioned: floor, auto-accept threshold, review band, version, valid-from) + `offers.rule_id`/`rule_version` snapshot + `offers.round_no` + `offer_events` (append-only) | §8 |
| `reviews` (`product_id`, `order_id NOT NULL FK → orders`, `buyer_id`, stars, text ≤2000, status; `UNIQUE(product_id, order_id, buyer_id)`) | §5.9, D-R1 |
| `notifications` (inbox rows + `notification_preferences`) | §7 |
| `tags` / `tag_concepts` / `tag_synonyms` + `product_tags(product_id, tag)` link table | §6.3 |
| `query_log`, `search_results`, `search_clicks` | §9.6 |
| `order_events` history + `shipments` (courier, tracking, delivered_at) where missing | §5.6, §6.4 |
| `product_images` count cap (max 5, enforced in the writer, not just the UI) | D-C2 |
| `notifications.type` — add `message_received` only if/when messaging is approved (D-M1) | §7 |

**Do NOT add in MVP:** `WITHDRAWN` offer status (exists — D-O4); a stored verified-purchase flag (derived — D-R1); an `invoices` table (derived — D-R2); a `bundles` table (separate lines — D-B1); a `sales` table (configured marketing — D-S2); `product_requests` ("Ask AI to find it" — optional, dead-end action without a workflow — G12); `messages`/`conversations` (deferred — D-M1); payout tables (no settlement defined — G5); review photos/reply columns (excluded from MVP — G2/G4).

---

## §11 — Design system, routes, localisation, accessibility

11.1 **Tokens (DECIDED, D-T1 — amended 2026-11-13, Patch R-01):** green `#073A30`, coral `#ED704E`, cream `#F8F5ED`. Primary CTA green. Header dark green on every page. Fonts Playfair Display (headings) + DM Sans (body). Spacing/radius/elevation/motion per design.md §2.
11.2 **Components:** the pack's 22-component system is the target. Customer flows today concentrate in a large `customer-shop.tsx` — extract components when implementing a shared behaviour; **no wholesale rewrite for naming parity.**
11.3 **Routes (canonical targets; add aliases, do not duplicate implementations):**

| Canonical | Today [REPO] | Action |
|---|---|---|
| `/` | `/` | Keep |
| `/search` | `/search` | Keep |
| `/products/[slug]` | `/products/{uuid}`, `/product/{uuid}` | Add slug route (§10); keep UUID URLs as compatibility redirects |
| `/products/[slug]/reviews` | Missing | Add (§5.9) |
| `/shop/[slug]` | `/shop/[slug]` | Keep; add missing profile fields (§5.11) |
| `/cart` | Session draft | Add persisted cart page (§5.4) |
| `/checkout` | `/checkout` | Keep; add server totals (§5.5) |
| `/orders` | `/orders` | Keep; add timeline/invoice/review (§5.6) |
| `/account/offers` | `/offers` | Canonical is `/account/offers`; `/offers` redirects here; add policy (§8) |
| `/account/saved` | Missing | Canonical is `/account/saved`; `/wishlist` redirects here; add (§5.8) |
| `/account/notifications` | Missing | Add inbox + preferences (§7) |
| `/profile` | `/profile` | Keep; add follows/recovery (§5.10) |
| `/vendor/apply` | Missing | Add application flow (Blueprint V01) |
| `/vendor/application-status` | Missing | Add application status (Blueprint V02) |
| `/vendor` | `/vendor` | Keep; `/vendor/dashboard` = alias |
| `/vendor/catalog` | `/vendor/catalog` | Keep; add Archived tab (§6.3) |
| `/vendor/products/new` | Missing | Add 5-step flow (§6.3) |
| `/vendor/products/[id]` | Detail page | Keep as editor for MVP (Patch R-07); drawer editing is Phase 6 polish |
| `/vendor/inventory` | Missing | Add dedicated inventory page (Blueprint V06) |
| `/vendor/orders` | `/vendor/orders` | Keep; add masking/tracking/reasons (§6.4) |
| `/vendor/offers` | `/vendor/offers` | Keep; add policy (§6.5) |
| `/vendor/analytics` | `/vendor/analytics` | Keep; add series/attribution (§6.6) |
| `/vendor/assistant` | `/vendor/assistant` | Keep (do not fold into analytics) |
| `/vendor/shop` | Missing | Add editor + live preview (§6.8) |
| `/vendor/settings` | `/vendor/settings` | Keep; add delivery/rules/notifications (§6.7) |
| `/vendor/messages` | Missing | **Do not add** until D-M1 approves messaging |

11.4 **Localisation (D-L1):** EN/Urdu UI toggle, translation dictionaries, persisted locale, application-wide RTL. Root HTML `lang` must follow the active locale (today it is fixed `lang="en"`). Voice-language selection is not UI localisation.
11.5 **Responsive & accessibility:** labels, visible focus, responsive rules, variant button states and loading/error states exist — keep them. **Browser acceptance is required per page:** mobile bottom navigation, every dialog's keyboard/focus behaviour, contrast, and visual fidelity are **not** passed from stylesheet evidence alone. Do not label them passed without a browser check.
11.6 **Failure states:** lists distinguish unavailable/empty/loading. Fix the known gaps: checkout must not suppress a profile-load failure, and orders must not show an error plus an empty business state at the same time. Field-specific validation everywhere (§4.4).

---

## §12 — Out of scope / deferred (do not build, do not advertise)

| Item | Status |
|---|---|
| Customer ↔ vendor messaging (order/offer-linked threads, inbox, moderation) | **DEFERRED** — pending D-M1 approval. No "Message store" button anywhere. |
| Returns workflow + refunds | **DEFERRED** — pending D-R3. No "7-day easy return" copy anywhere until then. |
| Payouts / vendor settlement | **DEFERRED** — define settlement before storing payout details. |
| External payments / BNPL ("Baadmay" instalments) | **DEFERRED** — no integration exists. No instalment line on cards until then. |
| Review photos, vendor reply to reviews | **DEFERRED** — excluded from MVP (G2/G4). |
| Sales-assistant tools (six-tool sales/order assistant) | **LATER RELEASE** — needs data + evaluation gate (§13 Phase 5). |
| AI description/tag generation | **DEFERRED** — define and evaluate the source first (§6.3). |
| Category/product/review/promo moderation (admin) | **SEPARATE CAPABILITY** — after MVP. |
| "Ask AI to find it" product requests | **DEFERRED** — optional, no dead-end action. |

---

## §13 — Implementation sequence (phases)

**Phase 0 — Reconcile (this document).** Exit: team answers the OPEN decisions in §3.2 (or explicitly defers them with a default recorded here). No code is written against an OPEN decision until it is answered.

**Phase 1 — Correct existing behaviour (P1s + regressions first).** Exit: all five fixes below are merged with regression tests; no new feature work starts before this phase exits.
- **P1-1 Voice:** confirmed text is authoritative; one transcription boundary; modality provenance kept separately. Regression: deliberately different raw vs corrected transcripts — the corrected query must contain no trace of the raw error.
- **P1-2 Masking:** buyer phone/address masked in the server response before order acceptance; UI reflects it. Regression: vendor read of an unaccepted order returns no full contact in the payload.
- **P1-3 Offer expiry authorisation:** authorise the vendor before maintenance, or include the membership predicate in the expiry write. Regression: a denied call changes no rows.
- **P1-4 Own-listing offers:** a dual-role account cannot offer on its own listing (LIKELY gap — the regression decides whether it is real). Regression: dual-role offer attempt is refused.
- **P1-5 Pashto contract:** decide the supported/gated backend behaviour for Pashto transcription, then align `VoiceTranscriptTests` (today the test expects HTTP 400 for `ps` while the controller accepts it and returns OK from the stub). No code is changed to make a test pass without the decision.

**Phase 2 — One commerce journey, end to end.** Persisted multi-line cart with vendor grouping → server-derived delivery/promo totals → versioned offer rules/history + agreed expiry → order tracking, receipt/invoice action, COD collection semantics. Verify together: real stock, concurrent checkout, retries, cancellation, negotiated checkout. Exit: a complete purchase and a complete negotiated purchase both work end to end with no silent failure.

**Phase 3 — Vendor authoring & identity.** Shared 5-step editor on existing endpoints; archive access/recovery; tag concepts/suggestions; compare-at wiring; storefront city/branding/policies + preview. Preserve permission/readiness checks. Exit: a vendor can create, publish, pause, archive and recover a product, and edit their storefront with preview.

**Phase 4 — Trust & engagement.** Delivered-purchase reviews + honest aggregates, wishlist, store follows, persisted notifications inbox. Photos/replies/messaging stay behind their agreed scope. Exit: a delivered order can be reviewed; the review appears with a correct aggregate; follows and notifications work.

**Phase 5 — Intelligence with measured data.** Search telemetry (§9.6) → agreed retrieval composition (§9.3) → holdout evaluation → only then commerce-backed assistant tools with explicit period/currency/status definitions. Add an LLM only if an evaluated requirement warrants it. Exit: ranking composition is measured, not asserted.

**Phase 6 — Design parity.** Exact shared tokens (D-T1), EN/Urdu localisation + RTL (D-L1), route aliases (§11.3), responsive/accessibility browser acceptance on every customer/vendor/admin page. Exit: every page passes its browser acceptance check; no page is labelled passed from stylesheet evidence alone.

---

## §14 — Definition of done (whole product)

- Every §5–§7 surface exists in its required state, with its acceptance criteria met.
- All five Phase 1 regressions pass; no P1 is open.
- All OPEN decisions in §3.2 are answered and recorded (or explicitly deferred with the stated default).
- No DEFERRED item from §12 is built or advertised.
- No synthetic statistic is presented as real; no AI capability is claimed beyond what is implemented and measured.
- Migrations are additive on the 001–007 chain, tested on scratch first.
- Frontend route tests + TypeScript checks pass; targeted backend tests pass (the Pashto test/contract mismatch from Phase 1 is resolved, not skipped).
- Every page has a browser acceptance check (Phase 6); none is marked passed from code evidence alone.

---

## Appendix A — Open decisions for the team (copy into the team chat)

1. **Vendor activation** — keep admin activation, or auto-activate after shop setup? (Recommended: keep admin. — D-V2)
2. **Offer rounds** — 2 or 3? (Recommended: 3. — D-O7)
3. **Auto-decline default** — 60% or none? (Recommended: none in MVP. — D-O8)
4. **One-store signup limit** — one storefront at self-service signup? (Recommended: yes. — D-V1)
5. **Delivery fee + free-delivery threshold** — threshold Rs. 2,500 adopted; what fee? (Recommended: fee as per-order config, default 0. — D-F1)
6. **Messaging** — approve order/offer-linked threads for MVP, or defer? (Recommended: defer. — D-M1)
7. **Returns** — build a returns workflow, or remove the "7-day easy return" promise? (Recommended: remove the promise. — D-R3)
8. **Localisation** — EN-first with Urdu toggle at launch, or full EN/Urdu day one? (Recommended: EN launch with the toggle shipped. — D-L1)
9. **Product slug backfill** — generate from title with collision suffixes? (Recommended: yes, keep UUID URLs as redirects. — D-S3)

## Appendix B — Source map

- Design frames 00–10 → design.md §5; new frames 11–14 → product-spec §2.
- Offer policy → schema §4.2 + product-spec §4.2, reconciled in §8 above.
- Schema gaps G1–G14 → product-spec §10, reclassified by the repo review §5: G1 defer (D-M1); G2/G4 excluded from MVP; G3 build (§5.8/§5.11); G5 defer; G6 configured marketing (D-S2); G7 separate lines (D-B1); G8 defer (D-R3); G9 derived invoice (D-R2); G10 derived eligibility (D-R1); G11 build (masked by default, P1-2); G12 defer; G13 partially covered (transition allowlist + audit exist; archive recovery + publication audit path are the gaps); G14 withdrawal exists (D-O4), rules/rounds/history are the gaps.
- Vendor tags policy → tags research report 2026-11-12 (min 3 soft 90 days then hard, max 10, ≥2 taxonomy).
- The Interaction Guide (`Sahulat_AI_Customer_Vendor_User_Journey_Use_Cases_Interaction_Guide.md`) remains a **QA companion, not a source of truth**: its conflicts table is missing L1/L2 (L2 = rounds, still OPEN per D-O7) and its gap register reuses G-numbers with different meanings — do not build from its G-numbers.
