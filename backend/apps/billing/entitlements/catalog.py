"""
Plan entitlements catalog.

Pana Outbound is pay as you go: every workspace gets every feature, and the
agents spend credits (bought in packs) for what they do. There are no
subscription tiers. Enterprise is a custom deal set up by hand.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from typing import Any

# None = unlimited
LimitValue = int | None
FeatureValue = bool | str  # bool or capability level

FREE_TIER = 'free'
ENTERPRISE_TIER = 'team_enterprise'
DEFAULT_SEGMENT = 'team'


@dataclass(frozen=True)
class PlanDefinition:
    plan_tier: str
    segment: str  # team
    label: str
    features: dict[str, FeatureValue]
    limits: dict[str, LimitValue]


# Every feature is on for every workspace.
_ALL_FEATURES: dict[str, FeatureValue] = {
    'notes': True,
    'offline_capture': True,
    'follow_up_reminder': True,
    'export': True,
    'instant_follow_up_email': True,
    'email_templates': 'advanced',
    'meeting_booking': True,
    'personal_pipeline': True,
    'email_sequences': True,
    'linkedin_assist': True,
    'ai_enrichment': 'unlimited',
    'crm': True,
    'team_collaboration': True,
    'ai_meeting_opportunities': 'unlimited',
    'ai_follow_up_assistant': 'unlimited',
    'campaign_hub': True,
    'email_campaigns': True,
    'linkedin_outreach': True,
    'custom_branding': True,
    'api_access': True,
    'webhooks': True,
    'sso': False,
    'audit_logs': True,
}

# No caps on users, contacts, emails or mailboxes. Credits are the only limit:
# `ai_credits_month` 0 means no monthly allotment (credits come from packs and
# the one-time welcome grant); None means unlimited.
_NO_CAPS: dict[str, LimitValue] = {
    'seats': None,
    'contacts': None,
    'emails_month': None,
    'mailboxes': None,
    'personal_calendars': None,
}


def _plan(
    tier: str,
    segment: str,
    label: str,
    *,
    features: dict[str, FeatureValue],
    limits: dict[str, LimitValue],
) -> PlanDefinition:
    return PlanDefinition(
        plan_tier=tier,
        segment=segment,
        label=label,
        features=features,
        limits=limits,
    )


PLAN_CATALOG: dict[str, PlanDefinition] = {
    FREE_TIER: _plan(
        FREE_TIER,
        'team',
        'Pay as you go',
        features=dict(_ALL_FEATURES),
        limits={**_NO_CAPS, 'ai_credits_month': 0},
    ),
    ENTERPRISE_TIER: _plan(
        ENTERPRISE_TIER,
        'team',
        'Enterprise',
        features={**_ALL_FEATURES, 'sso': True},
        # Custom volume: credits are granted by hand per contract.
        limits={**_NO_CAPS, 'ai_credits_month': 0},
    ),
}

# The old subscription tiers (and short names) now resolve to pay as you go.
PLAN_TIER_ALIASES: dict[str, str] = {
    'pay_as_you_go': FREE_TIER,
    'team_professional': FREE_TIER,
    'team_business': FREE_TIER,
    'team_growth': FREE_TIER,
    'professional': FREE_TIER,
    'business': FREE_TIER,
    'growth': FREE_TIER,
    'teams': FREE_TIER,
    'enterprise': ENTERPRISE_TIER,
}

# Relative rank for upgrade (higher) vs downgrade (lower).
PLAN_TIER_RANK: dict[str, int] = {
    FREE_TIER: 0,
    ENTERPRISE_TIER: 400,
}


def plan_tier_rank(plan_tier: str | None) -> int:
    return PLAN_TIER_RANK.get(normalize_plan_tier(plan_tier), 0)


def normalize_plan_tier(raw: str | None) -> str:
    value = (raw or '').strip().lower()
    if not value:
        return FREE_TIER
    if value in PLAN_CATALOG:
        return value
    if value in PLAN_TIER_ALIASES:
        return PLAN_TIER_ALIASES[value]
    if 'enterprise' in value:
        return ENTERPRISE_TIER
    return FREE_TIER


def get_plan_definition(plan_tier: str | None) -> PlanDefinition:
    tier = normalize_plan_tier(plan_tier)
    plan = PLAN_CATALOG.get(tier) or PLAN_CATALOG[FREE_TIER]
    return PlanDefinition(
        plan_tier=plan.plan_tier,
        segment=plan.segment,
        label=plan.label,
        features=deepcopy(plan.features),
        limits=deepcopy(plan.limits),
    )


def plan_tier_from_lookup_or_price_meta(
    *,
    lookup_key: str = '',
    plan_tier_meta: str = '',
    price_id: str = '',
) -> str:
    if plan_tier_meta:
        return normalize_plan_tier(plan_tier_meta)
    if lookup_key:
        return normalize_plan_tier(lookup_key)
    if price_id:
        return normalize_plan_tier(price_id)
    return FREE_TIER


def serialize_plan_definition(plan: PlanDefinition) -> dict[str, Any]:
    return {
        'plan_tier': plan.plan_tier,
        'segment': plan.segment,
        'label': plan.label,
        'features': plan.features,
        'limits': plan.limits,
    }
