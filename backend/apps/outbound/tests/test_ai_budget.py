"""AI cost: per-model prices, the daily spending ledger, and what autopilot
does when today's limit is used up (people wait; no template emails)."""

from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import patch

from django.test import TestCase, override_settings
from django.utils import timezone

from apps.outbound.models import AIUsageDay, CampaignLead
from apps.outbound.services import ai, autopilot
from apps.outbound.tests.agent_fakes import FakeClient, call, search, turn
from apps.outbound.tests.test_autopilot import AutopilotTestBase, search_row

Stage = CampaignLead.Stage


def usage(tokens_in, tokens_out, cached=0):
    return SimpleNamespace(input_tokens=tokens_in, output_tokens=tokens_out,
                           input_tokens_details=SimpleNamespace(cached_tokens=cached))


class PriceTests(TestCase):
    def test_default_model_uses_real_prices(self):
        self.assertEqual(ai.prices("gpt-5.6"), (5.0, 0.5, 30.0))
        # 1M uncached in + 1M out = $5 + $30
        self.assertAlmostEqual(ai.usage_cost(usage(1_000_000, 1_000_000), "gpt-5.6"), 35.0)

    def test_cheaper_models_and_unknown_models(self):
        self.assertEqual(ai.prices("gpt-5.6-terra"), (2.0, 0.2, 12.0))
        self.assertEqual(ai.prices("gpt-5.6-luna"), (0.2, 0.02, 1.2))
        self.assertEqual(ai.prices("some-new-model"), ai.MODEL_PRICES["gpt-5.6"])

    def test_cached_input_is_cheaper(self):
        self.assertAlmostEqual(ai.usage_cost(usage(1_000_000, 0, cached=1_000_000), "gpt-5.6"), 0.5)

    @override_settings(OUTBOUND_AI_PRICE_OUTPUT_PER_M=40)
    def test_settings_override_the_table(self):
        self.assertEqual(ai.prices("gpt-5.6"), (5.0, 0.5, 40.0))


class DailyLimitTests(TestCase):
    def test_costs_add_up_per_day(self):
        ai.record_cost(0.25)
        ai.record_cost(0.5)
        row = AIUsageDay.objects.get(day=timezone.now().date())
        self.assertEqual(row.cost_usd, Decimal("0.75"))
        self.assertEqual(row.calls, 2)
        self.assertAlmostEqual(ai.spent_today(), 0.75)

    @override_settings(OUTBOUND_AI_DAILY_LIMIT_USD=1)
    def test_limit_blocks_once_reached(self):
        ai.check_budget()
        ai.record_cost(1.0)
        with self.assertRaises(ai.AIBudgetExceeded):
            ai.check_budget()

    @override_settings(OUTBOUND_AI_DAILY_LIMIT_USD=0)
    def test_zero_means_no_limit(self):
        ai.record_cost(500)
        ai.check_budget()

    def test_default_limit_is_five_dollars(self):
        self.assertEqual(ai.daily_limit(), 5.0)

    @override_settings(OUTBOUND_AI_DAILY_LIMIT_USD=1)
    def test_parse_checks_the_budget_before_calling_openai(self):
        ai.record_cost(2)
        client = SimpleNamespace(responses=SimpleNamespace(parse=lambda **kw: self.fail("OpenAI was called")))
        with patch.object(ai, "_client", return_value=client), self.assertRaises(ai.AIBudgetExceeded):
            ai.write_opener(profile={}, prospect={"name": "Lena"})

    def test_parse_records_what_each_call_cost(self):
        response = SimpleNamespace(output=[], status="completed", usage=usage(10_000, 1_000),
                                   output_parsed=ai.Opener(opener="Hi Lena"))
        client = SimpleNamespace(responses=SimpleNamespace(parse=lambda **kw: response))
        with patch.object(ai, "_client", return_value=client), override_settings(OUTBOUND_AI_MODEL="gpt-5.6"):
            ai.write_opener(profile={}, prospect={"name": "Lena"})
        # 10k in at $5/M + 1k out at $30/M = $0.05 + $0.03
        self.assertAlmostEqual(ai.spent_today(), 0.08, places=4)


class AgentCostTests(TestCase):
    def setUp(self):
        from apps.workspaces.models import Workspace

        self.workspace = Workspace.objects.create(name="WS", slug="ws-budget")

    def run_agent(self, client):
        from pydantic import BaseModel

        from apps.outbound.services import agent_loop

        class Answer(BaseModel):
            summary: str

        return agent_loop.run_agent(
            workspace_id=self.workspace.id, agent="quill", label="Testing", instructions="Be brief.",
            input_text="Go.", tools=[], finish=Answer, finish_description="Answer.", client=client,
            web_search=True,
        )

    @override_settings(OUTBOUND_AI_MODEL="gpt-5.6")
    def test_every_turn_and_search_is_recorded(self):
        client = FakeClient(turn(search("cobalt hr news"), tokens_in=1000, tokens_out=100),
                            turn(call("finish", {"summary": "done"}), tokens_in=2000, tokens_out=100))
        result = self.run_agent(client)
        # tokens: 3k in at $5/M + 200 out at $30/M = $0.021, plus one search at $0.01
        self.assertAlmostEqual(result.cost_usd, 0.031, places=4)
        self.assertAlmostEqual(ai.spent_today(), 0.031, places=4)

    @override_settings(OUTBOUND_AI_DAILY_LIMIT_USD=1)
    def test_agent_stops_when_the_budget_is_used_up(self):
        from apps.outbound.services import agent_loop

        ai.record_cost(1)
        with self.assertRaises(agent_loop.AgentError) as ctx:
            self.run_agent(FakeClient(turn(call("finish", {"summary": "done"}))))
        self.assertIn("spending limit", str(ctx.exception))


@override_settings(OUTBOUND_AI_DAILY_LIMIT_USD=1)
class AutopilotBudgetTests(AutopilotTestBase):
    def test_used_up_budget_unlocks_nobody(self):
        ai.record_cost(1)
        with patch("apps.outbound.services.apollo_sourcing.unlock_person") as unlock:
            result = self.run_tick([search_row(1), search_row(2)])
        unlock.assert_not_called()
        self.assertEqual(result.stopped, autopilot.AI_BUDGET_STOP)
        self.assertEqual(result.enrolled, 0)

    def test_budget_running_out_mid_person_leaves_them_waiting_not_templated(self):
        def out_of_budget(**kw):
            raise ai.AIBudgetExceeded("AI spending limit for today is reached.")

        self.writer = staticmethod(out_of_budget)
        result = self.run_tick([search_row(1)])
        cl = CampaignLead.objects.get(campaign=self.campaign)
        self.assertEqual(cl.stage, Stage.VERIFIED)
        self.assertEqual(result.stopped, autopilot.AI_BUDGET_STOP)
        self.assertEqual(result.enrolled, 0)
        self.assertNotIn("emails", (cl.lead.raw_payload or {}).get("outbound", {}))

    def test_waiting_people_are_written_first_when_budget_returns(self):
        def out_of_budget(**kw):
            raise ai.AIBudgetExceeded("AI spending limit for today is reached.")

        self.writer = staticmethod(out_of_budget)
        self.run_tick([search_row(1)])
        self.writer = AutopilotTestBase.writer
        with patch("apps.outbound.services.apollo_sourcing.unlock_person") as unlock:
            result = self.run_tick([])
        unlock.assert_not_called()  # already paid for; only the writing was left
        cl = CampaignLead.objects.get(campaign=self.campaign)
        self.assertIn(cl.stage, (Stage.DRAFTED, Stage.ENROLLED))
        self.assertEqual(result.enrolled, 1)
