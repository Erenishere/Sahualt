# Voice serving Urdu and Sindhi V1

The voice HTTP service routes caller `en` to the existing pinned Whisper large-v3,
and `ur` / `sd` to Canopy-M (`urd` / `snd`). Pashto uses a separately gated
experimental endpoint described in [VOICE-PASHTO-EXPERIMENTAL](VOICE-PASHTO-EXPERIMENTAL.md).
Requests cannot
choose a model. MMS and BuzzASR remain evaluation-only; their adapters and evidence
are retained. No fine-tuning is performed and `configs/asr_training_v1.json`
remains blocked and unchanged.

Canopy-M: ProximaAI/Canopy-M, Apache-2.0, 57.9M parameters, about 231 MB.
Revision: `8b6556c3e06dec24726816e6a32e8be27fdbc881`.
Checkpoint: `canopy-m.pt`, SHA-256
`4b06bf3a7db804746b6b3a72920d756cac2bc8871afd8958b3f517779c630a83`.
Vocabulary: 181; CTC blank id: 0. Greedy CTC uses the caller language id,
followed by the existing NFC/whitespace transcript normalizer.

## Reported full-test comparison

These figures are the supplied reported full-test run, not a rewritten historical
benchmark. This implementation does not rerun or independently verify that run.
Scoring used whitespace-only WER/CER, greedy CTC, and caller language ids.

| Language | Utterances | Canopy-M WER | CER | Whisper-small WER on same test |
| --- | ---: | ---: | ---: | ---: |
| Urdu | 299 | 0.40 | 0.15 | 0.92 |
| Sindhi | 980 | 0.30 | 0.12 | 1.03 |

Sindhi FLEURS is the same corpus family as Canopy-M's declared Sindhi training
split; its result may overestimate independent shopping-audio performance. Urdu
FLEURS was not part of its declared training. Both tests contain read speech,
not independent shopping audio. No production quality or latency SLO follows from
these numbers. Frozen gates, eval_voice reports and training registries are untouched.

## Offline operation

Provision both pinned checkpoints before startup, set `HF_HUB_OFFLINE=1`, and
install the optional `voice-canopy` dependency (inference source pinned to
`13b8e7ad194aa07cc3c5834408fbe69fe7b63f1c`) with compatible CPU torch/torchaudio.
The adapter verifies the cached checkpoint checksum before loading its local path;
it never invokes Hub download loading. Missing weights, checksum mismatch, missing
runtime, invalid tokenizer, or loading failure keep readiness at 503. Both models
must load for service readiness. Model startup remains offline.

## Combined retrieval

The browser transcribes the completed recording first and presents the transcript
for review. It combines the reviewed transcript with any typed text and sends one
query to the backend. The recording, when included, is provenance only: the search
route never transcribes it again. The backend embeds the confirmed query and image,
when present, and sums the two unit tower vectors and normalizes
the sum; a sole tower is passed through. Opposite vectors with no fused direction
are rejected. One vector enters the existing eligible in-stock listing query;
there is no separate ranking pass or index. A downstream outage returns 503.

## Verification scope

Unit tests use fake decoding and never download weights. The browser regression
`frontend/tests/fashionclip-multimodal.browser.cjs` runs with Playwright against a
frontend started with the catalog flag and `NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:5272`.
It stubs backend HTTP responses, including 503, and checks deferred attachments,
all three languages, all inputs together, filters, products, cache reloads and
missing-cache recovery. It does not validate real inference, model-service outages,
SQL ranking or end-to-end catalog readiness. Run with an existing Playwright
installation available to Node; `BROWSER_TEST_URL` overrides frontend port 3100.
