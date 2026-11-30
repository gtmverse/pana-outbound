"""Stripe Billing helpers and workspace sync from API payloads."""

from __future__ import annotations

import logging
from datetime import datetime, timezone as datetime_timezone
from typing import Any

from django.conf import settings

import stripe

from apps.billing.catalog import (
    catalog_by_lookup_key,
    credits_for_pack_lookup_key,
    is_credit_pack_lookup_key,
)

logger = logging.getLogger(__name__)

ACTIVE_SUBSCRIPTION_STATUSES = frozenset(
    {
        'active',
        'trialing',
        'past_due',
        'paused',
        # legacy Chargebee statuses still treated as active if present
        'in_trial',
        'non_renewing',
        'future',
    }
)


# Subscription / Checkout metadata key: the subscription a Checkout plan switch replaces.
REPLACES_SUBSCRIPTION_META_KEY = 'replaces_subscription_id'


def is_stripe_configured() -> bool:
    return bool((getattr(settings, 'STRIPE_SECRET_KEY', '') or '').strip())


def _configure() -> None:
    if not is_stripe_configured():
        raise RuntimeError('Stripe is not configured (STRIPE_SECRET_KEY).')
    stripe.api_key = settings.STRIPE_SECRET_KEY


def list_offerable_lookup_keys() -> list[str]:
    keys = [
        x.strip()
        for x in (getattr(settings, 'STRIPE_PRICE_LOOKUP_KEYS', None) or [])
        if x and str(x).strip()
    ]
    return keys or ['team_business_usd_monthly']


def default_lookup_key() -> str:
    return list_offerable_lookup_keys()[0]


def is_checkoutable_lookup_key(key: str) -> bool:
    """
    Allow env-configured offerable keys, or any recurring catalog plan
    (individual Starter/Lite/Pro/Elite and team tiers).
    """
    key = (key or '').strip()
    if not key:
        return False
    if key in set(list_offerable_lookup_keys()):
        return True
    row = catalog_by_lookup_key().get(key)
    if not row:
        return False
    return (
        row.price_type == 'recurring'
        and row.segment in ('individual', 'team')
    )


def checkout_trial_days(workspace, lookup_key: str) -> int:
    """
    Free-trial days for a new subscription checkout.

    The price's `trial_days` CSV column wins (none set today — no plan has a trial);
    otherwise STRIPE_TRIAL_DAYS. A workspace that already had a subscription or
    a trial gets no second trial.
    """
    if workspace is not None and (
        (getattr(workspace, 'stripe_subscription_id', '') or '').strip()
        or getattr(workspace, 'subscription_trial_end', None)
    ):
        return 0
    row = catalog_by_lookup_key().get((lookup_key or '').strip())
    if row is not None and row.trial_days is not None:
        return max(int(row.trial_days), 0)
    return max(int(getattr(settings, 'STRIPE_TRIAL_DAYS', 0) or 0), 0)


def _ts_to_aware_dt(value: Any):
    if value is None:
        return None
    try:
        ts = int(value)
    except (TypeError, ValueError):
        return None
    if ts <= 0:
        return None
    return datetime.fromtimestamp(ts, tz=datetime_timezone.utc)


def _subscription_period_ts(sub: Any, field: str) -> int:
    """
    Billing-period timestamp (``current_period_end`` / ``current_period_start``).

    Stripe API 2025-03-31.basil+ moved these from the Subscription onto each
    subscription item; older AP I versions keep them top-level. Read both.
    """
    def _get(obj: Any, key: str) -> Any:
        if isinstance(obj, dict):
            return obj.get(key)
        return getattr(obj, key, None)

    def _as_int(value: Any) -> int:
        try:
            return int(value or 0)
        except (TypeError, ValueError):
            return 0

    top = _as_int(_get(sub, field))
    if top > 0:
        return top
    items = _get(sub, 'items')
    data = _get(items, 'data') if items is not None else None
    values = [
        _as_int(_get(it, field))
        for it in (data if isinstance(data, list) else [])
        if it is not None
    ]
    values = [v for v in values if v > 0]
    if not values:
        return 0
    # Items on one subscription share a period; be defensive and take the
    # soonest end / latest start.
    return min(values) if field.endswith('_end') else max(values)


def resolve_price_id(lookup_or_price_id: str) -> str:
    """
    Resolve a Stripe Price id from either a price_… id or a catalog lookup_key.
    """
    _configure()
    key = (lookup_or_price_id or '').strip()
    if not key:
        key = default_lookup_key()
    if key.startswith('price_'):
        return key

    prices = stripe.Price.list(lookup_keys=[key], active=True, limit=1)
    data = list(prices.data or [])
    if not data:
        raise ValueError(f'Unknown Stripe price lookup_key: {key}')
    return str(data[0].id)


def _stripe_id(obj: Any) -> str:
    if isinstance(obj, dict):
        return str(obj.get('id') or '').strip()
    return str(getattr(obj, 'id', '') or '').strip()


def _customers_for_email(email: str) -> list[Any]:
    """Active Stripe customers with this email (newest first)."""
    listed = stripe.Customer.list(email=email, limit=100)
    data = list(getattr(listed, 'data', None) or [])
    return [c for c in data if not getattr(c, 'deleted', False) and _stripe_id(c)]


def _customer_with_promotion_code(customer_ids: list[str]) -> str:
    """
    Customer a restricted promotion code is assigned to.

    Checkout rejects those codes unless the session uses that exact customer.
    """
    for cid in customer_ids:
        promos = stripe.PromotionCode.list(customer=cid, active=True, limit=1)
        if list(getattr(promos, 'data', None) or []):
            return cid
    return ''


def _remember_stripe_customer(workspace, customer_id: str) -> str:
    cid = (customer_id or '').strip()
    if not cid:
        return ''
    if (workspace.stripe_customer_id or '').strip() != cid:
        from apps.workspaces.models import Workspace

        Workspace.objects.filter(pk=workspace.pk).update(stripe_customer_id=cid)
        workspace.stripe_customer_id = cid
    return cid


def ensure_stripe_customer(*, workspace, billing_email: str, billing_name: str) -> str:
    """
    Return the Stripe customer id for this checkout.

    Reuses an existing customer with the same email so promotion codes
    restricted to that customer are accepted. A brand-new customer is
    created only when Stripe has none for the email.
    """
    _configure()
    existing = (workspace.stripe_customer_id or '').strip()
    email = (billing_email or '').strip()
    matches = _customers_for_email(email) if email else []
    match_ids = [_stripe_id(c) for c in matches]

    chosen = ''
    if len(match_ids) == 1:
        chosen = match_ids[0]
    elif len(match_ids) > 1:
        # Prefer the customer the coupon was assigned to, then the one we
        # already stored, then the oldest record (dashboard customer).
        chosen = (
            _customer_with_promotion_code(match_ids)
            or (existing if existing in match_ids else '')
            or match_ids[-1]
        )
    elif existing:
        chosen = existing

    if chosen:
        return _remember_stripe_customer(workspace, chosen)

    customer = stripe.Customer.create(
        email=email or billing_email,
        name=(billing_name or workspace.name or email or billing_email)[:256],
        metadata={
            'workspace_id': str(workspace.id),
            'workspace_name': (workspace.name or '')[:200],
        },
    )
    return _remember_stripe_customer(workspace, _stripe_id(customer))


def _replaces_subscription_id(obj: Any) -> str:
    meta = obj.get('metadata') if isinstance(obj, dict) else getattr(obj, 'metadata', None)
    if not meta:
        return ''
    try:
        value = meta.get(REPLACES_SUBSCRIPTION_META_KEY)
    except AttributeError:
        return ''
    return (value or '').strip() if isinstance(value, str) else ''


def _is_stale_subscription_event(
    workspace,
    *,
    sub_id: str,
    status: str,
    replaces_sub_id: str,
) -> bool:
    """
    True when ``sub_id`` is not the workspace's current subscription and must
    not overwrite it.

    After a Checkout plan switch the old subscription is cancelled; its
    ``customer.subscription.deleted`` event would otherwise reset the workspace
    to Free. A different subscription only takes over when the workspace has
    no active one, or when it is the paid replacement of the current one.
    """
    current = (getattr(workspace, 'stripe_subscription_id', None) or '').strip()
    if not sub_id or not current or sub_id == current:
        return False
    current_status = (getattr(workspace, 'subscription_status', None) or '').strip()
    if current_status not in ACTIVE_SUBSCRIPTION_STATUSES:
        return False
    return not (
        replaces_sub_id == current and status in ACTIVE_SUBSCRIPTION_STATUSES
    )


def sync_workspace_from_subscription(
    workspace,
    subscription: Any,
    *,
    customer_id: str | None = None,
) -> None:
    """Apply Stripe Subscription fields to workspace (partial update)."""
    from apps.workspaces.models import Workspace

    if subscription is None:
        return

    if isinstance(subscription, dict):
        sub = subscription
    else:
        sub = subscription.to_dict() if hasattr(subscription, 'to_dict') else dict(subscription)

    sub_id = (sub.get('id') or '').strip()
    status = (sub.get('status') or '').strip()
    cust = (customer_id or sub.get('customer') or '').strip()
    if isinstance(cust, dict):
        cust = (cust.get('id') or '').strip()

    # Do not let a Stripe refresh reset a RevenueCat period that has not ended.
    from apps.billing.services.revenuecat_service import (
        inferred_billing_source,
        revenuecat_access_is_current,
    )

    current_source = inferred_billing_source(workspace)
    if revenuecat_access_is_current(workspace):
        logger.warning(
            'stripe: skip subscription sync for workspace=%s — RevenueCat period still current',
            workspace.id,
        )
        return

    previous_sub_id = (getattr(workspace, 'stripe_subscription_id', None) or '').strip()
    replaces_sub_id = _replaces_subscription_id(sub)
    if _is_stale_subscription_event(
        workspace,
        sub_id=sub_id,
        status=status,
        replaces_sub_id=replaces_sub_id,
    ):
        logger.info(
            'stripe: skip sync of non-current subscription=%s status=%s workspace=%s (current=%s)',
            sub_id,
            status,
            workspace.pk,
            previous_sub_id,
        )
        return
    is_replacement = bool(
        sub_id
        and previous_sub_id
        and sub_id != previous_sub_id
        and replaces_sub_id == previous_sub_id
        and status in ACTIVE_SUBSCRIPTION_STATUSES
    )

    price_id = ''
    currency = ''
    lookup_key = ''
    plan_tier_meta = ''
    items = sub.get('items') or {}
    item_data = items.get('data') if isinstance(items, dict) else None
    if isinstance(item_data, list) and item_data:
        first = item_data[0] or {}
        price = first.get('price') if isinstance(first, dict) else None
        if isinstance(price, str):
            price_id = price
        elif isinstance(price, dict):
            price_id = (price.get('id') or '').strip()
            currency = (price.get('currency') or '').strip().upper()
            lookup_key = (price.get('lookup_key') or '').strip()
            meta = price.get('metadata') or {}
            if isinstance(meta, dict):
                plan_tier_meta = (meta.get('plan_tier') or '').strip()

    from apps.billing.entitlements.catalog import (
        FREE_TIER,
        get_plan_definition,
        plan_tier_from_lookup_or_price_meta,
    )

    # Portal "cancel at period end" / "Don't cancel" flips this flag while
    # status stays active|trialing. Stripe sends customer.subscription.updated.
    cancel_at_period_end = bool(sub.get('cancel_at_period_end'))

    fields: dict[str, Any] = {}
    if cust:
        fields['stripe_customer_id'] = str(cust)[:128]
    if status:
        fields['subscription_status'] = str(status)[:32]
        if status in ACTIVE_SUBSCRIPTION_STATUSES:
            fields['billing_source'] = Workspace.BILLING_SOURCE_STRIPE
            # False while scheduled to cancel; True again after "Don't cancel".
            fields['subscription_auto_renew'] = not cancel_at_period_end
        elif status in ('canceled', 'unpaid', 'incomplete_expired'):
            if current_source in ('', Workspace.BILLING_SOURCE_STRIPE):
                fields['billing_source'] = ''
                fields['subscription_auto_renew'] = False
    if currency:
        fields['billing_currency'] = currency[:8]

    trial_end = _ts_to_aware_dt(sub.get('trial_end'))
    period_end = _ts_to_aware_dt(_subscription_period_ts(sub, 'current_period_end'))
    if period_end is not None:
        fields['subscription_current_period_end'] = period_end

    # Plan identity for entitlements
    status_l = (status or '').strip().lower()
    terminal = status_l in ('canceled', 'cancelled', 'unpaid', 'incomplete_expired', '')
    if terminal:
        fields['plan_tier'] = FREE_TIER
        fields['plan_segment'] = 'individual'
        fields['billing_price_id'] = ''
        fields['subscription_trial_end'] = None
        fields['stripe_subscription_id'] = ''
        if current_source in ('', Workspace.BILLING_SOURCE_STRIPE):
            fields['billing_source'] = ''
            fields['subscription_auto_renew'] = False
    else:
        if sub_id:
            fields['stripe_subscription_id'] = str(sub_id)[:128]
        if price_id:
            fields['billing_price_id'] = str(price_id)[:255]
        if trial_end is not None:
            fields['subscription_trial_end'] = trial_end
        elif 'trial_end' in sub and sub.get('trial_end') is None:
            fields['subscription_trial_end'] = None
        tier = plan_tier_from_lookup_or_price_meta(
            lookup_key=lookup_key,
            plan_tier_meta=plan_tier_meta,
            price_id=price_id or lookup_key,
        )
        # If we only have price_… id with no metadata, keep existing tier when set
        if tier == FREE_TIER and price_id.startswith('price_') and not lookup_key and not plan_tier_meta:
            existing_tier = (getattr(workspace, 'plan_tier', None) or '').strip()
            if existing_tier and existing_tier != FREE_TIER:
                tier = existing_tier
        plan_def = get_plan_definition(tier)
        fields['plan_tier'] = plan_def.plan_tier
        fields['plan_segment'] = plan_def.segment

    if not fields:
        return

    Workspace.objects.filter(pk=workspace.pk).update(**fields)
    for k, v in fields.items():
        setattr(workspace, k, v)

    if is_replacement:
        # The old subscription's scheduled downgrade no longer applies.
        _set_pending_plan_change(workspace, None)
        try:
            cancel_replaced_subscription(
                old_subscription_id=previous_sub_id,
                new_subscription_id=sub_id,
            )
        except Exception:
            # checkout.session.completed retries the cancel (webhook re-delivery).
            logger.exception(
                'stripe: cancel replaced subscription=%s failed workspace=%s',
                previous_sub_id,
                workspace.pk,
            )
    elif not terminal:
        _clear_pending_if_applied(workspace, fields.get('plan_tier') or '')

    from apps.olai_lifecycle.services.signals import record_billing_signals

    record_billing_signals(workspace, source='stripe')

    # Grant / top-up plan AI credits for the current period after tier sync.
    if not terminal:
        try:
            from apps.billing.services.credits.grants import ensure_period_credit_grant

            ensure_period_credit_grant(workspace)
        except Exception:
            logger.exception(
                'ensure_period_credit_grant failed after subscription sync workspace=%s',
                workspace.pk,
            )


def clear_workspace_stripe_subscription(workspace) -> None:
    """Reset Stripe subscription fields to Free (keep customer id for re-purchase)."""
    from apps.billing.entitlements.catalog import FREE_TIER
    from apps.billing.services.revenuecat_service import revenuecat_access_is_current
    from apps.workspaces.models import Workspace

    if revenuecat_access_is_current(workspace):
        logger.info(
            'stripe: keep RevenueCat subscription for workspace=%s; Stripe sub is missing',
            workspace.pk,
        )
        return

    fields = {
        'stripe_subscription_id': '',
        'subscription_status': 'canceled',
        'plan_tier': FREE_TIER,
        'plan_segment': 'individual',
        'billing_price_id': '',
        'subscription_trial_end': None,
        'subscription_auto_renew': False,
        'billing_source': '',
    }
    Workspace.objects.filter(pk=workspace.pk).update(**fields)
    for k, v in fields.items():
        setattr(workspace, k, v)


def refresh_workspace_subscription_from_stripe(workspace) -> None:
    """
    Pull the latest Stripe subscription for this workspace and sync local fields.

    Used so Billing self-heals when a cancel/delete webhook was missed, and so
    abandoning Checkout (which does not cancel an existing sub) still shows truth.
    """
    if not is_stripe_configured():
        return

    sub_id = (getattr(workspace, 'stripe_subscription_id', None) or '').strip()
    cust_id = (getattr(workspace, 'stripe_customer_id', None) or '').strip()
    if not sub_id and not cust_id:
        return

    _configure()
    sub_obj = None

    if sub_id:
        try:
            sub_obj = stripe.Subscription.retrieve(sub_id)
        except stripe.error.InvalidRequestError:
            logger.info(
                'stripe: subscription %s missing for workspace=%s',
                sub_id,
                workspace.pk,
            )
            sub_obj = None
            # The stored id is gone; let the customer's best subscription take over.
            workspace.stripe_subscription_id = ''
        except Exception:
            logger.exception(
                'stripe: retrieve subscription failed workspace=%s sub=%s',
                workspace.pk,
                sub_id,
            )
            return

    if sub_obj is None and cust_id:
        try:
            listed = stripe.Subscription.list(
                customer=cust_id,
                status='all',
                limit=10,
            )
            rows = list(listed.data or [])
        except Exception:
            logger.exception(
                'stripe: list subscriptions failed workspace=%s customer=%s',
                workspace.pk,
                cust_id,
            )
            return

        def _rank(s) -> tuple:
            st = (getattr(s, 'status', None) or '').strip()
            active = 0 if st in ACTIVE_SUBSCRIPTION_STATUSES else 1
            created = -(int(getattr(s, 'created', 0) or 0))
            return (active, created)

        rows.sort(key=_rank)
        sub_obj = rows[0] if rows else None

    if sub_obj is None:
        clear_workspace_stripe_subscription(workspace)
        return

    status = (getattr(sub_obj, 'status', None) or '').strip()
    if status in ('canceled', 'incomplete_expired'):
        sync_workspace_from_subscription(workspace, sub_obj, customer_id=cust_id)
        return

    sync_workspace_from_subscription(workspace, sub_obj, customer_id=cust_id)


def maybe_refresh_workspace_subscription(workspace) -> None:
    """Best-effort Stripe refresh on Billing load (self-heal missed cancel webhooks)."""
    if not is_stripe_configured():
        return
    if not (
        (getattr(workspace, 'stripe_subscription_id', None) or '').strip()
        or (getattr(workspace, 'stripe_customer_id', None) or '').strip()
    ):
        return
    try:
        refresh_workspace_subscription_from_stripe(workspace)
    except Exception:
        logger.exception(
            'maybe_refresh_workspace_subscription failed workspace=%s',
            workspace.pk,
        )


def create_checkout_session(
    *,
    workspace,
    billing_email: str,
    billing_name: str,
    price_lookup_or_id: str | None,
    success_url: str | None = None,
    cancel_url: str | None = None,
    return_url: str | None = None,
    skip_trial: bool = False,
    ui_mode: str = 'hosted',
    replaces_subscription_id: str = '',
) -> dict[str, Any]:
    """
    Create a Stripe Checkout Session.

    ui_mode:
      - ``hosted`` (default): redirect Checkout; returns ``checkout_url``.
      - ``embedded``: in-app Embedded Checkout; returns ``client_secret``.

    ``replaces_subscription_id``: plan switch through Checkout. The new
    subscription carries this id in its metadata; once it is paid, the old
    subscription is cancelled (see ``cancel_replaced_subscription``).
    """
    _configure()
    mode = (ui_mode or 'hosted').strip().lower()
    if mode not in ('hosted', 'embedded'):
        raise ValueError('Invalid checkout ui_mode.')

    key = (price_lookup_or_id or '').strip() or default_lookup_key()
    # Allow either lookup key or raw price id that maps from an offerable key
    if key.startswith('price_'):
        price_id = key
    else:
        if not is_checkoutable_lookup_key(key):
            raise ValueError('Unknown plan price.')
        price_id = resolve_price_id(key)

    customer_id = ensure_stripe_customer(
        workspace=workspace,
        billing_email=billing_email,
        billing_name=billing_name,
    )

    replaces = (replaces_subscription_id or '').strip()
    trial_days = 0 if (skip_trial or replaces) else checkout_trial_days(workspace, key)
    meta: dict[str, str] = {'workspace_id': str(workspace.id)}
    if replaces:
        meta[REPLACES_SUBSCRIPTION_META_KEY] = replaces
    subscription_data: dict[str, Any] = {
        'metadata': dict(meta),
    }
    if trial_days > 0:
        subscription_data['trial_period_days'] = trial_days

    common: dict[str, Any] = {
        'mode': 'subscription',
        'customer': customer_id,
        'line_items': [{'price': price_id, 'quantity': 1}],
        'client_reference_id': str(workspace.id),
        'metadata': dict(meta),
        'subscription_data': subscription_data,
        'allow_promotion_codes': True,
    }

    publishable = (getattr(settings, 'STRIPE_PUBLISHABLE_KEY', '') or '').strip()

    if mode == 'embedded':
        ret = (return_url or '').strip()
        if not ret:
            raise ValueError('return_url is required for embedded checkout.')
        session = stripe.checkout.Session.create(
            **common,
            ui_mode='embedded',
            return_url=ret,
        )
        secret = getattr(session, 'client_secret', None)
        if not secret:
            raise RuntimeError('Stripe did not return a Checkout client_secret.')
        if not publishable:
            raise RuntimeError('STRIPE_PUBLISHABLE_KEY is not configured.')
        return {
            'ui_mode': 'embedded',
            'client_secret': str(secret),
            'session_id': str(session.id),
            'publishable_key': publishable,
        }

    if not success_url or not cancel_url:
        raise ValueError('success_url and cancel_url are required for hosted checkout.')
    session = stripe.checkout.Session.create(
        **common,
        success_url=success_url,
        cancel_url=cancel_url,
    )
    url = session.url
    if not url:
        raise RuntimeError('Stripe did not return a Checkout URL.')
    return {
        'ui_mode': 'hosted',
        'checkout_url': str(url),
        'session_id': str(session.id),
    }


def create_credit_pack_checkout_session(
    *,
    workspace,
    billing_email: str,
    billing_name: str,
    price_lookup_or_id: str,
    success_url: str,
    cancel_url: str,
) -> dict[str, Any]:
    """
    Hosted Checkout for a one-time AI credit pack (mode=payment).

    Metadata on the session carries workspace_id + credits for webhook grant.
    """
    _configure()
    key = (price_lookup_or_id or '').strip()
    if not key:
        raise ValueError('Credit pack lookup_key is required.')

    credits = None
    if key.startswith('price_'):
        price_id = key
        # Resolve credits from Stripe price metadata when raw price id is used.
        price_obj = stripe.Price.retrieve(price_id)
        meta = getattr(price_obj, 'metadata', None) or {}
        if hasattr(meta, 'to_dict'):
            meta = meta.to_dict()
        raw_credits = (meta or {}).get('ai_credits') or ''
        try:
            credits = int(raw_credits)
        except (TypeError, ValueError):
            credits = None
        lookup_key = (meta or {}).get('lookup_key') or key
    else:
        if not is_credit_pack_lookup_key(key):
            raise ValueError('Unknown credit pack.')
        credits = credits_for_pack_lookup_key(key)
        lookup_key = key
        price_id = resolve_price_id(key)

    if not credits or credits <= 0:
        raise ValueError('Credit pack is missing ai_credits metadata.')

    customer_id = ensure_stripe_customer(
        workspace=workspace,
        billing_email=billing_email,
        billing_name=billing_name,
    )

    session = stripe.checkout.Session.create(
        mode='payment',
        customer=customer_id,
        line_items=[{'price': price_id, 'quantity': 1}],
        client_reference_id=str(workspace.id),
        metadata={
            'workspace_id': str(workspace.id),
            'kind': 'credit_pack',
            'lookup_key': str(lookup_key)[:128],
            'ai_credits': str(credits),
        },
        payment_intent_data={
            'metadata': {
                'workspace_id': str(workspace.id),
                'kind': 'credit_pack',
                'lookup_key': str(lookup_key)[:128],
                'ai_credits': str(credits),
            },
        },
        success_url=success_url,
        cancel_url=cancel_url,
        allow_promotion_codes=True,
    )
    url = session.url
    if not url:
        raise RuntimeError('Stripe did not return a Checkout URL.')
    return {
        'ui_mode': 'hosted',
        'checkout_url': str(url),
        'session_id': str(session.id),
        'credits': credits,
        'lookup_key': lookup_key,
    }


def _session_as_dict(session: Any) -> dict[str, Any]:
    if isinstance(session, dict):
        return session
    if hasattr(session, 'to_dict'):
        return session.to_dict()
    return dict(session)


def fulfill_credit_pack_checkout_session(
    *,
    workspace,
    session_id: str,
) -> dict[str, Any]:
    """
    Verify a paid Checkout session with Stripe and grant pack credits.

    Safe to call from webhooks and from the post-checkout return URL
    (idempotent on session id).
    """
    from apps.billing.services.credits.credit_packs import grant_stripe_credit_pack
    from apps.billing.services.credits.queries import get_workspace_credit_balance

    _configure()
    sid = (session_id or '').strip()
    if not sid:
        raise ValueError('session_id is required.')
    if workspace is None:
        raise ValueError('Workspace is required.')

    session = _session_as_dict(stripe.checkout.Session.retrieve(sid))
    mode = (session.get('mode') or '').strip()
    if mode != 'payment':
        raise ValueError('Checkout session is not a one-time payment.')

    payment_status = (session.get('payment_status') or '').strip()
    if payment_status not in ('paid', 'no_payment_required'):
        raise ValueError(f'Payment not completed (status={payment_status or "unknown"}).')

    meta = session.get('metadata') or {}
    if not isinstance(meta, dict):
        meta = {}
    kind = (meta.get('kind') or '').strip()
    lookup_key = (meta.get('lookup_key') or '').strip()
    if kind != 'credit_pack' and not lookup_key.startswith('addon_credits_'):
        raise ValueError('Checkout session is not a credit pack purchase.')

    session_workspace = (
        (meta.get('workspace_id') or '').strip()
        or (session.get('client_reference_id') or '').strip()
    )
    if session_workspace and str(session_workspace) != str(workspace.id):
        raise ValueError('Checkout session does not belong to this workspace.')

    customer_id = session.get('customer') or ''
    if isinstance(customer_id, dict):
        customer_id = customer_id.get('id') or ''
    if customer_id and not (workspace.stripe_customer_id or '').strip():
        from apps.workspaces.models import Workspace

        Workspace.objects.filter(pk=workspace.pk).update(
            stripe_customer_id=str(customer_id)[:128]
        )
        workspace.stripe_customer_id = str(customer_id)[:128]

    credits = 0
    raw = (meta.get('ai_credits') or '').strip()
    try:
        credits = int(raw)
    except (TypeError, ValueError):
        credits = 0
    if credits <= 0 and lookup_key:
        credits = int(credits_for_pack_lookup_key(lookup_key) or 0)
    if credits <= 0:
        raise ValueError('Credit pack amount missing on checkout session.')

    entry = grant_stripe_credit_pack(
        workspace=workspace,
        credits=credits,
        checkout_session_id=sid,
        lookup_key=lookup_key,
        metadata={'payment_status': payment_status, 'fulfilled_via': 'confirm'},
    )
    return {
        'ok': True,
        'credits': credits,
        'lookup_key': lookup_key,
        'session_id': sid,
        'already_granted': entry is not None
        and str(getattr(entry, 'idempotency_key', '')) == f'stripe_credit_pack:{sid}',
        'balance': get_workspace_credit_balance(workspace.id),
    }


PENDING_PLAN_META_KEY = 'billing_pending_plan'


def _obj_get(obj: Any, key: str, default=None):
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


def _subscription_payload(sub: Any) -> dict[str, Any]:
    if isinstance(sub, dict):
        return sub
    if hasattr(sub, 'to_dict'):
        return sub.to_dict()
    return dict(sub)


def get_pending_plan_change(workspace) -> dict[str, Any] | None:
    meta = getattr(workspace, 'metadata', None) or {}
    if not isinstance(meta, dict):
        return None
    pending = meta.get(PENDING_PLAN_META_KEY)
    return pending if isinstance(pending, dict) and pending.get('plan_tier') else None


def _set_pending_plan_change(workspace, pending: dict[str, Any] | None) -> None:
    from apps.workspaces.models import Workspace

    meta = dict(getattr(workspace, 'metadata', None) or {})
    if pending:
        meta[PENDING_PLAN_META_KEY] = pending
    else:
        meta.pop(PENDING_PLAN_META_KEY, None)
    Workspace.objects.filter(pk=workspace.pk).update(metadata=meta)
    workspace.metadata = meta


def _clear_pending_if_applied(workspace, plan_tier: str) -> None:
    pending = get_pending_plan_change(workspace)
    if not pending:
        return
    from apps.billing.entitlements.catalog import normalize_plan_tier

    if normalize_plan_tier(plan_tier) == normalize_plan_tier(pending.get('plan_tier')):
        _set_pending_plan_change(workspace, None)


def _release_subscription_schedule(schedule_id: str | None) -> None:
    sid = (schedule_id or '').strip()
    if not sid:
        return
    try:
        stripe.SubscriptionSchedule.release(sid)
    except stripe.error.InvalidRequestError as e:
        logger.info('stripe: release schedule %s skipped: %s', sid, e)


def _first_subscription_item(sub: dict[str, Any]) -> dict[str, Any]:
    items = sub.get('items') or {}
    data = items.get('data') if isinstance(items, dict) else None
    if isinstance(data, list) and data:
        first = data[0]
        return first if isinstance(first, dict) else {}
    return {}


def change_subscription_plan(*, workspace, lookup_key: str) -> dict[str, Any]:
    """
    Change an existing Stripe subscription plan.

    - Upgrade (higher tier): immediate price change + Stripe prorations.
    - Downgrade (lower tier): Subscription Schedule applies at period/trial end;
      current entitlements stay until then.
    - Same plan: clears a pending scheduled downgrade if present.
    """
    from apps.billing.entitlements.catalog import (
        FREE_TIER,
        get_plan_definition,
        normalize_plan_tier,
        plan_tier_from_lookup_or_price_meta,
        plan_tier_rank,
    )

    key = (lookup_key or '').strip()
    if not key:
        raise ValueError('lookup_key is required.')
    if not is_checkoutable_lookup_key(key):
        raise ValueError('Unknown or non-checkoutable plan price.')

    status = (getattr(workspace, 'subscription_status', None) or '').strip()
    if status not in ACTIVE_SUBSCRIPTION_STATUSES:
        raise ValueError('No active subscription to change. Start checkout first.')

    sub_id = (getattr(workspace, 'stripe_subscription_id', None) or '').strip()
    if not sub_id:
        raise ValueError('No Stripe subscription on this workspace.')

    _configure()
    sub_obj = stripe.Subscription.retrieve(
        sub_id,
        expand=['items.data.price'],
    )
    sub = _subscription_payload(sub_obj)
    if (sub.get('status') or '').strip() not in ACTIVE_SUBSCRIPTION_STATUSES:
        raise ValueError('Stripe subscription is not active.')

    item = _first_subscription_item(sub)
    item_id = (item.get('id') or '').strip()
    if not item_id:
        raise ValueError('Subscription has no line items to update.')

    price = item.get('price') if isinstance(item.get('price'), dict) else {}
    current_price_id = (price.get('id') or getattr(workspace, 'billing_price_id', '') or '').strip()
    current_lookup = (price.get('lookup_key') or '').strip()
    current_meta_tier = ''
    meta = price.get('metadata') or {}
    if isinstance(meta, dict):
        current_meta_tier = (meta.get('plan_tier') or '').strip()

    current_tier = normalize_plan_tier(
        getattr(workspace, 'plan_tier', None)
        or plan_tier_from_lookup_or_price_meta(
            lookup_key=current_lookup,
            plan_tier_meta=current_meta_tier,
            price_id=current_price_id,
        )
    )
    target_tier = plan_tier_from_lookup_or_price_meta(lookup_key=key)
    target_tier = normalize_plan_tier(target_tier)
    if target_tier in (FREE_TIER, 'team_enterprise', 'olai_enterprise'):
        raise ValueError('This plan cannot be selected via in-app change.')

    target_price_id = resolve_price_id(key)
    target_def = get_plan_definition(target_tier)
    current_rank = plan_tier_rank(current_tier)
    target_rank = plan_tier_rank(target_tier)

    schedule_id = sub.get('schedule') or ''
    if isinstance(schedule_id, dict):
        schedule_id = schedule_id.get('id') or ''
    schedule_id = str(schedule_id or '').strip()

    trials_enabled = int(getattr(settings, 'STRIPE_TRIAL_DAYS', 0) or 0) > 0
    is_trialing = (sub.get('status') or '').strip() == 'trialing'
    was_canceling = bool(sub.get('cancel_at_period_end'))

    # Same tier: cancel a pending scheduled downgrade if any; also end a stale
    # trial when trials are disabled (legacy subs created with STRIPE_TRIAL_DAYS=14).
    if target_tier == current_tier and target_price_id == current_price_id:
        if schedule_id or get_pending_plan_change(workspace) or was_canceling:
            _release_subscription_schedule(schedule_id)
            _set_pending_plan_change(workspace, None)
            keep_kwargs: dict[str, Any] = {'expand': ['items.data.price']}
            if was_canceling:
                keep_kwargs['cancel_at_period_end'] = False
            if is_trialing and not trials_enabled:
                keep_kwargs['trial_end'] = 'now'
                keep_kwargs['payment_behavior'] = 'error_if_incomplete'
            if len(keep_kwargs) > 1:
                refreshed = stripe.Subscription.modify(sub_id, **keep_kwargs)
            else:
                refreshed = stripe.Subscription.retrieve(
                    sub_id, expand=['items.data.price']
                )
            sync_workspace_from_subscription(workspace, refreshed)
            action = 'trial_ended' if keep_kwargs.get('trial_end') == 'now' else 'cancelled_pending'
            if was_canceling and action == 'cancelled_pending':
                action = 'cancellation_removed'
            return {
                'ok': True,
                'action': action,
                'plan_tier': current_tier,
                'label': get_plan_definition(current_tier).label,
                'effective': 'immediate',
                'cancellation_removed': was_canceling,
            }
        if is_trialing and not trials_enabled:
            ended = stripe.Subscription.modify(
                sub_id,
                trial_end='now',
                cancel_at_period_end=False,
                payment_behavior='error_if_incomplete',
                expand=['items.data.price'],
            )
            sync_workspace_from_subscription(workspace, ended)
            return {
                'ok': True,
                'action': 'trial_ended',
                'plan_tier': current_tier,
                'label': get_plan_definition(current_tier).label,
                'effective': 'immediate',
                'cancellation_removed': was_canceling,
            }
        return {
            'ok': True,
            'action': 'noop',
            'plan_tier': current_tier,
            'label': get_plan_definition(current_tier).label,
            'effective': 'immediate',
        }

    period_end = _subscription_period_ts(sub, 'current_period_end')
    trial_end = int(sub.get('trial_end') or 0)
    effective_ts = trial_end if (is_trialing and trial_end > 0) else period_end
    if effective_ts <= 0:
        raise ValueError('Could not determine subscription period end.')

    if target_rank >= current_rank:
        # Upgrade (or lateral price change): apply now with prorations.
        # Stripe keeps trial_end across price changes — end it when trials are off
        # so upgrades become paid immediately instead of staying "Trial".
        # Also resume auto-renew if the sub was scheduled to cancel.
        if schedule_id:
            _release_subscription_schedule(schedule_id)
            _set_pending_plan_change(workspace, None)

        modify_kwargs: dict[str, Any] = {
            'items': [{'id': item_id, 'price': target_price_id}],
            'proration_behavior': 'create_prorations',
            'payment_behavior': 'error_if_incomplete',
            'cancel_at_period_end': False,
            'metadata': {
                **(sub.get('metadata') if isinstance(sub.get('metadata'), dict) else {}),
                'workspace_id': str(workspace.id),
                'plan_tier': target_tier,
            },
            'expand': ['items.data.price'],
        }
        if is_trialing and not trials_enabled:
            modify_kwargs['trial_end'] = 'now'

        updated = stripe.Subscription.modify(sub_id, **modify_kwargs)
        sync_workspace_from_subscription(workspace, updated)
        _set_pending_plan_change(workspace, None)
        return {
            'ok': True,
            'action': 'upgraded',
            'plan_tier': target_def.plan_tier,
            'label': target_def.label,
            'lookup_key': key,
            'effective': 'immediate',
            'proration': True,
            'trial_ended': bool(is_trialing and not trials_enabled),
            'cancellation_removed': was_canceling,
        }

    # Downgrade: keep current price until period/trial end via Subscription Schedule.
    # Clear cancel-at-period-end so the sub continues into the lower tier instead of ending.
    if was_canceling:
        stripe.Subscription.modify(sub_id, cancel_at_period_end=False)

    if schedule_id:
        schedule = stripe.SubscriptionSchedule.retrieve(schedule_id)
    else:
        schedule = stripe.SubscriptionSchedule.create(from_subscription=sub_id)

    sched = _subscription_payload(schedule)
    phases = sched.get('phases') or []
    first = phases[0] if phases and isinstance(phases[0], dict) else {}
    start_date = int(first.get('start_date') or sub.get('start_date') or 0)
    if start_date <= 0:
        start_date = _subscription_period_ts(sub, 'current_period_start')
    if start_date <= 0:
        raise ValueError('Could not build subscription schedule phases.')

    current_phase: dict[str, Any] = {
        'items': [{'price': current_price_id, 'quantity': 1}],
        'start_date': start_date,
        'end_date': effective_ts,
    }
    # Preserve remaining trial on the current phase when still trialing.
    if sub.get('status') == 'trialing' and trial_end > 0:
        current_phase['trial_end'] = trial_end

    next_phase: dict[str, Any] = {
        'items': [{'price': target_price_id, 'quantity': 1}],
    }

    updated_schedule = stripe.SubscriptionSchedule.modify(
        str(sched.get('id')),
        end_behavior='release',
        phases=[current_phase, next_phase],
        proration_behavior='none',
    )
    sched_id = str(_obj_get(updated_schedule, 'id') or sched.get('id') or '')
    effective_iso = (
        datetime.fromtimestamp(effective_ts, tz=datetime_timezone.utc).isoformat()
    )
    _set_pending_plan_change(
        workspace,
        {
            'lookup_key': key,
            'plan_tier': target_def.plan_tier,
            'label': target_def.label,
            'effective_at': effective_iso,
            'schedule_id': sched_id,
            'action': 'downgrade',
        },
    )
    # Re-sync subscription (still on current tier) and auto_renew flags.
    refreshed = stripe.Subscription.retrieve(sub_id, expand=['items.data.price'])
    sync_workspace_from_subscription(workspace, refreshed)
    return {
        'ok': True,
        'action': 'downgrade_scheduled',
        'plan_tier': current_tier,
        'pending_plan_tier': target_def.plan_tier,
        'label': get_plan_definition(current_tier).label,
        'pending_label': target_def.label,
        'lookup_key': key,
        'effective': 'period_end',
        'effective_at': effective_iso,
        'proration': False,
        'cancellation_removed': was_canceling,
    }


def checkout_replacement_subscription_id(*, workspace, lookup_key: str) -> str:
    """
    Validate a Checkout plan switch and return the subscription it replaces.

    Only upgrades (or a lateral price change) go through Checkout; downgrades
    stay on ``change_subscription_plan`` (scheduled for period end, no payment).
    """
    from apps.billing.entitlements.catalog import (
        FREE_TIER,
        normalize_plan_tier,
        plan_tier_from_lookup_or_price_meta,
        plan_tier_rank,
    )

    key = (lookup_key or '').strip()
    if not key or not is_checkoutable_lookup_key(key):
        raise ValueError('Unknown or non-checkoutable plan price.')
    sub_id = (getattr(workspace, 'stripe_subscription_id', None) or '').strip()
    if not sub_id:
        raise ValueError('No Stripe subscription on this workspace to replace.')

    current_tier = normalize_plan_tier(getattr(workspace, 'plan_tier', None))
    target_tier = normalize_plan_tier(plan_tier_from_lookup_or_price_meta(lookup_key=key))
    if target_tier in (FREE_TIER, 'team_enterprise', 'olai_enterprise'):
        raise ValueError('This plan cannot be purchased via checkout.')
    current_rank = plan_tier_rank(current_tier)
    target_rank = plan_tier_rank(target_tier)
    if target_rank < current_rank:
        raise ValueError('Downgrades are scheduled in-app and do not need checkout.')
    if target_tier == current_tier:
        current_price = (getattr(workspace, 'billing_price_id', None) or '').strip()
        if current_price and resolve_price_id(key) == current_price:
            raise ValueError('This workspace is already on that plan.')
    return sub_id


def cancel_replaced_subscription(
    *,
    old_subscription_id: str,
    new_subscription_id: str,
) -> bool:
    """
    Cancel the subscription superseded by a paid Checkout plan switch.

    Idempotent: a missing or already-cancelled subscription is a no-op.
    Unused paid time is credited to the customer balance (applied to the next
    invoice); a trial is simply ended. Returns True when a cancel was sent.
    """
    old = (old_subscription_id or '').strip()
    new = (new_subscription_id or '').strip()
    if not old or old == new:
        return False
    _configure()
    try:
        sub = _subscription_payload(stripe.Subscription.retrieve(old))
    except stripe.error.InvalidRequestError:
        logger.info('stripe: replaced subscription %s not found', old)
        return False
    status = (sub.get('status') or '').strip()
    if status in ('canceled', 'incomplete_expired'):
        return False

    schedule_id = sub.get('schedule') or ''
    if isinstance(schedule_id, dict):
        schedule_id = schedule_id.get('id') or ''
    _release_subscription_schedule(str(schedule_id or ''))

    paid_period = status in ('active', 'past_due')
    stripe.Subscription.cancel(
        old,
        prorate=paid_period,
        invoice_now=paid_period,
    )
    logger.info(
        'stripe: cancelled subscription=%s replaced by %s (prorate=%s)',
        old,
        new,
        paid_period,
    )
    return True


def create_billing_portal_session(*, workspace, return_url: str) -> dict[str, Any]:
    """
    Open Stripe Customer Portal for payment methods / invoices / cancel.

    Plan upgrades/downgrades are handled in-app via ``change_subscription_plan``;
    the portal still needs a default configuration saved once in the Stripe Dashboard
    (Settings → Billing → Customer portal).
    """
    _configure()
    cid = (workspace.stripe_customer_id or '').strip()
    if not cid:
        raise ValueError(
            'No Stripe customer for this workspace yet. Start checkout first.'
        )
    try:
        session = stripe.billing_portal.Session.create(
            customer=cid,
            return_url=return_url,
        )
    except stripe.error.InvalidRequestError as e:
        msg = (getattr(e, 'user_message', None) or str(e) or '').strip()
        lower = msg.lower()
        if 'configuration' in lower or 'customer portal' in lower:
            raise ValueError(
                'Stripe Customer Portal is not activated. In the Stripe Dashboard go to '
                'Settings → Billing → Customer portal, save the default configuration, '
                'then try again.'
            ) from e
        raise ValueError(msg or 'Could not open Stripe billing portal.') from e

    url = getattr(session, 'url', None) or (session.get('url') if isinstance(session, dict) else None)
    if not url:
        raise RuntimeError('Stripe did not return a portal URL.')
    return {
        'portal_url': str(url),
        'session_id': str(getattr(session, 'id', None) or ''),
    }


def cancel_workspace_subscription(workspace) -> None:
    """Cancel an active Stripe subscription for a workspace (best-effort, immediate)."""
    sub_id = (workspace.stripe_subscription_id or '').strip()
    if not sub_id:
        return
    _configure()
    try:
        stripe.Subscription.cancel(sub_id)
    except stripe.error.InvalidRequestError as e:
        logger.warning(
            'Stripe cancel failed for workspace %s subscription %s: %s',
            workspace.id,
            sub_id,
            e,
        )


def offerable_plans_for_api(*, trial_days: int) -> list[dict[str, Any]]:
    catalog = catalog_by_lookup_key()
    plans: list[dict[str, Any]] = []
    for key in list_offerable_lookup_keys():
        row = catalog.get(key)
        plans.append(
            {
                'lookup_key': key,
                'price_id': key,  # client may pass lookup_key; resolved server-side
                'label': row.product_name if row else key,
                'plan_tier': row.plan_tier if row else '',
                'segment': row.segment if row else '',
                'currency': row.currency if row else '',
                'unit_amount': row.unit_amount if row else None,
                'interval': row.interval if row else 'month',
                'popular': bool(row.popular) if row else False,
                'trial_days': trial_days,
            }
        )
    return plans
