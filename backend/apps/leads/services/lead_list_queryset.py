"""Shared queryset filtering for workspace lead list and CSV export."""

from __future__ import annotations

import re
import uuid

from django.db import models
from django.db.models import (
    Case,
    CharField,
    F,
    IntegerField,
    OuterRef,
    Q,
    Subquery,
    TextField,
    Value,
    When,
    Window,
)
from django.db.models.fields.json import KeyTextTransform, KeyTransform
from django.db.models.functions import (
    Cast,
    Coalesce,
    Concat,
    Lower,
    NullIf,
    RowNumber,
    Trim,
)
from django.utils.dateparse import parse_date

from apps.leads.models.lead import Lead

CUSTOM_FIELD_FILTER_PREFIX = 'cf_'
_CUSTOM_FIELD_NAME_RE = re.compile(r'^[a-z0-9_]+$')

# Sources written by CRM sync/import (not event capture / push-to-CRM).
# Do NOT treat matched_crm_id alone as imported — push-to-CRM sets that too.
CRM_IMPORTED_LEAD_SOURCES = frozenset(
    {
        "crm",
        "hubspot",
        "pipedrive",
        "salesforce",
        "attio",
        "zoho",
        "dynamics",
        "microsoft-dynamics-365",
    }
)

# Demo bookings pulled from CRM calendars / meetings.
CRM_IMPORTED_DEMO_SOURCES = frozenset({"hubspot"})

_CRM_SYNC_PAYLOAD_FLAGS = (
    "crm_sync",
    "hubspot_sync",
    "dynamics_sync",
    "pipedrive_sync",
    "salesforce_sync",
    "attio_sync",
    "zoho_sync",
)


# Score at or above which a lead counts as high/hot ("High (70+)" in the UI).
HOT_LEAD_SCORE = 70


def crm_imported_leads_q() -> Q:
    """Q matching leads created by CRM sync/import (not capture + later push)."""
    q = Q(source__in=CRM_IMPORTED_LEAD_SOURCES)
    for flag in _CRM_SYNC_PAYLOAD_FLAGS:
        q |= Q(**{f"raw_payload__{flag}": True})
    return q


def capture_leads_q(*, relation: str | None = None) -> Q:
    """
    Capture-only filter for Count(..., filter=...).

    Uses source only — JSON flag lookups NULL-trap under NOT in SQL
    (missing keys become UNKNOWN and drop rows).

    When annotating a parent model (e.g. Event.objects.annotate(
    Count("leads", ...))), pass relation="leads" so lookups resolve
    against Lead rather than the parent.
    """
    field = f"{relation}__source__in" if relation else "source__in"
    return ~Q(**{field: CRM_IMPORTED_LEAD_SOURCES})


def exclude_crm_imported_leads(queryset):
    """
    Analytics totals: event/capture leads only (QR, form, manual, etc.).

    Important: do NOT use queryset.exclude(crm_imported_leads_q()) directly.
    OR'd JSON key lookups return NULL when the key is missing; SQL
    ``NOT (FALSE OR NULL)`` is NULL, so exclude() would drop nearly all rows.
    """
    imported_pks = queryset.filter(crm_imported_leads_q()).values("pk")
    return queryset.exclude(pk__in=imported_pks)


def only_crm_imported_leads(queryset):
    """CRM-imported subset for separate analytics cards/charts."""
    return queryset.filter(crm_imported_leads_q())


def crm_imported_demos_q() -> Q:
    return Q(source__in=CRM_IMPORTED_DEMO_SOURCES)


def exclude_crm_imported_demos(queryset):
    return queryset.exclude(crm_imported_demos_q())


def only_crm_imported_demos(queryset):
    return queryset.filter(crm_imported_demos_q())


def lead_lifecycle_q(workspace_id, stage: str) -> Q:
    """
    Leads whose workspace contact is at ``stage`` (canonical slug). A lead with
    no workspace contact row yet counts as "contact", as the UI shows it.
    """
    from django.db.models import Exists

    from apps.leads.models.workspace_contact import WorkspaceContact

    matching = WorkspaceContact.objects.filter(
        workspace_id=workspace_id,
        person_id=OuterRef('person_id'),
        pana_lifecycle_stage=stage,
    )
    if stage == 'contact':
        any_contact = WorkspaceContact.objects.filter(
            workspace_id=workspace_id,
            person_id=OuterRef('person_id'),
        )
        return Q(Exists(matching)) | ~Q(Exists(any_contact))
    return Q(Exists(matching))


def workspace_leads_queryset(workspace_id):
    """Leads visible in a workspace."""
    return Lead.objects.filter(workspace_id=workspace_id)


def _email_identity_expression():
    """lead.email, else person.primary_email, else person id."""
    return Lower(
        Coalesce(
            Case(
                When(
                    Q(email__isnull=False) & ~Q(email=""),
                    then="email",
                ),
                default="person__primary_email",
                output_field=CharField(),
            ),
            Cast("person_id", CharField()),
            output_field=CharField(),
        )
    )


def deduplicate_leads_for_display(queryset):
    """
    Keep one canonical lead per identity in the list: name (Display Name,
    else First + Last Name) + Company, as capture and import dedupe. Leads
    without both (legacy, CRM-synced, QR email gate) fall back to email, then
    person — the same fallback find_duplicate_lead uses. Leads sharing only an
    email both show.
    """
    blank = r"^\s*$"

    def real(field):
        # Not blank and not a placeholder ("Unknown", an email address).
        return (
            ~Q(**{f"{field}__regex": blank})
            & ~Q(**{f"{field}__iexact": "unknown"})
            & ~Q(**{f"{field}__contains": "@"})
        )

    name = Case(
        When(real("display_name"), then=Lower(Trim("display_name"))),
        default=Lower(Trim(Concat(Trim("first_name"), Value(" "), Trim("last_name")))),
        output_field=CharField(),
    )
    org = Lower(Trim("company"))
    has_name = real("display_name") | real("first_name")
    return (
        queryset.select_related("person")
        .annotate(
            _dedup_key=Case(
                When(
                    has_name & ~Q(company__regex=blank),
                    then=Concat(Value("k:"), name, Value("|"), org),
                ),
                default=Concat(Value("e:"), _email_identity_expression()),
                output_field=CharField(),
            ),
        )
        .annotate(
            _dedup_rank=Window(
                expression=RowNumber(),
                partition_by=[F("_dedup_key")],
                order_by=[
                    F("captured_at").desc(),
                    F("created_at").desc(),
                    F("id").desc(),
                ],
            ),
        )
        .filter(_dedup_rank=1)
    )


def _apply_custom_field_filters(queryset, request, workspace_id):
    """Filter by cf_<fieldName> query params against custom_fields_data JSON."""
    from apps.leads.services.csv_field_mapper import get_workspace_lead_custom_fields

    field_defs = {
        f.name: f for f in get_workspace_lead_custom_fields(workspace_id)
    }
    if not field_defs:
        return queryset

    params = getattr(request, 'query_params', None) or {}
    for key, raw_value in params.items():
        if not key.startswith(CUSTOM_FIELD_FILTER_PREFIX):
            continue
        value = (raw_value or '').strip()
        if not value or value == 'all':
            continue
        field_name = key[len(CUSTOM_FIELD_FILTER_PREFIX):]
        if not field_name or not _CUSTOM_FIELD_NAME_RE.match(field_name):
            continue
        field = field_defs.get(field_name)
        if not field:
            continue

        json_key = f'custom_fields_data__{field_name}'
        if field.type == 'checkbox':
            if value.lower() in ('true', '1', 'yes'):
                queryset = queryset.filter(**{json_key: True})
            elif value.lower() in ('false', '0', 'no'):
                queryset = queryset.filter(**{json_key: False})
        elif field.type == 'multi_select':
            queryset = queryset.filter(**{f'{json_key}__contains': value})
        elif field.type in ('single_select', 'short_text', 'long_text', 'number', 'date', 'url', 'email', 'phone', 'rating'):
            if field.type in ('short_text', 'long_text', 'email', 'phone', 'url'):
                queryset = queryset.filter(**{f'{json_key}__icontains': value})
            else:
                queryset = queryset.filter(**{json_key: value})
    return queryset


def filter_workspace_leads_queryset(queryset, request, *, event_id=None, workspace_id=None):
    """Apply list/export filters from query params."""
    if event_id and event_id != 'all':
        # Include leads whose current event_id matches OR who have attendance
        # history for this event (one-lead multi-event model).
        from apps.leads.services.lead_event_scope import leads_associated_with_event_q

        ws = workspace_id
        if not ws and hasattr(queryset, "query"):
            # Fall back to filter workspace if present on queryset values
            ws = request.query_params.get("workspace_id") if hasattr(request, "query_params") else None
        if ws:
            queryset = queryset.filter(leads_associated_with_event_q(ws, event_id))
        else:
            queryset = queryset.filter(event_id=event_id)

    team_id = request.query_params.get('team_id')
    if team_id and team_id != 'all':
        queryset = queryset.filter(team_id=team_id)

    captured_by = request.query_params.get('captured_by')
    if captured_by and captured_by != 'all':
        queryset = queryset.filter(captured_by_id=captured_by)

    assigned_to = request.query_params.get('assigned_to')
    if assigned_to and assigned_to != 'all':
        if assigned_to == 'unassigned':
            queryset = queryset.filter(assigned_to__isnull=True)
        elif assigned_to == 'mine' and getattr(request, 'user', None) and request.user.is_authenticated:
            queryset = queryset.filter(
                Q(assigned_to_id=request.user.id) | Q(captured_by_id=request.user.id)
            )
        else:
            queryset = queryset.filter(assigned_to_id=assigned_to)

    status = request.query_params.get('status')
    if status and status != 'all':
        queryset = queryset.filter(status=status)

    # Pana lifecycle lives on WorkspaceContact (per person + workspace).
    from apps.leads.lifecycle_choices import normalize_pana_lifecycle_stage

    lifecycle = normalize_pana_lifecycle_stage(
        request.query_params.get('pana_lifecycle_stage')
        or request.query_params.get('lifecycle')
        or ''
    )
    if lifecycle and lifecycle != 'all' and workspace_id:
        queryset = queryset.filter(lead_lifecycle_q(workspace_id, lifecycle))

    business_card = (request.query_params.get('business_card') or '').strip()
    if business_card and business_card != 'all':
        try:
            uuid.UUID(business_card)
        except ValueError:
            queryset = queryset.none()
        else:
            queryset = queryset.filter(business_card_id=business_card)

    source = request.query_params.get('source')
    if source and source != 'all':
        if source == 'scanned':
            queryset = queryset.filter(source__in=['ocr', 'qr', 'business_card'])
        else:
            queryset = queryset.filter(source=source)

    industry = request.query_params.get('industry')
    if industry and industry != 'all':
        queryset = queryset.filter(industry=industry)

    has_linkedin = request.query_params.get('has_linkedin')
    if has_linkedin == 'true':
        queryset = queryset.filter(linkedin_url__isnull=False).exclude(linkedin_url='')
    elif has_linkedin == 'false':
        queryset = queryset.filter(Q(linkedin_url__isnull=True) | Q(linkedin_url=''))

    interest_level = request.query_params.get('interest_level')
    if interest_level and interest_level != 'all':
        queryset = queryset.filter(event_interest_level=interest_level)

    company_size = request.query_params.get('company_size')
    if company_size and company_size != 'all':
        queryset = queryset.filter(company_size=company_size)

    annual_revenue = request.query_params.get('annual_revenue')
    if annual_revenue and annual_revenue != 'all':
        queryset = queryset.filter(annual_revenue=annual_revenue)

    score_range = request.query_params.get('score_range')
    if score_range == 'hot':
        # "Hot" means either a person marked the lead hot, or it scores high.
        queryset = queryset.filter(
            Q(event_interest_level='hot') | Q(lead_score__gte=HOT_LEAD_SCORE)
        )
    elif score_range == 'high':
        queryset = queryset.filter(lead_score__gte=HOT_LEAD_SCORE)
    elif score_range == 'medium':
        queryset = queryset.filter(lead_score__gte=30, lead_score__lt=HOT_LEAD_SCORE)
    elif score_range == 'low':
        queryset = queryset.filter(lead_score__lt=30)

    search = request.query_params.get('search')
    if search:
        queryset = queryset.filter(
            Q(display_name__icontains=search)
            | Q(first_name__icontains=search)
            | Q(last_name__icontains=search)
            | Q(email__icontains=search)
            | Q(company__icontains=search)
        )

    created_from = (request.query_params.get('created_from') or '').strip()
    if created_from:
        parsed_from = parse_date(created_from)
        if parsed_from is not None:
            queryset = queryset.filter(created_at__date__gte=parsed_from)

    created_to = (request.query_params.get('created_to') or '').strip()
    if created_to:
        parsed_to = parse_date(created_to)
        if parsed_to is not None:
            queryset = queryset.filter(created_at__date__lte=parsed_to)

    from apps.common.condition_filters import apply_lead_condition_filters

    queryset = apply_lead_condition_filters(
        queryset, request, workspace_id=workspace_id
    )

    lead_ids = request.query_params.get('ids')
    if lead_ids:
        id_list = [x.strip() for x in lead_ids.split(',') if x.strip()]
        if id_list:
            queryset = queryset.filter(id__in=id_list)

    if workspace_id:
        queryset = _apply_custom_field_filters(queryset, request, workspace_id)

    # ?checked_in=true: only leads whose registration for this event was checked in
    # at the door (hosted events). Applied before de-duplication so the linked lead
    # is the one kept.
    checked_in = (request.query_params.get('checked_in') or '').strip().lower()
    checked_in_event_id = event_id or request.query_params.get('event_id')
    if checked_in in ('1', 'true', 'yes') and checked_in_event_id and checked_in_event_id != 'all':
        from django.db.models import Exists, OuterRef

        from apps.events.models.hosting import EventParticipant

        queryset = queryset.filter(
            Exists(
                EventParticipant.objects.filter(
                    lead_id=OuterRef('pk'),
                    event_id=checked_in_event_id,
                    status=EventParticipant.Status.CHECKED_IN,
                )
            )
        )

    queryset = deduplicate_leads_for_display(queryset)

    attendee_type = (request.query_params.get('attendee_type') or '').strip().lower()
    resolved_event_id = event_id or request.query_params.get('event_id')
    if attendee_type and attendee_type != 'all' and workspace_id and resolved_event_id:
        from apps.leads.services.lead_audience_stats import apply_attendee_type_filter

        queryset = apply_attendee_type_filter(
            queryset,
            workspace_id,
            resolved_event_id,
            attendee_type,
        )

    ordering_raw = (request.query_params.get('ordering') or '-captured_at').strip()
    descending = ordering_raw.startswith('-')
    okey = ordering_raw[1:] if descending else ordering_raw
    expr = lead_ordering_expression(okey)
    if expr is not None:
        primary = (
            expr.desc(nulls_last=True) if descending else expr.asc(nulls_last=True)
        )
        queryset = queryset.order_by(primary, '-captured_at', 'id')
    else:
        queryset = queryset.order_by('-captured_at', 'id')

    return queryset


# Plain model columns the list can sort by. Text columns sort case-insensitively
# with blanks last; the rest sort by raw value with NULLs last.
_TEXT_ORDER_FIELDS = (
    'display_name', 'company', 'job_title', 'email', 'phone', 'status',
    'source', 'event_interest_level', 'ip_country', 'ip_state', 'ip_city',
    'country', 'state', 'city', 'industry', 'department', 'website',
    'linkedin_url',
)
_RAW_ORDER_FIELDS = (
    'captured_at', 'created_at', 'updated_at', 'lead_score',
    'next_follow_up_date', 'consent_given', 'capture_ip', 'icp_match_score',
    'ai_lead_score', 'employee_count',
)
# Keys under raw_payload.attribution shown as optional list columns.
_ATTRIBUTION_ORDER_KEYS = frozenset({
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
    'utm_id', 'utm_creative_format', 'utm_marketing_tactic', 'referrer',
})
LEAD_CUSTOM_FIELD_ORDER_PREFIX = 'cf.'
LEAD_ATTRIBUTION_ORDER_PREFIX = 'attr.'


def _text_sort(expr):
    """Case-insensitive text sort key; blank values become NULL (sorted last)."""
    return NullIf(
        Lower(Trim(Cast(expr, TextField()))),
        Value('', output_field=TextField()),
    )


def lead_ordering_expression(okey: str):
    """
    Map a list ``ordering`` key (without the leading '-') to an expression the
    lead list can order by, or None when the key is unknown. Covers every
    column the leads tables show, including custom fields (``cf.<name>``) and
    UTM attribution (``attr.<key>``).
    """
    from apps.events.models.activation import EventActivation
    from apps.leads.models.note import LeadNote

    if okey in _TEXT_ORDER_FIELDS:
        return _text_sort(F(okey))
    if okey in _RAW_ORDER_FIELDS:
        return F(okey)

    if okey == 'event_name':
        return _text_sort(Coalesce(NullIf(F('event__name'), Value('')), F('event_name')))
    if okey in ('assigned_to', 'captured_by'):
        return _text_sort(
            Coalesce(NullIf(F(f'{okey}__name'), Value('')), F(f'{okey}__email'))
        )
    if okey == 'tags':
        # JSON list text ("[\"vip\", ...]"); sorts by first tag. Empty list → last.
        return NullIf(_text_sort(F('tags')), Value('[]', output_field=TextField()))
    if okey == 'notes':
        latest_note = Subquery(
            LeadNote.objects.filter(lead_id=OuterRef('pk'))
            .order_by('-created_at')
            .values('body')[:1]
        )
        return _text_sort(
            Coalesce(NullIf(latest_note, Value('')), F('notes'), output_field=TextField())
        )
    if okey == 'activations_attended':
        scanned = Subquery(
            EventActivation.objects.filter(
                qr_codes__scans__lead_id=OuterRef('pk'),
            )
            .order_by('name')
            .values('name')[:1]
        )
        return _text_sort(
            Coalesce(F('capture_activation__name'), scanned, output_field=CharField())
        )
    if okey == 'pana_lifecycle_stage':
        # Pipeline order (Contact → Customer), not alphabetical.
        from apps.leads.lifecycle_choices import (
            PANA_LIFECYCLE_ALIASES,
            PANA_LIFECYCLE_ORDER,
        )
        from apps.leads.models.workspace_contact import WorkspaceContact

        ranks = dict(PANA_LIFECYCLE_ORDER)
        for alias, canonical in PANA_LIFECYCLE_ALIASES.items():
            ranks[alias] = PANA_LIFECYCLE_ORDER[canonical]
        rank = Case(
            *[When(pana_lifecycle_stage=slug, then=Value(r)) for slug, r in ranks.items()],
            default=Value(None),
            output_field=IntegerField(),
        )
        return Subquery(
            WorkspaceContact.objects.filter(
                workspace_id=OuterRef('workspace_id'),
                person_id=OuterRef('person_id'),
            )
            .annotate(_stage_rank=rank)
            .values('_stage_rank')[:1],
            output_field=IntegerField(),
        )
    if okey.startswith(LEAD_ATTRIBUTION_ORDER_PREFIX):
        key = okey[len(LEAD_ATTRIBUTION_ORDER_PREFIX):]
        if key in _ATTRIBUTION_ORDER_KEYS:
            return _text_sort(
                KeyTextTransform(key, KeyTransform('attribution', 'raw_payload'))
            )
        return None
    if okey.startswith(LEAD_CUSTOM_FIELD_ORDER_PREFIX):
        name = okey[len(LEAD_CUSTOM_FIELD_ORDER_PREFIX):]
        if _CUSTOM_FIELD_NAME_RE.match(name):
            return _text_sort(KeyTextTransform(name, 'custom_fields_data'))
        return None
    return None


def resolve_leads_export_queryset(queryset, request, *, event_id=None, workspace_id=None):
    """
    Build export queryset. Selected IDs use a plain PK filter (no distinct())
    so cross-page selections export reliably.
    """
    id_list = None
    if hasattr(request, 'data') and isinstance(getattr(request, 'data', None), dict):
        raw_ids = request.data.get('lead_ids')
        if isinstance(raw_ids, list) and raw_ids:
            id_list = [str(x).strip() for x in raw_ids if str(x).strip()]

    if not id_list:
        ids_param = request.query_params.get('ids')
        if ids_param:
            id_list = [x.strip() for x in ids_param.split(',') if x.strip()]

    if id_list:
        pk_list = list(
            queryset.filter(id__in=id_list).values_list('pk', flat=True)
        )
        if not pk_list:
            return Lead.objects.none()
        return Lead.objects.filter(pk__in=pk_list).order_by('-captured_at', 'id')

    return filter_workspace_leads_queryset(
        queryset, request, event_id=event_id, workspace_id=workspace_id
    )
