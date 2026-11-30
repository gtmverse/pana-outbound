"""ICP dropdown values: list / search, get-or-create, and delete workspace values."""

from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.api.icp_profiles import _access
from apps.workspaces.models.icp_option import ICPOptionType, WorkspaceICPOption
from apps.workspaces.services.icp_options import (
    CREATABLE_TYPES,
    DEFAULT_LIMIT,
    InvalidOptionValue,
    get_or_create_option,
    search_options,
    visible_options,
)


class WorkspaceICPOptionSerializer(serializers.ModelSerializer):
    is_system = serializers.BooleanField(read_only=True)

    class Meta:
        model = WorkspaceICPOption
        fields = ("id", "type", "value", "metadata", "sort_order", "is_system", "created_at")
        read_only_fields = fields


def _limit(request) -> int:
    try:
        return int(request.query_params.get("limit") or DEFAULT_LIMIT)
    except (TypeError, ValueError):
        return DEFAULT_LIMIT


def _bad_type(option_type) -> Response:
    return Response(
        {"type": f"Unknown dropdown type “{option_type}”.", "allowed": ICPOptionType.values},
        status=status.HTTP_400_BAD_REQUEST,
    )


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def icp_options_view(request, workspace_id):
    """
    GET  ?type=industry&q=man&limit=50  → options for one dropdown (search optional)
    GET  ?types=industry,location        → {type: [options]} for several (all when omitted)
    POST {"type": "industry", "value": "Fintech"}
         → 201 with the new option, or 200 with the existing one it matched.
    """
    _, err = _access(request, workspace_id, write=request.method != "GET")
    if err:
        return err

    if request.method == "GET":
        option_type = request.query_params.get("type")
        if option_type:
            if option_type not in ICPOptionType.values:
                return _bad_type(option_type)
            options = search_options(
                workspace_id, option_type, request.query_params.get("q", ""), _limit(request)
            )
            return Response(WorkspaceICPOptionSerializer(options, many=True).data)

        raw = request.query_params.get("types")
        types = [t.strip() for t in raw.split(",") if t.strip()] if raw else ICPOptionType.values
        for t in types:
            if t not in ICPOptionType.values:
                return _bad_type(t)
        limit = _limit(request)
        return Response(
            {
                t: WorkspaceICPOptionSerializer(
                    search_options(workspace_id, t, "", limit), many=True
                ).data
                for t in types
            }
        )

    option_type = str(request.data.get("type") or "")
    if option_type not in ICPOptionType.values:
        return _bad_type(option_type)
    if option_type not in CREATABLE_TYPES:
        return Response(
            {"type": "New values can't be added to this list."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    try:
        option, created = get_or_create_option(
            workspace_id, option_type, request.data.get("value"), user=request.user
        )
    except InvalidOptionValue as exc:
        return Response({"value": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    data = {**WorkspaceICPOptionSerializer(option).data, "created": created}
    return Response(data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def icp_option_detail_view(request, workspace_id, option_id):
    """Remove a workspace value from its dropdown. Saved ICPs keep their values."""
    _, err = _access(request, workspace_id, write=True)
    if err:
        return err
    option = visible_options(workspace_id).filter(id=option_id).first()
    if option is None:
        return Response({"error": "Option not found"}, status=status.HTTP_404_NOT_FOUND)
    if option.is_system:
        return Response(
            {"error": "Default options can't be deleted."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    option.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)
