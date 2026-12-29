"""One segment's audience and results, for its Leads and Progress tabs.

Everything is counted from the segment's prospects (CampaignLead) and, once a
prospect is unlocked, its Lead and company Account. Prospects that were never
unlocked only have the masked search row, so they count as people but not
towards a company, country or size.
"""

from __future__ import annotations

from collections import Counter, defaultdict

from django.db.models import Count, OuterRef, Q, Subquery

from apps.leads.models import Lead
from apps.outbound.models import Account, AutopilotCampaign, CampaignLead

Stage = CampaignLead.Stage

# Size bands shown on the breakdown, smallest first.
SIZE_BANDS = [
    (10, "1–10"),
    (50, "11–50"),
    (200, "51–200"),
    (1000, "201–1,000"),
    (5000, "1,001–5,000"),
    (None, "5,000+"),
]
UNKNOWN = "Unknown"

# Stages where at least one email has gone out.
CONTACTED = {
    Stage.ENROLLED, Stage.FINISHED, Stage.REPLIED, Stage.INTERESTED,
    Stage.MEETING, Stage.NOT_INTERESTED, Stage.BOUNCED, Stage.UNSUBSCRIBED,
}
REPLIED = {Stage.REPLIED, Stage.INTERESTED, Stage.MEETING, Stage.NOT_INTERESTED}
HOT = {Stage.INTERESTED, Stage.MEETING}
# Found but not yet checked for an address.
CHECKING = {Stage.SOURCED, Stage.LOCKED, Stage.ENRICHED}

# Job-title groups for "Who replies": first match wins.
TITLE_GROUPS = [
    ("Founder", ("founder", "co-founder", "cofounder", "owner")),
    ("CEO / President", ("ceo", "chief executive", "president", "managing director")),
    ("Marketing", ("marketing", "cmo", "growth", "brand", "content", "demand")),
    ("Sales", ("sales", "revenue", "cro", "business development", "account executive")),
    ("Engineering / Product", ("cto", "engineer", "technology", "product", "developer", "technical")),
    ("Operations", ("coo", "operations", "ops")),
    ("Finance", ("cfo", "finance", "financial")),
]


def size_band(employees: int | None) -> str:
    if not employees:
        return UNKNOWN
    for top, label in SIZE_BANDS:
        if top is None or employees <= top:
            return label
    return UNKNOWN


def title_group(title: str) -> str:
    t = (title or "").lower()
    if not t:
        return UNKNOWN
    for label, words in TITLE_GROUPS:
        if any(w in t for w in words):
            return label
    return "Other"


def _reach(stage: str, email: str, email_status: str) -> str:
    """emailable | unusable | checking."""
    if stage in CHECKING:
        return "checking"
    if stage in (Stage.BOUNCED, Stage.FAILED) or email_status == "invalid":
        return "unusable"
    if stage in (Stage.SKIPPED, Stage.EXCLUDED, Stage.UNSUBSCRIBED) and not email:
        return "unusable"
    if email:
        return "emailable"
    # Verified, drafted or later with no address on file.
    return "unusable" if stage not in (Stage.VERIFIED,) else "checking"


def _ordered(counter: Counter, order: list[str] | None = None) -> list[dict]:
    rows = [{"key": k, "count": n} for k, n in counter.items() if n]
    if order:
        rank = {k: i for i, k in enumerate(order + [UNKNOWN])}
        rows.sort(key=lambda r: rank.get(r["key"], len(rank)))
    else:
        rows.sort(key=lambda r: (r["key"] == UNKNOWN, -r["count"]))
    return rows


def _reply_rows(groups: dict[str, list[int]], order: list[str] | None = None, limit: int = 8) -> list[dict]:
    """[{key, contacted, replied, hot}] for groups with someone contacted."""
    rows = [
        {"key": k, "contacted": c, "replied": r, "hot": h}
        for k, (c, r, h) in groups.items()
        if c
    ]
    if order:
        rank = {k: i for i, k in enumerate(order + [UNKNOWN])}
        rows.sort(key=lambda r: rank.get(r["key"], len(rank)))
    else:
        rows.sort(key=lambda r: (r["key"] in (UNKNOWN, "Other"), -r["contacted"]))
    return rows[:limit]


def insights(campaign: AutopilotCampaign) -> dict:
    rows = CampaignLead.objects.filter(campaign=campaign).values_list(
        "stage",
        "lead__email",
        "lead__email_status",
        "lead__job_title",
        "lead__country",
        "lead__employee_count",
        "lead__account_id",
        "lead__account__country",
        "lead__account__employee_count",
        "preview__title",
    )

    people = 0
    accounts_seen: dict = {}
    geography: Counter = Counter()
    reach = Counter({"emailable": 0, "unusable": 0, "checking": 0})
    by_country: dict[str, list[int]] = defaultdict(lambda: [0, 0, 0])
    by_size: dict[str, list[int]] = defaultdict(lambda: [0, 0, 0])
    by_title: dict[str, list[int]] = defaultdict(lambda: [0, 0, 0])

    for stage, email, status, job_title, lead_country, lead_emp, account_id, acc_country, acc_emp, preview_title in rows:
        people += 1
        country = (acc_country or lead_country or "").strip() or UNKNOWN
        band = size_band(acc_emp or lead_emp)
        if account_id or lead_country:
            geography[country] += 1
        if account_id and account_id not in accounts_seen:
            accounts_seen[account_id] = band
        reach[_reach(stage, email or "", status or "")] += 1

        if stage in CONTACTED:
            replied = stage in REPLIED
            hot = stage in HOT
            for groups, key in (
                (by_country, country),
                (by_size, band),
                (by_title, title_group(job_title or preview_title or "")),
            ):
                g = groups[key]
                g[0] += 1
                g[1] += int(replied)
                g[2] += int(hot)

    sizes = Counter(accounts_seen.values())
    order = [label for _, label in SIZE_BANDS]
    return {
        "seller": _seller(campaign),
        "people": people,
        "companies": len(accounts_seen),
        "geography": _ordered(geography)[:8],
        "company_size": _ordered(sizes, order),
        "reach": dict(reach),
        "replies": {
            "country": _reply_rows(by_country),
            "company_size": _reply_rows(by_size, order),
            "title": _reply_rows(by_title),
        },
    }


def _seller(campaign: AutopilotCampaign) -> dict:
    """The company Quill writes this segment as (what the Campaign tab shows as the offer)."""
    from apps.outbound.services.autopilot import campaign_profile

    profile = campaign_profile(campaign) or {}
    return {
        "company_name": profile.get("company_name", ""),
        "offering": profile.get("offering", "") or profile.get("summary", ""),
        # True when it comes from the website's setup run, not the workspace profile.
        "from_project": campaign.autostart_jobs.exclude(company={}).exists(),
    }


def companies(campaign: AutopilotCampaign, q: str = ""):
    """The segment's companies with how many of its people work there."""
    in_segment = Q(contacts__campaign_memberships__campaign=campaign)
    ids = Account.objects.filter(in_segment, workspace_id=campaign.workspace_id).values("id")
    qs = (
        Account.objects.filter(id__in=ids)
        .annotate(
            people=Count("contacts__campaign_memberships", filter=in_segment, distinct=True),
            # When the company has no country, show where its people are.
            people_country=Subquery(
                Lead.objects.filter(account=OuterRef("pk")).exclude(country="").values("country")[:1]
            ),
        )
        .order_by("-people", "name")
    )
    q = (q or "").strip()
    if q:
        qs = qs.filter(Q(name__icontains=q) | Q(domain__icontains=q) | Q(industry__icontains=q))
    return qs
