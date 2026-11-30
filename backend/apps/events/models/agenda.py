import uuid

from django.conf import settings
from django.db import models


class EventSpeaker(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="speakers",
    )
    name = models.CharField(max_length=255)
    company = models.CharField(max_length=255, blank=True)
    position = models.CharField(max_length=255, blank=True)
    image_url = models.URLField(max_length=1000, blank=True)
    bio = models.TextField(blank=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_speakers"
        ordering = ["sort_order", "name"]

    def __str__(self):
        return self.name


class EventAgendaDay(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="agenda_days",
    )
    label = models.CharField(max_length=255)
    date = models.DateField(null=True, blank=True)
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_agenda_days"
        ordering = ["sort_order", "date", "label"]

    def __str__(self):
        return self.label


class EventAgendaSession(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="agenda_sessions",
    )
    day = models.ForeignKey(
        EventAgendaDay,
        on_delete=models.CASCADE,
        related_name="sessions",
        null=True,
        blank=True,
    )
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    start_time = models.TimeField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)
    location = models.CharField(
        max_length=255,
        blank=True,
        help_text="Room or location (supports parallel sessions at the same time)",
    )
    sort_order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_agenda_sessions"
        ordering = ["sort_order", "start_time", "title"]

    def __str__(self):
        return self.title


class EventSessionSpeaker(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    session = models.ForeignKey(
        EventAgendaSession,
        on_delete=models.CASCADE,
        related_name="session_speakers",
    )
    speaker = models.ForeignKey(
        EventSpeaker,
        on_delete=models.CASCADE,
        related_name="session_assignments",
    )
    talk_title = models.CharField(max_length=500, blank=True)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "event_session_speakers"
        ordering = ["sort_order", "speaker__name"]
        unique_together = [["session", "speaker"]]

    def __str__(self):
        return f"{self.speaker.name} — {self.session.title}"
