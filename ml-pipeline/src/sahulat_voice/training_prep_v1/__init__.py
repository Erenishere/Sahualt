"""Offline, provenance-preserving preparation for ASR training corpora."""

from .prepare import PreparationError, prepare_dataset

__all__ = ["PreparationError", "prepare_dataset"]
