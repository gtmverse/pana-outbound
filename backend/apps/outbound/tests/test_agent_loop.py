"""The shared agent loop: tools, finish, limits, step log. OpenAI is scripted."""

from django.test import TestCase
from pydantic import BaseModel

from apps.outbound.models import AgentRun
from apps.outbound.services import agent_loop
from apps.outbound.tests.agent_fakes import FakeClient, call, message, search, turn
from apps.workspaces.models import Workspace


class Answer(BaseModel):
    summary: str


class Lookup(BaseModel):
    topic: str


def lookup_tool(seen: list):
    def run(args):
        seen.append(args.topic)
        if args.topic == "boom":
            raise RuntimeError("upstream down")
        return {"topic": args.topic, "fact": f"{args.topic} is fine"}

    return agent_loop.Tool(
        name="lookup", description="Look something up.", params=Lookup, run=run,
        describe=lambda a: f"Looking up {a.topic}",
    )


class AgentLoopTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="WS", slug="ws-loop")

    def run_with(self, client, **kw):
        seen = []
        result = agent_loop.run_agent(
            workspace_id=self.workspace.id, agent="quill", label="Testing",
            instructions="Be brief.", input_text="Go.", tools=[lookup_tool(seen)],
            finish=Answer, finish_description="Your answer.", client=client,
            summarize=lambda a: f"Done: {a.summary}", **kw,
        )
        return result, seen

    def test_calls_tools_then_finishes(self):
        client = FakeClient(
            turn(call("lookup", {"topic": "pricing"}, "c1")),
            turn(call("finish", {"summary": "pricing is fine"})),
        )
        result, seen = self.run_with(client)
        self.assertEqual(result.output.summary, "pricing is fine")
        self.assertEqual(seen, ["pricing"])
        self.assertEqual(result.turns, 2)
        # The tool result went back to the model with the call's id.
        outputs = [i for i in client.requests[1]["input"] if isinstance(i, dict) and i.get("type") == "function_call_output"]
        self.assertEqual(outputs[0]["call_id"], "c1")
        self.assertIn("pricing is fine", outputs[0]["output"])
        # Strict function tools plus finish, and the model must use a tool.
        names = [t.get("name") for t in client.requests[0]["tools"]]
        self.assertEqual(names, ["lookup", "finish"])
        self.assertTrue(all(t["strict"] for t in client.requests[0]["tools"]))
        self.assertEqual(client.requests[0]["tool_choice"], "required")
        self.assertFalse(client.requests[0]["store"])

        run = AgentRun.objects.get(workspace=self.workspace)
        self.assertEqual(run.status, "done")
        self.assertEqual(run.result, "Done: pricing is fine")
        self.assertEqual([s["text"] for s in run.steps], ["Looking up pricing"])
        self.assertGreater(run.cost_usd, 0)

    def test_failed_tool_and_bad_finish_are_fed_back(self):
        client = FakeClient(
            turn(call("lookup", {"topic": "boom"}, "c1"), call("nope", {}, "c2")),
            turn(call("finish", {"wrong": 1}, "c3")),
            turn(call("finish", {"summary": "recovered"}, "c4")),
        )
        result, _ = self.run_with(client)
        self.assertEqual(result.output.summary, "recovered")
        sent = {i["call_id"]: i["output"] for i in client.requests[2]["input"]
                if isinstance(i, dict) and i.get("type") == "function_call_output"}
        self.assertIn("upstream down", sent["c1"])
        self.assertIn("Unknown tool", sent["c2"])
        self.assertIn("Invalid finish arguments", sent["c3"])

    def test_step_limit_forces_finish(self):
        client = FakeClient(
            turn(call("lookup", {"topic": "a"}, "c1")),
            turn(call("lookup", {"topic": "b"}, "c2")),
            turn(call("finish", {"summary": "partial"})),
        )
        result, seen = self.run_with(client, limits=agent_loop.Limits(max_steps=2))
        self.assertEqual(result.output.summary, "partial")
        self.assertEqual(result.stopped, "step limit")
        self.assertEqual(client.requests[2]["tool_choice"], {"type": "function", "name": "finish"})

    def test_cost_limit_forces_finish(self):
        client = FakeClient(
            turn(search("acme news"), call("lookup", {"topic": "a"}), tokens_in=200_000),
            turn(call("finish", {"summary": "cheap"})),
        )
        result, _ = self.run_with(client, limits=agent_loop.Limits(max_cost_usd=0.05), web_search=True)
        self.assertEqual(result.stopped, "cost limit")
        self.assertEqual(result.output.summary, "cheap")
        self.assertIn({"type": "web_search"}, client.requests[0]["tools"])
        run = AgentRun.objects.get(workspace=self.workspace)
        self.assertEqual(run.steps[0]["text"], "Searched the web: acme news")

    def test_plain_text_is_nudged_back_to_tools(self):
        client = FakeClient(
            turn(message("Here is my answer")),
            turn(call("finish", {"summary": "ok"})),
        )
        result, _ = self.run_with(client)
        self.assertEqual(result.output.summary, "ok")
        self.assertIn("Use your tools", client.requests[1]["input"][-1]["content"])

    def test_gives_up_with_agent_error(self):
        client = FakeClient(*[turn(call("lookup", {"topic": "x"}, f"c{i}")) for i in range(4)])
        with self.assertRaises(agent_loop.AgentError):
            self.run_with(client, limits=agent_loop.Limits(max_steps=2))
        self.assertEqual(AgentRun.objects.get(workspace=self.workspace).status, "failed")

    def test_ai_errors_become_agent_errors(self):
        from apps.outbound.services import ai

        class Broken:
            responses = None

            def __init__(self):
                self.responses = self

            def create(self, **kw):
                raise ai.AIError("AI service is busy")

        with self.assertRaises(agent_loop.AgentError) as ctx:
            self.run_with(Broken())
        self.assertIn("busy", str(ctx.exception))

    def _raising(self, exc):
        class Raising:
            def __init__(self):
                self.responses = self

            def create(self, **kw):
                raise exc

        return Raising()

    def _rate_limit(self, body):
        import httpx
        import openai

        response = httpx.Response(429, request=httpx.Request("POST", "https://api.openai.com/v1/responses"))
        return openai.RateLimitError("rate limited", response=response, body=body)

    def test_out_of_openai_credits_is_named_not_called_busy(self):
        from django.test import override_settings

        exc = self._rate_limit({"code": "insufficient_quota", "message": "You exceeded your current quota"})
        with override_settings(DEBUG=True), self.assertRaises(agent_loop.AgentError) as ctx:
            self.run_with(self._raising(exc))
        self.assertIn("no API credits", str(ctx.exception))
        run = AgentRun.objects.get(workspace=self.workspace)
        self.assertEqual(run.status, "failed")
        self.assertIn("no API credits", run.result)

    def test_plain_rate_limit_is_busy(self):
        with self.assertRaises(agent_loop.AgentError) as ctx:
            self.run_with(self._raising(self._rate_limit({"code": "rate_limit_exceeded"})))
        self.assertIn("busy", str(ctx.exception))
