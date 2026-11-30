"""Internal experimental FashionCLIP embeddings for the live marketplace catalog."""

from __future__ import annotations

import asyncio
import hmac
import io
import os
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Any

import numpy as np
from fastapi import FastAPI, Header, HTTPException, Request
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from .config import Settings
from .domain import EncoderIdentity, Vectors
from .encoders.factory import MODEL_SPECS
from .errors import InvalidImageError, VisualError
from .images import load_image
from .urdu_retrieval_pilot_v1 import FashionCLIPDualEncoder

MAX_IMAGE_BYTES = 5 * 1024 * 1024


class TextEmbeddingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    text: str = Field(min_length=1, max_length=500)


class EmbeddingResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)
    model: str = "fashionclip"
    embedding_version: str
    dimension: int
    embedding: list[float]


def load_encoder() -> FashionCLIPDualEncoder:
    """Load only the pinned local FashionCLIP checkpoint; no fixture or index is read."""
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    settings = Settings(
        model="fashionclip",
        device=os.getenv("FASHIONCLIP_CATALOG_DEVICE", "auto"),
        cache_dir=os.getenv("VISUAL_CACHE_DIR", ".cache/models"),
    )
    return FashionCLIPDualEncoder(settings, MODEL_SPECS["fashionclip"])


def create_app(
    *,
    token: str | None = None,
    encoder_factory: Callable[[], Any] = load_encoder,
) -> FastAPI:
    api_token = token if token is not None else os.getenv("FASHIONCLIP_CATALOG_API_TOKEN")
    if not api_token or len(api_token) < 32:
        raise ValueError("FASHIONCLIP_CATALOG_API_TOKEN must contain at least 32 characters")

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        encoder = await run_in_threadpool(encoder_factory)
        identity: EncoderIdentity = encoder.identity
        if identity.model_name != "fashionclip" or identity.embedding_dimension != 512:
            raise RuntimeError("Unexpected FashionCLIP encoder identity")
        app.state.encoder = encoder
        try:
            yield
        finally:
            app.state.encoder = None

    app = FastAPI(
        title="Sahulat AI experimental FashionCLIP catalog embeddings",
        version="1.0.0",
        docs_url=None,
        redoc_url=None,
        lifespan=lifespan,
    )
    app.state.encoder = None
    app.state.inference_lock = asyncio.Semaphore(1)

    async def require_token(authorization: str | None) -> None:
        expected = f"Bearer {api_token}"
        if authorization is None or not hmac.compare_digest(authorization, expected):
            raise HTTPException(status_code=401, detail="Authentication required")

    def encoder_or_unavailable() -> Any:
        encoder = app.state.encoder
        if encoder is None:
            raise HTTPException(status_code=503, detail="Embedding service is unavailable")
        return encoder

    def response_for(encoder: Any, vector: Vectors) -> EmbeddingResponse:
        values = np.asarray(vector, dtype=np.float32)
        if values.shape != (encoder.embedding_dimension,) or not np.isfinite(values).all():
            raise HTTPException(status_code=503, detail="Embedding service is unavailable")
        return EmbeddingResponse(
            embedding_version=encoder.identity.embedding_version,
            dimension=encoder.embedding_dimension,
            embedding=[float(value) for value in values],
        )

    @app.get("/health/live")
    async def health_live() -> dict[str, str]:
        return {"status": "live"}

    @app.get("/api/v1/fashionclip/identity")
    async def identity(authorization: str | None = Header(default=None)) -> dict[str, Any]:
        await require_token(authorization)
        encoder = encoder_or_unavailable()
        return {
            "model": "fashionclip",
            "embedding_version": encoder.identity.embedding_version,
            "dimension": encoder.embedding_dimension,
        }

    @app.post("/api/v1/fashionclip/embeddings/text", response_model=EmbeddingResponse)
    async def embed_text(
        body: TextEmbeddingRequest,
        authorization: str | None = Header(default=None),
    ) -> EmbeddingResponse:
        await require_token(authorization)
        if not body.text.strip():
            raise HTTPException(status_code=422, detail="Text must contain a non-space character")
        encoder = encoder_or_unavailable()
        async with app.state.inference_lock:
            try:
                vector = await run_in_threadpool(encoder.encode_text, [body.text.strip()])
                encoder.synchronize()
                return response_for(encoder, vector[0])
            except (RuntimeError, ValueError, VisualError) as exc:
                raise HTTPException(
                    status_code=503, detail="Embedding service is unavailable"
                ) from exc

    @app.post("/api/v1/fashionclip/embeddings/image", response_model=EmbeddingResponse)
    async def embed_image(
        request: Request,
        authorization: str | None = Header(default=None),
    ) -> EmbeddingResponse:
        await require_token(authorization)
        media_type = request.headers.get("content-type", "").lower()
        if media_type not in {"image/jpeg", "image/png", "image/webp"}:
            raise HTTPException(status_code=415, detail="Use JPEG, PNG, or WebP")
        declared = request.headers.get("content-length")
        if declared is not None and (not declared.isdecimal() or int(declared) > MAX_IMAGE_BYTES):
            raise HTTPException(status_code=413, detail="Image exceeds the 5 MB limit")
        body = bytearray()
        async for chunk in request.stream():
            body.extend(chunk)
            if len(body) > MAX_IMAGE_BYTES:
                raise HTTPException(status_code=413, detail="Image exceeds the 5 MB limit")
        if not body:
            raise HTTPException(status_code=400, detail="Image is empty")
        if declared is not None and len(body) != int(declared):
            raise HTTPException(
                status_code=400, detail="Image length does not match its declaration"
            )
        encoder = encoder_or_unavailable()
        try:
            with Image.open(io.BytesIO(body)) as probe:
                expected_format = {
                    "image/jpeg": "JPEG",
                    "image/png": "PNG",
                    "image/webp": "WEBP",
                }[media_type]
                if probe.format != expected_format:
                    raise HTTPException(
                        status_code=415, detail="Image format does not match its media type"
                    )
            image = load_image(bytes(body))
        except InvalidImageError as exc:
            raise HTTPException(status_code=400, detail="Image cannot be decoded safely") from exc
        except (OSError, ValueError, UnidentifiedImageError) as exc:
            raise HTTPException(status_code=400, detail="Image cannot be decoded safely") from exc
        try:
            async with app.state.inference_lock:
                vector = await run_in_threadpool(encoder.encode_images, [image])
                encoder.synchronize()
            return response_for(encoder, vector[0])
        except (RuntimeError, ValueError, VisualError) as exc:
            raise HTTPException(status_code=503, detail="Embedding service is unavailable") from exc
        finally:
            image.close()

    return app
