"""
Version 2 API routes (future breaking changes).

Not mounted until explicitly enabled in project/urls.py.

Launch checklist:
  1. Add 'v2' to API_VERSIONING['SUPPORTED_VERSIONS'] in settings
  2. Uncomment path('api/v2/', include('project.api.v2.urls')) in project/urls.py
  3. Register only endpoints with breaking contract changes (reuse services from v1)
  4. Document sunset date for overlapping v1 routes in docs/API_VERSIONING.md
  5. Update docs/MOBILE_API.md changelog

Example — override a single resource while sharing the view layer:

    from apps.leads.views import LeadListCreateViewV2  # new serializer

    urlpatterns = [
        path('<uuid:workspace_id>/leads/', LeadListCreateViewV2.as_view(), name='v2-leads'),
    ]

Prefer copying the minimal subset from project/api/v1/urls.py rather than the full surface.
"""

urlpatterns = []
