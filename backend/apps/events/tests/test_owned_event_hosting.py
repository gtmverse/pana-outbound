"""Hosting for owned events: attendee records, capacity, approval and check-in."""

from datetime import timedelta

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.events.models.hosting import EventHostingSettings, EventParticipant
from apps.events.services import hosting
from apps.forms.services.form_templates import create_form_from_template
from apps.leads.models import Lead
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


@override_settings(RATELIMIT_ENABLE=False)
class OwnedEventHostingTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="host@example.com", password="password")
        self.workspace = Workspace.objects.create(name="Host WS", owner=self.user)
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role="admin", is_active=True,
        )
        starts = timezone.now() + timedelta(days=10)
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name="Host Summit",
            start_date=starts.date(), end_date=starts.date(), timezone="UTC",
            custom_fields_data={"event_participation": "owned"},
        )
        self.api = APIClient()
        self.api.force_authenticate(user=self.user)
        self.base = f"/api/v1/{self.workspace.id}/events/{self.event.id}"

    # ── helpers ───────────────────────────────────────────────────────────

    def _form(self, template="event_registration_full", event=None):
        return create_form_from_template(
            self.workspace, template, event=event or self.event,
            created_by=self.user, publish=True,
        )

    def _submit(self, form, email, *, event=None, expect=201, **extra):
        resp = APIClient().post(
            f"/api/public/forms/{form.id}/submit/",
            {
                "data": {
                    "f_first_name": email.split("@")[0].title(),
                    "f_last_name": "Rao",
                    "f_email": email,
                    "f_phone": f"+1415555{sum(map(ord, email)) % 10000:04d}",
                    "f_company": "Acme",
                    "f_job_title": "Ops lead",
                },
                "event_id": str((event or self.event).id),
                **extra,
            },
            format="json",
        )
        self.assertEqual(resp.status_code, expect, resp.data)
        return resp

    def _participant(self, email):
        return EventParticipant.objects.get(event=self.event, email=email)

    # ── registration ──────────────────────────────────────────────────────

    def test_open_registration_creates_a_registered_attendee(self):
        resp = self._submit(self._form(), "a@example.com")

        participant = self._participant("a@example.com")
        self.assertEqual(participant.status, "registered")
        self.assertEqual(participant.role, "attendee")
        self.assertIsNotNone(participant.lead_id)
        self.assertEqual(resp.data["attendee_status"], "registered")
        self.assertIn(f"/my/{participant.ticket_code}", resp.data["attendee_portal_url"])

    def test_sponsored_events_get_no_attendee_record(self):
        sponsored = Event.objects.create(
            workspace=self.workspace, owner=self.user, name="Their Expo",
            custom_fields_data={"event_participation": "sponsored"},
        )
        form = self._form(event=sponsored)
        resp = self._submit(form, "s@example.com", event=sponsored)

        self.assertFalse(EventParticipant.objects.filter(event=sponsored).exists())
        self.assertNotIn("attendee_status", resp.data)

    def test_registering_twice_keeps_one_attendee(self):
        form = self._form()
        self._submit(form, "twice@example.com")
        lead = Lead.objects.get(event=self.event, email="twice@example.com")
        hosting.register_participant_for_lead(lead, event=self.event, form=form)

        self.assertEqual(EventParticipant.objects.filter(event=self.event).count(), 1)

    def test_full_event_waitlists_and_withholds_the_pass(self):
        EventHostingSettings.objects.create(event=self.event, capacity=1)
        form = self._form()
        first = self._submit(form, "first@example.com")
        second = self._submit(form, "second@example.com")

        self.assertEqual(self._participant("first@example.com").status, "registered")
        self.assertTrue(first.data.get("attendee_pass"))
        self.assertEqual(self._participant("second@example.com").status, "waitlisted")
        self.assertFalse(second.data.get("attendee_pass"))

    def test_a_freed_seat_goes_to_the_oldest_waitlisted(self):
        EventHostingSettings.objects.create(event=self.event, capacity=1)
        form = self._form()
        self._submit(form, "first@example.com")
        self._submit(form, "second@example.com")
        self._submit(form, "third@example.com")

        hosting.cancel(self._participant("first@example.com"))

        self.assertEqual(self._participant("second@example.com").status, "registered")
        self.assertEqual(self._participant("third@example.com").status, "waitlisted")

    def test_raising_capacity_promotes_the_waitlist(self):
        EventHostingSettings.objects.create(event=self.event, capacity=1)
        form = self._form()
        self._submit(form, "first@example.com")
        self._submit(form, "second@example.com")

        resp = self.api.patch(f"{self.base}/hosting/settings/", {"capacity": 2}, format="json")

        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(self._participant("second@example.com").status, "registered")

    def test_full_event_without_waitlist_refuses(self):
        EventHostingSettings.objects.create(event=self.event, capacity=1, waitlist_enabled=False)
        form = self._form()
        self._submit(form, "first@example.com")
        resp = self._submit(form, "second@example.com", expect=403)

        self.assertEqual(resp.data["code"], "registration_refused")
        self.assertFalse(Lead.objects.filter(email="second@example.com").exists())

    def test_access_code_is_required_when_set(self):
        EventHostingSettings.objects.create(event=self.event, access_code="VIP2026")
        form = self._form()
        self._submit(form, "nocode@example.com", expect=403)
        self._submit(form, "code@example.com", access_code="vip2026")

        self.assertTrue(EventParticipant.objects.filter(email="code@example.com").exists())

    def test_invite_only_refuses_public_registration(self):
        EventHostingSettings.objects.create(event=self.event, registration_mode="invite_only")
        self._submit(self._form(), "walkin@example.com", expect=403)

    def test_public_event_payload_carries_registration_state(self):
        self.event.landing_page = {"enabled": True}
        self.event.save(update_fields=["landing_page"])
        EventHostingSettings.objects.create(event=self.event, capacity=5, access_code="x")

        resp = APIClient().get(f"/api/public/events/{self.event.id}/")

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["registration"]["spots_left"], 5)
        self.assertTrue(resp.data["registration"]["requires_access_code"])
        self.assertNotIn("access_code", resp.data["registration"])

    # ── approval ──────────────────────────────────────────────────────────

    def test_approval_form_creates_pending_attendee_that_can_be_approved(self):
        self._submit(self._form("meetup_rsvp_approval"), "wait@example.com")
        participant = self._participant("wait@example.com")
        self.assertEqual(participant.status, "pending")

        resp = self.api.post(
            f"{self.base}/participants/bulk/",
            {"ids": [str(participant.id)], "action": "approve"},
            format="json",
        )

        self.assertEqual(resp.status_code, 200, resp.data)
        participant.refresh_from_db()
        self.assertEqual(participant.status, "registered")
        self.assertIsNotNone(participant.approved_at)

    def test_switching_to_approval_updates_the_registration_form(self):
        form = self._form()
        self.event.landing_page = {"registration_form_id": str(form.id)}
        self.event.save(update_fields=["landing_page"])

        resp = self.api.patch(
            f"{self.base}/hosting/settings/", {"registration_mode": "approval"}, format="json",
        )

        self.assertEqual(resp.status_code, 200, resp.data)
        form.refresh_from_db()
        self.assertEqual(form.settings["registration_mode"], "approval_required")

    # ── check-in ──────────────────────────────────────────────────────────

    def test_check_in_by_ticket_code_marks_the_lead_too(self):
        self._submit(self._form(), "door@example.com")
        participant = self._participant("door@example.com")

        resp = self.api.post(f"{self.base}/check-in/", {"code": participant.ticket_code}, format="json")
        again = self.api.post(
            f"{self.base}/check-in/",
            {"code": f"https://share.example.com/my/{participant.ticket_code}"},
            format="json",
        )

        self.assertEqual(resp.data["result"], "checked_in")
        self.assertEqual(again.data["result"], "already_checked_in")
        participant.refresh_from_db()
        self.assertEqual(participant.status, "checked_in")
        self.assertTrue(participant.lead.custom_fields_data.get("checked_in"))

    def test_check_in_accepts_the_existing_attendee_pass_link(self):
        self._submit(self._form(), "pass@example.com")
        participant = self._participant("pass@example.com")
        link = f"https://share.example.com/badge/{self.event.id}/{participant.lead.slug}"

        resp = self.api.post(f"{self.base}/check-in/", {"code": link}, format="json")

        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data["participant"]["id"], str(participant.id))

    def test_cancelled_ticket_is_refused_and_unknown_code_is_404(self):
        self._submit(self._form(), "gone@example.com")
        participant = self._participant("gone@example.com")
        hosting.cancel(participant)

        refused = self.api.post(f"{self.base}/check-in/", {"code": participant.ticket_code}, format="json")
        unknown = self.api.post(f"{self.base}/check-in/", {"code": "NOPE"}, format="json")

        self.assertEqual(refused.status_code, 409)
        self.assertEqual(refused.data["result"], "refused")
        self.assertEqual(unknown.status_code, 404)

    def test_staff_scanner_check_in_syncs_the_attendee(self):
        self._submit(self._form(), "scan@example.com")
        participant = self._participant("scan@example.com")

        resp = self.api.post(
            f"/api/v1/{self.workspace.id}/qrcodes/checkin/",
            {"lead_id": str(participant.lead_id)},
            format="json",
        )

        self.assertEqual(resp.status_code, 200, resp.data)
        participant.refresh_from_db()
        self.assertEqual(participant.status, "checked_in")

    def test_door_staff_link_checks_in_without_an_account(self):
        self._submit(self._form(), "staff@example.com")
        participant = self._participant("staff@example.com")
        code = hosting.get_hosting_settings(self.event).checkin_code
        public = APIClient()

        info = public.get(f"/api/public/staff/{code}/")
        guests = public.get(f"/api/public/staff/{code}/guests/", {"q": "staff@"})
        checked = public.post(
            f"/api/public/staff/{code}/check-in/", {"participant_id": str(participant.id)}, format="json",
        )
        bad = public.get("/api/public/staff/not-a-real-code/")

        self.assertEqual(info.status_code, 200)
        self.assertEqual(info.data["stats"]["registered"], 1)
        self.assertEqual(len(guests.data["results"]), 1)
        self.assertEqual(checked.data["result"], "checked_in")
        self.assertEqual(bad.status_code, 404)

    # ── badge QR holds only the pass code ────────────────────────────────

    def test_badge_qr_encodes_only_the_pass_code(self):
        from unittest import mock

        self._submit(self._form(), "badge@example.com")
        participant = self._participant("badge@example.com")
        participant.role = "speaker"
        participant.save(update_fields=["role"])
        slug = participant.lead.slug

        badge = APIClient().get(f"/api/public/badges/{self.event.id}/{slug}/")
        with mock.patch("apps.leads.api.public_views.render_badge_qr_png", return_value=b"png") as render:
            APIClient().get(f"/api/public/badges/{self.event.id}/{slug}/qr/")

        self.assertEqual(badge.status_code, 200, badge.data)
        self.assertEqual(badge.data["qr_value"], slug)
        self.assertEqual(badge.data["attendee"]["role_label"], "Speaker")
        self.assertEqual(badge.data["attendee"]["company"], "Acme")
        self.assertEqual(badge.data["event"]["name"], "Host Summit")
        render.assert_called_once_with(slug)

    def test_attendee_record_exposes_the_same_code_the_badge_qr_encodes(self):
        self._submit(self._form(), "same@example.com")
        participant = self._participant("same@example.com")

        detail = self.api.get(f"{self.base}/participants/{participant.id}/")
        badge = APIClient().get(f"/api/public/badges/{self.event.id}/{participant.lead.slug}/")

        self.assertEqual(detail.status_code, 200, detail.data)
        self.assertEqual(detail.data["pass_code"], badge.data["qr_value"])

    def test_scanner_lookup_accepts_a_bare_pass_code_or_ticket_code(self):
        self._submit(self._form(), "look@example.com")
        participant = self._participant("look@example.com")
        url = f"/api/v1/{self.workspace.id}/qrcodes/scans/lookup/"

        by_code = self.api.post(url, {"slug": participant.lead.slug.lower(), "event_id": str(self.event.id)}, format="json")
        by_ticket = self.api.post(url, {"slug": participant.ticket_code, "event_id": str(self.event.id)}, format="json")
        unknown = self.api.post(url, {"slug": "NOPE1234", "event_id": str(self.event.id)}, format="json")

        self.assertEqual(by_code.status_code, 200, by_code.data)
        self.assertEqual(by_code.data["lead_id"], str(participant.lead_id))
        self.assertEqual(by_ticket.data["lead_id"], str(participant.lead_id))
        self.assertEqual(unknown.status_code, 404)

    # ── mobile scanner API ────────────────────────────────────────────────

    def test_mobile_scan_checks_in_from_the_bare_pass_code(self):
        self._submit(self._form(), "mob@example.com")
        participant = self._participant("mob@example.com")
        url = f"/api/v1/{self.workspace.id}/events/attendance/scan/"
        code = participant.lead.slug

        preview = self.api.post(url, {"code": code, "preview": True}, format="json")
        participant.refresh_from_db()
        self.assertEqual(preview.data["result"], "preview")
        self.assertEqual(participant.status, "registered")

        first = self.api.post(url, {"code": code.lower(), "event_id": str(self.event.id)}, format="json")
        again = self.api.post(url, {"code": participant.ticket_code}, format="json")
        unknown = self.api.post(url, {"code": "NOPE1234", "event_id": str(self.event.id)}, format="json")

        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(first.data["result"], "checked_in")
        self.assertEqual(first.data["participant"]["pass_code"], code)
        self.assertEqual(first.data["event"], {
            "id": str(self.event.id), "name": "Host Summit", "checked_in": 1, "expected": 1,
        })
        self.assertEqual(again.data["result"], "already_checked_in")
        self.assertEqual(unknown.status_code, 404)
        participant.refresh_from_db()
        self.assertEqual(participant.status, "checked_in")
        self.assertTrue(participant.lead.custom_fields_data.get("checked_in"))
        results = list(
            participant.event.checkin_scans.order_by("created_at").values_list("result", "channel")
        )
        self.assertEqual(results, [
            ("checked_in", "mobile_app"), ("already_checked_in", "mobile_app"), ("unknown", "mobile_app"),
        ])

    def test_mobile_scan_refuses_a_pass_for_another_event_and_can_undo(self):
        self._submit(self._form(), "other@example.com")
        participant = self._participant("other@example.com")
        starts = timezone.now() + timedelta(days=3)
        other = Event.objects.create(
            workspace=self.workspace, owner=self.user, name="Other Expo",
            start_date=starts.date(), end_date=starts.date(), timezone="UTC",
            custom_fields_data={"event_participation": "owned"},
        )
        scan = f"/api/v1/{self.workspace.id}/events/attendance/scan/"

        wrong = self.api.post(scan, {"code": participant.lead.slug, "event_id": str(other.id)}, format="json")
        self.api.post(scan, {"code": participant.lead.slug}, format="json")
        undo = self.api.post(
            f"/api/v1/{self.workspace.id}/events/attendance/undo/",
            {"participant_id": str(participant.id)}, format="json",
        )

        self.assertEqual(wrong.status_code, 409)
        self.assertEqual(wrong.data["result"], "wrong_event")
        self.assertEqual(undo.data["result"], "undone")
        participant.refresh_from_db()
        self.assertEqual(participant.status, "registered")

    # ── check-in analytics ────────────────────────────────────────────────

    def test_every_scan_is_logged_with_its_result_and_channel(self):
        form = self._form()
        for email in ("in@example.com", "gone@example.com", "app@example.com"):
            self._submit(form, email)
        arrived = self._participant("in@example.com")
        gone = self._participant("gone@example.com")
        hosting.cancel(gone)
        code = hosting.get_hosting_settings(self.event).checkin_code

        APIClient().post(f"/api/public/staff/{code}/check-in/", {"code": arrived.ticket_code}, format="json")
        self.api.post(f"{self.base}/check-in/", {"code": arrived.ticket_code}, format="json")
        self.api.post(f"{self.base}/check-in/", {"code": gone.ticket_code}, format="json")
        self.api.post(f"{self.base}/check-in/", {"code": "NOT-A-TICKET"}, format="json")
        self.api.post(
            f"/api/v1/{self.workspace.id}/qrcodes/checkin/",
            {"lead_id": str(self._participant("app@example.com").lead_id)},
            format="json",
        )

        resp = self.api.get(f"{self.base}/hosting/checkin-analytics/")

        self.assertEqual(resp.status_code, 200, resp.data)
        data = resp.data
        self.assertEqual(data["summary"]["expected"], 2)
        self.assertEqual(data["summary"]["checked_in"], 2)
        self.assertEqual(data["summary"]["checkin_rate"], 100)
        self.assertEqual(
            data["scans"],
            {"total": 5, "checked_in": 2, "already_checked_in": 1, "refused": 1, "unknown": 1, "undone": 0},
        )
        channels = {row["key"]: row["count"] for row in data["by_channel"]}
        self.assertEqual(channels, {"door_staff": 1, "mobile_app": 1})
        self.assertEqual(sum(p["count"] for p in data["timeline"]["points"]), 2)
        self.assertEqual(data["top_companies"], [{"name": "Acme", "count": 2}])
        unknown = next(s for s in data["recent_scans"] if s["result"] == "unknown")
        self.assertEqual(unknown["code"], "NOT-A-TICKET")
        self.assertIsNone(unknown["participant"])

    def test_undoing_a_check_in_is_logged_and_drops_it_from_the_counts(self):
        self._submit(self._form(), "undo@example.com")
        participant = self._participant("undo@example.com")
        self.api.post(f"{self.base}/participants/bulk/", {"ids": [str(participant.id)], "action": "check_in"}, format="json")
        self.api.post(
            f"{self.base}/participants/bulk/", {"ids": [str(participant.id)], "action": "undo_check_in"}, format="json",
        )

        data = self.api.get(f"{self.base}/hosting/checkin-analytics/").data

        self.assertEqual(data["summary"]["checked_in"], 0)
        self.assertEqual(data["scans"]["undone"], 1)
        self.assertEqual(data["by_channel"], [])
        self.assertIsNone(data["summary"]["peak"])

    # ── attendee portal ───────────────────────────────────────────────────

    def test_portal_shows_the_ticket_and_allows_cancelling_a_free_registration(self):
        self._submit(self._form(), "me@example.com")
        participant = self._participant("me@example.com")
        public = APIClient()

        portal = public.get(f"/api/public/attendee/{participant.ticket_code}/")
        cancelled = public.post(f"/api/public/attendee/{participant.ticket_code}/cancel/")

        self.assertEqual(portal.status_code, 200)
        self.assertEqual(portal.data["participant"]["status"], "registered")
        self.assertTrue(portal.data["can_cancel"])
        self.assertEqual(portal.data["event"]["name"], "Host Summit")
        self.assertEqual(cancelled.data["participant"]["status"], "cancelled")
        self.assertFalse(cancelled.data["can_cancel"])

    def test_portal_respects_self_cancel_setting(self):
        EventHostingSettings.objects.create(event=self.event, allow_self_cancel=False)
        self._submit(self._form(), "stay@example.com")
        participant = self._participant("stay@example.com")

        resp = APIClient().post(f"/api/public/attendee/{participant.ticket_code}/cancel/")

        self.assertEqual(resp.status_code, 409)

    # ── organiser API ─────────────────────────────────────────────────────

    def test_attendee_api_is_only_for_owned_events(self):
        sponsored = Event.objects.create(
            workspace=self.workspace, owner=self.user, name="Their Expo",
            custom_fields_data={"event_participation": "sponsored"},
        )
        resp = self.api.get(f"/api/v1/{self.workspace.id}/events/{sponsored.id}/participants/")

        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.data["code"], "not_owned_event")

    def test_add_list_filter_and_export(self):
        add = self.api.post(
            f"{self.base}/participants/",
            {"first_name": "=cmd", "email": "Speaker@Example.com", "role": "speaker"},
            format="json",
        )
        self.assertEqual(add.status_code, 201, add.data)
        dup = self.api.post(
            f"{self.base}/participants/", {"first_name": "X", "email": "speaker@example.com"}, format="json",
        )
        listed = self.api.get(f"{self.base}/participants/", {"role": "speaker"})
        export = self.api.get(f"{self.base}/participants/export/")

        self.assertEqual(dup.status_code, 400)
        self.assertEqual(listed.data["count"], 1)
        self.assertEqual(listed.data["results"][0]["email"], "speaker@example.com")
        body = export.content.decode()
        self.assertIn("'=cmd", body)

    def test_manually_added_attendee_gets_a_pass_and_counts_for_attendance(self):
        from unittest.mock import patch

        from apps.events.services.event_checkin_stats import compute_event_checkin_stats

        with patch(
            "apps.emails.services.trigger_service.on_event_registration", return_value=[]
        ) as send:
            add = self.api.post(
                f"{self.base}/participants/",
                {"first_name": "Maharaja", "last_name": "Kumar", "email": "m@example.com", "company": "XYZ"},
                format="json",
            )

        self.assertEqual(add.status_code, 201, add.data)
        participant = self._participant("m@example.com")
        self.assertIsNotNone(participant.lead_id)
        self.assertEqual(str(participant.lead_id), str(add.data["lead_id"]))
        self.assertEqual(participant.lead.event_lead_source, "manual_registration")
        send.assert_called_once()
        attendee = send.call_args.args[1]
        self.assertEqual(attendee["email"], "m@example.com")
        self.assertIn(f"/badge/{self.event.id}/{participant.lead.slug}", attendee["badge_url"])

        # Scanning the pass QR checks them in, and the Attendance tab counts it.
        found = hosting.resolve_participant_code(self.event, attendee["badge_url"])
        hosting.check_in(found, user=self.user)
        stats = compute_event_checkin_stats(self.workspace.id, self.event.id)
        self.assertEqual(stats["registered_count"], 1)
        self.assertEqual(stats["checked_in_count"], 1)

    def test_manually_added_pending_attendee_gets_no_pass_until_approved(self):
        from unittest.mock import patch

        with patch(
            "apps.emails.services.trigger_service.on_event_registration", return_value=[]
        ) as send:
            self.api.post(
                f"{self.base}/participants/",
                {"first_name": "P", "email": "p@example.com", "status": "pending"},
                format="json",
            )
            self.assertEqual(send.call_count, 0)
            hosting.approve(self._participant("p@example.com"), user=self.user)

        self.assertEqual(send.call_count, 1)

    def test_stats_count_seats(self):
        EventHostingSettings.objects.create(event=self.event, capacity=10)
        form = self._form()
        self._submit(form, "one@example.com")
        self._submit(form, "two@example.com")
        hosting.check_in(self._participant("two@example.com"))

        resp = self.api.get(f"{self.base}/hosting/stats/")

        self.assertEqual(resp.data["registered"], 2)
        self.assertEqual(resp.data["checked_in"], 1)
        self.assertEqual(resp.data["seats_left"], 8)

    def test_required_terms_are_enforced_and_recorded(self):
        EventHostingSettings.objects.create(
            event=self.event,
            consent={"terms_text": "I follow the code of conduct", "terms_required": True},
        )
        form = self._form()
        self._submit(form, "noterms@example.com", expect=403)
        self._submit(form, "terms@example.com", consents={"terms": True, "marketing": False})

        consents = self._participant("terms@example.com").consents
        self.assertTrue(consents["terms"]["accepted"])
        self.assertEqual(consents["terms"]["text"], "I follow the code of conduct")
        self.assertFalse(consents["marketing"]["accepted"])
