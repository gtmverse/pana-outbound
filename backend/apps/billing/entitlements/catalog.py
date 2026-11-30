"""
Plan entitlements catalog (Individual + Team).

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
DEFAULT_SEGMENT = 'individual'


@dataclass(frozen=True)
class PlanDefinition:
    plan_tier: str
    segment: str  # individual | team
    label: str
    features: dict[str, FeatureValue]
    limits: dict[str, LimitValue]


# Shared feature keys (boolean unless noted)
# AI levels: none | limited | standard | higher | basic | advanced | premium | unlimited

_INDIVIDUAL_BASE_FEATURES: dict[str, FeatureValue] = {
    'digital_bowl': False,
    'qr_badge_capture': True,
    'business_card_scanner': True,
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
    'ai_event_discovery': False,
    'ai_event_signals': False,
    'campaign_hub': False,
    'email_campaigns': False,
    'linkedin_outreach': False,
    'api_access': False,
    'webhooks': False,
    'sso': False,
    'audit_logs': False,
    'host_create_events': False,
    'host_landing_pages': False,
    'host_registration': False,
    'host_attendee_qr': False,
    'host_check_in': False,
    # Lead-assigned, follow-up-scheduled and follow-up-reminder notifications.
    # Olai: Team and up only. Pana Outbound workspaces are never gated on it.
    'lead_notifications': False,
}

_TEAM_BASE_FEATURES: dict[str, FeatureValue] = {
    'digital_bowl': True,
    'qr_badge_capture': True,
    'business_card_scanner': True,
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
    'ai_event_discovery': 'basic',
    'ai_event_signals': 'basic',
    'ai_meeting_opportunities': 'basic',
    'ai_follow_up_assistant': 'basic',
    'campaign_hub': True,
    'email_campaigns': True,
    'linkedin_outreach': True,
    'landing_pages': True,
    'registration_forms': True,
    'expense_manager': True,
    'roi_dashboard': True,
    'custom_branding': True,
    'api_access': False,
    'webhooks': False,
    'sso': False,
    'audit_logs': False,
    'host_create_events': True,
    'host_landing_pages': True,
    'host_registration': True,
    'host_attendee_qr': True,
    'host_check_in': True,
}


# ---------------------------------------------------------------------------
# Pana Olai plans (Free, Starter, Pro, Team, Enterprise)
# Source: "Pana Olai Pricing Plan - final" (Nov 2026).
#
# Olai plans are identified by the `card_scans_month` limit key. Only plans that
# define it use the Olai rules (card-scan quota, badge scans on credits, Olai
# feature gates). Legacy individual tiers (Lite/Pro/Elite/Host) and the Pana
# Events team tiers do not define it, so their behaviour is unchanged.
# ---------------------------------------------------------------------------

OLAI_PLAN_MARKER_LIMIT = 'card_scans_month'

# Every Olai feature key, default off. Each Olai plan turns on what it includes.
_OLAI_FEATURES_OFF: dict[str, FeatureValue] = {
    # Digital business cards
    'wallet_pass': False,
    'pana_branding_removed': False,
    'custom_card_design': False,
    'branded_qr': False,
    'admin_card_templates': False,
    'bulk_card_creation': False,
    # Email signatures & virtual backgrounds: False | 'basic' | 'custom' | 'admin'
    'email_signature': False,
    'virtual_background': False,
    'signature_sync': False,
    # Lead capture: badge_scanning False | 'trial' | 'credits' | 'unlimited'.
    # 'trial' (Free): `badge_scans_lifetime` badge scans ever. Each uses AI
    # credits from the 20 one-time credits (badge scan + auto enrichment).
    'lead_capture_form': False,
    'badge_scanning': False,
    'contact_notes_tags': False,
    # AI credits & enrichment
    'credit_topups': False,
    # Contacts & data
    'contact_import': False,
    'shared_contacts': False,
    # Integrations (Google + Outlook calendar share calendar_sync)
    'calendar_sync': False,
    'crm_sync': False,
    'calendly': False,
    'hubspot_meetings': False,
    # Analytics
    'card_analytics': False,
    'lead_source_analytics': False,
    'team_dashboard': False,
    # Team & admin
    'team_roles': False,
    'admin_dashboard': False,
    'centralised_billing': False,
    'pooled_credits': False,
    # Unused monthly plan credits carry into the next month instead of expiring.
    'credit_rollover': False,
    # Support
    'help_centre_support': False,
    'priority_support': False,
    'dedicated_onboarding': False,
    'dedicated_csm': False,
    'custom_reporting': False,
    # Commercial
    'custom_contract': False,
    'volume_pricing': False,
    'invoice_billing': False,
}

# Free: what every Olai plan includes.
_OLAI_FREE_FEATURES: dict[str, FeatureValue] = {
    **_OLAI_FEATURES_OFF,
    'wallet_pass': True,
    'email_signature': 'basic',
    'virtual_background': 'basic',
    'contact_notes_tags': True,
    'card_analytics': True,
    'help_centre_support': True,
}

# Free only: one event badge scan per workspace, ever (see `badge_scans_lifetime`).
_OLAI_FREE_ONLY_FEATURES: dict[str, FeatureValue] = {
    'badge_scanning': 'trial',
}

# Starter (₹99): Free plus branding removed, custom design, lead form,
# import/export, calendar sync and top-ups.
_OLAI_STARTER_FEATURES: dict[str, FeatureValue] = {
    **_OLAI_FREE_FEATURES,
    'pana_branding_removed': True,
    'custom_card_design': True,
    'branded_qr': True,
    'email_signature': 'custom',
    'virtual_background': 'custom',
    'lead_capture_form': True,
    'badge_scanning': 'credits',
    'credit_topups': True,
    'contact_import': True,
    'export': True,
    'calendar_sync': True,
}

# Pro (₹499): Starter plus lead source analytics and priority support.
_OLAI_PRO_FEATURES: dict[str, FeatureValue] = {
    **_OLAI_STARTER_FEATURES,
    'lead_source_analytics': True,
    'priority_support': True,
}

# Team (₹999 for 3 users): Pro plus CRM, Calendly, HubSpot Meetings,
# webhooks, admin and team features.
_OLAI_TEAM_FEATURES: dict[str, FeatureValue] = {
    **_OLAI_PRO_FEATURES,
    'admin_card_templates': True,
    'bulk_card_creation': True,
    'email_signature': 'admin',
    'virtual_background': 'admin',
    'signature_sync': True,
    'shared_contacts': True,
    'crm_sync': True,
    'calendly': True,
    'hubspot_meetings': True,
    'webhooks': True,
    'team_dashboard': True,
    'team_roles': True,
    'admin_dashboard': True,
    'centralised_billing': True,
    'pooled_credits': True,
    'credit_rollover': True,
    'dedicated_onboarding': True,
    'team_collaboration': True,
    'lead_notifications': True,
}

# Enterprise (custom): Team plus CSM, custom reporting and commercial terms,
# and badge scans that do not use credits.
_OLAI_ENTERPRISE_FEATURES: dict[str, FeatureValue] = {
    **_OLAI_TEAM_FEATURES,
    'badge_scanning': 'unlimited',
    'dedicated_csm': True,
    'custom_reporting': True,
    'custom_contract': True,
    'volume_pricing': True,
    'invoice_billing': True,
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
        'individual',
        'Free',
        features={
            **_INDIVIDUAL_BASE_FEATURES,
            **_OLAI_FREE_FEATURES,
            **_OLAI_FREE_ONLY_FEATURES,
            'email_templates': False,
            # Enrichment uses the 20 one-time credits.
            'ai_enrichment': 'limited',
        },
        limits={
            'seats': 1,
            'contacts': 10,
            'badge_scans': 10,
            'card_scans_month': 10,
            'events': None,
            'owned_events': None,
            'registrations': None,
            'emails_month': 0,
            'mailboxes': 0,
            'digital_cards': None,
            'ai_credits_month': 0,
            # 20 credits once, usable for the first 30 days after signup.
            'ai_credits_one_time': 20,
            'ai_credits_one_time_days': 30,
            'personal_calendars': 0,
        },
    ),
    # Olai Starter (₹99 / $1). Keeps the `individual_solo` id so existing Solo
    # subscribers, Stripe prices and RevenueCat products keep working.
    'individual_solo': _plan(
        'individual_solo',
        'individual',
        'Starter',
        features={
            **_INDIVIDUAL_BASE_FEATURES,
            **_OLAI_STARTER_FEATURES,
            # External lead-created follow-up templates (Olai settings).
            'email_templates': 'basic',
            'follow_up_reminder': True,
            'meeting_booking': True,
            'ai_enrichment': 'limited',
        },
        limits={
            'seats': 1,
            'contacts': None,
            'badge_scans': None,
            'card_scans_month': 100,
            'events': None,
            'owned_events': None,
            'registrations': None,
            'emails_month': 0,
            'mailboxes': 0,
            'digital_cards': None,
            'ai_credits_month': 100,
            'personal_calendars': None,
        },
    ),
    # Olai Pro (₹499 / $6). New id so legacy `individual_pro` ($19)
    # subscribers keep their plan.
    'olai_pro': _plan(
        'olai_pro',
        'individual',
        'Pro',
        features={
            **_INDIVIDUAL_BASE_FEATURES,
            **_OLAI_PRO_FEATURES,
            'email_templates': 'advanced',
            'follow_up_reminder': True,
            'meeting_booking': True,
            'instant_follow_up_email': True,
            'personal_pipeline': True,
            'ai_enrichment': 'standard',
        },
        limits={
            'seats': 1,
            'contacts': None,
            'badge_scans': None,
            'card_scans_month': None,
            'events': None,
            'owned_events': None,
            'registrations': None,
            'emails_month': 0,
            'mailboxes': 0,
            'digital_cards': None,
            'ai_credits_month': 200,
            'personal_calendars': None,
        },
    ),
    # Olai Team (₹999 / $10 for 3 users, 250 shared credits). Segment stays
    # `individual`: in this codebase that means "Olai workspace" (the Olai app
    # sends `team` workspaces to Pana Outbound).
    'olai_team': _plan(
        'olai_team',
        'individual',
        'Team',
        features={
            **_INDIVIDUAL_BASE_FEATURES,
            **_OLAI_TEAM_FEATURES,
            'email_templates': 'advanced',
            'follow_up_reminder': True,
            'meeting_booking': True,
            'instant_follow_up_email': True,
            'personal_pipeline': True,
            'ai_enrichment': 'higher',
        },
        limits={
            'seats': 3,
            'contacts': None,
            'badge_scans': None,
            'card_scans_month': None,
            'events': None,
            'owned_events': None,
            'registrations': None,
            'emails_month': 0,
            'mailboxes': 0,
            'digital_cards': None,
            'ai_credits_month': 250,
            'personal_calendars': None,
        },
    ),
    # Olai Enterprise (custom, 3+ users). Not sold through checkout: set it up
    # with a WorkspacePlanOverride and raise seats / ai_credits_month there.
    'olai_enterprise': _plan(
        'olai_enterprise',
        'individual',
        'Enterprise',
        features={
            **_INDIVIDUAL_BASE_FEATURES,
            **_OLAI_ENTERPRISE_FEATURES,
            'email_templates': 'advanced',
            'follow_up_reminder': True,
            'meeting_booking': True,
            'instant_follow_up_email': True,
            'personal_pipeline': True,
            'ai_enrichment': 'higher',
        },
        limits={
            'seats': 3,
            'min_seats': 3,
            'contacts': None,
            'badge_scans': None,
            'card_scans_month': None,
            'events': None,
            'owned_events': None,
            'registrations': None,
            'emails_month': 0,
            'mailboxes': 0,
            'digital_cards': None,
            # Default only; the contract value goes in limit_overrides.
            'ai_credits_month': 250,
            'personal_calendars': None,
        },
    ),
    'individual_lite': _plan(
        'individual_lite',
        'individual',
        'Lite',
        features={
            **_INDIVIDUAL_BASE_FEATURES,
            'offline_capture': True,
            'follow_up_reminder': True,
            'export': True,
            'instant_follow_up_email': True,
            'email_templates': 'basic',
            'ai_enrichment': 'limited',
        },
        limits={
            'seats': 1,
            'contacts': 250,
            'badge_scans': 50,
            'events': None,
            'owned_events': None,
            'registrations': None,
            'emails_month': 0,
            'mailboxes': 0,
            'digital_cards': None,
            'ai_credits_month': 100,
            'personal_calendars': 0,
        },
    ),
    'individual_pro': _plan(
        'individual_pro',
        'individual',
        'Pro',
        features={
            **_INDIVIDUAL_BASE_FEATURES,
            'offline_capture': True,
            'follow_up_reminder': True,
            'export': True,
            'instant_follow_up_email': True,
            'email_templates': 'advanced',
            'meeting_booking': True,
            'personal_pipeline': True,
            'ai_enrichment': 'standard',
        },
        limits={
            'seats': 1,
            'contacts': 1000,
            'badge_scans': 100,
            'events': None,
            'owned_events': None,
            'registrations': None,
            'emails_month': 0,
            'mailboxes': 0,
            'digital_cards': None,
            'ai_credits_month': 500,
            'personal_calendars': 1,
        },
    ),
    'individual_elite': _plan(
        'individual_elite',
        'individual',
        'Elite',
        features={
            **_INDIVIDUAL_BASE_FEATURES,
            'offline_capture': True,
            'follow_up_reminder': True,
            'export': True,
            'instant_follow_up_email': True,
            'email_templates': 'advanced',
            'meeting_booking': True,
            'personal_pipeline': True,
            'email_sequences': True,
            'linkedin_assist': True,
            'ai_enrichment': 'higher',
        },
        limits={
            'seats': 1,
            'contacts': 1000,
            'badge_scans': None,
            'events': None,
            'owned_events': None,
            'registrations': None,
            'emails_month': 5000,
            'mailboxes': 5,
            'digital_cards': None,
            'ai_credits_month': 1000,
            'personal_calendars': None,
        },
    ),
    'individual_host': _plan(
        'individual_host',
        'individual',
        'Host',
        features={
            **_INDIVIDUAL_BASE_FEATURES,
            'offline_capture': True,
            'follow_up_reminder': True,
            'export': True,
            'instant_follow_up_email': True,
            'email_templates': 'advanced',
            'meeting_booking': True,
            'personal_pipeline': True,
            'email_sequences': True,
            'linkedin_assist': True,
            'ai_enrichment': 'higher',
            'host_create_events': True,
            'host_landing_pages': True,
            'host_registration': True,
            'host_attendee_qr': True,
            'host_check_in': True,
        },
        limits={
            'seats': 1,
            'contacts': 1000,
            'badge_scans': None,
            'events': None,
            'owned_events': None,
            'registrations': None,
            'emails_month': 25000,
            'mailboxes': 10,
            'digital_cards': None,
            'ai_credits_month': 2000,
            'personal_calendars': None,
        },
    ),
    'team_professional': _plan(
        'team_professional',
        'team',
        'Professional',
        features={
            **_TEAM_BASE_FEATURES,
            'ai_enrichment': 'limited',
            'ai_event_discovery': 'basic',
            'ai_event_signals': 'basic',
            'ai_meeting_opportunities': 'basic',
            'ai_follow_up_assistant': 'basic',
        },
        limits={
            'seats': 5,
            'contacts': 25000,
            'badge_scans': None,
            'events': 5,
            'owned_events': 3,
            'registrations': 500,
            'emails_month': 25000,
            'mailboxes': None,
            'digital_cards': None,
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
            'ai_event_discovery': 'advanced',
            'ai_event_signals': 'advanced',
            'ai_meeting_opportunities': 'advanced',
            'ai_follow_up_assistant': 'advanced',
            'api_access': True,
            'webhooks': True,
        },
        limits={
            'seats': 10,
            'contacts': 100000,
            'badge_scans': None,
            'events': 10,
            'owned_events': 10,
            'registrations': 500,
            'emails_month': 100000,
            'mailboxes': None,
            'digital_cards': None,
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
            'ai_event_discovery': 'premium',
            'ai_event_signals': 'premium',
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
            'badge_scans': None,
            'events': 20,
            'owned_events': None,
            'registrations': None,
            'emails_month': 250000,
            'mailboxes': None,
            'digital_cards': None,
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
            'ai_event_discovery': 'unlimited',
            'ai_event_signals': 'unlimited',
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
            'badge_scans': None,
            'events': None,
            'owned_events': None,
            'registrations': None,
            'emails_month': None,
            'mailboxes': None,
            'digital_cards': None,
            'ai_credits_month': None,
            'personal_calendars': None,
        },
    ),
}


# Aliases for legacy / short names
PLAN_TIER_ALIASES: dict[str, str] = {
    'solo': 'individual_solo',
    'starter': 'individual_solo',
    'lite': 'individual_lite',
    'pro': 'individual_pro',
    'elite': 'individual_elite',
    'host': 'individual_host',
    'professional': 'team_professional',
    'business': 'team_business',
    'growth': 'team_growth',
    'enterprise': 'team_enterprise',
    'teams': 'team_business',
    # Olai frontend plan ids
    'olai_starter': 'individual_solo',
    'olai-pro': 'olai_pro',
    'olai-team': 'olai_team',
    'olai-enterprise': 'olai_enterprise',
}


def is_olai_plan(plan_or_entitlements) -> bool:
    """True for plans that follow the Olai pricing rules (see OLAI_PLAN_MARKER_LIMIT)."""
    limits = getattr(plan_or_entitlements, 'limits', None) or {}
    return OLAI_PLAN_MARKER_LIMIT in limits


# Relative rank for upgrade (higher) vs downgrade (lower). Same rank = lateral / no-op.
PLAN_TIER_RANK: dict[str, int] = {
    FREE_TIER: 0,
    'individual_solo': 10,
    'individual_lite': 20,
    'individual_pro': 30,
    'individual_elite': 40,
    'individual_host': 50,
    # Olai: Free 0 → Starter (individual_solo) 10 → Pro → Team → Enterprise
    'olai_pro': 60,
    'olai_team': 70,
    'olai_enterprise': 80,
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
    # Longer keys first so individual_solo wins over free/partial matches.
    for tier in sorted(PLAN_CATALOG.keys(), key=len, reverse=True):
        if value.startswith(tier):
            return tier
    if 'individual_' in value or value.startswith('individual'):
        for tier in (
            'individual_host',
            'individual_elite',
            'individual_solo',
            'individual_pro',
            'individual_lite',
        ):
            if tier.replace('individual_', '') in value or tier in value:
                return tier
    if 'solo' in value or 'starter' in value:
        return 'individual_solo'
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
