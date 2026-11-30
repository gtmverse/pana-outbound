"""
Event fields read back from Pipedrive, Salesforce, Zoho CRM and Dynamics 365
(sync and webhooks), the Dynamics webhook itself, and the provision-fields
endpoints.
"""

from datetime import datetime, timezone as dt_timezone
from unittest.mock import MagicMock, patch

from rest_framework.test import APIRequestFactory, force_authenticate

from apps.integrations.api import microsoft_dynamics_365 as dynamics_api
from apps.integrations.api import zohocrm as zoho_api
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
from apps.integrations.services.credential_resolver import MicrosoftDynamics365OAuthAdapter
from apps.integrations.services.crm_sync.adapters.pipedrive import PipedriveCrmSyncAdapter
from apps.integrations.services.crm_sync.adapters.salesforce import SalesforceCrmSyncAdapter
from apps.integrations.tests.test_crm_event_fields import (
    DYNAMICS_MAP,
    PIPEDRIVE_MAP,
    ZOHO_MAP,
    CrmEventFieldsBase,
    _resp,
    _salesforce_map,
)
from apps.leads.models import Lead


def _assert_event_fields(test, lead, *, interest="hot", tags=("Sponsor", "VIP")):
    lead.refresh_from_db()
    test.assertEqual(lead.event_interest_level, interest)
    titles = [t["title"] if isinstance(t, dict) else t for t in lead.tags]
    test.assertEqual(sorted(titles), sorted(tags))


class ExtractionTests(CrmEventFieldsBase):
    provider_key = "pipedrive"

    def test_pipedrive_v1_record(self):
        custom = pipedrive_fields.extract_custom_values(
            {
                "k_interest": "3",
                "k_tags": "11,18",
                "k_notes": "Call back after lunch",
                "k_follow": "2026-08-01",
                "k_linkedin": "https://linkedin.com/in/x",
            },
            PIPEDRIVE_MAP,
        )
        self.assertEqual(custom["event_lead_interest_level"], "Hot")
        self.assertEqual(custom["event_lead_tags"], ["Sponsor", "VIP"])
        self.assertEqual(custom["event_conversation_notes"], "Call back after lunch")
        self.assertEqual(custom["next_follow_up_date"], "2026-08-01")
        self.assertEqual(custom["linkedin_profile"], "https://linkedin.com/in/x")

    def test_pipedrive_v2_webhook_record(self):
        custom = pipedrive_fields.extract_custom_values(
            {
                "custom_fields": {
                    "k_interest": {"type": "enum", "id": 2},
                    "k_tags": {"type": "set", "values": [{"id": 18}]},
                    "k_notes": {"type": "text", "value": "From v2"},
                }
            },
            PIPEDRIVE_MAP,
        )
        self.assertEqual(custom["event_lead_interest_level"], "Warm")
        self.assertEqual(custom["event_lead_tags"], ["VIP"])
        self.assertEqual(custom["event_conversation_notes"], "From v2")

    def test_salesforce_record(self):
        custom = salesforce_fields.extract_custom_values(
            {
                "attributes": {"type": "Contact"},
                "Event_Lead_Interest_Level__c": "Hot",
                "Event_Lead_Tags__c": "Sponsor;VIP",
                "Next_Follow_up_Date__c": "2026-08-01T10:00:00.000+0000",
            },
            _salesforce_map(),
        )
        self.assertEqual(custom["event_lead_interest_level"], "Hot")
        self.assertEqual(custom["event_lead_tags"], ["Sponsor", "VIP"])
        self.assertEqual(custom["next_follow_up_date"], "2026-08-01T10:00:00.000+0000")

    def test_zoho_record(self):
        custom = zoho_crm_fields.extract_custom_values(
            {"Event_Lead_Interest_Level": "Warm", "Event_Lead_Tags": ["VIP"]}, ZOHO_MAP
        )
        self.assertEqual(custom["event_lead_interest_level"], "Warm")
        self.assertEqual(custom["event_lead_tags"], ["VIP"])

    def test_dynamics_record(self):
        custom = dynamics_fields.extract_custom_values(
            {"cr8_panainterestlevel": 100000002, "cr8_panaleadtags": "100000001,100000007"}, DYNAMICS_MAP
        )
        self.assertEqual(custom["event_lead_interest_level"], "Hot")
        self.assertEqual(custom["event_lead_tags"], ["Sponsor", "VIP"])

    def test_missing_fields_say_nothing(self):
        custom = pipedrive_fields.extract_custom_values({"name": "Asha"}, PIPEDRIVE_MAP)
        self.assertEqual(custom["event_lead_interest_level"], "")
        self.assertEqual(custom["event_lead_tags"], [])
        self.assertEqual(custom["next_follow_up_date"], "")


class PipedriveInboundTests(CrmEventFieldsBase):
    provider_key = "pipedrive"

    def setUp(self):
        super().setUp()
        self.connection = self._connection(
            config={"pipedrive_api_domain": "acme.pipedrive.com", pipedrive_fields.CONFIG_KEY: PIPEDRIVE_MAP}
        )

    def test_sync_hook_reads_event_fields_back(self):
        lead = self._lead(event_interest_level="cold", tags=[], linkedin_url="", next_follow_up_date=None)
        hook = PipedriveCrmSyncAdapter().build_upsert_hook(self.connection)
        record = {
            "k_interest": "3", "k_tags": "11,18", "k_notes": "Met at booth", "k_follow": "2026-08-01",
            "k_linkedin": "https://linkedin.com/in/asha-k",
        }

        errors = hook([(lead, MagicMock(raw=record))])

        self.assertEqual(errors, [])
        _assert_event_fields(self, lead)
        self.assertEqual(lead.linkedin_url, "https://linkedin.com/in/asha-k")
        self.assertEqual(lead.next_follow_up_date.date().isoformat(), "2026-08-01")
        self.assertIn("Met at booth", list(lead.lead_notes.values_list("body", flat=True)))

    def test_sync_reads_the_job_title_even_before_fields_are_provisioned(self):
        self.connection.config = {"pipedrive_api_domain": "acme.pipedrive.com"}
        self.connection.save(update_fields=["config"])
        lead = self._lead(job_title="")
        hook = PipedriveCrmSyncAdapter().build_upsert_hook(self.connection)

        self.assertEqual(hook([(lead, MagicMock(raw={"job_title": "Head of Partnerships"}))]), [])
        lead.refresh_from_db()
        self.assertEqual(lead.job_title, "Head of Partnerships")

    def test_sync_reads_a_provisioned_job_title_field(self):
        field_map = dict(PIPEDRIVE_MAP, job_title={"key": "k_job", "type": "varchar", "options": {}})
        self.connection.config = {"pipedrive_api_domain": "acme.pipedrive.com", pipedrive_fields.CONFIG_KEY: field_map}
        self.connection.save(update_fields=["config"])
        lead = self._lead(job_title="CTO")
        hook = PipedriveCrmSyncAdapter().build_upsert_hook(self.connection)

        hook([(lead, MagicMock(raw={"k_job": "Chief Technology Officer"}))])
        lead.refresh_from_db()
        self.assertEqual(lead.job_title, "Chief Technology Officer")

    def test_webhook_updates_a_lead_pushed_to_pipedrive(self):
        # Captured in Pana and owned by HubSpot, pushed to Pipedrive too.
        lead = self._lead(
            event_interest_level="cold", tags=[], event_channel="hubspot", matched_crm_id="hs-1",
            raw_payload={"crm_links": {"pipedrive": {"id": "77"}}},
        )
        result = pipedrive_service.handle_person_webhook(
            self.workspace,
            {"meta": {"action": "updated"}, "current": {"id": 77, "name": "Asha K", "k_interest": "3", "k_tags": "11,18"}},
        )
        self.assertEqual(result["updated"], 1)
        _assert_event_fields(self, lead)

    def test_webhook_updates_the_job_title(self):
        lead = self._lead(job_title="CTO", matched_crm_id="77", event_channel="pipedrive")
        pipedrive_service.handle_person_webhook(
            self.workspace,
            {"meta": {"action": "updated"}, "current": {"id": 77, "name": "Asha K", "job_title": "CEO"}},
        )
        lead.refresh_from_db()
        self.assertEqual(lead.job_title, "CEO")


class SalesforceInboundTests(CrmEventFieldsBase):
    provider_key = "salesforce"

    def setUp(self):
        super().setUp()
        self.connection = self._connection(
            credentials={"instance_url": "https://acme.my.salesforce.com"},
            config={"salesforce_user_id": "005user", salesforce_fields.CONFIG_KEY: _salesforce_map()},
        )

    def test_sync_selects_event_fields_and_falls_back_without_them(self):
        queries = []

        def fake_get(url, **kw):
            queries.append(kw["params"]["q"])
            if len(queries) == 1:
                return _resp(400, [{"errorCode": "INVALID_FIELD"}], text="No such column 'Event_Name__c'")
            return _resp(200, {"records": [{"Id": "003a", "Email": "a@x.com", "LastName": "A"}], "done": True})

        with patch.object(salesforce_service, "get_valid_access_token", return_value=("token", None)), patch(
            "apps.integrations.services.crm_sync.adapters.salesforce.requests.get", side_effect=fake_get
        ):
            page = SalesforceCrmSyncAdapter().fetch_contacts_page(self.connection, cursor=None)

        self.assertIsNone(page.error)
        self.assertEqual(len(page.records), 1)
        self.assertIn("Event_Name__c", queries[0])
        self.assertIn("Event_Lead_Tags__c", queries[0])
        self.assertNotIn("Event_Name__c", queries[1])

    def test_sync_hook_reads_lead_and_contact_fields(self):
        lead = self._lead(event_interest_level="cold", tags=[])
        hook = SalesforceCrmSyncAdapter().build_upsert_hook(self.connection)
        record = {"attributes": {"type": "Lead"}, "Id": "00Qa", "Event_Lead_Interest_Level__c": "Hot",
                  "Event_Lead_Tags__c": "Sponsor;VIP"}
        self.assertEqual(hook([(lead, MagicMock(raw=record))]), [])
        _assert_event_fields(self, lead)

    def test_outbound_message_reads_the_event_fields_from_the_record(self):
        lead = self._lead(
            event_interest_level="cold", tags=[], event_channel="hubspot", matched_crm_id="hs-1",
            raw_payload={"crm_links": {"salesforce": {"id": "003abc"}}},
        )
        xml = """<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
  xmlns:out="http://soap.sforce.com/2005/09/outbound" xmlns:sf="urn:sobject.enterprise.soap.sforce.com">
  <soapenv:Body>
    <out:notifications>
      <out:OrganizationId>00Dorg</out:OrganizationId>
      <out:Notification>
        <out:Id>n1</out:Id>
        <out:sObject><sf:Id>003abc</sf:Id><sf:FirstName>Asha</sf:FirstName></out:sObject>
      </out:Notification>
    </out:notifications>
  </soapenv:Body>
</soapenv:Envelope>"""
        record = {
            "Id": "003abc", "Account": {"Name": "Acme Global"},
            "Event_Lead_Interest_Level__c": "Hot", "Event_Lead_Tags__c": "Sponsor;VIP",
        }
        with patch.object(
            salesforce_service.requests, "get", return_value=_resp(200, {"records": [record]})
        ) as mock_get:
            _, result = salesforce_service.handle_outbound_message(self.workspace, xml)

        self.assertEqual(result["updated"], 1)
        soql = mock_get.call_args.kwargs["params"]["q"]
        self.assertIn("Account.Name", soql)
        self.assertIn("Event_Lead_Tags__c", soql)
        self.assertIn("FROM Contact WHERE Id = '003abc'", soql)
        _assert_event_fields(self, lead)
        # A Contact's company is its account, which the message never carries.
        self.assertEqual(lead.company, "Acme Global")

    def test_outbound_message_still_reads_the_company_when_an_event_field_is_gone(self):
        lead = self._lead(company="", matched_crm_id="00Qlead", event_channel="salesforce")
        xml = """<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
  xmlns:out="http://soap.sforce.com/2005/09/outbound" xmlns:sf="urn:sobject.enterprise.soap.sforce.com">
  <soapenv:Body><out:notifications><out:OrganizationId>00Dorg</out:OrganizationId>
    <out:Notification><out:Id>n2</out:Id><out:sObject><sf:Id>00Qlead</sf:Id></out:sObject></out:Notification>
  </out:notifications></soapenv:Body>
</soapenv:Envelope>"""
        responses = [
            _resp(400, [{"errorCode": "INVALID_FIELD"}], text="No such column"),
            _resp(200, {"records": [{"Id": "00Qlead", "Company": "Beta Labs"}]}),
        ]
        with patch.object(salesforce_service.requests, "get", side_effect=responses) as mock_get:
            salesforce_service.handle_outbound_message(self.workspace, xml)

        self.assertEqual(
            mock_get.call_args.kwargs["params"]["q"],
            "SELECT Id, Company FROM Lead WHERE Id = '00Qlead' LIMIT 1",
        )
        lead.refresh_from_db()
        self.assertEqual(lead.company, "Beta Labs")


class ZohoInboundTests(CrmEventFieldsBase):
    provider_key = "zoho-crm"

    def setUp(self):
        super().setUp()
        self.connection = self._connection(
            config={"api_domain": "https://www.zohoapis.com", zoho_crm_fields.CONFIG_KEY: ZOHO_MAP}
        )

    def test_sync_reads_event_fields_and_never_pushes_back(self):
        contact = {
            "id": "z1", "Email": "new@example.com", "First_Name": "Ravi", "Last_Name": "S",
            "Event_Lead_Interest_Level": "Hot", "Event_Lead_Tags": ["Sponsor", "VIP"],
        }
        with patch.object(zohocrmservice, "get_valid_access_token", return_value=("token", None)), patch.object(
            zohocrmservice.requests, "get", return_value=_resp(200, {"data": [contact], "info": {}})
        ) as mock_get, patch.object(zohocrmservice, "push_lead_to_zoho") as mock_push:
            result = zohocrmservice.sync_contacts_to_leads(self.workspace.id, self.event.id, self.user)

        self.assertEqual((result["created"], result["errors"]), (1, []))
        self.assertIn("Event_Lead_Tags", mock_get.call_args.kwargs["params"]["fields"])
        lead = Lead.objects.get(workspace=self.workspace, matched_crm_id="z1")
        _assert_event_fields(self, lead)
        mock_push.assert_not_called()

    def test_webhook_updates_a_lead_pushed_to_zoho(self):
        lead = self._lead(
            event_interest_level="cold", tags=[], event_channel="hubspot", matched_crm_id="hs-1",
            raw_payload={"crm_links": {"zoho-crm": {"id": "z9"}}},
        )
        record = {
            "id": "z9", "Email": "asha@example.com", "First_Name": "Asha", "Last_Name": "K", "Title": "CTO",
            "Phone": "", "Account_Name": "", "Event_Lead_Interest_Level": "Hot", "Event_Lead_Tags": ["Sponsor", "VIP"],
        }
        with patch.object(zohocrmservice, "get_valid_access_token", return_value=("token", None)), patch.object(
            zohocrmservice.requests, "get", return_value=_resp(200, {"data": [record]})
        ):
            result = zohocrmservice.handle_contact_webhook(self.workspace, {"ids": ["z9"]})

        self.assertEqual(result["updated"], 1)
        _assert_event_fields(self, lead)

    def test_lead_source_event_name_and_lead_url_are_never_read_back(self):
        field_map = dict(
            ZOHO_MAP,
            lead_source={"name": "Lead_Source", "type": "text", "options": {}},
            event_name={"name": "Event_Name", "type": "text", "options": {}},
        )
        self.connection.config = {"api_domain": "https://www.zohoapis.com", zoho_crm_fields.CONFIG_KEY: field_map}
        self.connection.save(update_fields=["config"])
        lead = self._lead(event_channel="zoho-crm", matched_crm_id="z3")
        source, event_name = lead.source, lead.event_name
        record = {
            "id": "z3", "Email": "asha@example.com", "First_Name": "Asha", "Last_Name": "K", "Title": "CTO",
            "Phone": "", "Account_Name": "", "Lead_Source": "Trade Show", "Event_Name": "Some Other Event",
            "Pana_Lead_URL": "https://elsewhere.test/x",
        }
        with patch.object(zohocrmservice, "get_valid_access_token", return_value=("token", None)), patch.object(
            zohocrmservice.requests, "get", return_value=_resp(200, {"data": [record]})
        ):
            zohocrmservice.handle_contact_webhook(self.workspace, {"ids": ["z3"]})

        lead.refresh_from_db()
        self.assertEqual((lead.source, lead.event_name, lead.event_id), (source, event_name, self.event.id))


class DynamicsInboundTests(CrmEventFieldsBase):
    provider_key = "microsoft-dynamics-365"

    def setUp(self):
        super().setUp()
        self.connection = self._connection(
            credentials={"webhook_secret": "s3cret"},
            config={"resource_url": "https://acme.crm.dynamics.com", dynamics_fields.CONFIG_KEY: DYNAMICS_MAP},
        )

    def _context(self, contact_id="con-1", message="Update"):
        return {"MessageName": message, "PrimaryEntityName": "contact", "PrimaryEntityId": contact_id}

    def test_webhook_with_a_wrong_key_is_rejected(self):
        lead = self._lead(event_interest_level="cold", raw_payload={"crm_links": {"microsoft-dynamics-365": {"id": "con-1"}}})
        with patch.object(microsoft_dynamics_365_service.requests, "get") as mock_get:
            response = microsoft_dynamics_365_service.handle_contact_event(
                self.connection, {"code": "wrong", "context": self._context()}
            )
        self.assertEqual(response.status_code, 401)
        mock_get.assert_not_called()
        lead.refresh_from_db()
        self.assertEqual(lead.event_interest_level, "cold")

    def test_webhook_applies_the_contact(self):
        lead = self._lead(
            event_interest_level="cold", tags=[], job_title="CTO",
            raw_payload={"crm_links": {"microsoft-dynamics-365": {"id": "con-1"}}},
        )
        contact = {
            "contactid": "con-1", "firstname": "Asha", "lastname": "K", "emailaddress1": "asha@example.com",
            "jobtitle": "VP Engineering", "cr8_panainterestlevel": 100000002, "cr8_panaleadtags": "100000001,100000007",
            "_parentcustomerid_value": "acc-1",
            "_parentcustomerid_value@OData.Community.Display.V1.FormattedValue": "Acme Global",
            "_parentcustomerid_value@Microsoft.Dynamics.CRM.lookuplogicalname": "account",
        }
        with patch.object(microsoft_dynamics_365_service.requests, "get", return_value=_resp(200, contact)) as mock_get:
            result = microsoft_dynamics_365_service.handle_contact_event(
                self.connection, {"code": "s3cret", "context": self._context()}
            )

        self.assertEqual(result["updated"], 1)
        self.assertIn("cr8_panaleadtags", mock_get.call_args.kwargs["params"]["$select"])
        _assert_event_fields(self, lead)
        self.assertEqual(lead.job_title, "VP Engineering")
        self.assertEqual(lead.company, "Acme Global")
        # The account name is asked for as a formatted value.
        self.assertIn("_parentcustomerid_value", mock_get.call_args.kwargs["params"]["$select"])
        self.assertIn("include-annotations", mock_get.call_args.kwargs["headers"]["Prefer"])

    def test_a_parent_contact_is_not_a_company(self):
        mapped = microsoft_dynamics_365_service.contact_properties_to_lead_data({
            "_parentcustomerid_value@OData.Community.Display.V1.FormattedValue": "Some Person",
            "_parentcustomerid_value@Microsoft.Dynamics.CRM.lookuplogicalname": "contact",
        })
        self.assertEqual(mapped["company"], "")

    def test_webhook_ignores_other_entities(self):
        result = microsoft_dynamics_365_service.handle_contact_event(
            self.connection,
            {"code": "s3cret", "context": {"MessageName": "Update", "PrimaryEntityName": "account", "PrimaryEntityId": "a"}},
        )
        self.assertEqual(result["status"], "ignored")

    def test_connector_carries_the_key_with_the_payload(self):
        from apps.integrations.providers.microsoft_dynamics_365.provider import MicrosoftDynamics365Connector

        request = APIRequestFactory().post("/webhook/?code=s3cret", self._context(), format="json")
        payload = MicrosoftDynamics365Connector().parse_webhook_payload(request)
        self.assertEqual(payload, {"context": self._context(), "code": "s3cret"})
        self.assertTrue(microsoft_dynamics_365_service.verify_dynamics_webhook_request(request, self.connection))

    def test_register_webhook_creates_the_endpoint_and_steps(self):
        adapter = MicrosoftDynamics365OAuthAdapter(self.connection)

        def fake_get(url, **kw):
            flt = (kw.get("params") or {}).get("$filter", "")
            if url.endswith("/sdkmessages"):
                return _resp(200, {"value": [{"sdkmessageid": "m-update" if "Update" in flt else "m-create"}]})
            if url.endswith("/sdkmessagefilters"):
                return _resp(200, {"value": [{"sdkmessagefilterid": "f-" + flt.rsplit(" ", 1)[-1]}]})
            return _resp(200, {"value": []})

        with patch.object(microsoft_dynamics_365_service, "get_valid_access_token", return_value=("token", None)), patch.object(
            microsoft_dynamics_365_service.requests, "get", side_effect=fake_get
        ), patch.object(
            microsoft_dynamics_365_service.requests, "post",
            side_effect=lambda url, **kw: _resp(201, {"serviceendpointid": "se-1"}) if url.endswith("/serviceendpoints") else _resp(204),
        ) as mock_post:
            ok, err = microsoft_dynamics_365_service.register_webhook(
                adapter, "https://api.pana.test/api/v1/integrations/webhooks/microsoft-dynamics-365/ws/"
            )

        self.assertTrue(ok, err)
        endpoint = mock_post.call_args_list[0].kwargs["json"]
        self.assertEqual((endpoint["contract"], endpoint["authtype"], endpoint["authvalue"]), (8, 5, "s3cret"))
        steps = [c.kwargs["json"] for c in mock_post.call_args_list[1:]]
        self.assertEqual(len(steps), 2)
        self.assertTrue(all(s["stage"] == 40 and s["mode"] == 1 for s in steps))
        self.assertEqual(steps[0]["eventhandler_serviceendpoint@odata.bind"], "/serviceendpoints(se-1)")
        self.connection.refresh_from_db()
        self.assertTrue(self.connection.config["auto_sync_configured"])

    def test_register_webhook_needs_a_public_https_url(self):
        ok, err = microsoft_dynamics_365_service.register_webhook(
            MicrosoftDynamics365OAuthAdapter(self.connection), "/api/v1/integrations/webhooks/x/"
        )
        self.assertFalse(ok)
        self.assertIn("https", err)

    def test_sync_reads_event_fields(self):
        contact = {
            "contactid": "con-5", "firstname": "Ravi", "lastname": "S", "emailaddress1": "ravi@example.com",
            "cr8_panainterestlevel": 100000002, "cr8_panaleadtags": "100000001,100000007",
            "_parentcustomerid_value@OData.Community.Display.V1.FormattedValue": "Ravi Corp",
            "_parentcustomerid_value@Microsoft.Dynamics.CRM.lookuplogicalname": "account",
        }
        with patch.object(microsoft_dynamics_365_service, "get_valid_access_token", return_value=("token", None)), patch.object(
            microsoft_dynamics_365_service.requests, "get", return_value=_resp(200, {"value": [contact]})
        ) as mock_get:
            result = microsoft_dynamics_365_service.sync_contacts_to_leads(self.workspace.id, self.event.id, self.user)

        self.assertEqual((result["created"], result["errors"]), (1, []))
        self.assertIn("cr8_panaleadtags", mock_get.call_args.args[0])
        synced = Lead.objects.get(workspace=self.workspace, matched_crm_id="con-5")
        _assert_event_fields(self, synced)
        self.assertEqual(synced.company, "Ravi Corp")


class ProvisionFieldsEndpointTests(CrmEventFieldsBase):
    provider_key = "zoho-crm"

    def _post(self, view, provider_patch, result):
        request = APIRequestFactory().post("/x/", {"workspace_id": str(self.workspace.id)}, format="json")
        force_authenticate(request, user=self.user)
        with patch(provider_patch, return_value=result):
            return view(request)

    def test_zoho_endpoint_reports_what_was_created(self):
        self._connection(config={"api_domain": "https://www.zohoapis.com"})
        with patch.object(zohocrmservice, "get_valid_access_token", return_value=("token", None)):
            response = self._post(
                zoho_api.zoho_provision_fields,
                "apps.integrations.services.zoho_crm_fields.provision",
                {"created": ["Event Name"], "reused": ["Lead Source"], "errors": [],
                 "field_map": {"event_name": {"name": "Event_Name"}}},
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["created"], ["Event Name"])
        self.assertEqual(response.data["fields"], {"event_name": "Event_Name"})

    def test_dynamics_endpoint_explains_a_permission_failure(self):
        self.provider_key = "microsoft-dynamics-365"
        self._connection(config={"resource_url": "https://acme.crm.dynamics.com"})
        with patch.object(microsoft_dynamics_365_service, "get_valid_access_token", return_value=("token", None)):
            response = self._post(
                dynamics_api.dynamics_provision_fields,
                "apps.integrations.services.dynamics_fields.provision",
                {"created": [], "reused": [], "errors": ["HTTP 403"], "field_map": {}},
            )
        self.assertEqual(response.status_code, 400)
        self.assertIn("System Customizer", response.data["hint"])

    def test_endpoint_needs_a_connection(self):
        request = APIRequestFactory().post("/x/", {"workspace_id": str(self.workspace.id)}, format="json")
        force_authenticate(request, user=self.user)
        response = zoho_api.zoho_provision_fields(request)
        self.assertEqual(response.status_code, 400)
        self.assertIn("not connected", response.data["error"])
