"""Echo's reply agent: investigates, checks the calendar, books within reply modes. OpenAI is scripted."""

from datetime import timedelta
from unittest.mock import patch

from django.utils import timezone

from apps.outbound.models import AgentRun, ReplyTriage
from apps.outbound.services import echo_agent, reply_agent
from apps.outbound.tests.agent_fakes import FakeClient, call, turn
from apps.outbound.tests.test_reply_agent import AI, SEND, ReplyAgentBase, decision

CLIENT = "apps.outbound.services.ai._client"
TOKEN = "apps.outbound.services.echo_agent.google_token"
BUSY = "apps.outbound.services.echo_agent.busy_blocks"
CREATE = "apps.integrations.services.calendar_service.CalendarService.create_demo_event_with_meet"
PAGE = "apps.outbound.services.quill_agent._read_page"

Action = ReplyTriage.Action


def finish(intent="question", body="Yes, it connects to HubSpot.", meeting_start="", **kw):
    return call("finish", {
        "intent": intent, "confidence": 92, "summary": f"{intent} reply", "return_date": None,
        "referral_name": "", "referral_email": "", "reply_body": body, "meeting_start": meeting_start, **kw,
    })


class EchoAgentTests(ReplyAgentBase):
    def run_echo(self, client, reply, *, token=(None, None), busy=None, created=None, send_effect=None):
        with patch(CLIENT, return_value=client), patch(TOKEN, return_value=token), \
                patch(BUSY, return_value=busy or []) as busy_mock, \
                patch(CREATE, side_effect=created if callable(created) else None,
                      return_value=None if callable(created) else (created or {"meeting_link": "https://meet.google.com/abc"})) as create, \
                patch(PAGE, return_value="Seller integrates with HubSpot and Salesforce.") as page, \
                patch(SEND, side_effect=send_effect) as send:
            t = reply_agent.triage_reply(reply.id)
        return t, {"busy": busy_mock, "create": create, "page": page, "send": send}

    def test_reads_the_sellers_site_to_answer_a_question(self):
        reply = self.make_reply("Does it work with HubSpot?")
        client = FakeClient(
            turn(call("read_page", {"url": "https://seller.example/integrations"}, "c1")),
            turn(finish()),
        )
        t, m = self.run_echo(client, reply)
        self.assertEqual(t.intent, "question")
        self.assertEqual(t.action, Action.AUTO_REPLIED)
        m["page"].assert_called_once()
        self.assertEqual(m["send"].call_args.args[2], "Yes, it connects to HubSpot.")
        run = AgentRun.objects.get(workspace=self.workspace, agent="echo", label="Answering a reply")
        self.assertEqual(run.steps[0]["text"], "Reading https://seller.example/integrations")
        # Without a calendar there is no calendar tool.
        self.assertNotIn("check_calendar", [x.get("name") for x in client.requests[0]["tools"]])

    def test_checks_the_calendar_and_books_in_auto_mode(self):
        start = (timezone.now() + timedelta(days=2)).replace(microsecond=0)
        reply = self.make_reply("Thursday at 3pm works for a call.")
        client = FakeClient(
            turn(call("check_calendar", {"start": start.isoformat(), "end": (start + timedelta(hours=1)).isoformat()}, "c1")),
            turn(finish("meeting", "Thursday at 3 works, invite on its way.", start.isoformat())),
        )
        t, m = self.run_echo(client, reply, token=("tok", self.user))
        m["busy"].assert_called_once()
        self.assertIn("check_calendar", [x.get("name") for x in client.requests[0]["tools"]])
        self.assertEqual(t.meeting_at, start)
        self.assertEqual(t.meeting_link, "https://meet.google.com/abc")
        self.assertEqual(t.action, Action.AUTO_REPLIED)
        self.assertEqual(m["create"].call_args.args[4], "pat@prospect.io")
        m["send"].assert_called_once()

    def test_failed_booking_leaves_a_draft_instead_of_sending(self):
        start = timezone.now() + timedelta(days=2)
        reply = self.make_reply("Thursday at 3pm works.")
        client = FakeClient(turn(finish("meeting", "Invite on its way.", start.isoformat())))

        def boom(*a, **kw):
            raise RuntimeError("Google said no")

        t, m = self.run_echo(client, reply, token=("tok", self.user), created=boom)
        self.assertEqual(t.action, Action.DRAFT_READY)
        self.assertIn("Google said no", t.error)
        m["send"].assert_not_called()

    def test_draft_mode_books_when_you_send(self):
        self.profile.reply_mode = "draft"
        self.profile.save()
        start = timezone.now() + timedelta(days=3)
        reply = self.make_reply("Monday 10am?")
        client = FakeClient(turn(finish("meeting", "Monday 10 works.", start.isoformat())))
        t, m = self.run_echo(client, reply, token=("tok", self.user))
        self.assertEqual(t.action, Action.DRAFT_READY)
        m["create"].assert_not_called()
        self.assertIsNotNone(t.meeting_at)

        with patch(TOKEN, return_value=("tok", self.user)), patch(SEND), \
                patch(CREATE, return_value={"meeting_link": "https://meet.google.com/xyz"}) as create:
            sent = reply_agent.send_draft(t)
        create.assert_called_once()
        self.assertEqual(sent.meeting_link, "https://meet.google.com/xyz")
        self.assertEqual(sent.action, Action.SENT)

    def test_meeting_time_without_a_calendar_is_dropped(self):
        start = timezone.now() + timedelta(days=2)
        reply = self.make_reply("Thursday 3pm?")
        client = FakeClient(turn(finish("meeting", "Here's my link: https://cal.com/acme", start.isoformat())))
        t, m = self.run_echo(client, reply)
        self.assertIsNone(t.meeting_at)
        m["create"].assert_not_called()
        self.assertEqual(t.action, Action.AUTO_REPLIED)

    def test_falls_back_to_the_single_call_classifier(self):
        reply = self.make_reply("Tell me more.")
        with patch(AI, return_value=decision("interested")) as plain, patch(SEND):
            with patch(CLIENT, return_value=FakeClient()), patch(TOKEN, return_value=(None, None)):
                t = reply_agent.triage_reply(reply.id)
        plain.assert_called_once()
        self.assertEqual(t.intent, "interested")

    def test_calendar_tool_clamps_the_window(self):
        tools = echo_agent._tools(None, "tok")
        check = next(x for x in tools if x.name == "check_calendar")
        start = timezone.now()
        with patch(BUSY, return_value=[{"start": "a", "end": "b"}]) as busy:
            out = check.run(echo_agent.CheckCalendar(start=start.isoformat(), end=(start + timedelta(days=60)).isoformat()))
        self.assertEqual(out["busy"], [{"start": "a", "end": "b"}])
        called_start, called_end = busy.call_args.args[1], busy.call_args.args[2]
        self.assertEqual(called_end - called_start, timedelta(days=echo_agent.MAX_CALENDAR_DAYS))
