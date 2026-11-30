"""Persisted AI assistant chat per landing page template."""
from __future__ import annotations

import uuid
from typing import Literal

from django.utils import timezone

MAX_CHAT_MESSAGES = 100

WELCOME_MESSAGE = (
    "Ask me to add, remove, or change sections, copy, theme, or SEO. "
    "Changes apply to the canvas immediately."
)

ChatRole = Literal["user", "assistant"]


def _new_message(role: ChatRole, content: str) -> dict:
    return {
        "id": str(uuid.uuid4()),
        "role": role,
        "content": content.strip(),
        "created_at": timezone.now().isoformat(),
    }


def normalize_chat_messages(raw) -> list[dict]:
    if not isinstance(raw, list):
        return []
    out: list[dict] = []
    for item in raw[-MAX_CHAT_MESSAGES:]:
        if not isinstance(item, dict):
            continue
        role = item.get("role")
        content = item.get("content")
        if role not in ("user", "assistant") or not isinstance(content, str) or not content.strip():
            continue
        out.append(
            {
                "id": str(item.get("id") or uuid.uuid4()),
                "role": role,
                "content": content.strip(),
                "created_at": item.get("created_at") or timezone.now().isoformat(),
            }
        )
    return out


def get_chat_history(landing_page, *, seed_welcome: bool = True) -> list[dict]:
    history = normalize_chat_messages(landing_page.ai_chat_history)
    if history or not seed_welcome:
        return history
    history = [_new_message("assistant", WELCOME_MESSAGE)]
    landing_page.ai_chat_history = history
    landing_page.save(update_fields=["ai_chat_history", "updated_at"])
    return history


def append_chat_message(landing_page, role: ChatRole, content: str) -> list[dict]:
    history = normalize_chat_messages(landing_page.ai_chat_history)
    history.append(_new_message(role, content))
    landing_page.ai_chat_history = history[-MAX_CHAT_MESSAGES:]
    landing_page.save(update_fields=["ai_chat_history", "updated_at"])
    return list(landing_page.ai_chat_history)
