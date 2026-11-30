from django.db.models import QuerySet

from apps.leads.services.lead_list_queryset import (
    filter_workspace_leads_queryset,
    workspace_leads_queryset,
)
from apps.linkedin_campaigns.models import LinkedInUnsubscribe


class _FilterRequest:
    def __init__(self, params: dict, user=None):
        self.user = user
        self._params = {}
        for key, value in (params or {}).items():
            if isinstance(value, (list, tuple)):
                self._params[key] = [str(v) for v in value if v is not None and v != '']
            elif value is not None and value != '':
                self._params[key] = [str(value)]

    @property
    def query_params(self):
        return self

    def get(self, key, default=None):
        values = self._params.get(key) or []
        if not values:
            return default
        return values[0]

    def getlist(self, key, default=None):
        if key not in self._params:
            return default if default is not None else []
        return list(self._params[key])

    def items(self):
        for key, values in self._params.items():
            for value in values:
                yield key, value

    def __contains__(self, key):
        return key in self._params


_AUDIENCE_SCALAR_KEYS = (
    'event_id',
    'team_id',
    'captured_by',
    'assigned_to',
    'status',
    'source',
    'industry',
    'interest_level',
    'company_size',
    'annual_revenue',
    'score_range',
    'search',
    'created_from',
    'created_to',
    'ids',
    'ordering',
    'pana_lifecycle_stage',
    'lifecycle',
    'attendee_type',
    'has_linkedin',
)


def audience_filter_to_params(audience_filter: dict | None) -> dict:
    if not audience_filter:
        return {}
    params = {}
    for key in _AUDIENCE_SCALAR_KEYS:
        value = audience_filter.get(key)
        if value is not None and value != '' and value != 'all':
            params[key] = str(value)
    for key, value in audience_filter.items():
        if key.startswith('cf_') and value not in (None, '', 'all'):
            params[key] = str(value)
    flt = audience_filter.get('flt')
    if isinstance(flt, list) and flt:
        params['flt'] = [str(token) for token in flt if token]
    elif isinstance(flt, str) and flt.strip():
        params['flt'] = [flt.strip()]
    return params


def build_audience_queryset(
    workspace_id,
    audience_filter: dict | None,
    *,
    require_consent: bool = False,
    user=None,
) -> QuerySet:
    qs = workspace_leads_queryset(workspace_id)
    params = audience_filter_to_params(audience_filter)
    event_id = params.pop('event_id', None)
    request = _FilterRequest(params, user=user)
    qs = filter_workspace_leads_queryset(
        qs,
        request,
        event_id=event_id,
        workspace_id=workspace_id,
    )

    qs = qs.exclude(linkedin_url='')

    if require_consent:
        qs = qs.filter(consent_given=True)

    unsubscribed = LinkedInUnsubscribe.objects.filter(
        workspace_id=workspace_id,
    ).exclude(linkedin_url='').values_list('linkedin_url', flat=True)
    if unsubscribed:
        qs = qs.exclude(linkedin_url__in=list(unsubscribed))

    return qs.distinct()


def preview_audience(
    workspace_id,
    audience_filter: dict | None,
    *,
    require_consent: bool = False,
    sample_size: int = 5,
    offset: int = 0,
    user=None,
) -> dict:
    qs = build_audience_queryset(
        workspace_id,
        audience_filter,
        require_consent=require_consent,
        user=user,
    )
    total = qs.count()
    offset = max(0, int(offset or 0))
    sample_size = max(1, int(sample_size or 5))
    sample = list(
        qs.values('id', 'linkedin_url', 'display_name', 'email', 'company', 'status')[
            offset : offset + sample_size
        ]
    )
    return {
        'count': total,
        'sample': sample,
        'limit': sample_size,
        'offset': offset,
    }
