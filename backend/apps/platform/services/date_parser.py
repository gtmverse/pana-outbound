"""Parse event date strings from curated CSV exports."""

from __future__ import annotations

import re
from datetime import date, datetime

_MONTHS = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}

# Month name (abbrev or full), optional day, optional comma, optional year
_MONTH_DAY_YEAR = re.compile(
    r"(?P<month>[A-Za-z]+)\s+(?P<day>\d{1,2})\s*,?\s*(?P<year>20\d{2})?",
    re.IGNORECASE,
)
_DAY_MONTH_YEAR = re.compile(
    r"(?P<day>\d{1,2})\s+(?P<month>[A-Za-z]+)\s*,?\s*(?P<year>20\d{2})?",
    re.IGNORECASE,
)
_MONTH_YEAR_ONLY = re.compile(
    r"^(?P<month>[A-Za-z]+)\s+(?P<year>20\d{2})\s*$",
    re.IGNORECASE,
)
_SHORT_SAME_MONTH_RANGE = re.compile(
    r"(?P<month>[A-Za-z]+)\s+(?P<start_day>\d{1,2})\s*[-–]\s*(?P<end_day>\d{1,2})"
    r"\s*,?\s*(?P<year>20\d{2})?",
    re.IGNORECASE,
)
# European: "9–12 June 2026" / "23 - 24 September, 2026"
_DAY_RANGE_THEN_MONTH = re.compile(
    r"(?P<start_day>\d{1,2})\s*[-–]\s*(?P<end_day>\d{1,2})\s+"
    r"(?P<month>[A-Za-z]+)\s*,?\s*(?P<year>20\d{2})?",
    re.IGNORECASE,
)
_RANGE_SPLIT = re.compile(r"\s*[-–]\s*")
_ISO_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_ISO_RANGE = re.compile(
    r"^(\d{4})-(\d{2})-(\d{2})\s*[-–—]\s*(\d{4})-(\d{2})-(\d{2})$"
)


def _build_date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _month_num(token: str) -> int | None:
    return _MONTHS.get((token or "").strip().lower())


def _parse_one_date(fragment: str, default_year: int | None) -> date | None:
    """Parse a single date fragment like 'Sep 16, 2026', 'Jun 03', or '28 Sep, 2026'."""
    text = re.sub(r"\s+", " ", (fragment or "").strip())
    if not text:
        return None

    match = _MONTH_DAY_YEAR.search(text)
    if match and _month_num(match.group("month")):
        # Reject matching day from inside a year (e.g. "Nov 2026" → day=20)
        day_start = match.start("day")
        if day_start + 4 <= len(text) and re.match(r"20\d{2}", text[day_start : day_start + 4]):
            match = None
        else:
            month = _month_num(match.group("month"))
            day = int(match.group("day"))
            year = int(match.group("year")) if match.group("year") else default_year
            if month and year:
                return _build_date(year, month, day)

    match = _DAY_MONTH_YEAR.search(text)
    if match:
        month = _month_num(match.group("month"))
        day = int(match.group("day"))
        year = int(match.group("year")) if match.group("year") else default_year
        if month and year:
            return _build_date(year, month, day)

    return None


def _parse_iso_dates(text: str) -> tuple[date, date] | None:
    """Parse YYYY-MM-DD or an ISO range separated by a hyphen or dash."""
    ranged = _ISO_RANGE.match(text)
    if ranged:
        start = _build_date(
            int(ranged.group(1)), int(ranged.group(2)), int(ranged.group(3))
        )
        end = _build_date(
            int(ranged.group(4)), int(ranged.group(5)), int(ranged.group(6))
        )
        if start and end:
            if end < start:
                start, end = end, start
            return start, end
        return None
    single = _ISO_DATE.match(text)
    if not single:
        return None
    parsed = _build_date(int(single.group(1)), int(single.group(2)), int(single.group(3)))
    if not parsed:
        return None
    return parsed, parsed


def parse_event_dates(raw: str) -> tuple[date | None, date | None, str]:
    """
    Best-effort parse for strings like:
    - Sep 16-18, 2026
    - Sep 16, 2026 - Sept 18, 2026
    - Sept 29, 2026 - Oct 1, 2026
    - 28 Sep, 2026 – 30 Sep, 2026
    - July 1, 2026
    - Nov 2026
    - November 2026(exact dates NPD)
    - 2026-11-04
    - 2026-09-09 – 2026-09-11
    """
    text = (raw or "").strip()
    if not text:
        return None, None, text

    normalized_iso = re.sub(r"\s+", " ", text).strip()
    iso = _parse_iso_dates(normalized_iso)
    if iso:
        return iso[0], iso[1], text

    lowered = text.lower()
    if "npd" in lowered or "tbd" in lowered or "n/a" in lowered:
        return None, None, text

    # Normalize whitespace (e.g. "Oct 22 , 2026")
    normalized = re.sub(r"\s+", " ", text)
    normalized = re.sub(r"\s+,", ",", normalized)

    year_match = re.search(r"(20\d{2})", normalized)
    default_year = int(year_match.group(1)) if year_match else None
    if default_year is None:
        return None, None, text

    # Full range with a date on each side: "Sep 16, 2026 - Sept 18, 2026"
    # Prefer splitting only when both sides look like dates (contain a month token).
    parts = _RANGE_SPLIT.split(normalized, maxsplit=1)
    if len(parts) == 2:
        left, right = parts[0].strip(), parts[1].strip()
        left_has_month = bool(re.search(r"[A-Za-z]{3,}", left))
        right_has_month = bool(re.search(r"[A-Za-z]{3,}", right))
        if left_has_month and right_has_month:
            start = _parse_one_date(left, default_year)
            end = _parse_one_date(right, default_year)
            if start and end:
                if end < start:
                    start, end = end, start
                return start, end, text

    # Same-month short range: "Sep 16-18, 2026"
    short = _SHORT_SAME_MONTH_RANGE.search(normalized)
    if short:
        month = _month_num(short.group("month"))
        if month:
            year = int(short.group("year")) if short.group("year") else default_year
            start = _build_date(year, month, int(short.group("start_day")))
            end = _build_date(year, month, int(short.group("end_day")))
            if start and end:
                return start, end, text

    # Day range then month: "9–12 June 2026"
    euro = _DAY_RANGE_THEN_MONTH.search(normalized)
    if euro:
        month = _month_num(euro.group("month"))
        if month:
            year = int(euro.group("year")) if euro.group("year") else default_year
            start = _build_date(year, month, int(euro.group("start_day")))
            end = _build_date(year, month, int(euro.group("end_day")))
            if start and end:
                return start, end, text

    # Month-only before single-day so "Nov 2026" is not parsed as Nov 20
    month_only = _MONTH_YEAR_ONLY.match(normalized)
    if month_only:
        month = _month_num(month_only.group("month"))
        if month:
            start = _build_date(int(month_only.group("year")), month, 1)
            return start, None, text

    single = _parse_one_date(normalized, default_year)
    if single:
        return single, single, text

    for fmt in ("%b %d, %Y", "%B %d, %Y", "%b %d %Y", "%B %d %Y"):
        try:
            parsed = datetime.strptime(normalized, fmt).date()
            return parsed, parsed, text
        except ValueError:
            continue

    return None, None, text
