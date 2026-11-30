"""Offline Canopy-M inference, separate from the Transformers adapters."""

import hashlib
from pathlib import Path
from threading import Lock
from time import perf_counter
from typing import Any

from huggingface_hub import try_to_load_from_cache

from .adapters import STTAdapter
from .audio import ValidatedAudio
from .contracts import Language, ModelSpec
from .errors import ErrorCode, VoiceError

CANOPY_SPEC = ModelSpec(
    "canopy-m",
    "ProximaAI/Canopy-M",
    "8b6556c3e06dec24726816e6a32e8be27fdbc881",
    "apache-2.0",
)
CANOPY_SHA256 = "4b06bf3a7db804746b6b3a72920d756cac2bc8871afd8958b3f517779c630a83"
CANOPY_LANGUAGES = {Language.URDU: "urd", Language.SINDHI: "snd"}


class CanopyAdapter(STTAdapter):
    spec = CANOPY_SPEC

    def __init__(self) -> None:
        self._model: Any = None
        self._lock = Lock()

    def _load(self) -> None:
        if self._model is not None:
            return
        start = perf_counter()
        cached = try_to_load_from_cache(
            self.spec.repository,
            "canopy-m.pt",
            revision=self.spec.revision,
        )
        try:
            if not isinstance(cached, str):
                raise VoiceError(ErrorCode.MODEL_UNAVAILABLE)
            with Path(cached).open("rb") as source:
                if hashlib.file_digest(source, "sha256").hexdigest() != CANOPY_SHA256:
                    raise VoiceError(ErrorCode.MODEL_UNAVAILABLE)
            from canopy.inference.api import Canopy

            model = Canopy.from_pretrained(cached, device="cpu")
            tokenizer = model.transcriber.tokenizer
            if tokenizer.vocab_size != 181 or tokenizer.blank_id != 0:
                raise VoiceError(ErrorCode.MODEL_UNAVAILABLE)
            if not set(CANOPY_LANGUAGES.values()) <= set(model.languages):
                raise VoiceError(ErrorCode.MODEL_UNAVAILABLE)
            self._model = model
            self.load_time_ms = (perf_counter() - start) * 1000
        except Exception:
            raise VoiceError(ErrorCode.MODEL_UNAVAILABLE) from None

    def transcribe(self, audio: ValidatedAudio, language: Language) -> str:
        if language not in CANOPY_LANGUAGES:
            raise VoiceError(ErrorCode.UNSUPPORTED_LANGUAGE)
        with self._lock:
            self._load()
            try:
                return self._model.transcribe(
                    audio.samples(),
                    language=CANOPY_LANGUAGES[language],
                    decoder="greedy",
                )
            except Exception:
                raise VoiceError(ErrorCode.INFERENCE_FAILED) from None
