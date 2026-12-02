"""
GET /api/v1/<workspace_id>/dashboard/insights/members/

Returns per-member activity rows for the members usage table:
  user_id, name, email, avatar_url, role, team_name, last_seen, engaged,
  leads_count.
"""

from django.db.models import Count
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.models import WorkspaceMembership

from ._shared import (
    InsightsFilters,
    avatar_url,
    leads_queryset,
    require_membership,
)


def _count_by_user(qs, user_field: str) -> dict:
    return {
        row[user_field]: row["c"]
        for row in qs.values(user_field).annotate(c=Count("id"))
    }


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def insights_members_view(request, workspace_id):
    denied = require_membership(request, workspace_id)
    if denied is not None:
        return denied

    filters = InsightsFilters.from_request(request, workspace_id)

    leads_by = _count_by_user(
        leads_queryset(filters).exclude(captured_by__isnull=True),
        "captured_by",
    )

    memberships = WorkspaceMembership.objects.filter(
        workspace_id=filters.workspace_id,
        is_active=True,
    ).select_related("user").prefetch_related("user__team_memberships__team")
    if filters.team_id != "all":
        memberships = memberships.filter(
            user__team_memberships__team_id=filters.team_id
        )
    if filters.member_id != "all":
        memberships = memberships.filter(user_id=filters.member_id)

    rows = []
    for m in memberships:
        u = m.user
        if not u:
            continue
        name = (u.name or "").strip() or (u.email or "").split("@")[0]
        leads_count = int(leads_by.get(u.id, 0) or 0)

        tm = list(u.team_memberships.all())
        team_name = tm[0].team.name if tm and tm[0].team_id else None

        engaged = bool(leads_count)

        rows.append(
            {
                "user_id": str(u.id),
                "name": name,
                "email": u.email or "",
                "avatar_url": avatar_url(u),
                "role": m.role,
                "team_name": team_name,
                "last_seen": u.last_login.isoformat() if u.last_login else None,
                "engaged": engaged,
                "leads_count": leads_count,
                "total_count": leads_count,
            }
        )

    rows.sort(key=lambda r: (-r["total_count"], r["name"].lower()))

    return Response(
        {
            "period": {"start": str(filters.start), "end": str(filters.end)},
            "results": rows,
            "total": len(rows),
        },
        status=status.HTTP_200_OK,
    )
