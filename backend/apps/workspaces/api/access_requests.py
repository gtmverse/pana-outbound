"""
Domain access requests for a workspace (admin-only list / approve / decline).
"""

from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.models import Workspace, WorkspaceAccessRequest, WorkspaceMembership
from apps.workspaces.services.access_request_actions import (
    ACCESS_REQUEST_INVITE_ROLES,
    approve_workspace_access_request,
    decline_workspace_access_request,
)


def _admin_membership_or_error(request, workspace_id):
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).first()
    if not membership:
        return None, Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )
    if membership.role != "admin":
        return None, Response(
            {"error": "Only workspace admins can manage access requests."},
            status=status.HTTP_403_FORBIDDEN,
        )
    return membership, None


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def list_workspace_access_requests_view(request, workspace_id):
    _, err = _admin_membership_or_error(request, workspace_id)
    if err:
        return err

    if not Workspace.objects.filter(id=workspace_id).exists():
        return Response({"error": "Workspace not found"}, status=status.HTTP_404_NOT_FOUND)

    now = timezone.now()
    qs = (
        WorkspaceAccessRequest.objects.filter(
            workspace_id=workspace_id,
            status=WorkspaceAccessRequest.STATUS_PENDING,
        )
        .filter(expires_at__gte=now)
        .order_by("-created_at")
    )

    data = [
        {
            "id": str(r.id),
            "requester_email": r.requester_email,
            "requester_name": r.requester_name,
            "created_at": r.created_at.isoformat(),
            "expires_at": r.expires_at.isoformat(),
        }
        for r in qs
    ]
    return Response({"results": data, "count": len(data)})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def workspace_access_requests_count_view(request, workspace_id):
    """Pending, non-expired access requests — for sidebar badges."""
    _, err = _admin_membership_or_error(request, workspace_id)
    if err:
        return err

    now = timezone.now()
    n = WorkspaceAccessRequest.objects.filter(
        workspace_id=workspace_id,
        status=WorkspaceAccessRequest.STATUS_PENDING,
        expires_at__gte=now,
    ).count()
    return Response({"count": n})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def approve_workspace_access_request_view(request, workspace_id, request_id):
    _, err = _admin_membership_or_error(request, workspace_id)
    if err:
        return err

    role = (request.data.get("role") or "viewer").strip().lower()
    if role not in ACCESS_REQUEST_INVITE_ROLES:
        return Response(
            {"error": f"Invalid role. Allowed: {', '.join(sorted(ACCESS_REQUEST_INVITE_ROLES))}"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    req_obj = WorkspaceAccessRequest.objects.filter(
        id=request_id,
        workspace_id=workspace_id,
    ).first()
    if not req_obj:
        return Response({"error": "Request not found"}, status=status.HTTP_404_NOT_FOUND)

    result = approve_workspace_access_request(
        req_obj,
        invited_by_user=request.user,
        role=role,
    )
    if not result.get("ok"):
        code = result.get("code", "error")
        st = status.HTTP_400_BAD_REQUEST
        if code == "expired":
            st = status.HTTP_410_GONE
        elif code in ("invite_email_failed", "no_email"):
            st = status.HTTP_502_BAD_GATEWAY
        return Response(
            {"error": result.get("error"), "code": code, "detail": result.get("detail")},
            status=st,
        )

    return Response(
        {
            "message": f"Invitation sent to {req_obj.requester_email}.",
            "code": "APPROVED",
        }
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def decline_workspace_access_request_view(request, workspace_id, request_id):
    _, err = _admin_membership_or_error(request, workspace_id)
    if err:
        return err

    req_obj = WorkspaceAccessRequest.objects.filter(
        id=request_id,
        workspace_id=workspace_id,
    ).first()
    if not req_obj:
        return Response({"error": "Request not found"}, status=status.HTTP_404_NOT_FOUND)

    result = decline_workspace_access_request(req_obj)
    if not result.get("ok"):
        code = result.get("code", "error")
        st = status.HTTP_410_GONE if code == "expired" else status.HTTP_400_BAD_REQUEST
        return Response({"error": result.get("error"), "code": code}, status=st)

    return Response({"message": "Request declined. The requester has been notified.", "code": "DECLINED"})
