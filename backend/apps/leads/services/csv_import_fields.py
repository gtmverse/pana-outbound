"""
Lead fields a CSV column can be mapped to, and how a cell becomes a value.

The preview endpoint sends ``field_options()`` to the mapping dialog, so this
list is the one place that decides what an import can fill. Fields the system
sets itself (source, created by, captured/created/updated dates, IP location,
activities) are deliberately absent: a spreadsheet has no business overriding
them.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, time
from typing import Any, Optional

from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime


@dataclass(frozen=True)
class ImportField:
    key: str
    label: str
    section: str
    aliases: tuple[str, ...] = ()
    required: bool = False


# First Name (or Full Name) + Company identify a lead, so they are required;
# email and phone are optional.
IMPORT_FIELDS: tuple[ImportField, ...] = (
    # Contact
    ImportField(
        "email", "Email", "Contact",
        aliases=("email", "email1", "email_1", "mail", "email_address",
                 "primary_email", "email2", "email_2"),
    ),
    ImportField(
        "phone", "Phone", "Contact",
        aliases=("phone", "phone1", "phone_1", "mobile", "contact_number",
                 "number", "primary_phone", "phone2", "phone_2",
                 "phone_number", "mobile_number"),
    ),
    ImportField(
        "first_name", "First Name", "Contact", required=True,
        aliases=("first_name", "firstname", "contactfirstname", "given_name"),
    ),
    ImportField(
        "last_name", "Last Name", "Contact",
        aliases=("last_name", "lastname", "contactlastname", "surname"),
    ),
    ImportField(
        "display_name", "Full Name", "Contact",
        aliases=("display_name", "full_name", "name"),
    ),
    ImportField(
        "whatsapp_phone", "WhatsApp Number", "Contact",
        aliases=("whatsapp", "whatsapp_number", "whatsapp_phone",
                 "whatsapp_no", "whatsapp_mobile"),
    ),
    ImportField(
        "preferred_contact_method", "Preferred Contact Method", "Contact",
        aliases=("preferred_contact_method", "preferred_mode_of_communication",
                 "preferred_contact", "contact_preference", "preferred_channel"),
    ),
    ImportField(
        "consent_given", "Marketing Consent", "Contact",
        aliases=("consent", "consent_given", "marketing_consent", "opt_in",
                 "gdpr_consent", "email_consent"),
    ),
    ImportField(
        "website", "Website", "Contact",
        aliases=("website", "website_url", "company_website", "web_site", "url"),
    ),
    ImportField(
        "linkedin_url", "LinkedIn URL", "Contact",
        aliases=("linkedin", "linkedin_url", "linkedin_profile",
                 "linkedin_profile_url"),
    ),
    ImportField(
        "twitter_url", "Twitter URL", "Contact",
        aliases=("twitter", "twitter_url", "x_url", "twitter_handle",
                 "twitter_profile"),
    ),
    ImportField(
        "instagram_url", "Instagram URL", "Contact",
        aliases=("instagram", "instagram_url", "instagram_handle",
                 "instagram_profile"),
    ),
    ImportField(
        "facebook_url", "Facebook URL", "Contact",
        aliases=("facebook", "facebook_url", "facebook_profile"),
    ),
    # Company
    ImportField(
        "company", "Company", "Company", required=True,
        aliases=("company", "customername", "company_name", "organization"),
    ),
    ImportField(
        "job_title", "Job Title", "Company",
        aliases=("job_title", "title", "role"),
    ),
    ImportField("department", "Department", "Company", aliases=("department", "dept")),
    ImportField("industry", "Industry", "Company", aliases=("industry", "sector", "vertical")),
    ImportField(
        "company_size", "Company Size", "Company",
        aliases=("company_size", "company_size_range", "employee_range",
                 "employees_range"),
    ),
    ImportField(
        "employee_count", "Employee Count", "Company",
        aliases=("employee_count", "employees", "number_of_employees",
                 "no_of_employees", "headcount"),
    ),
    ImportField(
        "annual_revenue", "Annual Revenue", "Company",
        aliases=("annual_revenue", "revenue", "company_revenue"),
    ),
    ImportField(
        "tech_stack", "Tech Stack", "Company",
        aliases=("tech_stack", "technologies", "technology"),
    ),
    # Lead
    ImportField(
        "event_name", "Event", "Lead",
        aliases=("event", "event_name", "eventname", "event_title"),
    ),
    ImportField("status", "Status", "Lead", aliases=("status", "lead_status")),
    ImportField(
        "pana_lifecycle_stage", "Lifecycle", "Lead",
        aliases=("lifecycle", "lifecycle_stage", "lifecycle_status"),
    ),
    ImportField(
        "assigned_to", "Assigned To", "Lead",
        aliases=("assigned_to", "assignee", "owner", "lead_owner",
                 "contact_owner", "sales_rep", "assign_to",
                 "assign_to_sales_rep", "account_owner"),
    ),
    ImportField("lead_score", "Score", "Lead", aliases=("lead_score", "score")),
    ImportField(
        "tags", "Tags", "Lead",
        aliases=("tags", "tag", "custom_tags", "labels"),
    ),
    ImportField(
        "notes", "Notes", "Lead",
        aliases=("notes", "note", "comments", "comment", "remarks"),
    ),
    # Qualification
    ImportField(
        "event_interest_level", "Lead Type", "Qualification",
        aliases=("lead_type", "interest_level", "event_interest_level",
                 "lead_temperature", "temperature"),
    ),
    ImportField(
        "interested_in", "Interested In", "Qualification",
        aliases=("interested_in", "interests", "interested"),
    ),
    ImportField(
        "decision_role", "Decision Role", "Qualification",
        aliases=("decision_role", "buying_role", "decision_maker"),
    ),
    ImportField(
        "deal_budget_range", "Budget", "Qualification",
        aliases=("budget", "deal_budget", "deal_budget_range", "budget_range"),
    ),
    ImportField(
        "purchase_timeline", "Timeline", "Qualification",
        aliases=("timeline", "purchase_timeline", "buying_timeline",
                 "purchase_timeframe", "timeframe"),
    ),
    ImportField(
        "meeting_intent", "Meeting Intent", "Qualification",
        aliases=("meeting_intent", "wants_meeting", "meeting_requested"),
    ),
    ImportField(
        "customer_type", "Customer Type", "Qualification",
        aliases=("customer_type", "account_type"),
    ),
    # Follow-up
    ImportField(
        "next_follow_up_date", "Next Follow-up Date", "Follow-up",
        aliases=("next_follow_up", "next_follow_up_date", "follow_up_date",
                 "next_followup"),
    ),
    ImportField(
        "next_action", "Next Action", "Follow-up",
        aliases=("next_action", "next_step"),
    ),
    ImportField(
        "detailed_next_action", "Detailed Next Action", "Follow-up",
        aliases=("detailed_next_action", "next_action_details",
                 "next_action_detail"),
    ),
    ImportField(
        "follow_up_reminder", "Follow-up Reminder", "Follow-up",
        aliases=("reminder", "follow_up_reminder"),
    ),
    # Location
    ImportField(
        "address", "Address", "Location",
        aliases=("address", "street", "street_address", "address_line_1"),
    ),
    ImportField("city", "City", "Location", aliases=("city", "town")),
    ImportField(
        "state", "State", "Location",
        aliases=("state", "province", "region", "state_province"),
    ),
    ImportField("country", "Country", "Location", aliases=("country", "country_name")),
    # Attribution
    ImportField("utm_source", "UTM Source", "Attribution", aliases=("utm_source",)),
    ImportField("utm_medium", "UTM Medium", "Attribution", aliases=("utm_medium",)),
    ImportField("utm_campaign", "UTM Campaign", "Attribution", aliases=("utm_campaign",)),
    ImportField("utm_content", "UTM Content", "Attribution", aliases=("utm_content",)),
    ImportField("utm_term", "UTM Term", "Attribution", aliases=("utm_term",)),
    ImportField("utm_id", "UTM ID", "Attribution", aliases=("utm_id",)),
    ImportField(
        "utm_creative_format", "Creative Format", "Attribution",
        aliases=("utm_creative_format", "creative_format"),
    ),
    ImportField(
        "utm_marketing_tactic", "Marketing Tactic", "Attribution",
        aliases=("utm_marketing_tactic", "marketing_tactic"),
    ),
    ImportField(
        "referrer", "Referrer", "Attribution",
        aliases=("referrer", "referrer_url", "referral_url", "referer"),
    ),
)

IMPORT_FIELDS_BY_KEY = {f.key: f for f in IMPORT_FIELDS}

# Read with get_field_from_row in csv_import, as before this module existed.
BASE_FIELD_KEYS = (
    "email",
    "phone",
    "first_name",
    "last_name",
    "display_name",
    "company",
    "job_title",
    "event_name",
)

# Stored under raw_payload["attribution"], which is what the table columns read.
ATTRIBUTION_KEYS = (
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_content",
    "utm_term",
    "utm_id",
    "utm_creative_format",
    "utm_marketing_tactic",
    "referrer",
)
# The subset that also has its own column on Lead.
ATTRIBUTION_MODEL_FIELDS = {
    "utm_source": "utm_source",
    "utm_medium": "utm_medium",
    "utm_campaign": "utm_campaign",
    "utm_content": "utm_content",
    "utm_term": "utm_term",
    "referrer": "referrer_url",
}

MAX_WARNINGS = 50

TAG_COLORS = (
    "#EF4444", "#F97316", "#F59E0B", "#10B981", "#14B8A6",
    "#06B6D4", "#3B82F6", "#6366F1", "#8B5CF6", "#EC4899",
)


def field_options() -> list[dict]:
    """Mapping-dialog options, in display order."""
    return [
        {
            "value": f.key,
            "label": f.label,
            "section": f.section,
            "required": f.required,
        }
        for f in IMPORT_FIELDS
    ]


def _norm(value: Any) -> str:
    """Lowercase alphanumerics, keeping + and < so '100k+' and '<$5k' survive."""
    return re.sub(r"[^a-z0-9+<]", "", str(value or "").lower())


# ---------------------------------------------------------------------------
# Choice fields
# ---------------------------------------------------------------------------

def _choice_table(choices, aliases: Optional[dict] = None) -> dict[str, str]:
    """normalized text -> slug, from each slug, its label and any aliases."""
    table: dict[str, str] = {}
    for slug, label in choices:
        for text in (slug, label, str(label).split("(")[0]):
            key = _norm(text)
            if key:
                table.setdefault(key, slug)
    for slug, extra in (aliases or {}).items():
        for text in extra:
            key = _norm(text)
            if key:
                table.setdefault(key, slug)
    return table


def _match_choice(raw: str, table: dict[str, str], *, contains: bool = True) -> Optional[str]:
    """Exact match on slug/label/alias, else the longest option named inside it.

    The fallback is what turns "Schedule Demo Call" into schedule_demo. It
    only accepts one clear winner of four or more characters, so short
    options like "no" never claim a longer value.
    """
    key = _norm(raw)
    if not key:
        return None
    if key in table:
        return table[key]
    if not contains:
        return None
    hits = [(k, slug) for k, slug in table.items() if len(k) >= 4 and k in key]
    if not hits:
        return None
    longest = max(len(k) for k, _ in hits)
    slugs = {slug for k, slug in hits if len(k) == longest}
    return slugs.pop() if len(slugs) == 1 else None


def _build_choice_tables() -> dict[str, dict[str, str]]:
    from apps.leads.follow_up_choices import (
        FOLLOW_UP_REMINDER_CHOICES,
        NEXT_ACTION_CHOICES,
        PREFERRED_CONTACT_METHOD_CHOICES,
    )
    from apps.leads.lifecycle_choices import PANA_LIFECYCLE_STAGE_CHOICES
    from apps.leads.models.lead import Lead
    from apps.leads.qualification_choices import (
        DEAL_BUDGET_CHOICES,
        DECISION_ROLE_CHOICES,
        INTERESTED_IN_CHOICES,
        PURCHASE_TIMELINE_CHOICES,
    )

    def model_choices(name):
        return Lead._meta.get_field(name).choices

    unknown = ("not sure", "not disclosed", "undisclosed", "tbd", "n/a", "na")
    return {
        "company_size": _choice_table(model_choices("company_size")),
        "annual_revenue": _choice_table(model_choices("annual_revenue")),
        "event_interest_level": _choice_table(
            model_choices("event_interest_level"),
            {"cold": ("low",), "warm": ("medium", "med"), "hot": ("high", "very high")},
        ),
        "interested_in": _choice_table(
            INTERESTED_IN_CHOICES,
            {
                "product_demo": ("demo",),
                "pricing": ("price", "quote"),
                "partnership": ("partner",),
                "integration": ("integrations",),
                "more_product_details": ("product details", "more details", "info"),
            },
        ),
        "decision_role": _choice_table(
            DECISION_ROLE_CHOICES,
            {"decision_maker": ("dm", "economic buyer"), "end_user": ("user",)},
        ),
        "deal_budget_range": _choice_table(DEAL_BUDGET_CHOICES, {"unknown": unknown}),
        "purchase_timeline": _choice_table(
            PURCHASE_TIMELINE_CHOICES,
            {
                "immediate": ("immediate", "asap", "now", "urgent"),
                "future": ("later", "next year", "6 plus months"),
                "unknown": unknown,
            },
        ),
        "meeting_intent": _choice_table(
            model_choices("meeting_intent"),
            {"yes": ("y", "true", "1"), "no": ("n", "false", "0"),
             "unknown": ("maybe", *unknown)},
        ),
        "customer_type": _choice_table(
            model_choices("customer_type"),
            {"customer": ("client", "existing customer"), "prospect": ("lead",),
             "unknown": unknown},
        ),
        "preferred_contact_method": _choice_table(
            PREFERRED_CONTACT_METHOD_CHOICES,
            {"email": ("e-mail", "mail"), "phone": ("call", "mobile", "telephone"),
             "whatsapp": ("wa",)},
        ),
        "next_action": _choice_table(
            NEXT_ACTION_CHOICES,
            {
                "schedule_demo": ("demo", "book demo"),
                "meeting": ("schedule meeting",),
                "proposal": ("send proposal", "quote"),
                "no_action": ("none",),
            },
        ),
        "follow_up_reminder": _choice_table(
            FOLLOW_UP_REMINDER_CHOICES,
            {
                "1_day_before": ("1 day", "one day before", "day before"),
                "1_hour_before": ("1 hour", "one hour before", "hour before"),
                "3_days_before": ("3 days", "three days before"),
                "none": ("no reminder",),
            },
        ),
        "pana_lifecycle_stage": _choice_table(
            PANA_LIFECYCLE_STAGE_CHOICES,
            {
                "contact": ("subscriber",),
                "lead": ("mql", "marketing qualified lead", "sql",
                         "sales qualified lead"),
                "demo_booked": ("demo", "demo scheduled"),
                "opportunity": ("pipeline", "opp"),
                "customer": ("client", "closed won", "won", "evangelist"),
            },
        ),
    }


# ---------------------------------------------------------------------------
# Ranges: "51-200", "$5M-$10M", "0-3 months" -> the bucket that holds them
# ---------------------------------------------------------------------------

_AMOUNT_RE = re.compile(
    r"(\d+(?:\.\d+)?)\s*(thousand|million|billion|mn|bn|k|m|b)?(?![a-z])"
)
_MULTIPLIERS = {
    "k": 1e3, "thousand": 1e3,
    "m": 1e6, "mn": 1e6, "million": 1e6,
    "b": 1e9, "bn": 1e9, "billion": 1e9,
}
_OPEN_UPPER_WORDS = ("under", "less than", "below", "up to", "upto")
_OPEN_LOWER_WORDS = ("over", "above", "more than")


def _representative_amount(raw: str) -> Optional[float]:
    """One number standing for a value or range: midpoint of a range, just
    past the bound of an open range ("500+"), just under a cap ("<$5k")."""
    text = raw.lower().replace(",", "")
    found = _AMOUNT_RE.findall(text)
    if not found:
        return None
    # "$10-25K": a unit on the last number applies to the earlier ones too.
    last_unit = found[-1][1]
    amounts = [
        float(num) * _MULTIPLIERS.get(unit or last_unit, 1.0)
        for num, unit in found
    ]
    stripped = text.strip()
    if "+" in text or any(w in text for w in _OPEN_LOWER_WORDS):
        return amounts[0] + 1
    if stripped.startswith("<") or any(w in text for w in _OPEN_UPPER_WORDS):
        return amounts[0] - 1
    if len(amounts) >= 2:
        return (amounts[0] + amounts[1]) / 2
    return amounts[0]


def _bucket(value: float, buckets: tuple[tuple[float, str], ...], top: str) -> str:
    for ceiling, slug in buckets:
        if value <= ceiling:
            return slug
    return top


_COMPANY_SIZE_BUCKETS = ((10, "startup"), (50, "smb"), (500, "mid_market"))
_REVENUE_BUCKETS = ((1e6 - 1, "under_1m"), (1e7, "1m_10m"), (5e7, "10m_50m"))
_BUDGET_BUCKETS = (
    (5e3 - 1, "under_5k"), (2e4, "5k_20k"), (5e4, "20k_50k"), (1e5, "50k_100k"),
)

_DURATION_RE = re.compile(
    r"(\d+(?:\.\d+)?)?\s*\+?\s*(?:-|to)?\s*(\d+(?:\.\d+)?)?\s*\+?\s*"
    r"(?<![a-z])(days?|weeks?|wks?|months?|mos?|quarters?|years?|yrs?)(?![a-z])"
)
_DAYS_PER_UNIT = {"d": 1, "w": 7, "m": 30, "q": 90, "y": 365}
_TIMELINE_BUCKETS = (
    (0, "immediate"), (30, "0_30_days"), (90, "1_3_months"), (180, "3_6_months"),
)


def _timeline_from_duration(raw: str) -> Optional[str]:
    text = raw.lower()
    match = next(
        (m for m in _DURATION_RE.finditer(text) if m.group(1) or m.group(2)),
        None,
    )
    if not match:
        return None
    numbers = [float(n) for n in (match.group(1), match.group(2)) if n]
    per_unit = _DAYS_PER_UNIT[match.group(3)[0]]
    if "+" in text or any(w in text for w in _OPEN_LOWER_WORDS):
        days = numbers[-1] * per_unit + 1
    elif text.strip().startswith("<") or any(w in text for w in _OPEN_UPPER_WORDS):
        days = numbers[-1] * per_unit - 1
    else:
        days = sum(numbers) / len(numbers) * per_unit
    return _bucket(days, _TIMELINE_BUCKETS, "future")


# ---------------------------------------------------------------------------
# Other value shapes
# ---------------------------------------------------------------------------

_TRUE_VALUES = frozenset({
    "1", "true", "yes", "y", "x", "checked", "optedin", "optin", "granted",
    "given", "subscribed", "consented", "agreed", "accepted",
})
_FALSE_VALUES = frozenset({
    "0", "false", "no", "n", "unchecked", "optedout", "optout", "unsubscribed",
    "declined", "denied", "notgiven",
})


def _parse_bool(raw: str) -> Optional[bool]:
    key = _norm(raw)
    if key in _TRUE_VALUES:
        return True
    if key in _FALSE_VALUES:
        return False
    return None


_TEXT_DATE_FORMATS = (
    "%d %b %Y", "%d %B %Y", "%b %d %Y", "%B %d %Y", "%b %d, %Y", "%B %d, %Y",
    "%d-%b-%Y", "%d-%b-%y", "%Y/%m/%d",
)
_NUMERIC_DATE_RE = re.compile(r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$")


def _parse_follow_up(raw: str) -> Optional[datetime]:
    """ISO first; "02/10/2026" only when the day can't be mistaken for the month."""
    text = raw.strip()
    try:
        parsed = parse_datetime(text)
        day = None if parsed else parse_date(text)
    except ValueError:  # well-formed but impossible, e.g. 2026-02-30
        return None
    if parsed is None:
        if day is None:
            for fmt in _TEXT_DATE_FORMATS:
                try:
                    day = datetime.strptime(text, fmt).date()
                    break
                except ValueError:
                    continue
        if day is None:
            numeric = _NUMERIC_DATE_RE.match(text)
            if numeric:
                a, b, year = (int(g) for g in numeric.groups())
                if a > 12 >= b:
                    month, dom = b, a
                elif b > 12 >= a or a == b:
                    month, dom = a, b
                else:
                    return None  # 03/04/2026 — March or April? Don't guess.
                try:
                    day = datetime(year, month, dom).date()
                except ValueError:
                    return None
        if day is None:
            return None
        parsed = datetime.combine(day, time.min)
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed)
    return parsed


def _parse_int(raw: str) -> Optional[int]:
    text = raw.strip().rstrip("%").replace(",", "")
    try:
        return int(round(float(text)))
    except ValueError:
        return None


def _parse_count(raw: str) -> Optional[int]:
    """A single head count such as "1,200" or "1.2k". Ranges ("51-200") and
    open ends ("500+") aren't counts — they belong in Company Size."""
    count = _parse_int(raw)
    if count is not None:
        return count
    text = raw.lower().replace(",", "")
    found = _AMOUNT_RE.findall(text)
    if len(found) != 1 or any(ch in text for ch in "+<-"):
        return None
    num, unit = found[0]
    return int(float(num) * _MULTIPLIERS.get(unit, 1.0))


def _social_url(key: str, raw: str) -> str:
    from apps.leads.validators import normalize_lead_website

    text = raw.strip()
    handle = re.fullmatch(r"@([A-Za-z0-9_.]+)", text)
    if handle and key == "twitter_url":
        text = f"https://twitter.com/{handle.group(1)}"
    elif handle and key == "instagram_url":
        text = f"https://instagram.com/{handle.group(1)}"
    return normalize_lead_website(text)


def _split_list(raw: str) -> list[str]:
    seen: dict[str, str] = {}
    for part in re.split(r"[;,|]", raw):
        item = part.strip()
        if item and item.lower() not in seen:
            seen[item.lower()] = item
    return list(seen.values())


# ---------------------------------------------------------------------------
# Row resolution
# ---------------------------------------------------------------------------

@dataclass
class ResolvedRow:
    # Lead model kwargs.
    fields: dict = field(default_factory=dict)
    # Written to the WorkspaceContact after the lead exists.
    lifecycle_stage: str = ""
    # raw_payload["attribution"] for new leads.
    attribution: dict = field(default_factory=dict)


_URL_KEYS = frozenset({
    "website", "linkedin_url", "twitter_url", "instagram_url", "facebook_url",
})
_RANGE_KEYS = frozenset({
    "company_size", "annual_revenue", "deal_budget_range", "purchase_timeline",
})
_PLAIN_CHOICE_KEYS = frozenset({
    "event_interest_level", "decision_role", "meeting_intent", "customer_type",
    "preferred_contact_method", "next_action", "follow_up_reminder",
})
# Where a best-guess "option named inside the value" match is safe. Not for
# options that differ only by a number ("1 day before" sits inside "11 days
# before"), nor yes/no.
_CONTAINS_MATCH_KEYS = frozenset({
    "event_interest_level", "decision_role", "customer_type",
    "preferred_contact_method", "next_action", "interested_in",
})
_TEXT_KEYS = frozenset({
    "whatsapp_phone", "department", "industry", "tech_stack", "address",
    "city", "state", "country", "detailed_next_action",
})


class ImportValueResolver:
    """Turns the mapped cells of each CSV row into lead field values.

    Workspace lookups (statuses, members, tags) load on first use, once per
    import. A value that matches nothing is left empty and counted, so the
    import result can list what was skipped instead of dropping it silently.
    """

    def __init__(self, workspace_id, *, user=None):
        self.workspace_id = workspace_id
        self.user = user
        self._choices: Optional[dict] = None
        self._statuses: Optional[dict] = None
        self._default_status: Optional[str] = None
        self._members: Optional[dict] = None
        self._tags: Optional[dict] = None
        self._skipped: Counter = Counter()

    # -- public ------------------------------------------------------------

    @property
    def default_status(self) -> str:
        if self._default_status is None:
            from apps.leads.services.lead_status_service import get_default_status_slug

            self._default_status = get_default_status_slug(self.workspace_id)
        return self._default_status

    def resolve_row(self, row: dict, mapping: dict) -> ResolvedRow:
        out = ResolvedRow()
        for key, raw in self._mapped_cells(row, mapping).items():
            self._resolve(key, raw, out)
        return out

    def warnings(self) -> list[dict]:
        return [
            {"field": IMPORT_FIELDS_BY_KEY[key].label, "value": value, "rows": count}
            for (key, value), count in self._skipped.most_common(MAX_WARNINGS)
        ]

    # -- internals ---------------------------------------------------------

    @staticmethod
    def _mapped_cells(row: dict, mapping: dict) -> dict[str, str]:
        """First non-empty cell per field, in column order — same rule as
        get_field_from_row when two columns map to one field."""
        cells: dict[str, str] = {}
        for header, key in mapping.items():
            if key in cells or key in BASE_FIELD_KEYS or key not in IMPORT_FIELDS_BY_KEY:
                continue
            value = str(row.get(header) or "").strip()
            if value:
                cells[key] = value
        return cells

    def _skip(self, key: str, raw: str) -> None:
        self._skipped[(key, raw[:80])] += 1

    @staticmethod
    def _clip(key: str, value: str) -> str:
        from apps.leads.models.lead import Lead

        max_length = Lead._meta.get_field(key).max_length
        return value[:max_length] if max_length else value

    def _choice(self, key: str) -> dict[str, str]:
        if self._choices is None:
            self._choices = _build_choice_tables()
        return self._choices[key]

    def _resolve(self, key: str, raw: str, out: ResolvedRow) -> None:
        fields = out.fields

        if key in _TEXT_KEYS:
            fields[key] = self._clip(key, raw)
        elif key in _URL_KEYS:
            url = _social_url(key, raw)
            if url:
                fields[key] = url
            else:
                self._skip(key, raw)
        elif key in _PLAIN_CHOICE_KEYS:
            if key == "decision_role" and _parse_bool(raw) is not None:
                # A yes/no "Decision maker" column.
                if _parse_bool(raw):
                    fields["decision_role"] = "decision_maker"
                    fields["decision_maker"] = True
                return
            slug = _match_choice(
                raw, self._choice(key), contains=key in _CONTAINS_MATCH_KEYS
            )
            if slug:
                fields[key] = slug
                if key == "decision_role":
                    fields["decision_maker"] = slug == "decision_maker"
            else:
                self._skip(key, raw)
        elif key in _RANGE_KEYS:
            slug = self._range_choice(key, raw)
            if slug:
                fields[key] = slug
            else:
                self._skip(key, raw)
        elif key == "interested_in":
            slugs, unknown = [], []
            for part in _split_list(raw):
                slug = _match_choice(part, self._choice(key))
                if slug and slug not in slugs:
                    slugs.append(slug)
                elif not slug:
                    unknown.append(part)
            if slugs:
                fields[key] = slugs
            for part in unknown:
                self._skip(key, part)
        elif key == "consent_given":
            given = _parse_bool(raw)
            if given is None:
                self._skip(key, raw)
            elif given:
                # Import records consent; it never withdraws it (see
                # whatsapp.services.consent.record_bulk_consent).
                fields["consent_given"] = True
                fields["consent_at"] = timezone.now()
        elif key == "lead_score":
            score = _parse_int(raw)
            if score is not None and 0 <= score <= 100:
                fields[key] = score
            else:
                self._skip(key, raw)
        elif key == "employee_count":
            count = _parse_count(raw)
            if count is not None and count >= 0:
                fields[key] = count
            else:
                self._skip(key, raw)
        elif key == "next_follow_up_date":
            when = _parse_follow_up(raw)
            if when:
                fields[key] = when
            else:
                self._skip(key, raw)
        elif key == "status":
            slug = self._status(raw)
            if slug:
                fields[key] = slug
            else:
                self._skip(key, raw)
        elif key == "pana_lifecycle_stage":
            stage = _match_choice(raw, self._choice(key), contains=False)
            if stage:
                out.lifecycle_stage = stage
            else:
                self._skip(key, raw)
        elif key == "assigned_to":
            member = self._member(raw)
            if member:
                fields[key] = member
            else:
                self._skip(key, raw)
        elif key == "tags":
            tags = [self._tag(title) for title in _split_list(raw)]
            if tags:
                fields[key] = tags
        elif key == "notes":
            fields[key] = raw
        elif key in ATTRIBUTION_KEYS:
            out.attribution[key] = raw[:2048]
            model_field = ATTRIBUTION_MODEL_FIELDS.get(key)
            if model_field == "referrer_url":
                url = _social_url("referrer", raw)
                if url:
                    fields[model_field] = url[:1000]
            elif model_field:
                fields[model_field] = self._clip(model_field, raw)

    def _range_choice(self, key: str, raw: str) -> Optional[str]:
        slug = _match_choice(raw, self._choice(key), contains=False)
        if slug:
            return slug
        if key == "purchase_timeline":
            return _timeline_from_duration(raw)
        amount = _representative_amount(raw)
        if amount is None:
            return None
        if key == "company_size":
            return _bucket(amount, _COMPANY_SIZE_BUCKETS, "enterprise")
        if key == "annual_revenue":
            return _bucket(amount, _REVENUE_BUCKETS, "50m_plus")
        return _bucket(amount, _BUDGET_BUCKETS, "100k_plus")

    def _status(self, raw: str) -> Optional[str]:
        if self._statuses is None:
            from apps.leads.models.lead_status import LeadStatus
            from apps.leads.services.lead_status_service import (
                ensure_workspace_lead_statuses,
            )

            ensure_workspace_lead_statuses(self.workspace_id)
            self._statuses = {}
            for slug, name in LeadStatus.objects.filter(
                workspace_id=self.workspace_id, is_active=True
            ).values_list("slug", "name"):
                self._statuses.setdefault(_norm(slug), slug)
                self._statuses.setdefault(_norm(name), slug)
        return self._statuses.get(_norm(raw))

    def _member(self, raw: str):
        """Workspace member by email, user id or exact name. A name two
        members share matches neither."""
        if self._members is None:
            from apps.leads.services.lead_assignee import (
                active_workspace_member_queryset,
            )

            self._members = {}
            ambiguous: set[str] = set()
            for membership in active_workspace_member_queryset(
                self.workspace_id
            ).select_related("user"):
                user = membership.user
                if not user:
                    continue
                self._members[str(user.id)] = user
                if user.email:
                    self._members[user.email.strip().lower()] = user
                name = " ".join((user.name or "").split()).lower()
                if name:
                    if name in self._members and self._members[name] != user:
                        ambiguous.add(name)
                    self._members[name] = user
            for name in ambiguous:
                self._members.pop(name, None)
        text = raw.strip()
        return (
            self._members.get(text)
            or self._members.get(text.lower())
            or self._members.get(" ".join(text.split()).lower())
        )

    def _tag(self, title: str) -> dict:
        """Workspace (or system) tag with this title; created when missing so
        the import's tags show up in the tag picker like any other."""
        from django.db.models import Q

        from apps.tags.models import Tag

        if self._tags is None:
            self._tags = {}
            for tag in Tag.objects.filter(
                Q(workspace_id=self.workspace_id)
                | Q(is_system_default=True, workspace__isnull=True)
            ).order_by("-is_system_default", "created_at"):
                self._tags.setdefault(tag.title.strip().lower(), tag)
        title = title[:255]
        tag = self._tags.get(title.lower())
        if tag is None:
            color = TAG_COLORS[sum(map(ord, title.lower())) % len(TAG_COLORS)]
            tag, _ = Tag.objects.get_or_create(
                workspace_id=self.workspace_id,
                title=title,
                defaults={"color": color, "created_by": self.user},
            )
            self._tags[title.lower()] = tag
        return {"tag_id": str(tag.tag_id), "title": tag.title, "color": tag.color}
