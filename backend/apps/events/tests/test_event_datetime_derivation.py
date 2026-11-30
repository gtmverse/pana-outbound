"""start_datetime/end_datetime are derived from the date + time + timezone fields.

These go through the API and through Event.save() rather than constructing an
Event with start_datetime already set. The existing WhatsApp tests do exactly
that — which is why they passed for as long as the field was never populated in
production.
"""

from datetime import date, datetime, time, timezone as dt_timezone

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.events.services.event_datetime import derive_event_datetimes
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class EventDatetimeDerivationTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="derive@test.com", password="x")
        self.workspace = Workspace.objects.create(name="Derive WS")

    def _event(self, **kwargs):
        return Event.objects.create(
            workspace=self.workspace,
            name="Derived",
            owner=self.user,
            **kwargs,
        )

    def test_combines_date_time_and_timezone_into_utc(self):
        event = self._event(
            start_date=date(2026, 3, 12),
            start_time=time(10, 0),
            timezone="Asia/Kolkata",
        )
        # 10:00 IST is 04:30 UTC.
        self.assertEqual(
            event.start_datetime.astimezone(dt_timezone.utc),
            datetime(2026, 3, 12, 4, 30, tzinfo=dt_timezone.utc),
        )

    def test_missing_start_time_starts_at_midnight(self):
        event = self._event(start_date=date(2026, 3, 12), timezone="UTC")
        self.assertEqual(
            event.start_datetime,
            datetime(2026, 3, 12, 0, 0, tzinfo=dt_timezone.utc),
        )

    def test_missing_end_time_runs_to_end_of_day(self):
        # Midnight would put the thank-you anchor before the event, not after it.
        event = self._event(end_date=date(2026, 3, 12), timezone="UTC")
        self.assertEqual(
            event.end_datetime,
            datetime(2026, 3, 12, 23, 59, 59, tzinfo=dt_timezone.utc),
        )

    def test_no_dates_leaves_both_null(self):
        event = self._event()
        self.assertIsNone(event.start_datetime)
        self.assertIsNone(event.end_datetime)

    def test_unknown_timezone_falls_back_to_utc_instead_of_failing(self):
        event = self._event(
            start_date=date(2026, 3, 12),
            start_time=time(9, 0),
            timezone="Not/AZone",
        )
        self.assertEqual(
            event.start_datetime,
            datetime(2026, 3, 12, 9, 0, tzinfo=dt_timezone.utc),
        )

    def test_editing_the_date_updates_the_derived_value(self):
        event = self._event(start_date=date(2026, 3, 12), timezone="UTC")
        event.start_date = date(2026, 4, 20)
        event.save()
        event.refresh_from_db()
        self.assertEqual(event.start_datetime.date(), date(2026, 4, 20))

    def test_partial_save_still_persists_the_derived_value(self):
        event = self._event(start_date=date(2026, 3, 12), timezone="UTC")
        event.start_date = date(2026, 5, 1)
        # A caller naming only start_date would otherwise drop the recomputed
        # start_datetime on the floor.
        event.save(update_fields=["start_date"])
        event.refresh_from_db()
        self.assertEqual(event.start_datetime.date(), date(2026, 5, 1))

    def test_derivation_wins_over_a_directly_supplied_value(self):
        event = self._event(
            start_date=date(2026, 3, 12),
            start_time=time(10, 0),
            timezone="UTC",
            start_datetime=datetime(1999, 1, 1, tzinfo=dt_timezone.utc),
        )
        self.assertEqual(event.start_datetime.year, 2026)

    def test_accepts_dates_assigned_as_strings(self):
        # Django only converts a DateField assignment on the way to the DB, so
        # Event.objects.create(start_date="2026-03-12") still holds a str when
        # save() runs. Combining that raised TypeError and broke every caller
        # that passes raw strings — importers, seeds, discovery.
        event = self._event(
            start_date="2026-03-12",
            start_time="10:00:00",
            timezone="UTC",
        )
        self.assertEqual(
            event.start_datetime,
            datetime(2026, 3, 12, 10, 0, tzinfo=dt_timezone.utc),
        )

    def test_unparseable_date_does_not_break_the_derivation(self):
        # The field itself reports the bad value on the way to the DB; the
        # derived column must not be what raises.
        event = Event(
            workspace=self.workspace,
            name="Bad date",
            owner=self.user,
            timezone="UTC",
        )
        event.start_date = "not-a-date"
        start, _end = derive_event_datetimes(event)
        self.assertIsNone(start)

    def test_derive_is_pure_and_does_not_touch_the_instance(self):
        event = self._event(start_date=date(2026, 3, 12), timezone="UTC")
        event.start_date = date(2027, 1, 1)
        start, _end = derive_event_datetimes(event)
        self.assertEqual(start.date(), date(2027, 1, 1))


class EventDatetimeApiTests(TestCase):
    """The path the frontend actually uses: three separate fields, no combined one."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="derive-api@test.com", password="x")
        self.workspace = Workspace.objects.create(name="Derive API WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/events/"

    def test_create_via_api_populates_the_combined_fields(self):
        resp = self.client.post(
            self.url,
            {
                "name": "TechConf 2026",
                "start_date": "2026-03-12",
                "start_time": "10:00:00",
                "end_date": "2026-03-12",
                "end_time": "18:00:00",
                "timezone": "Asia/Kolkata",
                "organizer": [self.user.email],
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)

        event = Event.objects.get(id=resp.data["id"])
        self.assertIsNotNone(event.start_datetime)
        self.assertIsNotNone(event.end_datetime)
        self.assertEqual(
            event.start_datetime.astimezone(dt_timezone.utc),
            datetime(2026, 3, 12, 4, 30, tzinfo=dt_timezone.utc),
        )
        self.assertEqual(
            event.end_datetime.astimezone(dt_timezone.utc),
            datetime(2026, 3, 12, 12, 30, tzinfo=dt_timezone.utc),
        )

    def test_patching_the_date_via_api_updates_the_combined_field(self):
        create = self.client.post(
            self.url,
            {
                "name": "Movable",
                "start_date": "2026-03-12",
                "start_time": "10:00:00",
                "timezone": "UTC",
                "organizer": [self.user.email],
            },
            format="json",
        )
        event_id = create.data["id"]

        resp = self.client.patch(
            f"{self.url}{event_id}/",
            {"start_date": "2026-06-01"},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

        event = Event.objects.get(id=event_id)
        self.assertEqual(event.start_datetime.date(), date(2026, 6, 1))


class EventDatetimeConsumerTests(TestCase):
    """The four things that were broken now get a real date to work with."""

    def setUp(self):
        self.user = User.objects.create_user(email="consumer@test.com", password="x")
        self.workspace = Workspace.objects.create(name="Consumer WS")
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="TechConf",
            owner=self.user,
            start_date=date(2026, 3, 12),
            start_time=time(10, 0),
            end_date=date(2026, 3, 12),
            end_time=time(18, 0),
            timezone="Asia/Kolkata",
        )

    def test_whatsapp_message_shows_a_real_date_not_tbd(self):
        from apps.whatsapp.utils import get_localized_event_date

        self.assertEqual(get_localized_event_date(self.event), "12 Mar 2026")

    def test_whatsapp_message_shows_a_real_time_not_tbd(self):
        from apps.whatsapp.utils import get_localized_event_time

        self.assertEqual(get_localized_event_time(self.event), "10:00 AM")

    def test_before_event_start_anchor_counts_back_from_the_event(self):
        from apps.whatsapp.models.campaign import WhatsAppCampaignStep
        from apps.whatsapp.utils import compute_step_send_time

        step = WhatsAppCampaignStep(
            step_order=1,
            template_type="pre_event_reminder",
            delay_days=3,
            delay_anchor="before_event_start",
        )
        from_time = datetime(2026, 2, 1, tzinfo=dt_timezone.utc)

        send_at = compute_step_send_time(step, from_time, self.event)

        # 3 days before 12 Mar, not 3 days after 1 Feb.
        self.assertEqual(send_at.astimezone(dt_timezone.utc).date(), date(2026, 3, 9))

    def test_after_event_end_anchor_counts_forward_from_the_event(self):
        from apps.whatsapp.models.campaign import WhatsAppCampaignStep
        from apps.whatsapp.utils import compute_step_send_time

        step = WhatsAppCampaignStep(
            step_order=1,
            template_type="post_event_thank_you",
            delay_hours=2,
            delay_anchor="after_event_end",
        )
        from_time = datetime(2026, 2, 1, tzinfo=dt_timezone.utc)

        send_at = compute_step_send_time(step, from_time, self.event)

        # 18:00 IST is 12:30 UTC; two hours later is 14:30 UTC on the same day.
        self.assertEqual(
            send_at.astimezone(dt_timezone.utc),
            datetime(2026, 3, 12, 14, 30, tzinfo=dt_timezone.utc),
        )

    def test_reminder_sweep_can_now_match_the_event(self):
        # The sweep filters on start_datetime; a NULL matched nothing, so this
        # query returned zero rows for every event ever created.
        self.assertTrue(
            Event.objects.filter(
                id=self.event.id,
                start_datetime__gt=datetime(2026, 1, 1, tzinfo=dt_timezone.utc),
            ).exists()
        )


class BackfillMigrationTests(TestCase):
    """The 0042 data migration, which repairs every row nobody edits.

    The suite runs with --nomigrations, so without this the backfill — the part
    that actually fixes existing production data — would ship untested.
    """

    def setUp(self):
        self.user = User.objects.create_user(email="backfill@test.com", password="x")
        self.workspace = Workspace.objects.create(name="Backfill WS")

    def _legacy_event(self, **kwargs):
        """An event in the pre-migration state: dates set, combined fields NULL.

        .update() bypasses save(), which is the only way to reproduce a row that
        predates the derivation.
        """
        event = Event.objects.create(
            workspace=self.workspace,
            name="Legacy",
            owner=self.user,
            **kwargs,
        )
        Event.objects.filter(pk=event.pk).update(
            start_datetime=None, end_datetime=None
        )
        event.refresh_from_db()
        assert event.start_datetime is None
        return event

    def _run_backfill(self):
        # The module name starts with a digit, so it can only be imported by name.
        from importlib import import_module

        from django.apps import apps as global_apps

        module = import_module("apps.events.migrations.0042_backfill_event_datetimes")
        module.backfill(global_apps, None)

    def test_backfill_populates_legacy_rows(self):
        event = self._legacy_event(
            start_date=date(2026, 3, 12),
            start_time=time(10, 0),
            end_date=date(2026, 3, 12),
            end_time=time(18, 0),
            timezone="Asia/Kolkata",
        )

        self._run_backfill()

        event.refresh_from_db()
        self.assertEqual(
            event.start_datetime.astimezone(dt_timezone.utc),
            datetime(2026, 3, 12, 4, 30, tzinfo=dt_timezone.utc),
        )
        self.assertEqual(
            event.end_datetime.astimezone(dt_timezone.utc),
            datetime(2026, 3, 12, 12, 30, tzinfo=dt_timezone.utc),
        )

    def test_backfill_leaves_dateless_events_alone(self):
        event = self._legacy_event(timezone="UTC")

        self._run_backfill()

        event.refresh_from_db()
        self.assertIsNone(event.start_datetime)
        self.assertIsNone(event.end_datetime)
