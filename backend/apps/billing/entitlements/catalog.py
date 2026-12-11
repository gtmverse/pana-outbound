"""
Plan entitlements catalog (Free + Team plans).

Source of truth for product limits/features until a DB-backed catalog exists.
Aligned with docs/billing sheets + stripe-product-catalog.csv.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass
from typing import Any

# None = unlimited
LimitValue = int | None
FeatureValue = bool | str  # bool or capability level

FREE_TIER = 'free'
DEFAULT_SEGMENT = 'team'


@dataclass(frozen=True)
class PlanDefinition:
    plan_tier: str
    segment: str  # team
    label: str
    features: dict[str, FeatureValue]
    limits: dict[str, LimitValue]


# Shared feature keys (boolean unless noted)
# AI levels: none | limited | standard | higher | basic | advanced | premium | unlimited

_FREE_FEATURES: dict[str, FeatureValue] = {
    'notes': True,
    'offline_capture': False,
    'follow_up_reminder': False,
    'export': False,
    'instant_follow_up_email': False,
    'email_templates': False,  # or 'basic' | 'advanced'
    'meeting_booking': False,
    'personal_pipeline': False,
    'email_sequences': False,
    'linkedin_assist': False,
    'ai_enrichment': 'none',
    'crm': False,
    'team_collaboration': False,
    'campaign_hub': False,
    'email_campaigns': False,
    'linkedin_outreach': False,
    'api_access': False,
    'webhooks': False,
    'sso': False,
    'audit_logs': False,
}

_TEAM_BASE_FEATURES: dict[str, FeatureValue] = {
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
    'ai_enrichment': 'limited',
    'crm': True,
    'team_collaboration': True,
    'ai_meeting_opportunities': 'basic',
    'ai_follow_up_assistant': 'basic',
    'campaign_hub': True,
    'email_campaigns': True,
    'linkedin_outreach': True,
    'custom_branding': True,
    'api_access': False,
    'webhooks': False,
    'sso': False,
    'audit_logs': False,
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
        'Free',
        features={
            **_FREE_FEATURES,
            'ai_enrichment': 'limited',
        },
        limits={
            'seats': 1,
            'contacts': 10,
            'emails_month': 0,
            'mailboxes': 0,
            'ai_credits_month': 0,
            'personal_calendars': 0,
        },
    ),
    'team_professional': _plan(
        'team_professional',
        'team',
        'Professional',
        features={
            **_TEAM_BASE_FEATURES,
            'ai_enrichment': 'limited',
            'ai_meeting_opportunities': 'basic',
            'ai_follow_up_assistant': 'basic',
        },
        limits={
            'seats': 5,
            'contacts': 25000,
            'emails_month': 25000,
            'mailboxes': None,
            'ai_credits_month': 5000,
            'personal_calendars': None,
        },
    ),
    'team_business': _plan(
        'team_business',
        'team',
        'Business',
        features={
            **_TEAM_BASE_FEATURES,
            'ai_enrichment': 'higher',
            'ai_meeting_opportunities': 'advanced',
            'ai_follow_up_assistant': 'advanced',
            'api_access': True,
            'webhooks': True,
        },
        limits={
            'seats': 10,
            'contacts': 100000,
            'emails_month': 100000,
            'mailboxes': None,
            'ai_credits_month': 10000,
            'personal_calendars': None,
        },
    ),
    'team_growth': _plan(
        'team_growth',
        'team',
        'Growth',
        features={
            **_TEAM_BASE_FEATURES,
            'ai_enrichment': 'high',
            'ai_meeting_opportunities': 'premium',
            'ai_follow_up_assistant': 'premium',
            'api_access': True,
            'webhooks': True,
            'sso': 'optional',
            'audit_logs': True,
        },
        limits={
            'seats': 20,
            'contacts': 250000,
            'emails_month': 250000,
            'mailboxes': None,
            'ai_credits_month': 20000,
            'personal_calendars': None,
        },
    ),
    'team_enterprise': _plan(
        'team_enterprise',
        'team',
        'Enterprise',
        features={
            **_TEAM_BASE_FEATURES,
            'ai_enrichment': 'unlimited',
            'ai_meeting_opportunities': 'unlimited',
            'ai_follow_up_assistant': 'unlimited',
            'api_access': True,
            'webhooks': True,
            'sso': True,
            'audit_logs': True,
        },
        limits={
            'seats': None,
            'contacts': None,
            'emails_month': None,
            'mailboxes': None,
            'ai_credits_month': None,
            'personal_calendars': None,
        },
    ),
}


# Aliases for legacy / short names
PLAN_TIER_ALIASES: dict[str, str] = {
    'professional': 'team_professional',
    'business': 'team_business',
    'growth': 'team_growth',
    'enterprise': 'team_enterprise',
    'teams': 'team_business',
}


# Relative rank for upgrade (higher) vs downgrade (lower). Same rank = lateral / no-op.
PLAN_TIER_RANK: dict[str, int] = {
    FREE_TIER: 0,
    'team_professional': 100,
    'team_business': 200,
    'team_growth': 300,
    'team_enterprise': 400,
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
    # lookup_key style: team_business_usd_monthly → team_business
    # Longer keys first so the most specific tier wins.
    for tier in sorted(PLAN_CATALOG.keys(), key=len, reverse=True):
        if value.startswith(tier):
            return tier
    if 'enterprise' in value:
        return 'team_enterprise'
    if 'growth' in value:
        return 'team_growth'
    if 'professional' in value:
        return 'team_professional'
    if 'business' in value or 'team' in value:
        return 'team_business'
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
