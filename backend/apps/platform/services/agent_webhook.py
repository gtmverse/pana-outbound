"""Platform webhook for the research agent.

Signing secret comes from the environment or an encrypted admin setting.
It is never written to logs.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import uuid
import re
from datetime import datetime, timedelta, timezone as dt_timezone

import requests
from django.conf import settings
from django.utils import timezone

from apps.events.services.discover_intent import keyword_intent
from apps.integrations.credentials import CredentialDecryptError, CredentialVault

logger = logging.getLogger(__name__)

EVENT_THIN_RESULTS = "discovery.thin_results"
EVENT_NEXT_EDITION = "directory.next_edition_needed"
DEFAULT_EVENTS = (EVENT_THIN_RESULTS, EVENT_NEXT_EDITION)
DEBOUNCE_SECONDS = 86400


def pana_signature(secret: str, timestamp: str, body: bytes) -> str:
    message = timestamp.encode("utf-8") + b"." + body
    digest = hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def _redact(text: str, secret: str) -> str:
    cleaned = (text or "")[:500]
    if secret:
        cleaned = cleaned.replace(secret, "[redacted]")
    return cleaned


def webhook_config():
    from apps.platform.models.agent import PlatformAgentWebhook

    return PlatformAgentWebhook.objects.order_by("-updated_at").first()


def configured_event_types() -> set[str]:
    raw = (getattr(settings, "EXTERNAL_AGENT_WEBHOOK_EVENTS", "") or "").strip()
    if raw:
        return {part.strip() for part in raw.split(",") if part.strip()}
    row = webhook_config()
    stored = list(row.event_types or []) if row else []
    return set(stored or DEFAULT_EVENTS)


def thin_results_enabled() -> bool:
    return webhook_is_enabled() and EVENT_THIN_RESULTS in configured_event_types()


def webhook_is_enabled() -> bool:
    if not getattr(settings, "EXTERNAL_AGENT_WEBHOOK_ENABLED", False):
        return False
    if (getattr(settings, "EXTERNAL_AGENT_WEBHOOK_URL", "") or "").strip():
        return True
    row = webhook_config()
    return bool(row and row.enabled and (row.target_url or "").strip())


def resolve_target_url() -> str:
    env_url = (getattr(settings, "EXTERNAL_AGENT_WEBHOOK_URL", "") or "").strip()
    if env_url:
        return env_url
    row = webhook_config()
    if row and row.enabled:
        return (row.target_url or "").strip()
    return ""


def resolve_signing_secret() -> str:
    env_secret = (getattr(settings, "EXTERNAL_AGENT_WEBHOOK_SECRET", "") or "").strip()
    if env_secret:
        return env_secret
    row = webhook_config()
    if row is None or not row.signing_secret_encrypted:
        return ""
    try:
        blob = CredentialVault.decrypt_json(row.signing_secret_encrypted)
    except CredentialDecryptError:
        logger.error("Agent webhook secret could not be decrypted.")
        return ""
    return str(blob.get("signing_secret") or "")


def store_signing_secret(secret: str) -> str:
    return CredentialVault.encrypt_json({"signing_secret": secret})


def callback_url() -> str:
    base = (getattr(settings, "API_BASE_URL", "") or "").rstrip("/")
    return f"{base}/api/v1/platform/event-directory/ingest/"


def _intent_payload(prompt: str) -> dict:
    intent = keyword_intent(prompt or "")
    return {
        "topics": list(intent.topics),
        "industries": list(intent.topics),
        "region": intent.regions[0] if intent.regions else "",
        "regions": list(intent.regions),
        "country": intent.countries[0] if intent.countries else "",
        "countries": list(intent.countries),
        "city": intent.cities[0] if intent.cities else "",
        "cities": list(intent.cities),
        "date_window": {
            "from": intent.date_from.isoformat() if intent.date_from else "",
            "to": intent.date_to.isoformat() if intent.date_to else "",
        },
        "format": intent.event_format or "",
        "audience": intent.audience or "",
        "price": intent.price or "",
    }


def _scrub_prompt(prompt: str) -> str:
    text = re.sub(r"[\w.+-]+@[\w.-]+\.\w+", "[email]", prompt or "")
    text = re.sub(r"\+?\d[\d\s().-]{8,}\d", "[phone]", text)
    return text[:2000]


def _debounce_key(event_type: str, material: str) -> str:
    digest = hashlib.sha256(material.encode("utf-8")).hexdigest()
    return f"agent-webhook:{event_type}:{digest}"


def _claim_debounce(key: str) -> bool:
    """One send per key per day. The row is the lock, so DummyCache cannot double-send."""
    from django.db import IntegrityError

    from apps.platform.models.agent import AgentWebhookDebounce

    cutoff = timezone.now() - timedelta(seconds=DEBOUNCE_SECONDS)
    AgentWebhookDebounce.objects.filter(key=key[:80], created_at__lt=cutoff).delete()
    try:
        AgentWebhookDebounce.objects.create(key=key[:80])
        return True
    except IntegrityError:
        return False


def build_envelope(*, event_type: str, data: dict, event_id: str | None = None) -> dict:
    now = datetime.now(dt_timezone.utc).isoformat()
    return {
        "id": event_id or str(uuid.uuid4()),
        "type": event_type,
        "created_at": now,
        "data": data,
    }


def _intent_from_object(intent) -> dict:
    return {
        "topics": list(intent.topics),
        "industries": list(intent.topics),
        "region": intent.regions[0] if intent.regions else "",
        "regions": list(intent.regions),
        "country": intent.countries[0] if intent.countries else "",
        "countries": list(intent.countries),
        "city": intent.cities[0] if intent.cities else "",
        "cities": list(intent.cities),
        "date_window": {
            "from": intent.date_from.isoformat() if intent.date_from else "",
            "to": intent.date_to.isoformat() if intent.date_to else "",
        },
        "format": intent.event_format or "",
        "audience": intent.audience or "",
        "price": intent.price or "",
    }


def emit_thin_results(*, workspace_id, prompt: str, known_urls: list[str], discovery_job_id=None, intent=None, strong_count: int = 0) -> bool:
    """Queue discovery.thin_results once per normalised intent per 24 hours."""
    if not webhook_is_enabled() or EVENT_THIN_RESULTS not in configured_event_types():
        return False
    parsed = intent or keyword_intent(prompt or "")
    cleaned = _scrub_prompt(prompt or "")
    material = cleaned.lower() + json.dumps(parsed.cache_payload(), sort_keys=True, default=str)
    if getattr(settings, "EXTERNAL_AGENT_DEBOUNCE_PER_WORKSPACE", True) and workspace_id:
        material = f"{workspace_id}|{material}"
    if not _claim_debounce(_debounce_key(EVENT_THIN_RESULTS, material)):
        return False
    event_id = str(uuid.uuid4())
    now = datetime.now(dt_timezone.utc)
    wait_seconds = int(getattr(settings, "EXTERNAL_AGENT_RESULT_WAIT_SECONDS", 600) or 600)
    late_hours = int(getattr(settings, "EXTERNAL_AGENT_LATE_RESULTS_HOURS", 24) or 24)
    data = {
        "event_id": event_id,
        "timestamp": now.isoformat(),
        "workspace_id": str(workspace_id),
        "prompt": cleaned[:2000],
        "parsed_intent": _intent_from_object(parsed),
        "known_event_urls": [url for url in known_urls if url][:200],
        "strong_count": max(0, int(strong_count or 0)),
        "discovery_job_id": str(discovery_job_id) if discovery_job_id else None,
        "callback_url": callback_url(),
        "result_wait_seconds": wait_seconds,
        "respond_by": (now + timedelta(seconds=wait_seconds)).isoformat(),
        "accepts_results_until": (now + timedelta(hours=late_hours)).isoformat(),
    }
    from apps.platform.tasks import deliver_platform_agent_webhook

    deliver_platform_agent_webhook.delay(EVENT_THIN_RESULTS, build_envelope(event_type=EVENT_THIN_RESULTS, data=data, event_id=event_id))
    return True


def emit_next_edition(*, entry) -> bool:
    if not webhook_is_enabled() or EVENT_NEXT_EDITION not in configured_event_types():
        return False
    if not _claim_debounce(_debounce_key(EVENT_NEXT_EDITION, str(entry.id))):
        return False
    prompt = f"Find the next edition of {entry.name}"
    event_id = str(uuid.uuid4())
    data = {
        "event_id": event_id,
        "timestamp": datetime.now(dt_timezone.utc).isoformat(),
        "workspace_id": "",
        "prompt": prompt[:2000],
        "parsed_intent": {
            "topics": [entry.industry] if entry.industry else [],
            "industries": [entry.industry] if entry.industry else [],
            "region": entry.normalized_region or "",
            "regions": [entry.normalized_region] if entry.normalized_region else [],
            "country": entry.normalized_country or "",
            "countries": [entry.normalized_country] if entry.normalized_country else [],
            "city": entry.normalized_city or "",
            "cities": [entry.normalized_city] if entry.normalized_city else [],
            "date_window": {"from": "", "to": ""},
            "format": entry.format or "",
            "audience": entry.audience_segment or "",
            "price": entry.price_bracket or "",
        },
        "known_event_urls": [entry.event_url] if entry.event_url else [],
        "discovery_job_id": None,
        "directory_entry_id": str(entry.id),
        "callback_url": callback_url(),
    }
    from apps.platform.tasks import deliver_platform_agent_webhook

    deliver_platform_agent_webhook.delay(EVENT_NEXT_EDITION, build_envelope(event_type=EVENT_NEXT_EDITION, data=data, event_id=event_id))
    return True


def deliver_once(event_type: str, envelope: dict, attempt: int = 1):
    from apps.events.services.discovery_validate import discovery_url_is_public
    from apps.platform.models.agent import PlatformAgentWebhookDelivery
    from apps.platform.services.agent_notify import bump_counter
    from apps.platform.tasks import WebhookGiveUp

    target = resolve_target_url()
    secret = resolve_signing_secret()
    event_id = envelope.get("id") or uuid.uuid4()
    delivery = PlatformAgentWebhookDelivery.objects.filter(event_id=event_id).first()
    if delivery is None:
        delivery = PlatformAgentWebhookDelivery.objects.create(
            event_id=event_id,
            event_type=event_type,
            payload=envelope,
            attempt_count=attempt,
        )
    else:
        delivery.attempt_count = attempt
        delivery.payload = envelope
        delivery.save(update_fields=["attempt_count", "payload"])
    if not target or not secret:
        delivery.status = PlatformAgentWebhookDelivery.STATUS_FAILED
        delivery.error_message = "Webhook URL or signing secret is not configured."
        delivery.delivered_at = timezone.now()
        delivery.save(update_fields=["status", "error_message", "delivered_at"])
        raise RuntimeError(delivery.error_message)
    if not str(target).lower().startswith("https://") or not discovery_url_is_public(target):
        delivery.status = PlatformAgentWebhookDelivery.STATUS_FAILED
        delivery.error_message = "Webhook URL is not a public https address."
        delivery.delivered_at = timezone.now()
        delivery.save(update_fields=["status", "error_message", "delivered_at"])
        bump_counter("webhooks_failed")
        raise WebhookGiveUp(delivery.error_message)

    body = json.dumps(envelope, separators=(",", ":"), default=str).encode("utf-8")
    timestamp = str(int(timezone.now().timestamp()))
    headers = {
        "Content-Type": "application/json",
        "User-Agent": "Pana-Webhooks/1.0",
        "X-Pana-Timestamp": timestamp,
        "X-Pana-Signature": pana_signature(secret, timestamp, body),
    }
    try:
        response = requests.post(target, data=body, headers=headers, timeout=10, allow_redirects=False)
    except requests.RequestException as exc:
        delivery.status = PlatformAgentWebhookDelivery.STATUS_FAILED
        delivery.error_message = _redact(str(exc), secret)
        delivery.delivered_at = timezone.now()
        delivery.save(update_fields=["status", "error_message", "delivered_at"])
        logger.warning("Agent webhook delivery failed event=%s", event_type)
        raise RuntimeError(delivery.error_message) from exc

    delivery.response_status_code = response.status_code
    delivery.delivered_at = timezone.now()
    if 200 <= response.status_code < 300:
        delivery.status = PlatformAgentWebhookDelivery.STATUS_SUCCESS
        delivery.save(update_fields=["response_status_code", "status", "delivered_at", "attempt_count"])
        bump_counter("webhooks_sent")
        return delivery
    delivery.status = PlatformAgentWebhookDelivery.STATUS_FAILED
    delivery.error_message = _redact(response.text or "", secret)
    delivery.save(update_fields=["response_status_code", "status", "error_message", "delivered_at", "attempt_count"])
    if 400 <= response.status_code < 500 and response.status_code not in (408, 429):
        bump_counter("webhooks_failed")
        raise WebhookGiveUp(f"HTTP {response.status_code}")
    raise RuntimeError(f"HTTP {response.status_code}")
