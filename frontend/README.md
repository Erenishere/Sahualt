# Sahulat AI frontend

Next.js App Router skeleton. Feature modules live under `src/features/`.

```powershell
npm install
npm run dev
```

Set `NEXT_PUBLIC_BACKEND_URL` to the ASP.NET API origin. Do not configure ML service URLs in the browser.

The customer marketplace (`/`, `/search`, `/product/{uuid}`, `/offers`, `/checkout`, `/orders`, `/login`, `/register`, `/profile`) calls the ASP.NET API for catalog search, product images, auth, offers, and cash-on-delivery orders. The in-app vendor portal under `/vendor/listings` remains a local prototype; real vendor workflows use `/vendor/catalog` and `/vendor/assistant`.

## Local FashionCLIP search pilot

Start the local Python pilot from `ml-pipeline`, using its existing verified Khaadi fixture and FashionCLIP index:

```powershell
.\.venv\Scripts\python.exe scripts\fashionclip_urdu_retrieval_pilot_v1.py serve --model fashionclip
```

Set `NEXT_PUBLIC_FASHIONCLIP_PILOT=1` in development to expose the separate `/search?mode=fashionclip` visual-search pilot entry point. The main search bar always shows Image. It allows upload when the live-catalog experiment is enabled or when ASP.NET has a legacy external-catalog image adapter and the frontend is built with `NEXT_PUBLIC_LEGACY_IMAGE_SEARCH_ENABLED=1`. Otherwise it explains that image search is unavailable and leaves keyword and reviewed voice search accessible. The pilot accepts typed queries and JPEG, PNG, or WebP images. Results come from the local Khaadi fixture and show similarity scores; they are not marketplace listings or purchasable products. The server proxies requests to the loopback ML service at `http://127.0.0.1:8765` by default; set `FASHIONCLIP_PILOT_URL` only if the local service uses another loopback port. Voice search is outside this pilot.

The `/vendor/assistant` page uses the backend's cookie login and only offers catalog/stock prompts. `/vendor/catalog` lists authorized products and publication prerequisites from the backend. Owner, manager, and staff members can create draft products when the dedicated catalog writer is configured. Images, variants, listings, and publication are not available in this form. Set the API's `Frontend__Origin` to this app's exact origin (for example `http://localhost:3000`) and keep `NEXT_PUBLIC_BACKEND_URL` pointed at the same API that issued the cookie. Vendor accounts and runtime database roles must be provisioned before signing in.

## Experimental live-catalog FashionCLIP

After applying PostgreSQL migrations 001â€“007 and provisioning the reader/writer
roles, set `NEXT_PUBLIC_FASHIONCLIP_CATALOG_ENABLED=1` to expose the experimental
FashionCLIP live-listing search from `/search`. The backend must also enable its
feature flag and have the private Python embedding adapter and image worker ready.
For the configured local runtime, start these in separate terminals from the repository root:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run-local-vendor-api.ps1 -FashionClip
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/run-local-frontend.ps1 -FashionClip
```

The backend launcher loads the cached model offline on port 8766 and shares a
temporary API token through child-process environment variables. It never applies
migrations or downloads weights. Existing migrations 006 and 007 and their runtime
grants must already be applied. The frontend runs at `http://localhost:3000` and
uses the live composer; image attachments are sent when Search is clicked.

Attachment results are scoped to the search link and available in the current tab for ten minutes, up to five searches. The browser can reload or revisit the first page within that window. Load more sends only the opaque cursor and appends ranked products. A changed or expired result set prompts a fresh search with the same filters. The photo and recording stay out of browser storage. Combined retrieval sends the reviewed query and a voice flag.

Text and image searches use live vendor images and only return published listings
with confirmed positive stock. Results pass the exact matched listing to the
product page. This feature is experimental; keep the Khaadi fixture pilot separate,
and do not treat FashionCLIP as the selected production visual model.

## Live microphone search

The voice control starts the browser microphone when opened; there is no customer
audio file picker. During a recording (maximum 30 seconds), it sends bounded
snapshots for partial transcription and automatically requests a final transcript
when stopped. Customers can edit the transcript and choose **Use transcript**
before submitting Search. The browser converts recorded audio
to mono PCM16 WAV at 16 kHz for `/api/v1/catalog/search/transcribe`. Raw audio
is transient and is not saved in the account or browser search cache. Reviewed
speech then follows the same text/image search path as typed text.

The existing voice runtime serves English, Urdu and Sindhi. Pashto is available
only through a separately enabled experimental route; see
`ml-pipeline/docs/VOICE-PASHTO-EXPERIMENTAL.md`. Start the pinned offline voice service separately from the
repository root after its existing model assets are provisioned:

```powershell
$env:HF_HOME = Join-Path (Get-Location) 'ml-pipeline/.cache/voice/huggingface'
$env:HF_HUB_OFFLINE = '1'
.\ml-pipeline\.venv\Scripts\python.exe -m sahulat_api.voice_cli --port 8001
```

The local API launcher points transcription at this loopback service. The public
browser calls the .NET API, which validates and forwards the recording. Storefront
multimodal searches preserve their vendor filter in the results URL.

`tests/recorded-search.browser.cjs` checks real browser recording with a synthetic
microphone and stubbed HTTP inference. `tests/fashion-search-visible.cjs` uses
visible Chrome and real local APIs; it does not mock successful model responses.
The proposal acceptance record is `docs/uat/fashion-search/scope-validation.md`.

## Vendor store management

The vendor overview includes a server-derived setup checklist. `/vendor/settings`
manages the public profile through catalog credentials. `/shop/{slug}` resolves an
active store independently of products and uses server-side filters and pagination.
Owners manage existing-account invitations and member roles at `/vendor/team`;
recipients accept at `/vendor/invitations`. Invitations expire in seven days.
Product detail provides readiness diagnostics plus authorized pause/archive actions.

Use `scripts/bootstrap-local-vendor.ps1 -Apply -EnsureCapabilities` through the
existing local bootstrap wrapper to add missing commerce/admin capabilities without
resetting existing user passwords. No schema migration is required by this release.
See `docs/architecture/vendor-platform-plan-v1.md` for remaining milestones.

The persisted customer cart and per-store COD checkout require backend migration 008
and its cart runtime grants. An unavailable Cart API shows an error rather than an
empty cart. `SAHULAT_CART_PREVIEW=1` builds into `.next-cart-preview`; the prepared
preview launcher option is `scripts/run-local-frontend.ps1 -CartPreview`.
The separately staged main build uses `SAHULAT_CART_MAIN=1` / `.next-cart-main`
and the `-CartMain` launcher option, targeting localhost:5272 on port 3000.
Checkout revisions have separate `SAHULAT_CHECKOUT_PREVIEW=1` / `.next-checkout-preview`
and `SAHULAT_CHECKOUT_MAIN=1` / `.next-checkout-main` builds, launched with
`-CheckoutPreview` and `-CheckoutMain`. `CHECKOUT_QA=1` selects the dedicated checkout
fixture/direct suites and their evidence directory. See
`docs/reviews/phase-2-checkout-2026-11-13.md` for the current acceptance record.
`node tests/cart.browser.cjs` checks the built SPA in visible Chrome using intercepted
fixture responses and local build files, without starting an application server.
Live deployment/acceptance status is recorded in `docs/reviews/phase-2-cart-2026-11-13.md`.
Account and the shared authenticated inbox require migration 011 plus
`backend/database/provisioning/account_notifications_runtime.sql`. The API worker
consumes real outbox events into each recipient's in-app inbox. Following stores
is private bookmarking and never subscribes the customer to notifications.
The Account release initially left recovery unavailable. The Auth release adds
recovery gated by verified SMTP configuration; see its review below.
Prepared builds use `SAHULAT_ACCOUNT_PREVIEW=1` / `SAHULAT_ACCOUNT_MAIN=1` and the
launcher accepts `-AccountPreview` / `-AccountMain`. `node tests/account.browser.cjs`
checks the isolated preview artifact with labelled HTTP fixtures; `ACCOUNT_QA=1`
selects the real Account lifecycle in the shared live harness, after approved
migration, grants and runtime deployment. See
`docs/reviews/phase-2-account-2026-11-14.md` for verification and rollout status.
`node tests/cart-live.browser.cjs` exercises the actual preview with temporary local
accounts/catalog fixtures, real COD orders and scoped cleanup; it does not mock success
responses. It requires the development registration endpoint and local schema-owner
access through the existing private configuration. Never point it at production.

## Authentication and password recovery

`/login`, `/signup`, `/forgot-password` and `/reset-password` use the real Auth API.
Recovery requires migration 012, `auth_recovery_runtime.sql` and verified SMTP.
See `docs/reviews/auth-recovery-2026-11-15.md` for approvals, SMTP status and tests.
Prepared builds use `SAHULAT_AUTH_PREVIEW` / `SAHULAT_AUTH_MAIN` and launcher flags
`-AuthPreview` / `-AuthMain`. `node tests/auth.browser.cjs` runs visible artifact
fixture QA; `AUTH_QA=1` selects direct acceptance in the shared live harness.
Recovery tokens and passwords must never be placed in browser storage or reports.
