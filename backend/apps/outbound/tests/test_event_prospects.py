"""Event prospecting and event campaigns.

hashtags -> LinkedIn posts (Apify) -> who-to-meet groups (AI) -> either
Apollo match -> prospects, or an event campaign the engine works through.
OpenAI, Apify and Apollo are mocked."""

from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.billing.models import WorkspaceCreditBalance
from apps.email_campaigns.models import MailboxConnection
from apps.leads.models import Lead
from apps.outbound.models import AutopilotCampaign, CampaignLead, EventProspectJob, ICP
from apps.outbound.services import ai, apify, autopilot, event_campaign, event_prospects
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()
APOLLO_MATCH = "apps.outbound.services.event_prospects.ApolloService.match_person_params"


def raw_post(handle, name, *, reactions=0, company=False, headline=None):
    """An apimaestro LinkedIn post-search item."""
    prefix = "company" if company else "in"
    return {
        "author": {
            "name": name,
            "headline": headline or f"VP Marketing at {name.split()[-1]} Corp",
            "profile_url": f"https://www.linkedin.com/{prefix}/{handle}?miniProfileUrn=x",
        },
        "post_url": f"https://www.linkedin.com/posts/{handle}-1",
        "text": f"Going to the event! #{handle}",
        "posted_at": {"timestamp": 1766000000000},
        "stats": {"total_reactions": reactions, "comments": 1, "shares": 0},
    }


def apollo_person(handle, name):
    first, last = name.split(" ", 1)
    return {
        "id": f"apollo-{handle}",
        "first_name": first,
        "last_name": last,
        "name": name,
        "title": "VP Sales",
        "email": f"{handle}@acme.com",
        "email_status": "verified",
        "linkedin_url": f"http://www.linkedin.com/in/{handle}",
        "organization": {"id": "org-1", "name": "Acme", "primary_domain": "acme.com"},
    }


def apollo_side_effect(matches):
    def match(**params):
        handle = params["linkedin_url"].rstrip("/").split("/")[-1]
        return matches.get(handle), 200

    return match


def two_groups(event, profile, people):
    """AI grouping stand-in: first person in group 1, the rest in group 2."""
    ids = [p["id"] for p in people]
    return [
        ai.EventGroup(name="Marketing leads", description="d1", who="VP Marketing", goal="Demo at booth", member_ids=ids[:1]),
        ai.EventGroup(name="Everyone else", description="d2", who="Founder", goal="Coffee", member_ids=ids[1:]),
    ]


class NormalizeTests(TestCase):
    def test_person_post_is_flattened(self):
        post = apify.normalize_linkedin_post(raw_post("jane-doe", "Jane Doe", reactions=10))
        self.assertEqual(post["name"], "Jane Doe")
        self.assertEqual(post["profile_url"], "https://www.linkedin.com/in/jane-doe")
        self.assertEqual(post["handle"], "jane-doe")
        self.assertEqual(post["engagement"], 11)
        self.assertTrue(post["posted_at"].startswith("2025-12-17"))

    def test_company_and_summary_rows_are_dropped(self):
        self.assertIsNone(apify.normalize_linkedin_post(raw_post("acme", "Acme Inc", company=True)))
        self.assertIsNone(apify.normalize_linkedin_post({"type": "summary"}))
        self.assertIsNone(apify.normalize_linkedin_post({"text": "no author"}))

    def test_clean_hashtags(self):
        self.assertEqual(ai.clean_hashtag("#Saa Str 2026!"), "SaaStr2026")
        self.assertEqual(event_prospects.clean_hashtags(["#A", "a", "", "b_c"]), ["A", "b_c"])

    def test_company_from_headline(self):
        self.assertEqual(event_prospects.company_from_headline("VP Marketing at Acme | Speaker"), "Acme")
        self.assertEqual(event_prospects.company_from_headline("Founder @ Foo Labs - building"), "Foo Labs")
        self.assertEqual(event_prospects.company_from_headline("Marketing leader"), "")

    def test_collect_people_dedupes_ranks_and_numbers(self):
        posts = {
            "TagOne": [apify.normalize_linkedin_post(raw_post("jane", "Jane Doe", reactions=5))],
            "TagTwo": [
                apify.normalize_linkedin_post(raw_post("jane", "Jane Doe", reactions=50)),
                apify.normalize_linkedin_post(raw_post("bob", "Bob Ray", reactions=20)),
            ],
        }
        people = event_prospects.collect_people(posts, limit=10)
        self.assertEqual([(p["id"], p["handle"]) for p in people], [(0, "jane"), (1, "bob")])
        self.assertEqual(people[0]["hashtag"], "TagTwo")
        self.assertEqual(people[0]["company_guess"], "Doe Corp")
        self.assertEqual(len(event_prospects.collect_people(posts, limit=1)), 1)


@override_settings(PRODUCT_CREDITS_PRIMARY=True, APIFY_API_TOKEN="test-token", CELERY_TASK_ALWAYS_EAGER=False)
class EventBase(TestCase):
    def setUp(self):
        # Never read real company websites (or call the AI) from tests.
        research = patch("apps.outbound.services.company_research.research_for", return_value={})
        research.start()
        self.addCleanup(research.stop)
        self.user = User.objects.create_user(email="owner@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="WS", slug="ws-events")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, role="admin", is_active=True)
        self.set_balance("500")

    def set_balance(self, value):
        WorkspaceCreditBalance.objects.update_or_create(workspace=self.workspace, defaults={"balance": Decimal(value)})

    def balance(self):
        return WorkspaceCreditBalance.objects.get(workspace=self.workspace).balance

    def make_job(self, name="SaaStr Annual 2026"):
        return EventProspectJob.objects.create(
            workspace=self.workspace,
            event_name=name,
            event_role="exhibiting",
            booth="B12",
            hashtags=["SaaStr2026"],
            steps=event_prospects.initial_steps(),
            created_by=self.user,
        )

    def search(self, job, posts, grouper=two_groups):
        with patch.object(apify, "run_actor", return_value=posts), patch.object(ai, "group_event_people", side_effect=grouper):
            return event_prospects.run_search(str(job.id))

    def add(self, job, group_ids, matches):
        event_prospects.add_prospects(job, group_ids)
        with patch(APOLLO_MATCH, side_effect=apollo_side_effect(matches)) as apollo:
            job = event_prospects.run_add_prospects(str(job.id))
        return job, apollo


class EventSearchTests(EventBase):
    def test_search_groups_people_without_paying_per_person(self):
        job = self.search(
            self.make_job(),
            [raw_post("jane", "Jane Doe", reactions=9), raw_post("bob", "Bob Ray"), raw_post("acme", "Acme", company=True)],
        )
        self.assertEqual(job.status, "ready")
        self.assertEqual(job.people_found, 2)
        self.assertEqual([(g["id"], g["name"], g["people"]) for g in job.groups], [("g1", "Marketing leads", 1), ("g2", "Everyone else", 1)])
        self.assertEqual({p["handle"]: p["group"] for p in job.people}, {"jane": "g1", "bob": "g2"})
        self.assertEqual([s["status"] for s in job.steps[:2]], ["done", "done"])
        self.assertFalse(Lead.objects.exists())
        self.assertEqual(self.balance(), Decimal("500") - ai_command_cost())

    def test_grouping_failure_falls_back_to_one_group(self):
        def broken(*args):
            raise ai.AIError("AI is not configured.")

        job = self.search(self.make_job(), [raw_post("jane", "Jane Doe"), raw_post("bob", "Bob Ray")], grouper=broken)
        self.assertEqual(job.status, "ready")
        self.assertEqual([(g["id"], g["people"]) for g in job.groups], [("all", 2)])
        self.assertEqual(self.balance(), Decimal("500"))  # released

    def test_apify_failure_fails_the_job(self):
        job = self.make_job()
        with patch.object(apify, "run_actor", side_effect=apify.ApifyError("Apify refused the LinkedIn search (HTTP 401).")):
            job = event_prospects.run_search(str(job.id))
        self.assertEqual(job.status, "failed")
        self.assertIn("HTTP 401", job.error)
        self.assertEqual(job.steps[0]["status"], "failed")


def ai_command_cost():
    from apps.outbound.services import credits

    return credits.action_cost(credits.ACTION_AGENT_COMMAND)


class EventAddProspectsTests(EventBase):
    def test_only_picked_groups_become_tagged_prospects(self):
        job = self.search(self.make_job(), [raw_post("jane", "Jane Doe", reactions=9), raw_post("bob", "Bob Ray")])
        job, apollo = self.add(job, ["g1"], {"jane": apollo_person("jane", "Jane Doe")})
        self.assertEqual(job.status, "done")
        self.assertEqual(apollo.call_count, 1)
        self.assertEqual(job.prospects_added, 1)
        self.assertEqual({p["handle"]: p["status"] for p in job.people}, {"jane": "added", "bob": "pending"})

        lead = Lead.objects.get(workspace=self.workspace)
        self.assertEqual(lead.source, "event_linkedin")
        self.assertEqual(lead.email, "jane@acme.com")
        self.assertEqual([t["title"] for t in lead.tags], ["Event: SaaStr Annual 2026"])
        self.assertEqual(lead.raw_payload["event_linkedin"]["hashtag"], "SaaStr2026")

    def test_not_found_is_free_and_existing_prospect_is_tagged_not_paid_again(self):
        job = self.search(self.make_job(), [raw_post("jane", "Jane Doe"), raw_post("bob", "Bob Ray")])
        job, _ = self.add(job, ["g1", "g2"], {"jane": apollo_person("jane", "Jane Doe"), "bob": None})
        self.assertEqual({p["handle"]: p["status"] for p in job.people}, {"jane": "added", "bob": "not_found"})
        after_first = self.balance()

        other = self.search(self.make_job("Other Event"), [raw_post("jane", "Jane Doe")])
        other, apollo = self.add(other, [other.groups[0]["id"]], {})
        apollo.assert_not_called()
        self.assertEqual(other.people[0]["status"], "existing")
        self.assertEqual(Lead.objects.filter(workspace=self.workspace).count(), 1)
        lead = Lead.objects.get(workspace=self.workspace)
        self.assertEqual(sorted(t["title"] for t in lead.tags), ["Event: Other Event", "Event: SaaStr Annual 2026"])
        self.assertEqual(self.balance(), after_first - ai_command_cost())

    def test_out_of_credits_marks_people_instead_of_failing(self):
        job = self.search(self.make_job(), [raw_post("jane", "Jane Doe")])
        self.set_balance("0")
        job, apollo = self.add(job, ["g1"], {"jane": apollo_person("jane", "Jane Doe")})
        apollo.assert_not_called()
        self.assertEqual(job.status, "done")
        self.assertEqual(job.people[0]["status"], "no_credits")


def prospect_emails(**kwargs):
    return ai.ProspectEmailsDraft(
        opener="Saw your post about SaaStr.",
        emails=[ai.ProspectEmailDraft(subject=f"s{i}", body=f"b{i}") for i in range(len(kwargs["brief"]) - len(kwargs["sent"]))],
    )


class EventCampaignTests(EventBase):
    STEPS = [
        {"delay_days": 0, "subject": "meet at saastr?", "body": "{personalized_line}\n\nBooth B12?\n\n{sender_name}"},
        {"delay_days": 3, "subject": "re: saastr", "body": "Still around?\n\n{sender_name}"},
    ]

    def setUp(self):
        super().setUp()
        # Running out of event people sends an "exhausted" notification; keep it out of these tests.
        notify = patch("apps.outbound.services.autopilot._notify")
        notify.start()
        self.addCleanup(notify.stop)
        self.mailbox = MailboxConnection.objects.create(
            workspace=self.workspace, provider="gmail", email_address="me@seller.com", status="connected", daily_send_limit=30,
        )

    def make_campaign(self, job, group_ids):
        return event_campaign.create_campaign(
            job, group_ids=group_ids, steps=self.STEPS, mailbox_ids=[self.mailbox.id], mode="review_first", user=self.user,
        )

    def test_campaign_queues_the_picked_people(self):
        job = self.search(self.make_job(), [raw_post("jane", "Jane Doe"), raw_post("bob", "Bob Ray")])
        campaign = self.make_campaign(job, ["g1"])
        self.assertEqual(campaign.event_job_id, job.id)
        self.assertEqual(campaign.icp.source, ICP.Source.EVENT)
        self.assertEqual(campaign.email_sequence.steps.count(), 2)
        leads = list(campaign.campaign_leads.all())
        self.assertEqual([(cl.apollo_person_id, cl.stage) for cl in leads], [("li:jane", "sourced")])
        self.assertEqual(leads[0].preview["linkedin_url"], "https://www.linkedin.com/in/jane")
        self.assertEqual(leads[0].preview["event_group"], "Marketing leads")

    def test_engine_matches_by_linkedin_and_drafts(self):
        job = self.search(self.make_job(), [raw_post("jane", "Jane Doe"), raw_post("bob", "Bob Ray")])
        campaign = self.make_campaign(job, ["g1", "g2"])
        campaign.status = AutopilotCampaign.Status.ACTIVE
        campaign.save(update_fields=["status"])
        with patch(APOLLO_MATCH, side_effect=apollo_side_effect({"jane": apollo_person("jane", "Jane Doe"), "bob": None})), patch.object(
            ai, "write_prospect_emails", side_effect=prospect_emails
        ):
            result = autopilot.run_campaign(campaign)

        stages = {cl.apollo_person_id: cl.stage for cl in campaign.campaign_leads.all()}
        self.assertEqual(stages, {"li:jane": "drafted", "li:bob": "failed"})
        self.assertEqual(result.processed, 1)
        jane = CampaignLead.objects.get(campaign=campaign, apollo_person_id="li:jane")
        self.assertEqual(jane.personalization["opener"], "Saw your post about SaaStr.")
        self.assertEqual(jane.lead.source, "event_linkedin")
        self.assertEqual([t["title"] for t in jane.lead.tags], ["Event: SaaStr Annual 2026"])
        campaign.icp.refresh_from_db()
        self.assertTrue(campaign.icp.is_exhausted)  # queue worked through

    def test_engine_reuses_prospects_added_from_the_events_page(self):
        job = self.search(self.make_job(), [raw_post("jane", "Jane Doe")])
        job, _ = self.add(job, ["g1"], {"jane": apollo_person("jane", "Jane Doe")})
        campaign = self.make_campaign(job, ["g1"])
        campaign.status = AutopilotCampaign.Status.ACTIVE
        campaign.save(update_fields=["status"])
        with patch(APOLLO_MATCH) as apollo, patch.object(ai, "write_prospect_emails", side_effect=prospect_emails):
            autopilot.run_campaign(campaign)
        apollo.assert_not_called()
        cl = campaign.campaign_leads.get()
        self.assertEqual(cl.stage, "drafted")
        self.assertEqual(cl.lead.email, "jane@acme.com")

    def test_event_icps_are_hidden_from_the_icp_picker(self):
        job = self.search(self.make_job(), [raw_post("jane", "Jane Doe")])
        self.make_campaign(job, ["g1"])
        client = APIClient()
        client.force_authenticate(self.user)
        res = client.get(f"/api/v1/{self.workspace.id}/outbound/icps/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), [])


class EventApiTests(EventBase):
    def setUp(self):
        super().setUp()
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.base = f"/api/v1/{self.workspace.id}/outbound/events/"

    def test_suggest_hashtags(self):
        with patch.object(ai, "event_hashtags", return_value=["SaaStr2026", "SaaStr"]):
            res = self.client.post(f"{self.base}hashtags/", {"event_name": "SaaStr Annual 2026"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["hashtags"], ["SaaStr2026", "SaaStr"])

    def test_start_list_detail_and_one_at_a_time(self):
        with patch.object(event_prospects, "dispatch") as dispatch, self.captureOnCommitCallbacks(execute=True):
            res = self.client.post(
                self.base,
                {"event_name": "SaaStr Annual 2026", "event_role": "exhibiting", "booth": "B12",
                 "hashtags": ["#SaaStr2026", "saastr2026", "SaaStr"]},
                format="json",
            )
        self.assertEqual(res.status_code, 202, res.content)
        body = res.json()
        self.assertEqual((body["hashtags"], body["event_role"], body["booth"]), (["SaaStr2026", "SaaStr"], "exhibiting", "B12"))
        dispatch.assert_called_once_with("search", body["id"])
        self.assertEqual(self.client.get(self.base).json()["results"][0]["id"], body["id"])
        self.assertEqual(self.client.get(f"{self.base}{body['id']}/").json()["status"], "searching")
        self.assertEqual(self.client.post(self.base, {"event_name": "X", "hashtags": ["X"]}, format="json").status_code, 409)

    def test_start_requires_a_hashtag(self):
        res = self.client.post(self.base, {"event_name": "X", "hashtags": ["!!!"]}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_group_actions_wait_for_the_search(self):
        job = self.make_job()  # still searching
        res = self.client.post(f"{self.base}{job.id}/add-prospects/", {"group_ids": ["g1"]}, format="json")
        self.assertEqual(res.status_code, 409)

    def test_add_prospects_sequence_and_campaign_endpoints(self):
        job = self.search(self.make_job(), [raw_post("jane", "Jane Doe"), raw_post("bob", "Bob Ray")])

        with patch.object(event_prospects, "dispatch") as dispatch, self.captureOnCommitCallbacks(execute=True):
            res = self.client.post(f"{self.base}{job.id}/add-prospects/", {"group_ids": ["g1"]}, format="json")
        self.assertEqual(res.status_code, 202, res.content)
        dispatch.assert_called_once_with("add", str(job.id))
        job.refresh_from_db()
        self.assertEqual(job.status, "adding")
        job.status = "ready"
        job.save(update_fields=["status"])

        draft = ai.SequenceDraft(steps=[ai.SequenceStepDraft(delay_days=5, subject="meet?", body="hi")])
        with patch.object(ai, "write_event_sequence", return_value=draft) as write:
            res = self.client.post(f"{self.base}{job.id}/sequence/", {"group_ids": ["g2"]}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()["steps"], [{"delay_days": 0, "subject": "meet?", "body": "hi"}])
        self.assertEqual(write.call_args.args[2][0]["name"], "Everyone else")

        mailbox = MailboxConnection.objects.create(
            workspace=self.workspace, provider="gmail", email_address="me@seller.com", status="connected", daily_send_limit=30,
        )
        res = self.client.post(
            f"{self.base}{job.id}/campaign/",
            {"group_ids": ["g2"], "steps": res.json()["steps"], "mailbox_ids": [str(mailbox.id)], "mode": "review_first"},
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.content)
        campaign = AutopilotCampaign.objects.get(pk=res.json()["id"])
        self.assertEqual(campaign.name, "SaaStr Annual 2026")
        self.assertEqual(list(campaign.campaign_leads.values_list("apollo_person_id", flat=True)), ["li:bob"])
        self.assertEqual(self.client.get(f"{self.base}{job.id}/").json()["campaign_ids"], [str(campaign.id)])
