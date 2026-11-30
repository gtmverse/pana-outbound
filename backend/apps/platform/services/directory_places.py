"""Normalise directory locations to a country, region, and city.

Uses pycountry for country names plus a curated alias list for cities,
hyphenated slugs, and region nicknames (UAE, SEA, APAC, EMEA).
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

try:
    import pycountry
except ImportError:  # pragma: no cover - dependency is declared in requirements
    pycountry = None


def _register(region: str, codes: str, into: dict[str, str]) -> None:
    for code in codes.split():
        into[code] = region


_REGION_BY_COUNTRY: dict[str, str] = {}
_register(
    "europe",
    "AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT "
    "LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA",
    _REGION_BY_COUNTRY,
)
_register("north_america", "US CA", _REGION_BY_COUNTRY)
_register(
    "latam",
    "MX AR BO BR CL CO CR CU DO EC SV GT GY HT HN JM NI PA PY PE SR UY VE BZ",
    _REGION_BY_COUNTRY,
)
_register(
    "middle_east",
    "AE BH IQ IL JO KW LB OM PS QA SA SY TR YE IR",
    _REGION_BY_COUNTRY,
)
_register(
    "africa",
    "DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN "
    "GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD "
    "TZ TG TN UG ZM ZW",
    _REGION_BY_COUNTRY,
)
_register("oceania", "AU NZ FJ PG WS SB VU NC PF", _REGION_BY_COUNTRY)
_register(
    "asia",
    "AF AM AZ BD BT BN KH CN GE HK IN ID JP KZ KG LA MO MY MV MN MM NP KP KR "
    "SG LK TW TJ TH TL TM UZ VN PH",
    _REGION_BY_COUNTRY,
)

SOUTHEAST_ASIA = frozenset(
    {"SG", "MY", "TH", "ID", "VN", "PH", "MM", "KH", "LA", "BN", "TL"}
)

BROAD_REGION_GROUPS = {
    "europe": frozenset({"europe"}),
    "asia": frozenset({"asia"}),
    "apac": frozenset({"asia", "oceania"}),
    "southeast_asia": frozenset({"asia"}),
    "middle_east": frozenset({"middle_east"}),
    "latam": frozenset({"latam"}),
    "north_america": frozenset({"north_america"}),
    "africa": frozenset({"africa"}),
    "oceania": frozenset({"oceania"}),
    "emea": frozenset({"europe", "middle_east", "africa"}),
}

REGION_ALIASES = {
    "europe": "europe",
    "european": "europe",
    "eu": "europe",
    "asia": "asia",
    "asian": "asia",
    "apac": "apac",
    "asia pacific": "apac",
    "asia-pacific": "apac",
    "southeast asia": "southeast_asia",
    "south east asia": "southeast_asia",
    "sea": "southeast_asia",
    "middle east": "middle_east",
    "middle eastern": "middle_east",
    "mea": "middle_east",
    "latam": "latam",
    "latin america": "latam",
    "south america": "latam",
    "north america": "north_america",
    "africa": "africa",
    "oceania": "oceania",
    "anz": "oceania",
    "emea": "emea",
}

COUNTRY_ALIASES = {
    "uae": "AE",
    "u a e": "AE",
    "united arab emirates": "AE",
    "uk": "GB",
    "u k": "GB",
    "united kingdom": "GB",
    "great britain": "GB",
    "britain": "GB",
    "england": "GB",
    "scotland": "GB",
    "wales": "GB",
    "usa": "US",
    "u s a": "US",
    "u s": "US",
    "united states": "US",
    "united states of america": "US",
    "america": "US",
    "us": "US",
    "india": "IN",
    "germany": "DE",
    "france": "FR",
    "singapore": "SG",
    "spain": "ES",
    "italy": "IT",
    "japan": "JP",
    "china": "CN",
    "australia": "AU",
    "canada": "CA",
    "brazil": "BR",
    "mexico": "MX",
    "netherlands": "NL",
    "holland": "NL",
    "the netherlands": "NL",
    "south korea": "KR",
    "korea": "KR",
    "russia": "RU",
    "vietnam": "VN",
    "viet nam": "VN",
    "czech republic": "CZ",
    "czechia": "CZ",
    "ivory coast": "CI",
    "cote d ivoire": "CI",
}

# alias, canonical city, ISO country
_CITY_ROWS = [
    ("abu dhabi", "Abu Dhabi", "AE"),
    ("dubai", "Dubai", "AE"),
    ("sharjah", "Sharjah", "AE"),
    ("bengaluru", "Bengaluru", "IN"),
    ("bangalore", "Bengaluru", "IN"),
    ("mumbai", "Mumbai", "IN"),
    ("bombay", "Mumbai", "IN"),
    ("new delhi", "New Delhi", "IN"),
    ("delhi", "New Delhi", "IN"),
    ("hyderabad", "Hyderabad", "IN"),
    ("chennai", "Chennai", "IN"),
    ("madras", "Chennai", "IN"),
    ("pune", "Pune", "IN"),
    ("kolkata", "Kolkata", "IN"),
    ("calcutta", "Kolkata", "IN"),
    ("ahmedabad", "Ahmedabad", "IN"),
    ("noida", "Noida", "IN"),
    ("gurugram", "Gurugram", "IN"),
    ("gurgaon", "Gurugram", "IN"),
    ("jaipur", "Jaipur", "IN"),
    ("kochi", "Kochi", "IN"),
    ("cochin", "Kochi", "IN"),
    ("thiruvananthapuram", "Thiruvananthapuram", "IN"),
    ("trivandrum", "Thiruvananthapuram", "IN"),
    ("kozhikode", "Kozhikode", "IN"),
    ("calicut", "Kozhikode", "IN"),
    ("thrissur", "Thrissur", "IN"),
    ("panaji", "Panaji", "IN"),
    ("lucknow", "Lucknow", "IN"),
    ("chandigarh", "Chandigarh", "IN"),
    ("singapore", "Singapore", "SG"),
    ("bangkok", "Bangkok", "TH"),
    ("kuala lumpur", "Kuala Lumpur", "MY"),
    ("jakarta", "Jakarta", "ID"),
    ("manila", "Manila", "PH"),
    ("ho chi minh", "Ho Chi Minh City", "VN"),
    ("hanoi", "Hanoi", "VN"),
    ("tokyo", "Tokyo", "JP"),
    ("osaka", "Osaka", "JP"),
    ("seoul", "Seoul", "KR"),
    ("hong kong", "Hong Kong", "HK"),
    ("shanghai", "Shanghai", "CN"),
    ("beijing", "Beijing", "CN"),
    ("sydney", "Sydney", "AU"),
    ("melbourne", "Melbourne", "AU"),
    ("london", "London", "GB"),
    ("paris", "Paris", "FR"),
    ("berlin", "Berlin", "DE"),
    ("munich", "Munich", "DE"),
    ("frankfurt", "Frankfurt", "DE"),
    ("amsterdam", "Amsterdam", "NL"),
    ("rotterdam", "Rotterdam", "NL"),
    ("barcelona", "Barcelona", "ES"),
    ("madrid", "Madrid", "ES"),
    ("dublin", "Dublin", "IE"),
    ("lisbon", "Lisbon", "PT"),
    ("rome", "Rome", "IT"),
    ("milan", "Milan", "IT"),
    ("zurich", "Zurich", "CH"),
    ("geneva", "Geneva", "CH"),
    ("vienna", "Vienna", "AT"),
    ("brussels", "Brussels", "BE"),
    ("stockholm", "Stockholm", "SE"),
    ("copenhagen", "Copenhagen", "DK"),
    ("oslo", "Oslo", "NO"),
    ("helsinki", "Helsinki", "FI"),
    ("warsaw", "Warsaw", "PL"),
    ("prague", "Prague", "CZ"),
    ("budapest", "Budapest", "HU"),
    ("istanbul", "Istanbul", "TR"),
    ("tel aviv", "Tel Aviv", "IL"),
    ("riyadh", "Riyadh", "SA"),
    ("jeddah", "Jeddah", "SA"),
    ("doha", "Doha", "QA"),
    ("cairo", "Cairo", "EG"),
    ("johannesburg", "Johannesburg", "ZA"),
    ("cape town", "Cape Town", "ZA"),
    ("lagos", "Lagos", "NG"),
    ("nairobi", "Nairobi", "KE"),
    ("new york", "New York", "US"),
    ("nyc", "New York", "US"),
    ("san francisco", "San Francisco", "US"),
    ("los angeles", "Los Angeles", "US"),
    ("las vegas", "Las Vegas", "US"),
    ("chicago", "Chicago", "US"),
    ("boston", "Boston", "US"),
    ("austin", "Austin", "US"),
    ("seattle", "Seattle", "US"),
    ("miami", "Miami", "US"),
    ("orlando", "Orlando", "US"),
    ("atlanta", "Atlanta", "US"),
    ("dallas", "Dallas", "US"),
    ("houston", "Houston", "US"),
    ("denver", "Denver", "US"),
    ("washington", "Washington", "US"),
    ("toronto", "Toronto", "CA"),
    ("vancouver", "Vancouver", "CA"),
    ("montreal", "Montreal", "CA"),
    ("mexico city", "Mexico City", "MX"),
    ("sao paulo", "Sao Paulo", "BR"),
    ("rio de janeiro", "Rio de Janeiro", "BR"),
    ("buenos aires", "Buenos Aires", "AR"),
    ("santiago", "Santiago", "CL"),
    ("bogota", "Bogota", "CO"),
    ("lima", "Lima", "PE"),
]

CITY_ALIASES: dict[str, tuple[str, str, str]] = {}
CANONICAL_CITY_COUNTRY: dict[str, str] = {}
for _alias, _canonical, _country in _CITY_ROWS:
    CITY_ALIASES[_alias] = (
        _canonical,
        _country,
        _REGION_BY_COUNTRY.get(_country, ""),
    )
    CANONICAL_CITY_COUNTRY[_canonical] = _country

_SPELLINGS: dict[str, list[str]] = {}
for _alias, (_canonical, _country, _region) in CITY_ALIASES.items():
    _SPELLINGS.setdefault(_canonical, [])
    if _alias not in _SPELLINGS[_canonical]:
        _SPELLINGS[_canonical].append(_alias)

# canonical state, spellings, country, main cities (canonical names)
_STATE_ROWS = [
    ("Andhra Pradesh", ("andhra pradesh",), "IN", ("Visakhapatnam",)),
    ("Arunachal Pradesh", ("arunachal pradesh",), "IN", ()),
    ("Assam", ("assam",), "IN", ("Guwahati",)),
    ("Bihar", ("bihar",), "IN", ("Patna",)),
    ("Chhattisgarh", ("chhattisgarh",), "IN", ()),
    ("Goa", ("goa",), "IN", ("Panaji",)),
    ("Gujarat", ("gujarat",), "IN", ("Ahmedabad",)),
    ("Haryana", ("haryana",), "IN", ("Gurugram",)),
    ("Himachal Pradesh", ("himachal pradesh",), "IN", ()),
    ("Jharkhand", ("jharkhand",), "IN", ()),
    ("Karnataka", ("karnataka",), "IN", ("Bengaluru",)),
    ("Kerala", ("kerala",), "IN", ("Kochi", "Thiruvananthapuram", "Kozhikode", "Thrissur")),
    ("Madhya Pradesh", ("madhya pradesh",), "IN", ()),
    ("Maharashtra", ("maharashtra",), "IN", ("Mumbai", "Pune", "Nagpur")),
    ("Manipur", ("manipur",), "IN", ()),
    ("Meghalaya", ("meghalaya",), "IN", ()),
    ("Mizoram", ("mizoram",), "IN", ()),
    ("Nagaland", ("nagaland",), "IN", ()),
    ("Odisha", ("odisha", "orissa"), "IN", ()),
    ("Punjab", ("punjab",), "IN", ()),
    ("Rajasthan", ("rajasthan",), "IN", ("Jaipur",)),
    ("Sikkim", ("sikkim",), "IN", ()),
    ("Tamil Nadu", ("tamil nadu",), "IN", ("Chennai",)),
    ("Telangana", ("telangana",), "IN", ("Hyderabad",)),
    ("Tripura", ("tripura",), "IN", ()),
    ("Uttar Pradesh", ("uttar pradesh",), "IN", ("Lucknow", "Noida")),
    ("Uttarakhand", ("uttarakhand",), "IN", ()),
    ("West Bengal", ("west bengal",), "IN", ("Kolkata",)),
    ("Delhi", ("nct of delhi",), "IN", ("New Delhi",)),
    ("Jammu and Kashmir", ("jammu and kashmir",), "IN", ()),
    ("Ladakh", ("ladakh",), "IN", ()),
    ("Chandigarh", ("chandigarh",), "IN", ("Chandigarh",)),
    ("Puducherry", ("puducherry", "pondicherry"), "IN", ()),
    ("Andaman and Nicobar", ("andaman and nicobar", "andaman"), "IN", ()),
    ("Dadra and Nagar Haveli", ("dadra and nagar haveli",), "IN", ()),
    ("Daman and Diu", ("daman and diu",), "IN", ()),
    ("Lakshadweep", ("lakshadweep",), "IN", ()),
    ("Alabama", ("alabama",), "US", ()),
    ("Alaska", ("alaska",), "US", ()),
    ("Arizona", ("arizona",), "US", ()),
    ("Arkansas", ("arkansas",), "US", ()),
    ("California", ("california",), "US", ("Los Angeles", "San Francisco")),
    ("Colorado", ("colorado",), "US", ("Denver",)),
    ("Connecticut", ("connecticut",), "US", ()),
    ("Delaware", ("delaware",), "US", ()),
    ("Florida", ("florida",), "US", ("Miami", "Orlando")),
    ("Georgia", ("georgia",), "US", ("Atlanta",)),
    ("Hawaii", ("hawaii",), "US", ()),
    ("Idaho", ("idaho",), "US", ()),
    ("Illinois", ("illinois",), "US", ("Chicago",)),
    ("Indiana", ("indiana",), "US", ()),
    ("Iowa", ("iowa",), "US", ()),
    ("Kansas", ("kansas",), "US", ()),
    ("Kentucky", ("kentucky",), "US", ()),
    ("Louisiana", ("louisiana",), "US", ()),
    ("Maine", ("maine",), "US", ()),
    ("Maryland", ("maryland",), "US", ()),
    ("Massachusetts", ("massachusetts",), "US", ("Boston",)),
    ("Michigan", ("michigan",), "US", ()),
    ("Minnesota", ("minnesota",), "US", ()),
    ("Mississippi", ("mississippi",), "US", ()),
    ("Missouri", ("missouri",), "US", ()),
    ("Montana", ("montana",), "US", ()),
    ("Nebraska", ("nebraska",), "US", ()),
    ("Nevada", ("nevada",), "US", ("Las Vegas",)),
    ("New Hampshire", ("new hampshire",), "US", ()),
    ("New Jersey", ("new jersey",), "US", ()),
    ("New Mexico", ("new mexico",), "US", ()),
    ("New York", ("new york state",), "US", ("New York",)),
    ("North Carolina", ("north carolina",), "US", ()),
    ("North Dakota", ("north dakota",), "US", ()),
    ("Ohio", ("ohio",), "US", ()),
    ("Oklahoma", ("oklahoma",), "US", ()),
    ("Oregon", ("oregon",), "US", ()),
    ("Pennsylvania", ("pennsylvania",), "US", ()),
    ("Rhode Island", ("rhode island",), "US", ()),
    ("South Carolina", ("south carolina",), "US", ()),
    ("South Dakota", ("south dakota",), "US", ()),
    ("Tennessee", ("tennessee",), "US", ()),
    ("Texas", ("texas",), "US", ("Austin", "Dallas", "Houston")),
    ("Utah", ("utah",), "US", ()),
    ("Vermont", ("vermont",), "US", ()),
    ("Virginia", ("virginia",), "US", ()),
    ("Washington", ("washington state",), "US", ("Seattle",)),
    ("West Virginia", ("west virginia",), "US", ()),
    ("Wisconsin", ("wisconsin",), "US", ()),
    ("Wyoming", ("wyoming",), "US", ()),
    ("Alberta", ("alberta",), "CA", ()),
    ("British Columbia", ("british columbia",), "CA", ("Vancouver",)),
    ("Manitoba", ("manitoba",), "CA", ()),
    ("New Brunswick", ("new brunswick",), "CA", ()),
    ("Newfoundland and Labrador", ("newfoundland and labrador", "newfoundland"), "CA", ()),
    ("Nova Scotia", ("nova scotia",), "CA", ()),
    ("Ontario", ("ontario",), "CA", ("Toronto",)),
    ("Prince Edward Island", ("prince edward island",), "CA", ()),
    ("Quebec", ("quebec",), "CA", ("Montreal",)),
    ("Saskatchewan", ("saskatchewan",), "CA", ()),
]

STATE_ALIASES: dict[str, str] = {}
STATE_COUNTRY: dict[str, str] = {}
STATE_CITIES: dict[str, tuple[str, ...]] = {}
for _name, _aliases, _country, _cities in _STATE_ROWS:
    STATE_COUNTRY[_name] = _country
    STATE_CITIES[_name] = tuple(_cities)
    for _alias in _aliases:
        STATE_ALIASES[_alias] = _name

_TYPOS = (
    ("united sates", "united states"),
    ("untied states", "united states"),
    ("singapure", "singapore"),
)

_US_PRONOUN = re.compile(r"\b(?:for|near|with|to)\s+us\b")


@dataclass
class ParsedPlace:
    country: str = ""
    region: str = ""
    city: str = ""
    countries: tuple[str, ...] = ()
    cities: tuple[str, ...] = ()
    regions: tuple[str, ...] = ()
    states: tuple[str, ...] = ()


def fold_location(text: str) -> str:
    raw = unicodedata.normalize("NFKD", text or "")
    raw = "".join(ch for ch in raw if not unicodedata.combining(ch))
    raw = raw.lower().replace("&", " and ")
    raw = raw.replace("_", " ")
    raw = re.sub(r"[-/]+", " ", raw)
    raw = re.sub(r"[^a-z0-9\s]", " ", raw)
    raw = re.sub(r"\s+", " ", raw).strip()
    for src, dst in _TYPOS:
        raw = raw.replace(src, dst)
    return raw


def region_for_country(code: str) -> str:
    return _REGION_BY_COUNTRY.get((code or "").upper(), "")


def country_name(code: str) -> str:
    iso = (code or "").upper()
    if pycountry is not None:
        row = pycountry.countries.get(alpha_2=iso)
        if row is not None:
            return row.name
    for alias, mapped in COUNTRY_ALIASES.items():
        if mapped == iso and len(alias) > 3:
            return alias
    return iso


def country_labels(code: str) -> list[str]:
    labels = []
    name = country_name(code)
    if name and len(name) >= 3:
        labels.append(name)
    iso = (code or "").upper()
    for alias, mapped in COUNTRY_ALIASES.items():
        if mapped == iso and len(alias) >= 3 and alias not in labels:
            labels.append(alias)
    return labels


def city_spellings(canonical: str) -> list[str]:
    spellings = list(_SPELLINGS.get(canonical) or [canonical.lower()])
    return spellings


def _pycountry_phrases() -> list[tuple[str, str]]:
    cached = getattr(_pycountry_phrases, "_cached", None)
    if cached is not None:
        return cached
    phrases: list[tuple[str, str]] = []
    if pycountry is None:
        _pycountry_phrases._cached = phrases  # type: ignore[attr-defined]
        return phrases
    for row in pycountry.countries:
        names = [getattr(row, "name", "")]
        official = getattr(row, "official_name", "")
        common = getattr(row, "common_name", "")
        if official:
            names.append(official)
        if common:
            names.append(common)
        for name in names:
            phrase = fold_location(name)
            if len(phrase) < 4:
                continue
            phrases.append((phrase, row.alpha_2))
    phrases.sort(key=lambda item: len(item[0]), reverse=True)
    _pycountry_phrases._cached = phrases  # type: ignore[attr-defined]
    return phrases


def _claim(occupied: list[bool], start: int, end: int) -> bool:
    if start < 0 or end > len(occupied) or start >= end:
        return False
    if any(occupied[start:end]):
        return False
    for index in range(start, end):
        occupied[index] = True
    return True


_US_STATE_ABBREVIATIONS = frozenset(
    {
        "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
        "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
        "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
        "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
        "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
        "DC",
    }
)


def _georgia_is_us_state(raw: str, folded: str, cities: list[str]) -> bool:
    """Georgia is the country unless the text is clearly the US state."""
    if re.search(r"\b(?:tbilisi|batumi)\b", folded):
        return False
    if any(CANONICAL_CITY_COUNTRY.get(city) == "US" for city in cities):
        return True
    if re.search(r"\b(?:US|U\.S\.A?\.|USA)\b", raw):
        return True
    return any(re.search(rf"\b{abbr}\b", raw) for abbr in _US_STATE_ABBREVIATIONS)


def parse_place(text: str) -> ParsedPlace:
    raw = text or ""
    folded = fold_location(raw)
    if not folded:
        return ParsedPlace()
    us_is_country = bool(re.search(r"\b(?:US|U\.S\.A?\.|USA)\b", raw))
    occupied = [False] * len(folded)
    regions: list[str] = []
    cities: list[str] = []
    countries: list[str] = []
    states: list[str] = []

    region_phrases = sorted(REGION_ALIASES, key=len, reverse=True)
    for phrase in region_phrases:
        for match in re.finditer(rf"\b{re.escape(phrase)}\b", folded):
            if _claim(occupied, match.start(), match.end()):
                slug = REGION_ALIASES[phrase]
                if slug not in regions:
                    regions.append(slug)

    city_phrases = sorted(CITY_ALIASES, key=len, reverse=True)
    for phrase in city_phrases:
        for match in re.finditer(rf"\b{re.escape(phrase)}\b", folded):
            if _claim(occupied, match.start(), match.end()):
                canonical = CITY_ALIASES[phrase][0]
                if canonical not in cities:
                    cities.append(canonical)

    state_phrases = sorted(STATE_ALIASES, key=len, reverse=True)
    for phrase in state_phrases:
        for match in re.finditer(rf"\b{re.escape(phrase)}\b", folded):
            canonical = STATE_ALIASES[phrase]
            if canonical == "Georgia" and not _georgia_is_us_state(raw, folded, cities):
                continue
            if _claim(occupied, match.start(), match.end()):
                if canonical not in states:
                    states.append(canonical)

    alias_phrases = sorted(COUNTRY_ALIASES, key=len, reverse=True)
    for phrase in alias_phrases:
        if phrase == "us" and not us_is_country:
            continue
        for match in re.finditer(rf"\b{re.escape(phrase)}\b", folded):
            if phrase == "america" and any(
                token in regions for token in ("latam", "north_america")
            ):
                continue
            if _claim(occupied, match.start(), match.end()):
                code = COUNTRY_ALIASES[phrase]
                if code not in countries:
                    countries.append(code)

    for phrase, code in _pycountry_phrases():
        for match in re.finditer(rf"\b{re.escape(phrase)}\b", folded):
            if _claim(occupied, match.start(), match.end()):
                if code not in countries:
                    countries.append(code)

    if states and not countries:
        state_countries = {STATE_COUNTRY[name] for name in states if name in STATE_COUNTRY}
        if len(state_countries) == 1:
            countries = [next(iter(state_countries))]

    if cities:
        city_countries = {
            CANONICAL_CITY_COUNTRY[name]
            for name in cities
            if name in CANONICAL_CITY_COUNTRY
        }
        if len(city_countries) == 1:
            # "Atlanta, Georgia" is the US state, not the country.
            only = next(iter(city_countries))
            countries = [code for code in countries if code == only] or [only]

    region = ""
    if len(regions) == 1 and regions[0] in _REGION_BY_COUNTRY.values():
        region = regions[0]
    elif len(countries) == 1:
        region = region_for_country(countries[0])
    city = cities[0] if len(cities) == 1 else ""
    country = countries[0] if len(countries) == 1 else ""
    return ParsedPlace(
        country=country,
        region=region,
        city=city,
        countries=tuple(countries),
        cities=tuple(cities),
        regions=tuple(regions),
        states=tuple(states),
    )


def _strip_venue_phrase(text: str, venue_name: str) -> str:
    """Drop a venue name before place parsing so 'Sydney Hotel, London' stays London."""
    phrase = fold_location(venue_name)
    if not phrase:
        return text or ""
    folded = fold_location(text)
    cleaned = re.sub(rf"\b{re.escape(phrase)}\b", " ", folded)
    return re.sub(r"\s+", " ", cleaned).strip()


def entry_location_text(entry) -> str:
    payload = getattr(entry, "payload", None)
    payload = payload if isinstance(payload, dict) else {}
    venue = payload.get("venue") if isinstance(payload.get("venue"), dict) else {}
    enriched = payload.get("enriched") if isinstance(payload.get("enriched"), dict) else {}
    venue_name = str(payload.get("venue_name") or venue.get("name") or "").strip()
    # City and country decide the normalised place. The venue name is display-only.
    structured = [
        str(value).strip()
        for value in (
            venue.get("city"),
            venue.get("state"),
            venue.get("country"),
            enriched.get("city"),
            enriched.get("country"),
            enriched.get("region"),
        )
        if value
    ]
    location = _strip_venue_phrase(getattr(entry, "location", "") or "", venue_name)
    parts = [location, *structured]
    return " ".join(part for part in parts if part)


def state_cities(state: str) -> tuple[str, ...]:
    return STATE_CITIES.get(state) or ()


def state_matches_entry(entry, state: str) -> bool:
    """True when the entry's city is in the state, or the state name is in the location."""
    if not state:
        return False
    folded = fold_location(getattr(entry, "location", "") or "")
    label = fold_location(state)
    if label and re.search(rf"\b{re.escape(label)}\b", folded):
        return True
    wanted = {name.lower() for name in state_cities(state)}
    entry_city = (getattr(entry, "normalized_city", "") or "").strip().lower()
    if entry_city and entry_city in wanted:
        return True
    for city in state_cities(state):
        if any(
            re.search(rf"\b{re.escape(spelling)}\b", folded)
            for spelling in city_spellings(city)
        ):
            return True
    return False


def apply_normalized_location(entry) -> None:
    parsed = parse_place(entry_location_text(entry))
    entry.normalized_country = parsed.country or ""
    entry.normalized_region = parsed.region or (
        region_for_country(parsed.country) if parsed.country else ""
    )
    if parsed.regions and not entry.normalized_region:
        only = [slug for slug in parsed.regions if slug in set(_REGION_BY_COUNTRY.values())]
        if len(only) == 1:
            entry.normalized_region = only[0]
    entry.normalized_city = parsed.city or ""


def place_matches_entry(entry, *, country: str = "", city: str = "", region: str = "") -> bool:
    """Soft check used for ranking boosts."""
    entry_country = (getattr(entry, "normalized_country", "") or "").upper()
    entry_region = (getattr(entry, "normalized_region", "") or "").lower()
    entry_city = (getattr(entry, "normalized_city", "") or "").lower()
    if city:
        if entry_city and entry_city == city.lower():
            return True
        folded = fold_location(getattr(entry, "location", "") or "")
        return any(
            re.search(rf"\b{re.escape(spelling)}\b", folded)
            for spelling in city_spellings(city)
        )
    if country:
        if entry_country == country.upper():
            return True
        folded = fold_location(getattr(entry, "location", "") or "")
        return any(
            re.search(rf"\b{re.escape(fold_location(label))}\b", folded)
            for label in country_labels(country)
        )
    if region:
        allowed = BROAD_REGION_GROUPS.get(region, frozenset({region}))
        if entry_region and entry_region in allowed:
            if region == "southeast_asia":
                return entry_country in SOUTHEAST_ASIA
            return True
        if region == "southeast_asia" and entry_country in SOUTHEAST_ASIA:
            return True
    return False
