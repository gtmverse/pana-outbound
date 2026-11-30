"""Notes condition filter on the lead list: is empty, is not empty, contains, does not contain."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.models.note import LeadNote
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


@override_settings(CELERY_TASK_ALWAYS_EAGER=True)
class LeadNotesFilterTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="notes-filter@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Notes WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role="admin", is_active=True
        )
        self.event = Event.objects.create(
            workspace=self.workspace, name="Notes Summit", owner=self.user, start_date="2026-06-01",
        )
        self.client.force_authenticate(user=self.user)
        self.url = f"/api/v1/{self.workspace.id}/leads/"

        # Legacy text only.
        self._lead("legacy@example.com", notes="Wants a PRICING call next week")
        # Thread note only; legacy text blank.
        self._lead("thread@example.com", thread=["Follow up about pricing tiers"])
        # Both, neither mentions pricing.
        self._lead(
            "other@example.com", notes="Met at booth", thread=["Sent the deck"], status="contacted"
        )
        # No notes at all.
        self._lead("blank@example.com", notes="")
        # Whitespace only, in legacy text and in a thread note.
        self._lead("spaces@example.com", notes="   \n\t  ", thread=["  \n "])

    def _lead(self, email, *, thread=(), workspace=None, event=None, **extra):
        person = Person.objects.create(primary_email=email, full_name=email.split("@")[0])
        lead = Lead.objects.create(
            workspace=workspace or self.workspace,
            event=event or self.event,
            person=person,
            first_name=email.split("@")[0],
            email=email,
            source="manual",
            captured_by=self.user,
            **extra,
        )
        for body in thread:
            LeadNote.objects.create(lead=lead, body=body, created_by=self.user)
        return lead

    def _get(self, *flt, **params):
        resp = self.client.get(self.url, {"flt": list(flt), **params})
        self.assertEqual(resp.status_code, 200, resp.data)
        return resp.data

    def _emails(self, *flt, **params):
        data = self._get(*flt, **params)
        rows = data.get("results", data)
        return {r["email"] for r in rows}

    def test_is_empty_counts_blank_and_whitespace_only_notes(self):
        self.assertEqual(
            self._emails("notes|empty|1"),
            {"blank@example.com", "spaces@example.com"},
        )

    def test_is_not_empty_matches_legacy_or_thread_notes(self):
        self.assertEqual(
            self._emails("notes|not_empty|1"),
            {"legacy@example.com", "thread@example.com", "other@example.com"},
        )

    def test_contains_is_case_insensitive_across_legacy_and_thread_notes(self):
        self.assertEqual(
            self._emails("notes|contains|pricing"),
            {"legacy@example.com", "thread@example.com"},
        )
        self.assertEqual(
            self._emails("notes|contains|PRICING"),
            {"legacy@example.com", "thread@example.com"},
        )

    def test_contains_trims_the_search_text(self):
        self.assertEqual(
            self._emails("notes|contains|  deck "),
            {"other@example.com"},
        )

    def test_does_not_contain_includes_leads_without_notes(self):
        self.assertEqual(
            self._emails("notes|not_contains|pricing"),
            {"other@example.com", "blank@example.com", "spaces@example.com"},
        )

    def test_blank_contains_text_is_ignored(self):
        self.assertEqual(len(self._emails("notes|contains|")), 5)
        self.assertEqual(len(self._emails("notes|not_contains|   ")), 5)

    def test_combines_with_other_filters(self):
        # notes AND status
        self.assertEqual(
            self._emails("notes|not_empty|1", status="contacted"),
            {"other@example.com"},
        )
        # notes AND another condition
        self.assertEqual(
            self._emails("notes|contains|pricing", "email|contains|legacy"),
            {"legacy@example.com"},
        )
        # two notes conditions AND together
        self.assertEqual(
            self._emails("notes|not_empty|1", "notes|not_contains|pricing"),
            {"other@example.com"},
        )
        # with search
        self.assertEqual(
            self._emails("notes|empty|1", search="spaces"),
            {"spaces@example.com"},
        )

    def test_leads_with_several_matching_thread_notes_appear_once(self):
        self._lead("many@example.com", thread=["pricing one", "pricing two", "pricing three"])
        data = self._get("notes|contains|pricing")
        emails = [r["email"] for r in data.get("results", data)]
        self.assertEqual(emails.count("many@example.com"), 1)
        self.assertEqual(data["count"], 3)

    def test_paginates_filtered_results(self):
        for i in range(4):
            self._lead(f"paged{i}@example.com", notes=f"pricing lead {i}")
        first = self._get("notes|contains|pricing", page_size=4, page=1)
        second = self._get("notes|contains|pricing", page_size=4, page=2)
        self.assertEqual(first["count"], 6)
        self.assertEqual(len(first["results"]), 4)
        self.assertEqual(len(second["results"]), 2)
        seen = {r["email"] for r in first["results"]} | {r["email"] for r in second["results"]}
        self.assertEqual(len(seen), 6)

    def test_other_workspaces_leads_never_match(self):
        other_ws = Workspace.objects.create(name="Other WS")
        other_event = Event.objects.create(
            workspace=other_ws, name="Elsewhere", owner=self.user, start_date="2026-06-01",
        )
        self._lead(
            "outsider@example.com",
            notes="pricing",
            thread=["pricing"],
            workspace=other_ws,
            event=other_event,
        )
        self.assertNotIn("outsider@example.com", self._emails("notes|contains|pricing"))
        self.assertNotIn("outsider@example.com", self._emails("notes|not_empty|1"))

    def test_unknown_operator_leaves_the_list_unfiltered(self):
        self.assertEqual(len(self._emails("notes|starts_with|pricing")), 5)

    def test_export_applies_the_notes_filter(self):
        resp = self.client.get(
            f"/api/v1/{self.workspace.id}/leads/export/", {"flt": ["notes|contains|pricing"]}
        )
        self.assertEqual(resp.status_code, 200)
        body = b"".join(resp.streaming_content) if resp.streaming else resp.content
        text = body.decode("utf-8", errors="ignore")
        self.assertIn("legacy@example.com", text)
        self.assertIn("thread@example.com", text)
        self.assertNotIn("other@example.com", text)
