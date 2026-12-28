"""The workspace's do-not-contact list, and what it does to prospects.

People land on it two ways:
  - You upload a list (a CSV export, or pasted emails / domains): customers,
    competitors, partners. Kept as EmailExclusion rows.
  - They unsubscribe (link in the email, or asking in a reply). Kept as
    EmailUnsubscribe rows by the email app.

Either way they are never emailed again: Scout skips them before paying to
unlock, enrollment refuses them, and the sender checks again before each
email. Prospects already in a segment are stopped the moment the list changes.
"""

from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field

from django.db import transaction
from django.utils import timezone

from apps.email_campaigns.models import (
    EmailExclusion,
    EmailUnsubscribe,
    EnrollmentStatus,
    ExclusionKind,
    ExclusionSource,
    SequenceEnrollment,
)
from apps.email_campaigns.services.unsubscribe import domain_suffixes, email_domain
from apps.outbound.models import CampaignLead

Stage = CampaignLead.Stage

MAX_ENTRIES = 50_000
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
EXCLUDED_NOTE = "On your do-not-contact list."
UNSUBSCRIBED_NOTE = "Unsubscribed."

# Stages where the prospect has not been emailed yet, or is still being emailed.
OPEN_STAGES = (Stage.SOURCED, Stage.LOCKED, Stage.ENRICHED, Stage.VERIFIED, Stage.DRAFTED, Stage.ENROLLED)
# An unsubscribe also overrides these: they are over, but "unsubscribed" is
# what the report should show. Interested / meeting / bounced are kept.
UNSUBSCRIBE_OVERRIDES = (*OPEN_STAGES, Stage.REPLIED, Stage.NOT_INTERESTED, Stage.FINISHED)

_EMAIL_RE = re.compile(r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+")
_DOMAIN_RE = re.compile(r"^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")

# Excluding one of these would block everybody who uses it.
PERSONAL_DOMAINS = frozenset({
    "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "yahoo.co.in", "ymail.com",
    "hotmail.com", "hotmail.co.uk", "outlook.com", "live.com", "msn.com", "icloud.com",
    "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.de",
    "mail.com", "zoho.com", "yandex.com", "yandex.ru", "qq.com", "163.com", "rediffmail.com",
})


@dataclass
class ParsedList:
    emails: list[str] = field(default_factory=list)
    domains: list[str] = field(default_factory=list)
    unreadable: int = 0  # rows with text but nothing we could use
    personal_domains: list[str] = field(default_factory=list)
    truncated: bool = False

    @property
    def total(self) -> int:
        return len(self.emails) + len(self.domains)


def normalize_domain(raw: str) -> str:
    """'https://www.Acme.com/about' -> 'acme.com'. '' when it isn't a domain."""
    value = (raw or "").strip().lower().strip("<>\"'")
    if not value or "@" in value or " " in value:
        return ""
    value = re.sub(r"^[a-z][a-z0-9+.-]*://", "", value)
    value = value.split("/", 1)[0].split("?", 1)[0].split("#", 1)[0].split(":", 1)[0]
    value = value.strip(".")
    if value.startswith("www."):
        value = value[4:]
    return value if _DOMAIN_RE.match(value) else ""


def _rows(text: str) -> list[list[str]]:
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    rows = []
    for row in csv.reader(io.StringIO(text), dialect):
        cells = []
        for cell in row:
            # Pasted lists are often space separated inside one cell.
            cells.extend(part for part in cell.split() if part)
        rows.append(cells)
    return rows


def parse_list(text: str) -> ParsedList:
    """Read emails and domains out of a CSV export or a pasted list.

    A row that has an email excludes that person only (its website column
    is ignored, so a list of people never blocks their whole companies).
    A row without an email excludes the domains in it: a company list.
    """
    out = ParsedList()
    emails: dict[str, None] = {}
    domains: dict[str, None] = {}
    personal: dict[str, None] = {}
    for index, cells in enumerate(_rows(text or "")):
        if not cells:
            continue
        found = [m for cell in cells for m in _EMAIL_RE.findall(cell.lower())]
        if found:
            for email in found:
                emails[email.strip(".")] = None
        else:
            row_domains = [d for d in (normalize_domain(c) for c in cells) if d]
            for domain in row_domains:
                if domain in PERSONAL_DOMAINS:
                    personal[domain] = None
                else:
                    domains[domain] = None
            if not row_domains and index > 0:
                out.unreadable += 1  # the first row is usually the header
        if len(emails) + len(domains) >= MAX_ENTRIES:
            out.truncated = True
            break
    out.emails = list(emails)
    out.domains = list(domains)
    out.personal_domains = list(personal)
    return out


def decode_upload(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-16", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    return ""


# ----------------------------------------------------------------- matching


def _matching_lead_ids(workspace_id, emails: set[str], domains: set[str]) -> list:
    """Leads in this workspace whose email (or its company domain) is listed."""
    from apps.leads.models import Lead

    if not emails and not domains:
        return []
    ids = []
    rows = Lead.objects.filter(workspace_id=workspace_id, email__isnull=False).exclude(email="")
    for lead_id, email in rows.values_list("id", "email").iterator():
        normalized = (email or "").strip().lower()
        if normalized in emails or (domains and any(d in domains for d in domain_suffixes(email_domain(normalized)))):
            ids.append(lead_id)
    return ids


def _open_prospects(workspace_id, lead_ids):
    return CampaignLead.objects.filter(
        campaign__workspace_id=workspace_id, lead_id__in=lead_ids, stage__in=OPEN_STAGES
    )


def preview(workspace_id, parsed: ParsedList) -> dict:
    """What adding this list would do, without changing anything."""
    existing = set(
        EmailExclusion.objects.filter(workspace_id=workspace_id).values_list("kind", "value")
    )
    new_emails = [e for e in parsed.emails if (ExclusionKind.EMAIL, e) not in existing]
    new_domains = [d for d in parsed.domains if (ExclusionKind.DOMAIN, d) not in existing]
    lead_ids = _matching_lead_ids(workspace_id, set(parsed.emails), set(parsed.domains))
    return {
        "emails": len(parsed.emails),
        "domains": len(parsed.domains),
        "new": len(new_emails) + len(new_domains),
        "already": parsed.total - len(new_emails) - len(new_domains),
        "unreadable": parsed.unreadable,
        "personal_domains": parsed.personal_domains,
        "truncated": parsed.truncated,
        "matched_prospects": _open_prospects(workspace_id, lead_ids).values("lead_id").distinct().count(),
        "sample": (parsed.emails[:5] + parsed.domains[:5])[:8],
    }


def stop_prospects(workspace_id, lead_ids, *, note: str = EXCLUDED_NOTE) -> int:
    """Stop every sequence still reaching these leads and mark them excluded
    in their segments. Returns how many prospects were stopped."""
    from apps.linkedin_campaigns.models import LinkedInEnrollmentStatus, LinkedInSequenceEnrollment

    if not lead_ids:
        return 0
    now = timezone.now()
    SequenceEnrollment.objects.filter(
        sequence__workspace_id=workspace_id,
        lead_id__in=lead_ids,
        status__in=(EnrollmentStatus.ACTIVE, EnrollmentStatus.PAUSED),
    ).update(status=EnrollmentStatus.REMOVED, next_send_at=None)
    LinkedInSequenceEnrollment.objects.filter(
        sequence__workspace_id=workspace_id, lead_id__in=lead_ids
    ).exclude(status__in=_linkedin_done(LinkedInEnrollmentStatus)).update(
        status=LinkedInEnrollmentStatus.STOPPED, next_send_at=None, error_message=note
    )
    return _open_prospects(workspace_id, lead_ids).update(stage=Stage.EXCLUDED, error=note, updated_at=now)


def _linkedin_done(statuses) -> list[str]:
    """LinkedIn enrollment statuses that are already over."""
    done = ("replied", "stopped", "completed", "unsubscribed", "failed", "removed", "skipped")
    return [s for s in done if s in statuses.values]


def add(workspace_id, parsed: ParsedList, *, source=ExclusionSource.UPLOAD, list_name: str = "", user=None) -> dict:
    """Save the list and stop the prospects it covers. Returns counts."""
    rows = [
        EmailExclusion(workspace_id=workspace_id, kind=ExclusionKind.EMAIL, value=e[:254],
                       source=source, list_name=list_name[:255], created_by=user)
        for e in parsed.emails
    ] + [
        EmailExclusion(workspace_id=workspace_id, kind=ExclusionKind.DOMAIN, value=d[:254],
                       source=source, list_name=list_name[:255], created_by=user)
        for d in parsed.domains
    ]
    with transaction.atomic():
        before = EmailExclusion.objects.filter(workspace_id=workspace_id).count()
        EmailExclusion.objects.bulk_create(rows, ignore_conflicts=True, batch_size=1000)
        added = EmailExclusion.objects.filter(workspace_id=workspace_id).count() - before
        lead_ids = _matching_lead_ids(workspace_id, set(parsed.emails), set(parsed.domains))
        stopped = stop_prospects(workspace_id, lead_ids)
    return {
        "added": added,
        "already": parsed.total - added,
        "unreadable": parsed.unreadable,
        "personal_domains": parsed.personal_domains,
        "truncated": parsed.truncated,
        "stopped_prospects": stopped,
    }


def summary(workspace_id) -> dict:
    from django.db.models import Count, Q

    counts = EmailExclusion.objects.filter(workspace_id=workspace_id).aggregate(
        emails=Count("id", filter=Q(kind=ExclusionKind.EMAIL)),
        domains=Count("id", filter=Q(kind=ExclusionKind.DOMAIN)),
    )
    return {
        "emails": counts["emails"] or 0,
        "domains": counts["domains"] or 0,
        "unsubscribed": EmailUnsubscribe.objects.filter(workspace_id=workspace_id).count(),
        "excluded_prospects": CampaignLead.objects.filter(
            campaign__workspace_id=workspace_id, stage=Stage.EXCLUDED
        ).count(),
    }


# ------------------------------------------------------------- unsubscribes


def on_unsubscribed(workspace_id, email: str) -> int:
    """Someone unsubscribed: show it on their prospect rows in every segment.
    (The email app already stopped their sequences.)"""
    from apps.leads.models import Lead

    normalized = (email or "").strip().lower()
    if not normalized:
        return 0
    lead_ids = Lead.objects.filter(workspace_id=workspace_id, email__iexact=normalized).values("id")
    return CampaignLead.objects.filter(
        campaign__workspace_id=workspace_id, lead_id__in=lead_ids, stage__in=UNSUBSCRIBE_OVERRIDES
    ).update(stage=Stage.UNSUBSCRIBED, error=UNSUBSCRIBED_NOTE, updated_at=timezone.now())


def unsubscribe_rows(workspace_id, *, q: str = ""):
    """Unsubscribes, newest first, with what they unsubscribed from."""
    qs = (
        EmailUnsubscribe.objects.filter(workspace_id=workspace_id)
        .select_related("send_log__lead", "send_log__sequence_step", "send_log__sequence_enrollment")
        .order_by("-unsubscribed_at")
    )
    if q:
        qs = qs.filter(email__icontains=q.strip().lower())
    return qs


def serialize_unsubscribes(workspace_id, rows) -> list[dict]:
    from apps.leads.models import Lead
    from apps.outbound.models import AutopilotCampaign

    rows = list(rows)
    seq_ids = {
        r.send_log.sequence_enrollment.sequence_id
        for r in rows
        if r.send_log_id and r.send_log.sequence_enrollment_id
    }
    segments = {
        c.email_sequence_id: c
        for c in AutopilotCampaign.objects.filter(workspace_id=workspace_id, email_sequence_id__in=seq_ids)
    }
    missing = [r.email for r in rows if not (r.send_log_id and r.send_log.lead_id)]
    leads = {}
    if missing:
        for lead in Lead.objects.filter(workspace_id=workspace_id, email__in=missing):
            leads.setdefault((lead.email or "").lower(), lead)
    out = []
    for r in rows:
        log = r.send_log if r.send_log_id else None
        lead = (log.lead if log and log.lead_id else None) or leads.get(r.email)
        segment = None
        if log and log.sequence_enrollment_id:
            segment = segments.get(log.sequence_enrollment.sequence_id)
        out.append({
            "id": str(r.id),
            "email": r.email,
            "source": r.source,
            "unsubscribed_at": r.unsubscribed_at.isoformat() if r.unsubscribed_at else None,
            "lead_id": str(lead.id) if lead else None,
            "name": (lead.display_name or " ".join(x for x in (lead.first_name, lead.last_name) if x)) if lead else "",
            "company": lead.company if lead else "",
            "title": lead.job_title if lead else "",
            "segment": {"id": str(segment.id), "name": segment.name} if segment else None,
            "step_order": log.sequence_step.step_order if log and log.sequence_step_id else None,
            "subject": log.sequence_step.subject if log and log.sequence_step_id else "",
            "sent_at": log.sent_at.isoformat() if log and log.sent_at else None,
        })
    return out
