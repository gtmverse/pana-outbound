"""
Event ROI revenue service - computes revenue from event leads via HubSpot deals.
For leads with matched_crm_id (HubSpot contact ID), fetches closed-won deals and sums amounts.
Amounts are converted to workspace base currency when possible.
"""


def get_event_revenue_from_hubspot_deals(workspace_id, event_id):
    """
    For event leads with matched_crm_id, fetch HubSpot deals for those contacts.
    Sum amounts of closed-won deals in workspace base currency. Returns revenue (float).
    """
    from apps.leads.models import Lead
    from apps.integrations.services.credential_resolver import resolve_hubspot_auth
    from apps.integrations.services.hubspot_service import (
        get_valid_access_token,
        get_closed_won_deal_amounts,
    )
    from apps.expenses.services.currency_aggregation import get_workspace_base_currency

    leads = Lead.objects.filter(
        event_id=event_id,
        matched_crm_id__isnull=False,
    ).exclude(matched_crm_id="")

    contact_ids = list(leads.values_list("matched_crm_id", flat=True).distinct())
    if not contact_ids:
        return 0.0

    integration = resolve_hubspot_auth(workspace_id)
    if not integration:
        return 0.0

    access_token, err = get_valid_access_token(integration)
    if err:
        return 0.0

    base_currency = get_workspace_base_currency(workspace_id)

    try:
        amounts_by_contact = get_closed_won_deal_amounts(
            access_token, contact_ids, base_currency=base_currency
        )
        total = sum(amounts_by_contact.get(str(cid), 0) for cid in contact_ids)
        return float(total)
    except Exception:
        return 0.0
