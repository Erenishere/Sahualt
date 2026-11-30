# Voice HTTP V1

Status: **internal serving code implemented; customer production launch blocked**.
This adapter does not change the frozen voice decoding, normalization, FLEURS
results, or alternative-model comparisons. Its versioned contract is
`configs/api/voice-http-v1.openapi.json`.

## Serving boundary

`sahulat_api.voice` routes English to the pinned Whisper large-v3 adapter and Urdu/Sindhi to the pinned Canopy-M Conformer-CTC adapter on CPU. See [VOICE-SERVING-UR-SD-V1.md](VOICE-SERVING-UR-SD-V1.md) for pins, reported full-test figures, overlap limitations, and offline provisioning.
The model revision is pinned in `sahulat_voice.contracts`; startup requires
`HF_HUB_OFFLINE=1`, locates the cached `model.safetensors` at that revision,
checks its whole-file SHA-256 against the verified checkpoint, and loads the
model before readiness succeeds. Missing or different weights keep readiness
at 503. The service never downloads a model, accepts a model name from a
request, or falls back to MMS. MMS is excluded from this commercial-use path
because its published license is CC BY-NC 4.0.

The supplied CLI binds only `127.0.0.1`, one worker, no access log, and no
trusted proxy headers. There is no browser CORS or authentication. Put an
authenticated, rate-limited backend gateway in front of this service before
any customer access. Do not expose the loopback adapter publicly.

`POST /api/v1/transcriptions` accepts a raw `audio/wav` body and an explicit
`X-Voice-Language` header. The serving codes are `en`, `ur`, and `sd`.
`AI_VOICE_LANGUAGES` defaults to `en,ur,sd`; Pashto configuration is rejected.
Canopy-M is never given English or Pashto. Both cached checkpoints are verified
and loaded before readiness; Canopy-M does not use the Transformers loader.
The underlying evaluation adapters still declare all four languages. The
existing voice validator requires mono, PCM16, 16 kHz, 0.1 to 30 seconds, at
most 2 MiB. Streaming upload
bytes, declared length, upload duration, media/encoding, and one CPU inference
admission are bounded. A disconnected request keeps its admission slot until
the underlying synchronous model call finishes. There is no queue or retry.

Successful responses return normalized text, declared language, model and
revision, exact audio SHA-256, and transcript checksum. Raw audio, paths,
decoder raw text, and latency observations are not returned or persisted.
Responses include `Cache-Control: no-store`. Errors have a fixed
`{"error":{"code":"...","message":"..."}}` shape and do not expose model
exceptions or local paths. Liveness is separate from model readiness.

## Local, internal smoke

Provision the pinned Whisper and Canopy-M assets in the local Hugging Face cache first.
A real-model smoke requires both checkpoints and the Canopy runtime. From `ml-pipeline/`:

```powershell
& .\.venv\Scripts\python.exe -m pip install -e '.[ml,api,voice-canopy]'
$env:HF_HUB_OFFLINE = '1'
$env:AI_VOICE_MODEL = 'whisper'
$env:AI_VOICE_LANGUAGES = 'en,ur,sd'
& .\.venv\Scripts\python.exe -m sahulat_api.voice_cli --port 8001
```

Then check `GET http://127.0.0.1:8001/health/ready`. A successful
transcription requires a real, consented WAV recording in the validated
format and an explicit language code. Do not use frozen evaluation audio as a
serving smoke or rewrite historical evidence. Synthetic tests inject a fake
adapter and do not assert model accuracy or service latency.

## Evidence and operational limits

The serving change does not approve training or establish production accuracy.
Independent shopping audio, latency/resource measurements and operational SLOs
remain necessary. Sindhi FLEURS overlaps the declared training corpus family;
Urdu FLEURS was not declared training data. Both are read speech. See the serving
note for the reported full-test comparison. Pashto remains outside this change.
Frozen evaluation evidence and the blocked ASR training registry are unchanged.
