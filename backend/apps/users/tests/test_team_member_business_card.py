"""Every member of a team (Pana Outbound) workspace gets a business card from the default template."""

from unittest.mock import patch

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.users.models import BusinessCard, User
from apps.workspaces.models import Workspace, WorkspaceMembership


@override_settings(PLAN_ENFORCEMENT_MODE="off")
class TeamMemberBusinessCardTests(TestCase):
    def setUp(self):
        image_patch = patch(
            "apps.users.services.apply_workspace_template.regenerate_business_card_image"
        )
        image_patch.start()
        self.addCleanup(image_patch.stop)

        self.owner = User.objects.create_user(
            email="owner@teamcards.com", password="SecurePass123!", name="Owner"
        )

    def _workspace(self, segment):
        return Workspace.objects.create(
            name=f"{segment} co", owner=self.owner, plan_tier="free", plan_segment=segment
        )

    def _join(self, workspace, email, name="Member"):
        user = User.objects.create_user(email=email, password="SecurePass123!", name=name)
        with self.captureOnCommitCallbacks(execute=True):
            WorkspaceMembership.objects.create(
                workspace=workspace, user=user, role="viewer", is_active=True
            )
        return user

    def test_new_team_member_gets_a_card_from_the_default_template(self):
        workspace = self._workspace("team")
        member = self._join(workspace, "member@teamcards.com", "Asha Rao")

        card = BusinessCard.objects.get(workspace=workspace, user=member)
        self.assertEqual(card.full_name, "Asha Rao")
        self.assertEqual(card.work_email, "member@teamcards.com")
        self.assertIsNotNone(card.template_id)

    def test_individual_workspace_members_are_left_alone(self):
        workspace = self._workspace("individual")
        member = self._join(workspace, "solo@teamcards.com")

        self.assertFalse(BusinessCard.objects.filter(workspace=workspace, user=member).exists())

    def test_listing_cards_creates_a_missing_card_for_an_existing_member(self):
        workspace = self._workspace("team")
        member = self._join(workspace, "late@teamcards.com", "Late Joiner")
        BusinessCard.objects.filter(workspace=workspace, user=member).delete()

        client = APIClient()
        client.force_authenticate(user=member)
        response = client.get(f"/api/v1/users/workspaces/{workspace.id}/business-cards/batch/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual([row["full_name"] for row in response.json()], ["Late Joiner"])
        self.assertEqual(BusinessCard.objects.filter(workspace=workspace, user=member).count(), 1)
