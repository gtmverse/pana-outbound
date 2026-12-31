"""Local sandbox: fake AI and fake Apollo so the whole flow runs without paid APIs.

Enabled only when DEBUG is on and OUTBOUND_FAKE_AI / OUTBOUND_FAKE_APOLLO are set.
Output is deterministic (seeded from the inputs) and realistic enough to click
through every screen. Fake prospects get `.test` email domains, which can never
be delivered on the real internet; pair this with the dev mail server.
"""

from __future__ import annotations

import hashlib
import json
import random
import re
from urllib.parse import urlparse

from django.conf import settings


def ai_enabled() -> bool:
    return bool(settings.DEBUG and getattr(settings, "OUTBOUND_FAKE_AI", False))


def apollo_enabled() -> bool:
    return bool(settings.DEBUG and getattr(settings, "OUTBOUND_FAKE_APOLLO", False))


def _rng(*parts) -> random.Random:
    seed = hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()
    return random.Random(int(seed[:16], 16))


def _company_from_url(url: str) -> str:
    host = (urlparse(url if "://" in url else f"https://{url}").hostname or "").removeprefix("www.")
    base = host.split(".")[0] if host else "Your company"
    return base.replace("-", " ").title()


def _sentences(text: str, n: int) -> str:
    parts = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text or "") if 30 <= len(s.strip()) <= 260]
    return " ".join(parts[:n])


# --------------------------------------------------------------------- AI

SEGMENTS = [
    ("Founders at seed-stage B2B startups", ["Founder", "Co-Founder", "CEO"], ["founder", "c_suite"],
     ["11,20", "21,50"], ["saas", "b2b"], 92,
     ["No time for prospecting", "Pipeline depends on the founder's network"],
     "Get the first predictable pipeline without hiring an SDR."),
    ("Heads of Sales at growth-stage SaaS", ["Head of Sales", "VP Sales"], ["vp", "head"],
     ["51,100", "101,200"], ["saas"], 85,
     ["Reps spend hours on research", "Outbound reply rates keep dropping"],
     "Give reps researched, personal first emails at scale."),
    ("Agency owners selling B2B services", ["Owner", "Managing Director"], ["owner", "partner"],
     ["11,20", "21,50", "51,100"], ["marketing agency", "consulting"], 74,
     ["Lumpy client pipeline", "Referrals dry up"],
     "Keep a steady flow of new client conversations."),
]


# Where the sandbox looks next once a segment already runs in the US.
REGIONS = ["United States", "United Kingdom", "Canada", "Australia", "Germany", "India"]


def _new_segments(past, exclude: str) -> list:
    """Five segments you don't run yet: the base ones first, then each in a new region."""
    from apps.outbound.services.segment_history import _norm

    taken = {_norm(p.name) for p in past or []}
    out = []
    for k, region in enumerate(REGIONS):
        for seg in SEGMENTS:
            name = seg[0] if k == 0 else f"{seg[0]} in {region}"
            if _norm(name) in taken:
                continue
            draft = _icp_draft(*seg, exclude=exclude, location=region)
            draft.name = name
            draft.fit_score = max(40, seg[5] - 6 * k)
            out.append(draft)
            if len(out) == 5:
                return out
    return out


def analyze_company(website_url: str, site_text: str, *, description: str = "", past=None):
    from apps.outbound.services import ai

    name = _company_from_url(website_url) if website_url else "Your company"
    # Drop the crawler's "[Page] <url>" markers and markdown headings.
    site_text = re.sub(r"\[Page\]\s*\S+", " ", site_text or "")
    site_text = re.sub(r"(^|\s)#+\s", " ", site_text)
    summary = _sentences(site_text or description, 2) or f"{name} sells a product for B2B teams."
    return ai.CompanyAnalysis(
        company_name=name,
        summary=summary,
        offering=_sentences(site_text or description, 1) or summary,
        value_props=["Saves the team hours every week", "Simple to set up", "Pays for itself quickly"],
        proof_points=[f"[Sandbox] Placeholder proof point for {name}"],
        target_customers=[s[0] for s in SEGMENTS],
        competitors=["[Sandbox] Competitor A", "[Sandbox] Competitor B"],
        tone="Friendly, direct, no hype",
        icps=_new_segments(past, urlparse(website_url).hostname if website_url else ""),
    )


def _icp_draft(name, titles, seniorities, sizes, tags, fit, pains, angle, *, exclude="", location="United States"):
    from apps.outbound.services import ai

    return ai.ICPDraft(
        name=name,
        description=f"{', '.join(titles)} at companies with {' / '.join(s.replace(',', '–') for s in sizes)} employees.",
        filters=ai.ApolloFilters(
            person_titles=titles,
            person_seniorities=seniorities,
            organization_num_employees_ranges=sizes,
            organization_locations=[location],
            q_organization_keyword_tags=tags,
        ),
        persona=ai.Persona(pains=pains, angle=angle),
        exclusions=ai.Exclusions(domains=[exclude] if exclude else [], company_names=[]),
        fit_score=fit,
    )


def icp_from_text(text: str):
    seg = SEGMENTS[_rng(text).randrange(len(SEGMENTS))]
    draft = _icp_draft(*seg)
    draft.name = (text.strip().split(".")[0] or draft.name)[:80]
    draft.description = text.strip()[:500]
    return draft


def plan_prospect_search(text: str):
    from apps.outbound.services import ai

    draft = icp_from_text(text)
    lowered = text.lower()
    checks = []
    if "website" in lowered or "site" in lowered:
        tail = re.split(r"\b(?:with|that have|that has|and)\b", text, flags=re.I)[-1].strip(" .")
        checks.append(f"Has {tail}" if tail else "The website matches the request")
    notes = ["Revenue is not a search filter; it was left out."] if "revenue" in lowered else []
    return ai.SearchPlan(
        name=draft.name,
        description=draft.description,
        filters=draft.filters,
        persona=draft.persona,
        exclusions=draft.exclusions,
        fit_score=draft.fit_score,
        site_checks=checks[:3],
        notes=notes,
    )


def check_site(domain: str, checks: list[str]):
    from apps.outbound.services import ai

    out = []
    for check in checks:
        roll = _rng(domain, check).random()
        answer = "yes" if roll < 0.6 else "no" if roll < 0.85 else "unclear"
        evidence = {"yes": "Start your free trial", "no": "Book a demo", "unclear": ""}[answer]
        out.append(ai.SiteCheckResult(check=check, answer=answer, evidence=evidence))
    return out


def expand_icp(icp: dict):
    base = SEGMENTS[_rng(icp.get("name")).randrange(len(SEGMENTS))]
    draft = _icp_draft(*base)
    draft.name = f"{icp.get('name') or base[0]} (lookalike)"[:255]
    draft.filters.organization_locations = ["Canada", "United Kingdom"]
    draft.fit_score = max(50, base[5] - 10)
    return draft


def write_sequence(profile: dict, icp: dict, steps: int = 3):
    from apps.outbound.services import ai

    company = profile.get("company_name") or "us"
    angle = (icp.get("persona") or {}).get("angle") or "save your team time"
    bodies = [
        (0, "quick idea for {lead_company}",
         "{personalized_line}\n\nWe built " + company + " to help teams like yours " + angle[0].lower() + angle[1:]
         + "\n\nWorth a 15-minute look?\n\n{sender_name}"),
        (3, "re: quick idea for {lead_company}",
         "Hi {lead_first_name}, following up on my note. Happy to share how similar teams use " + company
         + ".\n\nOpen to a quick call?\n\n{sender_name}"),
        (4, "closing the loop",
         "{lead_first_name}, should I stop reaching out? If now is not the right time, no problem.\n\n{sender_name}"),
    ]
    return ai.SequenceDraft(steps=[ai.SequenceStepDraft(delay_days=d, subject=s, body=b) for d, s, b in bodies[:steps]])


def write_linkedin_copy(profile: dict, icp: dict, *, invite: bool, messages: int):
    from apps.outbound.services import ai

    who = (icp or {}).get("name") or "teams like yours"
    note = f"Hi {{first_name}}, I work with {who.lower()} and enjoy comparing notes with people at {{company}}. Happy to connect." if invite else ""
    texts = [
        "Thanks for connecting, {first_name}. Curious how {company} handles outbound today?",
        "{first_name}, one idea that helped similar teams: short, specific first emails. Worth a quick chat?",
        "Last note from me, {first_name}. If timing is off, no worries at all.",
    ]
    return ai.LinkedInCopy(invite_note=note[:250], messages=[texts[i % len(texts)] for i in range(messages)])


def write_opener(prospect: dict) -> str:
    rng = _rng(prospect.get("name"), prospect.get("company"))
    company = prospect.get("company") or "your team"
    first = (prospect.get("name") or "").split(" ")[0] or "there"
    return rng.choice([
        f"Saw {company} is hiring for growth roles, {first}, which caught my eye.",
        f"Congrats on the recent momentum at {company}.",
        f"Noticed {company} just expanded into a new market.",
        f"Liked how {company} explains its product on the homepage, {first}.",
    ])


def research_company(company: str, url: str):
    """Deterministic stand-in for website research."""
    from apps.outbound.services import ai

    name = company or "The company"
    rng = _rng("research", company, url)
    market = rng.choice(["mid-market SaaS teams", "retail brands", "healthcare providers", "logistics operators"])
    return ai.CompanyResearch(
        what_they_do=f"{name} sells software to {market}.",
        who_they_sell_to=market.capitalize() + ".",
        details=[
            f"{name} lists {rng.randint(3, 9)} open roles on its careers page.",
            f"{name} recently launched a new {rng.choice(['analytics', 'integrations', 'self-serve'])} product.",
        ],
        angles=[f"A growing team at {name} needs a steady flow of qualified pipeline."],
    )


def write_prospect_emails(prospect: dict, brief: list[dict]):
    """Rule-based stand-in: each email built around the prospect's details."""
    from apps.outbound.services import ai

    first = (prospect.get("name") or "").split(" ")[0] or "there"
    company = prospect.get("company") or "your team"
    title = prospect.get("title") or "your role"
    opener = write_opener(prospect)
    emails = []
    for i, _step in enumerate(brief):
        if i == 0:
            subject = f"{company.lower()} and pipeline"
            body = (f"Hi {first},\n\n{opener}\n\nAs {title} at {company}, you likely own how growth turns "
                    "into qualified pipeline. Worth a 15-minute look at how we would approach it?\n\n{sender_name}")
        elif i == len(brief) - 1:
            subject = f"should i close the file, {first.lower()}?"
            body = f"{first}, I will stop here unless {company} wants to compare notes later.\n\n{{sender_name}}"
        else:
            subject = f"one idea for {company.lower()}"
            body = (f"Hi {first}, one more thought for {company}: a single plan across channels makes it "
                    "clearer what drives pipeline. Open to a short call?\n\n{sender_name}")
        emails.append(ai.ProspectEmailDraft(subject=subject, body=body))
    return ai.ProspectEmailsDraft(opener=opener, emails=emails)


def classify_reply(*, reply_text: str, booking_url: str, prospect: dict, sender_name: str):
    """Keyword rules standing in for the reply model."""
    from apps.outbound.services.reply_ai import ReplyDecision

    text = (reply_text or "").lower()
    first = (prospect.get("first_name") or prospect.get("name") or "").split(" ")[0] or "there"
    sign = f"\n\n{sender_name}" if sender_name else ""
    link = f" Here is a link to grab a time: {booking_url}" if booking_url else " What time works for you this week?"

    def decision(intent, summary, body="", confidence=90):
        return ReplyDecision(intent=intent, confidence=confidence, summary=summary, reply_body=body)

    if re.search(r"\b(not interested|no thanks|not a priority|pass)\b", text):
        return decision("not_interested", "Not interested right now.")
    if re.search(r"\b(monday|tuesday|wednesday|thursday|friday|tomorrow|\d{1,2}\s?(am|pm))\b", text):
        return decision("meeting", "Proposed a time to meet.",
                        f"Hi {first}, that works for me. I'll send a calendar invite shortly.{sign}")
    if re.search(r"\b(already (use|have)|we built|too expensive|no budget)\b", text):
        return decision("objection", "Raised an objection.",
                        f"Makes sense, {first}. Many teams we work with started in the same place.{link}{sign}", 80)
    if re.search(r"\b(talk to|reach out to|contact)\b.*@", text):
        return decision("referral", "Referred someone else.", f"Thanks {first}, I'll reach out to them.{sign}", 80)
    if "?" in text:
        return decision("question", "Asked a question about the product.",
                        f"Great question, {first}. Short answer: yes, it works for teams your size.{link}{sign}", 85)
    if re.search(r"\b(interested|sounds good|tell me more|let's talk|keen)\b", text):
        return decision("interested", "Interested and wants to learn more.",
                        f"Great to hear, {first}.{link}{sign}")
    return decision("other", "Replied without a clear intent.", "", 60)


# ----------------------------------------------------------------- Apollo

NAMES = {
    "india": (
        ["Aarav", "Priya", "Rohan", "Ananya", "Vikram", "Kavya", "Arjun", "Meera", "Rahul", "Sneha", "Karthik", "Divya"],
        ["Sharma", "Iyer", "Reddy", "Nair", "Gupta", "Menon", "Patel", "Rao", "Kapoor", "Joshi", "Pillai", "Verma"],
        ["Bengaluru", "Mumbai", "Delhi", "Chennai", "Hyderabad", "Pune", "Kochi", "Ahmedabad"],
        "India",
    ),
    "uk": (
        ["Oliver", "Amelia", "Harry", "Isla", "George", "Emily", "Jack", "Sophie", "Charlie", "Grace"],
        ["Smith", "Taylor", "Brown", "Wilson", "Evans", "Thomas", "Roberts", "Walker", "Wright", "Hughes"],
        ["London", "Manchester", "Bristol", "Leeds", "Edinburgh"],
        "United Kingdom",
    ),
    "default": (
        ["Jordan", "Priya", "Marcus", "Elena", "Sam", "Aisha", "Tom", "Mei", "Diego", "Hannah", "Omar", "Lena"],
        ["Blake", "Shah", "Hale", "Ortiz", "Okafor", "Khan", "Reid", "Chen", "Silva", "Novak", "Farah", "Berg"],
        ["Austin", "Denver", "Boston", "Seattle", "Chicago"],
        "United States",
    ),
}
ORG_A = ["North", "Bright", "Quanta", "Lumen", "Stack", "Blue", "Peak", "Core", "Nova", "Field", "Green", "Silver"]
ORG_B = ["wind", "path", "line", "works", "labs", "metrics", "loop", "base", "forge", "stone"]
# (keywords that pick the theme, org-name suffixes, industry, description)
ORG_THEMES = [
    (("school", "education", "k-12", "edtech", "academy", "university", "college", "learning"),
     ["International School", "Public School", "Academy", "Vidyalaya", "High School"],
     "Education Management", "{name} is a K-12 school focused on holistic learning."),
    (("health", "clinic", "hospital", "medical", "pharma"),
     ["Health", "Clinics", "Care", "Hospitals"], "Hospital & Health Care",
     "{name} runs a network of clinics and care centres."),
    (("retail", "ecommerce", "e-commerce", "d2c", "store"),
     ["Retail", "Stores", "Commerce", "Brands"], "Retail", "{name} sells consumer products online and in stores."),
    (("manufactur", "industrial", "factory"),
     ["Industries", "Manufacturing", "Engineering"], "Industrial Automation", "{name} manufactures industrial components."),
    (("real estate", "property", "construction"),
     ["Realty", "Properties", "Builders"], "Real Estate", "{name} develops residential and commercial property."),
]
SANDBOX_TOTAL = 240


def _region(filters: dict) -> str:
    places = " ".join(
        (filters.get("person_locations") or []) + (filters.get("organization_locations") or [])
    ).lower()
    if "india" in places or any(c.lower() in places for c in NAMES["india"][2]):
        return "india"
    if "united kingdom" in places or " uk" in f" {places}" or "london" in places:
        return "uk"
    return "default"


def _city(filters: dict, region: str, rng) -> str:
    # Use a city the segment names ("Pune, India"), else one from the region.
    for loc in filters.get("person_locations") or []:
        city = loc.split(",")[0].strip()
        if city and city.lower() not in ("india", "united states", "united kingdom", "us", "uk"):
            return city
    return rng.choice(NAMES[region][2])


def _employees(filters: dict, rng) -> int:
    ranges = filters.get("organization_num_employees_ranges") or []
    if ranges:
        try:
            low, high = (int(x) for x in rng.choice(ranges).split(","))
            return rng.randint(low, min(high, low * 4 + 50))
        except ValueError:
            pass
    return rng.choice([18, 35, 80, 140, 320])


def _theme(filters: dict):
    text = " ".join(
        (filters.get("q_organization_keyword_tags") or [])
        + (filters.get("organization_industries") or [])
        + (filters.get("person_titles") or [])
    ).lower()
    for keys, suffixes, industry, blurb in ORG_THEMES:
        if any(k in text for k in keys):
            return suffixes, industry, blurb
    if "head of school" in text or "principal" in text:
        return ORG_THEMES[0][1:]
    return None


def _person(filters: dict, index: int) -> dict:
    rng = _rng(filters, index)
    region = _region(filters)
    firsts, lasts, _cities, country = NAMES[region]
    first, last = rng.choice(firsts), rng.choice(lasts)
    theme = _theme(filters)
    base = rng.choice(ORG_A) + rng.choice(ORG_B)
    if theme:
        suffixes, industry, blurb = theme
        org_name = f"{base.title()} {rng.choice(suffixes)}"
    else:
        industries = filters.get("organization_industries") or ["Computer Software"]
        industry, blurb = rng.choice(industries), "{name} builds software for modern teams."
        org_name = base
    domain = "".join(ch for ch in org_name.lower() if ch.isalnum()) + ".test"
    titles = filters.get("person_titles") or ["Head of Sales"]
    title = rng.choice(titles)
    pid = "sbx_" + hashlib.sha1(json.dumps([filters, index], sort_keys=True, default=str).encode()).hexdigest()[:20]
    return {
        "id": pid,
        "first_name": first,
        "last_name": last,
        "last_name_obfuscated": last[0] + "***",
        "name": f"{first} {last}",
        "title": title,
        "headline": f"{title} at {org_name}",
        "seniority": rng.choice(filters.get("person_seniorities") or ["director"]),
        "email": f"{first.lower()}.{last.lower()}@{domain}",
        "email_status": "verified",
        "city": _city(filters, region, rng),
        "country": country,
        "linkedin_url": "",
        "organization": {
            "id": "sbxorg_" + hashlib.sha1(org_name.encode()).hexdigest()[:12],
            "name": org_name,
            "primary_domain": domain,
            "website_url": f"https://{domain}",
            "industry": industry,
            "estimated_num_employees": _employees(filters, rng),
            "short_description": blurb.format(name=org_name) + " [sandbox]",
            "keywords": (filters.get("q_organization_keyword_tags") or ["saas"])[:5],
        },
    }


def search_people(filters: dict, *, page: int, per_page: int) -> dict:
    start = (page - 1) * per_page
    end = min(start + per_page, SANDBOX_TOTAL)
    people = [_person(filters, i) for i in range(start, end)]
    # Store full records in the shared person cache so a later unlock (possibly
    # in another process) finds them without calling Apollo.
    from apps.outbound.models import ApolloPersonCache

    for person in people:
        ApolloPersonCache.objects.update_or_create(apollo_id=person["id"], defaults={"data": person})
    masked = [{k: v for k, v in p.items() if k not in ("email", "last_name")} for p in people]
    return {"total_entries": SANDBOX_TOTAL, "people": masked}


def match_person(apollo_id: str) -> dict | None:
    from apps.outbound.models import ApolloPersonCache

    row = ApolloPersonCache.objects.filter(apollo_id=apollo_id).first()
    return row.data if row else None


# ----------------------------------------------------------------- agent command


def interpret_command(context: dict, text: str):
    """Keyword rules standing in for the command model."""
    from apps.outbound.services.ai import AgentPlan, CommandAction

    t = (text or "").lower()
    segments = context.get("segments") or []

    def find_segment():
        for seg in segments:
            name = (seg.get("name") or "").lower()
            words = [w for w in re.findall(r"[a-z0-9]+", name) if len(w) > 3]
            if name and (name in t or (words and sum(w in t for w in words) >= min(2, len(words)))):
                return seg
        return segments[0] if len(segments) == 1 else None

    url = re.search(r"https?://\S+|calendly\.com/\S+|cal\.com/\S+", text or "")
    if url and re.search(r"book|calendly|cal\.com|meeting|link", t):
        return AgentPlan(reply="Done. I'll share that link when prospects want to meet.",
                         actions=[CommandAction(type="set_booking_url", url=url.group(0))])
    if re.search(r"draft|approv|review .*repl", t):
        return AgentPlan(reply="From now on I'll draft replies and wait for your approval.",
                         actions=[CommandAction(type="set_reply_mode", reply_mode="draft")])
    if re.search(r"(stop|don't|do not|turn off).*(repl)", t):
        return AgentPlan(reply="I'll stop answering replies and only sort them for you.",
                         actions=[CommandAction(type="set_reply_mode", reply_mode="off")])
    if re.search(r"auto.?repl|reply automatically|answer .*for me", t):
        return AgentPlan(reply="I'll answer replies automatically.",
                         actions=[CommandAction(type="set_reply_mode", reply_mode="auto")])
    for verb, kind in (("pause", "pause_segment"), ("stop", "pause_segment"), ("resume", "resume_segment"), ("restart", "resume_segment")):
        if verb in t:
            seg = find_segment()
            if not seg:
                return AgentPlan(reply="Which segment do you mean? Name it and I'll do it.",
                                 actions=[CommandAction(type="none")])
            done = "Paused" if kind == "pause_segment" else "Resumed"
            return AgentPlan(reply=f"{done} {seg['name']}.",
                             actions=[CommandAction(type=kind, campaign_id=seg["campaign_id"])])
    site = re.search(r"\b(?:campaign|project|outbound)\s+for\s+((?:https?://)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+)", t)
    if site:
        return AgentPlan(reply=f"Starting a campaign for {site.group(1)}. Atlas will propose segments for you to review.",
                         actions=[CommandAction(type="start_website", url=site.group(1))])
    if re.search(r"\b(target|add|find|focus|go after|reach|try)\b", t):
        return AgentPlan(reply="I've added that segment and I'm writing emails for it now.",
                         actions=[CommandAction(type="add_segment", segment_text=text.strip())])
    counts = context.get("counts") or {}
    return AgentPlan(
        reply=(f"So far I found {counts.get('prospects', 0)} prospects, sent {counts.get('emailed', 0)} emails "
               f"and got {counts.get('hot_leads', 0)} hot leads. [sandbox]"),
        actions=[CommandAction(type="none")],
    )


def revise_segments(profile: dict, segments: list[dict], history: list[dict], message: str):
    """Keyword rules standing in for Atlas: 'add ...' adds a segment, 'drop/remove <name>'
    drops one, a link becomes the meeting link."""
    from apps.outbound.services.ai import ApolloFilters, Persona, SegmentChat, SegmentRevision

    t = (message or "").strip()
    low = t.lower()
    keep = [
        SegmentRevision(
            id=str(s.get("id") or ""), name=s.get("name") or "", description=s.get("description") or "",
            filters=ApolloFilters(**{k: v for k, v in (s.get("filters") or {}).items() if k in ApolloFilters.model_fields}),
            persona=Persona(**(s.get("persona") or {})), fit_score=int(s.get("fit_score") or 0),
        )
        for s in segments
    ]
    reply = "Kept the segments as they are."
    if low.startswith(("drop", "remove")):
        before = len(keep)
        keep = [s for s in keep if s.name.lower() not in low] or keep
        if len(keep) < before:
            reply = "Removed that segment."
    elif low.startswith("add"):
        draft = icp_from_text(t[3:].strip() or t)
        keep.append(SegmentRevision(name=draft.name, description=draft.description, filters=draft.filters,
                                    persona=draft.persona, fit_score=draft.fit_score))
        reply = f"Added {draft.name}."
    link = re.search(r"https?://\S+", t)
    return SegmentChat(reply=reply if not link else reply + " Saved your meeting link.", segments=keep[:5],
                       booking_url=link.group(0) if link else "")
