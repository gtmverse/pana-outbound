"""
Attach API version context to requests and standard version/deprecation headers.
"""

from __future__ import annotations

from project.api.versions import (
    is_legacy_unversioned_api_path,
    legacy_successor_link,
    resolve_api_version,
)


class ApiVersionMiddleware:
    """
    - Sets request.api_version ('v1', 'v2', or None) from the URL path.
    - Adds X-API-Version on versioned API responses.
    - Adds Deprecation + Link on legacy /api/* aliases (not /api/v1/).
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.api_version = resolve_api_version(request.path)

        response = self.get_response(request)

        version = resolve_api_version(request.path)
        if version:
            response['X-API-Version'] = version

        if is_legacy_unversioned_api_path(request.path):
            response['Deprecation'] = 'true'
            response['Link'] = legacy_successor_link(request)

        return response
