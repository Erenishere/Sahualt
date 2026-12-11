# Local development

1. `scripts/setup-dev.ps1`
2. Copy the root `.env.example` to `.env`, set a local `POSTGRES_ADMIN_PASSWORD`, then run `docker compose up -d postgres redis`. This starts a fresh PostgreSQL 18/pgvector environment with a persistent named volume; it does not run migrations. See `infrastructure/postgres/README.md` before reusing any existing PG16 data.
3. Review `scripts/apply-platform-migrations.ps1` in plan mode, then run it with `-Apply` to apply or verify canonical migrations 001/002/003 plus backend baseline 004 and commerce migration 005 explicitly.
4. Backend + frontend + ML services per layer READMEs
5. `scripts/verify-all.ps1`

For the already-running local Windows PostgreSQL service and the `sahulat_ai_dev`
URL in `ml-pipeline/.env`, run `scripts/verify-local-catalog-db.ps1 -Apply`
after migrations 001-005, then apply `backend/database/seeds/initial_apparel_categories.sql`
with `psql -v ON_ERROR_STOP=1`. `scripts/bootstrap-local-vendor.ps1` is plan-only;
`-Apply` creates six least-privilege API logins plus local test vendor and admin accounts.
Its generated credentials are stored in the ignored
`backend/.local-runtime-secrets.json` file with local-user access. This is
development data, never a production shared login. Run
`scripts/run-local-vendor-api.ps1` to start the API with those credentials.
In Development, `/vendor/register` creates a pending user, vendor, and owner
membership. The applicant cannot sign in yet. Review the application and run
`scripts/approve-local-vendor.ps1 -Email applicant@example.local` in plan mode,
then add `-Apply` to mark that local account and vendor active. This local
operator step also marks the email verified; it is not an email verification
service and must not be used as a production approval process.
`scripts/run-local-vendor-api.ps1` stores uploaded images under the ignored
`backend/.local-media/` directory. The API serves them only through an
authorized image endpoint; the directory is not a public static path. This
local option is accepted only in Development. Local image records and files
must stay together; switching this database to S3 requires migrating those
objects first.

For S3-compatible storage, set `Media__Provider=S3` plus
`Media__S3__Endpoint`, `Media__S3__Region`, `Media__S3__Bucket`,
`Media__S3__AccessKey`, and `Media__S3__SecretKey` in the backend process
environment. Without either storage option, image upload returns `503`.

## Isolated commerce acceptance on Windows

Use PostgreSQL 18 with pgvector 0.8.6 installed and the existing frontend dependencies.
The preview uses a separate loopback PostgreSQL cluster on 55437, API on 5283, and
frontend on 3023. Apply the migrations and capability grants first.

```powershell
.\scripts\run-completion-preview.ps1 -Mode Database
```

Start the preview API and frontend in separate terminals.

```powershell
.\scripts\run-completion-preview.ps1 -Mode Api
.\scripts\run-completion-preview.ps1 -Mode Frontend
```

From the repository root, provision the synthetic administrator and exercise the real
commerce workflows in Chrome.

```powershell
.\scripts\run-completion-preview.ps1 -Mode Admin
node frontend/tests/completion-commerce.browser.cjs
node frontend/tests/completion-shells.browser.cjs
```

The browser run registers two vendors and a buyer, then uses the existing application
entry points to approve stores, publish variants, place and fulfill COD orders, submit
a verified review, and retry failed checkout attempts. The simulated admin request
failure is identified separately in the results. Each run writes its results and
screenshots under `backend/obj/sahulat-completion-preview/evidence/`. The same ignored
preview directory holds synthetic accounts, local media and private test credentials.

To verify the optimized frontend, stop the preview frontend and run
`.\scripts\run-completion-preview.ps1 -Mode ReleaseFrontend`. This builds and starts
Next.js on the same loopback port with a separate build directory. Rerun both Chrome
checks against this build. The screen matrix uses 320, 390 and 1440 pixel widths.
It covers English and Urdu on the listed routes and checks Sindhi and Pashto
direction and keyboard navigation on each role's landing page.

To exercise reviewed voice search, run the local `voice-http-v1` service on port 8001
and start the preview API with `-Mode Api -Voice`. Use permission-cleared audio for
preview checks. The default commerce preview keeps FashionCLIP and experimental Pashto disabled.

For an opt-in live FashionCLIP smoke test, use the pinned local model cache. Start
these in separate terminals after applying the preview migrations and grants.

```powershell
.\scripts\run-completion-preview.ps1 -Mode Embedding
.\scripts\run-completion-preview.ps1 -Mode Api -FashionClip
.\scripts\run-completion-preview.ps1 -Mode Frontend -FashionClip
node frontend/tests/completion-fashionclip.live.cjs
```

The test uses a published synthetic item from the commerce browser run. Wait for
the catalog worker to index its image. The encoder listens on 8767 and uses a private
token from the ignored preview directory. For the default baseline, start the API
and frontend without `-FashionClip` and run the same test with `--baseline`.
