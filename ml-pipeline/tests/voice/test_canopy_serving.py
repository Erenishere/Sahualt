from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from sahulat_api.voice import VoiceLanguageRouter, create_voice_app
from sahulat_voice.audio import ValidatedAudio
from sahulat_voice.canopy import CANOPY_SPEC, CanopyAdapter
from sahulat_voice.contracts import MODEL_SPECS, Language
from sahulat_voice.errors import ErrorCode, VoiceError
from sahulat_voice.service import TranscriptionService


@pytest.mark.parametrize("language,expected", [(Language.URDU, "urd"), (Language.SINDHI, "snd")])
def test_canopy_uses_caller_language_and_greedy_ctc(language, expected):
    calls = []
    adapter = CanopyAdapter()
    adapter._model = SimpleNamespace(
        transcribe=lambda audio, **kw: calls.append(kw) or "  hello   world "
    )
    result = adapter.transcribe(ValidatedAudio(b"\0\0" * 1600, "a" * 64), language)
    assert result == "  hello   world "
    assert calls == [{"language": expected, "decoder": "greedy"}]
    assert adapter.spec == CANOPY_SPEC


@pytest.mark.parametrize("language", [Language.ENGLISH, Language.PASHTO])
def test_canopy_rejects_other_languages(language):
    with pytest.raises(VoiceError) as exc:
        CanopyAdapter().transcribe(ValidatedAudio(b"", "a" * 64), language)
    assert exc.value.code == ErrorCode.UNSUPPORTED_LANGUAGE


def test_canopy_checksum_mismatch_keeps_service_unready(monkeypatch, tmp_path: Path):
    checkpoint = tmp_path / "canopy-m.pt"
    checkpoint.write_bytes(b"incorrect weights")
    monkeypatch.setattr(
        "sahulat_voice.canopy.try_to_load_from_cache", lambda *a, **kw: str(checkpoint)
    )
    def load():
        adapter = CanopyAdapter()
        adapter._load()
        return TranscriptionService(adapter)

    with pytest.raises(VoiceError) as exc:
        load()
    assert exc.value.code == ErrorCode.MODEL_UNAVAILABLE
    with TestClient(create_voice_app(service_factory=load)) as client:
        assert client.get("/health/ready").status_code == 503


@pytest.mark.parametrize(
    "language,spec", [("en", MODEL_SPECS["whisper"]), ("ur", CANOPY_SPEC), ("sd", CANOPY_SPEC)]
)
def test_router_returns_pinned_identity_and_normalizes(language, spec):
    import io
    import wave

    class Fake:
        load_time_ms = 0

        def __init__(self, identity):
            self.spec = identity

        def transcribe(self, audio, language):
            return "  hello   world "

    router = VoiceLanguageRouter(
        TranscriptionService(Fake(MODEL_SPECS["whisper"])), TranscriptionService(Fake(CANOPY_SPEC))
    )
    payload = io.BytesIO()
    with wave.open(payload, "wb") as writer:
        writer.setnchannels(1)
        writer.setsampwidth(2)
        writer.setframerate(16000)
        writer.writeframes(b"\0\0" * 1600)
    with TestClient(create_voice_app(service_factory=lambda: router)) as client:
        response = client.post(
            "/api/v1/transcriptions",
            content=payload.getvalue(),
            headers={"Content-Type": "audio/wav", "X-Voice-Language": language},
        )
        assert response.status_code == 200
        assert response.json()["model"] == spec.name
        assert response.json()["revision"] == spec.revision
        assert response.json()["text"] == "hello world"
        assert (
            client.post(
                "/api/v1/transcriptions",
                content=payload.getvalue(),
                headers={"Content-Type": "audio/wav", "X-Voice-Language": "ps"},
            ).status_code
            == 422
        )
