from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.models.workspace_public_host import (
    PublicHostStatus,
    WorkspacePublicHost,
)
from apps.workspaces.serializers.public_host_serializers import (
    WorkspacePublicHostCreateSerializer,
    WorkspacePublicHostSerializer,
)
from apps.workspaces.services.public_host import (
    dns_instructions_for_host,
    get_share_platform_domain,
    mark_host_active,
    regenerate_verification_token,
)
from apps.workspaces.services.vercel_domains import sync_vercel_domain


def _require_admin_membership(user, workspace_id):
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=user,
        is_active=True,
    ).first()
    if not membership:
        return None, Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )
    if membership.role != "admin":
        return None, Response(
            {"error": "Only workspace admins can manage public domains"},
            status=status.HTTP_403_FORBIDDEN,
        )
    return membership, None


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def workspace_public_hosts_view(request, workspace_id):
    _, err = _require_admin_membership(request.user, workspace_id)
    if err:
        return err

    workspace = Workspace.objects.get(id=workspace_id)

    if request.method == "GET":
        hosts = WorkspacePublicHost.objects.filter(workspace=workspace)
        platform_domain = get_share_platform_domain()
        return Response(
            {
                "platform_domain": platform_domain,
                "platform_subdomain_url": None,
                "workspace_slug": workspace.slug,
                "subdomain_enabled": False,
                "hosts": WorkspacePublicHostSerializer(hosts, many=True).data,
            }
        )

    serializer = WorkspacePublicHostCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data

    with transaction.atomic():
        if data.get("is_primary"):
            WorkspacePublicHost.objects.filter(
                workspace=workspace,
                service_type=data["service_type"],
                is_primary=True,
            ).update(is_primary=False)

        host = WorkspacePublicHost.objects.create(
            workspace=workspace,
            hostname=data["hostname"],
            service_type=data["service_type"],
            is_primary=data.get("is_primary", True),
            status=PublicHostStatus.PENDING_DNS,
        )

    vercel_result = sync_vercel_domain(host)
    host.refresh_from_db()

    return Response(
        {
            "host": WorkspacePublicHostSerializer(host).data,
            "vercel": vercel_result,
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(["DELETE", "PATCH"])
@permission_classes([IsAuthenticated])
def workspace_public_host_detail_view(request, workspace_id, host_id):
    _, err = _require_admin_membership(request.user, workspace_id)
    if err:
        return err

    host = WorkspacePublicHost.objects.filter(
        workspace_id=workspace_id,
        id=host_id,
    ).first()
    if not host:
        return Response({"error": "Domain not found"}, status=status.HTTP_404_NOT_FOUND)

    if request.method == "DELETE":
        host.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    is_primary = request.data.get("is_primary")
    if is_primary is True:
        with transaction.atomic():
            WorkspacePublicHost.objects.filter(
                workspace_id=workspace_id,
                service_type=host.service_type,
                is_primary=True,
            ).exclude(id=host.id).update(is_primary=False)
            host.is_primary = True
            host.save(update_fields=["is_primary", "updated_at"])

    return Response(WorkspacePublicHostSerializer(host).data)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def workspace_public_host_verify_view(request, workspace_id, host_id):
    _, err = _require_admin_membership(request.user, workspace_id)
    if err:
        return err

    host = WorkspacePublicHost.objects.filter(
        workspace_id=workspace_id,
        id=host_id,
    ).first()
    if not host:
        return Response({"error": "Domain not found"}, status=status.HTTP_404_NOT_FOUND)

    host.status = PublicHostStatus.VERIFYING
    host.save(update_fields=["status", "updated_at"])

    vercel_result = sync_vercel_domain(host)
    host.refresh_from_db()

    if host.status != PublicHostStatus.ACTIVE and request.data.get("force_activate"):
        mark_host_active(host)
        host.refresh_from_db()

    return Response(
        {
            "host": WorkspacePublicHostSerializer(host).data,
            "vercel": vercel_result,
            "dns": dns_instructions_for_host(host),
        }
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def workspace_public_host_regenerate_token_view(request, workspace_id, host_id):
    _, err = _require_admin_membership(request.user, workspace_id)
    if err:
        return err

    host = WorkspacePublicHost.objects.filter(
        workspace_id=workspace_id,
        id=host_id,
    ).first()
    if not host:
        return Response({"error": "Domain not found"}, status=status.HTTP_404_NOT_FOUND)

    regenerate_verification_token(host)
    return Response(WorkspacePublicHostSerializer(host).data)
