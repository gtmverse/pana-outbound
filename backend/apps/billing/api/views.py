import json
import logging

from django.conf import settings
from django.http import HttpResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.billing.revenuecat_webhooks import handle_revenuecat_event
from apps.billing.services import stripe_service
from apps.billing.services.credits.queries import get_workspace_credit_balance
from apps.billing.entitlements import entitlements_payload, usage_snapshot
from apps.billing.services.revenuecat_service import is_revenuecat_configured
from apps.billing.webhooks import handle_stripe_event
from apps.workspaces.models import Workspace, WorkspaceMembership
from common.frontend_origin import (
    is_allowlisted_return_origin,
    origin_for_workspace,
)

logger = logging.getLogger(__name__)


def _workspace_membership(request, workspace_id):
    membership = (
        WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
        )
        .first()
    )
    if not membership:
        return None, Response(
            {'error': 'You do not have access to this workspace'},
            status=status.HTTP_403_FORBIDDEN,
        )
    return membership, None


def _workspace_admin_membership(request, workspace_id):
    membership, err = _workspace_membership(request, workspace_id)
    if err:
        return None, err
    if membership.role != 'admin':
        return None, Response(
            {'error': 'Only workspace admins can manage billing'},
            status=status.HTTP_403_FORBIDDEN,
        )
    return membership, None


def _workspace_or_404(workspace_id):
    try:
        return Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return None


def _resolve_checkout_return_path(workspace_id, return_path: str | None) -> str:
    """Allowlisted relative path for Checkout success/cancel redirects."""
    default = f'/events/{workspace_id}/settings/billing'
    raw = (return_path or '').strip()
    if not raw:
        return default
    # Reject absolute / scheme-relative URLs and path traversal.
    if (
        raw.startswith('http://')
        or raw.startswith('https://')
        or raw.startswith('//')
        or '..' in raw
        or not raw.startswith('/')
    ):
        return default
    if raw == '/onboarding' or raw.startswith('/onboarding?'):
        return '/onboarding'
    billing_prefix = f'/events/{workspace_id}/settings/billing'
    if raw == billing_prefix or raw.startswith(billing_prefix + '?'):
        return billing_prefix
    plans_prefix = f'/events/{workspace_id}/settings/plans'
    if raw == plans_prefix or raw.startswith(plans_prefix + '?'):
        return plans_prefix
    return default


def _checkout_origin(request, workspace) -> str:
    """
    Return to the site that started checkout.

    Olai payments stay on olai.pana.space; Events payments stay on
    events.pana.space. Unknown origins fall back to the workspace product.
    """
    supplied = (request.data.get('return_origin') or '').strip().rstrip('/')
    if is_allowlisted_return_origin(supplied):
        return supplied
    header = (request.headers.get('Origin') or '').strip().rstrip('/')
    if is_allowlisted_return_origin(header):
        return header
    return origin_for_workspace(workspace)


def _billing_summary_dict(workspace, *, can_manage_billing: bool):
    from apps.billing.services.subscription_access import (
        has_active_subscription,
        individual_requires_subscription,
        workspace_plan_segment,
    )

    configured = stripe_service.is_stripe_configured()
    trial_days = int(getattr(settings, 'STRIPE_TRIAL_DAYS', 0) or 0)
    plans = stripe_service.offerable_plans_for_api(trial_days=trial_days)
    status_val = (workspace.subscription_status or '').strip()
    has_active = has_active_subscription(workspace)
    billing_source = (workspace.billing_source or '').strip()
    return {
        'stripe_configured': configured,
        'revenuecat_configured': is_revenuecat_configured(),
        'plans': plans,
        'default_lookup_key': stripe_service.default_lookup_key(),
        'default_price_id': stripe_service.default_lookup_key(),
        'billing_source': billing_source,
        'stripe_customer_id': workspace.stripe_customer_id or '',
        'stripe_subscription_id': workspace.stripe_subscription_id or '',
        'billing_price_id': workspace.billing_price_id or '',
        'billing_currency': workspace.billing_currency or '',
        'plan_tier': getattr(workspace, 'plan_tier', '') or 'free',
        'plan_segment': getattr(workspace, 'plan_segment', '') or 'individual',
        'subscription_status': status_val,
        'subscription_auto_renew': bool(workspace.subscription_auto_renew),
        # True when Stripe cancel_at_period_end is set (portal scheduled cancel).
        'cancel_at_period_end': bool(has_active)
        and not bool(workspace.subscription_auto_renew),
        'subscription_trial_end': workspace.subscription_trial_end,
        'subscription_current_period_end': workspace.subscription_current_period_end,
        'has_active_subscription': bool(has_active),
        'plan_segment': workspace_plan_segment(workspace),
        'individual_requires_subscription': individual_requires_subscription(
            workspace
        ),
        'can_manage_billing': can_manage_billing,
        'pending_plan_change': stripe_service.get_pending_plan_change(workspace),
        'credits': get_workspace_credit_balance(workspace.id),
        'credit_packs': _credit_packs_payload(workspace),
        'entitlements': entitlements_payload(workspace),
        'usage': usage_snapshot(workspace),
    }


def _credit_packs_payload(workspace) -> list[dict]:
    from apps.billing.catalog import credit_packs_for_api

    currency = (getattr(workspace, 'billing_currency', None) or 'USD').strip().upper()
    if currency not in ('USD', 'INR'):
        currency = 'USD'
    packs = credit_packs_for_api(currency=currency)
    # USD ladder is the only seeded pack currency today; fall back if empty.
    if not packs and currency != 'USD':
        packs = credit_packs_for_api(currency='USD')
    return packs


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def workspace_billing_view(request, workspace_id):
    membership, err = _workspace_membership(request, workspace_id)
    if err:
        return err
    workspace = _workspace_or_404(workspace_id)
    if not workspace:
        return Response({'error': 'Workspace not found'}, status=status.HTTP_404_NOT_FOUND)
    # Pull latest Stripe state so cancel/delete (or abandoned Checkout) is reflected
    # even if a webhook was missed.
    stripe_service.maybe_refresh_workspace_subscription(workspace)
    workspace.refresh_from_db()
    return Response(
        _billing_summary_dict(
            workspace,
            can_manage_billing=membership.role == 'admin',
        )
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def workspace_billing_checkout_view(request, workspace_id):
    _, err = _workspace_admin_membership(request, workspace_id)
    if err:
        return err
    workspace = _workspace_or_404(workspace_id)
    if not workspace:
        return Response({'error': 'Workspace not found'}, status=status.HTTP_404_NOT_FOUND)

    if not stripe_service.is_stripe_configured():
        return Response(
            {'error': 'Billing is not configured on this environment.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    from apps.billing.services.revenuecat_service import inferred_billing_source

    st = (workspace.subscription_status or '').strip()
    billing_source = inferred_billing_source(workspace)
    if (
        billing_source == Workspace.BILLING_SOURCE_REVENUECAT
        and st in stripe_service.ACTIVE_SUBSCRIPTION_STATUSES
    ):
        return Response(
            {
                'error': (
                    'This workspace is billed via the mobile app (App Store / Play Store). '
                    'Cancel that subscription and wait for it to expire before upgrading on the web.'
                ),
                'billing_source': billing_source,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
    price_key = (
        (request.data.get('lookup_key') or '').strip()
        or (request.data.get('price_id') or '').strip()
        or (request.data.get('item_price_id') or '').strip()
        or None
    )

    # Plan switch through Checkout (Pana Olai upgrades): the new subscription is
    # paid in Checkout and the current one is cancelled once that succeeds.
    replaces_subscription_id = ''
    if st in stripe_service.ACTIVE_SUBSCRIPTION_STATUSES:
        if not request.data.get('replace_subscription'):
            return Response(
                {
                    'error': (
                        'An existing subscription is present. Checkout cannot change '
                        'plans — cancel the current subscription first, or contact sales '
                        'to upgrade or downgrade.'
                    ),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            replaces_subscription_id = (
                stripe_service.checkout_replacement_subscription_id(
                    workspace=workspace,
                    lookup_key=price_key or '',
                )
            )
        except ValueError as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)

    billing_email = (request.user.email or '').strip()
    billing_name = (getattr(request.user, 'name', None) or '').strip()
    if not billing_email:
        return Response(
            {'error': 'User email is required for checkout.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    base = _checkout_origin(request, workspace)
    path_segment = _resolve_checkout_return_path(
        workspace_id, request.data.get('return_path')
    )
    # Default: no trial. Only allow trials when client explicitly sends skip_trial=false
    # and STRIPE_TRIAL_DAYS > 0.
    if 'skip_trial' not in request.data:
        skip_trial = True
    else:
        skip_trial = bool(request.data.get('skip_trial'))
    ui_mode = (request.data.get('ui_mode') or 'hosted').strip().lower()
    if ui_mode not in ('hosted', 'embedded'):
        return Response(
            {'error': 'ui_mode must be hosted or embedded.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    success_url = f'{base}{path_segment}?checkout=success'
    cancel_url = f'{base}{path_segment}?checkout=cancelled'
    # Stripe replaces {CHECKOUT_SESSION_ID} after payment.
    return_url = (
        f'{base}{path_segment}?checkout=success'
        f'&session_id={{CHECKOUT_SESSION_ID}}'
    )

    try:
        payload = stripe_service.create_checkout_session(
            workspace=workspace,
            billing_email=billing_email,
            billing_name=billing_name,
            price_lookup_or_id=price_key,
            success_url=success_url if ui_mode == 'hosted' else None,
            cancel_url=cancel_url if ui_mode == 'hosted' else None,
            return_url=return_url if ui_mode == 'embedded' else None,
            skip_trial=skip_trial,
            ui_mode=ui_mode,
            replaces_subscription_id=replaces_subscription_id,
        )
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        logger.exception('Stripe checkout failed: %s', e)
        return Response(
            {'error': 'Could not start checkout. Try again later.'},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    body = {
        'ui_mode': payload.get('ui_mode', ui_mode),
        'session_id': payload.get('session_id'),
    }
    if ui_mode == 'embedded':
        body['client_secret'] = payload.get('client_secret')
        body['publishable_key'] = payload.get('publishable_key')
    else:
        body['checkout_url'] = payload.get('checkout_url')
    return Response(body)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def workspace_billing_change_plan_view(request, workspace_id):
    """
    Upgrade (prorated, immediate) or schedule a downgrade (period end)
    on an existing Stripe subscription.
    """
    _, err = _workspace_admin_membership(request, workspace_id)
    if err:
        return err
    workspace = _workspace_or_404(workspace_id)
    if not workspace:
        return Response({'error': 'Workspace not found'}, status=status.HTTP_404_NOT_FOUND)

    if not stripe_service.is_stripe_configured():
        return Response(
            {'error': 'Billing is not configured on this environment.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    from apps.billing.services.revenuecat_service import inferred_billing_source

    st = (workspace.subscription_status or '').strip()
    billing_source = inferred_billing_source(workspace)
    if (
        billing_source == Workspace.BILLING_SOURCE_REVENUECAT
        and st in stripe_service.ACTIVE_SUBSCRIPTION_STATUSES
    ):
        return Response(
            {
                'error': (
                    'This workspace is billed via the mobile app. '
                    'Manage that subscription in the App Store / Play Store.'
                ),
                'billing_source': billing_source,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    lookup_key = (
        (request.data.get('lookup_key') or '').strip()
        or (request.data.get('price_id') or '').strip()
    )
    if not lookup_key:
        return Response(
            {'error': 'lookup_key is required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        payload = stripe_service.change_subscription_plan(
            workspace=workspace,
            lookup_key=lookup_key,
        )
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        logger.exception('Stripe change-plan failed: %s', e)
        msg = str(e) or 'Could not change plan. Try again later.'
        # Surface Stripe card/payment errors cleanly.
        if 'card' in msg.lower() or 'payment' in msg.lower() or 'incomplete' in msg.lower():
            return Response({'error': msg}, status=status.HTTP_402_PAYMENT_REQUIRED)
        return Response(
            {'error': 'Could not change plan. Try again later.'},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    workspace.refresh_from_db()
    body = {
        **payload,
        'billing': _billing_summary_dict(
            workspace,
            can_manage_billing=True,
        ),
    }
    return Response(body)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def workspace_billing_credit_pack_checkout_view(request, workspace_id):
    """Start hosted Checkout for a one-time AI credit pack."""
    _, err = _workspace_admin_membership(request, workspace_id)
    if err:
        return err
    workspace = _workspace_or_404(workspace_id)
    if not workspace:
        return Response({'error': 'Workspace not found'}, status=status.HTTP_404_NOT_FOUND)

    # Pana Olai: credit top-ups are Starter and up (not on Free).
    from apps.billing.entitlements.olai import olai_feature_gate_error

    plan_error = olai_feature_gate_error(workspace, 'credit_topups')
    if plan_error is not None:
        return Response(plan_error.to_dict(), status=status.HTTP_403_FORBIDDEN)

    if not stripe_service.is_stripe_configured():
        return Response(
            {'error': 'Billing is not configured on this environment.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    price_key = (
        (request.data.get('lookup_key') or '').strip()
        or (request.data.get('price_id') or '').strip()
        or ''
    )
    if not price_key:
        return Response(
            {'error': 'lookup_key is required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    billing_email = (request.user.email or '').strip()
    billing_name = (getattr(request.user, 'name', None) or '').strip()
    if not billing_email:
        return Response(
            {'error': 'User email is required for checkout.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    base = _checkout_origin(request, workspace)
    path_segment = _resolve_checkout_return_path(
        workspace_id, request.data.get('return_path')
    )
    # Stripe replaces {CHECKOUT_SESSION_ID} after payment so we can fulfill
    # even if the webhook is delayed or missing.
    success_url = (
        f'{base}{path_segment}?checkout=credit_pack_success'
        f'&session_id={{CHECKOUT_SESSION_ID}}'
    )
    cancel_url = f'{base}{path_segment}?checkout=credit_pack_cancelled'

    try:
        payload = stripe_service.create_credit_pack_checkout_session(
            workspace=workspace,
            billing_email=billing_email,
            billing_name=billing_name,
            price_lookup_or_id=price_key,
            success_url=success_url,
            cancel_url=cancel_url,
        )
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        logger.exception('Stripe credit pack checkout failed: %s', e)
        return Response(
            {'error': 'Could not start credit pack checkout. Try again later.'},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    return Response(
        {
            'ui_mode': 'hosted',
            'checkout_url': payload.get('checkout_url'),
            'session_id': payload.get('session_id'),
            'credits': payload.get('credits'),
            'lookup_key': payload.get('lookup_key'),
        }
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def workspace_billing_credit_pack_confirm_view(request, workspace_id):
    """
    Fulfill a paid credit-pack Checkout session after redirect (webhook backup).
    """
    _, err = _workspace_admin_membership(request, workspace_id)
    if err:
        return err
    workspace = _workspace_or_404(workspace_id)
    if not workspace:
        return Response({'error': 'Workspace not found'}, status=status.HTTP_404_NOT_FOUND)

    if not stripe_service.is_stripe_configured():
        return Response(
            {'error': 'Billing is not configured on this environment.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    session_id = (request.data.get('session_id') or '').strip()
    if not session_id:
        return Response(
            {'error': 'session_id is required.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        payload = stripe_service.fulfill_credit_pack_checkout_session(
            workspace=workspace,
            session_id=session_id,
        )
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        logger.exception('Stripe credit pack confirm failed: %s', e)
        return Response(
            {'error': 'Could not confirm credit pack purchase. Try again later.'},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    return Response(payload)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def workspace_billing_portal_view(request, workspace_id):
    _, err = _workspace_admin_membership(request, workspace_id)
    if err:
        return err
    workspace = _workspace_or_404(workspace_id)
    if not workspace:
        return Response({'error': 'Workspace not found'}, status=status.HTTP_404_NOT_FOUND)

    if not stripe_service.is_stripe_configured():
        return Response(
            {'error': 'Billing is not configured on this environment.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    if (workspace.billing_source or '').strip() == Workspace.BILLING_SOURCE_REVENUECAT:
        return Response(
            {
                'error': (
                    'This subscription is managed in the mobile app '
                    '(App Store / Google Play), not Stripe.'
                ),
                'billing_source': Workspace.BILLING_SOURCE_REVENUECAT,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    if not (workspace.stripe_customer_id or workspace.stripe_subscription_id):
        return Response(
            {'error': 'No Stripe customer found for this workspace yet. Start checkout first.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    base = _checkout_origin(request, workspace)
    return_url = f'{base}/events/{workspace_id}/settings/billing'

    try:
        payload = stripe_service.create_billing_portal_session(
            workspace=workspace,
            return_url=return_url,
        )
    except ValueError as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:
        logger.exception('Stripe portal session failed: %s', e)
        detail = str(e).strip()
        return Response(
            {
                'error': detail
                if detail and len(detail) < 280
                else 'Could not open billing portal. Try again later.',
            },
            status=status.HTTP_502_BAD_GATEWAY,
        )

    return Response(
        {
            'portal_url': payload['portal_url'],
            'session_id': payload.get('session_id'),
        }
    )


@csrf_exempt
@require_POST
def stripe_webhook_view(request):
    secret = (getattr(settings, 'STRIPE_WEBHOOK_SECRET', '') or '').strip()
    if not secret:
        return HttpResponse('Webhook not configured', status=503)

    payload = request.body
    sig_header = request.META.get('HTTP_STRIPE_SIGNATURE', '')
    try:
        import stripe

        stripe.api_key = settings.STRIPE_SECRET_KEY
        event = stripe.Webhook.construct_event(payload, sig_header, secret)
    except ValueError:
        return HttpResponse('Bad Request', status=400)
    except Exception as e:
        # stripe.error.SignatureVerificationError
        logger.warning('Stripe webhook signature failed: %s', e)
        return HttpResponse('Unauthorized', status=401)

    try:
        handle_stripe_event(event if isinstance(event, dict) else event.to_dict())
    except Exception:
        logger.exception('Stripe webhook handling failed')
        return HttpResponse('Internal Server Error', status=500)

    return HttpResponse(status=204)


def _revenuecat_auth_ok(request) -> bool:
    expected = (getattr(settings, 'REVENUECAT_WEBHOOK_AUTH', '') or '').strip()
    if not expected:
        return False
    auth = (request.META.get('HTTP_AUTHORIZATION') or '').strip()
    if not auth:
        return False
    if auth == expected:
        return True
    # Allow configuring either the full header value or the bare token.
    if auth.lower().startswith('bearer '):
        token = auth[7:].strip()
        if token == expected or expected.lower() == f'bearer {token}'.lower():
            return True
    return False


@csrf_exempt
@require_POST
def revenuecat_webhook_view(request):
    """
    RevenueCat → backend subscription sync.

    Configure in RevenueCat dashboard:
      URL:  POST /api/v1/billing/webhooks/revenuecat/
      Auth: Authorization header matching REVENUECAT_WEBHOOK_AUTH
    """
    if not is_revenuecat_configured():
        return HttpResponse('Webhook not configured', status=503)
    if not _revenuecat_auth_ok(request):
        return HttpResponse('Unauthorized', status=401)

    try:
        payload = json.loads(request.body.decode('utf-8') or '{}')
    except (UnicodeDecodeError, json.JSONDecodeError):
        return HttpResponse('Bad Request', status=400)

    try:
        handle_revenuecat_event(payload)
    except Exception:
        logger.exception('RevenueCat webhook handling failed')
        return HttpResponse('Internal Server Error', status=500)

    return HttpResponse(status=204)
