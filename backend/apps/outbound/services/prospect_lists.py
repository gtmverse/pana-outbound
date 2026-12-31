"""Uploaded prospect lists: a CSV of people kept under the file's name.

Rows with an email become prospects right away (tagged "List: <file name>").
Rows with only a LinkedIn URL are kept as entries; a segment that includes the
list looks them up in Apollo when it works them (paid, like event people).
"""

from __future__ import annotations

import csv
import io
import re

from django.db import transaction

from apps.outbound.models import ProspectList, ProspectListEntry
from apps.outbound.services.audience import linkedin_handle
from apps.outbound.services.exclusions import MAX_UPLOAD_BYTES, decode_upload

MAX_ROWS = 20000
_EMAIL = re.compile(r"^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$")

# Header -> field. Compared lowercased with spaces, dashes and underscores removed.
_HEADERS = {
    "email": ("email", "emailaddress", "workemail", "mail", "businessemail"),
    "linkedin": ("linkedin", "linkedinurl", "linkedinprofile", "personlinkedinurl", "profileurl", "linkedinprofileurl"),
    "first": ("firstname", "first", "givenname"),
    "last": ("lastname", "last", "surname", "familyname"),
    "name": ("name", "fullname", "contactname", "person"),
    "company": ("company", "companyname", "organization", "organisation", "account", "accountname"),
    "title": ("title", "jobtitle", "position", "role"),
    "country": ("country", "personcountry", "location"),
    "website": ("website", "companywebsite", "domain", "companydomain", "url"),
}


class ListError(ValueError):
    pass


def list_tag(workspace_id, list_name: str, user=None) -> dict:
    """Workspace tag "List: <name>", shared by everyone on the list."""
    from apps.leads.services.csv_import_fields import TAG_COLORS
    from apps.tags.models import Tag

    title = f"List: {list_name}"[:255]
    tag = Tag.objects.filter(workspace_id=workspace_id, title__iexact=title).first()
    if tag is None:
        tag = Tag.objects.create(
            workspace_id=workspace_id,
            title=title,
            color=TAG_COLORS[sum(map(ord, title.lower())) % len(TAG_COLORS)],
            created_by=user,
        )
    return {"tag_id": str(tag.tag_id), "title": tag.title, "color": tag.color}


def _key(header: str) -> str:
    return re.sub(r"[\s_\-./]+", "", (header or "").strip().lower())


def parse(text: str) -> list[dict]:
    """Rows of {email, linkedin, first, last, name, company, title, country, website}.

    A file with a header row is read by column name; without one, each cell is
    taken as an email or LinkedIn URL when it looks like one.
    """
    text = (text or "").strip()
    if not text:
        return []
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    rows = list(csv.reader(io.StringIO(text), dialect))
    if not rows:
        return []
    header = {}
    for i, h in enumerate(rows[0]):
        k = _key(h)
        for field, names in _HEADERS.items():
            if k in names and field not in header:
                header[field] = i
    out = []
    if "email" in header or "linkedin" in header:
        for r in rows[1:]:
            row = {f: (r[i].strip() if i < len(r) else "") for f, i in header.items()}
            out.append(row)
    else:
        for r in rows:
            row = {}
            for cell in r:
                cell = cell.strip()
                if _EMAIL.match(cell) and "email" not in row:
                    row["email"] = cell
                elif linkedin_handle(cell) and "linkedin" not in row:
                    row["linkedin"] = cell
            if row:
                out.append(row)
    return out[:MAX_ROWS]


def _usable(row: dict) -> dict | None:
    email = (row.get("email") or "").strip().lower()
    if email and not _EMAIL.match(email):
        email = ""
    linkedin = (row.get("linkedin") or "").strip()
    if not linkedin_handle(linkedin):
        linkedin = ""
    if not email and not linkedin:
        return None
    first, last = (row.get("first") or "").strip(), (row.get("last") or "").strip()
    name = (row.get("name") or "").strip() or f"{first} {last}".strip()
    if name and not first:
        first, _, last = name.partition(" ")
    return {
        "email": email, "linkedin": linkedin, "first": first, "last": last, "name": name,
        "company": (row.get("company") or "").strip(), "title": (row.get("title") or "").strip(),
        "country": (row.get("country") or "").strip(), "website": (row.get("website") or "").strip(),
    }


def _upsert_lead(workspace_id, row: dict, tag: dict, user):
    """The prospect for a list row with an email: the one we have, or a new one."""
    from apps.leads.models import Lead
    from apps.leads.services.lead_dedup import find_duplicate_lead
    from apps.leads.services.lead_status_service import get_default_status_slug
    from apps.leads.services.person_identity import resolve_person_for_new_lead
    from apps.outbound.services.event_prospects import add_tag

    first = row["first"][:150] or row["email"].split("@")[0][:150]
    last = row["last"][:150]
    display = (row["name"] or f"{first} {last}").strip()[:300]
    company = row["company"][:150]
    lead = Lead.objects.filter(workspace_id=workspace_id, email__iexact=row["email"]).order_by("captured_at").first()
    if lead is None and row["name"]:
        lead = find_duplicate_lead(workspace_id, name=display, company=company, email=row["email"])
    if lead is not None:
        add_tag(lead, tag)
        return lead
    person = resolve_person_for_new_lead(
        email=row["email"], first_name=first, last_name=last, display_name=display,
        company=company, job_title=row["title"][:150],
    )
    return Lead.objects.create(
        workspace_id=workspace_id,
        workspace_assignment_source="explicit",
        person=person,
        source="csv",
        captured_by=user,
        status=get_default_status_slug(workspace_id),
        tags=[tag],
        first_name=first,
        last_name=last,
        display_name=display,
        company=company,
        job_title=row["title"][:150],
        email=row["email"],
        linkedin_url=row["linkedin"][:500],
        country=row["country"][:100],
        website=row["website"][:500],
    )


def upload(workspace_id, *, name: str, data: bytes, user=None) -> ProspectList:
    """Store an uploaded file as a prospect list named after it."""
    if len(data) > MAX_UPLOAD_BYTES:
        raise ListError("That file is too large (5 MB at most).")
    rows = [r for r in (_usable(x) for x in parse(decode_upload(data))) if r]
    if not rows:
        raise ListError("No rows with an email or a LinkedIn URL were found in that file.")
    name = (name or "List").strip()[:200] or "List"
    taken = set(ProspectList.objects.filter(workspace_id=workspace_id, name__istartswith=name).values_list("name", flat=True))
    base, n = name, 2
    while name in taken:
        name, n = f"{base} ({n})", n + 1
    with transaction.atomic():
        plist = ProspectList.objects.create(workspace_id=workspace_id, name=name, created_by=user)
        tag = list_tag(workspace_id, name, user)
        seen, entries = set(), []
        for row in rows:
            key = row["email"] or linkedin_handle(row["linkedin"])
            if key in seen:
                continue
            seen.add(key)
            lead = _upsert_lead(workspace_id, row, tag, user) if row["email"] else None
            entries.append(ProspectListEntry(
                prospect_list=plist, lead=lead, email=row["email"], linkedin_url=row["linkedin"][:500],
                name=row["name"][:300], company=row["company"][:255],
            ))
        ProspectListEntry.objects.bulk_create(entries, batch_size=1000)
        plist.row_count = len(entries)
        plist.save(update_fields=["row_count"])
    return plist


def summary(plist: ProspectList) -> dict:
    entries = plist.entries.all()
    return {
        "id": str(plist.id),
        "name": plist.name,
        "rows": plist.row_count,
        "people": entries.exclude(lead=None).count(),
        "linkedin_only": entries.filter(lead=None).count(),
        "created_at": plist.created_at.isoformat(),
    }
