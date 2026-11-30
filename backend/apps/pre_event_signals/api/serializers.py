from rest_framework import serializers

from apps.leads.serializers.lead_serializer import LeadSerializer
from apps.pre_event_signals.models import PreEventSignalConfig, SignalAccuracyReport, SocialSignal


class PreEventSignalConfigSerializer(serializers.ModelSerializer):
    discovery_status = serializers.SerializerMethodField()
    speaker_candidates = serializers.SerializerMethodField()
    discovery_error = serializers.SerializerMethodField()
    last_scrape_result = serializers.SerializerMethodField()

    class Meta:
        model = PreEventSignalConfig
        fields = [
            "id",
            "event",
            "workspace",
            "is_active",
            "hashtags",
            "speaker_handles",
            "linkedin_event_url",
            "twitter_search_terms",
            "last_scraped_at",
            "scrape_frequency_hours",
            "auto_dismiss_below_icp",
            "max_engager_scrapes_per_run",
            "discovery_status",
            "speaker_candidates",
            "discovery_error",
            "last_scrape_result",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "event",
            "workspace",
            "last_scraped_at",
            "discovery_status",
            "speaker_candidates",
            "discovery_error",
            "last_scrape_result",
            "created_at",
            "updated_at",
        ]

    def _payload(self, obj) -> dict:
        return obj.raw_payload or {}

    def get_discovery_status(self, obj) -> str | None:
        return self._payload(obj).get("discovery_status")

    def get_speaker_candidates(self, obj) -> list:
        return self._payload(obj).get("speaker_candidates") or []

    def get_discovery_error(self, obj) -> str | None:
        return self._payload(obj).get("discovery_error")

    def get_last_scrape_result(self, obj) -> dict | None:
        return self._payload(obj).get("last_scrape_result")


class SocialSignalSerializer(serializers.ModelSerializer):
    lead_slug = serializers.SerializerMethodField()
    lead_display_name = serializers.SerializerMethodField()
    enrichment_status = serializers.SerializerMethodField()
    enrichment_reason = serializers.SerializerMethodField()
    enrichment_result_tag = serializers.SerializerMethodField()
    enriched_email = serializers.SerializerMethodField()
    enriched_phone = serializers.SerializerMethodField()
    enriched_company = serializers.SerializerMethodField()
    enriched_industry = serializers.SerializerMethodField()
    enriched_employee_count = serializers.SerializerMethodField()
    enriched_company_size = serializers.SerializerMethodField()
    enriched_annual_revenue = serializers.SerializerMethodField()
    enriched_funding_stage = serializers.SerializerMethodField()
    is_redacted = serializers.SerializerMethodField()
    author_kind = serializers.CharField(read_only=True)
    post_count = serializers.SerializerMethodField()
    posts = serializers.SerializerMethodField()
    role_labels = serializers.SerializerMethodField()
    attend_likelihood = serializers.SerializerMethodField()
    tagged_people = serializers.SerializerMethodField()
    can_convert_to_lead = serializers.SerializerMethodField()

    class Meta:
        model = SocialSignal
        fields = [
            "id",
            "event",
            "platform",
            "signal_type",
            "author_kind",
            "social_handle",
            "social_name",
            "social_profile_url",
            "social_headline",
            "avatar_url",
            "post_url",
            "post_content",
            "post_count",
            "posts",
            "role_labels",
            "attend_likelihood",
            "tagged_people",
            "can_convert_to_lead",
            "signal_date",
            "engagement_count",
            "signal_score",
            "score_breakdown",
            "icp_score",
            "icp_score_breakdown",
            "icp_match_status",
            "person",
            "lead",
            "lead_slug",
            "lead_display_name",
            "enrichment_status",
            "enrichment_reason",
            "enrichment_result_tag",
            "enriched_email",
            "enriched_phone",
            "enriched_company",
            "enriched_industry",
            "enriched_employee_count",
            "enriched_company_size",
            "enriched_annual_revenue",
            "enriched_funding_stage",
            "is_redacted",
            "review_status",
            "reviewed_by",
            "reviewed_at",
            "scraped_at",
        ]
        read_only_fields = fields

    def _enrichment(self, obj) -> dict:
        if obj.enrichment_data:
            return obj.enrichment_data
        if obj.lead_id and obj.lead:
            return (obj.lead.raw_payload or {}).get("enrichment") or {}
        return {}

    def get_lead_slug(self, obj) -> str | None:
        if obj.lead_id and obj.lead:
            return obj.lead.slug
        return None

    def get_lead_display_name(self, obj) -> str | None:
        if obj.lead_id and obj.lead:
            return obj.lead.display_name or obj.lead.first_name
        return None

    def get_enrichment_status(self, obj) -> str | None:
        data = self._enrichment(obj)
        return data.get("status")

    def get_enrichment_reason(self, obj) -> str | None:
        data = self._enrichment(obj)
        return data.get("reason")

    def get_enrichment_result_tag(self, obj) -> str | None:
        data = self._enrichment(obj)
        return data.get("result_tag")

    def get_enriched_email(self, obj) -> str | None:
        if obj.review_status != SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW:
            return None
        return (obj.enrichment_data or {}).get("email") or None

    def get_enriched_phone(self, obj) -> str | None:
        if obj.review_status != SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW:
            return None
        return (obj.enrichment_data or {}).get("phone") or None

    def get_enriched_company(self, obj) -> str | None:
        if obj.review_status != SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW:
            return None
        return (obj.enrichment_data or {}).get("company") or None

    def _enriched_field(self, obj, key: str):
        if obj.review_status != SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW:
            return None
        value = (obj.enrichment_data or {}).get(key)
        if value in (None, ""):
            return None
        return value

    def get_enriched_industry(self, obj) -> str | None:
        return self._enriched_field(obj, "industry")

    def get_enriched_employee_count(self, obj) -> int | None:
        return self._enriched_field(obj, "employee_count")

    def get_enriched_company_size(self, obj) -> str | None:
        return self._enriched_field(obj, "company_size")

    def get_enriched_annual_revenue(self, obj) -> str | None:
        return self._enriched_field(obj, "annual_revenue")

    def get_enriched_funding_stage(self, obj) -> str | None:
        return self._enriched_field(obj, "funding_stage")

    def get_is_redacted(self, obj) -> bool:
        return obj.review_status == SocialSignal.ReviewStatus.PENDING

    def _intelligence(self, obj) -> dict:
        return obj.intelligence_data or {}

    def get_post_count(self, obj) -> int:
        intel = self._intelligence(obj)
        if intel.get("post_count") is not None:
            return int(intel["post_count"])
        return 1 if obj.post_url or obj.post_content else 0

    def get_posts(self, obj) -> list:
        posts = self._intelligence(obj).get("posts") or []
        if posts:
            return posts
        if obj.post_url or obj.post_content:
            return [
                {
                    "post_url": obj.post_url or "",
                    "post_content": obj.post_content or "",
                    "signal_date": (
                        obj.signal_date.isoformat() if obj.signal_date else None
                    ),
                    "engagement_count": obj.engagement_count or 0,
                    "signal_type": obj.signal_type,
                }
            ]
        return []

    def get_role_labels(self, obj) -> list:
        return self._intelligence(obj).get("role_labels") or []

    def get_attend_likelihood(self, obj) -> dict | None:
        value = self._intelligence(obj).get("attend_likelihood")
        return value if isinstance(value, dict) else None

    def get_tagged_people(self, obj) -> list:
        return self._intelligence(obj).get("tagged_people") or []

    def get_can_convert_to_lead(self, obj) -> bool:
        return obj.author_kind != SocialSignal.AuthorKind.COMPANY

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.review_status == SocialSignal.ReviewStatus.PENDING:
            data["post_content"] = ""
            data["post_url"] = ""
            data["social_profile_url"] = ""
            data["avatar_url"] = ""
            data["social_handle"] = ""
        elif instance.review_status == SocialSignal.ReviewStatus.ENRICHED_PENDING_REVIEW:
            enrichment = instance.enrichment_data or {}
            data["social_profile_url"] = enrichment.get("linkedin_url") or data.get("social_profile_url") or ""
            data["social_headline"] = enrichment.get("job_title") or data.get("social_headline") or ""
            if enrichment.get("company"):
                title = enrichment.get("job_title") or ""
                data["social_headline"] = f"{title} · {enrichment['company']}".strip(" · ")
            data["post_content"] = instance.post_content or ""
            data["post_url"] = instance.post_url or ""
        return data


class SocialSignalReviewSerializer(serializers.ModelSerializer):
    class Meta:
        model = SocialSignal
        fields = ["review_status"]


class ConvertToLeadResponseSerializer(serializers.Serializer):
    signal = SocialSignalSerializer()
    lead = LeadSerializer()
    created = serializers.BooleanField()


class BulkApproveSerializer(serializers.Serializer):
    min_score = serializers.IntegerField(required=False, min_value=0, max_value=100)
    signal_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        allow_empty=False,
    )

    def validate(self, attrs):
        if attrs.get("min_score") is None and not attrs.get("signal_ids"):
            raise serializers.ValidationError(
                "Provide min_score and/or signal_ids."
            )
        return attrs


class DiscoverSpeakersSerializer(serializers.Serializer):
    source = serializers.ChoiceField(choices=["linkedin_event", "website"])
    url = serializers.CharField(required=False, allow_blank=True, max_length=1000)


class SpeakerHandleItemSerializer(serializers.Serializer):
    platform = serializers.CharField(default="linkedin")
    handle = serializers.CharField()


class ConfirmSpeakersSerializer(serializers.Serializer):
    speaker_handles = SpeakerHandleItemSerializer(many=True)


class SignalSummarySerializer(serializers.Serializer):
    pending_count = serializers.IntegerField()
    enriched_count = serializers.IntegerField(required=False, default=0)
    approved_count = serializers.IntegerField()
    dismissed_count = serializers.IntegerField()
    total_count = serializers.IntegerField()
    people_count = serializers.IntegerField(required=False, default=0)
    company_count = serializers.IntegerField(required=False, default=0)
    pending_people_count = serializers.IntegerField(required=False, default=0)
    pending_company_count = serializers.IntegerField(required=False, default=0)
    top_signals = SocialSignalSerializer(many=True)
    platform_breakdown = serializers.DictField(child=serializers.IntegerField())


class SignalAccuracyReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = SignalAccuracyReport
        fields = [
            "generated_at",
            "total_approved",
            "total_matched_attendees",
            "overall_accuracy_pct",
            "accuracy_by_type",
            "accuracy_by_platform",
            "accuracy_by_score_band",
        ]


class ApplyWeightOverridesSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if not isinstance(data, dict):
            raise serializers.ValidationError("Expected a JSON object of signal type weights.")
        validated = {}
        for key, value in data.items():
            try:
                weight = int(value)
            except (TypeError, ValueError) as exc:
                raise serializers.ValidationError({key: "Must be an integer."}) from exc
            if not 10 <= weight <= 100:
                raise serializers.ValidationError({key: "Must be between 10 and 100."})
            validated[key] = weight
        if not validated:
            raise serializers.ValidationError("Provide at least one signal type weight.")
        return validated
