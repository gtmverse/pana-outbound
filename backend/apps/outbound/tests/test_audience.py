"""Include / exclude rules: countries, other projects, uploaded lists, and the same rules from a prompt."""

from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APIClient

from apps.leads.models import Lead, Person
from apps.outbound.models import AutopilotCampaign, CampaignLead, ICP, ProspectList
from apps.outbound.services import audience, prospect_lists
from apps.outbound.tests.test_autopilot import AutopilotTestBase, full_person, search_row

Stage = CampaignLead.Stage


def lead(workspace, email, country=""):
    person = Person.objects.create(primary_email=email, full_name=email.split("@")[0])
    return Lead.objects.create(workspace=workspace, person=person, first_name=email.split("@")[0], email=email, country=country)


class CountryKeyTests(AutopilotTestBase):
    def test_aliases(self):
        self.assertEqual(audience.country_key("USA"), "united states")
        self.assertEqual(audience.country_key("U.K."), "united kingdom")
        self.assertIn("united kingdom", audience.countries_in("London, England"))


class ExcludeTests(AutopilotTestBase):
    def test_excluded_country_is_skipped_before_unlock(self):
        self.icp.exclusions = {**self.icp.exclusions, "countries": ["United Kingdom"]}
        self.icp.save()
        uk = {**search_row(1), "country": "United Kingdom"}
        unlocked = []

        def unlock(apollo_id, workspace_id=None):
            unlocked.append(apollo_id)
            return full_person(apollo_id)

        self.run_tick([uk, search_row(2)], unlock=unlock)
        self.assertEqual(unlocked, ["ap2"])
        skipped = CampaignLead.objects.get(campaign=self.campaign, apollo_person_id="ap1")
        self.assertEqual(skipped.stage, Stage.SKIPPED)
        self.assertIn("United Kingdom", skipped.error)

    def test_company_country_counts_too(self):
        self.icp.exclusions = {"countries": ["US"]}
        self.icp.save()
        row = {**search_row(1), "organization": {**search_row(1)["organization"], "country": "United States"}}
        self.assertTrue(audience.blocked_person(self.campaign, row))

    def test_excluded_project_people_are_left_out(self):
        other = AutopilotCampaign.objects.create(
            workspace=self.workspace, name="Dev", icp=ICP.objects.create(workspace=self.workspace, name="Dev"),
            source_website="https://development.io",
        )
        found = lead(self.workspace, "x@acme1.io")
        found.apollo_person_id = "ap1"
        found.save()
        CampaignLead.objects.create(campaign=other, lead=found, apollo_person_id="ap1", stage=Stage.ENROLLED)
        self.icp.exclusions = {"projects": ["development.io"]}
        self.icp.save()
        self.assertIn("development.io", audience.blocked_person(self.campaign, search_row(1)))
        self.assertEqual(audience.blocked_person(self.campaign, search_row(2)), "")


class IncludeTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        self.other = AutopilotCampaign.objects.create(
            workspace=self.workspace, name="Marketing", icp=ICP.objects.create(workspace=self.workspace, name="Mkt"),
            source_website="https://marketing.io",
        )
        self.us = lead(self.workspace, "us@acme.io", "United States")
        self.uk = lead(self.workspace, "uk@acme.io", "United Kingdom")
        self.gone = lead(self.workspace, "gone@acme.io")
        for i, (ld, stage) in enumerate([(self.us, Stage.ENROLLED), (self.uk, Stage.ENROLLED), (self.gone, Stage.UNSUBSCRIBED)]):
            CampaignLead.objects.create(campaign=self.other, lead=ld, apollo_person_id=f"m{i}", stage=stage)

    def test_included_project_people_are_emailed_first_without_unlocking(self):
        self.icp.includes = {"projects": ["marketing.io"]}
        self.icp.exclusions = {"countries": ["UK"]}
        self.icp.save()
        unlock = patch_unlock = []
        self.run_tick([], unlock=lambda apollo_id, workspace_id=None: patch_unlock.append(apollo_id))
        rows = {cl.lead_id: cl for cl in CampaignLead.objects.filter(campaign=self.campaign)}
        self.assertEqual(unlock, [])
        self.assertIn(rows[self.us.id].stage, (Stage.DRAFTED, Stage.ENROLLED))
        self.assertEqual(rows[self.uk.id].stage, Stage.SKIPPED)
        self.assertNotIn(self.gone.id, rows)  # unsubscribed there: never again

    def test_queue_is_not_duplicated(self):
        self.icp.includes = {"projects": ["marketing.io"]}
        self.icp.save()
        self.assertEqual(audience.queue_includes(self.campaign), 2)
        self.assertEqual(audience.queue_includes(self.campaign), 0)
        self.assertTrue(audience.has_queue(self.campaign))


class ProspectListTests(AutopilotTestBase):
    CSV = (
        "First Name,Last Name,Email,Company,LinkedIn URL\n"
        "Ana,Lee,ana@acme.io,Acme,\n"
        "Bo,Ray,,Beta,https://www.linkedin.com/in/bo-ray/\n"
        "No,One,,,\n"
        "Ana,Lee,ana@acme.io,Acme,\n"
    )

    def test_upload_stores_list_named_after_file(self):
        plist = prospect_lists.upload(self.workspace.id, name="Q3 leads", data=self.CSV.encode(), user=self.user)
        self.assertEqual(plist.name, "Q3 leads")
        self.assertEqual(plist.row_count, 2)
        ana = Lead.objects.get(workspace=self.workspace, email="ana@acme.io")
        self.assertEqual(ana.source, "csv")
        self.assertEqual(ana.tags[0]["title"], "List: Q3 leads")
        self.assertEqual(plist.entries.filter(lead=None).get().linkedin_url, "https://www.linkedin.com/in/bo-ray/")
        again = prospect_lists.upload(self.workspace.id, name="Q3 leads", data=self.CSV.encode())
        self.assertEqual(again.name, "Q3 leads (2)")
        self.assertEqual(Lead.objects.filter(workspace=self.workspace, email="ana@acme.io").count(), 1)

    def test_upload_without_usable_rows_fails(self):
        with self.assertRaises(prospect_lists.ListError):
            prospect_lists.upload(self.workspace.id, name="x", data=b"name\nBob\n")

    def test_included_list_queues_people_and_linkedin_profiles(self):
        plist = prospect_lists.upload(self.workspace.id, name="Q3", data=self.CSV.encode())
        self.icp.includes = {"lists": [str(plist.id)]}
        self.icp.save()
        self.assertEqual(audience.queue_includes(self.campaign), 2)
        keys = set(CampaignLead.objects.filter(campaign=self.campaign).values_list("apollo_person_id", flat=True))
        self.assertIn("li:bo-ray", keys)

    def test_excluded_list_blocks_its_people(self):
        plist = prospect_lists.upload(self.workspace.id, name="Customers", data=self.CSV.encode())
        self.icp.exclusions = {"lists": [str(plist.id)]}
        self.icp.save()
        self.assertIn("Customers", audience.blocked_person(self.campaign, {"id": "z", "email": "ana@acme.io"}))
        self.assertIn("Customers", audience.blocked_person(self.campaign, {"id": "z", "linkedin_url": "https://linkedin.com/in/bo-ray"}))

    def test_api_upload_list_and_delete(self):
        client = APIClient()
        client.force_authenticate(self.user)
        base = f"/api/v1/{self.workspace.id}/outbound/prospect-lists/"
        res = client.post(base, {"file": SimpleUploadedFile("Summit 2026.csv", self.CSV.encode(), "text/csv")}, format="multipart")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json()["name"], "Summit 2026")
        self.assertEqual(res.json()["people"], 1)
        self.assertEqual(len(client.get(base).json()), 1)
        opts = client.get(f"/api/v1/{self.workspace.id}/outbound/audience-options/").json()
        self.assertEqual(opts["lists"][0]["name"], "Summit 2026")
        self.assertEqual(client.delete(f"{base}{res.json()['id']}/").status_code, 204)

    def test_icp_api_keeps_rules_and_drops_other_workspaces_lists(self):
        plist = prospect_lists.upload(self.workspace.id, name="Mine", data=self.CSV.encode())
        client = APIClient()
        client.force_authenticate(self.user)
        res = client.patch(
            f"/api/v1/{self.workspace.id}/outbound/icps/{self.icp.id}/",
            {"exclusions": {"domains": ["seller.com"], "countries": ["UK"], "lists": ["00000000-0000-0000-0000-000000000000"]},
             "includes": {"lists": [str(plist.id)], "projects": ["https://www.Marketing.io/about"]}},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.content)
        self.icp.refresh_from_db()
        self.assertEqual(self.icp.exclusions["countries"], ["UK"])
        self.assertEqual(self.icp.exclusions["lists"], [])
        self.assertEqual(self.icp.exclusions["domains"], ["seller.com"])
        self.assertEqual(self.icp.includes, {"projects": ["marketing.io"], "lists": [str(plist.id)]})


@override_settings(OUTBOUND_SANDBOX=True)
class PromptRuleTests(AutopilotTestBase):
    def setUp(self):
        super().setUp()
        for site in ("development.io", "marketing.io"):
            AutopilotCampaign.objects.create(
                workspace=self.workspace, name=site, icp=ICP.objects.create(workspace=self.workspace, name=site),
                source_website=f"https://{site}",
            )

    def test_previous_project_and_countries(self):
        with patch("apps.outbound.services.sandbox.ai_enabled", return_value=True):
            rules = audience.from_prompt(
                "run a campaign for www.abc.com and include the list from previous project and exclude the US and UK",
                self.workspace.id, current_site="www.abc.com",
            )
        self.assertEqual(rules["includes"]["projects"], ["marketing.io"])  # the most recent one
        self.assertEqual(sorted(rules["exclusions"]["countries"]), ["United Kingdom", "United States"])

    def test_named_project_excluded_and_country_targeted(self):
        with patch("apps.outbound.services.sandbox.ai_enabled", return_value=True):
            rules = audience.from_prompt("target people in Canada but exclude development.io", self.workspace.id)
        self.assertEqual(rules["countries"], ["Canada"])
        self.assertEqual(rules["exclusions"]["projects"], ["development.io"])

    def test_no_rules_no_model_call(self):
        with patch("apps.outbound.services.ai.audience_rules") as call:
            self.assertEqual(audience.from_prompt("Head of Sales at SaaS", self.workspace.id), {})
        call.assert_not_called()

    def test_apply_sets_search_countries(self):
        audience.apply(self.icp, {"countries": ["United States"], "exclusions": {"countries": ["United Kingdom"]}})
        self.icp.refresh_from_db()
        self.assertEqual(self.icp.filters["person_locations"], ["United States"])
        self.assertEqual(self.icp.exclusions["countries"], ["United Kingdom"])
        self.assertEqual(self.icp.exclusions["domains"], ["seller.com"])
