# event-management/backend/apps/landing_pages/services/__init__.py
"""Landing page schema helpers and event seeding."""

from __future__ import annotations

import copy
from datetime import date, time
from typing import Any

FORM_LINK_SECTION_TYPES = frozenset({
    "registration",
    "attendees",
    "contact",
    "book_demo",
    "meeting_booking",
})


def default_landing_schema() -> dict[str, Any]:
    """Starter single-page layout when no workspace template exists."""
    from .landing_templates import builtin_landing_schema

    from .landing_templates import DEFAULT_BUILTIN_TEMPLATE_KEY

    return builtin_landing_schema(DEFAULT_BUILTIN_TEMPLATE_KEY)


def form_id_from_landing_document(doc: dict | None) -> str | None:
    """First form id on conversion / registration sections."""
    if not isinstance(doc, dict):
        return None
    sections = doc.get("sections")
    if not isinstance(sections, list):
        return None
    for prefer in (
        "registration",
        "book_demo",
        "meeting_booking",
        "contact",
        "attendees",
    ):
        for sec in sections:
            if not isinstance(sec, dict) or sec.get("type") != prefer:
                continue
            props = sec.get("props") if isinstance(sec.get("props"), dict) else {}
            fid = props.get("form_id")
            if fid:
                return str(fid)
    return None


def attendees_form_id_from_document(doc: dict | None) -> str | None:
    """Attendees section form, else shared registration form."""
    if not isinstance(doc, dict):
        return None
    sections = doc.get("sections")
    if isinstance(sections, list):
        for sec in sections:
            if not isinstance(sec, dict) or sec.get("type") != "attendees":
                continue
            props = sec.get("props") if isinstance(sec.get("props"), dict) else {}
            fid = props.get("form_id")
            if fid:
                return str(fid)
    return form_id_from_landing_document(doc)


def _event_address_line(event) -> str:
    parts = [
        getattr(event, "venue_name", None),
        getattr(event, "address", None),
        getattr(event, "city", None),
        getattr(event, "state", None),
        getattr(event, "country", None),
    ]
    return ", ".join(str(p).strip() for p in parts if p and str(p).strip())


def _format_event_date(value: date | None) -> str:
    if value is None:
        return ""
    return f"{value.strftime('%B')} {value.day}, {value.year}"


def _format_event_time(value: time | None) -> str:
    if value is None:
        return ""
    hour = value.hour % 12 or 12
    period = "AM" if value.hour < 12 else "PM"
    return f"{hour}:{value.minute:02d} {period}"


def _format_event_date_span(event) -> str:
    start_date = getattr(event, "start_date", None)
    end_date = getattr(event, "end_date", None)
    start = _format_event_date(start_date)
    if not start:
        return ""
    end = _format_event_date(end_date)
    if end and end_date != start_date:
        return f"{start} – {end}"
    return start


def _format_event_datetime_range(event) -> str:
    start_date = getattr(event, "start_date", None)
    end_date = getattr(event, "end_date", None)
    start_time = getattr(event, "start_time", None)
    end_time = getattr(event, "end_time", None)

    if not start_date:
        return ""

    start = _format_event_date(start_date)
    if start_time:
        start = f"{start} · {_format_event_time(start_time)}"

    if not end_date or end_date == start_date:
        return start

    end = _format_event_date(end_date)
    if end_time:
        end = f"{end} · {_format_event_time(end_time)}"
    return f"{start} – {end}"


def _assign_prop(props: dict, key: str, value: str, *, overwrite: bool) -> None:
    """Copy an event value onto a landing prop.

    ``overwrite=True`` replaces the saved value (applying a template).
    Otherwise the key is filled only when the document does not have it yet.
    A blank string is a field the editor cleared, so it stays blank.
    """
    if not value:
        return
    if overwrite or key not in props:
        props[key] = value


def _landing_speaker_items_from_event(event) -> list[dict[str, str]]:
    from apps.events.models.agenda import EventSpeaker

    rows = EventSpeaker.objects.filter(event_id=event.id).order_by(
        "sort_order",
        "name",
    )
    return [
        {
            "name": speaker.name,
            "title": speaker.position or "",
            "company": speaker.company or "",
            "photo_url": speaker.image_url or "",
            "bio": speaker.bio or "",
        }
        for speaker in rows
    ]


def _landing_agenda_schedule_from_event(
    event,
) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """Map event agenda days/sessions to landing schedule props (items, days)."""
    from apps.events.models.agenda import EventAgendaDay, EventAgendaSession

    days_qs = EventAgendaDay.objects.filter(event_id=event.id).order_by(
        "sort_order",
        "date",
        "label",
    )
    sessions_qs = (
        EventAgendaSession.objects.filter(event_id=event.id)
        .select_related("day")
        .prefetch_related("session_speakers__speaker")
        .order_by("sort_order", "start_time", "title")
    )
    if not sessions_qs.exists():
        return [], []

    day_id_to_key: dict = {}
    days: list[dict[str, str]] = []
    for index, day in enumerate(days_qs, start=1):
        key = str(index)
        day_id_to_key[day.id] = key
        label = (day.label or "").strip()
        if day.date:
            date_label = _format_event_date(day.date)
            label = f"{label} ({date_label})" if label else date_label
        days.append({"key": key, "label": label or f"Day {key}"})

    items: list[dict[str, str]] = []
    for session in sessions_qs:
        time_str = ""
        if session.start_time:
            time_str = _format_event_time(session.start_time)
            if session.end_time:
                end_str = _format_event_time(session.end_time)
                time_str = f"{time_str} – {end_str}"

        speaker_names = [
            assignment.speaker.name
            for assignment in session.session_speakers.all()
        ]
        item: dict[str, str] = {
            "time": time_str,
            "title": session.title,
            "speaker": ", ".join(speaker_names),
            "location": session.location or "",
            "description": session.description or "",
        }
        if session.day_id and session.day_id in day_id_to_key:
            item["day"] = day_id_to_key[session.day_id]
        elif days:
            item["day"] = days[0]["key"]
        items.append(item)

    return items, days


def _hydrate_speakers_section(props: dict, event, *, overwrite: bool) -> None:
    speaker_items = _landing_speaker_items_from_event(event)
    if speaker_items:
        props["items"] = speaker_items
    elif overwrite:
        props["items"] = []


WORKSPACE_ROLE_LABELS = {
    "admin": "Admin",
    "event_manager": "Event Manager",
    "sales_rep": "Sales",
    "finance": "Finance",
    "viewer": "Viewer",
}


def _organizer_emails_from_event(event) -> list[str]:
    raw = getattr(event, "organizer", None) or []
    if not isinstance(raw, list):
        return []

    emails: list[str] = []
    for entry in raw:
        email = ""
        if isinstance(entry, str):
            email = entry.strip()
        elif isinstance(entry, dict):
            email = str(
                entry.get("email") or entry.get("user_email") or ""
            ).strip()
        if email:
            emails.append(email.lower())

    deduped: list[str] = []
    seen: set[str] = set()
    for email in emails:
        if email not in seen:
            seen.add(email)
            deduped.append(email)
    return deduped


def _team_member_emails_from_event(event) -> list[str]:
    emails = _organizer_emails_from_event(event)
    if emails:
        return emails

    team_id = getattr(event, "team_id", None)
    if not team_id:
        return []

    from apps.teams.models import TeamMembership

    fallback: list[str] = []
    for membership in (
        TeamMembership.objects.filter(team_id=team_id, is_active=True)
        .select_related("user")
        .order_by("joined_at")
    ):
        user = membership.user
        email = (getattr(user, "email", None) or "").strip().lower()
        if email:
            fallback.append(email)
    return fallback


def _landing_team_members_from_event(event) -> list[dict[str, str]]:
    emails = _team_member_emails_from_event(event)
    if not emails:
        return []

    from apps.events.services.event_activity import user_avatar_url, user_display_name
    from apps.workspaces.models import WorkspaceMembership

    memberships = (
        WorkspaceMembership.objects.filter(
            workspace_id=event.workspace_id,
            is_active=True,
            invite_token__isnull=True,
        )
        .select_related("user")
    )
    by_email: dict[str, WorkspaceMembership] = {}
    for membership in memberships:
        email = (membership.display_email or "").strip().lower()
        if email:
            by_email[email] = membership

    members: list[dict[str, str]] = []
    for email in emails:
        membership = by_email.get(email)
        user = membership.user if membership else None
        if user:
            name = user_display_name(user) or email.split("@")[0].replace(".", " ").title()
            role = WORKSPACE_ROLE_LABELS.get(
                (membership.role or "").strip(),
                (membership.role or "Event organizer").replace("_", " ").title(),
            )
            photo_url = user_avatar_url(user) or ""
        else:
            name = email.split("@")[0].replace(".", " ").title()
            role = "Event organizer"
            photo_url = ""

        members.append(
            {
                "name": name,
                "role": role,
                "photo_url": photo_url,
                "linkedin_url": "",
            }
        )
    return members


def _existing_team_rows(props: dict) -> list[dict]:
    members = props.get("members")
    if not isinstance(members, list):
        return []
    return [row for row in members if isinstance(row, dict)]


def _team_section_keeps_editor_members(props: dict, *, overwrite: bool) -> bool:
    """Editor edits win over a fresh organizer roster.

    ``overwrite=True`` is a template apply and still replaces the roster.
    A landing-page save sets ``members_custom``; a photo change also sets
    ``photo_custom`` on that member.
    """
    if overwrite:
        return False
    if props.get("members_custom") is True:
        return True
    return any(row.get("photo_custom") is True for row in _existing_team_rows(props))


def _profile_photo_by_name(organizer_members: list[dict]) -> dict[str, str]:
    photos: dict[str, str] = {}
    for item in organizer_members:
        name = str(item.get("name") or "").strip().lower()
        if name and name not in photos:
            photos[name] = str(item.get("photo_url") or "").strip()
    return photos


def _apply_profile_photos_to_saved_members(
    rows: list[dict],
    organizer_members: list[dict],
) -> list[dict]:
    """Keep saved people. Fill photos from profiles unless the editor set one."""
    photos = _profile_photo_by_name(organizer_members)
    merged: list[dict] = []
    for row in rows:
        next_row = dict(row)
        if next_row.get("photo_custom") is True:
            merged.append(next_row)
            continue
        name = str(next_row.get("name") or "").strip().lower()
        if name in photos:
            next_row["photo_url"] = photos[name]
        merged.append(next_row)
    return merged


def _hydrate_team_section(props: dict, event, *, overwrite: bool) -> None:
    member_items = _landing_team_members_from_event(event)
    if _team_section_keeps_editor_members(props, overwrite=overwrite):
        props["members"] = _apply_profile_photos_to_saved_members(
            _existing_team_rows(props),
            member_items,
        )
        return
    if member_items:
        props["members"] = member_items
    elif overwrite:
        props["members"] = []


def _hydrate_schedule_section(props: dict, event, *, overwrite: bool) -> None:
    agenda_items, agenda_days = _landing_agenda_schedule_from_event(event)
    if agenda_items:
        props["items"] = agenda_items
        if agenda_days:
            props["days"] = agenda_days
        return

    if overwrite:
        items = [{"time": "", "title": "", "speaker": "", "location": ""}]
        props["items"] = items
    else:
        items = props.get("items")
        if not isinstance(items, list) or not items:
            items = [{"time": "", "title": "", "speaker": "", "location": ""}]
            props["items"] = items
        if not isinstance(items[0], dict):
            items[0] = {}

    first = items[0]
    schedule_time = _format_event_datetime_range(event)
    if schedule_time:
        _assign_prop(first, "time", schedule_time, overwrite=True)

    name = (getattr(event, "name", None) or "").strip()
    if name:
        _assign_prop(first, "title", f"{name} kicks off", overwrite=overwrite)

    venue = (getattr(event, "venue_name", None) or "").strip()
    if venue:
        _assign_prop(first, "location", venue, overwrite=True)


def _hydrate_details_section(props: dict, event, *, overwrite: bool) -> None:
    items = props.get("items")
    if not isinstance(items, list):
        return

    live_values = [
        {
            "primary": _format_event_date(getattr(event, "start_date", None)),
            "secondary": _format_event_time(getattr(event, "start_time", None)),
        },
        {
            "primary": (getattr(event, "venue_name", None) or "").strip(),
            "secondary": (getattr(event, "address", None) or "").strip(),
        },
        {
            "primary": (getattr(event, "city", None) or "").strip(),
            "secondary": ", ".join(
                p
                for p in [
                    (getattr(event, "state", None) or "").strip(),
                    (getattr(event, "country", None) or "").strip(),
                ]
                if p
            ),
        },
    ]

    for i, row in enumerate(items):
        if not isinstance(row, dict):
            continue
        live = live_values[i] if i < len(live_values) else None
        if not live:
            continue
        if live["primary"]:
            _assign_prop(row, "primary", live["primary"], overwrite=True)
        if live["secondary"]:
            _assign_prop(row, "secondary", live["secondary"], overwrite=True)


def _hydrate_hero_session_facts(props: dict, event, *, venue: str, cover: str) -> None:
    session_date = _format_event_date_span(event)
    if session_date:
        _assign_prop(props, "sessionDate", session_date, overwrite=True)
    start_time = _format_event_time(getattr(event, "start_time", None))
    end_time = _format_event_time(getattr(event, "end_time", None))
    if start_time and end_time:
        session_time = f"{start_time} – {end_time}"
    else:
        session_time = start_time or end_time
    if session_time:
        _assign_prop(props, "sessionTime", session_time, overwrite=True)
    if venue:
        _assign_prop(props, "sessionLocation", venue, overwrite=True)
    if cover:
        _assign_prop(props, "backgroundImageUrl", cover, overwrite=True)


def hydrate_landing_document_from_event(
    event,
    doc: dict[str, Any],
    *,
    overwrite: bool = False,
) -> dict[str, Any]:
    """Pre-fill landing section copy from event fields.

    ``overwrite=True`` replaces template sample copy (hero headline, about, CTA).
    Event facts (dates, venue, speakers, team, schedule, cover) sync when the
    event has values. Team members the editor has customized stay as saved;
    untouched photos still come from each organizer's profile picture.
    """
    out = copy.deepcopy(doc) if isinstance(doc, dict) else default_landing_schema()
    sections = out.get("sections")
    if not isinstance(sections, list):
        return out

    name = (getattr(event, "name", None) or "").strip()
    description = (getattr(event, "description", None) or "").strip()
    cover = (getattr(event, "cover_image", None) or "").strip()
    venue = (getattr(event, "venue_name", None) or "").strip()
    address_line = _event_address_line(event)
    map_link = (getattr(event, "map_link", None) or "").strip()

    for sec in sections:
        if not isinstance(sec, dict):
            continue
        props = sec.setdefault("props", {})
        if not isinstance(props, dict):
            props = {}
            sec["props"] = props
        st = sec.get("type")

        if st == "hero":
            _hydrate_hero_session_facts(props, event, venue=venue, cover=cover)
            if cover and (
                overwrite or not str(props.get("variant") or "").strip()
            ):
                props["variant"] = "image"
            if name:
                _assign_prop(props, "headline", name, overwrite=overwrite)
            if description:
                _assign_prop(props, "subheadline", description, overwrite=overwrite)
                _assign_prop(props, "body", description, overwrite=overwrite)
            et = getattr(getattr(event, "event_type", None), "name", None)
            if et and props.get("showBadge") is not False:
                _assign_prop(props, "badgeText", str(et), overwrite=overwrite)

        elif st == "about":
            if description:
                _assign_prop(props, "body", description, overwrite=False)
            if name:
                _assign_prop(props, "title", f"About {name}", overwrite=False)

        elif st == "why_meet_us":
            if description:
                _assign_prop(props, "body", description, overwrite=False)
            if name:
                _assign_prop(props, "title", f"Why attend {name}", overwrite=False)

        elif st == "venue":
            if venue:
                _assign_prop(props, "title", venue, overwrite=True)
            if address_line:
                _assign_prop(props, "address", address_line, overwrite=True)
            if map_link:
                _assign_prop(props, "directions_url", map_link, overwrite=True)

        elif st == "booth":
            if venue:
                _assign_prop(props, "hall", venue, overwrite=True)
            if address_line:
                _assign_prop(props, "directions", address_line, overwrite=True)
            if map_link:
                _assign_prop(props, "map_embed_url", map_link, overwrite=True)
                _assign_prop(props, "floor_plan_url", map_link, overwrite=True)

        elif st == "speakers":
            _hydrate_speakers_section(props, event, overwrite=overwrite)

        elif st == "team":
            _hydrate_team_section(props, event, overwrite=overwrite)

        elif st == "schedule":
            _hydrate_schedule_section(props, event, overwrite=overwrite)

        elif st == "details":
            _hydrate_details_section(props, event, overwrite=overwrite)

        elif st == "cta_banner":
            if name:
                _assign_prop(
                    props,
                    "headline",
                    f"Join us at {name}",
                    overwrite=overwrite,
                )
            if description:
                _assign_prop(props, "subheadline", description, overwrite=overwrite)

        elif st == "contact":
            if description and not venue:
                _assign_prop(props, "subtitle", description[:240], overwrite=overwrite)
            elif venue:
                _assign_prop(
                    props,
                    "subtitle",
                    f"Questions about {venue}? We are happy to help.",
                    overwrite=overwrite,
                )
            if map_link:
                _assign_prop(props, "map_embed_url", map_link, overwrite=True)

        elif st == "book_demo":
            if name:
                _assign_prop(
                    props,
                    "subtitle",
                    f"See how we can help you get more from {name}.",
                    overwrite=overwrite,
                )

        elif st == "meeting_booking":
            if name:
                _assign_prop(
                    props,
                    "subtitle",
                    f"Schedule time with our team before or after {name}.",
                    overwrite=overwrite,
                )

        elif st == "site_navigation":
            if name:
                _assign_prop(props, "logo_text", name[:48], overwrite=overwrite)

    branding = out.setdefault("branding", {})
    if isinstance(branding, dict) and name:
        if overwrite or not str(branding.get("site_title") or "").strip():
            branding["site_title"] = name

    if description:
        seo = out.setdefault("seo", {})
        if isinstance(seo, dict):
            if overwrite or not str(seo.get("meta_description") or "").strip():
                seo["meta_description"] = description[:320]
    if cover:
        seo = out.setdefault("seo", {})
        if isinstance(seo, dict):
            if overwrite or not str(seo.get("og_image_url") or "").strip():
                seo["og_image_url"] = cover

    out["sections"] = sections
    return out


def refresh_event_landing_hydration(event, *, save: bool = True) -> bool:
    """Re-sync event facts on the landing page after the event form changes.

    Dates, venue, speakers, team, and schedule update. Custom headlines,
    marketing copy, and team members edited on the landing page stay as saved.
    A team photo left unset still follows that person's profile picture.
    """
    lp = event.landing_page if isinstance(event.landing_page, dict) else {}
    if not lp.get("enabled"):
        return False
    doc = event.landing_document if isinstance(event.landing_document, dict) else {}
    if not doc.get("sections"):
        return False
    refreshed = hydrate_landing_document_from_event(event, doc, overwrite=False)
    changed = refreshed != doc

    description = (getattr(event, "description", None) or "").strip()
    if description:
        welcome = (lp.get("welcome_message") or "").strip()
        if welcome != description[:2000]:
            lp = {**lp, "welcome_message": description[:2000]}
            event.landing_page = lp
            changed = True

    if not changed:
        return False

    event.landing_document = refreshed
    if save:
        update_fields = ["landing_document", "updated_at"]
        if description:
            update_fields.append("landing_page")
        event.save(update_fields=update_fields)
    return True


def _default_workspace_registration_form_id(workspace_id) -> str | None:
    from apps.forms.models import Form, FormModule, FormStatus

    form = (
        Form.objects.filter(
            workspace_id=workspace_id,
            status=FormStatus.PUBLISHED,
            module=FormModule.EVENTS,
        )
        .order_by("-updated_at")
        .only("id")
        .first()
    )
    if not form:
        form = (
            Form.objects.filter(
                workspace_id=workspace_id,
                status=FormStatus.PUBLISHED,
            )
            .order_by("-updated_at")
            .only("id")
            .first()
        )
    return str(form.id) if form else None


def _sync_form_ids_in_document(doc: dict[str, Any], form_id: str | None) -> None:
    if not form_id or not isinstance(doc, dict):
        return
    sections = doc.get("sections")
    if not isinstance(sections, list):
        return
    for sec in sections:
        if not isinstance(sec, dict):
            continue
        if sec.get("type") not in FORM_LINK_SECTION_TYPES:
            continue
        props = sec.setdefault("props", {})
        if not isinstance(props, dict):
            props = {}
            sec["props"] = props
        if not props.get("form_id"):
            props["form_id"] = form_id


def attach_registration_form_to_event_landing(event, form_id: str) -> bool:
    """Wire a registration form into the event landing document and settings."""
    if not form_id:
        return False

    doc = (
        copy.deepcopy(event.landing_document)
        if isinstance(event.landing_document, dict)
        else {}
    )
    if not doc.get("sections"):
        doc = default_landing_schema()

    _sync_form_ids_in_document(doc, str(form_id))

    landing_settings = (
        copy.deepcopy(event.landing_page)
        if isinstance(event.landing_page, dict)
        else {}
    )
    landing_settings["registration_form_id"] = str(form_id)
    landing_settings.setdefault("enabled", True)

    event.landing_document = doc
    event.landing_page = landing_settings
    event.save(update_fields=["landing_document", "landing_page", "updated_at"])
    return True


def _owned_landing_page(event):
    from django.core.exceptions import ObjectDoesNotExist

    try:
        return event.owned_landing_page
    except (ObjectDoesNotExist, AttributeError):
        return None


def upsert_event_owned_landing_page(
    event,
    schema: dict[str, Any],
    *,
    name: str | None = None,
    created_by=None,
):
    """Create or update this event's named landing page (shown in Settings)."""
    from apps.landing_pages.models import LandingPage, LandingPageStatus

    existing = _owned_landing_page(event)
    page_name = (name or "").strip()
    if not page_name and existing is not None:
        page_name = existing.name
    if not page_name:
        page_name = (getattr(event, "name", None) or "").strip() or "Event landing"
    page_name = page_name[:255]
    doc = copy.deepcopy(schema) if isinstance(schema, dict) else default_landing_schema()

    if existing is not None:
        existing.name = page_name
        existing.schema = doc
        existing.status = LandingPageStatus.PUBLISHED
        existing.is_default = False
        existing.save(update_fields=["name", "schema", "status", "is_default", "updated_at"])
        event.owned_landing_page = existing
        return existing

    page = LandingPage.objects.create(
        workspace_id=event.workspace_id,
        event=event,
        name=page_name,
        schema=doc,
        status=LandingPageStatus.PUBLISHED,
        is_default=False,
        created_by=created_by,
    )
    event.owned_landing_page = page
    return page


def sync_event_owned_landing_page_from_document(
    event,
    *,
    name: str | None = None,
    created_by=None,
) -> bool:
    """Create or update the Settings list row from the event landing document."""
    existing = _owned_landing_page(event)
    doc = event.landing_document if isinstance(event.landing_document, dict) else {}
    has_layout = isinstance(doc.get("sections"), list) and len(doc.get("sections") or []) > 0
    if existing is None and not has_layout:
        return False
    schema = doc if has_layout else (existing.schema if existing else {})
    upsert_event_owned_landing_page(
        event,
        schema,
        name=name,
        created_by=created_by,
    )
    return True


def event_owned_landing_page_default_name(event) -> str:
    base = (getattr(event, "name", None) or "").strip() or "Event"
    return f"{base} landing"[:255]


def ensure_event_owned_landing_page(event) -> bool:
    """If the event already has a layout, save it as the named Settings page."""
    if _owned_landing_page(event) is not None:
        return False
    if not _event_has_landing_layout(event):
        return False
    upsert_event_owned_landing_page(
        event,
        event.landing_document,
        name=event_owned_landing_page_default_name(event),
    )
    return True


def ensure_workspace_event_owned_landing_pages(workspace) -> int:
    """Backfill Settings list rows for events that already have a layout."""
    from apps.events.models.event import Event

    created = 0
    events = Event.objects.filter(
        workspace_id=workspace.id,
        owned_landing_page__isnull=True,
    )
    for event in events:
        if ensure_event_owned_landing_page(event):
            created += 1
    return created


def apply_landing_template_to_event(
    event,
    template_id=None,
    *,
    name: str | None = None,
    created_by=None,
) -> bool:
    """
    Replace event landing_document from a workspace template (or default/built-in),
    hydrate from event fields, and enable landing settings.

    Pass ``name`` to create this event's named landing page in the Settings list.
    If the event already has a named page, switching templates updates that page
    and keeps the existing name unless ``name`` is provided.
    """
    from apps.landing_pages.models import LandingPage

    if getattr(event, "workspace", None):
        ensure_workspace_default_landing_page(event.workspace)

    templates = LandingPage.objects.filter(
        workspace_id=event.workspace_id,
        event__isnull=True,
    )
    lp = None
    if template_id:
        lp = templates.filter(id=str(template_id)).first()
    if not lp:
        lp = templates.filter(is_default=True).first()

    if lp and isinstance(lp.schema, dict) and lp.schema.get("sections"):
        doc = copy.deepcopy(lp.schema)
        event.landing_page_template_id = lp.id
    elif lp and lp.schema:
        doc = copy.deepcopy(lp.schema)
        event.landing_page_template_id = lp.id
    else:
        doc = default_landing_schema()
        event.landing_page_template_id = lp.id if lp else None

    doc = hydrate_landing_document_from_event(event, doc, overwrite=True)

    reg_form_id = form_id_from_landing_document(doc) or ""
    if not reg_form_id and event.workspace_id:
        reg_form_id = _default_workspace_registration_form_id(event.workspace_id) or ""
    if reg_form_id:
        _sync_form_ids_in_document(doc, reg_form_id)

    event.landing_document = doc
    welcome = (getattr(event, "description", None) or "").strip()

    landing_settings = (
        copy.deepcopy(event.landing_page)
        if isinstance(event.landing_page, dict)
        else {}
    )
    landing_settings["enabled"] = True
    landing_settings.setdefault("show_attendee_list", True)
    landing_settings.setdefault("show_view_count", True)
    if reg_form_id:
        landing_settings["registration_form_id"] = reg_form_id
    if welcome:
        landing_settings.setdefault("welcome_message", welcome[:2000])

    share_utm = doc.get("share_utm") if isinstance(doc.get("share_utm"), dict) else None
    if share_utm:
        landing_settings["share_utm"] = share_utm

    event.landing_page = landing_settings

    update_fields = [
        "landing_page_template",
        "landing_document",
        "landing_page",
        "updated_at",
    ]
    event.save(update_fields=update_fields)

    existing_copy = _owned_landing_page(event)
    if name is not None or existing_copy is not None:
        page = upsert_event_owned_landing_page(
            event,
            event.landing_document,
            name=name,
            created_by=created_by,
        )
        event.owned_landing_page = page
    return True


def _event_has_landing_layout(event) -> bool:
    doc = event.landing_document if isinstance(event.landing_document, dict) else {}
    sections = doc.get("sections")
    return isinstance(sections, list) and len(sections) > 0


def sync_published_landing_template_to_events(landing_page) -> int:
    """
    Seed published workspace templates onto events that still have no layout.

    Events that already have a landing page keep their own copy. Publishing a
    Settings template never overwrites those pages.
    """
    from apps.events.models.event import Event
    from apps.landing_pages.models import LandingPageStatus

    if getattr(landing_page, "event_id", None):
        return 0
    if landing_page.status != LandingPageStatus.PUBLISHED:
        return 0
    schema = landing_page.schema if isinstance(landing_page.schema, dict) else {}
    if not schema.get("sections"):
        return 0

    workspace_id = landing_page.workspace_id
    template_id = str(landing_page.id)
    updated = 0

    qs = Event.objects.filter(workspace_id=workspace_id)
    if not landing_page.is_default:
        qs = qs.filter(landing_page_template_id=landing_page.id)

    for event in qs.iterator():
        if _event_has_landing_layout(event):
            continue
        apply_landing_template_to_event(event, template_id=template_id)
        updated += 1

    return updated


def seed_event_landing_from_workspace_default(event) -> bool:
    """Apply workspace default landing template on event create."""
    return apply_landing_template_to_event(event, template_id=None)


DEFAULT_LANDING_PAGE_NAME = "Meeting Accelerator"


def ensure_event_landing_template_link(event) -> bool:
    """Link the workspace default template when an event page has no FK."""
    if getattr(event, "landing_page_template_id", None):
        return False
    workspace = getattr(event, "workspace", None)
    if workspace is None and getattr(event, "workspace_id", None):
        from apps.workspaces.models import Workspace

        workspace = Workspace.objects.filter(id=event.workspace_id).first()
    if workspace is None:
        return False
    default_lp, _ = ensure_workspace_default_landing_page(workspace)
    if default_lp is None:
        from apps.landing_pages.models import LandingPage

        default_lp = (
            LandingPage.objects.filter(
                workspace_id=event.workspace_id,
                is_default=True,
                event__isnull=True,
            ).first()
            or LandingPage.objects.filter(
                workspace_id=event.workspace_id,
                event__isnull=True,
            ).first()
        )
    if default_lp is None:
        return False
    event.landing_page_template_id = default_lp.id
    event.save(update_fields=["landing_page_template", "updated_at"])
    return True


def ensure_workspace_default_landing_page(workspace, *, created_by=None):
    """
    Create any missing published built-in landing templates for a workspace.
    Idempotent — existing templates are left alone aside from retiring
    Registration form sections and one-off template layouts.
    """
    from django.db import transaction
    from apps.landing_pages.models import LandingPage, LandingPageStatus
    from .landing_templates import (
        BUILTIN_LANDING_TEMPLATES,
        builtin_landing_schema,
        migrate_retired_landing_sections,
    )

    with transaction.atomic():
        existing_names = set(
            LandingPage.objects.filter(
                workspace=workspace,
                event__isnull=True,
            ).values_list("name", flat=True)
        )
        site_title = (getattr(workspace, "name", None) or "").strip()
        created: list[LandingPage] = []
        default_lp = None

        for lp in LandingPage.objects.filter(workspace=workspace):
            schema = copy.deepcopy(lp.schema) if isinstance(lp.schema, dict) else {}
            if migrate_retired_landing_sections(schema):
                lp.schema = schema
                lp.save(update_fields=["schema", "updated_at"])

        for key, spec in BUILTIN_LANDING_TEMPLATES.items():
            name = spec["name"]
            if name in existing_names:
                continue
            schema = builtin_landing_schema(key)
            if site_title:
                branding = schema.setdefault("branding", {})
                if isinstance(branding, dict):
                    branding["site_title"] = site_title[:48]

            lp = LandingPage.objects.create(
                workspace=workspace,
                name=name,
                description=spec.get("description", ""),
                is_default=bool(spec.get("is_default")) and not existing_names,
                status=LandingPageStatus.PUBLISHED,
                schema=schema,
                created_by=created_by,
            )
            created.append(lp)
            existing_names.add(name)
            if spec.get("is_default"):
                default_lp = lp

        default_lp = (
            LandingPage.objects.filter(workspace=workspace, is_default=True).first()
            or default_lp
        )
        if default_lp is None:
            meeting = LandingPage.objects.filter(
                workspace=workspace,
                name=DEFAULT_LANDING_PAGE_NAME,
            ).first()
            if meeting:
                meeting.is_default = True
                meeting.save(update_fields=["is_default", "updated_at"])
                default_lp = meeting

        return default_lp, bool(created)
