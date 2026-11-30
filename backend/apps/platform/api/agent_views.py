"""Machine ingest/lookup and the platform admin screens for the research agent."""

import hashlib
import logging
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import timedelta

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import IntegrityError, close_old_connections, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.discovery_job import DiscoveryJob
from apps.events.services.discovery_validate import discovery_url_is_public, fetch_discovery_page
from apps.platform.authentication import (
    ServiceScopePermission,
    ServiceTokenAuthentication,
    client_ip,
)
from apps.platform.models.agent import AgentIngestAudit, PlatformAgentWebhook, ServiceToken
from apps.platform.models.platform_admin import PlatformAdminRole
from apps.platform.services.agent_ingest import (
    MAX_EVENTS,
    ingest_event,
    lookup_matches,
    serializer_errors,
    untrusted_text,
)
from apps.platform.services.agent_notify import bump_counter, metrics_snapshot
from apps.platform.services.agent_webhook import (
    DEFAULT_EVENTS,
    resolve_target_url,
    store_signing_secret,
    webhook_is_enabled,
)
from apps.platform.services.service_tokens import (
    ALLOWED_SCOPES,
    create_service_token,
    parse_expires_at,
    token_public_dict,
)
from common.platform_mixins import PlatformAdminMixin

logger = logging.getLogger(__name__)


def _rate_limited(token: ServiceToken, *, extra_events: int = 1, exclude_id=None, kind="ingest") -> bool:
    """Count this hour's ingest or lookup rows. Lookups do not use the ingest quota."""
    start = timezone.now().replace(minute=0, second=0, microsecond=0)
    rows = AgentIngestAudit.objects.filter(token=token, created_at__gte=start, kind=kind)
    if exclude_id:
        rows = rows.exclude(id=exclude_id)
    if kind == "lookup":
        limit = int(getattr(settings, "EXTERNAL_AGENT_TOKEN_HOURLY_LOOKUP_LIMIT", 600) or 600)
        return rows.count() >= limit
    limit = int(getattr(settings, "EXTERNAL_AGENT_TOKEN_HOURLY_LIMIT", 60) or 60)
    event_limit = int(getattr(settings, "EXTERNAL_AGENT_TOKEN_HOURLY_EVENT_LIMIT", 500) or 500)
    calls = rows.count()
    events = 0
    for created, duplicate, rejected in rows.values_list("created_count", "duplicate_count", "rejected_count"):
        events += (created or 0) + (duplicate or 0) + (rejected or 0)
    return calls >= limit or events + extra_events > event_limit


def _event_field_errors(raw: dict) -> list[str]:
    errors = []
    if raw.get("sources") is not None and not isinstance(raw.get("sources"), list):
        errors.append("sources must be a list.")
    if raw.get("evidence") is not None and not isinstance(raw.get("evidence"), list):
        errors.append("evidence must be a list.")
    confidence = raw.get("confidence")
    if confidence is not None and confidence != "":
        try:
            value = float(confidence)
        except (TypeError, ValueError):
            errors.append("confidence must be a number from 0 to 1.")
        else:
            if value < 0 or value > 1:
                errors.append("confidence must be a number from 0 to 1.")
    return errors


def _finish_ingest(audit, payload, http_status, *, created=0, duplicate=0, rejected=0, row_status=None):
    if audit is not None:
        if row_status:
            audit.status = row_status
        elif 200 <= http_status < 300:
            audit.status = AgentIngestAudit.STATUS_DONE
        elif http_status >= 500:
            audit.status = "failed"
        else:
            audit.status = "closed"
        audit.http_status = http_status
        audit.response = payload
        audit.created_count = created
        audit.duplicate_count = duplicate
        audit.rejected_count = rejected
        audit.save(
            update_fields=[
                "status",
                "http_status",
                "response",
                "created_count",
                "duplicate_count",
                "rejected_count",
            ]
        )
    return Response(payload, status=http_status)


def _record_extra(token, *, http_status, payload, request_hash="", client_ip_value=""):
    AgentIngestAudit.objects.create(
        token=token,
        kind="ingest",
        idempotency_key="",
        request_hash=request_hash,
        status="closed",
        http_status=http_status,
        client_ip=client_ip_value,
        response=payload,
    )


def _claim_ingest(token, key, request_hash, client_ip_value):
    if not key:
        return (
            AgentIngestAudit.objects.create(
                token=token,
                kind="ingest",
                idempotency_key="",
                request_hash=request_hash,
                status=AgentIngestAudit.STATUS_PROCESSING,
                client_ip=client_ip_value,
            ),
            None,
        )
    previous = AgentIngestAudit.objects.filter(token=token, idempotency_key=key).first()
    if previous is None:
        try:
            return (
                AgentIngestAudit.objects.create(
                    token=token,
                    kind="ingest",
                    idempotency_key=key,
                    request_hash=request_hash,
                    status=AgentIngestAudit.STATUS_PROCESSING,
                    client_ip=client_ip_value,
                ),
                None,
            )
        except IntegrityError:
            previous = AgentIngestAudit.objects.filter(token=token, idempotency_key=key).first()
    if previous is None:
        return None, Response({"error": "This request is already being processed."}, status=409)
    with transaction.atomic():
        locked = AgentIngestAudit.objects.select_for_update().filter(pk=previous.pk).first()
        if locked is None:
            return None, Response({"error": "This request is already being processed."}, status=409)
        previous = locked
        age = timezone.now() - previous.created_at
        stale = previous.status == AgentIngestAudit.STATUS_PROCESSING and age > timedelta(minutes=10)
        if previous.status == AgentIngestAudit.STATUS_PROCESSING and not stale:
            body = {"error": "This request is already being processed."}
            _record_extra(
                token,
                http_status=409,
                payload=body,
                request_hash=request_hash,
                client_ip_value=client_ip_value,
            )
            return None, Response(body, status=409)
        if previous.status == AgentIngestAudit.STATUS_DONE and 200 <= (previous.http_status or 0) < 300:
            if previous.request_hash and previous.request_hash != request_hash:
                body = {"error": "Idempotency-Key was already used with a different body."}
                _record_extra(
                    token,
                    http_status=422,
                    payload=body,
                    request_hash=request_hash,
                    client_ip_value=client_ip_value,
                )
                return None, Response(body, status=422)
            return None, Response(previous.response, status=previous.http_status or 200)
        previous.status = AgentIngestAudit.STATUS_PROCESSING
        previous.request_hash = request_hash
        previous.http_status = 0
        previous.response = {}
        previous.client_ip = client_ip_value
        previous.created_at = timezone.now()
        previous.save(
            update_fields=["status", "request_hash", "http_status", "response", "client_ip", "created_at"]
        )
    return previous, None


def _fetch_page(url: str):
    try:
        return fetch_discovery_page(url)
    finally:
        close_old_connections()


class DirectoryIngestView(APIView):
    authentication_classes = [ServiceTokenAuthentication]
    permission_classes = [ServiceScopePermission]
    required_scope = "directory:ingest"

    def post(self, request):
        if not getattr(settings, "EXTERNAL_AGENT_INGEST_ENABLED", False):
            return Response(
                {"error": "Agent ingest is disabled."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        token = request.auth
        ip_value = client_ip(request)[:64]
        idempotency_key = (request.headers.get("Idempotency-Key") or "").strip()[:128]
        request_hash = hashlib.sha256(request.body or b"").hexdigest()
        max_bytes = int(getattr(settings, "EXTERNAL_AGENT_MAX_BODY_BYTES", 262144) or 262144)
        raw_length = request.META.get("CONTENT_LENGTH") or ""
        too_big = (str(raw_length).isdigit() and int(raw_length) > max_bytes) or len(request.body or b"") > max_bytes
        audit, early = _claim_ingest(token, idempotency_key, request_hash, ip_value)
        if early is not None:
            return early
        if too_big:
            return _finish_ingest(audit, {"error": "Payload is too large."}, 413)
        body = request.data if isinstance(request.data, dict) else {}
        events = body.get("events")
        final = body.get("final") is True
        workspace_hint = body.get("workspace_id")
        job_id = body.get("discovery_job_id") or None
        if not isinstance(events, list):
            return _finish_ingest(audit, {"error": "events is required."}, 400)
        if len(events) > MAX_EVENTS:
            return _finish_ingest(audit, {"error": f"At most {MAX_EVENTS} events per call."}, 400)
        if _rate_limited(token, extra_events=len(events), exclude_id=getattr(audit, "id", None)):
            return _finish_ingest(audit, {"error": "Token rate limit reached."}, 429)
        job = None
        if job_id:
            try:
                job = DiscoveryJob.objects.filter(id=job_id).first()
            except (ValueError, ValidationError):
                return _finish_ingest(audit, {"error": "discovery_job_id was not found."}, 400)
            if job is None:
                return _finish_ingest(audit, {"error": "discovery_job_id was not found."}, 400)
            if workspace_hint is not None and str(workspace_hint).strip() and str(job.workspace_id) != str(workspace_hint).strip():
                return _finish_ingest(
                    audit,
                    {"error": "discovery_job_id does not belong to this workspace."},
                    400,
                )
            from apps.events.services.discovery_jobs import agent_job_accepts_results

            waiting_error = agent_job_accepts_results(job)
            if waiting_error:
                return _finish_ingest(audit, {"error": waiting_error}, 400)
        if not events:
            if not (job is not None and final):
                return _finish_ingest(audit, {"error": "events is required."}, 400)
            from apps.events.services.discovery_jobs import attach_agent_results

            attached = attach_agent_results(job, [], final=True)
            return _finish_ingest(
                audit,
                {
                    "results": [],
                    "discovery_job": {
                        "id": str(job.id),
                        "agent_status": attached["agent_status"],
                        "linked_count": attached["linked_count"],
                    },
                },
                200,
            )
        agent_name = untrusted_text(body.get("agent") or "grok-bot", 64) or "grok-bot"
        prepared = []
        results = [None] * len(events)
        for index, raw in enumerate(events):
            if not isinstance(raw, dict):
                results[index] = {"status": "rejected", "id": None, "existing_id": None, "errors": ["Event must be an object."], "index": index}
                continue
            field_errors = serializer_errors(raw) or _event_field_errors(raw)
            if field_errors:
                results[index] = {"status": "rejected", "id": None, "existing_id": None, "errors": field_errors, "index": index}
                continue
            prepared.append((index, {**raw, "agent": raw.get("agent") or agent_name}))
        pages = {}
        try:
            if prepared:
                budget = float(getattr(settings, "EXTERNAL_AGENT_INGEST_TIME_BUDGET_SECONDS", 25) or 25)
                pool = ThreadPoolExecutor(max_workers=8)
                futures = {pool.submit(_fetch_page, item["event_url"]): index for index, item in prepared}
                done, not_done = wait(set(futures), timeout=budget)
                for future in done:
                    index = futures[future]
                    try:
                        pages[index] = future.result()
                    except OSError:
                        pages[index] = "fetch_failed"
                for future in not_done:
                    pages[futures[future]] = None
                    future.cancel()
                pool.shutdown(wait=False, cancel_futures=True)
            for index, item in prepared:
                page = pages.get(index)
                if page == "fetch_failed":
                    results[index] = {
                        "status": "rejected",
                        "id": None,
                        "existing_id": None,
                        "errors": ["page fetch failed"],
                        "index": index,
                    }
                    continue
                if page is None:
                    results[index] = {
                        "status": "rejected",
                        "id": None,
                        "existing_id": None,
                        "errors": ["timeout, retry later"],
                        "index": index,
                    }
                    continue
                outcome = ingest_event(item, discovery_job=job, page=page)
                outcome["index"] = index
                results[index] = outcome
            created = sum(1 for row in results if row and row["status"] == "created")
            duplicate = sum(1 for row in results if row and row["status"] == "duplicate")
            rejected = sum(1 for row in results if row and row["status"] == "rejected")
            if created:
                bump_counter("events_ingested", created)
            payload = {"results": results}
            if job is not None:
                from django.db.models import Q

                from apps.events.services.discovery_jobs import attach_agent_results
                from apps.platform.models.event_directory import (
                    DirectoryEntrySource,
                    DirectoryReviewStatus,
                    EventDirectoryEntry,
                    EventDirectoryStatus,
                )

                linked = []
                duplicate_ids = []
                for row in results:
                    if not row:
                        continue
                    if row.get("status") == "created" and row.get("id"):
                        linked.append(str(row["id"]))
                    elif row.get("status") == "duplicate" and row.get("existing_id"):
                        duplicate_ids.append(row["existing_id"])
                if duplicate_ids:
                    linkable = Q(
                        status=EventDirectoryStatus.PUBLISHED,
                        review_status=DirectoryReviewStatus.APPROVED,
                    ) | Q(
                        status=EventDirectoryStatus.DRAFT,
                        review_status=DirectoryReviewStatus.PENDING,
                        source__in=(
                            DirectoryEntrySource.EXTERNAL_AGENT,
                            DirectoryEntrySource.AI_DISCOVERY,
                        ),
                    )
                    allowed = {
                        str(item)
                        for item in EventDirectoryEntry.objects.filter(id__in=duplicate_ids)
                        .filter(linkable)
                        .values_list("id", flat=True)
                    }
                    for row in results:
                        if row and row.get("status") == "duplicate" and str(row.get("existing_id")) in allowed:
                            linked.append(str(row["existing_id"]))
                attached = attach_agent_results(job, linked, final=final)
                payload["discovery_job"] = {
                    "id": str(job.id),
                    "agent_status": attached["agent_status"],
                    "linked_count": attached["linked_count"],
                }
        except Exception:
            logger.exception("Agent ingest failed")
            return _finish_ingest(audit, {"error": "Ingest failed."}, 500)
        return _finish_ingest(
            audit,
            payload,
            200,
            created=created,
            duplicate=duplicate,
            rejected=rejected,
        )


class DirectoryLookupView(APIView):
    authentication_classes = [ServiceTokenAuthentication]
    permission_classes = [ServiceScopePermission]
    required_scope = "directory:read"

    def get(self, request):
        if not getattr(settings, "EXTERNAL_AGENT_INGEST_ENABLED", False):
            return Response(
                {"error": "Agent ingest is disabled."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        audit = AgentIngestAudit.objects.create(
            token=request.auth,
            kind="lookup",
            status=AgentIngestAudit.STATUS_PROCESSING,
            client_ip=client_ip(request)[:64],
        )
        if _rate_limited(request.auth, exclude_id=audit.id, kind="lookup"):
            return _finish_ingest(audit, {"error": "Token rate limit reached."}, 429)
        year_raw = (request.query_params.get("year") or "").strip()
        year = int(year_raw) if year_raw.isdigit() else None
        matches = lookup_matches(
            url=(request.query_params.get("url") or "")[:1000],
            name=untrusted_text(request.query_params.get("name"), 200),
            year=year,
        )
        return _finish_ingest(audit, {"matches": matches}, 200)


class ServiceTokenListCreateView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.EDITOR

    def initial(self, request, *args, **kwargs):
        if request.method == "POST":
            self.platform_minimum_role = PlatformAdminRole.ADMIN
        super().initial(request, *args, **kwargs)

    def get(self, request):
        rows = [token_public_dict(token) for token in ServiceToken.objects.all()[:200]]
        return Response({"results": rows, "scopes": list(ALLOWED_SCOPES)})

    def post(self, request):
        try:
            record, raw = create_service_token(
                name=request.data.get("name") or "",
                scopes=request.data.get("scopes") or [],
                allowed_ips=request.data.get("allowed_ips") or [],
                expires_at=parse_expires_at(request.data.get("expires_at")),
                created_by=request.user,
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        from apps.platform.models.agent import AgentAdminAudit

        AgentAdminAudit.objects.create(
            actor=request.user,
            action="token.create",
            target_id=str(record.id),
            detail={"name": record.name, "scopes": record.scopes},
        )
        return Response(token_public_dict(record, raw=raw), status=status.HTTP_201_CREATED)


class ServiceTokenRevokeView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.ADMIN

    def post(self, request, token_id):
        token = get_object_or_404(ServiceToken, id=token_id)
        token.revoked = True
        token.save(update_fields=["revoked"])
        from apps.platform.models.agent import AgentAdminAudit

        AgentAdminAudit.objects.create(
            actor=request.user,
            action="token.revoke",
            target_id=str(token.id),
            detail={"name": token.name},
        )
        return Response(token_public_dict(token))


class AgentWebhookConfigView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.EDITOR

    def initial(self, request, *args, **kwargs):
        if request.method in ("PUT", "PATCH"):
            self.platform_minimum_role = PlatformAdminRole.ADMIN
        super().initial(request, *args, **kwargs)

    def get(self, request):
        row = PlatformAgentWebhook.objects.order_by("-updated_at").first()
        env_secret = bool((getattr(settings, "EXTERNAL_AGENT_WEBHOOK_SECRET", "") or "").strip())
        env_url = bool((getattr(settings, "EXTERNAL_AGENT_WEBHOOK_URL", "") or "").strip())
        return Response(
            {
                "enabled": bool(row.enabled) if row else False,
                "target_url": "" if env_url else (row.target_url if row else ""),
                "target_url_from_env": env_url,
                "effective_target_url": resolve_target_url(),
                "event_types": (row.event_types if row and row.event_types else list(DEFAULT_EVENTS)),
                "secret_configured": bool(env_secret or (row and row.signing_secret_encrypted)),
                "secret_source": "env" if env_secret else ("database" if row and row.signing_secret_encrypted else "missing"),
                "master_switch_enabled": bool(getattr(settings, "EXTERNAL_AGENT_WEBHOOK_ENABLED", False)),
                "delivery_enabled": webhook_is_enabled(),
                "ingest_enabled": bool(getattr(settings, "EXTERNAL_AGENT_INGEST_ENABLED", False)),
            }
        )

    def put(self, request):
        row = PlatformAgentWebhook.objects.order_by("-updated_at").first()
        if row is None:
            row = PlatformAgentWebhook.objects.create(updated_by=request.user)
        if "target_url" in request.data:
            target = str(request.data.get("target_url") or "")[:2048]
            if target and (not target.lower().startswith("https://") or not discovery_url_is_public(target)):
                return Response(
                    {"error": "Webhook URL must be a public https address."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            row.target_url = target
        if "enabled" in request.data:
            row.enabled = request.data.get("enabled") in (True, "true", "1", "yes")
        if "event_types" in request.data:
            types = request.data.get("event_types") or []
            if isinstance(types, str):
                types = [part.strip() for part in types.split(",") if part.strip()]
            row.event_types = [code for code in types if code in DEFAULT_EVENTS] or list(DEFAULT_EVENTS)
        secret = (request.data.get("signing_secret") or "").strip()
        if secret:
            row.signing_secret_encrypted = store_signing_secret(secret)
        row.updated_by = request.user
        row.save()
        from apps.platform.models.agent import AgentAdminAudit

        AgentAdminAudit.objects.create(
            actor=request.user,
            action="webhook.update",
            target_id=str(row.id),
            detail={"secret_set": bool(secret), "enabled": row.enabled},
        )
        return self.get(request)


class AgentMetricsView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request):
        return Response(metrics_snapshot())


class AgentAuditListView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request):
        from apps.platform.models.agent import AgentAdminAudit

        rows = [
            {
                "id": str(row.id),
                "action": row.action,
                "target_id": row.target_id,
                "detail": row.detail,
                "created_at": row.created_at.isoformat() if row.created_at else None,
            }
            for row in AgentAdminAudit.objects.all()[:50]
        ]
        return Response({"results": rows})


class AgentDeliveryListView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request):
        from apps.platform.models.agent import PlatformAgentWebhookDelivery

        rows = [
            {
                "id": str(row.id),
                "event_id": str(row.event_id),
                "event_type": row.event_type,
                "status": row.status,
                "response_status_code": row.response_status_code,
                "attempt_count": row.attempt_count,
                "created_at": row.created_at.isoformat() if row.created_at else None,
            }
            for row in PlatformAgentWebhookDelivery.objects.all()[:50]
        ]
        return Response({"results": rows})


class AgentIngestAuditListView(PlatformAdminMixin, APIView):
    platform_minimum_role = PlatformAdminRole.VIEWER

    def get(self, request):
        rows = [
            {
                "id": str(row.id),
                "kind": row.kind,
                "status": row.status,
                "http_status": row.http_status,
                "created_count": row.created_count,
                "client_ip": row.client_ip,
                "created_at": row.created_at.isoformat() if row.created_at else None,
            }
            for row in AgentIngestAudit.objects.all()[:50]
        ]
        return Response({"results": rows})
