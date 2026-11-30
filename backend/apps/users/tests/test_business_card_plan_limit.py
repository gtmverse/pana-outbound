"""Individual plans can create as many digital business cards as they need."""

from unittest.mock import patch

from django.test import TestCase, override_settings
from rest_framework import status
from rest_framework.test import APIClient

from apps.users.models import BusinessCard, User
from apps.workspaces.models import Workspace, WorkspaceMembership


@override_settings(PLAN_ENFORCEMENT_MODE="off")
class DigitalBusinessCardPlanLimitTests(TestCase):
    def setUp(self):
        image_patch = patch(
            "apps.users.services.apply_workspace_template.regenerate_business_card_image"
        )
        image_patch.start()
        self.addCleanup(image_patch.stop)

        self.client = APIClient()
        self.owner = User.objects.create_user(
            email="owner@cardlimit.com",
            password="SecurePass123!",
            name="Owner",
        )
        self.workspace = Workspace.objects.create(
            name="Card Limit Co",
            owner=self.owner,
            plan_tier="free",
            plan_segment="individual",
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            role="admin",
            is_active=True,
        )
        self.client.force_authenticate(user=self.owner)
        self.batch_url = (
            f"/api/v1/users/workspaces/{self.workspace.id}/business-cards/batch/"
        )

    def _create_item(self, suffix="1"):
        return {
            "full_name": f"Card {suffix}",
            "work_email": f"card{suffix}@cardlimit.com",
            "image_url": "https://example.com/card.png",
        }

    def _post_batch(self, items):
        return self.client.post(self.batch_url, {"items": items}, format="json")

    def _card_count(self):
        return BusinessCard.objects.filter(workspace=self.workspace).count()

    def test_free_plan_workspace_starts_with_the_owner_card(self):
        self.assertEqual(self._card_count(), 1)

    def test_free_plan_allows_the_first_card_when_none_exist(self):
        BusinessCard.objects.filter(workspace=self.workspace).delete()

        response = self._post_batch([self._create_item("1")])

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(response.data["created"]), 1)
        self.assertEqual(self._card_count(), 1)

    def test_free_plan_allows_more_than_one_card(self):
        self.assertEqual(self._card_count(), 1)

        response = self._post_batch([self._create_item("2")])

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(self._card_count(), 2)

    def test_free_plan_allows_a_batch_of_cards(self):
        BusinessCard.objects.filter(workspace=self.workspace).delete()

        response = self._post_batch(
            [self._create_item("1"), self._create_item("2")]
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(len(response.data["created"]), 2)
        self.assertEqual(self._card_count(), 2)

    def test_lite_plan_allows_more_than_five_cards(self):
        self.workspace.plan_tier = "individual_lite"
        self.workspace.save(update_fields=["plan_tier"])
        BusinessCard.objects.filter(workspace=self.workspace).delete()

        for i in range(6):
            response = self._post_batch([self._create_item(str(i + 1))])
            self.assertEqual(
                response.status_code, status.HTTP_201_CREATED, response.data
            )

        self.assertEqual(self._card_count(), 6)

    def test_pro_plan_is_unlimited(self):
        self.workspace.plan_tier = "individual_pro"
        self.workspace.subscription_status = "active"
        self.workspace.save(update_fields=["plan_tier", "subscription_status"])
        existing = self._card_count()

        for i in range(6):
            response = self._post_batch([self._create_item(str(i + 1))])
            self.assertEqual(
                response.status_code, status.HTTP_201_CREATED, response.data
            )

        self.assertEqual(self._card_count(), existing + 6)
