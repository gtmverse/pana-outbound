"""Quill's research agent: decides what to look up about a prospect before writing.

It searches the web and reads pages (their site, news, job posts, interviews)
until it has specific, checkable facts, then reports them with sources.
Company facts are saved on the Account and reused for everyone emailed there
for company_research.RESEARCH_TTL; on later prospects Quill only looks for what
is specific to the person, on a smaller budget.

If the agent can't finish (AI down, budget spent without an answer), the
plain website read from company_research is used instead, so writing never
waits on research.
"""

from __future__ import annotations

import json
import logging

from django.utils import timezone
from pydantic import BaseModel, Field

from apps.outbound.services import agent_loop, company_research, sandbox, website

logger = logging.getLogger(__name__)

PAGE_CHARS = 8_000
MAX_DETAILS = 6
MAX_ANGLES = 3
MAX_PERSON_NOTES = 3

FULL = agent_loop.Limits(max_steps=6, max_cost_usd=0.05, max_seconds=90, max_web_searches=3)
# Company already researched: only the person is left to look up.
PERSON_ONLY = agent_loop.Limits(max_steps=3, max_cost_usd=0.02, max_seconds=45, max_web_searches=2)


class Fact(BaseModel):
    text: str = Field(description="One short sentence a reader could verify at the source.")
    source_url: str = Field(description="Where you read it. Empty only if it came from the prospect facts given.")


class ProspectResearch(BaseModel):
    what_they_do: str = Field(description="What the company does, one or two plain sentences.")
    who_they_sell_to: str = Field(description="Their customers, one sentence; empty if unknown.")
    details: list[Fact] = Field(description="Up to 6 specific company facts: launches, customers, markets, numbers, hiring.")
    angles: list[str] = Field(description="Up to 3 ways the seller's offering could matter to them, each tied to a detail.")
    person_notes: list[Fact] = Field(description="Up to 3 facts about this person's role or recent work. Empty if none found.")


class ReadPage(BaseModel):
    url: str = Field(description="A public http(s) URL.")


INSTRUCTIONS = """You are Quill, the research half of an outbound sales team. Before anyone writes to a prospect,
you find out what is true and specific about them and their company, so the email can be relevant.

How to work:
- Start from the company website if you have it, then search for recent, specific things: launches,
  funding, hiring, expansion, named customers, things the person posted or said.
- Read a page before relying on it. Prefer the company's own site and reputable news.
- Stop as soon as you have enough for one strong, specific email; you have a small budget.
- Call finish with what you found.

Rules:
- Only report what a source actually says. Never guess, infer numbers or add outside knowledge.
- Each fact is one short sentence with the URL you read it at.
- Skip generic claims ("leading provider", "innovative").
- If someone with this name may not be the prospect, leave person_notes empty rather than guess.
- angles connect the seller's offering to a specific detail; leave it empty if there is no honest connection."""


def _read_page(args: ReadPage) -> str:
    url = website.normalize_url(args.url)
    reason = website.block_reason(url)
    if reason:
        return f"Can't read that page: {reason}"
    html = website._get(url)
    if not html:
        return "Couldn't read that page (no HTML returned)."
    text = website.html_to_text(html)[:PAGE_CHARS]
    return text or "The page had no readable text."


def _tools() -> list[agent_loop.Tool]:
    return [
        agent_loop.Tool(
            name="read_page",
            description="Read one public web page as plain text (their site, a news article, a job post).",
            params=ReadPage,
            run=_read_page,
            describe=lambda a: f"Reading {a.url[:120]}",
        )
    ]


def _first_name(prospect: dict) -> str:
    return (prospect.get("name") or "").split(" ")[0]


def _input(prospect: dict, profile: dict, url: str, known: dict) -> str:
    seller = {k: profile.get(k) for k in ("company_name", "offering", "value_props") if profile.get(k)}
    parts = [
        "<seller>", json.dumps(seller, ensure_ascii=False), "</seller>",
        "<prospect>", json.dumps(prospect, ensure_ascii=False), "</prospect>",
        f"<company_website>{url or 'unknown'}</company_website>",
    ]
    if known:
        parts += [
            "<company_notes_already_known>", json.dumps(known, ensure_ascii=False), "</company_notes_already_known>",
            "The company is already researched: copy those notes into finish (you may add a newer detail you find) "
            "and spend your steps on the person.",
        ]
    else:
        parts.append("Research the company, and the person if you can.")
    return "\n".join(parts)


def _clean(facts: list[Fact], limit: int) -> list[dict]:
    out = []
    for f in facts:
        text = (f.text or "").strip()
        if text:
            out.append({"text": text[:300], "source_url": (f.source_url or "").strip()[:500]})
        if len(out) == limit:
            break
    return out


def research(*, workspace_id, account, prospect: dict, profile: dict, campaign=None, org: dict | None = None) -> dict:
    """Research notes for one prospect: {company: {...}, person_notes: [...]}.

    `company` is in the Account.research shape (what company_research.for_prompt reads).
    Never raises: falls back to the plain website read.
    """
    known = {}
    if account is not None and company_research._fresh(account):
        known = company_research.for_prompt(account.research or {})
    if sandbox.ai_enabled():
        return {"company": company_research.research_for(account, profile, org=org), "person_notes": []}

    url = company_research.site_url(account, org)
    company = prospect.get("company") or "their company"
    who = prospect.get("name") or "a prospect"
    try:
        result = agent_loop.run_agent(
            workspace_id=workspace_id,
            agent="quill",
            label="Researching",
            detail=f"Researching {who} at {company}",
            instructions=INSTRUCTIONS,
            input_text=_input(prospect, profile, url, known),
            tools=_tools(),
            finish=ProspectResearch,
            finish_description="Report your research. Call this once, when you have enough or your budget is spent.",
            limits=PERSON_ONLY if known else FULL,
            web_search=True,
            campaign=campaign,
            summarize=lambda r: (
                f"Researched {who}: {len(r.details)} company facts, {len(r.person_notes)} about {_first_name(prospect) or 'them'}"
            ),
        )
    except agent_loop.AgentError as exc:
        logger.info("Quill research agent fell back for %s: %s", who, exc)
        return {"company": company_research.research_for(account, profile, org=org), "person_notes": []}

    notes = result.output
    details = _clean(notes.details, MAX_DETAILS)
    company_notes = {
        "what_they_do": notes.what_they_do.strip(),
        "who_they_sell_to": notes.who_they_sell_to.strip(),
        "details": [d["text"] for d in details],
        "angles": [a.strip() for a in notes.angles if a.strip()][:MAX_ANGLES],
        "sources": sorted({d["source_url"] for d in details if d["source_url"]})[:8],
        "source_url": url,
        "by": "agent",
    }
    if account is not None and (company_notes["what_they_do"] or company_notes["details"]):
        account.research = company_notes
        account.researched_at = timezone.now()
        account.save(update_fields=["research", "researched_at", "updated_at"])
    return {"company": company_notes, "person_notes": _clean(notes.person_notes, MAX_PERSON_NOTES)}


def for_prompt(notes: dict) -> dict:
    """What Quill's writer sees: company notes plus facts about the person."""
    out = {}
    company = company_research.for_prompt(notes.get("company") or {})
    if company:
        out["company_research"] = company
    person = [n["text"] for n in notes.get("person_notes") or [] if n.get("text")]
    if person:
        out["person_research"] = person
    return out
