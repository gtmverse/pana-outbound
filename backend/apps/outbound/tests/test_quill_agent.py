"""Quill's research agent: web search + page reads -> sourced facts. OpenAI is scripted."""

from datetime import timedelta
from unittest.mock import patch

from django.utils import timezone

from apps.leads.models import Lead
from apps.outbound.models import Account, AgentRun
from apps.outbound.services import quill_agent
from apps.outbound.tests.agent_fakes import FakeClient, call, search, turn
from apps.outbound.tests.test_autopilot import AutopilotTestBase, fake_prospect_emails, search_row

CLIENT = "apps.outbound.services.ai._client"

FINDINGS = {
    "what_they_do": "Bonsai sells billing software to agencies.",
    "who_they_sell_to": "Creative agencies.",
    "details": [
        {"text": "Bonsai launched usage-based invoicing in November.", "source_url": "https://bonsai.io/blog/usage"},
        {"text": "Bonsai is hiring 4 account executives.", "source_url": "https://bonsai.io/careers"},
    ],
    "angles": ["New sales hires need pipeline fast."],
    "person_notes": [
        {"text": "Yeslin spoke about scaling outbound at SaaStr.", "source_url": "https://saastr.com/talks/yeslin"},
    ],
}


class QuillResearchTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.account = Account.objects.create(
            workspace=self.workspace, name="Bonsai", domain="bonsai.io", website_url="https://bonsai.io"
        )
        self.profile = {"company_name": "Seller", "offering": "Outbound on autopilot"}
        self.prospect = {"name": "Yeslin Beljaars", "title": "VP Sales", "company": "Bonsai"}

    def research(self, client):
        with patch(CLIENT, return_value=client), \
                patch("apps.outbound.services.website._get", return_value="<html><body><p>We make billing.</p></body></html>"), \
                patch("apps.outbound.services.website.block_reason", return_value=""):
            return quill_agent.research(
                workspace_id=self.workspace.id, account=self.account, prospect=self.prospect, profile=self.profile,
            )

    def test_searches_reads_and_reports_sourced_facts(self):
        client = FakeClient(
            turn(search("Bonsai billing news 2026"), call("read_page", {"url": "https://bonsai.io/blog/usage"}, "c1")),
            turn(call("finish", FINDINGS)),
        )
        notes = self.research(client)

        self.assertEqual(notes["company"]["details"][0], "Bonsai launched usage-based invoicing in November.")
        self.assertEqual(notes["company"]["by"], "agent")
        self.assertIn("https://bonsai.io/careers", notes["company"]["sources"])
        self.assertEqual(notes["person_notes"][0]["source_url"], "https://saastr.com/talks/yeslin")
        tools = client.requests[0]["tools"]
        self.assertIn({"type": "web_search"}, tools)
        self.assertIn("read_page", [t.get("name") for t in tools])
        self.assertIn("We make billing.", client.requests[1]["input"][-1]["output"])
        # Company facts are kept for the next person at Bonsai.
        self.account.refresh_from_db()
        self.assertEqual(self.account.research["details"][1], "Bonsai is hiring 4 account executives.")
        run = AgentRun.objects.get(workspace=self.workspace, agent="quill")
        self.assertEqual([s["kind"] for s in run.steps], ["web_search", "read_page"])
        self.assertIn("2 company facts, 1 about Yeslin", run.result)

    def test_known_company_only_researches_the_person(self):
        self.account.research = {"what_they_do": "Bonsai sells billing software.", "details": ["Old fact."]}
        self.account.researched_at = timezone.now() - timedelta(days=2)
        self.account.save()
        client = FakeClient(turn(call("finish", {**FINDINGS, "details": [{"text": "Old fact.", "source_url": ""}]})))
        with patch.object(quill_agent.agent_loop, "run_agent", wraps=quill_agent.agent_loop.run_agent) as run:
            notes = self.research(client)
        self.assertIs(run.call_args.kwargs["limits"], quill_agent.PERSON_ONLY)
        self.assertIn("company_notes_already_known", client.requests[0]["input"][0]["content"])
        self.assertEqual(notes["person_notes"][0]["text"], "Yeslin spoke about scaling outbound at SaaStr.")

    def test_falls_back_to_the_website_read_when_the_agent_fails(self):
        with patch.object(quill_agent.company_research, "research_for", return_value={"what_they_do": "From the site."}) as plain:
            notes = self.research(FakeClient())  # no scripted turns: the agent fails
        plain.assert_called_once()
        self.assertEqual(notes, {"company": {"what_they_do": "From the site."}, "person_notes": []})

    def test_read_page_refuses_private_addresses(self):
        out = quill_agent._read_page(quill_agent.ReadPage(url="http://127.0.0.1/admin"))
        self.assertIn("Can't read that page", out)

    def test_prompt_view_carries_company_and_person_facts(self):
        view = quill_agent.for_prompt({
            "company": {"what_they_do": "Billing.", "details": ["A"], "source_url": "x", "by": "agent"},
            "person_notes": [{"text": "Spoke at SaaStr.", "source_url": "y"}],
        })
        self.assertEqual(view, {"company_research": {"what_they_do": "Billing.", "details": ["A"]},
                                "person_research": ["Spoke at SaaStr."]})


class QuillInTheTickTests(AutopilotTestBase):
    def test_writer_gets_the_research_and_the_lead_keeps_it(self):
        seen = {}

        def writer(**kw):
            seen.update(kw)
            return fake_prospect_emails(**kw)

        self.writer = writer
        client = FakeClient(turn(call("finish", FINDINGS)))
        with patch(CLIENT, return_value=client):
            self.run_tick([search_row(1)])

        self.assertEqual(seen["prospect"]["person_research"], ["Yeslin spoke about scaling outbound at SaaStr."])
        self.assertIn("Bonsai launched usage-based invoicing in November.", seen["prospect"]["company_research"]["details"])
        lead = Lead.objects.get(apollo_person_id="ap1")
        self.assertEqual(lead.raw_payload["outbound"]["person_research"][0]["source_url"], "https://saastr.com/talks/yeslin")
