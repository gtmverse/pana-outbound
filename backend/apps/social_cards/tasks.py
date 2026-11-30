"""Celery tasks for social card image generation."""

from __future__ import annotations

import logging

from celery import shared_task

logger = logging.getLogger(__name__)


@shared_task(
    name="social_cards.generate_images",
    bind=True,
    max_retries=2,
    default_retry_delay=30,
    time_limit=600,
    soft_time_limit=540,
)
def generate_images_task(self, card_id: str):
    from apps.social_cards.models import EventSocialCard
    from apps.social_cards.services.social_card_image_service import social_card_image_service

    try:
        card = EventSocialCard.objects.select_related("event").get(id=card_id)
    except EventSocialCard.DoesNotExist:
        logger.error("Social card %s not found for image generation", card_id)
        return

    composition = card.composition if isinstance(card.composition, dict) else {}
    pending = list(composition.get("image_requests") or [])
    if not pending:
        card.status = "ready"
        card.error_message = ""
        card.save(update_fields=["status", "error_message", "updated_at"])
        return

    workspace_id = str(card.event.workspace_id)
    canvas_size = "1080x1080"
    if isinstance(composition.get("canvas"), dict):
        canvas_size = composition["canvas"].get("size") or canvas_size

    assets = dict(composition.get("assets") or {})
    errors: list[str] = []

    for req in pending:
        if not isinstance(req, dict):
            continue
        asset_id = str(req.get("id") or "").strip()
        prompt = str(req.get("prompt") or "").strip()
        if not asset_id or not prompt:
            continue
        size = str(req.get("size") or canvas_size)
        try:
            url = social_card_image_service.generate_and_upload(
                prompt=prompt,
                card_id=str(card.id),
                workspace_id=workspace_id,
                asset_id=asset_id,
                size=size,
            )
            assets[asset_id] = {
                "url": url,
                "source": "generated",
                "prompt": prompt,
                "provider": "openai",
            }
            logger.info("Generated social card asset %s for card %s", asset_id, card_id)
        except Exception as exc:
            logger.exception("Failed asset %s for card %s", asset_id, card_id)
            errors.append(f"{asset_id}: {exc}")

    composition["assets"] = assets
    composition["image_requests"] = []

    if errors and not assets:
        card.status = "error"
        card.error_message = "; ".join(errors)[:2000]
    elif errors:
        card.status = "ready"
        card.error_message = f"Some images failed: {'; '.join(errors)}"[:2000]
    else:
        card.status = "ready"
        card.error_message = ""

    card.composition = composition
    card.save(update_fields=["composition", "status", "error_message", "updated_at"])
