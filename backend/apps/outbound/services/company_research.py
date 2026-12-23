"""Company research: what a prospect's company says about itself on its website.

Quill writes each prospect's emails from these notes plus the Apollo record.
Notes are stored on the Account, so everyone emailed at the same company shares
one website read, and refreshed after RESEARCH_TTL. Research is best-effort: if
the site can't be read or the AI call fails, Quill writes without it.
"""

from __future__ import annotations

import logging
from datetime import timedelta

from django.utils import timezone

from apps.outbound.models import Account
from apps.outbound.services import ai, sandbox, website

logger = logging.getLogger(__name__)

RESEARCH_TTL = timedelta(days=30)
# A few pages is enough for what they do, who for and what's new; keeps each
# prospect's write fast.
RESEARCH_PAGES = 3
RESEARCH_CHARS = 20_000


def _seller(profile: dict) -> dict:
    return {k: profile.get(k) for k in ("company_name", "offering", "value_props") if profile.get(k)}


def site_url(account: Account | None, org: dict | None = None) -> str:
    org = org or {}
    url = (account.website_url if account else "") or org.get("website_url") or ""
    if not url:
        domain = (account.domain if account else "") or org.get("primary_domain") or ""
        url = f"https://{domain}" if domain else ""
    return website.normalize_url(url)


def _fresh(account: Account) -> bool:
    return bool(account.researched_at and timezone.now() - account.researched_at < RESEARCH_TTL)


def research_for(account: Account | None, profile: dict, *, org: dict | None = None) -> dict:
    """Research notes for this company ({} when there's nothing to go on).

    Reuses notes younger than RESEARCH_TTL. A site that can't be read is
    remembered as empty for the same period, so it isn't fetched for every
    person at that company; an AI failure is not remembered and is retried.
    """
    if account is None:
        return {}
    if _fresh(account):
        return dict(account.research or {})
    url = site_url(account, org)
    if not url:
        return {}
    if sandbox.ai_enabled():
        site_text = ""  # the sandbox writes notes without touching the network
    else:
        try:
            site_text = website.fetch_site_text(url, max_pages=RESEARCH_PAGES, total_chars=RESEARCH_CHARS)
        except website.WebsiteFetchError as exc:
            logger.info("Company research: can't read %s (%s)", url, exc)
            _store(account, {})
            return {}
        except Exception:
            logger.exception("Company research: fetching %s failed", url)
            return {}
    try:
        notes = ai.research_company(
            seller=_seller(profile), company=account.name, url=url, site_text=site_text
        )
    except Exception:
        logger.exception("Company research: AI notes for %s failed", account.name)
        return {}
    research = {**notes.model_dump(), "source_url": url}
    if not (research["what_they_do"].strip() or research["details"]):
        research = {}
    _store(account, research)
    return research


def _store(account: Account, research: dict) -> None:
    account.research = research
    account.researched_at = timezone.now()
    account.save(update_fields=["research", "researched_at", "updated_at"])


def for_prompt(research: dict) -> dict:
    """The notes as Quill sees them (no bookkeeping fields)."""
    if not research:
        return {}
    return {
        k: research[k]
        for k in ("what_they_do", "who_they_sell_to", "details", "angles")
        if research.get(k)
    }
