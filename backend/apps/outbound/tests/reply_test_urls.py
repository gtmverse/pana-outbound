"""Test URLconf: the project's routes plus the reply-agent routes.

Keeps these tests independent of when the routes land in apps/outbound/api/urls.py.
"""
from django.urls import path

from apps.outbound.api import reply_views
from project.urls import urlpatterns as project_urlpatterns

urlpatterns = [
    path(
        "api/v1/<uuid:workspace_id>/outbound/replies/",
        reply_views.ReplyListView.as_view(),
    ),
    path(
        "api/v1/<uuid:workspace_id>/outbound/replies/<uuid:triage_id>/<str:action>/",
        reply_views.ReplyActionView.as_view(),
    ),
    *project_urlpatterns,
]
