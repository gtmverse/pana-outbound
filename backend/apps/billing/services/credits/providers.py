from __future__ import annotations

import hashlib
import json
import logging
from decimal import Decimal

from apps.billing.models import CreditLedgerEntry
from apps.billing.services.credits.context import get_credits_context
from apps.billing.services.credits.ledger import record_usage
from apps.billing.services.credits.rates import calculate_credits

logger = logging.getLogger(__name__)

_TRUTHY = (True, 'true', 'True', '1', 1)


def _stable_hash(payload: dict) -> str:
    blob = json.dumps(payload, sort_keys=True, default=str, separators=(',', ':'))
    return hashlib.sha256(blob.encode('utf-8')).hexdigest()[:16]


def _workspace_id() -> str:
    return get_credits_context().workspace_id or ''


def _reference_slug() -> str:
    ctx = get_credits_context()
    if ctx.reference_type or ctx.reference_id:
        return f'{ctx.reference_type or "ref"}:{ctx.reference_id or "none"}'
    return 'anon'


def record_apollo_people_match(params: dict | None) -> CreditLedgerEntry | None:
    """One ledger row: base match + optional email/phone reveal components."""
    from apps.billing.services.credits.product import skip_vendor_debit_for_feature

    if skip_vendor_debit_for_feature():
        return None
    payload = {k: v for k, v in (params or {}).items() if v not in (None, '')}
    components = []
    total = Decimal('0')
    effective_multiplier = Decimal('0')

    for source, enabled in (
        ('apollo_people_match', True),
        ('apollo_email_reveal', payload.get('reveal_personal_emails') in _TRUTHY),
        ('apollo_phone_reveal', payload.get('reveal_phone_number') in _TRUTHY),
    ):
        if not enabled:
            continue
        credits, multiplier, unit = calculate_credits(source, 1)
        components.append(
            {
                'source': source,
                'raw_quantity': '1',
                'multiplier': str(multiplier),
                'credits': str(credits),
                'unit': unit,
            }
        )
        total += credits
        effective_multiplier += multiplier

    if total <= 0:
        return None

    identity = {
        k: payload.get(k)
        for k in (
            'email',
            'linkedin_url',
            'first_name',
            'last_name',
            'organization_name',
            'reveal_personal_emails',
            'reveal_phone_number',
        )
        if payload.get(k) not in (None, '')
    }
    key = f'apollo:people:{_workspace_id()}:{_reference_slug()}:{_stable_hash(identity)}'
    return record_usage(
        source=CreditLedgerEntry.Source.APOLLO_PEOPLE_MATCH,
        raw_quantity=1,
        raw_unit='call',
        multiplier=effective_multiplier,
        credits=total,
        idempotency_key=key,
        metadata={'components': components, 'identity_keys': list(identity.keys())},
    )


def record_apollo_org_enrich(params: dict | None) -> CreditLedgerEntry | None:
    from apps.billing.services.credits.product import skip_vendor_debit_for_feature

    if skip_vendor_debit_for_feature():
        return None
    payload = {k: v for k, v in (params or {}).items() if v not in (None, '')}
    key = f'apollo:org:{_workspace_id()}:{_reference_slug()}:{_stable_hash(payload)}'
    return record_usage(
        source=CreditLedgerEntry.Source.APOLLO_ORG_ENRICH,
        raw_quantity=1,
        idempotency_key=key,
        metadata={'params': list(payload.keys())},
    )


def tokens_from_usage(usage) -> int:
    if usage is None:
        return 0
    if isinstance(usage, dict):
        prompt = usage.get('prompt_tokens') or usage.get('input_tokens') or 0
        completion = usage.get('completion_tokens') or usage.get('output_tokens') or 0
        if prompt or completion:
            return int(prompt) + int(completion)
        return int(usage.get('total_tokens') or 0)
    prompt = (
        getattr(usage, 'prompt_tokens', None)
        or getattr(usage, 'input_tokens', None)
        or 0
    )
    completion = (
        getattr(usage, 'completion_tokens', None)
        or getattr(usage, 'output_tokens', None)
        or 0
    )
    if prompt or completion:
        return int(prompt) + int(completion)
    return int(getattr(usage, 'total_tokens', 0) or 0)


def record_llm_usage(
    *,
    provider: str,
    usage,
    model: str = '',
    idempotency_key: str | None = None,
) -> CreditLedgerEntry | None:
    from apps.billing.services.credits.product import skip_vendor_debit_for_feature

    if skip_vendor_debit_for_feature():
        return None
    tokens = tokens_from_usage(usage)
    if tokens <= 0:
        return None
    source = (
        CreditLedgerEntry.Source.ANTHROPIC
        if provider == 'anthropic'
        else CreditLedgerEntry.Source.OPENAI
    )
    rate_source = 'anthropic_tokens' if provider == 'anthropic' else 'openai_tokens'
    return record_usage(
        source=source,
        raw_quantity=tokens,
        idempotency_key=idempotency_key,
        metadata={'model': model, 'tokens': tokens, 'rate_source': rate_source},
    )


def format_vendor_cost_usd(amount) -> str | None:
    if amount is None or amount == '':
        return None
    try:
        value = Decimal(str(amount))
    except Exception:
        return None
    return format(value, 'f')


def stamp_vendor_cost(entry: CreditLedgerEntry | None, vendor_cost_usd) -> CreditLedgerEntry | None:
    """Save the provider's dollar amount on a ledger row. Does not change credits."""
    cost = format_vendor_cost_usd(vendor_cost_usd)
    if entry is None or cost is None:
        return entry
    meta = dict(entry.metadata or {})
    if meta.get('vendor_cost_usd') == cost:
        return entry
    meta['vendor_cost_usd'] = cost
    entry.metadata = meta
    entry.save(update_fields=['metadata'])
    return entry


def record_vendor_cost(
    *,
    source: str,
    vendor_cost_usd,
    idempotency_key: str,
    metadata: dict | None = None,
    feature: str | None = None,
) -> CreditLedgerEntry | None:
    """
    Store a provider dollar amount without debiting workspace credits.

    Used when the API returns a price and there is no customer-credit row
    for that call (Perplexity), or when Apify reports dollars but no compute units.
    """
    cost = format_vendor_cost_usd(vendor_cost_usd)
    if cost is None:
        return None
    ctx = get_credits_context()
    workspace_id = ctx.workspace_id
    if not workspace_id:
        logger.warning(
            'Skipping vendor cost record: no workspace context (source=%s)',
            source,
        )
        return None
    key = (idempotency_key or '').strip()
    if not key:
        return None
    meta = dict(metadata or {})
    meta['vendor_cost_usd'] = cost
    existing = CreditLedgerEntry.objects.filter(idempotency_key=key).first()
    if existing:
        return stamp_vendor_cost(existing, cost)
    try:
        return CreditLedgerEntry.objects.create(
            workspace_id=workspace_id,
            user_id=ctx.user_id or None,
            direction=CreditLedgerEntry.Direction.DEBIT,
            source=source[:64],
            feature=(feature if feature is not None else ctx.feature) or '',
            raw_unit='usd',
            raw_quantity=Decimal(cost),
            multiplier=Decimal('0'),
            credits=Decimal('0'),
            idempotency_key=key,
            reference_type=ctx.reference_type or '',
            reference_id=(ctx.reference_id or '')[:64],
            metadata=meta,
        )
    except Exception:
        logger.exception('Failed to record vendor cost source=%s', source)
        return CreditLedgerEntry.objects.filter(idempotency_key=key).first()


def record_apify_compute_units(
    *,
    run_id: str,
    compute_units,
    actor: str = '',
    usage_total_usd=None,
) -> CreditLedgerEntry | None:
    if not run_id:
        return None
    cost = format_vendor_cost_usd(usage_total_usd)
    units = None
    if compute_units is not None:
        parsed = Decimal(str(compute_units))
        if parsed > 0:
            units = parsed
    if units is None:
        return record_vendor_cost(
            source=CreditLedgerEntry.Source.APIFY,
            vendor_cost_usd=cost,
            idempotency_key=f'apify:run:{run_id}',
            metadata={'run_id': run_id, 'actor': actor},
        )
    meta = {'run_id': run_id, 'actor': actor}
    if cost is not None:
        meta['vendor_cost_usd'] = cost
    entry = record_usage(
        source=CreditLedgerEntry.Source.APIFY,
        raw_quantity=units,
        idempotency_key=f'apify:run:{run_id}',
        metadata=meta,
    )
    return stamp_vendor_cost(entry, cost)
