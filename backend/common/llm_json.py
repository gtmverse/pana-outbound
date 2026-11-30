"""Provider-agnostic JSON chat helpers (OpenAI + Anthropic)."""
from __future__ import annotations

import json

from django.conf import settings

from common.openai_json import openai_json_chat, strip_json_fence


def is_openai_available() -> bool:
    return bool((getattr(settings, "OPENAI_API_KEY", "") or "").strip())


def is_anthropic_available() -> bool:
    return bool((getattr(settings, "ANTHROPIC_API_KEY", "") or "").strip())


def resolve_provider(requested: str | None = None) -> str:
    req = (requested or "").strip().lower()
    if req in ("openai", "anthropic"):
        if req == "openai" and is_openai_available():
            return "openai"
        if req == "anthropic" and is_anthropic_available():
            return "anthropic"
        raise RuntimeError(f"{req} is not configured")

    default = (getattr(settings, "SOCIAL_CARDS_AI_PROVIDER", "openai") or "openai").lower()
    if default == "anthropic" and is_anthropic_available():
        return "anthropic"
    if is_openai_available():
        return "openai"
    if is_anthropic_available():
        return "anthropic"
    raise RuntimeError("No AI provider configured (OPENAI_API_KEY or ANTHROPIC_API_KEY)")


def ai_status_payload() -> dict:
    openai_ok = is_openai_available()
    anthropic_ok = is_anthropic_available()
    default = (getattr(settings, "SOCIAL_CARDS_AI_PROVIDER", "openai") or "openai").lower()
    available = openai_ok or anthropic_ok
    return {
        "available": available,
        "openai": openai_ok,
        "anthropic": anthropic_ok,
        "default_provider": default if available else None,
    }


def _anthropic_json_chat(*, system: str, user: str) -> dict:
    api_key = (getattr(settings, "ANTHROPIC_API_KEY", "") or "").strip()
    if not api_key:
        raise RuntimeError("ANTHROPIC_API_KEY is not configured")

    import anthropic

    model = getattr(settings, "ANTHROPIC_MODEL", "claude-sonnet-4-20250514")
    client = anthropic.Anthropic(api_key=api_key)
    response = client.messages.create(
        model=model,
        max_tokens=4096,
        system=system,
        messages=[{"role": "user", "content": user}],
        temperature=0,
    )
    text = ""
    for block in response.content:
        if getattr(block, "type", None) == "text":
            text += block.text
    try:
        from apps.billing.services.credits.providers import record_llm_usage

        record_llm_usage(
            provider="anthropic",
            usage=getattr(response, "usage", None),
            model=model,
        )
    except Exception:
        pass
    return json.loads(strip_json_fence(text))


def llm_json_chat(*, system: str, user: str, provider: str | None = None) -> dict:
    chosen = resolve_provider(provider)
    if chosen == "openai":
        return openai_json_chat(system=system, user=user)
    return _anthropic_json_chat(system=system, user=user)
