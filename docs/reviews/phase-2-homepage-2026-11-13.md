# Phase 2 homepage refinement

Date: 2026-11-13. Screen: Customer C01 `/`. This is the first screen in the approved implementation order, not completion of Phase 2 or of the full homepage MVP data model.

## Changes

- Preserved the existing Sahulat navigation, editorial hero photograph, serif headings, forest/coral/ivory tokens, product cards, vendor section and footer. No duplicate route or application was created.
- Added the required WhatsApp advance-payment warning and the existing COD payment option. No delivery fee, sale campaign, countdown, returns promise, rating or sales count was invented.
- Replaced unrelated example searches and unsupported broad “ask anything”/AI marketing copy. Example chips now use the same configured search mode as the composer. The input no longer implies that a typed price phrase automatically applies a price filter.
- Categories load independently from the active-category API, using returned IDs/slugs and their own loading/error/empty/retry states. They no longer disappear merely because the initial product page is empty or unavailable. Category icons are decorative, not substitute product photographs.
- Featured products request confirmed stock and PKR prices. The promotion guard excludes unknown/zero/unavailable stock, unusable listing data and stores explicitly named as UAT/demo/fixture/test/staging/integration contexts. Legitimate plant seed products are not rejected merely for containing “seed”.
- Product and store rails distinguish loading, empty, API failure and offline recovery. Retrying does not discard search input. Added a browse-all action without claiming an exact product count.
- Image search now traps/restores keyboard focus, validates and clears invalid images, revokes preview URLs, prevents edits during submission and ignores late responses after cancellation. A browser regression exposed Escape failing after a busy button lost focus; document-level Escape handling fixes that path.
- Failed combined search retains typed text, reviewed transcript and selected image and offers an explicit retry. The existing one-authoritative-query/provenance contract is preserved.
- Fixed actual footer overflow at 768px by moving its two-column breakpoint to 1024px.

## Catalog honesty and remaining dependencies

The current real API returned seven confirmed-stock products, all belonging to the explicitly named `fashion-uat` store. The ordinary homepage now shows an honest empty product/store state instead of promoting those fixture listings as normal merchandise. It still shows categories returned by the real category API.

Name/slug filtering is a bounded safeguard for known fixture-store conventions, not an authoritative provenance model. The public catalog has no explicit fixture-provenance field; unmarked synthetic records cannot be reliably identified from this contract. This work does not certify the underlying catalog as production business data. Featured selection remains bounded to the requested catalog page; no exact total is asserted.

Persisted store follows, city/rating aggregates, location-based recommendations, campaign scheduling, sale/deal metadata and configured delivery fees remain dependent on their later backend/data workflows. No nonfunctional Follow, wishlist, sale, review, returns or delivery-price controls were added. Persona labels were not inferred from garment names or used to invent gender/category mappings. Full MVP homepage completion still depends on those planned capabilities.

## Acceptance evidence

| Story | Executed verification |
| --- | --- |
| C01-01 Browse homepage | Guest page and real category/catalog API rendering; fixture-store exclusion; populated product-card navigation in a labelled synthetic-response context; independent loading/empty/error/offline states and retries. |
| C01-02 Text search | Empty query disabled; Enter and Search submit the same query/mode; suggestion chips preserve the supported mode. |
| C01-03 Image search | Invalid upload rejected, valid preview/removal, initial focus, focus trapping/restoration, explicit submission, retained input on failure and ignored late response after Escape. |
| C01-04 Voice search | Chrome synthetic microphone produces WAV; transcript review/correction precedes retrieval; microphone-denial fallback works. No real microphone recording or ASR accuracy measurement. |
| C01-05 Combined search | Typed text + corrected transcript + image submit one query; raw-error text is absent from the query; recording is a separate provenance part; used modalities are displayed; failed search retains inputs and retries without fixture substitution. |

Final visible Chrome run: **16 passed, 0 failed**. One case exercises the real public API and captures 1440, 768, 390 and 320px layouts. Fifteen cases use isolated browser contexts with synthetic HTTP responses and a visible fixture label; they do not establish real ML inference, purchase or fulfillment acceptance.

The first runs found the actual tablet footer overflow and cancelled-image navigation bug. They also exposed test-harness issues: counting Next's route announcer as a business error, matching an image endpoint without its query string, closing contexts with in-flight routes, and a Chrome loopback-permission prompt leaving live requests pending. These were corrected before the final complete passing run. The loopback permission is scoped to the disposable browser context and local app origin; no Windows policy, user browser profile or application CORS setting was changed.

## Checks

- `node --no-warnings --test tests/route-policy.test.mjs tests/confirmed-voice-query.test.mjs tests/homepage-catalog.test.mjs`: **12 passed**.
- `npx tsc --noEmit`: passed after the isolated build.
- Targeted ESLint on the changed TypeScript files: passed without new warnings.
- Isolated `npm run build` with `SAHULAT_FRONTEND_PREVIEW=1`: passed. Existing root-layout custom-font and vendor-editor `<img>` warnings remain.
- `git diff --check` on touched tracked files: passed.
- After explicit frontend-update approval, the normal production build passed and was served at `http://localhost:3000`. The original FashionCLIP and Pashto flags were inspected in the old UI and preserved as disabled. The main-site responsive case passed again without the preview proxy, plus three standard-mode smoke scenarios (image dialog focus/Escape, text submit, and denied-microphone/manual-transcript fallback retaining typed context).
- Backend code, dependencies, schemas, migrations and business/account records: unchanged. No backend tests were rerun for these frontend-only changes; Phase 1's previously recorded 106-test result is not a new execution result here.

## Visual review and runtime boundary

Compared against the existing Phase 1 homepage capture and the supplied Word visual playbook's homepage frame, subject to the higher-priority reconciliation patch. The patch's dark-green header and primary CTA override the older reference's white header/orange CTA. Existing hero composition, photography and brand typography were retained; new text/states and the responsive footer change account for intentional differences. No pixel-identical or full design-parity claim is made.

Evidence:

- [Full browser results](../uat/phase-two-home/results.json)
- [Main-site live check](../uat/phase-two-home/main-live-results.json)
- [Main-site standard-mode smoke](../uat/phase-two-home/main-standard-smoke.json)
- [Live desktop](../uat/phase-two-home/live-home-1440.png)
- [Live tablet](../uat/phase-two-home/live-home-768.png)
- [Live mobile 390](../uat/phase-two-home/live-home-390.png)
- [Live mobile 320](../uat/phase-two-home/live-home-320.png)
- [Labelled populated fixture](../uat/phase-two-home/fixture-populated-home.png)
- [Labelled empty fixture](../uat/phase-two-home/fixture-empty-home.png)
- [Labelled product API failure](../uat/phase-two-home/fixture-product-error.png)
- [Labelled loading state](../uat/phase-two-home/fixture-products-loading.png)
- [Labelled reviewed combined-search result](../uat/phase-two-home/fixture-reviewed-combined-search.png)
- [Tablet overflow before the fix](../uat/phase-two-home/tablet-overflow-before.png)

The user first approved a temporary preview on port 3002, using `.next-preview` so checks could run before replacing the original `.next` build. Browser QA routes frontend assets from that preview while preserving the localhost:3000 browser origin, so real API CORS/origin checks still apply. The combined-search feature flag was enabled for preview contract coverage only. Directly opening port 3002 does not have the backend's configured CORS origin; it is not a replacement for the main running frontend.

The user subsequently approved updating localhost:3000 and necessary frontend reloads for the remaining approved work. The refined homepage is now served there. The previous build is retained in the ignored `frontend/.next-rollback-home-eb9bcfdc` directory. The existing backend was not restarted or replaced; this browser work is not evidence that it loaded the freshly tested Phase 1 backend source. Phase 2 remains in progress; Search is the next screen.

## Files changed in this step

- `.gitignore` — ignore isolated preview build output.
- `frontend/next.config.ts` — explicit isolated preview build directory.
- `frontend/tsconfig.json`, `frontend/next-env.d.ts` — Next-generated preview type references.
- `frontend/src/app/home.css` — trust bar, section action and rail skeleton styling.
- `frontend/src/app/design-system.css` — tablet footer breakpoint.
- `frontend/src/components/customer-shop.tsx` — homepage data/states/copy and shared search-dialog fixes.
- `frontend/src/lib/homepage-catalog.ts` — bounded promotion eligibility guard.
- `frontend/src/services/marketplace-api.ts`, `frontend/src/types/marketplace.ts` — typed public category read.
- `frontend/tests/homepage-catalog.test.mjs` — eligibility regressions.
- `frontend/tests/homepage.browser.cjs` — visible homepage acceptance and labelled fixture contexts.
- This report and the explicitly listed screenshots/results under `docs/uat/phase-two-home/`.

All pre-existing working-tree edits were retained. No commit or branch was created.
