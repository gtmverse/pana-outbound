from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.expenses.models.invoice import Invoice
from apps.users.models import IndividualExpense
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


@override_settings(RATELIMIT_ENABLE=False)
class IndividualExpenseApiTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(email="expense-owner@example.com", password="password")
        self.other = User.objects.create_user(email="expense-other@example.com", password="password")
        self.workspace = Workspace.objects.create(name="Expense WS", owner=self.owner)
        WorkspaceMembership.objects.create(
            user=self.owner, workspace=self.workspace, role="owner", is_active=True
        )
        WorkspaceMembership.objects.create(
            user=self.other, workspace=self.workspace, role="member", is_active=True
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.owner)
        self.other_client = APIClient()
        self.other_client.force_authenticate(user=self.other)
        self.url = f"/api/v1/users/workspaces/{self.workspace.id}/expenses/"

    def _payload(self, **overrides):
        body = {
            "title": "Lunch",
            "spent_on": "2026-09-24",
            "currency": "usd",
            "category": "Meals",
            "notes": "Client lunch",
            "bill_file_url": "https://cdn.example.com/bills/lunch.pdf",
            "bill_file_name": "lunch.pdf",
            "bill_content_type": "application/pdf",
            "line_items": [
                {"description": "Food", "amount": "18.50"},
                {"description": "Tip", "amount": "3.50"},
            ],
        }
        body.update(overrides)
        return body

    def test_owner_can_create_edit_and_total_line_items(self):
        created = self.client.post(self.url, self._payload(), format="json")
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data["amount"], "22.00")
        self.assertEqual(created.data["currency"], "USD")
        self.assertEqual(created.data["bill_file_url"], "https://cdn.example.com/bills/lunch.pdf")
        self.assertEqual(created.data["bill_file_name"], "lunch.pdf")
        self.assertEqual(created.data["line_items"][0]["quantity"], "1.00")
        self.assertEqual(created.data["line_items"][0]["unit_price"], "18.50")
        self.assertEqual(created.data["line_items"][0]["amount"], "18.50")
        self.assertEqual(created.data["created_by_email"], "expense-owner@example.com")
        self.assertTrue(created.data["created_at"])
        self.assertEqual(Invoice.objects.count(), 0)

        expense_id = created.data["id"]
        detail = f"{self.url}{expense_id}/"
        updated = self.client.patch(
            detail,
            {
                "title": "Team lunch",
                "line_items": [{"description": "Food", "quantity": "2", "unit_price": "5.00"}],
                "bill_file_url": "",
            },
            format="json",
        )
        self.assertEqual(updated.status_code, 200, updated.data)
        self.assertEqual(updated.data["title"], "Team lunch")
        self.assertEqual(updated.data["amount"], "10.00")
        self.assertEqual(updated.data["line_items"][0]["quantity"], "2.00")
        self.assertEqual(updated.data["line_items"][0]["unit_price"], "5.00")
        self.assertEqual(updated.data["bill_file_url"], "")
        self.assertEqual(len(updated.data["line_items"]), 1)

        listed = self.client.get(self.url)
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data["count"], 1)

        removed = self.client.delete(detail)
        self.assertEqual(removed.status_code, 204)
        self.assertFalse(IndividualExpense.objects.filter(pk=expense_id).exists())

    def test_another_member_cannot_read_the_expense(self):
        created = self.client.post(self.url, self._payload(), format="json")
        expense_id = created.data["id"]

        listed = self.other_client.get(self.url)
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data["results"], [])

        hidden = self.other_client.get(f"{self.url}{expense_id}/")
        self.assertEqual(hidden.status_code, 404)
        self.assertTrue(IndividualExpense.objects.filter(pk=expense_id, owner=self.owner).exists())

    def test_summary_totals_this_month_by_category(self):
        today = timezone.localdate()
        self.client.post(self.url, self._payload(spent_on=today.isoformat()), format="json")
        self.client.post(
            self.url,
            self._payload(
                title="Old train",
                spent_on="2020-01-02",
                category="Travel",
                line_items=[{"description": "Ticket", "amount": "40.00"}],
                bill_file_url="",
            ),
            format="json",
        )
        summary = self.client.get(f"{self.url}summary/")
        self.assertEqual(summary.status_code, 200, summary.data)
        self.assertEqual(summary.data["count"], 2)
        self.assertEqual(summary.data["month_count"], 1)
        self.assertEqual(summary.data["month_total"], "22.00")
        self.assertEqual(summary.data["by_category"], [{"category": "Meals", "total": "22.00"}])

    def test_rejects_a_bill_that_is_not_a_url(self):
        response = self.client.post(
            self.url,
            self._payload(bill_file_url="not-a-url"),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(IndividualExpense.objects.count(), 0)
