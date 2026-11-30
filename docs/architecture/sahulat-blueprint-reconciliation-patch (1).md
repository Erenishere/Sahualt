# Sahulat — Frontend Blueprint Reconciliation Patch v1.0

**Date:** 2026-11-13
**Status:** FINAL — apply this patch on top of the Frontend Development Blueprint before any frontend build starts.
**Purpose:** reconcile the Blueprint (written from the FYP proposal + `design.md`) with the Final Requirements v1.0 and with the working repository (per the repo gap review 2026-11-13). The Blueprint is a good plan; it was written without the repo. This patch corrects what it gets wrong about the repo, adds the pages it omits, and locks the routes and tokens so Codex/the frontend team build each page exactly once.

**Sources:** (A) Frontend Development Blueprint (3 roles, C01–C07 / V01–V11 / A01–A06); (B) Final Requirements v1.0 (`sahulat-final-requirements.md`); (C) repo gap review 2026-11-13; (D) `sahulat-design.md`; (E) `sahulat-product-spec.md`; (F) `sahulat-schema.md`.

**Precedence:** this patch > Final Requirements (B) > Blueprint (A) > design.md (D) > product-spec (E) > schema (F), for *what to build*. For *what exists today*, the repository (C) wins over all documents.

**How to use it:** read the Blueprint, then apply §1–§9 below in order. A page is not complete simply because its UI is built — it is complete when its user stories, API integration, role authorisation, responsive behaviour, and loading/error/empty states are verified (Blueprint §12 rule, kept).

---

## §1 — Amendments to the Final Requirements (B)

These amendments are made by this patch. Apply them to (B) when the patch is accepted.

### A-1 — Design tokens: adopt the repository's live values (amends B §3.1 D-T1 and B §11.1)

The Blueprint lists the tokens from the existing login reference: Forest Green `#073A30`, Coral Orange `#ED704E`, Warm Ivory `#F8F5ED` — and the repo's `design-system.css` carries the same values. The pack (D) lists `#0B3527` / `#E85A32` / `#FAF6F0`. The two sets are visually near-identical, but there must be exactly one.

**DECIDED (R-01): the single token set is the repository's live values:**

| Token | Colour | Purpose |
|---|---|---|
| Forest Green | `#073A30` | Primary brand **and primary CTA** |
| Coral Orange | `#ED704E` | Accent and secondary highlights |
| Warm Ivory | `#F8F5ED` | Main background |
| White | `#FFFFFF` | Cards and surfaces |

**Consequences:**
- B D-T1 is amended: pack tokens `#0B3527` / `#E85A32` / `#FAF6F0` are **superseded**. The primary CTA is **green**, not orange — the live product uses green CTAs and the Blueprint's token table says the same. (D)'s "orange primary CTA" is superseded.
- Fonts stay: Playfair Display (headings) + DM Sans (body). Dark-green header on every page; a white header is a bug.
- No other token exists. Do not substitute teal, purple, or gradient-based SaaS styling.
- Blueprint §2.1's hedge ("should be checked against the source CSS") is resolved: the values above **are** the source-CSS values.

### A-2 — Route table amendments (amends B §11.3)

The reconciled canonical routes are in §4 of this patch. In (B)'s route table, change:
- `/offers` → **`/account/offers`** (canonical; `/offers` redirects to it).
- `/wishlist` → **`/account/saved`** (canonical; `/wishlist` redirects to it).
- Add: `/cart`, `/account/notifications`, `/vendor/apply`, `/vendor/application-status`, `/vendor/inventory`.
- `/vendor/products/[id]` — editor is the repo's detail page for MVP (see R-07, §4).

---

## §2 — Blueprint corrections (what the Blueprint gets wrong — do this instead)

### C-1 — Checkout and Orders are NOT conditional (Blueprint §C07)

The Blueprint marks C07 (Checkout `/checkout`, Orders `/orders`, `/orders/[id]`) CONDITIONAL — "implement only after order, stock reservation, payment, and fulfillment contracts are confirmed."

**That is wrong for this repo.** Both already exist and work [REPO]: three gated checkout steps (Address → Payment → Review), saved address selection, COD, server price/stock checks, idempotency, order snapshots, stock reservations; orders with detail, cancellation, receipt-like totals, and a current-stage timeline.

**Do instead:** treat C07 as **P0 core**, per (B) §5.5/§5.6. Extend what exists: server-derived delivery fee + free-delivery threshold (B D-F1), server-computed promo totals, per-vendor order creation from a grouped cart, historical event timeline, courier/tracking display, Buy Again, review submission entry point, printable/downloadable invoice. The "conditional" label is removed entirely. The Blueprint's FYP-scope framing ("do not introduce features outside the FYP") does not make existing, working commerce conditional.

### C-2 — Offer policy: adopt (B) §8 wholesale (Blueprint §C03/C04/V07)

The Blueprint defines the offer workflow correctly in shape (manual submit, vendor accept/reject/counter, customer response, expiry, backend-controlled transitions) but leaves the policy unspecified ("expiry, when applicable", no rounds, no rules, no history).

**Do instead:** implement (B) §8 exactly:
- Expiry **24 hours**; each counter resets the clock.
- Round counter with the decided limit (B D-O7 — recommend 3; team confirms). Buyer counter-again endpoint exists.
- **Versioned** vendor rules (floor, auto-accept threshold, review band); each offer snapshots `rule_id` + `rule_version`. Buyer never sees the floor. **No default 60% auto-decline in MVP** (B D-O8).
- Append-only `offer_events` history, shown on the offer detail.
- One open offer per **buyer + product** (not per listing).
- A vendor cannot offer on their own listing — the offer button is hidden/disabled on own listings in the UI, and the server enforces it (P1-4).
- Deactivating a product immediately expires its open offers and notifies both parties.
- Acceptance redeems via the owned accepted-offer ID (repo mechanism); **no separate checkout token**.

### C-3 — Assistant examples exceed the current scope (Blueprint §V10)

Blueprint V10's example questions include "What were my sales this month?" — a sales question. The current assistant **intentionally refuses sales/order intents** (catalog/stock/publication facts only, B D-A1).

**Do instead:** V10's shipped scope is catalog/stock/publication questions only, with refusals for everything else. The six-tool sales/order/performance assistant is a **later release** with a data/evaluation gate (B §6.6). Do not present the current assistant as a sales assistant, and do not add sales example questions to the UI until the extension lands.

### C-4 — The Blueprint's "FYP scope" framing, clarified

The Blueprint says its scope boundaries keep frontend work inside the FYP. That is fine for the FYP deliverable — but it must not be read as "the real product is out of scope." (B) §1: Sahulat is a real product; the FYP is one scope of it. Nothing in this patch contradicts the real-product direction, and no DEFERRED item from (B) §12 is built under the cover of the Blueprint.

---

## §3 — Additions to the Blueprint (pages it omits — build these)

The Blueprint has no cart page, no reviews, and no customer-facing storefront. Without them the commerce journey is incomplete. These four additions are **P0/P1 MVP scope**, specified here in the Blueprint's own format (route, structure, user stories, acceptance criteria).

### ADD-1 — Cart (NEW PAGE, P0)

**Route:** `/cart` (canonical; no alias)

**Purpose:** persisted multi-line cart with vendor grouping — the missing step between product detail and checkout.

**Page structure:**
1. Customer navbar.
2. Cart grouped by vendor (one group per vendor, vendor name + store link per group).
3. Per line: thumbnail, title, variant (size/colour), unit price, quantity stepper, line total, remove, move-to-wishlist.
4. Blocked-line state for a deactivated product (visible, not purchasable, with a reason — never silently removed).
5. Per-vendor subtotal; delivery fee per vendor (server-derived); promo code input + server-computed discount; grand total (server-computed, never hardcoded).
6. Checkout action per vendor group (creates separate per-vendor orders — the API requires one vendor/currency per order) or a single checkout that fans out into per-vendor orders with per-order outcomes shown.
7. Empty state ("Your cart is empty" + browse action). Guest-cart merge on sign-in.

**User stories:**
- **US-ADD1-01 — View cart.** As a customer, I want to see everything I added, grouped by vendor, so that I know what I am buying from whom. *Acceptance: lines persist across sign-out/sign-in; a guest cart merges on sign-in; quantities and stock are re-validated on view.*
- **US-ADD1-02 — Check out a multi-vendor cart.** As a customer, I want to check out items from two vendors in one flow. *Acceptance: two vendors' items produce two orders; a failed per-vendor order is reported, not lost; retrying creates no duplicate order.*
- **US-ADD1-03 — Apply a promo code.** As a customer, I want a promo code to change my total. *Acceptance: the discount is computed by the server; an invalid code shows a field error; the total shown equals the server total.*
- **US-ADD1-04 — Blocked lines.** As a customer, I want to know if something in my cart can no longer be bought. *Acceptance: a paused/archived product's line is blocked with a reason and cannot proceed to checkout.*

### ADD-2 — Reviews (NEW PAGE + PDP TAB, P1)

**Routes:** `/products/[slug]/reviews` (list page) + Reviews tab on `/products/[slug]`

**Purpose:** delivered-purchase-only reviews with honest aggregates.

**Page structure:** product summary header (title, stars, average + count computed live); star filter (5→1) and sort; review rows (reviewer display name, stars, date, text ≤ 2,000 chars, "Verified purchase" badge); "Write a review" entry point.

**User stories:**
- **US-ADD2-01 — Read reviews.** As a customer, I want to read real reviews before buying. *Acceptance: average + count come from visible reviews only; no review shows a rating or badge without a stored source.*
- **US-ADD2-02 — Write a review.** As a buyer of a delivered order, I want to leave one review. *Acceptance: the entry point is enabled only for the signed-in buyer of a delivered order of this product, and otherwise explains why it is disabled; one review per buyer per product per order; a review without a delivered `order_id` is refused.*
- **Explicitly NOT in MVP:** review photos, vendor reply, review headline, buyer edit/delete. Admin-only hide for 4 defined reasons (spam, abuse, off-topic, fake purchase claim).

### ADD-3 — Vendor storefront, customer-facing (NEW PAGE, P0)

**Route:** `/shop/[slug]` (exists in the repo; extend it — do not create a second storefront page)

**Purpose:** the public face of a vendor's store.

**Page structure:** banner + logo (real images), store name, city, rating + review count (real only), Follow button (bookmark-only), policies, About tab, Reviews tab, product grid with server-scoped filters + pagination, unavailable/empty/error states.

**User stories:**
- **US-ADD3-01 — Visit a store.** As a customer, I want to see everything a store sells. *Acceptance: only public, real data is shown; draft/archived listings never appear; an unavailable store shows the unavailable state, not an error page.*
- **US-ADD3-02 — Follow a store.** As a customer, I want to follow a store so I can find it again. *Acceptance: Follow is bookmark-only (no feed, no notifications from follows in MVP); the followed-store list appears in `/account`.*
- **US-ADD3-03 — Vendor preview.** As a vendor, I want to see my storefront exactly as a customer does, plus an "Edit store" entry point to `/vendor/shop`. *Acceptance: private data (drafts, orders, revenue, offer rules) never appears on the public view.*

### ADD-4 — Notifications inbox (NEW PAGE, P1)

**Route:** `/account/notifications`

**Purpose:** the persisted inbox for the pack's events (the Blueprint has only toasts; toasts are not an inbox).

**Page structure:** inbox list (unread first), mark read/unread, notification preferences (per event type), empty state.

**Events (exactly these):** `offer_created, offer_countered, offer_accepted, offer_rejected, offer_expired, order_confirmed, order_shipped, order_delivered, order_cancelled, low_stock`.
**Acceptance:** every event above creates exactly one inbox row for the right recipient; preferences suppress the events the user turned off; marking read/unread persists.

---

## §4 — Route reconciliation map (FINAL)

Rules: keep what the repo already has; add aliases/redirects, never duplicate pages; verify admin routes against the live route tree before building (the repo has admin UI + APIs — if its routes differ from this table, the repo's routes win and this table is corrected, not the code).

| Canonical route | Blueprint route | Repo today | Action |
|---|---|---|---|
| `/` | `/` | `/` | Keep |
| `/search` | `/search` | `/search` | Keep |
| `/products/[slug]` | `/products/[id]` | `/products/{uuid}`, `/product/{uuid}` | Canonical is `[slug]` once `products.slug` exists (B §10); UUID URLs keep working as compatibility redirects. Blueprint's `[id]` is the interim form, not a second page. |
| `/products/[slug]/reviews` | — (missing) | Missing | **Add** (ADD-2) |
| `/shop/[slug]` | — (missing) | `/shop/[slug]` | **Extend** (ADD-3); do not create a second storefront |
| `/cart` | — (missing) | Session draft only | **Add** (ADD-1) |
| `/checkout` | `/checkout` (conditional) | `/checkout` | Keep; **NOT conditional** (C-1) |
| `/orders` | `/orders` (conditional) | `/orders` | Keep; **NOT conditional** (C-1) |
| `/orders/[id]` | `/orders/[id]` (conditional) | `/orders/[id]` | Keep; **NOT conditional** (C-1) |
| `/account/offers` | `/account/offers` | — | **Canonical.** `/offers` redirects here (alias, not a page). |
| `/account/saved` | `/account/saved` (conditional) | Missing | **Canonical; build in MVP** (wishlist, B §5.8). `/wishlist` redirects here. Not conditional. |
| `/account/notifications` | — (missing) | Missing | **Add** (ADD-4) |
| `/account` | `/account` | `/account` | Keep; add followed-store list, wishlist + notifications links, password recovery |
| `/login`, `/signup` | `/login`, `/signup` | `/login`, `/signup` | Keep |
| `/vendor/apply` | `/vendor/apply` | Missing (dev-only registration) | **Adopt Blueprint V01 — add** |
| `/vendor/application-status` | `/vendor/application-status` | Missing | **Adopt Blueprint V02 — add** |
| `/vendor` | `/vendor` | `/vendor` | Keep; `/vendor/dashboard` redirects here (alias) |
| `/vendor/catalog` | `/vendor/listings` | `/vendor/catalog` | **Keep repo route.** Blueprint's `/vendor/listings` redirects to `/vendor/catalog` — do not build a second catalogue page. |
| `/vendor/products/new` | `/vendor/listings/new` | Missing | **Canonical is `/vendor/products/new`** (5-step flow, B §6.3). Blueprint's `/vendor/listings/new` redirects here. |
| `/vendor/[vendorId]/products/[productId]` | `/vendor/listings/[id]/edit` | Detail page (exists) | **Keep the repo's detail page as the editor for MVP** (R-07). Do not build a second edit page; the edit drawer is a Phase 6 polish item. |
| `/vendor/inventory` | `/vendor/inventory` | Missing (inventory lives in the detail page) | **Adopt Blueprint V06 — add** as a dedicated page |
| `/vendor/offers` | `/vendor/offers` | `/vendor/offers` | Keep; implement (B) §8 (C-2) |
| `/vendor/orders` | `/vendor/orders` | `/vendor/orders` | Keep; add masking/tracking/reasons (B §6.4) |
| `/vendor/analytics` | `/vendor/analytics` | `/vendor/analytics` | Keep; add series/attribution (B §6.6) |
| `/vendor/assistant` | `/vendor/assistant` | `/vendor/assistant` | Keep; do **not** fold into analytics; scope per C-3 |
| `/vendor/shop` | — (missing) | Missing | **Add** editor + live preview (B §6.8) |
| `/vendor/settings` | `/vendor/settings` | `/vendor/settings` | Keep; add delivery/rules/notifications (B §6.7) |
| `/vendor/messages` | — | Missing | **Do not build** (B D-M1, messaging deferred) |
| `/admin` | `/admin` | Admin UI exists | Adopt; verify route against the live tree first |
| `/admin/vendor-applications` | `/admin/vendor-applications` | Admin UI exists | Adopt; verify route against the live tree first |
| `/admin/vendors` | `/admin/vendors` | Admin UI exists | Adopt; verify route against the live tree first |
| `/admin/users` | `/admin/users` | Admin UI exists | Adopt; verify route against the live tree first |
| `/admin/catalog` | `/admin/catalog` (conditional) | Missing | **Conditional — do not build** until scope + API are approved |
| `/admin/activity` | `/admin/activity` (conditional) | Missing | **Conditional — do not build** until scope + API are approved |

---

## §5 — Frontend implications of the five P1 fixes (B §13 Phase 1)

These are backend fixes with frontend consequences. The frontend must implement its side in Phase 1; it must not work around them.

- **P1-1 Voice — confirmed text is authoritative.** The Search Composer sends **one query text**: the reviewed/corrected transcript combined with any typed text. The recording is **not** a second query source — if the backend needs the audio for audit, it travels in a separate provenance field, never into the query. The UI shows which inputs were used (text / voice / image). A failed search shows an error and a retry — never fixture results. (Blueprint US-C01-04/US-C01-05 already require review-before-submit; this patch adds the one-query-text rule.)
- **P1-2 Masking — server-side.** Vendor order views render exactly what the API returns: masked phone, no delivery address, until the order is accepted. The frontend must not fetch full contact through any other endpoint, and must refresh from the API after acceptance (that is when full values appear). A CSS-only mask is forbidden — it leaks the payload.
- **P1-3 Offer expiry authorisation.** Backend-owned. No frontend change — except the vendor offers list must refresh from the API after any action (never trust a locally cached expiry).
- **P1-4 Own-listing offers.** Hide/disable "Make an Offer" on the vendor's own listings when the viewer is that vendor. This is a client-side guard only; the server enforces it.
- **P1-5 Pashto test/contract.** Backend-owned (decide the supported/gated behaviour, then align the test). No frontend change.

---

## §6 — What to adopt from the Blueprint unchanged

- **Shared components (§2.2, 1–25).** Build these before duplicating page-level UI. Note: component 5 (Search Composer) must implement the P1-1 one-query-text rule (§5); component 14/15 (Offer Card / Offer Status Badge) must show round number, live 24h timer, and history link per (B) §8.
- **UI states table (§8).** Every data-driven page handles initial loading / empty / API error / unauthorized / forbidden / not found / validation error / submission pending / submission success / stale data / offline. Never treat a failed API response as an empty successful response.
- **Honesty rules (§1 Product Rules).** No fake sales, ratings, inventory, approval states, or AI accuracy claims; search results originate from the actual catalogue; availability distinguishes unknown stock from zero stock; frontend route protection does not replace backend authorisation; checkout/payment is not represented as operational without an approved backend contract.
- **Vendor application flow (V01/V02) + admin approve/reject (A02).** Adopted as specified — consistent with (B) D-V2 (admin activation). New work, not existing.
- **Inventory page (V06) + unknown-vs-zero stock rule.** Adopted. Note: the schema's `stock_qty` is `NOT NULL DEFAULT 0` — "unknown" is represented by the `available` flag / a null stock state in the API contract, never by displaying 0 as unknown. The backend contract must define the representation before the page is built.
- **Admin structure (A01–A06)** with A05/A06 conditional. Adopted.
- **Phasing approach + handoff instructions (§9, §12).** Adopted, with the phase mapping in §7 below replacing the Blueprint's phase order.
- **"Do not redesign" direction.** Editorial serif headings, product photography, warm marketplace identity, green-led branding, separate role shells, light theme only in V1. The token values are §1 A-1 above.

---

## §7 — Corrected build order (replaces Blueprint §9)

Map: Blueprint Phase 1 (Foundation) ≈ (B) Phase 0 + Phase 1; Blueprint Phase 2 (Customer) ≈ (B) Phase 2 + Phase 4 (trust); Blueprint Phase 3 (Vendor) ≈ (B) Phase 3; Blueprint Phase 4 (Admin) ≈ (B) Phase 4 (admin part); Blueprint Phase 5 (Integration/QA) ≈ (B) Phase 6. The differences are: the P1 fixes run first and in parallel with foundation; the cart is built before checkout; reviews/storefront/notifications are in the customer phase, not omitted.

1. **Foundation + P1 fixes (parallel).** Route audit against the §4 map; component audit; auth/session integration; role-based routing; tokens per A-1; customer/vendor/admin shells; shared form + feedback components. Backend: the five P1 fixes with regressions (B §13 Phase 1). **Exit:** foundation stable; all five P1 regressions pass.
2. **Customer.** Homepage → search → product detail → **cart (ADD-1)** → checkout → orders → offers → account (incl. saved + notifications) → **reviews (ADD-2)** → **storefront (ADD-3)**. **Exit:** complete customer discovery → purchase → negotiate → review journey, end to end.
3. **Vendor.** Application + status → dashboard → catalogue → products/new (5-step) → inventory → offers → orders → assistant → analytics → settings → shop editor. **Exit:** complete vendor operations journey.
4. **Admin.** Dashboard → vendor applications → vendor/user management. **Exit:** platform governance experience (moderation + activity stay conditional).
5. **Integration + QA.** Connect all approved APIs; verify role permissions; test customer/vendor/admin flows; validate responsive layouts; test error and empty states; verify product/listing/offer identity; browser-based end-to-end tests; compare screenshots with the approved MVP. **Exit:** integrated frontend ready for stakeholder review.

**Do not** give the frontend developer all pages to build independently at once (Blueprint recommendation, kept) — build one representative screen at a time, compare against the approved visual reference, obtain review, then expand the pattern.

---

## §8 — Acceptance-checklist deltas (add to Blueprint §10)

Add these to the Blueprint's frontend acceptance checklist; everything in §10 stays.

**Customer (add):**
- Cart persists across sessions; multi-vendor cart checks out as separate per-vendor orders; promo code changes the server total; blocked lines cannot proceed.
- Reviews exist only for delivered purchases; aggregates are real; "Write a review" is correctly gated.
- Storefront shows only public, real data; unavailable store shows the unavailable state.
- Notifications inbox receives the ten event types; preferences suppress turned-off events.
- Voice search: the submitted query is the reviewed transcript — a corrected transcript contains no trace of the raw error.
- Checkout and Orders are implemented (not conditional) and match (B) §5.5/§5.6.

**Vendor (add):**
- Vendor application + status flow works end to end; pending vendors cannot access protected operations.
- Inventory page distinguishes unknown stock from zero stock.
- Vendor order views show masked contact before acceptance (checked in the payload, not just the UI).
- "Make an Offer" is hidden/disabled on the vendor's own listings.
- Offers show round number, live 24h timer, and full history.

**Design and quality (add):**
- Exactly one token set is used everywhere: `#073A30` / `#ED704E` / `#F8F5ED` / `#FFFFFF` (A-1). Primary CTA is green.
- No page exists at a route that §4 says redirects or does not exist (no `/vendor/listings`, no `/vendor/messages`, no duplicate catalogue/edit pages).
- Every page passes a browser acceptance check; none is marked passed from stylesheet evidence alone.

---

## §9 — Decision log (decisions this patch makes)

| ID | Decision | Amends |
|---|---|---|
| R-01 | Tokens = repo live values `#073A30` / `#ED704E` / `#F8F5ED` / white; primary CTA green | (B) D-T1 + §11.1; (D) tokens; Blueprint §2.1 (resolves its hedge) |
| R-02 | Checkout + Orders are P0 core, not conditional | Blueprint §C07 |
| R-03 | Cart, Reviews, Storefront, Notifications inbox added to Blueprint scope | Blueprint §3–§6 (omissions) |
| R-04 | Route canonicalisation per §4 (incl. `/account/offers`, `/account/saved`, `/vendor/catalog`, `/vendor/products/new`) | (B) §11.3; Blueprint §6 |
| R-05 | Offer policy = (B) §8 wholesale | Blueprint §C03/C04/V07 |
| R-06 | Assistant scope = current catalog-only; sales questions deferred | Blueprint §V10 |
| R-07 | Editor = repo detail page for MVP; edit drawer = Phase 6 polish | (B) §6.3/§11.3; Blueprint §V05 |
| R-08 | Vendor application flow (V01/V02 + admin approve/reject) adopted | — (new, consistent with B D-V2) |
| R-09 | Inventory page (V06) + unknown-vs-zero stock rule adopted | — (new) |

**Remaining open items (not decided by this patch):** the nine OPEN decisions in (B) §3.2 (vendor activation D-V2, rounds D-O7, auto-decline D-O8, one-store signup D-V1, delivery fee D-F1, messaging D-M1, returns D-R3, localisation D-L1, slug backfill D-S3). This patch adopts the Blueprint's application flow and admin activation direction, which is consistent with the D-V2 recommendation (keep admin activation) but does not close D-V2 — the team still confirms it. The "unknown stock" API representation (§6) needs a backend contract before V06 is built.

---

## Appendix — Reconciled route inventory (FINAL)

**Customer (P0 unless noted):** `/` · `/search` · `/products/[slug]` (UUID URLs redirect) · `/products/[slug]/reviews` (P1) · `/shop/[slug]` · `/cart` · `/checkout` · `/orders` · `/orders/[id]` · `/account/offers` · `/account/saved` (P1) · `/account/notifications` (P1) · `/account` · `/login` · `/signup`
**Vendor (P0 unless noted):** `/vendor/apply` · `/vendor/application-status` · `/vendor` (`/vendor/dashboard` redirects here) · `/vendor/catalog` · `/vendor/products/new` · `/vendor/[vendorId]/products/[productId]` (editor) · `/vendor/inventory` · `/vendor/offers` · `/vendor/orders` (P1) · `/vendor/analytics` (P1) · `/vendor/assistant` · `/vendor/shop` · `/vendor/settings` (P1)
**Super Admin (P0 unless noted):** `/admin` · `/admin/vendor-applications` · `/admin/vendors` · `/admin/users` · `/admin/catalog` (conditional — do not build) · `/admin/activity` (conditional — do not build)
**Redirects (not pages):** `/offers` → `/account/offers` · `/wishlist` → `/account/saved` · `/vendor/listings` → `/vendor/catalog` · `/vendor/listings/new` → `/vendor/products/new` · `/vendor/dashboard` → `/vendor` · `/product/{uuid}` → `/products/[slug]` · `/products/{uuid}` → `/products/[slug]`
**Never build:** `/vendor/messages` · `/admin/catalog` · `/admin/activity` (until approved).
