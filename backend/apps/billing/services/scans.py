"""
OCR scan gating and charging (business cards and event badges).

Olai plans (see ``apps.billing.entitlements.olai``):
  - Business card scans use a monthly quota (``card_scans_month``) and cost no credits.
  - Event badge scans cost AI credits (``lead_ocr_badge``) and are free and
    unlimited on Enterprise (``badge_scanning='unlimited'``).
  - Free (``badge_scanning='trial'``) gets ``badge_scans_lifetime`` badge scans
    ever. They still cost AI credits (taken from the 20 one-time credits) and the
    scanned lead is auto-enriched, which charges the normal enrich credits.
  - These rules are always enforced.

Every other workspace (Pana Outbound, legacy individual tiers) keeps the existing
behaviour: card and badge OCR spend product credits under PLAN_ENFORCEMENT_MODE.

Call order at every OCR site:
  1. ``precheck_ocr_scan(workspace)`` before calling the OCR vendor.
  2. ``authorize_ocr_scan(workspace, extracted)`` after OCR, before saving a lead
     (optional; ``settle_ocr_scan`` runs it too).
  3. ``settle_ocr_scan(...)`` once the scan is kept: counts the card scan or
     charges the badge credits. Idempotent per (reference_type, reference_id).
"""

from __future__ import annotations

import logging
from decimal import Decimal

from apps.billing.entitlements.gates import PlanGateError

logger = logging.getLogger(__name__)


def _olai_ent(workspace):
    from apps.billing.entitlements.olai import olai_entitlements

    return olai_entitlements(workspace)


def _usage_reference(reference_type: str, reference_id) -> str:
    return f'{reference_type or "ocr"}:{reference_id}'[:128]


def _card_scan_already_counted(workspace, reference: str) -> bool:
    from apps.billing.models import PlanUsageEvent

    return PlanUsageEvent.objects.filter(
        workspace_id=workspace.pk,
        key=PlanUsageEvent.KEY_CARD_SCAN,
        reference=reference,
    ).exists()


def _card_quota_left(workspace, ent) -> tuple[bool, int, int | None]:
    from apps.billing.entitlements.usage import count_card_scans

    limit = ent.limit('card_scans_month')
    used = count_card_scans(workspace)
    if limit is None:
        return True, used, None
    return used < int(limit), used, int(limit)


def _badge_scan_already_counted(workspace, reference: str) -> bool:
    from apps.billing.models import PlanUsageEvent

    return PlanUsageEvent.objects.filter(
        workspace_id=workspace.pk,
        key=PlanUsageEvent.KEY_BADGE_SCAN,
        reference=reference,
    ).exists()


def _trial_badge_left(workspace, ent) -> tuple[bool, int, int | None]:
    """Free trial badge scans left (lifetime quota)."""
    from apps.billing.entitlements.usage import count_trial_badge_scans

    limit = ent.limit('badge_scans_lifetime')
    used = count_trial_badge_scans(workspace)
    if limit is None:
        return True, used, None
    return used < int(limit), used, int(limit)


def _has_credits_for(workspace, ent, action: str) -> bool:
    """Olai credit check, always enforced (unlimited plans always pass)."""
    from apps.billing.services.credits.product import (
        product_credit_cost,
        product_credits_primary,
    )
    from apps.billing.services.credits.queries import get_workspace_credit_balance

    if not product_credits_primary():
        return True
    if ent.limit('ai_credits_month') is None:
        return True
    needed = product_credit_cost(action)
    if needed <= 0:
        return True
    bal = get_workspace_credit_balance(workspace.pk)
    return Decimal(str(bal.get('balance') or 0)) >= needed


def _card_quota_error(ent, used: int, limit: int | None) -> PlanGateError:
    return PlanGateError(
        'quota_exceeded',
        (
            f'You have used all {limit} business card scans this month on the '
            f'{ent.label} plan. Upgrade for more scans.'
        ),
        limit_key='card_scans_month',
        limit=limit,
        used=used,
        plan_tier=ent.plan_tier,
    )


def _badge_not_included_error(ent) -> PlanGateError:
    return PlanGateError(
        'feature_not_entitled',
        (
            f'Event badge scanning is not included in the {ent.label} plan. '
            'Upgrade to Starter or higher.'
        ),
        feature='badge_scanning',
        plan_tier=ent.plan_tier,
    )


def _trial_badge_used_error(ent, used: int, limit: int | None) -> PlanGateError:
    return PlanGateError(
        'quota_exceeded',
        (
            f'You have used your free event badge scan on the {ent.label} plan. '
            'Upgrade to Starter or higher for more badge scans.'
        ),
        feature='badge_scanning',
        limit_key='badge_scans_lifetime',
        limit=limit,
        used=used,
        plan_tier=ent.plan_tier,
    )


def _insufficient_credits_error(workspace, ent, action: str) -> PlanGateError:
    from apps.billing.services.credits.product import product_credit_cost
    from apps.billing.services.credits.queries import get_workspace_credit_balance

    needed = product_credit_cost(action)
    balance = Decimal(str(get_workspace_credit_balance(workspace.pk).get('balance') or 0))
    return PlanGateError(
        'insufficient_credits',
        (
            f'Not enough AI credits (need {needed}, have {balance}). '
            'Top up or upgrade your plan.'
        ),
        limit_key='ai_credits_month',
        limit=int(needed),
        used=int(balance) if balance == balance.to_integral_value() else None,
        plan_tier=ent.plan_tier,
    )


def precheck_ocr_scan(workspace) -> None:
    """Gate before running OCR. Raises PlanGateError when no scan type is possible."""
    ent = _olai_ent(workspace)
    if ent is None:
        _legacy_precheck(workspace)
        return

    from apps.billing.services.credits.product import ACTION_LEAD_OCR_BADGE

    card_ok, used, limit = _card_quota_left(workspace, ent)
    if card_ok:
        return
    badge_mode = ent.feature_level('badge_scanning')
    if badge_mode == 'unlimited':
        return
    if badge_mode == 'trial' and not _trial_badge_left(workspace, ent)[0]:
        raise _card_quota_error(ent, used, limit)
    if badge_mode and _has_credits_for(workspace, ent, ACTION_LEAD_OCR_BADGE):
        # Card quota is used up, but a badge scan could still be paid with credits.
        return
    raise _card_quota_error(ent, used, limit)


def authorize_ocr_scan(
    workspace,
    extracted: dict | None,
    *,
    reference_type: str = '',
    reference_id=None,
) -> None:
    """Gate after OCR, once we know card vs badge. Raises PlanGateError."""
    ent = _olai_ent(workspace)
    if ent is None:
        return

    from apps.billing.services.credits.product import (
        ACTION_LEAD_OCR_BADGE,
        ocr_action_for_card_type,
    )

    action = ocr_action_for_card_type((extracted or {}).get('card_type'))
    if action == ACTION_LEAD_OCR_BADGE:
        badge_mode = ent.feature_level('badge_scanning')
        if not badge_mode:
            raise _badge_not_included_error(ent)
        if badge_mode == 'unlimited':
            return
        if badge_mode == 'trial' and not (
            reference_id is not None
            and _badge_scan_already_counted(
                workspace, _usage_reference(reference_type, reference_id)
            )
        ):
            trial_ok, used, limit = _trial_badge_left(workspace, ent)
            if not trial_ok:
                raise _trial_badge_used_error(ent, used, limit)
        if not _has_credits_for(workspace, ent, action):
            raise _insufficient_credits_error(workspace, ent, action)
        return

    if reference_id is not None and _card_scan_already_counted(
        workspace, _usage_reference(reference_type, reference_id)
    ):
        return
    card_ok, used, limit = _card_quota_left(workspace, ent)
    if not card_ok:
        raise _card_quota_error(ent, used, limit)


def settle_ocr_scan(
    *,
    workspace,
    user=None,
    extracted: dict | None = None,
    reference_type: str = '',
    reference_id=None,
) -> None:
    """Count the card scan or charge the badge. Raises PlanGateError if not allowed."""
    if workspace is None:
        return
    ent = _olai_ent(workspace)
    if ent is None:
        from apps.billing.services.credits.product import charge_ocr_credits

        charge_ocr_credits(
            workspace=workspace,
            user=user,
            extracted=extracted,
            reference_type=reference_type,
            reference_id=reference_id,
        )
        return

    authorize_ocr_scan(
        workspace,
        extracted,
        reference_type=reference_type,
        reference_id=reference_id,
    )

    from apps.billing.services.credits.product import (
        ACTION_LEAD_OCR_BADGE,
        charge_product_credits,
        ocr_action_for_card_type,
    )

    card_type = ((extracted or {}).get('card_type') or '')
    action = ocr_action_for_card_type(card_type)
    ref = str(reference_id or workspace.pk)

    if action == ACTION_LEAD_OCR_BADGE:
        badge_mode = ent.feature_level('badge_scanning')
        if badge_mode == 'unlimited':
            return
        charge_product_credits(
            action=action,
            workspace_id=workspace.pk,
            user_id=getattr(user, 'id', None),
            feature='lead_ocr',
            reference_type=reference_type or 'ocr',
            reference_id=ref,
            idempotency_key=f'product:lead_ocr:{reference_type or "ocr"}:{ref}',
            metadata={'card_type': card_type, 'action': action},
        )
        if badge_mode == 'trial':
            from apps.billing.models import PlanUsageEvent

            PlanUsageEvent.objects.get_or_create(
                workspace_id=workspace.pk,
                key=PlanUsageEvent.KEY_BADGE_SCAN,
                reference=_usage_reference(reference_type, ref),
                defaults={
                    'metadata': {
                        'card_type': card_type,
                        'user_id': str(getattr(user, 'id', '') or ''),
                    }
                },
            )
        return

    from apps.billing.models import PlanUsageEvent

    PlanUsageEvent.objects.get_or_create(
        workspace_id=workspace.pk,
        key=PlanUsageEvent.KEY_CARD_SCAN,
        reference=_usage_reference(reference_type, ref),
        defaults={
            'metadata': {
                'card_type': card_type,
                'user_id': str(getattr(user, 'id', '') or ''),
            }
        },
    )


def should_auto_enrich_scan(workspace, extracted: dict | None) -> bool:
    """True when this scan's lead must be enriched: the Olai Free trial badge scan."""
    if workspace is None:
        return False
    ent = _olai_ent(workspace)
    if ent is None or ent.feature_level('badge_scanning') != 'trial':
        return False
    from apps.billing.services.credits.product import (
        ACTION_LEAD_OCR_BADGE,
        ocr_action_for_card_type,
    )

    return (
        ocr_action_for_card_type((extracted or {}).get('card_type'))
        == ACTION_LEAD_OCR_BADGE
    )


def _legacy_precheck(workspace) -> None:
    """Pre-Olai behaviour, unchanged."""
    from apps.billing.entitlements.gates import assert_quota
    from apps.billing.entitlements.usage import count_badge_scans
    from apps.billing.services.credits.product import (
        ACTION_LEAD_OCR_CARD,
        assert_product_credits_available,
        product_credits_primary,
    )

    if product_credits_primary():
        assert_product_credits_available(workspace, ACTION_LEAD_OCR_CARD)
    else:
        assert_quota(
            workspace,
            'badge_scans',
            used=count_badge_scans(workspace),
            delta=1,
        )
