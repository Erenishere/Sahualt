import io
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from sahulat_visual.catalog_embeddings_api import MAX_IMAGE_BYTES, create_app

TOKEN = "test-only-fashionclip-catalog-token-000000000000"


class FakeEncoder:
    embedding_dimension = 512
    identity = SimpleNamespace(
        model_name="fashionclip", embedding_version="fashionclip-test-v1", embedding_dimension=512
    )

    def encode_text(self, texts):
        assert texts == ["black kurta"]
        return np.array([[0.6, 0.8] + [0.0] * 510], dtype=np.float32)

    def encode_images(self, images):
        assert len(images) == 1
        return np.array([[1.0] + [0.0] * 511], dtype=np.float32)

    def synchronize(self):
        return None


@pytest.fixture
def client():
    app = create_app(token=TOKEN, encoder_factory=FakeEncoder)
    with TestClient(app) as test_client:
        yield test_client


def png_bytes() -> bytes:
    output = io.BytesIO()
    Image.new("RGB", (32, 32), (10, 20, 30)).save(output, format="PNG")
    return output.getvalue()


def test_identity_and_text_embedding_are_authenticated_and_versioned(client):
    assert client.get("/health/live").json() == {"status": "live"}
    assert client.get("/api/v1/fashionclip/identity").status_code == 401
    headers = {"Authorization": f"Bearer {TOKEN}"}
    response = client.get("/api/v1/fashionclip/identity", headers=headers)
    assert response.json() == {
        "model": "fashionclip",
        "embedding_version": "fashionclip-test-v1",
        "dimension": 512,
    }

    response = client.post(
        "/api/v1/fashionclip/embeddings/text",
        headers=headers,
        json={"text": "black kurta"},
    )
    payload = response.json()
    assert response.status_code == 200
    assert payload["model"] == "fashionclip"
    assert payload["embedding_version"] == "fashionclip-test-v1"
    assert payload["dimension"] == 512
    assert payload["embedding"][:2] == [pytest.approx(0.6), pytest.approx(0.8)]
    assert len(payload["embedding"]) == 512
    assert "Khaadi" not in response.text


def test_image_embedding_is_authenticated_and_bounded(client):
    headers = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "image/png"}
    response = client.post(
        "/api/v1/fashionclip/embeddings/image", headers=headers, content=png_bytes()
    )
    assert response.status_code == 200
    assert response.json()["embedding"][0] == pytest.approx(1.0)

    response = client.post(
        "/api/v1/fashionclip/embeddings/image",
        headers={**headers, "Content-Type": "application/octet-stream"},
        content=png_bytes(),
    )
    assert response.status_code == 415

    response = client.post(
        "/api/v1/fashionclip/embeddings/image",
        headers={**headers, "Content-Length": str(MAX_IMAGE_BYTES + 1)},
        content=b"x",
    )
    assert response.status_code == 413


@pytest.mark.parametrize(
    "body",
    [
        {"text": "  "},
        {"text": "q" * 501},
        {"text": "query", "top_k": 5},
    ],
)
def test_text_embedding_rejects_invalid_requests(client, body):
    response = client.post(
        "/api/v1/fashionclip/embeddings/text",
        headers={"Authorization": f"Bearer {TOKEN}"},
        json=body,
    )
    assert response.status_code == 422


def test_app_rejects_missing_or_weak_internal_token():
    with pytest.raises(ValueError):
        create_app(token=None, encoder_factory=FakeEncoder)
    with pytest.raises(ValueError):
        create_app(token="short", encoder_factory=FakeEncoder)
