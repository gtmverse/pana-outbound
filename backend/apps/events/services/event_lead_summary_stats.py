"""Per-event lead KPI cards: hot leads, demos, conversion, average score.

Computed over every lead associated with the event — not the paginated table page.
"""

from __future__ import annotations

from django.db.models import Avg, Count, Exists, IntegerField, OuterRef, Q, Value
from django.db.models.functions import Coalesce

from apps.leads.models import DemoBooking
from apps.leads.services.lead_event_scope import leads_associated_with_event_q
from apps.leads.services.lead_list_queryset import workspace_leads_queryset

HOT_LEAD_SCORE_MIN = 70
CONVERTED_STATUSES = ("qualified", "converted")
DEMO_SOURCE_SLUGS = ("demo_booking", "demo_booked")


def _event_leads_queryset(workspace_id, event_id):
    return workspace_leads_queryset(workspace_id).filter(
        leads_associated_with_event_q(workspace_id, event_id)
    )


def _demo_booked_q(event_id) -> Q:
    has_event_demo = Exists(
        DemoBooking.objects.filter(
            lead_id=OuterRef("pk"),
            workspace_event_id=event_id,
        )
    )
    return (
        Q(source__in=DEMO_SOURCE_SLUGS)
        | ~Q(demo_booking_id="")
        | has_event_demo
    )


def compute_event_lead_summary_stats(workspace_id, event_id) -> dict:
    """
    Aggregate lead KPIs for an event's full associated lead set.

    Keys: lead_count, hot_leads, demo_bookings, converted_count,
    conversion_pct, avg_score
    """
    qs = _event_leads_queryset(workspace_id, event_id)
    converted_q = Q(status__in=CONVERTED_STATUSES)

    agg = qs.aggregate(
        lead_count=Count("id"),
        # Matches the list's "hot" filter: marked Hot as Lead Type, or scores high.
        hot_leads=Count(
            "id",
            filter=Q(event_interest_level="hot")
            | Q(lead_score__gte=HOT_LEAD_SCORE_MIN),
        ),
        demo_bookings=Count("id", filter=_demo_booked_q(event_id)),
        converted_count=Count("id", filter=converted_q),
        avg_score=Avg(
            Coalesce("lead_score", Value(0), output_field=IntegerField())
        ),
    )

    lead_count = agg["lead_count"] or 0
    converted_count = agg["converted_count"] or 0
    avg = agg["avg_score"]
    avg_score = int(round(avg)) if avg is not None else 0
    conversion_pct = (
        round((converted_count / lead_count) * 100) if lead_count else 0
    )

    return {
        "lead_count": lead_count,
        "hot_leads": agg["hot_leads"] or 0,
        "demo_bookings": agg["demo_bookings"] or 0,
        "converted_count": converted_count,
        "conversion_pct": conversion_pct,
        "avg_score": avg_score,
    }
