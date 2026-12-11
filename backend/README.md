# Sahulat AI backend

ASP.NET Core solution (`SahulatAI.slnx`). Layers:

- `src/SahulatAI.Api`
- `src/SahulatAI.Application/Features/`
- `src/SahulatAI.Domain`
- `src/SahulatAI.Infrastructure` (includes `ML/` HTTP client boundary)

```powershell
dotnet run --project src/SahulatAI.Api
```

The canonical catalog schema is managed by explicit SQL migrations under `ml-pipeline/database/migrations/`; API startup does not migrate the database.

For the existing Windows local environment, a fresh Linux API can also run through the same launcher without changing Windows Application Control:

```powershell
docker build -f infrastructure/docker/backend.Dockerfile -t sahulat-api:local .
powershell -NoProfile -File scripts/run-local-vendor-api.ps1 -Container -Port 5273
```

Run these commands from the repository root. The image accepts application source only; its Dockerfile-specific ignore file excludes local credentials, media and build outputs. The launcher reads the existing private local configuration and uses the existing database capability roles. It binds only IPv4/IPv6 loopback, runs the API as a non-root user with a read-only root filesystem, and mounts the existing local media directory separately. It never applies migrations or stops an occupied port. Port 5273 is a temporary preview; port 5272 is the normal API and uses `unless-stopped` restart policy. Pass `-Image sahulat-api:<tag>` to select a verified release image. Build and preview before replacing a running instance.

This local password-authenticated profile disables optional PostgreSQL GSS negotiation, avoiding a Kerberos-library probe in the minimal runtime image. It does not change the configured TLS mode or database permissions.

`-Container -FashionClip` retains the local FashionCLIP encoder integration through the existing launcher and private token file. The encoder uses the pinned local cache with downloads disabled. The explicit Development container profile permits only the exact Docker Desktop host bridge for HTTP ML calls; production keeps its existing HTTPS restrictions. Development cookies use ephemeral keys, so restarting the API requires signing in again. This local profile is not a production deployment configuration.

## Backend capabilities

The API exposes public catalog reads, customer accounts and addresses, offers,
idempotent cash-on-delivery checkout, orders, inventory reservations, vendor
fulfillment, platform administration, vendor catalog management, and the
Vendor Business Assistant. Vendor settings and owner/manager analytics read
reconciled commerce records and keep currencies separate. Commerce uses one vendor per order. External payment,
OTP, cache, and ML model integration remain later milestones.

Use dedicated non-superuser connection strings for `AssistantReader`,
`IdentityReader`, optional `CatalogWriter`, development-only
`RegistrationWriter`, `CommerceWriter`, and `AdminWriter`. Missing optional
writers return `503`; API startup never migrates the database.

## Vendor Business Assistant

The stateless `POST /api/v1/vendors/{vendorId}/assistant/queries` endpoint handles active/draft listings, draft products, low/unknown stock, product listing details, and publication checks. Sales and order questions return `unsupported`. The endpoint does not create assistant or commerce tables; it reads the existing catalog-core schema.

Configuration is supplied through environment variables (never commit credentials): `ConnectionStrings__AssistantReader`, `ConnectionStrings__IdentityReader`, and `Frontend__Origin`. Outside development, `DataProtection__KeysPath` must point to durable protected key storage so session cookies survive restarts. The backend verifies the existing Argon2id hash in `iam.users` and issues an HttpOnly, same-site session cookie. Every assistant request rechecks the user's active vendor membership and vendor status in PostgreSQL; the catalog SQL also includes the membership predicate. Browser POST requests require the configured frontend `Origin`.

Example request after `POST /api/v1/auth/login` has established a browser session:

```http
POST /api/v1/vendors/{vendorId}/assistant/queries
Origin: http://localhost:3000
Content-Type: application/json
Cookie: sahulat_session=<session cookie>

{"question":"Which products are low in stock?"}
```

Product-specific questions also accept `productId`. The endpoint returns a structured `answer`, `intent`, `outcome`, `evidence`, and `correlationId`; it never lets question text choose the vendor. No database migration is run by API startup.

Evidence links open `GET /api/v1/vendors/{vendorId}/catalog/products/{productId}` in the Next.js vendor UI. This read-only endpoint rechecks active membership on every request, returns a bounded product/listing snapshot, and uses `404` for records outside the authorized vendor. Unknown stock remains unknown rather than being displayed as zero.

`GET /api/v1/vendors/{vendorId}/catalog/products` returns a bounded, UUID-cursor page of non-archived products and their publication prerequisites for the authenticated vendor. The Next.js `/vendor/catalog` page displays these facts, creates drafts, and links to product details. Product search filters now select an eligible listing and variant in the same SQL candidate query.

`POST /api/v1/vendors/{vendorId}/catalog/products` creates a draft with a required name and description. Only active `owner`, `manager`, or `staff` members may call it; SQL checks the same permissions again at insert time. Set `ConnectionStrings__CatalogWriter` to a dedicated non-superuser login granted `sahulat_catalog_writer` from `database/provisioning/vendor_catalog_writer.sql`. Category, variant/listing, private image upload, stock and availability editing, and guarded owner/manager publication routes support the local catalog workflow. Unknown stock remains distinct from zero, and a stock update cannot reduce on-hand quantity below reservations.

The role scripts in `database/provisioning/` define separate reader, catalog,
registration, commerce, and admin capabilities. A database administrator must
provision dedicated logins and review effective privileges; the API does not
apply grants. Development registration routes support local testing. Actual
OTP/email verification remains unimplemented.

## Structured catalog attributes and filters

Backend migration `20261013_006_catalog_attributes_v1.sql` adds typed attribute
definitions, category mappings, controlled options, and product/variant value
tables. It seeds `Kurta` under `Women’s Clothing / Ready-to-Wear` with Color
and Size on variants and Fabric, Embroidery, Fit, and Occasion on products.
Color, Size, and Fabric are required for publication; unknown raw values are
retained with vendor provenance but do not satisfy controlled publication
requirements.

Apply migrations 001–006 through `scripts/apply-platform-migrations.ps1`.
Then rerun `database/provisioning/vendor_assistant_reader.sql` and
`database/provisioning/vendor_catalog_writer.sql` to grant access to the new
tables. Apply migration 006 and its grants before deploying the updated API,
because the new catalog endpoints and customer query reference those tables.
Database migrations and grants are never applied at API startup.
`scripts/verify-local-catalog-db.ps1 -Apply` runs rollback-only catalog and
attribute smoke checks against a local PostgreSQL 18 database after
the migrations and grants are present.

The vendor editor uses:

- `GET /api/v1/catalog/categories/{categoryId}/attributes` for dynamic fields
- `GET /api/v1/vendors/{vendorId}/catalog/products/{productId}/attributes`
  for current values
- `PUT /api/v1/vendors/{vendorId}/catalog/products/{productId}/attributes`
  to replace confirmed product and variant values

The existing category, variant, listing, stock, image, and publication routes
remain in use. Variant creation accepts optional `color`, `size`, and
`onHandQuantity`. Publication checks every required controlled product value
and every required value on each active variant.

The customer endpoint keeps its existing `/api/v1/catalog/products` route and
accepts hard filters such as:

```http
GET /api/v1/catalog/products?query=kurta&category=kurta&maxPrice=5000&currency=PKR&inStock=true&attribute=color:black&attribute=size:m
```

Attribute filters use repeated `attribute=key:option` parameters. Multiple
options for one attribute are ORed; separate attributes, price, category, and
confirmed in-stock requirements are ANDed. The response’s
`matchedListingId` and `matchedVariantId` identify the exact qualifying offer.
Following `matchedListingId` into product detail keeps that offer selected.
The confirmed in-stock filter requires a non-NULL inventory quantity greater
than reserved quantity; unknown stock and zero stock are not treated as
confirmed availability. This phase uses the existing PostgreSQL lexical path;
semantic/FashionCLIP ranking is unchanged.

## Local demo catalog

`scripts/seed-demo-catalog.ps1` imports the guarded `SAHULAT-3-DEMO-STORES-V1`
archive into local `sahulat_ai_dev`. It creates one isolated owner account per
vendor and keeps every product, variant, and listing in draft state with unknown
inventory by default. Product images are normalized into `backend/.local-media`;
vendor credentials are written to the ignored `backend/.local-demo-vendor-secrets.json`.

```powershell
# Validate only
.\scripts\seed-demo-catalog.ps1 -ArchivePath <archive.zip>

# Idempotent local import
.\scripts\seed-demo-catalog.ps1 -ArchivePath <archive.zip> -Apply

# Optional local storefront preview; demo products remain unavailable
.\scripts\seed-demo-catalog.ps1 -ArchivePath <archive.zip> -Apply -ClientFacing

# Remove only the deterministic demo dataset
.\scripts\seed-demo-catalog.ps1 -ArchivePath <archive.zip> -Purge
```

The script rejects non-local databases. `-ClientFacing` is an explicit local-only
preview mode: it publishes the demo records for the customer catalog, preserves
their demo/unverified descriptions, and marks availability as `unavailable`
because no real inventory evidence exists.

## Experimental live-catalog FashionCLIP

Apply backend migration `20261017_007_fashionclip_live_catalog_v1.sql` after
migrations 001â€“006 and rerun the assistant-reader and catalog-writer provisioning
scripts. The migration adds an isolated 512-dimensional image index, HNSW index,
and lifecycle trigger. Active catalog images are queued; uploads and image changes
requeue vectors, while draft-image removal marks the vector inactive. A backend
worker reads private objects, calls the authenticated Python embedding adapter,
and retries transient failures. Price, inventory, category, and attribute changes
remain SQL-owned and do not regenerate image embeddings.

The feature is disabled by default. To enable it, configure the backend with
`FashionClipCatalog__Enabled=true`, `FashionClipCatalog__BaseUrl`, a private
`FashionClipCatalog__ApiToken` of at least 32 characters, and a polling interval
from 1 to 30 seconds. The API also requires `CatalogWriter` and configured image
storage. Run `python -m sahulat_visual.catalog_embeddings_cli`; set
`FASHIONCLIP_CATALOG_API_TOKEN` through secret-managed process configuration and
provision pinned FashionCLIP weights locally. Keep the adapter on a private
network; production endpoints require HTTPS. Do not expose its token to the browser.

The experimental customer endpoints are
`POST /api/v1/catalog/search/experimental/fashionclip/text`, `/image`, `/multimodal`, and `/page`.
They encode queries on demand and query the live PostgreSQL image index. Search
requires published active products, active listings, `in_stock` availability,
and confirmed positive inventory. Price and category attributes are hard SQL
filters; each result includes the eligible listing and variant for the product page.
Multimodal retrieval sends `reviewedVoice=true` and the confirmed query after
transcription. The API accepts the legacy `audio` form field for provenance.
Retrieval receives the voice flag and uses the confirmed text.

The first response includes `totalCount` and a `nextCursor` when more results exist.
Send `{ "cursor": "..." }` to `/page` to continue the original filters and similarity
order. The encrypted cursor expires ten minutes after the search began and contains
no raw photo, audio or query text. Continuation rechecks the model version and
catalog eligibility. A changed ranked set, invalid cursor, or expiry returns `409`
and prompts a fresh search. Deployments with more than one API instance need the
same ASP.NET data protection key ring to read cursors across instances.
The frontend switch is separately opt-in with
`NEXT_PUBLIC_FASHIONCLIP_CATALOG_ENABLED=1`.

This lane remains experimental. Keyword search is the default catalog retrieval
path. Text queries reach the encoder in the language and wording the caller
provided. Multilingual parity and live-catalog relevance remain evaluation gates.

## Persisted cart (migration 008)

The customer Cart API is `/api/v1/cart`; `/preview` permits anonymous listing/quantity
quotes, while owned cart writes and checkout require the customer role. It uses
migration `20261113_008_persisted_cart_v1.sql` and the targeted grants in
`database/provisioning/cart_runtime.sql`. Apply neither implicitly at API startup.
No delivery fee or coupon is seeded. See
`docs/reviews/phase-2-cart-2026-11-13.md` at the repository root for verification,
the proposed migration checksum and the pending local deployment approval.

## Password recovery and session revocation

Migration 012 and `database/provisioning/auth_recovery_runtime.sql` add hashed,
expiring, single-use reset tokens through bounded identity functions. Password
changes invalidate previous cookie credential stamps. SMTP is configured through
`Smtp__*` environment settings; the local Docker launcher reads Windows-encrypted
`backend/.local-smtp.json` only when its authentication check has enabled it.
No SMTP credential belongs in source or image layers. See
`docs/reviews/auth-recovery-2026-11-15.md` for live state, tests and provider status.
