"""RevenueCat IAP → workspace subscription sync."""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone as datetime_timezone
from typing import Any
from uuid import UUID

from django.conf import settings

from apps.billing.catalog import catalog_by_lookup_key
from apps.billing.services.stripe_service import ACTIVE_SUBSCRIPTION_STATUSES
from apps.users.services.plan_segment import PLAN_SEGMENT_INDIVIDUAL

logger = logging.getLogger(__name__)

# Mobile Store product ids → plan identity (also accept Stripe lookup_keys).
_PRODUCT_ALIASES: dict[str, dict[str, str]] = {
    'solo_monthly_usd': {
        'plan_tier': 'individual_solo',
        'plan_segment': PLAN_SEGMENT_INDIVIDUAL,
        'currency': 'USD',
        'lookup_key': 'individual_solo_usd_monthly',
    },
    'solo_annual_usd': {
        'plan_tier': 'individual_solo',
        'plan_segment': PLAN_SEGMENT_INDIVIDUAL,
        'currency': 'USD',
        'lookup_key': 'individual_solo_usd_yearly',
    },
}


def _olai_alias(tier: str, lookup_key: str) -> dict[str, str]:
    return {
        'plan_tier': tier,
        'plan_segment': PLAN_SEGMENT_INDIVIDUAL,
        'currency': '',
        'lookup_key': lookup_key,
    }


# Pana Olai store product ids (create these in App Store Connect / Play Console).
_PRODUCT_ALIASES.update(
    {
        'olai_starter_monthly': _olai_alias('individual_solo', 'individual_solo_usd_monthly'),
        'olai_starter_annual': _olai_alias('individual_solo', 'individual_solo_usd_yearly'),
        'olai_pro_monthly': _olai_alias('olai_pro', 'olai_pro_usd_monthly'),
        'olai_pro_annual': _olai_alias('olai_pro', 'olai_pro_usd_yearly'),
        'olai_team_monthly': _olai_alias('olai_team', 'olai_team_usd_monthly'),
        'olai_team_annual': _olai_alias('olai_team', 'olai_team_usd_yearly'),
    }
)

_OLAI_PLAN_TOKENS = (
    ('enterprise', 'olai_enterprise'),
    ('team', 'olai_team'),
    ('pro', 'olai_pro'),
    ('starter', 'individual_solo'),
    ('solo', 'individual_solo'),
)

GRANT_EVENT_TYPES = frozenset(
    {
        'INITIAL_PURCHASE',
        'RENEWAL',
        'PRODUCT_CHANGE',
        'UNCANCELLATION',
    }
)
# One-time AI credit packs (not a subscription).
CREDIT_PACK_EVENT_TYPES = frozenset({'NON_RENEWING_PURCHASE'})
_CREDIT_PACK_PRODUCT = re.compile(
    r'^(?:ai_credit_top_up|ai_credits|addon_credits)_(\d+)(?:_[a-z]+)?$',
    re.IGNORECASE,
)
# Whole tokens only, so "product" does not match "pro".
_PLAN_TOKENS = (
    ('elite', 'individual_elite'),
    ('lite', 'individual_lite'),
    ('solo', 'individual_solo'),
    ('pro', 'individual_pro'),
    ('host', 'individual_host'),
)
KEEP_ACCESS_EVENT_TYPES = frozenset({'CANCELLATION', 'BILLING_ISSUE'})
REVOKE_EVENT_TYPES = frozenset({'EXPIRATION'})


def is_revenuecat_configured() -> bool:
    return bool((getattr(settings, 'REVENUECAT_WEBHOOK_AUTH', '') or '').strip())


def _ms_to_aware_dt(value: Any):
    if value is None:
        return None
    try:
        ms = int(value)
    except (TypeError, ValueError):
        return None
    if ms <= 0:
        return None
    return datetime.fromtimestamp(ms / 1000.0, tz=datetime_timezone.utc)


def _empty_product() -> dict[str, str]:
    return {
        'plan_tier': '',
        'plan_segment': '',
        'currency': '',
        'lookup_key': '',
    }


def product_id_candidates(product_id: str) -> list[str]:
    """
    Store product id plus Play's `<subscription_id>:<base_plan_id>` pieces.

    RevenueCat sends Google Play subscription ids in that combined form.
    """
    key = (product_id or '').strip()
    if not key:
        return []
    seen: list[str] = []

    def add(value: str) -> None:
        raw = (value or '').strip()
        if raw and raw not in seen:
            seen.append(raw)

    add(key)
    if ':' in key:
        subscription_id, base_plan_id = key.split(':', 1)
        add(subscription_id)
        add(base_plan_id)
        add(f'{subscription_id.strip()}_{base_plan_id.strip()}')
    return seen


def _tier_from_store_tokens(product_id: str) -> str:
    tokens = [token for token in re.split(r'[^a-z0-9]+', product_id.lower()) if token]
    if 'olai' in tokens:
        # Olai store products: never fall through to the legacy "pro" tier.
        for token, tier in _OLAI_PLAN_TOKENS:
            if token in tokens:
                return tier
        return ''
    for token, tier in _PLAN_TOKENS:
        if token in tokens:
            return tier
    return ''


def credits_for_revenuecat_product(product_id: str) -> int | None:
    """Map a non-renewing store product to an AI credit amount."""
    from apps.billing.catalog import credits_for_pack_lookup_key

    for key in product_id_candidates(product_id):
        catalog_credits = credits_for_pack_lookup_key(key)
        if catalog_credits:
            return int(catalog_credits)
        match = _CREDIT_PACK_PRODUCT.match(key)
        if match:
            amount = int(match.group(1))
            return amount if amount > 0 else None
    return None


def resolve_product(product_id: str) -> dict[str, str]:
    """Map a RevenueCat product_id to plan_tier / segment / currency."""
    candidates = product_id_candidates(product_id)
    if not candidates:
        return _empty_product()

    catalog = catalog_by_lookup_key()
    for key in candidates:
        if key in _PRODUCT_ALIASES:
            return dict(_PRODUCT_ALIASES[key])
        row = catalog.get(key)
        if row:
            return {
                'plan_tier': row.plan_tier or '',
                'plan_segment': row.segment or PLAN_SEGMENT_INDIVIDUAL,
                'currency': row.currency or '',
                'lookup_key': row.lookup_key,
            }

    from apps.billing.entitlements.catalog import get_plan_definition

    for key in candidates:
        tier = _tier_from_store_tokens(key)
        if not tier:
            continue
        plan = get_plan_definition(tier)
        if plan.plan_tier == 'free':
            continue
        return {
            'plan_tier': plan.plan_tier,
            'plan_segment': plan.segment or PLAN_SEGMENT_INDIVIDUAL,
            'currency': '',
            'lookup_key': '',
        }

    logger.warning('revenuecat: unknown product_id=%s; leaving plan unchanged', product_id)
    return _empty_product()


def resolve_workspace_for_app_user_id(app_user_id: str):
    """
    Resolve workspace from RevenueCat app_user_id.

    Accepts either a workspace UUID or a user UUID (individual owner workspace).
    """
    from apps.workspaces.models import Workspace
    from django.contrib.auth import get_user_model

    raw = (app_user_id or '').strip()
    if not raw:
        return None

    existing = Workspace.objects.filter(revenuecat_app_user_id=raw).first()
    if existing:
        return existing

    try:
        uid = UUID(raw)
    except (ValueError, TypeError):
        return None

    workspace = Workspace.objects.filter(id=uid).first()
    if workspace:
        return workspace

    User = get_user_model()
    user = User.objects.filter(id=uid).first()
    if not user:
        return None

    # Prefer owned individual workspace; else newest owned workspace.
    owned = Workspace.objects.filter(owner=user).order_by('-created_at')
    individual = owned.filter(plan_segment=PLAN_SEGMENT_INDIVIDUAL).first()
    if individual:
        return individual
    return owned.first()


def inferred_billing_source(workspace) -> str:
    """
    Explicit billing_source, or infer from Stripe / RevenueCat ids for legacy rows.
    """
    current = (getattr(workspace, 'billing_source', None) or '').strip()
    if current:
        return current
    if (getattr(workspace, 'stripe_subscription_id', None) or '').strip():
        return 'stripe'
    if (getattr(workspace, 'revenuecat_app_user_id', None) or '').strip():
        return 'revenuecat'
    return ''


def revenuecat_access_is_current(workspace) -> bool:
    """
    True when RevenueCat still owns this workspace and the paid period has not ended.

    A later Stripe refresh must not reset that row to Free.
    """
    from django.utils import timezone

    from apps.workspaces.models import Workspace

    if inferred_billing_source(workspace) != Workspace.BILLING_SOURCE_REVENUECAT:
        return False
    period_end = getattr(workspace, 'subscription_current_period_end', None)
    if period_end is not None:
        if timezone.is_naive(period_end):
            period_end = timezone.make_aware(period_end, datetime_timezone.utc)
        return period_end > timezone.now()
    status_val = (getattr(workspace, 'subscription_status', None) or '').strip()
    return status_val in ACTIVE_SUBSCRIPTION_STATUSES


def app_user_id_candidates(event: dict) -> list[str]:
    """app_user_id, original id, then RevenueCat aliases (anonymous id merged after logIn)."""
    seen: list[str] = []

    def add(value: Any) -> None:
        raw = value.strip() if isinstance(value, str) else ''
        if raw and raw not in seen:
            seen.append(raw)

    add(event.get('app_user_id'))
    add(event.get('original_app_user_id'))
    aliases = event.get('aliases')
    if isinstance(aliases, list):
        for alias in aliases:
            add(alias)
    return seen


def other_source_is_active(workspace, source: str) -> bool:
    """True when workspace already has an active subscription from a different source."""
    status_val = (getattr(workspace, 'subscription_status', None) or '').strip()
    if status_val not in ACTIVE_SUBSCRIPTION_STATUSES:
        return False
    current = inferred_billing_source(workspace)
    if not current:
        return False
    return current != source


def sync_workspace_from_revenuecat_event(workspace, event: dict) -> str:
    """
    Apply a RevenueCat event dict to workspace billing fields.

    Returns a short disposition string for logging/tests:
    applied | ignored_other_source | ignored_unknown | noop
    """
    from apps.workspaces.models import Workspace

    event_type = (event.get('type') or '').strip().upper()
    if not event_type:
        return 'ignored_unknown'

    source = Workspace.BILLING_SOURCE_REVENUECAT
    product_id = (event.get('product_id') or '').strip()
    if event_type == 'PRODUCT_CHANGE':
        # product_id is the plan they left; new_product_id is the plan they bought.
        product_id = (event.get('new_product_id') or '').strip() or product_id
    app_user_id = (
        (event.get('app_user_id') or '').strip()
        or (event.get('original_app_user_id') or '').strip()
    )

    if event_type in CREDIT_PACK_EVENT_TYPES:
        return _grant_non_renewing_credits(
            workspace,
            event,
            product_id=product_id,
            app_user_id=app_user_id,
        )

    period_end = _ms_to_aware_dt(event.get('expiration_at_ms'))
    purchased_at = _ms_to_aware_dt(event.get('purchased_at_ms'))
    currency = (event.get('currency') or '').strip().upper()
    product = resolve_product(product_id)

    # Never let RC overwrite an active Stripe subscription (and vice versa for grants).
    if event_type in GRANT_EVENT_TYPES or event_type in KEEP_ACCESS_EVENT_TYPES:
        if other_source_is_active(workspace, source):
            logger.warning(
                'revenuecat: skip %s for workspace=%s — active billing_source=%s',
                event_type,
                workspace.id,
                workspace.billing_source,
            )
            return 'ignored_other_source'

    fields: dict[str, Any] = {}

    if app_user_id:
        fields['revenuecat_app_user_id'] = app_user_id[:128]

    # Remember which store owns the subscription (APP_STORE / PLAY_STORE) so the app can
    # tell the user where to cancel it.
    store = (event.get('store') or '').strip().upper()[:32]
    if store and event_type in GRANT_EVENT_TYPES | KEEP_ACCESS_EVENT_TYPES:
        metadata = dict(workspace.metadata or {})
        if metadata.get('revenuecat_store') != store:
            metadata['revenuecat_store'] = store
            fields['metadata'] = metadata

    if event_type in GRANT_EVENT_TYPES:
        fields['billing_source'] = source
        fields['subscription_status'] = 'active'
        fields['subscription_auto_renew'] = True
        if product['plan_tier']:
            fields['plan_tier'] = product['plan_tier'][:64]
        if product['plan_segment']:
            fields['plan_segment'] = product['plan_segment'][:32]
        if product_id:
            fields['billing_price_id'] = product_id[:255]
        cur = currency or product.get('currency') or ''
        if cur:
            fields['billing_currency'] = cur[:8]
        if period_end is not None:
            fields['subscription_current_period_end'] = period_end
        if event_type == 'INITIAL_PURCHASE' and purchased_at is not None:
            # No separate start field; trial_end unused for IAP.
            pass
        if event.get('period_type') == 'TRIAL' and period_end is not None:
            fields['subscription_status'] = 'trialing'
            fields['subscription_trial_end'] = period_end

    elif event_type == 'CANCELLATION':
        # Access continues until expiration_at_ms.
        fields['billing_source'] = source
        fields['subscription_auto_renew'] = False
        if (workspace.subscription_status or '').strip() not in ACTIVE_SUBSCRIPTION_STATUSES:
            fields['subscription_status'] = 'active'
        if period_end is not None:
            fields['subscription_current_period_end'] = period_end

    elif event_type == 'BILLING_ISSUE':
        fields['billing_source'] = source
        fields['subscription_status'] = 'past_due'
        if period_end is not None:
            fields['subscription_current_period_end'] = period_end

    elif event_type == 'EXPIRATION':
        current_source = (workspace.billing_source or '').strip()
        if current_source and current_source != source:
            logger.info(
                'revenuecat: ignore EXPIRATION for workspace=%s source=%s',
                workspace.id,
                current_source,
            )
            return 'ignored_other_source'
        fields['billing_source'] = ''
        fields['subscription_status'] = 'expired'
        fields['subscription_auto_renew'] = False
        fields['plan_tier'] = 'free'
        if period_end is not None:
            fields['subscription_current_period_end'] = period_end

    else:
        logger.info('revenuecat: unhandled event type=%s', event_type)
        return 'ignored_unknown'

    if not fields:
        return 'noop'

    Workspace.objects.filter(pk=workspace.pk).update(**fields)
    for k, v in fields.items():
        setattr(workspace, k, v)

    from apps.olai_lifecycle.services.signals import record_billing_signals

    record_billing_signals(workspace, source='revenuecat')
    return 'applied'


def _grant_non_renewing_credits(
    workspace,
    event: dict,
    *,
    product_id: str,
    app_user_id: str,
) -> str:
    """
    NON_RENEWING_PURCHASE is a one-time AI credit pack.

    Grant purchased-pool credits and leave the subscription plan unchanged.
    """
    from apps.billing.services.credits.credit_packs import grant_revenuecat_credit_pack
    from apps.workspaces.models import Workspace

    credits = credits_for_revenuecat_product(product_id)
    txn = (
        (event.get('transaction_id') or '').strip()
        or (event.get('original_transaction_id') or '').strip()
        or (event.get('id') or '').strip()
    )
    if not credits:
        logger.warning(
            'revenuecat: NON_RENEWING_PURCHASE unknown product_id=%s workspace=%s',
            product_id,
            workspace.id,
        )
        return 'ignored_unknown_pack'

    if app_user_id and not (workspace.revenuecat_app_user_id or '').strip():
        Workspace.objects.filter(pk=workspace.pk).update(
            revenuecat_app_user_id=app_user_id[:128]
        )
        workspace.revenuecat_app_user_id = app_user_id[:128]

    entry = grant_revenuecat_credit_pack(
        workspace=workspace,
        credits=credits,
        transaction_id=txn,
        product_id=product_id,
        metadata={
            'event_id': (event.get('id') or '')[:128],
            'store': (event.get('store') or '')[:32],
            'environment': (event.get('environment') or '')[:32],
        },
    )
    if entry is None:
        logger.info(
            'revenuecat: credit pack already granted txn=%s workspace=%s',
            txn,
            workspace.id,
        )
        return 'noop'
    return 'credits_granted'
