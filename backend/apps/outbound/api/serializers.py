from rest_framework import serializers

from apps.outbound.models import Account, AutopilotCampaign, CampaignLead, CompanyProfile, ICP

FILTER_KEYS = (
    "person_titles",
    "person_seniorities",
    "person_locations",
    "organization_num_employees_ranges",
    "organization_locations",
    "q_organization_keyword_tags",
    "organization_industries",
    "technologies",
    # Website checks from a free-text search, e.g. "Has a free trial button".
    "site_checks",
)


def _clean_str_list(value, *, limit=25, max_len=200):
    if value in (None, ""):
        return []
    if not isinstance(value, list):
        raise serializers.ValidationError("Must be a list of strings.")
    out = []
    for item in value:
        text = str(item or "").strip()[:max_len]
        if text and text not in out:
            out.append(text)
    return out[:limit]


class CompanyProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = CompanyProfile
        fields = [
            "website_url", "company_name", "logo_url", "summary", "offering", "value_props",
            "proof_points", "target_customers", "competitors", "tone",
            "description", "booking_url", "reply_mode",
            "status", "error", "analyzed_at",
        ]
        read_only_fields = ["status", "error", "analyzed_at", "logo_url"]

    def validate(self, attrs):
        for key in ("value_props", "proof_points", "target_customers", "competitors"):
            if key in attrs:
                attrs[key] = _clean_str_list(attrs[key], max_len=500)
        return attrs


class AnalyzeSerializer(serializers.Serializer):
    website_url = serializers.CharField(max_length=500)


class EventDetailsSerializer(serializers.Serializer):
    event_name = serializers.CharField(max_length=255)
    event_description = serializers.CharField(max_length=4000, required=False, allow_blank=True)
    event_url = serializers.URLField(max_length=500, required=False, allow_blank=True)
    event_date = serializers.CharField(max_length=100, required=False, allow_blank=True)
    event_location = serializers.CharField(max_length=255, required=False, allow_blank=True)


class EventProspectStartSerializer(EventDetailsSerializer):
    event_role = serializers.ChoiceField(choices=["attending", "exhibiting", "sponsoring", "speaking"], required=False)
    booth = serializers.CharField(max_length=100, required=False, allow_blank=True)
    hashtags = serializers.ListField(child=serializers.CharField(max_length=100), allow_empty=False, max_length=20)
    max_people = serializers.IntegerField(required=False, min_value=1, max_value=1000)


class EventGroupsSerializer(serializers.Serializer):
    group_ids = serializers.ListField(child=serializers.CharField(max_length=20), allow_empty=False, max_length=20)


class EventSequenceStepSerializer(serializers.Serializer):
    delay_days = serializers.IntegerField(min_value=0, max_value=60)
    subject = serializers.CharField(max_length=500)
    body = serializers.CharField(max_length=10000)


class EventCampaignSerializer(EventGroupsSerializer):
    steps = EventSequenceStepSerializer(many=True, allow_empty=False)
    mailbox_ids = serializers.ListField(child=serializers.UUIDField(), allow_empty=False)
    mode = serializers.ChoiceField(choices=["review_first", "autopilot"], default="review_first")
    budget = serializers.DictField(required=False)
    name = serializers.CharField(max_length=255, required=False, allow_blank=True)


class AutostartSerializer(serializers.Serializer):
    website_url = serializers.CharField(max_length=500, required=False, allow_blank=True)
    description = serializers.CharField(max_length=4000, required=False, allow_blank=True)
    booking_url = serializers.URLField(max_length=500, required=False, allow_blank=True)
    restart = serializers.BooleanField(required=False, default=False)
    # Stop after proposing segments so you can pick, edit and approve them.
    review = serializers.BooleanField(required=False, default=True)

    def validate(self, attrs):
        # A bare restart reuses the previous run's website/description (filled in by the view).
        if attrs.get("restart") and not (attrs.get("website_url") or "").strip() and not (attrs.get("description") or "").strip():
            return attrs
        if not (attrs.get("website_url") or "").strip() and len((attrs.get("description") or "").strip()) < 20:
            raise serializers.ValidationError(
                "Enter your website, or describe what you sell in a sentence or two."
            )
        return attrs


class ICPSerializer(serializers.ModelSerializer):
    class Meta:
        model = ICP
        fields = [
            "id", "name", "description", "source", "filters", "persona", "exclusions", "includes",
            "estimated_total", "fit_score", "parent", "is_exhausted", "is_active",
            "seller_website", "created_at", "updated_at",
        ]
        read_only_fields = [
            "id", "source", "estimated_total", "fit_score", "parent", "is_exhausted",
            "created_at", "updated_at",
        ]

    def validate_filters(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("Must be an object.")
        return {k: _clean_str_list(value.get(k)) for k in FILTER_KEYS if value.get(k)}

    def validate_persona(self, value):
        value = value or {}
        if not isinstance(value, dict):
            raise serializers.ValidationError("Must be an object.")
        return {
            "pains": _clean_str_list(value.get("pains"), limit=10, max_len=300),
            "angle": str(value.get("angle") or "")[:500],
        }

    def validate_exclusions(self, value):
        value = value or {}
        if not isinstance(value, dict):
            raise serializers.ValidationError("Must be an object.")
        return {
            **value,
            "domains": _clean_str_list(value.get("domains"), limit=200),
            "company_names": _clean_str_list(value.get("company_names"), limit=200),
        }

    def validate_includes(self, value):
        if not isinstance(value or {}, dict):
            raise serializers.ValidationError("Must be an object.")
        return value or {}

    def validate(self, attrs):
        # Countries, projects and lists: list ids must be this workspace's.
        if "exclusions" in attrs or "includes" in attrs:
            from apps.outbound.services import audience

            workspace_id = getattr(self.instance, "workspace_id", None) or self.context.get("workspace_id")
            excl = attrs.get("exclusions", getattr(self.instance, "exclusions", None) or {})
            inc = attrs.get("includes", getattr(self.instance, "includes", None) or {})
            rules, inc = audience.clean(excl, inc, workspace_id)
            attrs["exclusions"] = {
                "domains": _clean_str_list(excl.get("domains"), limit=200),
                "company_names": _clean_str_list(excl.get("company_names"), limit=200),
                **{k: rules[k] for k in ("countries", "projects", "lists")},
            }
            attrs["includes"] = inc
        return attrs

    def update(self, instance, validated_data):
        # Changing who we target restarts paging from the first result page.
        if "filters" in validated_data and validated_data["filters"] != instance.filters:
            instance.apollo_next_page = 1
            instance.is_exhausted = False
            instance.estimated_total = None
        return super().update(instance, validated_data)


class ICPFromTextSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=2000)


class BudgetSerializer(serializers.Serializer):
    max_total_credits = serializers.DecimalField(max_digits=12, decimal_places=4, required=False, allow_null=True, min_value=0)
    max_daily_credits = serializers.DecimalField(max_digits=12, decimal_places=4, required=False, allow_null=True, min_value=0)
    max_leads_per_day = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    end_date = serializers.DateField(required=False, allow_null=True)


class CampaignSerializer(serializers.ModelSerializer):
    icp_name = serializers.CharField(source="icp.name", read_only=True)
    fit_score = serializers.IntegerField(source="icp.fit_score", read_only=True, allow_null=True)
    mailbox_ids = serializers.SerializerMethodField()
    budget = serializers.SerializerMethodField()
    stats = serializers.SerializerMethodField()
    source_website = serializers.SerializerMethodField()

    class Meta:
        model = AutopilotCampaign
        fields = [
            "id", "name", "icp", "icp_name", "status", "pause_reason", "mode", "tone",
            "mailbox_ids", "email_sequence", "budget", "stats", "review_batch_size", "sample_size",
            "review_approved", "performance", "capacity_weight", "auto_created", "fit_score",
            "source_website", "channel_steps", "linkedin_sequence", "last_run_at", "created_at", "updated_at",
        ]
        read_only_fields = fields

    def get_source_website(self, obj):
        """The website this segment was suggested from ("" for segments made by hand)."""
        if obj.source_website:
            return obj.source_website
        jobs = sorted(obj.autostart_jobs.all(), key=lambda j: j.started_at)
        return next((j.website_url for j in jobs if j.website_url), "")

    def get_mailbox_ids(self, obj):
        return [str(m.id) for m in obj.mailboxes.all()]

    def get_budget(self, obj):
        return {
            "max_total_credits": str(obj.max_total_credits) if obj.max_total_credits is not None else None,
            "max_daily_credits": str(obj.max_daily_credits) if obj.max_daily_credits is not None else None,
            "max_leads_per_day": obj.max_leads_per_day,
            "end_date": obj.end_date.isoformat() if obj.end_date else None,
        }

    def get_stats(self, obj):
        from apps.outbound.services.autopilot import campaign_stats

        return campaign_stats(obj)


class CampaignUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=255, required=False)
    mode = serializers.ChoiceField(choices=AutopilotCampaign.Mode.choices, required=False)
    tone = serializers.CharField(max_length=255, required=False, allow_blank=True)
    mailbox_ids = serializers.ListField(child=serializers.UUIDField(), required=False)
    budget = BudgetSerializer(required=False)
    # Before a mailbox: people to find first, per segment (1 to 20).
    sample_size = serializers.IntegerField(required=False, min_value=1, max_value=20)


class AutoCreateSerializer(serializers.Serializer):
    icp_id = serializers.UUIDField()
    mailbox_ids = serializers.ListField(child=serializers.UUIDField(), allow_empty=True, required=False, default=list)
    # Save as draft: nothing runs, so no mailbox is needed yet (launching asks for one).
    draft = serializers.BooleanField(required=False, default=False)
    mode = serializers.ChoiceField(choices=AutopilotCampaign.Mode.choices, default=AutopilotCampaign.Mode.REVIEW_FIRST)
    tone = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    budget = BudgetSerializer(required=False)
    name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    # Multichannel plan: [{"channel": "email"|"linkedin", "action": ..., "wait_days": n}].
    # Left out = the classic 3-email sequence.
    channel_steps = serializers.ListField(child=serializers.DictField(), required=False, allow_empty=True, max_length=20)
    linkedin_connection_ids = serializers.ListField(child=serializers.UUIDField(), required=False, allow_empty=True)


class WriteCopySerializer(serializers.Serializer):
    icp_id = serializers.UUIDField()
    channel_steps = serializers.ListField(child=serializers.DictField(), allow_empty=False, max_length=20)
    tone = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class SequencePlanSerializer(serializers.Serializer):
    channel_steps = serializers.ListField(child=serializers.DictField(), allow_empty=False, max_length=20)


class ManualEmailSerializer(serializers.Serializer):
    step = serializers.IntegerField(min_value=1)
    subject = serializers.CharField(max_length=500, allow_blank=True)
    body = serializers.CharField(max_length=10000, allow_blank=True)


class ManualEmailsSerializer(serializers.Serializer):
    emails = ManualEmailSerializer(many=True, allow_empty=False)
    send = serializers.BooleanField(default=False)


class CampaignLeadSerializer(serializers.ModelSerializer):
    lead_id = serializers.UUIDField(read_only=True, allow_null=True)
    name = serializers.SerializerMethodField()
    title = serializers.SerializerMethodField()
    company = serializers.SerializerMethodField()
    email = serializers.SerializerMethodField()
    domain = serializers.SerializerMethodField()
    country = serializers.SerializerMethodField()
    company_size = serializers.SerializerMethodField()
    linkedin_url = serializers.SerializerMethodField()

    class Meta:
        model = CampaignLead
        fields = [
            "id", "lead_id", "name", "title", "company", "email", "stage",
            "personalization", "credits_spent", "updated_at", "error",
            "domain", "country", "company_size", "linkedin_url",
        ]

    def _account(self, obj):
        return obj.lead.account if obj.lead and obj.lead.account_id else None

    def get_domain(self, obj):
        acc = self._account(obj)
        return acc.domain if acc else ""

    def get_country(self, obj):
        acc = self._account(obj)
        return (acc.country if acc else "") or (obj.lead.country if obj.lead else "")

    def get_company_size(self, obj):
        from apps.outbound.services.segment_insights import UNKNOWN, size_band

        acc = self._account(obj)
        band = size_band((acc.employee_count if acc else None) or (obj.lead.employee_count if obj.lead else None))
        return "" if band == UNKNOWN else band

    def get_linkedin_url(self, obj):
        return (obj.lead.linkedin_url or "") if obj.lead else ""

    def get_name(self, obj):
        if obj.lead:
            return obj.lead.display_name or f"{obj.lead.first_name} {obj.lead.last_name}".strip()
        return (obj.preview or {}).get("first_name", "")

    def get_title(self, obj):
        return obj.lead.job_title if obj.lead else (obj.preview or {}).get("title", "")

    def get_company(self, obj):
        return obj.lead.company if obj.lead else (obj.preview or {}).get("company", "")

    def get_email(self, obj):
        return (obj.lead.email or "") if obj.lead else ""


class AccountSerializer(serializers.ModelSerializer):
    contacts_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Account
        fields = [
            "id", "name", "domain", "industry", "employee_count", "city", "country",
            "linkedin_url", "website_url", "technologies", "contacts_count", "created_at",
        ]


class ProspectSearchSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    plan = serializers.DictField(required=False)
    page = serializers.IntegerField(min_value=1, max_value=500, default=1)

    def validate(self, attrs):
        if not (attrs.get("text") or "").strip() and not attrs.get("plan"):
            raise serializers.ValidationError("Describe who you want to find.")
        return attrs


class SiteCheckSerializer(serializers.Serializer):
    checks = serializers.ListField(child=serializers.CharField(max_length=200), min_length=1, max_length=3)
    domains = serializers.ListField(child=serializers.CharField(max_length=255), min_length=1, max_length=10)
