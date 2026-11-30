# event-management/backend/apps/events/api/serializers.py
from datetime import datetime, time
from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import URLValidator
from django.db.models import Sum
from rest_framework import serializers
from ..models.event import Event, EventAssetGroup

_url_validator = URLValidator()


def _require_http_url(value, field_label):
    if not value or not str(value).strip():
        return
    try:
        _url_validator(str(value).strip())
    except DjangoValidationError as e:
        raise serializers.ValidationError(
            e.messages[0] if e.messages else f"Enter a valid URL for {field_label}."
        )


def _get_event_actual_expenses(event):
    """Sum of approved expense amounts in workspace base currency."""
    annotated = event.__dict__.get("_actual_expenses_sum")
    if annotated is not None:
        return float(annotated)

    from apps.expenses.models import Expense
    from apps.expenses.models.expense import ExpenseStatus
    from apps.expenses.services.currency_aggregation import sum_amount_base

    return float(
        sum_amount_base(
            Expense.objects.filter(event=event),
            ExpenseStatus.APPROVED,
            workspace_id=str(event.workspace_id),
        )
    )


def _resolved_event_field(attrs, instance, field_name):
    if field_name in attrs:
        return attrs[field_name]
    if instance is not None:
        return getattr(instance, field_name)
    return None


def _combine_event_datetime(event_date, event_time, default_time):
    if event_date is None:
        return None
    return datetime.combine(event_date, event_time or default_time)


def validate_event_datetime_order(
    *,
    start_date,
    start_time,
    end_date,
    end_time,
):
    """Ensure end date/time is strictly after start when both dates are set."""
    if not start_date or not end_date:
        return

    start_dt = _combine_event_datetime(start_date, start_time, time(0, 0))
    end_dt = _combine_event_datetime(end_date, end_time, time(23, 59))
    if end_dt <= start_dt:
        if start_date == end_date and (start_time or end_time):
            raise serializers.ValidationError(
                {"end_time": "End time must be after start time."}
            )
        raise serializers.ValidationError(
            {
                "end_date": (
                    "End date and time must be after start date and time."
                )
            }
        )


class EventAssetGroupSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(
        source="created_by.name", read_only=True, allow_null=True
    )

    class Meta:
        model = EventAssetGroup
        fields = "__all__"
        read_only_fields = ("id", "event", "created_by", "created_at", "updated_at")


class EventSerializer(serializers.ModelSerializer):
    team_name = serializers.CharField(
        source="team.name", read_only=True, allow_null=True
    )
    category_name = serializers.CharField(
        source="category.name", read_only=True, allow_null=True
    )
    category_color = serializers.CharField(
        source="category.color", read_only=True, allow_null=True
    )
    event_type_name = serializers.CharField(
        source="event_type.name", read_only=True, allow_null=True
    )
    event_subtype_name = serializers.CharField(
        source="event_subtype.name", read_only=True, allow_null=True,
    )
    event_type_description = serializers.CharField(
        source="event_type.description", read_only=True, allow_null=True
    )
    company_name = serializers.CharField(
        source="workspace.name", read_only=True, allow_null=True
    )
    company_logo_url = serializers.SerializerMethodField()
    actual_expenses = serializers.SerializerMethodField()
    effective_allocated_budget = serializers.SerializerMethodField()
    budget_base_currency = serializers.SerializerMethodField()
    actual_leads = serializers.SerializerMethodField()
    duplicate_leads = serializers.SerializerMethodField()
    actual_demo_bookings = serializers.IntegerField(read_only=True)
    owner_name = serializers.SerializerMethodField()
    landing_enabled = serializers.SerializerMethodField()
    landing_page_url = serializers.SerializerMethodField()
    landing_page_template_name = serializers.SerializerMethodField()
    owned_landing_page_id = serializers.SerializerMethodField()
    owned_landing_page_name = serializers.SerializerMethodField()
    landing_page_name = serializers.CharField(
        write_only=True,
        required=False,
        allow_blank=True,
        max_length=255,
    )
    external_lead_template_name = serializers.CharField(
        source="external_lead_template.name", read_only=True, allow_null=True
    )
    internal_lead_template_name = serializers.CharField(
        source="internal_lead_template.name", read_only=True, allow_null=True
    )
    is_public_listing = serializers.BooleanField(
        write_only=True,
        required=False,
        allow_null=True,
    )
    cover_image = serializers.CharField(
        max_length=1000,
        allow_blank=True,
        allow_null=True,
        required=False,
    )
    map_link = serializers.CharField(max_length=1000, allow_blank=True, required=False)
    start_date = serializers.DateField(required=False, allow_null=True)
    end_date = serializers.DateField(required=False, allow_null=True)
    start_time = serializers.TimeField(required=False, allow_null=True)
    end_time = serializers.TimeField(required=False, allow_null=True)

    def to_representation(self, instance):
        from apps.events.services.owned_event_public_listing import (
            is_public_listing_toggle_on,
        )

        data = super().to_representation(instance)
        data["is_public_listing"] = is_public_listing_toggle_on(
            instance.public_listing_status
        )
        page = self._owned_landing_page(instance)
        data["owned_landing_page_id"] = str(page.id) if page is not None else None
        data["owned_landing_page_name"] = page.name if page is not None else None
        return data

    def get_company_logo_url(self, obj):
        if obj.workspace and obj.workspace.logo:
            return obj.workspace.logo.preview_url
        return None

    def get_actual_expenses(self, obj):
        return _get_event_actual_expenses(obj)

    def _budget_display(self, obj):
        cached = getattr(obj, "_budget_display_cache", None)
        if cached is not None:
            return cached

        # Fast path for list/detail when workspace (+ optional budget) are
        # select_related and expense totals are annotated — avoids N+1 FX /
        # Workspace lookups that previously stalled sign-in dashboards.
        ws = getattr(obj, "workspace", None)
        budget = getattr(obj, "budget", None)
        annotated_spend = obj.__dict__.get("_actual_expenses_sum")
        if ws is not None and annotated_spend is not None:
            from decimal import Decimal

            base_currency = (ws.currency or "USD").upper()
            if budget is not None:
                allocated_raw = budget.total_budget or Decimal("0")
                allocated_currency = (budget.currency or "USD").upper()
                stored_base = budget.total_budget_base
                stored_ccy = (budget.base_currency_at_save or "").upper()
                if stored_base is not None and stored_ccy == base_currency:
                    allocated_amount = float(stored_base)
                elif allocated_currency == base_currency:
                    allocated_amount = float(allocated_raw)
                else:
                    allocated_amount = None
            else:
                if obj.allocated_budget_base is not None:
                    allocated_amount = float(obj.allocated_budget_base)
                else:
                    allocated_amount = float(obj.allocated_budget or 0)

            if allocated_amount is not None:
                total_spend = float(annotated_spend)
                cached = {
                    "allocated_budget": allocated_amount,
                    "effective_allocated_budget": allocated_amount,
                    "total_spend": total_spend,
                    "base_currency": base_currency,
                    "remaining_budget": max(allocated_amount - total_spend, 0.0),
                }
                obj._budget_display_cache = cached
                return cached

        from apps.expenses.services.expense_roi_service import (
            resolve_event_budget_display,
        )

        cached = resolve_event_budget_display(obj, budget=budget)
        obj._budget_display_cache = cached
        return cached

    def get_effective_allocated_budget(self, obj):
        return self._budget_display(obj)["effective_allocated_budget"]

    def get_budget_base_currency(self, obj):
        return self._budget_display(obj)["base_currency"]

    def get_landing_enabled(self, obj):
        lp = getattr(obj, "landing_page", None) or {}
        return bool(lp.get("enabled"))

    def get_landing_page_url(self, obj):
        lp = getattr(obj, "landing_page", None) or {}
        if not lp.get("enabled"):
            return None
        ws = getattr(obj, "workspace", None)
        if ws is None and getattr(obj, "workspace_id", None):
            from apps.workspaces.models import Workspace

            ws = Workspace.objects.filter(id=obj.workspace_id).only("slug", "subdomain_enabled").first()
        from apps.workspaces.services.public_origin import get_workspace_public_origin

        origin = get_workspace_public_origin(ws) if ws else ""
        if not origin or not obj.id:
            return None
        return f"{origin.rstrip('/')}/e/{obj.id}"

    def get_landing_page_template_name(self, obj):
        tpl = getattr(obj, "landing_page_template", None)
        if tpl is not None:
            return getattr(tpl, "name", None) or None
        return None

    def _owned_landing_page(self, obj):
        from django.core.exceptions import ObjectDoesNotExist

        try:
            return obj.owned_landing_page
        except (ObjectDoesNotExist, AttributeError):
            return None

    def get_owned_landing_page_id(self, obj):
        page = self._owned_landing_page(obj)
        return str(page.id) if page is not None else None

    def get_owned_landing_page_name(self, obj):
        page = self._owned_landing_page(obj)
        return page.name if page is not None else None

    def get_owner_name(self, obj):
        from apps.events.services.event_activity import user_display_name

        owner = getattr(obj, "owner", None)
        if owner is None:
            return None
        return user_display_name(owner)

    def get_actual_leads(self, obj):
        """Prefer list/detail annotation; fall back to association scan on demand."""
        annotated = obj.__dict__.get("actual_leads")
        if isinstance(annotated, int):
            return annotated
        from apps.leads.services.lead_event_scope import lead_ids_associated_with_event

        return len(lead_ids_associated_with_event(obj.workspace_id, obj.id))

    def get_duplicate_leads(self, obj):
        """Extra lead rows for people already counted in ``actual_leads``."""
        rows = obj.__dict__.get("_lead_rows")
        leads = obj.__dict__.get("actual_leads")
        if isinstance(rows, int) and isinstance(leads, int):
            return max(rows - leads, 0)
        return 0

    class Meta:
        model = Event
        fields = "__all__"
        read_only_fields = (
            "id",
            "owner",
            "workspace",
            "created_at",
            "updated_at",
            "landing_page_view_count",
            "allocated_budget_base",
            "allocated_budget_exchange_rate",
            "allocated_budget_rate_date",
            "allocated_budget_base_currency_at_save",
            "directory_entry",
            "public_listing_requested_at",
            "public_listing_reviewed_at",
            "public_listing_reviewed_by",
            "public_listing_status",
        )
        extra_kwargs = {
            "category": {"required": False, "allow_null": True},
            "event_type": {"required": False, "allow_null": True},
            "event_subtype": {"required": False, "allow_null": True},
            "allocated_budget": {"required": False, "allow_null": True},
            "expected_leads": {"required": False, "allow_null": True},
            "expected_demo_bookings": {"required": False, "allow_null": True},
            "expected_revenue": {"required": False, "allow_null": True},
        }

    def validate_badge_design(self, value):
        from apps.events.services.badge_design import sanitize_badge_design

        if value not in (None, "") and not isinstance(value, dict):
            raise serializers.ValidationError("Badge design must be an object.")
        return sanitize_badge_design(value)

    def validate_start_date(self, value):
        if value == "" or value is None:
            return None
        return value

    def validate_end_date(self, value):
        if value == "" or value is None:
            return None
        return value

    def validate_start_time(self, value):
        if value == "" or value is None:
            return None
        return value

    def validate_end_time(self, value):
        if value == "" or value is None:
            return None
        return value

    def validate_category(self, value):
        if value == "" or value is None:
            return None
        return value

    def validate_event_type(self, value):
        if value == "" or value is None:
            return None
        return value
    
    def validate_event_subtype(self, value):
        if value == "" or value is None:
            return None
        return value

    def validate_allocated_budget(self, value):
        if value is None or value == "":
            return Decimal("0")
        return value

    def validate_expected_leads(self, value):
        if value is None or value == "":
            return 0
        return value

    def validate_expected_demo_bookings(self, value):
        if value is None or value == "":
            return 0
        return value

    def validate_expected_revenue(self, value):
        if value is None or value == "":
            return Decimal("0")
        return value

    def validate_default_expense_currency(self, value):
        if not value:
            return value
        code = str(value).strip().upper()
        view = self.context.get("view")
        workspace_id = view.kwargs.get("workspace_id") if view else None
        instance = getattr(self, "instance", None)
        if not workspace_id and instance:
            workspace_id = instance.workspace_id
        if workspace_id:
            from apps.expenses.services.currency_aggregation import (
                validate_expense_currency,
            )
            try:
                return validate_expense_currency(workspace_id, code)
            except ValueError as exc:
                raise serializers.ValidationError(str(exc)) from exc
        return code

    def validate_organizer(self, value):
        if value is None:
            return []
        if isinstance(value, str):
            return [value] if value.strip() else []
        if not isinstance(value, list):
            raise serializers.ValidationError("Organizer must be a list/array")
        return value

    def validate_map_link(self, value):
        if value is None:
            return ""
        value = str(value).strip()
        if not value:
            return ""
        if not value.startswith(("http://", "https://")):
            value = "https://" + value
        try:
            _url_validator(value)
        except DjangoValidationError:
            raise serializers.ValidationError("Map link is invalid.")
        return value

    def validate_cover_image(self, value):
        if value is None:
            return None
        value = str(value).strip()
        if not value:
            return None
        low = value.lower()
        if low.startswith("blob:") or low.startswith("data:"):
            return None
        if not value.startswith(("http://", "https://")):
            value = "https://" + value
        _require_http_url(value, "cover image")
        return value

    def validate_company_participation(self, value):
        from apps.events.services.company_participation import (
            normalize_company_participation,
        )

        return normalize_company_participation(value)

    def validate_target_icp(self, value):
        from apps.events.services.event_icp import normalize_target_icp

        return normalize_target_icp(value)

    def validate_event_goals(self, value):
        from apps.events.services.event_goals import validate_event_goals

        workspace_id = None
        view = self.context.get("view")
        if view:
            workspace_id = view.kwargs.get("workspace_id")
        if workspace_id is None and self.instance:
            workspace_id = str(self.instance.workspace_id)
        return validate_event_goals(value, workspace_id=workspace_id)

    def validate(self, attrs):
        view = self.context.get("view")
        workspace_id = view.kwargs.get("workspace_id") if view else None
        team = attrs.get("team")
        if team is None and getattr(self, "instance", None):
            team = self.instance.team
        if team and workspace_id and str(team.workspace_id) != str(workspace_id):
            raise serializers.ValidationError(
                {"team": "Sub-team must belong to this workspace."}
            )

        icp_profile = attrs.get("icp_profile")
        icp_workspace_id = workspace_id or getattr(self.instance, "workspace_id", None)
        if icp_profile and str(icp_profile.workspace_id) != str(icp_workspace_id):
            raise serializers.ValidationError(
                {"icp_profile": "ICP must belong to this workspace."}
            )

        # Validate subtype belongs to selected type
        event_type = attrs.get("event_type")
        event_subtype = attrs.get("event_subtype")

        # For updates, fallback to existing instance values
        if not event_type and self.instance:
            event_type = self.instance.event_type

        if not event_subtype and self.instance:
            event_subtype = self.instance.event_subtype

        if event_subtype and event_type:
            if not event_type.subtypes.filter(
                subtype_id=event_subtype.subtype_id
            ).exists():
                raise serializers.ValidationError({
                    "event_subtype": (
                        "Selected subtype does not belong to selected type."
                    )
            })

        self._validate_landing_page(attrs, workspace_id=workspace_id)

        self._validate_landing_page(attrs, workspace_id=workspace_id)

        # Validate per-event email template overrides belong to this workspace
        # and are wired to the right trigger type.
        self._validate_lead_template(
            attrs,
            field_name="external_lead_template",
            required_trigger="lead_created",
            label="external",
            workspace_id=workspace_id,
        )
        self._validate_lead_template(
            attrs,
            field_name="internal_lead_template",
            required_trigger="lead_created_internal",
            label="internal",
            workspace_id=workspace_id,
        )

        instance = getattr(self, "instance", None)
        validate_event_datetime_order(
            start_date=_resolved_event_field(attrs, instance, "start_date"),
            start_time=_resolved_event_field(attrs, instance, "start_time"),
            end_date=_resolved_event_field(attrs, instance, "end_date"),
            end_time=_resolved_event_field(attrs, instance, "end_time"),
        )

        if "allocated_budget" in attrs:
            ws_id = workspace_id or (
                str(instance.workspace_id) if instance else None
            )
            if ws_id:
                from apps.expenses.services.currency_aggregation import (
                    get_workspace_base_currency,
                )

                attrs["allocated_budget_currency"] = get_workspace_base_currency(
                    ws_id
                )

        merged_custom: dict = {}
        if instance:
            merged_custom = dict(instance.custom_fields_data or {})
        if "custom_fields_data" in attrs:
            merged_custom.update(attrs.get("custom_fields_data") or {})

        from apps.events.services.company_participation import (
            is_sponsored_from_custom_fields,
            validate_company_participation_for_event,
        )

        is_sponsored = is_sponsored_from_custom_fields(merged_custom)
        if is_sponsored:
            if "company_participation" in attrs:
                attrs["company_participation"] = validate_company_participation_for_event(
                    attrs.get("company_participation") or {},
                    is_sponsored=True,
                )
        elif "company_participation" in attrs or (
            instance and instance.company_participation
        ):
            attrs["company_participation"] = {}

        ws_id = workspace_id or (
            str(instance.workspace_id) if instance else None
        )
        if ws_id:
            from apps.categories.models import Category
            from apps.events.services.goals_sync import (
                sync_category_from_goals,
                sync_goals_from_category,
            )

            category_in_attrs = "category" in attrs
            goals_in_attrs = "event_goals" in attrs

            if category_in_attrs and not goals_in_attrs:
                category = attrs.get("category")
                if category is not None and not isinstance(category, Category):
                    category = Category.objects.filter(pk=category).first()
                current_goals = (
                    dict(instance.event_goals or {}) if instance else {}
                )
                attrs["event_goals"] = sync_goals_from_category(
                    current_goals,
                    category,
                    replace_existing=not bool(current_goals),
                )
            elif goals_in_attrs:
                goals = attrs.get("event_goals") or {}
                current_category = attrs.get("category") if category_in_attrs else None
                if current_category is None and instance:
                    current_category = instance.category
                synced_category = sync_category_from_goals(
                    current_category,
                    goals,
                    workspace_id=ws_id,
                )
                if synced_category is not None:
                    attrs["category"] = synced_category

        return attrs

    def _apply_allocated_budget_base(self, event):
        from apps.events.services.allocated_budget_conversion import (
            ALLOCATED_BUDGET_BASE_FIELDS,
            populate_allocated_budget_base,
        )

        workspace = event.workspace
        if not workspace:
            return event
        populate_allocated_budget_base(event, workspace)
        event.save(update_fields=ALLOCATED_BUDGET_BASE_FIELDS)
        return event

    def _sync_budget_record(self, event):
        from apps.expenses.services.event_budget_sync import sync_budget_from_event

        request = self.context.get("request")
        user = getattr(request, "user", None) if request else None
        sync_budget_from_event(event, user=user)
        return event

    def create(self, validated_data):
        is_public_listing = validated_data.pop("is_public_listing", None)
        validated_data.pop("landing_page_name", None)
        event = super().create(validated_data)
        if "allocated_budget" in validated_data:
            event = self._apply_allocated_budget_base(event)
            event = self._sync_budget_record(event)
        self._apply_public_listing(event, is_public_listing)
        return event

    def update(self, instance, validated_data):
        is_public_listing = validated_data.pop("is_public_listing", None)
        validated_data.pop("landing_page_name", None)
        previous_status = instance.public_listing_status
        previous_icp = (instance.icp_profile_id, instance.target_icp or "")
        event = super().update(instance, validated_data)
        if (event.icp_profile_id, event.target_icp or "") != previous_icp:
            # Pre-event signals and nearby suggestions are scored against this ICP.
            from apps.pre_event_signals.services.icp_rescore import queue_icp_rescore

            queue_icp_rescore([event.pk])
        if "allocated_budget" in validated_data:
            event = self._apply_allocated_budget_base(event)
            event = self._sync_budget_record(event)
        self._apply_public_listing(
            event,
            is_public_listing,
            previous_status=previous_status,
        )
        return event

    def _apply_public_listing(
        self,
        event,
        is_public_listing,
        *,
        previous_status=None,
    ):
        from apps.events.services.owned_event_public_listing import (
            apply_public_listing_for_owned_event,
            is_public_listing_active,
            sync_directory_entry_for_event,
        )
        from apps.forms.services.form_templates import is_owned_event

        if not is_owned_event(event):
            return

        request = self.context.get("request")
        actor = getattr(request, "user", None) if request else None

        if is_public_listing is None:
            if previous_status is None and event.public_listing_status == "private":
                is_public_listing = True
            elif is_public_listing_active(event):
                sync_directory_entry_for_event(event, actor=actor)
            return

        apply_public_listing_for_owned_event(
            event,
            is_public_listing=bool(is_public_listing),
            actor=actor,
            previous_status=previous_status or event.public_listing_status,
        )

    def _validate_landing_page(self, attrs, *, workspace_id):
        if "landing_page" not in attrs:
            return
        instance = getattr(self, "instance", None)
        landing = attrs.get("landing_page")
        if landing is None:
            return
        if not isinstance(landing, dict):
            raise serializers.ValidationError(
                {"landing_page": "landing_page must be an object."}
            )
        rid = landing.get("registration_form_id")
        if not rid:
            return
        ws = workspace_id or (str(instance.workspace_id) if instance else None)
        if not ws:
            return
        from apps.forms.models import Form

        if not Form.objects.filter(
            id=str(rid),
            workspace_id=ws,
            status="published",
        ).exists():
            raise serializers.ValidationError(
                {
                    "landing_page": (
                        "registration_form_id must reference a published form "
                        "in this workspace."
                    )
                }
            )

    def _validate_lead_template(
        self, attrs, *, field_name, required_trigger, label, workspace_id
    ):
        if field_name not in attrs:
            return
        template = attrs.get(field_name)
        if template is None:
            return
        if workspace_id and str(template.workspace_id) != str(workspace_id):
            raise serializers.ValidationError(
                {
                    field_name: f"{label.capitalize()} template must belong to this workspace."
                }
            )
        has_trigger = template.triggers.filter(trigger_type=required_trigger).exists()
        if not has_trigger:
            raise serializers.ValidationError(
                {
                    field_name: (
                        f"Selected template is not configured for the "
                        f"'{required_trigger}' trigger."
                    )
                }
            )


def _event_landing_settings(event) -> dict:
    lp = getattr(event, "landing_page", None) or {}
    return lp if isinstance(lp, dict) else {}


def _resolved_public_landing_document(event) -> dict:
    """Layout shown on /e/<id>: event doc, linked template, then workspace default."""
    doc = getattr(event, "landing_document", None) or {}
    if isinstance(doc, dict) and doc.get("sections"):
        return doc
    tpl = getattr(event, "landing_page_template", None)
    schema = getattr(tpl, "schema", None) if tpl else None
    if isinstance(schema, dict) and schema.get("sections"):
        return schema
    if event.workspace_id:
        from apps.landing_pages.models import LandingPage

        default_tpl = (
            LandingPage.objects.filter(
                workspace_id=event.workspace_id,
                is_default=True,
            )
            .only("schema")
            .first()
        )
        default_schema = getattr(default_tpl, "schema", None) if default_tpl else None
        if isinstance(default_schema, dict) and default_schema.get("sections"):
            return default_schema
    return doc if isinstance(doc, dict) else {}


def _event_landing_is_public(event) -> bool:
    """
    True when the public /e/<id> page should render a landing layout.

    Directory listing (owned-event discover) is separate from shareable landing
    pages — landing_page.enabled and saved layout sections control /e/<id>.
    """
    lp = _event_landing_settings(event)
    if lp.get("enabled"):
        return True
    doc = _resolved_public_landing_document(event)
    if not (isinstance(doc, dict) and doc.get("sections")):
        return False
    if lp.get("enabled") is False:
        event_doc = getattr(event, "landing_document", None) or {}
        owns_layout = isinstance(event_doc, dict) and bool(event_doc.get("sections"))
        return not owns_layout
    return True


def _form_id_from_landing_document(event) -> str | None:
    """First published form id linked on registration/contact/attendees sections."""
    doc = getattr(event, "landing_document", None) or {}
    if isinstance(doc, dict) and doc.get("sections"):
        from apps.landing_pages.services import form_id_from_landing_document

        fid = form_id_from_landing_document(doc)
        if fid:
            return fid
    tpl = getattr(event, "landing_page_template", None)
    schema = getattr(tpl, "schema", None) if tpl else None
    if isinstance(schema, dict) and schema.get("sections"):
        from apps.landing_pages.services import form_id_from_landing_document

        fid = form_id_from_landing_document(schema)
        if fid:
            return fid
    if event.workspace_id:
        from apps.landing_pages.models import LandingPage
        from apps.landing_pages.services import form_id_from_landing_document

        default_tpl = (
            LandingPage.objects.filter(
                workspace_id=event.workspace_id,
                is_default=True,
            )
            .only("schema")
            .first()
        )
        default_schema = getattr(default_tpl, "schema", None) if default_tpl else None
        if isinstance(default_schema, dict) and default_schema.get("sections"):
            return form_id_from_landing_document(default_schema)
    return None


def _attendees_form_id_from_event(event) -> str | None:
    """Prefer attendees section form, then registration/contact."""
    doc = getattr(event, "landing_document", None) or {}
    if isinstance(doc, dict) and doc.get("sections"):
        from apps.landing_pages.services import attendees_form_id_from_document

        return attendees_form_id_from_document(doc)
    return _form_id_from_landing_document(event)


def _resolve_landing_registration_form(event):
    """Published workspace form selected for this event landing, or None."""
    if not _event_landing_is_public(event):
        return None
    lp = _event_landing_settings(event)
    fid = lp.get("registration_form_id") or _form_id_from_landing_document(event)
    if not fid:
        return None
    from apps.forms.models import Form

    return (
        Form.objects.filter(
            id=str(fid),
            workspace_id=event.workspace_id,
            status="published",
        )
        .only("id", "name", "description", "fields", "settings", "module")
        .first()
    )


def _attendee_row_from_submission(submission, field_list, lead_mapping=None):
    """Public attendee card: name, designation, optional photo from form data."""
    import hashlib

    data = submission.data or {}
    mapping = lead_mapping if isinstance(lead_mapping, dict) else {}

    name = None
    email = None
    designation = None
    company = None
    photo_url = None

    def _norm_val(raw):
        if raw in (None, ""):
            return None
        if isinstance(raw, list):
            raw = ", ".join(str(x) for x in raw if x not in (None, ""))
        val = str(raw).strip()
        return val or None

    for fid, lead_field in mapping.items():
        if fid not in data:
            continue
        val = _norm_val(data[fid])
        if not val:
            continue
        lf = str(lead_field or "").strip()
        if lf == "email" and not email:
            email = val
        elif lf == "job_title" and not designation:
            designation = val
        elif lf == "company" and not company:
            company = val
        elif lf in ("first_name", "last_name"):
            name = f"{name} {val}".strip() if name else val

    for f in field_list:
        if not isinstance(f, dict):
            continue
        fid = f.get("id")
        if not fid or fid not in data:
            continue
        val = _norm_val(data[fid])
        if not val:
            continue
        ftype = (f.get("type") or "").lower()
        label = (f.get("label") or "").lower()

        if ftype == "email" and not email:
            email = val
        elif not name and any(k in label for k in ("full name", "your name", "name")):
            name = val
        elif not name and "first name" in label:
            name = val
        elif not designation and any(
            k in label for k in ("job title", "job_title", "title", "role", "designation", "position")
        ):
            designation = val
        elif not company and any(
            k in label for k in ("company", "organization", "organisation", "employer")
        ):
            company = val
        elif not photo_url and any(k in label for k in ("photo", "avatar", "picture", "headshot")):
            if val.startswith("http"):
                photo_url = val

    def _name_from_email(addr: str) -> str:
        local = addr.split("@", 1)[0]
        return local.replace(".", " ").replace("_", " ").replace("-", " ").title()

    if email and (not name or name.strip().lower() == email.strip().lower()):
        name = _name_from_email(email)

    display_name = name or email or "Guest"
    if designation and company:
        designation_line = f"{designation} · {company}"
    else:
        designation_line = designation or company or ""

    if designation_line and (
        designation_line.strip().lower() == (email or "").strip().lower()
        or designation_line == display_name
    ):
        designation_line = ""

    if not photo_url and email:
        digest = hashlib.md5(email.lower().encode("utf-8")).hexdigest()
        photo_url = f"https://www.gravatar.com/avatar/{digest}?d=mp&s=160"

    return {
        "display": display_name,
        "subtitle": designation_line,
        "name": display_name,
        "designation": designation_line,
        "photo_url": photo_url or "",
        "email": email or "",
    }


class PublicEventLandingSerializer(serializers.ModelSerializer):
    """
    Safe payload for /api/public/events/<id>/ — share card + optional full landing embed.
    """

    company_name = serializers.CharField(
        source="workspace.name", read_only=True, allow_null=True
    )
    company_logo_url = serializers.SerializerMethodField()
    event_type_name = serializers.CharField(
        source="event_type.name", read_only=True, allow_null=True
    )
    landing_enabled = serializers.SerializerMethodField()
    landing_welcome_message = serializers.SerializerMethodField()
    landing_show_attendee_list = serializers.SerializerMethodField()
    landing_show_view_count = serializers.SerializerMethodField()
    registration_form = serializers.SerializerMethodField()
    attendees_preview = serializers.SerializerMethodField()
    share_utm = serializers.SerializerMethodField()
    registration_submission_count = serializers.SerializerMethodField()
    landing_document = serializers.SerializerMethodField()

    class Meta:
        model = Event
        fields = (
            "id",
            "name",
            "description",
            "cover_image",
            "start_date",
            "end_date",
            "start_time",
            "end_time",
            "timezone",
            "venue_name",
            "address",
            "city",
            "state",
            "country",
            "map_link",
            "event_type_name",
            "company_name",
            "company_logo_url",
            "landing_enabled",
            "landing_welcome_message",
            "landing_show_attendee_list",
            "landing_show_view_count",
            "landing_page_view_count",
            "landing_document",
            "share_utm",
            "registration_form",
            "attendees_preview",
            "registration_submission_count",
        )

    def get_company_logo_url(self, obj):
        if obj.workspace and obj.workspace.logo:
            return obj.workspace.logo.preview_url
        return None

    def get_landing_enabled(self, obj):
        return _event_landing_is_public(obj)

    def get_landing_welcome_message(self, obj):
        return (_event_landing_settings(obj).get("welcome_message") or "").strip()

    def get_landing_show_attendee_list(self, obj):
        return bool(_event_landing_settings(obj).get("show_attendee_list", True))

    def get_landing_show_view_count(self, obj):
        return bool(_event_landing_settings(obj).get("show_view_count", True))

    def get_share_utm(self, obj):
        lp = _event_landing_settings(obj)
        utm = lp.get("share_utm")
        if isinstance(utm, dict) and utm:
            return utm
        doc = self.get_landing_document(obj)
        if isinstance(doc, dict):
            doc_utm = doc.get("share_utm")
            if isinstance(doc_utm, dict):
                return doc_utm
        return {}

    def get_landing_document(self, obj):
        return _resolved_public_landing_document(obj)

    def get_registration_form(self, obj):
        from apps.forms.api.serializers import PublicFormSerializer

        form = _resolve_landing_registration_form(obj)
        if not form:
            return None
        return PublicFormSerializer(form).data

    def get_attendees_preview(self, obj):
        if not _event_landing_is_public(obj):
            return []
        lp = _event_landing_settings(obj)
        if not lp.get("show_attendee_list", True):
            return []
        fid = _attendees_form_id_from_event(obj) or lp.get("registration_form_id")
        if not fid:
            return []
        from apps.forms.models import Form, FormSubmission

        form = (
            Form.objects.filter(
                id=str(fid),
                workspace_id=obj.workspace_id,
                status="published",
            )
            .only("id", "fields", "lead_mapping")
            .first()
        )
        if not form:
            return []

        qs = FormSubmission.objects.filter(
            form=form,
            event_id=obj.id,
            is_spam=False,
        ).order_by("-submitted_at")[:50]
        field_list = form.fields if isinstance(form.fields, list) else []
        lead_mapping = form.lead_mapping if isinstance(form.lead_mapping, dict) else {}
        return [
            _attendee_row_from_submission(s, field_list, lead_mapping)
            for s in qs
        ]

    def get_registration_submission_count(self, obj):
        form = _resolve_landing_registration_form(obj)
        if not form:
            return 0
        from apps.forms.models import FormSubmission

        return FormSubmission.objects.filter(
            form=form,
            event_id=obj.id,
            is_spam=False,
        ).count()
