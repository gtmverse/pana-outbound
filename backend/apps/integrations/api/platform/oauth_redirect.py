"""Unified backend OAuth redirect handler."""

import logging
from urllib.parse import urlencode, urlparse, urlunparse

from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.integrations.api.platform import legacy_router
from apps.integrations.models import OAuthState

logger = logging.getLogger(__name__)


def _redirect_to_frontend(app_domain: str, query: dict) -> Response:
    base = (app_domain or '').strip()
    if not base:
        return Response({'error': 'No app_domain configured for OAuth redirect'}, status=400)

    parsed = urlparse(base)
    existing = parsed.query
    merged = urlencode(query)
    new_query = f'{existing}&{merged}' if existing else merged
    location = urlunparse(parsed._replace(query=new_query))
    response = Response(status=302)
    response['Location'] = location
    return response


@api_view(['GET'])
@permission_classes([])
def unified_oauth_callback(request):
    """
    GET /api/v1/integrations/oauth/callback/
    Single entry for provider redirects; routes by OAuthState.provider.
    """
    state = (request.GET.get('state') or '').strip()
    if not state:
        return Response({'error': 'state is required'}, status=400)

    oauth_state = OAuthState.objects.filter(
        state=state,
        expires_at__gt=timezone.now(),
    ).first()
    if not oauth_state:
        return Response({'error': 'Invalid or expired state'}, status=400)

    provider = oauth_state.provider or ''

    delegated = legacy_router.delegate_get_oauth_callback(request, provider)
    if delegated is not None:
        return delegated

    if oauth_state.app_domain:
        query = {k: v for k, v in request.GET.items() if v is not None}
        return _redirect_to_frontend(oauth_state.app_domain, query)

    return Response(
        {'error': f'No GET OAuth handler for provider {provider!r}'},
        status=400,
    )
