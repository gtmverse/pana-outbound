"""Feature / quota gates for plan entitlements."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from apps.billing.entitlements.resolver import (
    ResolvedEntitlements,
    get_enforcement_mode,
    get_workspace_entitlements,
)

logger = logging.getLogger(__name__)


class PlanGateError(Exception):
    """Raised in hard enforcement mode when a feature/quota is denied."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        feature: str | None = None,
        limit_key: str | None = None,
        limit: int | None = None,
        used: int | None = None,
        plan_tier: str | None = None,
    ):
        super().__init__(message)
        self.code = code
        self.message = message
        self.feature = feature
        self.limit_key = limit_key
        self.limit = limit
        self.used = used
        self.plan_tier = plan_tier

    def to_dict(self) -> dict[str, Any]:
        return {
            'error': self.message,
            'code': self.code,
            'feature': self.feature,
            'limit_key': self.limit_key,
            'limit': self.limit,
            'used': self.used,
            'plan_tier': self.plan_tier,
        }


@dataclass
class GateResult:
    allowed: bool
    reason: str = ''
    code: str = ''
    soft: bool = False
    entitlements: ResolvedEntitlements | None = None
    limit: int | None = None
    used: int | None = None

    def raise_if_denied(self) -> None:
        if self.allowed:
            return
        if self.soft:
            return
        raise PlanGateError(
            self.code or 'plan_denied',
            self.reason or 'Not allowed on current plan',
            plan_tier=self.entitlements.plan_tier if self.entitlements else None,
            limit=self.limit,
            used=self.used,
        )


def _apply_mode(
    allowed: bool,
    *,
    reason: str,
    code: str,
    always_enforce: bool = False,
    **extra,
) -> GateResult:
    mode = get_enforcement_mode()
    if allowed:
        return GateResult(allowed=True, entitlements=extra.get('entitlements'))
    if always_enforce:
        return GateResult(allowed=False, reason=reason, code=code, **extra)
    if mode == 'off':
        return GateResult(allowed=True, entitlements=extra.get('entitlements'))
    if mode == 'soft':
        logger.warning(
            'plan_gate soft deny code=%s reason=%s extra=%s',
            code,
            reason,
            {k: v for k, v in extra.items() if k != 'entitlements'},
        )
        return GateResult(
            allowed=True,
            reason=reason,
            code=code,
            soft=True,
            **{k: v for k, v in extra.items()},
        )
    return GateResult(allowed=False, reason=reason, code=code, **extra)


def check_feature(
    workspace,
    feature: str,
    *,
    always_enforce: bool = False,
) -> GateResult:
    """
    Check whether a plan feature is entitled.

    always_enforce denies regardless of PLAN_ENFORCEMENT_MODE for product
    restrictions that define the plan itself (e.g. email templates on Free).
    """
    ent = get_workspace_entitlements(workspace)
    if ent.has_feature(feature):
        return GateResult(allowed=True, entitlements=ent)
    return _apply_mode(
        False,
        reason=f'Feature "{feature}" is not included in the {ent.label} plan.',
        code='feature_not_entitled',
        always_enforce=always_enforce,
        entitlements=ent,
    )


def assert_feature(
    workspace,
    feature: str,
    *,
    always_enforce: bool = False,
) -> ResolvedEntitlements:
    result = check_feature(workspace, feature, always_enforce=always_enforce)
    if not result.allowed:
        raise PlanGateError(
            result.code or 'feature_not_entitled',
            result.reason,
            feature=feature,
            plan_tier=result.entitlements.plan_tier if result.entitlements else None,
        )
    return result.entitlements or get_workspace_entitlements(workspace)


def check_quota(
    workspace,
    limit_key: str,
    *,
    used: int,
    delta: int = 1,
    always_enforce: bool = False,
) -> GateResult:
    """
    Check whether used + delta stays within the plan limit.

    limit None = unlimited. delta is how many units you intend to add.
    always_enforce denies regardless of PLAN_ENFORCEMENT_MODE (for limits that
    define the product itself, such as single-seat individual plans and
    Free/Lite digital business card caps).
    """
    ent = get_workspace_entitlements(workspace)
    limit = ent.limit(limit_key)
    if limit is None:
        return GateResult(allowed=True, entitlements=ent, limit=None, used=used)
    projected = int(used) + int(delta)
    if projected <= int(limit):
        return GateResult(allowed=True, entitlements=ent, limit=limit, used=used)
    return _apply_mode(
        False,
        reason=(
            f'{limit_key} limit reached for the {ent.label} plan '
            f'({used}/{limit}).'
        ),
        code='quota_exceeded',
        always_enforce=always_enforce,
        entitlements=ent,
        limit=limit,
        used=used,
    )


def assert_quota(
    workspace,
    limit_key: str,
    *,
    used: int,
    delta: int = 1,
    always_enforce: bool = False,
) -> ResolvedEntitlements:
    result = check_quota(
        workspace,
        limit_key,
        used=used,
        delta=delta,
        always_enforce=always_enforce,
    )
    if not result.allowed:
        raise PlanGateError(
            result.code or 'quota_exceeded',
            result.reason,
            limit_key=limit_key,
            limit=result.limit,
            used=result.used,
            plan_tier=result.entitlements.plan_tier if result.entitlements else None,
        )
    return result.entitlements or get_workspace_entitlements(workspace)


def check_seats(workspace, *, delta: int = 1, used: int | None = None) -> GateResult:
    """
    Seat gate for invites and member adds.

    Individual plans are single-seat products, so their seat cap holds in every
    enforcement mode; team seats keep following PLAN_ENFORCEMENT_MODE.
    """
    from apps.billing.entitlements.usage import count_seats

    ent = get_workspace_entitlements(workspace)
    seats_used = count_seats(workspace) if used is None else int(used)
    return check_quota(
        workspace,
        'seats',
        used=seats_used,
        delta=delta,
        always_enforce=(ent.segment or '').lower() == 'individual',
    )


def assert_seats(
    workspace,
    *,
    delta: int = 1,
    used: int | None = None,
) -> ResolvedEntitlements:
    result = check_seats(workspace, delta=delta, used=used)
    if not result.allowed:
        raise PlanGateError(
            result.code or 'quota_exceeded',
            result.reason,
            limit_key='seats',
            limit=result.limit,
            used=result.used,
            plan_tier=result.entitlements.plan_tier if result.entitlements else None,
        )
    return result.entitlements or get_workspace_entitlements(workspace)


def check_contacts(
    workspace,
    *,
    delta: int = 1,
    used: int | None = None,
) -> GateResult:
    """
    Contacts / leads cap. Free=10, paid plans scale up, Enterprise unlimited.

    Always enforced: this quota is part of the product itself, independent of
    PLAN_ENFORCEMENT_MODE.
    """
    from apps.billing.entitlements.usage import (
        count_contacts,
        effective_contacts_limit,
    )

    ent = get_workspace_entitlements(workspace)
    contacts_used = count_contacts(workspace) if used is None else int(used)
    limit = effective_contacts_limit(ent)
    if limit is None:
        return GateResult(
            allowed=True,
            entitlements=ent,
            limit=None,
            used=contacts_used,
        )
    projected = int(contacts_used) + int(delta)
    if projected <= int(limit):
        return GateResult(
            allowed=True,
            entitlements=ent,
            limit=limit,
            used=contacts_used,
        )
    result = _apply_mode(
        False,
        reason=(
            f'Contact limit reached for the {ent.label} plan '
            f'({contacts_used}/{limit}).'
        ),
        code='quota_exceeded',
        always_enforce=True,
        entitlements=ent,
        limit=limit,
        used=contacts_used,
    )
    if not result.allowed:
        label = result.entitlements.label if result.entitlements else 'current'
        result.reason = (
            f'Contact limit reached for the {label} plan '
            f'({result.used}/{result.limit}).'
        )
    return result


def assert_contacts(
    workspace,
    *,
    delta: int = 1,
    used: int | None = None,
) -> ResolvedEntitlements:
    result = check_contacts(workspace, delta=delta, used=used)
    if not result.allowed:
        raise PlanGateError(
            result.code or 'quota_exceeded',
            result.reason,
            limit_key='contacts',
            limit=result.limit,
            used=result.used,
            plan_tier=result.entitlements.plan_tier if result.entitlements else None,
        )
    return result.entitlements or get_workspace_entitlements(workspace)


def check_digital_cards(
    workspace,
    *,
    delta: int = 1,
    used: int | None = None,
) -> GateResult:
    """
    Digital business cards. Individual plans are unlimited.

    A numeric team-plan limit is always enforced, independent of
    PLAN_ENFORCEMENT_MODE.
    """
    from apps.billing.entitlements.usage import count_digital_cards

    ent = get_workspace_entitlements(workspace)
    cards_used = count_digital_cards(workspace) if used is None else int(used)
    if (getattr(ent, 'segment', None) or '').lower() == 'individual':
        return GateResult(
            allowed=True,
            entitlements=ent,
            limit=None,
            used=cards_used,
        )
    result = check_quota(
        workspace,
        'digital_cards',
        used=cards_used,
        delta=delta,
        always_enforce=True,
    )
    if not result.allowed:
        label = result.entitlements.label if result.entitlements else 'current'
        result.reason = (
            f'Digital business card limit reached for the {label} plan '
            f'({result.used}/{result.limit}).'
        )
    return result


def assert_digital_cards(
    workspace,
    *,
    delta: int = 1,
    used: int | None = None,
) -> ResolvedEntitlements:
    result = check_digital_cards(workspace, delta=delta, used=used)
    if not result.allowed:
        raise PlanGateError(
            result.code or 'quota_exceeded',
            result.reason,
            limit_key='digital_cards',
            limit=result.limit,
            used=result.used,
            plan_tier=result.entitlements.plan_tier if result.entitlements else None,
        )
    return result.entitlements or get_workspace_entitlements(workspace)
