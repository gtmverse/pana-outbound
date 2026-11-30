"""
Tests for expense ROI and event revenue from HubSpot deals.
"""
from decimal import Decimal
from unittest.mock import patch, MagicMock
from django.test import TestCase
from django.contrib.auth import get_user_model
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.expenses.models import Expense, Budget, ExpenseCategory
from apps.expenses.models.expense import ExpenseStatus
from apps.expenses.services.expense_roi_service import (
    get_event_expense_summary,
    get_workspace_expense_summary,
    get_expenses_without_event_summary,
)
from apps.expenses.services.event_roi_revenue_service import (
    get_event_revenue_from_hubspot_deals,
)
from apps.integrations.services.hubspot_service import (
    get_closed_won_deal_amounts,
    fetch_contact_deal_associations_batch,
    fetch_deals_batch,
)

User = get_user_model()


class EventROIRevenueServiceTests(TestCase):
    """Test event ROI revenue from HubSpot deals."""

    def setUp(self):
        self.user = User.objects.create_user(
            email="test@example.com",
            password="testpass123",
        )
        self.workspace = Workspace.objects.create(name="Test Workspace")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Test Event",
            owner=self.user,
            start_date="2025-01-15",
            end_date="2025-01-15",
        )
        self.person = Person.objects.create(
            primary_email="lead@example.com",
            full_name="Test Lead",
        )

    def test_no_leads_returns_zero(self):
        """When event has no leads with matched_crm_id, revenue is 0."""
        with patch(
            "apps.integrations.services.credential_resolver.resolve_hubspot_auth"
        ) as mock_resolve:
            mock_resolve.side_effect = Exception("Should not be called")
            rev = get_event_revenue_from_hubspot_deals(
                str(self.workspace.id), str(self.event.id)
            )
            self.assertEqual(rev, 0.0)
            mock_resolve.assert_not_called()

    def test_no_hubspot_integration_returns_zero(self):
        """When HubSpot not connected, revenue is 0."""
        Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person,
            source="crm",
            matched_crm_id="12345",
            first_name="Test",
            last_name="Lead",
            captured_by=self.user,
        )
        rev = get_event_revenue_from_hubspot_deals(
            str(self.workspace.id), str(self.event.id)
        )
        self.assertEqual(rev, 0.0)

    @patch(
        "apps.integrations.services.hubspot_service.get_closed_won_deal_amounts"
    )
    @patch(
        "apps.integrations.services.hubspot_service.get_valid_access_token"
    )
    @patch(
        "apps.integrations.services.credential_resolver.resolve_hubspot_auth"
    )
    def test_revenue_from_hubspot_deals(
        self, mock_resolve, mock_token, mock_deal_amounts
    ):
        """When HubSpot connected and leads have closed deals, revenue is summed."""
        Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person,
            source="crm",
            matched_crm_id="12345",
            first_name="Test",
            last_name="Lead",
            captured_by=self.user,
        )
        mock_integration = MagicMock()
        mock_integration.workspace_id = self.workspace.id
        mock_resolve.return_value = mock_integration
        mock_token.return_value = ("access_token", None)
        mock_deal_amounts.return_value = {"12345": 5000.0}

        rev = get_event_revenue_from_hubspot_deals(
            str(self.workspace.id), str(self.event.id)
        )
        self.assertEqual(rev, 5000.0)
        mock_deal_amounts.assert_called_once()
        call_args = mock_deal_amounts.call_args[0]
        self.assertEqual(call_args[1], ["12345"])

    def test_excludes_empty_matched_crm_id(self):
        """Leads with empty matched_crm_id are excluded."""
        Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person,
            source="manual",
            matched_crm_id="",
            first_name="Manual",
            last_name="Lead",
            captured_by=self.user,
        )
        rev = get_event_revenue_from_hubspot_deals(
            str(self.workspace.id), str(self.event.id)
        )
        self.assertEqual(rev, 0.0)


class HubSpotDealsServiceTests(TestCase):
    """Test HubSpot deals service logic."""

    def test_get_closed_won_deal_amounts_empty_contacts(self):
        """Empty contact list returns empty dict."""
        result = get_closed_won_deal_amounts("token", [])
        self.assertEqual(result, {})

    @patch(
        "apps.integrations.services.hubspot_service.fetch_deals_batch"
    )
    @patch(
        "apps.integrations.services.hubspot_service.fetch_contact_deal_associations_batch"
    )
    def test_get_closed_won_deal_amounts_filters_stage(
        self, mock_assoc, mock_deals
    ):
        """Only closedwon deals are counted."""
        mock_assoc.return_value = {"100": ["deal1", "deal2"]}
        # fetch_deals_batch returns (deals_list, error)
        mock_deals.return_value = (
            [
                {
                    "id": "deal1",
                    "properties": {
                        "amount": "1000",
                        "dealstage": "closedwon",
                    },
                },
                {
                    "id": "deal2",
                    "properties": {
                        "amount": "500",
                        "dealstage": "closedlost",
                    },
                },
            ],
            None,
        )
        result = get_closed_won_deal_amounts("token", ["100"])
        self.assertEqual(result["100"], 1000.0)

    @patch(
        "apps.integrations.services.hubspot_service.fetch_deals_batch"
    )
    @patch(
        "apps.integrations.services.hubspot_service.fetch_contact_deal_associations_batch"
    )
    def test_get_closed_won_deal_amounts_handles_dealstage_case(
        self, mock_assoc, mock_deals
    ):
        """dealstage comparison is case-insensitive."""
        mock_assoc.return_value = {"100": ["deal1"]}
        mock_deals.return_value = (
            [
                {
                    "id": "deal1",
                    "properties": {
                        "amount": "2000",
                        "dealstage": "closedwon",
                    },
                },
            ],
            None,
        )
        result = get_closed_won_deal_amounts("token", ["100"])
        self.assertEqual(result["100"], 2000.0)

    @patch(
        "apps.integrations.services.hubspot_service.fetch_deals_batch"
    )
    @patch(
        "apps.integrations.services.hubspot_service.fetch_contact_deal_associations_batch"
    )
    def test_get_closed_won_deal_amounts_handles_missing_amount(
        self, mock_assoc, mock_deals
    ):
        """Deals with missing amount are treated as 0."""
        mock_assoc.return_value = {"100": ["deal1"]}
        mock_deals.return_value = (
            [
                {
                    "id": "deal1",
                    "properties": {
                        "amount": None,
                        "dealstage": "closedwon",
                    },
                },
            ],
            None,
        )
        result = get_closed_won_deal_amounts("token", ["100"])
        self.assertEqual(result["100"], 0.0)


class ExpenseROIServiceTests(TestCase):
    """Test expense ROI service with revenue and profit."""

    def setUp(self):
        self.user = User.objects.create_user(
            email="roi@example.com",
            password="testpass123",
        )
        self.workspace = Workspace.objects.create(name="ROI Workspace")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="ROI Event",
            owner=self.user,
            start_date="2025-01-20",
            end_date="2025-01-20",
        )

    @patch(
        "apps.expenses.services.event_roi_revenue_service.get_event_revenue_from_hubspot_deals"
    )
    def test_event_summary_includes_revenue_profit(self, mock_revenue):
        """Event expense summary includes revenue, profit, has_profit."""
        mock_revenue.return_value = 10000.0
        Budget.objects.create(
            workspace=self.workspace,
            event=self.event,
            total_budget=Decimal("5000"),
            currency="USD",
        )
        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            amount=Decimal("3000"),
            currency="USD",
            amount_base=Decimal("3000"),
            exchange_rate=Decimal("1"),
            base_currency_at_save="USD",
            status=ExpenseStatus.APPROVED,
            created_by=self.user,
        )
        data = get_event_expense_summary(
            str(self.event.id), str(self.workspace.id)
        )
        self.assertIsNotNone(data)
        self.assertEqual(data["revenue"], 10000.0)
        self.assertEqual(data["profit"], 7000.0)
        self.assertTrue(data["has_profit"])
        self.assertEqual(data["total_spend"], 3000.0)

    @patch(
        "apps.expenses.services.event_roi_revenue_service.get_event_revenue_from_hubspot_deals"
    )
    def test_event_summary_no_profit_when_revenue_less_than_spend(
        self, mock_revenue
    ):
        """has_profit is False when revenue < spend."""
        mock_revenue.return_value = 1000.0
        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            amount=Decimal("5000"),
            amount_base=Decimal("5000"),
            exchange_rate=Decimal("1"),
            base_currency_at_save="USD",
            status=ExpenseStatus.APPROVED,
            created_by=self.user,
        )
        data = get_event_expense_summary(
            str(self.event.id), str(self.workspace.id)
        )
        self.assertEqual(data["revenue"], 1000.0)
        self.assertEqual(data["total_spend"], 5000.0)
        self.assertEqual(data["profit"], -4000.0)
        self.assertFalse(data["has_profit"])

    def test_expenses_without_event_has_revenue_profit_fields(self):
        """General (no event) summary has revenue=0, profit=-spend."""
        Expense.objects.create(
            workspace=self.workspace,
            event=None,
            amount=Decimal("2000"),
            amount_base=Decimal("2000"),
            exchange_rate=Decimal("1"),
            base_currency_at_save="USD",
            status=ExpenseStatus.APPROVED,
            created_by=self.user,
        )
        data = get_expenses_without_event_summary(str(self.workspace.id))
        self.assertEqual(data["revenue"], 0.0)
        self.assertEqual(data["total_spend"], 2000.0)
        self.assertEqual(data["profit"], -2000.0)
        self.assertFalse(data["has_profit"])

    def test_event_not_found_returns_none(self):
        """Non-existent event returns None."""
        import uuid

        data = get_event_expense_summary(
            str(uuid.uuid4()), str(self.workspace.id)
        )
        self.assertIsNone(data)

    @patch("apps.expenses.services.currency_aggregation.convert")
    def test_mixed_currency_excludes_non_matching_from_totals(self, mock_convert):
        """Rollups use effective base amounts; unconverted foreign expenses are flagged."""
        mock_convert.return_value = (None, None)
        Budget.objects.create(
            workspace=self.workspace,
            event=self.event,
            total_budget=Decimal("10000"),
            currency="USD",
        )
        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="USD expense",
            amount=Decimal("1000"),
            currency="USD",
            amount_base=Decimal("1000"),
            exchange_rate=Decimal("1"),
            base_currency_at_save="USD",
            status=ExpenseStatus.APPROVED,
            created_by=self.user,
        )
        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="INR expense",
            amount=Decimal("50000"),
            currency="INR",
            amount_base=None,
            status=ExpenseStatus.APPROVED,
            created_by=self.user,
        )
        data = get_event_expense_summary(
            str(self.event.id), str(self.workspace.id)
        )
        self.assertEqual(data["total_spend"], 1000.0)
        self.assertTrue(data["has_unconverted"])
        self.assertEqual(data["unconverted_count"], 1)

    def test_workspace_summary_includes_base_currency(self):
        """Workspace summary returns base_currency code."""
        data = get_workspace_expense_summary(str(self.workspace.id))
        self.assertIn("base_currency", data)
        self.assertEqual(data["base_currency"], "USD")

    @patch(
        "apps.expenses.services.event_roi_revenue_service.get_event_revenue_from_hubspot_deals"
    )
    def test_event_allocated_budget_uses_locked_base_amount(
        self, mock_revenue
    ):
        """Event ROI uses stored allocated_budget_base, not live FX."""
        mock_revenue.return_value = 0.0
        self.workspace.currency = "INR"
        self.workspace.save(update_fields=["currency"])
        self.event.allocated_budget = Decimal("24500")
        self.event.allocated_budget_currency = "USD"
        self.event.allocated_budget_base = Decimal("2040000")
        self.event.allocated_budget_base_currency_at_save = "INR"
        self.event.allocated_budget_exchange_rate = Decimal("83.27")
        self.event.save()

        data = get_event_expense_summary(
            str(self.event.id), str(self.workspace.id)
        )
        self.assertEqual(data["allocated_budget"], 2040000.0)
        self.assertEqual(data["allocated_budget_original"], 24500.0)
        self.assertEqual(data["allocated_budget_currency"], "USD")
        self.assertFalse(data["allocated_budget_unconverted"])

    @patch(
        "apps.expenses.services.event_roi_revenue_service.get_event_revenue_from_hubspot_deals"
    )
    def test_event_budget_uses_locked_total_budget_base(self, mock_revenue):
        """Event ROI prefers budget.total_budget_base over raw total_budget."""
        mock_revenue.return_value = 0.0
        self.workspace.currency = "INR"
        self.workspace.save(update_fields=["currency"])
        Budget.objects.create(
            workspace=self.workspace,
            event=self.event,
            total_budget=Decimal("24500"),
            total_budget_base=Decimal("2040000"),
            currency="USD",
            base_currency_at_save="INR",
            exchange_rate=Decimal("83.27"),
        )
        data = get_event_expense_summary(
            str(self.event.id), str(self.workspace.id)
        )
        self.assertEqual(data["allocated_budget"], 2040000.0)
        self.assertFalse(data["allocated_budget_unconverted"])

    def test_event_budget_display_prefers_budget_record(self):
        """Event serializer resolves allocated budget from Budget when present."""
        from apps.events.api.serializers import EventSerializer

        Budget.objects.filter(event=self.event).delete()
        self.workspace.currency = "USD"
        self.workspace.save(update_fields=["currency"])
        self.event.allocated_budget = Decimal("24500")
        self.event.save(update_fields=["allocated_budget"])
        Budget.objects.create(
            workspace=self.workspace,
            event=self.event,
            total_budget=Decimal("34500"),
            total_budget_base=Decimal("34500"),
            currency="USD",
            base_currency_at_save="USD",
        )
        data = EventSerializer(self.event).data
        self.assertEqual(float(data["effective_allocated_budget"]), 34500.0)
        self.assertEqual(data["budget_base_currency"], "USD")

    @patch(
        "apps.expenses.services.event_roi_revenue_service.get_event_revenue_from_hubspot_deals"
    )
    @patch("apps.expenses.services.expense_roi_service.convert")
    def test_event_allocated_budget_unconverted_when_no_base(
        self, mock_convert, mock_revenue
    ):
        """Foreign-currency budget without locked base is flagged when FX unavailable."""
        mock_revenue.return_value = 0.0
        mock_convert.return_value = (None, None)
        self.workspace.currency = "INR"
        self.workspace.save(update_fields=["currency"])
        self.event.allocated_budget = Decimal("24500")
        self.event.allocated_budget_currency = "USD"
        self.event.allocated_budget_base = None
        self.event.save()

        data = get_event_expense_summary(
            str(self.event.id), str(self.workspace.id)
        )
        self.assertTrue(data["allocated_budget_unconverted"])
        self.assertEqual(data["allocated_budget"], 0.0)

    @patch(
        "apps.expenses.services.event_roi_revenue_service.get_event_revenue_from_hubspot_deals"
    )
    @patch("apps.expenses.services.expense_roi_service.convert")
    def test_event_allocated_budget_live_fx_when_no_locked_base(
        self, mock_convert, mock_revenue
    ):
        """Foreign-currency budget without locked base converts via live FX when available."""
        mock_revenue.return_value = 0.0
        mock_convert.return_value = (Decimal("2874450"), Decimal("83.27"))
        self.workspace.currency = "INR"
        self.workspace.save(update_fields=["currency"])
        self.event.allocated_budget = Decimal("34500")
        self.event.allocated_budget_currency = "USD"
        self.event.allocated_budget_base = None
        self.event.save()

        data = get_event_expense_summary(
            str(self.event.id), str(self.workspace.id)
        )
        self.assertFalse(data["allocated_budget_unconverted"])
        self.assertEqual(data["allocated_budget"], 2874450.0)

    @patch(
        "apps.expenses.services.event_roi_revenue_service.get_event_revenue_from_hubspot_deals"
    )
    @patch("apps.expenses.services.currency_aggregation.convert")
    def test_usd_expense_converts_for_inr_workspace_with_stale_locked_base(
        self, mock_convert, mock_revenue
    ):
        """USD expenses saved under a prior base currency roll up via live FX."""
        mock_revenue.return_value = 0.0
        mock_convert.return_value = (Decimal("149886"), Decimal("83.27"))
        self.workspace.currency = "INR"
        self.workspace.save(update_fields=["currency"])
        Expense.objects.create(
            workspace=self.workspace,
            event=self.event,
            name="Flight",
            amount=Decimal("1800"),
            currency="USD",
            amount_base=Decimal("1800"),
            exchange_rate=Decimal("1"),
            base_currency_at_save="USD",
            status=ExpenseStatus.APPROVED,
            created_by=self.user,
        )

        data = get_event_expense_summary(
            str(self.event.id), str(self.workspace.id)
        )
        self.assertEqual(data["total_spend"], 149886.0)
        self.assertFalse(data["has_unconverted"])
