"""A segment's include / exclude rules, beyond its search filters.

Kept on the ICP:
  exclusions.countries  never email people located in, or at companies based in, these
  exclusions.projects   never email anyone another project (website) already found
  exclusions.lists      never email anyone on these uploaded lists
  includes.projects     email the people another project found, before searching
  includes.lists        email the people on these uploaded lists, before searching
  filters.person_locations is where the search looks ("include US").

Included people are queued on the segment as SOURCED campaign leads:
  "lead:<lead id>"  a prospect we already have (emailed without paying Apollo)
  "li:<handle>"     a LinkedIn profile from a list, looked up in Apollo (paid)
and worked through before the Apollo search (see autopilot._source_included).
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

from django.db.models import Count, Q

from apps.outbound.models import AutopilotCampaign, CampaignLead, ICP, ProspectList, ProspectListEntry

Stage = CampaignLead.Stage

LEAD_PREFIX = "lead:"
LINKEDIN_PREFIX = "li:"
COUNTRY_NOTE = "Outside your target countries ({country} is excluded)."
PROJECT_NOTE = "Already found by {project}, which this segment leaves out."
LIST_NOTE = 'On "{name}", which this segment leaves out.'
# Never re-email these when including another project's people.
NOT_AGAIN = (Stage.UNSUBSCRIBED, Stage.BOUNCED, Stage.EXCLUDED)

_ALIASES = {
    "us": "united states", "usa": "united states", "u.s.": "united states", "u.s.a.": "united states",
    "united states of america": "united states", "america": "united states",
    "uk": "united kingdom", "u.k.": "united kingdom", "great britain": "united kingdom",
    "britain": "united kingdom", "england": "united kingdom", "scotland": "united kingdom",
    "wales": "united kingdom", "northern ireland": "united kingdom", "gb": "united kingdom",
    "uae": "united arab emirates", "u.a.e.": "united arab emirates",
    "holland": "netherlands", "the netherlands": "netherlands",
    "south korea": "south korea", "korea": "south korea", "republic of korea": "south korea",
}
_LINKEDIN_HANDLE = re.compile(r"linkedin\.com/in/([^/?#]+)", re.I)


def country_key(value: str) -> str:
    """ "U.S." / "USA" / "United States" -> "united states"."""
    v = re.sub(r"\s+", " ", (value or "").strip().lower())
    return _ALIASES.get(v, v)


def countries_in(*locations: str) -> set[str]:
    """Country keys a set of location strings could mean ("London, United Kingdom" -> UK)."""
    keys = set()
    for loc in locations:
        if not loc:
            continue
        parts = [p for p in (x.strip() for x in str(loc).split(",")) if p]
        keys.update(country_key(p) for p in parts)
    keys.discard("")
    return keys


def linkedin_handle(url: str) -> str:
    m = _LINKEDIN_HANDLE.search(url or "")
    return m.group(1).strip().lower() if m else ""


def project_key(site: str) -> str:
    from apps.outbound.services.autostart import site_host

    return site_host(site) or (site or "").strip().lower()


def project_campaign_ids(workspace_id, site: str, *, but=None) -> list:
    """Every segment in a project (a website's folder), stopped ones too."""
    from apps.outbound.services.project_overview import _site_of

    key = project_key(site)
    rows = AutopilotCampaign.objects.filter(workspace_id=workspace_id).prefetch_related("autostart_jobs")
    return [c.id for c in rows if c.id != but and _site_of(c) == key]


# ------------------------------------------------------------------ blocking


@dataclass
class Rules:
    countries: set[str] = field(default_factory=set)
    lead_ids: set = field(default_factory=set)
    apollo_ids: set[str] = field(default_factory=set)
    emails: set[str] = field(default_factory=set)
    handles: set[str] = field(default_factory=set)
    # Why a lead/person is out, for the prospect's note: lead id / email / handle -> note.
    notes: dict = field(default_factory=dict)

    def empty(self) -> bool:
        return not (self.countries or self.lead_ids or self.apollo_ids or self.emails or self.handles)


def _rules(campaign: AutopilotCampaign) -> Rules:
    """The segment's exclusions, resolved once per run (cached on the campaign)."""
    cached = getattr(campaign, "_audience_rules", None)
    if cached is not None:
        return cached
    excl = (campaign.icp.exclusions or {}) if campaign.icp_id else {}
    rules = Rules(countries={country_key(c) for c in excl.get("countries") or [] if c})

    for site in excl.get("projects") or []:
        note = PROJECT_NOTE.format(project=project_key(site))
        ids = project_campaign_ids(campaign.workspace_id, site, but=campaign.id)
        rows = CampaignLead.objects.filter(campaign_id__in=ids).values_list(
            "apollo_person_id", "lead_id", "lead__email", "lead__linkedin_url"
        )
        for apollo_id, lead_id, email, linkedin in rows:
            _remember(rules, note, apollo_id=apollo_id, lead_id=lead_id, email=email, linkedin=linkedin)

    list_ids = [x for x in excl.get("lists") or [] if x]
    if list_ids:
        names = dict(ProspectList.objects.filter(id__in=list_ids, workspace_id=campaign.workspace_id).values_list("id", "name"))
        rows = ProspectListEntry.objects.filter(prospect_list_id__in=names).values_list(
            "prospect_list_id", "lead_id", "lead__apollo_person_id", "email", "linkedin_url"
        )
        for list_id, lead_id, apollo_id, email, linkedin in rows:
            _remember(rules, LIST_NOTE.format(name=names[list_id]), apollo_id=apollo_id, lead_id=lead_id, email=email, linkedin=linkedin)

    campaign._audience_rules = rules
    return rules


def _remember(rules: Rules, note: str, *, apollo_id="", lead_id=None, email="", linkedin=""):
    if apollo_id and ":" not in apollo_id:
        rules.apollo_ids.add(apollo_id)
        rules.notes.setdefault(apollo_id, note)
    if lead_id:
        rules.lead_ids.add(lead_id)
        rules.notes.setdefault(lead_id, note)
    if email:
        e = email.strip().lower()
        rules.emails.add(e)
        rules.notes.setdefault(e, note)
    handle = linkedin_handle(linkedin or "")
    if handle:
        rules.handles.add(handle)
        rules.notes.setdefault(handle, note)


def _country_note(rules: Rules, *locations: str) -> str:
    hit = rules.countries & countries_in(*locations)
    return COUNTRY_NOTE.format(country=next(iter(hit)).title()) if hit else ""


def blocked_person(campaign: AutopilotCampaign, person: dict) -> str:
    """Why a search result is left out (checked before paying to unlock), or ""."""
    rules = _rules(campaign)
    if rules.empty():
        return ""
    org = person.get("organization") or {}
    note = _country_note(rules, person.get("country"), person.get("state"), org.get("country"))
    if note:
        return note
    apollo_id = str(person.get("id") or "")
    if apollo_id in rules.apollo_ids:
        return rules.notes[apollo_id]
    email = (person.get("email") or "").strip().lower()
    if email and email in rules.emails:
        return rules.notes[email]
    handle = linkedin_handle(person.get("linkedin_url") or "")
    if handle and handle in rules.handles:
        return rules.notes[handle]
    return ""


def blocked_lead(campaign: AutopilotCampaign, lead) -> str:
    """Why a prospect is left out of this segment, or ""."""
    rules = _rules(campaign)
    if rules.empty() or lead is None:
        return ""
    account = getattr(lead, "account", None)
    note = _country_note(rules, lead.country, getattr(account, "country", ""))
    if note:
        return note
    if lead.id in rules.lead_ids:
        return rules.notes[lead.id]
    if lead.apollo_person_id and lead.apollo_person_id in rules.apollo_ids:
        return rules.notes[lead.apollo_person_id]
    email = (lead.email or "").strip().lower()
    if email and email in rules.emails:
        return rules.notes[email]
    handle = linkedin_handle(lead.linkedin_url or "")
    if handle and handle in rules.handles:
        return rules.notes[handle]
    return ""


# ------------------------------------------------------------------ including


def queue_includes(campaign: AutopilotCampaign) -> int:
    """Add the people this segment includes (other projects, uploaded lists)
    that are not on it yet. Returns how many were queued."""
    inc = (campaign.icp.includes or {}) if campaign.icp_id else {}
    projects, list_ids = inc.get("projects") or [], [x for x in inc.get("lists") or [] if x]
    if not projects and not list_ids:
        return 0
    have = set(campaign.campaign_leads.values_list("apollo_person_id", flat=True))
    have_leads = set(campaign.campaign_leads.exclude(lead=None).values_list("lead_id", flat=True))
    rows: list[CampaignLead] = []

    def add_lead(lead_id, name, title, company, origin):
        key = f"{LEAD_PREFIX}{lead_id}"
        if lead_id in have_leads or key in have:
            return
        have_leads.add(lead_id)
        have.add(key)
        rows.append(CampaignLead(
            campaign=campaign, lead_id=lead_id, apollo_person_id=key, stage=Stage.SOURCED,
            preview={"first_name": name, "title": title, "company": company, "included_from": origin},
        ))

    for site in projects:
        origin = project_key(site)
        ids = project_campaign_ids(campaign.workspace_id, site, but=campaign.id)
        found = (
            CampaignLead.objects.filter(campaign_id__in=ids, lead__isnull=False)
            .exclude(stage__in=NOT_AGAIN)
            .values_list("lead_id", "lead__first_name", "lead__job_title", "lead__company")
            .order_by("created_at")
        )
        for lead_id, first, title, company in found:
            add_lead(lead_id, first or "", title or "", company or "", origin)

    if list_ids:
        names = dict(ProspectList.objects.filter(id__in=list_ids, workspace_id=campaign.workspace_id).values_list("id", "name"))
        entries = ProspectListEntry.objects.filter(prospect_list_id__in=names).select_related("lead").order_by("id")
        for e in entries:
            origin = names[e.prospect_list_id]
            if e.lead_id:
                add_lead(e.lead_id, e.lead.first_name if e.lead else e.name, getattr(e.lead, "job_title", "") or "", e.company, origin)
                continue
            handle = linkedin_handle(e.linkedin_url)
            key = f"{LINKEDIN_PREFIX}{handle}"
            if not handle or key in have:
                continue
            have.add(key)
            rows.append(CampaignLead(
                campaign=campaign, apollo_person_id=key[:64], stage=Stage.SOURCED,
                preview={"name": e.name, "first_name": (e.name or "").split(" ")[0], "company": e.company,
                         "profile_url": e.linkedin_url, "linkedin_url": e.linkedin_url,
                         "included_from": origin, "list_tag": origin},
            ))
    CampaignLead.objects.bulk_create(rows, ignore_conflicts=True, batch_size=1000)
    return len(rows)


def has_queue(campaign: AutopilotCampaign) -> bool:
    """People waiting to be worked: included ones, or a list's LinkedIn profiles."""
    return campaign.campaign_leads.filter(
        Q(apollo_person_id__startswith=LEAD_PREFIX) | Q(apollo_person_id__startswith=LINKEDIN_PREFIX),
        stage=Stage.SOURCED,
    ).exists()


# ------------------------------------------------------------------ rules in and out


def clean(exclusions: dict | None, includes: dict | None, workspace_id) -> tuple[dict, dict]:
    """Keep only known keys; list ids must be this workspace's lists."""
    excl, inc = dict(exclusions or {}), dict(includes or {})

    def strs(v, limit=200):
        out = []
        for x in v or []:
            x = str(x).strip()
            if x and x not in out:
                out.append(x[:255])
        return out[:limit]

    mine = {str(i) for i in ProspectList.objects.filter(workspace_id=workspace_id).values_list("id", flat=True)}
    excl["countries"] = strs(excl.get("countries"), 50)
    excl["projects"] = [project_key(p) for p in strs(excl.get("projects"), 50)]
    excl["lists"] = [x for x in strs(excl.get("lists"), 50) if x in mine]
    inc = {
        "projects": [project_key(p) for p in strs(inc.get("projects"), 50)],
        "lists": [x for x in strs(inc.get("lists"), 50) if x in mine],
    }
    return excl, inc


def merge(old: dict | None, new: dict | None) -> dict:
    """Two sets of prompt rules as one (lists are unioned)."""
    old, new = old or {}, new or {}
    out = {"countries": list(dict.fromkeys([*(old.get("countries") or []), *(new.get("countries") or [])]))}
    for part in ("exclusions", "includes"):
        a, b = old.get(part) or {}, new.get(part) or {}
        out[part] = {k: list(dict.fromkeys([*(a.get(k) or []), *(b.get(k) or [])])) for k in {*a, *b}}
    return out


def apply(icp: ICP, rules: dict | None) -> ICP:
    """Merge rules ({exclusions, includes, countries}) from a prompt into an ICP.
    "countries" are where to look (include), added to the search."""
    rules = rules or {}
    if not any(rules.get(k) for k in ("exclusions", "includes", "countries")):
        return icp
    excl = dict(icp.exclusions or {})
    for k, v in (rules.get("exclusions") or {}).items():
        excl[k] = list(dict.fromkeys([*(excl.get(k) or []), *(v or [])]))
    inc = dict(icp.includes or {})
    for k, v in (rules.get("includes") or {}).items():
        inc[k] = list(dict.fromkeys([*(inc.get(k) or []), *(v or [])]))
    icp.exclusions, icp.includes = clean(excl, inc, icp.workspace_id)
    fields = ["exclusions", "includes", "updated_at"]
    countries = [c for c in rules.get("countries") or [] if c]
    if countries:
        filters = dict(icp.filters or {})
        filters["person_locations"] = countries
        icp.filters = filters
        icp.apollo_next_page, icp.is_exhausted = 1, False
        fields += ["filters", "apollo_next_page", "is_exhausted"]
    icp.save(update_fields=fields)
    return icp


def options(workspace_id) -> dict:
    """What a segment can include or exclude: projects (websites) and uploaded lists."""
    from apps.outbound.services.project_overview import MANUAL, _site_of

    campaigns = AutopilotCampaign.objects.filter(workspace_id=workspace_id).prefetch_related("autostart_jobs")
    site_of = {c.id: _site_of(c) for c in campaigns}
    people = Counter()
    for cid, n in CampaignLead.objects.filter(campaign__workspace_id=workspace_id, lead__isnull=False).values_list("campaign_id").annotate(n=Count("id")):
        people[site_of.get(cid)] += n
    segments = Counter(site_of.values())
    latest = {}
    for c in campaigns:
        s = site_of[c.id]
        latest[s] = max(latest.get(s) or c.created_at, c.created_at)
    # Most recently started first: "my previous project" is near the top.
    projects = [
        {"site": s, "segments": segments[s], "people": people[s], "last_started": latest[s].isoformat()}
        for s in sorted(segments, key=lambda x: latest[x], reverse=True) if s and s != MANUAL
    ]
    lists = [
        {"id": str(x.id), "name": x.name, "rows": x.row_count, "people": x.people, "created_at": x.created_at.isoformat()}
        for x in ProspectList.objects.filter(workspace_id=workspace_id).annotate(
            people=Count("entries")
        )
    ]
    return {"projects": projects, "lists": lists}


# ------------------------------------------------------------------ from a prompt

_RULE_WORDS = re.compile(
    r"\b(include|including|exclude|excluding|except|without|only|skip|leave out|not in|outside|"
    r"list|project|from|in the|based in|located in)\b",
    re.I,
)
_EXCLUDE = re.compile(r"\b(exclude|excluding|except|without|skip|leave out|leaving out|not in|outside( of)?|but not|no)\b", re.I)
_INCLUDE = re.compile(r"\b(include|including|add|only|in|from|based in|located in|targeting|target|for)\b", re.I)
_PREVIOUS = re.compile(r"\b(previous|last|earlier|prior|other|old)\s+(project|campaign|run)\b", re.I)
_COUNTRY_NAMES = sorted({
    *_ALIASES.keys(), *_ALIASES.values(), "canada", "australia", "germany", "france", "india", "spain", "italy",
    "ireland", "singapore", "japan", "china", "brazil", "mexico", "sweden", "norway", "denmark", "finland",
    "switzerland", "austria", "belgium", "poland", "portugal", "israel", "new zealand", "south africa",
    "nigeria", "kenya", "saudi arabia", "qatar", "indonesia", "malaysia", "philippines", "vietnam", "thailand",
    "argentina", "chile", "colombia", "netherlands",
}, key=len, reverse=True)


def mentions_rules(text: str) -> bool:
    """Cheap check before asking the model to read include/exclude rules."""
    return bool(_RULE_WORDS.search(text or ""))


def rules_from_text(text: str, workspace_id, *, current_site: str = "") -> dict:
    """Best-effort rules from plain words, without the model (sandbox, and fallback).

    "include the list from my previous project and exclude the US and UK"
      -> includes.projects [previous site], exclusions.countries [US, UK]
    """
    opts = options(workspace_id)
    current = project_key(current_site) if current_site else ""
    others = [p["site"] for p in opts["projects"] if p["site"] != current]
    out = {"countries": [], "exclusions": {"countries": [], "projects": [], "lists": []},
           "includes": {"projects": [], "lists": []}}
    # Split into clauses at "and"/","/";" so each one keeps its own verb.
    mode = "include"
    for clause in re.split(r"[,;.]|\band\b|\bbut\b", text or "", flags=re.I):
        low = clause.lower()
        if _EXCLUDE.search(low):
            mode = "exclude"
        elif re.search(r"\b(include|including|add|only|targeting|target)\b", low):
            mode = "include"
        found = []
        padded = f" {re.sub(r'[^a-z. ]', ' ', low)} "
        for name in _COUNTRY_NAMES:
            if f" {name} " in padded:
                key = country_key(name)
                if key not in found:
                    found.append(key)
                padded = padded.replace(f" {name} ", " ")
        for key in found:
            label = key.title()
            bucket = out["exclusions"]["countries"] if mode == "exclude" else out["countries"]
            if label not in bucket:
                bucket.append(label)
        hits = [p for p in others if p in low or p.split(".")[0] in low.split()]
        if _PREVIOUS.search(low) and others and not hits:
            hits = [others[0]]
        for lst in opts["lists"]:
            if lst["name"].lower() in low:
                (out["exclusions"] if mode == "exclude" else out["includes"])["lists"].append(lst["id"])
        if re.search(r"\b(uploaded|my) list\b", low) and opts["lists"] and not any(
            l["name"].lower() in low for l in opts["lists"]
        ):
            (out["exclusions"] if mode == "exclude" else out["includes"])["lists"].append(opts["lists"][0]["id"])
        for site in hits:
            (out["exclusions"] if mode == "exclude" else out["includes"])["projects"].append(site)
    return out


def rules_summary(rules: dict) -> str:
    """ "Includes: example.com. Leaves out: United States, United Kingdom." """
    rules = rules or {}
    names = {x["id"]: x["name"] for x in ProspectList.objects.filter(
        id__in=[*((rules.get("includes") or {}).get("lists") or []), *((rules.get("exclusions") or {}).get("lists") or [])]
    ).values("id", "name")} if rules else {}
    names = {str(k): v for k, v in names.items()}
    inc = rules.get("includes") or {}
    exc = rules.get("exclusions") or {}
    parts = []
    if rules.get("countries"):
        parts.append("Looks in " + ", ".join(rules["countries"]))
    incl = [*(inc.get("projects") or []), *(names.get(i, "a list") for i in inc.get("lists") or [])]
    if incl:
        parts.append("Includes " + ", ".join(incl))
    excl = [*(exc.get("countries") or []), *(exc.get("projects") or []), *(names.get(i, "a list") for i in exc.get("lists") or [])]
    if excl:
        parts.append("Leaves out " + ", ".join(excl))
    return ". ".join(parts) + ("." if parts else "")


def from_prompt(text: str, workspace_id, *, current_site: str = "") -> dict:
    """Include/exclude rules in an instruction, or {} when it states none."""
    from apps.outbound.services import ai

    if not mentions_rules(text):
        return {}
    opts = options(workspace_id)
    try:
        rules = ai.audience_rules(text, {**opts, "workspace_id": workspace_id}, current_site=project_key(current_site) if current_site else "")
    except ai.AIError:
        rules = rules_from_text(text, workspace_id, current_site=current_site)
    known_sites = {p["site"] for p in opts["projects"]}
    known_lists = {x["id"] for x in opts["lists"]}
    inc, exc = rules.get("includes") or {}, rules.get("exclusions") or {}
    out = {
        "countries": [c for c in rules.get("countries") or [] if c][:20],
        "exclusions": {
            "countries": [c for c in exc.get("countries") or [] if c][:50],
            "projects": [p for p in (project_key(x) for x in exc.get("projects") or []) if p in known_sites],
            "lists": [x for x in exc.get("lists") or [] if x in known_lists],
        },
        "includes": {
            "projects": [p for p in (project_key(x) for x in inc.get("projects") or []) if p in known_sites],
            "lists": [x for x in inc.get("lists") or [] if x in known_lists],
        },
    }
    empty = not out["countries"] and not any(out["exclusions"].values()) and not any(out["includes"].values())
    return {} if empty else out
