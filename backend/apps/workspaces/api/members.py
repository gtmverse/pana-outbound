# event-management/backend/apps/workspaces/api/members.py
from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.workspaces.models import WorkspaceMembership
from apps.users.serializers.user_serializers import UserUpdateSerializer
from apps.workspaces.serializers.workspace_serializers import (
    WorkspaceMembershipSerializer,
    WorkspaceMembershipAdminUpdateSerializer,
)
from apps.users.services.account_deletion import schedule_account_deletion
from apps.users.services.account_deletion import execute_account_deletion


def _get_admin_membership_or_error(request, workspace_id):
    """Return requester's active membership if they are an admin; else (None, Response)."""
    try:
        m = WorkspaceMembership.objects.get(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
        )
    except WorkspaceMembership.DoesNotExist:
        return None, Response(
            {"error": "You do not have access to this workspace."},
            status=status.HTTP_403_FORBIDDEN,
        )
    if m.role != "admin":
        return None, Response(
            {"error": "Only administrators can manage members."},
            status=status.HTTP_403_FORBIDDEN,
        )
    return m, None


def _get_target_member_or_error(workspace_id, membership_id):
    """Active, non-pending membership for this workspace."""
    try:
        return WorkspaceMembership.objects.select_related("workspace", "user").get(
            id=membership_id,
            workspace_id=workspace_id,
            is_active=True,
            invite_token__isnull=True,
        )
    except WorkspaceMembership.DoesNotExist:
        return None


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def list_workspace_members_view(request, workspace_id):
    """List all active members of a specific workspace."""
    if not WorkspaceMembership.objects.filter(
        workspace_id=workspace_id, user=request.user, is_active=True
    ).exists():
        return Response(
            {"error": "You do not have access to this workspace."},
            status=status.HTTP_403_FORBIDDEN,
        )

    members = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        is_active=True,
        invite_token__isnull=True,
    ).select_related("user").order_by("user__name")

    serializer = WorkspaceMembershipSerializer(members, many=True)
    return Response(serializer.data)


@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def remove_workspace_member_view(request, workspace_id, membership_id):
    """
    PATCH: Update a member's workspace role (admin only).
    DELETE: Remove a member from the workspace (admin only).
    """
    _, err = _get_admin_membership_or_error(request, workspace_id)
    if err:
        return err

    target_membership = _get_target_member_or_error(workspace_id, membership_id)
    if not target_membership:
        return Response(
            {"error": "Membership not found or inactive."},
            status=status.HTTP_404_NOT_FOUND,
        )

    if request.method == "PATCH":
        serializer = WorkspaceMembershipAdminUpdateSerializer(
            data=request.data,
            context={
                "request": request,
                "workspace_id": workspace_id,
            }
        )
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        data = serializer.validated_data
        workspace = target_membership.workspace

        if not target_membership.user:
            return Response(
                {"error": "Cannot update a membership without a linked user."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        target_user = target_membership.user

        user_keys = (
            "first_name",
            "last_name",
            "phone",
            "profile_picture",
        )
        user_payload = {k: data[k] for k in user_keys if k in data}

        if "role" in data:
            new_role = data["role"]
            if target_user == request.user:
                return Response(
                    {"error": "You cannot change your own role."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if target_membership.user_id == workspace.owner_id:
                return Response(
                    {"error": "The workspace owner's role cannot be changed."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if target_membership.role == "admin" and new_role != "admin":
                other_admins = WorkspaceMembership.objects.filter(
                    workspace_id=workspace_id,
                    is_active=True,
                    invite_token__isnull=True,
                    role="admin",
                ).exclude(pk=target_membership.pk)
                if not other_admins.exists():
                    return Response(
                        {
                            "error": "Cannot demote the last workspace administrator.",
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

        user_update = None
        if user_payload:
            user_update = UserUpdateSerializer(
                target_user, data=user_payload, partial=True
            )
            if not user_update.is_valid():
                return Response(user_update.errors, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            if "role" in data:
                target_membership.role = data["role"]
                target_membership.save(update_fields=["role", "updated_at"])

            if user_update:
                user_update.save()
                if "first_name" in user_payload or "last_name" in user_payload:
                    target_user.refresh_from_db()
                    fn = (target_user.metadata or {}).get("first_name", "") or ""
                    ln = (target_user.metadata or {}).get("last_name", "") or ""
                    combined = f"{fn} {ln}".strip()
                    if combined:
                        target_user.name = combined
                        target_user.save(update_fields=["name"])

        target_membership.refresh_from_db()

        if "role" in data and target_user:
            try:
                from apps.notifications.emitters import emit_notification_event
                emit_notification_event(
                    workspace_id=target_membership.workspace_id,
                    event_type='admin.role_changed',
                    payload={
                        'user_id': str(target_user.id),
                        'new_role': data['role'],
                        'actor_id': str(request.user.id),
                    },
                )
            except Exception:
                pass

        return Response(
            WorkspaceMembershipSerializer(target_membership).data,
            status=status.HTTP_200_OK,
        )

    # DELETE
    if target_membership.user == request.user:
        return Response(
            {"error": "You cannot remove yourself from the workspace."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if target_membership.user == target_membership.workspace.owner:
        return Response(
            {"error": "The workspace owner cannot be removed."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        from apps.users.models import BusinessCard

        BusinessCard.objects.filter(
            user=target_membership.user,
            workspace_id=workspace_id,
        ).delete()

        from apps.leads.models import Lead

        Lead.objects.filter(
            assigned_to=target_membership.user,
            event__workspace_id=workspace_id,
        ).update(assigned_to=None)

        user = target_membership.user

        target_membership.delete()

        remaining_memberships = WorkspaceMembership.objects.filter(
            user=user,
            is_active=True,
            invite_token__isnull=True,
        )

        if remaining_memberships.exists():
            next_workspace = remaining_memberships.select_related("workspace").first().workspace

            return Response(
                {
                    "message": "Member removed successfully.",
                    "user_deleted": False,
                    "next_workspace_id": str(next_workspace.id),
                },
                status=status.HTTP_200_OK,
            )

        execute_account_deletion(
            user.id,
            force=True,
        )

        return Response(
            {
                "message": "Member removed successfully.",
                "user_deleted": True,
                "next_workspace_id": None,
            },
            status=status.HTTP_200_OK,
        )
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def leave_workspace_view(request, workspace_id):
    """Allow a non-owner member to leave a workspace voluntarily."""
    try:
        membership = WorkspaceMembership.objects.select_related("workspace").get(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
            invite_token__isnull=True,
        )
    except WorkspaceMembership.DoesNotExist:
        return Response(
            {"error": "You are not an active member of this workspace."},
            status=status.HTTP_404_NOT_FOUND,
        )

    workspace = membership.workspace
    if workspace.owner_id == request.user.id:
        return Response(
            {
                "error": "Workspace owners cannot leave. Transfer ownership first.",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        from apps.users.models import BusinessCard

        BusinessCard.objects.filter(
            user=request.user,
            workspace_id=workspace_id,
        ).delete()

        from apps.leads.models import Lead

        Lead.objects.filter(
            assigned_to=request.user,
            event__workspace_id=workspace_id,
        ).update(assigned_to=None)

        membership.delete()

        remaining = (
            WorkspaceMembership.objects.filter(
                user=request.user,
                is_active=True,
                invite_token__isnull=True,
            )
            .select_related("workspace")
            .order_by("-joined_at", "-created_at")
        )
        next_workspace_id = None
        if remaining.exists():
            next_workspace_id = str(remaining.first().workspace_id)

        return Response(
            {
                "message": "Left workspace successfully.",
                "next_workspace_id": next_workspace_id,
            },
            status=status.HTTP_200_OK,
        )
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
