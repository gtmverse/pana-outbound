"""Claude calls for outbound: company analysis, ICPs, sequence copy, openers.

Every call returns a validated Pydantic object (structured outputs via
`messages.parse`). Requests opt into server-side refusal fallback so a
declined request is retried on another model inside the same call.
"""

from __future__ import annotations

import json
import logging
from typing import TypeVar

import anthropic
from django.conf import settings
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

FALLBACK_BETA = "server-side-fallback-2026-07-01"


class AIError(Exception):
    pass


# ---------------------------------------------------------------- schemas


class ApolloFilters(BaseModel):
    person_titles: list[str] = Field(default_factory=list)
    person_seniorities: list[str] = Field(default_factory=list)
    person_locations: list[str] = Field(default_factory=list)
    organization_num_employees_ranges: list[str] = Field(default_factory=list)
    organization_locations: list[str] = Field(default_factory=list)
    q_organization_keyword_tags: list[str] = Field(default_factory=list)
    organization_industries: list[str] = Field(default_factory=list)
    technologies: list[str] = Field(default_factory=list)


class Persona(BaseModel):
    pains: list[str] = Field(default_factory=list)
    angle: str = ""


class Exclusions(BaseModel):
    domains: list[str] = Field(default_factory=list)
    company_names: list[str] = Field(default_factory=list)


class ICPDraft(BaseModel):
    name: str
    description: str
    filters: ApolloFilters
    persona: Persona
    exclusions: Exclusions


class CompanyAnalysis(BaseModel):
    company_name: str
    summary: str
    offering: str
    value_props: list[str]
    proof_points: list[str]
    target_customers: list[str]
    competitors: list[str]
    tone: str
    icps: list[ICPDraft]


class SequenceStepDraft(BaseModel):
    delay_days: int
    subject: str
    body: str


class SequenceDraft(BaseModel):
    steps: list[SequenceStepDraft]


class Opener(BaseModel):
    opener: str


# ---------------------------------------------------------------- client


def _client() -> anthropic.Anthropic:
    key = getattr(settings, "ANTHROPIC_API_KEY", "") or None
    return anthropic.Anthropic(api_key=key) if key else anthropic.Anthropic()


def _model() -> str:
    return getattr(settings, "OUTBOUND_AI_MODEL", "claude-opus-5-5")


def _parse(schema: type[T], *, system: str, prompt: str, effort: str = "medium", max_tokens: int = 16000) -> T:
    try:
        response = _client().beta.messages.parse(
            model=_model(),
            max_tokens=max_tokens,
            betas=[FALLBACK_BETA],
            fallbacks="default",
            output_config={"effort": effort},
            system=system,
            messages=[{"role": "user", "content": prompt}],
            output_format=schema,
        )
    except anthropic.RateLimitError as exc:
        raise AIError("AI service is busy, try again shortly.") from exc
    except anthropic.APIStatusError as exc:
        logger.warning("Claude API error %s: %s", exc.status_code, exc.message)
        raise AIError("AI request failed.") from exc
    except anthropic.APIConnectionError as exc:
        raise AIError("Could not reach the AI service.") from exc

    if response.stop_reason == "refusal":
        raise AIError("The AI declined this request.")
    if response.stop_reason == "max_tokens" or response.parsed_output is None:
        raise AIError("AI response was incomplete.")
    return response.parsed_output


FILTER_GUIDE = """Apollo filter conventions:
- person_titles: job titles, e.g. "Head of Sales", "VP Marketing".
- person_seniorities: any of owner, founder, c_suite, partner, vp, head, director, manager, senior, entry.
- person_locations / organization_locations: "United States", "London, United Kingdom", "California, US".
- organization_num_employees_ranges: "min,max" strings from 1,10 11,20 21,50 51,100 101,200 201,500 501,1000 1001,2000 2001,5000 5001,10000 10001,1000000.
- q_organization_keyword_tags: short industry/product keywords, e.g. "saas", "fintech".
- organization_industries: plain industry names, e.g. "Computer Software".
- technologies: tools the target company uses, only when clearly relevant.
Keep each list short and specific (2-8 items). Leave a list empty when the website gives no basis for it."""


def analyze_company(website_url: str, site_text: str) -> CompanyAnalysis:
    """Turn website text into a company profile plus 1-3 suggested ICPs."""
    system = (
        "You are a B2B go-to-market strategist. You read a company's website and "
        "work out what it sells, to whom, and how to reach those buyers with cold "
        "outbound. Base every statement on the website text; do not invent customers, "
        "numbers or competitors that the text does not support (leave lists empty instead)."
    )
    prompt = (
        f"Website: {website_url}\n\n"
        "<website_text>\n"
        f"{site_text}\n"
        "</website_text>\n\n"
        "Produce the company profile and 1 to 3 distinct ideal customer profiles (ICPs) "
        "for outbound prospecting. Each ICP targets a different buyer or segment, names "
        "the buyer's pains this company solves, and gives the outreach angle in one sentence. "
        "Put the company's own domain in every ICP's exclusions.domains.\n\n"
        + FILTER_GUIDE
    )
    return _parse(CompanyAnalysis, system=system, prompt=prompt, effort="medium")


def icp_from_text(text: str, profile_summary: str = "") -> ICPDraft:
    """Turn a plain-language ICP description into structured Apollo filters."""
    system = "You convert a plain-language description of target buyers into precise Apollo search filters."
    context = f"About the seller: {profile_summary}\n\n" if profile_summary else ""
    prompt = (
        f"{context}Target description from the user:\n<description>\n{text}\n</description>\n\n"
        "Return one ICP that matches the description exactly; do not widen or narrow it.\n\n"
        + FILTER_GUIDE
    )
    return _parse(ICPDraft, system=system, prompt=prompt, effort="low", max_tokens=4000)


def write_sequence(profile: dict, icp: dict, *, steps: int = 3) -> SequenceDraft:
    """Write a short cold email sequence for one ICP."""
    system = (
        "You write concise, specific B2B cold emails that get replies. Plain text, "
        "no hype, no buzzwords, no fake familiarity, one clear low-friction ask per email. "
        "Never claim results or customers the seller profile does not state."
    )
    prompt = (
        "<seller_profile>\n" + json.dumps(profile, ensure_ascii=False) + "\n</seller_profile>\n"
        "<target_icp>\n" + json.dumps(icp, ensure_ascii=False) + "\n</target_icp>\n\n"
        f"Write a {steps}-email sequence. Step 1 has delay_days 0; follow-ups wait 3 and 4 days.\n"
        "Rules:\n"
        "- Under 110 words per email; subject under 7 words, lowercase is fine.\n"
        "- Start step 1 with the line {personalized_line} on its own, then the email. "
        "That placeholder is replaced with a researched opener per prospect.\n"
        "- You may use these placeholders: {lead_first_name}, {lead_company}, {lead_title}, {sender_name}.\n"
        "- Follow-ups reference the earlier email briefly and add one new reason to reply.\n"
        "- End each email with {sender_name} on its own line. Separate paragraphs with a blank line."
    )
    return _parse(SequenceDraft, system=system, prompt=prompt, effort="medium", max_tokens=6000)


def write_opener(*, profile: dict, prospect: dict) -> str:
    """One-sentence personalized first line for a prospect."""
    system = (
        "You write the first line of a cold email: one sentence, under 25 words, about "
        "the prospect or their company, grounded only in the facts given. No flattery, "
        "no questions, no mention of the seller's product."
    )
    prompt = (
        "<seller_profile>\n" + json.dumps({k: profile.get(k) for k in ("company_name", "offering")}, ensure_ascii=False)
        + "\n</seller_profile>\n<prospect>\n" + json.dumps(prospect, ensure_ascii=False)
        + "\n</prospect>\n\nWrite the opener. If the facts are too thin for anything specific, "
        "write a short line about their role at their company."
    )
    return _parse(Opener, system=system, prompt=prompt, effort="low", max_tokens=1000).opener.strip()
