# Phase 2 fresh backend preview and rollout

Date: 2026-11-13. Authorization: the user explicitly approved “backend preview and verified rollout” after the frontend-only update. The customer phase remains in progress; this completes deployment of the tested Search sorting/count contract, not the complete marketplace MVP.

## Current result

The fresh API is running at `http://localhost:5272` in the existing project's Linux Docker deployment. `http://localhost:3000/search?mode=text` now receives exact eligible totals and server-wide price/newest sorting from that API. The existing local catalog currently has seven eligible products. These are existing development records, not certification of production business data.

Liveness and readiness both return 200. Real catalog pagination agrees with the complete result order and total for catalog order, price ascending, price descending and newest. “Newest” uses public publication time, with UUID tie-breaks and null publication dates last. The old Windows API PID 3988 and its launcher were retired during the authorized cutover. Windows Application Control was unchanged; a current probe still blocked the fresh Windows assembly, so no cached Windows build is presented as fresh execution.

- Running container: `sahulat-api-5272`.
- Image tag: `sahulat-api:search-20261113`.
- Verified immutable image: `sha256:a9aa3855eace9a56d63e0fdd09ceb451a520cd059362be37e203a7ef1e89807d`.
- Runtime: non-root UID 1654; read-only root filesystem; temporary `/tmp`; dropped Linux capabilities; no-new-privileges; loopback IPv4/IPv6 port bindings; existing local media mounted separately.
- Main restart policy: `unless-stopped`. The temporary backend preview on 5273 and the unused deployment candidate were removed after verification. The separately approved frontend preview on 3002 was left unchanged.
- Sanitized runtime metadata: `docs/uat/phase-two-backend/runtime.json`. Source fingerprints: `source-hashes.json` in the same directory.

## Implementation and operational changes

Extended `scripts/run-local-vendor-api.ps1` instead of creating a parallel configuration system. `-Container -Port 5273` starts an isolated API preview; `-Container -Port 5272` starts the normal API when its port is free. It reads the existing private configuration, passes secrets through environment variables without printing them, uses the same dedicated database logins, preserves local media, and refuses occupied ports. `-Image` selects a release tag; the generic default is `sahulat-api:local`. The existing native launch/rollback paths remain available.

The existing backend Dockerfile now restores/publishes the API project and runs as the base image's application user. Its Dockerfile-specific ignore file admits application source only, excluding local credentials, media, `bin` and `obj`. No package was added and no application dependency was upgraded.

The local container must reach the existing host-side encoder. The explicit `LocalRuntime:AllowDockerHostHttp` profile permits the exact `host.docker.internal` hostname only in Development. Production cannot enable this HTTP exception through configuration; its existing HTTPS checks remain. Tests cover both environments and reject arbitrary or lookalike HTTP hosts. Native/local defaults are unchanged.

The existing encoder's private token was only available to its old processes; the current launcher's token file was absent. During the authorized cutover, the known old encoder was stopped and the existing launcher restored it using the pinned local model cache, offline settings and a fresh private token. The token remains in the established ignored runtime path and was never printed or committed. Model identity/dimension/version were checked. One real experimental text request returned HTTP 200 and a positive-stock match. This is operational connectivity evidence, not a new benchmark, holdout result or production-readiness claim. Standard voice inference was not run; the fresh transcription route was verified to reject missing audio with 400 before invoking a model.

Development authentication uses ephemeral keys. The backend restart invalidates earlier development cookies; existing users need to sign in again. The normal frontend flags remain unchanged: live FashionCLIP and experimental Pashto are disabled in the main frontend bundle.

## Verification evidence

| Check | Executed result | Artifact |
|---|---|---|
| Fresh Linux backend suite, including container profile/security tests | 118 passed, 0 failed, 0 skipped | `backend/obj/phase1-verification/79f6e455ee00/results/phase1.trx` |
| Final PostgreSQL search/publication regression after publication-time correction | 5 passed, 0 failed, 0 skipped | `backend/obj/phase1-verification/89ae633665d6/results/phase1.trx` |
| Actual catalog/API/browser preview | 8 passed | `docs/uat/phase-two-backend/preview/results.json` |
| Actual customer/vendor/admin preview routes | 27 passed, no skips | `docs/uat/phase-two-backend/preview/roles/results.json` |
| Actual catalog/API/browser after main cutover | 8 passed | `docs/uat/phase-two-backend/main/results.json` |
| Actual customer/vendor/admin routes after main cutover | 27 passed, no skips | `docs/uat/phase-two-backend/main/roles/results.json` |
| Search failure/state regressions plus real API capability check | 19 passed | `docs/uat/phase-two-search/results-main.json` |
| Experimental FashionCLIP connectivity | HTTP 200, one positive-stock match, accuracy not evaluated | `docs/uat/phase-two-backend/fashionclip-connectivity.json` |

The full backend run preceded the final publication-time SQL correction; the final targeted PostgreSQL/HTTP tests then verified that correction with intentionally different creation/publication timestamps. No subsequent application source change was made. The final profile warning adjustment is launcher configuration only.

The eight real-catalog checks use no synthetic successful responses or new products. They verify all four complete-set sort orders across pages, exact and filtered totals, browser sort/URL restoration, mounted photographs, empty results, invalid sort rejection, write-origin protection, fresh transcription-route validation, guest authentication, readiness and 1440/768/390/320px layouts. The 27 routed checks use the real API, an existing vendor fixture and isolated temporary customer/admin accounts. Their copied password hashes and private credentials were not printed. Both fixture sets were removed; a subsequent read-only metadata query confirmed zero remaining temporary browser accounts.

Six configured runtime database roles were confirmed non-superuser, with no create-role, create-database, replication or bypass-RLS attributes. The live API was exercised using those existing restricted roles. In particular, preview caught an attempted read of the private product creation timestamp that the broader scratch test role allowed. The implementation was corrected to use the already-authorized public publication timestamp. No source database grant, schema migration, PostgreSQL restart, seeded product, stock change or placed order was required for this rollout. Normal enabled indexer activity remains part of the existing runtime.

These checks establish this runtime and the listed read/auth flows. They do not establish a new complete purchase, fulfillment or review journey; load/scalability testing; production data quality; real voice accuracy; or the pending customer-phase features listed in the Search review.

## Remaining maintenance

The deployed runtime has zero API/indexer error log entries in the final inspected logs, and one nonfatal startup warning that optional `libgssapi_krb5.so.2` is absent. Password authentication and the checked API routes work. The minimal image does not require Kerberos for this local profile. The launcher now sets `GSS Encryption Mode=Disable` for local container connections, preserving the TLS mode and permissions; a refreshed preview verified readiness/catalog access with zero such warnings.

Applying that warning-only configuration adjustment to the already healthy main container requires another restart. Automatic approval review rejected both the combined replacement command and a safer reversible switch with the sole stated reason “blocked by policy.” The main service was therefore left unchanged, the unused candidate and temporary preview were cleaned up, and the warning-only adjustment remains unapplied to main until a permitted restart. No attempt was made to alter Windows policy or bypass the rejected action.
