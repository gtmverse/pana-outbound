"""
Product-credit figures for the CSV import "Find missing emails" option.

Each lookup is a Lead Enrich (flat product credits from CREDIT_RATES). The
import modal shows the per-lead cost up front and, after import, the net
credits the background lookups actually consumed from the workspace balance.
"""

from __future__ import annotations

from decimal import Decimal

from django.db.models import Sum
from django.utils.dateparse import parse_datetime

from apps.billing.models import CreditLedgerEntry
from apps.billing.services.credits.product import (
    ACTION_LEAD_ENRICH,
    ACTION_LEAD_ENRICH_PHONE,
    product_credit_cost,
    product_credits_primary,
)
from apps.billing.services.credits.queries import get_workspace_credit_balance
from apps.leads.models.lead import Lead

# Upper bound on lead ids per status request (one import's queued leads).
MAX_STATUS_LEAD_IDS = 5000


def _fmt(value: Decimal) -> str:
    """Credits as a plain string: '3', '4.5' (no trailing zeros)."""
    value = Decimal(value or 0)
    if value == value.to_integral_value():
        return str(int(value))
    return format(value.normalize(), 'f')


def email_lookup_credit_cost() -> Decimal:
    """Product credits charged per import email lookup (0 when not billed)."""
    if not product_credits_primary():
        return Decimal('0')
    try:
        return product_credit_cost(ACTION_LEAD_ENRICH)
    except ValueError:
        return Decimal('0')


def email_lookup_credit_cost_str() -> str:
    return _fmt(email_lookup_credit_cost())


def lead_enrich_credit_cost_str(workspace) -> str:
    """
    Product credits per full Enrich for this workspace: the phone-reveal rate
    when the workspace reveals phones, else the plain enrich rate.
    """
    if not product_credits_primary():
        return '0'
    action = (
        ACTION_LEAD_ENRICH_PHONE
        if getattr(workspace, 'apollo_reveal_phone_number', False)
        else ACTION_LEAD_ENRICH
    )
    try:
        return _fmt(product_credit_cost(action))
    except ValueError:
        return '0'


def import_enrichment_status(workspace_id, lead_ids, since: str | None) -> dict:
    """
    Progress and net product credits consumed by background enrichment of
    ``lead_ids`` (CSV import "Find missing emails", or bulk Enrich).

    ``since`` is the run's start time (``enrichment_started_at``): ledger rows and lead
    enrichment results older than that belong to earlier runs and are ignored.
    """
    ids = [str(i) for i in (lead_ids or [])][:MAX_STATUS_LEAD_IDS]
    started = parse_datetime(since) if since else None

    found = not_found = failed = insufficient_credits = enriched = 0
    leads = Lead.objects.filter(workspace_id=workspace_id, id__in=ids).only(
        'id', 'email', 'raw_payload'
    )
    done_ids: set[str] = set()
    for lead in leads:
        enrichment = (lead.raw_payload or {}).get('enrichment') or {}
        at = parse_datetime(enrichment.get('at') or '') if enrichment else None
        status = enrichment.get('status')
        if (started and at and at < started) or status in (None, 'in_progress'):
            continue
        done_ids.add(str(lead.id))
        if status == 'completed':
            enriched += 1
            if (lead.email or '').strip():
                found += 1
            else:
                not_found += 1
        else:
            # failed or skipped: no lookup was billed for this lead.
            failed += 1
            if enrichment.get('reason') == 'insufficient_credits':
                insufficient_credits += 1

    ledger = CreditLedgerEntry.objects.filter(
        workspace_id=workspace_id,
        feature='lead_enrich',
        reference_type='lead',
        reference_id__in=ids,
    )
    if started:
        ledger = ledger.filter(created_at__gte=started)
    debited = ledger.filter(direction=CreditLedgerEntry.Direction.DEBIT).aggregate(
        s=Sum('credits')
    )['s'] or Decimal('0')
    refunded = ledger.filter(direction=CreditLedgerEntry.Direction.CREDIT).aggregate(
        s=Sum('credits')
    )['s'] or Decimal('0')

    total = len(ids)
    return {
        'total': total,
        'completed': len(done_ids),
        'pending': max(total - len(done_ids), 0),
        'enriched': enriched,
        'found': found,
        'not_found': not_found,
        'failed': failed,
        'insufficient_credits': insufficient_credits,
        'credits_per_lead': email_lookup_credit_cost_str(),
        'credits_consumed': _fmt(debited - refunded),
        'balance': get_workspace_credit_balance(workspace_id).get('balance'),
    }
