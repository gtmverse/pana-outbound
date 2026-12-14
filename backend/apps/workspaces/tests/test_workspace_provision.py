from django.test import TestCase

from apps.onboarding.models import OnboardingSession
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership
from apps.workspaces.services.workspace_provision import (
    provision_workspace_for_user,
    resolve_company_name_for_user,
)
from common.email_domain import suggest_company_name_from_email


class SuggestCompanyNameTests(TestCase):
    def test_business_email_suggests_domain_label(self):
        self.assertEqual(
            suggest_company_name_from_email("john@acme.com"),
            "Acme",
        )

    def test_gmail_returns_none_not_gmail_label(self):
        self.assertIsNone(suggest_company_name_from_email("john@gmail.com"))

    def test_multi_label_domain_uses_first_label(self):
        self.assertEqual(
            suggest_company_name_from_email("user@bangalore.rajamproperty.com"),
            "Bangalore",
        )


class ResolveCompanyNameTests(TestCase):
    def test_session_name_wins(self):
        user = User.objects.create(email="john@acme.com", name="John")
        session = OnboardingSession.objects.create(
            user=user,
            company_name="Acme Corp",
        )
        self.assertEqual(
            resolve_company_name_for_user(user, session),
            "Acme Corp",
        )

    def test_metadata_company_second(self):
        user = User.objects.create(
            email="john@acme.com",
            name="John",
            metadata={"company": "From Metadata Inc"},
        )
        self.assertEqual(
            resolve_company_name_for_user(user),
            "From Metadata Inc",
        )

    def test_gmail_falls_back_to_name_workspace(self):
        user = User.objects.create(email="jane@gmail.com", name="Jane Doe")
        self.assertEqual(
            resolve_company_name_for_user(user),
            "Jane Doe's Workspace",
        )

    def test_gmail_empty_name_uses_email_local_part(self):
        user = User.objects.create(email="jane@gmail.com", name="")
        self.assertEqual(
            resolve_company_name_for_user(user),
            "jane's Workspace",
        )


class ProvisionWorkspaceIdempotencyTests(TestCase):
    def test_second_call_returns_existing_workspace(self):
        user = User.objects.create(email="owner@acme.com", name="Owner")
        ws1, created1 = provision_workspace_for_user(user, "Acme Corp")
        ws2, created2 = provision_workspace_for_user(user, "Other Name")

        self.assertTrue(created1)
        self.assertFalse(created2)
        self.assertEqual(ws1.id, ws2.id)
        self.assertEqual(Workspace.objects.count(), 1)
        self.assertEqual(WorkspaceMembership.objects.filter(user=user).count(), 1)
