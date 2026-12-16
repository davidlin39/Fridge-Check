"""Uploaded-image validation.

Checks happen *before* anything reaches the model: count cap, byte-size cap,
and a real decode via Pillow (the declared content-type is not trusted).
Images are held only in memory and discarded after the request — nothing is
written to disk or logged.
"""

from __future__ import annotations

import io
from dataclasses import dataclass

from fastapi import HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError

MAX_IMAGES = 6
MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB per image
MAX_DIMENSION = 8000  # px, longest side

# Formats OpenAI vision accepts (and that Pillow can decode).
ALLOWED_FORMATS = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp", "GIF": "image/gif"}


@dataclass
class PreparedImage:
    data: bytes
    media_type: str


async def prepare_images(files: list[UploadFile]) -> list[PreparedImage]:
    """Read, size-check, and decode-verify uploaded images."""
    if not files:
        raise HTTPException(status_code=400, detail="No images uploaded.")
    if len(files) > MAX_IMAGES:
        raise HTTPException(
            status_code=413,
            detail=f"Too many images — send at most {MAX_IMAGES} per request.",
        )

    prepared: list[PreparedImage] = []
    for f in files:
        data = await f.read()
        if not data:
            raise HTTPException(status_code=400, detail="Empty image upload.")
        if len(data) > MAX_IMAGE_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"{f.filename or 'Image'} exceeds the {MAX_IMAGE_BYTES // (1024 * 1024)} MB limit.",
            )
        prepared.append(_verify(data))
    return prepared


def _verify(data: bytes) -> PreparedImage:
    try:
        with Image.open(io.BytesIO(data)) as img:
            fmt = img.format or ""
            if fmt not in ALLOWED_FORMATS:
                raise HTTPException(
                    status_code=415,
                    detail=f"Unsupported image format '{fmt or 'unknown'}' — use JPEG, PNG, WEBP, or GIF.",
                )
            img.verify()
            if max(img.size) > MAX_DIMENSION:
                raise HTTPException(
                    status_code=413,
                    detail=f"Image exceeds {MAX_DIMENSION}px on its longest side.",
                )
            return PreparedImage(data=data, media_type=ALLOWED_FORMATS[fmt])
    except UnidentifiedImageError as exc:
        raise HTTPException(status_code=400, detail="File is not a valid image.") from exc
