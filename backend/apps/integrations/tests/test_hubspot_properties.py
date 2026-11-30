"""Tests for HubSpot custom property provisioning, the values we map to it, and the sync-only CRM snapshot."""

from datetime import datetime, timedelta
from decimal import Decimal
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from apps.events.models import Event
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services import hubspot_crm_snapshot, hubspot_properties, hubspot_service
from apps.integrations.services.crm_sync.types import CanonicalContact
from apps.integrations.services.crm_sync.upsert import upsert_contacts_batch
from apps.leads.models import Lead, LeadNote, Person
from apps.leads.models.workspace_contact import WorkspaceContact
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

ALL_LABELS = [spec["label"] for spec in hubspot_properties.PROPERTY_SPECS]


def _resp(payload, status_code=200):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    resp.text = "" if status_code < 400 else str(payload)
    return resp


class FakePropertiesApi:
    """Stands in for `requests` inside hubspot_properties, backed by a property list."""

    def __init__(self, properties=None, groups=None, list_status=200, create_status=201):
        self.properties = [dict(p) for p in properties or []]
        self.groups = list(groups or [])
        self.list_status = list_status
        self.create_status = create_status
        self.created = []
        self.patched = []
        self.created_groups = []

    def get(self, url, **kwargs):
        if url.endswith("/properties/contacts"):
            if self.list_status != 200:
                return _resp({"message": "missing scopes"}, self.list_status)
            return _resp({"results": self.properties})
        if url.endswith("/properties/contacts/groups"):
            return _resp({"results": self.groups})
        name = url.rsplit("/", 1)[-1]
        for prop in self.properties:
            if prop["name"] == name:
                return _resp(prop)
        return _resp({}, 404)

    def post(self, url, json=None, **kwargs):
        if url.endswith("/groups"):
            self.created_groups.append(json)
            self.groups.append(json)
            return _resp(json, 201)
        self.created.append(json)
        if self.create_status != 201:
            return _resp({"message": "conflict"}, self.create_status)
        prop = {**json, "options": json.get("options", [])}
        self.properties.append(prop)
        return _resp(prop, 201)

    def patch(self, url, json=None, **kwargs):
        name = url.rsplit("/", 1)[-1]
        self.patched.append((name, json))
        prop = next(p for p in self.properties if p["name"] == name)
        if json and "options" in json:
            prop["options"] = json["options"]
        if json and "label" in json:
            prop["label"] = json["label"]
        return _resp(prop)


def _prop(name, label, prop_type="string", field_type="text", options=None, **extra):
    return {
        "name": name,
        "label": label,
        "type": prop_type,
        "fieldType": field_type,
        "options": options or [],
        **extra,
    }


class HubSpotPropertyProvisioningTests(SimpleTestCase):
    def _run(self, api):
        with patch.object(hubspot_properties, "requests", api):
            return hubspot_properties.ensure_contact_properties("token")

    def test_creates_every_missing_property_in_the_pana_group(self):
        api = FakePropertiesApi()

        result = self._run(api)

        self.assertEqual(result["errors"], [])
        self.assertEqual(result["created"], ALL_LABELS)
        self.assertEqual([g["name"] for g in api.created_groups], ["pana_events"])
        self.assertTrue(all(c["groupName"] == "pana_events" for c in api.created))
        tags = next(c for c in api.created if c["name"] == "event_lead_tags")
        self.assertEqual(tags["type"], "enumeration")
        self.assertEqual(tags["fieldType"], "checkbox")
        self.assertEqual(
            [o["label"] for o in tags["options"]],
            ["Exhibitor", "Sponsor", "Investor", "Partner", "High Priority", "Decision Maker", "Urgent", "VIP"],
        )
        follow_up = next(c for c in api.created if c["name"] == "next_follow_up_date")
        self.assertEqual(follow_up["type"], "datetime")
        self.assertEqual(set(result["property_map"]), set(hubspot_properties.CUSTOM_PROPERTY_KEYS))

    def test_reconnect_reuses_everything_and_creates_nothing(self):
        api = FakePropertiesApi()
        self._run(api)
        created_first = len(api.created)

        result = self._run(api)

        self.assertEqual(len(api.created), created_first)
        self.assertEqual(result["created"], [])
        self.assertEqual(result["reused"], ALL_LABELS)
        self.assertEqual(len(api.created_groups), 1)

    def test_existing_alias_label_is_renamed_to_event_notes(self):
        api = FakePropertiesApi(
            properties=[_prop("event_conversation_notes", "Event Conversation Notes", prop_type="string", field_type="textarea")],
        )

        result = self._run(api)

        self.assertNotIn("event_notes", [c["name"] for c in api.created])
        self.assertIn("Event Notes", result["reused"])
        self.assertEqual(result["property_map"]["event_conversation_notes"]["name"], "event_conversation_notes")
        patched_labels = [p[1].get("label") for p in api.patched if "label" in p[1]]
        self.assertIn("Event Notes", patched_labels)
        prop = next(p for p in api.properties if p["name"] == "event_conversation_notes")
        self.assertEqual(prop["label"], "Event Notes")

    def test_property_with_same_label_under_another_name_is_reused(self):
        api = FakePropertiesApi(
            properties=[_prop("event_title_custom", "Event Name")],
        )

        result = self._run(api)

        self.assertNotIn("event_name", [c["name"] for c in api.created])
        self.assertEqual(result["property_map"]["event_name"]["name"], "event_title_custom")
        self.assertIn("Event Name", result["reused"])

    def test_existing_dropdown_only_gets_its_missing_options(self):
        api = FakePropertiesApi(
            properties=[
                _prop(
                    "lead_source",
                    "Lead Source",
                    prop_type="enumeration",
                    field_type="select",
                    options=[{"label": "Webinar", "value": "webinar", "displayOrder": 0}],
                ),
                _prop(
                    "event_lead_interest_level",
                    "Event Lead Interest Level",
                    prop_type="enumeration",
                    field_type="select",
                    options=[
                        {"label": "Cold", "value": "cold", "displayOrder": 0},
                        {"label": "Warm", "value": "warm", "displayOrder": 1},
                    ],
                ),
            ],
        )

        result = self._run(api)

        self.assertNotIn("lead_source", [c["name"] for c in api.created])
        patched = dict(api.patched)
        self.assertEqual(
            [o["label"] for o in patched["lead_source"]["options"]],
            ["Webinar", "Pana Outbound"],
        )
        self.assertEqual(
            [o["value"] for o in patched["event_lead_interest_level"]["options"]],
            ["cold", "warm", "Hot"],
        )
        # A push must send the value this portal uses, not our label.
        interest = result["property_map"]["event_lead_interest_level"]
        self.assertEqual(interest["options"]["Cold"], "cold")

    def test_nothing_is_created_when_properties_cannot_be_listed(self):
        api = FakePropertiesApi(list_status=403)

        result = self._run(api)

        self.assertEqual(api.created, [])
        self.assertEqual(result["property_map"], {})
        self.assertIn("Could not list HubSpot contact properties", result["errors"][0])

    def test_read_only_property_with_our_label_is_not_reused(self):
        api = FakePropertiesApi(
            properties=[
                _prop(
                    "hs_calculated_notes",
                    "Event Notes",
                    modificationMetadata={"readOnlyValue": True},
                ),
            ],
        )

        result = self._run(api)

        self.assertIn("event_notes", [c["name"] for c in api.created])
        self.assertEqual(
            result["property_map"]["event_conversation_notes"]["name"],
            "event_notes",
        )

    def test_create_conflict_reuses_the_property_that_now_exists(self):
        api = FakePropertiesApi(create_status=409)
        # Someone else's connect created it between our list and our create.
        original_get = api.get

        def get(url, **kwargs):
            if url.endswith("/properties/contacts/pana_lead_url"):
                return _resp(_prop("pana_lead_url", "Pana Lead URL"))
            return original_get(url, **kwargs)

        api.get = get

        result = self._run(api)

        self.assertEqual(result["property_map"]["pana_lead_url"]["name"], "pana_lead_url")
        self.assertIn("Pana Lead URL", result["created"])


class HubSpotPropertyValueTests(TestCase):
    """The provisioned properties carry the lead's real values in both directions."""

    def setUp(self):
        push_patcher = patch.object(hubspot_service, "push_lead_to_hubspot", return_value=(True, None))
        self.mock_push = push_patcher.start()
        self.addCleanup(push_patcher.stop)

        self.user = User.objects.create_user(email="hs-props@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="HS Props WS")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, is_active=True)
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key="hubspot",
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={"access_token": "token", "refresh_token": "refresh"},
            config={hubspot_properties.CONFIG_PROPERTY_MAP_KEY: hubspot_properties.default_property_map()},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Pana Summit 2026",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.person = Person.objects.create(primary_email="asha@example.com", full_name="Asha")

    def _lead(self, **kwargs):
        defaults = dict(
            workspace=self.workspace,
            person=self.person,
            event=self.event,
            event_name=self.event.name,
            source="manual",
            email="asha@example.com",
            first_name="Asha",
            display_name="Asha",
        )
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)

    @override_settings(FRONTEND_URL="https://app.pana.test")
    def test_push_sends_live_lead_values(self):
        lead = self._lead(
            event_interest_level="hot",
            decision_maker=True,
            tags=["VIP", "Sponsor", "Not A Pana Tag"],
            linkedin_url="https://linkedin.com/in/asha",
            next_follow_up_date=timezone.make_aware(datetime(2026, 7, 1, 9, 30)),
        )
        LeadNote.objects.create(lead=lead, body="Wants a demo next week.")

        props = hubspot_properties.custom_properties_for_lead(
            lead, hubspot_properties.default_property_map()
        )

        self.assertEqual(props["lead_source"], "Pana Outbound")
        self.assertEqual(props["event_name"], "Pana Summit 2026")
        self.assertEqual(props["event_lead_interest_level"], "Hot")
        self.assertEqual(props["event_lead_tags"], "Sponsor;Decision Maker;VIP")
        self.assertEqual(props["event_conversation_notes"], "Wants a demo next week.")
        self.assertEqual(props["linkedin_url"], "https://linkedin.com/in/asha")
        self.assertEqual(
            props["pana_lead_url"],
            f"https://app.pana.test/events/{self.workspace.id}/leads/{lead.slug or lead.id}",
        )
        self.assertTrue(props["next_follow_up_date"].endswith("Z"))

    def test_push_uses_the_option_values_of_the_matched_property(self):
        lead = self._lead(event_interest_level="warm", tags=["VIP"])
        property_map = hubspot_properties.default_property_map()
        property_map["event_lead_interest_level"]["options"] = {"Cold": "c", "Warm": "w", "Hot": "h"}
        # A portal whose tag property lacks "VIP" must not be sent it.
        property_map["event_lead_tags"]["options"] = {"Sponsor": "sponsor"}
        property_map["next_follow_up_date"]["type"] = "date"

        props = hubspot_properties.custom_properties_for_lead(lead, property_map)

        self.assertEqual(props["event_lead_interest_level"], "w")
        self.assertNotIn("event_lead_tags", props)
        self.assertNotIn("next_follow_up_date", props)

    def test_date_only_follow_up_property_gets_the_day(self):
        lead = self._lead(next_follow_up_date=timezone.make_aware(datetime(2026, 7, 1, 9, 30)))
        property_map = hubspot_properties.default_property_map()
        property_map["next_follow_up_date"]["type"] = "date"

        props = hubspot_properties.custom_properties_for_lead(lead, property_map)

        self.assertEqual(props["next_follow_up_date"], "2026-07-01")

    @override_settings(FRONTEND_URL="", APP_DOMAIN="")
    def test_push_omits_values_the_lead_does_not_have(self):
        lead = self._lead()

        props = hubspot_properties.custom_properties_for_lead(
            lead, hubspot_properties.default_property_map()
        )

        # Empty values are never sent, so a push cannot clear what someone typed in HubSpot.
        self.assertEqual(set(props), {"lead_source", "event_name"})

    def test_sync_reads_custom_properties_back_onto_the_lead(self):
        lead = self._lead(tags=["Some Workspace Tag"])
        hs_props = {
            "event_lead_interest_level": "Warm",
            "event_lead_tags": "Investor;Decision Maker",
            "event_conversation_notes": "Asked about pricing.",
            # Webhooks send datetimes as epoch milliseconds.
            "next_follow_up_date": str(int(datetime(2026, 8, 3, 10, 0, tzinfo=timezone.utc).timestamp() * 1000)),
            "linkedin_url": "https://linkedin.com/in/asha-k",
            "lead_source": "Something Else",
        }

        custom = hubspot_properties.extract_custom_values(
            hs_props, hubspot_properties.default_property_map()
        )
        changed = hubspot_properties.apply_custom_values_to_lead(lead, custom)
        lead.save()
        lead.refresh_from_db()

        self.assertIn("event_interest_level", changed)
        self.assertEqual(lead.event_interest_level, "warm")
        titles = [t["title"] if isinstance(t, dict) else t for t in lead.tags]
        self.assertIn("Some Workspace Tag", titles)
        self.assertIn("Investor", titles)
        self.assertTrue(lead.decision_maker)
        self.assertEqual(lead.linkedin_url, "https://linkedin.com/in/asha-k")
        self.assertEqual(
            LeadNote.objects.filter(lead=lead).latest("created_at").body,
            "Asked about pricing.",
        )
        self.assertIsNotNone(lead.next_follow_up_date)

    def test_resolve_uses_stored_map_without_calling_hubspot(self):
        with patch.object(hubspot_properties, "provision_for_connection") as mock_provision:
            property_map = hubspot_properties.resolve_property_map(self.connection, "token")

        mock_provision.assert_not_called()
        self.assertEqual(property_map["event_lead_tags"]["name"], "event_lead_tags")

    def test_resolve_provisions_a_connection_made_before_provisioning(self):
        self.connection.config = {}
        self.connection.save(update_fields=["config"])
        api = FakePropertiesApi()

        with patch.object(hubspot_properties, "requests", api):
            hubspot_properties.resolve_property_map(self.connection, "token")

        self.connection.refresh_from_db()
        self.assertTrue(hubspot_properties.has_stored_property_map(self.connection))
        self.assertEqual(len(api.created), len(hubspot_properties.PROPERTY_SPECS))

    def test_failed_provisioning_is_not_retried_on_every_push(self):
        self.connection.config = {}
        self.connection.save(update_fields=["config"])
        api = FakePropertiesApi(list_status=403)

        with patch.object(hubspot_properties, "requests", api):
            hubspot_properties.resolve_property_map(self.connection, "token")
        with patch.object(hubspot_properties, "provision_for_connection") as mock_provision:
            property_map = hubspot_properties.resolve_property_map(self.connection, "token")

        mock_provision.assert_not_called()
        # Pushes still write to our default names meanwhile.
        self.assertEqual(property_map["event_lead_tags"]["name"], "event_lead_tags")

    def test_webhook_applies_custom_properties_and_lifecycle(self):
        lead = self._lead(matched_crm_id="hs-501")
        self.connection.config = {
            **self.connection.config,
            hubspot_properties.CONFIG_OPTION_LABELS_KEY: {
                "lifecyclestage": {"opportunity": "Opportunity"},
            },
        }
        self.connection.save(update_fields=["config"])
        events = [
            {"objectId": "hs-501", "propertyName": "event_lead_interest_level", "propertyValue": "Hot"},
            {"objectId": "hs-501", "propertyName": "lifecyclestage", "propertyValue": "opportunity"},
        ]
        self.mock_push.reset_mock()

        result = hubspot_service.handle_contact_webhook(self.workspace, events, connection=self.connection)

        lead.refresh_from_db()
        self.assertEqual(result["updated"], 1)
        self.assertEqual(lead.event_interest_level, "hot")
        self.assertEqual(lead.raw_payload["hubspot_crm"]["lifecycle_stage"], "Opportunity")
        contact = WorkspaceContact.objects.get(workspace=self.workspace, person=self.person)
        self.assertEqual(contact.crm_lifecycle_stage, "Opportunity")
        # Inbound processing never pushes the change back to HubSpot.
        self.mock_push.assert_not_called()


class FakeCrmApi:
    """Stands in for `requests` inside hubspot_crm_snapshot."""

    def __init__(self, associations, objects, stages=None, fail=()):
        self.associations = associations
        self.objects = objects
        self.stages = stages or []
        self.fail = set(fail)

    def post(self, url, json=None, **kwargs):
        ids = [row["id"] for row in json["inputs"]]
        if "/associations/contacts/" in url:
            to_object = url.split("/associations/contacts/")[1].split("/")[0]
            if to_object in self.fail:
                return _resp({"message": "missing scope"}, 403)
            links = self.associations.get(to_object, {})
            results = [
                {
                    "from": {"id": cid},
                    "to": [
                        {"toObjectId": tid, "associationTypes": [{"typeId": type_id}]}
                        for tid, type_id in links.get(cid, [])
                    ],
                }
                for cid in ids
                if cid in links
            ]
            return _resp({"results": results}, 200)
        object_type = url.split("/objects/")[1].split("/")[0]
        rows = self.objects.get(object_type, {})
        return _resp({"results": [{"id": oid, "properties": rows[oid]} for oid in ids if oid in rows]})

    def get(self, url, **kwargs):
        return _resp({"results": [{"id": "default", "stages": self.stages}]})


class HubSpotCrmSnapshotTests(TestCase):
    def setUp(self):
        push_patcher = patch.object(hubspot_service, "push_lead_to_hubspot", return_value=(True, None))
        push_patcher.start()
        self.addCleanup(push_patcher.stop)

        self.user = User.objects.create_user(email="hs-snap@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="HS Snapshot WS")
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Expo",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.person = Person.objects.create(primary_email="ravi@acme.io", full_name="Ravi")
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            person=self.person,
            event=self.event,
            source="hubspot",
            email="ravi@acme.io",
            first_name="Ravi",
            matched_crm_id="c1",
        )
        self.api = FakeCrmApi(
            associations={
                "deals": {"c1": [("d1", 4), ("d2", 4)]},
                "companies": {"c1": [("co-other", 279), ("co-1", 1)]},
                "meetings": {"c1": [("m1", 200)]},
            },
            objects={
                "deals": {
                    "d1": {
                        "dealname": "Pilot",
                        "amount": "1200",
                        "dealstage": "closedwon",
                        "hs_is_closed_won": "true",
                        "createdate": "2026-05-01T10:00:00Z",
                        "closedate": "2026-06-10T10:00:00Z",
                    },
                    "d2": {
                        "dealname": "Expansion",
                        "amount": "5000",
                        "dealstage": "s-proposal",
                        "hs_is_closed_won": "false",
                        "hs_is_closed": "false",
                        "createdate": "2026-07-01T10:00:00Z",
                    },
                },
                "companies": {
                    "co-1": {"name": "Acme", "domain": "acme.io"},
                    "co-other": {"name": "Other", "domain": "other.io"},
                },
                "meetings": {
                    "m1": {
                        "hs_meeting_title": "Demo",
                        "hs_meeting_start_time": "2026-04-20T09:00:00Z",
                        "hs_createdate": "2026-04-15T09:00:00Z",
                        "hs_meeting_outcome": "COMPLETED",
                    },
                },
            },
            stages=[{"id": "s-proposal", "label": "Proposal Sent"}],
        )

    def _snapshots(self, api=None):
        with patch.object(hubspot_crm_snapshot, "requests", api or self.api):
            return hubspot_crm_snapshot.fetch_snapshots(
                "token",
                {"c1": {"lifecyclestage": "customer", "hs_lead_status": "OPEN"}},
                stage_labels={"s-proposal": "Proposal Sent"},
                option_labels={"lifecyclestage": {"customer": "Customer"}, "hs_lead_status": {"OPEN": "Open"}},
            )

    def test_snapshot_reads_deals_company_meetings_and_status(self):
        snapshot = self._snapshots()["c1"]

        self.assertEqual(snapshot["lifecycle_stage"], "Customer")
        self.assertEqual(snapshot["lead_status"], "Open")
        self.assertEqual(snapshot["company"], {"id": "co-1", "name": "Acme", "domain": "acme.io"})
        self.assertEqual(snapshot["deal_ids"], ["d1", "d2"])
        self.assertEqual(snapshot["deal_outcome"], "won")
        self.assertEqual(snapshot["deal_stage"], "Proposal Sent")
        self.assertEqual(snapshot["deal_amount"], "5000")
        self.assertTrue(snapshot["closed_won"])
        self.assertEqual(snapshot["closed_won_amount"], "1200")
        self.assertEqual(snapshot["latest_meeting"]["outcome"], "COMPLETED")
        self.assertEqual(snapshot["meeting_count"], 1)

    def test_snapshot_is_mirrored_onto_the_lead_and_contact(self):
        snapshot = self._snapshots()["c1"]

        hubspot_crm_snapshot.apply_snapshot_to_lead(self.lead, snapshot)

        self.lead.refresh_from_db()
        self.assertEqual(self.lead.company, "Acme")
        self.assertEqual(self.lead.website, "https://acme.io")
        self.assertEqual(self.lead.raw_payload["hubspot_crm"]["deal_outcome"], "won")
        contact = WorkspaceContact.objects.get(workspace=self.workspace, person=self.person)
        self.assertEqual(contact.crm_lifecycle_stage, "Customer")
        self.assertEqual(contact.pana_lifecycle_stage, "customer")
        self.assertEqual(contact.deal_stage, "Proposal Sent")
        self.assertEqual(contact.pipeline_value, Decimal("5000"))
        self.assertEqual(contact.closed_revenue, Decimal("1200"))
        self.assertEqual(contact.deal_outcome, "won")
        self.assertIsNotNone(contact.demo_booked_date)
        self.assertIsNotNone(contact.demo_attended_date)

    def test_deal_stage_is_overwritten_when_hubspot_moves_it(self):
        hubspot_crm_snapshot.apply_snapshot_to_lead(self.lead, self._snapshots()["c1"])
        self.api.objects["deals"]["d2"]["dealstage"] = "s-contract"
        self.api.stages = [{"id": "s-contract", "label": "Contract Sent"}]

        with patch.object(hubspot_crm_snapshot, "requests", self.api):
            snapshot = hubspot_crm_snapshot.fetch_snapshots(
                "token",
                {"c1": {"lifecyclestage": "customer"}},
                stage_labels={"s-contract": "Contract Sent"},
            )["c1"]
        hubspot_crm_snapshot.apply_snapshot_to_lead(self.lead, snapshot)

        contact = WorkspaceContact.objects.get(workspace=self.workspace, person=self.person)
        self.assertEqual(contact.deal_stage, "Contract Sent")

    def test_unreadable_dataset_keeps_the_previous_values(self):
        hubspot_crm_snapshot.apply_snapshot_to_lead(self.lead, self._snapshots()["c1"])
        self.api.fail = {"companies"}

        snapshot = self._snapshots()["c1"]
        hubspot_crm_snapshot.apply_snapshot_to_lead(self.lead, snapshot)

        self.lead.refresh_from_db()
        stored = self.lead.raw_payload["hubspot_crm"]
        self.assertEqual(stored["unavailable"], ["companies"])
        self.assertEqual(stored["company"]["name"], "Acme")

    def test_contact_without_deals_keeps_deal_fields_from_other_sources(self):
        contact = WorkspaceContact.objects.create(
            workspace=self.workspace,
            person=self.person,
            deal_stage="Manual Stage",
        )
        self.api.associations["deals"] = {}

        hubspot_crm_snapshot.apply_snapshot_to_lead(self.lead, self._snapshots()["c1"])

        contact.refresh_from_db()
        self.assertEqual(contact.deal_stage, "Manual Stage")

    def test_upsert_hook_receives_every_upserted_lead(self):
        seen = []
        contact = CanonicalContact(
            crm_id="c9",
            email="new.person@acme.io",
            first_name="New",
            raw={"id": "c9", "properties": {}},
        )

        result = upsert_contacts_batch(
            workspace_id=self.workspace.id,
            provider_key="hubspot",
            event=self.event,
            user=self.user,
            contacts=[contact],
            on_upserted=lambda pairs: seen.extend(pairs) or ["hook note"],
        )

        self.assertEqual(result.created, 1)
        self.assertEqual(len(seen), 1)
        self.assertEqual(seen[0][0].email, "new.person@acme.io")
        self.assertEqual(result.errors, ["hook note"])


class HubSpotConnectProvisioningTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(email="hs-connect@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="HS Connect WS")

    def test_connect_provisions_properties_and_stores_the_map(self):
        from apps.integrations.providers.hubspot.provider import HubSpotConnector

        connector = HubSpotConnector()
        oauth_ctx = MagicMock(redirect_uri="https://app/cb", app_domain="")
        api = FakePropertiesApi()
        with patch(
            "apps.integrations.providers.hubspot.provider.consume_oauth_state", return_value=oauth_ctx
        ), patch.object(
            connector,
            "exchange_code",
            return_value={"access_token": "token", "refresh_token": "r", "expires_in": 3600, "hub_id": 42},
        ), patch.object(hubspot_properties, "requests", api):
            payload = connector.complete_connect(self.workspace, self.user, code="code", state="state")

        self.assertTrue(payload["connected"])
        self.assertEqual(payload["properties"]["created"], ALL_LABELS)
        connection = Connection.objects.get(workspace=self.workspace, provider_key="hubspot")
        self.assertTrue(hubspot_properties.has_stored_property_map(connection))
        self.assertEqual(connection.config["hubspot_portal_id"], "42")

    def test_connect_succeeds_even_when_provisioning_fails(self):
        from apps.integrations.providers.hubspot.provider import HubSpotConnector

        connector = HubSpotConnector()
        oauth_ctx = MagicMock(redirect_uri="https://app/cb", app_domain="")
        with patch(
            "apps.integrations.providers.hubspot.provider.consume_oauth_state", return_value=oauth_ctx
        ), patch.object(
            connector,
            "exchange_code",
            return_value={"access_token": "token", "refresh_token": "r", "expires_in": 3600},
        ), patch.object(hubspot_properties, "requests", FakePropertiesApi(list_status=403)):
            payload = connector.complete_connect(self.workspace, self.user, code="code", state="state")

        self.assertTrue(payload["connected"])
        self.assertEqual(payload["properties"]["created"], [])
        self.assertTrue(payload["properties"]["errors"])
