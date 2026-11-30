import uuid

from django.conf import settings
from django.db import models


class SocialSignal(models.Model):
    class Platform(models.TextChoices):
        LINKEDIN = "linkedin", "LinkedIn"
        TWITTER = "twitter", "Twitter"

    class SignalType(models.TextChoices):
        SPEAKER_POST = "speaker_post", "Speaker post"
        SPEAKER_ENGAGEMENT = "speaker_engagement", "Speaker engagement"
        HASHTAG_POST = "hashtag_post", "Hashtag post"
        COMMENT = "comment", "Comment"
        LIKE = "like", "Like"
        REPOST = "repost", "Repost"
        EVENT_PAGE_RSVP = "event_page_rsvp", "Event page RSVP"
        PROFILE_MENTION = "profile_mention", "Profile mention"

    class ReviewStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        ENRICHED_PENDING_REVIEW = "enriched_pending_review", "Enriched — pending review"
        APPROVED = "approved", "Approved"
        DISMISSED = "dismissed", "Dismissed"

    class AuthorKind(models.TextChoices):
        PERSON = "person", "Person"
        COMPANY = "company", "Company"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="social_signals",
    )
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="social_signals",
    )
    platform = models.CharField(max_length=20, choices=Platform.choices)
    signal_type = models.CharField(max_length=30, choices=SignalType.choices)

    social_handle = models.CharField(max_length=200)
    social_name = models.CharField(max_length=200, blank=True)
    social_profile_url = models.URLField(max_length=1000, blank=True)
    social_headline = models.CharField(max_length=500, blank=True)
    avatar_url = models.URLField(max_length=1000, blank=True)

    post_url = models.URLField(max_length=1000, blank=True)
    post_content = models.TextField(blank=True)
    signal_date = models.DateTimeField()
    engagement_count = models.IntegerField(default=0)

    signal_score = models.IntegerField(default=0)
    score_breakdown = models.JSONField(default=dict, blank=True)

    icp_score = models.IntegerField(null=True, blank=True)
    icp_score_breakdown = models.JSONField(default=dict, blank=True)
    icp_match_status = models.CharField(
        max_length=20,
        choices=[
            ("strong", "Strong ICP match"),
            ("partial", "Partial match"),
            ("weak", "Weak match"),
            ("unknown", "Not evaluated"),
        ],
        default="unknown",
    )

    person = models.ForeignKey(
        "leads.Person",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="social_signals",
    )
    lead = models.ForeignKey(
        "leads.Lead",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="social_signals",
    )

    review_status = models.CharField(
        max_length=30,
        default=ReviewStatus.PENDING,
        choices=ReviewStatus.choices,
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reviewed_social_signals",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)

    enrichment_data = models.JSONField(default=dict, blank=True)
    intelligence_data = models.JSONField(default=dict, blank=True)
    author_kind = models.CharField(
        max_length=20,
        choices=AuthorKind.choices,
        default=AuthorKind.PERSON,
    )

    scraped_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "social_signals"
        constraints = [
            models.UniqueConstraint(
                fields=("event", "platform", "social_handle"),
                name="unique_signal_author_per_event_platform",
            ),
        ]
        indexes = [
            models.Index(fields=["event", "review_status", "signal_score"]),
            models.Index(fields=["workspace", "scraped_at"]),
            models.Index(fields=["event", "author_kind", "review_status"]),
        ]
        ordering = ["-signal_score", "-signal_date"]

    def __str__(self):
        return f"{self.social_name or self.social_handle} ({self.signal_type})"
