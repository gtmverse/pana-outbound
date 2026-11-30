from django.urls import path

from .public_views import (
    PublicEmbedOriginsView,
    PublicWorkspaceResolveHostView,
    PublicWorkspaceResolveView,
)

urlpatterns = [
    path(
        "resolve/<slug:slug>/",
        PublicWorkspaceResolveView.as_view(),
        name="public-workspace-resolve",
    ),
    path(
        "resolve-host/",
        PublicWorkspaceResolveHostView.as_view(),
        name="public-workspace-resolve-host",
    ),
    path(
        "embed-origins/",
        PublicEmbedOriginsView.as_view(),
        name="public-embed-origins",
    ),
]
