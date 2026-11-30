"""Create/update Stripe Products and Prices from docs/billing/stripe-product-catalog.csv."""

from __future__ import annotations

from collections import defaultdict

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

import stripe

from apps.billing.catalog import load_catalog


def _get(obj, key, default=None):
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


def _price_differences(price, row) -> list[str]:
    """What differs between an existing Stripe Price and its CSV row (empty = same)."""
    diff: list[str] = []
    currency = (_get(price, 'currency') or '').lower()
    if currency != row.currency.lower():
        diff.append(f'currency {currency} -> {row.currency.lower()}')
    amount = _get(price, 'unit_amount')
    if amount != row.unit_amount:
        diff.append(f'{row.currency.upper()} {amount} -> {row.unit_amount}')
    if row.price_type == 'recurring':
        interval = _get(_get(price, 'recurring'), 'interval')
        want = row.interval or 'month'
        if interval != want:
            diff.append(f'interval {interval} -> {want}')
    if row.inr_unit_amount and row.currency.upper() != 'INR':
        inr = _get(_get(price, 'currency_options') or {}, 'inr')
        inr_amount = _get(inr, 'unit_amount')
        if inr_amount != row.inr_unit_amount:
            diff.append(f'INR {inr_amount} -> {row.inr_unit_amount}')
    return diff


class Command(BaseCommand):
    help = 'Seed Stripe product catalog from docs/billing/stripe-product-catalog.csv'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Print actions without calling Stripe',
        )

    def handle(self, *args, **options):
        dry_run = bool(options['dry_run'])
        secret = (getattr(settings, 'STRIPE_SECRET_KEY', '') or '').strip()
        if not dry_run and not secret:
            raise CommandError('STRIPE_SECRET_KEY is not set')

        if not dry_run:
            stripe.api_key = secret

        rows = load_catalog()
        if not rows:
            raise CommandError('Catalog CSV is empty')

        # One Stripe Product per plan_tier
        by_tier: dict[str, list] = defaultdict(list)
        for row in rows:
            by_tier[row.plan_tier].append(row)

        product_ids: dict[str, str] = {}
        created_prices: list[str] = []

        for plan_tier, tier_rows in by_tier.items():
            sample = tier_rows[0]
            metadata = {
                'plan_tier': plan_tier,
                'segment': sample.segment,
            }
            if sample.ai_credits is not None:
                metadata['ai_credits'] = str(sample.ai_credits)
            if sample.users is not None:
                metadata['users'] = str(sample.users)
            if sample.contacts is not None:
                metadata['contacts'] = str(sample.contacts)
            if sample.emails_month is not None:
                metadata['emails_month'] = str(sample.emails_month)
            if sample.events is not None:
                metadata['events'] = str(sample.events)

            existing = None
            if not dry_run:
                # Prefer product with matching metadata.plan_tier
                listed = stripe.Product.list(limit=100, active=True)
                for p in listed.auto_paging_iter():
                    meta = getattr(p, 'metadata', None) or {}
                    if meta.get('plan_tier') == plan_tier:
                        existing = p
                        break

            if dry_run:
                self.stdout.write(
                    f"[dry-run] product upsert name={sample.product_name!r} plan_tier={plan_tier}"
                )
                product_ids[plan_tier] = f'prod_dry_{plan_tier}'
            elif existing:
                product = stripe.Product.modify(
                    existing.id,
                    name=sample.product_name,
                    description=sample.product_description or None,
                    metadata=metadata,
                )
                product_ids[plan_tier] = product.id
                self.stdout.write(f"Updated product {product.id} ({plan_tier})")
            else:
                product = stripe.Product.create(
                    name=sample.product_name,
                    description=sample.product_description or None,
                    metadata=metadata,
                )
                product_ids[plan_tier] = product.id
                self.stdout.write(f"Created product {product.id} ({plan_tier})")

            for row in tier_rows:
                if dry_run:
                    inr = f" +INR {row.inr_unit_amount}" if row.inr_unit_amount else ''
                    self.stdout.write(
                        f"  [dry-run] price {row.lookup_key} "
                        f"{row.currency} {row.unit_amount}{inr} {row.price_type}"
                    )
                    created_prices.append(row.lookup_key)
                    continue

                existing_prices = stripe.Price.list(
                    lookup_keys=[row.lookup_key],
                    limit=1,
                    expand=['data.currency_options'],
                )
                old_price = existing_prices.data[0] if existing_prices.data else None
                old_price_id = _get(old_price, 'id')
                if old_price is not None:
                    diff = _price_differences(old_price, row)
                    if not diff:
                        self.stdout.write(
                            f"  Price exists {old_price_id} "
                            f"lookup_key={row.lookup_key}"
                        )
                        created_prices.append(row.lookup_key)
                        continue
                    # Stripe Price amounts are immutable: create a replacement
                    # and move the lookup_key to it. Existing subscriptions
                    # stay on the old (archived) price until changed.
                    self.stdout.write(
                        f"  Price {old_price_id} lookup_key={row.lookup_key} "
                        f"changed ({'; '.join(diff)}) — replacing"
                    )

                price_meta = {
                    'plan_tier': row.plan_tier,
                    'segment': row.segment,
                    'lookup_key': row.lookup_key,
                }
                if row.ai_credits is not None:
                    price_meta['ai_credits'] = str(row.ai_credits)
                params: dict = {
                    'product': product_ids[plan_tier],
                    'currency': row.currency.lower(),
                    'unit_amount': row.unit_amount,
                    'lookup_key': row.lookup_key,
                    'metadata': price_meta,
                }
                if row.price_type == 'recurring':
                    params['recurring'] = {'interval': row.interval or 'month'}
                if row.inr_unit_amount and row.currency.upper() != 'INR':
                    # One multi-currency Price: Stripe shows INR to Indian customers.
                    params['currency_options'] = {
                        'inr': {'unit_amount': row.inr_unit_amount},
                    }
                if old_price is not None:
                    params['transfer_lookup_key'] = True
                price = stripe.Price.create(**params)
                created_prices.append(row.lookup_key)
                self.stdout.write(
                    f"  Created price {price.id} lookup_key={row.lookup_key}"
                )
                if old_price is not None:
                    try:
                        stripe.Price.modify(old_price_id, active=False)
                        self.stdout.write(f"  Archived old price {old_price_id}")
                    except stripe.error.StripeError as e:
                        # e.g. it is the product's default_price; lookup_key already moved.
                        self.stdout.write(
                            self.style.WARNING(
                                f"  Could not archive old price {old_price_id}: {e}"
                            )
                        )

        # Suggested env for team plans (subscription checkout)
        team_keys = [
            r.lookup_key
            for r in rows
            if r.segment == 'team' and r.price_type == 'recurring'
        ]
        # Put popular first
        popular = [
            r.lookup_key
            for r in rows
            if r.lookup_key in team_keys and r.popular
        ]
        ordered = popular + [k for k in team_keys if k not in popular]
        self.stdout.write('')
        self.stdout.write('Suggested env:')
        self.stdout.write(
            'STRIPE_PRICE_LOOKUP_KEYS=' + ','.join(ordered)
        )
        self.stdout.write(self.style.SUCCESS(f'Done ({len(created_prices)} prices).'))
