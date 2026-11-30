"""
Event field provisioning and push for Pipedrive, Zoho CRM, Dynamics 365 and
Salesforce (crm_fields and the per-CRM *_fields modules).
"""

from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.events.models import Event
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services import (
    crm_fields,
    dynamics_fields,
    microsoft_dynamics_365_service,
    pipedrive_fields,
    pipedrive_service,
    salesforce_fields,
    salesforce_service,
    zoho_crm_fields,
    zohocrmservice,
)
from apps.integrations.services.credential_resolver import (
    MicrosoftDynamics365OAuthAdapter,
    PipedriveOAuthAdapter,
    SalesforceOAuthAdapter,
    ZohoCRMOAuthAdapter,
)
from apps.leads.models import Lead, Person
from apps.leads.services.crm_push import get_crm_push_handler
from apps.leads.services.crm_push_tracking import get_crm_id_for_provider
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

ALL_LABELS = [spec["label"] for spec in crm_fields.FIELD_SPECS]


def _resp(status_code=200, payload=None, text=""):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload if payload is not None else {}
    resp.text = text or ""
    return resp


@override_settings(FRONTEND_URL="https://app.pana.test", PANA_DEFAULT_TIMEZONE="")
class CrmEventFieldsBase(TestCase):
    provider_key = ""

    def setUp(self):
        self.user = User.objects.create_user(email="crm-fields@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="CRM Fields WS")
        WorkspaceMembership.objects.create(workspace=self.workspace, user=self.user, is_active=True)
        self.event = Event.objects.create(
            workspace=self.workspace,
            name="Pana Summit 2026",
            owner=self.user,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.person = Person.objects.create(primary_email="asha@example.com", full_name="Asha K")

    def _connection(self, *, credentials=None, config=None):
        return Connection.objects.create(
            workspace=self.workspace,
            provider_key=self.provider_key,
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={"access_token": "token", "refresh_token": "refresh", **(credentials or {})},
            config=config or {},
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )

    def _lead(self, **kwargs):
        defaults = dict(
            workspace=self.workspace,
            person=self.person,
            event=self.event,
            event_name=self.event.name,
            source="manual",
            email="asha@example.com",
            first_name="Asha",
            last_name="K",
            display_name="Asha K",
            job_title="CTO",
            event_interest_level="hot",
            tags=["VIP", "Sponsor", "Not A Pana Tag"],
            linkedin_url="https://linkedin.com/in/asha",
            next_follow_up_date=datetime(2026, 7, 1, 9, 30, tzinfo=dt_timezone.utc),
        )
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)

    def _lead_url(self, lead):
        return f"https://app.pana.test/events/{self.workspace.id}/leads/{lead.slug or lead.id}"


class CrmFieldsSharedTests(CrmEventFieldsBase):
    provider_key = "pipedrive"

    def test_lead_values_cover_every_event_field(self):
        lead = self._lead()
        values = crm_fields.lead_field_values(lead)

        self.assertEqual(values["lead_source"], "Pana Outbound")
        self.assertEqual(values["event_name"], "Pana Summit 2026")
        self.assertEqual(values["event_lead_interest_level"], "Hot")
        self.assertEqual(values["event_lead_tags"], ["Sponsor", "VIP"])
        self.assertEqual(values["next_follow_up_date"], "2026-07-01T09:30:00Z")
        self.assertEqual(values["linkedin_profile"], "https://linkedin.com/in/asha")
        self.assertEqual(values["pana_lead_url"], self._lead_url(lead))
        self.assertEqual(crm_fields.follow_up_with_offset(lead), "2026-07-01T09:30:00+00:00")
        self.assertEqual(crm_fields.follow_up_date_only(lead), "2026-07-01")

    def test_empty_values_are_left_out(self):
        lead = self._lead(event_interest_level="", tags=[], linkedin_url="", next_follow_up_date=None)
        values = crm_fields.lead_field_values(lead)

        for key in ("event_lead_interest_level", "event_lead_tags", "linkedin_profile", "next_follow_up_date"):
            self.assertNotIn(key, values)

    def test_incomplete_map_is_not_reprovisioned_within_the_interval(self):
        connection = self._connection(
            config={
                "some_map": {"event_name": {"name": "x"}},
                "some_map_provisioned_at": timezone.now().isoformat(),
            }
        )
        provision = MagicMock(return_value={"field_map": {}, "errors": []})

        field_map = crm_fields.resolve_field_map(connection, "some_map", crm_fields.FIELD_KEYS, provision, "Test")

        provision.assert_not_called()
        self.assertEqual(field_map, {"event_name": {"name": "x"}})

    def test_incomplete_map_is_healed_after_the_interval(self):
        stale = timezone.now() - crm_fields.REPROVISION_INTERVAL - timedelta(minutes=1)
        connection = self._connection(
            config={
                "some_map": {"event_name": {"name": "x"}},
                "some_map_provisioned_at": stale.isoformat(),
            }
        )
        provision = MagicMock(return_value={"field_map": {"lead_source": {"name": "y"}}, "errors": []})

        field_map = crm_fields.resolve_field_map(connection, "some_map", crm_fields.FIELD_KEYS, provision, "Test")

        provision.assert_called_once()
        self.assertEqual(field_map, {"event_name": {"name": "x"}, "lead_source": {"name": "y"}})
        connection.refresh_from_db()
        self.assertEqual(connection.config["some_map"], field_map)

    def test_salesforce_is_a_registered_push_provider(self):
        self.assertIs(get_crm_push_handler("salesforce"), salesforce_service.push_leads_to_salesforce)


# ---------------------------------------------------------------------------
# Pipedrive
# ---------------------------------------------------------------------------

PIPEDRIVE_MAP = {
    "lead_source": {"key": "k_source", "type": "varchar", "options": {}},
    "event_name": {"key": "k_event", "type": "varchar", "options": {}},
    "event_lead_interest_level": {"key": "k_interest", "type": "enum", "options": {"Cold": 1, "Warm": 2, "Hot": 3}},
    "event_lead_tags": {"key": "k_tags", "type": "set", "options": {"Sponsor": 11, "VIP": 18}},
    "event_conversation_notes": {"key": "k_notes", "type": "text", "options": {}},
    "next_follow_up_date": {"key": "k_follow", "type": "date", "options": {}},
    "linkedin_profile": {"key": "k_linkedin", "type": "varchar", "options": {}},
    "pana_lead_url": {"key": "k_url", "type": "varchar", "options": {}},
    "job_title": {"key": "job_title", "type": "varchar", "options": {}},
}


class PipedriveEventFieldTests(CrmEventFieldsBase):
    provider_key = "pipedrive"

    def _adapter(self, field_map=None):
        config = {"pipedrive_api_domain": "acme.pipedrive.com"}
        if field_map is not None:
            config[pipedrive_fields.CONFIG_KEY] = field_map
        return PipedriveOAuthAdapter(self._connection(config=config))

    def test_provisioning_reuses_matches_and_creates_the_rest(self):
        existing = [
            {"id": 1, "key": "name", "name": "Name", "field_type": "varchar"},
            {"id": 2, "key": "job_title", "name": "Job title", "field_type": "varchar"},
            {
                "id": 50,
                "key": "k_interest",
                "name": "Event Lead Interest Level",
                "field_type": "enum",
                "options": [{"id": 1, "label": "Cold"}, {"id": 2, "label": "Warm"}],
            },
        ]
        next_id = iter(range(100, 200))

        def fake_post(url, **kw):
            body = kw["json"]
            options = [{"id": next(next_id), "label": o["label"]} for o in body.get("options", [])]
            return _resp(201, {"data": {
                "id": next(next_id), "key": f"hash_{body['name']}", "name": body["name"],
                "field_type": body["field_type"], "options": options,
            }})

        def fake_put(url, **kw):
            options = [
                {"id": o.get("id") or 3, "label": o["label"]} for o in kw["json"]["options"]
            ]
            return _resp(200, {"data": {**existing[2], "options": options}})

        adapter = self._adapter()
        with patch.object(pipedrive_fields.requests, "get") as mock_get, patch.object(
            pipedrive_fields.requests, "post", side_effect=fake_post
        ) as mock_post, patch.object(pipedrive_fields.requests, "put", side_effect=fake_put) as mock_put:
            mock_get.return_value = _resp(200, {"data": existing, "additional_data": {}})
            result = pipedrive_fields.ensure_person_fields(adapter, "token")

        self.assertEqual(result["errors"], [])
        self.assertEqual(result["reused"], ["Event Lead Interest Level", "Job Title"])
        self.assertEqual(
            result["created"], [label for label in ALL_LABELS if label != "Event Lead Interest Level"]
        )
        types = {call.kwargs["json"]["name"]: call.kwargs["json"]["field_type"] for call in mock_post.call_args_list}
        self.assertEqual(types["Event Lead Tags"], "set")
        self.assertEqual(types["Event Notes"], "text")
        self.assertEqual(types["Next Follow-up Date"], "date")
        # The missing "Hot" option is added, the existing ones keep their ids.
        sent_options = mock_put.call_args.kwargs["json"]["options"]
        self.assertIn({"id": 1, "label": "Cold"}, sent_options)
        self.assertIn({"label": "Hot"}, sent_options)
        self.assertEqual(result["field_map"]["event_lead_interest_level"]["options"]["Hot"], 3)
        self.assertEqual(result["field_map"]["job_title"]["key"], "job_title")

    def test_listing_failure_creates_nothing(self):
        adapter = self._adapter()
        with patch.object(pipedrive_fields.requests, "get", return_value=_resp(403, text="forbidden")), patch.object(
            pipedrive_fields.requests, "post"
        ) as mock_post:
            result = pipedrive_fields.ensure_person_fields(adapter, "token")
        mock_post.assert_not_called()
        self.assertEqual(result["field_map"], {})
        self.assertTrue(result["errors"])

    def _push(self, lead, adapter, post_side_effect):
        def fake_get(url, **kw):
            return _resp(200, {"data": {"items": []}})

        with patch.object(pipedrive_service, "get_valid_access_token", return_value=("token", None)), patch.object(
            pipedrive_service.requests, "get", side_effect=fake_get
        ), patch.object(pipedrive_service.requests, "post", side_effect=post_side_effect) as mock_post:
            ok, err = pipedrive_service.push_lead_to_pipedrive(adapter, lead)
        return ok, err, mock_post

    def test_push_creates_the_person_with_every_event_field(self):
        lead = self._lead(company="")
        ok, err, mock_post = self._push(lead, self._adapter(PIPEDRIVE_MAP), [_resp(201, {"data": {"id": 77}})])

        self.assertTrue(ok, err)
        body = mock_post.call_args.kwargs["json"]
        self.assertEqual(body["name"], "Asha K")
        self.assertEqual(body["k_source"], "Pana Outbound")
        self.assertEqual(body["k_event"], "Pana Summit 2026")
        self.assertEqual(body["k_interest"], 3)
        self.assertEqual(body["k_tags"], "11,18")
        self.assertEqual(body["k_follow"], "2026-07-01")
        self.assertEqual(body["k_linkedin"], "https://linkedin.com/in/asha")
        self.assertEqual(body["k_url"], self._lead_url(lead))
        self.assertEqual(body["job_title"], "CTO")
        self.assertEqual(get_crm_id_for_provider(lead, "pipedrive"), "77")

    def test_rejected_custom_fields_do_not_cost_the_standard_fields(self):
        lead = self._lead(company="")
        ok, err, mock_post = self._push(
            lead,
            self._adapter(PIPEDRIVE_MAP),
            [_resp(400, text="bad option"), _resp(201, {"data": {"id": 78}})],
        )

        self.assertTrue(ok, err)
        retried = mock_post.call_args_list[-1].kwargs["json"]
        self.assertEqual(retried["name"], "Asha K")
        self.assertNotIn("k_interest", retried)


# ---------------------------------------------------------------------------
# Zoho CRM
# ---------------------------------------------------------------------------

ZOHO_MAP = {
    "lead_source": {"name": "Lead_Source", "type": "picklist", "options": {"Pana Outbound": "Pana Outbound"}},
    "event_name": {"name": "Event_Name", "type": "text", "length": 255, "options": {}},
    "event_lead_interest_level": {
        "name": "Event_Lead_Interest_Level", "type": "picklist", "options": {"Hot": "Hot", "Warm": "Warm"},
    },
    "event_lead_tags": {
        "name": "Event_Lead_Tags", "type": "multiselectpicklist", "options": {"Sponsor": "Sponsor", "VIP": "VIP"},
    },
    "event_conversation_notes": {"name": "Event_Conversation_Notes", "type": "textarea", "options": {}},
    "next_follow_up_date": {"name": "Next_Follow_up_Date", "type": "datetime", "options": {}},
    "linkedin_profile": {"name": "LinkedIn_Profile", "type": "website", "options": {}},
    "pana_lead_url": {"name": "Pana_Lead_URL", "type": "website", "options": {}},
}


class ZohoEventFieldTests(CrmEventFieldsBase):
    provider_key = "zoho-crm"

    def _adapter(self, field_map=None):
        config = {"api_domain": "https://www.zohoapis.com"}
        if field_map is not None:
            config[zoho_crm_fields.CONFIG_KEY] = field_map
        return ZohoCRMOAuthAdapter(self._connection(config=config))

    def test_provisioning_reuses_lead_source_and_creates_the_rest(self):
        lead_source = {
            "id": "f1", "api_name": "Lead_Source", "field_label": "Lead Source", "data_type": "picklist",
            "pick_list_values": [{"id": "p1", "display_value": "Web", "actual_value": "Web"}],
        }
        created = [
            {"id": f"c{i}", "api_name": spec["label"].replace(" ", "_").replace("-", "_"),
             "field_label": spec["label"], "data_type": zoho_crm_fields._KIND_TO_TYPE[spec["kind"]],
             "pick_list_values": [{"display_value": t, "actual_value": t} for t in spec["options"]]}
            for i, spec in enumerate(crm_fields.FIELD_SPECS) if spec["key"] != "lead_source"
        ]
        listings = iter([[lead_source], [lead_source, *created]])

        adapter = self._adapter()
        with patch.object(zoho_crm_fields.requests, "get", side_effect=lambda *a, **k: _resp(
            200, {"fields": next(listings)}
        )), patch.object(zoho_crm_fields.requests, "post") as mock_post, patch.object(
            zoho_crm_fields.requests, "patch", return_value=_resp(200, {})
        ) as mock_patch:
            mock_post.return_value = _resp(201, {"fields": [{"code": "SUCCESS", "details": {"id": "x"}}]})
            result = zoho_crm_fields.ensure_contact_fields(adapter, "token")

        self.assertEqual(result["errors"], [])
        self.assertEqual(result["reused"], ["Lead Source"])
        self.assertEqual(result["created"], [label for label in ALL_LABELS if label != "Lead Source"])
        bodies = {c.kwargs["json"]["fields"][0]["field_label"]: c.kwargs["json"]["fields"][0] for c in mock_post.call_args_list}
        self.assertEqual(bodies["Event Lead Tags"]["data_type"], "multiselectpicklist")
        self.assertEqual(bodies["Event Notes"]["textarea"], {"type": "large"})
        self.assertEqual(bodies["LinkedIn Profile"]["data_type"], "website")
        # "Pana Outbound" joins Zoho's own Lead Source picklist, existing values kept.
        values = mock_patch.call_args.kwargs["json"]["fields"][0]["pick_list_values"]
        self.assertIn({"id": "p1", "display_value": "Web", "actual_value": "Web"}, values)
        self.assertIn({"display_value": "Pana Outbound", "actual_value": "Pana Outbound"}, values)
        self.assertEqual(result["field_map"]["lead_source"]["name"], "Lead_Source")
        self.assertEqual(result["field_map"]["lead_source"]["options"]["Pana Outbound"], "Pana Outbound")
        self.assertEqual(result["field_map"]["event_name"]["name"], "Event_Name")

    def test_push_drops_only_the_field_zoho_rejects(self):
        lead = self._lead()
        create_calls = []

        def fake_post(url, **kw):
            create_calls.append(kw["json"]["data"][0])
            if len(create_calls) == 1:
                return _resp(200, {"data": [{
                    "code": "INVALID_DATA", "status": "error", "message": "invalid data",
                    "details": {"api_name": "Event_Lead_Tags"},
                }]})
            return _resp(201, {"data": [{"code": "SUCCESS", "status": "success", "details": {"id": "z-1"}}]})

        with patch.object(zohocrmservice, "get_valid_access_token", return_value=("token", None)), patch.object(
            zohocrmservice.requests, "get", return_value=_resp(204)
        ), patch.object(zohocrmservice.requests, "post", side_effect=fake_post):
            ok, err = zohocrmservice.push_lead_to_zoho(self._adapter(ZOHO_MAP), lead)

        self.assertTrue(ok, err)
        first, retried = create_calls
        self.assertEqual(first["Event_Lead_Tags"], ["Sponsor", "VIP"])
        self.assertEqual(first["Event_Lead_Interest_Level"], "Hot")
        self.assertEqual(first["Next_Follow_up_Date"], "2026-07-01T09:30:00+00:00")
        self.assertEqual(first["Lead_Source"], "Pana Outbound")
        self.assertEqual(first["Pana_Lead_URL"], self._lead_url(lead))
        self.assertNotIn("Event_Lead_Tags", retried)
        self.assertEqual(retried["Event_Name"], "Pana Summit 2026")
        self.assertEqual(retried["Email"], "asha@example.com")
        self.assertEqual(get_crm_id_for_provider(lead, "zoho-crm"), "z-1")


# ---------------------------------------------------------------------------
# Microsoft Dynamics 365
# ---------------------------------------------------------------------------

DYNAMICS_MAP = {
    "lead_source": {"name": "leadsourcecode", "type": "PicklistType", "options": {"Pana Outbound": 9}},
    "event_name": {"name": "cr8_panaeventname", "type": "StringType", "max_length": 255, "options": {}},
    "event_lead_interest_level": {
        "name": "cr8_panainterestlevel", "type": "PicklistType", "options": {"Hot": 100000002},
    },
    "event_lead_tags": {
        "name": "cr8_panaleadtags", "type": "MultiSelectPicklistType",
        "options": {"Sponsor": 100000001, "VIP": 100000007},
    },
    "event_conversation_notes": {"name": "cr8_panaconversationnotes", "type": "MemoType", "options": {}},
    "next_follow_up_date": {"name": "cr8_pananextfollowup", "type": "DateTimeType", "options": {}},
    "linkedin_profile": {"name": "cr8_panalinkedinprofile", "type": "StringType", "max_length": 500, "options": {}},
    "pana_lead_url": {"name": "cr8_panaleadurl", "type": "StringType", "max_length": 500, "options": {}},
}


class DynamicsEventFieldTests(CrmEventFieldsBase):
    provider_key = "microsoft-dynamics-365"

    def _adapter(self, field_map=None):
        config = {"resource_url": "https://acme.crm.dynamics.com"}
        if field_map is not None:
            config[dynamics_fields.CONFIG_KEY] = field_map
        return MicrosoftDynamics365OAuthAdapter(self._connection(config=config))

    def test_provisioning_creates_columns_with_the_publisher_prefix(self):
        state = {"published": False}
        lead_source = {
            "LogicalName": "leadsourcecode",
            "DisplayName": {"UserLocalizedLabel": {"Label": "Lead Source"}},
            "AttributeTypeName": {"Value": "PicklistType"},
            "IsValidForUpdate": True,
        }

        def created_attributes():
            rows = []
            for spec in crm_fields.FIELD_SPECS:
                if spec["key"] == "lead_source":
                    continue
                kind = spec["kind"]
                type_name = {
                    crm_fields.TEXT: "StringType", crm_fields.URL: "StringType", crm_fields.LONG_TEXT: "MemoType",
                    crm_fields.DATETIME: "DateTimeType", crm_fields.SELECT: "PicklistType",
                    crm_fields.MULTISELECT: "MultiSelectPicklistType",
                }[kind]
                rows.append({
                    "LogicalName": f"cr8_{dynamics_fields.SCHEMA_SUFFIX[spec['key']].lower()}",
                    "DisplayName": {"UserLocalizedLabel": {"Label": spec["label"]}},
                    "AttributeTypeName": {"Value": type_name},
                    "IsValidForUpdate": True,
                })
            return rows

        def options(*pairs):
            return {"Options": [{"Value": v, "Label": {"UserLocalizedLabel": {"Label": t}}} for t, v in pairs]}

        def fake_get(url, **kw):
            if url.endswith("/solutions"):
                return _resp(200, {"value": [{"publisherid": {"customizationprefix": "cr8"}}]})
            if url.endswith("PicklistAttributeMetadata") and "MultiSelect" not in url:
                rows = [{"LogicalName": "leadsourcecode", "OptionSet": options(("Web", 1))}]
                if state["published"]:
                    rows = [
                        {"LogicalName": "leadsourcecode", "OptionSet": options(("Web", 1), ("Pana Outbound", 9))},
                        {"LogicalName": "cr8_panainterestlevel",
                         "OptionSet": options(("Cold", 100000000), ("Warm", 100000001), ("Hot", 100000002))},
                    ]
                return _resp(200, {"value": rows})
            if url.endswith("MultiSelectPicklistAttributeMetadata"):
                rows = []
                if state["published"]:
                    rows = [{"LogicalName": "cr8_panaleadtags", "OptionSet": options(("VIP", 100000007))}]
                return _resp(200, {"value": rows})
            if url.endswith("AttributeMetadata"):
                return _resp(200, {"value": []})
            rows = [lead_source] + (created_attributes() if state["published"] else [])
            return _resp(200, {"value": rows})

        def fake_post(url, **kw):
            if url.endswith("/PublishXml"):
                state["published"] = True
            return _resp(204)

        adapter = self._adapter()
        with patch.object(dynamics_fields.requests, "get", side_effect=fake_get), patch.object(
            dynamics_fields.requests, "post", side_effect=fake_post
        ) as mock_post:
            result = dynamics_fields.ensure_contact_attributes(adapter, "token")

        self.assertEqual(result["errors"], [])
        self.assertEqual(result["reused"], ["Lead Source"])
        self.assertEqual(result["created"], [label for label in ALL_LABELS if label != "Lead Source"])
        bodies = [c.kwargs["json"] for c in mock_post.call_args_list if c.args[0].endswith("/Attributes")]
        self.assertTrue(all(body["SchemaName"].startswith("cr8_Pana") for body in bodies))
        by_label = {b["DisplayName"]["LocalizedLabels"][0]["Label"]: b for b in bodies}
        self.assertEqual(
            by_label["Event Lead Tags"]["@odata.type"], "Microsoft.Dynamics.CRM.MultiSelectPicklistAttributeMetadata"
        )
        self.assertEqual(by_label["LinkedIn Profile"]["FormatName"], {"Value": "Url"})
        # Dynamics' own Lead Source choice gains a "Pana Outbound" option.
        insert = [c.kwargs["json"] for c in mock_post.call_args_list if c.args[0].endswith("/InsertOptionValue")]
        self.assertEqual(insert[0]["AttributeLogicalName"], "leadsourcecode")
        self.assertEqual(insert[0]["Label"]["LocalizedLabels"][0]["Label"], "Pana Outbound")
        self.assertEqual(result["field_map"]["lead_source"]["options"]["Pana Outbound"], 9)
        self.assertEqual(result["field_map"]["event_lead_interest_level"]["options"]["Hot"], 100000002)

    def test_push_links_the_account_and_sends_every_event_field(self):
        lead = self._lead(company="Acme Corp")
        posts = []

        def fake_get(url, **kw):
            return _resp(200, {"value": []})

        def fake_post(url, **kw):
            posts.append((url, kw["json"]))
            if url.endswith("/accounts"):
                return _resp(201, {"accountid": "acc-1"})
            return _resp(201, {"contactid": "con-1"})

        with patch.object(
            microsoft_dynamics_365_service, "get_valid_access_token", return_value=("token", None)
        ), patch.object(microsoft_dynamics_365_service.requests, "get", side_effect=fake_get), patch.object(
            microsoft_dynamics_365_service.requests, "post", side_effect=fake_post
        ):
            ok, err = microsoft_dynamics_365_service.push_lead_to_dynamics(self._adapter(DYNAMICS_MAP), lead)

        self.assertTrue(ok, err)
        self.assertEqual(posts[0], ("https://acme.crm.dynamics.com/api/data/v9.2/accounts", {"name": "Acme Corp"}))
        contact = posts[-1][1]
        self.assertEqual(contact["parentcustomerid_account@odata.bind"], "/accounts(acc-1)")
        self.assertEqual(contact["jobtitle"], "CTO")
        self.assertEqual(contact["leadsourcecode"], 9)
        self.assertEqual(contact["cr8_panainterestlevel"], 100000002)
        self.assertEqual(contact["cr8_panaleadtags"], "100000001,100000007")
        self.assertEqual(contact["cr8_pananextfollowup"], "2026-07-01T09:30:00Z")
        self.assertEqual(contact["cr8_panaleadurl"], self._lead_url(lead))
        self.assertEqual(get_crm_id_for_provider(lead, "microsoft-dynamics-365"), "con-1")

    def test_email_search_escapes_quotes(self):
        lead = self._lead(email="o'brien@example.com", company="")
        with patch.object(
            microsoft_dynamics_365_service, "get_valid_access_token", return_value=("token", None)
        ), patch.object(
            microsoft_dynamics_365_service.requests, "get", return_value=_resp(200, {"value": [{"contactid": "c9"}]})
        ) as mock_get, patch.object(
            microsoft_dynamics_365_service.requests, "patch", return_value=_resp(204)
        ):
            ok, err = microsoft_dynamics_365_service.push_lead_to_dynamics(self._adapter(DYNAMICS_MAP), lead)

        self.assertTrue(ok, err)
        self.assertEqual(
            mock_get.call_args.kwargs["params"]["$filter"], "emailaddress1 eq 'o''brien@example.com'"
        )

    def test_bulk_push_skips_a_lead_without_email(self):
        lead = self._lead(email="")
        with patch(
            "apps.integrations.services.credential_resolver.resolve_microsoft_dynamics_365_auth",
            return_value=self._adapter(DYNAMICS_MAP),
        ), patch.object(microsoft_dynamics_365_service, "get_valid_access_token", return_value=("token", None)):
            result = microsoft_dynamics_365_service.push_leads_to_microsoft_dynamics_365(
                self.workspace.id, [str(lead.id)], user=self.user
            )

        self.assertEqual((result["pushed"], result["failed"], result["skipped"]), (0, 0, 1))
        self.assertEqual(result["results"][0]["skip_reason"], "no_email")
        self.assertEqual(result["message"], "1 skipped (no email).")
        self.assertIn("Microsoft Dynamics 365", result["results"][0]["error"])


# ---------------------------------------------------------------------------
# Salesforce
# ---------------------------------------------------------------------------

def _salesforce_map():
    per_object = {
        "lead_source": {"name": "LeadSource", "type": "picklist", "restricted": False, "options": {"Web": "Web"}},
        "event_name": {"name": "Event_Name__c", "type": "string", "length": 255, "options": {}},
        "event_lead_interest_level": {
            "name": "Event_Lead_Interest_Level__c", "type": "picklist", "restricted": False, "options": {"Hot": "Hot"},
        },
        "event_lead_tags": {
            "name": "Event_Lead_Tags__c", "type": "multipicklist", "restricted": False,
            "options": {"Sponsor": "Sponsor", "VIP": "VIP"},
        },
        "event_conversation_notes": {"name": "Event_Conversation_Notes__c", "type": "textarea", "length": 32768, "options": {}},
        "next_follow_up_date": {"name": "Next_Follow_up_Date__c", "type": "datetime", "options": {}},
        "linkedin_profile": {"name": "LinkedIn_Profile__c", "type": "url", "length": 255, "options": {}},
        "pana_lead_url": {"name": "Pana_Lead_URL__c", "type": "url", "length": 255, "options": {}},
    }
    return {
        salesforce_fields.map_key(sf_object, key): entry
        for sf_object in salesforce_fields.OBJECTS
        for key, entry in per_object.items()
    }


class SalesforceEventFieldTests(CrmEventFieldsBase):
    provider_key = "salesforce"

    def _adapter(self, field_map=None):
        config = {"salesforce_user_id": "005user"}
        if field_map is not None:
            config[salesforce_fields.CONFIG_KEY] = field_map
        return SalesforceOAuthAdapter(
            self._connection(credentials={"instance_url": "https://acme.my.salesforce.com"}, config=config)
        )

    def test_provisioning_creates_fields_on_both_objects_and_grants_access(self):
        state = {"granted": False}
        lead_source = {
            "name": "LeadSource", "label": "Lead Source", "type": "picklist", "updateable": True,
            "createable": True, "restrictedPicklist": False, "picklistValues": [{"value": "Web", "label": "Web"}],
        }
        type_of = {
            crm_fields.TEXT: "string", crm_fields.URL: "url", crm_fields.LONG_TEXT: "textarea",
            crm_fields.DATETIME: "datetime", crm_fields.SELECT: "picklist", crm_fields.MULTISELECT: "multipicklist",
        }
        granted = [
            {"name": salesforce_fields.API_NAMES[spec["key"]], "label": spec["label"], "type": type_of[spec["kind"]],
             "updateable": True, "createable": True}
            for spec in crm_fields.FIELD_SPECS if spec["key"] != "lead_source"
        ]

        def fake_get(url, **kw):
            if url.endswith("/describe"):
                return _resp(200, {"fields": [lead_source] + (granted if state["granted"] else [])})
            return _resp(200, {"records": []})  # no Pana Outbound permission set yet

        def fake_post(url, **kw):
            if url.endswith("/sobjects/PermissionSet"):
                return _resp(201, {"id": "0PS1"})
            if url.endswith("/sobjects/PermissionSetAssignment"):
                state["granted"] = True
            return _resp(201, {"id": "x"})

        adapter = self._adapter()
        with patch.object(salesforce_fields.requests, "get", side_effect=fake_get), patch.object(
            salesforce_fields.requests, "post", side_effect=fake_post
        ) as mock_post:
            result = salesforce_fields.ensure_fields(adapter, "token")

        self.assertEqual(result["errors"], [])
        self.assertEqual(result["reused"], ["Lead Lead Source", "Contact Lead Source"])
        self.assertEqual(len(result["created"]), 14)
        creates = [c.kwargs["json"] for c in mock_post.call_args_list if c.args[0].endswith("/tooling/sobjects/CustomField")]
        self.assertIn("Lead.Event_Lead_Tags__c", [c["FullName"] for c in creates])
        self.assertIn("Contact.Event_Lead_Tags__c", [c["FullName"] for c in creates])
        tags = next(c for c in creates if c["FullName"] == "Lead.Event_Lead_Tags__c")["Metadata"]
        self.assertEqual(tags["type"], "MultiselectPicklist")
        # Every created field is granted to the connected user.
        grants = [c.kwargs["json"] for c in mock_post.call_args_list if c.args[0].endswith("/sobjects/FieldPermissions")]
        self.assertEqual(len(grants), 14)
        self.assertTrue(all(g["ParentId"] == "0PS1" and g["PermissionsEdit"] for g in grants))
        assignment = next(
            c.kwargs["json"] for c in mock_post.call_args_list if c.args[0].endswith("/PermissionSetAssignment")
        )
        self.assertEqual(assignment, {"PermissionSetId": "0PS1", "AssigneeId": "005user"})
        self.assertEqual(result["field_map"]["Lead.lead_source"]["name"], "LeadSource")
        self.assertEqual(result["field_map"]["Contact.event_name"]["name"], "Event_Name__c")

    def test_push_creates_a_salesforce_lead_when_none_exists(self):
        lead = self._lead(company="Acme Corp", last_name="")
        with patch.object(salesforce_service, "get_valid_access_token", return_value=("token", None)), patch.object(
            salesforce_service.requests, "get", return_value=_resp(200, {"records": [], "done": True})
        ), patch.object(salesforce_service.requests, "post", return_value=_resp(201, {"id": "00Qnew"})) as mock_post:
            ok, err = salesforce_service.push_lead_to_salesforce(self._adapter(_salesforce_map()), lead)

        self.assertTrue(ok, err)
        self.assertTrue(mock_post.call_args.args[0].endswith("/sobjects/Lead"))
        body = mock_post.call_args.kwargs["json"]
        self.assertEqual(body["LastName"], "Unknown")
        self.assertEqual(body["Company"], "Acme Corp")
        self.assertEqual(body["Title"], "CTO")
        # Unrestricted standard picklist takes "Pana Outbound" though it does not list it.
        self.assertEqual(body["LeadSource"], "Pana Outbound")
        self.assertEqual(body["Event_Lead_Tags__c"], "Sponsor;VIP")
        self.assertEqual(body["Event_Lead_Interest_Level__c"], "Hot")
        self.assertEqual(body["Next_Follow_up_Date__c"], "2026-07-01T09:30:00Z")
        self.assertEqual(body["LinkedIn_Profile__c"], "https://linkedin.com/in/asha")
        self.assertEqual(get_crm_id_for_provider(lead, "salesforce"), "00Qnew")

    def test_push_updates_a_contact_found_by_email_and_drops_a_rejected_field(self):
        lead = self._lead(company="Acme Corp")
        bodies = []

        def fake_patch(url, **kw):
            bodies.append((url, kw["json"]))
            if len(bodies) == 1:
                return _resp(400, [{"errorCode": "INVALID_FIELD", "fields": ["Event_Lead_Tags__c"], "message": "x"}])
            return _resp(204)

        with patch.object(salesforce_service, "get_valid_access_token", return_value=("token", None)), patch.object(
            salesforce_service.requests, "get", return_value=_resp(200, {"records": [{"Id": "003abc"}], "done": True})
        ) as mock_get, patch.object(salesforce_service.requests, "patch", side_effect=fake_patch):
            ok, err = salesforce_service.push_lead_to_salesforce(self._adapter(_salesforce_map()), lead)

        self.assertTrue(ok, err)
        self.assertIn("FROM Contact WHERE Email = 'asha@example.com'", mock_get.call_args_list[0].kwargs["params"]["q"])
        url, retried = bodies[-1]
        self.assertTrue(url.endswith("/sobjects/Contact/003abc"))
        self.assertNotIn("Event_Lead_Tags__c", retried)
        self.assertEqual(retried["Event_Name__c"], "Pana Summit 2026")
        # A Contact's company is its Account, not a text field.
        self.assertNotIn("Company", retried)
        self.assertEqual(get_crm_id_for_provider(lead, "salesforce"), "003abc")

    def test_restricted_picklist_never_gets_an_unlisted_value(self):
        field_map = _salesforce_map()
        field_map["Lead.lead_source"]["restricted"] = True
        payload = salesforce_fields.custom_fields_for_lead(self._lead(), field_map, "Lead")
        self.assertNotIn("LeadSource", payload)

    def test_bulk_push_reports_each_lead(self):
        pushed = self._lead()
        no_email = self._lead(email="", first_name="Bo", display_name="Bo")
        with patch(
            "apps.integrations.services.credential_resolver.resolve_salesforce_auth",
            return_value=self._adapter(_salesforce_map()),
        ), patch.object(salesforce_service, "get_valid_access_token", return_value=("token", None)), patch.object(
            salesforce_service.requests, "get", return_value=_resp(200, {"records": [], "done": True})
        ), patch.object(salesforce_service.requests, "post", return_value=_resp(201, {"id": "00Qbulk"})):
            result = salesforce_service.push_leads_to_salesforce(
                self.workspace.id, [str(pushed.id), str(no_email.id)], user=self.user
            )

        self.assertEqual((result["pushed"], result["failed"], result["skipped"]), (1, 0, 1))
        self.assertIn("Salesforce", result["message"])
        self.assertTrue(pushed.activities.filter(action="crm_pushed").exists())
