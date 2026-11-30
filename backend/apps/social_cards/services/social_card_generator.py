"""AI-assisted social card generation and refinement (Composition JSON v1 only)."""
from __future__ import annotations

import logging

from common.llm_json import ai_status_payload, resolve_provider

from .composition_ai_prompt import try_generate_composition
from .composition_builder import (
    apply_card_template_if_needed,
    apply_gradient_template_if_needed,
    apply_solid_template_if_needed,
    build_composition_from_content,
)
from .event_context import build_event_context
from .prompt_image import (
    prompt_wants_gradient_background,
    prompt_wants_solid_background,
    sync_accent_from_prompt,
)
from .social_card_ai_chat import append_chat_message
from .card_template_resolver import DARK_CARD_TEMPLATES, should_apply_networking_shell, template_id_from_prompt

logger = logging.getLogger(__name__)


def is_ai_available() -> bool:
    return ai_status_payload()["available"]


def _normalize_branding(branding: dict | None) -> dict:
    branding = branding if isinstance(branding, dict) else {}
    accent = branding.get("accent") or "#7c3aed"
    if not isinstance(accent, str) or not accent.startswith("#"):
        accent = "#7c3aed"
    return {"accent": accent}


def _card_status_for_composition(composition: dict) -> str:
    pending = composition.get("image_requests") or []
    return "generating_images" if pending else "ready"


def _enqueue_image_generation(card) -> None:
    composition = card.composition if isinstance(card.composition, dict) else {}
    if not composition.get("image_requests"):
        return
    from .tasks import generate_images_task

    try:
        generate_images_task.delay(str(card.id))
    except Exception:
        logger.exception(
            "Celery enqueue failed for card %s — running image generation inline",
            card.id,
        )
        try:
            generate_images_task(str(card.id))
        except Exception as exc:
            logger.exception("Inline image generation failed for card %s", card.id)
            card.status = "error"
            card.error_message = str(exc)[:2000]
            card.save(update_fields=["status", "error_message", "updated_at"])


def _content_dict_from_raw(content: dict | None) -> dict:
    content = content if isinstance(content, dict) else {}
    return {
        "headline": str(content.get("headline") or "Join us"),
        "subheadline": str(content.get("subheadline") or ""),
        "cta_label": str(content.get("cta_label") or "Register Now"),
        "countdown_days": str(content.get("countdown_days") or ""),
        "countdown_label": str(content.get("countdown_label") or ""),
        "items": content.get("items") if isinstance(content.get("items"), list) else [],
        "footer_note": str(content.get("footer_note") or ""),
        "stat_line": str(content.get("stat_line") or ""),
        "body": str(content.get("body") or ""),
    }


def _fallback_content(event_context: dict, prompt: str) -> dict:
    name = str(event_context.get("name") or "Our Event")
    return {
        "headline": f"Join us at {name}",
        "subheadline": (prompt or "")[:160],
        "cta_label": "Register Now",
        "body": str(event_context.get("description") or "")[:200],
        "stat_line": str(event_context.get("dates") or ""),
        "items": [],
        "footer_note": str(event_context.get("location") or ""),
    }


def _finalize_composition(
    composition: dict,
    *,
    content: dict,
    branding: dict,
    prompt: str,
    export_size: str,
    event_context: dict | None = None,
) -> dict:
    """Inject images, apply card templates, optional networking shells, accent sync."""
    from .prompt_image import inject_image_requests

    composition = inject_image_requests(composition, prompt)
    accent = branding.get("accent") if isinstance(branding, dict) else "#7c3aed"
    if not isinstance(accent, str) or not accent.startswith("#"):
        accent = "#7c3aed"
    common = {
        "headline": str(content.get("headline") or "Join us"),
        "subheadline": str(content.get("subheadline") or ""),
        "cta_label": str(content.get("cta_label") or "Register Now"),
        "accent": accent,
        "export_size": export_size,
        "user_prompt": prompt,
    }
    composition = apply_card_template_if_needed(
        composition,
        content=content,
        branding=branding,
        export_size=export_size,
        user_prompt=prompt,
        event_context=event_context,
    )
    if should_apply_networking_shell(prompt, composition):
        if prompt_wants_solid_background(prompt):
            composition = apply_solid_template_if_needed(composition, **common)
        elif prompt_wants_gradient_background(prompt):
            composition = apply_gradient_template_if_needed(composition, **common)
    return sync_accent_from_prompt(composition, prompt, branding_accent=accent)


def _build_from_template_fallback(
    *,
    event_context: dict,
    prompt: str,
    export_size: str,
    content: dict | None = None,
    branding: dict | None = None,
) -> dict:
    """Deterministic composition when Composition AI is unavailable."""
    detected = template_id_from_prompt(prompt)
    content_dict = _content_dict_from_raw(content or _fallback_content(event_context, prompt))
    branding_dict = _normalize_branding(
        branding or {"accent": event_context.get("accent_hex") or "#7c3aed"}
    )
    template_id = detected or "custom"
    composition = build_composition_from_content(
        content=content_dict,
        branding=branding_dict,
        export_size=export_size,
        template_id=template_id,
        event_context=event_context,
        user_prompt=prompt,
    )
    composition = _finalize_composition(
        composition,
        content=content_dict,
        branding=branding_dict,
        prompt=prompt,
        export_size=export_size,
        event_context=event_context,
    )
    variant = "dark" if template_id in DARK_CARD_TEMPLATES else "light"
    return {
        "template_id": template_id,
        "variant": variant,
        "content": content_dict,
        "branding": branding_dict,
        "composition": composition,
        "status": _card_status_for_composition(composition),
        "used_composition_ai": False,
    }


def _resolve_generation(
    *,
    event,
    prompt: str,
    provider: str,
    export_size: str = "1080x1080",
    current_composition: dict | None = None,
    content_override: dict | None = None,
) -> dict:
    """Composition AI first; template builder fallback (no legacy SocialCardLayout bridge)."""
    ctx = build_event_context(event)
    comp_result = try_generate_composition(
        event_context=ctx,
        prompt=prompt,
        provider=provider,
        export_size=export_size,
        current_composition=current_composition,
    )
    detected_template = template_id_from_prompt(prompt)

    if comp_result:
        branding = _normalize_branding(comp_result.get("branding"))
        content_dict = _content_dict_from_raw(content_override or comp_result.get("content"))
        composition = _finalize_composition(
            comp_result["composition"],
            content=content_dict,
            branding=branding,
            prompt=prompt,
            export_size=export_size,
            event_context=ctx,
        )
        template_id = detected_template or comp_result.get("template_id") or "custom"
        variant = "dark" if template_id in DARK_CARD_TEMPLATES else (comp_result.get("variant") or "light")
        return {
            "template_id": template_id,
            "variant": variant,
            "content": content_dict,
            "branding": branding,
            "composition": composition,
            "status": _card_status_for_composition(composition),
            "used_composition_ai": True,
        }

    logger.warning("Composition AI unavailable — using template builder for prompt: %s", prompt[:80])
    return _build_from_template_fallback(
        event_context=ctx,
        prompt=prompt,
        export_size=export_size,
        content=content_override,
    )


def generate_from_prompt(
    *,
    event,
    prompt: str,
    provider: str | None = None,
    created_by=None,
    export_size: str = "1080x1080",
):
    from apps.social_cards.models import EventSocialCard

    chosen = resolve_provider(provider)
    result = _resolve_generation(
        event=event,
        prompt=prompt,
        provider=chosen,
        export_size=export_size,
    )

    card = EventSocialCard.objects.create(
        event=event,
        template_id=result["template_id"],
        variant=result["variant"],
        content=result["content"],
        branding=result["branding"],
        composition=result["composition"],
        status=result["status"],
        export_size=export_size,
        prompt=prompt.strip(),
        ai_provider=chosen,
        created_by=created_by,
    )
    if card.status == "generating_images":
        _enqueue_image_generation(card)

    msg = (
        "Created your card with AI-generated images — finishing up…"
        if card.status == "generating_images"
        else f"Created your card. Click any text to edit, then download."
    )
    append_chat_message(card, "user", prompt.strip())
    append_chat_message(card, "assistant", msg)
    return card


def refine_from_prompt(*, card, prompt: str, provider: str | None = None):
    chosen = resolve_provider(provider or card.ai_provider or None)
    export_size = card.export_size or "1080x1080"
    current_comp = card.composition if isinstance(card.composition, dict) else None
    prev_content = card.content if isinstance(card.content, dict) else {}

    result = _resolve_generation(
        event=card.event,
        prompt=prompt,
        provider=chosen,
        export_size=export_size,
        current_composition=current_comp,
        content_override=prev_content,
    )

    card.template_id = result["template_id"]
    card.variant = result["variant"]
    card.content = result["content"]
    card.branding = result["branding"]
    card.composition = result["composition"]
    card.status = result["status"]
    card.ai_provider = chosen
    card.error_message = ""
    card.save(
        update_fields=[
            "template_id",
            "variant",
            "content",
            "branding",
            "composition",
            "status",
            "error_message",
            "ai_provider",
            "updated_at",
        ]
    )
    if card.status == "generating_images":
        _enqueue_image_generation(card)

    append_chat_message(card, "user", prompt.strip())
    append_chat_message(
        card,
        "assistant",
        "Updated the card."
        + (" Generating images…" if card.status == "generating_images" else ""),
    )
    return card
