"""Exhibitors at owned events: organiser setup, exhibitor sign-in, booth portal and leads."""

from unittest.mock import patch

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.events.models.exhibitors import (
    EventExhibitor,
    ExhibitorAccount,
    ExhibitorLead,
    ExhibitorMembership,
)
from apps.events.models.hosting import EventParticipant
from apps.events.services import exhibitors as svc
from apps.events.services import hosting
from apps.users.models.user import User
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace

PUBLIC = "/api/public/exhibitor"
EMAIL_PATH = "common.platform_email.send_platform_email"


@override_settings(RATELIMIT_ENABLE=False)
class OwnedEventExhibitorTest(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="org@example.com", password="password")
        self.workspace = Workspace.objects.create(name="Org WS", owner=self.user)
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role="admin", is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace, owner=self.user, name="Expo 2026",
            custom_fields_data={"event_participation": "owned"},
        )
        self.api = APIClient()
        self.api.force_authenticate(user=self.user)
        self.base = f"/api/v1/{self.workspace.id}/events/{self.event.id}/exhibitors/"

    # ── helpers ───────────────────────────────────────────────────────────

    def _exhibitor(self, **kw):
        resp = self.api.post(self.base, {"company_name": "Kumo Labs", "tier": "gold", **kw}, format="json")
        self.assertEqual(resp.status_code, 201, resp.data)
        return EventExhibitor.objects.get(id=resp.data["id"])

    def _invite(self, exhibitor, email, role="staff"):
        with patch(EMAIL_PATH) as send, self.captureOnCommitCallbacks(execute=True):
            resp = self.api.post(
                f"{self.base}{exhibitor.id}/team/", {"email": email, "role": role}, format="json",
            )
        self.assertEqual(resp.status_code, 201, resp.data)
        return resp.data["invite_url"].rsplit("/", 1)[-1], send

    def _member(self, exhibitor, email="rep@kumo.com", role="admin", password="booth-pass-1"):
        token, _ = self._invite(exhibitor, email, role)
        resp = APIClient().post(f"{PUBLIC}/invites/{token}/", {"name": "Rep", "password": password}, format="json")
        self.assertEqual(resp.status_code, 200, resp.data)
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Exhibitor {resp.data['token']}")
        return client

    def _attendee(self, email="guest@example.com", status="registered"):
        return EventParticipant.objects.create(
            event=self.event, workspace=self.workspace, first_name="Gita", last_name="Iyer",
            email=email, company="Acme", status=status,
        )

    # ── organiser side ────────────────────────────────────────────────────

    def test_organiser_lists_exhibitors_by_tier_with_counts(self):
        self._exhibitor(company_name="Zeta", tier="platinum")
        self._exhibitor(company_name="Alpha", tier="bronze")

        resp = self.api.get(self.base)

        self.assertEqual([r["company_name"] for r in resp.data], ["Zeta", "Alpha"])
        self.assertIn("/exhibitor/b/", resp.data[0]["portal_url"])
        self.assertEqual(resp.data[0]["lead_count"], 0)

    def test_exhibitors_are_only_for_owned_events(self):
        sponsored = Event.objects.create(
            workspace=self.workspace, owner=self.user, name="Their Expo",
            custom_fields_data={"event_participation": "sponsored"},
        )
        resp = self.api.get(f"/api/v1/{self.workspace.id}/events/{sponsored.id}/exhibitors/")
        self.assertEqual(resp.status_code, 400)

    def test_invite_creates_account_and_sends_email(self):
        exhibitor = self._exhibitor()
        token, send = self._invite(exhibitor, "Rep@Kumo.com")

        membership = ExhibitorMembership.objects.get(exhibitor=exhibitor)
        self.assertEqual(membership.account.email, "rep@kumo.com")
        self.assertEqual(membership.status, "invited")
        self.assertNotEqual(membership.invite_token_hash, token)  # only the hash is stored
        send.assert_called_once()
        self.assertEqual(send.call_args[0][0], "exhibitor_invite")

    # ── invitation and sign-in ────────────────────────────────────────────

    def test_accepting_invite_sets_password_and_signs_in(self):
        exhibitor = self._exhibitor()
        token, _ = self._invite(exhibitor, "rep@kumo.com", "admin")
        public = APIClient()

        info = public.get(f"{PUBLIC}/invites/{token}/")
        weak = public.post(f"{PUBLIC}/invites/{token}/", {"password": "short"}, format="json")
        ok = public.post(f"{PUBLIC}/invites/{token}/", {"name": "Rep", "password": "booth-pass-1"}, format="json")
        reused = public.get(f"{PUBLIC}/invites/{token}/")

        self.assertEqual(info.data["company_name"], "Kumo Labs")
        self.assertFalse(info.data["has_account"])
        self.assertEqual(weak.status_code, 400)
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.data["booths"][0]["booth_code"], exhibitor.booth_code)
        self.assertEqual(reused.status_code, 404)

    def test_login_logout_and_me(self):
        exhibitor = self._exhibitor()
        self._member(exhibitor)
        public = APIClient()

        bad = public.post(f"{PUBLIC}/auth/login/", {"email": "rep@kumo.com", "password": "nope-nope"}, format="json")
        good = public.post(f"{PUBLIC}/auth/login/", {"email": "REP@kumo.com", "password": "booth-pass-1"}, format="json")
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Exhibitor {good.data['token']}")
        me = client.get(f"{PUBLIC}/auth/me/")
        client.post(f"{PUBLIC}/auth/logout/")
        after = client.get(f"{PUBLIC}/auth/me/")

        self.assertEqual(bad.status_code, 401)
        self.assertEqual(good.status_code, 200)
        self.assertEqual(me.data["account"]["email"], "rep@kumo.com")
        self.assertEqual(after.status_code, 401)

    def test_pana_user_sessions_do_not_open_the_portal(self):
        exhibitor = self._exhibitor()
        resp = self.api.get(f"{PUBLIC}/booths/{exhibitor.booth_code}/")
        self.assertIn(resp.status_code, (401, 403))

    def test_existing_account_confirms_password_to_join_another_booth(self):
        first = self._exhibitor(company_name="Kumo")
        second = self._exhibitor(company_name="Kumo Cloud")
        self._member(first)
        token, _ = self._invite(second, "rep@kumo.com")
        public = APIClient()

        info = public.get(f"{PUBLIC}/invites/{token}/")
        wrong = public.post(f"{PUBLIC}/invites/{token}/", {"password": "other-pass-1"}, format="json")
        right = public.post(f"{PUBLIC}/invites/{token}/", {"password": "booth-pass-1"}, format="json")

        self.assertTrue(info.data["has_account"])
        self.assertEqual(wrong.data["code"], "password_mismatch")
        self.assertEqual(len(right.data["booths"]), 2)

    def test_password_reset(self):
        exhibitor = self._exhibitor()
        self._member(exhibitor)
        public = APIClient()

        with patch(EMAIL_PATH) as send:
            unknown = public.post(f"{PUBLIC}/auth/forgot-password/", {"email": "nobody@x.com"}, format="json")
            public.post(f"{PUBLIC}/auth/forgot-password/", {"email": "rep@kumo.com"}, format="json")
        self.assertEqual(unknown.status_code, 200)
        self.assertEqual(send.call_count, 1)
        raw = send.call_args[0][2]["reset_link"].rsplit("/", 1)[-1]

        reset = public.post(f"{PUBLIC}/auth/reset-password/", {"token": raw, "password": "new-pass-123"}, format="json")
        again = public.post(f"{PUBLIC}/auth/reset-password/", {"token": raw, "password": "new-pass-456"}, format="json")
        login = public.post(f"{PUBLIC}/auth/login/", {"email": "rep@kumo.com", "password": "new-pass-123"}, format="json")

        self.assertEqual(reset.status_code, 200)
        self.assertEqual(again.status_code, 400)
        self.assertEqual(login.status_code, 200)

    # ── booth portal ──────────────────────────────────────────────────────

    def test_members_only_see_their_own_booths(self):
        mine = self._exhibitor(company_name="Mine")
        other = self._exhibitor(company_name="Other")
        client = self._member(mine)

        self.assertEqual(client.get(f"{PUBLIC}/booths/{mine.booth_code}/").status_code, 200)
        self.assertEqual(client.get(f"{PUBLIC}/booths/{other.booth_code}/").status_code, 404)

    def test_only_admins_edit_profile_and_team(self):
        exhibitor = self._exhibitor()
        staff = self._member(exhibitor, email="staff@kumo.com", role="staff")
        admin = self._member(exhibitor, email="boss@kumo.com", role="admin")
        url = f"{PUBLIC}/booths/{exhibitor.booth_code}/"

        denied = staff.patch(url, {"description": "x"}, format="json")
        allowed = admin.patch(url, {"description": "Edge AI for factories"}, format="json")

        self.assertEqual(denied.status_code, 403)
        self.assertEqual(allowed.data["description"], "Edge AI for factories")
        self.assertEqual(staff.post(f"{url}team/", {"email": "x@kumo.com"}, format="json").status_code, 403)

    def test_last_admin_cannot_be_removed(self):
        exhibitor = self._exhibitor()
        admin = self._member(exhibitor, role="admin")
        me = ExhibitorMembership.objects.get(exhibitor=exhibitor)

        resp = admin.delete(f"{PUBLIC}/booths/{exhibitor.booth_code}/team/{me.id}/")

        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.data["code"], "last_admin")

    def test_scanning_an_attendee_ticket_creates_one_lead(self):
        exhibitor = self._exhibitor()
        client = self._member(exhibitor)
        attendee = self._attendee()
        url = f"{PUBLIC}/booths/{exhibitor.booth_code}/leads/scan/"

        first = client.post(url, {"code": attendee.ticket_code}, format="json")
        second = client.post(url, {"code": f"https://share.example.com/my/{attendee.ticket_code}"}, format="json")
        unknown = client.post(url, {"code": "NOPE"}, format="json")

        self.assertEqual(first.status_code, 201)
        self.assertTrue(first.data["created"])
        self.assertEqual(first.data["lead"]["company"], "Acme")
        self.assertFalse(second.data["created"])
        self.assertEqual(unknown.status_code, 404)
        self.assertEqual(ExhibitorLead.objects.filter(exhibitor=exhibitor).count(), 1)

    def test_cancelled_tickets_and_disabled_capture_are_refused(self):
        exhibitor = self._exhibitor()
        client = self._member(exhibitor)
        attendee = self._attendee()
        hosting.cancel(attendee)
        url = f"{PUBLIC}/booths/{exhibitor.booth_code}/leads/scan/"

        cancelled = client.post(url, {"code": attendee.ticket_code}, format="json")
        exhibitor.lead_capture_enabled = False
        exhibitor.save()
        disabled = client.post(url, {"code": self._attendee("b@example.com").ticket_code}, format="json")

        self.assertEqual(cancelled.data["code"], "inactive_ticket")
        self.assertEqual(disabled.data["code"], "capture_disabled")

    def test_manual_leads_rating_status_and_export(self):
        exhibitor = self._exhibitor()
        client = self._member(exhibitor)
        url = f"{PUBLIC}/booths/{exhibitor.booth_code}/leads/"

        created = client.post(url, {"first_name": "=HYPERLINK()", "email": "Lead@X.com", "rating": "hot"}, format="json")
        dup = client.post(url, {"first_name": "Again", "email": "lead@x.com"}, format="json")
        patched = client.patch(f"{url}{created.data['id']}/", {"status": "qualified", "notes": "Wants a demo"}, format="json")
        listed = client.get(url, {"rating": "hot"})
        export = client.get(f"{url}export/")
        organiser = self.api.get(f"{self.base}{exhibitor.id}/leads/")

        self.assertEqual(created.status_code, 201)
        self.assertEqual(dup.status_code, 400)
        self.assertEqual(patched.data["status"], "qualified")
        self.assertEqual(len(listed.data["results"]), 1)
        self.assertIn("'=HYPERLINK()", export.content.decode())
        self.assertEqual(len(organiser.data), 1)

    def test_removed_member_loses_access(self):
        exhibitor = self._exhibitor()
        client = self._member(exhibitor, role="staff")
        member = ExhibitorMembership.objects.get(exhibitor=exhibitor)

        self.api.delete(f"{self.base}{exhibitor.id}/team/{member.id}/")

        self.assertEqual(client.get(f"{PUBLIC}/booths/{exhibitor.booth_code}/").status_code, 404)
        self.assertTrue(ExhibitorAccount.objects.filter(email="rep@kumo.com").exists())
