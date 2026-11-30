"""Refresh the stored full-text document for directory rows."""

from __future__ import annotations

import logging

from django.db import connection

logger = logging.getLogger(__name__)

_REFRESH_ONE = """
UPDATE event_directory_entries AS e
SET search_vector = to_tsvector(
    'english',
    concat_ws(
        ' ',
        coalesce(e.name, ''),
        coalesce(e.short_description, ''),
        coalesce(e.meta_description, ''),
        coalesce(e.industry, ''),
        coalesce(e.organiser_name, ''),
        coalesce(e.location, '')
    )
)
WHERE e.id = ANY(%s::uuid[])
"""

_REFRESH_ALL = """
UPDATE event_directory_entries AS e
SET search_vector = to_tsvector(
    'english',
    concat_ws(
        ' ',
        coalesce(e.name, ''),
        coalesce(e.short_description, ''),
        coalesce(e.meta_description, ''),
        coalesce(e.industry, ''),
        coalesce(e.organiser_name, ''),
        coalesce(e.location, '')
    )
)
"""


def refresh_search_vectors(entry_ids=None) -> int:
    """Rebuild tsvector values. No-op unless the database is PostgreSQL."""
    if connection.vendor != "postgresql":
        return 0
    ids = [str(item) for item in entry_ids] if entry_ids is not None else None
    if entry_ids is not None and not ids:
        return 0
    try:
        with connection.cursor() as cursor:
            if ids is None:
                cursor.execute(_REFRESH_ALL)
            else:
                cursor.execute(_REFRESH_ONE, [ids])
            return cursor.rowcount if cursor.rowcount and cursor.rowcount > 0 else 0
    except Exception:
        logger.exception("Could not refresh directory search vectors")
        return 0
