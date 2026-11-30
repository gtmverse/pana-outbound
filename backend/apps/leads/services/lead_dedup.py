"""Duplicate lead detection for workspace-scoped capture.

A lead's identity is its name + Company within the workspace. The name is
the Display Name, or First + Last Name when no display name is set, so John
Smith and John Doe at one company are two leads. Email is optional and is not
a lead identity: two named leads that share an address stay two leads. Email
(and the linked person) only identifies a lead when the capture has no name +
Company, e.g. a QR email gate.
"""

from __future__ import annotations

import hashlib
import re
from typing import Optional

from django.db import connection
from django.db.models import Q
from django.db.models.functions import Lower, Trim

from apps.leads.models import Lead

_WHITESPACE = re.compile(r"\s+")


def normalize_lead_email(email: str | None) -> str:
    return (email or "").strip().lower()


def clean_identity_value(value) -> str:
    """Trimmed, single-spaced value for storage (case kept)."""
    return _WHITESPACE.sub(" ", str(value or "")).strip()


def normalize_identity_part(value) -> str:
    """Comparison form: trimmed, single-spaced, lowercase."""
    return clean_identity_value(value).lower()


# Names stored when there was none (CRM syncs default to "Unknown", some
# stored the email as the display name). They are not a name.
PLACEHOLDER_NAMES = frozenset({"unknown"})


def real_name_part(value) -> str:
    """A name value, or '' for a placeholder ("Unknown", an email address)."""
    text = clean_identity_value(value)
    if not text or text.lower() in PLACEHOLDER_NAMES or "@" in text:
        return ""
    return text


def lead_identity_name(display_name=None, first_name=None, last_name=None) -> str:
    """The name half of the identity: Display Name, else First + Last Name."""
    return real_name_part(display_name) or clean_identity_value(
        f"{real_name_part(first_name)} {real_name_part(last_name)}"
    )


def identity_name_of(lead) -> str:
    return lead_identity_name(lead.display_name, lead.first_name, lead.last_name)


def lead_identity_key(name, company) -> Optional[str]:
    """`name|company` in comparison form, or None when either is blank."""
    who = normalize_identity_part(name)
    org = normalize_identity_part(company)
    if not who or not org:
        return None
    return f"{who}|{org}"


def lock_lead_identity(workspace_id, name, company) -> None:
    """
    Serialize concurrent captures of one identity until the transaction ends.

    There is no unique constraint behind the identity (existing data already
    has leads sharing one), so two simultaneous creates would both see no
    duplicate. Must be called inside transaction.atomic(). No-op off Postgres.
    """
    key = lead_identity_key(name, company)
    if not key or not workspace_id or connection.vendor != "postgresql":
        return
    digest = hashlib.blake2b(f"{workspace_id}|{key}".encode(), digest_size=8).digest()
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT pg_advisory_xact_lock(%s)",
            [int.from_bytes(digest, "big", signed=True)],
        )


def find_lead_by_identity(
    workspace_id,
    name,
    company,
    *,
    event_id=None,
    exclude_lead_id=None,
) -> Optional[Lead]:
    """
    Existing lead with the same name + Company in the workspace.

    A lead at the same event wins; otherwise the most recently captured one.
    Candidates come from the display name (or, for leads without one, the first
    name); the full name and company are then compared in Python so legacy rows
    with stray inner spaces still match.
    """
    who = normalize_identity_part(name)
    org = normalize_identity_part(company)
    if not workspace_id or not lead_identity_key(name, company):
        return None

    qs = (
        Lead.objects.filter(workspace_id=workspace_id)
        .annotate(
            _identity_display=Lower(Trim("display_name")),
            _identity_first=Lower(Trim("first_name")),
        )
        .filter(
            Q(_identity_display=who)
            | (
                (
                    Q(display_name__regex=r"^\s*$")
                    | Q(display_name__iexact="unknown")
                    | Q(display_name__contains="@")
                )
                & Q(_identity_first=who.split(" ")[0])
            )
        )
        .order_by("-captured_at")
    )
    if exclude_lead_id:
        qs = qs.exclude(id=exclude_lead_id)

    rows = qs.values("id", "display_name", "first_name", "last_name", "company", "event_id")
    matches = [
        row
        for row in rows
        if normalize_identity_part(row["company"]) == org
        and normalize_identity_part(
            lead_identity_name(row["display_name"], row["first_name"], row["last_name"])
        ) == who
    ]
    if not matches:
        return None
    chosen = matches[0]
    if event_id:
        chosen = next(
            (row for row in matches if str(row["event_id"]) == str(event_id)),
            chosen,
        )
    return Lead.objects.select_related("event", "person").get(id=chosen["id"])


def lead_email_match_q(normalized_email: str) -> Q:
    """Match a lead by its own email or the linked person's primary email."""
    return Q(email__iexact=normalized_email) | Q(
        person__primary_email__iexact=normalized_email
    )


def find_existing_lead_for_person_and_event(
    workspace_id,
    person_id,
    event_id=None,
) -> Optional[Lead]:
    """
    Return an existing lead for the same person at the same event (or no event).

    Matches QR / pre-event signal dedup: one lead per person per event per workspace.
    """
    if not workspace_id or not person_id:
        return None

    qs = Lead.objects.filter(
        workspace_id=workspace_id,
        person_id=person_id,
    )
    if event_id:
        qs = qs.filter(event_id=event_id)
    else:
        qs = qs.filter(event__isnull=True)

    return qs.order_by("-captured_at").first()


def find_existing_lead_for_email_and_event(
    workspace_id,
    email: str,
    event_id=None,
) -> Optional[Lead]:
    """Match by email (lead or person) + event bucket."""
    normalized = normalize_lead_email(email)
    if not workspace_id or not normalized:
        return None

    qs = Lead.objects.filter(workspace_id=workspace_id).filter(
        lead_email_match_q(normalized)
    )
    if event_id:
        qs = qs.filter(event_id=event_id)
    else:
        qs = qs.filter(event__isnull=True)

    return qs.order_by("-captured_at").first()


def find_existing_lead_for_email_in_workspace(
    workspace_id,
    email: str,
    *,
    prefer_no_event: bool = True,
) -> Optional[Lead]:
    """Match any lead in the workspace with the same email identity."""
    normalized = normalize_lead_email(email)
    if not workspace_id or not normalized:
        return None

    qs = Lead.objects.filter(workspace_id=workspace_id).filter(
        lead_email_match_q(normalized)
    )
    if prefer_no_event:
        no_event = qs.filter(event__isnull=True).order_by("-captured_at").first()
        if no_event:
            return no_event
    return qs.order_by("-captured_at").first()


def find_duplicate_lead(
    workspace_id,
    *,
    name=None,
    company=None,
    person_id=None,
    email: str | None = None,
    event_id=None,
) -> Optional[Lead]:
    """
    Find the existing lead a capture belongs to.

    Name + Company is the identity (name = Display Name, else First + Last
    Name; see lead_identity_name): the same name at the same company is one
    lead whatever its email, and a different name or company is another lead
    even when the email matches. Only a capture without that identity falls
    back to email, then to the linked person.

    A lead at the same event is preferred; a lead at another event is still the
    same lead (recapture moves it and records the event history).
    """
    if lead_identity_key(name, company):
        return find_lead_by_identity(
            workspace_id,
            name,
            company,
            event_id=event_id,
        )

    normalized = normalize_lead_email(email)
    if normalized:
        if event_id:
            existing = find_existing_lead_for_email_and_event(
                workspace_id,
                normalized,
                event_id=event_id,
            )
            if existing:
                return existing

        existing = find_existing_lead_for_email_in_workspace(
            workspace_id,
            normalized,
            prefer_no_event=not event_id,
        )
        if existing:
            return existing

    return find_existing_lead_for_person_and_event(
        workspace_id,
        person_id,
        event_id=event_id,
    )


def find_lead_sharing_email(
    workspace_id,
    *,
    name,
    company,
    email,
    event_id=None,
) -> Optional[Lead]:
    """
    Second duplicate layer for manual create: a lead that already has this
    email (its own or its person's) when no lead has this name + company.

    A name + company match is a recapture and wins, so this returns None then.
    """
    normalized = normalize_lead_email(email)
    if not workspace_id or not normalized:
        return None
    if lead_identity_key(name, company) and find_lead_by_identity(
        workspace_id, name, company, event_id=event_id
    ):
        return None
    return find_existing_lead_for_email_in_workspace(
        workspace_id, normalized, prefer_no_event=False
    )


def email_duplicate_payload(existing: Lead) -> dict:
    """Response flags for a create that opened an existing lead by email."""
    who = existing.display_name or existing.first_name or existing.email or ""
    company = f", {existing.company}" if existing.company else ""
    return {
        "recaptured": False,
        "duplicate": "email",
        "code": "duplicate_email",
        "message": (
            f"A lead with this email already exists ({who}{company}). "
            "Opened it — nothing was changed."
        ),
        "existing_lead_id": str(existing.id),
        "existing_lead_slug": existing.slug or "",
    }


def duplicate_lead_error_payload(existing: Lead) -> dict:
    event_name = ""
    if existing.event_id and existing.event:
        event_name = existing.event.name or existing.event_name or ""
    elif existing.event_name:
        event_name = existing.event_name

    if event_name:
        message = (
            f"A lead with this name and company already exists for "
            f"{event_name}. Open the existing lead instead of creating a duplicate."
        )
    else:
        message = (
            "A lead with this name and company already exists in this "
            "workspace. Open the existing lead instead of creating a duplicate."
        )

    return {
        "error": message,
        "code": "duplicate_lead",
        "existing_lead_id": str(existing.id),
        "existing_lead_slug": existing.slug or "",
        "existing_lead_name": existing.display_name or existing.email or "",
    }
