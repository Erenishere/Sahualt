# ASR Training Data Pipeline V1

This workstream prepares a reproducible Pashto and Sindhi fine-tuning pipeline.
It is separate from the frozen EVAL-VOICE-V1, FLEURS-VOICE-V1,
EVAL-VOICE-ALT-V1/V2, and SINDHI-HOLDOUT-V1 evidence. It does not change the
production voice router or authorize training or model selection.

## Current milestone

The current milestone is a metadata-only audit of Common Voice Scripted Speech
27.0 Pashto and Sindhi and the exact public model repositories for Pashto Ghag
and Canopy-M. The audit retrieves publisher pages, model-card/config/tokenizer
metadata, repository file inventories, and source-code inventories only. It
never retrieves Common Voice archives or model weight files.

The source registry pins the Common Voice corpus identity to
cv-corpus-27.0-2026-09-11. Mozilla's page gives different public release dates
for the Pashto and Sindhi dataset pages. Those dates are preserved separately;
they are not treated as different corpus versions.
The source page's release-date display is recorded from the page review, but is
not machine-revalidated by the metadata fetch. Dataset identity, archive name,
license, restrictions, counts, and split counts are machine-revalidated.

## Audit findings

| Source | Publisher facts | Training implication |
| --- | --- | --- |
| Common Voice 27 Pashto | 97.70 GB; 4,802,725 clips; 3,032,803 validated clips and 3,336.84 validated hours; 8,426 published speaker labels | Metadata size makes full archive acquisition a separate storage and bandwidth decision. Only 268,216 validated clips are assigned to the publisher's train/dev/test splits. Custom speaker-disjoint splits must be planned before samples are assigned. |
| Common Voice 27 Sindhi | 1.33 GB; 66,263 clips; 328 validated clips (0.36 hours); 65,569 unresolved clips; 35 published speaker labels | The validated-only subset is small. The unresolved bucket is not a ready-to-train substitute; it requires separate audio/transcript review and explicit inclusion policy. |
| Pashto Ghag | Pinned Whisper Medium checkpoint; model card declares 73,355 Common Voice 17 Pashto clips / 54.391 hours. The public repository contains inference artifacts, not optimizer state. | Fine-tuning from its weights requires a fresh optimizer. Cross-release v17/v27 audio and transcript overlap remains a gate. |
| Canopy-M | Pinned 57.9M Conformer-CTC checkpoint. Published config and tokenizer agree on 181 tokens; token 0 is the CTC blank. The model card declares Common Voice Sindhi and FLEURS Sindhi training exposure. | Public metadata supports an architecture/tokenizer audit, but the actual checkpoint tensor schema and a reproducible training loop have not been verified. Do not start Sindhi training from this checkpoint yet. FLEURS remains contaminated for Canopy-M model selection. |

Common Voice's CC0-1.0 declaration does not remove its publisher restrictions:
do not identify speakers and do not re-host or re-share the dataset. Speaker
keys may only be used as opaque grouping keys for split assignment.

## Data pipeline and gates

1. **Source acquisition:** pin publisher identity, release, license, terms,
   archive checksum, and source manifests. Raw files remain immutable. Do not
   download the 97.70 GB Pashto archive until storage and acquisition are
   deliberately scheduled.
2. **Audio and transcript QA:** decode and inspect audio, flag silence,
   clipping, corruption, duration anomalies, and audio/text mismatches. Preserve
   source text and audio. Keep text normalization separate from scoring
   normalization; preserve Pashto and Sindhi script-specific characters.
3. **Leakage and deduplication:** exact audio hashes, re-encoded/perceptual
   matching, transcript hashes, and speaker-group overlap. Audit CV v17/v27
   overlap for Ghag. Record every exclusion reason. Same text from distinct
   recordings is not an audio duplicate.
4. **Frozen development splits:** deduplicate before split assignment. Assign
   by opaque speaker key when available; otherwise mark the split as not
   speaker-independent. Start with a 90/5/5 train/validation/internal-test
   target, then freeze actual proportions in the preregistration after eligible
   sample counts are known. Freeze JSONL manifests and checksums. These splits
   are not the independent final holdout.
5. **Model-specific preprocessing:** Whisper features and Pashto tokenizer/task
   settings for Ghag; Canopy CTC targets, blank handling, vocabulary and model
   config only after full compatibility verification.
6. **Training and promotion:** begin with a reproducible pilot after the data
   gate. Keep checkpoint selection on validation only. Do not use frozen
   EVAL-VOICE-V1/FLEURS or SINDHI-HOLDOUT-V1 for training, augmentation, or
   checkpoint selection.

The independent Sindhi holdout remains 0/100 recordings and NOT_RUN. Its
collection and freeze protocol is not replaced by Common Voice.

## Current gate

The metadata audit is read-only with respect to audio and weights. The training
gate stays BLOCKED until archive checksums, selected manifests, audio QA,
transcript QA, deduplication, and cross-release leakage reports are frozen.
Canopy-M additionally requires an approved training loop and verification of
the actual checkpoint tensor names/shapes against the pinned config. No
fine-tuning, scoring, or production-selection command is provided in this
milestone.

## Commands

Run from ml-pipeline:

    python scripts/audit_asr_training_v1.py preregister
    python scripts/audit_asr_training_v1.py verify-protocol
    python scripts/audit_asr_training_v1.py audit --allow-network
    python scripts/audit_asr_training_v1.py verify-audit
    python scripts/audit_asr_training_v1.py status

The audit only permits bounded HTTPS metadata responses. It records hashes and
selected aggregate fields, not raw transcripts, audio, speaker identifiers,
archives, or model weights. A changed publisher release requires a new
protocol version; existing evidence is immutable.
