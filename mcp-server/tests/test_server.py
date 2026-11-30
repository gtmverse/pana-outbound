"""
Automated unit tests for Event Management MCP Server.
Uses mocked HTTP responses to test all tools, error handling, and parameter parsing without hitting production data.
"""

from __future__ import annotations

import sys
import os
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
import pytest

# Ensure mcp-server root is on sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import server
from server import (
    ServerConfig,
    bound_list_data,
    config,
    create_lead,
    get_budget_summary,
    get_dashboard_charts,
    get_dashboard_kpis,
    get_dashboard_summary,
    get_event,
    get_expense_roi,
    get_lead,
    get_my_tasks,
    get_task,
    get_workspace_info,
    get_workspace_settings,
    list_email_campaigns,
    list_email_sequences,
    list_events,
    list_expenses,
    list_leads,
    list_tasks,
    make_api_request,
    resolve_workspace_id,
)


@pytest.fixture(autouse=True)
def reset_server_state():
    """Reset cached workspace ID and test config before each test."""
    server._cached_authorized_workspace_id = None
    server.config.backend_base_url = "http://127.0.0.1:8000"
    server.config.workspace_access_token = "pat_test_token_12345"
    server.config.default_workspace_id = "ws-1"
    server.config.max_response_items = 50
    yield
    server._cached_authorized_workspace_id = None


# -----------------------------------------------------------------------------
# Test Configuration & Helpers
# -----------------------------------------------------------------------------


def test_server_config():
    cfg = ServerConfig(
        backend_base_url="http://localhost:8000/",
        workspace_access_token="pat_abc",
        default_workspace_id="test-ws",
        max_response_items=25,
    )
    assert cfg.backend_base_url == "http://localhost:8000"
    assert cfg.workspace_access_token == "pat_abc"
    assert cfg.max_response_items == 25


def test_bound_list_data_plain_list():
    raw_list = list(range(100))
    bounded = bound_list_data(raw_list, max_items=20)
    assert bounded["truncated"] is True
    assert bounded["total_in_response"] == 20
    assert bounded["total_available"] == 100
    assert len(bounded["items"]) == 20


def test_bound_list_data_paginated_dict():
    paginated = {
        "count": 42,
        "next": "http://example.com/?page=2",
        "previous": None,
        "results": [{"id": 1}, {"id": 2}],
    }
    bounded = bound_list_data(paginated, max_items=50)
    assert bounded["truncated"] is False
    assert bounded["total_count"] == 42
    assert len(bounded["items"]) == 2


# -----------------------------------------------------------------------------
# Test make_api_request
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_make_api_request_missing_token():
    server.config.workspace_access_token = ""
    res = await make_api_request("GET", "api/v1/test/")
    assert res["success"] is False
    assert "token missing" in res["error"]


@pytest.mark.asyncio
async def test_make_api_request_success():
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {"key": "value"}

    with patch("httpx.AsyncClient.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = mock_response
        res = await make_api_request("GET", "api/v1/test/")
        assert res["success"] is True
        assert res["data"] == {"key": "value"}


@pytest.mark.asyncio
async def test_make_api_request_401():
    mock_response = MagicMock()
    mock_response.status_code = 401
    mock_response.json.return_value = {"detail": "Invalid token."}

    with patch("httpx.AsyncClient.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = mock_response
        res = await make_api_request("GET", "api/v1/test/")
        assert res["success"] is False
        assert res["status_code"] == 401
        assert "Authentication failed" in res["error"]


@pytest.mark.asyncio
async def test_make_api_request_403():
    mock_response = MagicMock()
    mock_response.status_code = 403
    mock_response.json.return_value = {"detail": "Permission denied."}

    with patch("httpx.AsyncClient.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = mock_response
        res = await make_api_request("GET", "api/v1/test/")
        assert res["success"] is False
        assert res["status_code"] == 403
        assert "Permission denied" in res["error"]


@pytest.mark.asyncio
async def test_make_api_request_404():
    mock_response = MagicMock()
    mock_response.status_code = 404
    mock_response.json.return_value = {"detail": "Not found."}

    with patch("httpx.AsyncClient.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = mock_response
        res = await make_api_request("GET", "api/v1/test/")
        assert res["success"] is False
        assert res["status_code"] == 404
        assert "not found" in res["error"].lower()


@pytest.mark.asyncio
async def test_make_api_request_connection_error():
    import httpx

    with patch("httpx.AsyncClient.request", side_effect=httpx.ConnectError("Failed")):
        res = await make_api_request("GET", "api/v1/test/")
        assert res["success"] is False
        assert "Could not connect" in res["error"]


@pytest.mark.asyncio
async def test_make_api_request_timeout_error():
    import httpx

    with patch("httpx.AsyncClient.request", side_effect=httpx.TimeoutException("Timeout")):
        res = await make_api_request("GET", "api/v1/test/")
        assert res["success"] is False
        assert "timed out" in res["error"]


@pytest.mark.asyncio
async def test_make_api_request_disallowed_method_rejected():
    res = await make_api_request("DELETE", "api/v1/test/")
    assert res["success"] is False
    assert "only supports GET and POST" in res["error"]


@pytest.mark.asyncio
async def test_make_api_request_post_success():
    mock_response = MagicMock()
    mock_response.status_code = 201
    mock_response.json.return_value = {"id": "lead-123", "first_name": "Test"}

    with patch("httpx.AsyncClient.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = mock_response
        res = await make_api_request("POST", "api/v1/ws-1/leads/", json_data={"first_name": "Test"})
        assert res["success"] is True
        assert res["status_code"] == 201
        assert res["data"]["id"] == "lead-123"


@pytest.mark.asyncio
async def test_make_api_request_429():
    mock_response = MagicMock()
    mock_response.status_code = 429
    mock_response.json.return_value = {"detail": "Too many requests"}

    with patch("httpx.AsyncClient.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = mock_response
        res = await make_api_request("GET", "api/v1/test/")
        assert res["success"] is False
        assert res["status_code"] == 429
        assert "Rate limit exceeded" in res["error"]


@pytest.mark.asyncio
async def test_make_api_request_500():
    mock_response = MagicMock()
    mock_response.status_code = 500
    mock_response.json.side_effect = Exception("Not JSON")
    mock_response.text = "Internal Server Error"

    with patch("httpx.AsyncClient.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = mock_response
        res = await make_api_request("GET", "api/v1/test/")
        assert res["success"] is False
        assert res["status_code"] == 500
        assert "Django backend server error" in res["error"]


@pytest.mark.asyncio
async def test_make_api_request_plan_restriction():
    mock_response = MagicMock()
    mock_response.status_code = 403
    mock_response.json.return_value = {"error": "Email campaigns require a Business plan or higher."}

    with patch("httpx.AsyncClient.request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = mock_response
        res = await make_api_request("GET", "api/v1/test/")
        assert res["success"] is False
        assert res["status_code"] == 403
        assert "higher subscription plan tier" in res["error"]


# -----------------------------------------------------------------------------
# Test Workspace Resolution & Isolation
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_resolve_workspace_id_explicit_when_unconfigured():
    server.config.default_workspace_id = None
    ws_id, err = await resolve_workspace_id("explicit-uuid-1234")
    assert ws_id == "explicit-uuid-1234"
    assert err is None


@pytest.mark.asyncio
async def test_resolve_workspace_id_config_fallback():
    server.config.default_workspace_id = "default-uuid-5678"
    ws_id, err = await resolve_workspace_id()
    assert ws_id == "default-uuid-5678"
    assert err is None


@pytest.mark.asyncio
async def test_resolve_workspace_id_auto_discovery():
    server.config.default_workspace_id = None
    mock_user_data = {
        "success": True,
        "data": {
            "active_workspace": {"id": "discovered-ws-9999", "name": "Main Workspace"},
            "memberships": [],
        },
    }

    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = mock_user_data
        ws_id, err = await resolve_workspace_id()
        assert ws_id == "discovered-ws-9999"
        assert err is None
        assert server._cached_authorized_workspace_id == "discovered-ws-9999"


@pytest.mark.asyncio
async def test_resolve_workspace_id_isolation_mismatch_provided():
    server.config.default_workspace_id = "ws-1"
    ws_id, err = await resolve_workspace_id("rogue-ws-2")
    assert ws_id is None
    assert "Workspace isolation violation" in err


@pytest.mark.asyncio
async def test_resolve_workspace_id_isolation_mismatch_config():
    server.config.default_workspace_id = "ws-config"
    mock_user_data = {
        "success": True,
        "data": {
            "active_workspace": {"id": "ws-token-authorized", "name": "Authorized Workspace"},
            "memberships": [],
        },
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = mock_user_data
        ws_id, err = await resolve_workspace_id()
        assert ws_id is None
        assert "does not match token's authorized workspace" in err


# -----------------------------------------------------------------------------
# Test Tools
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_get_workspace_info():
    fake_payload = {
        "success": True,
        "data": {
            "user": {"id": "u-1", "email": "admin@example.com", "first_name": "Alice", "last_name": "Smith"},
            "active_workspace": {"id": "ws-1", "name": "Tech Corp", "slug": "tech-corp", "currency": "USD"},
            "memberships": [
                {"workspace_id": "ws-1", "workspace": {"id": "ws-1", "name": "Tech Corp"}, "role": "admin"}
            ],
        },
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_payload
        result = await get_workspace_info()
        assert result["success"] is True
        assert result["user"]["email"] == "admin@example.com"
        assert result["active_workspace"]["slug"] == "tech-corp"
        assert len(result["memberships"]) == 1


@pytest.mark.asyncio
async def test_get_workspace_settings():
    fake_settings = {
        "success": True,
        "data": {"id": "ws-1", "name": "Tech Corp", "currency": "USD"},
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_settings
        result = await get_workspace_settings(workspace_id="ws-1")
        assert result["success"] is True
        assert result["data"]["currency"] == "USD"
        mock_req.assert_called_with("GET", "api/v1/workspaces/ws-1/settings/")


@pytest.mark.asyncio
async def test_list_events():
    fake_events = {
        "success": True,
        "data": {
            "count": 1,
            "results": [
                {
                    "id": "e-1",
                    "name": "Global Tech Summit",
                    "status": "active",
                    "actual_leads": 15,
                }
            ],
        },
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_events
        result = await list_events(workspace_id="ws-1", search="Tech", segment="active")
        assert result["success"] is True
        assert len(result["items"]) == 1
        assert result["items"][0]["name"] == "Global Tech Summit"


@pytest.mark.asyncio
async def test_get_event():
    fake_event = {
        "success": True,
        "data": {"id": "e-1", "name": "Global Tech Summit", "city": "San Francisco"},
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_event
        result = await get_event(event_id="e-1", workspace_id="ws-1")
        assert result["success"] is True
        assert result["data"]["city"] == "San Francisco"
        mock_req.assert_called_with("GET", "api/v1/ws-1/events/e-1/")


@pytest.mark.asyncio
async def test_list_leads():
    fake_leads = {
        "success": True,
        "data": {
            "count": 2,
            "results": [
                {"id": "l-1", "first_name": "Bob", "email": "bob@example.com"},
                {"id": "l-2", "first_name": "Carol", "email": "carol@example.com"},
            ],
        },
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_leads
        result = await list_leads(workspace_id="ws-1", search="bob")
        assert result["success"] is True
        assert len(result["items"]) == 2


@pytest.mark.asyncio
async def test_get_lead():
    fake_lead = {
        "success": True,
        "data": {"id": "l-1", "display_name": "Bob Vance", "company": "Vance Refrigeration"},
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_lead
        result = await get_lead(lead_id="l-1", workspace_id="ws-1")
        assert result["success"] is True
        assert result["data"]["company"] == "Vance Refrigeration"


@pytest.mark.asyncio
async def test_create_lead_success():
    fake_lead_response = {
        "success": True,
        "status_code": 201,
        "data": {
            "id": "new-lead-uuid",
            "first_name": "Jane",
            "last_name": "Doe",
            "email": "jane@example.com",
            "company": "Acme Inc",
        },
    }
    server._cached_authorized_workspace_id = "ws-1"
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_lead_response
        res = await create_lead(
            first_name="Jane",
            last_name="Doe",
            email="jane@example.com",
            company="Acme Inc",
            workspace_id="ws-1",
        )
        assert res["success"] is True
        assert "created successfully" in res["message"]
        assert res["data"]["id"] == "new-lead-uuid"
        mock_req.assert_called_with(
            "POST",
            "api/v1/ws-1/leads/",
            json_data={
                "first_name": "Jane",
                "source": "manual",
                "last_name": "Doe",
                "email": "jane@example.com",
                "company": "Acme Inc",
            },
        )


@pytest.mark.asyncio
async def test_create_lead_missing_first_name():
    res = await create_lead(first_name="", email="test@example.com")
    assert res["success"] is False
    assert "first_name is required" in res["error"]


@pytest.mark.asyncio
async def test_create_lead_recaptured():
    fake_recaptured_response = {
        "success": True,
        "status_code": 200,
        "data": {
            "recaptured": True,
            "existing_lead_id": "existing-uuid",
            "first_name": "Jane",
            "company": "Updated Co",
        },
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_recaptured_response
        res = await create_lead(
            first_name="Jane",
            company="Updated Co",
            workspace_id="ws-1",
        )
        assert res["success"] is True
        assert "recaptured and updated successfully" in res["message"]
        assert res["data"]["existing_lead_id"] == "existing-uuid"


@pytest.mark.asyncio
async def test_create_lead_workspace_isolation_mismatch():
    res = await create_lead(
        first_name="Jane",
        workspace_id="unauthorized-ws-999",
    )
    assert res["success"] is False
    assert "Workspace isolation violation" in res["error"]


@pytest.mark.asyncio
async def test_list_email_campaigns():
    fake_campaigns = {
        "success": True,
        "data": [{"id": "c-1", "name": "Q3 Announcement", "status": "sent"}],
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_campaigns
        result = await list_email_campaigns(workspace_id="ws-1")
        assert result["success"] is True
        assert len(result["items"]) == 1


@pytest.mark.asyncio
async def test_list_email_sequences():
    fake_sequences = {
        "success": True,
        "data": [{"id": "seq-1", "name": "Post-Event Followup", "is_active": True}],
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_sequences
        result = await list_email_sequences(workspace_id="ws-1")
        assert result["success"] is True
        assert len(result["items"]) == 1


@pytest.mark.asyncio
async def test_list_expenses():
    fake_expenses = {
        "success": True,
        "data": {
            "count": 1,
            "results": [{"id": "exp-1", "name": "Booth Banner", "amount": "450.00"}],
        },
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_expenses
        result = await list_expenses(workspace_id="ws-1", search="Banner")
        assert result["success"] is True
        assert len(result["items"]) == 1


@pytest.mark.asyncio
async def test_get_budget_summary():
    fake_summary = {
        "success": True,
        "data": {"total_budget": "50000.00", "total_spent": "12000.00", "remaining": "38000.00"},
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_summary
        result = await get_budget_summary(workspace_id="ws-1")
        assert result["success"] is True
        assert result["data"]["total_budget"] == "50000.00"


@pytest.mark.asyncio
async def test_list_tasks():
    fake_tasks = {
        "success": True,
        "data": [
            {"id": "t-1", "title": "Setup Booth Display", "priority": "high", "status": "pending"}
        ],
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_tasks
        result = await list_tasks(event_id="e-1", workspace_id="ws-1", priority="high")
        assert result["success"] is True
        assert len(result["items"]) == 1
        assert result["items"][0]["title"] == "Setup Booth Display"


@pytest.mark.asyncio
async def test_list_tasks_missing_event_and_lead():
    result = await list_tasks(workspace_id="ws-1")
    assert result["success"] is False
    assert "scoped to an event or a lead" in result["error"]


@pytest.mark.asyncio
async def test_get_task():
    fake_task = {
        "success": True,
        "data": {"id": "t-1", "title": "Setup Booth Display", "assignee": "Alice"},
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_task
        result = await get_task(event_id="e-1", task_id="t-1", workspace_id="ws-1")
        assert result["success"] is True
        assert result["data"]["assignee"] == "Alice"
        mock_req.assert_called_with("GET", "api/v1/ws-1/events/e-1/tasks/t-1/")


@pytest.mark.asyncio
async def test_get_expense_roi_workspace():
    fake_roi = {
        "success": True,
        "data": {"total_spent": "15000.00", "roi_ratio": 2.4, "categories": []},
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_roi
        result = await get_expense_roi(workspace_id="ws-1")
        assert result["success"] is True
        assert result["data"]["roi_ratio"] == 2.4
        mock_req.assert_called_with("GET", "api/v1/ws-1/expenses/roi/workspace/")


@pytest.mark.asyncio
async def test_get_expense_roi_event():
    fake_roi = {
        "success": True,
        "data": {"event_id": "e-1", "total_spent": "5000.00", "leads_count": 25},
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_roi
        result = await get_expense_roi(workspace_id="ws-1", event_id="e-1")
        assert result["success"] is True
        assert result["data"]["leads_count"] == 25
        mock_req.assert_called_with("GET", "api/v1/ws-1/expenses/roi/event/e-1/")


@pytest.mark.asyncio
async def test_get_my_tasks():
    fake_my_tasks = {
        "success": True,
        "data": {
            "bucket": "current",
            "count": 2,
            "results": [
                {"id": "t-10", "title": "Follow up with VP Engineering", "due_date": "2026-10-25"}
            ],
        },
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_my_tasks
        result = await get_my_tasks(workspace_id="ws-1", bucket="current")
        assert result["success"] is True
        assert len(result["items"]) == 1
        assert result["items"][0]["title"] == "Follow up with VP Engineering"


@pytest.mark.asyncio
async def test_get_dashboard_kpis():
    fake_kpis = {
        "success": True,
        "data": {
            "total_contacts": 450,
            "leads_captured": {"count": 120, "growth_percentage": 15.2},
            "demo_bookings": {"count": 35, "growth_percentage": 8.0},
            "events_count": 4,
            "revenue_influenced": {"amount": 250000.0},
        },
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_kpis
        result = await get_dashboard_kpis(workspace_id="ws-1", start="2026-01-01", end="2026-06-30")
        assert result["success"] is True
        assert result["data"]["total_contacts"] == 450


@pytest.mark.asyncio
async def test_get_dashboard_charts():
    fake_charts = {
        "success": True,
        "data": {
            "engagement": [{"date": "2026-06-01", "leads": 10, "demos": 2}],
            "expenses": {"total": 12500.0, "categories": []},
        },
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_charts
        result = await get_dashboard_charts(workspace_id="ws-1")
        assert result["success"] is True
        assert "engagement" in result["data"]


@pytest.mark.asyncio
async def test_get_dashboard_summary():
    fake_bootstrap = {
        "success": True,
        "data": {
            "kpis": {"total_contacts": 500},
            "charts": {"engagement": []},
        },
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = fake_bootstrap
        result = await get_dashboard_summary(workspace_id="ws-1")
        assert result["success"] is True
        assert result["data"]["kpis"]["total_contacts"] == 500


@pytest.mark.asyncio
async def test_list_email_campaigns_plan_restriction_handling():
    restricted_response = {
        "success": False,
        "status_code": 403,
        "error": "Access restricted (403 Forbidden). This feature requires a higher subscription plan tier (Business or Enterprise). The current workspace plan does not have access.",
    }
    with patch("server.make_api_request", new_callable=AsyncMock) as mock_req:
        mock_req.return_value = restricted_response
        result = await list_email_campaigns(workspace_id="ws-1")
        assert result["success"] is False
        assert "higher subscription plan tier" in result["error"]


@pytest.mark.asyncio
async def test_dynamic_multi_tenant_isolation():
    """Verify that User A with Token A and User B with Token B get their respective workspaces dynamically."""
    from server import _current_request_token, _token_workspace_cache, get_token_authorized_workspace, resolve_workspace_id

    # User A discovery
    user_a_payload = {
        "success": True,
        "data": {
            "user": {"id": "user-a", "email": "user_a@example.com"},
            "active_workspace": {"id": "ws-user-a-1111", "name": "Workspace A"},
            "memberships": [],
        },
    }

    # User B discovery
    user_b_payload = {
        "success": True,
        "data": {
            "user": {"id": "user-b", "email": "user_b@example.com"},
            "active_workspace": {"id": "ws-user-b-2222", "name": "Workspace B"},
            "memberships": [],
        },
    }

    async def mock_api(method, endpoint, **kwargs):
        tok = kwargs.get("token_override")
        if tok == "pat_user_a":
            return user_a_payload
        elif tok == "pat_user_b":
            return user_b_payload
        return {"success": False, "error": "Unknown token"}

    with patch("server.make_api_request", side_effect=mock_api):
        # 1. Simulate User A request
        token_a_ctx = _current_request_token.set("pat_user_a")
        try:
            ws_a, err_a = await resolve_workspace_id()
            assert ws_a == "ws-user-a-1111"
            assert err_a is None
        finally:
            _current_request_token.reset(token_a_ctx)

        # 2. Simulate User B request
        token_b_ctx = _current_request_token.set("pat_user_b")
        try:
            ws_b, err_b = await resolve_workspace_id()
            assert ws_b == "ws-user-b-2222"
            assert err_b is None
        finally:
            _current_request_token.reset(token_b_ctx)

        # Verify caches are cleanly separated per token
        assert _token_workspace_cache["pat_user_a"]["workspace_id"] == "ws-user-a-1111"
        assert _token_workspace_cache["pat_user_b"]["workspace_id"] == "ws-user-b-2222"


@pytest.mark.asyncio
async def test_dynamic_token_middleware_extraction():
    """Verify ASGI middleware extracts token from query string, headers, and path."""
    from server import DynamicTokenMiddleware, _current_request_token

    captured_tokens = []

    async def dummy_app(scope, receive, send):
        captured_tokens.append(_current_request_token.get())

    middleware = DynamicTokenMiddleware(dummy_app)

    # 1. Query parameter ?token=pat_test_query
    scope_query = {
        "type": "http",
        "path": "/mcp",
        "query_string": b"token=pat_test_query&workspace_id=ws-99",
        "headers": [],
    }
    await middleware(scope_query, None, None)
    assert captured_tokens[-1] == "pat_test_query"

    # 2. Authorization header Bearer pat_test_header
    scope_header = {
        "type": "http",
        "path": "/mcp",
        "query_string": b"",
        "headers": [(b"authorization", b"Bearer pat_test_header")],
    }
    await middleware(scope_header, None, None)
    assert captured_tokens[-1] == "pat_test_header"

    # 3. Path parameter /mcp/pat_test_path
    scope_path = {
        "type": "http",
        "path": "/mcp/pat_test_path",
        "query_string": b"",
        "headers": [],
    }
    await middleware(scope_path, None, None)
    assert captured_tokens[-1] == "pat_test_path"
    assert scope_path["path"] == "/mcp"  # Rewritten to /mcp for router


