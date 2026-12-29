"""Segment page: the audience breakdown, reachability, who replies and the companies list."""

from rest_framework.test import APIClient

from apps.leads.models import Lead, Person
from apps.outbound.models import Account, CampaignLead
from apps.outbound.services.segment_insights import size_band, title_group
from apps.outbound.tests.test_reply_agent import ReplyAgentBase

Stage = CampaignLead.Stage


class SegmentInsightsTests(ReplyAgentBase):
    def setUp(self):
        super().setUp()
        CampaignLead.objects.filter(campaign=self.campaign).delete()
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        acme = Account.objects.create(workspace=self.workspace, name="Acme", domain="acme.com", country="India", employee_count=8)
        big = Account.objects.create(workspace=self.workspace, name="Bigco", domain="bigco.com", country="United States", employee_count=300)
        self.add(acme, "Founder & CEO", Stage.INTERESTED, "a@acme.com")
        self.add(acme, "Head of Marketing", Stage.ENROLLED, "b@acme.com")
        self.add(big, "VP Sales", Stage.BOUNCED, "c@bigco.com")
        # Found but not unlocked: a person without a company yet.
        CampaignLead.objects.create(campaign=self.campaign, apollo_person_id="p-x", preview={"title": "CTO"})

    def add(self, account, title, stage, email):
        n = CampaignLead.objects.filter(campaign=self.campaign).count()
        person = Person.objects.create(primary_email=email, full_name=f"P{n}")
        lead = Lead.objects.create(
            workspace=self.workspace, person=person, first_name=f"P{n}", email=email, job_title=title, account=account,
        )
        CampaignLead.objects.create(campaign=self.campaign, lead=lead, apollo_person_id=f"p-{n}", stage=stage)

    def base(self):
        return f"/api/v1/{self.workspace.id}/outbound/campaigns/{self.campaign.id}"

    def test_insights_counts_people_companies_and_reach(self):
        res = self.client.get(f"{self.base()}/insights/")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["people"], 4)
        self.assertEqual(data["companies"], 2)
        self.assertEqual(data["geography"][0], {"key": "India", "count": 2})
        self.assertEqual({r["key"] for r in data["company_size"]}, {"1–10", "201–1,000"})
        self.assertEqual(data["reach"], {"emailable": 2, "unusable": 1, "checking": 1})
        self.assertIn("offering", data["seller"])

    def test_who_replies_by_country_and_title(self):
        replies = self.client.get(f"{self.base()}/insights/").json()["replies"]
        india = next(r for r in replies["country"] if r["key"] == "India")
        self.assertEqual(india, {"key": "India", "contacted": 2, "replied": 1, "hot": 1})
        us = next(r for r in replies["country"] if r["key"] == "United States")
        self.assertEqual((us["contacted"], us["replied"]), (1, 0))
        founders = next(r for r in replies["title"] if r["key"] == "Founder")
        self.assertEqual(founders["hot"], 1)

    def test_companies_list_most_people_first(self):
        res = self.client.get(f"{self.base()}/companies/")
        self.assertEqual(res.status_code, 200)
        rows = res.json()["results"]
        self.assertEqual([r["name"] for r in rows], ["Acme", "Bigco"])
        self.assertEqual(rows[0]["people"], 2)
        self.assertEqual(rows[0]["company_size"], "1–10")
        self.assertEqual(self.client.get(f"{self.base()}/companies/?q=big").json()["count"], 1)

    def test_company_without_country_shows_its_peoples(self):
        Account.objects.filter(name="Acme").update(country="")
        Lead.objects.filter(account__name="Acme").update(country="India")
        rows = self.client.get(f"{self.base()}/companies/").json()["results"]
        self.assertEqual(rows[0]["country"], "India")

    def test_lead_rows_carry_company_details(self):
        rows = self.client.get(f"{self.base()}/leads/").json()["results"]
        acme = next(r for r in rows if r["email"] == "a@acme.com")
        self.assertEqual((acme["domain"], acme["country"], acme["company_size"]), ("acme.com", "India", "1–10"))

    def test_bands_and_title_groups(self):
        self.assertEqual(size_band(None), "Unknown")
        self.assertEqual(size_band(11), "11–50")
        self.assertEqual(size_band(9000), "5,000+")
        self.assertEqual(title_group("Co-Founder"), "Founder")
        self.assertEqual(title_group("Chief Executive Officer"), "CEO / President")
        self.assertEqual(title_group("Dentist"), "Other")
