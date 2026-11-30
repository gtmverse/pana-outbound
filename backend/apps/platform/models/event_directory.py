import uuid

from django.conf import settings
from django.db import models

from apps.platform.fields import DirectoryEmbeddingField, DirectorySearchVectorField


class EventDirectoryStatus(models.TextChoices):
    DRAFT = "draft", "Draft"
    PUBLISHED = "published", "Published"
    ARCHIVED = "archived", "Archived"


class DirectoryEntrySource(models.TextChoices):
    WEBFLOW = "webflow", "Webflow"
    ADMIN = "admin", "Admin"
    BULK_SYNC = "bulk_sync", "Bulk sync"
    AI_DISCOVERY = "ai_discovery", "AI discovery"
    EXTERNAL_AGENT = "external_agent", "External agent"
    OWNED_EVENT = "owned_event", "Owned event"


class DirectoryVerificationStatus(models.TextChoices):
    UNVERIFIED = "unverified", "Unverified"
    VERIFIED = "verified", "Verified"
    FAILED = "failed", "Failed"


class DirectoryReviewStatus(models.TextChoices):
    PENDING = "pending", "Pending"
    APPROVED = "approved", "Approved"
    REJECTED = "rejected", "Rejected"


class EventDirectoryImportBatch(models.Model):
    class ImportStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        RUNNING = "running", "Running"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="event_directory_imports",
    )
    filename = models.CharField(max_length=512, blank=True, default="")
    status = models.CharField(
        max_length=20,
        choices=ImportStatus.choices,
        default=ImportStatus.COMPLETED,
        db_index=True,
    )
    source_file = models.FileField(
        upload_to="platform/directory-imports/%Y/%m/",
        blank=True,
        null=True,
    )
    stats = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "event_directory_import_batches"
        ordering = ["-created_at"]

    def __str__(self):
        return f"Import {self.id} ({self.filename})"


class EventDirectoryEntry(models.Model):
    """Global curated event catalog (platform-managed, not workspace-scoped)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.SlugField(max_length=255, unique=True)
    name = models.CharField(max_length=512, db_index=True)
    status = models.CharField(
        max_length=20,
        choices=EventDirectoryStatus.choices,
        default=EventDirectoryStatus.PUBLISHED,
        db_index=True,
    )

    start_date = models.DateField(null=True, blank=True, db_index=True)
    end_date = models.DateField(null=True, blank=True)
    event_dates_raw = models.CharField(max_length=255, blank=True, default="")

    location = models.CharField(max_length=255, blank=True, default="", db_index=True)
    normalized_country = models.CharField(max_length=2, blank=True, default="")
    normalized_region = models.CharField(max_length=32, blank=True, default="")
    normalized_city = models.CharField(max_length=128, blank=True, default="")
    schedule_flag = models.CharField(
        max_length=16,
        blank=True,
        default="",
        help_text="Set to past when the event end date has passed. Does not unpublish the row.",
    )
    url_health = models.CharField(
        max_length=16,
        blank=True,
        default="",
        help_text="Weekly re-check of the official URL: ok, broken, or changed.",
    )
    url_checked_at = models.DateTimeField(null=True, blank=True)
    next_edition_requested_at = models.DateTimeField(null=True, blank=True)
    next_edition_checked_at = models.DateTimeField(null=True, blank=True)
    source = models.CharField(
        max_length=32,
        choices=DirectoryEntrySource.choices,
        blank=True,
        default="",
    )
    source_url = models.URLField(max_length=1000, blank=True, default="")
    discovered_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="directory_entries_discovered",
    )
    discovery_job = models.ForeignKey(
        "events.DiscoveryJob",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="directory_entries",
    )
    confidence = models.FloatField(null=True, blank=True)
    verification_status = models.CharField(
        max_length=16,
        choices=DirectoryVerificationStatus.choices,
        default=DirectoryVerificationStatus.UNVERIFIED,
    )
    verified_at = models.DateTimeField(null=True, blank=True)
    review_status = models.CharField(
        max_length=16,
        choices=DirectoryReviewStatus.choices,
        default=DirectoryReviewStatus.APPROVED,
        db_index=True,
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="directory_entries_reviewed",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.TextField(blank=True, default="")
    format = models.CharField(max_length=64, blank=True, default="")
    industry = models.CharField(max_length=128, blank=True, default="", db_index=True)
    audience_segment = models.CharField(max_length=128, blank=True, default="")
    price_bracket = models.CharField(max_length=64, blank=True, default="")

    short_description = models.TextField(blank=True, default="")
    meta_title = models.CharField(max_length=512, blank=True, default="")
    meta_description = models.TextField(blank=True, default="")

    event_url = models.URLField(max_length=1000, blank=True, default="")
    ticket_url = models.URLField(max_length=1000, blank=True, default="")
    organiser_name = models.CharField(max_length=255, blank=True, default="")
    logo_url = models.URLField(max_length=1000, blank=True, default="")

    payload = models.JSONField(default=dict, blank=True)
    embedding = DirectoryEmbeddingField(dimensions=1536)
    search_vector = DirectorySearchVectorField()
    embedding_model = models.CharField(max_length=64, blank=True, default="")
    embedding_hash = models.CharField(max_length=64, blank=True, default="")
    embedding_updated_at = models.DateTimeField(null=True, blank=True)
    source_item_id = models.CharField(
        max_length=64,
        blank=True,
        default="",
        db_index=True,
    )

    import_batch = models.ForeignKey(
        EventDirectoryImportBatch,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="entries",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="event_directory_entries_created",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="event_directory_entries_updated",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_directory_entries"
        ordering = ["name"]
        indexes = [
            models.Index(fields=["status", "start_date"], name="evdir_status_start_idx"),
            models.Index(fields=["industry", "location"], name="evdir_ind_loc_idx"),
            models.Index(fields=["normalized_country"], name="evdir_country_idx"),
            models.Index(fields=["normalized_region"], name="evdir_region_idx"),
            models.Index(fields=["schedule_flag"], name="evdir_sched_flag_idx"),
        ]

    def save(self, *args, **kwargs):
        from apps.platform.services.directory_places import apply_normalized_location
        from apps.platform.services.directory_search import refresh_search_vectors

        apply_normalized_location(self)
        incoming = kwargs.get("update_fields")
        if incoming is not None:
            fields = set(incoming)
            fields.update(
                {"normalized_country", "normalized_region", "normalized_city"}
            )
            kwargs["update_fields"] = list(fields)
        super().save(*args, **kwargs)
        indexed = {
            "name",
            "short_description",
            "meta_description",
            "industry",
            "organiser_name",
            "location",
        }
        if incoming is None or indexed.intersection(incoming):
            refresh_search_vectors([self.id])

    def __str__(self):
        return self.name

    @property
    def has_embedding(self) -> bool:
        return bool(self.embedding)


class EventDirectorySheetIntegration(models.Model):
    """Platform-level Webflow CMS integration for the curated event directory."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    spreadsheet_id = models.CharField(max_length=128, blank=True, default="")
    sheet_tab_name = models.CharField(max_length=128, default="Events")
    spreadsheet_url = models.URLField(max_length=1000, blank=True, default="")
    connected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="event_directory_sheet_integrations",
    )
    oauth_tokens = models.TextField(blank=True, default="")
    sync_enabled = models.BooleanField(default=False)
    sync_interval_seconds = models.PositiveIntegerField(default=30)
    last_synced_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True, default="")
    webflow_site_token = models.TextField(blank=True, default="")
    webflow_collection_id = models.CharField(max_length=64, blank=True, default="")
    webflow_locale_id = models.CharField(max_length=64, blank=True, default="")
    webflow_related_collections = models.JSONField(
        default=dict,
        blank=True,
        help_text=(
            "Related CMS collections: locations, industries, formats, "
            "audiences, prices → collection IDs"
        ),
    )
    last_webflow_sync_stats = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "event_directory_sheet_integrations"

    def set_webflow_token(self, token: str) -> None:
        from apps.integrations.credentials import CredentialVault

        if not (token or "").strip():
            self.webflow_site_token = ""
            return
        self.webflow_site_token = CredentialVault.encrypt_json({"token": token.strip()})

    def get_webflow_token(self) -> str:
        from apps.integrations.credentials import CredentialVault

        if not self.webflow_site_token:
            return ""
        try:
            data = CredentialVault.decrypt_json(self.webflow_site_token)
        except Exception:
            return ""
        return (data.get("token") or "").strip()

    def set_tokens(self, tokens: dict) -> None:
        from apps.integrations.credentials import CredentialVault

        self.oauth_tokens = CredentialVault.encrypt_json(tokens)

    def get_tokens(self) -> dict:
        from apps.integrations.credentials import CredentialVault

        if not self.oauth_tokens:
            return {}
        return CredentialVault.decrypt_json(self.oauth_tokens)

    def __str__(self):
        return f"Sheet sync {self.spreadsheet_id or 'not configured'}"
