"""Canonical inbound integration webhook URLs (prefer API_BASE_URL over client hints)."""

from __future__ import annotations

from django.conf import settings

SCOPED_WEBHOOK_PATHS: dict[str, str] = {
    'hubspot': '/api/v1/integrations/webhooks/hubspot/{workspace_id}/',
    'pipedrive': '/api/v1/integrations/webhooks/pipedrive/{workspace_id}/',
    'microsoft-dynamics-365': '/api/v1/integrations/webhooks/microsoft-dynamics-365/{workspace_id}/',
    'zoho-crm': '/api/v1/integrations/webhooks/zoho-crm/{workspace_id}/',
    'attio': '/api/v1/integrations/webhooks/attio/{workspace_id}/',
}

SALESFORCE_WEBHOOK_PATH = '/api/v1/integrations/salesforce/webhook/{workspace_id}/'


def _client_webhook_base_hint(request) -> str:
    if request is None:
        return ''
    data = getattr(request, 'data', None)
    if data:
        hinted = data.get('webhook_base_url') if hasattr(data, 'get') else None
        if hinted:
            return str(hinted).strip().rstrip('/')
    query_params = getattr(request, 'query_params', None)
    if query_params:
        hinted = query_params.get('webhook_base_url')
        if hinted:
            return str(hinted).strip().rstrip('/')
    return ''


def resolve_webhook_base_url(request=None) -> str:
    """
    Public API origin for inbound webhooks.

    Order: settings.API_BASE_URL → client webhook_base_url → request host.
    """
    api_base = (getattr(settings, 'API_BASE_URL', None) or '').strip().rstrip('/')
    if api_base:
        return api_base

    hinted = _client_webhook_base_hint(request)
    if hinted:
        return hinted

    if request is not None:
        return request.build_absolute_uri('/').rstrip('/')

    return ''


def build_scoped_webhook_url(provider_key: str, workspace_id, request=None) -> str:
    path_template = SCOPED_WEBHOOK_PATHS.get(provider_key)
    if not path_template:
        raise ValueError(f'Unsupported scoped webhook provider: {provider_key}')

    path = path_template.format(workspace_id=workspace_id)
    base = resolve_webhook_base_url(request)
    if not base:
        return path
    return f'{base}{path}'


def build_salesforce_webhook_url(workspace_id, request=None) -> str:
    path = SALESFORCE_WEBHOOK_PATH.format(workspace_id=workspace_id)
    base = resolve_webhook_base_url(request)
    if not base:
        raise ValueError('webhook_base_url is required')
    return f'{base}{path}'


def build_public_webhook_url(provider_key: str, workspace_id) -> str:
    """
    The scoped webhook URL a CRM can call from the internet, for registering
    a webhook at connect time (no request, so API_BASE_URL decides). Raises
    ValueError when no public https base is configured.
    """
    url = build_scoped_webhook_url(provider_key, workspace_id)
    if not url.startswith('https://'):
        raise ValueError('API_BASE_URL must be a public https URL to register CRM webhooks')
    return url
