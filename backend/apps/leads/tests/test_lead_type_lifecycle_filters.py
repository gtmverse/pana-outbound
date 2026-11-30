"""Filters panel conditions for Lead type and Lifecycle (flt=field|op|value)."""

from django.test import TestCase
from rest_framework.request import Request
from rest_framework.test import APIRequestFactory

from apps.leads.models import Lead, Person
from apps.leads.models.workspace_contact import WorkspaceContact
from apps.leads.services.lead_list_queryset import (
    filter_workspace_leads_queryset,
    workspace_leads_queryset,
)
from apps.workspaces.models import Workspace


class LeadTypeLifecycleConditionTests(TestCase):
    def setUp(self):
        self.ws = Workspace.objects.create(name="Flt WS")

        def lead(i, level=None, stage=None):
            person = Person.objects.create(primary_email=f"f{i}@x.com", full_name=f"F {i}")
            obj = Lead.objects.create(
                workspace=self.ws, person=person, email=f"f{i}@x.com",
                first_name=f"F{i}", display_name=f"F{i}", company=f"Co{i}",
                source="manual", event_interest_level=level,
            )
            if stage:
                WorkspaceContact.objects.create(
                    workspace=self.ws, person=person, pana_lifecycle_stage=stage
                )
            return obj

        self.hot_lead = lead(1, "hot", "lead")
        self.cold_customer = lead(2, "cold", "customer")
        self.unrated_no_contact = lead(3)  # no contact row → shown as "Contact"

    def _ids(self, *flt):
        request = Request(APIRequestFactory().get("/", {"flt": list(flt)}))
        qs = filter_workspace_leads_queryset(
            workspace_leads_queryset(self.ws.id), request, workspace_id=self.ws.id
        )
        return set(qs.values_list("id", flat=True))

    def test_lead_type(self):
        self.assertEqual(self._ids("event_interest_level|is|hot"), {self.hot_lead.id})
        # "is not Hot" includes Not rated leads.
        self.assertEqual(
            self._ids("event_interest_level|is_not|hot"),
            {self.cold_customer.id, self.unrated_no_contact.id},
        )
        self.assertEqual(
            self._ids("event_interest_level|empty|"), {self.unrated_no_contact.id}
        )

    def test_lifecycle(self):
        self.assertEqual(self._ids("pana_lifecycle_stage|is|lead"), {self.hot_lead.id})
        self.assertEqual(
            self._ids("pana_lifecycle_stage|is|contact"), {self.unrated_no_contact.id}
        )
        self.assertEqual(
            self._ids("pana_lifecycle_stage|is_not|customer"),
            {self.hot_lead.id, self.unrated_no_contact.id},
        )

    def test_lifecycle_query_param_still_works(self):
        request = Request(APIRequestFactory().get("/", {"pana_lifecycle_stage": "customer"}))
        qs = filter_workspace_leads_queryset(
            workspace_leads_queryset(self.ws.id), request, workspace_id=self.ws.id
        )
        self.assertEqual(set(qs.values_list("id", flat=True)), {self.cold_customer.id})
