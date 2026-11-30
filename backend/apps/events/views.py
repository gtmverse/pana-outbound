from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from django.shortcuts import get_object_or_404
from .models.event import Event
from .serializers.event_serializer import EventSerializer

from apps.workspaces.models import Workspace

class EventListCreateView(generics.ListCreateAPIView):
    serializer_class = EventSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        return Event.objects.filter(workspace_id=workspace_id)

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get('workspace_id')
        workspace = get_object_or_404(Workspace, id=workspace_id)
        
        # Check if owner is provided in the data (as ID)
        owner_id = self.request.data.get('owner')
        if owner_id:
            # You might want to verify if the owner is part of the workspace
            serializer.save(workspace=workspace, owner_id=owner_id)
        else:
            serializer.save(workspace=workspace, owner=self.request.user)

class EventDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = EventSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        return Event.objects.filter(workspace_id=workspace_id)

class EventActionView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk, action):
        event = get_object_or_404(Event, id=pk, workspace_id=workspace_id)
        
        if action == 'complete':
            event.status = Event.EventStatus.COMPLETED
            event.save()
            return Response({'status': 'completed'})

        if action == 'reopen':
            event.status = Event.EventStatus.ACTIVE
            event.save()
            return Response({'status': 'active'})

        return Response({'errors': 'Invalid action'}, status=status.HTTP_400_BAD_REQUEST)
