"""Process Stripe webhook payloads and update workspaces."""

from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

from apps.billing.models import StripeWebhookEvent
from apps.billing.services.stripe_service import (
    REPLACES_SUBSCRIPTION_META_KEY,
    _set_pending_plan_change,
    cancel_replaced_subscription,
    sync_workspace_from_subscription,
)
from apps.workspaces.models import Workspace

logger = logging.getLogger(__name__)

SUBSCRIPTION_EVENT_TYPES = frozenset(
    {
        'customer.subscription.created',
        'customer.subscription.updated',
        'customer.subscription.deleted',
        'customer.subscription.paused',
        'customer.subscription.resumed',
        'checkout.session.completed',
        'customer.deleted',
    }
)


def _workspace_for_id(workspace_id: str) -> Workspace | None:
    if not workspace_id:
        return None
    workspace_id = str(workspace_id).strip()
    try:
        UUID(workspace_id)
    except (ValueError, TypeError):
        return None
    return Workspace.objects.filter(id=workspace_id).first()


def _workspace_for_customer_id(customer_id: str) -> Workspace | None:
    if not customer_id:
        return None
    return Workspace.objects.filter(stripe_customer_id=str(customer_id).strip()).first()


def _metadata_workspace_id(obj: dict | None) -> str:
    if not isinstance(obj, dict):
        return ''
    meta = obj.get('metadata') or {}
    if isinstance(meta, dict):
        return (meta.get('workspace_id') or '').strip()
    return ''


def _process_subscription_object(sub: dict) -> None:
    workspace_id = _metadata_workspace_id(sub)
    workspace = _workspace_for_id(workspace_id)
    if not workspace:
        customer_id = sub.get('customer') or ''
        if isinstance(customer_id, dict):
            customer_id = customer_id.get('id') or ''
        workspace = _workspace_for_customer_id(str(customer_id))
    if not workspace:
        logger.info(
            'stripe webhook: no workspace for subscription=%s',
            sub.get('id'),
        )
        return
    sync_workspace_from_subscription(workspace, sub)


def _credits_from_checkout_session(session: dict) -> tuple[int, str]:
    """Return (credits, lookup_key) from session metadata or catalog."""
    meta = session.get('metadata') or {}
    if not isinstance(meta, dict):
        meta = {}
    lookup_key = (meta.get('lookup_key') or '').strip()
    raw = (meta.get('ai_credits') or '').strip()
    try:
        credits = int(raw)
    except (TypeError, ValueError):
        credits = 0
    if credits > 0:
        return credits, lookup_key
    if lookup_key:
        from apps.billing.catalog import credits_for_pack_lookup_key

        catalog_credits = credits_for_pack_lookup_key(lookup_key)
        if catalog_credits:
            return int(catalog_credits), lookup_key
    return 0, lookup_key


def _process_credit_pack_checkout(session: dict) -> None:
    meta = session.get('metadata') or {}
    if not isinstance(meta, dict):
        meta = {}
    kind = (meta.get('kind') or '').strip()
    lookup_key = (meta.get('lookup_key') or '').strip()
    if kind != 'credit_pack' and not lookup_key.startswith('addon_credits_'):
        logger.info(
            'stripe webhook: ignoring payment checkout session=%s (not credit pack)',
            session.get('id'),
        )
        return

    payment_status = (session.get('payment_status') or '').strip()
    if payment_status and payment_status not in ('paid', 'no_payment_required'):
        logger.info(
            'stripe webhook: credit pack session=%s payment_status=%s skipped',
            session.get('id'),
            payment_status,
        )
        return

    workspace_id = (
        _metadata_workspace_id(session)
        or (session.get('client_reference_id') or '').strip()
    )
    workspace = _workspace_for_id(workspace_id)
    customer_id = session.get('customer') or ''
    if isinstance(customer_id, dict):
        customer_id = customer_id.get('id') or ''
    if not workspace and customer_id:
        workspace = _workspace_for_customer_id(str(customer_id))
    if not workspace:
        logger.info(
            'stripe webhook: no workspace for credit pack session=%s',
            session.get('id'),
        )
        return

    if customer_id and not (workspace.stripe_customer_id or '').strip():
        Workspace.objects.filter(pk=workspace.pk).update(
            stripe_customer_id=str(customer_id)[:128]
        )
        workspace.stripe_customer_id = str(customer_id)[:128]

    credits, resolved_key = _credits_from_checkout_session(session)
    if credits <= 0:
        logger.warning(
            'stripe webhook: credit pack session=%s missing ai_credits',
            session.get('id'),
        )
        return

    from apps.billing.services.credits.credit_packs import grant_stripe_credit_pack

    entry = grant_stripe_credit_pack(
        workspace=workspace,
        credits=credits,
        checkout_session_id=str(session.get('id') or ''),
        lookup_key=resolved_key or lookup_key,
        metadata={
            'payment_status': payment_status,
            'fulfilled_via': 'webhook',
        },
    )
    if entry is None:
        logger.warning(
            'stripe webhook: credit pack grant returned None session=%s workspace=%s',
            session.get('id'),
            workspace.id,
        )


def _process_plan_switch_checkout(
    workspace: Workspace,
    session: dict,
    sub: Any,
    replaces: str,
) -> None:
    """
    Checkout that replaces the workspace's current subscription (plan upgrade).

    Point the workspace at the new subscription and cancel the old one, but only
    once Checkout is paid; async payments finish via customer.subscription.updated.
    Exceptions propagate so Stripe re-delivers the event (the cancel is idempotent).
    """
    payment_status = (session.get('payment_status') or '').strip()
    if payment_status not in ('paid', 'no_payment_required'):
        logger.info(
            'stripe webhook: plan switch session=%s payment_status=%s; waiting',
            session.get('id'),
            payment_status,
        )
        return

    new_sub_id = sub.get('id') if isinstance(sub, dict) else sub
    new_sub_id = (new_sub_id or '').strip() if isinstance(new_sub_id, str) else ''
    if not new_sub_id:
        return

    current = (workspace.stripe_subscription_id or '').strip()
    if current in ('', replaces):
        Workspace.objects.filter(pk=workspace.pk).update(
            stripe_subscription_id=new_sub_id[:128]
        )
        workspace.stripe_subscription_id = new_sub_id[:128]
        _set_pending_plan_change(workspace, None)
    if isinstance(sub, dict):
        sync_workspace_from_subscription(workspace, sub)

    cancel_replaced_subscription(
        old_subscription_id=replaces,
        new_subscription_id=new_sub_id,
    )


def _process_checkout_session(session: dict) -> None:
    mode = (session.get('mode') or '').strip()
    if mode == 'payment':
        _process_credit_pack_checkout(session)
        return
    if mode != 'subscription':
        return
    workspace_id = (
        _metadata_workspace_id(session)
        or (session.get('client_reference_id') or '').strip()
    )
    workspace = _workspace_for_id(workspace_id)
    customer_id = session.get('customer') or ''
    if isinstance(customer_id, dict):
        customer_id = customer_id.get('id') or ''
    if not workspace and customer_id:
        workspace = _workspace_for_customer_id(str(customer_id))
    if not workspace:
        logger.info(
            'stripe webhook: no workspace for checkout session=%s',
            session.get('id'),
        )
        return

    if customer_id and not (workspace.stripe_customer_id or '').strip():
        Workspace.objects.filter(pk=workspace.pk).update(
            stripe_customer_id=str(customer_id)[:128]
        )
        workspace.stripe_customer_id = str(customer_id)[:128]

    sub = session.get('subscription')
    meta = session.get('metadata') or {}
    replaces = (
        (meta.get(REPLACES_SUBSCRIPTION_META_KEY) or '').strip()
        if isinstance(meta, dict)
        else ''
    )
    if replaces:
        _process_plan_switch_checkout(workspace, session, sub, replaces)
        return

    if isinstance(sub, str) and sub:
        # Expand via API not required if subscription.* events follow; store id early.
        Workspace.objects.filter(pk=workspace.pk).update(
            stripe_subscription_id=sub[:128]
        )
        workspace.stripe_subscription_id = sub[:128]
    elif isinstance(sub, dict):
        sync_workspace_from_subscription(workspace, sub, customer_id=str(customer_id))


def _process_event(event_type: str, data_object: Any) -> None:
    if not isinstance(data_object, dict):
        return

    if event_type == 'customer.deleted':
        cid = (data_object.get('id') or '').strip()
        if cid:
            Workspace.objects.filter(stripe_customer_id=cid).update(
                stripe_customer_id='',
                stripe_subscription_id='',
                subscription_status='canceled',
                plan_tier='free',
                plan_segment='individual',
                billing_source='',
                subscription_auto_renew=False,
            )
        return

    if event_type == 'checkout.session.completed':
        _process_checkout_session(data_object)
        return

    if event_type.startswith('customer.subscription.'):
        _process_subscription_object(data_object)


def handle_stripe_event(event: dict) -> None:
    event_id = (event.get('id') or '').strip()
    event_type = (event.get('type') or '').strip()
    if not event_id:
        logger.warning('stripe webhook missing event id')
        return

    _, created = StripeWebhookEvent.objects.get_or_create(
        id=event_id,
        defaults={'event_type': event_type or 'unknown'},
    )
    if not created:
        return

    data = event.get('data') or {}
    obj = data.get('object') if isinstance(data, dict) else None
    try:
        if event_type in SUBSCRIPTION_EVENT_TYPES:
            _process_event(event_type, obj)
    except Exception:
        StripeWebhookEvent.objects.filter(pk=event_id).delete()
        raise
