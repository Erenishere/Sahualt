# Vendor platform plan V1

Review date: 2026-11-08. Status: proposed product and delivery plan; no application behavior or database schema changed by this review.

## Implementation progress

The initial vendor release now includes an authoritative public store endpoint/page,
server-side storefront filtering and pagination, catalog-backed settings independent
of commerce availability, a store setup checklist, product readiness diagnostics,
owner/manager pause/archive/return-to-draft controls, per-section dashboard errors,
role-aware navigation, and owner-controlled team membership management.

Invitations deliberately target existing active Sahulat accounts. Recipients accept
in their authenticated Invitations page within seven days; no email or bearer link
is sent. Owner memberships cannot be changed through this workflow. The existing
membership table supplies the workflow; no schema migration was introduced.

Local commerce/admin capabilities can be added using
`scripts/bootstrap-local-vendor.ps1 -Apply -EnsureCapabilities`; this preserves
existing user and reader credentials. Updated capability grants must be applied
before deploying the new settings/team/lifecycle writes.

Validation: backend unit/API tests, opt-in real HTTP smoke
`scripts/verify-vendor-platform.py --apply --demo`, and
`frontend/tests/vendor-platform.browser.cjs` cover public identity, settings,
readiness, invitations, staff restrictions, owner protection, revocation and
section-level service errors. Smoke drafts are archived and test memberships revoked.
The real HTTP check uses existing protected local demo credentials without printing
them. It creates a clearly labelled development recipient account; it does not
alter real stock or publish an evaluation fixture.

Still outside this release: logo/banner uploads and policy persistence, custom slug
redirects, public account verification/recovery, complete shipping/returns/collection
workflows, general notification delivery, stock-adjustment history, provider payments
and payouts. The original backlog below is retained; its baseline column describes
the review snapshot, not a declaration that every story is now complete. A complete
real-stock order/fulfillment journey remains a separate acceptance gate.

## 1. Recommendation and scope

Treat each vendor as a managed store within Sahulat AI. Customers visit `/shop/{slug}`; authorized store members operate `/vendor`. A store is the existing `catalog.vendors` record, not a second seller database or a separate application. A user account can hold memberships in multiple stores, as the current model already permits.

The FYP should demonstrate one complete, reliable journey: register a store, obtain approval, complete its profile, create a product with variants and images, set genuine inventory, publish it, find it through customer search, receive an offer/order, fulfill it, and inspect supported business facts. Branded pages alone do not complete this journey.

Keep the current Next.js / ASP.NET / PostgreSQL architecture. Reuse catalog, inventory, commerce, audit, and outbox structures. Keep Python responsible for model inference; it does not own stores, pricing, stock, authorization, or order decisions.

Recommended initial business defaults:

- One public storefront per vendor identity; shared marketplace checkout and navigation.
- One accountable owner at store creation, with the existing manager/staff/viewer roles available through controlled membership management.
- Preserve multiple memberships and store switching. A self-service multi-store creation product is not required for the FYP.
- Cash on delivery and one vendor per order remain the initial checkout contract.
- No commissions, payouts, subscriptions, custom domains, courier integrations, or automatic vendor settlements in the initial slice.
- Keep customer voice-language selection separate from vendor dashboard localization and vendor-assistant language support.

## 2. Evidence and proposal comparison limits

The original submitted proposal/DPOC document was not present in the reviewed checkout. The user authorized proceeding with checked-in material. Therefore, proposal alignment below means alignment with these repository scope/requirements documents, not a certified comparison to the original submission:

- [FYP scope](../fyp/scope.md) and [modules](../fyp/modules.md).
- [Functional requirements](../requirements/functional-requirements.md).
- [Vendor Business Assistant implementation plan](vendor-business-assistant-implementation-plan.md).
- Layer READMEs and the implementation sources referenced below.

Evidence labels:

- **CODE:** verified by reading the current implementation. This does not establish successful deployment or complete workflow testing.
- **RUNTIME:** directly checked in the current local setup.
- **GAP:** a complete corresponding workflow/API was not found in the reviewed routes and services.
- **PROPOSED:** a recommendation, not an implemented feature or a confirmed original-proposal commitment.

No arbitrary completion percentage is assigned. Existing docs contain older status statements and cannot be treated as the implementation inventory.

## 3. Proposal-to-implementation matrix

| Capability | Repository requirement | Current evidence | Recommendation |
| --- | --- | --- | --- |
| Store identity and membership | Vendor catalog and isolated vendor workspace | CODE: vendor entity, memberships, roles, active-store selector | Keep the model; complete member-management workflows |
| Public vendor store | Natural extension of vendor commerce; original proposal detail unavailable | CODE: `/shop/{slug}` renders vendor-filtered products | Add an authoritative public store profile, branding and policies |
| Registration and approval | Identity and administration modules | CODE: development-only registration creates pending user/store/owner membership; admin approval exists | Add application status/rejection/resubmission and real verification before public onboarding |
| Catalog authoring | Explicit vendor catalog/listings scope | CODE: drafts, edits, variants, images, category/attributes, commercial settings and publish guards | Add coherent editor progress, safe pause/archive and operational validation |
| Inventory | Catalog/stock and checkout foundation | CODE: stock setter and reservation-aware checks | Add understandable available/reserved/unknown states, adjustment reasons and search readiness |
| Offers | Explicit offers/orders scope | CODE: backend and frontend accept/counter/reject workflows | Verify expiration, concurrency, negotiated checkout and pagination together |
| Orders and COD | Explicit commerce scope | CODE: checkout, snapshots, reservations, order transitions, connected vendor screens | Configure local capabilities and prove a complete order journey |
| Analytics | Later commerce-backed capability | CODE: 7/30/90-day analytics, grouped currencies, completed+paid criteria | Label definitions accurately; do not imply profit, conversion or reconciled net revenue |
| Business assistant | Explicit vendor-only read-only assistant | CODE: deterministic catalog/stock/publication questions with evidence | Preserve read-only boundary; extend only against validated data |
| Multimodal discovery | Explicit customer search scope | RUNTIME: real FashionCLIP text/image multimodal request returns 200 | Give vendors indexing and eligibility diagnostics; accuracy remains separately evaluated |
| Team invitations | Not explicit in reviewed high-level module list | GAP: role data exists; invitation/member management routes not found | Add a small owner-controlled flow; no new role hierarchy |
| Shipping and returns | Necessary operational policy; proposal detail unavailable | GAP: delivery snapshots exist, but full shipping/returns management does not | Define minimal delivery policy and exceptions before launch; automate later |
| Notifications/support | Proposal detail unavailable | GAP: complete vendor-facing workflows not found | Begin with persisted in-app operational notifications and a basic support path |
| Online payments/payouts | Provider integration is a future gate | CODE: payment/refund event schema foundations; no complete provider workflow found | Defer until order, collection and reconciliation semantics are approved |

Important documentation drift: functional requirements still call commerce UI preview adapters, but `vendor-workspace.tsx` calls `vendor-api.ts`, which calls actual backend commerce routes. Requirements also describe older image/voice boundaries. Update those statements against evidence after implementing the agreed roadmap; do not silently change FYP commitments.

## 4. Concrete current gaps and risks

1. **Storefront identity is inferred from products.** `StorePage` loads at most 50 products and uses the first product's vendor name, with a slug fallback. An empty legitimate store and an unknown slug are not distinguished by an authoritative store lookup. Branding currently uses a product image. Add a public profile endpoint and real 404/empty/suspended handling.
2. **The store page claims verification unconditionally.** Its `VERIFIED VENDOR STOREFRONT` label is static. Show a badge only when a backend-defined verification decision supports that claim. Approval to operate and independent identity/business verification must not be conflated.
3. **Store filtering operates on the first page.** Store name search/category/stock filtering is client-side over the initial 50 products. The stock filter does not explicitly exclude unknown stock. Move filtering/pagination to server contracts; confirmed in-stock must mean a positive available quantity.
4. **Basic settings depend on commerce configuration.** `PostgresVendorSettingsStore` uses `CommerceDataSource`. Local runtime configuration has catalog credentials but no commerce/admin credentials, so routes can exist while settings, orders or analytics remain unavailable. Decouple profile management from optional commerce capabilities, or explicitly document/provision the dependency before claiming readiness.
5. **Local data cannot demonstrate a successful purchase.** RUNTIME snapshot: 400 draft products, 21 published products, zero published products meeting confirmed positive-stock eligibility. Visual index: 21 ready images and 2,094 failed. These are local diagnostic counts, not platform-wide KPIs. Audit failures by real versus fixture provenance; do not publish fixtures or invent inventory to populate results.
6. **Some errors appear as empty business data.** The dashboard catches failed orders/offers calls as empty arrays and profile failure as null. Distinguish unavailable, empty, loading, and stale sections; a failed service must not tell a vendor they have no orders.
7. **Workspace navigation is not the final permission policy.** Header links are visible across membership roles. Hide/disable unauthorized actions for clarity while enforcing every permission on the server. Inventory/listing legacy pages already redirect to catalog; keep one working implementation.
8. **Lifecycle states exceed available actions.** Schema includes paused/archived product states, but reviewed catalog controller exposes publication without a corresponding complete product pause/archive workflow. Do not claim full lifecycle management from an enum alone.
9. **Delivery and collection are simplified.** Checkout currently writes zero delivery charge. Moving a COD order to completed also sets payment status to paid. This is an implementation assumption, not independent proof of courier remittance or financial settlement.
10. **Metrics require clearer labels.** Current revenue uses completed+paid order totals, grouped by currency, filtered by order placement time. It does not reconcile net revenue against refunds or compute profit. `ordersCompleted` is also constrained by paid status. Publish these definitions or change the metrics through an approved contract.
11. **Team management is a data foundation, not a completed feature.** Pending registrations get generated vendor slugs; settings show the slug read-only. Member invites, last-owner protection and controlled slug changes need their own workflows.
12. **Operational mutation authorization needs targeted review.** Include lazy offer-expiration processing in tests: authorization must cover maintenance side effects as well as returned rows. This is a review target, not a claim that an exploit was reproduced.

## 5. Store and membership model

Keep four distinct lifecycles rather than a single ambiguous active flag:

| Object | Current or proposed states | Meaning |
| --- | --- | --- |
| Vendor/store | Existing `pending`, `active`, `suspended`, `archived` | Platform authorization to operate |
| Membership | Existing `pending`, `active`, `suspended`, `revoked` | A particular user's rights within a store |
| Product | Existing draft/published/paused/archived concepts | Catalog authoring and exposure lifecycle |
| Listing/inventory/index | Existing commercial status, stock balance and embedding status | Whether a specific variant can be purchased and found |

PROPOSED onboarding progress: account verification, application submitted, review decision, store profile complete, first product complete, actual inventory entered, first product published, image indexed. Track this as a checklist/projection; do not replace store status with eight extra business states. Rejection reasons and resubmission history need an approved application-review record rather than overloading `suspended`.

A public store should have display name, stable unique slug, description, logo, banner, public support channel, dispatch/service region, delivery promise, and return policy. Keep private pickup/return addresses, business contacts and verification documents out of the public DTO unless explicitly designated public. Show rating/follower/sales badges only if a real underlying workflow exists.

An active empty store remains a real store with an informative empty state. Unknown slugs return 404. Suspended/archived stores cannot expose purchase actions or customer data; preserve required order/support access under an explicit lifecycle policy. Vacation mode is a later sales-control setting, not equivalent to platform suspension.

## 6. Recommended role matrix

This is the target policy; entries marked as proposed must be implemented and tested. Existing code grants staff offer decisions and order transitions, so reducing those permissions later is a product change.

| Action | Owner | Manager | Staff | Viewer |
| --- | --- | --- | --- | --- |
| Catalog/stock read and catalog assistant | Yes | Yes | Yes | Yes |
| Create/edit products, images, prices, stock | Yes | Yes | Yes | No |
| Publish, pause or archive products | Yes | Yes | No | No |
| Read operational orders/offers, access necessary fulfillment details | Yes | Yes | Yes | No |
| Respond to offers and fulfill orders | Yes | Yes | Yes | No |
| Read financial analytics | Yes | Yes | No | No |
| Edit normal store profile and operating policy | Yes | Yes | No | No |
| Invite/revoke members or change roles | Yes | No initially | No | No |
| Transfer ownership or request store closure | Yes, verified confirmation | No | No | No |

Platform admins are a separate audited role: approve/suspend stores and handle escalations, without silently impersonating owners. Define explicit support access to existing orders before implementation. Do not expose customer addresses to viewers or include them in assistant evidence.

Enforce user + vendor + membership + capability on each request and transaction. Reauthorize evidence URLs and uploads. A browser-selected vendor ID is a preference, never authorization. A store switch clears previous store data, cancels/ignores pending responses, and discards or confirms unsaved edits before switching. Never remove the last active owner; role changes require stronger reauthentication where account recovery is involved.

## 7. Vendor workspace and customer storefront

| Area | Main responsibilities | Delivery priority |
| --- | --- | --- |
| Overview `/vendor` | Setup checklist, pending offers, open orders, stock issues, indexing failures, real service status | P0 |
| Catalog `/vendor/catalog` | Search/filter drafts and published products, editor, variants, images, attributes, publish diagnostics, pause/archive | P0 |
| Inventory | Start as a catalog view/tab: available, reserved, on-hand, unknown, adjustment action/history | P0 core; P1 history |
| Store `/vendor/settings` | Public profile, media, preview, stable URL; separate private operational information | P0 profile; P1 media/policies |
| Offers `/vendor/offers` | Pending/countered decisions, expiry, order linkage and safe retries | P0 existing-path verification |
| Orders `/vendor/orders` | Status filters, dedicated detail/timeline, packing/delivery details, permitted transitions | P0 core; P1 exceptions |
| Analytics `/vendor/analytics` | Defined period/currency/status metrics; no invented sales | P1 |
| Assistant `/vendor/assistant` | Supported operational questions, evidence, freshness and unsupported requests | P0 preserve; P1 measured extensions |
| Team `/vendor/team` | Invitations, roles, revocation, last-owner safety | P1 |
| Delivery/returns | Begin as store settings sections; service regions, charges, return policy and manual support | P1 policy; P2 automation |
| Notifications/activity | Durable task notifications and authorized operational history | P1 |
| Support | Store-scoped requests and escalation status | P1 minimal; P2 full case management |
| Customer `/shop/{slug}` | Real store profile, policy summary, paginated eligible products, search/filter and product links | P0 |

Every screen requires loading, empty, error/retry, permission-denied and successful-save states; long operations need progress. Phone layouts and keyboard use must work. Do not create decorative pages whose only content is a title. Preserve existing catalog/detail components and shared shell.

## 8. User stories and acceptance criteria

Priorities: **P0** completes the existing FYP commerce loop; **P1** makes the store manageable and trustworthy; **P2** follows after that loop is validated. Status below describes the current baseline, not completion of the acceptance criteria.

### Onboarding and identity

| ID / priority | User story | Acceptance criteria | Baseline |
| --- | --- | --- | --- |
| V01 P0 | As a seller, I can apply for a store so I can sell on Sahulat AI. | Validated application; no automatic publication; confirmation and persistent status; duplicate-safe submission. | Development registration exists |
| V02 P0 | As an admin, I can approve or return an application with a reason. | Authorized audited decision; owner access activated consistently; rejection/resubmission explained; approval is not a false verification badge. | Approval exists; review UX incomplete |
| V03 P0 | As a member, I can log in and see only my authorized stores. | Active membership checked server-side; revoked/suspended access denied even with an older session. | Auth/membership code exists |
| V04 P0 | As a member of two stores, I can switch store safely. | Clear store identity; no stale rows, form submissions or responses from the prior store; cross-vendor requests denied. | Selector exists |
| V05 P1 | As an owner, I can recover access securely. | Verified recovery flow, expiring single-use token, session revocation and no account enumeration. | Complete recovery flow not found |

### Store identity and presentation

| ID / priority | User story | Acceptance criteria | Baseline |
| --- | --- | --- | --- |
| V06 P0 | As an owner/manager, I can maintain my public store profile. | Name/description saved independently of optional order services; public/private fields separated; unauthorized changes denied. | Basic settings exist; commerce dependency |
| V07 P0 | As a customer, I can visit a store's stable URL even when its catalog is empty. | Authoritative public profile; unknown store 404; suspended store cannot sell; empty state does not invent vendor facts. | Product-derived storefront |
| V08 P1 | As an owner, I can choose a readable unique store slug. | Reserved names/uniqueness enforced; controlled changes; old URL redirects; no ownership change through slug edits. | Generated slug; read-only settings |
| V09 P1 | As an owner/manager, I can upload store logo/banner and preview the result. | Validated bounded files; safe storage; fallback presentation; no private paths leaked; draft preview access authorized. | Store branding workflow absent |
| V10 P1 | As a customer, I can read delivery, support and return terms before ordering. | Actual store/platform terms shown; private pickup data hidden; relevant order policy snapshot retained. | Full policy management absent |

### Catalog, stock and discovery

| ID / priority | User story | Acceptance criteria | Baseline |
| --- | --- | --- | --- |
| V11 P0 | As staff, I can save and resume a product draft. | No public visibility before publication; validations and errors preserve valid work; scoped authorized reads/writes. | Draft/create/edit code exists |
| V12 P0 | As staff, I can create distinct variants and listing prices. | Unique variant identity; currency/price validation; size/color/category attributes; exact purchased listing retained. | Variant/commercial APIs and editor exist |
| V13 P0 | As staff, I can upload and remove product images safely. | Correct type/bytes/dimensions; ownership checks; deliberate primary-image rule; removing the last eligible image updates readiness. | Upload/archive code exists |
| V14 P0 | As an owner/manager, I can publish a complete product. | Backend rechecks category, required attributes, image, variant and listing; concrete blockers; audit; no client-side bypass. | Publication guard exists |
| V15 P0 | As staff, I can enter real stock without overselling reserved units. | Available = on-hand minus reserved; unknown distinct from zero; concurrent last-unit checkout protected; conflict/retry behavior. | Balance/reservation checks exist |
| V16 P0 | As a vendor, I can understand why a product is not purchasable or searchable. | Separate publication, stock, visibility, image-index and model-service indicators; authorized error detail; clear next action. | Publication diagnostics exist; combined readiness absent |
| V17 P0 | As a customer, I can find the eligible variant by image/text and enter its product page. | Uses live image index; eligible stock filters; no fixture leakage; exact listing identity; image failure does not invent matches. | Real combined search verified locally; zero eligible stock |
| V18 P0 | As an owner/manager, I can pause or archive a product safely. | Disappears from discovery; future purchase denied; prior orders retain snapshots; explicit restore rules. | States exist; full actions missing |
| V19 P1 | As an owner, I can trace inventory adjustments. | Actor/time/reason and quantity change recorded; reservations preserved; authorized history access. | Stock setting exists; complete adjustment workflow absent |
| V20 P1 | As staff, I can import many products with a validation preview. | Row-level errors; explicit apply; duplicate handling; bounded images/jobs; no automatic fixture publication. | Full user import workflow absent |

### Offers, fulfillment and customer handling

| ID / priority | User story | Acceptance criteria | Baseline |
| --- | --- | --- | --- |
| V21 P0 | As a vendor, I can enable offers for my store and selected listings. | Effective eligibility respects store+listing switches; invalid/expired offers rejected; UI reflects configuration. | Store/listing settings exist |
| V22 P0 | As staff, I can accept, reject or counter a customer's offer. | Current-state/concurrency check; expiry visible; correct negotiated price at checkout; acceptance alone does not promise stock reservation unless contract says so. | Connected workflow exists |
| V23 P0 | As staff, I can see and fulfill only my store's orders. | Store-scoped list/detail; necessary customer delivery fields only; timeline and allowed next actions; invalid transitions rejected. | Lists/transitions exist; richer detail needed |
| V24 P0 | As a customer/vendor, retrying checkout cannot create duplicate orders. | Same idempotency key+payload returns same outcome; conflicting payload rejected; inventory and accepted offer handled atomically. | Backend foundation exists |
| V25 P0 | As staff, I can cancel an eligible order and release its reservation. | Correct state restrictions; one release only; customer-facing reason/status; no post-shipment silent cancellation. | Core cancellation exists |
| V26 P1 | As staff, I can record dispatch information and handle delivery exceptions. | Validated tracking/manual carrier detail; timestamps; failed/refused delivery policy; truthful customer updates. | Status transition exists; complete dispatch workflow absent |
| V27 P1 | As an owner/manager, I can distinguish delivered COD from collected/remitted money. | Document cash collection evidence, remittance source and reconciliation; no automatic financial settlement claim from shipping status. | Completion currently marks COD paid |
| V28 P1 | As a customer/vendor, I can request and review a return. | Policy eligibility; reason/evidence; decision trail; inspection before restocking; refund/credit only through approved money workflow. | Refund-event foundation only |
| V29 P1 | As a vendor, I receive actionable operational notifications. | Order/offer/indexing/stock events; authorized durable inbox; read state; no duplicate storm; bounded retry for external delivery. | Outbox foundation; full inbox absent |

### Team, reporting and assistance

| ID / priority | User story | Acceptance criteria | Baseline |
| --- | --- | --- | --- |
| V30 P1 | As an owner, I can invite a colleague with an existing role. | Single-use expiring invite; intended account verification; no arbitrary owner assignment; cross-store isolation. | Membership data only |
| V31 P1 | As an owner, I can change/revoke a member's access. | Last-owner guard; permission changes effective next request; audited decision; no staff self-escalation. | Complete management flow absent |
| V32 P0 | As a vendor, my overview distinguishes zero work from a failed service. | Per-section loading/error/retry; real counts; no empty-array fallback presented as no orders. | Dashboard exists; error masking remains |
| V33 P1 | As an owner/manager, I can view defined sales/offer metrics. | Period basis and currency visible; source statuses documented; zero versus unavailable distinguished; refund/collection limitations stated. | Analytics API and UI exist |
| V34 P0 | As a member, I can ask catalog/stock/publication questions and open evidence. | Deterministic supported intents; current store authorization; timestamp/source links; unsupported claims explicitly declined. | Assistant exists |
| V35 P2 | As an owner, I can ask about sales only after those metrics are validated. | Same owner/manager reporting permissions; deterministic metric service; no profit/conversion without cost/traffic data; evidence and period. | Read-only catalog assistant intentionally excludes this |
| V36 P1 | As a vendor, I can see who changed important store data and ask for help. | Authorized activity history; no credentials/irrelevant PII; store-scoped support issue with status and responsible operator. | Audit structures exist; complete surfaces absent |
| V37 P2 | As an owner, I can temporarily stop new orders or close the store safely. | Defined effect on existing orders, offers and listings; no erasure of business history; reopening/closure authorization. | Platform status controls are not a vacation workflow |

## 9. Workflow contracts

### Publication, purchase and search readiness

Show three distinct outcomes: **published**, **purchasable**, and **indexed for visual search**. A published product may still have unknown inventory; a purchasable listing can temporarily lack a ready image embedding. Indexing failure should not block ordinary catalog editing or silently produce stale visual matches. Readiness should list reasons and link directly to the responsible editor field.

Expose current facts through an extension of the existing authorized publication/detail read model. Suggested fields: publication blockers, eligible listing count, available stock state, active image count, ready/pending/failed image counts, sanitized failure code, observed time. Do not return storage credentials or raw exception messages. Retry only failed authorized images with bounds; do not regenerate embeddings for price-only changes.

### Offers and orders

Retain the current states and transitions unless a contract change is explicitly accepted:

```text
Offer: pending -> accepted / rejected / countered / withdrawn / expired
       countered -> accepted / rejected / withdrawn / expired
       accepted -> converted when checkout succeeds

Order: placed -> confirmed -> processing -> shipped -> completed
       cancellation allowed only from approved pre-shipment states
```

The offer sequence above is a product-level summary; freeze the complete actor/action/state matrix against `CommerceRules` and store methods before extending it. Do not interpret it as evidence that every arrow has been tested.

An order contains immutable item/price/currency snapshots and belongs to one vendor. Final checkout rechecks stock and current commercial facts; UI buttons and old offers cannot bypass that transaction. Define reservation cancellation/expiry/release policy and verify cleanup execution. Shipment, delivery, payment collection, refund and payout are separate facts even if the first COD implementation currently collapses some of them.

### Store approval and suspension

Pending sellers need an application-status experience before normal active-store gates. Activation must consistently update the approved store, applicant and intended owner membership; future unrelated pending invitations must not be indiscriminately activated. Suspension immediately stops new public sales and operational data access according to the approved policy. Define who handles existing orders and customer support during suspension.

## 10. APIs and data changes to consider

Extend existing controllers/services; paths below are proposed, not claims about current APIs:

| Contract | Suggested location | Data approach |
| --- | --- | --- |
| Public store profile | `GET /api/v1/stores/{slug}` | Read safe fields from canonical vendor/profile; valid empty stores supported |
| Store catalog | Extend existing products endpoint with vendor + server-side filters/cursor | Reuse eligible-listing SQL; authoritative store lookup determines 404 |
| Store profile/media/policy updates | Existing vendor settings contract and scoped media operations | Reuse media store; additive profile/policy fields or related records only after design approval |
| Product pause/archive/readiness | Existing vendor catalog controller | Explicit authorized lifecycle actions; existing stock/index facts; preserve historical snapshots |
| Team list/invites/role changes | Vendor-scoped team endpoints | Reuse memberships; minimal invitation record with hashed expiring token |
| Fulfillment detail/history | Existing vendor commerce routes | Add order detail/events and dispatch facts, not a second order aggregate |
| Inventory history | Catalog/inventory read/write services | Append actor/reason/delta or before/after facts transactionally with stock change |
| Notifications | Vendor-scoped inbox | Reuse outbox as event source; add inbox/delivery tracking only when consumed |
| Returns/collection | Separate contracts under commerce | Approve lifecycle and money rules before additive migrations |

Do not precreate every possible table. Prefer extending existing capability roles over giving runtime users broad database ownership. Do not make store settings depend on order-writing availability. Keep media bounded and validate decoded content; UI extension/type checks alone are insufficient. Paginate lists with stable cursors; do not present the first 50 rows as store totals. Protect concurrency with transactional predicates/versions and return actionable conflicts.

## 11. Delivery order and acceptance gates

| Phase | Work | Exit evidence |
| --- | --- | --- |
| A — Complete the current baseline | Configure dedicated commerce/admin capabilities; verify actual auth and role flows; fix masked dashboard errors; reconcile stale requirements | Real vendor can open the appropriate workspace; service-unavailable is distinct from no data; cross-vendor/role cases pass |
| B — Make a real store | Authoritative public profile; empty/unknown/suspended states; basic settings independent of optional commerce; onboarding checklist | Owner saves profile; customer visits same store before/after first product; no fabricated verification badge |
| C — Finish catalog-to-search | Pause/archive; clear stock/variant editor; publication+purchasability+index diagnostics; repair authorized real image failures | A consented real vendor product with actual stock is published, indexed, found and opened at the exact listing; fixtures stay bounded |
| D — Prove offers and COD orders | Full offer-to-checkout-to-fulfillment path; retry/idempotency and stock conflicts; order detail/timeline; documented delivery/collection policy | One complete reconciled order journey plus cancellation, stale offer and last-unit concurrency scenarios |
| E — Make daily operations manageable | Team invites/revocation, store branding/policies, notifications, adjustment history and supported analytics | Roles demonstrably enforced; real operational tasks visible; metric definitions and limitations shown |
| F — Add approved advanced capabilities | Returns automation, courier/provider integrations, settlement, evaluated assistant sales extensions, multilingual vendor UX | Separate contracts, data sources, failure tests and measurable operational evidence per capability |

These are dependency stages, not calendar estimates. Estimate after inventorying existing tests, available developers and the final proposal deadline. Do not expand the FYP to enterprise ERP before phases A–D work together.

## 12. Required test and review matrix

| Area | Critical cases |
| --- | --- |
| Authorization | Every object belongs to current vendor; other-store IDs/filenames/offer/order IDs denied; viewer/staff cannot escalate; old sessions lose revoked rights |
| Onboarding | Duplicate applications, approval consistency, rejection/resubmission, pending member access and last-owner protection |
| Storefront | Existing empty store, unknown/suspended slug, no private fields, truthful badge, renamed slug redirects, cursor/filter correctness |
| Catalog/media | Required category attributes, variant ownership, valid decoded files, oversized/invalid content, primary-image removal, publish/pause/archive races |
| Inventory | Unknown vs zero, reserved > requested balance, concurrent last unit, stale edit conflicts, adjustment history and cancellation release |
| Search | Ready/stale/failed embeddings; in-stock eligible variant; model outage; metadata-only price update; fixture isolation; real text+photo request |
| Commerce | Expired/stale offers, double decisions, negotiated price snapshot, idempotent checkout, forbidden transition, duplicate cancel, COD collection assumptions |
| Analytics | Currency separation, period boundary/time zone, placement vs completion basis, refunds/collection limits, no unauthorized customer/financial data |
| Frontend | Store switch during in-flight request, role-appropriate navigation, phone viewport, keyboard/dialog operation, failed service vs empty state |
| Operations | Fresh install and upgrade; approved grants; backups/restoration; bounded retries; no secrets in logs; readiness beyond listener/HTTP 200 |

Planning verification performed for this document: targeted repository inspection and read-only local configuration/database checks. No new authenticated vendor browser/commerce tests were executed as part of this planning task. Earlier session evidence established successful attribute/index database smokes and real text+image search; it does not establish the full vendor journey.

## 13. Decisions and scope-control checklist

Recommended defaults above allow implementation planning to proceed. Confirm these before coding the corresponding features:

1. Original proposal commitments: reconcile this matrix against the final submitted document when available.
2. Seller eligibility and verification: what approval asserts, evidence retained, reviewer responsibility and public badge wording.
3. Store identity: self-service slug changes and redirects; whether more than one owned store is allowed at initial launch.
4. Team authority: owner-only invitations initially; keep staff operational powers or approve a narrower policy.
5. Delivery: supported regions, vendor/platform responsibility, fee policy and estimated dispatch promises. Zero shipping must be deliberate, not an unnoticed implementation constant.
6. COD collection: who records cash, how remittance is reconciled, and which metric can be called collected revenue.
7. Returns: manual support first versus self-service cases; restock/refund approval responsibilities.
8. Language scope: vendor UI, vendor-entered catalog content, assistant intents and customer ASR are separate acceptance decisions.
9. Launch versus FYP demonstration: verification, recovery, production storage, abuse controls and operational readiness cannot be implied by a local demo.

## 14. Source map and external grounding

Key implementation evidence:

- [Vendor workspace](../../frontend/src/components/vendor-workspace.tsx), [vendor API client](../../frontend/src/services/vendor-api.ts), [vendor header](../../frontend/src/components/vendor-header.tsx), [store switching](../../frontend/src/hooks/use-active-vendor.ts).
- [Public storefront implementation](../../frontend/src/components/customer-shop.tsx), [catalog editor](../../frontend/src/app/vendor/catalog/page.tsx), [product detail editor](../../frontend/src/app/vendor/[vendorId]/products/[productId]/page.tsx).
- [Vendor catalog controller](../../backend/src/SahulatAI.Api/Controllers/VendorCatalogController.cs), [commerce controller](../../backend/src/SahulatAI.Api/Controllers/VendorCommerceController.cs), [settings controller](../../backend/src/SahulatAI.Api/Controllers/VendorSettingsController.cs).
- [Membership authorization](../../backend/src/SahulatAI.Infrastructure/Persistence/PostgresVendorAccessReader.cs), [settings persistence](../../backend/src/SahulatAI.Infrastructure/Persistence/PostgresVendorSettingsStore.cs), [commerce persistence/metrics](../../backend/src/SahulatAI.Infrastructure/Persistence/PostgresCommerceStore.cs), [stock writer](../../backend/src/SahulatAI.Infrastructure/Persistence/PostgresListingStockWriter.cs).
- [Registration](../../backend/src/SahulatAI.Infrastructure/Persistence/PostgresVendorRegistrationWriter.cs), [admin status changes](../../backend/src/SahulatAI.Infrastructure/Persistence/PostgresAdminStore.cs), [canonical vendor/membership schema](../../ml-pipeline/database/migrations/20260910_001_catalog_core_v1.sql).

External references ground specific recommendations; they are not Sahulat requirements or a recommendation to adopt another platform:

- [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html): deny by default, least privilege, and permission validation on each request support the proposed membership/capability rules.
- [Shopify inventory-state documentation](https://help.shopify.com/en/manual/inventory-and-locations/fundamentals/inventory-states): distinguishes on-hand, available and committed stock. This supports explicit operational stock states; Sahulat should retain its own simpler reservation contract.
- [Shopify product-status documentation](https://help.shopify.com/en/manual/products/product-status): illustrates explicit publishing/lifecycle states. Sahulat should complete its existing states rather than copy Shopify's entire feature set.
