"""Shared OpenAI JSON chat helper."""
from __future__ import annotations

import json

from django.conf import settings


def is_ai_available() -> bool:
    return bool((getattr(settings, "OPENAI_API_KEY", "") or "").strip())


def strip_json_fence(text: str) -> str:
    text = text.strip()
    if text.startswith("```"):
        parts = text.split("```")
        if len(parts) >= 2:
            text = parts[1]
            if text.startswith("json"):
                text = text[4:]
    return text.strip()


def openai_json_chat(*, system: str, user: str) -> dict:
    api_key = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not configured")

    from openai import OpenAI

    client = OpenAI(api_key=api_key)
    response = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        temperature=0,
        response_format={"type": "json_object"},
    )
    try:
        from apps.billing.services.credits.providers import record_llm_usage

        record_llm_usage(
            provider="openai",
            usage=getattr(response, "usage", None),
            model="gpt-4o-mini",
        )
    except Exception:
        pass
    text = response.choices[0].message.content or "{}"
    return json.loads(strip_json_fence(text))
