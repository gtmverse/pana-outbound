"""Seat limits are enforced when an invitation is accepted, not when it is sent."""

import uuid

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.billing.entitlements import count_pending_invites, count_seats
from apps.billing.models import WorkspacePlanOverride
from apps.users.models import User
from apps.users.services.invite_errors import InviteErrorCode
from apps.workspaces.models import Workspace, WorkspaceMembership


@override_settings(PLAN_ENFORCEMENT_MODE="hard")
class InviteAcceptSeatLimitTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.owner = User.objects.create_user(
            email="owner@accept-seats.com",
            password="SecurePass123!",
            name="Owner",
        )
        self.workspace = Workspace.objects.create(
            name="Accept Seats Co",
            owner=self.owner,
            plan_tier="free",
            plan_segment="team",
        )
        self.owner_membership = WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.owner,
            role="admin",
            is_active=True,
        )
        # Pay as you go has no seat cap; a contract cap of one seat is set here.
        self.seat_cap = WorkspacePlanOverride.objects.create(
            workspace=self.workspace,
            enabled=True,
            limit_overrides={"seats": 1},
        )
        self.invite_token = uuid.uuid4()
        self.invitee = User.objects.create_user(
            email="invitee@accept-seats.com",
            password="SecurePass123!",
            name="Invitee",
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            invited_email=self.invitee.email,
            role="viewer",
            invite_token=self.invite_token,
            invited_by=self.owner,
            is_active=False,
        )

    def _accept(self):
        self.client.force_authenticate(user=self.invitee)
        return self.client.post(
            "/api/v1/users/auth/invite/accept/",
            {"token": str(self.invite_token)},
            format="json",
        )

    def test_pending_invite_is_not_a_used_seat(self):
        self.assertEqual(count_seats(self.workspace), 1)
        self.assertEqual(count_pending_invites(self.workspace), 1)

    def test_accept_rejected_when_every_seat_is_taken(self):
        response = self._accept()

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data["code"], InviteErrorCode.SEAT_LIMIT_REACHED)
        self.assertEqual(response.data["limit"], 1)
        self.assertEqual(response.data["used"], 1)
        self.assertTrue(
            WorkspaceMembership.objects.filter(
                workspace=self.workspace,
                invite_token=self.invite_token,
                is_active=False,
            ).exists()
        )

    def test_accept_succeeds_once_a_seat_is_free(self):
        self.owner_membership.is_active = False
        self.owner_membership.save(update_fields=["is_active"])

        response = self._accept()

        self.assertEqual(response.status_code, 200)
        membership = WorkspaceMembership.objects.get(
            workspace=self.workspace,
            user=self.invitee,
        )
        self.assertTrue(membership.is_active)
        self.assertIsNone(membership.invite_token)
        self.assertEqual(count_seats(self.workspace), 1)
        self.assertEqual(count_pending_invites(self.workspace), 0)

    def test_accept_succeeds_without_a_seat_cap(self):
        self.seat_cap.delete()

        response = self._accept()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(count_seats(self.workspace), 2)
