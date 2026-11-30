# Sahulat — Single Source of Truth v1.0

**Date:** 2026-11-21
**Status:** FINAL — the single source of truth for the Sahulat project. Every other Sahulat document is now reference-only. Where any other document conflicts with this one, **this document wins**.
**Product:** Sahulat — a Pakistani multi-vendor marketplace (fashion: kurtas, lawn, home goods, plants, ceramics) with one unified search bar (text + voice in English/Urdu/Sindhi/Pashto + image), controlled offers, and a read-only vendor analytics assistant. Currency PKR.

## Precedence

- **For WHAT TO BUILD:** this document > Final Requirements v1.0 (2026-11-13) > Blueprint Reconciliation Patch v1.0 (2026-11-13) > FYP proposal (`Sahulat_AI_FYP_Proposal_latest__1.pdf`, Aug 2026) > `sahulat-design.md` > `sahulat-product-spec.md` > `sahulat-schema.md` > phase reports > architecture docs. The Patch's R-01–R-09 are folded into this document (see §3); they are not separate amendments any more.
- **For WHAT EXISTS TODAY:** the working repository wins over all documents (deployment state per the phase reports, §13).
- **Conflicts:** never silently resolved. Every conflict found across the sources is recorded in §15 with both sides and the resolution.
- **OPEN decisions** (§3.2) stay open with their recommendations. **DEFERRED items** (§12) stay deferred. Nothing in this document invents a fact, number, date or claim that no source supports; where a source is vague, this document says so.

## What this document replaces

This document replaces, as authority, all of the following (they remain reference-only; do not build from them where they conflict with this document):

- `sahulat-final-requirements.md` (Final Requirements v1.0, 2026-11-13) and `sahulat-blueprint-reconciliation-patch.md` (Patch v1.0, 2026-11-13) — both folded in here in full.
- `Sahulat_AI_FYP_Proposal_Final_2026_27.pdf` — superseded July 2026 draft (see §15.1). The proposal source is `Sahulat_AI_FYP_Proposal_latest__1.pdf` (Aug 2026), but Final Requirements wins wherever the proposal conflicts with it; its auth (§4.13/§7) and vendor-assistant (§4.9/§8.5/§10.1/§15) sections must be rewritten (see §15.1).
- `sahulat-design.md`, `sahulat-product-spec.md`, `sahulat-schema.md`, `sahulat-frontend-blueprint.md` — the original pack. Superseded on: tokens, stack versions, auth, lifecycle, offer policy, payments, messaging, returns, payouts, BNPL, assistant scope (see §15.2–15.4).
- `sahulat-codex-prompt.md` — working prompt, already largely reconciled; its live deltas are logged in §15.5.
- `sahulat-stitch-prompts.md` — design prompts; superseded where they conflict (Easy Returns strip, orange CTA, catalog tabs without Paused — see §15.6).
- `Sahulat_SDD_v1.0.docx` — **do not build from §§2–7 as written.** Its reconciliation note admits 7 deltas from Final Requirements, but the body still implements the superseded schema (Identity + JWT, PostgreSQL 16, checkout token, no `paused`, one-storefront-per-user, 001/002+ migrations). It needs a real rebase (see §15.8).
- `Sahulat_SRS_v1.0.docx` — clean against Final Requirements (3 minor notes, §15.8). `Sahulat_SPMP_v1.0.docx` — 1 material conflict (risk R5 "4 locales", §15.8).
- `ml-architecture-and-erd.md` — reference only; Pashto checkpoint name and lifecycle wording to fix (see §15.7). Note: no copy of this file exists in the repo on this VM; the uploaded copy is the only one.
- The 10 Phase 1/2 reports (13–15 Nov 2026), the 7 architecture docs, `ADR-PLATFORM-001-database-migration-ownership.md`, and `sales-assistant-implementation-plan.md` — historical build records and reference; the assistant plan's own verdict (rename Release 1 to Vendor Business Assistant) is adopted in §5/§8.
- `~/workspace/user/files/proposal.pdf` is **not** a Sahulat document (Red Spectre DSA lab project) and is not covered by this document.

---

## §1 — Product vision and MVP scope

**1.1 Sahulat is a real product.** The FYP is one scope of it, not the whole product. "Final standard" means: complete, consistent, shippable, honest — a definition, not a claim about the current state.

**1.2 MVP = the complete commerce journey, end to end:** a customer can discover a product (search / storefront), buy it (cart → COD checkout → order tracking), or negotiate it (controlled offer), and review it after delivery. A vendor can list products, manage orders and offers, and see their own performance. Everything in this document marked MVP is in scope. Everything marked DEFERRED is not.

**1.3 Proposal scope vs this document.** The proposal (latest, Aug 2026) defines the same product — "SAHULAT AI — A Multimodal Commerce Discovery, Controlled Offer, and Vendor Intelligence Platform" — with multimodal search, a deterministic offer state machine, and a vendor assistant. Two proposal scope items are **narrowed by this document**: (a) the proposal's six-tool sales/order assistant is an MVP deliverable there; here it is a **later release**, and the MVP assistant is catalog/stock/publication facts only (§5.6, §8.5); (b) the proposal's authentication (JWT + ASP.NET Core Identity) is superseded by cookie auth + Argon2id (§2). The proposal's evaluation targets (nDCG@10 ≥ +10% relative vs lexical-only; p95 search < 3 s; offer decision correctness 100% on the rule matrix; assistant ≥ 95% numerical accuracy / ≥ 90% tool selection) are **targets, not measured results** — no benchmark in any source establishes them yet, and they must not be quoted as achieved.

**1.4 Honesty rules (binding, all phases).**
- Never present demo/synthetic data (ratings, "X sold", review counts, sale counts) as real business facts. Demo data lives only in an explicitly isolated fixture/demo context.
- Never claim an AI capability that is not implemented and measured. FashionCLIP produces embeddings; it does **not** generate descriptions. AI description/tag drafting needs an explicit captioning/VLM component + taxonomy mapping — it does not exist today.
- Never advertise a promise with no workflow behind it: no "7-day easy return", no BNPL/instalment line, no "AI-powered search" claim beyond the retrieval that actually runs.
- Derived values (discount %, instalment, "X sold", average rating, % vs last month, cart totals) are computed at read time, never stored as facts.
- Similarity is a ranking score only. Never display it as an accuracy percentage or a calibrated probability.

---

## §2 — Locked baseline (the repository wins)

The pack was written against the research-phase database (3 tables, 0 rows). The working repo has moved past it. **Rebase onto the repo; do not replay the pack's schema and do not downgrade anything.**

| Area | LOCKED baseline |
|---|---|
| Frontend | **Next.js 15.5, React 19, Tailwind 4**, TypeScript. (Pack said Next.js 14 — superseded.) |
| Backend | **ASP.NET Core Web API** — system of record and authority for identity, catalog, offers, orders, vendor analytics, administration, notifications, audit. **Python FastAPI internal-only** ML service (transcription, normalisation, embeddings, scoring, assistant orchestration). FastAPI never writes to the commerce schema directly. |
| Database | **PostgreSQL 18 + pgvector 0.8.6** (`pgvector/pgvector:0.8.6-pg18`). **Checksum-managed migration chain 001–007** is canonical; canonical 001 uses `uuidv7()`. Repo has since added **008–012** (persisted cart, order experience, controlled offers, account/notifications, password recovery) — all additive, user-approved, Nov 2026 (§13). Verify which migrations are applied locally before writing the next migration. |
| Identity | **Argon2id in `iam.users`, HttpOnly cookie authentication, active-role/membership SQL checks.** Keep this mechanism. ASP.NET Core Identity tables + short-lived JWT are **superseded, do not migrate to them**. |
| Vendor model | **Separate vendor entities + owner/manager/staff/viewer memberships; multiple memberships per user; store switching.** Preserve team access. (Pack's "exactly one shop per vendor user" is superseded as a hard rule — see D-V1.) |
| Vendor activation | **Development-only registration creates pending user/vendor/owner membership; admin activation exists.** (Pack's auto-activation after name + city is superseded pending D-V2.) |
| Product lifecycle | **Draft / published / paused / archived.** Restore supports paused → draft. Archive is terminal in the exposed lifecycle. Owner/manager pause/archive + audit record exist. |
| Cart | **Persisted multi-line cart, server-side, per user; guest-cart merge on sign-in; vendor grouping; one vendor/currency per order** (Phase 2, migration 008). |
| Assistant | **Stateless deterministic Vendor Business Assistant: catalog/stock/publication facts only; sales/order intents intentionally refused.** The six-tool sales/order/performance assistant is a **later release** (§5.6, §8.5). |
| Admin | **Role-gated admin users/vendors UI and APIs exist.** Preserve them. (Pack's "admin screens out of scope" is superseded.) |
| Routes (current) | `/product/{uuid}` and `/products/{uuid}` accepted (compatibility). Dashboard at `/vendor` (not `/vendor/dashboard`). Assistant at `/vendor/assistant` (not inside analytics). Canonical routes in §10. |
| Design tokens (live) | Green `#073A30`, coral `#ED704E`, cream `#F8F5ED`, white cards; **primary CTA is green** (not orange). Fonts Playfair Display (headings) + DM Sans (body). Dark-green header on every page (a white header is a bug). Pack tokens `#0B3527` / `#E85A32` / `#FAF6F0` and the orange primary CTA are **superseded** (R-01). |
| Migration ownership | ADR-PLATFORM-001: migration `20260910_001_catalog_core_v1.sql` is immutable; 002/003 remain ML-owned research/search migrations and do **not** grant ML ownership of `iam`, `catalog`, `inventory`, `assistant` or future `commerce` objects; all new business DDL is backend-owned, additive, versioned; **runtime API startup never applies migrations**; EF Core is not part of this migration chain. (ADR covers ownership through 005; 006–007 exist in the repo — 007 is the FashionCLIP live-catalog migration, 20261017.) |

---

## §3 — Decisions register

### 3.1 Decided (implement as written)

| ID | Decision | Source / folded into |
|---|---|---|
| D-S1 | Stack, DB, auth, membership model = §2 locked baseline. Schema doc is **rebased** onto migrations 001–007 as additive migrations, never replayed. | FR §3.1 |
| D-O1 | Offer expiry = **24 hours**; each counter resets the clock (`expires_at = now + 24h`). | FR §3.1; §7 |
| D-O2 | One offer row + append-only `offer_events` audit table. A counter is a state transition on the same offer, not a new offer. Status enum: `PENDING_REVIEW, COUNTERED, ACCEPTED, REJECTED, EXPIRED`. | FR §3.1; §7 |
| D-O3 | One active offer per **buyer + product** (partial unique index on `buyer_id, product_id` where active). | FR §3.1; §7 |
| D-O4 | **Withdrawal already exists** (DB status + API + UI). No new `WITHDRAWN` status migration. | FR §3.1; §7 |
| D-O5 | Accepted-offer redemption keeps the repo mechanism (owned accepted-offer ID + expiry + locking + converted state). **No separate checkout token is introduced.** Single-use enforcement is extended deliberately on the existing foundation. | FR §3.1; §7 |
| D-O6 | A vendor **cannot offer on their own listing**. Enforce server-side + dual-role regression test. | FR §3.1; §7 |
| D-C1 | Lifecycle = **draft / published / paused / archived**. "Paused" is a real state (temporarily hidden, recoverable to draft). "Archived" is terminal in the exposed lifecycle. "Deactivated" = archived, same word everywhere. | FR §3.1; §5.3 |
| D-C2 | Publication validation at publish time: description **120–500 chars**, category, ≥1 image, default variant, commercial data (price/stock), attributes. Image cap: **max 5 images, ≤5 MB each, JPG/PNG**. Tag rules per §5.3. | FR §3.1; §5.3 |
| D-R1 | Reviews: eligibility is **derived from a delivered order** (`reviews.order_id` + delivered order + `UNIQUE(product_id, order_id, buyer_id)`). **No stored verified-purchase flag column.** The "Verified purchase" badge is shown because the rule guarantees it. | FR §3.1; §4.9 |
| D-R2 | Invoices: **no new table.** MVP invoice/receipt is derived from stored order-line + money snapshots, with a printable/downloadable action. Add a table only if sequential numbers/tax fields are later required. | FR §3.1; §4.6 |
| D-B1 | Bundles ("Get-the-Look"): **no bundle entity.** A look is separate cart lines from different vendors. | FR §3.1; §4.3 |
| D-S2 | Sale windows: **no `sales` table in MVP.** Sale hero/countdown is configured marketing copy only, and only with truthful dates and only for a real configured campaign. | FR §3.1; §4.1 |
| D-P1 | Payments: **COD-only MVP. No card data ever stored or sent to the backend.** `payments` holds method + status + gateway ref + amount only. Card/Easypaisa/JazzCash UI fields are removed or marked demo-only. | FR §3.1; §4.5 |
| D-P2 | Order statuses (customer-facing): **confirmed / processing / shipped / delivered / cancelled.** Repo's internal `completed` maps to customer-facing `delivered`. | FR §3.1; §4.6 |
| D-T1 | Design tokens = **repository live values**: green `#073A30`, coral `#ED704E`, cream `#F8F5ED`, white cards. **Primary CTA is green** (not orange). Fonts Playfair Display + DM Sans. Dark-green header on every page. | FR §3.1, amended by R-01; §11 |
| D-A1 | Assistant stays **catalog/stock/publication-only with refusals** until the §5.6 extension is validated. Never present it as a sales assistant. | FR §3.1; §5.6, §8.5 |
| R-01 | Tokens = repo live values `#073A30` / `#ED704E` / `#F8F5ED` / white; primary CTA green. (Folded into D-T1 and §11.) | Patch A-1 |
| R-02 | Checkout + Orders are **P0 core, not conditional**. (Folded into §4.5, §4.6, §14.) | Patch C-1 |
| R-03 | Cart, Reviews, Storefront, Notifications inbox added to scope as P0/P1 MVP. (Folded into §4.4, §4.9, §4.11, §6.) | Patch §3 ADD-1–4 |
| R-04 | Route canonicalisation per §10 (incl. `/account/offers`, `/account/saved`, `/vendor/catalog`, `/vendor/products/new`). (Folded into §10.) | Patch §4 |
| R-05 | Offer policy = §7 wholesale. (Folded into §7.) | Patch C-2 |
| R-06 | Assistant scope = current catalog-only; sales questions deferred. (Folded into §5.6, §8.5.) | Patch C-3 |
| R-07 | Editor = repo detail page for MVP; edit drawer = Phase 6 polish. (Folded into §10; repo route `/vendor/[vendorId]/products/[productId]` — see §15.10.) | Patch §4 |
| R-08 | Vendor application flow (V01/V02) + admin approve/reject adopted. (Folded into §5.1.) | Patch §9 |
| R-09 | Inventory page (V06) + unknown-vs-zero stock rule adopted. (Folded into §5.3.) | Patch §9 |

### 3.2 Open — team must answer (with recommendations; do not build either option silently)

| ID | Question | Recommendation | Blocks | Build state (2026-11-15) |
|---|---|---|---|---|
| D-V2 | Vendor activation: keep **admin activation** (exists) or switch to **auto-activation** after shop setup? | **Keep admin activation.** Built, safer; auto-activation was a decision with no source. Real verification/recovery is missing either way — add later, do not block MVP. | Vendor onboarding (§5.1) | Repo has admin activation. Pack's auto-activation is superseded. Decision still formally open. |
| D-O7 | Offer counter rounds: **2 or 3**? (Mockup settings say 2; pack/schema say max 3.) | **3 rounds**, with `round_no` capped at 3 and a buyer counter-again endpoint. | Offer implementation (§7) | **Decided in build:** the user confirmed three rounds during Phase 2 Offers (2026-11-14); migration 010 implements limit 3 (`offer_policy` global row). Treat as decided unless the team revisits. |
| D-O8 | Auto-decline floor: is there a default **60% auto-decline**? | **No default in MVP.** 60% is a mockup example, not a decided rule. Vendor sets their own floor; no auto-decline runs until the team sets a default with data. | Offer rules (§7) | Implementation matches the recommendation: migration 010 seeds no default and no 60% rule. Decision still formally open. |
| D-V1 | One-store self-service signup limit: may one vendor user open only one storefront at signup, while the membership model still allows multiple memberships? | **Yes — one storefront per vendor at self-service signup;** additional stores/memberships only via admin or invitation. | Vendor onboarding (§5.1) | Open. Note: the pack schema's `vendors.user_id UNIQUE` would make even admin-granted second stores impossible — it must be relaxed if a second store is ever granted (see §15.2). |
| D-F1 | Delivery fee + free-delivery threshold values. Spec says free delivery over **Rs. 2,500**; fee itself is per-order configuration. | **Adopt Rs. 2,500 threshold; delivery fee as per-order/vendor configuration, default 0 until the team sets a fee.** Checkout must show the fee from the server, never a hardcoded number. | Checkout (§4.5) | **Still open.** Cart (migration 008) preserves zero delivery by default with the Rs. 2,500 threshold and per-vendor policy support; no real fee configured. |
| D-M1 | Messaging (order/offer-linked threads): approve for MVP or defer? | **Defer.** Do not build it, do not show a "Message store" button. | Messaging (§12) | Deferred in build: no messaging built; no `/vendor/messages` route. |
| D-R3 | Returns: honour the "7-day easy return" promise (needs a returns workflow + refund policy) or remove the promise? | **Remove the promise from all UI copy until a returns workflow exists.** No returns workflow in MVP. | PDP trust row (§4.3), §12 | **Still open — and still visible.** The promise still appears in defense-deck screenshots and in design/Stitch mockups (see §13 flags). Remove it from all UI copy. |
| D-L1 | Localisation scope for MVP: EN-first with Urdu toggle at launch, or full EN/Urdu from day one? | **EN UI at MVP launch with the Urdu toggle shipped** (dictionaries + persisted locale + RTL) — do not ship a half-translated UI. Voice-language selection is not UI localisation. | §11 | **OPEN — with a live tension.** Final Requirements says EN + Urdu UI only. The user's 2026-11-15 ML-plus-UI-language prompt to Codex directs a **4-language UI (EN/UR/SD/PS, next-intl)** and SPMP risk R5 assumes "4 locales". The team must confirm which scope Phase 6 builds before any localisation work starts. This document does not decide it. |
| D-S3 | Product slug backfill: existing products have UUID URLs today. When `products.slug` is added, how are slugs generated for existing rows? | **Generate from title, slugified, unique-suffixed on collision; keep UUID URLs working as compatibility redirects.** | §9, §10 | **Still open / unimplemented.** Slug persistence is not built yet (PDP report, 2026-11-13); UUID routes remain the live routes. |

---

## §4 — Customer journey

### 4.1 Home — `/`

Trust bar (COD-fraud warning — "Sahulat never asks for advance payment on WhatsApp" — + configured delivery fee, never hardcoded); sale hero with countdown **only for a real configured campaign** (D-S2); AI finder input with suggestion chips + voice/image buttons; persona rails (Men / Women / Home & Living / Gifts); "Local stores near you" rail (store cards: name, city, rating, product count, Follow button — Follow is bookmark-only, §4.8); category tiles; flash-deals grid (same product card as §4.2); "Why Sahulat" strip (Support Local / Secure COD / Easy Returns / AI Search — the "Easy Returns" item is **removed** until D-R3 is resolved in favour of a returns workflow). Every section renders from live data or is absent; no section shows invented counts; empty states exist for every rail. **Build state:** homepage refinement verified 2026-11-13 (16/16 Chrome checks); persisted follows, city/rating aggregates, campaign scheduling and configured delivery fees still depend on later backend/data work.

### 4.2 Search — `/search`

Filters: category with counts; fabric-first facets (Fabric, Pieces 1/2/3, Stitched/Unstitched, Occasion, Rating 4★ & up); price slider Rs. 500–15,000 with min/max inputs; location; vendor; sort (Relevance, price low→high, price high→low, Rating, Newest). **Sorting is a server contract:** sorting runs over the complete result set via the API, never over loaded items on the client. **Exact total counts** in the results header ("N results for …"). Only `published` + `available` listings are searchable or buyable. Product card: image 4:5, badge, wishlist heart, vendor + city, stars + count (real only), 2-line title, fabric/occasion line, price + strikethrough + % OFF (real `compare_at_price_pkr` only), "X sold" (real only), **no instalment line** (no BNPL integration exists — omit), free-delivery note (per D-F1), Add to Cart, Quick View on hover. No results → no-results state, never a silent empty page. **Build state:** search sorting/count contract deployed and verified 2026-11-13 (118 backend tests + 27 route checks); live FashionCLIP and experimental Pashto disabled in the main frontend bundle.

### 4.3 Product detail — `/products/[slug]`

Canonical route `/products/[slug]` once `products.slug` exists (§9); UUID URLs keep working as compatibility redirects. Gallery: large image + thumbnails + zoom. Buy box: "Local Vendor" badge; title; "by {vendor} · {category} · {city}"; stars + review count (real only); price, was-price, % OFF (real only); quantity stepper; **size-gated CTA** — Add to Cart stays disabled with hint "Select a size first" until a size is picked; "Make an Offer" (secondary → §7); "Buy Now" shortcut; "In stock — Ships in 2–3 days"; trust row (free delivery over Rs. 2,500 / authentic local products — **no "7 days easy return" until D-R3**). Per-piece specs table + Product ID, SKU, care instructions. Tabs: Description / Specifications / Reviews (count) / Vendor Details. Get-the-Look bundle: checkbox list of 2–3 items from different vendors, running total, "Add look to bag" — implemented as **separate cart lines, no bundle record** (D-B1). "You might also like" (4 cards, real recommendations or absent). **Build state:** PDP core implemented and verified against the isolated build 2026-11-13 (backend 119, fixtures 24, live 5); **main deployment blocked by automatic approval review** — main frontend on 3000 still serves the previous build; canonical slugs not yet persisted.

### 4.4 Cart — `/cart` (P0)

Persisted multi-line cart (server-side, per user; **guest-cart merge** on sign-in); vendor grouping in the UI; **multi-vendor checkout = separate vendor orders** (one order per vendor, one currency); coupon/promo workflow with server-computed discount; move-to-wishlist; quantity/stock re-validation on view; retained lines for a deactivated product are **blocked with a clear state** (not silently removed, not purchasable). **Build state:** implemented via migration 008 (2026-11-13), verified on preview and main (backend 130, live 13/13 on each); per-vendor separate COD orders confirmed; D-F1 still open (zero delivery by default).

### 4.5 Checkout — `/checkout`

Three gated steps (Address → Payment → Review), saved address selection, **COD**, server price/stock checks, idempotency, order snapshots, stock reservations. Add: **server-derived delivery fee + free-delivery threshold** (D-F1) and **server-computed promo totals**; per-vendor order creation from a grouped cart (§4.4); partial-failure handling (one vendor's order failing must not silently drop or duplicate the others; each per-vendor order is independently idempotent and its outcome is shown). The total the customer sees equals the server-computed total including delivery and promo; retrying checkout creates no duplicate order. **Build state:** verified 2026-11-13 (frontend 27, browser 17, live 16/16 preview and main, backend 130 after the owner-ID read grant); no payment integration, delivery fee, coupon or schema migration introduced by this step.

### 4.6 My Orders — `/orders`

Own orders, detail, cancellation, receipt-like totals, current-stage timeline; **historical event timeline** (every status change with timestamp, from `order_events`); courier/tracking display (from `shipments`); **Buy Again**; **review submission** entry point (only for delivered orders, §4.9); **printable/downloadable invoice** action (derived from snapshots, D-R2). An order shows its full history, not just its current stage. **Build state:** implemented via migration 009 (2026-11-13/14), verified (backend 132, live 19/19 preview and main). COD collection is a **separate explicit action** from delivery: delivering consumes inventory but does not mark COD paid; only the collection action does. Vendor cancellation reasons remain their own scope (not yet built).

### 4.7 Customer offers — `/account/offers`

List/detail/countdown, vendor counter acceptance, withdrawal, negotiated checkout — implementing the reconciled offer policy (§7): 24h expiry with reset on counter, round counter + limit, versioned rules, append-only history, one-open-offer per buyer + product, own-listing exclusion. An offer shows its round number, its live 24h timer, and its full history; a second open offer on the same product is refused; an expired offer cannot be accepted. **Build state:** implemented via migration 010 (2026-11-14), verified (backend 136, live 20/20 preview and main). Canonical route `/account/offers`; old `/offers` redirects.

### 4.8 Wishlist — `/account/saved` (build in MVP)

Wishlist page, API, persisted wishlist table. Heart on product cards toggles it; wishlist lines can move to cart. **Build state:** persisted saved products delivered with the Cart step (migration 008) and the Account step (migration 011); `/account/saved` is canonical, `/wishlist` redirects.

### 4.9 Reviews — `/products/[slug]/reviews` (build in MVP)

Delivered-purchase-only reviews: 1–5 stars + optional text ≤ 2,000 chars; **one review per buyer per product per order**; "Write a review" enabled only for the signed-in buyer of a delivered order of this product, otherwise explains why it is disabled; review list with star filter (5→1) and sort; average + count computed live from visible reviews; "Verified purchase" badge shown on every review (the rule guarantees it — D-R1); admin-only hide for 4 defined reasons (spam, abuse, off-topic, fake purchase claim). **Explicitly NOT in MVP:** review photos, vendor reply to a review, review headline, edit/delete by the buyer. **Build state:** review *submission* (one per delivered product/order/customer, DB-enforced) shipped with migration 009; **reviews display/aggregates and the Reviews tab are still to build** (Phase 2, after Account).

### 4.10 Customer profile — `/account`

Name/phone and address management; followed-store list (bookmark-only follows); wishlist link; **password recovery**. Profile content lives at `/account` (canonical; `/profile` redirects — see §15.10). **Build state:** implemented via migration 011 (2026-11-14), verified (backend 141, live 21/21 preview and main). Limits: 50 active addresses, 100 followed stores. Password recovery implemented via migration 012 (2026-11-15) — see §4.12.

### 4.11 Vendor storefront — `/shop/[slug]`

Authoritative profile lookup, unavailable/empty/error states, server-scoped filters, pagination; city, real logo/banner, policies, ratings/reviews/About tabs, follow counts (Follow = bookmark-only). The vendor sees their own storefront exactly as a customer does, plus an "Edit store" entry point to `/vendor/shop`. Draft/archived listings never appear here; neither does any other vendor's private data. **Build state:** storefront extension (city, branding, policies, tabs) is **still to build** — listed after Account in the Phase 2 customer sequence.

### 4.12 Authentication & recovery

`/login`, `/signup`, `/forgot-password`, `/reset-password`. Passwords are Argon2id; login accepts legacy passwords; new passwords 12–128 chars with matching confirmation. Recovery tokens: 256 random bits, only SHA256 digests stored, one outstanding token per user, expiry 30 minutes, one-use enforced in the DB, 60-second request cooldown; eligible and unknown accounts get identical generic responses. Email recovery is **disabled until SMTP authentication works** — Gmail rejects authentication (SMTP 535) as of 2026-11-15; local SMTP stays disabled until then. Signup uses the existing development-only registration endpoint; public production registration and automatic email verification are not silently enabled. **Build state:** migration 012 (2026-11-15), verified (backend 144, frontend 40, live 24/24 preview and main).

---

## §5 — Vendor journey

### 5.1 Vendor onboarding & identity

Signup → shop setup (store name + city are required) → **admin activation** (D-V2 recommendation) → dashboard. One storefront per vendor at self-service signup (D-V1); further stores/memberships via admin/invitation only. Role assignment is admin-only — a user cannot self-assign `vendor` or `admin`. A vendor cannot sell before activation; a vendor cannot grant themselves another role; store switching works for users with multiple memberships. Vendor application flow (V01) + application status (V02) + admin approve/reject (A02) are adopted (R-08). **Build state:** development-only registration creates pending user/vendor/owner membership; admin activation exists.

### 5.2 Vendor dashboard — `/vendor`

Catalog readiness + operational summaries, section-level service errors; **30-day daily sales chart** (from daily aggregates, real data only), month-over-month comparison, dashboard card linking to the assistant (§5.6). No invented figures. Every number traces to stored orders/products; an empty store shows empty states, not zeros presented as performance. Route is `/vendor`; `/vendor/dashboard` is an alias that redirects here. **Build state:** dashboard exists; analytics figures are **illustrative in the frontend doc pending reconciled data** — that must become real-data-only or be removed (see §15.7).

### 5.3 Vendor catalog & authoring — `/vendor/catalog`, `/vendor/products/new`

Catalog table: search + status tabs incl. **Archived** (archived products are findable and recoverable); richer row data (stock state, price, status, readiness); edit opens the drawer (not a page navigation) — except the MVP editor remains the repo detail page (R-07, §10). **Shared 5-step `/vendor/products/new` flow:** 1 Basics → 2 Price & stock → 3 Images → 4 Tags & attributes → 5 Review; autosaved step progress. **Tags:** canonical tag/concept/synonym storage; controlled tag suggestions (≥2 from taxonomy); multilingual normalisation (Urdu/Roman-Urdu variants mapped centrally, never vendor-supplied variants); quality rules (reject duplicates, title-repeats, generic filler words, brands/competitor terms); tag telemetry; rollout = **soft warning for the first 90 days, then hard requirement** (min 3 tags, max 10, 2–25 chars). During the 90-day soft period, publication cannot hard-require tags. **AI product-copy suggestions:** no suggestion workflow exists. The suggestion source must be defined and evaluated (captioning/VLM + taxonomy mapping) before it is built. **Do not describe embedding retrieval as generation.** Compare-at price field: wire the existing `compare_at_price_pkr` into the authoring flow; a strikethrough price with no stored compare-at value is never shown. Multilingual product copy: title/description fields for EN + UR (SD/PS where the vendor supplies them). Publication validation per D-C2. Deactivation effects (implement together, §5.4): a deactivated product gets a stable unavailable page (not a 404), retained cart/wishlist lines are blocked, open offers expire immediately with both parties notified, placed orders are preserved. **Inventory page** (`/vendor/inventory`, R-09, V06): dedicated page distinguishing **unknown stock from zero stock** — "unknown" is represented by the `available` flag / a null stock state in the API contract, never by displaying 0 as unknown; the backend contract must define the representation before the page is built.

### 5.4 Vendor orders — `/vendor/orders`

Confirmation/processing/shipping/completion/cancellation transitions; customer-facing statuses per D-P2; **pre-acceptance contact masking (P1-2, server-side)** — a vendor cannot see a buyer's phone/address before accepting the order, in the UI or the payload; tracking/courier fields on ship; **cancellation reasons** (required dropdown); historical timestamps per transition (from `order_events`); separate **COD collection/reconciliation** state (an order marked delivered/completed is not proof of courier remittance or net revenue — label it honestly). **Build state:** transitions and masking exist; vendor cancellation reasons remain their own scope (not yet built).

### 5.5 Vendor offers — `/vendor/offers`

Connected accept/counter/reject queue implementing the reconciled offer policy (§7) in full: versioned rules, round counter + limit, append-only history, robust list pagination, expiry handling per P1-3. The queue shows rules version, round, timer and history per offer; pagination is correct across the full list. **Build state:** implemented via migration 010 (2026-11-14).

### 5.6 Vendor analytics + assistant — `/vendor/analytics`, `/vendor/assistant`

**Analytics:** owner/manager reporting over 7/30/90 days, separate currency totals, orders, offers, top products; add search-source attribution, view-to-order conversion denominator, daily series, period comparisons. Revenue is reported as **completed + paid orders by placement date, labelled as such** — it is not courier remittance or net revenue. **Assistant (MVP):** the **Vendor Business Assistant** — stateless, deterministic (intent rules + scoped SQL, catalog/stock answers only), at `/vendor/assistant` (do not fold it into analytics). It answers catalog/stock/publication questions only (e.g. "Which products are low in stock?", "How many active listings do I have?", "Which products are still drafts?", "Why can't this product be published?"); sales/order/revenue intents are **refused**. No LLM, no sales tools, no price/stock changes. **Later release (NOT MVP):** the six-tool sales/order/performance assistant (`get_sales_summary`, `get_top_products`, `get_order_summary`, `get_inventory_status`, `compare_periods`, `get_product_performance`) with `assistant_events` persistence, on `/vendor/analytics` with a dashboard card. It needs measured data and an evaluation gate first (§14 Phase 5). **Do not present the current assistant as a sales assistant.** The name "Vendor Sales Assistant" for Release 1 is wrong and must not be used (see §15.7).

### 5.7 Vendor settings — `/vendor/settings`

Profile + offer on/off setting; delivery policy (fee configuration, D-F1), configurable round/floor rules (§7), notification preferences. **Not in MVP:** payout account/schedule (no payout workflow exists — define settlement before storing payout details).

### 5.8 Storefront editor — `/vendor/shop` (build in MVP)

Dedicated `/vendor/shop` editor with live branded preview of `/shop/[slug]` (name, slug, city, description, logo, banner, policies). Store Settings keeps its Payouts / Delivery / Offer rules / Notifications / Account tabs. A change in the editor is visible in the live preview before saving; the public storefront updates only on save.

### 5.9 Team & admin

Owner-controlled invitations, membership roles, store switching, admin users/vendors management. **Keep all of it.** Missing (separate capability, after MVP): category/product/review/promo moderation. An invitation grants exactly the role invited; a staff member sees only their own store's data.

---

## §6 — Notifications (build in MVP)

Persisted notifications inbox (per user), unread state, notification preferences (which events, which channel), and a delivery worker for the pack's events. The `notifications.type` set is exactly: `offer_created, offer_countered, offer_accepted, offer_rejected, offer_expired, order_confirmed, order_shipped, order_delivered, order_cancelled, low_stock`. Every event above creates exactly one inbox row for the right recipient; marking read/unread works; preferences suppress the events the user turned off. A bounded API background worker consumes real offer/order/inventory outbox events (`FOR UPDATE SKIP LOCKED`, unique source/user rows, separate consumer receipts prevent duplicates). Due offers expire without requiring a page view. Low stock: one event per crossing of the existing threshold (5 available units); staying below it does not repeat alerts. **Build state:** implemented via migration 011 (2026-11-14); inbox, preferences and worker verified (live 21/21 preview and main). Only the `in_app` channel is accepted; no email is sent or falsely reported.

---

## §7 — Controlled offers (reconciled policy)

**7.1 Lifecycle:** create → vendor review → accept / counter / reject; buyer accepts a counter, withdraws, or the offer expires. One row per offer; every transition writes `offer_events` (actor, previous status, new status, amount, round, timestamp) and a notification (§6).

**7.2 Expiry:** 24h from creation; **each counter resets the clock** (D-O1). Accepted checkout uses the original acceptance + expiry (repo mechanism, D-O5).

**7.3 Rounds:** `round_no` starts at 1, increments on each counter, capped at the decided limit (D-O7 — 3, confirmed in build 2026-11-14). A buyer counter-again endpoint exists. No further counter is accepted past the limit. Acceptance/rejection/withdrawal remain possible at the limit.

**7.4 Rules (versioned):** per-vendor floor price, auto-accept threshold, review band. Rules are versioned; each offer snapshots `rule_id` + `rule_version` at creation. The buyer never sees the floor. **No default 60% auto-decline in MVP** (D-O8). Only explicitly configured deterministic thresholds auto-accept/decline; no AI agent negotiates.

**7.5 One open offer:** per buyer + product (D-O3). A second create while one is active returns the existing offer or a 409 — never a second active row. (Implementation note: migration 010 enforces the uniqueness including accepted offers — stricter than this wording; a second offer after acceptance is refused until the accepted offer is consumed or expires. See §15.9.)

**7.6 Exclusions:** a vendor cannot offer on their own listing (D-O6, enforced + tested). An offer on an unpublished/unavailable product is refused.

**7.7 Deactivation:** deactivating a product immediately expires its open offers and notifies both parties (§5.3).

**7.8 Acceptance → order:** acceptance is redeemed via the owned accepted-offer ID with expiry, locking and a converted state (D-O5); the order line price is the agreed price; the token/acceptance is single-use. **No checkout token is introduced.** (Note: legacy offers created under the old 7-day policy keep their stored 7-day expiry commitment rather than being silently shortened — migration 010 grandfathering. New offers are 24h. See §15.9.)

---

## §8 — Search, multimodal & ML

**8.1 One transcription boundary (P1-1 — fix before any new search work).** The frontend sends typed text + the **reviewed/corrected transcript**; the backend must treat the confirmed text as authoritative. The backend must **not** re-transcribe the recording and append a second transcript — a corrected query must never contain the original error again. Modality provenance (typed vs voice vs image) is retained separately from the query text.

**8.2 Review-before-search contract.** Voice is transcribed and the transcript is shown for correction **before** any search runs. An uncertain transcript is never treated as a confirmed query. Transcription is NOT streaming: it arrives only after the full clip is sent. Show progress while waiting; surface errors instead of failing silently. Whisper large-v3 is slow on CPU — use async processing or a long timeout, never a short timeout that kills the request.

**8.3 Voice routing (by caller-selected language — never auto-detect).**
- `en` → Whisper large-v3 (pinned local weights)
- `ur` / `sd` → Canopy-M (greedy CTC decoding, declared language)
- `ps` → Pashto Ghag (Nasimbahar/pashto-ghag-whisper-medium-asr) — separately gated experimental path. **Do NOT use vanilla whisper-medium for Pashto.** (Phase 1 preserves opt-in experimental support: ASP.NET accepts `ps`, ML routes to `/api/experimental/pashto/transcriptions` under pinned experimental identity; failures → 503.)

**8.4 Verified model state (do not re-benchmark).** Canopy-M is the strongest verified Urdu+Sindhi pick (Urdu WER 0.4020, Sindhi 0.2984 on FLEURS test; note the Sindhi figure is a same-corpus holdout — FLEURS sd_in train was in Canopy-M's training). Pashto Ghag 48.17% WER on FLEURS ps_af (n=512). whisper-small fails on Pashto/Urdu/Sindhi. **Equal language accuracy is not claimed** and production readiness is not established. Per-language ASR under one search bar. **Build state:** real ML transcription/search quality remains unverified; live-model/browser acceptance remains unverified; transcription was reported not appearing in testing (undiagnosed — needs the browser console error, FastAPI logs and the selected language before any fix is attempted).

**8.5 Multimodal retrieval (FashionCLIP ViT-B/32, experimental catalog path).**
- Image encoder and text encoder both project into the same L2-normalized **512-D** space (tokenizer context length 77).
- Fusion: `q = normalize(text_vector + image_vector)` when both exist; a single modality's vector is used directly. This is equal-weight vector fusion, **not** a trained fusion network. A zero-direction sum is rejected.
- Ranking: cosine similarity against indexed catalog images; a product's score comes from its best matching eligible image: `similarity = 1 − min(cosine_distance)`.
- Similarity is a **ranking score only**. Never display it as an accuracy percentage or a calibrated probability.
- Eligibility (server-side, always): product published/active, image embedding ready, confirmed positive stock. Apply category / vendor / price / attribute filters server-side.
- Image model selection: the proposal (latest, Aug 2026) commits to evaluating OpenCLIP ViT-B/32 vs FashionCLIP on a Pakistani fashion evaluation set and selecting the better model. The Phase 2B benchmark (frozen proxy split, seed 7, relevance = shared description text — a research proxy, not verified product identity) selected **FashionCLIP 2.0** (P@1 0.4023 / NDCG@5 0.6081) over LAION ViT-B/32 (P@1 0.3918 / NDCG@5 0.5926). OpenCLIP ViT-B/32 remains the baseline for comparison. Retrieval stays **experimental** until benchmarked on the real catalog behind a holdout gate.

**8.6 Hybrid search.** Keyword search uses PostgreSQL FTS (`search.product_text_lexical_v1`). Combine keyword + dense results with Reciprocal Rank Fusion, **k=60**. `search.product_text_dense_v1` (`vector(3)`) is a **toy prototype** — not part of the production path, do not wire it into search. Tag field weight: title A, attributes B, description C (tags as a separate `tsvector` field, weight B); synonym expansion at query time; facets only from attributes + canonical tag concepts, never raw free-form tags. The dense-text model choice (BGE-M3 or a validated multilingual alternative) is open; no text model is locked.

**8.7 Indexing (inference, not training).** On product image upload/update: .NET indexer claims the work → Python produces the embedding → .NET stores it with `embedding_version` + `image_sha256` + `status` + `attempt_count` in `search.experimental_fashionclip_image_index_v1` (one row per image). Changing an image invalidates and re-queues its index entry. Uploads **never** retrain model weights.

**8.8 Hard boundaries.**
- Python produces embeddings only. It **never** writes commerce data; .NET owns all database writes.
- Stock, prices, ownership, offer acceptance and payment totals are database/backend decisions. Models never decide them.
- The Vendor Business Assistant is deterministic (intent rules + scoped SQL, catalog/stock answers only). No LLM, no sales tools, no price/stock changes.
- **Telemetry (required):** log every query, result list and click (`query_log`, `search_results`, `search_clicks`). Retrieval stays experimental until benchmarked on the real catalog behind a holdout gate — never present unmeasured accuracy.
- Ranking fusion for the live catalog path is implemented in .NET (`FashionClipFusion.cs`); the backend-architecture note saying fusion "remains ML-side" is stale (see §15.7).

---

## §9 — Data model (reconciled deltas)

**Rule:** additive migrations on the canonical 001–007 chain only, then the Phase 2 additions 008–012. No replay, no downgrade, no wholesale replacement. Verify which migrations are applied locally before writing the next one. DDL is tested on a scratch DB before it touches any shared DB.

**Baseline pack schema (schema.md §2.8): 30 app tables + 6 ASP.NET Core Identity tables.** The Identity tables are superseded (see §2); the live repo uses `iam.users`. The live table count after migrations 008–012 is higher than 30 and **unverified** — count it from the live database before quoting a number; do not quote "39 tables" (that figure appears nowhere in any source).

**Add (MVP):**
| Change | Why |
|---|---|
| `products.slug` — `TEXT UNIQUE`, URL-safe, lowercase | **Confirmed pack defect:** the spec adopts `/products/[slug]` but the pack schema has no product slug. Backfill per D-S3. |
| Persisted cart: `carts` + `cart_items` (per user, guest merge on sign-in) | §4.4 (migration 008, 2026-11-13) |
| `wishlists` (`user_id`, `product_id`, unique pair) | §4.8 (migration 008) |
| `store_follows` (`user_id`, `vendor_id`, unique pair; bookmark-only) | §4.1, §4.11 (migration 011) |
| `offer_rules` (versioned: floor, auto-accept threshold, review band, version, valid-from) + `offers.rule_id`/`rule_version` snapshot + `offers.round_no` + `offer_events` (append-only) + `offer_policy` | §7 (migration 010, 2026-11-14) |
| `reviews` (`product_id`, `order_id NOT NULL FK → orders`, `buyer_id`, stars, text ≤2000, status; `UNIQUE(product_id, order_id, buyer_id)`) | §4.9, D-R1 (migration 009, 2026-11-13) |
| `notifications` (inbox rows + `notification_preferences`) | §6 (migration 011) |
| `tags` / `tag_concepts` / `tag_synonyms` + `product_tags(product_id, tag)` link table | §5.3 |
| `query_log`, `search_results`, `search_clicks` | §8.8 |
| `order_events` history + `shipments` (courier, tracking, delivered_at) where missing | §4.6, §5.4 (migration 009) |
| `product_images` count cap (max 5, enforced in the writer, not just the UI) | D-C2 |
| Password-recovery reset-token table (SHA256 digests only) + security-definer functions | §4.12 (migration 012, 2026-11-15) |
| `notifications.type` — add `message_received` only if/when messaging is approved (D-M1) | §6 |

**Do NOT add in MVP:** `WITHDRAWN` offer status (exists — D-O4); a stored verified-purchase flag (derived — D-R1); an `invoices` table (derived — D-R2); a `bundles` table (separate lines — D-B1); a `sales` table (configured marketing — D-S2); `product_requests` ("Ask AI to find it" — optional, dead-end action without a workflow — G12); `messages`/`conversations` (deferred — D-M1); payout tables (no settlement defined — G5); review photos/reply columns (excluded from MVP — G2/G4); `assistant_events` with the six sales tools (later release — §5.6).

**ERD note (ML/catalog subset, `ml-architecture-and-erd.md`):** `vendors` → `products` → `product_variants` → `listings` → `inventory_balances` (one balance per listing; known available quantity = `on_hand_quantity − reserved_quantity`; null stock is unknown, not zero); `categories`; `product_images` → `search.experimental_fashionclip_image_index_v1` (one row per image; pending row may lack embedding, ready row must have vector + version). Search eligibility needs active/published catalog state, current ready image embeddings, confirmed positive stock.

---

## §10 — Routes (canonical)

Rules: keep what the repo already has; add aliases/redirects, never duplicate pages; verify admin routes against the live route tree before building (the repo has admin UI + APIs — if its routes differ from this table, the repo's routes win and this table is corrected, not the code).

| Canonical route | Action |
|---|---|
| `/` | Keep |
| `/search` | Keep |
| `/products/[slug]` | Add slug route (§9); UUID URLs (`/products/{uuid}`, `/product/{uuid}`) keep working as compatibility redirects |
| `/products/[slug]/reviews` | Add (§4.9) |
| `/shop/[slug]` | Keep; add missing profile fields (§4.11) |
| `/cart` | Add persisted cart page (§4.4) |
| `/checkout` | Keep; add server totals (§4.5) |
| `/orders` | Keep; add timeline/invoice/review (§4.6) |
| `/account/offers` | Canonical; `/offers` redirects here; add policy (§7) |
| `/account/saved` | Canonical; `/wishlist` redirects here; add (§4.8) |
| `/account/notifications` | Add inbox + preferences (§6) |
| `/account` | Canonical profile; `/profile` redirects here (see §15.10) |
| `/login`, `/signup` | Keep |
| `/vendor/apply` | Add application flow (Blueprint V01) |
| `/vendor/application-status` | Add application status (Blueprint V02) |
| `/vendor` | Keep; `/vendor/dashboard` = alias (redirects here) |
| `/vendor/catalog` | Keep; add Archived tab (§5.3) |
| `/vendor/products/new` | Add 5-step flow (§5.3) |
| `/vendor/[vendorId]/products/[productId]` | Keep the repo's detail page as the editor for MVP (R-07); drawer editing is Phase 6 polish |
| `/vendor/inventory` | Add dedicated inventory page (Blueprint V06) |
| `/vendor/orders` | Keep; add masking/tracking/reasons (§5.4) |
| `/vendor/offers` | Keep; add policy (§7) |
| `/vendor/analytics` | Keep; add series/attribution (§5.6) |
| `/vendor/assistant` | Keep (do not fold into analytics) |
| `/vendor/shop` | Add editor + live preview (§5.8) |
| `/vendor/settings` | Keep; add delivery/rules/notifications (§5.7) |
| `/vendor/messages` | **Do not add** until D-M1 approves messaging |
| `/admin`, `/admin/vendor-applications`, `/admin/vendors`, `/admin/users` | Keep; verify against the live route tree first |
| `/admin/catalog`, `/admin/activity` | **Do not build** (conditional — until scope + API are approved) |

**Redirects (not pages):** `/offers` → `/account/offers` · `/wishlist` → `/account/saved` · `/vendor/listings` → `/vendor/catalog` · `/vendor/listings/new` → `/vendor/products/new` · `/vendor/dashboard` → `/vendor` · `/product/{uuid}` → `/products/[slug]` · `/products/{uuid}` → `/products/[slug]` · `/profile` → `/account`.

---

## §11 — Design system, localisation, accessibility

**11.1 Tokens (DECIDED, D-T1 + R-01):** green `#073A30`, coral `#ED704E`, cream `#F8F5ED`, white `#FFFFFF`. Primary CTA green. Header dark green on every page. Fonts Playfair Display (headings) + DM Sans (body). Spacing/radius/elevation/motion per design.md §2. (The pack tokens `#0B3527` / `#E85A32` / `#FAF6F0` and the orange primary CTA are superseded. The UI redesign direction — premium, sleek, modern Gen Z style with these locked colours, bold grotesque display type, dense full-width left-aligned layouts, 160–200ms transitions — is retained; the Codex prompt's "do not redesign" instruction refers to not changing the locked identity, not to freezing the old pack look.)

**11.2 Components.** The pack's 22-component system is the target (design.md lists 28 names under a "22" heading — count inconsistency in the pack, not a rule). Customer flows today concentrate in a large `customer-shop.tsx` — extract components when implementing a shared behaviour; **no wholesale rewrite for naming parity.** Shared components (Blueprint §2.2): build these before duplicating page-level UI. Component 5 (Search Composer) must implement the P1-1 one-query-text rule (§8.1); components 14/15 (Offer Card / Offer Status Badge) must show round number, live 24h timer, and history link per §7.

**11.3 UI language (D-L1 — OPEN).** EN/Urdu UI toggle, translation dictionaries, persisted locale, application-wide RTL (FR recommendation). Root HTML `lang` must follow the active locale (today it is fixed `lang="en"`). Voice-language selection is not UI localisation. **The 4-language UI question is undecided** — see D-L1 in §3.2: the user's 2026-11-15 direction asks for EN/UR/SD/PS UI via next-intl, which conflicts with the FR recommendation; the team must confirm before Phase 6.

**11.4 Responsive & accessibility.** Labels, visible focus, responsive rules, variant button states and loading/error states exist — keep them. **Browser acceptance is required per page:** mobile bottom navigation, every dialog's keyboard/focus behaviour, contrast, and visual fidelity are **not** passed from stylesheet evidence alone. Do not label them passed without a browser check.

**11.5 Failure states.** Lists distinguish unavailable/empty/loading. Fix the known gaps: checkout must not suppress a profile-load failure, and orders must not show an error plus an empty business state at the same time. Field-specific validation everywhere (FR §4.4: field-specific errors inline under the field, never alert boxes; every list has an empty state; every async action has a loading state).

**11.6 Cross-cutting rules (apply everywhere).**
- **Tenancy & authorisation.** Every vendor query filters by the caller's own `vendor_id`/membership. Authorisation happens **before** any maintenance write (P1-3). A denied call must change no rows (DB regression required).
- **Masking is a server-side read rule.** A vendor view of a not-yet-accepted order returns a masked phone and no delivery address. The full value is selected only in the same request that writes the accept event. A CSS-only mask is not masking — it leaks the payload.
- **Idempotency.** Checkout and offer creation are idempotent (idempotency key; a repeat with the same key returns the existing order/offer or a 409, never a duplicate).
- **Money.** All money math computes live (cart totals, bundle totals, instalment = price ÷ 3 rounded, promo 10% off subtotal). Never hardcode a total. Server re-checks price + stock at checkout.
- **State changes are audited.** Every order/offer/product-lifecycle transition writes an event/history row (append-only where specified). No silent status change.
- **No synthetic live statistics.** Ratings, sold counts, review counts, "trending" labels: shown only when computed from real stored data; otherwise absent — never invented.

---

## §12 — Out of scope / deferred (do not build, do not advertise)

| Item | Status |
|---|---|
| Customer ↔ vendor messaging (order/offer-linked threads, inbox, moderation) | **DEFERRED** — pending D-M1 approval. No "Message store" button anywhere. |
| Returns workflow + refunds | **DEFERRED** — pending D-R3. No "7-day easy return" copy anywhere until then. |
| Payouts / vendor settlement | **DEFERRED** — define settlement before storing payout details. |
| External payments / BNPL ("Baadmay" instalments) | **DEFERRED** — no integration exists. No instalment line on cards until then. |
| Review photos, vendor reply to reviews | **DEFERRED** — excluded from MVP (G2/G4). |
| Sales-assistant tools (six-tool sales/order assistant) | **LATER RELEASE** — needs data + evaluation gate (§14 Phase 5). |
| AI description/tag generation | **DEFERRED** — define and evaluate the source first (§5.3). |
| Category/product/review/promo moderation (admin) | **SEPARATE CAPABILITY** — after MVP. |
| "Ask AI to find it" product requests | **DEFERRED** — optional, no dead-end action. |

---

## §13 — Current build state (from the phase reports, 13–15 Nov 2026)

**Deployment pattern (all Phase 2 files):** main frontend `http://localhost:3000` + main API `localhost:5272`; preview frontend `http://127.0.0.1:3002` + preview API `127.0.0.1:5273`. Local database throughout is loopback PostgreSQL 18 / `sahulat_ai_dev`. Windows test execution is blocked by Application Control (`0x800711C7`); Linux (.NET 10 SDK container) is the verified alternative. A recurring execution blocker: automatic approval review rejecting cutover/start commands with only "blocked by policy" — the operator ran the approved scripts instead (PDP, Orders, Offers, Cart, backend rollout).

### 13.1 Done and verified

| Phase / step | Date | What was verified (exact numbers as claimed in the reports) |
|---|---|---|
| **Phase 1 — Reconciliation** | 13 Nov | Route audit vs Patch §4; component audit; tokens applied (`#073A30`/`#ED704E`/`#F8F5ED`, green primary CTA); all five P1 fixes with regressions: P1-1 one-query-text voice, P1-2 server-side masking, P1-3 expiry authorisation, P1-4 own-listing exclusion, P1-5 Pashto opt-in experimental support. Backend **106 passed, 0 failed**; route tests 7 passed; routed-page browser acceptance **27 passed, 0 failed** in visible Chrome. No migration. |
| **Phase 2 — Homepage** | 13 Nov | WhatsApp advance-payment warning + COD; no invented returns promise/rating/sales count; visible Chrome **16 passed**; unit 12. No backend change. |
| **Phase 2 — Search sorting/count** | 13 Nov | Exact eligible totals + server-wide price/newest sorting; backend **118 passed**; search regression 5 passed; preview/main route checks 27 passed each. API `sahulat-api:search-20261113`. |
| **Phase 2 — Product detail (core)** | 13 Nov | Gallery, specs projection, variant/size gating, offer-sheet modal; backend **119 passed**; fixtures 24 passed; live-catalog acceptance 5 passed. **Main deployment blocked (see §13.2).** No migration. |
| **Phase 2 — Cart (migration 008)** | 13 Nov | Persisted multi-line cart, vendor grouping, guest merge, per-vendor COD orders; backend **130 passed**; live 13/13 preview and main. Migration `20261113_008_persisted_cart_v1.sql`. |
| **Phase 2 — Checkout** | 13 Nov | Address → Payment → Review COD flow, server totals, idempotency, negotiated purchase (PKR 800 fixture total); frontend 27, browser 17, live 16/16 preview and main, backend 130 after the owner-ID read grant. No migration (grant only). |
| **Phase 2 — Orders (migration 009)** | 13–14 Nov | Order history, shipments, Buy Again, derived invoice, delivered-only reviews, COD collection separated from delivery; backend **132 passed**; live 19/19 preview and main. Migration `20261113_009_order_experience_v1.sql`. |
| **Phase 2 — Offers (migration 010)** | 14 Nov | 24h expiry + counter reset, 3 rounds (user-confirmed), one open offer per buyer+product, versioned rules, append-only history, no checkout token, no default 60% auto-decline; backend **136 passed**; live 20/20 preview and main. Migration `20261114_010_controlled_offers_v1.sql`. |
| **Phase 2 — Account/Notifications (migration 011)** | 14 Nov | Canonical `/account`, saved addresses, follows, notifications inbox (exact ten event types), worker; backend **141 passed**; live 21/21 preview and main. Migration `20261114_011_account_notifications_v1.sql`. |
| **Auth recovery (migration 012)** | 15 Nov | Login/signup/forgot/reset, Argon2id, 30-min SHA256 recovery tokens; backend **144 passed**; frontend 40; live 24/24 preview and main. Migration `20261115_012_password_recovery_v1.sql`. |

**Verification caveat:** these numbers are the reports' own claims (isolated Linux/.NET + PostgreSQL 18 runs, visible-Chrome fixture/live checks). They were not independently re-run for this document. "Real ML transcription/search quality remains unverified" (Phase 1 report).

### 13.2 Still open (as of 15 Nov 2026)

- **Reviews display/aggregates + Storefront** — the last named Phase 2 items; not built. (Review *submission* exists via migration 009.)
- **Product-detail main deployment** — blocked by automatic approval review; main frontend on 3000 still serves the previous build; direct preview start also rejected.
- **SMTP / email recovery** — Gmail rejects authentication (SMTP 535); recovery email is disabled and unverified. Fix route: app password with 2-Step Verification (`scripts/configure-local-smtp.ps1`, `scripts/test-local-smtp.ps1`).
- **D-F1 delivery fee** — still an open product decision; zero delivery by default, Rs. 2,500 threshold in place.
- **Vendor cancellation reasons** — remaining scope (Orders report).
- **GSS warning config** — `GSS Encryption Mode=Disable` unapplied to the main API container (restart required, blocked by the same approval review).
- **Slug persistence** — canonical product slugs and UUID redirects not yet built.
- **D-L1 localisation scope** — undecided (see §3.2).
- **D-V2, D-V1, D-M1, D-R3, D-S3** — still formally open (see §3.2).
- **Phase 2 is not complete.** Remaining named items after Account: Reviews display/aggregates and Storefront.

### 13.3 Known flags (do not repeat unprompted outside this document)

- **Cart screenshot shows a Credit/Debit Card payment option** while this document says COD-only (D-P1). The card fields in the defense deck's cart screenshot contradict the spec.
- **Product page shows "7 days easy return"** while D-R3 is OPEN with a recommendation to remove the promise. The same promise appears in design.md and Stitch mockups.
- **Legacy 7-day offer expiry grandfathered:** migration 010 preserves existing 7-day expiry commitments rather than silently shortening them. New offers are 24h; a live 7-day expiry can still exist on a legacy offer.
- **"30 app tables + Identity" is unverified as a live count.** The pack schema enumerates 30 app tables; migrations 008–012 added tables after that count. Count the live database before quoting a number.
- **SPMP risk R5 says "4 locales"** — contradicts D-L1 (EN + Urdu UI); fix to 2 locales or record the D-L1 decision.
- **SDD §§2–7 must not be built from** (see §15.8).

---

## §14 — Implementation sequence (phases) and definition of done

**Phase 0 — Reconcile (this document).** Exit: team answers the OPEN decisions in §3.2 (or explicitly defers them with a default recorded here). No code is written against an OPEN decision until it is answered. (Note: D-O7 was answered in build on 2026-11-14 — 3 rounds; record it formally.)

**Phase 1 — Correct existing behaviour (P1s + regressions first).** Exit: all five fixes below are merged with regression tests; no new feature work starts before this phase exits. **Status: done 2026-11-13** (see §13.1).
- **P1-1 Voice:** confirmed text is authoritative; one transcription boundary; modality provenance kept separately. Regression: deliberately different raw vs corrected transcripts — the corrected query must contain no trace of the raw error.
- **P1-2 Masking:** buyer phone/address masked in the server response before order acceptance; UI reflects it. Regression: vendor read of an unaccepted order returns no full contact in the payload.
- **P1-3 Offer expiry authorisation:** authorise the vendor before maintenance, or include the membership predicate in the expiry write. Regression: a denied call changes no rows.
- **P1-4 Own-listing offers:** a dual-role account cannot offer on its own listing (LIKELY gap — the regression decides whether it is real). Regression: dual-role offer attempt is refused.
- **P1-5 Pashto contract:** decide the supported/gated backend behaviour for Pashto transcription, then align `VoiceTranscriptTests` (today the test expects HTTP 400 for `ps` while the controller accepts it and returns OK from the stub). No code is changed to make a test pass without the decision.

**Phase 2 — One commerce journey, end to end.** Persisted multi-line cart with vendor grouping → server-derived delivery/promo totals → versioned offer rules/history + agreed expiry → order tracking, receipt/invoice action, COD collection semantics. Verify together: real stock, concurrent checkout, retries, cancellation, negotiated checkout. Exit: a complete purchase and a complete negotiated purchase both work end to end with no silent failure. **Status: in progress (Nov 2026)** — cart, checkout, orders, offers, account/notifications, auth recovery done and verified; reviews display/aggregates and storefront remain (§13.2). The Patch's corrected build order applies within Phase 2: foundation + P1 fixes in parallel → customer (homepage → search → product detail → **cart** → checkout → orders → offers → account → **reviews** → **storefront**) → vendor → admin → integration + QA. Build one representative screen at a time, compare against the approved visual reference, obtain review, then expand the pattern.

**Phase 3 — Vendor authoring & identity.** Shared 5-step editor on existing endpoints; archive access/recovery; tag concepts/suggestions; compare-at wiring; storefront city/branding/policies + preview. Preserve permission/readiness checks. Exit: a vendor can create, publish, pause, archive and recover a product, and edit their storefront with preview.

**Phase 4 — Trust & engagement.** Delivered-purchase reviews + honest aggregates, wishlist, store follows, persisted notifications inbox. Photos/replies/messaging stay behind their agreed scope. Exit: a delivered order can be reviewed; the review appears with a correct aggregate; follows and notifications work.

**Phase 5 — Intelligence with measured data.** Search telemetry (§8.8) → agreed retrieval composition (§8.6) → holdout evaluation → only then commerce-backed assistant tools with explicit period/currency/status definitions. Add an LLM only if an evaluated requirement warrants it. Exit: ranking composition is measured, not asserted.

**Phase 6 — Design parity.** Exact shared tokens (D-T1), localisation + RTL (D-L1 — pending the decision in §3.2), route aliases (§10), responsive/accessibility browser acceptance on every customer/vendor/admin page. Exit: every page passes its browser acceptance check; no page is labelled passed from stylesheet evidence alone.

**Definition of done (whole product).**
- Every §4–§6 surface exists in its required state, with its acceptance criteria met.
- All five Phase 1 regressions pass; no P1 is open.
- All OPEN decisions in §3.2 are answered and recorded (or explicitly deferred with the stated default).
- No DEFERRED item from §12 is built or advertised.
- No synthetic statistic is presented as real; no AI capability is claimed beyond what is implemented and measured.
- Migrations are additive on the 001–007 chain (+ 008–012), tested on scratch first.
- Frontend route tests + TypeScript checks pass; targeted backend tests pass (the Pashto test/contract mismatch from Phase 1 is resolved, not skipped).
- Every page has a browser acceptance check (Phase 6); none is marked passed from code evidence alone.

---

## §15 — Decision log / conflicts resolved

Every conflict found across the sources, both sides, and the resolution. "FR" = Final Requirements v1.0. "Patch" = Blueprint Reconciliation Patch v1.0. This document is the resolution; the losing side is superseded and must not be built from.

### 15.1 FYP proposal (`Sahulat_AI_FYP_Proposal_latest__1.pdf` is the source; `..._Final_2026_27.pdf` is superseded)

| # | Conflict | Resolution |
|---|---|---|
| P-1 | **Which file is the proposal?** "Final" was uploaded later (27 Oct) but its embedded metadata is older (created 24 Jul 2026); "latest__1" was modified 5 Aug 2026 and is a strict content superset. | **latest__1 is the proposal source.** "Final" is the superseded July draft despite its filename and later upload date. Neither file carries a version number or revision date inside the document — re-issue the chosen file as a dated version (e.g. v1.1, Aug 2026). |
| P-2 | **Auth.** Proposal §4.13/§7: "ASP.NET Core Identity, JWT access tokens"; "ASP.NET Core Identity password hashing". FR §2: Argon2id in `iam.users`, HttpOnly cookie; "Identity tables + short-lived JWT — superseded, do not migrate to it". | **FR wins.** Proposal auth sections must be rewritten to cookie auth + Argon2id. |
| P-3 | **Assistant scope.** Proposal §4.9/§8.5/§10.1/§15: six-tool sales/order assistant (`get_sales_summary`, `get_top_products`, `get_order_summary`, …) as MVP scope and deliverable, with ≥95% / ≥90% evaluation targets. FR D-A1/§6.6: catalog/stock/publication-only MVP; six-tool sales assistant is a later release. | **FR wins.** Move the six-tool assistant out of MVP scope into future work; the MVP assistant is catalog/stock/publication facts only. The §8.5 targets apply to the deferred component, not the MVP. |
| P-4 | **Offer expiry.** Proposal §4.8: "Review or counter expires… Expiry policy and system timestamp" — no duration anywhere. FR D-O1: 24h, counter resets the clock. | **FR fills the gap.** 24h expiry is the rule; write it into proposal §4.8/§9.1. |
| P-5 | **Rounds cap.** Proposal never mentions a maximum number of counter rounds. FR D-O7: recommended 3; user confirmed 3 in build (2026-11-14). | **3 rounds** (see D-O7, §3.2). Write it into the proposal. |
| P-6 | **One open offer.** Proposal implies at most one open offer exists ("loads any existing open offer within a single transactional boundary") but never states the rule. FR D-O3: one active offer per buyer + product. | **FR fills the gap.** State the rule explicitly. |
| P-7 | **Checkout token / redemption.** Proposal never mentions a checkout token or accepted-offer redemption. FR D-O5: no separate checkout token; redemption via owned accepted-offer ID. | **FR fills the gap.** No token. |
| P-8 | **Lifecycle.** Proposal FR-03: "create, update, publish, unpublish, and view their own product listings." FR D-C1: draft / published / paused / archived. "Unpublish" is unmapped. | **FR wins.** "Unpublish" maps to paused (temporary) or archived (terminal); use the FR states. |
| P-9 | **Versions.** Proposal: "PostgreSQL" and "Next.js, TypeScript, Tailwind CSS" with no versions. FR §2: PG 18 + pgvector 0.8.6; Next.js 15.5 / React 19 / Tailwind 4. | **FR fills the gap.** Pin the versions. |
| P-10 | **Tokens.** Proposal contains no colour/typography tokens. FR D-T1: `#073A30` / `#ED704E` / `#F8F5ED`, green primary CTA, Playfair Display + DM Sans. | **FR fills the gap.** |
| P-11 | **Payment/checkout.** Proposal FR-01–FR-20 contain no checkout or payment requirement at all (payment-gateway settlement is excluded in §10.2). FR MVP is "cart → COD checkout → order tracking", COD-only (D-P1). | **FR wins.** The proposal's FR list does not cover the commerce journey; add the COD checkout requirement. |
| P-12 | **Contact details / title.** Latest cover: title shortened to "SAHULAT" (headers/body still "SAHULAT AI"); all three team emails missing "@" (`adeelumer4402gmail.com`, `bismasaleem9882gmail.com`, `errumshoukat.003gmail.com` — the Erum typo is the known proposal-doc typo; correct address is `errumshoukat.003@gmail.com`). | **Fix before quoting or submitting.** Title: "SAHULAT AI". Emails: restore "@". |
| P-13 | **Image-model commitment (added in latest).** Latest §4.6.1: evaluate OpenCLIP ViT-B/32 vs FashionCLIP on a Pakistani fashion set, select the better model for Baseline E and the MVP. Final lacks this entirely. | **Latest wins.** The evaluation commitment stands; the Phase 2B benchmark selected FashionCLIP 2.0 (§8.5). |
| P-14 | **Team Responsibility Plan (§14.3) reshuffled in latest.** Final: Adeel = backend/search/deployment; Bisma = frontend/UX; Erum = database/catalog/admin/analytics. Latest: Adeel = AI/ML service, image-model and regional voice-model evaluation, multimodal retrieval; Bisma = backend + PostgreSQL with Erum + frontend with Adeel; Erum = backend + PostgreSQL with Bisma. | **Latest wins** for responsibilities. Note: this is a responsibility split, not the SPMP phase assignments (Adeel 0–1, Bisma 2–3, Erum 4–6) — different axes, no direct conflict; SPMP phases govern the schedule. |
| — | **Agreements (verified, no conflict):** equal regional-voice accuracy NOT claimed (both PDFs, repeatedly); offer status enum matches FR (PENDING_REVIEW / COUNTERED / ACCEPTED / REJECTED / EXPIRED); vendor floor / auto-accept / review band match FR's versioned `offer_rules`; pgvector + RRF hybrid retrieval consistent; no autonomous purchasing / no AI bargaining / no unrestricted SQL (proposal §10.2 exclusions match FR boundaries). | — |

### 15.2 Product spec (`sahulat-product-spec.md`) & schema (`sahulat-schema.md`)

| # | Conflict | Resolution |
|---|---|---|
| S-1 | **PostgreSQL 16** (spec header, schema title) vs **PG 18 + pgvector 0.8.6** (FR §2). | **FR wins.** PG 18. |
| S-2 | **ASP.NET Core Identity + short-lived JWT** (schema §1.2/§4.5; spec §1.3) + 6 Identity tables + `users.identity_user_id` join vs **Argon2id in `iam.users`, HttpOnly cookie** (FR §2). | **FR wins.** Rebase the schema onto `iam.users`; the Identity tables are superseded. |
| S-3 | **Migrations 002+/003+** (schema §7.1: "001 is untouched. Everything below is 002+") vs **canonical chain 001–007** (FR §2/D-S1), now extended 008–012. | **FR wins.** Rebase onto 001–007 as additive migrations; the pack's 002/003+ numbering does not map onto the canonical chain. |
| S-4 | **`checkout_token` exists** (schema §2.4 `offers.checkout_token TEXT UNIQUE`; spec Frame 08 one-time checkout link, valid 24h, single-use) vs **D-O5: no separate checkout token**. | **FR wins.** Remove the column and the link; redemption via owned accepted-offer ID. |
| S-5 | **WITHDRAWN proposed** (spec L3/G14: add `WITHDRAWN` to both CHECKs) vs **D-O4: withdrawal already exists, no new status migration**. | **FR wins.** The schema's own 5-value enum already agrees with FR; only the spec's G14 proposal conflicts. |
| S-6 | **Lifecycle draft / published / archived only; archived restores to draft only** (schema §2.2, spec L8/§3.3) vs **D-C1: draft / published / paused / archived; archived terminal**. | **FR wins.** Add `paused`; archived is terminal in the exposed lifecycle. |
| S-7 | **Auto-activation, no admin gate in MVP** (spec L26/§1.4) vs **D-V2 (OPEN, recommended: keep admin activation)**. | **FR wins as the standing position; decision stays OPEN.** Pack position superseded. |
| S-8 | **Messaging fully specified** (spec §5, Frame 13, M11, `conversations`/`messages` DDL, `message_received` type) vs **D-M1: defer**. | **FR wins.** Do not build; spec §5 is reference-only. (The spec itself flags it TEAM DECISION / do-not-build-yet.) |
| S-9 | **"7 days easy return" in UI** (spec §1.1, Frame 02 trust row, Frame 00 strip) vs **D-R3: remove the promise until a returns workflow exists**. | **FR wins.** Remove from all UI copy. (Spec G8's proposed `returns` table is likewise deferred.) |
| S-10 | **Baadmay instalment line** on search cards and PDP (Frames 01/02) vs **§12: BNPL deferred; no instalment line on cards until then**. | **FR wins.** Omit the line. |
| S-11 | **Non-COD methods in schema enum** (`payments.method IN ('cod','card','easypaisa','jazzcash')`) + Card/Easypaisa/JazzCash shown in checkout frame vs **D-P1: COD-only MVP**. | **FR wins.** Method enum is COD-only in MVP; card fields removed or marked demo-only. (The pack's storage rule — no card data ever — agrees with FR.) Related: `payments.status` includes `'refunded'` with no refund workflow behind it — remove or leave unused. |
| S-12 | **60% auto-decline as a store-settings rule** (spec M10/G14) vs **D-O8: no default in MVP**. | **FR wins.** No default. (The schema itself has no auto-decline value — that absence agrees with FR.) |
| S-13 | **`invoices` table proposed** (spec G9) vs **D-R2: derived, no table**. | **FR wins.** Derive from snapshots. (Spec's MVP position — derive — agrees; only G9 conflicts if built.) |
| S-14 | **`bundles` + `bundle_items` proposed** (spec G7) vs **D-B1: no bundle entity**. | **FR wins.** Separate cart lines. |
| S-15 | **`sales` table proposed** (spec G6) vs **D-S2: no `sales` table in MVP**. | **FR wins.** Configured marketing copy only. |
| S-16 | **`product_requests` ("Ask AI to find it") proposed** (spec G12) vs **§10 do-not-add / §12 deferred**. | **FR wins.** Do not build. |
| S-17 | **Payouts table + Payouts settings tab** (spec G5/M10) vs **§12: payouts deferred**. | **FR wins.** Define settlement first. (Schema has no payouts table — that absence agrees.) |
| S-18 | **Review-photos table proposed** (spec G2) vs **excluded from MVP (G2/G4)**. | **FR wins.** (Spec's MVP position — no photos — agrees; G2 conflicts if built.) |
| S-19 | **Vendor-reply columns proposed** (spec G4) vs **excluded from MVP**. | **FR wins.** (Spec's MVP resolution — no reply — agrees. Note the schema's own §2.6 "Show: … vendor response" promises a display field with no backing column — an internal schema inconsistency.) |
| S-20 | **Stored `verified_purchase` flag proposed** (spec G10) vs **D-R1: derived, no flag column**. | **FR wins.** Badge shown because the rule guarantees it. |
| S-21 | **Assistant answers sales questions** (spec §7.3: `get_sales_summary`, `get_top_products`, `compare_periods`) vs **D-A1: catalog/stock/publication-only with refusals**. | **FR wins.** Sales/order intents refused until the §5.6 extension is validated. |
| S-22 | **One-store hard rule** (schema `vendors.user_id UNIQUE`) vs **D-V1: one storefront only at self-service signup; membership model allows multiple memberships**. | **FR wins.** The UNIQUE is stricter than FR — it must be relaxed if an admin-granted second store is ever needed. |
| S-23 | **`products.slug` missing; no backfill defined** vs **D-S3: slug from title, unique-suffixed; UUID URLs as redirects**. | **FR wins.** Confirmed pack defect; add the column + backfill. |
| S-24 | **Next.js 14** (spec header) vs **Next.js 15.5 / React 19 / Tailwind 4** (FR §2 locked baseline). | **FR wins.** |
| S-25 | **Table-count composition.** Schema counts "30 app tables + 6 Identity" — numerically the same as FR's baseline statement, but the set is the pre-rebase pack set; building any of G1–G14's proposed tables would exceed 30 and contradict §9's do-not-add list. | **FR wins.** Only FR-approved additions count (G3 follows, G11 contact-preference columns). Live count post-008–012 is unverified — count the live DB. |
| — | **Agreements (verified, no conflict):** 24h expiry + counter reset (D-O1); max 3 rounds recommended (D-O7, still OPEN — the pack's L2 "unresolved" is honest); one open offer per buyer+product (D-O3); description 120–500 + max 5 images ≤ 5 MB (D-C2); free-delivery threshold Rs. 2,500, fee per-order config (D-F1 — FR adds default fee 0, which the pack does not state); order statuses confirmed/processing/shipped/delivered/cancelled (D-P2); follow as bookmark-only (G3); UI language EN + Urdu toggle (D-L1 — see X-1); COD-only as a storage rule (no card data ever, D-P1). | — |

### 15.3 `sahulat-design.md` (UI spec / Codex build prompt)

| # | Conflict | Resolution |
|---|---|---|
| G-1 | **Tokens:** `--green-900 #0B3527`, `--orange #E85A32` (primary CTA), `--cream #FAF6F0` vs **D-T1: `#073A30` / `#ED704E` / `#F8F5ED`, green primary CTA**. | **FR wins.** Whole pack palette superseded. |
| G-2 | **Primary CTA orange** ("primary = orange fill"; orange "+ Add Product" button) vs **green primary CTA**. | **FR wins.** |
| G-3 | **Next.js 14** vs **Next.js 15.5 / React 19 / Tailwind 4**. | **FR wins.** |
| G-4 | **"No backend is wired yet — search, cart, offers and checkout run on demo data"** vs **locked repo baseline** (Next 15.5 / ASP.NET Core / PG 18 / cookie auth / migrations 001–007). | **FR wins.** The design doc's baseline is superseded. |
| G-5 | **Lifecycle tabs All / Published / Drafts / Archived; no "paused" anywhere** vs **D-C1**. | **FR wins.** Add Paused. |
| G-6 | **Vendor Dashboard `/vendor/dashboard`** (Frame 06) vs **`/vendor` (dashboard is an alias)**. | **FR wins.** |
| G-7 | **Payouts in vendor sidebar** vs **§12: payouts deferred**. | **FR wins.** Remove Payouts from the nav. |
| G-8 | **Offer state `PENDING` + "ACCEPTED creates a one-time checkout link (valid 24h)"** vs **D-O2 enum (`PENDING_REVIEW`, …) + D-O5 (no checkout token)**. | **FR wins.** Use `PENDING_REVIEW`; no checkout link/token. |
| G-9 | **"Max 3 rounds per offer" asserted** vs **D-O7 OPEN (2 or 3?)**. | **Recommendation agrees (3), but it was not decided when design.md was written.** Now decided in build (user-confirmed 3, 2026-11-14) — see D-O7, §3.2. |
| G-10 | **Card payments in cart + checkout** (Credit/Debit Card radio; Card number/expiry/CVV/name inputs; Easypaisa/JazzCash) vs **D-P1 COD-only**. | **FR wins.** Remove card fields or mark demo-only. |
| G-11 | **Payment marks (COD, Easypaisa, JazzCash, cards) as footer badges** vs **D-P1**. | **FR wins.** |
| G-12 | **Baadmay instalment lines** (Frames 01/02, §7.8) vs **§12 BNPL deferred**. | **FR wins.** Omit. |
| G-13 | **"7 days easy return" + "Easy Returns"** (Frame 02 trust row, Frame 00 strip) vs **D-R3 remove**. | **FR wins.** Remove from all UI copy. |
| G-14 | **Hardcoded delivery fees** (trust bar "Flat Rs. 250"; cart "Delivery Rs. 150") vs **D-F1: fee from the server, never hardcoded; default 0**. | **FR wins.** (The Rs. 2,500 free-delivery threshold in design.md agrees with D-F1.) |
| G-15 | **Single-order cart** (one order summary, one total, no vendor grouping, no guest merge) vs **§4.4 persisted multi-line vendor-grouped cart**. | **FR wins.** |
| G-16 | **"Ask AI to find it" button** (Frame 09) vs **§10 do-not-add / §12 deferred**. | **FR wins.** Do not build. |
| G-17 | **Sale hero + countdown as a given** (Frame 00 "11.11 Sale" style) vs **D-S2: configured marketing copy only, real campaign only**. | **FR wins.** |
| G-18 | **Order tabs omit Confirmed** (All / Processing / Shipped / Delivered / Cancelled) vs **D-P2: confirmed / processing / shipped / delivered / cancelled**. | **FR wins.** (Design's own timeline does include Confirmed.) |
| G-19 | **Offer policy incomplete** — no one-open-offer (D-O3), no versioned rules snapshot, no `round_no`, no `offer_events`, no own-listing exclusion (D-O6), no withdrawal (D-O4), no 60% position (D-O8). 24h expiry itself agrees (D-O1). | **FR fills the gaps.** |
| G-20 | **Voice languages EN + Urdu only** vs **§8.3: EN, UR, SD, PS**. | **FR wins.** Sindhi/Pashto voice are missing from design.md. |
| G-21 | **Demo stats as live UI** ("1.3K sold", "1.2K+ sold", "★ 4.6 (124 reviews)", "AI-powered search" banner) vs **§1.4 honesty rules**. | **FR wins.** Design.md §8/§10 do label this demo data — a build-time trap, not a settled false claim; Codex must not copy the numbers as real data. |

### 15.4 `sahulat-frontend-blueprint.md` (verbatim chat blueprint; the Patch amends it)

| # | Conflict | Resolution |
|---|---|---|
| B-1 | **Product route `/products/[id]`** vs **canonical `/products/[slug]`**. | **FR wins.** `[id]` is the redirect source, not the canonical route. |
| B-2 | **Vendor routes `/vendor/listings`, `/vendor/listings/new`, `/vendor/listings/[id]/edit`** vs **`/vendor/catalog`, `/vendor/products/new`, `/vendor/[vendorId]/products/[productId]`**. | **FR/Patch win.** Do not build a second catalogue page; `/vendor/listings` redirects. |
| B-3 | **Account route `/account`** vs **FR §11.3 `/profile`**. | **Resolved in §15.10 (X-2): `/account` is canonical (built reality + Patch); `/profile` redirects.** |
| B-4 | **Checkout + Orders demoted to Conditional** ("implement only after contracts are confirmed"; "My Orders (only when supported)") vs **R-02: P0 core**. | **Patch wins.** Checkout and Orders are P0 core — they already exist in the repo. |
| B-5 | **Saved products / wishlist Conditional** vs **§4.8: build in MVP**. | **FR wins.** Build in MVP. |
| B-6 | **Lifecycle Draft/published only** (V04/V05) vs **D-C1**. | **FR wins.** |
| B-7 | **Assistant example "What were my sales this month?"** (V10) vs **D-A1: sales intents refused**. | **FR wins.** Remove the example; it is exactly a refused sales intent. |
| B-8 | **`/admin/catalog` + `/admin/activity` as Conditional pages** (A05/A06) vs **§12: moderation is a separate capability after MVP; activity deferred**. | **FR wins.** Do not build in MVP (blueprint marks them conditional rather than approved, so this is a scope tension, not a hard contradiction). |
| B-9 | **Offer policy almost entirely unspecified** (no 24h duration, no round limit, no one-open-offer, no `offer_events`, no withdrawal, no versioned rules, no checkout-token position; status "pending" vs `PENDING_REVIEW`). | **FR fills the gaps** (§7). |
| B-10 | **Auth mechanism unspecified** ("session persistence according to the existing auth architecture"). | **FR fills the gap:** HttpOnly cookie + Argon2id; no JWT. |
| B-11 | **Stack versions absent** (no 15.5 / React 19 / Tailwind 4 / PG 18 / pgvector 0.8.6 / migrations 001–007). | **FR fills the gap.** |
| B-12 | **Fonts unnamed; ML unquantified** (only "the approved multimodal FashionCLIP endpoint"). | **FR fills the gap:** Playfair Display + DM Sans; §8.4 model state. |

### 15.5 `sahulat-codex-prompt.md` (working prompt — most aligned file)

| # | Conflict | Resolution |
|---|---|---|
| C-1 | **Precedence inverted:** "Reconciliation Patch > Final Requirements > Blueprint…" vs **FR header: "this document is the single source of truth… this document wins"**. | **This document > FR > Patch** (see Precedence). Mitigation: FR §3 D-T1 itself records the Patch R-01 amendment, so for the one known Patch/FR interaction they agree — the inversion only matters if Patch and FR ever disagree elsewhere. |
| C-2 | **Round limit 3 instructed as build work** ("keep it a single constant so a later change to 2 is trivial") vs **D-O7 OPEN; "No code is written against an OPEN decision until it is answered"**. | **Now moot:** the user confirmed 3 rounds in build (2026-11-14); see D-O7, §3.2. The single-constant hedge was the right mitigation at the time. |
| C-3 | **P1-3 missing from the Phase 1 enumeration** — the prompt's (c) ("vendor offers list refreshes from the API") is not one of FR's five P1s, and P1-3 (offer-expiry authorisation) is never named. | **FR wins.** P1-3 is a required regression (see §14 Phase 1). P1-1, P1-2, P1-4, P1-5 are all represented. |
| C-4 | **Editor route `/vendor/[vendorId]/products/[productId]`** vs **FR §11.3 `/vendor/products/[id]`**. | **Resolved in §15.10 (X-3): the repo route wins.** |
| C-5 | **`/account` vs `/profile`** (prompt omits `/profile`). | **Resolved in §15.10 (X-2): `/account` is canonical.** |
| C-6 | **Voice line omits English** ("text + voice in Urdu/Sindhi/Pashto + image") vs **§8.3: EN, UR, SD, PS**. | **FR wins.** Voice input is all four languages. |
| C-7 | **Offer-policy summary drops withdrawal** (D-O4) and never states "no checkout token" explicitly (implied only by "§8 exactly"). | **FR wins.** Withdrawal exists without a WITHDRAWN status; no checkout token. |
| C-8 | **Phase sequencing:** prompt bundles token-setting with P1 fixes (FR puts tokens/design parity in Phase 6) and puts reviews in the customer pass (FR puts delivered-purchase reviews in Phase 4). | **Sequencing notes, not content contradictions.** FR §14 governs. |

### 15.6 `sahulat-stitch-prompts.md` (Stitch UI-design prompts, 16 screens)

| # | Conflict | Resolution |
|---|---|---|
| T-1 | **"Easy Returns" in the homepage strip** vs **D-R3 remove** — and the file's own header note says "no '7-day easy return' copy". | **FR wins.** The master prompt violates its own locked-decisions note; remove the strip item. |
| T-2 | **Orange "+ Add Product" button** (Screen 10) vs **green primary CTA** (D-T1). | **FR wins.** (Stitch header says "Primary CTA is green".) |
| T-3 | **Catalog tabs All / Published / Drafts / Archived — no Paused** (Screen 10) vs **D-C1**. | **FR wins.** (Internally inconsistent: the vendor-journey prompt step 4 correctly lists "draft / published / paused / archived".) |
| T-4 | **Sale banner + countdown instructed unconditionally** vs **D-S2: configured campaign only, truthful dates**. | **FR wins.** Add the "configured campaign only" qualifier. |
| T-5 | **Admin screen asks for moderation task list + recent activity table** (Screen 16) vs **§12: moderation after MVP; activity deferred**. | **FR wins.** The sidebar correctly omits catalog/activity routes — only the content blocks are the tension. |
| T-6 | **Realistic fake stats in mockups** ("X sold", "★ 4.6 (124 reviews) · 1.2K+ sold") vs **§1.4 honesty rules**. | **FR wins.** Mockups are fixture context, not a hard conflict — but Codex must not lift these numbers into the build as real data. |
| T-7 | **Offer status "Pending"** (Screen 7) vs **D-O2 enum `PENDING_REVIEW`**. | **FR wins.** Use `PENDING_REVIEW`. |

### 15.7 Architecture docs & sales-assistant plan

| # | Conflict | Resolution |
|---|---|---|
| A-1 | **Sales-assistant naming.** The plan is framed as the "Vendor Sales Assistant" implementation plan. FR D-A1/§6.6: never present the current assistant as a sales assistant. | **FR wins — and the plan itself agrees.** Correction 1 of the plan: rename Release 1 to **Vendor Business Assistant** (or Vendor Catalog/Operations Assistant). Substance (deterministic, vendor-scoped, evidence-backed, stateless MVP) is consistent with FR. |
| A-2 | **"Illustrative" analytics.** `frontend-architecture.md`: "analytics remains **illustrative** pending reconciled data" (`/vendor/analytics`). FR §5.6: real data only, no invented figures. | **FR wins.** Illustrative analytics must become real-data-only or be removed. |
| A-3 | **Ranking-fusion ownership.** `backend-architecture.md`: "ranking fusion for official benchmarks **remains ML-side** until product requirements say otherwise." `ml-architecture-and-erd.md`: live catalog path does fusion and ranking in .NET (`FashionClipFusion.cs`). | **.NET is the live path (see X-4).** One of the two statements is stale; the backend-architecture note needs updating. FR does not adjudicate this. |
| A-4 | **Pashto ASR named as vanilla Whisper-medium.** `ml-architecture-and-erd.md`: "Pashto is a separately gated experimental **Whisper-medium** path." Verified direction (FR §8.3): Pashto → **Pashto Ghag**, never vanilla whisper-medium. | **FR wins.** Fix the checkpoint name in the ML doc. (The doc's component table also omits Pashto entirely.) |
| A-5 | **ML "owns catalog core".** `ml-integration.md`: ML migrations = "**catalog core** + search index prototypes + eval infra." ADR-PLATFORM-001: 002/003 "do not grant ML ownership of `iam`, `catalog`, `inventory`, `assistant`, or future `commerce` objects"; 001 is immutable and shared, not ML-owned. | **ADR wins.** Likely sloppy wording (001 lives in the ML migration directory), but as written it contradicts the ADR — reword it. |
| A-6 | **Lifecycle wording drift.** `ml-architecture-and-erd.md`: search eligibility requires "the appropriate **active/published** catalog state" — "active" is not an FR lifecycle state. | **FR wins.** Wording should say "published" (paused/archived excluded). Not a functional contradiction. |
| A-7 | **ADR covers migrations only through 005** while FR's canonical chain is 001–007 (006 and 007 exist; 007 is cited in the ML doc's source pointers). | **Gap, not a conflict.** Extend the ADR's coverage to 006–007 (and 008–012). |
| A-8 | **No WER/accuracy numbers** anywhere in the 8 architecture docs; the ML doc explicitly disclaims benchmarks. | **Not a conflict.** The verified numbers live in §8.4 of this document (Canopy-M, Pashto Ghag, FashionCLIP 2.0 selection). |
| A-9 | **Sales-assistant plan, corrections 2–3 (adopted).** Correction 2: the architecture (Vendor UI → ASP.NET API → Authenticated Assistant Use Case → Vendor-scoped Read Services → Canonical PostgreSQL → Answer + Evidence; backend verifies membership and `vendor_id`; the model/client cannot decide tenancy) is a **locked architecture rule**. Correction 3: UI must follow the release boundary — available now: "Which products are low in stock?" / "How many active listings do I have?" / "Which products are still drafts?" / "Why can't this product be published?"; future/commerce-dependent: "How much did I sell this month?" / "What is my revenue?" / "What is my best-selling product?" | **Adopted.** Correction 2 is recorded in §5.6/§8.8; correction 3 is the release boundary in §5.6. Commerce section (RELEASE 1 → RELEASE 2 Commerce Foundation → RELEASE 3 Sales & Analytics) is the phasing in §14. |

### 15.8 Defense docs (SRS / SPMP / SDD v1.0, 19 Nov 2026)

| # | Conflict | Resolution |
|---|---|---|
| D-1 | **SRS — clean.** No material conflict with FR. Three minor notes: (S-1) §4.1 cross-reference "Canonical routes are listed in §7" — §7 is Traceability, it contains no routes (routes are in FR §11.3 / §10 here); (S-2) FR-10 "capped at the decided limit (recommended: 3)" — there is no decided limit, D-O7 is OPEN; (S-3) moderation listed among SRS requirements with priority Should although it is a post-MVP capability. | **Fix the cross-reference and the FR-10 wording; otherwise shippable as-is.** (44 FR + 9 NFR, auth, tokens, stack, offers, lifecycle, ASR, assistant scope all match FR.) |
| D-2 | **SPMP R5 — "4 locales".** Risk R5: "Localisation effort (4 locales + RTL)" while its own mitigation says "EN launch with the Urdu toggle shipped". FR D-L1: EN + Urdu UI only (2 locales). | **FR wins.** Change "4 locales" to EN/Urdu (2 locales) — or record the D-L1 decision (§3.2) first. The row is internally contradictory as written. (Editorial: §2.2 duplicates the "Supervisor (Faiz Zeya):" label.) |
| D-3 | **SDD — Identity + JWT as the auth design** (§1.2, §2.1 `users.identity_user_id`, §1.4 D4, §4.5, §6.3, §5.1 ERD; no `iam.users` anywhere) vs **FR §2: Argon2id in `iam.users`, HttpOnly cookie; Identity + JWT superseded**. The SDD's own reconciliation note admits this, but the body still designs it. | **FR wins. The SDD needs a real rebase, not a note.** |
| D-4 | **SDD — PostgreSQL 16 as the designed database** (§2 heading, stack, sources: "live PostgreSQL 16 sahulat database, migration 001_pgvector_schema.sql (the only migration; schema-only, 0 rows)") vs **FR §2: PG 18 + pgvector 0.8.6; the research-phase DB is superseded**. | **FR wins.** The SDD is built on the superseded source. |
| D-5 | **SDD — checkout token implemented throughout** (§2.4 DDL, §4.2 steps 1/2/4, §4.3 V-C3, §5.2 state diagram, §6.2) vs **D-O5: no separate checkout token**. | **FR wins.** Remove the token everywhere. |
| D-6 | **SDD — lifecycle missing `paused`** (§2.2 `products.status CHECK (status IN ('draft','published','archived'))`) vs **D-C1**. | **FR wins.** |
| D-7 | **SDD — one-storefront-per-vendor-user hard rule + single-role user model** (§2.1 `vendors.user_id UNIQUE`; `users.role IN ('buyer','vendor','admin')`; no vendor-memberships table) vs **FR §2 memberships model + D-V1**. | **FR wins.** |
| D-8 | **SDD — migration model 001 + 002+** (§2 intro, §7.1: "001 is untouched. Everything below is 002+") vs **canonical chain 001–007 (+ 008–012)**. | **FR wins.** |
| D-9 | **SDD — `gen_random_uuid()` PKs everywhere, never uuidv7** vs **FR §2: canonical 001 uses `uuidv7()`**. | **FR wins.** (Not acknowledged in the SDD's reconciliation note.) |
| D-10 | **SDD — voice routing contradicts FR per-language ASR** (§4.1 step 2: "Whisper Large-v3-Turbo primary, MMS adapters as comparison/fallback" for all voice; no Canopy-M, no Pashto Ghag) vs **§8.3**. | **FR wins.** (The SDD's own Architecture Overview states the correct routing — the body contradicts its own overview.) |
| D-11 | **SDD — RRF k undefined/configuration** (§1.6, §4.1 step 5: "k is configuration… value to be set after measurement") vs **§8.6: RRF k=60**. | **FR wins: k=60.** (The SDD overview says k=60 while §1.6/§4.1 say undefined — internally contradictory too.) |
| D-12 | **SDD — six-tool sales/order assistant designed as current** (§2.7 `assistant_events` with the six tools; §4.4) vs **D-A1/§5.6: later release**. | **FR wins.** `assistant_events` with sales tools belongs to the later release, not the MVP schema. |
| D-13 | **SDD — non-COD payment methods** (§2.5 `payments.method IN ('cod','card','easypaisa','jazzcash')`; §3 frames 03/07 show Card fields; §4.3 step 2 "card / easypaisa / jazzcash recorded only") vs **D-P1 COD-only**. | **FR wins.** Method enum COD-only in MVP; card fields removed or marked demo-only. (The SDD's own D1 says the same — the body contradicts it. Note §4.3 V-C2 says card fields in a request "are rejected" while the UI shows them — internal contradiction.) |
| D-14 | **SDD — Baadmay instalment line shown** (§3 frames 01/02) vs **§12 BNPL deferred**. | **FR wins.** (SDD §7.5 itself lists BNPL as out of scope — internal contradiction.) |
| D-15 | **SDD — vendor reply shown on reviews** (§2.6 "Show: … vendor response"; no reply column exists) vs **§4.9: vendor reply excluded from MVP**. | **FR wins.** |
| D-16 | **SDD — withdrawal absent from the offer flow** (§4.2 steps 1–6, §5.2 state diagram have no withdraw step) vs **§7.1 / D-O4: withdrawal exists**. | **FR wins.** Describe the existing withdrawal transition. (The status enums correctly omit WITHDRAWN.) |
| D-17 | **SDD — max 3 rounds hard-coded as a CHECK constraint** (§1.4 D2, §2.4 `round_no CHECK (round_no BETWEEN 1 AND 3)`, §4.2 step 3) vs **D-O7 OPEN: "Do not build either option silently"**. | **Now moot:** the user confirmed 3 rounds in build (2026-11-14); see D-O7, §3.2. |
| D-18 | **SDD — six FR §9 schema elements missing** (§2): `products.slug`; `carts` table (only `cart_items` exists — guest merge impossible as designed); `store_follows`; `notification_preferences`; `tags`/`tag_concepts`/`tag_synonyms` (only a narrow `product_tags` link table); `search_text` built without a tags `tsvector` field (weight B). Naming deviation: `wishlist_items` vs FR's `wishlists`. | **FR wins.** Add all six. |
| D-19 | **SDD — "30 app tables + 6 Identity tables" count statement** (§2 end). The arithmetic is 30, but the set is wrong vs §9 (missing the 6 tables in D-18, includes later-release `assistant_events`), and the "+6 Identity tables" should not exist at all under FR's `iam.users` auth. | **FR wins.** The count certifies the wrong schema. |
| D-20 | **SDD — minor items.** §1.1 omits English from voice (FR: EN, UR, SD, PS); §2.3 example model string names OpenCLIP baseline, not the FashionCLIP 2.0 target; text model (BGE-M3 1024-d "or a validated multilingual alternative") left open; stack presents open choices as stack (Redis "may", S3-or-Cloudinary); §1.4 D6 "confirm the flat fee with the team" vs D-F1 (fee is per-order config, default 0 — no flat fee to confirm). | **FR wins on each.** (`orders.delivery_fee_pkr NOT NULL DEFAULT 0` itself matches FR.) |
| — | **SDD verified clean:** order statuses (D-P2); offer status enum without WITHDRAWN (D-O2/D-O4); one active offer per buyer+product partial unique index (D-O3); 24h expiry with counter reset (D-O1); description 120–500 at publish, max 5 images ≤ 5 MB (D-C2); derived review eligibility, `UNIQUE(product_id, order_id, buyer_id)`, no verified-purchase flag (D-R1); derived invoice, no invoices table (D-R2); no bundles table (D-B1); no sales table (D-S2); notifications type set = §6's exact 10 types; masking as server-side read rule (P1-2); no card data stored (§6.4). | — |

### 15.9 Phase reports (13–15 Nov 2026) — build-state tensions

| # | Tension | Resolution |
|---|---|---|
| R-1 | **Legacy 7-day offer expiry grandfathered.** Offers report (migration 010): "preserves a seven-day legacy expiry commitment and its exact stored snapshot timestamp/amount"; "existing expiry commitments are preserved rather than silently shortened." FR D-O1: 24h expiry. | **Deliberate preservation, not a new-policy breach.** New offers are 24h; a legacy 7-day commitment can still exist post-migration. Recorded as a flag (§13.3). |
| R-2 | **Repo 7-day expiry at Phase 1.** Phase 1 report: "Existing expiry policy is not yet the target 24 hours." | **Pre-existing, acknowledged in FR itself** ("repo's 7 days contradicts the pack's visible 24h timer"); fixed for new offers by migration 010. |
| R-3 | **SessionStorage single-item cart at Phase 1** vs **§4.4 persisted multi-line cart**. | **Acknowledged gap, fixed by Cart migration 008.** |
| R-4 | **Rs. 150 fee in test fixtures only** (Cart report: "The PKR 150 fee and ten-percent coupon used in tests are isolated fixtures only") vs **D-F1 (neither Rs. 150 nor Rs. 250 hardcoded; fee default 0)**. | **Product behaviour is FR-compliant** (zero delivery by default, zero policy/coupon rows); only fixtures use Rs. 150. |
| R-5 | **Accepted offers counted in the one-active-offer scope** (Offers report: "One active offer is enforced per buyer + product, including accepted offers") vs **D-O3/§7.5 ("one active/open offer")**. | **Stricter than FR wording.** An accepted offer is arguably no longer active/open; no refusal case is shown. Recorded in §7.5 as an implementation note. |
| R-6 | **"30 app tables + Identity" unverified as a live count.** No phase file states a total table count; individual additions (Cart 7, Orders 3, Offers 3, Account bookmark/inbox/preference/receipt, Auth 1) are recorded but the total is not. | **Do not quote a live count until it is counted from the live database** (§9, §13.3). |
| R-7 | **Next.js 15.5 / React 19 / Tailwind 4 not re-verified** in any of the 10 phase files (no version number asserted). | **Gap, not a conflict.** The locked baseline (§2) stands; verify the version from the repo before quoting it. |

### 15.10 Cross-source / internal tensions

| # | Tension | Resolution |
|---|---|---|
| X-1 | **D-L1: 4-language UI?** Final Requirements says EN + Urdu UI only (D-L1, §4.8, §11.4); the four languages are **voice input** (§8.3). The user's 2026-11-15 ML-plus-UI-language prompt to Codex directs a **4-language UI (EN/UR/SD/PS, next-intl)**; SPMP risk R5 assumes "4 locales". | **Unresolved — team must confirm before Phase 6.** This document records both positions and does not decide it (§3.2, D-L1). |
| X-2 | **`/account` vs `/profile`.** FR §11.3: canonical profile route is `/profile`. Patch §4 and the built reality (Phase 2 Account, migration 011, 2026-11-14): canonical `/account`, `/profile` redirects. Blueprint and Codex prompt agree with `/account`. | **`/account` is canonical; `/profile` redirects.** This document amends FR §11.3 accordingly. |
| X-3 | **Vendor editor route.** FR §11.3: `/vendor/products/[id]`. Patch §4: `/vendor/[vendorId]/products/[productId]`. Codex prompt agrees with the Patch. Frontend-architecture doc confirms the repo route is `/vendor/{vendorId}/products/{productId}`. | **The repo route wins:** `/vendor/[vendorId]/products/[productId]` is the editor for MVP (R-07). |
| X-4 | **Ranking-fusion ownership.** Backend-architecture: fusion "remains ML-side". ML doc: live path fuses/ranks in .NET (`FashionClipFusion.cs`). | **.NET is the live path.** The backend-architecture note is stale; update it. |
| X-5 | **RRF k.** SDD: undefined/configuration. FR §9.3: k=60. | **k=60.** |
| X-6 | **EN ASR model.** Proposal + SDD §4.1: "Whisper Large-v3-Turbo" (+ MMS fallback). FR §8.3: Whisper **large-v3**, pinned local weights. | **Whisper large-v3.** Turbo/MMS are evaluation comparisons only, not the production path. |
| X-7 | **Dense-text model.** Proposal: BGE-M3 (or validated alternative). ML doc: `product_text_dense_v1` is a toy `vector(3)` prototype. | **BGE-M3 or a validated alternative — open.** The toy prototype is excluded from production (§8.6). |
| X-8 | **Image model.** Proposal (Final): generic "OpenCLIP / CLIP-class model". Proposal (latest): evaluate OpenCLIP ViT-B/32 vs FashionCLIP, select the better. ML doc: FashionCLIP ViT-B/32 experimental path. | **FashionCLIP 2.0 selected** (Phase 2B benchmark, §8.5); OpenCLIP ViT-B/32 remains the baseline. |
| X-9 | **Proposal version confusion.** See P-1: latest__1 is the source; "Final" is the superseded July draft. | **Use latest__1; re-issue as a dated version.** |
| X-10 | **"39 tables" (defense-deck risk).** No source states 39 tables. Pack schema: 30 app tables + 6 Identity; FR baseline: 30 app tables + Identity. | **Never quote "39 tables".** Live count post-008–012 is unverified (§9). |
| X-11 | **Assistant naming.** Proposal, SDD, sales plan and blueprint all use "sales assistant" language for the current assistant. FR D-A1 + the sales plan's own Correction 1: Release 1 is the **Vendor Business Assistant**. | **Rename Release 1 everywhere.** The six-tool sales assistant is a later release (§5.6). |

---

## §16 — Source map

| Section | Sources |
|---|---|
| Header, precedence, what it replaces | Task instruction (parent agent, 2026-11-21); FR header; Patch precedence note; all source files as listed |
| §1 Vision, scope, honesty rules | FR §1; proposal (latest) Exec Summary / §1 / §10; Patch purpose note |
| §2 Locked baseline | FR §2; Patch A-1/R-01; ADR-PLATFORM-001; phase reports (migrations 008–012); ML arch doc (007 pointer) |
| §3.1 Decided register | FR §3.1 (D-S1–D-A1); Patch §9 (R-01–R-09) |
| §3.2 Open decisions | FR §3.2 (D-V2–D-S3); phase reports (D-O7 confirmed 2026-11-14; D-O8 implemented as none; D-F1 still open; D-S3 unimplemented); user direction 2026-11-15 (D-L1 tension); SPMP R5 (D-L1 tension) |
| §4 Customer journey | FR §5; Patch §3 ADD-1–4; phase reports (build state per step); auth-recovery report (§4.12) |
| §5 Vendor journey | FR §6; Patch §3/§9 (R-06–R-09); sales-assistant plan corrections 1–3; frontend-architecture doc (analytics illustrative — flagged) |
| §6 Notifications | FR §7; Patch ADD-4; phase-2-account report (migration 011) |
| §7 Offers policy | FR §8; Patch C-2/R-05; phase-2-offers report (migration 010; grandfathering; accepted-offers scope) |
| §8 Search, multimodal & ML | FR §9; ML arch doc; Codex ML+UI prompt (2026-11-15); Phase 2B benchmark record (FashionCLIP selection); phase-1 report (P1-1, P1-5, transcription unverified) |
| §9 Data model | FR §10; schema.md §2 (pack table inventory); phase reports (migrations 008–012); ML arch doc ERD |
| §10 Routes | Patch §4 (route map); FR §11.3; phase reports (built routes: `/account`, `/account/offers`); frontend-architecture doc (repo editor route) |
| §11 Design system | FR §11; Patch A-1; design.md §2 (pack values — superseded); user direction 2026-11-14 (Gen Z restyle, colours locked) |
| §12 Out of scope | FR §12; Patch §9; proposal §10.2 exclusions |
| §13 Build state | The 10 phase reports (13–15 Nov 2026) — dates, migrations, verification numbers, blockers; defense deck flags (parent context) |
| §14 Sequence + definition of done | FR §13–§14; Patch §7 (corrected build order) |
| §15 Decision log | All sources as cited per row: proposal PDFs; product-spec; schema; design.md; frontend blueprint; codex prompt; stitch prompts; architecture docs; sales plan; SRS/SPMP/SDD; phase reports |
| §16 Source map | This document's own compilation record |

---

*End of document. Compiled 2026-11-21 from the sources in §16. Anything not in this document is not authoritative. If a new conflict is found, record it in §15 and re-issue this document with a new version and date — do not patch the old documents.*
