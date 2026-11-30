"""Public workspace resolution for edge routing (subdomain + custom hostnames)."""

from django.http import Http404
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.event import Event
from apps.forms.models import Form
from apps.users.services.public_card_resolve import resolve_public_business_card
from apps.workspaces.models import Workspace, WorkspaceSlugHistory
from apps.workspaces.services.embed_origins import (
    build_frame_ancestors_directive,
    get_workspace_embed_origins,
)
from apps.workspaces.services.public_host import (
    get_share_platform_domain,
    normalize_hostname,
    resolve_workspace_by_hostname,
)


class PublicWorkspaceResolveView(APIView):
    """Resolve a tenant subdomain slug for edge routing and share URLs."""

    permission_classes = [permissions.AllowAny]

    def get(self, request, slug):
        slug = (slug or "").strip().lower()
        if not slug:
            raise Http404

        workspace = Workspace.objects.filter(
            slug=slug,
            subdomain_enabled=True,
        ).first()
        if workspace:
            return Response(
                {
                    "found": True,
                    "slug": workspace.slug,
                    "canonical_slug": workspace.slug,
                    "redirect": False,
                    "workspace_id": str(workspace.id),
                    "resolution": "platform_subdomain",
                }
            )

        history = (
            WorkspaceSlugHistory.objects.select_related("workspace")
            .filter(old_slug=slug, workspace__subdomain_enabled=True)
            .first()
        )
        if history:
            ws = history.workspace
            return Response(
                {
                    "found": True,
                    "slug": slug,
                    "canonical_slug": ws.slug,
                    "redirect": True,
                    "workspace_id": str(ws.id),
                    "resolution": "platform_subdomain",
                }
            )

        return Response({"found": False}, status=404)


class PublicWorkspaceResolveHostView(APIView):
    """Resolve a custom public hostname to a workspace."""

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        raw_host = (request.query_params.get("host") or "").strip()
        if not raw_host:
            return Response({"found": False, "error": "host required"}, status=400)

        try:
            hostname = normalize_hostname(raw_host.split(":")[0])
        except ValueError as exc:
            return Response({"found": False, "error": str(exc)}, status=400)

        platform = get_share_platform_domain()
        if platform and (hostname == platform or hostname == f"www.{platform}"):
            return Response(
                {
                    "found": True,
                    "resolution": "platform_root",
                    "hostname": hostname,
                    "platform_domain": platform,
                }
            )

        record = resolve_workspace_by_hostname(hostname)
        if not record:
            return Response({"found": False}, status=404)

        ws = record.workspace
        return Response(
            {
                "found": True,
                "resolution": "custom_hostname",
                "hostname": record.hostname,
                "service_type": record.service_type,
                "workspace_id": str(ws.id),
                "slug": ws.slug,
            }
        )


def _workspace_for_embed_origins(
    *,
    workspace_id: str | None = None,
    form_id: str | None = None,
    event_id: str | None = None,
    business_card_id: str | None = None,
) -> Workspace | None:
    if workspace_id:
        return Workspace.objects.filter(id=workspace_id).first()

    if form_id:
        form = Form.objects.filter(id=form_id, status="published").first()
        return form.workspace if form else None

    if event_id:
        event = Event.objects.filter(id=event_id).first()
        return event.workspace if event else None

    if business_card_id:
        try:
            card = resolve_public_business_card(business_card_id)
        except Http404:
            return None
        return card.workspace if card else None

    return None


class PublicEmbedOriginsView(APIView):
    """
    Allowed parent origins for iframe embedding (used by share middleware).

    Query params (one required): workspace_id, form_id, event_id, business_card_id
    """

    permission_classes = [permissions.AllowAny]

    def get(self, request):
        workspace_id = (request.query_params.get("workspace_id") or "").strip() or None
        form_id = (request.query_params.get("form_id") or "").strip() or None
        event_id = (request.query_params.get("event_id") or "").strip() or None
        business_card_id = (
            request.query_params.get("business_card_id") or ""
        ).strip() or None

        if not any([workspace_id, form_id, event_id, business_card_id]):
            return Response(
                {
                    "error": "Provide workspace_id, form_id, event_id, or business_card_id",
                },
                status=400,
            )

        workspace = _workspace_for_embed_origins(
            workspace_id=workspace_id,
            form_id=form_id,
            event_id=event_id,
            business_card_id=business_card_id,
        )
        if not workspace:
            return Response({"found": False}, status=404)

        origins = get_workspace_embed_origins(workspace)
        return Response(
            {
                "found": True,
                "workspace_id": str(workspace.id),
                "origins": origins or [],
                "permissive": origins is None,
                "frame_ancestors": build_frame_ancestors_directive(origins),
            }
        )
