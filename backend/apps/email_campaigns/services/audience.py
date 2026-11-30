"""Audience filtering for campaigns and sequences."""

from __future__ import annotations

from django.db.models import Q, QuerySet

from apps.leads.models import Lead
from apps.leads.services.lead_list_queryset import (
    filter_workspace_leads_queryset,
    workspace_leads_queryset,
)


class _FilterRequest:
    """Minimal request-like object for filter_workspace_leads_queryset."""

    def __init__(self, params: dict, user=None):
        # Support multi-value keys (e.g. flt) like Django QueryDict.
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
    """Convert stored audience_filter JSON to query params."""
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
    # Condition filters: list of "field|operator|value" tokens
    flt = audience_filter.get('flt')
    if isinstance(flt, list) and flt:
        params['flt'] = [str(token) for token in flt if token]
    elif isinstance(flt, str) and flt.strip():
        params['flt'] = [flt.strip()]
    return params


_REQUIRE_CONSENT_TRUE = {'1', 'true', 'yes', 'on'}
_REQUIRE_CONSENT_FALSE = {'0', 'false', 'no', 'off'}


def parse_require_consent(value, default=True) -> bool:
    """Read a require_consent override. Missing values keep ``default``.

    Query strings arrive as text, and ``bool("false")`` is True.
    """
    if isinstance(value, bool):
        return value
    if value is None or value == '':
        return bool(default)
    normalized = str(value).strip().lower()
    if normalized in _REQUIRE_CONSENT_TRUE:
        return True
    if normalized in _REQUIRE_CONSENT_FALSE:
        return False
    return bool(default)


def build_audience_queryset(
    workspace_id,
    audience_filter: dict | None,
    *,
    require_consent: bool = True,
    channel: str = 'email',
    user=None,
) -> QuerySet:
    """Return leads matching audience filter, excluding unsubscribed."""
    from apps.email_campaigns.models import EmailUnsubscribe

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
    if require_consent:
        qs = qs.filter(consent_given=True)
        
    if channel == 'email':
        qs = qs.exclude(email__isnull=True).exclude(email='')
        unsubscribed = EmailUnsubscribe.objects.filter(
            workspace_id=workspace_id,
        ).values_list('email', flat=True)
        if unsubscribed:
            qs = qs.exclude(email__in=list(unsubscribed))
    elif channel == 'whatsapp':
        # Reachable on either number, matching every send path (and
        # Lead.whatsapp_destination, which prefers whatsapp_phone then falls
        # back to phone). Testing `phone` alone dropped leads who gave only a
        # WhatsApp number, so the preview under-counted the audience that
        # enrolment would actually pick up.
        qs = qs.filter(
            Q(phone__gt='') | Q(whatsapp_phone__gt='')
        ).exclude(whatsapp_opt_out=True)

    return qs.distinct()


def preview_audience(
    workspace_id,
    audience_filter: dict | None,
    *,
    require_consent: bool = True,
    channel: str = 'email',
    sample_size: int = 5,
    offset: int = 0,
    user=None,
    membership_q: Q | None = None,
    membership: str = 'all',
) -> dict:
    """
    Count and page through an audience.

    ``membership_q`` marks leads already in the campaign. With it, the result
    also carries per-tab ``counts`` and ``membership`` ('not_added' / 'added')
    pages through just that slice, so every matching lead can be reached.
    """
    qs = build_audience_queryset(
        workspace_id,
        audience_filter,
        require_consent=require_consent,
        channel=channel,
        user=user,
    )
    counts = None
    if membership_q is not None:
        # Re-filter by pk: the audience queryset is distinct and deduplicated.
        audience_ids = qs.values('pk')
        in_campaign = Lead.objects.filter(pk__in=audience_ids).filter(membership_q)
        all_count = qs.count()
        added_count = in_campaign.count()
        counts = {
            'all': all_count,
            'added': added_count,
            'not_added': max(0, all_count - added_count),
        }
        if membership == 'added':
            qs = qs.filter(pk__in=in_campaign.values('pk'))
        elif membership == 'not_added':
            qs = qs.exclude(pk__in=in_campaign.values('pk'))
    total = qs.count()
    offset = max(0, int(offset or 0))
    sample_size = max(1, int(sample_size or 5))
    # phone/whatsapp_phone ride along for the WhatsApp builder, whose matching
    # table has no email column to show — the email one just ignores them.
    sample = list(
        qs.values(
            'id', 'email', 'display_name', 'company', 'status',
            'phone', 'whatsapp_phone',
        )[offset : offset + sample_size]
    )
    result = {
        'count': total,
        'sample': sample,
        'limit': sample_size,
        'offset': offset,
        'require_consent': bool(require_consent),
    }
    if counts is not None:
        result['counts'] = counts
        result['membership'] = membership
    return result
