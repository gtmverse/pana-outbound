from django.urls import path

from .views import VoiceNoteUploadView

# Mounted at /api/v1/<workspace_id>/voice-notes/ (docs/ai-notetaker.md (A3))
urlpatterns = [
    path('upload/', VoiceNoteUploadView.as_view(), name='workspace-voice-note-upload'),
]
