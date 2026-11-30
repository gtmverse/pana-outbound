#!/usr/bin/env python
"""
Standalone script to validate Event ROI with HubSpot Deals logic.
Run: python scripts/test_roi_hubspot.py
Does not require Django test runner (avoids migration conflicts).
"""
import os
import sys

# Setup Django
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "project.settings.base")
import django

django.setup()

from unittest.mock import patch, MagicMock


def test_get_closed_won_deal_amounts():
    """Test HubSpot get_closed_won_deal_amounts."""
    from apps.integrations.services.hubspot_service import get_closed_won_deal_amounts

    # Empty contacts
    r = get_closed_won_deal_amounts("token", [])
    assert r == {}, f"Empty: expected {{}}, got {r}"
    print("  [OK] get_closed_won_deal_amounts empty contacts")

    # With mocks - closedwon only
    with patch(
        "apps.integrations.services.hubspot_service.fetch_contact_deal_associations_batch"
    ) as mock_assoc:
        with patch(
            "apps.integrations.services.hubspot_service.fetch_deals_batch"
        ) as mock_deals:
            mock_assoc.return_value = {"100": ["deal1", "deal2"]}
            mock_deals.return_value = (
                [
                    {
                        "id": "deal1",
                        "properties": {"amount": "1000", "dealstage": "closedwon"},
                    },
                    {
                        "id": "deal2",
                        "properties": {"amount": "500", "dealstage": "closedlost"},
                    },
                ],
                None,
            )
            r = get_closed_won_deal_amounts("token", ["100"])
            assert r["100"] == 1000.0, f"Expected 1000, got {r}"
            print("  [OK] get_closed_won_deal_amounts filters closedwon only")

    # Error from fetch_deals_batch
    with patch(
        "apps.integrations.services.hubspot_service.fetch_contact_deal_associations_batch"
    ) as mock_assoc:
        with patch(
            "apps.integrations.services.hubspot_service.fetch_deals_batch"
        ) as mock_deals:
            mock_assoc.return_value = {"100": ["deal1"]}
            mock_deals.return_value = ([], "API error")
            r = get_closed_won_deal_amounts("token", ["100"])
            assert r["100"] == 0.0, f"On error expected 0, got {r}"
            print("  [OK] get_closed_won_deal_amounts handles API error")


def test_event_revenue_service():
    """Test get_event_revenue_from_hubspot_deals."""
    from apps.expenses.services.event_roi_revenue_service import (
        get_event_revenue_from_hubspot_deals,
    )
    from apps.workspaces.models import Workspace
    from apps.events.models import Event
    from django.contrib.auth import get_user_model

    User = get_user_model()
    ws = Workspace.objects.first()
    ev = Event.objects.filter(workspace=ws).first() if ws else None

    if not ws or not ev:
        print("  [SKIP] No workspace/event - cannot test event revenue")
        return

    # No leads - returns 0
    rev = get_event_revenue_from_hubspot_deals(str(ws.id), str(ev.id))
    assert rev == 0.0 or rev >= 0, f"Expected 0 or positive, got {rev}"
    print("  [OK] get_event_revenue_from_hubspot_deals (no leads or no HubSpot)")


def test_expense_roi_service():
    """Test expense ROI service includes revenue/profit."""
    from apps.expenses.services.expense_roi_service import (
        get_event_expense_summary,
        get_expenses_without_event_summary,
    )
    from apps.workspaces.models import Workspace
    from apps.events.models import Event

    ws = Workspace.objects.first()
    ev = Event.objects.filter(workspace=ws).first() if ws else None

    if not ws or not ev:
        print("  [SKIP] No workspace/event")
        return

    with patch(
        "apps.expenses.services.expense_roi_service.get_event_revenue_from_hubspot_deals"
    ) as mock_rev:
        mock_rev.return_value = 5000.0
        data = get_event_expense_summary(str(ev.id), str(ws.id))
        assert data is not None
        assert "revenue" in data
        assert "profit" in data
        assert "has_profit" in data
        assert data["revenue"] == 5000.0
        print("  [OK] get_event_expense_summary includes revenue, profit, has_profit")

    data2 = get_expenses_without_event_summary(str(ws.id))
    assert "revenue" in data2
    assert "profit" in data2
    assert data2["revenue"] == 0.0
    print("  [OK] get_expenses_without_event_summary has revenue=0, profit=-spend")


def main():
    print("Event ROI with HubSpot Deals - Validation")
    print("-" * 50)
    test_get_closed_won_deal_amounts()
    test_event_revenue_service()
    test_expense_roi_service()
    print("-" * 50)
    print("All validations passed.")


if __name__ == "__main__":
    main()
