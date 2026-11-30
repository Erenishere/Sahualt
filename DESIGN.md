# Sahulat (سہولت) — Design System & Engineering Specification

**Version:** 2.4.0  
**Status:** Living Design System & Master Blueprint  
**Proposed primary brand identity:** Sahulat Haute Couture Collective & Artisan Guild  
**Aesthetic:** Sahulat Editorial Luxury — South Asian Handcrafted Heritage meets High-Precision Modern SaaS

## Document status

This document records the supplied v2.4 target specification. It describes proposed visual direction, surfaces, components, routes and business rules; it does **not** claim those capabilities are implemented or operational.

This update changes documentation only. The application's locked palette, Archivo/Manrope typography, routes, APIs, authentication and business logic remain unchanged. The prior source-verified guide is preserved in [Implemented UI reference](docs/design/implemented-ui-2026-11-15.md).

The proposal materially differs from the earlier palette, typography and behavior/route requirements. Section 9 records these conflicts so the target blueprint cannot be mistaken for current functionality.

## 1. Executive overview and brand pillars

The proposed ecosystem connects Pakistan's heirloom textile traditions—Lahore Anarkali zardozi, Multani block print and Karachi couture houses—with local and global diaspora patrons.

### Three product surfaces

| Surface | Proposed experience |
| --- | --- |
| Patron E-Commerce Web, desktop | Museum-grade editorial discovery, multimodal search and real-time private bargaining |
| Patron Mobile App, 390px native viewport | Haptic-first, thumb-driven conversational luxury discovery and consignment tracking |
| Vendor Atelier Studio, desktop SaaS | Artisan console for adda handloom schedules, fair-wage algorithms, masked-contact dispatch and catalog-trained AI advice |

### Brand principles

1. **Artisan Dignity & Fair Wage (تحفظ کاریگر):** visible compensation transparency, protected wage floors and guild accreditation.
2. **Editorial Tactility:** regal Playfair Display headlines with crisp geometric utility typography. The dictionary specifies Plus Jakarta Sans; Cinzel and Inter appear as alternative references in the brief, not additional configured families.
3. **Sartorial Trust & Doorstep COD:** cash on delivery, physical doorstep inspection, seven-day alterations, open-box inspection seals and masked telephone privacy.
4. **Warmth over Clinical Minimalism:** Mughal emerald, terracotta/coral clay and parchment ivory reminiscent of handmade wasli paper.

Accreditation, compensation protection, inspection and alteration labels are proposed service claims, not facts established by this document.

## 2. Token dictionary and color architecture

These are the **proposed v2.4 values**, separate from the currently implemented locked palette. No application CSS values are changed here.

```yaml
tokens:
  color_mode: LIGHT
  font_display: 'Playfair Display, Georgia, serif'
  font_body: 'Plus Jakarta Sans, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
  font_mono: 'JetBrains Mono, ui-monospace, SFMono-Regular, monospace'
  font_urdu: 'Noto Nastaliq Urdu, Jameel Noori Nastaleeq, serif'

colors:
  primary:
    DEFAULT: '#073A30'       # Core emerald / forest identity
    hover: '#052922'
    active: '#031D18'
    surface: '#0A4A3E'
    subtle: '#E8F2EF'
    border: '#115E4F'

  accent:
    DEFAULT: '#ED704E'       # Terracotta / Ajrak coral
    hover: '#DC5F3D'
    subtle: '#FDF0EC'
    border: '#F9C2B3'

  surface:
    canvas: '#FCF9F8'
    ground: '#F8F5ED'
    card: '#FFFFFF'
    card-muted: '#F6F3F2'
    card-sunken: '#EDE9E8'
    overlay: 'rgba(7, 58, 48, 0.65)'

  text:
    primary: '#1A1817'
    secondary: '#5C5652'
    tertiary: '#8C8580'
    on-primary: '#FFFFFF'
    on-accent: '#FFFFFF'

  status:
    success: '#0E6251'
    success-bg: '#E8F5E9'
    warning: '#D97706'
    warning-bg: '#FEF3C7'
    danger: '#B91C1C'
    danger-bg: '#FEE2E2'
    info: '#1E3A8A'
    info-bg: '#EFF6FF'

  border:
    light: '#EBE5DF'
    medium: '#D8CECA'
    dark: '#8C8580'
    focus: '#073A30'
```

### Roles

- **Primary:** identity, navigation, primary actions and green containers; subtle emerald for tags and badges.
- **Accent:** prices, countdowns and emphasis, with separate hover, blush and border treatments.
- **Surfaces:** parchment canvas, linen ground, white cards and recessed input/skeleton fills.
- **Text:** charcoal primary copy, slate-umber secondary copy and muted metadata.
- **Status:** emerald for cleared audits/batches, amber for pending review/low materials, crimson for floor breaches/expiry and indigo for tracking.
- **Focus:** emerald focus ring with a 2px offset.

The Dastkaar terminal additionally specifies `#04231D`, outside the dictionary above. It remains a component-level proposal requiring dictionary reconciliation.

## 3. Typography scale and composition

### Family roles

| Role | Proposed family | Use |
| --- | --- | --- |
| `font-serif` | Playfair Display | Page titles, luxury garment titles, section headings and celebratory milestones |
| `font-sans` | Plus Jakarta Sans | Body, tables, metrics, navigation and administrative controls; small utility text around 11–14px |
| `font-mono` | JetBrains Mono | Prices such as `PKR 4,850`, IDs such as `#SHL-948201`, SKUs and timers such as `00:42:14` |
| `font-urdu` | Noto Nastaliq Urdu, with supplied fallbacks | Localized microcopy: اردو, سہولت and کاریگر |

### Type hierarchy

| Level | Family | Size | Line height | Weight | Tracking |
| --- | --- | --- | --- | --- | --- |
| Display 1 | Playfair Display | 40px / 2.5rem | 1.15 | 700 | -0.02em |
| Heading 1 | Playfair Display | 32px / 2rem | 1.2 | 600 | -0.01em |
| Heading 2 | Playfair Display | 24px / 1.5rem | 1.3 | 600 | Normal |
| Heading 3 | Plus Jakarta Sans | 18px / 1.125rem | 1.4 | 600 | Normal |
| Body Large | Plus Jakarta Sans | 16px / 1rem | 1.5 | 400 | Normal |
| Body Default | Plus Jakarta Sans | 14px / 0.875rem | 1.5 | 400 | Normal |
| Caption/Label | Plus Jakarta Sans | 12px / 0.75rem | 1.4 | 500 | +0.02em |
| Micro/Badge | Plus Jakarta Sans | 10px / 0.625rem | 1.2 | 700 | +0.05em, uppercase |
| Price/KPI | JetBrains Mono | 24–32px | 1 | 700 | -0.02em |

Utility examples supplied with the proposal:

```text
Display: font-serif text-4xl font-bold tracking-tight text-neutral-900
H1:      font-serif text-3xl font-semibold text-[#073A30]
H2:      font-serif text-2xl font-semibold
H3:      font-sans text-lg font-semibold text-neutral-900
Body L:  font-sans text-base text-neutral-800
Body:    font-sans text-sm text-neutral-700
Caption: font-sans text-xs font-medium text-neutral-500
Badge:   font-sans text-[10px] font-bold uppercase tracking-wider
Price:   font-mono text-2xl font-bold text-neutral-900
```

Default Tailwind neutral utilities do not automatically resolve to the custom text dictionary. A future implementation must explicitly reconcile those mappings.

## 4. Spacing, radii and depth

### Elevation

| Token | Proposed value | Role |
| --- | --- | --- |
| `shadow-sm` | `0 1px 2px 0 rgba(7, 58, 48, 0.05)` | Resting card |
| `shadow-md` | `0 4px 6px -1px rgba(7, 58, 48, 0.08), 0 2px 4px -1px rgba(7, 58, 48, 0.04)` | Card hover / active flyout |
| `shadow-lg` | `0 10px 15px -3px rgba(7, 58, 48, 0.12), 0 4px 6px -2px rgba(7, 58, 48, 0.05)` | Drawers, dialogs and sticky bars |
| `shadow-emerald` | `0 4px 14px 0 rgba(7, 58, 48, 0.25)` | Primary CTA |

### Corners

| Token | Value | Role |
| --- | --- | --- |
| Pill / `rounded-full` | 9999px | Status tags, craft chips and avatars |
| Card / `rounded-xl` | 12px / 0.75rem | Content cards, tables and dialogs |
| Input/Button / `rounded-lg` | 8px / 0.5rem | Buttons, inputs and dropdown toggles |
| Micro / `rounded` | 4px / 0.25rem | SKU badges and swatches |

A general spacing scale, grid gutter system, responsive breakpoint set and reduced-motion timing specification were not supplied for v2.4. Those target details remain unspecified; the implementation reference records the existing values.

## 5. Master component library

### 5.1 Vendor Studio and Admin shell

**Top navigation: 64px high.**

| Position | Proposed content |
| --- | --- |
| Left | Sahulat ATELIER STUDIO brand and active artisan badge |
| Center | TCS Logistics Network real-time “Synchronized” pill and global search: catalog, orders, karigars |
| Right | Urdu/EN switcher, notification bell/counter and Master Artisan profile dropdown |

**Persistent left sidebar: 240px wide.**

- Atelier identity: name, location and Guild ID. Supplied example: Bilal Zari Art, Anarkali Bazaar, Lahore, `#LHR-7821`.
- Menu: Dashboard; Catalog & Products with count; Inventory & Batches; Orders & Consignments with “4 New”; Offers & Negotiation with red “24h Alert”; Analytics & AI Advisor; Storefront & Settings.
- Bottom dock: Karigar Welfare Trust accreditation and Concierge Support trigger.

Names, counts, sync and accreditation examples are illustrative target content, not verified live records.

### 5.2 `<MaskedCustomerContact />`

**Context:** customer privacy before formal workshop allocation.

- Locked: `03XX-XXXXXXX`, padlock, pale-yellow/light-grey container and proposed “GDPR-Sartorial Compliant — Anti-Leak Lock” label.
- Action: “Accept Order & Unmask Contact” reveals the number, commits fabric stock and provisions a courier airway bill.
- These are coupled business operations, not display-only effects. The supplied compliance label is not a verified legal certification.

### 5.3 `<FairWageBargainingDesk />`

**Context:** live negotiation with transparent cost attribution.

Four comparative metrics: Listing Price/MSRP, Floor Reserve/Minimum, Customer Bid and Net Atelier Payout.

Segmented fund-distribution bar, using the supplied illustrative breakdown:

| Segment | Example |
| --- | --- |
| Guaranteed artisan fair wage | Ustad Rafiq: PKR 1,800; “100% Protected” |
| Raw fabric and metallic zari | PKR 1,500 |
| Sahulat Guild platform fee | 8.5%; PKR 408 |
| Net atelier profit | PKR 1,092 |

Sweetener checkboxes: complimentary sleeve/neck alteration; free TCS 24h express dispatch; velvet heirloom storage pouch.

The breakdown, protections and additions require corresponding transaction data and operational support. They are not fabricated payouts or existing service guarantees.

### 5.4 `<OfferCountdownTimer />`

- Monospace, coral, bold, large timer.
- Pulsing amber/coral dot.
- Proposed urgency below two hours: `bg-red-50 border-red-200`.
- Default Tailwind red utilities need mapping to the status dictionary. Use the authoritative expiry timestamp; rendering must not invent a fresh expiry.

### 5.5 `<AddaVelocityCard />`

- Frame identity, for example Adda Frame #1, and ETA, for example four hours.
- Craft: Pine Green Velvet Neckline — Heavy Marori & French Wire Relief.
- Master artisan monogram/avatar and attribution: Ustad Rafiq, lead artisan, 24 years of experience.
- Multi-segment progress: Active Stitching; Zari Detailing; Final Washing/Finishing.

### 5.6 `<DastkaarAIAssistant />`

- Proposed catalog-only generative advisor for artisans.
- Dark emerald terminal, `#04231D`, monospace accents and catalog-sync indicator; example: 148 active items.
- Suggestions: analyze micro-velvet supply; compare formal-pret profit margins; draft descriptions for three new catalog items.
- Natural-language conversational bar and emerald “Consult” trigger.

“Catalog-only” and the supply/margin suggestions need reconciliation: margin and supply analysis require authoritative cost/material records beyond product descriptions.

## 6. Information architecture and screen inventory

The supplied target is **32 screens**: 10 Vendor Studio screens, four native mobile views and 18 Patron Web/Governance screens or states. It names 28 individual entries plus four unspecified supporting-state slots. `mobile://` identifiers describe native views, not Next.js routes.

### Suite 1: Vendor Atelier Studio — 10 screens

| ID | Proposed path | Screen and content |
| --- | --- | --- |
| V01 | `/vendor/apply` | Artisan Accreditation Application: workshop basics, craft proficiencies, NADRA CNIC, FBR NTN upload, Meezan Bank payout treasury and Fair-Wage Covenant |
| V02 | `/vendor/application-status` | Guild accreditation: ratification laurel, four-stage audit timeline, concierge Aamna Tariq and onboarding checklist |
| V03 | `/vendor/dashboard` | Atelier command: sales GMV, three pending COD orders, live offers, velvet depletion alert and adda velocity |
| V04 | `/vendor/catalog` | Lifecycle management, bulk floor-pricing drawer, size/stock grids and Anarkali silk-mill supply alert |
| V05 | `/vendor/products/new` | Five-step ensemble wizard; step four includes lineage, 28-hour adda log, bargaining rules and live patron preview |
| V06 | `/vendor/inventory` | XS–XL garment matrix, looms 1–6 and raw-fabric yardage/bolt balances |
| V07 | `/vendor/orders` | Masked contacts, acceptance/unmasking, daily TCS dispatch manifests and van tracking |
| V08 | `/vendor/offers` | 24-hour bargaining desk, fair-wage distribution, Accept/Counter/Decline and sweeteners |
| V09 | `/vendor/settings/storefront` | Banner, 27-year heritage story, karigar roster and inspection policies; examples: Ustad Rafiq, Tariq Mehmood, Rashid Ali |
| V10 | `/vendor/analytics` | GMV velocity, city demand, ensemble leaderboard and Dastkaar advisor; illustrative split: Lahore 42%, Islamabad 28%, Karachi 20% |

The catalog brief requests “five lifecycle tabs” but names four: Published, Draft, Paused and Archived. No fifth tab was specified.

### Suite 2: Patron mobile — four 390px native views

| ID | View | Screen and content |
| --- | --- | --- |
| M01 | `mobile://explore` | Video reels, heritage carousels, category grid and fixed bottom navigation |
| M02 | `mobile://search` | Image-search results, fabric filters, price sorting and quick-bargain triggers |
| M03 | `mobile://pdp` | Ayesha's product flow: pinch zoom, master-karigar attribution, buy CTA and offer bottom sheet |
| M04 | `mobile://offers` | Offer tracker, counter-offer acceptance and checkout conversion |

### Suite 3: Patron Web and Governance — 18 screens/states

| ID | Proposed path/state | Screen and content |
| --- | --- | --- |
| W01 | `/` | Editorial homepage, artisan spotlight, bridal collections, testimonials and COD guarantees |
| W02 | `/search` | Fabric/embellishment/region facets, grid/list toggles and bargain-enabled badges |
| W03 | `/product/:slug` | Zari Velvet & Organza Kurta detail, high-resolution zoom, authenticity dossier, lineage and negotiation drawer |
| W04 | `/cart` | Multi-atelier groups, free-shipping progress and alteration notes |
| W05 | `/checkout` | Three-step COD checkout, CNIC doorstep-verification toggle, addresses and summary |
| W06 | `/orders` | Adda Stitching → Hand Inspection → TCS Dispatch, courier map and return-window status |
| W07 | `/offers` | Patron inbox, counter-offer acceptance and timers |
| W08 | `/reviews/:slug` | Verified-purchase reviews, photo galleries and direct karigar tips |
| W09 | `/ai-search` | Upload analysis, weave detection and silhouette recommendations |
| W10 | `/atelier/:slug` | Public boutique, biography, workshop gallery and catalog; supplied example: Khaab Atelier |
| W11 | `/login` | Heritage photography and phone/email credentials |
| W12 | `/login/otp` | Six-digit verification, autofocus, resend countdown and proposed “256-bit encryption” guarantee |
| W13 | `/signup` | Patron/Artisan role selection, personal information and terms |
| W14 | `/admin` | Marketplace GMV, application approvals, escrow balances and dispute arbitration |
| W15–W18 | Unspecified supporting states | Four confirmation/sub-state slots; no individual names or routes supplied |

This inventory does not establish current route or service availability.

## 7. Proposed business, logistics and privacy rules

### COD and doorstep inspection

- **Ten-minute inspection guarantee:** TCS Overland deliveries include mandatory open-box inspection before payment; proposed checks include fabric weight, border cutwork and embroidery authenticity.
- **Artisan protection:** genuine damage rejection triggers proposed two-way shipping coverage by a Sahulat Artisan Welfare Fund.
- Seven-day alterations appear in the brand brief; eligibility and processing details were not supplied.

These are proposed operational commitments. The document does not establish courier support, funding, service eligibility or customer-facing guarantees.

### Customer privacy

- Proposed storage: encrypted customer contact details.
- Vendor presentation: masked `03XX-XXXXXXX` before acceptance/allocation.
- Release: “Accept Order & Allocate Fabric,” coupled with a secure courier manifest.

The two supplied labels—“Accept Order & Unmask Contact” and “Accept Order & Allocate Fabric”—have not been reconciled into one current application command.

### Twenty-four-hour bargaining floor algorithm

For an optionally bargain-enabled ensemble:

| Rule | Proposed behavior |
| --- | --- |
| Retail baseline/MSRP | Strike-through market-luxury reference price |
| Auto-accept price | At/above threshold, offers instantly execute into completed orders without vendor action, as stated in the supplied proposal |
| Secret minimum floor | Below-floor bids automatically decline with a polite concierge response |
| Negotiation window | Bids between floor and auto-accept require manual action within exactly 24 hours, then expire |

Directly completing an order on offer acceptance conflicts with the existing distinction between offer agreement, checkout, fulfillment and COD collection. This is recorded as a proposal, not substituted for the existing state machine.

## 8. Frontend engineering reference

### Supplied recommendation versus current repository

| Concern | Supplied recommendation | Current application |
| --- | --- | --- |
| Framework | Next.js 14+ App Router, or React 18+ with Vite | Next.js 15.5 / React 19 |
| Styling | Tailwind CSS 3.4+ and custom tokens | Tailwind 4, semantic CSS/custom properties and CSS Modules |
| Icons | Lucide React or Phosphor, approximately 1.5px stroke | Existing icon/SVG components; no new package installed |
| Fonts | Playfair Display, Plus Jakarta Sans, JetBrains Mono | Archivo, Manrope, Geist Mono; existing Urdu fallback |

The following snippets are supplied reference configuration, not application changes.

### Proposed `next/font` setup

```ts
import { Playfair_Display, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';

export const playfair = Playfair_Display({
  subsets: ['latin'],
  variable: '--font-serif',
  display: 'swap',
});

export const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

export const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});
```

### Supplied Tailwind extension example

```js
// Supplied reference example, not the current Tailwind 4 configuration.
module.exports = {
  theme: {
    extend: {
      colors: {
        emerald: {
          900: '#073A30',
          800: '#0A4A3E',
          700: '#115E4F',
          50: '#E8F2EF',
        },
        coral: {
          DEFAULT: '#ED704E',
          hover: '#DC5F3D',
          light: '#FDF0EC',
        },
        ivory: {
          DEFAULT: '#FCF9F8',
          linen: '#F8F5ED',
          muted: '#F6F3F2',
        },
      },
      fontFamily: {
        serif: ['var(--font-serif)', 'serif'],
        sans: ['var(--font-sans)', 'sans-serif'],
        mono: ['var(--font-mono)', 'monospace'],
      },
      borderRadius: {
        xl: '12px',
      },
    },
  },
};
```

This example maps `emerald.800` to the proposed **surface**, not **hover**, and covers only part of the dictionary. It is not a complete equivalent mapping. Its `--font-sans` variable also needs reconciliation with the existing alias/font-loading setup.

## 9. Reconciliation with the implemented application

| Area | Current implementation/reference | v2.4 difference |
| --- | --- | --- |
| Brand and scope | Sahulat marketplace and Vendor Business Assistant | Haute Couture Collective, Artisan Guild and native app |
| Palette | Ten locked theme colors; preserved status/focus/shadow tokens | New hover/active/surface/text/border/status shades and canvas |
| Typography | Archivo/Manrope; no serif display | Playfair Display/Plus Jakarta Sans/JetBrains Mono |
| Corners | 12px controls, 18px cards, 28px features | 8px controls, 12px cards and 4px micro corners |
| Dashboard shell | Existing top navigation and responsive disclosure | 240px sidebar, logistics sync, language switcher and expanded profile controls |
| Vendor routes | `/vendor`, `/vendor/register`, `/vendor/settings`; existing catalog/editor | New apply/status/dashboard/wizard/settings paths and operational inventory |
| Public identifiers | Product-ID routing and `/shop/:slug` | Slug product route and `/atelier/:slug` |
| Mobile | Responsive web | Native views, haptics, pinch interaction and native bottom navigation |
| Authentication | Existing cookie/session flow and separate registration paths | Phone credentials, OTP and combined role selection |
| Offers/orders | Controlled offers; separate checkout/order/COD states | Strict 24-hour automation and direct completed-order execution |
| Catalog/AI | Existing catalog contracts and bounded assistant | Loom/material tracking, lineage, margin analysis and generation tasks |
| Commerce services | Existing cart, checkout, orders and reviews | Alteration notes, review photos/tips, return-window UI, inspection guarantees and maps |
| Governance/data | Vendor/user administration | Guild accreditation, CNIC/NTN/bank intake, wage accounting, welfare funding, escrow and disputes |

These differences are not implemented by editing this document. The supplied v2.4 target contains material additions and conflicts with the existing Final Requirements v1.0 and Blueprint Reconciliation Patch behavior; it is not a purely visual restyle.

### Current implementation and evidence

- [Implemented in-app form feedback](docs/design/form-feedback.md)
- [Implemented UI design guide](docs/design/implemented-ui-2026-11-15.md)
- [Redesign implementation/verification report](docs/reviews/premium-ui-redesign-2026-11-14.md)
- [Before/after screenshot gallery](docs/uat/premium-ui/index.html)
- [Current design tokens](frontend/src/app/design-system.css)
- [Current font configuration](frontend/src/app/layout.tsx)

The prior redesign's browser verification used isolated fixtures. It does not validate the newly proposed services, guarantees, integrations, native app or business automation. No application build, migration, service cutover or deployment is part of this documentation update.
