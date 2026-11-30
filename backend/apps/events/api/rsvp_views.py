from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView
from django.shortcuts import get_object_or_404
from apps.events.models.invitation import EventInvitation

class PublicRSVPDetailsView(APIView):
    """
    GET /api/public/rsvp/<token>/
    Returns invitation details safely for form pre-fill.
    """
    permission_classes = []  # Public endpoint

    def get(self, request, token, *args, **kwargs):
        invitation = get_object_or_404(EventInvitation, token=token)
        return Response({
            'id': str(invitation.id),
            'name': invitation.name,
            'phone': invitation.phone,
            'email': invitation.email,
            'event_id': str(invitation.event.id),
            'event_name': invitation.event.name,
            'status': invitation.status,
        })


