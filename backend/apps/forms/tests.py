"""Tests for forms API (public embed + workspace responses)."""
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.forms.models import Form, FormModule, FormStatus, FormSubmission
from apps.leads.models import Lead
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class FormsPublicApiTests(TestCase):
    """Anonymous public form detail + submit."""

    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user(email="forms-owner@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="Forms Workspace")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            is_active=True,
        )
        self.fields = [
            {"id": "f_email", "type": "email", "label": "Email", "required": True},
            {"id": "f_name", "type": "text", "label": "Full Name", "required": False},
        ]
        self.form = Form.objects.create(
            workspace=self.workspace,
            name="Signup",
            status=FormStatus.PUBLISHED,
            module=FormModule.LEADS,
            fields=self.fields,
            created_by=self.owner,
        )

    def test_public_submit_stores_attribution(self):
        url = f"/api/public/forms/{self.form.id}/submit/"
        resp = self.client.post(
            url,
            {
                "data": {"f_email": "utm@example.com", "f_name": "UTM User"},
                "attribution": {
                    "utm_source": "linkedin",
                    "utm_medium": "social",
                    "utm_campaign": "booth-q1",
                    "referrer": "https://customer.com/pricing",
                    "landing_url": f"https://app.example/f/{self.form.id}",
                    "is_embed": True,
                },
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        sub = FormSubmission.objects.get(form=self.form)
        self.assertEqual(sub.attribution.get("utm_source"), "linkedin")
        self.assertEqual(sub.attribution.get("utm_medium"), "social")
        self.assertTrue(sub.attribution.get("is_embed"))

    def test_public_submit_stores_ga4_utm_params(self):
        url = f"/api/public/forms/{self.form.id}/submit/"
        resp = self.client.post(
            url,
            {
                "data": {"f_email": "ga4@example.com"},
                "attribution": {
                    "utm_id": "camp-123",
                    "utm_creative_format": "video",
                    "utm_marketing_tactic": "retargeting",
                },
            },
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        sub = FormSubmission.objects.get(form=self.form)
        self.assertEqual(sub.attribution.get("utm_id"), "camp-123")
        self.assertEqual(sub.attribution.get("utm_creative_format"), "video")
        self.assertEqual(sub.attribution.get("utm_marketing_tactic"), "retargeting")

    def test_public_submit_creates_submission_without_auto_lead(self):
        url = f"/api/public/forms/{self.form.id}/submit/"
        resp = self.client.post(
            url,
            {"data": {"f_email": "alice@example.com", "f_name": "Alice"}},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        sub = FormSubmission.objects.get(form=self.form)
        self.assertFalse(sub.converted_to_lead)
        self.assertIsNone(sub.lead_id)

    def test_public_submit_auto_converts_when_enabled(self):
        from apps.leads.services.lead_status_service import ensure_workspace_lead_statuses

        ensure_workspace_lead_statuses(self.workspace.id)
        self.form.settings = {
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
        }
        self.form.save(update_fields=["settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"
        resp = self.client.post(
            url,
            {"data": {"f_email": "auto@example.com", "f_name": "Auto Lead"}},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(resp.data.get("converted_to_lead"))
        self.assertIn("lead_id", resp.data)
        sub = FormSubmission.objects.get(form=self.form)
        self.assertTrue(sub.converted_to_lead)
        lead = Lead.objects.get(id=sub.lead_id)
        self.assertEqual(lead.email, "auto@example.com")
        self.assertEqual(lead.status, "new")

    def test_public_submit_returns_attendee_pass_when_event_linked(self):
        from apps.leads.services.lead_status_service import ensure_workspace_lead_statuses

        ensure_workspace_lead_statuses(self.workspace.id)
        event = Event.objects.create(
            workspace=self.workspace,
            name="Reg Event",
            owner=self.owner,
            start_date="2026-06-01",
            end_date="2026-06-02",
        )
        self.form.settings = {
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
        }
        self.form.save(update_fields=["settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"
        with patch(
            "apps.emails.services.trigger_service.on_event_registration",
        ):
            resp = self.client.post(
                url,
                {
                    "data": {"f_email": "pass@example.com", "f_name": "Pass User"},
                    "event_id": str(event.id),
                },
                format="json",
            )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(resp.data.get("converted_to_lead"))
        self.assertIn("attendee_pass", resp.data)
        self.assertIn("badge_url", resp.data["attendee_pass"])
        lead = Lead.objects.get(email="pass@example.com")
        self.assertEqual(lead.event_id, event.id)
        self.assertTrue(lead.slug)

    def test_public_submit_sends_registration_email_in_unseeded_workspace(self):
        """A workspace nobody ran seed_email_templates for still emails the pass."""
        from apps.emails.models import EmailTrigger
        from apps.leads.services.attendee_pass import registration_email_already_sent
        from apps.leads.services.lead_status_service import ensure_workspace_lead_statuses

        ensure_workspace_lead_statuses(self.workspace.id)
        self.assertFalse(
            EmailTrigger.objects.filter(
                template__workspace=self.workspace,
                trigger_type="event_registration",
            ).exists()
        )
        event = Event.objects.create(
            workspace=self.workspace,
            name="Unseeded Event",
            owner=self.owner,
            start_date="2026-09-01",
            end_date="2026-09-02",
        )
        self.form.settings = {
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
        }
        self.form.save(update_fields=["settings"])
        with patch(
            "apps.emails.services.trigger_service.send_customer_template_email",
            return_value={"id": "re_test"},
        ) as mock_send:
            resp = self.client.post(
                f"/api/public/forms/{self.form.id}/submit/",
                {
                    "data": {"f_email": "fresh@example.com", "f_name": "Fresh User"},
                    "event_id": str(event.id),
                },
                format="json",
            )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertIn("attendee_pass", resp.data)
        mock_send.assert_called_once()
        self.assertEqual(mock_send.call_args.kwargs["to_email"], "fresh@example.com")
        lead = Lead.objects.get(email="fresh@example.com")
        self.assertTrue(registration_email_already_sent(lead))

    def test_public_submit_rate_limited_returns_json_429(self):
        """Rate limiting must say 'wait', not render Django's HTML 403 page."""
        from django.test import override_settings

        with override_settings(RATELIMIT_ENABLE=True), patch(
            "django_ratelimit.decorators.is_ratelimited",
            return_value=True,
        ):
            resp = self.client.post(
                f"/api/public/forms/{self.form.id}/submit/",
                {"data": {"f_email": "busy@example.com"}},
                format="json",
            )
        self.assertEqual(resp.status_code, 429)
        self.assertEqual(resp["Content-Type"], "application/json")
        self.assertEqual(resp.json()["code"], "rate_limited")
        self.assertIn("wait", resp.json()["detail"])
        self.assertFalse(FormSubmission.objects.filter(form=self.form).exists())

    def test_turned_off_registration_email_leaves_a_send_log_row(self):
        """A skipped registration email must show up in Send logs with the reason."""
        from apps.email_campaigns.models import EmailSendLog
        from apps.emails.services.defaults import ensure_event_registration_template
        from apps.leads.services.lead_status_service import ensure_workspace_lead_statuses

        ensure_workspace_lead_statuses(self.workspace.id)
        trigger, _ = ensure_event_registration_template(self.workspace)
        trigger.is_enabled = False
        trigger.save(update_fields=["is_enabled"])
        event = Event.objects.create(
            workspace=self.workspace,
            name="Muted Event",
            owner=self.owner,
            start_date="2026-09-01",
            end_date="2026-09-02",
        )
        self.form.settings = {"auto_convert_to_lead": True, "default_lead_status": "new"}
        self.form.save(update_fields=["settings"])
        with patch(
            "apps.emails.services.trigger_service.send_customer_template_email",
        ) as mock_send:
            resp = self.client.post(
                f"/api/public/forms/{self.form.id}/submit/",
                {
                    "data": {"f_email": "muted@example.com", "f_name": "Muted User"},
                    "event_id": str(event.id),
                },
                format="json",
            )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertIn("attendee_pass", resp.data)
        mock_send.assert_not_called()
        log = EmailSendLog.objects.get(recipient_email="muted@example.com")
        self.assertEqual(log.status, "skipped")
        self.assertEqual(log.source, "event_trigger")
        self.assertIn("turned off", log.error_message)

    def test_disabled_registration_trigger_is_not_recreated(self):
        from apps.emails.models import EmailTrigger
        from apps.emails.services.defaults import ensure_event_registration_template

        trigger, created = ensure_event_registration_template(self.workspace)
        self.assertTrue(created)
        trigger.is_enabled = False
        trigger.save(update_fields=["is_enabled"])

        again, created_again = ensure_event_registration_template(self.workspace)
        self.assertFalse(created_again)
        self.assertEqual(again.id, trigger.id)
        self.assertFalse(again.is_enabled)
        self.assertEqual(
            EmailTrigger.objects.filter(
                template__workspace=self.workspace,
                trigger_type="event_registration",
            ).count(),
            1,
        )

    def test_public_submit_does_not_resend_registration_email_on_resubmit(self):
        from apps.leads.services.lead_status_service import ensure_workspace_lead_statuses

        ensure_workspace_lead_statuses(self.workspace.id)
        event = Event.objects.create(
            workspace=self.workspace,
            name="Resubmit Event",
            owner=self.owner,
            start_date="2026-08-01",
            end_date="2026-08-02",
        )
        self.form.settings = {
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
        }
        self.form.save(update_fields=["settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"
        payload = {
            "data": {"f_email": "resubmit@example.com", "f_name": "Resubmit User"},
            "event_id": str(event.id),
        }
        with patch(
            "apps.emails.services.trigger_service.on_event_registration",
        ) as mock_send:
            resp1 = self.client.post(url, payload, format="json")
            resp2 = self.client.post(url, payload, format="json")
        self.assertEqual(resp1.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp2.status_code, status.HTTP_201_CREATED)
        self.assertIn("attendee_pass", resp2.data)
        mock_send.assert_called_once()

    def test_public_submit_paid_registration_awaits_payment(self):
        from apps.leads.services.lead_status_service import ensure_workspace_lead_statuses

        ensure_workspace_lead_statuses(self.workspace.id)
        event = Event.objects.create(
            workspace=self.workspace,
            name="Paid Event",
            owner=self.owner,
            start_date="2026-10-01",
            end_date="2026-10-02",
        )
        self.form.settings = {
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
            "paid_registration": True,
        }
        self.form.save(update_fields=["settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"
        with patch(
            "apps.emails.services.trigger_service.on_event_registration",
        ) as mock_send:
            resp = self.client.post(
                url,
                {
                    "data": {"f_email": "paid@example.com", "f_name": "Paid User"},
                    "event_id": str(event.id),
                },
                format="json",
            )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data["registration_status"], "awaiting_payment")
        self.assertFalse(resp.data.get("converted_to_lead"))
        self.assertNotIn("attendee_pass", resp.data)
        mock_send.assert_not_called()
        self.assertFalse(Lead.objects.filter(email="paid@example.com").exists())

    def test_approval_required_form_skips_attendee_pass(self):
        from apps.leads.services.lead_status_service import ensure_workspace_lead_statuses

        ensure_workspace_lead_statuses(self.workspace.id)
        event = Event.objects.create(
            workspace=self.workspace,
            name="Approval Meetup",
            owner=self.owner,
            start_date="2026-12-01",
            end_date="2026-12-01",
        )
        self.form.settings = {
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
            "registration_mode": "approval_required",
        }
        self.form.save(update_fields=["settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"
        with patch(
            "apps.emails.services.trigger_service.on_event_registration",
        ) as mock_send:
            resp = self.client.post(
                url,
                {
                    "data": {"f_email": "approve@example.com", "f_name": "Approve Me"},
                    "event_id": str(event.id),
                },
                format="json",
            )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(resp.data.get("converted_to_lead"))
        self.assertNotIn("attendee_pass", resp.data)
        mock_send.assert_not_called()
        self.assertTrue(Lead.objects.filter(email="approve@example.com").exists())

    def test_confirm_paid_registration_issues_pass(self):
        from apps.forms.services.event_registration import (
            confirm_and_finalize_event_registration,
        )
        from apps.leads.services.lead_status_service import ensure_workspace_lead_statuses

        ensure_workspace_lead_statuses(self.workspace.id)
        event = Event.objects.create(
            workspace=self.workspace,
            name="Paid Confirm Event",
            owner=self.owner,
            start_date="2026-11-01",
            end_date="2026-11-02",
        )
        self.form.settings = {
            "auto_convert_to_lead": True,
            "default_lead_status": "new",
            "paid_registration": True,
        }
        self.form.save(update_fields=["settings"])
        sub = FormSubmission.objects.create(
            form=self.form,
            event=event,
            data={"f_email": "confirm@example.com", "f_name": "Confirm User"},
            registration_status="awaiting_payment",
        )
        with patch(
            "apps.emails.services.trigger_service.on_event_registration",
        ) as mock_send:
            lead, pass_payload = confirm_and_finalize_event_registration(
                self.form,
                sub,
                workspace=self.workspace,
            )
        self.assertIsNotNone(lead)
        self.assertIn("badge_url", pass_payload)
        sub.refresh_from_db()
        self.assertEqual(sub.registration_status, "confirmed")
        self.assertTrue(sub.converted_to_lead)
        mock_send.assert_called_once()

    def test_public_submit_uses_default_event_when_configured(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="Booth 2026",
            owner=self.owner,
            start_date="2026-05-22",
            end_date="2026-05-22",
        )
        self.form.settings = {"default_event_id": str(event.id)}
        self.form.save(update_fields=["settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"
        self.client.post(
            url,
            {"data": {"f_email": "evt@example.com"}},
            format="json",
        )
        sub = FormSubmission.objects.get(form=self.form)
        self.assertEqual(sub.event_id, event.id)

    def test_public_submit_url_event_id_overrides_form_default(self):
        default_event = Event.objects.create(
            workspace=self.workspace,
            name="Default",
            owner=self.owner,
            start_date="2026-05-22",
            end_date="2026-05-22",
        )
        url_event = Event.objects.create(
            workspace=self.workspace,
            name="From URL",
            owner=self.owner,
            start_date="2026-05-22",
            end_date="2026-05-22",
        )
        self.form.settings = {"default_event_id": str(default_event.id)}
        self.form.save(update_fields=["settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"
        self.client.post(
            url,
            {
                "data": {"f_email": "override@example.com"},
                "event_id": str(url_event.id),
            },
            format="json",
        )
        sub = FormSubmission.objects.get(form=self.form)
        self.assertEqual(sub.event_id, url_event.id)

    def test_public_submit_returns_404_when_form_not_published(self):
        self.form.status = FormStatus.DRAFT
        self.form.save(update_fields=["status"])
        url = f"/api/public/forms/{self.form.id}/submit/"
        resp = self.client.post(
            url,
            {"data": {"f_email": "bob@example.com"}},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_public_submit_validates_required_fields(self):
        url = f"/api/public/forms/{self.form.id}/submit/"
        resp = self.client.post(
            url,
            {"data": {"f_name": "No email"}},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_public_submit_rejects_consumer_email_when_business_only(self):
        self.form.fields = [
            {
                "id": "f_email",
                "type": "email",
                "label": "Email",
                "required": True,
                "business_email_only": True,
            },
        ]
        self.form.save(update_fields=["fields", "updated_at"])
        url = f"/api/public/forms/{self.form.id}/submit/"
        resp = self.client.post(
            url,
            {"data": {"f_email": "person@gmail.com"}},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("f_email", resp.data["data"])
        self.assertIn("business", str(resp.data["data"]["f_email"]).lower())

    def test_public_submit_accepts_business_email_when_business_only(self):
        self.form.fields = [
            {
                "id": "f_email",
                "type": "email",
                "label": "Email",
                "required": True,
                "business_email_only": True,
            },
        ]
        self.form.save(update_fields=["fields", "updated_at"])
        url = f"/api/public/forms/{self.form.id}/submit/"
        resp = self.client.post(
            url,
            {"data": {"f_email": "alex@acme.io"}},
            format="json",
        )
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)

    def test_public_detail_returns_form_when_published(self):
        url = f"/api/public/forms/{self.form.id}/"
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["id"], str(self.form.id))
        self.form.refresh_from_db()
        self.assertGreaterEqual(self.form.view_count, 1)

    def test_public_detail_404_when_draft(self):
        self.form.status = FormStatus.DRAFT
        self.form.save(update_fields=["status", "updated_at"])
        url = f"/api/public/forms/{self.form.id}/"
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_authenticated_preview_returns_draft_form(self):
        self.form.status = FormStatus.DRAFT
        self.form.save(update_fields=["status", "updated_at"])
        self.client.force_authenticate(user=self.owner)
        url = f"/api/v1/{self.workspace.id}/forms/{self.form.id}/preview/"
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["id"], str(self.form.id))
        self.assertEqual(resp.data["name"], "Signup")
        self.form.refresh_from_db()
        self.assertEqual(self.form.view_count, 0)


class FormsWorkspaceApiTests(TestCase):
    """Authenticated listing, pagination, spam, convert."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(email="forms-editor@test.com", password="secret123")
        self.workspace = Workspace.objects.create(name="WS Forms")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.fields = [
            {"id": "fe", "type": "email", "label": "Email", "required": True},
            {"id": "fn", "type": "text", "label": "Name", "required": False},
        ]
        self.form = Form.objects.create(
            workspace=self.workspace,
            name="Lead capture",
            status=FormStatus.PUBLISHED,
            module=FormModule.CONTACTS,
            fields=self.fields,
            created_by=self.user,
        )
        self.client.force_authenticate(user=self.user)

    def _submissions_url(self, query=""):
        base = f"/api/v1/{self.workspace.id}/forms/{self.form.id}/submissions/"
        return f"{base}{query}"

    def test_submissions_list_paginates_default_page_size(self):
        for i in range(12):
            FormSubmission.objects.create(
                form=self.form,
                data={"fe": f"user{i}@example.com", "fn": f"User {i}"},
            )

        resp = self.client.get(self._submissions_url("?page=1"))
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["count"], 12)
        self.assertEqual(len(resp.data["results"]), 10)

        resp2 = self.client.get(self._submissions_url("?page=2&page_size=10"))
        self.assertEqual(len(resp2.data["results"]), 2)

    def test_submissions_respects_page_size_query_param(self):
        FormSubmission.objects.create(form=self.form, data={"fe": "one@example.com"})
        FormSubmission.objects.create(form=self.form, data={"fe": "two@example.com"})
        resp = self.client.get(self._submissions_url("?page_size=5"))
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(len(resp.data["results"]), 2)

    def test_submissions_spam_folder_filters(self):
        clean = FormSubmission.objects.create(
            form=self.form,
            data={"fe": "clean@example.com"},
            is_spam=False,
        )
        spam = FormSubmission.objects.create(
            form=self.form,
            data={"fe": "spam@example.com"},
            is_spam=True,
        )

        inbox = self.client.get(self._submissions_url("?folder=inbox"))
        ids_inbox = {r["id"] for r in inbox.data["results"]}
        self.assertIn(str(clean.id), ids_inbox)
        self.assertNotIn(str(spam.id), ids_inbox)

        spam_resp = self.client.get(self._submissions_url("?folder=spam"))
        ids_spam = {r["id"] for r in spam_resp.data["results"]}
        self.assertIn(str(spam.id), ids_spam)
        self.assertNotIn(str(clean.id), ids_spam)

    def test_patch_submission_marks_spam(self):
        sub = FormSubmission.objects.create(
            form=self.form,
            data={"fe": "move@example.com"},
            is_spam=False,
        )
        url = (
            f"/api/v1/{self.workspace.id}/forms/{self.form.id}/submissions/{sub.id}/"
        )
        resp = self.client.patch(url, {"is_spam": True}, format="json")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        sub.refresh_from_db()
        self.assertTrue(sub.is_spam)

    def test_convert_to_lead_twice_returns_400(self):
        sub = FormSubmission.objects.create(
            form=self.form,
            data={"fe": "lead@example.com", "fn": "Lead Person"},
        )
        url = (
            f"/api/v1/{self.workspace.id}/forms/{self.form.id}/submissions/"
            f"{sub.id}/convert-to-lead/"
        )
        r1 = self.client.post(url)
        self.assertEqual(r1.status_code, status.HTTP_200_OK)
        sub.refresh_from_db()
        self.assertTrue(sub.converted_to_lead)
        self.assertIsNotNone(sub.lead_id)
        self.assertEqual(Lead.objects.filter(id=sub.lead_id).count(), 1)

        r2 = self.client.post(url)
        self.assertEqual(r2.status_code, status.HTTP_400_BAD_REQUEST)

    def test_convert_to_lead_sets_form_source_and_attribution(self):
        sub = FormSubmission.objects.create(
            form=self.form,
            data={"fe": "formlead@example.com", "fn": "Form Lead"},
            attribution={
                "utm_source": "newsletter",
                "utm_medium": "email",
                "referrer": "https://partner.com/page",
            },
        )
        url = (
            f"/api/v1/{self.workspace.id}/forms/{self.form.id}/submissions/"
            f"{sub.id}/convert-to-lead/"
        )
        resp = self.client.post(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        sub.refresh_from_db()
        lead = Lead.objects.get(id=sub.lead_id)
        self.assertEqual(lead.source, "form")
        self.assertEqual(lead.raw_payload.get("form_id"), str(self.form.id))
        self.assertEqual(
            lead.raw_payload.get("attribution", {}).get("utm_source"),
            "newsletter",
        )

    def test_convert_to_lead_returns_attendee_pass_when_event_linked(self):
        event = Event.objects.create(
            workspace=self.workspace,
            name="Manual Reg Event",
            owner=self.user,
            start_date="2026-07-01",
            end_date="2026-07-02",
        )
        sub = FormSubmission.objects.create(
            form=self.form,
            event=event,
            data={"fe": "manual-pass@example.com", "fn": "Manual Pass"},
        )
        url = (
            f"/api/v1/{self.workspace.id}/forms/{self.form.id}/submissions/"
            f"{sub.id}/convert-to-lead/"
        )
        with patch(
            "apps.emails.services.trigger_service.on_event_registration",
        ):
            resp = self.client.post(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn("attendee_pass", resp.data)
        self.assertIn("badge_url", resp.data["attendee_pass"])
        lead = Lead.objects.get(id=resp.data["lead_id"])
        self.assertEqual(lead.event_id, event.id)
        self.assertTrue(lead.slug)

    def test_convert_to_lead_maps_custom_field(self):
        from apps.custom_fields.models import CustomField

        CustomField.objects.create(
            workspace=self.workspace,
            category="lead",
            name="budget",
            label="Budget",
            type="short_text",
        )
        self.form.lead_mapping = {
            "fe": "email",
            "fn": "first_name",
            "fb": "custom:budget",
        }
        self.form.fields = [
            *self.fields,
            {"id": "fb", "type": "text", "label": "Budget", "required": False},
        ]
        self.form.save(update_fields=["lead_mapping", "fields"])

        sub = FormSubmission.objects.create(
            form=self.form,
            data={
                "fe": "custom@example.com",
                "fn": "Custom Lead",
                "fb": "Enterprise plan",
            },
        )
        url = (
            f"/api/v1/{self.workspace.id}/forms/{self.form.id}/submissions/"
            f"{sub.id}/convert-to-lead/"
        )
        resp = self.client.post(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        sub.refresh_from_db()
        lead = Lead.objects.get(id=sub.lead_id)
        self.assertEqual(lead.custom_fields_data.get("budget"), "Enterprise plan")

    def test_convert_to_lead_merges_notes_and_unmapped_fields(self):
        self.form.lead_mapping = {
            "fe": "email",
            "fn": "first_name",
            "fnote1": "notes",
            "fnote2": "notes",
        }
        self.form.fields = [
            *self.fields,
            {"id": "fnote1", "type": "text", "label": "Question A", "required": False},
            {"id": "fnote2", "type": "multiselect", "label": "Interests", "required": False},
            {"id": "fextra", "type": "textarea", "label": "Extra info", "required": False},
        ]
        self.form.save(update_fields=["lead_mapping", "fields"])

        sub = FormSubmission.objects.create(
            form=self.form,
            data={
                "fe": "notes@example.com",
                "fn": "Notes Lead",
                "fnote1": "Answer one",
                "fnote2": ["Alpha", "Beta"],
                "fextra": "Unmapped detail",
            },
        )
        url = (
            f"/api/v1/{self.workspace.id}/forms/{self.form.id}/submissions/"
            f"{sub.id}/convert-to-lead/"
        )
        resp = self.client.post(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        sub.refresh_from_db()
        lead = Lead.objects.get(id=sub.lead_id)
        self.assertIn("Question A: Answer one", lead.notes)
        self.assertIn("Interests: Alpha, Beta", lead.notes)
        self.assertIn("Extra info: Unmapped detail", lead.notes)

    def test_analytics_returns_counts(self):
        FormSubmission.objects.create(form=self.form, data={"fe": "a@example.com"})
        FormSubmission.objects.create(
            form=self.form,
            data={"fe": "spam@example.com"},
            is_spam=True,
        )
        url = f"/api/v1/{self.workspace.id}/forms/{self.form.id}/analytics/"
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn("submission_count", resp.data)
        self.assertGreaterEqual(resp.data["submission_count"], 1)
        self.assertEqual(resp.data["spam_count"], 1)
        self.assertIn("sparkline_submissions", resp.data)
        self.assertEqual(len(resp.data["sparkline_submissions"]), 14)
        self.assertIn("summary", resp.data)
        self.assertIn("submissions_last_7d", resp.data["summary"])

    def test_duplicate_form_creates_draft_copy(self):
        self.form.description = "Original description"
        self.form.view_count = 42
        self.form.lead_mapping = {"fe": "email", "fn": "first_name"}
        self.form.email_settings = {"reply_to_field_id": "fe", "notify_organizer": True}
        self.form.settings = {"submit_text": "Go", "auto_convert_to_lead": True}
        self.form.save()

        FormSubmission.objects.create(form=self.form, data={"fe": "keep@example.com"})

        url = f"/api/v1/{self.workspace.id}/forms/{self.form.id}/duplicate/"
        resp = self.client.post(url)
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertNotEqual(resp.data["id"], str(self.form.id))
        self.assertEqual(resp.data["name"], "Lead capture (Copy)")
        self.assertEqual(resp.data["status"], "draft")
        self.assertEqual(resp.data["description"], "Original description")
        self.assertEqual(resp.data["module"], self.form.module)
        self.assertEqual(resp.data["view_count"], 0)
        self.assertEqual(resp.data["settings"]["submit_text"], "Go")
        self.assertEqual(len(resp.data["fields"]), 2)
        self.assertNotEqual(resp.data["fields"][0]["id"], "fe")
        self.assertEqual(set(resp.data["lead_mapping"].values()), {"email", "first_name"})
        reply_field = resp.data["email_settings"]["reply_to_field_id"]
        self.assertIn(reply_field, {f["id"] for f in resp.data["fields"]})
        self.assertEqual(resp.data["lead_mapping"].get(reply_field), "email")

        duplicate = Form.objects.get(id=resp.data["id"])
        self.assertEqual(duplicate.submissions.count(), 0)
        self.assertEqual(self.form.submissions.count(), 1)


class FormResponseEmailTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email="notify-owner@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Email Forms WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            is_active=True,
        )
        self.fields = [
            {"id": "f_email", "type": "email", "label": "Email", "required": True},
            {"id": "f_name", "type": "text", "label": "Name", "required": False},
        ]
        self.form = Form.objects.create(
            workspace=self.workspace,
            name="Contact",
            status=FormStatus.PUBLISHED,
            module=FormModule.LEADS,
            fields=self.fields,
            created_by=self.owner,
        )

    def test_email_config_endpoint(self):
        self.client.force_authenticate(user=self.owner)
        url = f"/api/v1/{self.workspace.id}/forms/email-config/"
        with self.settings(RESEND_API_KEY="re_test", RESEND_FROM_EMAIL="noreply@test.com"):
            resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertTrue(resp.data["resend_configured"])
        self.assertEqual(resp.data["from_email"], "noreply@test.com")

    def test_submit_sends_organizer_notification_via_resend(self):
        self.form.email_settings = {
            "notify_organizer": True,
            "organizer_email": "team@example.com",
        }
        self.form.save(update_fields=["email_settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"

        with self.settings(RESEND_API_KEY="re_test", RESEND_FROM_EMAIL="noreply@test.com"):
            with patch(
                "apps.forms.services.form_email_service.send_platform_email"
            ) as send_email:
                send_email.return_value = {"id": "msg_123"}
                resp = self.client.post(
                    url,
                    {"data": {"f_email": "visitor@example.com", "f_name": "Visitor"}},
                    format="json",
                )

        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        send_email.assert_called_once()
        args = send_email.call_args
        self.assertEqual(args.args[0], "form_organizer_notification")
        self.assertEqual(args.args[1], "team@example.com")
        self.assertEqual(args.args[2]["form_name"], self.form.name)

    def test_submit_sends_auto_reply_via_mailbox(self):
        self.form.email_settings = {
            "send_auto_reply": True,
            "reply_to_field_id": "f_email",
            "auto_reply_subject": "Thanks!",
            "auto_reply_body": "We got your message.",
            "organizer_email": "team@example.com",
        }
        self.form.save(update_fields=["email_settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"

        with patch(
            "apps.forms.services.form_email_service.send_customer_platform_email"
        ) as send_email:
            send_email.return_value = {"id": "msg_456"}
            resp = self.client.post(
                url,
                {"data": {"f_email": "visitor@example.com"}},
                format="json",
            )

        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        send_email.assert_called_once()
        args = send_email.call_args
        self.assertEqual(args.args[1], "form_auto_reply")
        self.assertEqual(args.args[2], "visitor@example.com")
        self.assertEqual(args.kwargs["subject"], "Thanks!")
        self.assertEqual(args.args[3]["message"], "We got your message.")
        self.assertEqual(args.kwargs["reply_to"], "team@example.com")

    def test_submit_skips_organizer_email_when_resend_not_configured(self):
        self.form.email_settings = {
            "notify_organizer": True,
            "organizer_email": "team@example.com",
        }
        self.form.save(update_fields=["email_settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"

        with self.settings(RESEND_API_KEY=""):
            with patch(
                "apps.forms.services.form_email_service.send_platform_email"
            ) as send_email:
                resp = self.client.post(
                    url,
                    {"data": {"f_email": "visitor@example.com"}},
                    format="json",
                )

        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        send_email.assert_not_called()

    def test_submit_auto_reply_without_resend_still_attempts_mailbox(self):
        self.form.email_settings = {
            "send_auto_reply": True,
            "reply_to_field_id": "f_email",
            "auto_reply_subject": "Thanks!",
            "auto_reply_body": "We got your message.",
        }
        self.form.save(update_fields=["email_settings"])
        url = f"/api/public/forms/{self.form.id}/submit/"

        with self.settings(RESEND_API_KEY=""):
            with patch(
                "apps.forms.services.form_email_service.send_customer_platform_email"
            ) as send_email:
                send_email.return_value = {"id": None, "error": "No connected mailbox"}
                resp = self.client.post(
                    url,
                    {"data": {"f_email": "visitor@example.com"}},
                    format="json",
                )

        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        send_email.assert_called_once()

class FormAiGenerationTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="form-ai@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="AI Forms WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.client.force_authenticate(user=self.user)
        self.ai_status_url = f"/api/v1/{self.workspace.id}/forms/ai-status/"
        self.generate_url = f"/api/v1/{self.workspace.id}/forms/generate-from-prompt/"

    def test_ai_status_unavailable_without_key(self):
        with self.settings(OPENAI_API_KEY=""):
            resp = self.client.get(self.ai_status_url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertFalse(resp.data["available"])

    def test_ai_status_available_with_key(self):
        with self.settings(OPENAI_API_KEY="sk-test"):
            resp = self.client.get(self.ai_status_url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertTrue(resp.data["available"])

    def test_generate_rejects_short_prompt(self):
        with self.settings(OPENAI_API_KEY="sk-test"):
            resp = self.client.post(
                self.generate_url,
                {"prompt": "short", "module": "leads"},
                format="json",
            )
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    @patch("apps.forms.services.form_generator.generate_form_from_prompt")
    def test_generate_from_prompt_creates_form(self, mock_generate):
        draft_form = Form.objects.create(
            workspace=self.workspace,
            name="Booth lead capture",
            description="Capture leads at booths",
            module=FormModule.LEADS,
            fields=[
                {"id": "f1", "type": "email", "label": "Work email", "required": True},
                {"id": "f2", "type": "text", "label": "Company", "required": True},
            ],
            settings={"form_title": "Connect with us", "submit_text": "Submit"},
            lead_mapping={"f1": "email", "f2": "company"},
            created_by=self.user,
        )
        mock_generate.return_value = draft_form

        with self.settings(OPENAI_API_KEY="sk-test"):
            resp = self.client.post(
                self.generate_url,
                {
                    "prompt": "Booth lead capture with email and company fields",
                    "module": "leads",
                },
                format="json",
            )

        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data["name"], "Booth lead capture")
        self.assertEqual(len(resp.data["fields"]), 2)
        mock_generate.assert_called_once()

    def test_generate_returns_503_when_ai_not_configured(self):
        with self.settings(OPENAI_API_KEY=""):
            resp = self.client.post(
                self.generate_url,
                {
                    "prompt": "Event registration with name and email",
                    "module": "events",
                },
                format="json",
            )
        self.assertEqual(resp.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)


class FormAiRefineTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="form-refine@test.com",
            password="secret123",
        )
        self.workspace = Workspace.objects.create(name="Refine Forms WS")
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.form = Form.objects.create(
            workspace=self.workspace,
            name="Contact",
            module=FormModule.LEADS,
            fields=[{"id": "f1", "type": "email", "label": "Email", "required": True}],
            created_by=self.user,
        )
        self.client.force_authenticate(user=self.user)
        self.url = (
            f"/api/v1/{self.workspace.id}/forms/{self.form.id}/refine-from-prompt/"
        )

    @patch("apps.forms.services.form_generator.refine_form_from_prompt")
    def test_refine_from_prompt_returns_updated_form(self, mock_refine):
        self.form.fields = [
            {"id": "f1", "type": "email", "label": "Email", "required": True},
            {"id": "f2", "type": "phone", "label": "Phone", "required": False},
        ]
        self.form.save(update_fields=["fields", "updated_at"])
        mock_refine.return_value = self.form

        with self.settings(OPENAI_API_KEY="sk-test"):
            resp = self.client.post(
                self.url,
                {"prompt": "Add a phone field"},
                format="json",
            )

        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn("form", resp.data)
        self.assertEqual(len(resp.data["form"]["fields"]), 2)
        self.assertTrue(resp.data.get("messages"))
        mock_refine.assert_called_once()

    def test_ai_chat_returns_messages(self):
        from apps.forms.services.form_ai_chat import append_chat_message

        append_chat_message(self.form, "user", "Hello")
        append_chat_message(self.form, "assistant", "Hi there")

        url = f"/api/v1/{self.workspace.id}/forms/{self.form.id}/ai-chat/"
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertGreaterEqual(len(resp.data["messages"]), 2)


class FormGeneratorNormalizationTests(TestCase):
    def test_get_chat_history_seeds_welcome(self):
        from apps.forms.services.form_ai_chat import get_chat_history

        form = Form.objects.create(
            workspace=Workspace.objects.create(name="Chat WS"),
            name="Empty chat",
            module=FormModule.LEADS,
        )
        messages = get_chat_history(form, seed_welcome=True)
        self.assertEqual(len(messages), 1)
        self.assertEqual(messages[0]["role"], "assistant")

    def test_normalize_fields_strips_unknown_types_and_assigns_ids(self):
        from apps.forms.services.form_generator import normalize_fields

        raw = [
            {"type": "email", "label": "Email"},
            {"type": "unknown_type", "label": "Bad"},
            {"type": "text", "label": "Name", "id": "custom_id"},
        ]
        fields = normalize_fields(raw)
        self.assertEqual(len(fields), 2)
        self.assertEqual(fields[0]["type"], "email")
        self.assertTrue(fields[0]["id"])
        self.assertEqual(fields[1]["id"], "custom_id")

    def test_infer_lead_mapping_from_labels_and_types(self):
        from apps.forms.services.form_generator import infer_lead_mapping

        fields = [
            {"id": "a", "type": "email", "label": "Work email"},
            {"id": "b", "type": "phone", "label": "Mobile"},
            {"id": "c", "type": "text", "label": "Company name"},
        ]
        mapping = infer_lead_mapping(fields, FormModule.LEADS)
        self.assertEqual(mapping["a"], "email")
        self.assertEqual(mapping["b"], "phone")
        self.assertEqual(mapping["c"], "company")

    def test_normalize_draft_uses_fallback_when_no_fields(self):
        from apps.forms.services.form_generator import normalize_draft

        draft = normalize_draft(
            {"name": "", "fields": []},
            prompt="Capture newsletter signups with email",
            module=FormModule.LEADS,
        )
        self.assertTrue(draft["fields"])
        self.assertEqual(draft["fields"][0]["type"], "email")
        self.assertEqual(
            draft["lead_mapping"].get(draft["fields"][0]["id"]),
            "email",
        )

    def test_normalize_settings_preserves_design_from_base(self):
        from apps.forms.services.form_generator import _normalize_settings

        base = {
            "form_title": "Lead form",
            "button_color": "#f97316",
            "background_color": "#f3f4f6",
            "alignment": "center",
        }
        settings = _normalize_settings({}, "Lead form", "", base=base)
        self.assertEqual(settings["button_color"], "#f97316")
        self.assertEqual(settings["background_color"], "#f3f4f6")
        self.assertEqual(settings["alignment"], "center")

    def test_normalize_settings_accepts_color_names_and_hex(self):
        from apps.forms.services.form_generator import _normalize_settings

        settings = _normalize_settings(
            {
                "button_color": "blue",
                "label_color": "#abc",
                "form_bg_color": "#112233",
            },
            "Test",
            "",
        )
        self.assertEqual(settings["button_color"], "#2563eb")
        self.assertEqual(settings["label_color"], "#aabbcc")
        self.assertEqual(settings["form_bg_color"], "#112233")

    def test_design_hints_set_button_color_from_instruction(self):
        from apps.forms.services.form_generator import _apply_instruction_design_hints

        settings = _apply_instruction_design_hints(
            "submit button change to blue background",
            {"button_color": "#f97316"},
        )
        self.assertEqual(settings["button_color"], "#2563eb")

    def test_normalize_draft_refine_keeps_fields_and_design_when_model_omits(self):
        from apps.forms.services.form_generator import normalize_draft

        existing_fields = [
            {"id": "f1", "type": "email", "label": "Email", "required": True},
        ]
        base_settings = {
            "form_title": "Booth",
            "button_color": "#f97316",
            "alignment": "left",
        }
        draft = normalize_draft(
            {
                "settings": {"button_color": "blue"},
                "fields": existing_fields,
            },
            prompt="submit button change to blue background",
            module=FormModule.LEADS,
            base_settings=base_settings,
            base_name="Event Booth Lead Capt",
            existing_fields=existing_fields,
        )
        self.assertEqual(len(draft["fields"]), 1)
        self.assertEqual(draft["fields"][0]["id"], "f1")
        self.assertEqual(draft["settings"]["button_color"], "#2563eb")
        self.assertEqual(draft["settings"]["alignment"], "left")
        self.assertEqual(draft["name"], "Event Booth Lead Capt")

