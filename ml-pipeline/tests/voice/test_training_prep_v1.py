import csv
import json
import shutil
import wave
from pathlib import Path

import pytest

from sahulat_voice.training_prep_v1 import PreparationError, prepare_dataset

SOURCE_ID = "common_voice_27_pashto"
RELEASE = "cv-corpus-27.0-2026-09-11"


def _write_fixture(root: Path, *, rows: int = 20, missing_speakers: bool = False):
    clips = root / "source" / "clips"
    clips.mkdir(parents=True)
    metadata = clips.parent / "validated.tsv"
    fields = ["path", "sentence"] if missing_speakers else ["path", "sentence", "client_id"]
    with metadata.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fields, delimiter="\t")
        writer.writeheader()
        for index in range(rows):
            name = f"clip-{index:03d}.wav"
            clip = clips / name
            samples = [1000 + index] * 16_000
            with wave.open(str(clip), "wb") as target:
                target.setnchannels(1)
                target.setsampwidth(2)
                target.setframerate(16_000)
                encoded = b"".join(
                    value.to_bytes(2, "little", signed=True) for value in samples
                )
                target.writeframes(encoded)
            row = {"path": name, "sentence": f"Pashto sentence {index}"}
            if not missing_speakers:
                row["client_id"] = f"private-speaker-id-{index:03d}"
            writer.writerow(row)
    config_dir = root / "configs"
    config_dir.mkdir()
    registry = {
        "sources": {
            SOURCE_ID: {"locale": "ps", "release": RELEASE},
            "common_voice_27_sindhi": {
                "locale": "sd",
                "release": RELEASE,
            },
        }
    }
    (config_dir / "asr_training_v1.json").write_text(json.dumps(registry), encoding="utf-8")
    policy = {
        "tool_version": "asr-training-prep-v1",
        "selected_split": "validated.tsv",
        "split": {
            "group_by": "opaque source speaker ID",
            "seed": "asr-training-prep-v1",
            "train_fraction": 0.9,
            "validation_fraction": 0.05,
            "internal_test_fraction": 0.05,
            "transcript_overlap_reported": True,
        },
        "audio": {
            "sample_rate_hz": 16_000,
            "channels": 1,
            "format": "signed_pcm16_le",
            "short_clip_review_below_seconds": 0.5,
            "long_clip_review_above_seconds": 20,
            "silence_rms_threshold": 32,
            "clipping_sample_threshold": 32_760,
            "clipping_review_ratio": 0.001,
        },
    }
    (config_dir / "asr_training_prep_v1.json").write_text(
        json.dumps(policy), encoding="utf-8"
    )
    archive = root / "source.tar.gz"
    archive.write_bytes(b"test-only archive placeholder")
    return metadata, clips, archive


def _replace_wav(path: Path, frames: int, value: int = 1200):
    with wave.open(str(path), "wb") as target:
        target.setnchannels(1)
        target.setsampwidth(2)
        target.setframerate(16_000)
        target.writeframes(value.to_bytes(2, "little", signed=True) * frames)


def _prepare(root: Path, *, rows: int = 20, missing_speakers: bool = False):
    metadata, clips, archive = _write_fixture(root, rows=rows, missing_speakers=missing_speakers)
    output = root / "data/processed/asr_training_prep_v1/run-001"
    result = prepare_dataset(
        workspace_root=root,
        source_id=SOURCE_ID,
        metadata_tsv=metadata,
        clips_root=clips,
        archive_path=archive,
        output_dir=output,
        ffmpeg_executable="asr-test-ffmpeg-not-installed",
        max_samples=rows,
    )
    return result, output


def test_prepare_emits_canonical_manifest_and_speaker_disjoint_deterministic_splits(tmp_path):
    result, output = _prepare(tmp_path)

    assert result["status"] == "PREPARED_REVIEW_REQUIRED"
    assert result["gate"]["training_status"] == "BLOCKED"
    assert result["counts"]["eligible_samples"] == 20
    assert result["artifacts"]["audio_file_count"] == 20
    assert set(result["splits"]) == {"train", "validation", "internal_test"}
    assert result["source"]["archive_sha256"]

    records = [json.loads(line) for line in (output / "manifest.jsonl").read_text().splitlines()]
    assert len(records) == 20
    splits_by_speaker = {}
    for record in records:
        assert record["wav_sha256"]
        assert record["duration_seconds"] == 1.0
        splits_by_speaker.setdefault(record["speaker_group"], set()).add(record["split_name"])
    assert all(len(splits) == 1 for splits in splits_by_speaker.values())
    manifest_text = (output / "manifest.jsonl").read_text()
    assert not any(
        f"private-speaker-id-{index:03d}" in manifest_text for index in range(20)
    )
    assert len(list((output / "audio").rglob("*.wav"))) == 20

    second_output = tmp_path / "data/processed/asr_training_prep_v1/run-002"
    second = prepare_dataset(
        workspace_root=tmp_path,
        source_id=SOURCE_ID,
        metadata_tsv=tmp_path / "source" / "validated.tsv",
        clips_root=tmp_path / "source" / "clips",
        archive_path=tmp_path / "source.tar.gz",
        output_dir=second_output,
        ffmpeg_executable="asr-test-ffmpeg-not-installed",
        max_samples=20,
    )
    assert (output / "manifest.jsonl").read_bytes() == (
        second_output / "manifest.jsonl"
    ).read_bytes()
    assert result["splits"] == second["splits"]


def test_missing_speaker_ids_keep_split_artifact_but_block_speaker_independence(tmp_path):
    result, _ = _prepare(tmp_path, rows=4, missing_speakers=True)

    assert result["counts"]["missing_speaker_metadata"] == 4
    assert result["counts"]["eligible_samples_unassigned_missing_speaker"] == 4
    assert "SPEAKER_DISJOINT_SPLIT_UNVERIFIED" in result["gate"]["blockers"]
    assert result["gate"]["training_status"] == "BLOCKED"


def test_full_source_requires_an_explicit_opt_in(tmp_path):
    metadata, clips, archive = _write_fixture(tmp_path, rows=1)

    with pytest.raises(PreparationError, match="FULL_SOURCE_REQUIRES_EXPLICIT_OPT_IN"):
        prepare_dataset(
            workspace_root=tmp_path,
            source_id=SOURCE_ID,
            metadata_tsv=metadata,
            clips_root=clips,
            archive_path=archive,
            output_dir=tmp_path / "data/processed/asr_training_prep_v1/run-001",
        )


def test_exact_audio_duplicates_are_reported_and_not_silently_removed(tmp_path):
    metadata, clips, archive = _write_fixture(tmp_path, rows=2)
    shutil.copyfile(clips / "clip-000.wav", clips / "clip-001.wav")
    output = tmp_path / "data/processed/asr_training_prep_v1/run-001"
    result = prepare_dataset(
        workspace_root=tmp_path,
        source_id=SOURCE_ID,
        metadata_tsv=metadata,
        clips_root=clips,
        archive_path=archive,
        output_dir=output,
        ffmpeg_executable="asr-test-ffmpeg-not-installed",
        max_samples=2,
    )

    assert result["counts"]["eligible_samples"] == 2
    assert result["artifacts"]["audio_file_count"] == 2
    assert result["duplicates"]["raw_audio_sha256"]["duplicate_groups"] == 1
    assert result["duplicates"]["decoded_pcm_sha256"]["duplicate_groups"] == 1
    assert "EXACT_AUDIO_DUPLICATES_REQUIRE_REVIEW" in result["gate"]["blockers"]


def test_short_and_long_audio_are_review_flags_not_automatic_exclusions(tmp_path):
    metadata, clips, archive = _write_fixture(tmp_path, rows=2)
    _replace_wav(clips / "clip-000.wav", frames=3_200)
    _replace_wav(clips / "clip-001.wav", frames=336_000)
    output = tmp_path / "data/processed/asr_training_prep_v1/run-001"
    result = prepare_dataset(
        workspace_root=tmp_path,
        source_id=SOURCE_ID,
        metadata_tsv=metadata,
        clips_root=clips,
        archive_path=archive,
        output_dir=output,
        ffmpeg_executable="asr-test-ffmpeg-not-installed",
        max_samples=2,
    )

    assert result["counts"]["eligible_samples"] == 2
    assert result["quality_flags"] == {
        "LONG_CLIP_REVIEW": 1,
        "SHORT_CLIP_REVIEW": 1,
    }


def test_traversal_paths_are_quarantined_without_being_emitted(tmp_path):
    metadata, clips, archive = _write_fixture(tmp_path, rows=1)
    metadata.write_text(
        metadata.read_text(encoding="utf-8").replace("clip-000.wav", "../outside.wav"),
        encoding="utf-8",
    )
    output = tmp_path / "data/processed/asr_training_prep_v1/run-001"
    result = prepare_dataset(
        workspace_root=tmp_path,
        source_id=SOURCE_ID,
        metadata_tsv=metadata,
        clips_root=clips,
        archive_path=archive,
        output_dir=output,
        ffmpeg_executable="asr-test-ffmpeg-not-installed",
        max_samples=1,
    )

    assert result["counts"]["quarantined_samples"] == 1
    record = json.loads((output / "manifest.jsonl").read_text(encoding="utf-8"))
    assert record["relative_path"] is None
    assert record["split_name"] == "UNASSIGNED"


def test_mp3_without_decoder_fails_closed_and_removes_partial_output(tmp_path):
    metadata, clips, archive = _write_fixture(tmp_path, rows=1)
    wav_path = clips / "clip-000.wav"
    mp3_path = clips / "clip-000.mp3"
    shutil.move(wav_path, mp3_path)
    tsv = metadata.read_text(encoding="utf-8").replace("clip-000.wav", "clip-000.mp3")
    metadata.write_text(tsv, encoding="utf-8")
    output = tmp_path / "data/processed/asr_training_prep_v1/run-001"

    with pytest.raises(PreparationError, match="AUDIO_DECODER_REQUIRED"):
        prepare_dataset(
            workspace_root=tmp_path,
            source_id=SOURCE_ID,
            metadata_tsv=metadata,
            clips_root=clips,
            archive_path=archive,
            output_dir=output,
            ffmpeg_executable="asr-test-ffmpeg-not-installed",
            max_samples=1,
        )
    assert not output.exists()
    assert not list(output.parent.glob(".run-001.*"))


def test_output_must_remain_under_ignored_data_directory(tmp_path):
    metadata, clips, archive = _write_fixture(tmp_path, rows=1)

    with pytest.raises(PreparationError, match="OUTPUT_MUST_BE_UNDER_IGNORED_DATA_DIRECTORY"):
        prepare_dataset(
            workspace_root=tmp_path,
            source_id=SOURCE_ID,
            metadata_tsv=metadata,
            clips_root=clips,
            archive_path=archive,
            output_dir=tmp_path / "tracked-output",
            max_samples=1,
        )
