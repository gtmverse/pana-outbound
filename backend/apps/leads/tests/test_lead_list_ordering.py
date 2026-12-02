"""Every leads-table column can be sorted via ?ordering=."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.request import Request
from rest_framework.test import APIRequestFactory

from apps.leads.models import Lead, Person
from apps.leads.models.note import LeadNote
from apps.leads.models.workspace_contact import WorkspaceContact
from apps.leads.services.lead_list_queryset import (
    filter_workspace_leads_queryset,
    workspace_leads_queryset,
)
from apps.workspaces.models import Workspace

User = get_user_model()


class LeadListOrderingTests(TestCase):
    def setUp(self):
        self.ws = Workspace.objects.create(name="Ordering WS")
        self.alice = User.objects.create_user(email="alice@x.com", password="x", name="Alice")
        self.zed = User.objects.create_user(email="zed@x.com", password="x", name="Zed")

        def lead(i, **kw):
            person = Person.objects.create(primary_email=f"p{i}@x.com", full_name=f"P {i}")
            defaults = dict(
                workspace=self.ws,
                person=person,
                email=f"p{i}@x.com",
                first_name=f"P{i}",
                display_name=f"P{i}",
                company=f"Co{i}",
                source="manual",
            )
            defaults.update(kw)
            return Lead.objects.create(**defaults)

        # a: "low" values, b: "high" values, c: blanks (should always be last).
        self.a = lead(
            1, consent_given=False, tags=["alpha"], event_name="Apex", city="Austin",
            assigned_to=self.alice, captured_by=self.alice,
            raw_payload={"attribution": {"utm_source": "alpha"}},
            custom_fields_data={"tier": "gold"},
        )
        self.b = lead(
            2, consent_given=True, tags=["zulu"], event_name="zenith", city="zurich",
            assigned_to=self.zed, captured_by=self.zed,
            raw_payload={"attribution": {"utm_source": "Zeta"}},
            custom_fields_data={"tier": "silver"},
        )
        self.c = lead(3)
        LeadNote.objects.create(lead=self.a, body="apple")
        LeadNote.objects.create(lead=self.b, body="Zebra")
        WorkspaceContact.objects.create(
            workspace=self.ws, person=self.a.person, pana_lifecycle_stage="lead"
        )
        WorkspaceContact.objects.create(
            workspace=self.ws, person=self.b.person, pana_lifecycle_stage="customer"
        )

    def _ids(self, ordering):
        request = Request(APIRequestFactory().get("/", {"ordering": ordering}))
        qs = filter_workspace_leads_queryset(
            workspace_leads_queryset(self.ws.id), request, workspace_id=self.ws.id
        )
        return list(qs.values_list("id", flat=True))

    def test_every_column_sorts_both_ways_with_blanks_last(self):
        keys = [
            "tags", "city", "assigned_to", "captured_by", "notes",
            "pana_lifecycle_stage", "attr.utm_source", "cf.tier",
        ]
        for key in keys:
            with self.subTest(key=key):
                self.assertEqual(self._ids(key), [self.a.id, self.b.id, self.c.id])
                self.assertEqual(self._ids(f"-{key}"), [self.b.id, self.a.id, self.c.id])

    def test_account_sorts_by_account_name(self):
        from apps.outbound.models import Account

        Lead.objects.filter(pk=self.a.pk).update(
            account=Account.objects.create(workspace=self.ws, name="Apex", domain="apex.io")
        )
        Lead.objects.filter(pk=self.b.pk).update(
            account=Account.objects.create(workspace=self.ws, name="zenith", domain="zenith.io")
        )
        ids = [i for i in self._ids("account") if i != self.c.id]
        self.assertEqual(ids, [self.a.id, self.b.id])
        ids = [i for i in self._ids("-account") if i != self.c.id]
        self.assertEqual(ids, [self.b.id, self.a.id])

    def test_consent_sorts(self):
        self.assertEqual(self._ids("-consent_given")[0], self.b.id)
        self.assertNotEqual(self._ids("consent_given")[0], self.b.id)

    def test_text_sort_is_case_insensitive(self):
        Lead.objects.filter(pk=self.a.pk).update(company="beta")
        Lead.objects.filter(pk=self.b.pk).update(company="Alpha")
        self.assertEqual(self._ids("company")[:2], [self.b.id, self.a.id])

    def test_unknown_or_unsafe_keys_fall_back_to_default(self):
        default = self._ids("-captured_at")
        for bad in ["nope", "attr.password", "cf.bad name;--", "person__primary_email"]:
            with self.subTest(bad=bad):
                self.assertEqual(self._ids(bad), default)
