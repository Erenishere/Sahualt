import io

import numpy as np
import pytest
from PIL import Image

from sahulat_visual.domain import ImageMatch, ImageRecord
from sahulat_visual.errors import InvalidImageError
from sahulat_visual.urdu_retrieval_pilot_v1 import (
    search_image_with_loaded_encoder,
    search_text_with_loaded_encoder,
)


class FakeEncoder:
    identity = "pinned-fashionclip"

    def encode_text(self, texts):
        assert texts == ["blue kurta"]
        return np.array([[1.0, 0.0]], dtype=np.float32)

    def encode_images(self, images):
        assert len(images) == 1 and images[0].size == (20, 20)
        return np.array([[1.0, 0.0]], dtype=np.float32)

    def synchronize(self):
        pass


class FakeIndex:
    identity = "pinned-fashionclip"
    count = 3

    def search(self, vector, top_k, identity):
        assert vector.shape == (2,) and top_k == 3 and identity == self.identity
        return [
            ImageMatch(ImageRecord("P1-a", "P1", "a.jpg"), 0.9),
            ImageMatch(ImageRecord("P1-b", "P1", "b.jpg"), 0.8),
            ImageMatch(ImageRecord("P2-a", "P2", "c.jpg"), 0.7),
        ]


def test_text_and_image_queries_share_distinct_product_ranking():
    encoder, index = FakeEncoder(), FakeIndex()
    image = io.BytesIO()
    Image.new("RGB", (20, 20), "blue").save(image, format="PNG")

    text_result = search_text_with_loaded_encoder(
        "fashionclip", encoder, index, " blue kurta "
    )
    image_result = search_image_with_loaded_encoder(
        "fashionclip", encoder, index, image.getvalue()
    )

    assert text_result["query"] == "blue kurta"
    assert text_result["query_type"] == "text"
    assert image_result["query_type"] == "image"
    assert [item["product_id"] for item in text_result["top_5"]] == ["P1", "P2"]
    assert [item["product_id"] for item in image_result["top_5"]] == ["P1", "P2"]
    assert image_result["top_5"][0]["similarity"] == 0.9


def test_image_query_rejects_invalid_image():
    with pytest.raises(InvalidImageError):
        search_image_with_loaded_encoder("fashionclip", FakeEncoder(), FakeIndex(), b"bad")
