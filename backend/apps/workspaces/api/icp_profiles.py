"""Account-level ICP profiles, company profile and competitor list."""

from django.db import transaction
from rest_framework import serializers, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.workspaces.models import (
    Workspace,
    WorkspaceCompanyProfile,
    WorkspaceCompetitor,
    WorkspaceICPProfile,
    WorkspaceMembership,
)
from apps.workspaces.services.icp_profiles import (
    delete_profile,
    ensure_default_profile,
    normalize_domain,
    set_default_profile,
    sync_legacy_config_from_profile,
)
from apps.workspaces.services.icp_options import (
    register_company_profile_options,
    register_profile_options,
)

LIST_FIELDS = (
    "industries",
    "company_types",
    "headquarters",
    "operating_markets",
    "technologies",
    "keywords",
    "named_accounts",
    "functions",
    "job_titles",
    "seniority",
    "genders",
    "preferred_signals",
    "excluded_industries",
    "excluded_company_types",
    "excluded_domains",
)


def _clean_list(value, field):
    if value is None:
        return []
    if not isinstance(value, list):
        raise serializers.ValidationError({field: "Expected a list of strings."})
    seen, out = set(), []
    for item in value:
        s = str(item or "").strip()[:255]
        if s and s.lower() not in seen:
            seen.add(s.lower())
            out.append(s)
    return out[:200]


class WorkspaceICPProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkspaceICPProfile
        exclude = ("workspace",)
        read_only_fields = ("id", "is_default", "created_at", "updated_at")

    def validate_name(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Add an ICP name.")
        if self.instance and self.instance.name.lower() == value.lower():
            return value
        workspace_id = self.context.get("workspace_id") or getattr(
            self.instance, "workspace_id", None
        )
        # Events pick ICPs by name, so names must be distinguishable.
        taken = WorkspaceICPProfile.objects.filter(
            workspace_id=workspace_id, name__iexact=value
        )
        if self.instance:
            taken = taken.exclude(pk=self.instance.pk)
        if taken.exists():
            raise serializers.ValidationError(
                f"An ICP named “{value}” already exists. Choose another name."
            )
        return value

    def validate(self, attrs):
        for field in LIST_FIELDS:
            if field in attrs:
                attrs[field] = _clean_list(attrs[field], field)

        if "excluded_domains" in attrs:
            domains = []
            for raw in attrs["excluded_domains"]:
                d = normalize_domain(raw)
                if not d:
                    raise serializers.ValidationError(
                        {"excluded_domains": f"“{raw}” is not a valid domain."}
                    )
                if d not in domains:
                    domains.append(d)
            attrs["excluded_domains"] = domains

        def current(key):
            if key in attrs:
                return attrs[key]
            return getattr(self.instance, key, None) if self.instance else None

        for lo, hi, label in (
            ("employees_min", "employees_max", "Employee range"),
            ("revenue_min_musd", "revenue_max_musd", "Revenue range"),
            ("age_min", "age_max", "Age range"),
        ):
            a, b = current(lo), current(hi)
            if a is not None and b is not None and a > b:
                raise serializers.ValidationError(
                    {hi: f"{label} minimum must be lower than maximum."}
                )
        for key in ("revenue_min_musd", "revenue_max_musd"):
            v = attrs.get(key)
            if v is not None and v < 0:
                raise serializers.ValidationError({key: "Revenue can't be negative."})
        for key in ("age_min", "age_max"):
            v = attrs.get(key)
            if v is not None and v > 120:
                raise serializers.ValidationError(
                    {key: "Age must be between 0 and 120."}
                )
        return attrs


class WorkspaceCompanyProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkspaceCompanyProfile
        exclude = ("workspace",)
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_website(self, value):
        value = (value or "").strip()
        if value and not normalize_domain(value):
            raise serializers.ValidationError("Enter a valid company website.")
        return value


class WorkspaceCompetitorSerializer(serializers.ModelSerializer):
    class Meta:
        model = WorkspaceCompetitor
        exclude = ("workspace",)
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_name(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("Enter a competitor name.")
        return value

    def validate_domain(self, value):
        d = normalize_domain(value)
        if not d:
            raise serializers.ValidationError("Enter a valid website or domain.")
        return d

    def validate_additional_domains(self, value):
        if not isinstance(value, list):
            raise serializers.ValidationError("Expected a list of domains.")
        out = []
        for raw in value:
            d = normalize_domain(raw)
            if not d:
                raise serializers.ValidationError(f"“{raw}” is not a valid domain.")
            if d not in out:
                out.append(d)
        return out

    def validate(self, attrs):
        workspace_id = self.context["workspace_id"]
        primary = attrs.get("domain") or getattr(self.instance, "domain", "")
        extras = attrs.get(
            "additional_domains",
            getattr(self.instance, "additional_domains", []) if self.instance else [],
        )
        extras = [d for d in extras if d != primary]
        if "additional_domains" in attrs:
            attrs["additional_domains"] = extras
        mine = {primary, *extras}
        others = WorkspaceCompetitor.objects.filter(workspace_id=workspace_id)
        if self.instance:
            others = others.exclude(pk=self.instance.pk)
        for other in others:
            if mine & set(other.all_domains):
                raise serializers.ValidationError(
                    {"domain": "This domain already belongs to a workspace competitor."}
                )
        return attrs


def _access(request, workspace_id, *, write=False):
    """Return (membership, error_response)."""
    if not Workspace.objects.filter(id=workspace_id).exists():
        return None, Response(
            {"error": "Workspace not found"}, status=status.HTTP_404_NOT_FOUND
        )
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id, user=request.user, is_active=True
    ).first()
    if not membership:
        return None, Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )
    if write and membership.role != "admin":
        return None, Response(
            {"error": "Only workspace admins can update these settings"},
            status=status.HTTP_403_FORBIDDEN,
        )
    return membership, None


def _rescore(event_ids) -> None:
    """Pre-event signals and nearby suggestions carry ICP scores; refresh them."""
    from apps.pre_event_signals.services.icp_rescore import queue_icp_rescore

    queue_icp_rescore(event_ids)


def _events_using(profile) -> list[str]:
    from apps.pre_event_signals.services.icp_rescore import event_ids_using_profile

    return event_ids_using_profile(profile)


def _events_on_default(workspace_id) -> list[str]:
    from apps.pre_event_signals.services.icp_rescore import (
        event_ids_using_workspace_default,
    )

    return event_ids_using_workspace_default(workspace_id)


# ── ICP profiles ─────────────────────────────────────────────────────────────


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def icp_profiles_view(request, workspace_id):
    _, err = _access(request, workspace_id, write=request.method != "GET")
    if err:
        return err

    if request.method == "GET":
        ensure_default_profile(Workspace.objects.get(id=workspace_id))
        qs = WorkspaceICPProfile.objects.filter(workspace_id=workspace_id)
        return Response(WorkspaceICPProfileSerializer(qs, many=True).data)

    ser = WorkspaceICPProfileSerializer(
        data=request.data, context={"workspace_id": workspace_id}
    )
    ser.is_valid(raise_exception=True)
    with transaction.atomic():
        has_default = WorkspaceICPProfile.objects.filter(
            workspace_id=workspace_id, is_default=True
        ).exists()
        profile = ser.save(workspace_id=workspace_id, is_default=not has_default)
    sync_legacy_config_from_profile(profile)
    register_profile_options(profile, user=request.user)
    if profile.is_default:
        _rescore(_events_using(profile))
    return Response(
        WorkspaceICPProfileSerializer(profile).data, status=status.HTTP_201_CREATED
    )


@api_view(["GET", "PATCH", "PUT", "DELETE"])
@permission_classes([IsAuthenticated])
def icp_profile_detail_view(request, workspace_id, profile_id):
    _, err = _access(request, workspace_id, write=request.method != "GET")
    if err:
        return err
    profile = WorkspaceICPProfile.objects.filter(
        workspace_id=workspace_id, id=profile_id
    ).first()
    if not profile:
        return Response({"error": "ICP not found"}, status=status.HTTP_404_NOT_FOUND)

    if request.method == "GET":
        return Response(WorkspaceICPProfileSerializer(profile).data)

    if request.method == "DELETE":
        if WorkspaceICPProfile.objects.filter(workspace_id=workspace_id).count() < 2:
            return Response(
                {"error": "A workspace needs at least one ICP."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Events on this profile fall back to the default, so they change too.
        affected = _events_using(profile)
        delete_profile(profile)
        _rescore([*affected, *_events_on_default(workspace_id)])
        return Response(status=status.HTTP_204_NO_CONTENT)

    ser = WorkspaceICPProfileSerializer(
        profile, data=request.data, partial=request.method == "PATCH"
    )
    ser.is_valid(raise_exception=True)
    profile = ser.save()
    sync_legacy_config_from_profile(profile)
    register_profile_options(profile, user=request.user)
    _rescore(_events_using(profile))
    return Response(WorkspaceICPProfileSerializer(profile).data)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def icp_profile_set_default_view(request, workspace_id, profile_id):
    _, err = _access(request, workspace_id, write=True)
    if err:
        return err
    profile = WorkspaceICPProfile.objects.filter(
        workspace_id=workspace_id, id=profile_id
    ).first()
    if not profile:
        return Response({"error": "ICP not found"}, status=status.HTTP_404_NOT_FOUND)
    set_default_profile(profile)
    profile.refresh_from_db()
    _rescore(_events_on_default(workspace_id))
    return Response(WorkspaceICPProfileSerializer(profile).data)


# ── Company profile ──────────────────────────────────────────────────────────


@api_view(["GET", "PUT", "PATCH"])
@permission_classes([IsAuthenticated])
def company_profile_view(request, workspace_id):
    _, err = _access(request, workspace_id, write=request.method != "GET")
    if err:
        return err
    profile = WorkspaceCompanyProfile.objects.filter(workspace_id=workspace_id).first()
    if profile is None:
        workspace = Workspace.objects.get(id=workspace_id)
        profile = WorkspaceCompanyProfile(
            workspace=workspace,
            name=workspace.name or "",
            website=workspace.domain or "",
        )
    if request.method == "GET":
        return Response(WorkspaceCompanyProfileSerializer(profile).data)

    ser = WorkspaceCompanyProfileSerializer(
        profile, data=request.data, partial=request.method == "PATCH"
    )
    ser.is_valid(raise_exception=True)
    company_profile = ser.save(workspace_id=workspace_id)
    register_company_profile_options(company_profile, user=request.user)
    return Response(ser.data)


# ── Competitors ──────────────────────────────────────────────────────────────


@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def competitors_view(request, workspace_id):
    _, err = _access(request, workspace_id, write=request.method != "GET")
    if err:
        return err
    if request.method == "GET":
        qs = WorkspaceCompetitor.objects.filter(workspace_id=workspace_id)
        return Response(WorkspaceCompetitorSerializer(qs, many=True).data)

    ser = WorkspaceCompetitorSerializer(
        data=request.data, context={"workspace_id": workspace_id}
    )
    ser.is_valid(raise_exception=True)
    ser.save(workspace_id=workspace_id)
    return Response(ser.data, status=status.HTTP_201_CREATED)


@api_view(["PATCH", "PUT", "DELETE"])
@permission_classes([IsAuthenticated])
def competitor_detail_view(request, workspace_id, competitor_id):
    _, err = _access(request, workspace_id, write=True)
    if err:
        return err
    competitor = WorkspaceCompetitor.objects.filter(
        workspace_id=workspace_id, id=competitor_id
    ).first()
    if not competitor:
        return Response(
            {"error": "Competitor not found"}, status=status.HTTP_404_NOT_FOUND
        )
    if request.method == "DELETE":
        competitor.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    ser = WorkspaceCompetitorSerializer(
        competitor,
        data=request.data,
        partial=request.method == "PATCH",
        context={"workspace_id": workspace_id},
    )
    ser.is_valid(raise_exception=True)
    ser.save()
    return Response(ser.data)
