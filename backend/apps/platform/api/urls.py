from django.urls import path

from apps.platform.api import credits_views, views

urlpatterns = [
    path("me/", views.PlatformMeView.as_view(), name="platform-me"),
    path(
        "credits/summary/",
        credits_views.PlatformCreditSummaryView.as_view(),
        name="platform-credits-summary",
    ),
    path(
        "workspaces/",
        credits_views.PlatformWorkspaceSearchView.as_view(),
        name="platform-workspaces-search",
    ),
    path(
        "workspaces/provision/",
        views.PlatformProvisionWorkspaceView.as_view(),
        name="platform-provision-workspace",
    ),
    path(
        "workspaces/<uuid:workspace_id>/",
        credits_views.PlatformWorkspaceInspectView.as_view(),
        name="platform-workspace-inspect",
    ),
    path(
        "workspaces/<uuid:workspace_id>/delete/preview/",
        credits_views.PlatformWorkspaceDeletePreviewView.as_view(),
        name="platform-workspace-delete-preview",
    ),
    path(
        "workspaces/<uuid:workspace_id>/delete/",
        credits_views.PlatformWorkspaceDeleteView.as_view(),
        name="platform-workspace-delete",
    ),
    path(
        "workspaces/<uuid:workspace_id>/credits/ledger/",
        credits_views.PlatformWorkspaceCreditLedgerView.as_view(),
        name="platform-workspace-credits-ledger",
    ),
    path("admins/", views.PlatformAdminListCreateView.as_view(), name="platform-admins"),
    path(
        "admins/<uuid:pk>/",
        views.PlatformAdminDetailView.as_view(),
        name="platform-admin-detail",
    ),
]
