from django.test import TestCase

from apps.leads.models import Lead, Person
from apps.leads.services.person_merge import (
    get_or_create_person_by_email,
    merge_person,
    pick_canonical_person,
)
from apps.workspaces.models import Workspace


class PersonMergeTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name="Merge Test WS")

    def test_pick_canonical_person_prefers_most_leads(self):
        # primary_email is unique; legacy duplicates differ only in case.
        keep = Person.objects.create(primary_email="dup@example.com", full_name="Keep")
        duplicate = Person.objects.create(primary_email="DUP@example.com", full_name="Dup")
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
        duplicate = Person.objects.create(primary_email="MERGE@example.com", full_name="Dup")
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
        self.assertEqual(Person.objects.filter(primary_email__iexact="merge@example.com").count(), 1)

    def test_get_or_create_person_by_email_handles_duplicates(self):
        Person.objects.create(primary_email="two@example.com", full_name="One")
        Person.objects.create(primary_email="TWO@example.com", full_name="Two")

        person, created = get_or_create_person_by_email(
            "two@example.com",
            {"full_name": "New"},
        )

        self.assertFalse(created)
        self.assertEqual(Person.objects.filter(primary_email__iexact="two@example.com").count(), 2)
