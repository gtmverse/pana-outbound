"""Platform event-directory ↔ Webflow CMS integration helpers."""

from __future__ import annotations

from django.utils import timezone

from apps.platform.models.event_directory import EventDirectorySheetIntegration


def get_or_create_integration() -> EventDirectorySheetIntegration:
    integration = EventDirectorySheetIntegration.objects.order_by("-updated_at").first()
    if integration:
        return integration
    return EventDirectorySheetIntegration.objects.create()


def sync_platform_to_webflow(
    *,
    user,
    integration: EventDirectorySheetIntegration | None = None,
    entry_ids: list[str] | None = None,
) -> dict:
    from apps.platform.services.webflow_cms_sync import sync_directory_entries_to_webflow

    integration = integration or get_or_create_integration()
    try:
        result = sync_directory_entries_to_webflow(integration, entry_ids=entry_ids)
        if result.get("skipped"):
            raise ValueError(
                result.get("reason")
                or "Webflow sync was skipped. Check token and collection ID."
            )
        created = int(result.get("created") or 0)
        updated = int(result.get("updated") or 0)
        errors = result.get("errors") or []
        if result.get("row_count", 0) > 0 and created == 0 and updated == 0 and errors:
            first = (
                errors[0].get("error")
                if isinstance(errors[0], dict)
                else str(errors[0])
            )
            raise ValueError(
                f"Webflow push failed for all {result.get('row_count')} events. "
                f"First error: {first}"
            )
        integration.last_synced_at = timezone.now()
        integration.last_error = ""
        integration.save(
            update_fields=[
                "last_synced_at",
                "last_error",
                "last_webflow_sync_stats",
                "updated_at",
            ]
        )
        return result
    except Exception as exc:
        integration.last_error = str(exc)
        stats = dict(integration.last_webflow_sync_stats or {})
        stats["phase"] = "failed"
        integration.last_webflow_sync_stats = stats
        integration.save(
            update_fields=["last_error", "last_webflow_sync_stats", "updated_at"]
        )
        raise


def integration_status(
    integration: EventDirectorySheetIntegration | None = None,
) -> dict:
    from apps.platform.services.webflow_cms_sync import webflow_config

    integration = integration or get_or_create_integration()
    wf_token, wf_collection_id, wf_locale_id = webflow_config(integration)
    wf_stats = integration.last_webflow_sync_stats or {}
    return {
        "last_synced_at": (
            integration.last_synced_at.isoformat() if integration.last_synced_at else None
        ),
        "last_error": integration.last_error or "",
        "webflow": {
            "connected": bool(wf_token),
            "has_site_token": bool(integration.get_webflow_token()),
            "collection_id": wf_collection_id,
            "locale_id": wf_locale_id,
            "related_collections": integration.webflow_related_collections or {},
            "last_sync_stats": wf_stats,
        },
    }
