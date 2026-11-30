from decimal import Decimal

from django.test import SimpleTestCase, override_settings

from apps.billing.services.credits.rates import calculate_credits


@override_settings(
    CREDIT_RATES={
        'apollo_people_match': {'unit': 'call', 'multiplier': '1'},
        'apollo_phone_reveal': {'unit': 'call', 'multiplier': '8'},
        'openai_tokens': {'unit': 'token', 'multiplier': '0.001'},
        'apify_compute_unit': {'unit': 'compute_unit', 'multiplier': '10'},
    }
)
class CalculateCreditsTests(SimpleTestCase):
    def test_integer_call_rate(self):
        credits, multiplier, unit = calculate_credits('apollo_people_match', 1)
        self.assertEqual(credits, Decimal('1.0000'))
        self.assertEqual(multiplier, Decimal('1'))
        self.assertEqual(unit, 'call')

    def test_token_rate_ceils_to_four_decimals(self):
        credits, multiplier, unit = calculate_credits('openai', 1)
        self.assertEqual(credits, Decimal('0.0010'))
        self.assertEqual(multiplier, Decimal('0.001'))
        self.assertEqual(unit, 'token')

    def test_token_partial_ceils(self):
        credits, _, _ = calculate_credits('openai_tokens', Decimal('1.1'))
        self.assertEqual(credits, Decimal('0.0011'))

    def test_apify_source_alias(self):
        credits, multiplier, unit = calculate_credits('apify', Decimal('0.25'))
        self.assertEqual(credits, Decimal('2.5000'))
        self.assertEqual(multiplier, Decimal('10'))
        self.assertEqual(unit, 'compute_unit')

    def test_unknown_source_raises(self):
        with self.assertRaises(ValueError):
            calculate_credits('unknown_source', 1)
