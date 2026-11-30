"""Person identity resolution helpers."""

from __future__ import annotations

import logging
import re
from urllib.parse import urlparse

from django.db import IntegrityError, transaction

from apps.leads.models import Lead, Person
from apps.leads.services.lead_dedup import normalize_identity_part, normalize_lead_email

logger = logging.getLogger(__name__)

_NAME_SEPARATORS = re.compile(r"[\s._@+-]+")


def person_matches_first_name(person: Person, first_name) -> bool:
    """
    True when nothing on the person contradicts this first name.

    Person email is unique, so an email can point at a person captured under
    another name (a shared or reused address). The first word is compared;
    placeholder names — an email or its local part, as QR and old CSV
    captures stored ("john.smith", "john@abc.com") — split on . _ @ - too.
    """
    wanted = normalize_identity_part(first_name)
    full = normalize_identity_part(person.full_name)
    if not wanted or not full or not any(ch.isalpha() for ch in full):
        return True
    first_word = _NAME_SEPARATORS.split(full, maxsplit=1)[0]
    return first_word == _NAME_SEPARATORS.split(wanted, maxsplit=1)[0]


def find_person_by_email(email) -> Person | None:
    from apps.leads.services.person_merge import pick_canonical_person

    normalized = normalize_lead_email(email)
    if not normalized:
        return None
    matches = list(
        Person.objects.filter(primary_email__iexact=normalized).order_by("created_at")
    )
    return pick_canonical_person(matches) if matches else None


def create_email_less_person(
    *,
    full_name: str,
    company: str = "",
    job_title: str = "",
    phone: str = "",
) -> Person:
    return Person.objects.create(
        primary_email=None,
        primary_phone=(phone or "")[:50] or None,
        full_name=(full_name or "")[:255],
        current_company=(company or "")[:255],
        current_title=(job_title or "")[:255],
    )


def resolve_person_for_new_lead(
    *,
    email: str = "",
    first_name: str = "",
    last_name: str = "",
    display_name: str = "",
    company: str = "",
    job_title: str = "",
    phone: str = "",
) -> Person:
    """
    Person for a lead that matched no existing lead.

    - No email: a new email-less person.
    - Email nobody holds: a new person with that email.
    - Email held by a person with a compatible first name: that person (the
      same human, e.g. at a new company). Their identity fields are not changed.
    - Email held by someone else: a new email-less person; the email is kept
      on the lead only. Persons are never merged here — a merge deletes the
      other person's workspace contacts (lifecycle, CRM stage, owner).
    """
    from apps.leads.services.person_merge import get_or_create_person_by_email

    full_name = (
        (display_name or "").strip()
        or f"{first_name or ''} {last_name or ''}".strip()
        or normalize_lead_email(email)
        or (phone or "")
    )
    normalized = normalize_lead_email(email)
    if normalized:
        holder = find_person_by_email(normalized)
        if holder is None:
            defaults = {
                "full_name": full_name[:255],
                "current_company": (company or "")[:255],
                "current_title": (job_title or "")[:255],
            }
            if phone:
                defaults["primary_phone"] = phone[:50]
            person, _ = get_or_create_person_by_email(normalized, defaults=defaults)
            return person
        if person_matches_first_name(holder, first_name):
            return holder
        logger.info(
            "Email %s belongs to person %s under another name; "
            "creating an email-less person for %s",
            normalized,
            holder.id,
            first_name,
        )

    return create_email_less_person(
        full_name=full_name,
        company=company,
        job_title=job_title,
        phone=phone,
    )


def attach_email_to_person(person: Person | None, email) -> bool:
    """
    Give an email-less person this email when no other person holds it.

    A person that already has an email keeps it, and an email held by another
    person stays on the lead only (see resolve_person_for_new_lead).
    """
    normalized = normalize_lead_email(email)
    if person is None or not normalized or (person.primary_email or "").strip():
        return False
    if (
        Person.objects.filter(primary_email__iexact=normalized)
        .exclude(id=person.id)
        .exists()
    ):
        return False
    try:
        with transaction.atomic():
            person.primary_email = normalized
            person.save(update_fields=["primary_email", "updated_at"])
    except IntegrityError:
        person.primary_email = None
        return False
    return True


def _linkedin_handle_from_url(linkedin_url: str) -> str:
    url = (linkedin_url or "").strip()
    if not url:
        return ""
    path = urlparse(url).path.strip("/")
    if path.startswith("in/"):
        return path.split("/", 1)[1].split("/")[0]
    parts = path.split("/")
    return parts[-1] if parts else ""


def normalize_linkedin_profile_url(linkedin_url: str) -> str:
    """Canonical form for comparing LinkedIn profile URLs."""
    raw = (linkedin_url or "").strip().rstrip("/")
    if not raw:
        return ""
    if "://" not in raw:
        raw = f"https://{raw.lstrip('/')}"
    parsed = urlparse(raw)
    host = (parsed.netloc or "").lower().removeprefix("www.")
    path = parsed.path.rstrip("/")
    if not host:
        return raw.lower()
    return f"https://{host}{path}"


def find_person_by_linkedin_url(linkedin_url: str) -> Person | None:
    url = (linkedin_url or "").strip()
    if not url:
        return None

    person = Person.objects.filter(linkedin_url=url).first()
    if person:
        return person

    normalized = normalize_linkedin_profile_url(url)
    if normalized and normalized != url:
        person = Person.objects.filter(linkedin_url=normalized).first()
        if person:
            return person

    handle = _linkedin_handle_from_url(url)
    if handle:
        return (
            Person.objects.filter(linkedin_url__icontains=f"/in/{handle}")
            .exclude(linkedin_url="")
            .first()
        )
    return None


def sync_person_linkedin_url(person: Person, linkedin_url: str) -> None:
    url = (linkedin_url or "").strip()
    if not url or person.linkedin_url:
        return
    person.linkedin_url = url
    person.save(update_fields=["linkedin_url", "updated_at"])


def resolve_person_by_linkedin_url(
    linkedin_url: str,
    *,
    workspace=None,
) -> Person | None:
    """
    Resolve a Person by LinkedIn URL.

    Checks the global Person record first, then falls back to Lead.linkedin_url
    within the workspace (and backfills Person.linkedin_url when found).
    """
    person = find_person_by_linkedin_url(linkedin_url)
    if person:
        return person

    if not workspace:
        return None

    lead = (
        Lead.objects.filter(
            workspace=workspace,
            linkedin_url=linkedin_url,
        )
        .select_related("person")
        .first()
    )
    if lead and lead.person_id:
        sync_person_linkedin_url(lead.person, linkedin_url)
        return lead.person
    return None
