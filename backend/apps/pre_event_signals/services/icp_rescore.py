"""Rescore pre-event signals and prospect suggestions when an event's ICP changes."""

from __future__ import annotations

import logging

from django.db import transaction
from django.db.models import Exists, OuterRef, Q

logger = logging.getLogger(__name__)


def _events_with_prospects(qs):
    from apps.pre_event_signals.models import ProspectSuggestion, SocialSignal

    return qs.filter(
        Q(Exists(SocialSignal.objects.filter(event=OuterRef("pk"))))
        | Q(Exists(ProspectSuggestion.objects.filter(event=OuterRef("pk"))))
    ).exclude(status="completed")


def event_ids_using_profile(profile) -> list[str]:
    """Events scored with this ICP profile: picked explicitly, or as the workspace default."""
    from apps.events.models import Event

    match = Q(icp_profile=profile)
    if profile.is_default:
        match |= Q(icp_profile__isnull=True)
    qs = Event.objects.filter(match, workspace_id=profile.workspace_id)
    return [str(pk) for pk in _events_with_prospects(qs).values_list("pk", flat=True)]


def event_ids_using_workspace_default(workspace_id) -> list[str]:
    """Events with no ICP profile of their own, which follow the workspace default."""
    from apps.events.models import Event

    qs = Event.objects.filter(workspace_id=workspace_id, icp_profile__isnull=True)
    return [str(pk) for pk in _events_with_prospects(qs).values_list("pk", flat=True)]


def event_ids_in_workspace(workspace_id) -> list[str]:
    from apps.events.models import Event

    qs = Event.objects.filter(workspace_id=workspace_id)
    return [str(pk) for pk in _events_with_prospects(qs).values_list("pk", flat=True)]


def queue_icp_rescore(event_ids) -> None:
    """Rescore these events after the current transaction commits."""
    ids = sorted({str(i) for i in event_ids or [] if i})
    if not ids:
        return
    from apps.pre_event_signals.tasks import rescore_events_for_icp_change

    def _send():
        try:
            rescore_events_for_icp_change.delay(ids)
        except Exception:
            logger.exception("Could not queue ICP rescore for events %s", ids)

    transaction.on_commit(_send)


def rescore_event(event) -> dict:
    from apps.pre_event_signals.services.prospect_suggestions import rescore_event_suggestions
    from apps.pre_event_signals.services.signal_processor import rescore_event_signals

    return {
        "event_id": str(event.pk),
        "signals": rescore_event_signals(event),
        "suggestions": rescore_event_suggestions(event),
    }
