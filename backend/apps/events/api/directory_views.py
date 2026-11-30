from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.services.directory_recommend import (
    recommend_directory_for_workspace,
)
from apps.events.models.discovered_event import SavedDirectoryEntry
from apps.platform.models.event_directory import EventDirectoryEntry, EventDirectoryStatus
from apps.platform.services.directory_mapping import map_directory_entry_to_event_data
from apps.workspaces.models import WorkspaceMembership
from apps.workspaces.services.icp_profiles import get_workspace_profile
from common.permissions_service import require_permission


def resolve_icp_profile_param(workspace_id, raw):
    """(profile, error_response) for an optional ``icp_profile`` id."""
    raw = str(raw or "").strip()
    if not raw:
        return None, None
    profile = get_workspace_profile(workspace_id, raw)
    if profile is None:
        return None, Response(
            {"icp_profile": "ICP not found in this workspace."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return profile, None


def _require_workspace_event_read(request, workspace_id) -> Response | None:
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).first()
    if not membership:
        return Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )
    require_permission(request.user, workspace_id, "event", "read")
    return None


def _saved_directory_ids(user, workspace_id) -> set[str]:
    return {
        str(x)
        for x in SavedDirectoryEntry.objects.filter(
            user=user,
            workspace_id=workspace_id,
        ).values_list("directory_entry_id", flat=True)
    }


class EventDirectorySuggestView(APIView):
    """Search published curated events for create-form autocomplete / Discover."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        denied = _require_workspace_event_read(request, workspace_id)
        if denied:
            return denied

        q = (request.query_params.get("q") or "").strip()
        try:
            limit = min(int(request.query_params.get("limit", 10)), 100)
        except (TypeError, ValueError):
            limit = 10

        # With a query: text search ranked lightly by ICP.
        # Without a query: ICP recommendations (same as /recommend/).
        results = recommend_directory_for_workspace(
            workspace_id,
            limit=limit,
            q=q or None,
            max_limit=100,
            saved_entry_ids=_saved_directory_ids(request.user, workspace_id),
        )
        from django.conf import settings as django_settings

        return Response({
            "results": results,
            "count": len(results),
            "strong_count": sum(1 for row in results if row.get("strong")),
            "discovery_min_results": int(getattr(django_settings, "DISCOVERY_MIN_RESULTS", 8) or 8),
        })


class EventDirectoryRecommendView(APIView):
    """ICP-ranked curated events for Discover default feed."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        denied = _require_workspace_event_read(request, workspace_id)
        if denied:
            return denied

        try:
            limit = min(int(request.query_params.get("limit", 500)), 2000)
        except (TypeError, ValueError):
            limit = 500

        q = (request.query_params.get("q") or "").strip() or None
        icp_profile, err = resolve_icp_profile_param(
            workspace_id, request.query_params.get("icp_profile")
        )
        if err:
            return err
        results = recommend_directory_for_workspace(
            workspace_id,
            limit=limit,
            q=q,
            max_limit=2000,
            saved_entry_ids=_saved_directory_ids(request.user, workspace_id),
            icp_profile=icp_profile,
        )
        from django.conf import settings as django_settings

        return Response({
            "results": results,
            "count": len(results),
            "strong_count": sum(1 for row in results if row.get("strong")),
            "discovery_min_results": int(getattr(django_settings, "DISCOVERY_MIN_RESULTS", 8) or 8),
        })


class EventDirectoryEntrySaveView(APIView):
    """POST/DELETE watchlist save for a curated directory entry."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, entry_id):
        denied = _require_workspace_event_read(request, workspace_id)
        if denied:
            return denied
        entry = get_object_or_404(EventDirectoryEntry, id=entry_id)
        SavedDirectoryEntry.objects.get_or_create(
            workspace_id=workspace_id,
            user=request.user,
            directory_entry=entry,
        )
        return Response({"saved": True})

    def delete(self, request, workspace_id, entry_id):
        denied = _require_workspace_event_read(request, workspace_id)
        if denied:
            return denied
        entry = get_object_or_404(EventDirectoryEntry, id=entry_id)
        SavedDirectoryEntry.objects.filter(
            user=request.user,
            workspace_id=workspace_id,
            directory_entry=entry,
        ).delete()
        return Response({"saved": False})


class EventDirectoryPrefillView(APIView):
    """Map a directory entry to workspace Event create-form fields."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, entry_id):
        denied = _require_workspace_event_read(request, workspace_id)
        if denied:
            return denied

        entry = get_object_or_404(EventDirectoryEntry, id=entry_id)
        if entry.status != EventDirectoryStatus.PUBLISHED:
            from apps.events.services.discovery_jobs import workspace_includes_agent_result

            if not workspace_includes_agent_result(workspace_id, entry.id):
                return Response({"error": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        prefill = map_directory_entry_to_event_data(entry, request.user.email or "")
        return Response(
            {
                "prefill": prefill,
                "entry": {
                    "id": str(entry.id),
                    "name": entry.name,
                    "slug": entry.slug,
                    "location": entry.location,
                    "industry": entry.industry,
                    "start_date": entry.start_date.isoformat() if entry.start_date else None,
                    "end_date": entry.end_date.isoformat() if entry.end_date else None,
                },
            }
        )
