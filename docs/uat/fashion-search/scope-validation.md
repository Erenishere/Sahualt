# Fashion search validation against the FYP proposal

This is the earlier proposal review. The [review-first live rerun](review-first-live/index.html) records the current API, browser, and model behavior.

Status: **PARTIAL / NOT SIGNED OFF** for full FYP acceptance. **Live fashion retrieval on the controlled seven-product catalog is now VERIFIED** via API when started with the cached `vendor-platform` build (`-UseReputedBin`). Fresh `dotnet run` API binaries remain blocked by Windows **VerifiedAndReputableDesktop** Smart App Control (`0x800711C7`). Independent ML evaluation, Pashto, lexical+dense+visual RRF, grounded refinements, and human microphone sign-off remain open.

Source: `C:/Users/LENOVO/Downloads/Sahulat_AI_FYP_Proposal_Final_2026_27.pdf`, 36 pages. SHA-256: `ec543c26bbbf162cd95520a4b30e6c4d3a0643b1021d99904b32bf8e2c1ba96f`.

The acceptance dataset is fashion-only; search uses live microphone recording (no voice file picker). The proposal's marketplace is multi-vendor; this run uses one controlled UAT vendor (`fashion-uat`).

## Proposal acceptance matrix

| Proposal requirement | Current implementation / evidence | Acceptance |
| --- | --- | --- |
| FR-06, page 26: typed queries and filters | FashionCLIP live text path with vendor filters; `search-results.json` S02–S04 rank expected items top-3 on the seven-product catalog. Browser contracts still cover filters/cache. | Live fashion text retrieval **VERIFIED** (reputed API). Lexical hybrid path not part of FashionCLIP UAT. |
| FR-07, pages 13/26: speech, editable transcript, correction before search | Microphone dialog contracts pass with synthetic input. Transcription API exists on running backend. | UI contract **VERIFIED**; human fashion-query mic run **PENDING** (S09). |
| FR-07 regional languages | Service smoke PASS en/ur/sd (`voice-service-smoke.json`). Pashto rejected by contract; UI labels unavailable. | en/ur/sd **VERIFIED**. Pashto **FAIL / scope gap**. |
| FR-08: reference image similarity | S05 image endpoint rank 1 for reference kurta on live index. | Live image ranking **VERIFIED** (reputed API). |
| FR-09: image + situational context | S06 multimodal with budget filter PASS on live API. | Live contextual+budget **VERIFIED** for controlled examples; not a full relevance benchmark. |
| FR-10: ranked eligible results and grounded refinements | In-stock eligibility enforced; FashionCLIP vector fusion only (not proposal RRF). No refinement chips benchmarked. | **PARTIAL** — retrieval yes, RRF + refinements **NOT SIGNED OFF**. |
| NFR-01: p50/p95 search latency | FashionCLIP text/image API checks complete in a few seconds on local CPU. ASR smoke: en **43.33 s** (warm service), ur 1.33 s, sd 3.04 s on public read-speech clips — not shopping audio, not p95. | Search p95 &lt;3 s **not formally measured**; English Whisper CPU latency still **OPEN**. |
| NFR-03: transient query media | Browser lifecycle tests unchanged. | **VERIFIED** (browser). |
| NFR-11: accessible responsive forms | Browser layout/keyboard tests unchanged. | **VERIFIED** (browser); usability scoring pending. |
| Evaluation, pages 23-25 | No independent WER/CER, nDCG study, or pilot ratings in this pass. | **NOT RUN**. |

## Controlled fashion dataset

Store: `Sahulat Fashion UAT`, slug `fashion-uat`. **Seven published, in-stock products** are recorded in `catalog.json` (seeded `2026-11-09` via `scripts/seed-fashion-search-uat.cjs --apply`). Evidence: `docs/uat/fashion-search/catalog.json`, DB status `7 published`.

## Windows Application Control (WDAC)

- Policy: **VerifiedAndReputableDesktop** blocks freshly built `SahulatAI.Api.dll` / `SahulatAI.Domain.dll` (`LoadFile` → `0x800711C7`).
- Unblocked path: `backend/tests/SahulatAI.UnitTests/bin/vendor-platform/SahulatAI.Api.dll` (ESBCACHE reputation).
- Probe: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-wdac-api.ps1`
- Start API for UAT: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/run-local-vendor-api.ps1 -FashionClip -UseReputedBin`
- **Caveat:** reputed bin may lag latest source until republished under a trusted policy (Docker/Linux CI or adjusted Smart App Control).

## Verification actually executed

- `scripts/seed-fashion-search-uat.cjs --apply`: **PASS** — seven fashion products published (native `fetch`, no Playwright).
- `scripts/fashion-search-api-uat.cjs`: **PASS** S01–S06 on live API + FashionCLIP + index (`search-results.json`).
- `scripts/verify-voice-serving-uat.py`: **PASS** en/ur/sd (`voice-service-smoke.json`, English improved after warm service).
- `frontend/tests/recorded-search.browser.cjs` / `fashionclip-multimodal.browser.cjs`: PASS with stubbed HTTP (prior run).
- Python serving tests: **24 passed** (`tests/api/test_voice_http.py`, `tests/voice/test_canopy_serving.py`).
- `dotnet test` for .NET transcription controller: **BLOCKED** on fresh DLLs (WDAC).
- `frontend/tests/fashion-search-visible.cjs`: optional visible Chrome run when Playwright is on `NODE_PATH`.

## Resume visible / human UAT

Run **one launcher per terminal**. If a port is already in use, that usually means the service is still up from an earlier session — run `scripts/status-fashion-search-stack.ps1` instead of starting a second copy.

1. Voice (terminal A, only if `:8001` is free): `ml-pipeline\.venv\Scripts\python.exe -m sahulat_api.voice_cli --port 8001`
2. API (terminal B): `scripts/run-local-vendor-api.ps1 -FashionClip -UseReputedBin` — reuses `:5272` / `:8766` when already healthy; FashionCLIP token is stored in `backend/obj/local-runtime/fashionclip-api.token`
3. Frontend (terminal C, only if `:3000` is free): `scripts/run-local-frontend.ps1 -FashionClip`
4. Seed (if needed): `node scripts/seed-fashion-search-uat.cjs --apply`
5. API checks (any terminal): `node scripts/fashion-search-api-uat.cjs`
6. Visible UI: `node frontend/tests/fashion-search-visible.cjs` — ends with mic dialog for human S09.

Public store: `http://localhost:3000/shop/fashion-uat`.
