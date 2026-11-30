"""Map event-directory labels onto the slugs used by Webflow imports.

Webflow rows already store slugs (``in-person``, ``not-publicly-disclosed``).
Admin create, bulk sync, and AI drafts have been storing the display labels.
This module is the one place that rewrites a known label to its slug. Unknown
values are left unchanged so free-text AI categories are not turned into new
slugs.
"""

from __future__ import annotations

import re
import unicodedata

INDUSTRY_LABELS = (
    "Agriculture, Horticulture & Pet Industry",
    "AI & Machine Learning",
    "APIs",
    "Asset Management",
    "Automotive & Mobility",
    "BFSI",
    "Blockchain",
    "Climate & Energy Tech",
    "Cybersecurity",
    "DevOps & Engineering",
    "E-commerce & DTC Consumers",
    "EdTech",
    "Engineering",
    "Fashion Technology, Apparel, Retail",
    "Fintech",
    "Food, Beverage & Hospitality",
    "Frontend Development",
    "HealthTech",
    "HR Tech & Future of Work",
    "Insurance & InsurTech",
    "Investment Banking & Financial Services",
    "Jewelry, Watches & Luxury Accessories",
    "Manufacturing",
    "Marketing and Growth",
    "MarTech",
    "Media and Advertising",
    "Media, Sports, & Entertainment",
    "MSP & IT Services",
    "Pharmaceuticals",
    "Real Estate & Property Management",
    "SaaS",
    "Sales & RevOps",
    "Software Architecture",
    "Software Development",
    "Software Testing",
    "Technology",
    "Telecommunication",
    "Travel & Tourism",
    "Web Technologies",
)

_FORMAT_PAIRS = (
    ("In-person", "in-person"),
    ("In Person", "in-person"),
    ("Physical / In-person", "in-person"),
    ("Hybrid", "hybrid"),
    ("Virtual", "virtual"),
)

_AUDIENCE_PAIRS = (
    ("Enterprise (500+)", "enterprise-500"),
    ("Mid-market (51–500)", "mid-market-51-500"),
    ("Mid-market (51-500)", "mid-market-51-500"),
    ("Mixed / Varies", "mixed-varies"),
    ("SMB (1–50)", "smb-1-50"),
    ("SMB (1-50)", "smb-1-50"),
)

_PRICE_PAIRS = (
    ("$1500–$3000", "1500--3000"),
    ("$1500-$3000", "1500--3000"),
    ("1500-3000", "1500--3000"),
    ("$3000+", "3000"),
    ("3000+", "3000"),
    ("$500–$1500", "500--1500"),
    ("$500-$1500", "500--1500"),
    ("500-1500", "500--1500"),
    ("Free", "free"),
    ("NPD", "not-publicly-disclosed"),
    ("n.p.d.", "not-publicly-disclosed"),
    ("Not publicly disclosed", "not-publicly-disclosed"),
    ("Not Publicly Disclosed", "not-publicly-disclosed"),
    ("Under $500", "under-500"),
)

TAXONOMY_FIELDS = ("industry", "format", "audience_segment", "price_bracket")

_FIELD_LIMITS = {
    "format": 64,
    "industry": 128,
    "audience_segment": 128,
    "price_bracket": 64,
}


def _taxonomy_key(value: str) -> str:
    text = unicodedata.normalize("NFKD", value or "")
    text = text.encode("ascii", "ignore").decode("ascii").lower()
    text = text.replace(".", "")
    text = re.sub(r"[^a-z0-9+]+", " ", text)
    return " ".join(text.split())


def _alias_map(pairs: tuple[tuple[str, str], ...]) -> dict[str, str]:
    aliases: dict[str, str] = {}
    for label, slug in pairs:
        aliases[_taxonomy_key(label)] = slug
        aliases[_taxonomy_key(slug)] = slug
    return aliases


# Stored Webflow slugs. "&" becomes "and" only where the catalog already did.
_INDUSTRY_SLUGS = {
    "Agriculture, Horticulture & Pet Industry": "agriculture-horticulture-pet-industry",
    "AI & Machine Learning": "ai-and-machine-learning",
    "APIs": "apis",
    "Asset Management": "asset-management",
    "Automotive & Mobility": "automotive-mobility",
    "BFSI": "bfsi",
    "Blockchain": "blockchain",
    "Climate & Energy Tech": "climate-and-energy-tech",
    "Cybersecurity": "cybersecurity",
    "DevOps & Engineering": "devops-and-eng",
    "E-commerce & DTC Consumers": "e-commerce-and-dtc-consumers",
    "EdTech": "edtech",
    "Engineering": "engineering",
    "Fashion Technology, Apparel, Retail": "fashion-technology-apparel-retail",
    "Fintech": "fintech",
    "Food, Beverage & Hospitality": "food-beverage-hospitality",
    "Frontend Development": "frontend-development",
    "HealthTech": "healthtech",
    "HR Tech & Future of Work": "hr-tech-and-future-of-work",
    "Insurance & InsurTech": "insurance-insurtech",
    "Investment Banking & Financial Services": "investment-banking-financial-services",
    "Jewelry, Watches & Luxury Accessories": "jewelry-watches-luxury-accessories",
    "Manufacturing": "manufacturing",
    "Marketing and Growth": "marketing-and-growth",
    "MarTech": "martech",
    "Media and Advertising": "media-and-advertising",
    "Media, Sports, & Entertainment": "media-sports-entertainment",
    "MSP & IT Services": "msp-it-services",
    "Pharmaceuticals": "pharmaceuticals",
    "Real Estate & Property Management": "real-estate-property-management",
    "SaaS": "saas",
    "Sales & RevOps": "sales-and-revops",
    "Software Architecture": "software-architecture",
    "Software Development": "software-development",
    "Software Testing": "software-testing",
    "Technology": "technology",
    "Telecommunication": "telecommunication",
    "Travel & Tourism": "travel-tourism",
    "Web Technologies": "web-technologies",
}


def _industry_pairs() -> tuple[tuple[str, str], ...]:
    return tuple(_INDUSTRY_SLUGS.items())


_ALIASES = {
    "format": _alias_map(_FORMAT_PAIRS),
    "audience_segment": _alias_map(_AUDIENCE_PAIRS),
    "price_bracket": _alias_map(_PRICE_PAIRS),
    "industry": _alias_map(_industry_pairs()),
}


def normalize_taxonomy_value(value: str, *, field: str) -> str:
    """Return the canonical slug for a known label, or the original text."""
    raw = (value or "").strip()
    if not raw:
        return ""
    aliases = _ALIASES.get(field) or {}
    return aliases.get(_taxonomy_key(raw), raw)


def apply_directory_taxonomy(fields: dict) -> dict:
    """Rewrite known taxonomy labels on an entry field dict. In place."""
    for key, limit in _FIELD_LIMITS.items():
        if key not in fields or fields[key] is None:
            continue
        fields[key] = normalize_taxonomy_value(str(fields[key]), field=key)[:limit]
    return fields
