"""
GET /api/v1/<workspace_id>/dashboard/insights/breakdowns/

Returns the data for the three breakdown donuts plus engagement:
  - lead_source
  - lead_status
  - view_source
  - engagement (engaged vs unengaged workspace members)
"""

from django.db.models import Count, F
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.models import WorkspaceMembership

from ._shared import (
    InsightsFilters,
    crm_imported_leads_queryset,
    downloads_queryset,
    leads_queryset,
    require_membership,
    scans_queryset,
    taps_queryset,
    views_queryset,
)


SOURCE_LABELS = {
    "qr": "QR Scan",
    "ocr": "Badge",
    "manual": "Manual Entry",
    "crm": "CRM Sync",
    "hubspot": "HubSpot",
    "pipedrive": "Pipedrive",
    "salesforce": "Salesforce",
    "attio": "Attio",
    "demo_booking": "Demo Booking",
    "csv": "CSV Import",
    "business_card": "Business Card",
    "pre_event_signal": "Pre-Event Signal",
    "nearby_icp": "Nearby ICP",
}

STATUS_LABELS = {
    "qualified": "Qualified",
    "new": "New",
    "contacted": "Contacted",
    "won": "Won",
    "lost": "Lost",
    "disqualified": "Disqualified",
    "nurturing": "Nurturing",
}

VIEW_SOURCE_LABELS = {
    "share_link": "Share link",
    "qr_code": "QR code",
    "accessory": "Accessory",
    "direct": "Direct",
    "unknown": "Unknown",
}


def _humanize(key: str) -> str:
    return key.replace("_", " ").strip().title() if key else "Other"


def _bucketize(rows, labels: dict[str, str]) -> list[dict]:
    # Sum per key: with .distinct() + Meta.ordering a GROUP BY can return
    # several rows for one key (one per timestamp).
    counts: dict[str, int] = {}
    for row in rows.order_by() if hasattr(rows, "order_by") else rows:
        raw = row["key"] or "unknown"
        counts[raw] = counts.get(raw, 0) + int(row["c"] or 0)
    out = [
        {"key": raw, "label": labels.get(raw) or _humanize(raw), "count": n}
        for raw, n in counts.items()
    ]
    return sorted(out, key=lambda r: (-r["count"], r["label"].lower()))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def insights_breakdowns_view(request, workspace_id):
    denied = require_membership(request, workspace_id)
    if denied is not None:
        return denied

    filters = InsightsFilters.from_request(request, workspace_id)
    leads_qs = leads_queryset(filters)
    crm_qs = crm_imported_leads_queryset(filters)

    lead_source = _bucketize(
        leads_qs.annotate(key=F("source")).values("key").annotate(c=Count("id")),
        SOURCE_LABELS,
    )
    lead_status = _bucketize(
        leads_qs.annotate(key=F("status")).values("key").annotate(c=Count("id")),
        STATUS_LABELS,
    )
    crm_by_source = _bucketize(
        crm_qs.annotate(key=F("source")).values("key").annotate(c=Count("id")),
        SOURCE_LABELS,
    )

    views_qs = views_queryset(filters)
    view_source = _bucketize(
        views_qs.annotate(key=F("source")).values("key").annotate(c=Count("id")),
        VIEW_SOURCE_LABELS,
    )

    # Engagement: every active workspace member counts; "engaged" = ≥1 lead,
    # view, scan, download, or tap in the window.
    total_members = WorkspaceMembership.objects.filter(
        workspace_id=filters.workspace_id, is_active=True
    )
    if filters.team_id != "all":
        total_members = total_members.filter(
            user__team_memberships__team_id=filters.team_id
        )
    if filters.member_id != "all":
        total_members = total_members.filter(user_id=filters.member_id)
    total_member_ids = set(total_members.values_list("user_id", flat=True).distinct())

    engaged_ids: set = set()
    engaged_ids.update(
        leads_qs.exclude(captured_by__isnull=True)
        .values_list("captured_by_id", flat=True)
        .distinct()
    )
    engaged_ids.update(
        views_qs.values_list("business_card__user_id", flat=True).distinct()
    )
    engaged_ids.update(
        scans_queryset(filters)
        .values_list("business_card__user_id", flat=True)
        .distinct()
    )
    engaged_ids.update(
        taps_queryset(filters)
        .values_list("business_card__user_id", flat=True)
        .distinct()
    )
    engaged_ids.update(
        downloads_queryset(filters)
        .values_list("business_card__user_id", flat=True)
        .distinct()
    )
    engaged_ids.discard(None)
    engaged_ids &= total_member_ids

    engaged = len(engaged_ids)
    total = len(total_member_ids)
    unengaged = max(0, total - engaged)

    return Response(
        {
            "period": {"start": str(filters.start), "end": str(filters.end)},
            "lead_source": lead_source,
            "lead_status": lead_status,
            "crm_by_source": crm_by_source,
            "view_source": view_source,
            "engagement": {
                "engaged": engaged,
                "unengaged": unengaged,
                "total": total,
            },
        },
        status=status.HTTP_200_OK,
    )
