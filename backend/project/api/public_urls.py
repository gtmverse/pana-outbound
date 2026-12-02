"""
Unversioned public API routes (stable share URLs).

These intentionally omit /v1/ or /v2/ so public links keep working across API
version bumps.
"""

from django.urls import path, include

urlpatterns = [
    path('workspaces/', include('apps.workspaces.api.public_urls')),
]
