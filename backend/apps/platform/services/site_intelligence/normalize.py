"""Dedupe and normalize extracted entities."""

from __future__ import annotations

import re
from typing import Any


def _norm_key(entity_type: str, name: str, company: str = "") -> str:
    def clean(s: str) -> str:
        s = (s or "").lower().strip()
        s = re.sub(r"[^a-z0-9\s]", "", s)
        s = re.sub(r"\s+", " ", s)
        return s

    return f"{entity_type}|{clean(name)}|{clean(company)}"


def _name_key(etype: str, name: str, company: str) -> str:
    if etype in ("sponsor", "exhibitor", "other"):
        return _norm_key(etype, name, "")
    return _norm_key(etype, name, company if etype in ("speaker", "attendee") else "")


def _linkedin_key(etype: str, linkedin: str) -> str | None:
    li = (linkedin or "").strip().lower().rstrip("/")
    if li and "linkedin.com/" in li:
        return f"{etype}|li|{li}"
    return None


def _merge_pair(base: dict[str, Any], other: dict[str, Any]) -> dict[str, Any]:
    out = dict(base)
    for field in (
        "title",
        "company",
        "tier",
        "bio",
        "language",
        "name_en",
        "title_en",
        "company_en",
        "tier_en",
        "bio_en",
        "photo_url",
        "website",
        "linkedin_url",
        "twitter_url",
        "evidence_snippet",
    ):
        if not (out.get(field) or "").strip() and (other.get(field) or "").strip():
            out[field] = other[field]
    if len((other.get("name") or "")) > len((out.get("name") or "")):
        out["name"] = other["name"]
    out["confidence"] = max(
        float(out.get("confidence") or 0),
        float(other.get("confidence") or 0),
    )
    methods = set()
    for m in (
        (out.get("extraction_method") or "").split("+")
        + (other.get("extraction_method") or "").split("+")
    ):
        if m.strip():
            methods.add(m.strip())
    if methods:
        out["extraction_method"] = "+".join(sorted(methods))
    if not out.get("source_page_id") and other.get("source_page_id"):
        out["source_page_id"] = other["source_page_id"]
    return out


def merge_entities(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Merge duplicates by LinkedIn URL and/or normalized name."""
    by_key: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    # aliases so linkedin-only and name-only rows collapse
    alias: dict[str, str] = {}

    def resolve(key: str) -> str:
        seen = set()
        while key in alias and key not in seen:
            seen.add(key)
            key = alias[key]
        return key

    def link_keys(a: str, b: str) -> str:
        a, b = resolve(a), resolve(b)
        if a == b:
            return a
        alias[b] = a
        if b in by_key and a in by_key:
            by_key[a] = _merge_pair(by_key[a], by_key.pop(b))
            order[:] = [k for k in order if k != b]
        elif b in by_key and a not in by_key:
            by_key[a] = by_key.pop(b)
            order[:] = [a if k == b else k for k in order]
        return a

    for row in rows:
        name = (row.get("name") or "").strip()
        if not name:
            continue
        etype = (row.get("entity_type") or "").strip()
        company = (row.get("company") or "").strip()
        nkey = _name_key(etype, name, company)
        lkey = _linkedin_key(etype, row.get("linkedin_url") or "")

        primary = None
        if lkey and resolve(lkey) in by_key:
            primary = resolve(lkey)
        elif resolve(nkey) in by_key:
            primary = resolve(nkey)

        if primary is None:
            primary = lkey or nkey
            by_key[primary] = dict(row)
            order.append(primary)
        else:
            # Prefer higher conf / longer name as base
            existing = by_key[primary]
            new_conf = float(row.get("confidence") or 0)
            old_conf = float(existing.get("confidence") or 0)
            prefer_new = new_conf > old_conf or (
                new_conf >= old_conf
                and len(name) > len((existing.get("name") or ""))
            )
            base = dict(row) if prefer_new else dict(existing)
            other = existing if prefer_new else row
            by_key[primary] = _merge_pair(base, other)

        if lkey:
            link_keys(primary, lkey)
            primary = resolve(primary)
        link_keys(primary, nkey)

    # Rebuild order with resolved keys only
    final_order: list[str] = []
    seen: set[str] = set()
    for key in order:
        rk = resolve(key)
        if rk in by_key and rk not in seen:
            seen.add(rk)
            final_order.append(rk)
    return [by_key[k] for k in final_order]
