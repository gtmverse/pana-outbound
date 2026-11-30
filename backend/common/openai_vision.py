"""Shared OpenAI vision + JSON helper."""
from __future__ import annotations

import base64
import json
import logging

from django.conf import settings

from common.openai_json import is_ai_available, strip_json_fence

logger = logging.getLogger(__name__)


def openai_vision_json(
    *,
    system: str,
    user_text: str,
    image_bytes: bytes,
    content_type: str,
    model: str | None = None,
) -> dict:
    """
    Send an image + text prompt to a vision-capable OpenAI model and parse JSON output.
    """
    if not is_ai_available():
        raise RuntimeError("OPENAI_API_KEY is not configured")

    from openai import OpenAI

    mime = (content_type or "image/jpeg").split(";")[0].strip().lower()
    if mime not in {"image/jpeg", "image/jpg", "image/png"}:
        mime = "image/jpeg"

    b64 = base64.standard_b64encode(image_bytes).decode("ascii")
    data_url = f"data:{mime};base64,{b64}"
    resolved_model = (
        model
        or getattr(settings, "LEAD_OCR_VISION_MODEL", None)
        or getattr(settings, "OPENAI_DISCOVERY_MODEL", "gpt-4o-mini")
    )

    client = OpenAI(api_key=settings.OPENAI_API_KEY)
    response = client.chat.completions.create(
        model=resolved_model,
        messages=[
            {"role": "system", "content": system},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": user_text},
                    {"type": "image_url", "image_url": {"url": data_url}},
                ],
            },
        ],
        temperature=0,
        response_format={"type": "json_object"},
    )
    try:
        from apps.billing.services.credits.providers import record_llm_usage

        record_llm_usage(
            provider="openai",
            usage=getattr(response, "usage", None),
            model=resolved_model,
        )
    except Exception:
        logger.exception("Failed to record OpenAI vision credits")
    text = response.choices[0].message.content or "{}"
    return json.loads(strip_json_fence(text))
