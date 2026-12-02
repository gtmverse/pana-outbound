"""Small helpers for showing a user in activity feeds."""

from __future__ import annotations


def user_avatar_url(user) -> str | None:
    if not user:
        return None
    metadata = getattr(user, "metadata", None) or {}
    for key in ("profile_picture", "google_picture"):
        url = metadata.get(key)
        if url:
            return str(url).strip()
    return None


def user_display_name(user) -> str | None:
    if not user:
        return None
    for attr in ("name", "get_full_name", "email"):
        val = getattr(user, attr, None)
        if callable(val):
            val = val()
        if val:
            return str(val).strip()
    return None


def serialize_activity_actor(user) -> dict[str, str | None]:
    if not user:
        return {"name": None, "email": None, "avatar_url": None}
    email = getattr(user, "email", None)
    return {
        "name": user_display_name(user),
        "email": str(email).strip() if email else None,
        "avatar_url": user_avatar_url(user),
    }
