"""Outbound autopilot API, mounted at /api/v1/<workspace_id>/outbound/."""

from __future__ import annotations

from urllib.parse import urlparse

import uuid

from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.email_campaigns.models import MailboxConnection
from apps.outbound.api.serializers import (
    AccountSerializer,
    AnalyzeSerializer,
    AutoCreateSerializer,
    WriteCopySerializer,
    AutostartSerializer,
    CampaignLeadSerializer,
    CampaignSerializer,
    CampaignUpdateSerializer,
    CompanyProfileSerializer,
    EventCampaignSerializer,
    EventDetailsSerializer,
    EventGroupsSerializer,
    EventProspectStartSerializer,
    ICPFromTextSerializer,
    ICPSerializer,
    ManualEmailsSerializer,
    SequencePlanSerializer,
    ProspectSearchSerializer,
    SiteCheckSerializer,
)
from apps.outbound.models import (
    Account,
    AutopilotCampaign,
    AutostartJob,
    CampaignLead,
    CompanyProfile,
    EventProspectJob,
    ICP,
)
from apps.outbound.services import ai, apollo_sourcing, autopilot, credits
from apps.outbound.services import channels
from apps.outbound.services.campaign_builder import (
    CampaignBuildError,
    auto_create_campaign,
    campaign_plan,
    sequence_locked,
    update_campaign_plan,
    write_plan_copy,
)
from apps.outbound.services.website import block_reason, normalize_url
from apps.workspaces.models import Workspace
from common.mixins import WorkspaceModulePermissionMixin


class OutboundPagination(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 100


class OutboundView(WorkspaceModulePermissionMixin):
    """Base for outbound endpoints.

    `area` is the permission area (see apps.roles.permissions_defaults.AREAS).
    `method_areas` / `method_actions` override the area or the action
    (read/create/edit/delete) for one HTTP method, e.g. a POST that only
    changes state is an "edit", not a "create".
    """

    area = "segments"
    method_areas: dict[str, str] = {}
    method_actions: dict[str, str] = {}
    permission_classes = [permissions.IsAuthenticated]

    def initial(self, request, *args, **kwargs):
        self.permission_module = self.method_areas.get(request.method, self.area)
        super().initial(request, *args, **kwargs)

    def get_required_permission_action(self) -> str:
        return self.method_actions.get(self.request.method) or super().get_required_permission_action()

    def workspace(self) -> Workspace:
        return get_object_or_404(Workspace, pk=self.kwargs["workspace_id"])


def _error(message: str, http_status: int = status.HTTP_400_BAD_REQUEST, /, **extra):
    # http_status is positional-only so callers can pass code="insufficient_credits" in the body.
    return Response({"error": message, **extra}, status=http_status)


# ------------------------------------------------------------------ profile


class CompanyProfileView(OutboundView, APIView):
    area = "agent"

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
    area = "agent"
    method_actions = {"POST": "edit"}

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


# ---------------------------------------------------------------- autostart


class AutostartView(OutboundView, APIView):
    """POST: website or description in, the agent does the rest. GET: progress."""
    area = "segments"

    def get(self, request, workspace_id):
        from django.http import HttpResponse

        from apps.outbound.services.autostart import job_payload, latest_job

        payload = job_payload(latest_job(workspace_id, site=request.query_params.get("site") or None))
        if payload is None:  # DRF renders None as an empty body
            return HttpResponse("null", content_type="application/json")
        return Response(payload)

    def post(self, request, workspace_id):
        from apps.outbound.services import autostart

        serializer = AutostartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        url = (data.get("website_url") or "").strip()
        description = (data.get("description") or "").strip()
        if data.get("restart") and not url and not description:
            previous = autostart.latest_job(workspace_id)
            profile = CompanyProfile.objects.filter(workspace_id=workspace_id).first()
            url = (previous.website_url if previous else "") or (profile.website_url if profile else "")
            description = (previous.description if previous else "") or (profile.description if profile else "")
            if not url and not description:
                return _error("Enter your website, or describe what you sell in a sentence or two.")
        if url:
            url = normalize_url(url)
            reason = block_reason(url)
            if reason:
                return _error(reason)
        running = AutostartJob.objects.filter(workspace_id=workspace_id, status=AutostartJob.Status.RUNNING)
        if running.exists():
            if not data.get("restart"):
                return _error(
                    "Autopilot setup is already running.",
                    status.HTTP_409_CONFLICT,
                    job=autostart.job_payload(running.first()),
                )
            running.update(status=AutostartJob.Status.FAILED, error="Restarted.")
        from apps.outbound.services import audience

        # "...include my previous project's people and exclude the US and UK"
        rules = audience.from_prompt(description, workspace_id, current_site=url) if description else {}
        job = autostart.start(
            self.workspace(),
            user=request.user,
            website_url=url,
            description=description,
            booking_url=(data.get("booking_url") or "").strip(),
            review=data.get("review", True),
            audience=rules,
        )
        return Response(autostart.job_payload(job), status=status.HTTP_202_ACCEPTED)


class AutostartReviewView(OutboundView, APIView):
    """While autostart waits for your review of the segments Atlas proposed:

    POST approve/ {icp_ids, booking_url?}: run these segments (and save the
      meeting link, blank to clear it). Segments are edited with icps/<id>/.
    POST chat/ {message}: ask Atlas to change, add or drop segments.
    """

    area = "segments"
    method_actions = {"POST": "create"}

    def post(self, request, workspace_id, job_id, action):
        from apps.outbound.services import autostart

        job = get_object_or_404(AutostartJob, pk=job_id, workspace_id=workspace_id)
        try:
            if action == "approve":
                ids = request.data.get("icp_ids") if isinstance(request.data, dict) else None
                if not isinstance(ids, list):
                    return _error("Pick at least one segment to start.")
                booking = request.data.get("booking_url")
                autostart.approve(
                    job, ids, booking_url=None if booking is None else str(booking),
                    sample_size=request.data.get("sample_size"),
                )
                job.refresh_from_db()
                return Response(autostart.job_payload(job))
            if action == "chat":
                result = autostart.chat(job, str(request.data.get("message") or ""), user=request.user)
                return Response(result)
        except autostart.ReviewError as exc:
            return _error(str(exc), exc.status)
        return _error("Unknown action.", status.HTTP_404_NOT_FOUND)


class ProjectOverviewView(OutboundView, APIView):
    """GET ?site=<host>: one project at a glance (running now, done, analytics)."""

    area = "segments"

    def get(self, request, workspace_id):
        from apps.outbound.services.project_overview import project_overview

        site = (request.query_params.get("site") or "").strip()
        if not site:
            return _error("Pick a project.")
        return Response(project_overview(workspace_id, site))


class AutostartCompanyView(OutboundView, APIView):
    """POST {company_name, summary, offering, ...}: change what a run's project
    knows about its company. Quill writes that project's new emails from it."""

    area = "segments"
    method_actions = {"POST": "edit"}

    def post(self, request, workspace_id, job_id):
        from apps.outbound.services import autostart

        job = get_object_or_404(AutostartJob, pk=job_id, workspace_id=workspace_id)
        try:
            autostart.update_company(job, request.data if isinstance(request.data, dict) else {})
        except autostart.ReviewError as exc:
            return _error(str(exc))
        return Response(autostart.job_payload(job))


# ------------------------------------------------------- event prospecting


class EventHashtagsView(OutboundView, APIView):
    """POST event details -> suggested LinkedIn hashtags (OpenAI)."""

    area = "prospects"

    def post(self, request, workspace_id):
        from apps.outbound.services import event_prospects

        serializer = EventDetailsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            tags = event_prospects.suggest_hashtags(workspace_id, serializer.validated_data, user_id=request.user.id)
        except credits.InsufficientCredits:
            return _error("Not enough credits to suggest hashtags.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
        except ai.AIError as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY)
        return Response({"hashtags": tags})


class EventReadView(OutboundView, APIView):
    """POST {event_url} -> event name, dates, location, summary and hashtags read from the page."""

    area = "prospects"

    def post(self, request, workspace_id):
        from apps.outbound.services import event_prospects
        from apps.outbound.services.website import WebsiteFetchError

        url = normalize_url(str(request.data.get("event_url") or ""))
        if not url:
            return _error("Enter the event's web page.", status.HTTP_400_BAD_REQUEST)
        reason = block_reason(url)
        if reason:
            return _error(reason, status.HTTP_400_BAD_REQUEST)
        try:
            details = event_prospects.read_event(workspace_id, url, user_id=request.user.id)
        except WebsiteFetchError as exc:
            return _error(str(exc), status.HTTP_422_UNPROCESSABLE_ENTITY)
        except credits.InsufficientCredits:
            return _error("Not enough credits to read the event page.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
        except ai.AIError as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY)
        return Response(details)


class EventProspectJobListView(OutboundView, APIView):
    """GET: recent event runs. POST: start a run (event details + hashtags)."""

    area = "prospects"

    def get(self, request, workspace_id):
        from apps.outbound.services.event_prospects import job_payload

        jobs = EventProspectJob.objects.filter(workspace_id=workspace_id)[:20]
        return Response({"results": [job_payload(job, with_people=False) for job in jobs]})

    def post(self, request, workspace_id):
        from apps.outbound.services import apify, event_prospects

        serializer = EventProspectStartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        hashtags = event_prospects.clean_hashtags(data["hashtags"])
        if not hashtags:
            return _error("Add at least one hashtag.")
        if not apify.is_configured():
            return _error("LinkedIn search is not configured on this server (APIFY_API_TOKEN).", status.HTTP_503_SERVICE_UNAVAILABLE)
        running = _working_event_job(workspace_id)
        if running:
            return _error(
                "An event search is already running. Wait for it to finish.",
                status.HTTP_409_CONFLICT,
                job=event_prospects.job_payload(running, with_people=False),
            )
        job = event_prospects.start(self.workspace(), user=request.user, data=data, hashtags=hashtags)
        return Response(event_prospects.job_payload(job), status=status.HTTP_202_ACCEPTED)


def _working_event_job(workspace_id) -> EventProspectJob | None:
    S = EventProspectJob.Status
    return EventProspectJob.objects.filter(workspace_id=workspace_id, status__in=(S.SEARCHING, S.ADDING)).first()


def _ready_event_job(workspace_id, job_id) -> tuple[EventProspectJob, Response | None]:
    """(job, None) when its groups can be acted on, else (job, error response)."""
    job = get_object_or_404(EventProspectJob, pk=job_id, workspace_id=workspace_id)
    if job.status not in (EventProspectJob.Status.READY, EventProspectJob.Status.DONE):
        return job, _error("Wait for the current step to finish first.", status.HTTP_409_CONFLICT)
    return job, None


class EventProspectJobDetailView(OutboundView, APIView):
    area = "prospects"

    def get(self, request, workspace_id, job_id):
        from apps.outbound.services.event_prospects import job_payload

        job = get_object_or_404(EventProspectJob, pk=job_id, workspace_id=workspace_id)
        return Response(job_payload(job))


class EventAddProspectsView(OutboundView, APIView):
    """POST {group_ids}: look the picked groups up in Apollo and add them as prospects."""

    area = "prospects"

    def post(self, request, workspace_id, job_id):
        from apps.outbound.services import event_prospects

        serializer = EventGroupsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        job, not_ready = _ready_event_job(workspace_id, job_id)
        if not_ready:
            return not_ready
        if not event_prospects.selected_people(job, serializer.validated_data["group_ids"]):
            return _error("Pick at least one group with people in it.")
        if credits.available_credits(workspace_id) < credits.action_cost(credits.ACTION_PROSPECT_UNLOCK):
            return _error("Not enough credits to add prospects.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
        job = event_prospects.add_prospects(job, serializer.validated_data["group_ids"])
        return Response(event_prospects.job_payload(job), status=status.HTTP_202_ACCEPTED)


class EventSequenceView(OutboundView, APIView):
    """POST {group_ids}: write the event email sequence for review (not saved)."""

    area = "segments"
    method_actions = {"POST": "create"}

    def post(self, request, workspace_id, job_id):
        from apps.outbound.services import event_campaign

        serializer = EventGroupsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        job, not_ready = _ready_event_job(workspace_id, job_id)
        if not_ready:
            return not_ready
        try:
            steps = event_campaign.draft_sequence(job, serializer.validated_data["group_ids"], user_id=request.user.id)
        except credits.InsufficientCredits:
            return _error("Not enough credits to write the emails.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
        except event_campaign.EventCampaignError as exc:
            return _error(str(exc))
        except ai.AIError as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY)
        return Response({"steps": steps})


class EventCampaignView(OutboundView, APIView):
    """POST: create the event campaign (draft) for the picked groups. Launch it
    with POST campaigns/<id>/launch/."""

    area = "segments"
    method_actions = {"POST": "create"}

    def post(self, request, workspace_id, job_id):
        from apps.outbound.services import event_campaign

        serializer = EventCampaignSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        job, not_ready = _ready_event_job(workspace_id, job_id)
        if not_ready:
            return not_ready
        try:
            campaign = event_campaign.create_campaign(
                job,
                group_ids=data["group_ids"],
                steps=data["steps"],
                mailbox_ids=data["mailbox_ids"],
                mode=data["mode"],
                budget=data.get("budget") or {},
                name=(data.get("name") or "").strip(),
                user=request.user,
            )
        except (event_campaign.EventCampaignError, CampaignBuildError) as exc:
            return _error(str(exc))
        return Response(CampaignSerializer(campaign).data, status=status.HTTP_201_CREATED)


class AgentCommandView(OutboundView, APIView):
    """POST {"text": ...}: one plain-language instruction for the agent."""
    area = "segments"
    # Commands can create, pause or resume segments.
    method_actions = {"POST": "edit"}

    def post(self, request, workspace_id):
        from apps.outbound.services import agent_command

        text = request.data.get("text") if isinstance(request.data, dict) else ""
        if not isinstance(text, str) or not text.strip():
            return _error("Tell the agent what to do.")
        try:
            result = agent_command.run(self.workspace(), request.user, text)
        except agent_command.CommandError as exc:
            extra = {"code": "insufficient_credits"} if exc.status == 402 else {}
            return _error(str(exc), exc.status, **extra)
        return Response(result)


class OverviewView(OutboundView, APIView):
    area = "segments"

    def get(self, request, workspace_id):
        from apps.outbound.services.overview import build_overview

        return Response(build_overview(workspace_id))


class InsightsView(OutboundView, APIView):
    """Outreach analytics for the last N days: ?days=7|30|90 (default 30)."""
    area = "segments"

    def get(self, request, workspace_id):
        from apps.outbound.services import insights

        days = insights.parse_days(request.query_params.get("days"))
        if days is None:
            return _error("days must be 7, 30 or 90.")
        return Response(insights.build_insights(workspace_id, days))


class ActivityView(OutboundView, APIView):
    """The team's activity log, newest first: ?cursor=<next>&limit=1..50[&lead=<id>][&campaign=<id>]."""
    area = "segments"

    def get(self, request, workspace_id):
        from apps.outbound.services import agent_events

        try:
            limit = int(request.query_params.get("limit") or 15)
        except ValueError:
            return _error("limit must be a number.")
        filters = {}
        for param, key in (("lead", "lead_id"), ("campaign", "campaign_id")):
            value = request.query_params.get(param)
            if value:
                try:
                    filters[key] = uuid.UUID(value)
                except ValueError:
                    return _error(f"{param} must be an id.")
        try:
            return Response(
                agent_events.page(
                    workspace_id, cursor=request.query_params.get("cursor") or None, limit=limit, **filters
                )
            )
        except agent_events.BadCursor:
            return _error("Invalid cursor.")


# --------------------------------------------------------------------- ICPs


class ICPListCreateView(OutboundView, generics.ListCreateAPIView):
    area = "segments"
    serializer_class = ICPSerializer
    pagination_class = None

    def get_queryset(self):
        # Event ICPs only describe an event campaign's fixed list; they can't drive a search.
        return ICP.objects.filter(workspace_id=self.kwargs["workspace_id"]).exclude(source=ICP.Source.EVENT)

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "workspace_id": self.kwargs["workspace_id"]}

    def perform_create(self, serializer):
        # A people search keeps its own source so its segment stands on its own.
        source = ICP.Source.SEARCH if self.request.data.get("source") == ICP.Source.SEARCH else ICP.Source.USER
        serializer.save(
            workspace_id=self.kwargs["workspace_id"],
            source=source,
            created_by=self.request.user,
        )


class ICPDetailView(OutboundView, generics.RetrieveUpdateDestroyAPIView):
    area = "segments"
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
    area = "segments"

    def post(self, request, workspace_id):
        serializer = ICPFromTextSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = CompanyProfile.objects.filter(workspace_id=workspace_id).first()
        summary = f"{profile.company_name}: {profile.offering}" if profile and profile.offering else ""
        from apps.outbound.services import audience

        text = serializer.validated_data["text"]
        try:
            draft = ai.icp_from_text(text, summary)
        except ai.AIError as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY)
        rules = audience.from_prompt(text, workspace_id)
        out = draft.model_dump()
        if rules:
            # Include/exclude rules from the description, ready to save on the ICP.
            out["exclusions"] = {**out.get("exclusions", {}), **rules["exclusions"]}
            out["includes"] = rules["includes"]
            if rules["countries"]:
                out["filters"]["person_locations"] = rules["countries"]
            out["audience_summary"] = audience.rules_summary(rules)
        return Response(out)


class ICPPreviewView(OutboundView, APIView):
    area = "segments"
    method_actions = {"POST": "read"}

    def post(self, request, workspace_id, icp_id):
        icp = get_object_or_404(ICP, pk=icp_id, workspace_id=workspace_id)
        try:
            return Response(apollo_sourcing.preview(icp))
        except apollo_sourcing.ApolloUnavailable as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY)


class ICPAutostartView(OutboundView, APIView):
    """POST: run this segment on autopilot now (no mailbox or budget step).
    Answers with the campaign; it waits for a mailbox when none is connected."""

    area = "segments"
    method_actions = {"POST": "create"}

    def post(self, request, workspace_id, icp_id):
        from apps.outbound.services.autostart import launch_segment

        icp = get_object_or_404(ICP, pk=icp_id, workspace_id=workspace_id)
        try:
            campaign = launch_segment(self.workspace(), icp, user=request.user)
        except CampaignBuildError as exc:
            return _error(str(exc))
        except credits.InsufficientCredits:
            return _error("Not enough credits to write the campaign emails.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
        except ai.AIError as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY)
        return Response(CampaignSerializer(campaign).data, status=status.HTTP_201_CREATED)


# -------------------------------------------------------- free-text search


class ProspectSearchView(OutboundView, APIView):
    """Describe who you want in words; see who matches (free).

    POST {text} plans the search with AI and returns the first page.
    POST {plan, page} re-runs an edited plan or fetches another page (no AI).
    """

    area = "segments"
    method_actions = {"POST": "read"}

    def post(self, request, workspace_id):
        from apps.outbound.services import prospect_search

        serializer = ProspectSearchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            if data.get("plan"):
                plan = prospect_search.clean_plan(data["plan"])
            else:
                plan = prospect_search.plan(workspace_id, data["text"])
        except ai.AIError as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY)
        if not any(plan["filters"].values()):
            return _error("Add at least one detail about who to find, like a job title, industry or location.")
        try:
            page = prospect_search.search(workspace_id, plan, page=data["page"])
        except apollo_sourcing.ApolloUnavailable as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY, plan=plan)
        return Response({"plan": plan, **page})


class ProspectSiteCheckView(OutboundView, APIView):
    """Read each company's website and answer the search's website checks.

    One batch (up to 10 sites) costs the same as reading a website, and only
    when at least one site had not been checked before.
    """

    area = "segments"
    method_actions = {"POST": "read"}

    def post(self, request, workspace_id):
        from apps.outbound.services import prospect_search

        serializer = SiteCheckSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        checks = prospect_search.clean_plan({"site_checks": serializer.validated_data["checks"]})["site_checks"]
        domains = serializer.validated_data["domains"]
        if not checks:
            return _error("Add a website check first.")
        uncached = [d for d in domains if prospect_search.cached_check(apollo_sourcing._domain(d), checks) is None]
        cost = credits.action_cost(credits.ACTION_COMPANY_ANALYZE)
        if uncached and credits.available_credits(workspace_id) < cost:
            return _error("Not enough credits to check these websites.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
        results, fresh = prospect_search.check_sites(domains, checks)
        charged = 0
        if fresh:
            try:
                charged = credits.charge_once(
                    workspace_id, credits.ACTION_COMPANY_ANALYZE, user_id=request.user.id, reference="site-checks"
                )
            except credits.InsufficientCredits:
                charged = 0  # checked already; don't fail the request over the charge
        return Response({"results": results, "credits_charged": str(charged)})


# ---------------------------------------------------------------- campaigns


def _campaigns(workspace_id):
    return (
        AutopilotCampaign.objects.filter(workspace_id=workspace_id)
        .select_related("icp", "email_sequence")
        .prefetch_related("mailboxes", "autostart_jobs")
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
            channel_steps=data.get("channel_steps"),
            linkedin_connection_ids=[str(c) for c in data.get("linkedin_connection_ids") or []],
            tone=data.get("tone") or "",
            allow_no_mailbox=data.get("draft", False),
        )
    except CampaignBuildError as exc:
        return _error(str(exc))
    except credits.InsufficientCredits:
        return _error("Not enough credits to write the campaign emails.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
    except ai.AIError as exc:
        return _error(str(exc), status.HTTP_502_BAD_GATEWAY)
    return Response(CampaignSerializer(campaign).data, status=status.HTTP_201_CREATED)


class CampaignListView(OutboundView, APIView):
    area = "segments"

    def get(self, request, workspace_id):
        return Response(CampaignSerializer(_campaigns(workspace_id), many=True).data)

    def post(self, request, workspace_id):
        return _create_campaign(request, workspace_id)


class CampaignWriteCopyView(OutboundView, APIView):
    """POST {icp_id, channel_steps}: write the words for steps that have none.

    Returns {"steps": [...]} with subject/body on emails and text on LinkedIn
    invites and messages, for the user to review and edit before launch.
    Steps that already have copy keep it; nothing is charged if none is missing.
    """
    area = "segments"
    method_actions = {"POST": "create"}

    def post(self, request, workspace_id):
        serializer = WriteCopySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        workspace = get_object_or_404(Workspace, pk=workspace_id)
        icp = get_object_or_404(ICP, pk=data["icp_id"], workspace_id=workspace_id)
        try:
            plan = channels.clean_steps(data["channel_steps"])
            if channels.missing_copy(plan):
                plan = write_plan_copy(workspace=workspace, icp=icp, plan=plan, user=request.user, tone=data.get("tone") or "")
        except (channels.ChannelPlanError, CampaignBuildError) as exc:
            return _error(str(exc))
        except credits.InsufficientCredits:
            return _error("Not enough credits to write the messages.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
        except ai.AIError as exc:
            return _error(str(exc), status.HTTP_502_BAD_GATEWAY)
        return Response({"steps": plan})


class CampaignAutoCreateView(OutboundView, APIView):
    area = "segments"

    def post(self, request, workspace_id):
        return _create_campaign(request, workspace_id)


class CampaignDetailView(OutboundView, APIView):
    area = "segments"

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
            from apps.outbound.services.campaign_builder import has_shared_copy

            if (
                campaign.mode == AutopilotCampaign.Mode.MANUAL
                and data["mode"] != AutopilotCampaign.Mode.MANUAL
                and not has_shared_copy(campaign)
            ):
                return _error(
                    "This segment has no written sequence yet. Write it in Edit sequence first, then switch.",
                    status.HTTP_409_CONFLICT,
                )
            campaign.mode = data["mode"]
            fields.append("mode")
        if "tone" in data:
            campaign.tone = data["tone"].strip()
            fields.append("tone")
        grow = False
        if "sample_size" in data and data["sample_size"] != campaign.sample_size:
            campaign.sample_size = data["sample_size"]
            fields.append("sample_size")
            grow = True
        fields += _apply_budget(campaign, data.get("budget") or {})
        if fields:
            campaign.save(update_fields=[*fields, "updated_at"])
        if grow and autopilot.filling_sample(campaign):
            # Find the extra people now instead of at the next scheduled run.
            from apps.outbound.tasks import run_autopilot_campaign

            cid = str(campaign.id)
            transaction.on_commit(lambda: run_autopilot_campaign.delay(cid, force=True))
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


class SiteIconsView(OutboundView, APIView):
    """Icons for the websites this workspace's segments came from.

    Only those sites, so the endpoint can't be used to fetch arbitrary pages.
    """

    def get(self, request, workspace_id):
        from apps.outbound.services.website import site_icons

        hosts = []
        for url in (
            AutopilotCampaign.objects.filter(workspace_id=workspace_id)
            .exclude(source_website="")
            .values_list("source_website", flat=True)
            .distinct()[:40]
        ):
            host = urlparse(url if "://" in url else f"https://{url}").hostname or ""
            hosts.append(host.lower().removeprefix("www."))
        return Response({"icons": site_icons(hosts)})


class CampaignActionView(OutboundView, APIView):
    """POST .../campaigns/<id>/<action>/ with action in launch|pause|resume|approve."""
    area = "segments"
    # pause / resume / approve change an existing segment.
    method_actions = {"POST": "edit"}

    def post(self, request, workspace_id, campaign_id, action):
        campaign = get_object_or_404(_campaigns(workspace_id), pk=campaign_id)
        Status = AutopilotCampaign.Status
        if action == "resume" and campaign.status == Status.PAUSED and campaign.auto_created and not autopilot.healthy_mailboxes(campaign):
            # Paused before a mailbox: back to finding and drafting people
            # (as the team resume does); connecting a mailbox starts sending.
            campaign.status = Status.DRAFT
            campaign.pause_reason = autopilot.WAITING_MAILBOX
            campaign.save(update_fields=["status", "pause_reason", "updated_at"])
            if autopilot.filling_sample(campaign):
                from apps.outbound.tasks import run_autopilot_campaign

                cid = str(campaign.id)
                transaction.on_commit(lambda: run_autopilot_campaign.delay(cid, force=True))
        elif action in ("launch", "resume"):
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
            if campaign.linkedin_sequence_id:
                from apps.outbound.services import channels

                channels.ensure_linkedin_active(campaign)
            from apps.outbound.tasks import run_autopilot_campaign

            cid = str(campaign.id)
            transaction.on_commit(lambda: run_autopilot_campaign.delay(cid))
        elif action == "pause":
            if campaign.status in (Status.COMPLETED, Status.STOPPED):
                return _error("This campaign has ended.", status.HTTP_409_CONFLICT)
            if campaign.status == Status.DRAFT and not campaign.auto_created:
                return _error("This segment hasn't started yet.", status.HTTP_409_CONFLICT)
            campaign.status = Status.PAUSED
            campaign.pause_reason = autopilot.PAUSE_BY_USER
            campaign.save(update_fields=["status", "pause_reason", "updated_at"])
        elif action == "approve":
            if autopilot.is_manual(campaign):
                return _error("Manual segments send each person once you write their emails.", status.HTTP_409_CONFLICT)
            autopilot.approve_review(campaign)
        elif action == "stop":
            campaign.status = Status.STOPPED
            campaign.save(update_fields=["status", "updated_at"])
        else:
            return _error("Unknown action.", status.HTTP_404_NOT_FOUND)
        campaign.refresh_from_db()
        return Response(CampaignSerializer(campaign).data)


class CampaignSequenceView(OutboundView, APIView):
    """GET: the segment's steps as the sequence builder edits them.
    PUT {channel_steps}: save edited words, waits and (while nobody is in it) steps."""
    area = "segments"
    method_actions = {"PUT": "edit"}

    def get(self, request, workspace_id, campaign_id):
        campaign = get_object_or_404(_campaigns(workspace_id), pk=campaign_id)
        return Response({"steps": campaign_plan(campaign), "locked": sequence_locked(campaign)})

    def put(self, request, workspace_id, campaign_id):
        campaign = get_object_or_404(_campaigns(workspace_id), pk=campaign_id)
        serializer = SequencePlanSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            steps = update_campaign_plan(campaign, serializer.validated_data["channel_steps"])
        except CampaignBuildError as exc:
            return _error(str(exc))
        return Response({"steps": steps, "locked": sequence_locked(campaign)})


class CampaignDraftsView(OutboundView, APIView):
    """GET: people waiting for you in this segment, with their emails.
    ?live=1 adds the people already in the sequence (their unsent emails
    can still be edited)."""
    area = "segments"

    def get(self, request, workspace_id, campaign_id):
        campaign = get_object_or_404(_campaigns(workspace_id), pk=campaign_id)
        live = request.query_params.get("live") in ("1", "true")
        return Response({
            "mode": campaign.mode,
            "drafts": autopilot.waiting_drafts(campaign, live=live),
            # What "Send now" takes, and what finding each person already took.
            "send_cost": str(autopilot.send_cost()),
            "lead_cost": str(credits.cost_per_lead()),
            "can_send": bool(autopilot.healthy_mailboxes(campaign)),
        })


class CampaignDraftDetailView(OutboundView, APIView):
    """POST {emails: [{step, subject, body}], send}: save the emails you wrote
    for one person; with send, they go out on the sequence's schedule."""
    area = "segments"
    method_actions = {"POST": "edit"}

    def post(self, request, workspace_id, campaign_id, draft_id):
        campaign = get_object_or_404(_campaigns(workspace_id), pk=campaign_id)
        cl = get_object_or_404(CampaignLead.objects.select_related("lead"), pk=draft_id, campaign=campaign)
        serializer = ManualEmailsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data["send"] and not autopilot.healthy_mailboxes(campaign):
            return _error("Connect a mailbox before sending.", status.HTTP_409_CONFLICT)
        try:
            autopilot.save_manual_emails(campaign, cl, data["emails"], send=data["send"])
        except ValueError as exc:
            return _error(str(exc))
        cl.refresh_from_db()
        return Response({"id": str(cl.id), "stage": cl.stage})


class CampaignDraftSendNowView(OutboundView, APIView):
    """POST: send this person's next email now (they join the sequence if
    they were waiting). Takes send_cost credits."""
    area = "segments"
    method_actions = {"POST": "edit"}

    def post(self, request, workspace_id, campaign_id, draft_id):
        campaign = get_object_or_404(_campaigns(workspace_id), pk=campaign_id)
        cl = get_object_or_404(CampaignLead.objects.select_related("lead"), pk=draft_id, campaign=campaign)
        try:
            enrollment = autopilot.send_now(campaign, cl, user_id=request.user.id)
        except autopilot.NoMailboxError as exc:
            return _error(str(exc), status.HTTP_409_CONFLICT)
        except credits.InsufficientCredits:
            return _error("Not enough credits to send.", status.HTTP_402_PAYMENT_REQUIRED, code="insufficient_credits")
        except ValueError as exc:
            return _error(str(exc))
        cl.refresh_from_db()
        return Response({
            "id": str(cl.id),
            "stage": cl.stage,
            "step": enrollment.current_step_order,
            "cost": str(autopilot.send_cost()),
        })


class CampaignEstimateView(OutboundView, APIView):
    area = "segments"

    def get(self, request, workspace_id, campaign_id):
        campaign = get_object_or_404(_campaigns(workspace_id), pk=campaign_id)
        return Response(autopilot.campaign_estimate(campaign))


class CampaignLeadsView(OutboundView, generics.ListAPIView):
    area = "prospects"
    serializer_class = CampaignLeadSerializer
    pagination_class = OutboundPagination

    def get_queryset(self):
        campaign = get_object_or_404(
            AutopilotCampaign, pk=self.kwargs["campaign_id"], workspace_id=self.kwargs["workspace_id"]
        )
        base = CampaignLead.objects.filter(campaign=campaign).select_related("lead", "lead__account")
        q = (self.request.query_params.get("q") or "").strip()
        if q:
            from django.db.models import Q

            base = base.filter(
                Q(lead__first_name__icontains=q)
                | Q(lead__last_name__icontains=q)
                | Q(lead__email__icontains=q)
                | Q(lead__company__icontains=q)
                | Q(lead__job_title__icontains=q)
                | Q(preview__first_name__icontains=q)
                | Q(preview__company__icontains=q)
                | Q(preview__title__icontains=q)
            )
        # Counts per stage for the filter bar (after search, before the stage filter).
        self._stage_counts = dict(base.order_by().values_list("stage").annotate(n=Count("id")))
        stages = [s.strip() for s in (self.request.query_params.get("stage") or "").split(",") if s.strip()]
        stages = [s for s in stages if s != "all"]
        if stages:
            base = base.filter(stage__in=stages)
        return base

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        if isinstance(response.data, dict):
            response.data["stage_counts"] = getattr(self, "_stage_counts", {})
        return response


class CampaignInsightsView(OutboundView, APIView):
    """GET: the segment's audience breakdown, reachability and who replies."""
    area = "prospects"

    def get(self, request, workspace_id, campaign_id):
        from apps.outbound.services import segment_insights

        campaign = get_object_or_404(_campaigns(workspace_id), pk=campaign_id)
        return Response(segment_insights.insights(campaign))


class CampaignCompaniesView(OutboundView, generics.ListAPIView):
    """GET: the segment's companies, most people first."""
    area = "prospects"
    pagination_class = OutboundPagination

    def get_queryset(self):
        from apps.outbound.services import segment_insights

        campaign = get_object_or_404(_campaigns(self.kwargs["workspace_id"]), pk=self.kwargs["campaign_id"])
        return segment_insights.companies(campaign, self.request.query_params.get("q") or "")

    def list(self, request, *args, **kwargs):
        from apps.outbound.services.segment_insights import UNKNOWN, size_band

        page = self.paginate_queryset(self.get_queryset())
        rows = []
        for acc in page:
            band = size_band(acc.employee_count)
            rows.append({
                "id": str(acc.id),
                "name": acc.name,
                "domain": acc.domain,
                "description": (acc.research or {}).get("what_they_do", "") if isinstance(acc.research, dict) else "",
                "country": acc.country or acc.people_country or "",
                "company_size": "" if band == UNKNOWN else band,
                "industry": acc.industry,
                "linkedin_url": acc.linkedin_url,
                "people": acc.people,
            })
        return self.get_paginated_response(rows)



class LockedProspectsView(OutboundView, APIView):
    """People Scout found but could not unlock yet: GET .../prospects/locked/."""

    area = "prospects"
    LIMIT = 500

    def get(self, request, workspace_id):
        rows = (
            CampaignLead.objects.filter(
                campaign__workspace_id=workspace_id, stage=CampaignLead.Stage.LOCKED
            )
            .select_related("campaign")
            .order_by("-created_at")
        )
        total = rows.count()
        results = []
        for cl in rows[: self.LIMIT]:
            preview = cl.preview or {}
            results.append({
                "id": str(cl.id),
                "name": preview.get("name") or preview.get("first_name") or "",
                "title": preview.get("title") or "",
                "company": preview.get("company") or "",
                "segment_id": str(cl.campaign_id),
                "segment": cl.campaign.name,
                "reason": cl.error,
                "found_at": cl.created_at.isoformat(),
            })
        return Response({"count": total, "results": results})

class ProspectEmailsView(OutboundView, APIView):
    """Every email between the team and one prospect: GET .../prospects/<lead_id>/emails/."""
    area = "prospects"
    # Sending an email to a prospect is a replies permission.
    method_areas = {"POST": "replies"}

    def get(self, request, workspace_id, lead_id):
        from apps.leads.models import Lead
        from apps.outbound.services import prospect_emails

        lead = get_object_or_404(Lead.objects.select_related("workspace"), pk=lead_id, workspace_id=workspace_id)
        return Response(prospect_emails.thread(workspace_id, lead))

    def post(self, request, workspace_id, lead_id):
        """Send an email to the prospect: {"body", "subject"?, "new_thread"?: bool}."""
        from apps.leads.models import Lead
        from apps.outbound.services import prospect_emails

        lead = get_object_or_404(Lead.objects.select_related("workspace"), pk=lead_id, workspace_id=workspace_id)
        data = request.data or {}
        try:
            result = prospect_emails.send(
                workspace_id,
                lead,
                body=str(data.get("body") or ""),
                subject=str(data.get("subject") or ""),
                new_thread=bool(data.get("new_thread")),
                user=request.user,
            )
        except prospect_emails.SendError as exc:
            return _error(str(exc), exc.status)
        return Response(result, status=status.HTTP_201_CREATED)


class AgentsLiveView(OutboundView, APIView):
    """GET .../agents/live/: what each agent is doing right now."""
    area = "segments"

    def get(self, request, workspace_id):
        from apps.outbound.services import agents_live

        return Response(agents_live.build(workspace_id))


class AgentsPauseView(OutboundView, APIView):
    """POST .../agents/pause/ {"paused": bool}: pause or resume the whole team."""
    area = "segments"
    method_actions = {"POST": "edit"}

    def post(self, request, workspace_id):
        from apps.outbound.services import agents_live

        paused = request.data.get("paused")
        if not isinstance(paused, bool):
            return _error('Send {"paused": true} or {"paused": false}.')
        problems = agents_live.set_team_paused(workspace_id, paused)
        payload = agents_live.build(workspace_id)
        payload["problems"] = problems
        return Response(payload)


# ----------------------------------------------------------------- accounts


class AccountListView(OutboundView, generics.ListAPIView):
    area = "prospects"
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
    area = "prospects"
    serializer_class = AccountSerializer
    lookup_url_kwarg = "account_id"

    def get_queryset(self):
        return Account.objects.filter(workspace_id=self.kwargs["workspace_id"]).annotate(
            contacts_count=Count("contacts")
        )


# ------------------------------------------------------------- do not contact


class AudienceOptionsView(OutboundView, APIView):
    """GET: what a segment can include or exclude: projects (websites) and uploaded lists."""

    area = "segments"

    def get(self, request, workspace_id):
        from apps.outbound.services import audience

        return Response(audience.options(workspace_id))


class ProspectListView(OutboundView, APIView):
    """Uploaded prospect lists.

    GET: the lists, newest first.
    POST (multipart "file", optional "name"): store a CSV as a list named after
      the file. Rows with an email become prospects tagged "List: <name>";
      LinkedIn-only rows are looked up when a segment includes the list.
    """

    area = "prospects"
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request, workspace_id):
        from apps.outbound.models import ProspectList
        from apps.outbound.services import prospect_lists

        return Response([prospect_lists.summary(p) for p in ProspectList.objects.filter(workspace_id=workspace_id)])

    def post(self, request, workspace_id):
        import os

        from apps.outbound.services import prospect_lists

        upload = request.FILES.get("file")
        if not upload:
            return _error("Choose a CSV file to upload.")
        if upload.size > prospect_lists.MAX_UPLOAD_BYTES:
            return _error("That file is too big. Keep it under 5 MB.")
        name = str(request.data.get("name") or "").strip() or os.path.splitext(upload.name or "")[0]
        try:
            plist = prospect_lists.upload(workspace_id, name=name, data=upload.read(), user=request.user)
        except prospect_lists.ListError as exc:
            return _error(str(exc))
        return Response(prospect_lists.summary(plist), status=status.HTTP_201_CREATED)


class ProspectListDetailView(OutboundView, APIView):
    """DELETE: remove a list (its prospects stay; segments stop using it)."""

    area = "prospects"

    def delete(self, request, workspace_id, list_id):
        from apps.outbound.models import ProspectList

        plist = get_object_or_404(ProspectList, pk=list_id, workspace_id=workspace_id)
        plist.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ExclusionListView(OutboundView, APIView):
    """The workspace's do-not-contact list.

    GET ?q=&kind=email|domain&page=: entries, newest first, plus counts.
    POST (multipart "file", or JSON "text"; optional "list_name", "dry_run"):
      read a list of emails / domains. dry_run says what it would do; without
      it the list is saved and matching prospects are stopped at once.
    DELETE {ids: [...]}: take entries off the list (stopped prospects stay
      stopped; new searches may find them again).
    """

    area = "prospects"
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request, workspace_id):
        from apps.email_campaigns.models import EmailExclusion
        from apps.outbound.services import exclusions

        qs = EmailExclusion.objects.filter(workspace_id=workspace_id)
        kind = request.query_params.get("kind")
        if kind in ("email", "domain"):
            qs = qs.filter(kind=kind)
        q = (request.query_params.get("q") or "").strip().lower()
        if q:
            qs = qs.filter(value__icontains=q)
        paginator = OutboundPagination()
        page = paginator.paginate_queryset(qs.order_by("-created_at", "value"), request, view=self)
        rows = [
            {
                "id": str(e.id),
                "kind": e.kind,
                "value": e.value,
                "source": e.source,
                "list_name": e.list_name,
                "created_at": e.created_at.isoformat(),
            }
            for e in page
        ]
        response = paginator.get_paginated_response(rows)
        response.data["summary"] = exclusions.summary(workspace_id)
        return response

    def post(self, request, workspace_id):
        from apps.email_campaigns.models import ExclusionSource
        from apps.outbound.services import exclusions

        upload = request.FILES.get("file")
        list_name = str(request.data.get("list_name") or "").strip()
        if upload:
            if upload.size > exclusions.MAX_UPLOAD_BYTES:
                return _error("That file is too big. Keep it under 5 MB.")
            name = (upload.name or "").lower()
            if not name.endswith((".csv", ".txt", ".tsv")):
                return _error("Upload a .csv or .txt file.")
            text = exclusions.decode_upload(upload.read())
            list_name = list_name or upload.name or ""
            source = ExclusionSource.UPLOAD
        else:
            text = str(request.data.get("text") or "")
            source = ExclusionSource.MANUAL if len(text.split()) <= 1 else ExclusionSource.UPLOAD
        parsed = exclusions.parse_list(text)
        if not parsed.total:
            message = "We couldn't find any emails or company domains in that."
            if parsed.personal_domains:
                message = "Personal email domains (like gmail.com) can't be excluded as a whole. Add the people's emails instead."
            return _error(message)
        dry_run = str(request.data.get("dry_run") or "").lower() in ("1", "true", "yes")
        if dry_run:
            return Response(exclusions.preview(workspace_id, parsed))
        result = exclusions.add(workspace_id, parsed, source=source, list_name=list_name, user=request.user)
        return Response({**result, "summary": exclusions.summary(workspace_id)}, status=status.HTTP_201_CREATED)

    def delete(self, request, workspace_id):
        from apps.email_campaigns.models import EmailExclusion
        from apps.outbound.services import exclusions

        ids = request.data.get("ids") if isinstance(request.data, dict) else None
        if not isinstance(ids, list) or not ids:
            return _error("Pick the entries to remove.")
        try:
            ids = [uuid.UUID(str(i)) for i in ids][:1000]
        except ValueError:
            return _error("Pick the entries to remove.")
        removed, _ = EmailExclusion.objects.filter(workspace_id=workspace_id, pk__in=ids).delete()
        return Response({"removed": removed, "summary": exclusions.summary(workspace_id)})


class UnsubscribeListView(OutboundView, APIView):
    """GET ?q=&page=: people who unsubscribed, with the segment and step
    they unsubscribed from. They are never emailed again."""

    area = "prospects"

    def get(self, request, workspace_id):
        from apps.outbound.services import exclusions

        qs = exclusions.unsubscribe_rows(workspace_id, q=request.query_params.get("q") or "")
        paginator = OutboundPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        response = paginator.get_paginated_response(exclusions.serialize_unsubscribes(workspace_id, page))
        response.data["summary"] = exclusions.summary(workspace_id)
        return response
