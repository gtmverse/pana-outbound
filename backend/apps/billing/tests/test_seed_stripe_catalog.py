"""seed_stripe_catalog replaces a Stripe Price whose amount changed in the CSV."""

from io import StringIO
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import stripe as stripe_lib
from django.core.management import call_command
from django.test import TestCase, override_settings

from apps.billing.catalog import load_catalog
from apps.billing.management.commands.seed_stripe_catalog import _price_differences


def _row(key):
    return next(r for r in load_catalog() if r.lookup_key == key)


def _stripe_price(row, *, price_id='price_old', inr=None, amount=None):
    return {
        'id': price_id,
        'currency': row.currency.lower(),
        'unit_amount': row.unit_amount if amount is None else amount,
        'recurring': {'interval': row.interval or 'month'},
        'currency_options': {
            'inr': {'unit_amount': row.inr_unit_amount if inr is None else inr},
        },
    }


class PriceDifferencesTests(TestCase):
    def test_matching_price_has_no_differences(self):
        row = _row('olai_pro_usd_yearly')
        self.assertEqual(_price_differences(_stripe_price(row), row), [])

    def test_inr_amount_change_is_detected(self):
        row = _row('olai_pro_usd_yearly')
        diff = _price_differences(_stripe_price(row, inr=499000), row)
        self.assertEqual(diff, ['INR 499000 -> 499900'])


@override_settings(STRIPE_SECRET_KEY='sk_test_x')
class SeedReplacesChangedPriceTests(TestCase):
    @patch('apps.billing.management.commands.seed_stripe_catalog.stripe')
    def test_changed_price_is_recreated_with_transferred_lookup_key(self, mock_stripe):
        mock_stripe.error = stripe_lib.error
        mock_stripe.Product.list.return_value.auto_paging_iter.return_value = []
        mock_stripe.Product.create.side_effect = lambda **kw: SimpleNamespace(
            id=f"prod_{kw['metadata']['plan_tier']}"
        )
        mock_stripe.Price.create.return_value = SimpleNamespace(id='price_new')

        team_yearly = _row('olai_team_usd_yearly')

        def _list(lookup_keys, **_kw):
            key = lookup_keys[0]
            if key == 'olai_team_usd_yearly':
                data = [_stripe_price(team_yearly, inr=999000)]
            else:
                row = _row(key)
                data = [_stripe_price(row, price_id=f'price_{key}')]
            return MagicMock(data=data)

        mock_stripe.Price.list.side_effect = _list

        call_command('seed_stripe_catalog', stdout=StringIO())

        self.assertEqual(mock_stripe.Price.create.call_count, 1)
        params = mock_stripe.Price.create.call_args.kwargs
        self.assertEqual(params['lookup_key'], 'olai_team_usd_yearly')
        self.assertTrue(params['transfer_lookup_key'])
        self.assertEqual(params['currency_options'], {'inr': {'unit_amount': 999900}})
        mock_stripe.Price.modify.assert_called_once_with('price_old', active=False)
