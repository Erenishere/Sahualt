import hashlib
import html
import json
import re
import urllib.parse
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from typing import Any

from ..benchmark.io import (
    put_immutable,
    put_json,
    read_canonical_json,
    record_checksum,
)
from ..errors import ErrorCode, VoiceError
from .registry import (
    AUDIT_GATE_PATH,
    AUDIT_JSON_PATH,
    AUDIT_MARKDOWN_PATH,
    CONFIG_PATH,
    FROZEN_PATHS,
    load_registry,
    verify_protocol,
)

MAX_METADATA_BYTES = 2 * 1024 * 1024
Fetch = Callable[[str, int], bytes]
ALLOWED_HOSTS = {
    "api.github.com",
    "huggingface.co",
    "mozilladatacollective.com",
    "raw.githubusercontent.com",
}


def fetch_url(url: str, limit: int) -> bytes:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS:
        raise VoiceError(ErrorCode.INVALID_MANIFEST)
    request = urllib.request.Request(
        url,
        headers={
            "Accept-Encoding": "identity",
            "User-Agent": "Sahulat-ASR-Training-Data-V1",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            payload = response.read(limit + 1)
    except Exception:
        raise VoiceError(ErrorCode.IO_FAILED) from None
    if len(payload) > limit:
        raise VoiceError(ErrorCode.INVALID_MANIFEST)
    return payload


def _json_bytes(payload: bytes) -> Any:
    def unique(pairs: list[tuple[str, object]]) -> dict[str, object]:
        result: dict[str, object] = {}
        for key, value in pairs:
            if key in result:
                raise VoiceError(ErrorCode.INVALID_MANIFEST)
            result[key] = value
        return result

    try:
        return json.loads(payload.decode("utf-8"), object_pairs_hook=unique)
    except VoiceError:
        raise
    except (ValueError, UnicodeError, RecursionError):
        raise VoiceError(ErrorCode.INVALID_MANIFEST) from None


def _text(payload: bytes) -> str:
    try:
        value = html.unescape(payload.decode("utf-8"))
    except UnicodeError:
        raise VoiceError(ErrorCode.INVALID_MANIFEST) from None
    return value.replace("\\n", "\n").replace("\\t", "\t")


def _number(pattern: str, value: str, *, integer: bool = False) -> int | float:
    match = re.search(pattern, value, flags=re.IGNORECASE)
    if match is None:
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    token = match.group(1).replace(",", "")
    try:
        return int(token) if integer else float(token)
    except ValueError:
        raise VoiceError(ErrorCode.INVALID_MANIFEST) from None


def _table_number(section: str, label: str, *, allow_dash: bool = False) -> int:
    match = re.search(
        rf"\|\s*{re.escape(label)}\s*\|\s*([0-9,]+|-)",
        section,
        flags=re.IGNORECASE,
    )
    if match is None:
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    token = match.group(1)
    if token == "-" and allow_dash:
        return 0
    if token == "-":
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    return int(token.replace(",", ""))


def parse_mdc_page(payload: bytes, source: dict[str, Any]) -> dict[str, Any]:
    page = _text(payload)
    expected_release = source["release"]
    dataset_id = source["dataset_id"]
    archive = source["archive"]
    archive_size = source["archive_size_display"]
    if (
        dataset_id not in page
        or expected_release not in page
        or archive not in page
        or archive_size not in page
        or "CC0-1.0" not in page
        or "determine the identity of speakers" not in page
        or "re-host or re-share this dataset" not in page
    ):
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)

    release_line = re.search(
        r"This datasheet is for (cv-corpus-[0-9.]+-[0-9]{4}-[0-9]{2}-[0-9]{2})",
        page,
        flags=re.IGNORECASE,
    )
    summary = re.search(
        r"The dataset contains ([0-9,]+) clips representing ([0-9.]+) hours of recorded speech "
        r"\(([0-9.]+) hours validated\) from ([0-9,]+) speakers, recorded from a text corpus of "
        r"([0-9,]+) sentences\.",
        page,
        flags=re.IGNORECASE,
    )
    if release_line is None or summary is None:
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)

    buckets_section = page.split("Clip buckets", maxsplit=1)
    splits_section = page.split("Training splits", maxsplit=1)
    if len(buckets_section) != 2 or len(splits_section) != 2:
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    buckets = buckets_section[1].split("Training splits", maxsplit=1)[0]
    split_rows = splits_section[1].split("Training split coverage", maxsplit=1)[0]

    average = _number(r"average clip duration is ([0-9.]+) seconds", page)
    expected = source["expected_metadata"]
    summary_values = {
        "clip_count": int(summary.group(1).replace(",", "")),
        "total_hours": float(summary.group(2)),
        "validated_hours": float(summary.group(3)),
        "speaker_count": int(summary.group(4).replace(",", "")),
        "sentence_count": int(summary.group(5).replace(",", "")),
        "validated_clips": _table_number(buckets, "Validated"),
        "invalidated_clips": _table_number(buckets, "Invalidated"),
        "other_clips": _table_number(buckets, "Other"),
        "train_clips": _table_number(split_rows, "Train"),
        "dev_clips": _table_number(split_rows, "Dev", allow_dash=True),
        "test_clips": _table_number(split_rows, "Test"),
        "average_clip_seconds": average,
    }
    if release_line.group(1) != expected_release or summary_values != expected:
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)

    result = {
        "publisher": source["publisher"],
        "dataset_id": dataset_id,
        "url": source["url"],
        "locale": source["locale"],
        "release": release_line.group(1),
        "publisher_release_date": source["publisher_release_date"],
        "publisher_release_date_revalidated": False,
        "archive": archive,
        "archive_size_display": archive_size,
        "archive_sha256": "NOT_ACQUIRED",
        "license": source["license"],
        "speaker_and_redistribution_restrictions_verified": True,
        "metadata": summary_values,
        "metadata_sha256": record_checksum(summary_values),
        "selected_manifest": "NOT_CREATED",
    }
    return result


def _git_blob_id(payload: bytes) -> str:
    header = f"blob {len(payload)}\0".encode("ascii")
    return hashlib.sha1(header + payload).hexdigest()


def _repository_inventory(model: dict[str, Any], fetch: Fetch) -> dict[str, Any]:
    repo = model["repository"]
    url = f"https://huggingface.co/api/models/{repo}?blobs=true"
    document = _json_bytes(fetch(url, MAX_METADATA_BYTES))
    if (
        not isinstance(document, dict)
        or document.get("id") != repo
        or document.get("sha") != model["revision"]
        or document.get("private") is not False
        or document.get("gated") is not False
        or not isinstance(document.get("siblings"), list)
    ):
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)

    files: dict[str, dict[str, Any]] = {}
    for item in document["siblings"]:
        if not isinstance(item, dict) or not isinstance(item.get("rfilename"), str):
            raise VoiceError(ErrorCode.INVALID_MANIFEST)
        name = item["rfilename"]
        path = PurePosixPath(name)
        size = item.get("size")
        blob_id = item.get("blobId")
        lfs = item.get("lfs")
        if (
            name in files
            or path.is_absolute()
            or ".." in path.parts
            or "\\" in name
            or path.as_posix() != name
            or type(size) is not int
            or size < 0
            or not isinstance(blob_id, str)
        ):
            raise VoiceError(ErrorCode.INVALID_MANIFEST)
        record: dict[str, Any] = {"size": size, "blob_id": blob_id}
        if lfs is not None:
            if not isinstance(lfs, dict) or lfs.get("size") != size:
                raise VoiceError(ErrorCode.INVALID_MANIFEST)
            digest = lfs.get("sha256")
            if not isinstance(digest, str) or re.fullmatch(r"[0-9a-f]{64}", digest) is None:
                raise VoiceError(ErrorCode.INVALID_MANIFEST)
            record["lfs_sha256"] = digest
        files[name] = record
    return {
        "repository": repo,
        "revision": document["sha"],
        "private": document["private"],
        "gated": document["gated"],
        "license": document.get("cardData", {}).get("license"),
        "declared_datasets": document.get("cardData", {}).get("datasets", []),
        "files": dict(sorted(files.items())),
    }


def _fetch_hf_file(
    repository: str,
    revision: str,
    filename: str,
    expected_blob_id: str,
    fetch: Fetch,
) -> bytes:
    encoded_path = urllib.parse.quote(filename, safe="/")
    url = f"https://huggingface.co/{repository}/resolve/{revision}/{encoded_path}"
    payload = fetch(url, MAX_METADATA_BYTES)
    if _git_blob_id(payload) != expected_blob_id:
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    return payload


def _github_source(
    model: dict[str, Any], fetch: Fetch, canopy_config: dict[str, Any], tokenizer: dict[str, Any]
) -> dict[str, Any]:
    repo = model["inference_repository"]
    revision = model["inference_repository_commit"]
    tree_url = f"https://api.github.com/repos/{repo}/git/trees/{revision}?recursive=1"
    tree_document = _json_bytes(fetch(tree_url, MAX_METADATA_BYTES))
    if not isinstance(tree_document, dict) or not isinstance(tree_document.get("tree"), list):
        raise VoiceError(ErrorCode.INVALID_MANIFEST)
    paths: list[str] = []
    for entry in tree_document["tree"]:
        if (
            not isinstance(entry, dict)
            or not isinstance(entry.get("path"), str)
            or entry.get("type") not in {"blob", "tree"}
        ):
            raise VoiceError(ErrorCode.INVALID_MANIFEST)
        paths.append(entry["path"])
    if len(paths) != len(set(paths)):
        raise VoiceError(ErrorCode.INVALID_MANIFEST)

    def read_source(path: str) -> str:
        if path not in paths:
            raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
        url = f"https://raw.githubusercontent.com/{repo}/{revision}/{path}"
        try:
            return fetch(url, 128 * 1024).decode("utf-8")
        except UnicodeError:
            raise VoiceError(ErrorCode.INVALID_MANIFEST) from None

    tokenizer_source = read_source("canopy/tokenizer/base.py")
    ctc_source = read_source("canopy/models/canopy_ctc.py")
    checkpoint_source = read_source("canopy/checkpoint.py")
    readme_source = read_source("README.md")
    training_paths = [
        path
        for path in paths
        if re.search(r"(^|/)(train|training|trainer|finetune|fine_tune)(/|\.|$)", path, re.I)
    ]
    model_config = canopy_config.get("model")
    tokens = tokenizer.get("tokens")
    checks = {
        "tokenizer_blank_is_zero": "BLANK_ID = 0" in tokenizer_source
        and "tokens[BLANK_ID] != BLANK" in tokenizer_source
        and isinstance(tokens, list)
        and len(tokens) == model_config.get("vocab_size")
        and tokens[0] == "<blank>",
        "ctc_head_uses_configured_vocab": "nn.Linear(d, cfg.vocab_size)" in ctc_source,
        "checkpoint_helpers_present": all(
            marker in checkpoint_source
            for marker in (
                "def save_training_checkpoint",
                "def export_inference_checkpoint",
                "def model_from_checkpoint",
            )
        ),
        "public_training_loop_present": bool(training_paths),
        "repository_is_inference_focused": "inference" in readme_source.casefold(),
    }
    return {
        "repository": repo,
        "commit": revision,
        "source_paths": [
            "README.md",
            "canopy/checkpoint.py",
            "canopy/models/canopy_ctc.py",
            "canopy/tokenizer/base.py",
        ],
        "training_loop_paths": training_paths,
        "checks": checks,
        "training_loop_status": "FOUND" if training_paths else "NOT_FOUND_IN_PUBLIC_TREE",
        "readme_claims_model_private": "is private" in readme_source.casefold(),
    }


def audit_sources(root: Path, fetch: Fetch = fetch_url) -> dict[str, Any]:
    protocol = verify_protocol(root)
    registry = load_registry(root)
    sources = registry["sources"]
    models = registry["models"]

    observed_sources = {
        key: parse_mdc_page(fetch(source["url"], MAX_METADATA_BYTES), source)
        for key, source in (
            ("common_voice_27_pashto", sources["common_voice_27_pashto"]),
            ("common_voice_27_sindhi", sources["common_voice_27_sindhi"]),
        )
    }

    ghag = models["pashto_ghag"]
    ghag_inventory = _repository_inventory(ghag, fetch)
    ghag_weights = ghag_inventory["files"].get(ghag["weights_file"])
    if (
        ghag_inventory["license"] != ghag["license"]
        or ghag_inventory["declared_datasets"] != [ghag["declared_training_dataset"]]
        or ghag_weights is None
        or ghag_weights.get("size") != ghag["weights_bytes"]
        or ghag_weights.get("lfs_sha256") != ghag["weights_sha256"]
        or any("optimizer" in name or "scheduler" in name for name in ghag_inventory["files"])
    ):
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    ghag_readme = ghag_inventory["files"].get("README.md")
    if ghag_readme is None:
        raise VoiceError(ErrorCode.INVALID_MANIFEST)
    ghag_readme_bytes = _fetch_hf_file(
        ghag["repository"],
        ghag["revision"],
        "README.md",
        ghag_readme["blob_id"],
        fetch,
    )
    ghag_readme_text = _text(ghag_readme_bytes)
    if "54.391" not in ghag_readme_text or "Common Voice" not in ghag_readme_text:
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)

    canopy = models["canopy_m"]
    canopy_inventory = _repository_inventory(canopy, fetch)
    required_canopy_files = {
        canopy["checkpoint_file"],
        canopy["model_config_file"],
        canopy["tokenizer_file"],
        "README.md",
    }
    if not required_canopy_files.issubset(canopy_inventory["files"]):
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    checkpoint = canopy_inventory["files"][canopy["checkpoint_file"]]
    if (
        checkpoint.get("size") != canopy["checkpoint_bytes"]
        or checkpoint.get("lfs_sha256") != canopy["checkpoint_sha256"]
        or canopy_inventory["license"] != canopy["license"]
    ):
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)

    config_payload = _fetch_hf_file(
        canopy["repository"],
        canopy["revision"],
        canopy["model_config_file"],
        canopy_inventory["files"][canopy["model_config_file"]]["blob_id"],
        fetch,
    )
    tokenizer_payload = _fetch_hf_file(
        canopy["repository"],
        canopy["revision"],
        canopy["tokenizer_file"],
        canopy_inventory["files"][canopy["tokenizer_file"]]["blob_id"],
        fetch,
    )
    canopy_readme = _fetch_hf_file(
        canopy["repository"],
        canopy["revision"],
        "README.md",
        canopy_inventory["files"]["README.md"]["blob_id"],
        fetch,
    )
    canopy_config = _json_bytes(config_payload)
    canopy_tokenizer = _json_bytes(tokenizer_payload)
    canopy_card = _text(canopy_readme).casefold()
    model_config = canopy_config.get("model")
    tokens = canopy_tokenizer.get("tokens")
    if (
        not isinstance(model_config, dict)
        or not isinstance(tokens, list)
        or canopy_config.get("parameters", {}).get("total") != 57877997
        or model_config.get("vocab_size") != canopy["vocabulary_size"]
        or len(tokens) != canopy["vocabulary_size"]
        or tokens[0] != canopy["ctc_blank_token"]
        or tokens[1] != "<unk>"
        or canopy_tokenizer.get("type") != "char"
        or "fleurs" not in canopy_card
        or "71.5" not in canopy_card
        or "12.3" not in canopy_card
        or "mostly unvalidated" not in canopy_card
    ):
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    canopy_code = _github_source(canopy, fetch, canopy_config, canopy_tokenizer)
    positive_training_checks = {
        key: value
        for key, value in canopy_code["checks"].items()
        if key != "public_training_loop_present"
    }
    if not all(positive_training_checks.values()) or canopy_code["training_loop_paths"]:
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)

    blockers = [
        "Common Voice archive hashes and sample manifests have not been acquired or frozen.",
        "Audio quality, transcript review, exact/near-duplicate checks, and speaker-grouped splits are pending.",
        "Pashto Ghag Common Voice 17 to Common Voice 27 cross-release overlap is unresolved.",
        "Canopy-M has no public training-loop path in the pinned inference repository; its weight tensor schema has not been inspected.",
        "Canopy-M declares Sindhi Common Voice and FLEURS exposure; Common Voice release overlap is unresolved and frozen FLEURS is not an independent selection set.",
        "SINDHI-HOLDOUT-V1 remains pending at 0 of 100 recordings; no independent promotion evidence exists.",
    ]
    if canopy_code["readme_claims_model_private"] and not canopy_inventory["private"]:
        blockers.append(
            "Canopy-M Hub API reports public access, but its pinned inference README says private; confirm access policy with the publisher."
        )
    observed_at = datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    record: dict[str, Any] = {
        "schema_version": "asr-training-v1-source-audit-v1",
        "protocol_id": registry["protocol"]["id"],
        "observed_at_utc": observed_at,
        "protocol_registry_sha256": protocol["registry_checksum"],
        "metadata_audit_status": "VERIFIED_METADATA_ONLY",
        "training_gate": "BLOCKED",
        "sources": observed_sources,
        "models": {
            "pashto_ghag": {
                "repository": ghag_inventory,
                "model_card_sha256": hashlib.sha256(ghag_readme_bytes).hexdigest(),
                "optimizer_state_files_present": False,
                "fine_tune_start_state": "MODEL_WEIGHTS_ONLY_FRESH_OPTIMIZER_REQUIRED",
                "cross_release_overlap": "NOT_AUDITED",
            },
            "canopy_m": {
                "repository": canopy_inventory,
                "model_config_sha256": hashlib.sha256(config_payload).hexdigest(),
                "tokenizer_sha256": hashlib.sha256(tokenizer_payload).hexdigest(),
                "model_card_sha256": hashlib.sha256(canopy_readme).hexdigest(),
                "model_parameters": canopy_config["parameters"]["total"],
                "vocabulary_size": len(tokens),
                "blank_token": tokens[0],
                "blank_token_id": 0,
                "inference_source_audit": canopy_code,
                "access_policy_conflict": (
                    canopy_code["readme_claims_model_private"] and not canopy_inventory["private"]
                ),
                "weight_tensor_schema": "NOT_INSPECTED_WEIGHT_FILE_NOT_DOWNLOADED",
                "training_compatibility": "BLOCKED",
            },
        },
        "actions": {
            "audio_archives_downloaded": False,
            "checkpoint_weight_files_downloaded": False,
            "model_executed": False,
            "training_started": False,
            "production_selection_authorized": False,
            "frozen_evidence_modified": False,
        },
        "blockers": blockers,
        "frozen_evidence": {path: protocol["frozen_evidence"][path] for path in FROZEN_PATHS},
    }
    markdown = _render_markdown(record).encode("utf-8")
    record["markdown_sha256"] = hashlib.sha256(markdown).hexdigest()
    record["report_checksum"] = record_checksum(record)
    put_json(root / AUDIT_JSON_PATH, record)
    put_immutable(root / AUDIT_MARKDOWN_PATH, markdown)
    put_json(
        root / AUDIT_GATE_PATH,
        {
            "protocol_id": registry["protocol"]["id"],
            "status": "METADATA_VERIFIED_TRAINING_BLOCKED",
            "report_checksum": record["report_checksum"],
            "source_archive_status": "NOT_ACQUIRED",
            "training": "NOT_STARTED",
            "gate_checksum": record_checksum(
                {
                    "protocol_id": registry["protocol"]["id"],
                    "status": "METADATA_VERIFIED_TRAINING_BLOCKED",
                    "report_checksum": record["report_checksum"],
                    "source_archive_status": "NOT_ACQUIRED",
                    "training": "NOT_STARTED",
                }
            ),
        },
    )
    return record


def _render_markdown(record: dict[str, Any]) -> str:
    pashto = record["sources"]["common_voice_27_pashto"]["metadata"]
    sindhi = record["sources"]["common_voice_27_sindhi"]["metadata"]
    canopy = record["models"]["canopy_m"]
    return "\n".join(
        [
            "# ASR-TRAINING-DATA-V1 source audit",
            "",
            f"- Metadata audit: {record['metadata_audit_status']}",
            f"- Training gate: {record['training_gate']}",
            f"- Observed at: {record['observed_at_utc']}",
            "- Audio archives downloaded: no",
            "- Model weights downloaded: no",
            "- Model execution or training: no",
            "",
            "| Dataset | Total clips | Validated clips | Validated hours | Other/unresolved |",
            "| --- | ---: | ---: | ---: | ---: |",
            f"| Common Voice 27 Pashto | {pashto['clip_count']} | {pashto['validated_clips']} | "
            f"{pashto['validated_hours']} | {pashto['other_clips']} |",
            f"| Common Voice 27 Sindhi | {sindhi['clip_count']} | {sindhi['validated_clips']} | "
            f"{sindhi['validated_hours']} | {sindhi['other_clips']} |",
            "",
            f"Canopy-M metadata: {canopy['model_parameters']} parameters, "
            f"{canopy['vocabulary_size']} tokens, blank id {canopy['blank_token_id']}. "
            "Training remains blocked pending a reviewed training loop and checkpoint tensor schema.",
            "",
            "## Blockers",
            "",
            *[f"- {item}" for item in record["blockers"]],
            "",
            "This report contains aggregate publisher metadata and repository file metadata only. "
            "It contains no audio, raw transcript, speaker identifier, or model weights.",
            "",
        ]
    )


def verify_audit(root: Path) -> dict[str, Any]:
    protocol = verify_protocol(root)
    report = read_canonical_json(root / AUDIT_JSON_PATH)
    if not isinstance(report, dict) or report.get("schema_version") != "asr-training-v1-source-audit-v1":
        raise VoiceError(ErrorCode.INVALID_MANIFEST)
    checksum = report.get("report_checksum")
    content = {key: value for key, value in report.items() if key != "report_checksum"}
    if (
        checksum != record_checksum(content)
        or report.get("protocol_registry_sha256") != protocol["registry_checksum"]
        or report.get("training_gate") != "BLOCKED"
        or report.get("actions")
        != {
            "audio_archives_downloaded": False,
            "checkpoint_weight_files_downloaded": False,
            "model_executed": False,
            "training_started": False,
            "production_selection_authorized": False,
            "frozen_evidence_modified": False,
        }
    ):
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)

    markdown_path = root / AUDIT_MARKDOWN_PATH
    if hashlib.sha256(markdown_path.read_bytes()).hexdigest() != report.get("markdown_sha256"):
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    gate = read_canonical_json(root / AUDIT_GATE_PATH)
    if gate.get("report_checksum") != checksum or gate.get("gate_checksum") != record_checksum(
        {key: value for key, value in gate.items() if key != "gate_checksum"}
    ):
        raise VoiceError(ErrorCode.CHECKSUM_MISMATCH)
    return report


def status(root: Path) -> dict[str, Any]:
    protocol = verify_protocol(root)
    result: dict[str, Any] = {
        "protocol_id": protocol["protocol_id"],
        "protocol_status": protocol["status"],
        "training": "NOT_STARTED",
        "audio_archive_status": "NOT_ACQUIRED",
    }
    if (root / AUDIT_JSON_PATH).is_file():
        report = verify_audit(root)
        result.update(
            {
                "metadata_audit_status": report["metadata_audit_status"],
                "training_gate": report["training_gate"],
                "blocker_count": len(report["blockers"]),
            }
        )
    else:
        result.update(
            {
                "metadata_audit_status": "NOT_RUN",
                "training_gate": "BLOCKED",
            }
        )
    return result
