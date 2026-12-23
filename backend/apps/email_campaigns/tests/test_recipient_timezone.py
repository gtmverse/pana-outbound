"""Sending inside each recipient's own 9-5 when the sequence asks for it."""

from datetime import datetime, time, timedelta, timezone as dt_timezone
from zoneinfo import ZoneInfo

from django.test import SimpleTestCase, TestCase
from django.utils import timezone

from apps.email_campaigns.models import (
    EmailSequence,
    SequenceStatus,
    SequenceStep,
    SequenceTriggerType,
)
from apps.email_campaigns.services.enrollment import (
    _recipient_zone,
    _shift_to_recipient_window,
    advance_enrollment_after_send,
    enroll_lead_in_sequence,
)
from apps.leads.models import Lead
from apps.leads.models.person import Person
from apps.leads.services.local_timezone import resolve
from apps.workspaces.models import Workspace

UTC = dt_timezone.utc
NY = ZoneInfo("America/New_York")
IST = ZoneInfo("Asia/Kolkata")
PAST = datetime(2000, 1, 1, tzinfo=UTC)


class _Seq:
    timezone = "UTC"
    send_window_start = time(9, 0)
    send_window_end = time(17, 0)
    send_weekdays = [0, 1, 2, 3, 4]
    use_recipient_timezone = True


class _Lead:
    def __init__(self, tz):
        self.local_timezone = tz


class ShiftTests(SimpleTestCase):
    def test_same_point_of_their_window_on_the_same_date(self):
        # Wed 10:00 UTC is an hour into the UTC window -> 10:00 in New York.
        slot = datetime(2026, 8, 5, 10, 0, tzinfo=UTC)
        out = _shift_to_recipient_window(_Seq(), slot, NY, floor=PAST).astimezone(NY)
        self.assertEqual((out.date().isoformat(), out.hour, out.minute), ("2026-08-05", 10, 0))

    def test_earlier_zone_moves_earlier_in_utc(self):
        slot = datetime(2026, 8, 5, 9, 0, tzinfo=UTC)
        out = _shift_to_recipient_window(_Seq(), slot, IST, floor=PAST).astimezone(IST)
        self.assertEqual((out.day, out.hour, out.minute), (5, 9, 0))

    def test_never_before_the_floor(self):
        slot = datetime(2026, 8, 5, 9, 0, tzinfo=UTC)
        floor = datetime(2026, 8, 5, 14, 30, tzinfo=UTC)  # 10:30 in New York
        out = _shift_to_recipient_window(_Seq(), slot, NY, floor=floor)
        self.assertEqual(out, floor)

    def test_floor_after_their_window_goes_to_next_weekday(self):
        # Friday; floor is after 5pm New York -> Monday 9:00 New York.
        slot = datetime(2026, 8, 7, 9, 0, tzinfo=UTC)
        floor = datetime(2026, 8, 7, 22, 0, tzinfo=UTC)
        out = _shift_to_recipient_window(_Seq(), slot, NY, floor=floor).astimezone(NY)
        self.assertEqual((out.weekday(), out.day, out.hour), (0, 10, 9))

    def test_zone_only_when_turned_on_and_known(self):
        self.assertEqual(_recipient_zone(_Seq(), _Lead("America/New_York")), NY)
        self.assertIsNone(_recipient_zone(_Seq(), _Lead("")))
        self.assertIsNone(_recipient_zone(_Seq(), _Lead("UTC")))
        self.assertIsNone(_recipient_zone(_Seq(), _Lead("Not/AZone")))
        self.assertIsNone(_recipient_zone(_Seq(), None))
        off = _Seq()
        off.use_recipient_timezone = False
        self.assertIsNone(_recipient_zone(off, _Lead("America/New_York")))


class ResolveTests(SimpleTestCase):
    def test_provider_zone_then_country(self):
        self.assertEqual(resolve("America/Chicago", "United States"), "America/Chicago")
        self.assertEqual(resolve("", "India"), "Asia/Kolkata")
        self.assertEqual(resolve("bogus", "United Kingdom"), "Europe/London")
        self.assertEqual(resolve("", "United States"), "")  # several zones: no guess
        self.assertEqual(resolve(None, None), "")


class EnrollInLocalTimeTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="WS", slug="ws-tz")
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace, name="Autopilot", status=SequenceStatus.ACTIVE,
            trigger_type=SequenceTriggerType.MANUAL_ENROLLMENT, require_consent=False,
            send_window_start=time(9, 0), send_window_end=time(17, 0), send_weekdays=[0, 1, 2, 3, 4],
            timezone="UTC", use_recipient_timezone=True,
        )
        SequenceStep.objects.create(sequence=self.sequence, step_order=1, subject="Hi", body_html="<p>Hi</p>")
        SequenceStep.objects.create(sequence=self.sequence, step_order=2, subject="Again", body_html="<p>Again</p>",
                                    delay_days=3)

    def lead(self, email, tz):
        person = Person.objects.create(primary_email=email, full_name=email)
        return Lead.objects.create(workspace=self.workspace, person=person, first_name="Pat", email=email,
                                   local_timezone=tz)

    def assert_in_their_window(self, when, zone, *, not_before=None):
        local = when.astimezone(zone)
        self.assertIn(local.weekday(), [0, 1, 2, 3, 4])
        self.assertTrue(time(9, 0) <= local.time() <= time(17, 0), local)
        self.assertGreater(when, timezone.now())
        if not_before:
            self.assertGreaterEqual(when, not_before)

    def test_first_and_follow_up_land_in_their_9_to_5(self):
        for email, tz in (("ny@x.test", "America/New_York"), ("in@x.test", "Asia/Kolkata"),
                          ("la@x.test", "America/Los_Angeles"), ("au@x.test", "Australia/Sydney")):
            enr = enroll_lead_in_sequence(self.sequence, self.lead(email, tz))
            self.assert_in_their_window(enr.next_send_at, ZoneInfo(tz))
            advance_enrollment_after_send(enr)
            enr.refresh_from_db()
            self.assertEqual(enr.current_step_order, 2)
            self.assert_in_their_window(enr.next_send_at, ZoneInfo(tz),
                                        not_before=enr.last_sent_at + timedelta(days=3))

    def test_unknown_zone_keeps_the_sequence_window(self):
        enr = enroll_lead_in_sequence(self.sequence, self.lead("x@x.test", ""))
        self.assert_in_their_window(enr.next_send_at, UTC)
