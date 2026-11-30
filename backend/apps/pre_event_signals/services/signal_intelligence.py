"""Pre-event signal intelligence — roles, attend likelihood, tagged people."""

from __future__ import annotations

import re
from typing import Any

from apps.pre_event_signals.services.apify_payloads import is_linkedin_company_profile_url
from apps.pre_event_signals.services.post_text import normalize_post_text

# Cues that a post's author is taking part in the event. Words that are common
# outside events ("stand", "hall", "panel", "register") only count in phrases
# that point at an event: "stand B12", "Hall 4", "on a panel", "registered for".
ROLE_PATTERNS: dict[str, tuple[str, ...]] = {
    "speaking": (
        r"\bspeaking at\b",
        r"\b(i'?m|i am|we'?re|we are|i'?ll be|we'?ll be) speaking\b",
        r"\bon stage\b",
        r"\bkeynote\b",
        r"\b(on|join(ing)?|moderat(e|ing)) (a|the|our|my) panel\b",
        r"\bpanel(ist| discussion| session)\b",
        r"\bpresenting at\b",
        r"\bhosting a session\b",
        r"\bfireside chat\b",
    ),
    "booth": (
        r"\bbooth\b",
        r"\b(our|my) stand\b",
        r"\bstand\s*(no\.?|number|#)?\s*[a-z]?\d+[a-z]?\b",
        r"\bexhibit(ing|or)\b",
        r"\bcome find us\b",
        r"\bvisit us at\b",
        r"\bstop by (our|the|my)\b",
        r"\bhall\s*(no\.?|#)?\s*[a-z]?\d+[a-z]?\b",
    ),
    "sponsor": (
        r"\bsponsor(ing|ed|s)?\b",
        r"\bofficial partner\b",
        r"\bproud (to be (a|an|the) )?partner\b",
        r"\bgold sponsor\b",
        r"\bplatinum sponsor\b",
    ),
    "attending": (
        r"\bsee you at\b",
        r"\bsee you (all |everyone )?there\b",
        # Plain "attending", but not the question "who's attending?".
        r"(?<!who's )(?<!who is )(?<!anyone )(?<!is anyone )\battending\b",
        r"\beager to\b",
        r"\bexcited (for|about|to (attend|join|be at))\b",
        r"\bflying to\b",
        r"\bheading to\b",
        r"\bjoin (me|us) at\b",
        r"\blooking forward to\b",
        r"\bwalk(ing)? the (show )?floor\b",
        r"\b(will|'ll) be there\b",
        r"\bsee you (soon|next week|next month|in)\b",
        r"\bcounting down\b",
        r"\b(just |i'?ve |i have |we'?ve |we have |i'?m |we'?re |all )registered\b",
        r"\bregistered (for|to attend)\b",
    ),
}

# Statements that the author is not taking part. Checked before the role cues.
NOT_ATTENDING_PATTERNS: tuple[str, ...] = (
    r"\b(not|won'?t|wont|will not|can'?t|cannot|unable to|couldn'?t|could not)"
    r"\s+(be\s+)?(able to\s+)?(attend(ing)?|make it|join(ing)?|go(ing)?(?! to (lie|say))|be there|travel(l?ing)?)\b",
    r"\b(not|won'?t be|will not be)\s+(at(?! all)|attending|going to(?! (lie|say))|heading to|making it to|there)\b",
    r"\b(i|we)('ll| will|'m| am|'re| are)?\s+(be\s+)?miss(ing)?\s+(it|this|the|out)\b",
    r"\b(sadly|unfortunately)\b[^.!?]{0,40}\b(miss|not|won'?t|can'?t|unable)\b",
    r"\bskipping (it|this|the)\b",
    r"\bwish (i|we) (was|were|could)\b",
)

# A role cue right after one of these words is negated ("not speaking at",
# "no booth this year"). "can't wait" is rewritten first so it isn't caught.
_NEGATOR_BEFORE_CUE = re.compile(
    r"\b(not|no|never|won'?t|wont|isn'?t|aren'?t|cannot|can'?t|unable to|no longer)"
    r"(\s+\w+){0,2}\s*$"
)
_CANT_WAIT_RE = re.compile(r"\b(can'?t|cannot|can not) wait\b")

SIGNAL_TYPE_PRIORITY = {
    "event_page_rsvp": 100,
    "speaker_post": 80,
    "speaker_engagement": 75,
    "hashtag_post": 60,
    "comment": 50,
    "repost": 40,
    "like": 20,
    "profile_mention": 15,
}

MENTION_RE = re.compile(
    r"@([A-Za-z][A-Za-z0-9._\-]{1,48}(?:\s+[A-Za-z][A-Za-z0-9._\-]{1,48})?)"
)


def author_kind_from_profile_url(profile_url: str) -> str:
    if profile_url and is_linkedin_company_profile_url(profile_url):
        return "company"
    return "person"


def extract_tagged_people(*texts: str) -> list[dict[str, str]]:
    seen: set[str] = set()
    tagged: list[dict[str, str]] = []
    for text in texts:
        if not text:
            continue
        for match in MENTION_RE.finditer(text):
            name = (match.group(1) or "").strip()
            key = name.lower()
            if not name or key in seen:
                continue
            seen.add(key)
            tagged.append({"name": name})
    return tagged


def _normalize_for_cues(text: str) -> str:
    text = (text or "").lower().replace("’", "'")
    return _CANT_WAIT_RE.sub("eager to", text)


def _has_unnegated_match(pattern: str, text: str) -> bool:
    for match in re.finditer(pattern, text):
        if not _NEGATOR_BEFORE_CUE.search(text[max(0, match.start() - 30) : match.start()]):
            return True
    return False


def says_not_attending(*texts: str) -> bool:
    combined = " ".join(_normalize_for_cues(t) for t in texts if t)
    return any(re.search(p, combined) for p in NOT_ATTENDING_PATTERNS)


def detect_roles(*texts: str, author_kind: str = "person") -> list[str]:
    """
    Event roles the author claims in these texts. Adds "not_attending" when the
    author says they won't be there; their "attending" cues are then dropped.
    Company posts without a cue get no role (previously they defaulted to sponsor).
    """
    combined = " ".join(_normalize_for_cues(t) for t in texts if t)
    if not combined:
        return []

    roles: list[str] = []
    for role, patterns in ROLE_PATTERNS.items():
        if any(_has_unnegated_match(pattern, combined) for pattern in patterns):
            roles.append(role)

    if says_not_attending(combined):
        roles = [r for r in roles if r != "attending"]
        roles.append("not_attending")

    return roles


def event_terms(event) -> list[str]:
    """Lowercase strings that show a post is about this event: name and hashtags."""
    if event is None:
        return []
    terms: list[str] = []
    name = (getattr(event, "name", "") or "").strip().lower()
    if name:
        terms.append(name)
        # "Midwest Packaging Expo 2026" is often written without the year.
        short = re.sub(r"\b(19|20)\d{2}\b", "", name).strip(" -–|,")
        short = re.sub(r"\s{2,}", " ", short)
        if short and short != name and len(short) >= 4:
            terms.append(short)
    try:
        config = event.signal_config
    except Exception:
        config = None
    for tag in getattr(config, "hashtags", None) or []:
        tag = str(tag or "").strip().lower().lstrip("#")
        if len(tag) >= 3:
            terms.append(tag)
    return terms


def mentions_event(text: str, terms: list[str]) -> bool:
    if not terms:
        return True
    lowered = (text or "").lower()
    squashed = re.sub(r"[\s_\-]", "", lowered)
    return any(t in lowered or t.replace(" ", "") in squashed for t in terms)


LIKE_ONLY_CAP = 35
RSVP_BOOST = 40
NOT_ATTENDING_PENALTY = 45

# Text on these signal types is not written by the person the signal is about.
_TEXTLESS_SIGNAL_TYPES = {"like"}


def _likelihood_band(score: int) -> str:
    if score >= 70:
        return "high"
    if score >= 40:
        return "medium"
    return "low"


def compute_attend_likelihood(
    *,
    roles: list[str],
    post_count: int,
    total_engagement: int,
    signal_score: int,
    icp_score: int | None,
    signal_types: list[str],
    author_kind: str,
) -> dict[str, Any]:
    score = 20
    factors: list[str] = []

    role_weights = {
        "attending": 35,
        "speaking": 30,
        "booth": 25,
        "sponsor": 15,
    }
    for role in roles:
        boost = role_weights.get(role, 0)
        if boost:
            score += boost
            factors.append(f"role:{role}")

    if post_count >= 2:
        score += min(10, post_count * 3)
        factors.append("multi_post")

    if total_engagement >= 20:
        score += min(15, total_engagement // 10)
        factors.append("engagement")

    if signal_score >= 60:
        score += 10
        factors.append("signal_score")

    if icp_score is not None and icp_score >= 70:
        score += 15
        factors.append("icp_strong")
    elif icp_score is not None and icp_score >= 40:
        score += 8
        factors.append("icp_partial")

    if "event_page_rsvp" in signal_types:
        score += RSVP_BOOST
        factors.append("rsvp")

    if "speaker_engagement" in signal_types or "speaker_post" in signal_types:
        score += 12
        factors.append("speaker_signal")

    if author_kind == "company":
        score = max(10, score - 15)
        factors.append("company_author")

    # A like is a click with no text, so on its own it is weak evidence.
    if signal_types and set(signal_types) <= {"like"} and not roles:
        score = min(score, LIKE_ONLY_CAP)
        factors.append("like_only")

    if "not_attending" in roles:
        score -= NOT_ATTENDING_PENALTY
        factors.append("said_not_attending")

    final = max(0, min(100, score))
    return {
        "score": final,
        "band": _likelihood_band(final),
        "factors": factors,
    }


def build_post_entry(
    *,
    post_url: str,
    post_content: str,
    signal_date,
    engagement_count: int,
    signal_type: str,
) -> dict[str, Any]:
    date_value = signal_date
    if hasattr(signal_date, "isoformat"):
        date_value = signal_date.isoformat()
    return {
        "post_url": post_url or "",
        "post_content": normalize_post_text(post_content)[:4000],
        "signal_date": date_value,
        "engagement_count": int(engagement_count or 0),
        "signal_type": signal_type,
    }


def posts_from_intelligence(intelligence_data: dict | None) -> list[dict]:
    if not intelligence_data:
        return []
    posts = intelligence_data.get("posts")
    return list(posts) if isinstance(posts, list) else []


def post_urls_in_intelligence(intelligence_data: dict | None) -> set[str]:
    urls: set[str] = set()
    for post in posts_from_intelligence(intelligence_data):
        url = (post.get("post_url") or "").strip()
        if url:
            urls.add(url)
    return urls


def merge_posts(existing: list[dict], new_post: dict) -> list[dict]:
    new_url = (new_post.get("post_url") or "").strip()
    if new_url:
        for post in existing:
            if (post.get("post_url") or "").strip() == new_url:
                return existing
    merged = list(existing)
    merged.append(new_post)
    merged.sort(
        key=lambda p: p.get("signal_date") or "",
        reverse=True,
    )
    return merged


def pick_primary_signal_type(signal_types: list[str]) -> str:
    if not signal_types:
        return "hashtag_post"
    return max(signal_types, key=lambda t: SIGNAL_TYPE_PRIORITY.get(t, 0))


def analyze_signal_intelligence(signal, event=None) -> dict[str, Any]:
    """Recompute intelligence_data from signal fields and stored posts."""
    intelligence = dict(signal.intelligence_data or {})
    posts = posts_from_intelligence(intelligence)

    if not posts and (signal.post_url or signal.post_content):
        posts = [
            build_post_entry(
                post_url=signal.post_url,
                post_content=signal.post_content,
                signal_date=signal.signal_date,
                engagement_count=signal.engagement_count,
                signal_type=signal.signal_type,
            )
        ]

    texts = [normalize_post_text(p.get("post_content")) for p in posts]
    author_kind = signal.author_kind or author_kind_from_profile_url(
        signal.social_profile_url
    )
    terms = event_terms(event)
    role_texts = []
    for post, text in zip(posts, texts):
        post_type = post.get("signal_type") or signal.signal_type
        if post_type in _TEXTLESS_SIGNAL_TYPES:
            continue
        # Speaker posts are kept by date as well as by hashtag, so a speaker's
        # unrelated posts only count when they name the event.
        if post_type == "speaker_post" and not mentions_event(text, terms):
            continue
        role_texts.append(text)
    roles = detect_roles(*role_texts, author_kind=author_kind)
    tagged = extract_tagged_people(*texts)
    signal_types = list({p.get("signal_type") or signal.signal_type for p in posts}) or [
        signal.signal_type
    ]
    total_engagement = sum(int(p.get("engagement_count") or 0) for p in posts)
    post_count = len(posts)

    likelihood = compute_attend_likelihood(
        roles=roles,
        post_count=post_count,
        total_engagement=total_engagement,
        signal_score=signal.signal_score or 0,
        icp_score=signal.icp_score,
        signal_types=signal_types,
        author_kind=author_kind,
    )

    evidence = []
    for post in posts[:3]:
        snippet = normalize_post_text(post.get("post_content"))
        if snippet:
            evidence.append(snippet[:160])

    intelligence.update(
        {
            "posts": posts,
            "post_count": post_count,
            "role_labels": roles,
            "tagged_people": tagged,
            "attend_likelihood": likelihood,
            "evidence_snippets": evidence,
            "signal_types_seen": signal_types,
        }
    )
    return intelligence


def company_post_eligible_for_engager_scrape(roles: list[str]) -> bool:
    """
    Company posts: scrape engagers only when the post shows the company takes
    part (booth, sponsor, speaking, attending). Posts with no cue are skipped,
    which saves an Apify run per generic company post.
    """
    return bool(set(roles or []) & {"booth", "sponsor", "attending", "speaking"})
