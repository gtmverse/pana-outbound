"""Route generic platform calls to existing per-provider integration views."""

from __future__ import annotations

from rest_framework.test import APIRequestFactory, force_authenticate

from apps.integrations.api import calendar, calendly, hubspot, knowlarity, pipedrive, salesforce
from apps.integrations.api.platform.request_proxy import _copy_mapping
from apps.integrations.providers.registry import get_registry

factory = APIRequestFactory()

CONNECT_VIEWS = {
    'hubspot': hubspot.hubspot_connect,
    'pipedrive': pipedrive.pipedrive_connect,
    'salesforce': salesforce.salesforce_connect,
    'calendly': calendly.calendly_connect,
    'knowlarity': knowlarity.knowlarity_connect,
    'google-calendar': calendar.connect_calendar_view,
}

CALLBACK_VIEWS = {
    'hubspot': hubspot.hubspot_callback,
    'pipedrive': pipedrive.pipedrive_callback,
    'salesforce': salesforce.salesforce_callback,
    'google-calendar': calendar.calendar_callback,
}

DISCONNECT_VIEWS = {
    'hubspot': hubspot.hubspot_disconnect,
    'pipedrive': pipedrive.pipedrive_disconnect,
    'salesforce': salesforce.salesforce_disconnect,
    'calendly': calendly.calendly_disconnect,
    'knowlarity': knowlarity.knowlarity_disconnect,
    'google-calendar': calendar.calendar_disconnect,
}

SYNC_VIEWS = {
    'hubspot': hubspot.hubspot_sync,
    'pipedrive': pipedrive.pipedrive_sync,
    'salesforce': salesforce.salesforce_sync,
    'calendly': calendly.calendly_sync,
}

WEBHOOK_VIEWS = {
    'hubspot': hubspot.hubspot_webhook,
    'pipedrive': pipedrive.pipedrive_webhook,
    'salesforce': salesforce.salesforce_webhook,
    'knowlarity': knowlarity.knowlarity_webhook,
    'calendly': calendly.calendly_webhook,
}

GET_OAUTH_CALLBACK_VIEWS = {
    'calendly': calendly.calendly_callback,
}


def get_provider_definition(provider_key: str):
    return get_registry().require(provider_key)


def _subrequest(request, *, method='POST', data=None, query=None):
    if method == 'GET':
        sub = factory.get('/', query or {})
    else:
        sub = factory.post('/', data or {}, format='json')
    force_authenticate(sub, user=request.user)
    return sub


def _body_with_workspace(request, workspace_id, extra=None):
    merged = _copy_mapping(getattr(request, 'data', None))
    if extra:
        merged.update(extra)
    merged['workspace_id'] = str(workspace_id)
    return merged


def delegate_connect(request, workspace_id, provider_key):
    if provider_key == 'calendly':
        query = _copy_mapping(getattr(request, 'data', None))
        query['workspace_id'] = str(workspace_id)
        view = CONNECT_VIEWS.get(provider_key)
        if not view:
            return None
        return view(_subrequest(request, method='GET', query=query))

    view = CONNECT_VIEWS.get(provider_key)
    if not view:
        return None
    extra = {}
    if provider_key == 'google-calendar' and 'provider' not in _copy_mapping(getattr(request, 'data', None)):
        extra['provider'] = 'google'
    return view(_subrequest(request, data=_body_with_workspace(request, workspace_id, extra or None)))


def delegate_callback(request, workspace_id, provider_key):
    view = CALLBACK_VIEWS.get(provider_key)
    if not view:
        return None
    extra = {}
    if provider_key == 'google-calendar' and 'provider' not in _copy_mapping(getattr(request, 'data', None)):
        extra['provider'] = 'google'
    return view(_subrequest(request, data=_body_with_workspace(request, workspace_id, extra or None)))


def delegate_disconnect(request, workspace_id, provider_key):
    view = DISCONNECT_VIEWS.get(provider_key)
    if not view:
        return None
    return view(_subrequest(request, data=_body_with_workspace(request, workspace_id)))


def delegate_sync(request, workspace_id, provider_key):
    view = SYNC_VIEWS.get(provider_key)
    if not view:
        return None
    return view(_subrequest(request, data=_body_with_workspace(request, workspace_id)))


def delegate_webhook(request, provider_key, workspace_id=None):
    view = WEBHOOK_VIEWS.get(provider_key)
    if not view:
        return None
    if workspace_id is not None:
        return view(request, workspace_id=workspace_id)
    return view(request)


def delegate_get_oauth_callback(request, provider_key: str):
    view = GET_OAUTH_CALLBACK_VIEWS.get(provider_key)
    if not view:
        return None
    return view(request)
