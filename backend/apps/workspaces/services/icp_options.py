"""
ICP dropdown values: one table (WorkspaceICPOption) for every dropdown, keyed by `type`.

A workspace sees the system defaults plus the values its own members typed in.
Typing a value that already exists (in any letter case / spacing) reuses it.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from typing import Iterable

from django.db import IntegrityError, transaction
from django.db.models import Case, IntegerField, Q, Value, When

from apps.workspaces.icp_option_defaults import SYSTEM_ICP_OPTIONS
from apps.workspaces.models.icp_option import ICPOptionType, WorkspaceICPOption

logger = logging.getLogger(__name__)

MAX_VALUE_LENGTH = 255
DEFAULT_LIMIT = 50
MAX_LIMIT = 200

# Range presets are structural (min/max bounds) and are not created by typing.
SYSTEM_ONLY_TYPES = frozenset({ICPOptionType.COMPANY_SIZE, ICPOptionType.REVENUE_BAND})
CREATABLE_TYPES = frozenset(t for t in ICPOptionType.values if t not in SYSTEM_ONLY_TYPES)

# Which dropdown each WorkspaceICPProfile list field draws from. Include and
# exclude lists share a type so both offer the same values.
PROFILE_FIELD_OPTION_TYPES: dict[str, str] = {
    "industries": ICPOptionType.INDUSTRY,
    "excluded_industries": ICPOptionType.INDUSTRY,
    "company_types": ICPOptionType.COMPANY_TYPE,
    "excluded_company_types": ICPOptionType.COMPANY_TYPE,
    "headquarters": ICPOptionType.LOCATION,
    "operating_markets": ICPOptionType.LOCATION,
    "technologies": ICPOptionType.TECHNOLOGY,
    "keywords": ICPOptionType.KEYWORD,
    "named_accounts": ICPOptionType.NAMED_ACCOUNT,
    "functions": ICPOptionType.FUNCTION,
    "job_titles": ICPOptionType.JOB_TITLE,
    "seniority": ICPOptionType.SENIORITY,
    "genders": ICPOptionType.GENDER,
    "preferred_signals": ICPOptionType.SIGNAL,
    "excluded_domains": ICPOptionType.DOMAIN,
}

# Company profile fields that pick from ICP dropdowns.
COMPANY_PROFILE_FIELD_OPTION_TYPES: dict[str, str] = {
    "industry": ICPOptionType.INDUSTRY,
    "hq_country": ICPOptionType.LOCATION,
}


class InvalidOptionValue(ValueError):
    pass


def normalize_option_value(value) -> str:
    """Dedupe key: whitespace collapsed and case folded."""
    return " ".join(str(value or "").split()).casefold()[:MAX_VALUE_LENGTH]


def clean_option_value(option_type: str, raw) -> str:
    """Display form of a typed value, or raise InvalidOptionValue."""
    value = " ".join(str(raw or "").split())
    if not value:
        raise InvalidOptionValue("Enter a value.")
    if len(value) > MAX_VALUE_LENGTH:
        raise InvalidOptionValue(f"Keep values under {MAX_VALUE_LENGTH} characters.")
    if option_type == ICPOptionType.DOMAIN:
        from apps.workspaces.services.icp_profiles import normalize_domain

        domain = normalize_domain(value)
        if not domain:
            raise InvalidOptionValue(f"“{value}” is not a valid domain.")
        return domain
    return value


def visible_options(workspace_id, option_type: str | None = None):
    qs = WorkspaceICPOption.objects.filter(
        Q(workspace__isnull=True) | Q(workspace_id=workspace_id)
    )
    if option_type:
        qs = qs.filter(type=option_type)
    return qs


def search_options(workspace_id, option_type: str, query: str = "", limit: int = DEFAULT_LIMIT):
    """Options for one dropdown; with a query, prefix matches rank above substring matches."""
    qs = visible_options(workspace_id, option_type)
    q = normalize_option_value(query)
    if q:
        qs = qs.filter(normalized_value__contains=q).annotate(
            _rank=Case(
                When(normalized_value=q, then=Value(0)),
                When(normalized_value__startswith=q, then=Value(1)),
                default=Value(2),
                output_field=IntegerField(),
            )
        ).order_by("_rank", "sort_order", "value")
    else:
        qs = qs.order_by("sort_order", "value")
    return list(qs[: max(1, min(int(limit or DEFAULT_LIMIT), MAX_LIMIT))])


def get_or_create_option(workspace_id, option_type: str, raw_value, user=None):
    """
    Return (option, created). Reuses a system or workspace value that matches
    case-insensitively; otherwise stores a new workspace value.
    """
    if option_type not in CREATABLE_TYPES:
        raise InvalidOptionValue("New values can't be added to this list.")
    value = clean_option_value(option_type, raw_value)
    key = normalize_option_value(value)
    existing = (
        visible_options(workspace_id, option_type)
        .filter(normalized_value=key)
        .order_by(Case(When(workspace__isnull=True, then=Value(0)), default=Value(1)))
        .first()
    )
    if existing:
        return existing, False
    try:
        with transaction.atomic():
            option = WorkspaceICPOption.objects.create(
                workspace_id=workspace_id,
                type=option_type,
                value=value,
                created_by=user if getattr(user, "is_authenticated", False) else None,
            )
        return option, True
    except IntegrityError:
        # Another request created it first.
        option = WorkspaceICPOption.objects.get(
            workspace_id=workspace_id, type=option_type, normalized_value=key
        )
        return option, False


def register_values(workspace_id, pairs: Iterable[tuple[str, object]], user=None) -> int:
    """
    Store every (type, value) pair the workspace doesn't have yet, in one query.
    Invalid values are skipped (the caller already validated what it saved).
    Returns how many options were created.
    """
    wanted: dict[str, dict[str, str]] = defaultdict(dict)
    for option_type, raw in pairs:
        if option_type not in CREATABLE_TYPES:
            continue
        try:
            value = clean_option_value(option_type, raw)
        except InvalidOptionValue:
            continue
        wanted[option_type].setdefault(normalize_option_value(value), value)
    if not wanted:
        return 0

    have = set(
        visible_options(workspace_id)
        .filter(type__in=list(wanted))
        .values_list("type", "normalized_value")
    )
    created_by = user if getattr(user, "is_authenticated", False) else None
    new = [
        WorkspaceICPOption(
            workspace_id=workspace_id,
            type=option_type,
            value=value,
            normalized_value=key,
            created_by=created_by,
        )
        for option_type, values in wanted.items()
        for key, value in values.items()
        if (option_type, key) not in have
    ]
    if new:
        WorkspaceICPOption.objects.bulk_create(new, ignore_conflicts=True)
    return len(new)


def _register_safely(workspace_id, pairs, user) -> None:
    # The option list is a convenience; never fail the save that fed it.
    try:
        register_values(workspace_id, pairs, user=user)
    except Exception:  # noqa: BLE001
        logger.exception("Could not register ICP dropdown values for %s", workspace_id)


def register_profile_options(profile, user=None) -> None:
    """Make every value saved on an ICP profile available in its dropdown."""
    pairs = [
        (option_type, value)
        for field, option_type in PROFILE_FIELD_OPTION_TYPES.items()
        for value in (getattr(profile, field, None) or [])
    ]
    _register_safely(profile.workspace_id, pairs, user)


def register_company_profile_options(company_profile, user=None) -> None:
    pairs = [
        (option_type, getattr(company_profile, field, "") or "")
        for field, option_type in COMPANY_PROFILE_FIELD_OPTION_TYPES.items()
    ]
    _register_safely(company_profile.workspace_id, pairs, user)


def seed_system_options(model=WorkspaceICPOption) -> int:
    """
    Create or refresh the system defaults. Idempotent. `model` lets data
    migrations pass their historical model. Returns how many rows were created.
    """
    created = 0
    for option_type, entries in SYSTEM_ICP_OPTIONS.items():
        existing = {
            o.normalized_value: o
            for o in model.objects.filter(workspace__isnull=True, type=option_type)
        }
        for index, entry in enumerate(entries):
            value, metadata = entry if isinstance(entry, tuple) else (entry, {})
            key = normalize_option_value(value)
            sort_order = (index + 1) * 10
            row = existing.get(key)
            if row is None:
                model.objects.create(
                    workspace=None,
                    type=option_type,
                    value=value,
                    normalized_value=key,
                    metadata=metadata,
                    sort_order=sort_order,
                )
                created += 1
            elif row.metadata != metadata or row.sort_order != sort_order or row.value != value:
                row.value, row.metadata, row.sort_order = value, metadata, sort_order
                row.save(update_fields=["value", "metadata", "sort_order", "updated_at"])
    return created
