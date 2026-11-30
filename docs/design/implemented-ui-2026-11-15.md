# Sahulat UI Design System

Version: premium marketplace redesign, November 2026.

This document describes the implemented visual system for the customer marketplace, vendor workspace and admin area. It is a design reference for extending the existing UI, not a proposal for new product behavior.

## 1. Design direction

**Premium contemporary commerce:** bold grotesque typography, image-led merchandising, asymmetric composition, crisp controls and restrained soft elevation. The Gen Z character comes from confident scale, tight tracking, expressive green surfaces and selective coral emphasis.

The approach is **token-based, component-driven styling within the existing application**. It combines a shared CSS design system with scoped CSS Modules. Next.js 15.5, React 19 and Tailwind 4 remain the application stack; the visual implementation primarily uses semantic CSS classes and custom properties rather than a new component library.

Design vocabulary:

| Term | Meaning in Sahulat |
| --- | --- |
| Visual hierarchy | Headline, supporting copy, product identity, price and action have distinct emphasis |
| Asymmetric composition | Unequal columns create rhythm, especially in the homepage hero and admin overview |
| Image-led cards | Product photography leads; identity, price, availability and action follow |
| Surface elevation | Borders and layered shadows distinguish cards from the ivory canvas |
| Progressive disclosure | Existing mobile menus, filters, dialogs and checkout steps reveal relevant controls |
| Responsive composition | Layouts reorganize for narrow screens instead of scaling down desktop arrangements |
| Micro-interactions | Short hover lifts, image scaling and control transitions provide feedback |

Avoid serif display typography, oversized empty center columns, decorative complexity and invented merchandising content. Available data determines what appears; sparse or unavailable data keeps its honest empty/error state.

## 2. Source of truth

| Concern | Implementation |
| --- | --- |
| Palette, type, spacing, surfaces, shared controls and customer screen styling | [design-system.css](../../frontend/src/app/design-system.css) |
| Font loading, CSS imports and root font variables | [layout.tsx](../../frontend/src/app/layout.tsx) |
| Existing homepage/auth composition | [home.css](../../frontend/src/app/home.css) |
| Existing global/commerce foundation | [globals.css](../../frontend/src/app/globals.css), [commerce.css](../../frontend/src/app/commerce.css) |
| Vendor overview, orders, analytics, settings and team styling | [vendor-workspace.module.css](../../frontend/src/components/vendor-workspace.module.css) |
| Vendor catalog | [vendor-catalog.module.css](../../frontend/src/app/vendor/catalog/vendor-catalog.module.css) |
| Vendor product editor | [product-detail.module.css](../../frontend/src/app/vendor/[vendorId]/products/[productId]/product-detail.module.css) |
| Admin | [admin-workspace.module.css](../../frontend/src/components/admin-workspace.module.css) |
| Shared vendor/admin mobile navigation disclosure | [workspace-navigation.tsx](../../frontend/src/components/workspace-navigation.tsx) |

`design-system.css` is imported after the other global styles to provide the shared visual foundation. Screen modules provide scoped refinements. Reuse these existing layers and components when extending a page.

## 3. Locked color theme

These ten theme values are immutable. Use the existing variables; do not introduce replacement shades or a second palette.

| Color | Hex | CSS variable | Role |
| --- | --- | --- | --- |
| Forest green | `#073A30` | `--green-900` | Brand, navigation, primary actions, headings, feature surfaces |
| Hover green | `#103B2C` | `--green-800` | Primary hover and secondary green surfaces |
| Pale green | `#E3EFE8` | `--green-100` | Selected surfaces, supporting badges, table headers |
| Coral | `#ED704E` | `--orange` | Accents, emphasis and selected decorative details |
| Dark coral | `#D14E2B` | `--orange-dark` | Stronger coral emphasis and existing text actions |
| Ivory | `#F8F5ED` | `--cream` | Page canvas and subtle inset surfaces |
| White | `#FFFFFF` | `--card`, alias `--white` | Cards, forms, panels and inverse text |
| Ink | `#1A1A1A` | `--ink` | Primary body text |
| Muted grey | `#6B7280` | `--muted` | Secondary copy, metadata and hints |
| Warm border | `#E7E0D6` | `--line` | Dividers, input borders and surface outlines |

The source uses equivalent lowercase hex values and `#fff` for white. Keep those source values unchanged. Existing semantic status colors, focus-ring values and shadow colors also remain unchanged; they are compatibility tokens, not a palette to expand.

Aliases such as `--brand`, `--green`, `--navy`, `--paper`, `--surface` and `--accent` resolve to existing tokens. New translucent effects derive from the palette through alpha/color mixing; they must not add new opaque theme colors.

## 4. Typography

| Use | Family | Loaded weights | Intent |
| --- | --- | --- | --- |
| Headlines, prices and large metrics | **Archivo** | 600, 700, 800, 900 | Broad grotesque forms; confident display hierarchy |
| Body, labels, navigation and controls | **Manrope** | 400, 500, 600, 700, 800 | Clean geometric forms; readable compact UI |
| Code and identifiers | **Geist Mono** | Existing configuration | Distinguish technical identifiers from product content |

Archivo and Manrope are self-hosted through `next/font/google` with `display: swap`. Their variables are applied to the document root so root-level aliases resolve correctly. Playfair Display and DM Sans are removed. The existing Urdu font fallback remains.

### Shared type scale

| Token | CSS value |
| --- | --- |
| `--type-display` | `clamp(3rem, 6.6vw, 6.75rem)` |
| `--type-title` | `clamp(2rem, 4vw, 4.25rem)` |
| `--type-section` | `clamp(1.5rem, 2.6vw, 2.5rem)` |
| `--type-body` | `15px` |
| `--type-small` | `13px` |

Headings generally use 800–900 weight, tight negative tracking around `-.04em` to `-.055em`, and compact line height around 1.03–1.15. Body text uses a more open line height, generally 1.6–1.8. Eyebrows use small uppercase text with wider tracking. Prices and metrics use tabular numerals where specified.

The scale is a foundation; hero headlines and individual card titles have scoped sizes. At 768px and below, the shared title token becomes `clamp(2rem, 8vw, 3rem)`. The legacy `--bp-serif` name remains as a compatibility alias but resolves to Archivo.

## 5. Spacing and layout

The spacing scale is based on 4px:

| Tokens | Values |
| --- | --- |
| `--space-1`, `--space-2`, `--space-3` | 4px, 8px, 12px |
| `--space-4`, `--space-5`, `--space-6` | 16px, 20px, 24px |
| `--space-8`, `--space-10`, `--space-12`, `--space-16` | 32px, 40px, 48px, 64px |

- Shared content width: `--content-width: 1600px`.
- Desktop gutter: `clamp(20px, 3.5vw, 64px)`.
- Mobile gutter: 20px at 768px and below; 16px at 390px and below.
- Default page rhythm: 40px top padding and 64px bottom padding, with narrower-screen adjustments.
- Use left-aligned headers, meaningful column proportions and consistent gaps.
- Use `minmax(0, 1fr)` and `min-width: 0` where content must shrink without overflowing.
- Keep tables inside their own horizontal scroll containers. Do not hide page overflow to mask sizing errors.

Full-width composition does not mean stretching every control indiscriminately. Group related fields, use two columns where useful, and give summaries or operational panels a clear proportion of the available space.

## 6. Corners, borders and elevation

| Token | Value | Intended use |
| --- | --- | --- |
| `--radius-control` | 12px | Inputs and compact controls |
| `--radius-card` | 18px | Product, form, metric and activity cards |
| `--radius-feature` | 28px | Hero-adjacent photography, feature panels and larger surfaces |
| `--radius-pill` | 999px | Primary actions, badges and rounded navigation |

Individual dense/mobile components may use scoped radii. Most surfaces combine a 1px warm border with a soft shadow.

`--elevation-surface` layers the preserved `--shadow-card` with a broad, low-opacity forest shadow. `--elevation-hover` layers the preserved `--shadow-hover` with a larger forest shadow. Elevation should clarify grouping and interactivity rather than decorate every element equally.

## 7. Component language

### Product and vendor cards

Product cards use a 4:5 image frame, inset rounded photography and this hierarchy:

1. Vendor metadata.
2. Product name.
3. Existing variant details, when available.
4. Prominent price.
5. Availability information.
6. Existing product action.

Use consistent price/action zones, soft elevation and a subtle hover lift. Product images may scale slightly on hover. Vendor cards pair existing photography with store identity and a clear store action. Never fabricate ratings, stock, discounts, reviews or trust badges to fill a card.

### Metrics and activity cards

Use small uppercase labels, large Archivo values and clear related actions. Vendor/admin overview groups use a forest first metric and white supporting metrics, with coral emphasis. Activity cards prioritize identity/status, supporting details and available actions.

### Buttons and fields

- Primary actions use forest green, white text and the hover-green state.
- Secondary actions use an existing white/pale-green surface, clear borders and readable text.
- Shared primary controls are generally at least 48px high; compact navigation/dialog controls generally provide 44px targets.
- Form labels are compact and bold. Inputs use warm borders, white surfaces and refined corners.
- Keep disabled, loading, error and focus states visually distinct.
- Explicitly preserve foreground/background contrast when combining shared and scoped button rules.
- Validation stays adjacent to its field and retains existing accessible associations.

### Navigation and dialogs

Customer navigation keeps its existing mobile disclosure. Vendor/admin use a shared disclosure with their existing authorized links. Menus expose expanded state, close with Escape and retain appropriate focus behavior.

Discovery dialogs use bounded viewport dimensions, scrollable content, feature radii and a clear close control. Image search keeps selected filename, preview, replace/remove controls, invalid-file feedback and its existing submission gate. Voice search keeps its existing recording/transcript behavior and experimental labels.

## 8. Screen composition

| Area | Visual treatment |
| --- | --- |
| Homepage | Forest asymmetric hero, oversized Archivo headline, existing editorial photography, search composer, category grid, product/store cards and vendor feature panel |
| Search/catalog | Compact desktop filter rail, image-led results, clear sorting/count hierarchy and mobile filter disclosure |
| Store | Full-width forest identity header with monogram and responsive product grid |
| Product detail | Framed gallery beside a unified purchase panel; strong price/variant hierarchy; existing information tabs and zoom |
| Cart/saved | Image-led item rows, compact quantities, separate vendor groups and distinct totals/action surfaces |
| Checkout | Full-width progress strip, balanced form/quote columns and sticky desktop summary; normal-flow summary on mobile |
| Orders | Full-width activity cards, clear status/price/actions, structured tracking and delivery/payment panels |
| Offers | Strong price comparison, readable status and existing counter/response controls |
| Account/notifications | Structured profile/address panels, clear account navigation and notification cards |
| Authentication | Asymmetric forest story and white form surface; bold sans-serif hierarchy |
| Vendor workspace | Full-width shell, strong metrics, dense overview, responsive forms, product/editor/publication cards and contained tables |
| Admin | Shared workspace shell, strong metrics, asymmetric overview panels, refined filters and bounded data tables |

## 9. Responsive behavior

Breakpoints are component-specific rather than one universal switch:

| Width/condition | Typical behavior |
| --- | --- |
| Large desktop | Multi-column merchandising, filter rail, asymmetric operational panels |
| Around 1100–1000px | Catalog/card and activity layouts reduce columns as needed |
| 900px and below | Product detail and checkout stack; workspace navigation switches to its mobile disclosure |
| 780–768px and below | Workspace metrics reduce columns; customer sections/forms reorganize; homepage hero stacks |
| 600–420px and below | Purchase actions, dialog controls and compact form arrangements adapt further |
| 390px and below | Smaller page gutter and additional compact sizing |

Product grids use four, three or two columns depending on the screen and available width. Mobile merchandising generally retains two columns; operational panels and forms commonly become one column. Keep sticky summaries in normal flow when stacked. Preserve all content and access to table columns, navigation links and product information.

## 10. Motion and accessibility

- Fast transition: `--motion-fast: 160ms`.
- Base transition: `--motion-base: 180ms`.
- Easing: `cubic-bezier(.2, .75, .25, 1)`.
- Typical hover lifts are subtle, around 1–4px depending on the component.
- Skeleton shimmer uses existing pale-green/ivory colors and a 1.25s cycle.
- Respect `prefers-reduced-motion`: suppress nonessential animation and smooth scrolling.
- Preserve visible keyboard focus, including the coral focus treatment.
- Keep native dialogs, tab semantics, keyboard operation, labels and status announcements intact.
- Hidden checkout steps and tab panels must remain hidden; styling must not override their visibility behavior.
- Pair statuses with text rather than color alone. Retain the existing language/direction handling.

These are implementation principles, not a claim of a complete accessibility certification.

## 11. Behavioral boundaries

The design system governs presentation only. Final Requirements v1.0 and the Blueprint Reconciliation Patch retain precedence for routes and behavior.

Do not change APIs, authentication, authorization, tenant boundaries, migrations, product/stock gates, offer rules, per-store cart separation, checkout quotes/recovery, COD handling, order transitions, reviews, contact masking or experimental-model claims to accommodate a layout.

Keep loading, empty, error and unsupported states honest. Reuse actual application data and existing actions. Browser test fixtures must remain isolated from the application and live catalog.

## 12. Verification and review references

The redesign's recorded verification passed production builds, standalone TypeScript checks, 38 existing frontend regression tests, 116 responsive checks across 29 routes and 27 state/interaction checks. Browser checks used isolated API fixtures at 1440, 768, 390 and 320px; they do not prove live backend/database/commerce acceptance.

- [Per-screen implementation report](../../docs/reviews/premium-ui-redesign-2026-11-14.md)
- [Before/after screenshot gallery](../../docs/uat/premium-ui/index.html)
- [Browser results](../../docs/uat/premium-ui/all/results.json)
- [Color preservation audit](../../docs/uat/premium-ui/color-audit.json)

Reproduce the visual verification from the repository root:

```powershell
powershell.exe -NoProfile -File frontend/tests/verify-premium-ui.ps1 -Stage all
node frontend/tests/render-premium-ui-report.cjs
```

The harness uses a separate build and its own temporary port-3010 frontend. A successful visual check does not deploy or cut over the running marketplace.
