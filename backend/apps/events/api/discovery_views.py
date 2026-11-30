# event-management/backend/apps/events/api/discover_views.py
import logging

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import dateparse, timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.api.serializers import EventSerializer
from apps.events.models import (
    DiscoveredEvent,
    DiscoveredEventStatus,
    SavedDirectoryEntry,
    SavedDiscoveredEvent,
)
from apps.events.services import event_discovery
from apps.events.services.event_discovery import (
    map_discovered_row_to_event_data,
    mark_past_discovered_events_stale,
    upcoming_discovered_events_filter,
)
from apps.events.tasks import refresh_workspace_discovered_events
from apps.integrations.services.calendar_service import CalendarService
from apps.landing_pages.services import apply_landing_template_to_event
from apps.workspaces.models import Workspace, WorkspaceMembership
from common.permissions_service import require_permission

logger = logging.getLogger(__name__)


def _membership(request, workspace_id):
    return WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).first()


def _require_event_permission(request, workspace_id, action: str) -> Response | None:
    if not _membership(request, workspace_id):
        return Response(
            {"error": "You do not have access to this workspace"},
            status=status.HTTP_403_FORBIDDEN,
        )
    require_permission(request.user, workspace_id, 'event', action)
    return None


def _discovery_keys_configured(deep_search: bool) -> bool:
    return bool(
        (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
        or (getattr(settings, "PERPLEXITY_API_KEY", "") or "").strip()
    )


def _discovery_unconfigured_message(deep_search: bool) -> str:
    return "Configure OPENAI_API_KEY for AI event search (optional PERPLEXITY_API_KEY fallback)."


def _public_discovered_payload(payload: dict) -> dict:
    """Customer copy: drop draft ids, page evidence, and enrichment bookkeeping."""
    public = dict(payload or {})
    public.pop("enrichment_sources", None)
    public.pop("directory_submission", None)
    public.pop("validation", None)
    return public


def _serialize_discovered_rows(rows, saved_ids, *, budget_max_int=None, sort="icp"):
    results = []
    for row in rows:
        payload = _public_discovered_payload(row.payload or {})
        venue = payload.get("venue") if isinstance(payload.get("venue"), dict) else {}
        budget_total = (payload.get("estimated_budget") or {}).get(
            "total_estimated"
        ) or 0
        try:
            budget_total = float(budget_total)
        except (TypeError, ValueError):
            budget_total = 0
        leads_est = (payload.get("lead_forecast") or {}).get(
            "estimated_icp_leads"
        ) or 0
        try:
            leads_est = int(leads_est)
        except (TypeError, ValueError):
            leads_est = 0

        if budget_max_int is not None and budget_total > budget_max_int:
            continue

        results.append(
            {
                "id": str(row.id),
                "event_name": row.event_name or payload.get("event_name") or "",
                "payload": payload,
                "icp_fit_score": row.icp_fit_score,
                "region": row.region,
                "category": row.category,
                "event_type": row.event_type,
                "city": row.city,
                "country": row.country,
                "start_date": row.start_date,
                "end_date": row.end_date,
                "fetched_at": row.fetched_at,
                "is_saved": row.id in saved_ids,
                "status": row.status,
                "is_converted": row.status == DiscoveredEventStatus.CONVERTED,
                "converted_event_id": (
                    str(row.converted_event_id) if row.converted_event_id else None
                ),
                "icp_fit_reason": payload.get("icp_fit_reason") or "",
                "estimated_budget_total": budget_total,
                "estimated_icp_leads": leads_est,
                "scale": payload.get("scale") or "",
                "expected_attendance": payload.get("expected_attendance") or 0,
                "validation_status": (row.payload or {}).get("validation", {}).get("status")
                if isinstance((row.payload or {}).get("validation"), dict)
                else "",
                "short_description": payload.get("short_description") or "",
                "event_description": payload.get("event_description") or "",
                "organiser_name": payload.get("organiser_name") or "",
                "venue_name": payload.get("venue_name") or venue.get("name") or "",
                "format": payload.get("format") or row.event_type or "",
                "who_should_attend": payload.get("who_should_attend") or "",
                "projected_attendees": payload.get("projected_attendees"),
                "ticket_price_entry": payload.get("ticket_price_entry") or "",
                "ticket_price_detail": payload.get("ticket_price_detail") or "",
                "logo_url": payload.get("logo_url") or payload.get("image_url") or "",
                "image_url": payload.get("image_url") or "",
                "industry_tags": payload.get("industry_tags") or [],
                "speaker_detail": payload.get("speaker_detail") or "",
            }
        )

    if sort == "budget":
        results.sort(key=lambda x: x["estimated_budget_total"], reverse=True)
    elif sort == "leads":
        results.sort(key=lambda x: x["estimated_icp_leads"], reverse=True)

    return results


class DiscoveredEventListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        denied = _require_event_permission(request, workspace_id, 'read')
        if denied:
            return denied

        mark_past_discovered_events_stale(workspace_id)

        qs = DiscoveredEvent.objects.filter(workspace_id=workspace_id)
        if request.query_params.get("include_stale") not in ("1", "true", "yes"):
            qs = qs.exclude(status=DiscoveredEventStatus.STALE)
        if request.query_params.get("include_dismissed") not in ("1", "true", "yes"):
            qs = qs.exclude(status=DiscoveredEventStatus.DISMISSED)

        if request.query_params.get("include_past") not in ("1", "true", "yes"):
            qs = qs.filter(upcoming_discovered_events_filter())

        # Rows in DB for this workspace (excl. STALE) before URL filters — for empty-state UX.
        stored_total_count = qs.count()

        watchlist = request.query_params.get("watchlist")
        directory_results = []
        if watchlist in ("1", "true", "yes"):
            saved_ids = SavedDiscoveredEvent.objects.filter(
                user=request.user,
                workspace_id=workspace_id,
            ).values_list("discovered_event_id", flat=True)
            qs = qs.filter(id__in=saved_ids)

            from apps.events.services.directory_recommend import (
                serialize_saved_directory_entries,
            )

            saved_dir_ids = list(
                SavedDirectoryEntry.objects.filter(
                    user=request.user,
                    workspace_id=workspace_id,
                )
                .order_by("-created_at")
                .values_list("directory_entry_id", flat=True)[:200]
            )
            directory_results = serialize_saved_directory_entries(saved_dir_ids)

        min_score = request.query_params.get("min_icp_score")
        if min_score is not None and min_score != "":
            try:
                qs = qs.filter(icp_fit_score__gte=int(min_score))
            except ValueError:
                pass

        region = request.query_params.get("region")
        if region:
            qs = qs.filter(region__iexact=region)

        category = request.query_params.get("category")
        if category:
            qs = qs.filter(category__icontains=category)

        event_type = request.query_params.get("event_type")
        if event_type:
            qs = qs.filter(event_type__icontains=event_type)

        date_from = request.query_params.get("date_from")
        date_to = request.query_params.get("date_to")
        if date_from:
            df = dateparse.parse_date(date_from)
            if df:
                qs = qs.filter(Q(start_date__isnull=True) | Q(start_date__gte=df))
        if date_to:
            dt = dateparse.parse_date(date_to)
            if dt:
                qs = qs.filter(Q(start_date__isnull=True) | Q(start_date__lte=dt))

        scale = request.query_params.get("scale")
        if scale:
            qs = qs.filter(payload__scale__iexact=scale)

        sort = request.query_params.get("sort", "icp")
        sort_map = {
            "icp": ("-icp_fit_score", "start_date"),
            "date": ("start_date", "-icp_fit_score"),
            "budget": ("-icp_fit_score", "start_date"),
            "leads": ("-icp_fit_score", "start_date"),
        }
        qs = qs.order_by(*sort_map.get(sort, ("-icp_fit_score", "start_date")))

        budget_max = request.query_params.get("budget_max")
        budget_max_int = None
        if budget_max is not None and str(budget_max).isdigit():
            budget_max_int = int(budget_max)

        saved_ids = set(
            SavedDiscoveredEvent.objects.filter(
                user=request.user,
                workspace_id=workspace_id,
            ).values_list("discovered_event_id", flat=True)
        )

        rows = list(qs[:200])
        results = _serialize_discovered_rows(
            rows,
            saved_ids,
            budget_max_int=budget_max_int,
            sort=sort,
        )

        return Response(
            {
                "results": results,
                "directory_results": directory_results,
                "count": len(results) + len(directory_results),
                "stored_total_count": stored_total_count,
            }
        )


class DiscoveredEventDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, pk):
        denied = _require_event_permission(request, workspace_id, 'read')
        if denied:
            return denied
        row = get_object_or_404(
            DiscoveredEvent,
            id=pk,
            workspace_id=workspace_id,
        )
        saved = SavedDiscoveredEvent.objects.filter(
            user=request.user,
            discovered_event=row,
        ).exists()
        p = row.payload or {}
        return Response(
            {
                "id": str(row.id),
                "event_name": row.event_name or p.get("event_name") or "",
                "payload": _public_discovered_payload(p),
                "icp_fit_score": row.icp_fit_score,
                "region": row.region,
                "category": row.category,
                "event_type": row.event_type,
                "city": row.city,
                "country": row.country,
                "start_date": row.start_date,
                "end_date": row.end_date,
                "fetched_at": row.fetched_at,
                "is_saved": saved,
                "status": row.status,
                "is_converted": row.status == DiscoveredEventStatus.CONVERTED,
                "converted_event_id": (
                    str(row.converted_event_id) if row.converted_event_id else None
                ),
                "validation_status": (p.get("validation") or {}).get("status") or "",
            }
        )


class DiscoveredEventRefreshView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        denied = _require_event_permission(request, workspace_id, 'create')
        if denied:
            return denied
        deep_search = request.query_params.get("deep") in ("1", "true", "yes")
        if not _discovery_keys_configured(deep_search):
            return Response(
                {"error": _discovery_unconfigured_message(deep_search)},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        sync = request.query_params.get("sync") in ("1", "true", "yes")
        if sync:
            try:
                stats = event_discovery.run_discovery_for_workspace(
                    workspace_id, deep_search=deep_search
                )
                upserted = stats.get("created", 0) + stats.get("updated", 0)
                return Response(
                    {
                        "ok": True,
                        "mode": "sync",
                        "stats": stats,
                        "upserted": upserted,
                        "deep_search": deep_search,
                    }
                )
            except Exception as e:
                return Response(
                    {"ok": False, "error": str(e)},
                    status=status.HTTP_502_BAD_GATEWAY,
                )

        force = request.query_params.get("force") not in ("0", "false", "no")
        refresh_workspace_discovered_events.delay(
            str(workspace_id), deep_search=deep_search, force=force
        )
        return Response(
            {"ok": True, "mode": "async", "deep_search": deep_search},
            status=status.HTTP_202_ACCEPTED,
        )


class DiscoveredEventSearchView(APIView):
    """Run AI discovery for a natural-language user prompt (sync)."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        membership = _membership(request, workspace_id)
        if not membership:
            return Response(
                {"error": "You do not have access to this workspace"},
                status=status.HTTP_403_FORBIDDEN,
            )

        prompt = (request.data.get("prompt") or "").strip()
        if not prompt:
            return Response(
                {"error": "prompt is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(prompt) > 2000:
            return Response(
                {"error": "prompt must be 2000 characters or fewer"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from apps.events.api.directory_views import resolve_icp_profile_param

        icp_profile, icp_err = resolve_icp_profile_param(
            workspace_id, request.data.get("icp_profile")
        )
        if icp_err:
            return icp_err

        deep_search = request.data.get("deep") in (True, "true", "1", "yes")
        sync = request.data.get("sync") in (True, "true", "1", "yes") or (
            request.query_params.get("sync") in ("1", "true", "yes")
        )
        from django.conf import settings as django_settings

        sync_allowed = bool(getattr(django_settings, "DEBUG", False))
        if sync and not sync_allowed:
            try:
                from common.platform_permissions import require_platform_role
                from apps.platform.models.platform_admin import PlatformAdminRole

                require_platform_role(request.user, PlatformAdminRole.VIEWER)
                sync_allowed = True
            except Exception:
                sync_allowed = False
        if sync and not sync_allowed:
            sync = False

        include_directory = request.data.get("include_directory", True) not in (
            False,
            "false",
            "0",
            "no",
        )
        try:
            requested_curated_count = int(request.data.get("curated_count") or 0)
        except (TypeError, ValueError):
            requested_curated_count = 0
        requested_curated_count = max(0, requested_curated_count)

        from apps.events.services.directory_recommend import (
            filter_ai_prompt_rows,
            recommend_directory_for_workspace,
        )

        # Catalog embeddings are the fast path. OpenAI web search is optional and
        # slow; the Discover UI fetches directory first, then this endpoint with
        # include_directory=false so the spinner is not blocked on GPT.
        directory_results = []
        if include_directory:
            try:
                saved_dir_ids = {
                    str(x)
                    for x in SavedDirectoryEntry.objects.filter(
                        user=request.user,
                        workspace_id=workspace_id,
                    ).values_list("directory_entry_id", flat=True)
                }
                directory_results = recommend_directory_for_workspace(
                    workspace_id,
                    limit=80,
                    q=prompt,
                    max_limit=2000,
                    saved_entry_ids=saved_dir_ids,
                    icp_profile=icp_profile,
                )
            except Exception:
                logger.exception("Directory recommend (vector/keyword) failed")
                directory_results = []

        force = request.data.get("force") in (True, "true", "1", "yes")
        threshold = int(getattr(django_settings, "DISCOVERY_MIN_RESULTS", 8) or 8)
        shown = _strong_shown(
            directory_results,
            include_directory=include_directory,
            curated_count=requested_curated_count,
        )
        thin = force or shown < threshold

        if not sync:
            curated_count = shown
            from apps.events.services.discovery_jobs import (
                clear_agent_request,
                create_agent_only_job,
                create_discovery_job,
                find_agent_source_job,
                limit_error,
                mark_agent_requested,
                reusable_discovery_job,
            )
            from apps.platform.services.agent_webhook import thin_results_enabled

            agent_on = thin_results_enabled()
            skip_ai = bool(getattr(django_settings, "EXTERNAL_AGENT_SKIP_AI_DISCOVERY", False)) and agent_on
            job = None
            blocked = ""
            # Curated count does not stop AI. A full directory list still gets a web search.
            if _discovery_keys_configured(deep_search) and not skip_ai:
                job = reusable_discovery_job(
                    workspace_id, prompt, getattr(icp_profile, "pk", None)
                )
                if job is None:
                    blocked = limit_error(workspace_id)
                if job is None and not blocked:
                    job = create_discovery_job(
                        workspace_id=workspace_id,
                        user=request.user,
                        prompt=prompt,
                        curated_count=curated_count,
                        force=force,
                        icp_profile=icp_profile,
                    )
            if thin and job is None and agent_on:
                job = create_agent_only_job(
                    workspace_id=workspace_id,
                    user=request.user,
                    prompt=prompt,
                    curated_count=curated_count,
                    force=force,
                )
            if thin:
                urls = []
                for row in directory_results or []:
                    if isinstance(row, dict):
                        url = row.get("event_url") or row.get("source_url") or ""
                        if url:
                            urls.append(url)
                if job is not None and agent_on:
                    job = mark_agent_requested(job, known_urls=urls)
                sent, urls = _emit_thin_results(
                    workspace_id=workspace_id,
                    prompt=prompt,
                    rows=directory_results,
                    discovery_job_id=getattr(job, "id", None),
                    strong_count=shown,
                )
                if job is not None and not sent and agent_on:
                    job = clear_agent_request(job)
                    source = find_agent_source_job(
                        workspace_id=workspace_id,
                        prompt=prompt,
                        exclude_id=job.id,
                    )
                    if source is not None:
                        job = mark_agent_requested(job, known_urls=urls, source_job=source)
            agent_fields = {
                "agent_expected": bool(getattr(job, "agent_expected", False)),
                "agent_status": getattr(job, "agent_status", "") or "",
            }
            if job is not None:
                agent_fields["job_id"] = str(job.id)
            if blocked:
                return Response(
                    {
                        "ok": True,
                        "async": False,
                        "skipped": True,
                        "prompt": prompt,
                        "results": [],
                        "directory_results": directory_results,
                        "count": len(directory_results),
                        "ai_error": blocked,
                        "discovery_min_results": threshold,
                        **agent_fields,
                    }
                )
            if skip_ai:
                return Response(
                    {
                        "ok": True,
                        "async": False,
                        "skipped": True,
                        "prompt": prompt,
                        "results": [],
                        "directory_results": directory_results,
                        "count": len(directory_results),
                        "ai_error": None,
                        "discovery_min_results": threshold,
                        **agent_fields,
                    }
                )
            if not _discovery_keys_configured(deep_search):
                return Response(
                    {
                        "ok": True,
                        "async": False,
                        "skipped": True,
                        "prompt": prompt,
                        "results": [],
                        "directory_results": directory_results,
                        "count": len(directory_results),
                        "ai_error": _discovery_unconfigured_message(deep_search),
                        **agent_fields,
                    }
                )
            return Response(
                {
                    "ok": True,
                    "async": True,
                    "job_id": str(job.id),
                    "status": job.status,
                    "prompt": prompt,
                    "results": [],
                    "directory_results": directory_results,
                    "count": len(directory_results),
                    "ai_error": None,
                    **agent_fields,
                },
                status=status.HTTP_202_ACCEPTED,
            )

        stats = {
            "created": 0,
            "updated": 0,
            "matched_ids": [],
            "provider": None,
        }
        ai_error = None
        sync_job = None
        if not _discovery_keys_configured(deep_search):
            ai_error = _discovery_unconfigured_message(deep_search)
        else:
            from apps.events.models.discovery_job import DiscoveryJob, DiscoveryJobStatus
            from apps.events.services.discovery_jobs import limit_error as discovery_limit_error

            blocked = discovery_limit_error(workspace_id)
            if blocked:
                ai_error = blocked
            else:
                credit_blocked = ""
                try:
                    from apps.billing.entitlements.gates import PlanGateError
                    from apps.billing.services.credits.product import (
                        ACTION_EVENT_DISCOVERY,
                        assert_product_credits_available,
                        product_credits_primary,
                    )
                    from apps.workspaces.models import Workspace as _Ws

                    if product_credits_primary():
                        _ws = _Ws.objects.filter(pk=workspace_id).first()
                        assert_product_credits_available(_ws, ACTION_EVENT_DISCOVERY)
                except PlanGateError as exc:
                    credit_blocked = exc.message
                except Exception:
                    logger.exception("Discovery sync credit pre-check failed")
                if credit_blocked:
                    ai_error = credit_blocked
                else:
                    estimate = float(getattr(django_settings, "DISCOVERY_ESTIMATED_COST_USD", 0.15) or 0.15)
                    sync_job = DiscoveryJob.objects.create(
                        workspace_id=workspace_id,
                        user=request.user if getattr(request.user, "is_authenticated", False) else None,
                        prompt=prompt,
                        icp_profile=icp_profile,
                        status=DiscoveryJobStatus.RUNNING,
                        provider_called=True,
                        cost_usd=estimate,
                        force=True,
                    )
                    try:
                        stats = event_discovery.run_prompt_discovery_for_workspace(
                            workspace_id,
                            prompt,
                            deep_search=deep_search,
                            user=request.user,
                            icp_profile=icp_profile,
                        )
                        try:
                            from apps.billing.services.credits.product import (
                                charge_discovery_credits,
                            )

                            charge_discovery_credits(
                                workspace_id=workspace_id,
                                job_id=str(sync_job.id),
                                user_id=getattr(request.user, "id", None),
                            )
                        except Exception:
                            logger.exception(
                                "Failed to charge discovery credits sync_job=%s",
                                sync_job.id,
                            )
                        sync_job.status = DiscoveryJobStatus.DONE
                        sync_job.result_ids = [str(item) for item in (stats.get("matched_ids") or [])]
                        sync_job.result_count = len(sync_job.result_ids)
                        sync_job.finished_at = timezone.now()
                        sync_job.save(
                            update_fields=["status", "result_ids", "result_count", "finished_at"]
                        )
                    except OSError as e:
                        logger.warning("AI discovery DNS failed; returning catalog matches. %s", e)
                        ai_error = "Could not resolve a discovery URL."
                        sync_job.status = DiscoveryJobStatus.DONE
                        sync_job.finished_at = timezone.now()
                        sync_job.save(update_fields=["status", "finished_at"])
                    except Exception as e:
                        logger.warning(
                            "AI discovery failed; returning catalog matches. %s", e
                        )
                        ai_error = str(e)
                        sync_job.status = DiscoveryJobStatus.FAILED
                        sync_job.error = str(e)[:2000]
                        sync_job.finished_at = timezone.now()
                        sync_job.save(update_fields=["status", "error", "finished_at"])

        upserted = stats.get("created", 0) + stats.get("updated", 0)
        saved_ids = set(
            SavedDiscoveredEvent.objects.filter(
                user=request.user,
                workspace_id=workspace_id,
            ).values_list("discovered_event_id", flat=True)
        )

        sort = request.query_params.get("sort", "icp")
        budget_max = request.query_params.get("budget_max")
        budget_max_int = None
        if budget_max is not None and str(budget_max).isdigit():
            budget_max_int = int(budget_max)

        matched_ids = stats.get("matched_ids") or []
        rows = list(
            DiscoveredEvent.objects.filter(
                workspace_id=workspace_id,
                id__in=matched_ids,
            )
            .exclude(status=DiscoveredEventStatus.DISMISSED)
            .order_by("-icp_fit_score", "start_date")
        )
        rows = filter_ai_prompt_rows(rows, prompt)

        results = _serialize_discovered_rows(
            rows,
            saved_ids,
            budget_max_int=budget_max_int,
            sort=sort,
        )
        if thin:
            _emit_thin_results(
                workspace_id=workspace_id,
                prompt=prompt,
                rows=directory_results,
                discovery_job_id=None,
                strong_count=shown,
            )

        return Response(
            {
                "ok": True,
                "prompt": prompt,
                "stats": stats,
                "upserted": upserted,
                "deep_search": deep_search,
                "results": results,
                "directory_results": directory_results,
                "count": len(results) + len(directory_results),
                "ai_error": ai_error,
                "discovery_min_results": threshold,
            }
        )


def _strong_shown(directory_results, *, include_directory: bool, curated_count: int) -> int:
    """Strong directory rows when this request loaded them, otherwise the client's count."""
    if include_directory:
        return sum(
            1
            for row in directory_results or []
            if isinstance(row, dict) and row.get("strong") is True
        )
    return max(0, int(curated_count or 0))


def _emit_thin_results(*, workspace_id, prompt, rows, discovery_job_id=None, strong_count: int = 0):
    urls = []
    for row in rows or []:
        if isinstance(row, dict):
            url = row.get("event_url") or row.get("source_url") or ""
            if url:
                urls.append(url)
    try:
        from apps.platform.services.agent_webhook import emit_thin_results

        from apps.events.services.discover_intent import parse_discover_intent

        sent = emit_thin_results(
            workspace_id=workspace_id,
            prompt=prompt,
            known_urls=urls,
            discovery_job_id=discovery_job_id,
            intent=parse_discover_intent(prompt),
            strong_count=strong_count,
        )
        return bool(sent), urls
    except Exception:
        logger.exception("Failed to queue discovery.thin_results")
        return False, urls


class DiscoveryJobDetailView(APIView):
    """Poll an AI discovery job started by discovered/search."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, job_id):
        membership = _membership(request, workspace_id)
        if not membership:
            return Response(
                {"error": "You do not have access to this workspace"},
                status=status.HTTP_403_FORBIDDEN,
            )
        from apps.events.models.discovery_job import DiscoveryJob

        from apps.events.services.discovery_jobs import (
            effective_agent_job,
            fail_stale_discovery_jobs,
            serialize_agent_results,
            time_out_agent_jobs,
        )

        fail_stale_discovery_jobs()
        time_out_agent_jobs()
        job = get_object_or_404(
            DiscoveryJob,
            id=job_id,
            workspace_id=workspace_id,
        )
        source = effective_agent_job(job)
        source.refresh_from_db()
        DiscoveryJob.objects.filter(id=job.id).update(agent_last_polled_at=timezone.now())
        job.refresh_from_db()
        results = []
        if job.status == "done" and job.result_ids:
            saved_ids = set(
                SavedDiscoveredEvent.objects.filter(
                    user=request.user,
                    workspace_id=workspace_id,
                ).values_list("discovered_event_id", flat=True)
            )
            sort = request.query_params.get("sort", "icp")
            budget_max = request.query_params.get("budget_max")
            budget_max_int = int(budget_max) if budget_max and str(budget_max).isdigit() else None
            from apps.events.services.directory_recommend import filter_ai_prompt_rows

            rows = list(
                DiscoveredEvent.objects.filter(
                    workspace_id=workspace_id,
                    id__in=job.result_ids,
                )
                .exclude(status=DiscoveredEventStatus.DISMISSED)
                .order_by("-icp_fit_score", "start_date")
            )
            rows = filter_ai_prompt_rows(rows, job.prompt)
            results = _serialize_discovered_rows(
                rows,
                saved_ids,
                budget_max_int=budget_max_int,
                sort=sort,
            )
        agent_results = serialize_agent_results(
            source,
            workspace_id=workspace_id,
            user=request.user,
            exclude_rows=results,
        )
        from apps.events.services.discovery_jobs import hide_rows_matching_directory_urls

        results, agent_results = hide_rows_matching_directory_urls(results, agent_results)
        from django.conf import settings as django_settings

        wait_seconds = int(getattr(django_settings, "EXTERNAL_AGENT_RESULT_WAIT_SECONDS", 600) or 600)
        remaining = 0
        if source.agent_requested_at:
            elapsed = (timezone.now() - source.agent_requested_at).total_seconds()
            remaining = max(0, int(wait_seconds - elapsed))
        return Response(
            {
                "ok": True,
                "id": str(job.id),
                "status": job.status,
                "prompt": job.prompt,
                "result_count": len(results),
                "raw_result_count": len(job.result_ids or []),
                "error": job.error,
                "cache_hit": job.cache_hit,
                "results": results,
                "agent_expected": job.agent_expected,
                "agent_status": source.agent_status or "",
                "agent_results": agent_results,
                "agent_result_count": len(agent_results),
                "agent_wait_seconds_remaining": remaining,
                "agent_finished_at": (
                    source.agent_finished_at.isoformat() if source.agent_finished_at else None
                ),
            }
        )


class DiscoveredEventSaveView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk):
        denied = _require_event_permission(request, workspace_id, 'read')
        if denied:
            return denied
        row = get_object_or_404(
            DiscoveredEvent,
            id=pk,
            workspace_id=workspace_id,
        )
        SavedDiscoveredEvent.objects.get_or_create(
            workspace_id=workspace_id,
            user=request.user,
            discovered_event=row,
        )
        return Response({"saved": True})

    def delete(self, request, workspace_id, pk):
        denied = _require_event_permission(request, workspace_id, 'read')
        if denied:
            return denied
        row = get_object_or_404(
            DiscoveredEvent,
            id=pk,
            workspace_id=workspace_id,
        )
        SavedDiscoveredEvent.objects.filter(
            user=request.user,
            discovered_event=row,
        ).delete()
        return Response({"saved": False})


class DiscoveredEventReviewView(APIView):
    """Confirm (promote validation) or dismiss (hide) an AI-discovered event."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk):
        denied = _require_event_permission(request, workspace_id, "read")
        if denied:
            return denied
        row = get_object_or_404(
            DiscoveredEvent,
            id=pk,
            workspace_id=workspace_id,
        )
        action = str(request.data.get("action") or "").strip().lower()
        if action not in ("confirm", "dismiss", "submit_to_directory"):
            return Response(
                {"error": "action must be 'confirm', 'dismiss', or 'submit_to_directory'"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            if action == "confirm":
                row = event_discovery.confirm_discovered_event(row, request.user)
            elif action == "dismiss":
                row = event_discovery.dismiss_discovered_event(row, request.user)
            else:
                from apps.events.services.discovered_to_directory import (
                    submit_discovered_to_directory,
                )

                entry, created = submit_discovered_to_directory(
                    row, actor=request.user
                )
                payload = row.payload or {}
                return Response(
                    {
                        "ok": True,
                        "action": action,
                        "id": str(row.id),
                        "status": row.status,
                        "created": created,
                        "directory_entry_id": str(entry.id),
                        "directory_status": entry.status,
                        "validation_status": (payload.get("validation") or {}).get(
                            "status"
                        )
                        or "",
                        "payload": _public_discovered_payload(payload),
                    }
                )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        payload = row.payload or {}
        return Response(
            {
                "ok": True,
                "action": action,
                "id": str(row.id),
                "status": row.status,
                "validation_status": (payload.get("validation") or {}).get("status")
                or "",
                "payload": _public_discovered_payload(payload),
            }
        )


class DiscoveredEventSubmitDirectoryBatchView(APIView):
    """Push multiple AI Discover rows into portal Unpublished (draft) directory."""

    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        denied = _require_event_permission(request, workspace_id, "create")
        if denied:
            return denied
        raw_ids = request.data.get("ids") or request.data.get("discovered_ids") or []
        if not isinstance(raw_ids, list) or not raw_ids:
            return Response(
                {"error": "ids must be a non-empty list of discovered event UUIDs"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(raw_ids) > 100:
            return Response(
                {"error": "Submit at most 100 events at a time"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        from apps.events.tasks import submit_discovered_directory_batch

        queued = submit_discovered_directory_batch.delay(
            str(workspace_id),
            [str(item) for item in raw_ids],
            str(request.user.id),
        )
        if getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False):
            return Response({"ok": True, **(queued.result or {})})
        return Response(
            {
                "ok": True,
                "queued": True,
                "task_id": str(queued.id),
                "created": 0,
                "updated": 0,
                "skipped": 0,
                "errors": 0,
            },
            status=status.HTTP_202_ACCEPTED,
        )


class DiscoveredEventPrefillView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, pk):
        denied = _require_event_permission(request, workspace_id, 'read')
        if denied:
            return denied
        row = get_object_or_404(
            DiscoveredEvent,
            id=pk,
            workspace_id=workspace_id,
        )
        prefill = map_discovered_row_to_event_data(row, request.user.email)
        p = row.payload or {}
        return Response(
            {
                "prefill": prefill,
                "discovered": {
                    "id": str(row.id),
                    "event_name": row.event_name or p.get("event_name"),
                    "payload": _public_discovered_payload(p),
                    "status": row.status,
                    "validation_status": (p.get("validation") or {}).get("status") or "",
                },
            }
        )


class CreateEventFromDiscoveredView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, discovered_id):
        denied = _require_event_permission(request, workspace_id, 'create')
        if denied:
            return denied

        workspace = get_object_or_404(Workspace, id=workspace_id)

        with transaction.atomic():
            row = get_object_or_404(
                DiscoveredEvent.objects.select_for_update(),
                id=discovered_id,
                workspace_id=workspace_id,
            )
            if row.status == DiscoveredEventStatus.CONVERTED and row.converted_event_id:
                return Response(
                    {
                        "event": EventSerializer(row.converted_event).data,
                        "event_id": str(row.converted_event_id),
                        "already_converted": True,
                    },
                    status=status.HTTP_200_OK,
                )

            base = map_discovered_row_to_event_data(row, request.user.email)
            base["custom_fields_data"] = {
                **(base.get("custom_fields_data") or {}),
                **(request.data.get("custom_fields_data") or {}),
            }
            base["custom_fields_data"]["discovered_event_id"] = str(row.id)

            serializer = EventSerializer(data=base)
            serializer.is_valid(raise_exception=True)
            event = serializer.save(workspace=workspace, owner=request.user)

            template_id = request.data.get("landing_page_template")
            if template_id in ("", None):
                template_id = None
            apply_landing_template_to_event(
                event,
                template_id=template_id,
                name=f"{(event.name or 'Event').strip()} landing"[:255],
                created_by=request.user if request.user.is_authenticated else None,
            )

            if event.calendar_sync_enabled:
                try:
                    CalendarService.sync_event_to_google_calendar(
                        event, request.user, workspace
                    )
                except Exception:
                    pass

            row.mark_converted(event, request.user)

        return Response(
            {
                "event": EventSerializer(event).data,
                "event_id": str(event.id),
                "already_converted": False,
            },
            status=status.HTTP_201_CREATED,
        )
