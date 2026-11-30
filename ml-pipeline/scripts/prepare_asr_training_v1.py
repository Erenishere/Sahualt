"""Prepare locally acquired Common Voice metadata/audio for a blocked ASR data review."""

import argparse
import csv
import json
import sqlite3
from pathlib import Path

from sahulat_voice.training_prep_v1 import PreparationError, prepare_dataset

ROOT = Path(__file__).resolve().parents[1]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        choices=("common_voice_27_pashto", "common_voice_27_sindhi"),
        required=True,
    )
    parser.add_argument("--metadata-tsv", type=Path, required=True)
    parser.add_argument("--clips-root", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--archive", type=Path)
    parser.add_argument(
        "--ffmpeg",
        help="Path or executable name; required for MP3/noncanonical WAV input",
    )
    parser.add_argument("--split-seed", default="asr-training-prep-v1")
    source_size = parser.add_mutually_exclusive_group(required=True)
    source_size.add_argument(
        "--max-samples",
        type=int,
        help="Process the first N validated rows as a nonrepresentative tooling smoke run",
    )
    source_size.add_argument(
        "--full-source",
        action="store_true",
        help="Explicitly allow processing every row; confirm local storage before use",
    )
    args = parser.parse_args(argv)
    try:
        result = prepare_dataset(
            workspace_root=ROOT,
            source_id=args.source,
            metadata_tsv=args.metadata_tsv,
            clips_root=args.clips_root,
            output_dir=args.output if args.output.is_absolute() else ROOT / args.output,
            archive_path=args.archive,
            ffmpeg_executable=args.ffmpeg,
            split_seed=args.split_seed,
            max_samples=args.max_samples,
            allow_full_source=args.full_source,
        )
        print(json.dumps(result, ensure_ascii=False, sort_keys=True))
        return 0
    except PreparationError as error:
        print(json.dumps({"status": "FAILED", "error": error.args[0]}))
    except (OSError, sqlite3.Error):
        print(json.dumps({"status": "FAILED", "error": "LOCAL_IO_OR_INDEX_FAILURE"}))
    except csv.Error:
        print(json.dumps({"status": "FAILED", "error": "INVALID_COMMON_VOICE_TSV"}))
    except Exception:
        print(json.dumps({"status": "FAILED", "error": "PREPARATION_FAILED"}))
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
