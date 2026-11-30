"""Organiser APIs for exhibitors and sponsors at owned events."""

from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.exhibitors import EventExhibitor, ExhibitorLead, ExhibitorMembership
from apps.events.services import exhibitors as exhibitor_service
from common.mixins import EventContentPermissionMixin

from .exhibitor_serializers import (
    EventExhibitorSerializer,
    ExhibitorLeadSerializer,
    ExhibitorMembershipSerializer,
    InviteMemberSerializer,
)
from .hosting_views import _owned_event


def _exhibitors_with_counts(event):
    return EventExhibitor.objects.filter(event=event).annotate(
        lead_count=Count("leads", distinct=True),
        team_count=Count(
            "memberships",
            filter=Q(memberships__status=ExhibitorMembership.Status.ACTIVE),
            distinct=True,
        ),
        invited_count=Count(
            "memberships",
            filter=Q(memberships__status=ExhibitorMembership.Status.INVITED),
            distinct=True,
        ),
    )


def _exhibitor(kwargs) -> EventExhibitor:
    event = _owned_event(kwargs["workspace_id"], kwargs["event_id"])
    return get_object_or_404(
        EventExhibitor.objects.select_related("event", "workspace"),
        event=event,
        id=kwargs["exhibitor_id"],
    )


class EventExhibitorListCreateView(EventContentPermissionMixin, generics.ListCreateAPIView):
    """GET/POST /events/{id}/exhibitors/"""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventExhibitorSerializer
    pagination_class = None

    def get_required_permission_action(self):
        return "edit" if self.request.method == "POST" else super().get_required_permission_action()

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        rows = list(_exhibitors_with_counts(event))
        order = EventExhibitor.TIER_ORDER
        rows.sort(key=lambda x: (order.index(x.tier) if x.tier in order else 99, x.company_name.lower()))
        return rows

    def perform_create(self, serializer):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        serializer.save(event=event, workspace_id=event.workspace_id)


class EventExhibitorDetailView(EventContentPermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    """GET/PATCH/DELETE /events/{id}/exhibitors/{xid}/"""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = EventExhibitorSerializer
    lookup_url_kwarg = "exhibitor_id"

    def get_queryset(self):
        event = _owned_event(self.kwargs["workspace_id"], self.kwargs["event_id"])
        return _exhibitors_with_counts(event)


class ExhibitorTeamView(EventContentPermissionMixin, APIView):
    """GET/POST /events/{id}/exhibitors/{xid}/team/ — POST invites someone."""

    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit" if self.request.method == "POST" else "read"

    def get(self, request, workspace_id, event_id, exhibitor_id):
        exhibitor = _exhibitor(self.kwargs)
        rows = exhibitor.memberships.select_related("account")
        return Response(ExhibitorMembershipSerializer(rows, many=True).data)

    def post(self, request, workspace_id, event_id, exhibitor_id):
        exhibitor = _exhibitor(self.kwargs)
        data = InviteMemberSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            membership, link = exhibitor_service.invite_member(exhibitor, **data.validated_data)
        except exhibitor_service.ExhibitorError as exc:
            return Response({"detail": exc.message, "code": exc.code}, status=status.HTTP_400_BAD_REQUEST)
        payload = ExhibitorMembershipSerializer(membership).data
        payload["invite_url"] = link
        return Response(payload, status=status.HTTP_201_CREATED)


class ExhibitorMemberDetailView(EventContentPermissionMixin, APIView):
    """PATCH/DELETE /events/{id}/exhibitors/{xid}/team/{mid}/"""

    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def _membership(self):
        exhibitor = _exhibitor(self.kwargs)
        return get_object_or_404(
            ExhibitorMembership.objects.select_related("account"),
            exhibitor=exhibitor,
            id=self.kwargs["member_id"],
        )

    @staticmethod
    def _last_admin_refusal(membership):
        """Same rule as the exhibitor portal: a booth always keeps one active admin."""
        if membership.role != ExhibitorMembership.Role.ADMIN or membership.status != ExhibitorMembership.Status.ACTIVE:
            return None
        others = membership.exhibitor.memberships.filter(
            role=ExhibitorMembership.Role.ADMIN, status=ExhibitorMembership.Status.ACTIVE
        ).exclude(id=membership.id)
        if others.exists():
            return None
        return Response(
            {
                "detail": "A booth needs at least one admin. Make someone else on the team an admin first.",
                "code": "last_admin",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    def patch(self, request, workspace_id, event_id, exhibitor_id, member_id):
        membership = self._membership()
        role = request.data.get("role")
        if role not in ExhibitorMembership.Role.values:
            return Response({"detail": "Choose admin or staff."}, status=status.HTTP_400_BAD_REQUEST)
        if role != ExhibitorMembership.Role.ADMIN:
            refusal = self._last_admin_refusal(membership)
            if refusal:
                return refusal
        membership.role = role
        membership.save(update_fields=["role"])
        return Response(ExhibitorMembershipSerializer(membership).data)

    def delete(self, request, workspace_id, event_id, exhibitor_id, member_id):
        membership = self._membership()
        refusal = self._last_admin_refusal(membership)
        if refusal:
            return refusal
        membership.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ExhibitorMemberResendView(EventContentPermissionMixin, APIView):
    """POST /events/{id}/exhibitors/{xid}/team/{mid}/resend/ — new invite link."""

    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit"

    def post(self, request, workspace_id, event_id, exhibitor_id, member_id):
        exhibitor = _exhibitor(self.kwargs)
        membership = get_object_or_404(
            ExhibitorMembership.objects.select_related("account", "exhibitor__event", "exhibitor__workspace"),
            exhibitor=exhibitor,
            id=member_id,
        )
        try:
            link = exhibitor_service.resend_invite(membership)
        except exhibitor_service.ExhibitorError as exc:
            return Response({"detail": exc.message, "code": exc.code}, status=status.HTTP_400_BAD_REQUEST)
        payload = ExhibitorMembershipSerializer(membership).data
        payload["invite_url"] = link
        return Response(payload)


class ExhibitorLeadListView(EventContentPermissionMixin, generics.ListAPIView):
    """GET /events/{id}/exhibitors/{xid}/leads/ — the organiser's read-only view."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = ExhibitorLeadSerializer
    pagination_class = None

    def get_queryset(self):
        exhibitor = _exhibitor(self.kwargs)
        return ExhibitorLead.objects.filter(exhibitor=exhibitor).select_related("captured_by")
