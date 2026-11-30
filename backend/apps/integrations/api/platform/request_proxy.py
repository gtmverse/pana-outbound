"""Inject workspace_id into legacy integration view requests."""

from __future__ import annotations

from django.http import QueryDict


def _copy_mapping(raw):
    if raw is None:
        return {}
    if isinstance(raw, dict):
        return dict(raw)
    if hasattr(raw, 'dict'):
        return raw.dict()
    try:
        return dict(raw)
    except (TypeError, ValueError):
        return {}


def merge_request_data(request, workspace_id, extra=None):
    """Patch DRF request.data so legacy @api_view handlers see workspace_id."""
    merged = _copy_mapping(getattr(request, 'data', None))
    if extra:
        merged.update(extra)
    merged['workspace_id'] = str(workspace_id)

    request._full_data = merged
    if hasattr(request, '_data'):
        delattr(request, '_data')
    if hasattr(request, '_files'):
        delattr(request, '_files')
    return request


def merge_request_query_params(request, workspace_id, extra=None):
    """Patch query params for legacy GET handlers (Calendly connect)."""
    merged = _copy_mapping(getattr(request, 'query_params', None))
    if extra:
        merged.update(extra)
    merged['workspace_id'] = str(workspace_id)

    q = QueryDict(mutable=True)
    for key, value in merged.items():
        if value is not None and value != '':
            q[key] = str(value)

    request._request.GET = q
    if hasattr(request, '_request'):
        request._request.GET = q
    request._query_params = q
    return request
