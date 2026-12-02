"""Outbound autopilot API, mounted at /api/v1/<workspace_id>/outbound/."""

from __future__ import annotations

from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.email_campaigns.models import MailboxConnection
from apps.outbound.api.serializers import (
    AccountSerializer,
    AnalyzeSerializer,
    AutoCreateSerializer,
    CampaignLeadSerializer,
    CampaignSerializer,
    CampaignUpdateSerializer,
    CompanyProfileSerializer,
    ICPFromTextSerializer,
    ICPSerializer,
)
from apps.outbound.models import Account, AutopilotCampaign, CampaignLead, CompanyProfile, ICP
from apps.outbound.services import ai, apollo_sourcing, autopilot, credits
from apps.outbound.services.campaign_builder import CampaignBuildError, auto_create_campaign
from apps.outbound.services.website import block_reason, normalize_url
from apps.workspaces.models import Workspace
from common.mixins import WorkspaceModulePermissionMixin


class OutboundPagination(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 100


class OutboundView(WorkspaceModulePermissionMixin):
    permission_module = "lead"
    permission_classes = [permissions.IsAuthenticated]

    def workspace(self) -> Workspace:
        return get_object_or_404(Workspace, pk=self.kwargs["workspace_id"])


def _error(message: str, code: int = status.HTTP_400_BAD_REQUEST, **extra):
    return Response({"error": message, **extra}, status=code)


# ------------------------------------------------------------------ profile


class CompanyProfileView(OutboundView, APIView):
    def get(self, request, workspace_id):
        profile, _ = CompanyProfile.objects.get_or_create(workspace_id=workspace_id)
        return Response(CompanyProfileSerializer(profile).data)

    def put(self, request, workspace_id):
        profile, _ = CompanyProfile.objects.get_or_create(workspace_id=workspace_id)
        serializer = CompanyProfileSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class CompanyProfileAnalyzeView(OutboundView, APIView):
    def post(self, request, workspace_id):
        serializer = AnalyzeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        url = normalize_url(serializer.validated_data["website_url"])
        reason = block_reason(url)
        if reason:
            return _error(reason)
        if credits.available_credits(workspace_id) < credits.action_cost(credits.ACTION_COMPANY_ANALYZE):
            return _error("Not enough credits to analyze a website.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")

        profile, _ = CompanyProfile.objects.get_or_create(workspace_id=workspace_id)
        if profile.status == CompanyProfile.Status.ANALYZING:
            return Response({"status": profile.status}, status=status.HTTP_202_ACCEPTED)
        profile.website_url = url
        profile.status = CompanyProfile.Status.ANALYZING
        profile.error = ""
        profile.save(update_fields=["website_url", "status", "error", "updated_at"])

        from apps.outbound.tasks import analyze_company_profile

        user_id = str(request.user.id)
        transaction.on_commit(lambda: analyze_company_profile.delay(str(workspace_id), user_id))
        return Response({"status": profile.status}, status=status.HTTP_202_ACCEPTED)


# --------------------------------------------------------------------- ICPs


class ICPListCreateView(OutboundView, generics.ListCreateAPIView):
    serializer_class = ICPSerializer
    pagination_class = None

    def get_queryset(self):
        return ICP.objects.filter(workspace_id=self.kwargs["workspace_id"])

    def perform_create(self, serializer):
        serializer.save(
            workspace_id=self.kwargs["workspace_id"],
            source=ICP.Source.USER,
            created_by=self.request.user,
        )


class ICPDetailView(OutboundView, generics.RetrieveUpdateDestroyAPIView):
    serializer_class = ICPSerializer
    lookup_url_kwarg = "icp_id"

    def get_queryset(self):
        return ICP.objects.filter(workspace_id=self.kwargs["workspace_id"])

    def destroy(self, request, *args, **kwargs):
        icp = self.get_object()
        if icp.campaigns.exists():
            return _error("This ICP is used by a campaign. Deactivate it instead.", status.HTTP_409_CONFLICT)
        return super().destroy(request, *args, **kwargs)


class ICPFromTextView(OutboundView, APIView):
    def post(self, request, workspace_id):
        serializer = ICPFromTextSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = CompanyProfile.objects.filter(workspace_id=workspace_id).first()
        summary = f"{profile.company_name}: {profile.offering}" if profile and profile.offering else ""
        try:
            draft = ai.icp_from_text(serializer.validated_data["text"], summary)
        except ai.AIError as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY)
        return Response(draft.model_dump())


class ICPPreviewView(OutboundView, APIView):
    def post(self, request, workspace_id, icp_id):
        icp = get_object_or_404(ICP, pk=icp_id, workspace_id=workspace_id)
        try:
            return Response(apollo_sourcing.preview(icp))
        except apollo_sourcing.ApolloUnavailable as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY)


# ---------------------------------------------------------------- campaigns


def _campaigns(workspace_id):
    return (
        AutopilotCampaign.objects.filter(workspace_id=workspace_id)
        .select_related("icp", "email_sequence")
        .prefetch_related("mailboxes")
    )


def _apply_budget(campaign: AutopilotCampaign, budget: dict) -> list[str]:
    fields = []
    for key in ("max_total_credits", "max_daily_credits", "max_leads_per_day", "end_date"):
        if key in budget:
            setattr(campaign, key, budget[key])
            fields.append(key)
    return fields


def _create_campaign(request, workspace_id):
    serializer = AutoCreateSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    data = serializer.validated_data
    workspace = get_object_or_404(Workspace, pk=workspace_id)
    icp = get_object_or_404(ICP, pk=data["icp_id"], workspace_id=workspace_id)
    try:
        campaign = auto_create_campaign(
            workspace=workspace,
            icp=icp,
            mailbox_ids=[str(m) for m in data["mailbox_ids"]],
            mode=data["mode"],
            budget=data.get("budget") or {},
            name=data.get("name") or "",
            user=request.user,
        )
    except CampaignBuildError as exc:
        return _error(str(exc))
    except credits.InsufficientCredits:
        return _error("Not enough credits to write the campaign emails.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
    except ai.AIError as exc:
        return _error(str(exc), status.HTTP_502_BAD_GATEWAY)
    return Response(CampaignSerializer(campaign).data, status=status.HTTP_201_CREATED)


class CampaignListView(OutboundView, APIView):
    def get(self, request, workspace_id):
        return Response(CampaignSerializer(_campaigns(workspace_id), many=True).data)

    def post(self, request, workspace_id):
        return _create_campaign(request, workspace_id)


class CampaignAutoCreateView(OutboundView, APIView):
    def post(self, request, workspace_id):
        return _create_campaign(request, workspace_id)


class CampaignDetailView(OutboundView, APIView):
    def get_campaign(self, workspace_id, campaign_id):
        return get_object_or_404(_campaigns(workspace_id), pk=campaign_id)

    def get(self, request, workspace_id, campaign_id):
        return Response(CampaignSerializer(self.get_campaign(workspace_id, campaign_id)).data)

    def patch(self, request, workspace_id, campaign_id):
        campaign = self.get_campaign(workspace_id, campaign_id)
        serializer = CampaignUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        fields = []
        if "name" in data:
            campaign.name = data["name"]
            fields.append("name")
        if "mode" in data:
            campaign.mode = data["mode"]
            fields.append("mode")
        fields += _apply_budget(campaign, data.get("budget") or {})
        if fields:
            campaign.save(update_fields=[*fields, "updated_at"])
        if "mailbox_ids" in data:
            mailboxes = list(MailboxConnection.objects.filter(workspace_id=workspace_id, id__in=data["mailbox_ids"]))
            if not mailboxes:
                return _error("Select at least one mailbox.")
            campaign.mailboxes.set(mailboxes)
            if campaign.email_sequence:
                from apps.email_campaigns.services.sender_pool import sync_primary_sender_fields

                sync_primary_sender_fields(
                    campaign.email_sequence, [{"mailbox_id": str(m.id), "weight": 1} for m in mailboxes]
                )
        return Response(CampaignSerializer(self.get_campaign(workspace_id, campaign_id)).data)

    def delete(self, request, workspace_id, campaign_id):
        campaign = self.get_campaign(workspace_id, campaign_id)
        if campaign.status == AutopilotCampaign.Status.ACTIVE:
            return _error("Pause the campaign before deleting it.", status.HTTP_409_CONFLICT)
        sequence = campaign.email_sequence
        campaign.delete()
        if sequence:
            from apps.email_campaigns.models import SequenceStatus

            sequence.status = SequenceStatus.ARCHIVED
            sequence.save(update_fields=["status", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class CampaignActionView(OutboundView, APIView):
    """POST .../campaigns/<id>/<action>/ with action in launch|pause|resume|approve."""

    def post(self, request, workspace_id, campaign_id, action):
        campaign = get_object_or_404(_campaigns(workspace_id), pk=campaign_id)
        Status = AutopilotCampaign.Status
        if action in ("launch", "resume"):
            if campaign.status in (Status.COMPLETED, Status.STOPPED) and action == "resume":
                return _error("This campaign has ended.", status.HTTP_409_CONFLICT)
            if not autopilot.healthy_mailboxes(campaign):
                return _error("Reconnect a mailbox before launching.", status.HTTP_409_CONFLICT)
            if credits.available_credits(workspace_id) < credits.cost_per_lead():
                return _error("Not enough credits to start.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
            campaign.status = Status.ACTIVE
            campaign.pause_reason = ""
            campaign.save(update_fields=["status", "pause_reason", "updated_at"])
            autopilot.ensure_sequence_active(campaign)
            from apps.outbound.tasks import run_autopilot_campaign

            cid = str(campaign.id)
            transaction.on_commit(lambda: run_autopilot_campaign.delay(cid))
        elif action == "pause":
            campaign.status = Status.PAUSED
            campaign.pause_reason = "Paused by user."
            campaign.save(update_fields=["status", "pause_reason", "updated_at"])
        elif action == "approve":
            autopilot.approve_review(campaign)
        elif action == "stop":
            campaign.status = Status.STOPPED
            campaign.save(update_fields=["status", "updated_at"])
        else:
            return _error("Unknown action.", status.HTTP_404_NOT_FOUND)
        campaign.refresh_from_db()
        return Response(CampaignSerializer(campaign).data)


class CampaignEstimateView(OutboundView, APIView):
    def get(self, request, workspace_id, campaign_id):
        campaign = get_object_or_404(_campaigns(workspace_id), pk=campaign_id)
        return Response(autopilot.campaign_estimate(campaign))


class CampaignLeadsView(OutboundView, generics.ListAPIView):
    serializer_class = CampaignLeadSerializer
    pagination_class = OutboundPagination

    def get_queryset(self):
        campaign = get_object_or_404(
            AutopilotCampaign, pk=self.kwargs["campaign_id"], workspace_id=self.kwargs["workspace_id"]
        )
        qs = CampaignLead.objects.filter(campaign=campaign).select_related("lead")
        stage = (self.request.query_params.get("stage") or "").strip()
        if stage and stage != "all":
            qs = qs.filter(stage=stage)
        return qs


# ----------------------------------------------------------------- accounts


class AccountListView(OutboundView, generics.ListAPIView):
    serializer_class = AccountSerializer
    pagination_class = OutboundPagination

    def get_queryset(self):
        qs = Account.objects.filter(workspace_id=self.kwargs["workspace_id"]).annotate(
            contacts_count=Count("contacts")
        )
        search = (self.request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(name__icontains=search) | qs.filter(domain__icontains=search)
        return qs.order_by("name")


class AccountDetailView(OutboundView, generics.RetrieveAPIView):
    serializer_class = AccountSerializer
    lookup_url_kwarg = "account_id"

    def get_queryset(self):
        return Account.objects.filter(workspace_id=self.kwargs["workspace_id"]).annotate(
            contacts_count=Count("contacts")
        )
