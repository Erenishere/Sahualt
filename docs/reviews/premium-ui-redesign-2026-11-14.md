# Premium UI redesign — 2026-11-14

Status: completed and verified on 2026-11-15. Visual work only; no deployment, business API, route, migration or data-flow change is part of this task.

## Audit

1. Playfair Display/DM Sans and italic display copy create an editorial presentation rather than the requested bold modern direction.
2. Global and module styles repeat dimensions and shadows, producing inconsistent controls, cards and spacing.
3. Narrow content caps and generous centered sections underuse available width, especially for operational pages.
4. Product, vendor and metric cards need a clearer image/content/price/action hierarchy and consistent elevation.
5. Responsive layouts need deliberate mobile composition, wrapping and usable controls rather than compressed desktop arrangements.

## Boundaries and verification

The supplied Final Requirements v1.0 and Blueprint Reconciliation Patch were read from the Downloads folder. Existing routes, copy, session handling, tenant boundaries, transcript review, own-store offer restrictions, contact masking, cart/checkout and business state machines are retained. This task's typography instructions supersede only the earlier visual font choice.

The ten locked palette values and existing color-valued design-system custom properties were snapshotted before editing. New styling must reference existing palette variables. Original styling files were saved under ignored `frontend/.next-ui-audit/before-files` to distinguish this work from pre-existing changes.

Verification uses a separate `.next-ui-preview` production build and a temporary frontend on port 3010. Existing running services are not replaced. Browser fixtures are explicitly synthetic and local to Chrome; screenshots demonstrate layout/interaction rendering, not database/model/live-commerce acceptance. Each screen stage requires production build, sequential TypeScript check and browser checks at 1440/768/390/320px. Runtime errors, unknown fixture contracts and viewport overflow fail verification.

## Screen progress

| Stage | Before | After | Verification |
| --- | --- | --- | --- |
| Shared foundation | Serif display, scattered dimensions | Self-hosted Archivo/Manrope, fluid type, spacing/radius/elevation/motion tokens, shared focus/control/card system | Build and standalone TypeScript passed; body font verified in Chrome |
| Homepage | Soft editorial hero and inconsistent cards | Asymmetric forest hero, bold tight display, rectangular photography, clearer category/product/store cards, mobile stack | Build + TypeScript PASS; 4 widths PASS, zero runtime errors/overflow |
| Search/catalog/store | Loose filters and uneven product hierarchy | Compact filter rail, 3-column result cards, full-width store identity, mobile filter disclosure and 2-column catalog | Build + TypeScript PASS; 8 route/width cases PASS, zero runtime errors/overflow |
| Product detail | Disconnected gallery/purchase sections | Framed sticky gallery, strong pricing/variant hierarchy, unified purchase surface and stacked mobile actions | Build + TypeScript PASS; 4 widths PASS, zero runtime errors/overflow |
| Cart/saved | Underused width and loose totals hierarchy | Larger item photography, compact quantities, distinct per-store totals/action zones and responsive saved cards | Build + TypeScript PASS; 8 route/width cases PASS, zero runtime errors/overflow |
| Checkout | Narrow form/summary composition | Full-width stepper, balanced form/sticky quote, mobile stack | Build + TypeScript PASS; 4 widths and address/payment/review transitions PASS; no order submitted |
| Orders/offers/account/auth | Sparse cards, repeated control styles | Full-width order activity, split delivery/payment panels, clearer offer prices, structured account/address forms and asymmetric auth | Build + TypeScript PASS; 32 route/width cases PASS, zero runtime errors/overflow; screenshot-detected primary-button contrast collision corrected and rerun |
| Vendor workspace/editor | Narrow workspace and inconsistent metrics/forms | Full-width shell, bold metrics, dense overview, two-column forms/editor, refined catalog/stock/publication cards, accessible mobile menu | Build + TypeScript PASS; 44 route/width cases PASS; mobile menu/focus PASS; baseline editor overflow fixed with minimum-width and file-input constraints |
| Admin | Sparse overview and inconsistent tables/controls | Shared workspace shell/menu, asymmetric overview panels, stronger metrics, refined filters and contained tables | Build + TypeScript PASS; 12 route/width cases PASS; mobile menu/focus PASS |

Baseline evidence recorded mobile vendor-editor overflow. The first baseline harness also missed a category fixture endpoint; that harness contract was corrected before redesigned stages. An initial redesigned check caught font-variable scope (root tokens referencing body-scoped variables); font variables now live on the document root and the rerun passed. Homepage fixtures remain browser-local and visibly marked in product names; their vendor identity avoids the existing anti-UAT-promotion filter so populated cards can be inspected without altering that filter.

## Typography and tokens

- Archivo 600/700/800/900 replaces the serif display face. Its broad grotesque forms support confident, tightly tracked headlines and tabular metric/price hierarchy.
- Manrope 400/500/600/700/800 replaces DM Sans for readable geometric body text, labels and controls. Both families are self-hosted through `next/font`; the previous runtime Google stylesheet is removed.
- Geist Mono stays for identifiers/code, and the existing Urdu font fallback is preserved. The legacy `--bp-serif` alias now resolves to Archivo; the name is retained to avoid rewriting existing selectors.
- `design-system.css` adds a 4px-based spacing scale, fluid display/title/section sizes, 1600px content width and responsive gutters, 12/18/28px control/card/feature radii, pill controls, palette-derived layered elevation, 160/180ms transitions and a shared easing curve.
- Product/gallery/vendor/metric/form cards share these tokens. Existing palette/status/focus/shadow color tokens remain byte-for-byte identical. The color audit found 16 original color-valued tokens preserved and zero new color literals across edited stylesheets.
- Shimmer loading surfaces, visible focus states and reduced-motion rules are retained/refined. Mobile navigation, filter disclosure, product actions, checkout summaries and form grids have deliberate narrow layouts. Tables keep their data and scroll inside bounded containers.

## Deliberately unchanged

All route paths, authorized link filtering, session/cookie/Argon2id logic, APIs, PostgreSQL schema/migrations, tenant boundaries and request/state handling remain unchanged. Product variant/stock gates, offer rules/timers, cart vendor separation, quote/recovery/idempotency handling, COD versus collected payment, order transitions, review restrictions, contact masking, invoice data and experimental AI labels remain in their existing implementations. No text meaning, product features, dependencies or live catalog records were changed.

The only new runtime component is a shared presentation-only workspace navigation disclosure: it renders the existing authorized children, closes on navigation/Escape and returns focus to its toggle. No authorization or business operation moved into it.

The isolated build flag (`SAHULAT_UI_PREVIEW`) and generated type include are verification infrastructure. Build output/backups are ignored. The temporary port-3010 process belongs to the browser harness and is closed afterward; existing services are not restarted or cut over.

## Verification and limits

Per-stage production builds and standalone `tsc --noEmit --incremental false` checks passed. The existing 38 frontend regression tests passed with zero failures/skips. Three pre-existing vendor-editor `no-img-element` lint warnings remain; no warning suppression or behavior edit was introduced to clear them.

The final aggregate passed **116 responsive checks across 29 routes** at 1440/768/390/320px, plus **27 state/interaction checks**, with zero viewport overflow failures, unknown fixture endpoints or unexpected console/runtime errors. The five HTTP 503 console entries in `expectedNetworkErrors` are deliberately injected error-state fixtures. Browser checks cover primary-action text visibility and the actual Archivo/Manrope font resolution as well as responsive geometry.

State/interaction evidence covers loading/empty/error presentation for home/search/cart, customer/vendor/admin mobile menus, Escape/focus behavior, product selection gating, specifications/hidden tabs, image zoom, image upload selection/removal/invalid-file handling and checkout address/payment/review. No order was submitted and no business mutation was exercised. Additional routes captured after baseline include sign-up, offer detail, vendor invitations and vendor registration.

Final aggregate browser results, state/interaction evidence and the before/after gallery are under `docs/uat/premium-ui/`. The gallery explicitly labels browser fixtures and repeated test photography. These fixtures exercise the actual production frontend and existing API response shapes without database writes; they do not establish live API/database/payment/model acceptance. No deployment was performed.

Reproduce from the repository root:

```powershell
powershell.exe -NoProfile -File frontend/tests/verify-premium-ui.ps1 -Stage all
node frontend/tests/render-premium-ui-report.cjs
```
