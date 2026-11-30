from datetime import date
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.pre_event_signals.models import ProspectSuggestion
from apps.pre_event_signals.services.accuracy_service import lead_has_attendance_evidence
from apps.pre_event_signals.services.prospect_suggestions import (
    SuggestionError,
    build_search_plan,
    convert_suggestion_to_lead,
    dismiss_suggestion,
    refresh_nearby_suggestions,
    unlock_suggestion,
)
from apps.workspaces.models import Workspace, WorkspaceICPProfile, WorkspaceMembership

User = get_user_model()

SEARCH = "apps.integrations.services.apollo_service.ApolloService.search_people"
MATCH = "apps.integrations.services.apollo_service.ApolloService.match_person_params"
ORG = "apps.integrations.services.apollo_service.ApolloService.enrich_organization"


def _person(i, **extra):
    return {
        "id": f"apollo-{i}",
        "first_name": f"Person{i}",
        "last_name_obfuscated": "Sm***h",
        "title": "VP Operations",
        "has_email": True,
        "has_direct_phone": "Yes",
        "organization": {"name": f"Company {i}"},
        **extra,
    }


def _results(n, start=0):
    return {"people": [_person(i) for i in range(start, start + n)], "total_entries": n}, 200


MATCHED_PERSON = {
    "id": "apollo-0",
    "name": "Person0 Smith",
    "first_name": "Person0",
    "last_name": "Smith",
    "title": "VP Operations",
    "email": "person0@company0.com",
    "linkedin_url": "https://www.linkedin.com/in/person0smith",
    "city": "Chennai",
    "country": "India",
    "organization": {
        "name": "Company 0",
        "primary_domain": "company0.com",
        "industry": "computer & network security",
        "estimated_num_employees": 400,
        "annual_revenue": 20000000,
    },
}


class ProspectSuggestionTestBase(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="prospects@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Prospects WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role="admin", is_active=True
        )
        self.profile = WorkspaceICPProfile.objects.create(
            workspace=self.workspace,
            is_default=True,
            name="Default ICP",
            industries=["Cybersecurity"],
            job_titles=["VP Operations", "CISO"],
            seniority=["VP", "C-level"],
            employees_min=200,
            employees_max=1000,
            revenue_min_musd=10,
            technologies=["Google Analytics"],
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name="Security Summit",
            start_date=date(2026, 12, 1),
            city="Chennai",
            state="Tamil Nadu",
            country="India",
        )


class SearchPlanTests(ProspectSuggestionTestBase):
    def test_maps_icp_profile_and_event_location(self):
        plan = build_search_plan(self.event, self.workspace)
        f = plan.filters
        self.assertEqual(f["person_titles"], ["VP Operations", "CISO"])
        self.assertTrue(f["include_similar_titles"])
        self.assertEqual(f["person_seniorities"], ["vp", "c_suite"])
        self.assertEqual(f["organization_industries"], ["computer & network security"])
        self.assertEqual(f["organization_num_employees_ranges"], ["200,1000"])
        self.assertEqual(f["revenue_range"], {"min": 10_000_000})
        self.assertEqual(f["currently_using_any_of_technology_uids"], ["google_analytics"])
        self.assertEqual(plan.city_location, "chennai, tamil nadu, india")
        self.assertEqual(plan.country_location, "india")

    def test_needs_titles_or_seniority(self):
        self.profile.job_titles = []
        self.profile.seniority = []
        self.profile.save()
        with self.assertRaises(SuggestionError) as ctx:
            build_search_plan(self.event, self.workspace)
        self.assertEqual(ctx.exception.code, "icp_missing")

    def test_needs_event_location(self):
        self.event.city = ""
        self.event.country = ""
        self.event.save()
        with self.assertRaises(SuggestionError) as ctx:
            build_search_plan(self.event, self.workspace)
        self.assertEqual(ctx.exception.code, "location_missing")

    def test_event_profile_overrides_default(self):
        other = WorkspaceICPProfile.objects.create(
            workspace=self.workspace, name="Finance", job_titles=["CFO"]
        )
        self.event.icp_profile = other
        self.event.save()
        plan = build_search_plan(self.event, self.workspace)
        self.assertEqual(plan.filters["person_titles"], ["CFO"])
        self.assertNotIn("organization_industries", plan.filters)


class RefreshTests(ProspectSuggestionTestBase):
    @patch(SEARCH)
    def test_city_results_are_stored(self, search):
        search.return_value = _results(12)
        result = refresh_nearby_suggestions(self.event, self.workspace, self.user)
        self.assertEqual(result["created"], 12)
        self.assertEqual(result["search_scope"], "city")
        self.assertEqual(search.call_count, 1)
        filters = search.call_args.args[0]
        self.assertEqual(filters["person_locations"], ["chennai, tamil nadu, india"])
        s = ProspectSuggestion.objects.get(event=self.event, apollo_person_id="apollo-0")
        self.assertEqual(s.display_name, "Person0 Sm***h")
        self.assertEqual(s.company, "Company 0")
        self.assertEqual(s.status, ProspectSuggestion.Status.SUGGESTED)
        self.assertEqual(s.email, "")

    @patch(SEARCH)
    def test_widens_to_country_when_city_is_thin(self, search):
        search.side_effect = [_results(3), _results(20, start=100)]
        result = refresh_nearby_suggestions(self.event, self.workspace)
        self.assertEqual(result["search_scope"], "country")
        self.assertEqual(result["created"], 20)
        self.assertEqual(search.call_args.args[0]["person_locations"], ["india"])

    @patch(SEARCH)
    def test_relaxes_narrow_filters_when_nothing_found(self, search):
        empty = ({"people": [], "total_entries": 0}, 200)
        search.side_effect = [empty, empty, _results(15)]
        result = refresh_nearby_suggestions(self.event, self.workspace)
        self.assertEqual(
            result["relaxed_filters"],
            ["currently_using_any_of_technology_uids", "organization_industries"],
        )
        self.assertNotIn("organization_industries", search.call_args.args[0])
        self.assertIn("person_titles", search.call_args.args[0])
        self.assertEqual(result["created"], 15)

    @patch(SEARCH)
    def test_rerun_keeps_dismissed_and_does_not_duplicate(self, search):
        search.return_value = _results(12)
        refresh_nearby_suggestions(self.event, self.workspace)
        dismissed = ProspectSuggestion.objects.get(apollo_person_id="apollo-1")
        dismiss_suggestion(dismissed)
        result = refresh_nearby_suggestions(self.event, self.workspace)
        self.assertEqual(result["created"], 0)
        self.assertEqual(ProspectSuggestion.objects.filter(event=self.event).count(), 12)
        dismissed.refresh_from_db()
        self.assertEqual(dismissed.status, ProspectSuggestion.Status.DISMISSED)

    @patch(SEARCH, return_value=(None, 401))
    def test_apollo_not_configured(self, _search):
        with self.assertRaises(SuggestionError) as ctx:
            refresh_nearby_suggestions(self.event, self.workspace)
        self.assertEqual(ctx.exception.code, "apollo_unavailable")


@patch(ORG, return_value=(None, 404))
class UnlockAndConvertTests(ProspectSuggestionTestBase):
    def setUp(self):
        super().setUp()
        self.suggestion = ProspectSuggestion.objects.create(
            event=self.event,
            workspace=self.workspace,
            apollo_person_id="apollo-0",
            first_name="Person0",
            last_name_hint="Sm***h",
            title="VP Operations",
            company="Company 0",
        )

    @patch(MATCH, return_value=(MATCHED_PERSON, 200))
    def test_unlock_matches_by_apollo_id_and_scores(self, match, _org):
        unlock_suggestion(self.suggestion, self.event, self.workspace)
        self.assertEqual(match.call_args.kwargs["id"], "apollo-0")
        self.suggestion.refresh_from_db()
        self.assertEqual(self.suggestion.status, ProspectSuggestion.Status.UNLOCKED)
        self.assertEqual(self.suggestion.full_name, "Person0 Smith")
        self.assertEqual(self.suggestion.email, "person0@company0.com")
        self.assertEqual(self.suggestion.city, "Chennai")
        self.assertIsNotNone(self.suggestion.icp_score)
        self.assertGreater(self.suggestion.icp_score, 0)

    @patch(MATCH, return_value=(None, 404))
    def test_unlock_failure_keeps_suggestion(self, _match, _org):
        with self.assertRaises(SuggestionError):
            unlock_suggestion(self.suggestion, self.event, self.workspace)
        self.suggestion.refresh_from_db()
        self.assertEqual(self.suggestion.status, ProspectSuggestion.Status.SUGGESTED)
        self.assertEqual(self.suggestion.enrichment_data["status"], "failed")

    @patch(MATCH, return_value=(MATCHED_PERSON, 200))
    def test_unlock_links_existing_event_lead(self, _match, _org):
        existing = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=Person.objects.create(full_name="Person0 Smith"),
            first_name="Person0",
            last_name="Smith",
            email="person0@company0.com",
            source="ocr",
        )
        unlock_suggestion(self.suggestion, self.event, self.workspace)
        self.suggestion.refresh_from_db()
        self.assertEqual(self.suggestion.status, ProspectSuggestion.Status.LEAD)
        self.assertEqual(self.suggestion.lead_id, existing.id)

    def test_convert_requires_unlock(self, _org):
        with self.assertRaises(SuggestionError):
            convert_suggestion_to_lead(self.suggestion, self.event, self.workspace, self.user)

    @patch(MATCH, return_value=(MATCHED_PERSON, 200))
    def test_convert_creates_lead_that_is_not_attendance(self, _match, _org):
        unlock_suggestion(self.suggestion, self.event, self.workspace)
        lead, created = convert_suggestion_to_lead(
            self.suggestion, self.event, self.workspace, self.user
        )
        self.assertTrue(created)
        self.assertEqual(lead.email, "person0@company0.com")
        self.assertEqual(lead.linkedin_url, "https://www.linkedin.com/in/person0smith")
        self.assertEqual(lead.raw_payload["prospect_suggestion_id"], str(self.suggestion.id))
        self.assertFalse(lead_has_attendance_evidence(lead))

        again, created_again = convert_suggestion_to_lead(
            self.suggestion, self.event, self.workspace, self.user
        )
        self.assertFalse(created_again)
        self.assertEqual(again.id, lead.id)
        self.assertEqual(Lead.objects.filter(event=self.event).count(), 1)

    def test_lead_cannot_be_dismissed(self, _org):
        self.suggestion.status = ProspectSuggestion.Status.LEAD
        self.suggestion.save()
        with self.assertRaises(SuggestionError):
            dismiss_suggestion(self.suggestion)


@override_settings(PLAN_ENFORCEMENT_MODE="off")
class ProspectSuggestionApiTests(ProspectSuggestionTestBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.base = f"/api/v1/{self.workspace.id}/events/{self.event.id}/prospect-suggestions/"

    @patch(SEARCH)
    def test_refresh_then_list(self, search):
        search.return_value = _results(12)
        res = self.client.post(f"{self.base}refresh/", {"max_results": 25}, format="json")
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data["created"], 12)
        self.assertEqual(search.call_args.kwargs["per_page"], 25)

        listing = self.client.get(self.base)
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.data), 12)
        self.assertNotIn("raw", listing.data[0])

    def test_refresh_reports_missing_location(self):
        self.event.city = ""
        self.event.country = ""
        self.event.save()
        res = self.client.post(f"{self.base}refresh/", {}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["code"], "location_missing")

    def test_other_workspace_cannot_see_suggestions(self):
        other_user = User.objects.create_user(email="other@test.com", password="secret123")
        other_ws = Workspace.objects.create(name="Other")
        WorkspaceMembership.objects.create(
            workspace=other_ws, user=other_user, role="admin", is_active=True
        )
        self.client.force_authenticate(user=other_user)
        res = self.client.get(self.base)
        self.assertIn(res.status_code, (403, 404))


@patch(ORG, return_value=(None, 404))
class SuggestionScoringAndSourceTests(ProspectSuggestionTestBase):
    @patch(SEARCH)
    def test_search_results_get_an_estimated_fit(self, search, _org):
        self.profile.operating_markets = ["India"]
        self.profile.save()
        people = [_person(0), _person(1, title="Marketing Intern")]
        search.return_value = ({"people": people, "total_entries": 2}, 200)
        refresh_nearby_suggestions(self.event, self.workspace, self.user)
        vp = ProspectSuggestion.objects.get(apollo_person_id="apollo-0")
        intern = ProspectSuggestion.objects.get(apollo_person_id="apollo-1")
        self.assertEqual(vp.icp_score_breakdown["score_basis"], "estimate")
        self.assertIsNotNone(vp.icp_score)
        self.assertGreater(vp.icp_score, intern.icp_score)
        # The search was limited to the event city, so location counts as known.
        self.assertIn("geography", vp.icp_score_breakdown["coverage"]["known"])

    @patch(MATCH, return_value=(MATCHED_PERSON, 200))
    def test_unlocked_suggestion_uses_full_score(self, _match, _org):
        suggestion = ProspectSuggestion.objects.create(
            event=self.event,
            workspace=self.workspace,
            apollo_person_id="apollo-0",
            first_name="Person0",
            title="VP Operations",
            company="Company 0",
        )
        unlock_suggestion(suggestion, self.event, self.workspace)
        suggestion.refresh_from_db()
        self.assertEqual(suggestion.icp_score_breakdown["score_basis"], "full")

    @patch("apps.emails.signals.on_lead_created")
    @patch(MATCH, return_value=(MATCHED_PERSON, 200))
    def test_saved_lead_has_nearby_source_and_no_customer_email(self, _match, emailed, _org):
        suggestion = ProspectSuggestion.objects.create(
            event=self.event,
            workspace=self.workspace,
            apollo_person_id="apollo-0",
            first_name="Person0",
            title="VP Operations",
            company="Company 0",
        )
        unlock_suggestion(suggestion, self.event, self.workspace)
        lead, _created = convert_suggestion_to_lead(
            suggestion, self.event, self.workspace, self.user
        )
        self.assertEqual(lead.source, "nearby_icp")
        self.assertFalse(lead_has_attendance_evidence(lead))
        emailed.assert_not_called()

    def test_rescore_after_icp_change(self, _org):
        from apps.pre_event_signals.services.prospect_suggestions import (
            rescore_event_suggestions,
        )

        suggestion = ProspectSuggestion.objects.create(
            event=self.event,
            workspace=self.workspace,
            apollo_person_id="apollo-9",
            first_name="Fin",
            title="Head of Finance",
            company="Company 9",
        )
        rescore_event_suggestions(self.event)
        suggestion.refresh_from_db()
        before = suggestion.icp_score
        self.profile.job_titles = ["Head of Finance"]
        self.profile.save()
        rescore_event_suggestions(self.event)
        suggestion.refresh_from_db()
        self.assertGreater(suggestion.icp_score, before)
