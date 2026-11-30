from django.test import TestCase

from apps.leads.models import Lead, Person
from apps.leads.services.person_merge import (
    get_or_create_person_by_email,
    merge_duplicate_persons,
    merge_person,
    pick_canonical_person,
)
from apps.workspaces.models import Workspace


class PersonMergeTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Merge Test WS")

    def test_pick_canonical_person_prefers_most_leads(self):
        keep = Person.objects.create(primary_email="dup@example.com", full_name="Keep")
        duplicate = Person.objects.create(primary_email="dup@example.com", full_name="Dup")
        Lead.objects.create(
            workspace=self.workspace,
            person=keep,
            source="manual",
            first_name="Keep",
            email="dup@example.com",
        )

        canonical = pick_canonical_person([duplicate, keep])
        self.assertEqual(canonical.id, keep.id)

    def test_merge_person_reassigns_leads(self):
        keep = Person.objects.create(primary_email="merge@example.com", full_name="Keep")
        duplicate = Person.objects.create(primary_email="merge@example.com", full_name="Dup")
        lead = Lead.objects.create(
            workspace=self.workspace,
            person=duplicate,
            source="manual",
            first_name="Dup",
            email="merge@example.com",
        )

        merge_person(duplicate, into=keep)

        lead.refresh_from_db()
        self.assertEqual(lead.person_id, keep.id)
        self.assertEqual(Person.objects.filter(primary_email="merge@example.com").count(), 1)

    def test_get_or_create_person_by_email_handles_duplicates(self):
        Person.objects.create(primary_email="two@example.com", full_name="One")
        Person.objects.create(primary_email="two@example.com", full_name="Two")

        person, created = get_or_create_person_by_email(
            "two@example.com",
            {"full_name": "New"},
        )

        self.assertFalse(created)
        self.assertEqual(Person.objects.filter(primary_email="two@example.com").count(), 2)

    def test_merge_duplicate_persons_command_logic(self):
        Person.objects.create(primary_email="batch@example.com", full_name="A")
        Person.objects.create(primary_email="batch@example.com", full_name="B")

        summary = merge_duplicate_persons(email="batch@example.com", dry_run=False)

        self.assertEqual(summary["merged_people"], 1)
        self.assertEqual(
            Person.objects.filter(primary_email="batch@example.com").count(),
            1,
        )
