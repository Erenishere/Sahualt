"""Validate local Common Voice data and produce deterministic, reviewable manifests.

This module does not acquire data, run an ASR model, or start training. It keeps
source audio untouched and writes derived audio/manifests only into an ignored
workspace data directory.
"""

from __future__ import annotations

import array
import csv
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unicodedata
import wave
from collections import Counter
from pathlib import Path, PurePosixPath
from typing import Any

VERSION = "asr-training-prep-v1"
OUTPUT_SUBDIR = Path("data/processed/asr_training_prep_v1")
SAMPLE_RATE = 16_000
CHANNELS = 1
SAMPLE_WIDTH = 2
FRAME_CHUNK = 16_384
SHORT_SECONDS = 0.5
LONG_SECONDS = 20.0
CLIPPING_SAMPLE = 32_760
CLIPPING_RATIO = 0.001
SILENCE_RMS = 32.0
FFMPEG_TIMEOUT_SECONDS = 120
SOURCES = {
    "common_voice_27_pashto": {"locale": "ps", "release": "cv-corpus-27.0-2026-09-11"},
    "common_voice_27_sindhi": {"locale": "sd", "release": "cv-corpus-27.0-2026-09-11"},
}


class PreparationError(Exception):
    """A safe, stable preparation failure code suitable for CLI output."""


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _canonical_transcript_hash(text: str) -> str:
    # This is only for duplicate detection; the original transcript stays intact.
    normalized = " ".join(unicodedata.normalize("NFC", text).split())
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _opaque_speaker_group(source_id: str, client_id: str) -> str:
    # Do not copy Common Voice speaker IDs into output artifacts.
    raw = f"{source_id}\0{client_id}".encode()
    return hashlib.sha256(raw).hexdigest()


def _safe_clip_path(root: Path, raw_path: str) -> tuple[str, Path]:
    if not raw_path or "\\" in raw_path or "\x00" in raw_path:
        raise PreparationError("INVALID_CLIP_PATH")
    relative = PurePosixPath(raw_path)
    if (
        relative.is_absolute()
        or any(part in {"", ".", ".."} for part in relative.parts)
        or (relative.parts and ":" in relative.parts[0])
    ):
        raise PreparationError("INVALID_CLIP_PATH")
    if relative.drive:
        raise PreparationError("INVALID_CLIP_PATH")
    resolved_root = root.resolve(strict=True)
    candidate = (resolved_root / Path(*relative.parts)).resolve(strict=False)
    try:
        normalized = candidate.relative_to(resolved_root)
    except ValueError as exc:
        raise PreparationError("INVALID_CLIP_PATH") from exc
    if not candidate.is_file():
        raise PreparationError("CLIP_NOT_FOUND")
    return normalized.as_posix(), candidate


def _find_ffmpeg(executable: str | None) -> str | None:
    if executable:
        candidate = Path(executable)
        if candidate.is_file():
            return str(candidate.resolve())
        return shutil.which(executable)
    return shutil.which("ffmpeg")


def _is_canonical_wav(path: Path) -> bool:
    try:
        with wave.open(str(path), "rb") as source:
            return (
                source.getnchannels() == CHANNELS
                and source.getsampwidth() == SAMPLE_WIDTH
                and source.getframerate() == SAMPLE_RATE
                and source.getcomptype() == "NONE"
                and source.getnframes() > 0
            )
    except (OSError, EOFError, wave.Error):
        return False


def _decode_to_wav(source: Path, destination: Path, ffmpeg: str | None) -> None:
    if source.suffix.casefold() == ".wav" and _is_canonical_wav(source):
        input_path = source
    else:
        if ffmpeg is None:
            raise PreparationError("AUDIO_DECODER_REQUIRED")
        decoded = destination.with_suffix(".decoded.wav")
        command = [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-y",
            "-i",
            str(source),
            "-map_metadata",
            "-1",
            "-vn",
            "-ac",
            str(CHANNELS),
            "-ar",
            str(SAMPLE_RATE),
            "-c:a",
            "pcm_s16le",
            "-f",
            "wav",
            str(decoded),
        ]
        try:
            result = subprocess.run(
                command,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                check=False,
                timeout=FFMPEG_TIMEOUT_SECONDS,
                shell=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            decoded.unlink(missing_ok=True)
            code = (
                "AUDIO_DECODER_TIMEOUT"
                if isinstance(exc, subprocess.TimeoutExpired)
                else "AUDIO_DECODER_FAILED"
            )
            raise PreparationError(code) from None
        if result.returncode != 0 or not _is_canonical_wav(decoded):
            decoded.unlink(missing_ok=True)
            raise PreparationError("AUDIO_DECODE_FAILED")
        input_path = decoded

    try:
        with wave.open(str(input_path), "rb") as reader:
            if (
                reader.getnchannels() != CHANNELS
                or reader.getsampwidth() != SAMPLE_WIDTH
                or reader.getframerate() != SAMPLE_RATE
                or reader.getcomptype() != "NONE"
            ):
                raise PreparationError("UNSUPPORTED_AUDIO")
            with wave.open(str(destination), "wb") as writer:
                writer.setnchannels(CHANNELS)
                writer.setsampwidth(SAMPLE_WIDTH)
                writer.setframerate(SAMPLE_RATE)
                writer.setcomptype("NONE", "not compressed")
                while frames := reader.readframes(FRAME_CHUNK):
                    writer.writeframesraw(frames)
    except (OSError, EOFError, wave.Error):
        destination.unlink(missing_ok=True)
        raise PreparationError("AUDIO_DECODE_FAILED") from None
    finally:
        if input_path != source:
            input_path.unlink(missing_ok=True)


def _audio_metrics(path: Path) -> dict[str, Any]:
    pcm_hash = hashlib.sha256()
    sample_count = 0
    square_sum = 0
    peak = 0
    clipped = 0
    try:
        with wave.open(str(path), "rb") as source:
            if (
                source.getnchannels() != CHANNELS
                or source.getsampwidth() != SAMPLE_WIDTH
                or source.getframerate() != SAMPLE_RATE
                or source.getcomptype() != "NONE"
            ):
                raise PreparationError("UNSUPPORTED_AUDIO")
            frame_count = source.getnframes()
            while pcm := source.readframes(FRAME_CHUNK):
                pcm_hash.update(pcm)
                samples = array.array("h")
                samples.frombytes(pcm)
                if samples.itemsize != SAMPLE_WIDTH:
                    raise PreparationError("UNSUPPORTED_AUDIO")
                if sys.byteorder != "little":
                    samples.byteswap()
                for sample in samples:
                    absolute = abs(sample)
                    peak = max(peak, absolute)
                    square_sum += sample * sample
                    clipped += absolute >= CLIPPING_SAMPLE
                sample_count += len(samples)
    except (OSError, EOFError, wave.Error):
        raise PreparationError("AUDIO_DECODE_FAILED") from None
    if sample_count != frame_count or sample_count == 0:
        raise PreparationError("AUDIO_DECODE_FAILED")
    duration = frame_count / SAMPLE_RATE
    rms = (square_sum / sample_count) ** 0.5
    ratio = clipped / sample_count
    flags: list[str] = []
    if duration < SHORT_SECONDS:
        flags.append("SHORT_CLIP_REVIEW")
    if duration > LONG_SECONDS:
        flags.append("LONG_CLIP_REVIEW")
    if ratio >= CLIPPING_RATIO:
        flags.append("CLIPPING_REVIEW")
    if rms < SILENCE_RMS:
        flags.append("SILENCE_QUARANTINE")
    return {
        "pcm_sha256": pcm_hash.hexdigest(),
        "duration_seconds": round(duration, 6),
        "peak_amplitude": peak,
        "rms_amplitude": round(rms, 4),
        "clipped_sample_ratio": round(ratio, 8),
        "qa_flags": flags,
        "quarantine": "SILENCE_QUARANTINE" in flags,
    }


def _create_database(path: Path) -> sqlite3.Connection:
    connection = sqlite3.connect(path)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA journal_mode=OFF")
    connection.execute("PRAGMA synchronous=FULL")
    connection.execute(
        """CREATE TABLE samples (
            sample_id TEXT PRIMARY KEY,
            relative_path TEXT,
            transcript TEXT NOT NULL,
            transcript_sha256 TEXT NOT NULL,
            speaker_group TEXT,
            raw_audio_sha256 TEXT,
            pcm_sha256 TEXT,
            wav_path TEXT,
            duration_seconds REAL,
            peak_amplitude INTEGER,
            rms_amplitude REAL,
            clipped_sample_ratio REAL,
            wav_sha256 TEXT,
            qa_flags_json TEXT NOT NULL,
            quarantine_reason TEXT,
            split_name TEXT
        )"""
    )
    connection.execute("CREATE INDEX samples_transcript_idx ON samples(transcript_sha256)")
    connection.execute("CREATE INDEX samples_raw_audio_idx ON samples(raw_audio_sha256)")
    connection.execute("CREATE INDEX samples_pcm_idx ON samples(pcm_sha256)")
    connection.execute("CREATE INDEX samples_speaker_idx ON samples(speaker_group)")
    connection.execute("CREATE INDEX samples_wav_idx ON samples(wav_path)")
    return connection


def _allocate_splits(connection: sqlite3.Connection, seed: str) -> dict[str, Any]:
    fractions = {"train": 0.90, "validation": 0.05, "internal_test": 0.05}
    groups = list(
        connection.execute(
            """SELECT speaker_group AS group_id,
                      COUNT(*) AS sample_count, SUM(duration_seconds) AS seconds
               FROM samples
               WHERE quarantine_reason IS NULL AND speaker_group IS NOT NULL
               GROUP BY speaker_group"""
        )
    )
    groups.sort(
        key=lambda item: (
            -float(item[2] or 0.0),
            hashlib.sha256(f"{seed}\0{item[0]}".encode()).hexdigest(),
        )
    )
    total_count = sum(int(row[1]) for row in groups)
    total_seconds = sum(float(row[2] or 0.0) for row in groups)
    count_targets = {name: total_count * fraction for name, fraction in fractions.items()}
    duration_targets = {name: total_seconds * fraction for name, fraction in fractions.items()}
    counts = Counter({name: 0 for name in fractions})
    seconds = Counter({name: 0.0 for name in fractions})
    group_assignments: dict[str, str] = {}
    for group_id, sample_count, duration in groups:
        group_duration = float(duration or 0.0)

        def score(
            name: str,
            *,
            group_count: int = int(sample_count),
            group_seconds: float = group_duration,
            current_group: str = str(group_id),
        ) -> tuple[float, str]:
            count_after = counts[name] + group_count
            seconds_after = seconds[name] + group_seconds
            count_scale = max(count_targets[name], 1.0)
            duration_scale = max(duration_targets[name], 1.0)
            objective = (
                ((count_after - count_targets[name]) / count_scale) ** 2
                + ((seconds_after - duration_targets[name]) / duration_scale) ** 2
            )
            tie = hashlib.sha256(f"{seed}\0{name}\0{current_group}".encode()).hexdigest()
            return objective, tie

        selected = min(fractions, key=score)
        group_assignments[str(group_id)] = selected
        counts[selected] += int(sample_count)
        seconds[selected] += group_duration
    connection.executemany(
        "UPDATE samples SET split_name = ? WHERE speaker_group = ?",
        [(split, group) for group, split in group_assignments.items()],
    )
    connection.execute(
        """UPDATE samples SET split_name = 'UNASSIGNED'
           WHERE quarantine_reason IS NOT NULL OR speaker_group IS NULL"""
    )
    return {
        name: {
            "sample_count": int(counts[name]),
            "duration_seconds": round(seconds[name], 3),
            "target_fraction": fractions[name],
        }
        for name in fractions
    }


def _duplicate_report(connection: sqlite3.Connection, key: str) -> dict[str, int]:
    groups, excess = connection.execute(
        f"""SELECT COUNT(*), COALESCE(SUM(n - 1), 0)
            FROM (SELECT {key}, COUNT(*) AS n FROM samples
                  WHERE {key} IS NOT NULL GROUP BY {key} HAVING COUNT(*) > 1)"""
    ).fetchone()
    return {"duplicate_groups": int(groups), "duplicate_extra_samples": int(excess)}


def _cross_split_transcript_duplicates(connection: sqlite3.Connection) -> dict[str, int]:
    groups, samples = connection.execute(
        """SELECT COUNT(*), COALESCE(SUM(n), 0) FROM (
             SELECT transcript_sha256, COUNT(*) AS n
             FROM samples WHERE split_name IN ('train','validation','internal_test')
             GROUP BY transcript_sha256 HAVING COUNT(DISTINCT split_name) > 1
           )"""
    ).fetchone()
    return {"groups": int(groups), "samples": int(samples)}


def _write_manifest(connection: sqlite3.Connection, path: Path) -> tuple[str, int]:
    digest = hashlib.sha256()
    count = 0
    columns = [item[1] for item in connection.execute("PRAGMA table_info(samples)")]
    order = "sample_id"
    with path.open("wb") as output:
        cursor = connection.execute(f"SELECT {', '.join(columns)} FROM samples ORDER BY {order}")
        for row in cursor:
            item = dict(zip(columns, row, strict=True))
            item["qa_flags"] = json.loads(item.pop("qa_flags_json"))
            serialized = json.dumps(
                item, ensure_ascii=False, sort_keys=True, separators=(",", ":")
            )
            record = (serialized + "\n").encode("utf-8")
            output.write(record)
            digest.update(record)
            count += 1
    return digest.hexdigest(), count


def _within_data_root(workspace_root: Path, output: Path) -> Path:
    resolved_workspace = workspace_root.resolve()
    resolved_root = (resolved_workspace / OUTPUT_SUBDIR).resolve()
    resolved_output = output.resolve()
    try:
        resolved_root.relative_to(resolved_workspace)
        resolved_output.relative_to(resolved_root)
    except ValueError as exc:
        raise PreparationError("OUTPUT_MUST_BE_UNDER_IGNORED_DATA_DIRECTORY") from exc
    if resolved_output == resolved_root:
        raise PreparationError("OUTPUT_PATH_MUST_NAME_A_RUN")
    return resolved_output


def prepare_dataset(
    *,
    workspace_root: Path,
    source_id: str,
    metadata_tsv: Path,
    clips_root: Path,
    output_dir: Path,
    archive_path: Path | None = None,
    ffmpeg_executable: str | None = None,
    source_registry_path: Path | None = None,
    split_seed: str = "asr-training-prep-v1",
    max_samples: int | None = None,
    allow_full_source: bool = False,
) -> dict[str, Any]:
    """Prepare a locally acquired Common Voice validated.tsv without mutation.

    The output is a deterministic audit artifact, not an approval to train. Any
    unresolved QA, transcript overlap, near-duplicate, or provenance issue keeps
    the reported training gate blocked.
    """
    source = SOURCES.get(source_id)
    if source is None:
        raise PreparationError("UNSUPPORTED_SOURCE")
    if max_samples is not None and max_samples < 1:
        raise PreparationError("INVALID_SAMPLE_LIMIT")
    if max_samples is None and not allow_full_source:
        raise PreparationError("FULL_SOURCE_REQUIRES_EXPLICIT_OPT_IN")
    if allow_full_source and archive_path is None:
        raise PreparationError("SOURCE_ARCHIVE_CHECKSUM_REQUIRED")
    registry_path = source_registry_path or workspace_root / "configs/asr_training_v1.json"
    policy_path = workspace_root / "configs/asr_training_prep_v1.json"
    try:
        registry = json.loads(registry_path.read_text(encoding="utf-8"))
        registered_source = registry["sources"][source_id]
        policy = json.loads(policy_path.read_text(encoding="utf-8"))
        if (
            not isinstance(registered_source, dict)
            or not isinstance(policy, dict)
            or not isinstance(policy.get("split"), dict)
            or not isinstance(policy.get("audio"), dict)
        ):
            raise PreparationError("PREPARATION_POLICY_MISMATCH")
        if (
            registered_source.get("locale") != source["locale"]
            or registered_source.get("release") != source["release"]
        ):
            raise PreparationError("SOURCE_REGISTRY_MISMATCH")
        if (
            policy.get("tool_version") != VERSION
            or policy.get("selected_split") != "validated.tsv"
            or policy.get("split")
            != {
                "group_by": "opaque source speaker ID",
                "seed": "asr-training-prep-v1",
                "train_fraction": 0.9,
                "validation_fraction": 0.05,
                "internal_test_fraction": 0.05,
                "transcript_overlap_reported": True,
            }
            or policy.get("audio", {}).get("sample_rate_hz") != SAMPLE_RATE
            or policy.get("audio", {}).get("channels") != CHANNELS
            or policy.get("audio", {}).get("format") != "signed_pcm16_le"
            or policy.get("audio", {}).get("short_clip_review_below_seconds") != SHORT_SECONDS
            or policy.get("audio", {}).get("long_clip_review_above_seconds") != LONG_SECONDS
            or policy.get("audio", {}).get("silence_rms_threshold") != SILENCE_RMS
            or policy.get("audio", {}).get("clipping_sample_threshold") != CLIPPING_SAMPLE
            or policy.get("audio", {}).get("clipping_review_ratio") != CLIPPING_RATIO
        ):
            raise PreparationError("PREPARATION_POLICY_MISMATCH")
        metadata_tsv = metadata_tsv.resolve(strict=True)
        clips_root = clips_root.resolve(strict=True)
    except PreparationError:
        raise
    except (OSError, KeyError, TypeError, json.JSONDecodeError):
        raise PreparationError("SOURCE_REGISTRY_OR_INPUT_UNAVAILABLE") from None
    if (
        not metadata_tsv.is_file()
        or metadata_tsv.name.casefold() != "validated.tsv"
        or not clips_root.is_dir()
    ):
        raise PreparationError("VALIDATED_TSV_REQUIRED")
    output = _within_data_root(workspace_root, output_dir)
    if output.exists() or output.is_symlink():
        raise PreparationError("OUTPUT_ALREADY_EXISTS")
    if archive_path is not None:
        try:
            archive_path = archive_path.resolve(strict=True)
        except OSError:
            raise PreparationError("ARCHIVE_NOT_FOUND") from None
        if not archive_path.is_file():
            raise PreparationError("ARCHIVE_NOT_FOUND")
    ffmpeg = _find_ffmpeg(ffmpeg_executable)
    output.parent.mkdir(parents=True, exist_ok=True)
    staging = Path(tempfile.mkdtemp(prefix=f".{output.name}.", dir=output.parent))
    connection: sqlite3.Connection | None = None
    try:
        audio_directory = staging / "audio"
        audio_directory.mkdir()
        connection = _create_database(staging / "index.sqlite3")
        metadata_sha256 = _sha256_file(metadata_tsv)
        archive_sha256 = _sha256_file(archive_path) if archive_path is not None else None
    except csv.Error:
        if connection is not None:
            connection.close()
        shutil.rmtree(staging, ignore_errors=True)
        raise PreparationError("INVALID_COMMON_VOICE_TSV") from None
    except Exception:
        if connection is not None:
            connection.close()
        shutil.rmtree(staging, ignore_errors=True)
        raise
    assert connection is not None
    counts: Counter[str] = Counter()
    quality_flags: Counter[str] = Counter()
    try:
        with metadata_tsv.open("r", encoding="utf-8-sig", newline="") as metadata:
            reader = csv.DictReader(metadata, delimiter="\t")
            fields = set(reader.fieldnames or [])
            if not {"path", "sentence"}.issubset(fields):
                raise PreparationError("INVALID_COMMON_VOICE_TSV")
            for source_row, row in enumerate(reader, start=2):
                if max_samples is not None and counts["metadata_rows"] >= max_samples:
                    counts["source_rows_truncated"] = 1
                    break
                counts["metadata_rows"] += 1
                raw_path = row.get("path") or ""
                transcript = row.get("sentence") or ""
                transcript_hash = _canonical_transcript_hash(transcript)
                speaker_group = None
                client_id = row.get("client_id")
                if client_id and client_id.strip():
                    speaker_group = _opaque_speaker_group(source_id, client_id.strip())
                try:
                    relative_path, source_audio = _safe_clip_path(clips_root, raw_path)
                except PreparationError as error:
                    sample_id = hashlib.sha256(
                        f"{source_id}\0{raw_path}\0{transcript_hash}\0MISSING".encode()
                    ).hexdigest()[:24]
                    existing = connection.execute(
                        "SELECT speaker_group FROM samples WHERE sample_id = ?", (sample_id,)
                    ).fetchone()
                    if existing:
                        counts["duplicate_metadata_rows"] += 1
                        if existing["speaker_group"] != speaker_group:
                            counts["metadata_identity_conflicts"] += 1
                        continue
                    if speaker_group is None:
                        counts["missing_speaker_metadata"] += 1
                    connection.execute(
                        """INSERT OR IGNORE INTO samples
                           (sample_id, relative_path, transcript, transcript_sha256,
                            speaker_group, qa_flags_json, quarantine_reason, split_name)
                           VALUES (?, ?, ?, ?, ?, '[]', ?, 'UNASSIGNED')""",
                        (
                            sample_id,
                            None,
                            transcript,
                            transcript_hash,
                            speaker_group,
                            error.args[0],
                        ),
                    )
                    counts["quarantined_samples"] += 1
                    counts["missing_or_unsafe_audio"] += 1
                    continue
                raw_audio_sha256 = _sha256_file(source_audio)
                sample_id = hashlib.sha256(
                    f"{source_id}\0{relative_path}\0{transcript_hash}\0{raw_audio_sha256}".encode()
                ).hexdigest()[:24]
                existing = connection.execute(
                    "SELECT speaker_group FROM samples WHERE sample_id = ?", (sample_id,)
                ).fetchone()
                if existing:
                    counts["duplicate_metadata_rows"] += 1
                    if existing["speaker_group"] != speaker_group:
                        counts["metadata_identity_conflicts"] += 1
                    continue
                if speaker_group is None:
                    counts["missing_speaker_metadata"] += 1
                wav_name = f"audio/{sample_id[:2]}/{sample_id}.wav"
                wav_path = staging / wav_name
                wav_path.parent.mkdir(parents=True, exist_ok=True)
                try:
                    _decode_to_wav(source_audio, wav_path, ffmpeg)
                    metrics = _audio_metrics(wav_path)
                except PreparationError as error:
                    if error.args[0] == "AUDIO_DECODER_REQUIRED":
                        raise
                    wav_path.unlink(missing_ok=True)
                    metrics = None
                    quarantine_reason = error.args[0]
                    counts["quarantined_samples"] += 1
                    counts["audio_decode_failures"] += 1
                else:
                    quarantine_reason = "EMPTY_TRANSCRIPT" if not transcript.strip() else None
                    if quarantine_reason:
                        metrics["qa_flags"].append("EMPTY_TRANSCRIPT")
                    if metrics["quarantine"]:
                        quarantine_reason = "SILENCE_QUARANTINE"
                    for flag in metrics["qa_flags"]:
                        quality_flags[flag] += 1
                    if quarantine_reason:
                        counts["quarantined_samples"] += 1
                    else:
                        counts["eligible_samples"] += 1
                if metrics is not None:
                    connection.execute(
                        """INSERT INTO samples
                           (sample_id, relative_path, transcript, transcript_sha256,
                            speaker_group, raw_audio_sha256, pcm_sha256, wav_path,
                            duration_seconds, peak_amplitude, rms_amplitude,
                            clipped_sample_ratio, wav_sha256, qa_flags_json, quarantine_reason)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (
                            sample_id,
                            relative_path,
                            transcript,
                            transcript_hash,
                            speaker_group,
                            raw_audio_sha256,
                            metrics["pcm_sha256"],
                            wav_name,
                            metrics["duration_seconds"],
                            metrics["peak_amplitude"],
                            metrics["rms_amplitude"],
                            metrics["clipped_sample_ratio"],
                            _sha256_file(wav_path),
                            json.dumps(metrics["qa_flags"], separators=(",", ":")),
                            quarantine_reason,
                        ),
                    )
                else:
                    connection.execute(
                        """INSERT INTO samples
                           (sample_id, relative_path, transcript, transcript_sha256,
                            speaker_group, raw_audio_sha256, qa_flags_json, quarantine_reason)
                           VALUES (?, ?, ?, ?, ?, ?, '[]', ?)""",
                        (
                            sample_id,
                            relative_path,
                            transcript,
                            transcript_hash,
                            speaker_group,
                            raw_audio_sha256,
                            quarantine_reason,
                        ),
                    )
                if source_row % 500 == 0:
                    connection.commit()
        connection.commit()
        split_counts = _allocate_splits(connection, split_seed)
        audio_duplicates_raw = _duplicate_report(connection, "raw_audio_sha256")
        audio_duplicates_pcm = _duplicate_report(connection, "pcm_sha256")
        text_duplicates = _duplicate_report(connection, "transcript_sha256")
        text_overlap = _cross_split_transcript_duplicates(connection)
        missing_speaker_count = int(counts["missing_speaker_metadata"])
        quarantine_count = int(counts["quarantined_samples"])
        eligible_without_speaker = int(
            connection.execute(
                """SELECT COUNT(*) FROM samples
                   WHERE quarantine_reason IS NULL AND speaker_group IS NULL"""
            ).fetchone()[0]
        )
        blocker_codes = [
            "NEAR_DUPLICATE_AUDIT_PENDING",
            "AUDIO_LANGUAGE_MATCH_REVIEW_PENDING",
            "INDEPENDENT_HOLDOUT_PENDING",
        ]
        if archive_sha256 is None:
            blocker_codes.append("SOURCE_ARCHIVE_CHECKSUM_MISSING")
        if missing_speaker_count:
            blocker_codes.append("SPEAKER_DISJOINT_SPLIT_UNVERIFIED")
        if any(item["sample_count"] == 0 for item in split_counts.values()):
            blocker_codes.append("SPLIT_HAS_EMPTY_PARTITION")
        if counts["metadata_identity_conflicts"]:
            blocker_codes.append("DUPLICATE_METADATA_SPEAKER_CONFLICT")
        if counts["duplicate_metadata_rows"]:
            blocker_codes.append("DUPLICATE_METADATA_ROWS_REQUIRE_REVIEW")
        if quarantine_count:
            blocker_codes.append("QUARANTINED_SAMPLES_REQUIRE_REVIEW")
        if audio_duplicates_raw["duplicate_groups"] or audio_duplicates_pcm["duplicate_groups"]:
            blocker_codes.append("EXACT_AUDIO_DUPLICATES_REQUIRE_REVIEW")
        if text_overlap["groups"]:
            blocker_codes.append("TRANSCRIPT_CROSS_SPLIT_OVERLAP_REQUIRES_REVIEW")
        if quality_flags:
            blocker_codes.append("AUDIO_QUALITY_FLAGS_REQUIRE_REVIEW")
        if source_id == "common_voice_27_pashto":
            blocker_codes.append("COMMON_VOICE_17_TO_27_AUDIO_OVERLAP_PENDING")
        else:
            blocker_codes.append("CANOPY_M_COMMON_VOICE_RELEASE_OVERLAP_PENDING")
        if max_samples is not None:
            blocker_codes.append("PARTIAL_DEVELOPMENT_SUBSET_NOT_TRAINING_DATA")
        manifest_path = staging / "manifest.jsonl"
        manifest_sha256, manifest_sample_count = _write_manifest(connection, manifest_path)
        audio_index = hashlib.sha256()
        audio_file_count = 0
        for wav_name, wav_sha256 in connection.execute(
            "SELECT wav_path, wav_sha256 FROM samples WHERE wav_path IS NOT NULL ORDER BY wav_path"
        ):
            audio_index.update(f"{wav_name}\0{wav_sha256}\n".encode())
            audio_file_count += 1
        report: dict[str, Any] = {
            "schema_version": "asr-training-prep-report-v1",
            "tool_version": VERSION,
            "source": {
                "source_id": source_id,
                "dataset_id": registered_source.get("dataset_id"),
                "publisher_url": registered_source.get("url"),
                "locale": source["locale"],
                "release": source["release"],
                "license": registered_source.get("license"),
                "restrictions": registered_source.get("restrictions", []),
                "metadata_filename": metadata_tsv.name,
                "metadata_sha256": metadata_sha256,
                "source_registry_sha256": _sha256_file(registry_path),
                "preparation_policy_sha256": _sha256_file(policy_path),
                "archive_sha256": archive_sha256,
                "archive_status": "HASHED" if archive_sha256 else "NOT_PROVIDED",
                "validated_split_only": True,
                "source_selection": (
                    f"first_{max_samples}_validated_rows_not_representative"
                    if max_samples is not None
                    else "full_validated_tsv"
                ),
                "raw_data_modified": False,
            },
            "preparation": {
                "sample_rate_hz": SAMPLE_RATE,
                "channels": CHANNELS,
                "sample_format": "signed_pcm16_le",
                "split_seed": split_seed,
                "split_policy": {"train": 0.90, "validation": 0.05, "internal_test": 0.05},
                "quality_thresholds": {
                    "short_below_seconds": SHORT_SECONDS,
                    "long_above_seconds": LONG_SECONDS,
                    "silence_rms_below": SILENCE_RMS,
                    "clipping_sample_abs_at_least": CLIPPING_SAMPLE,
                    "clipping_review_ratio_at_least": CLIPPING_RATIO,
                },
                "transcript_policy": (
                    "preserve source text; NFC+whitespace only for duplicate hashes"
                ),
                "speaker_id_policy": (
                    "source IDs are never written; opaque release-scoped hashes only"
                ),
                "language_match": "NOT_ASSESSED",
                "preparation_code_sha256": _sha256_file(Path(__file__)),
            },
            "counts": {
                **dict(counts),
                "eligible_samples": int(counts["eligible_samples"]),
                "eligible_samples_unassigned_missing_speaker": eligible_without_speaker,
                "quarantined_samples": quarantine_count,
                "manifest_samples": manifest_sample_count,
            },
            "quality_flags": dict(sorted(quality_flags.items())),
            "duplicates": {
                "raw_audio_sha256": audio_duplicates_raw,
                "decoded_pcm_sha256": audio_duplicates_pcm,
                "normalized_transcript_sha256": text_duplicates,
                "transcript_cross_split_overlap": text_overlap,
                "near_duplicate_audio": "PENDING_NOT_IMPLEMENTED",
                "cross_release_audio_overlap": "PENDING_EXTERNAL_MANIFEST_AUDIT",
            },
            "splits": split_counts,
            "artifacts": {
                "manifest": {"path": "manifest.jsonl", "sha256": manifest_sha256},
                "audio_file_count": audio_file_count,
                "audio_files_index_sha256": audio_index.hexdigest(),
            },
            "gate": {"training_status": "BLOCKED", "blockers": sorted(set(blocker_codes))},
        }
        report_text = json.dumps(report, ensure_ascii=False, sort_keys=True, indent=2)
        report_bytes = (report_text + "\n").encode("utf-8")
        (staging / "report.json").write_bytes(report_bytes)
        connection.close()
        (staging / "index.sqlite3").unlink(missing_ok=True)
        if output.exists() or output.is_symlink():
            raise PreparationError("OUTPUT_ALREADY_EXISTS")
        os.replace(staging, output)
        return {"status": "PREPARED_REVIEW_REQUIRED", "output": str(output), **report}
    except Exception:
        if connection is not None:
            connection.close()
        shutil.rmtree(staging, ignore_errors=True)
        raise
