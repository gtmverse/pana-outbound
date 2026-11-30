"""Detect page language from HTML / text heuristics."""

from __future__ import annotations

import re
from typing import Any


# Common non-English script / stopword hints (lightweight, no extra deps)
_SCRIPT_HINTS: list[tuple[str, str]] = [
    (r"[\u3040-\u30ff]", "ja"),  # Hiragana/Katakana
    (r"[\u4e00-\u9fff]", "zh"),  # CJK
    (r"[\u0400-\u04ff]", "ru"),  # Cyrillic
    (r"[\u0600-\u06ff]", "ar"),  # Arabic
    (r"[\u0e00-\u0e7f]", "th"),  # Thai
    (r"[\u0900-\u097f]", "hi"),  # Devanagari
    (r"[\uac00-\ud7af]", "ko"),  # Hangul
]

_STOPWORD_HINTS: list[tuple[str, tuple[str, ...]]] = [
    ("de", ("und", "der", "die", "das", "mit", "für", "auf")),
    ("fr", ("les", "des", "une", "pour", "avec", "dans", "sur")),
    ("es", ("los", "las", "una", "para", "con", "del", "por")),
    ("pt", ("os", "uma", "para", "com", "dos", "das", "pelo")),
    ("it", ("gli", "una", "per", "con", "dell", "sono", "nel")),
    ("nl", ("het", "een", "van", "voor", "met", "op", "aan")),
    ("pl", ("oraz", "się", "nie", "jak", "czy", "przez")),
    ("en", ("the", "and", "with", "for", "from", "this")),
]


def normalize_lang_code(value: str) -> str:
    raw = (value or "").strip().lower().replace("_", "-")
    if not raw:
        return ""
    # html lang="en-US" → en
    primary = raw.split("-")[0]
    if re.fullmatch(r"[a-z]{2,3}", primary):
        return primary
    return ""


def detect_html_lang(html: str) -> str:
    if not html:
        return ""
    m = re.search(
        r"""<html[^>]*\slang\s*=\s*["']([^"']+)["']""",
        html[:4000],
        re.I,
    )
    if m:
        return normalize_lang_code(m.group(1))
    m = re.search(
        r"""<meta[^>]+http-equiv=["']content-language["'][^>]+content=["']([^"']+)["']""",
        html[:8000],
        re.I,
    )
    if m:
        return normalize_lang_code(m.group(1).split(",")[0])
    m = re.search(
        r"""<meta[^>]+content=["']([^"']+)["'][^>]+http-equiv=["']content-language["']""",
        html[:8000],
        re.I,
    )
    if m:
        return normalize_lang_code(m.group(1).split(",")[0])
    return ""


def detect_text_language(text: str) -> str:
    sample = (text or "")[:4000]
    if not sample.strip():
        return ""

    for pattern, code in _SCRIPT_HINTS:
        if re.search(pattern, sample):
            return code

    words = re.findall(r"[a-zàâäáãåæçéèêëíìîïñóòôöõøœúùûüýÿß]{3,}", sample.lower())
    if len(words) < 8:
        return ""

    best_code = ""
    best_hits = 0
    for code, stops in _STOPWORD_HINTS:
        hits = sum(1 for w in words if w in stops)
        if hits > best_hits:
            best_hits = hits
            best_code = code
    if best_hits >= 2:
        return best_code
    return ""


def detect_page_language(*, html: str = "", text: str = "", header_lang: str = "") -> dict[str, Any]:
    """
    Return {language, method, confidence}.
    Prefer HTML lang / Content-Language, then script/stopword heuristics.
    """
    for value, method, conf in (
        (normalize_lang_code(header_lang), "http_header", 0.9),
        (detect_html_lang(html), "html_lang", 0.85),
    ):
        if value:
            return {"language": value, "method": method, "confidence": conf}

    guessed = detect_text_language(text)
    if guessed:
        return {"language": guessed, "method": "heuristic", "confidence": 0.55}
    return {"language": "", "method": "unknown", "confidence": 0.0}
