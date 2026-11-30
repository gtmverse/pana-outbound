import uuid

from django.db import models


class PreEventSignalConfig(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.OneToOneField(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="signal_config",
    )
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="signal_configs",
    )
    is_active = models.BooleanField(
        default=False,
        help_text="When True, Celery Beat schedules recurring scrapes. "
        "One-time Run scrape works regardless of this flag.",
    )
    hashtags = models.JSONField(default=list, blank=True)
    speaker_handles = models.JSONField(default=list, blank=True)
    linkedin_event_url = models.URLField(max_length=1000, null=True, blank=True)
    twitter_search_terms = models.JSONField(default=list, blank=True)
    last_scraped_at = models.DateTimeField(null=True, blank=True)
    scrape_frequency_hours = models.IntegerField(
        default=24,
        help_text="Minimum hours between scheduled scrapes when is_active is True.",
    )
    auto_dismiss_below_icp = models.IntegerField(
        null=True,
        blank=True,
        help_text="Auto-dismiss signals with ICP score below this threshold",
    )
    max_engager_scrapes_per_run = models.IntegerField(
        default=20,
        help_text="Cap linkedin-post-reactions Apify runs per scrape (cost control)",
    )
    raw_payload = models.JSONField(default=dict, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "pre_event_signal_configs"

    def __str__(self):
        return f"Signal config for {self.event.name}"
