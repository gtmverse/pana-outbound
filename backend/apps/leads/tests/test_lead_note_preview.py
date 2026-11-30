"""Lead note list preview + PATCH update."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.leads.models.note import LeadNote
from apps.leads.services.lead_notes import attach_lead_note_previews
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadNotePreviewTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="notes-preview@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Notes Preview WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role="admin",
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Summit",
            owner=self.user,
            start_date="2026-06-01",
        )
        self.person = Person.objects.create(
            primary_email="preview@acme.com",
            full_name="Preview Lead",
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person,
            first_name="Preview",
            last_name="Lead",
            email="preview@acme.com",
            captured_by=self.user,
            source="manual",
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_attach_lead_note_previews(self):
        LeadNote.objects.create(
            lead=self.lead, body="First", created_by=self.user
        )
        second = LeadNote.objects.create(
            lead=self.lead, body="Latest note body", created_by=self.user
        )
        attach_lead_note_previews([self.lead])
        self.assertEqual(self.lead._notes_count, 2)
        self.assertEqual(self.lead._latest_note.id, second.id)
        self.assertEqual(self.lead._latest_note.body, "Latest note body")

    def test_list_includes_notes_preview(self):
        LeadNote.objects.create(
            lead=self.lead, body="Hello from list", created_by=self.user
        )
        url = f"/api/v1/{self.workspace.id}/leads/"
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        rows = response.data.get("results", response.data)
        if isinstance(rows, dict):
            rows = rows.get("results", [])
        match = next(
            (r for r in rows if str(r.get("id")) == str(self.lead.id)),
            None,
        )
        self.assertIsNotNone(match)
        self.assertEqual(match["notes_count"], 1)
        self.assertEqual(match["latest_note"]["body"], "Hello from list")

    def test_patch_note_body(self):
        note = LeadNote.objects.create(
            lead=self.lead, body="Old", created_by=self.user
        )
        url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/notes/{note.id}/"
        response = self.client.patch(url, {"body": "Updated note"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["body"], "Updated note")
        note.refresh_from_db()
        self.assertEqual(note.body, "Updated note")

    def test_patch_lead_notes_seeds_thread(self):
        url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/"
        response = self.client.patch(
            url, {"notes": "Met at the booth"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.lead.refresh_from_db()
        self.assertEqual(self.lead.notes, "Met at the booth")
        note = LeadNote.objects.get(lead=self.lead)
        self.assertEqual(note.body, "Met at the booth")

    def test_patch_lead_notes_updates_single_thread_note(self):
        note = LeadNote.objects.create(
            lead=self.lead, body="Old booth note", created_by=self.user
        )
        url = f"/api/v1/{self.workspace.id}/leads/{self.lead.id}/"
        response = self.client.patch(
            url, {"notes": "Updated booth note"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        note.refresh_from_db()
        self.assertEqual(note.body, "Updated booth note")
        self.assertEqual(LeadNote.objects.filter(lead=self.lead).count(), 1)
