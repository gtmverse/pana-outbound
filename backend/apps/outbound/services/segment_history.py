"""What a workspace already runs, so Atlas proposes new segments instead of
the same ones again.

Running autostart (or re-analysing the website) a second time used to give
the same 3 segments, which became duplicate campaigns. Now Atlas is shown the
segments that already have campaigns, with how each did, and anything it
still proposes that copies one of them is dropped.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field

from django.db.models import Count

from apps.outbound.models import ICP, CampaignLead

Stage = CampaignLead.Stage
REPLIED = {Stage.REPLIED, Stage.INTERESTED, Stage.MEETING, Stage.NOT_INTERESTED}
POSITIVE = {Stage.INTERESTED, Stage.MEETING}
REACHED = REPLIED | {Stage.ENROLLED, Stage.FINISHED, Stage.BOUNCED, Stage.UNSUBSCRIBED}
MAX_PAST = 15
MAX_COMPANIES = 5


@dataclass
class PastSegment:
    name: str
    description: str
    filters: dict
    prospects: int = 0
    reached: int = 0
    replied: int = 0
    positive: int = 0
    replied_companies: list[str] = field(default_factory=list)


def used_icps(workspace_id) -> list[ICP]:
    """Segments that have (or had) a campaign: the ones you already run."""
    return list(
        ICP.objects.filter(workspace_id=workspace_id, campaigns__isnull=False)
        .distinct()
        .order_by("-created_at")
    )


def past_segments(workspace_id) -> list[PastSegment]:
    icps = used_icps(workspace_id)[:MAX_PAST]
    if not icps:
        return []
    counts: dict = defaultdict(Counter)
    rows = (
        CampaignLead.objects.filter(campaign__icp__in=icps)
        .values("campaign__icp_id", "stage")
        .annotate(n=Count("id"))
    )
    for row in rows:
        counts[row["campaign__icp_id"]][row["stage"]] += row["n"]
    companies: dict = defaultdict(list)
    replied = CampaignLead.objects.filter(campaign__icp__in=icps, stage__in=REPLIED).values_list(
        "campaign__icp_id", "preview"
    )[:300]
    for icp_id, preview in replied:
        name = ((preview or {}).get("company") or "").strip()
        if name and name not in companies[icp_id] and len(companies[icp_id]) < MAX_COMPANIES:
            companies[icp_id].append(name)
    out = []
    for icp in icps:
        c = counts[icp.id]
        out.append(
            PastSegment(
                name=icp.name,
                description=icp.description or "",
                filters=icp.filters or {},
                prospects=sum(c.values()),
                reached=sum(c[s] for s in REACHED),
                replied=sum(c[s] for s in REPLIED),
                positive=sum(c[s] for s in POSITIVE),
                replied_companies=companies[icp.id],
            )
        )
    return out


def describe(past: list[PastSegment]) -> str:
    """The prompt block: each segment you run, who it targets and how it did."""
    lines = []
    for i, p in enumerate(past, 1):
        f = p.filters
        where = f.get("person_locations") or f.get("organization_locations") or []
        parts = [
            ("titles", (f.get("person_titles") or [])[:6]),
            ("seniority", f.get("person_seniorities") or []),
            ("size", f.get("organization_num_employees_ranges") or []),
            ("industries", (f.get("organization_industries") or [])[:4]),
            ("keywords", (f.get("q_organization_keyword_tags") or [])[:4]),
            ("where", where[:3]),
        ]
        who = "; ".join(f"{k}: {', '.join(v)}" for k, v in parts if v)
        result = f"{p.prospects} prospects, {p.reached} emailed, {p.replied} replied, {p.positive} interested"
        if p.replied_companies:
            result += f" (replies from {', '.join(p.replied_companies)})"
        lines.append(f"{i}. {p.name} | {who or 'no filters'} | {result}")
    return "\n".join(lines)


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()


def _signature(filters: dict) -> tuple:
    def s(key):
        return frozenset(_norm(v) for v in (filters.get(key) or []) if v)

    return (
        s("person_titles"),
        s("person_seniorities"),
        s("organization_num_employees_ranges"),
        s("person_locations") | s("organization_locations"),
        s("organization_industries") | s("q_organization_keyword_tags"),
    )


def is_repeat(name: str, filters: dict, existing: list[ICP]) -> bool:
    """Same name, or the same buyer (titles, seniority, size, place, industry)."""
    key, sig = _norm(name), _signature(filters)
    for icp in existing:
        if key and key == _norm(icp.name):
            return True
        if sig[0] and sig == _signature(icp.filters or {}):
            return True
    return False


def fresh(workspace_id, drafts: list) -> tuple[list, int]:
    """Drop the drafts that copy a segment you already run (or each other)."""
    existing = used_icps(workspace_id)
    kept, repeats = [], 0
    for d in drafts:
        filters = {k: v for k, v in d.filters.model_dump().items() if v}
        if is_repeat(d.name, filters, existing) or is_repeat(
            d.name, filters, [ICP(name=k.name, filters={x: y for x, y in k.filters.model_dump().items() if y}) for k in kept]
        ):
            repeats += 1
            continue
        kept.append(d)
    return kept, repeats
