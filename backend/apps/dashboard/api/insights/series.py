"""
GET /api/v1/<workspace_id>/dashboard/insights/series/

Returns daily-bucketed counts for the multi-series activity chart:
  labels, leads, views, scans, downloads, taps.
"""

from collections import defaultdict
from datetime import date

from django.db.models import Count
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from ._shared import (
    InsightsFilters,
    downloads_queryset,
    each_day,
    leads_queryset,
    require_membership,
    scans_queryset,
    taps_queryset,
    views_queryset,
    ymd,
)


def _label_for_day(d: date, total_days: int) -> str:
    day = str(d.day)
    month = d.strftime("%b")
    year = d.strftime("%Y")
    if total_days <= 31:
        return f"{day} {month}"
    if total_days <= 92:
        return f"{month} {day}"
    return f"{month} {year}"


def _bucket(qs, date_field: str) -> dict[str, int]:
    out: dict[str, int] = defaultdict(int)
    # order_by() drops Meta.ordering: with .distinct() it would add the raw
    # timestamp to GROUP BY and split each day into one row per event.
    for row in (
        qs.order_by()
        .values(f"{date_field}__date")
        .annotate(n=Count("id", distinct=True))
    ):
        bucket = row[f"{date_field}__date"]
        if bucket is None:
            continue
        out[ymd(bucket)] += row["n"]
    return out


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def insights_series_view(request, workspace_id):
    denied = require_membership(request, workspace_id)
    if denied is not None:
        return denied

    filters = InsightsFilters.from_request(request, workspace_id)

    leads_by = _bucket(leads_queryset(filters), "captured_at")
    views_by = _bucket(views_queryset(filters), "viewed_at")
    scans_by = _bucket(scans_queryset(filters), "scanned_at")
    downloads_by = _bucket(downloads_queryset(filters), "downloaded_at")
    taps_by = _bucket(taps_queryset(filters), "tapped_at")

    days = list(each_day(filters.start, filters.end))
    total_days = len(days)

    return Response(
        {
            "period": {"start": str(filters.start), "end": str(filters.end)},
            "labels": [_label_for_day(d, total_days) for d in days],
            "dates": [ymd(d) for d in days],
            "leads": [leads_by.get(ymd(d), 0) for d in days],
            "views": [views_by.get(ymd(d), 0) for d in days],
            "scans": [scans_by.get(ymd(d), 0) for d in days],
            "downloads": [downloads_by.get(ymd(d), 0) for d in days],
            "taps": [taps_by.get(ymd(d), 0) for d in days],
        },
        status=status.HTTP_200_OK,
    )
