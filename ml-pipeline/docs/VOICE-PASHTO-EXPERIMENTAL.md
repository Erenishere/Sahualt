# Experimental Pashto voice search

Pashto Ghag is an opt-in research integration. Its 50-record reference evaluation
does not establish independent shopping-audio accuracy or production readiness.
The separate endpoint preserves the frozen `voice-http-v1` contract.

The voice process must use the existing verified local checkpoint and acquisition
evidence under `ml-pipeline/.cache/voice/huggingface` and
`ml-pipeline/artifacts/eval_voice_alt_v1`. Startup verifies these assets offline;
if loading fails, English/Urdu/Sindhi stay available and Pashto returns 503.
Loading the additional 3 GB checkpoint requires substantial memory and startup time.

For a fresh local startup, in the voice process set `HF_HOME` to
`ml-pipeline/.cache/voice/huggingface`, `HF_HUB_OFFLINE=1`, and
`AI_VOICE_EXPERIMENTAL_PASHTO=1`, then run
`ml-pipeline/.venv/Scripts/python.exe -m sahulat_api.voice_cli --port 8001`.
Start a freshly built API and use `scripts/run-local-frontend.ps1 -FashionClip -Pashto`
for the experimental language selector. Existing processes must be restarted
separately to load new backend code and process environment settings.

The frontend combines typed text with the reviewed transcript into one query.
The multimodal API treats that query as authoritative. Its legacy `audio` field
is provenance only and never triggers another transcription; audio without a
reviewed query is rejected. Recordings are not persisted by this search path.
The ASP.NET transcription endpoint accepts `ps` and forwards it only to the
separately gated experimental ML endpoint; an unavailable gate returns 503.
Pashto partial transcription is disabled to avoid concurrent repeated inference.
Do not expose it as production-ready without independent evaluation and live UAT.
