from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions
from rest_framework.response import Response

from apps.landing_pages.models import LandingPage
from apps.landing_pages.services.public_preview import build_public_landing_template_payload


class PublicLandingPageDetailView(generics.RetrieveAPIView):
    """
    Public template landing page at /lp/{template-id}.
    Published templates only.
    """

    permission_classes = [permissions.AllowAny]

    def retrieve(self, request, *args, **kwargs):
        landing_page = get_object_or_404(
            LandingPage.objects.select_related("workspace", "workspace__logo"),
            pk=kwargs["pk"],
        )
        from apps.workspaces.services.tenant_public import assert_public_resource_tenant

        assert_public_resource_tenant(request, landing_page.workspace)

        payload = build_public_landing_template_payload(landing_page)
        if not payload:
            return Response({"detail": "Landing page not found."}, status=404)

        return Response(payload)
