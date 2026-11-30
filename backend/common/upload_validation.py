"""Shared upload MIME and size validation for presigned URLs and multipart uploads."""

import os

from rest_framework import status
from rest_framework.response import Response

ATTACHMENT_ALLOWED_MIME_TYPES = frozenset({
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/heic',
    'image/heif',
    'image/avif',
    'image/bmp',
    'image/tiff',
    'application/pdf',
    'text/csv',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
})

EXTENSION_MIME_TYPES = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
    '.avif': 'image/avif',
    '.bmp': 'image/bmp',
    '.tif': 'image/tiff',
    '.tiff': 'image/tiff',
    '.pdf': 'application/pdf',
    '.csv': 'text/csv',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024  # 25 MB


def mime_from_filename(file_name: str) -> str | None:
    ext = os.path.splitext(file_name or '')[1].lower()
    return EXTENSION_MIME_TYPES.get(ext)


def resolve_attachment_mime(file_name: str, file_type: str) -> tuple[str | None, str | None]:
    """
    Normalize a browser-reported MIME type, falling back to the file extension.

    Returns (resolved_mime, error_message).
    """
    normalized = (file_type or '').lower().strip()
    if normalized in ATTACHMENT_ALLOWED_MIME_TYPES:
        return normalized, None

    if normalized in {'', 'application/octet-stream', 'binary/octet-stream'}:
        inferred = mime_from_filename(file_name)
        if inferred:
            return inferred, None
        return None, 'fileType is required.'

    inferred = mime_from_filename(file_name)
    if inferred and inferred in ATTACHMENT_ALLOWED_MIME_TYPES:
        return inferred, None

    return None, (
        'Invalid file type. Allowed: images (JPEG, PNG, GIF, WebP), '
        'PDF, CSV, and Excel.'
    )


def validate_attachment_mime(file_type: str, *, file_name: str = '') -> str | None:
    """Return error message if MIME type is not allowed, else None."""
    _, error = resolve_attachment_mime(file_name, file_type)
    return error


def validate_attachment_file_size(size: int) -> str | None:
    if size is None:
        return None
    if size > ATTACHMENT_MAX_BYTES:
        return f'File too large. Maximum {ATTACHMENT_MAX_BYTES // (1024 * 1024)} MB.'
    return None


def attachment_mime_error_response(message: str) -> Response:
    return Response({'error': message}, status=status.HTTP_400_BAD_REQUEST)
