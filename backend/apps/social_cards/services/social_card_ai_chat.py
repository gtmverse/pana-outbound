"""Persisted AI chat per social card."""
from __future__ import annotations

import uuid
from typing import Literal

from django.utils import timezone

MAX_CHAT_MESSAGES = 100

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


def append_chat_message(card, role: ChatRole, content: str) -> list[dict]:
    history = normalize_chat_messages(card.ai_chat_history)
    history.append(_new_message(role, content))
    card.ai_chat_history = history[-MAX_CHAT_MESSAGES:]
    card.save(update_fields=["ai_chat_history", "updated_at"])
    return list(card.ai_chat_history)
