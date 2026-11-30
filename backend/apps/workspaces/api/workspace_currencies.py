from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.models import Workspace, WorkspaceCurrency, WorkspaceMembership
from apps.workspaces.serializers.workspace_currency_serializers import (
    WorkspaceCurrencyCreateSerializer,
    WorkspaceCurrencySerializer,
    WorkspaceCurrencyUpdateSerializer,
)


def _get_membership(request, workspace_id):
    return WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).first()


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def workspace_currencies_list_view(request, workspace_id):
    membership = _get_membership(request, workspace_id)
    if not membership:
        return Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return Response({"error": "Workspace not found"}, status=status.HTTP_404_NOT_FOUND)

    if request.method == "GET":
        qs = WorkspaceCurrency.objects.filter(workspace=workspace).order_by("code")
        return Response(WorkspaceCurrencySerializer(qs, many=True).data)

    # POST
    if membership.role != "admin":
        return Response(
            {"error": "Only workspace admins can add currencies"},
            status=status.HTTP_403_FORBIDDEN,
        )

    ser = WorkspaceCurrencyCreateSerializer(data=request.data)
    if not ser.is_valid():
        return Response(ser.errors, status=status.HTTP_400_BAD_REQUEST)

    code = ser.validated_data["code"]
    if WorkspaceCurrency.objects.filter(workspace=workspace, code=code).exists():
        return Response(
            {"code": ["This currency is already added."]},
            status=status.HTTP_400_BAD_REQUEST,
        )

    obj = WorkspaceCurrency.objects.create(
        workspace=workspace,
        code=code,
        symbol=ser.validated_data["symbol"].strip(),
        name=ser.validated_data["name"].strip(),
        decimal_places=ser.validated_data.get("decimal_places"),
        format=ser.validated_data.get("format") or WorkspaceCurrency.Format.AUTO,
        is_base=False,
    )
    return Response(WorkspaceCurrencySerializer(obj).data, status=status.HTTP_201_CREATED)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def workspace_currency_detail_view(request, workspace_id, currency_id):
    membership = _get_membership(request, workspace_id)
    if not membership:
        return Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return Response({"error": "Workspace not found"}, status=status.HTTP_404_NOT_FOUND)

    try:
        cur = WorkspaceCurrency.objects.get(id=currency_id, workspace=workspace)
    except WorkspaceCurrency.DoesNotExist:
        return Response({"error": "Currency not found"}, status=status.HTTP_404_NOT_FOUND)

    if membership.role != "admin":
        return Response(
            {"error": "Only workspace admins can change currencies"},
            status=status.HTTP_403_FORBIDDEN,
        )

    if request.method == "DELETE":
        if cur.is_base:
            return Response(
                {"error": "Set another currency as base before deleting this one."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        cur.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    ser = WorkspaceCurrencyUpdateSerializer(cur, data=request.data, partial=True)
    if ser.is_valid():
        ser.save()
        return Response(WorkspaceCurrencySerializer(cur).data)
    return Response(ser.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def workspace_currency_set_base_view(request, workspace_id, currency_id):
    membership = _get_membership(request, workspace_id)
    if not membership or membership.role != "admin":
        return Response(
            {"error": "Only workspace admins can set the base currency"},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return Response({"error": "Workspace not found"}, status=status.HTTP_404_NOT_FOUND)

    try:
        cur = WorkspaceCurrency.objects.get(id=currency_id, workspace=workspace)
    except WorkspaceCurrency.DoesNotExist:
        return Response({"error": "Currency not found"}, status=status.HTTP_404_NOT_FOUND)

    with transaction.atomic():
        WorkspaceCurrency.objects.filter(workspace=workspace).update(is_base=False)
        cur.is_base = True
        cur.save(update_fields=["is_base", "updated_at"])
        workspace.currency = cur.code
        workspace.save(update_fields=["currency", "updated_at"])

    return Response(WorkspaceCurrencySerializer(cur).data)
