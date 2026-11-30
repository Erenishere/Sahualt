from pathlib import Path
from typing import Any

from ..benchmark.io import file_sha256, put_json, read_canonical_json, read_json, record_checksum
from ..errors import ErrorCode, VoiceError

PROTOCOL_ID = "ASR-TRAINING-DATA-V1"
CONFIG_PATH = "configs/asr_training_v1.json"
PROTOCOL_GATE_PATH = "configs/gates/asr_training_v1_protocol.json"
AUDIT_GATE_PATH = "configs/gates/asr_training_v1_audit.json"
AUDIT_JSON_PATH = "reports/asr_training_v1_source_audit.json"
AUDIT_MARKDOWN_PATH = "reports/asr_training_v1_source_audit.md"

FROZEN_PATHS = (
    "configs/eval_voice_v1.json",
    "configs/corpora/fleurs_voice_v1.json",
    "configs/voice_alt_v1_models.json",
    "configs/voice_corpora_v2.json",
    "configs/gates/eval_voice_v1_protocol.json",
    "reports/eval_voice_run_v1.md",
    "configs/gates/eval_voice_alt_v1_result.json",
    "configs/gates/eval_voice_alt_v2_result.json",
    "configs/gates/eval_voice_alt_sindhi_v3_result.json",
    "reports/sindhi_holdout_v1_validation.md",
)


def load_registry(root: Path) -> dict[str, Any]:
    document = read_json(root / CONFIG_PATH)
    if (
        not isinstance(document, dict)
        or set(document) != {"schema_version", "protocol", "sources", "models", "execution_policy"}
        or document.get("schema_version") != "asr-training-v1-source-registry-v1"
        or not isinstance(document.get("protocol"), dict)
        or not isinstance(document.get("sources"), dict)
        or not isinstance(document.get("models"), dict)
        or not isinstance(document.get("execution_policy"), dict)
    ):
        raise VoiceError(ErrorCode.INVALID_MANIFEST)

    protocol = document["protocol"]
    if (
        protocol.get("id") != PROTOCOL_ID
        or protocol.get("status") != "PREREGISTERED_METADATA_ONLY"
        or protocol.get("audit_date") != "2026-10-17"
        or protocol.get("frozen_evidence_policy") != "VERIFY_ONLY_DO_NOT_MODIFY"
        or protocol.get("no_audio_download") is not True
        or protocol.get("no_checkpoint_weight_download") is not True
        or protocol.get("no_model_execution") is not True
        or protocol.get("no_training_or_tuning") is not True
    ):
        raise VoiceError(ErrorCode.INVALID_MANIFEST)

    sources = document["sources"]
    if set(sources) != {
        "common_voice_27_pashto",
        "common_voice_27_sindhi",
        "fleurs_sindhi",
        "sindhi_holdout_v1",
        "pashto_audio_visual",
    }:
        raise VoiceError(ErrorCode.INVALID_MANIFEST)

    expected_sources = {
        "common_voice_27_pashto": (
            "cmul9a3f008diny07cluf265u",
            "cv-corpus-27.0-2026-09-11",
            "common-voice-scripted-speech-27-0-pashto-428b54b8.tar.gz",
            "97.70 GB",
            {
                "clip_count": 4802725,
                "total_hours": 5284.19,
                "validated_hours": 3336.84,
                "speaker_count": 8426,
                "sentence_count": 1930006,
                "validated_clips": 3032803,
                "invalidated_clips": 207105,
                "other_clips": 1562817,
                "train_clips": 237118,
                "dev_clips": 15549,
                "test_clips": 15549,
                "average_clip_seconds": 3.961,
            },
        ),
        "common_voice_27_sindhi": (
            "cmu5wbmn400bco107vi2n2yhb",
            "cv-corpus-27.0-2026-09-11",
            "common-voice-scripted-speech-27-0-sindhi-47fa7a15.tar.gz",
            "1.33 GB",
            {
                "clip_count": 66263,
                "total_hours": 73.38,
                "validated_hours": 0.36,
                "speaker_count": 35,
                "sentence_count": 13419,
                "validated_clips": 328,
                "invalidated_clips": 366,
                "other_clips": 65569,
                "train_clips": 286,
                "dev_clips": 0,
                "test_clips": 42,
                "average_clip_seconds": 3.987,
            },
        ),
    }
    for key, (dataset_id, release, archive, size, counts) in expected_sources.items():
        source = sources[key]
        locale = "ps" if key.endswith("pashto") else "sd"
        if (
            not isinstance(source, dict)
            or source.get("publisher") != "Mozilla Data Collective"
            or source.get("dataset_id") != dataset_id
            or source.get("url") != f"https://mozilladatacollective.com/datasets/{dataset_id}"
            or source.get("locale") != locale
            or source.get("release") != release
            or source.get("archive") != archive
            or source.get("archive_size_display") != size
            or source.get("archive_sha256") != "NOT_ACQUIRED"
            or source.get("license") != "CC0-1.0"
            or source.get("restrictions")
            != ["DO_NOT_IDENTIFY_SPEAKERS", "DO_NOT_REHOST_OR_RESHARE_DATASET"]
            or source.get("expected_metadata") != counts
            or source.get("selected_manifest") != "NOT_CREATED"
        ):
            raise VoiceError(ErrorCode.INVALID_MANIFEST)

    models = document["models"]
    if set(models) != {"pashto_ghag", "canopy_m"}:
        raise VoiceError(ErrorCode.INVALID_MANIFEST)
    ghag = models["pashto_ghag"]
    if (
        ghag.get("repository") != "Nasimbahar/pashto-ghag-whisper-medium-asr"
        or ghag.get("revision") != "ed20e00d47d0852ed24f07b4370c0bdac2e5f241"
        or ghag.get("weights_sha256")
        != "db85fb96f6dfe2026be8557a20494133b37630953420a6bf50d542e0d4fa0240"
        or ghag.get("optimizer_state") != "NOT_PUBLISHED_FRESH_OPTIMIZER_REQUIRED"
        or ghag.get("cross_release_overlap") != "COMMON_VOICE_17_TO_27_AUDIT_REQUIRED"
    ):
        raise VoiceError(ErrorCode.INVALID_MANIFEST)

    canopy = models["canopy_m"]
    if (
        canopy.get("repository") != "ProximaAI/Canopy-M"
        or canopy.get("revision") != "8b6556c3e06dec24726816e6a32e8be27fdbc881"
        or canopy.get("inference_repository") != "Proxima-AI-Co/canopy"
        or canopy.get("inference_repository_commit")
        != "13b8e7ad194aa07cc3c5834408fbe69fe7b63f1c"
        or canopy.get("checkpoint_sha256")
        != "4b06bf3a7db804746b6b3a72920d756cac2bc8871afd8958b3f517779c630a83"
        or canopy.get("model_config_sha256")
        != "3e30e604acf5fcb31dfc25c6b6c600f5e966eccb45d3feecc2472c667f589c46"
        or canopy.get("tokenizer_sha256")
        != "b78e2411ba05548655a40d93183d1cd400a39d220d008cebd24d939279e6c407"
        or canopy.get("vocabulary_size") != 181
        or canopy.get("ctc_blank_id") != 0
        or canopy.get("training_compatibility")
        != "BLOCKED_WEIGHT_SCHEMA_AND_TRAINING_LOOP_REVIEW"
    ):
        raise VoiceError(ErrorCode.INVALID_MANIFEST)

    policy = document["execution_policy"]
    required_policy = {
        "source_archive_sha256_required_before_processing": True,
        "sample_manifests_must_be_frozen_before_training": True,
        "audio_and_transcript_qa_required": True,
        "cross_release_audio_and_text_overlap_audit_required": True,
        "speaker_keys_may_only_group_samples_and_must_not_be_reidentified": True,
        "unvalidated_audio_requires_separate_human_review": True,
        "frozen_eval_voice_v1_and_fleurs_are_immutable": True,
        "production_or_model_selection_decision_authorized": False,
    }
    if policy != required_policy:
        raise VoiceError(ErrorCode.INVALID_MANIFEST)
    return document


def _protocol_record(root: Path) -> dict[str, Any]:
    registry = load_registry(root)
    source_paths = [
        root / CONFIG_PATH,
        root / "docs/ASR-TRAINING-PIPELINE-V1.md",
        root / "scripts/audit_asr_training_v1.py",
        *sorted((root / "src/sahulat_voice/training_v1").glob("*.py")),
        *(root / path for path in FROZEN_PATHS),
    ]
    if any(not path.is_file() for path in source_paths):
        raise VoiceError(ErrorCode.INVALID_MANIFEST)
    files = {path.relative_to(root).as_posix(): file_sha256(path) for path in source_paths}
    record: dict[str, Any] = {
        "registry_version": "asr-training-v1-metadata-protocol-freeze-v1",
        "protocol_id": PROTOCOL_ID,
        "protocol_sha256": record_checksum(registry["protocol"]),
        "registry_sha256": record_checksum(registry),
        "status": "FROZEN_METADATA_ONLY",
        "audio_archive_status": "NOT_ACQUIRED",
        "selected_manifests": "NOT_CREATED",
        "model_execution": "NOT_RUN",
        "training": "NOT_STARTED",
        "frozen_evidence": {path: file_sha256(root / path) for path in FROZEN_PATHS},
        "files": files,
    }
    return {**record, "registry_checksum": record_checksum(record)}


def preregister(root: Path) -> dict[str, Any]:
    record = _protocol_record(root)
    put_json(root / PROTOCOL_GATE_PATH, record)
    return verify_protocol(root)


def verify_protocol(root: Path) -> dict[str, Any]:
    expected = _protocol_record(root)
    actual = read_canonical_json(root / PROTOCOL_GATE_PATH)
    if actual != expected:
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    return expected
