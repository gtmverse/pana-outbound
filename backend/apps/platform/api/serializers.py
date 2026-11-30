from django.core.validators import validate_email
from django.utils.text import slugify
from rest_framework import serializers

from apps.platform.models.event_directory import (
    EventDirectoryEntry,
    EventDirectoryImportBatch,
    EventDirectoryStatus,
)
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.platform.models.site_scrape import SiteScrapeEntity, SiteScrapeJob, SiteScrapePage
from apps.users.models import User


class PlatformMeSerializer(serializers.Serializer):
    has_access = serializers.BooleanField()
    role = serializers.CharField(allow_null=True)
    portal_enabled = serializers.BooleanField()
    from_env_bootstrap = serializers.BooleanField(required=False)


class PlatformAdminUserSerializer(serializers.ModelSerializer):
    email = serializers.EmailField(source="user.email", read_only=True)
    name = serializers.CharField(source="user.name", read_only=True)
    user_id = serializers.UUIDField(source="user.id", read_only=True)
    granted_by_email = serializers.EmailField(
        source="granted_by.email",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = PlatformAdmin
        fields = (
            "id",
            "user_id",
            "email",
            "name",
            "role",
            "is_active",
            "granted_by_email",
            "granted_at",
            "updated_at",
        )
        read_only_fields = fields


class PlatformAdminCreateSerializer(serializers.Serializer):
    email = serializers.EmailField()
    role = serializers.ChoiceField(choices=PlatformAdminRole.choices)

    def validate_email(self, value):
        email = value.strip().lower()
        if not User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError(
                "No user account exists with this email. They must sign up first."
            )
        return email


class PlatformAdminUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlatformAdmin
        fields = ("role", "is_active")


class PlatformProvisionWorkspaceSerializer(serializers.Serializer):
    workspace_name = serializers.CharField(max_length=255)
    owner_email = serializers.CharField(
        max_length=254,
        required=False,
        allow_blank=True,
        default="",
    )
    plan_segment = serializers.ChoiceField(
        choices=["team", "individual"],
        required=False,
    )

    def validate_workspace_name(self, value):
        name = (value or "").strip()
        if not name:
            raise serializers.ValidationError("Workspace name is required.")
        return name

    def validate_owner_email(self, value):
        email = (value or "").strip().lower()
        if not email:
            return ""
        validate_email(email)
        return email


class EventDirectoryEntrySerializer(serializers.ModelSerializer):
    source_workspace_name = serializers.SerializerMethodField()
    is_workspace_submission = serializers.SerializerMethodField()

    class Meta:
        model = EventDirectoryEntry
        fields = (
            "id",
            "slug",
            "name",
            "status",
            "start_date",
            "end_date",
            "event_dates_raw",
            "location",
            "format",
            "industry",
            "audience_segment",
            "price_bracket",
            "short_description",
            "meta_title",
            "meta_description",
            "event_url",
            "ticket_url",
            "organiser_name",
            "logo_url",
            "payload",
            "source_item_id",
            "source_workspace_name",
            "is_workspace_submission",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    def get_source_workspace_name(self, obj):
        payload = obj.payload if isinstance(obj.payload, dict) else {}
        return payload.get("source_workspace_name") or ""

    def get_is_workspace_submission(self, obj):
        payload = obj.payload if isinstance(obj.payload, dict) else {}
        return payload.get("source") in ("owned_event", "discovered_event")


class EventDirectoryEntryWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = EventDirectoryEntry
        fields = (
            "slug",
            "name",
            "status",
            "start_date",
            "end_date",
            "event_dates_raw",
            "location",
            "format",
            "industry",
            "audience_segment",
            "price_bracket",
            "short_description",
            "meta_title",
            "meta_description",
            "event_url",
            "ticket_url",
            "organiser_name",
            "logo_url",
            "payload",
            "source_item_id",
        )

    def validate_status(self, value):
        if value not in EventDirectoryStatus.values:
            raise serializers.ValidationError("Invalid status.")
        return value

    def validate(self, attrs):
        from apps.platform.services.directory_taxonomy import apply_directory_taxonomy

        name = attrs.get("name") or (self.instance.name if self.instance else "")
        slug = attrs.get("slug") or (self.instance.slug if self.instance else "")
        if not slug and name:
            attrs["slug"] = slugify(name)[:255]
        if not attrs.get("slug"):
            raise serializers.ValidationError({"slug": "Slug is required."})
        apply_directory_taxonomy(attrs)
        return attrs


class EventDirectoryImportBatchSerializer(serializers.ModelSerializer):
    uploaded_by_email = serializers.EmailField(
        source="uploaded_by.email",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = EventDirectoryImportBatch
        fields = (
            "id",
            "filename",
            "status",
            "stats",
            "uploaded_by_email",
            "created_at",
        )


class SiteScrapeDiscoverSerializer(serializers.Serializer):
    url = serializers.URLField(max_length=2000)
    use_browser = serializers.BooleanField(required=False, default=True)

    def validate_url(self, value):
        from apps.platform.services.site_intelligence.crawler import (
            normalize_url,
            scrape_target_block_reason,
        )

        url = normalize_url(value or "")
        if not url:
            raise serializers.ValidationError("URL is required.")
        reason = scrape_target_block_reason(url)
        if reason:
            raise serializers.ValidationError(reason)
        return url


class SiteScrapeJobCreateSerializer(serializers.Serializer):
    url = serializers.URLField(max_length=2000)
    max_pages = serializers.IntegerField(required=False, min_value=1, max_value=30, default=15)
    extract_speakers = serializers.BooleanField(required=False, default=True)
    extract_sponsors = serializers.BooleanField(required=False, default=True)
    extract_exhibitors = serializers.BooleanField(required=False, default=True)
    extract_attendees = serializers.BooleanField(required=False, default=True)
    extract_other = serializers.BooleanField(required=False, default=True)
    translate_to_english = serializers.BooleanField(required=False, default=True)
    use_browser = serializers.BooleanField(required=False, default=True)
    follow_internal_links = serializers.BooleanField(
        required=False,
        default=False,
        help_text=(
            "When false (default), only the provided URL is scraped. "
            "When true, crawl selected same-domain pages / BFS internal links."
        ),
    )
    selected_urls = serializers.ListField(
        child=serializers.URLField(max_length=2000),
        required=False,
        allow_empty=True,
        max_length=40,
        help_text="Same-domain pages chosen in the discover step. When set, crawl only these.",
    )

    def validate_url(self, value):
        from apps.platform.services.site_intelligence.crawler import (
            normalize_url,
            scrape_target_block_reason,
        )

        url = normalize_url(value or "")
        if not url:
            raise serializers.ValidationError("URL is required.")
        reason = scrape_target_block_reason(url)
        if reason:
            raise serializers.ValidationError(reason)
        return url

    def validate_selected_urls(self, value):
        from apps.platform.services.site_intelligence.crawler import (
            canonical_page_key,
            normalize_url,
            prefer_url_variant,
            same_registrable_host,
            scrape_target_block_reason,
        )

        seed = normalize_url(self.initial_data.get("url") or "")
        cleaned: list[str] = []
        seen_keys: set[str] = set()
        for raw in value or []:
            u = prefer_url_variant(seed, normalize_url(raw)) if seed else normalize_url(raw)
            if not u:
                continue
            if seed and not same_registrable_host(seed, u):
                raise serializers.ValidationError(
                    f"Selected URL must be on the same domain as the seed: {raw}"
                )
            blocked = scrape_target_block_reason(u)
            if blocked:
                raise serializers.ValidationError(blocked)
            key = canonical_page_key(u)
            if not key or key in seen_keys:
                continue
            seen_keys.add(key)
            cleaned.append(u)
        return cleaned


class SiteScrapeJobListSerializer(serializers.ModelSerializer):
    started_by_email = serializers.EmailField(
        source="started_by.email",
        read_only=True,
        allow_null=True,
    )
    entity_counts = serializers.SerializerMethodField()
    page_count = serializers.SerializerMethodField()

    class Meta:
        model = SiteScrapeJob
        fields = (
            "id",
            "seed_url",
            "status",
            "options",
            "stats",
            "error_message",
            "started_by_email",
            "entity_counts",
            "page_count",
            "directory_entry_id",
            "target_event_id",
            "published_at",
            "publish_stats",
            "created_at",
            "updated_at",
            "completed_at",
        )

    def get_entity_counts(self, obj):
        stats = obj.stats if isinstance(obj.stats, dict) else {}
        if stats.get("entity_counts"):
            return stats["entity_counts"]
        from django.db.models import Count

        rows = obj.entities.values("entity_type").annotate(c=Count("id"))
        out = {
            "speaker": 0,
            "sponsor": 0,
            "exhibitor": 0,
            "attendee": 0,
            "other": 0,
        }
        for row in rows:
            key = row["entity_type"]
            out[key] = row["c"]
        return out

    def get_page_count(self, obj):
        stats = obj.stats if isinstance(obj.stats, dict) else {}
        if stats.get("pages_fetched") is not None:
            return stats["pages_fetched"]
        return obj.pages.count()


class SiteScrapePageSerializer(serializers.ModelSerializer):
    raw_markdown = serializers.SerializerMethodField()

    class Meta:
        model = SiteScrapePage
        fields = (
            "id",
            "url",
            "page_type",
            "http_status",
            "title",
            "language",
            "raw_markdown",
            "classify_meta",
            "fetched_at",
            "created_at",
        )

    def get_raw_markdown(self, obj):
        text = obj.raw_markdown or ""
        # Cap payload size in API responses; full text stays in DB for re-extract
        max_chars = int(self.context.get("raw_markdown_max") or 4000)
        if len(text) <= max_chars:
            return text
        return text[:max_chars] + "\n…[truncated]"


class SiteScrapeEntitySerializer(serializers.ModelSerializer):
    source_page_url = serializers.CharField(
        source="source_page.url",
        read_only=True,
        allow_null=True,
    )

    class Meta:
        model = SiteScrapeEntity
        fields = (
            "id",
            "entity_type",
            "name",
            "title",
            "company",
            "tier",
            "bio",
            "language",
            "name_en",
            "title_en",
            "company_en",
            "tier_en",
            "bio_en",
            "photo_url",
            "website",
            "linkedin_url",
            "twitter_url",
            "evidence_snippet",
            "confidence",
            "extraction_method",
            "review_status",
            "source_page",
            "source_page_url",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "entity_type",
            "name",
            "title",
            "company",
            "tier",
            "bio",
            "language",
            "name_en",
            "title_en",
            "company_en",
            "tier_en",
            "bio_en",
            "photo_url",
            "website",
            "linkedin_url",
            "twitter_url",
            "evidence_snippet",
            "confidence",
            "extraction_method",
            "source_page",
            "source_page_url",
            "created_at",
            "updated_at",
        )


class SiteScrapeEntityReviewSerializer(serializers.Serializer):
    review_status = serializers.ChoiceField(
        choices=("pending", "confirmed", "rejected"),
    )


class SiteScrapeEntityBulkReviewSerializer(serializers.Serializer):
    review_status = serializers.ChoiceField(
        choices=("pending", "confirmed", "rejected"),
    )
    entity_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        allow_empty=False,
    )
    all_pending = serializers.BooleanField(required=False, default=False)
    entity_type = serializers.ChoiceField(
        choices=("speaker", "sponsor", "exhibitor", "attendee", "other"),
        required=False,
        allow_null=True,
    )

    def validate(self, attrs):
        if not attrs.get("all_pending") and not attrs.get("entity_ids"):
            raise serializers.ValidationError(
                "Provide entity_ids or set all_pending=true."
            )
        return attrs


class SiteScrapeAttachSerializer(serializers.Serializer):
    directory_entry_id = serializers.UUIDField(required=False, allow_null=True)
    event_id = serializers.UUIDField(required=False, allow_null=True)

    def validate(self, attrs):
        if "directory_entry_id" not in self.initial_data and "event_id" not in self.initial_data:
            raise serializers.ValidationError(
                "Provide directory_entry_id and/or event_id."
            )
        return attrs


class SiteScrapePublishSerializer(serializers.Serializer):
    directory_entry_id = serializers.UUIDField(required=False, allow_null=True)
    event_id = serializers.UUIDField(required=False, allow_null=True)
    seed_signal_handles = serializers.BooleanField(required=False, default=True)
    entity_types = serializers.ListField(
        child=serializers.ChoiceField(
            choices=("speaker", "sponsor", "exhibitor", "attendee", "other"),
        ),
        required=False,
        allow_empty=False,
    )


class SiteScrapeExtensionCaptureSerializer(serializers.Serializer):
    page_url = serializers.URLField(max_length=2000)
    page_title = serializers.CharField(required=False, allow_blank=True, max_length=512)
    html = serializers.CharField(required=False, allow_blank=True, max_length=500_000)
    text = serializers.CharField(required=False, allow_blank=True, max_length=80_000)
    entity_type_hint = serializers.ChoiceField(
        choices=(
            "",
            "speaker",
            "sponsor",
            "exhibitor",
            "attendee",
            "other",
            "speakers",
            "sponsors",
            "exhibitors",
            "attendees",
        ),
        required=False,
        allow_blank=True,
        default="",
    )
    css_selector = serializers.CharField(
        required=False, allow_blank=True, max_length=2000
    )
    frame_url = serializers.URLField(required=False, allow_blank=True, max_length=2000)
    directory_entry_id = serializers.UUIDField(required=False, allow_null=True)
    job_id = serializers.UUIDField(required=False, allow_null=True)
    auto_confirm = serializers.BooleanField(required=False, default=False)
    translate_to_english = serializers.BooleanField(required=False, default=True)

    def validate(self, attrs):
        if not (attrs.get("html") or "").strip() and not (attrs.get("text") or "").strip():
            raise serializers.ValidationError(
                "Provide html and/or text from the selected container."
            )
        return attrs


class SiteScrapeJobDetailSerializer(SiteScrapeJobListSerializer):
    pages = SiteScrapePageSerializer(many=True, read_only=True)
    entities = SiteScrapeEntitySerializer(many=True, read_only=True)

    class Meta(SiteScrapeJobListSerializer.Meta):
        fields = SiteScrapeJobListSerializer.Meta.fields + ("pages", "entities")
