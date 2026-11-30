# ASR-TRAINING-DATA-V1 source audit

- Metadata audit: VERIFIED_METADATA_ONLY
- Training gate: BLOCKED
- Observed at: 2026-10-17T09:21:14Z
- Audio archives downloaded: no
- Model weights downloaded: no
- Model execution or training: no

| Dataset | Total clips | Validated clips | Validated hours | Other/unresolved |
| --- | ---: | ---: | ---: | ---: |
| Common Voice 27 Pashto | 4802725 | 3032803 | 3336.84 | 1562817 |
| Common Voice 27 Sindhi | 66263 | 328 | 0.36 | 65569 |

Canopy-M metadata: 57877997 parameters, 181 tokens, blank id 0. Training remains blocked pending a reviewed training loop and checkpoint tensor schema.

## Blockers

- Common Voice archive hashes and sample manifests have not been acquired or frozen.
- Audio quality, transcript review, exact/near-duplicate checks, and speaker-grouped splits are pending.
- Pashto Ghag Common Voice 17 to Common Voice 27 cross-release overlap is unresolved.
- Canopy-M has no public training-loop path in the pinned inference repository; its weight tensor schema has not been inspected.
- Canopy-M declares Sindhi Common Voice and FLEURS exposure; Common Voice release overlap is unresolved and frozen FLEURS is not an independent selection set.
- SINDHI-HOLDOUT-V1 remains pending at 0 of 100 recordings; no independent promotion evidence exists.
- Canopy-M Hub API reports public access, but its pinned inference README says private; confirm access policy with the publisher.

This report contains aggregate publisher metadata and repository file metadata only. It contains no audio, raw transcript, speaker identifier, or model weights.
