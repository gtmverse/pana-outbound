"""Resolve effective entitlements for a workspace (plan + overrides)."""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from datetime import timezone as dt_timezone
from typing import Any

from django.utils import timezone

from apps.billing.entitlements.catalog import (
    FREE_TIER,
    get_plan_definition,
    normalize_plan_tier,
    serialize_plan_definition,
)

_ACTIVE_STATUSES = frozenset(
    {
        'active',
        'trialing',
        'in_trial',
        'past_due',
        'paused',
        'non_renewing',
        'future',
    }
)


@dataclass
class ResolvedEntitlements:
    plan_tier: str
    segment: str
    label: str
    features: dict[str, Any]
    limits: dict[str, int | None]
    source_plan_tier: str
    override_active: bool
    enforcement_mode: str

    def has_feature(self, key: str) -> bool:
        value = self.features.get(key)
        if value is True:
            return True
        if value is False or value in (None, '', 'none', 'false'):
            return False
        return bool(value)

    def feature_level(self, key: str) -> str | bool:
        return self.features.get(key, False)

    def limit(self, key: str) -> int | None:
        return self.limits.get(key)

    def to_dict(self) -> dict[str, Any]:
        return {
            'plan_tier': self.plan_tier,
            'segment': self.segment,
            'label': self.label,
            'features': self.features,
            'limits': self.limits,
            'source_plan_tier': self.source_plan_tier,
            'override_active': self.override_active,
            'enforcement_mode': self.enforcement_mode,
        }


def _override_expired(expires_at) -> bool:
    if expires_at is None:
        return False
    now = timezone.now()
    if timezone.is_naive(expires_at):
        expires_at = timezone.make_aware(expires_at, dt_timezone.utc)
    return expires_at <= now


def _active_override(workspace):
    override = getattr(workspace, 'plan_override', None)
    if override is None:
        try:
            from apps.billing.models import WorkspacePlanOverride

            override = WorkspacePlanOverride.objects.filter(
                workspace_id=workspace.pk
            ).first()
        except Exception:
            return None
    if not override or not override.enabled:
        return None
    if _override_expired(override.expires_at):
        return None
    return override


def _stripe_derived_tier(workspace) -> str:
    stored = (getattr(workspace, 'plan_tier', None) or '').strip()
    if stored:
        return normalize_plan_tier(stored)

    status = (getattr(workspace, 'subscription_status', None) or '').strip().lower()
    if status not in _ACTIVE_STATUSES:
        return FREE_TIER

    price = (getattr(workspace, 'billing_price_id', None) or '').strip()
    return normalize_plan_tier(price) if price else FREE_TIER


def resolve_workspace_plan_tier(workspace) -> str:
    """Effective plan tier including override.effective_plan_tier."""
    override = _active_override(workspace)
    if override and (override.effective_plan_tier or '').strip():
        return normalize_plan_tier(override.effective_plan_tier)
    return _stripe_derived_tier(workspace)


def get_enforcement_mode() -> str:
    from django.conf import settings

    mode = (getattr(settings, 'PLAN_ENFORCEMENT_MODE', 'off') or 'off').strip().lower()
    if mode not in ('off', 'soft', 'hard'):
        return 'off'
    return mode


def get_workspace_entitlements(workspace) -> ResolvedEntitlements:
    source_tier = _stripe_derived_tier(workspace)
    override = _active_override(workspace)
    override_active = override is not None

    if override and (override.effective_plan_tier or '').strip():
        effective_tier = normalize_plan_tier(override.effective_plan_tier)
    else:
        effective_tier = source_tier

    plan = get_plan_definition(effective_tier)
    features = deepcopy(plan.features)
    limits = deepcopy(plan.limits)

    if override:
        for key, value in (override.feature_overrides or {}).items():
            features[str(key)] = value
        for key, value in (override.limit_overrides or {}).items():
            k = str(key)
            if value is None or value == '' or str(value).lower() == 'unlimited':
                limits[k] = None
            else:
                try:
                    limits[k] = int(value)
                except (TypeError, ValueError):
                    continue

    return ResolvedEntitlements(
        plan_tier=plan.plan_tier,
        segment=plan.segment,
        label=plan.label,
        features=features,
        limits=limits,
        source_plan_tier=source_tier,
        override_active=override_active,
        enforcement_mode=get_enforcement_mode(),
    )


def entitlements_payload(workspace) -> dict[str, Any]:
    resolved = get_workspace_entitlements(workspace)
    payload = resolved.to_dict()
    payload['catalog'] = serialize_plan_definition(
        get_plan_definition(resolved.plan_tier)
    )
    return payload
