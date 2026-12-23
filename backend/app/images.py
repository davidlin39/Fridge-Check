"""Uploaded-image validation and optimization.

Checks happen *before* anything reaches the model: count cap, byte-size
cap, and a real decode via Pillow (the declared content-type is not
trusted). Verified images are then downscaled to the model's longest-side
sweet spot and re-encoded as JPEG — that shrinks the upstream payload and
the per-request token cost without hurting grocery recognition.

Images are held only in memory and discarded after the request — nothing
is written to disk or logged. Pillow decode/encode is CPU-bound, so it
runs in a worker thread and never stalls the event loop.
"""

from __future__ import annotations

import asyncio
import io
from dataclasses import dataclass

from fastapi import HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError

from app.config import get_settings

# Longest side sent to the model — matches OpenAI's high-res tiling bucket
# and keeps vision token cost low.
MODEL_MAX_DIM = 1568
MODEL_JPEG_QUALITY = 80

# Formats OpenAI vision accepts (and that Pillow can decode).
ALLOWED_FORMATS = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp", "GIF": "image/gif"}


@dataclass
class PreparedImage:
    data: bytes
    media_type: str


async def prepare_images(files: list[UploadFile]) -> list[PreparedImage]:
    """Read, size-check, decode-verify, and optimize uploaded images."""
    settings = get_settings()
    if not files:
        raise HTTPException(status_code=400, detail="No images uploaded.")
    if len(files) > settings.max_images:
        raise HTTPException(
            status_code=413,
            detail=f"Too many images — send at most {settings.max_images} per request.",
        )

    prepared: list[PreparedImage] = []
    for f in files:
        data = await f.read(settings.max_image_bytes + 1)
        if not data:
            raise HTTPException(status_code=400, detail="Empty image upload.")
        if len(data) > settings.max_image_bytes:
            raise HTTPException(
                status_code=413,
                detail=(
                    f"{f.filename or 'Image'} exceeds the "
                    f"{settings.max_image_bytes // (1024 * 1024)} MB limit."
                ),
            )
        prepared.append(await asyncio.to_thread(_verify_and_optimize, data, settings))
    return prepared


def _verify_and_optimize(data: bytes, settings) -> PreparedImage:
    try:
        with Image.open(io.BytesIO(data)) as img:
            fmt = img.format or ""
            if fmt not in ALLOWED_FORMATS:
                raise HTTPException(
                    status_code=415,
                    detail=f"Unsupported image format '{fmt or 'unknown'}' — use JPEG, PNG, WEBP, or GIF.",
                )
            img.verify()
            if max(img.size) > settings.max_image_dimension:
                raise HTTPException(
                    status_code=413,
                    detail=f"Image exceeds {settings.max_image_dimension}px on its longest side.",
                )
    except UnidentifiedImageError as exc:
        raise HTTPException(status_code=400, detail="File is not a valid image.") from exc

    # Re-open after verify() (verify leaves the image unreadable), normalize
    # to RGB (JPEG can't carry alpha), and shrink the upstream payload.
    try:
        with Image.open(io.BytesIO(data)) as img:
            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            img.thumbnail((MODEL_MAX_DIM, MODEL_MAX_DIM), Image.Resampling.LANCZOS)
            out = io.BytesIO()
            img.save(out, format="JPEG", quality=MODEL_JPEG_QUALITY, optimize=True)
            return PreparedImage(data=out.getvalue(), media_type="image/jpeg")
    except UnidentifiedImageError as exc:
        raise HTTPException(status_code=400, detail="File is not a valid image.") from exc
