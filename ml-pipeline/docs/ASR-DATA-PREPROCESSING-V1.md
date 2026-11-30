# ASR Data Preparation V1

This stage prepares locally acquired Common Voice Pashto v27 and Sindhi v27
`validated.tsv` data for review. It does not download corpora or model weights,
run inference, train a model, or change the frozen EVAL-VOICE-V1/FLEURS evidence.

## Run

From `ml-pipeline`, first acquire and extract the approved source archive using
the separately documented acquisition process. Keep the archive and extracted
source under ignored `data/` paths. Install no additional Python packages for
this stage; MP3 and noncanonical WAV decoding requires an existing `ffmpeg`
binary. The canonical mono 16 kHz PCM16 WAV path needs only Python's standard
library.

```powershell
..\.venv\Scripts\python.exe scripts\prepare_asr_training_v1.py `
  --source common_voice_27_pashto `
  --metadata-tsv data\raw\common-voice-27\ps\validated.tsv `
  --clips-root data\raw\common-voice-27\ps\clips `
  --archive data\raw\common-voice-27\pashto.tar.gz `
  --output data\processed\asr_training_prep_v1\pashto-v27-audit-01 `
  --max-samples 1000
```

Use `common_voice_27_sindhi` for Sindhi. `--output` must be a new path beneath
`data/processed/asr_training_prep_v1/`; existing output is never overwritten.
The runner accepts only `validated.tsv`, records the metadata/archive SHA-256,
preserves source transcripts in local ignored JSONL, and stores only opaque
speaker-group hashes. It never copies a source speaker ID into an artifact.
The sample-limited run processes the first N rows in TSV order and is only a
tooling smoke check; it is not representative training data. Full-source
processing requires `--full-source`. Pashto's 3,336.84 validated hours would
produce about 384 GB of uncompressed PCM16 WAV audio, so check free disk space
before opting into the full pass. Full-source mode also requires `--archive` so
the exact downloaded archive can be checksummed before processing.

Each decoded clip is emitted under a sharded `audio/` directory as canonical
mono 16 kHz signed PCM16 WAV. Source files remain untouched. Decode failures,
empty transcripts, and silence are quarantined with explicit reasons. Clips
under 0.5 seconds, over 20 seconds, or with at least 0.1% near-full-scale
samples receive review flags; those thresholds do not silently delete data.

## Split and leakage policy

Eligible clips are grouped by source speaker and assigned deterministically to
90% train, 5% validation, and 5% internal test targets using a recorded seed.
Missing speaker IDs are assigned per sample but block speaker-disjoint status.
Splits report duplicate raw audio, duplicate decoded PCM, duplicate normalized
transcripts, and transcript hashes that cross split boundaries. Transcript
normalization for duplicate detection is limited to Unicode NFC and whitespace
collapse; training transcripts stay unchanged. No duplicate is automatically
deleted.

This version reports near-duplicate audio, language/audio agreement, and
cross-release audio overlap as pending. Pashto v17/v27 overlap is a blocker.
Sindhi FLEURS exposure and the pending SINDHI-HOLDOUT-V1 remain unchanged.
Consequently every generated report has `training_status: BLOCKED`; a prepared
split is not a training approval or an independent benchmark.

## Output

- `manifest.jsonl`: one source row per distinct sample, original transcript,
  raw and decoded audio hashes, QA flags, opaque speaker group, and split.
- `audio/`: canonical derived WAV files for successfully decoded samples.
- `report.json`: source hashes, counts, quality flags, duplicate and overlap
  summaries, split proportions, manifest checksum, and explicit gate blockers.

No Common Voice archive or audio is currently bundled by this tooling. The
dataset audit and split counts remain pending until the user supplies locally
acquired data. The resulting `data/` artifacts are ignored by Git.
