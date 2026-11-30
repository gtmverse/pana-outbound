"""One email stays on the product it already belongs to."""

from types import SimpleNamespace
from unittest.mock import patch

from django.test import SimpleTestCase

from apps.users.services.cross_product_account import (
    ACCOUNT_ON_EVENTS,
    ACCOUNT_ON_OLAI,
    EMAIL_ALREADY_EXISTS,
    REQUEST_ACCESS,
    cross_product_conflict,
    email_already_exists,
    product_from_payload,
)


def _user(segment, email="arun@mathiverse.com", name="Arun"):
    return SimpleNamespace(
        email=email,
        name=name,
        metadata={"plan_segment": segment},
    )


class CrossProductAccountTests(SimpleTestCase):
    def test_same_product_is_not_a_conflict(self):
        self.assertIsNone(cross_product_conflict(_user("individual"), "olai"))
        self.assertIsNone(cross_product_conflict(_user("team"), "events"))

    def test_events_account_on_olai(self):
        conflict = cross_product_conflict(_user("team"), "olai")
        self.assertEqual(conflict["code"], ACCOUNT_ON_EVENTS)
        self.assertEqual(conflict["name"], "Arun")

    @patch(
        "apps.users.services.cross_product_account.events_workspace_for_email",
        return_value=SimpleNamespace(name="Mathiverse"),
    )
    def test_olai_account_on_events_with_team_workspace(self, _ws):
        conflict = cross_product_conflict(_user("individual"), "events")
        self.assertEqual(conflict["code"], REQUEST_ACCESS)
        self.assertEqual(conflict["workspace_name"], "Mathiverse")

    @patch(
        "apps.users.services.cross_product_account.events_workspace_for_email",
        return_value=None,
    )
    def test_olai_account_on_events_without_team_workspace(self, _ws):
        conflict = cross_product_conflict(_user("individual"), "events")
        self.assertEqual(conflict["code"], ACCOUNT_ON_OLAI)
        self.assertIsNone(conflict["workspace_name"])

    def test_missing_product_is_not_a_conflict(self):
        self.assertIsNone(cross_product_conflict(_user("team"), ""))

    def test_payload_plan_segment_selects_the_product(self):
        self.assertEqual(
            product_from_payload({"plan_segment": "individual"}),
            "olai",
        )
        self.assertEqual(product_from_payload({"plan": "team"}), "events")
        self.assertEqual(
            product_from_payload({"product": "events", "plan_segment": "individual"}),
            "events",
        )
        self.assertEqual(product_from_payload({}), "")

    def test_same_product_duplicate_has_its_own_code(self):
        payload = email_already_exists(_user("individual"))
        self.assertEqual(payload["code"], EMAIL_ALREADY_EXISTS)
